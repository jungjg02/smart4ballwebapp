# routes/auth/tokens.py
# -*- coding: utf-8 -*-
# routes/auth_routes.py(941줄)에서 분할: 토큰·인증 컨텍스트·데코레이터·속도제한.
# 보안 패치: 진단 우회 플래그 제거, 프록시 신뢰 조건부 X-Forwarded-For,
# 세션 토큰 해시 저장(레거시 평문 이중 검증 후 이관), 태블릿 토큰 만료.
from functools import wraps
from urllib.parse import unquote
from flask import Blueprint, request, jsonify, send_file, session, has_request_context
from database import get_db_connection, DB_PATH, init_db
import hashlib
import hmac
import io
import ipaddress
import logging
import os
import time
import uuid
import secrets
import sqlite3
import tempfile
import unicodedata
from datetime import datetime, timedelta, timezone
from werkzeug.security import generate_password_hash, check_password_hash

ADMIN_SESSION_TTL_HOURS = 24
LOGIN_MAX_ATTEMPTS = 5
LOGIN_LOCKOUT_SECONDS = 300
# 태블릿은 장기간 켜 두는 기기라 만료를 길게 잡되, 무기한 토큰은 없앤다.
# 유효한 사용(3초 하트비트 포함)이 있으면 만료가 연장되므로(아래 갱신
# 스로틀 참조) 정상 사용 중인 태블릿이 갑자기 로그아웃되지 않는다.
TABLE_TOKEN_TTL_DAYS = 180
PASSWORD_MIN_LENGTH = 8
KNOWN_DEFAULT_PASSWORDS = frozenset({'1234', 'admin1234'})
# DB에 저장되는 토큰 해시의 접두사. 클라이언트에 발급되는 실제 토큰
# (urlsafe/uuid)에는 이 접두사가 없으므로, 레거시 평문 항목과 해시 항목을
# 명확하게 구분할 수 있고 마이그레이션을 재실행해도 이중 해시가
# 되지 않는다. 접두사가 붙은 값 자체를 토큰으로 제시하면 거부한다
# (DB가 유출돼도 저장된 해시값을 그대로 재사용할 수 없게 하기 위함).
TOKEN_HASH_PREFIX = 'sha256:'

# 보안 이벤트 전용 로거. 비밀번호·토큰 등 비밀값은 절대 기록하지 않는다
# (log_security_event가 해당 키를 버린다). 출력 핸들러/포맷은 app.py가
# 설정하며, 미설정 시에도 파이썬 기본 로깅으로 흘러간다.
security_logger = logging.getLogger('4ball.security')
_SENSITIVE_LOG_KEYS = frozenset({
    'password', 'passwd', 'pwd', 'token', 'session_token', 'admin_token',
    'authorization', 'cookie', 'secret', 'api_key',
})


def _normalize_club_str(val):
    """한글 유니코드(NFC) 및 앞뒤 공백을 정규화합니다."""
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


def hash_token_for_storage(token):
    """발급 토큰을 DB 저장용 해시 문자열('sha256:<hex>')로 변환합니다."""
    return TOKEN_HASH_PREFIX + hashlib.sha256(str(token).encode('utf-8')).hexdigest()


def _is_hashed_token_entry(stored):
    return str(stored or '').startswith(TOKEN_HASH_PREFIX)


def token_entry_matches(stored, presented):
    """저장 항목(해시 또는 레거시 평문)이 제시된 토큰과 일치하는지 검증합니다.

    해시 항목은 제시 토큰의 해시와 상수시간 비교하고, 레거시 평문 항목은
    이중 검증(dual-verify)으로 평문 비교를 허용한다. 단, 저장 해시값
    자체('sha256:...')를 토큰으로 제시하는 경우는 항상 거부한다.
    """
    stored = str(stored or '').strip()
    presented = str(presented or '').strip()
    if not stored or not presented or presented.startswith(TOKEN_HASH_PREFIX):
        return False
    if hmac.compare_digest(stored.encode('utf-8'), hash_token_for_storage(presented).encode('utf-8')):
        return True
    if _is_hashed_token_entry(stored):
        return False
    return hmac.compare_digest(stored.encode('utf-8'), presented.encode('utf-8'))


def password_must_change(entered_password, must_change_flag=0):
    """초기/기본/짧은 비밀번호로 로그인했는지 판단합니다 (로그인은 허용, 변경 신호용)."""
    entered = str(entered_password or '')
    return bool(must_change_flag) or entered in KNOWN_DEFAULT_PASSWORDS or len(entered) < PASSWORD_MIN_LENGTH


def new_password_error(new_password):
    """새 비밀번호 정책 위반 시 오류 메시지, 통과 시 None을 반환합니다."""
    pwd = str(new_password or '')
    if len(pwd) < PASSWORD_MIN_LENGTH:
        return f"비밀번호는 최소 {PASSWORD_MIN_LENGTH}자 이상이어야 합니다."
    if pwd in KNOWN_DEFAULT_PASSWORDS:
        return "알려진 기본 비밀번호는 사용할 수 없습니다."
    return None


def _is_trusted_proxy(remote_addr):
    """remote_addr가 X-Forwarded-For를 신뢰할 수 있는 프록시인지 판단합니다.

    기본값: 루프백/사설/링크-로컬 주소(같은 NAS의 리버스 프록시, 도커
    브리지 등)만 신뢰하고 공인 IP의 XFF는 무시한다(속도제한 우회 방지).
    주의: LAN에서 직접 접속하는 기기도 사설 IP이므로, 프록시 주소를
    아는 환경에서는 환경변수 TRUSTED_PROXY_IPS에 프록시 IP/CIDR 목록
    (쉼표 구분, 예: '127.0.0.1,172.17.0.0/16')을 지정해 신뢰 범위를
    좁히는 것이 좋다. 이 변수가 설정되면 기본 판정은 사용하지 않는다.
    """
    try:
        ip = ipaddress.ip_address(str(remote_addr or '').strip())
    except ValueError:
        return False
    configured = (os.environ.get('TRUSTED_PROXY_IPS') or '').strip()
    if configured:
        for part in configured.split(','):
            part = part.strip()
            if not part:
                continue
            try:
                if ip in ipaddress.ip_network(part, strict=False):
                    return True
            except ValueError:
                continue
        return False
    return bool(ip.is_loopback or ip.is_private or ip.is_link_local)


def _get_client_ip():
    """속도제한 키로 쓸 클라이언트 IP를 추출합니다.

    X-Forwarded-For는 remote_addr가 신뢰 프록시일 때만 사용한다. 그 경우에도
    첫 항목이 아니라 마지막 항목을 쓴다: 앞쪽 항목은 클라이언트가 임의로
    위조해 넣을 수 있지만, 마지막 항목은 가장 가까운 신뢰 프록시가 실제로
    본 접속 주소이기 때문이다. (프록시가 여러 단이면 마지막 항목은 직전
    프록시 주소가 되어 버킷이 거칠어질 뿐, 위조로 우회할 수는 없다.)
    """
    remote_addr = (request.remote_addr or 'unknown').strip()
    forwarded = (request.headers.get('X-Forwarded-For') or '').strip()
    if forwarded and _is_trusted_proxy(remote_addr):
        candidates = [p.strip() for p in forwarded.split(',') if p.strip()]
        if candidates:
            try:
                return str(ipaddress.ip_address(candidates[-1]))
            except ValueError:
                pass
    return remote_addr


def log_security_event(event, **fields):
    """보안 이벤트를 구조화 한 줄(key=value)로 기록합니다.

    로그인 성공/실패·잠금·인증 거부·범위 거부·관리자 작업·CSRF 차단 등을
    남기되, 비밀번호·토큰·쿠키 같은 비밀값은 키 기준으로 제거하고 값의
    개행은 공백으로 바꿔 로그 위조(log injection)를 막는다. 쿼리 문자열은
    서명 토큰이 실릴 수 있어 기록하지 않고 경로만 남긴다.
    """
    parts = [f"event={event}"]
    if has_request_context():
        parts.append(f"method={request.method}")
        parts.append(f"path={request.path}")
        try:
            parts.append(f"ip={_get_client_ip()}")
        except Exception:
            pass
    for key in sorted(fields):
        if key.lower() in _SENSITIVE_LOG_KEYS:
            continue
        value = fields[key]
        if value is None or value == '':
            continue
        text = str(value).replace('\r', ' ').replace('\n', ' ')[:120]
        parts.append(f"{key}={text}")
    security_logger.info(' '.join(parts))


def _check_login_rate_limit(user_id):
    """동일 IP + 계정 조합의 연속 로그인 실패 횟수를 DB에서 확인하여 잠금 잔여 시간(초)을 반환합니다."""
    client_ip = _get_client_ip()
    uid_key = str(user_id or '').strip().lower()
    now_ts = time.time()

    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT fail_count, last_fail_ts, locked_until FROM login_rate_limits WHERE client_ip = ? AND user_id = ?",
            (client_ip, uid_key)
        ).fetchone()
        if not row:
            return 0

        locked_until = float(row['locked_until'] or 0.0)
        last_fail_ts = float(row['last_fail_ts'] or 0.0)

        if locked_until > now_ts:
            return max(1, int(locked_until - now_ts))

        if (locked_until > 0.0 and locked_until <= now_ts) or ((now_ts - last_fail_ts) > LOGIN_LOCKOUT_SECONDS):
            conn.execute(
                "DELETE FROM login_rate_limits WHERE client_ip = ? AND user_id = ?",
                (client_ip, uid_key)
            )
            conn.commit()
            return 0

        return 0
    finally:
        conn.close()


def _record_login_failure(user_id):
    """로그인 실패 시 DB에 시도 횟수를 영속 누적하고 한도 초과 시 일시 잠금을 적용합니다."""
    client_ip = _get_client_ip()
    uid_key = str(user_id or '').strip().lower()
    now_ts = time.time()

    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT fail_count, last_fail_ts, locked_until FROM login_rate_limits WHERE client_ip = ? AND user_id = ?",
            (client_ip, uid_key)
        ).fetchone()

        if not row or (now_ts - float(row['last_fail_ts'] or 0.0)) > LOGIN_LOCKOUT_SECONDS:
            fail_count = 1
            locked_until = 0.0
        else:
            fail_count = int(row['fail_count'] or 0) + 1
            locked_until = float(row['locked_until'] or 0.0)

        if fail_count >= LOGIN_MAX_ATTEMPTS:
            locked_until = now_ts + LOGIN_LOCKOUT_SECONDS
            if fail_count == LOGIN_MAX_ATTEMPTS:
                log_security_event('login_lockout', user_id=uid_key, fail_count=fail_count)

        conn.execute(
            '''INSERT OR REPLACE INTO login_rate_limits (client_ip, user_id, fail_count, last_fail_ts, locked_until)
               VALUES (?, ?, ?, ?, ?)''',
            (client_ip, uid_key, fail_count, now_ts, locked_until)
        )

        # 만료된 오래된 실패 이력 자동 정리
        conn.execute(
            "DELETE FROM login_rate_limits WHERE locked_until <= ? AND (? - last_fail_ts) > ?",
            (now_ts, now_ts, LOGIN_LOCKOUT_SECONDS)
        )
        conn.commit()
    finally:
        conn.close()


def _clear_login_failure(user_id):
    """로그인 성공 시 해당 IP + 계정 조합의 실패 이력을 DB에서 초기화합니다."""
    client_ip = _get_client_ip()
    uid_key = str(user_id or '').strip().lower()

    conn = get_db_connection()
    try:
        conn.execute(
            "DELETE FROM login_rate_limits WHERE client_ip = ? AND user_id = ?",
            (client_ip, uid_key)
        )
        conn.commit()
    finally:
        conn.close()


def create_admin_session_token(admin_id, role='admin', club_name=''):
    """신규 시스템 관리자(admin) 또는 동호회 전용 운영자(club_admin) 인증 토큰을 생성하여 DB에 저장하고 반환합니다."""
    token = secrets.token_urlsafe(32)
    now_utc = datetime.now(timezone.utc)
    expires_str = (now_utc + timedelta(hours=ADMIN_SESSION_TTL_HOURS)).strftime('%Y-%m-%d %H:%M:%S')
    now_str = now_utc.strftime('%Y-%m-%d %H:%M:%S')
    clean_role = (role or 'admin').strip()
    clean_club = _normalize_club_str(club_name)

    conn = get_db_connection()
    try:
        conn.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now_str,))
        # DB에는 평문 토큰이 아니라 해시만 저장한다 (DB 유출 시 재사용 방지).
        conn.execute(
            "INSERT INTO admin_sessions (token, admin_id, role, club_name, expires_at) VALUES (?, ?, ?, ?, ?)",
            (hash_token_for_storage(token), admin_id, clean_role, clean_club, expires_str)
        )
        conn.commit()
    finally:
        conn.close()

    return token


def revoke_admin_session_token(token):
    """로그아웃 시 관리자·동호회 운영자 인증 토큰을 즉시 폐기합니다.

    해시 저장 행과 레거시 평문 행 모두 삭제한다.
    """
    if not token:
        return
    conn = get_db_connection()
    try:
        conn.execute(
            "DELETE FROM admin_sessions WHERE token IN (?, ?)",
            (hash_token_for_storage(token), token)
        )
        conn.commit()
    finally:
        conn.close()


def extract_admin_token():
    """HTTP 요청 헤더(Authorization / X-Admin-Token) 또는 Flask 세션에서 인증 토큰을 추출합니다."""
    auth_header = (request.headers.get('Authorization') or '').strip()
    if auth_header.lower().startswith('bearer '):
        bearer_token = auth_header[7:].strip()
        if bearer_token:
            return bearer_token

    header_token = (request.headers.get('X-Admin-Token') or '').strip()
    if header_token:
        return header_token

    session_token = (session.get('admin_token') or '').strip()
    if session_token:
        return session_token

    return ''


def get_request_auth_context(explicit_token=None):
    """현재 요청의 인증 세션 컨텍스트(valid, role, user_id, club_name)를 반환합니다."""
    token = (explicit_token or '').strip() or extract_admin_token()
    # 저장 해시값 자체를 토큰으로 제시하는 경우는 거부한다 (실제 발급
    # 토큰에는 접두사가 없다). 이 검사가 없으면 아래 레거시 평문 조회가
    # 해시 행과 직접 일치해 버린다.
    if not token or token.startswith(TOKEN_HASH_PREFIX):
        return {
            "valid": False,
            "role": "",
            "user_id": "",
            "club_name": ""
        }

    now_str = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
    hashed = hash_token_for_storage(token)
    conn = get_db_connection()
    try:
        # 해시 행 우선, 레거시 평문 행도 이중 검증으로 허용한다.
        row = conn.execute(
            "SELECT token, admin_id, COALESCE(role, 'admin') AS role, COALESCE(club_name, '') AS club_name "
            "FROM admin_sessions WHERE token IN (?, ?) AND expires_at > ? "
            "ORDER BY CASE WHEN token = ? THEN 0 ELSE 1 END LIMIT 1",
            (hashed, token, now_str, hashed)
        ).fetchone()
        if not row:
            return {
                "valid": False,
                "role": "",
                "user_id": "",
                "club_name": ""
            }
        if row['token'] == token:
            # 레거시 평문 행을 사용 시점에 해시로 이관한다 (기존 로그인 유지).
            try:
                conn.execute("UPDATE admin_sessions SET token = ? WHERE token = ?", (hashed, token))
                conn.commit()
            except sqlite3.IntegrityError:
                # 동일 토큰의 해시 행이 이미 있으면 평문 행만 제거한다.
                conn.rollback()
                conn.execute("DELETE FROM admin_sessions WHERE token = ?", (token,))
                conn.commit()
        return {
            "valid": True,
            "role": (row['role'] or 'admin').strip(),
            "user_id": row['admin_id'],
            "club_name": _normalize_club_str(row['club_name'])
        }
    finally:
        conn.close()


def _utc_now():
    return datetime.now(timezone.utc)


def _format_utc(dt):
    return dt.strftime('%Y-%m-%d %H:%M:%S')


def _parse_utc(value):
    """admin_sessions.expires_at과 같은 UTC 문자열을 파싱합니다 (실패 시 None)."""
    try:
        return datetime.strptime(str(value or '').strip(), '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def table_token_expiry_str(now=None):
    """태블릿 토큰 만료 시각(UTC 문자열, 지금 + TABLE_TOKEN_TTL_DAYS)을 반환합니다."""
    return _format_utc((now or _utc_now()) + timedelta(days=TABLE_TOKEN_TTL_DAYS))


def is_table_token_expired(expires_at_value, now=None):
    """만료 시각이 지났는지 판단합니다. NULL/빈 값(레거시)은 만료로 보지 않는다."""
    expires_at = _parse_utc(expires_at_value)
    return bool(expires_at and expires_at <= (now or _utc_now()))


def ensure_table_token_expiry_column(conn):
    """table_users.session_token_expires_at 컬럼을 멱등하게 보장합니다.

    정상 경로에서는 database/schema.py가 기동·복원 시 컬럼을 추가한다.
    이 함수는 구버전 DB가 init_db를 거치지 않고 교체된 경우에도 토큰
    검증이 깨지지 않게 하는 방어선이다. 컬럼 존재 여부를 반환한다.
    """
    try:
        cols = [r[1] for r in conn.execute("PRAGMA table_info(table_users)").fetchall()]
    except sqlite3.Error:
        return False
    if not cols:
        return False
    if 'session_token_expires_at' in cols:
        return True
    try:
        conn.execute("ALTER TABLE table_users ADD COLUMN session_token_expires_at TEXT DEFAULT NULL")
        conn.commit()
        return True
    except sqlite3.Error:
        return False


def _split_token_entries(raw):
    return [t.strip() for t in str(raw or '').split(',') if t.strip()]


def verify_table_token(user_id, token, conn=None):
    """태블릿 토큰을 검증하고 해시 이관·만료 유예/갱신/정리를 수행합니다.

    - 저장 항목은 해시('sha256:...')가 원칙이며 레거시 평문 항목도 이중
      검증으로 허용한 뒤 사용 시점에 해시로 이관한다.
    - 만료는 행 단위(session_token_expires_at, UTC)다. 중복 로그인으로
      여러 기기 토큰이 한 행에 있으면 만료를 공유한다(한 기기의 사용이
      다른 기기 토큰의 만료도 연장한다).
    - 레거시 토큰(만료 NULL)은 첫 사용 시점부터 TABLE_TOKEN_TTL_DAYS의
      유예를 받는다. 기존 태블릿이 배포 즉시 로그아웃되지 않는다.
    - 유효한 사용 시 만료가 하루 이상 지났으면 연장하되, 3초 하트비트마다
      DB를 쓰지 않도록 하루 1회 수준으로 스로틀한다.
    - 만료된 행은 토큰을 비워 정리한다(중복 로그인 차단도 함께 풀린다).
    반환: {valid, expired, user_id, club_name, table_no}
    """
    invalid = {"valid": False, "expired": False, "user_id": "", "club_name": "", "table_no": None}
    user_id = str(user_id or '').strip()
    token = str(token or '').strip()
    if not user_id or not token:
        return invalid

    own_conn = conn is None
    if own_conn:
        conn = get_db_connection()
    try:
        has_expiry_col = ensure_table_token_expiry_column(conn)
        expiry_select = ", session_token_expires_at" if has_expiry_col else ""
        row = conn.execute(
            f"SELECT user_id, club_name, table_no, session_token{expiry_select} "
            "FROM table_users WHERE user_id = ?",
            (user_id,)
        ).fetchone()
        if not row:
            return invalid

        entries = _split_token_entries(row['session_token'])
        matched_idx = None
        for idx, entry in enumerate(entries):
            if token_entry_matches(entry, token):
                matched_idx = idx
                break
        if matched_idx is None:
            return invalid

        now = _utc_now()
        expires_raw = row['session_token_expires_at'] if has_expiry_col else None
        expires_at = _parse_utc(expires_raw)
        if expires_at and expires_at <= now:
            if has_expiry_col:
                conn.execute(
                    "UPDATE table_users SET session_token = '', session_token_expires_at = NULL WHERE user_id = ?",
                    (user_id,)
                )
            else:
                conn.execute("UPDATE table_users SET session_token = '' WHERE user_id = ?", (user_id,))
            conn.commit()
            return {
                "valid": False,
                "expired": True,
                "user_id": row['user_id'],
                "club_name": _normalize_club_str(row['club_name']),
                "table_no": int(row['table_no']) if row['table_no'] is not None else None,
            }

        new_entries = list(entries)
        changed = False
        if not _is_hashed_token_entry(new_entries[matched_idx]):
            new_entries[matched_idx] = hash_token_for_storage(token)
            changed = True

        new_expiry_raw = expires_raw
        if has_expiry_col:
            if expires_at is None:
                # 레거시 토큰 첫 사용: 지금부터 유예 기간을 부여한다.
                new_expiry_raw = table_token_expiry_str(now)
                changed = True
            elif expires_at - now < timedelta(days=TABLE_TOKEN_TTL_DAYS - 1):
                # 마지막 갱신 후 하루 이상 지났을 때만 연장 (쓰기 스로틀).
                new_expiry_raw = table_token_expiry_str(now)
                changed = True

        if changed:
            if has_expiry_col:
                conn.execute(
                    "UPDATE table_users SET session_token = ?, session_token_expires_at = ? WHERE user_id = ?",
                    (','.join(new_entries), new_expiry_raw, user_id)
                )
            else:
                conn.execute(
                    "UPDATE table_users SET session_token = ? WHERE user_id = ?",
                    (','.join(new_entries), user_id)
                )
            conn.commit()

        return {
            "valid": True,
            "expired": False,
            "user_id": row['user_id'],
            "club_name": _normalize_club_str(row['club_name']),
            "table_no": int(row['table_no']) if row['table_no'] is not None else None,
        }
    finally:
        if own_conn:
            conn.close()


def remove_table_token(conn, user_id, token):
    """로그아웃한 기기의 토큰 항목(해시/레거시 모두)만 제거합니다.

    반환: {removed, remaining, club_name, table_no} 또는 사용자 없음 시 None.
    남은 토큰이 없으면 만료 시각도 함께 비운다.
    """
    has_expiry_col = ensure_table_token_expiry_column(conn)
    row = conn.execute(
        "SELECT club_name, table_no, session_token FROM table_users WHERE user_id = ?",
        (user_id,)
    ).fetchone()
    if not row:
        return None
    entries = _split_token_entries(row['session_token'])
    remaining = [e for e in entries if not token_entry_matches(e, token)]
    removed = len(remaining) != len(entries)
    if removed:
        if remaining:
            conn.execute(
                "UPDATE table_users SET session_token = ? WHERE user_id = ?",
                (','.join(remaining), user_id)
            )
        elif has_expiry_col:
            conn.execute(
                "UPDATE table_users SET session_token = '', session_token_expires_at = NULL WHERE user_id = ?",
                (user_id,)
            )
        else:
            conn.execute("UPDATE table_users SET session_token = '' WHERE user_id = ?", (user_id,))
    return {
        "removed": removed,
        "remaining": len(remaining),
        "club_name": row['club_name'],
        "table_no": row['table_no'],
    }


def get_table_user_auth_context(req_payload=None):
    """당구대 태블릿(table_users) 요청의 유효한 세션과 소속 동호회·테이블 번호 컨텍스트를 반환합니다."""
    payload = req_payload if isinstance(req_payload, dict) else {}
    raw_uid = (
        request.headers.get('X-Table-User')
        or payload.get('table_user_id')
        or payload.get('user_id')
        or session.get('user_id')
        or ''
    )
    user_id = unquote(str(raw_uid)).strip()
    token = (
        request.headers.get('X-Table-Token')
        or payload.get('session_token')
        or payload.get('table_session_token')
        or ''
    ).strip()

    if not user_id or not token:
        return {
            "valid": False,
            "user_id": "",
            "club_name": "",
            "table_no": None
        }

    ctx = verify_table_token(user_id, token)
    return {
        "valid": bool(ctx['valid']),
        "user_id": ctx['user_id'] if ctx['valid'] else "",
        "club_name": ctx['club_name'] if ctx['valid'] else "",
        "table_no": ctx['table_no'] if ctx['valid'] else None
    }


def is_valid_table_user_request(req_payload=None):
    """당구대 태블릿(table_users) 요청 헤더 또는 페이로드의 유효한 세션 토큰을 검증합니다."""
    return bool(get_table_user_auth_context(req_payload)['valid'])


def is_valid_admin_request(explicit_token=None):
    """현재 요청이 유효한 최고 시스템 관리자(role == 'admin') 세션을 보유하고 있는지 검증합니다."""
    ctx = get_request_auth_context(explicit_token)
    return bool(ctx['valid'] and ctx['role'] == 'admin')


def is_authorized_for_club(target_club_name, explicit_token=None):
    """
    현재 요청자가 특정 동호회(target_club_name)의 관리 권한을 가지고 있는지 검증합니다.
    - 시스템 관리자(admin): 모든 동호회 허용
    - 동호회 전용 운영자(club_admin): 본인에게 지정된 동호회만 허용
    """
    ctx = get_request_auth_context(explicit_token)
    if not ctx['valid']:
        return False
    if ctx['role'] == 'admin':
        return True
    if ctx['role'] == 'club_admin':
        clean_target = _normalize_club_str(target_club_name)
        allowed = bool(ctx['club_name'] and clean_target and ctx['club_name'] == clean_target)
        if not allowed:
            log_security_event(
                'scope_denied', user_id=ctx['user_id'], role=ctx['role'],
                club_name=ctx['club_name'], target_club=clean_target,
            )
        return allowed
    log_security_event(
        'scope_denied', user_id=ctx['user_id'], role=ctx['role'],
        target_club=_normalize_club_str(target_club_name),
    )
    return False


def admin_required(f):
    """최고 시스템 관리자(admin) 전용 API 엔드포인트 보호 데코레이터"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not is_valid_admin_request():
            log_security_event('auth_denied', required='admin')
            return jsonify({
                "status": "error",
                "message": "시스템 관리자 인증이 필요하거나 세션이 만료되었습니다. 다시 로그인해주세요."
            }), 401
        return f(*args, **kwargs)
    return decorated_function


def club_or_admin_required(f):
    """시스템 관리자(admin) 또는 동호회 전용 운영자(club_admin) 인증을 요구하는 데코레이터"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        ctx = get_request_auth_context()
        if not ctx['valid'] or ctx['role'] not in ('admin', 'club_admin'):
            log_security_event('auth_denied', required='club_or_admin')
            return jsonify({
                "status": "error",
                "message": "관리자 또는 동호회 운영자 인증이 필요하거나 세션이 만료되었습니다. 다시 로그인해주세요."
            }), 401
        return f(*args, **kwargs)
    return decorated_function


def table_or_club_or_admin_required(f):
    """당구대 태블릿(user), 동호회 운영자(club_admin), 시스템 관리자(admin) 중 유효 세션을 검증하는 데코레이터"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        ctx = get_request_auth_context()
        if ctx['valid'] and ctx['role'] in ('admin', 'club_admin'):
            return f(*args, **kwargs)
        payload = request.get_json(silent=True) if request.method in ('POST', 'PUT', 'PATCH') else {}
        if is_valid_table_user_request(payload):
            return f(*args, **kwargs)
        log_security_event('auth_denied', required='table_or_club_or_admin')
        return jsonify({
            "status": "error",
            "message": "인증 세션이 필요하거나 만료되었습니다. 다시 로그인해주세요."
        }), 401
    return decorated_function


def _is_table_duplicate_login_allowed(conn):
    """system_config에서 테이블 ID 중복 접속 허용(ON/OFF) 설정 여부를 조회합니다."""
    try:
        row = conn.execute(
            "SELECT value FROM system_config WHERE key = 'allow_table_duplicate_login'"
        ).fetchone()
        if row and str(row['value']).strip().lower() in ('true', '1', 'yes', 'on'):
            return True
    except sqlite3.OperationalError:
        pass
    return False
