# routes/auth_routes.py
# -*- coding: utf-8 -*-

from functools import wraps
from urllib.parse import unquote
from flask import Blueprint, request, jsonify, send_file, session, current_app
from database import get_db_connection, DB_PATH, init_db
import io
import os
import time
import uuid
import secrets
import sqlite3
import tempfile
import unicodedata
from datetime import datetime, timedelta, timezone
from werkzeug.security import generate_password_hash, check_password_hash

auth_bp = Blueprint('auth_bp', __name__)

ADMIN_SESSION_TTL_HOURS = 24
LOGIN_MAX_ATTEMPTS = 5
LOGIN_LOCKOUT_SECONDS = 300


def _normalize_club_str(val):
    """한글 유니코드(NFC) 및 앞뒤 공백을 정규화합니다."""
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


def _get_client_ip():
    """프록시/도커 환경을 고려해 요청 클라이언트의 IP 문자열을 추출합니다."""
    forwarded = (request.headers.get('X-Forwarded-For') or '').strip()
    if forwarded:
        return forwarded.split(',')[0].strip()
    return (request.remote_addr or 'unknown').strip()


def _check_login_rate_limit(user_id):
    """동일 IP + 계정 조합의 연속 로그인 실패 횟수를 DB에서 확인하여 잠금 잔여 시간(초)을 반환합니다."""
    if current_app.config.get('DIAGNOSTICS_INTERNAL_BYPASS') is True:
        return 0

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
        conn.execute(
            "INSERT INTO admin_sessions (token, admin_id, role, club_name, expires_at) VALUES (?, ?, ?, ?, ?)",
            (token, admin_id, clean_role, clean_club, expires_str)
        )
        conn.commit()
    finally:
        conn.close()

    return token


def revoke_admin_session_token(token):
    """로그아웃 시 관리자·동호회 운영자 인증 토큰을 즉시 폐기합니다."""
    if not token:
        return
    conn = get_db_connection()
    try:
        conn.execute("DELETE FROM admin_sessions WHERE token = ?", (token,))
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
    if current_app.config.get('DIAGNOSTICS_INTERNAL_BYPASS') is True:
        return {
            "valid": True,
            "role": "admin",
            "user_id": "__diag__",
            "club_name": ""
        }

    token = (explicit_token or '').strip() or extract_admin_token()
    if not token:
        return {
            "valid": False,
            "role": "",
            "user_id": "",
            "club_name": ""
        }

    now_str = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT admin_id, COALESCE(role, 'admin') AS role, COALESCE(club_name, '') AS club_name FROM admin_sessions WHERE token = ? AND expires_at > ?",
            (token, now_str)
        ).fetchone()
        if not row:
            return {
                "valid": False,
                "role": "",
                "user_id": "",
                "club_name": ""
            }
        return {
            "valid": True,
            "role": (row['role'] or 'admin').strip(),
            "user_id": row['admin_id'],
            "club_name": _normalize_club_str(row['club_name'])
        }
    finally:
        conn.close()


def get_table_user_auth_context(req_payload=None):
    """당구대 태블릿(table_users) 요청의 유효한 세션과 소속 동호회·테이블 번호 컨텍스트를 반환합니다."""
    if current_app.config.get('DIAGNOSTICS_INTERNAL_BYPASS') is True:
        return {
            "valid": True,
            "user_id": "__diag_table__",
            "club_name": "",
            "table_no": None
        }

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

    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT user_id, club_name, table_no, session_token FROM table_users WHERE user_id = ?",
            (user_id,)
        ).fetchone()
        if not row:
            return {
                "valid": False,
                "user_id": "",
                "club_name": "",
                "table_no": None
            }
        active_tokens = [t.strip() for t in str(row['session_token'] or '').split(',') if t.strip()]
        if token not in active_tokens:
            return {
                "valid": False,
                "user_id": "",
                "club_name": "",
                "table_no": None
            }
        return {
            "valid": True,
            "user_id": row['user_id'],
            "club_name": _normalize_club_str(row['club_name']),
            "table_no": int(row['table_no']) if row['table_no'] is not None else None
        }
    finally:
        conn.close()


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
        return bool(ctx['club_name'] and clean_target and ctx['club_name'] == clean_target)
    return False


def admin_required(f):
    """최고 시스템 관리자(admin) 전용 API 엔드포인트 보호 데코레이터"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not is_valid_admin_request():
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


@auth_bp.route('/api/system/login', methods=['POST'])
def system_login():
    """
    통합 시스템 로그인 API (연속 실패 시 5분 일시 잠금 브루트포스 방어 DB 영속화 포함)
    - 1순위: 시스템 관리자(admins 테이블) 검증 및 전체 권한 토큰 발급
    - 2순위: 특수목적 계정(special_users) 검증
        * purpose == 'club_admin' : 지정된 단일 동호회 전용 운영·관리 권한 토큰 발급
        * purpose == 'tv_monitor' : 지정된 동호회 TV 실시간 모니터링 화면 분기
    - 3순위: 당구대 사용자(table_users: 태블릿 점수판) 검증 및 중복 로그인 제어
    """
    req = request.get_json(force=True)
    user_id = req.get('user_id', '').strip()
    password = req.get('password', '').strip()

    lock_remain = _check_login_rate_limit(user_id)
    if lock_remain > 0:
        mins, secs = divmod(lock_remain, 60)
        wait_label = f"{mins}분 {secs}초" if mins > 0 else f"{secs}초"
        return jsonify({
            "status": "error",
            "message": f"로그인 연속 실패 한도를 초과했습니다. 보안 보호를 위해 {wait_label} 후 다시 시도해주세요."
        }), 429

    conn = get_db_connection()

    # 1. 시스템 관리자 로그인 검증
    admin_user = conn.execute("SELECT password FROM admins WHERE admin_id = ?", (user_id,)).fetchone()
    is_admin_matched = False

    if admin_user:
        db_pwd = admin_user['password']
        if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
            is_admin_matched = check_password_hash(db_pwd, password)
        else:
            is_admin_matched = (db_pwd == password)
    else:
        admin_count_row = conn.execute("SELECT COUNT(*) AS cnt FROM admins").fetchone()
        admin_count = admin_count_row['cnt'] if admin_count_row else 0
        if admin_count == 0 and user_id in ('admin', 'jungjg'):
            cfg_pwd = conn.execute("SELECT value FROM system_config WHERE key = 'admin_password'").fetchone()
            if cfg_pwd:
                c_pwd = cfg_pwd['value']
                if c_pwd.startswith('pbkdf2:') or c_pwd.startswith('scrypt:'):
                    is_admin_matched = check_password_hash(c_pwd, password)
                else:
                    is_admin_matched = (c_pwd == password)

    if is_admin_matched:
        conn.close()
        _clear_login_failure(user_id)
        admin_token = create_admin_session_token(user_id, role='admin', club_name='')
        session.clear()
        session['role'] = 'admin'
        session['user_id'] = user_id
        session['club_name'] = ''
        session['admin_token'] = admin_token
        return jsonify({
            "status": "ok",
            "role": "admin",
            "user_id": user_id,
            "session_token": admin_token
        })

    # 2. 특수목적 사용자(동호회 전용 운영·관리 ID / 동호회별 TV 모니터링 ID) 로그인 검증
    s_user = conn.execute("SELECT * FROM special_users WHERE user_id = ?", (user_id,)).fetchone()
    if s_user:
        db_pwd = s_user['password']
        matched = False
        if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
            matched = check_password_hash(db_pwd, password)
        else:
            matched = (db_pwd == password)

        if matched:
            s_keys = s_user.keys()
            club_val = _normalize_club_str(s_user['club_name'] if 'club_name' in s_keys and s_user['club_name'] else '광주당구모임')
            purpose_val = (s_user['purpose'] or 'tv_monitor').strip()

            if purpose_val == 'club_admin':
                club_exists = conn.execute("SELECT id FROM clubs WHERE name = ?", (club_val,)).fetchone()
                conn.close()
                if not club_exists:
                    return jsonify({
                        "status": "error",
                        "message": f"이 계정에 연결된 동호회('{club_val}')가 존재하지 않습니다. 시스템 관리자에게 문의하세요."
                    }), 404

                _clear_login_failure(user_id)
                club_token = create_admin_session_token(user_id, role='club_admin', club_name=club_val)
                session.clear()
                session['role'] = 'club_admin'
                session['user_id'] = user_id
                session['club_name'] = club_val
                session['admin_token'] = club_token
                return jsonify({
                    "status": "ok",
                    "role": "club_admin",
                    "user_id": user_id,
                    "club_name": club_val,
                    "purpose": "club_admin",
                    "is_tv_monitor": False,
                    "session_token": club_token
                })

            conn.close()
            _clear_login_failure(user_id)
            session.clear()
            session['role'] = 'special'
            session['user_id'] = user_id
            session['club_name'] = club_val
            return jsonify({
                "status": "ok",
                "role": "special",
                "user_id": user_id,
                "club_name": club_val,
                "purpose": purpose_val,
                "is_tv_monitor": (purpose_val == 'tv_monitor')
            })

    # 3. 일반 사용자(당구대 태블릿 ID) 로그인 검증
    t_user = conn.execute("SELECT * FROM table_users WHERE user_id = ?", (user_id,)).fetchone()

    if t_user:
        db_pwd = t_user['password']
        matched = False
        if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
            matched = check_password_hash(db_pwd, password)
        else:
            matched = (db_pwd == password)

        if matched:
            existing_token = t_user['session_token'] if 'session_token' in t_user.keys() else ''
            existing_tokens = [t.strip() for t in str(existing_token or '').split(',') if t.strip()]
            allow_dup = _is_table_duplicate_login_allowed(conn)

            if existing_tokens and not allow_dup:
                conn.close()
                return jsonify({
                    "status": "error",
                    "message": f"현재 '{user_id}'(테이블 {t_user['table_no']}번)은 이미 다른 기기에서 사용 중입니다.\n\n게임 진행 중인 기기를 보호하기 위해 중복 접속이 차단되었습니다.\n기존 기기를 정상 로그아웃하거나 관리자에게 강제 종료를 요청하세요."
                }), 409

            new_token = str(uuid.uuid4())
            if allow_dup and existing_tokens:
                combined_tokens = (existing_tokens + [new_token])[-20:]
                stored_token_value = ','.join(combined_tokens)
            else:
                stored_token_value = new_token

            conn.execute("UPDATE table_users SET session_token = ? WHERE user_id = ?", (stored_token_value, user_id))
            conn.commit()

            user_keys = t_user.keys()
            c3_val = t_user['c3_count'] if 'c3_count' in user_keys and t_user['c3_count'] is not None else 1
            free_val = t_user['free_count'] if 'free_count' in user_keys and t_user['free_count'] is not None else 0

            conn.close()
            _clear_login_failure(user_id)
            session.clear()
            session['role'] = 'user'
            session['user_id'] = user_id

            return jsonify({
                "status": "ok",
                "role": "user",
                "user_id": user_id,
                "session_token": new_token,
                "club_name": t_user['club_name'],
                "table_no": t_user['table_no'],
                "game_rule": t_user['game_rule'] or '2p_4ball_1cushion',
                "cushion_config": {
                    "c3": c3_val,
                    "free": free_val
                }
            })

    conn.close()
    _record_login_failure(user_id)
    return jsonify({"status": "error", "message": "아이디 또는 비밀번호가 일치하지 않습니다."}), 401


@auth_bp.route('/api/system/check_session', methods=['POST'])
def check_session():
    """
    세션 유효성 검사 및 관리자 원격 보정(remote_adjust) 역동기화 API
    - 시스템 관리자(admin) / 동호회 운영자(club_admin): DB 토큰 및 만료 시각 검증
    - 당구대(user): 3초 주기 Heartbeat 검증 + 원격 보정 발생 시 최신 테이블 상태(live_sync) 반환
    """
    req = request.get_json(force=True)
    user_id = req.get('user_id', '').strip()
    session_token = req.get('session_token', '').strip()
    role = req.get('role', 'user')

    if role in ('admin', 'club_admin'):
        ctx = get_request_auth_context(session_token)
        if ctx['valid'] and ctx['role'] == role:
            return jsonify({
                "valid": True,
                "role": ctx['role'],
                "club_name": ctx['club_name']
            })
        return jsonify({
            "valid": False,
            "message": "세션이 만료되었거나 유효하지 않습니다. 다시 로그인해주세요."
        }), 401

    if role == 'special':
        return jsonify({"valid": True})

    if not user_id or not session_token:
        return jsonify({"valid": False, "message": "세션 정보가 없습니다."}), 401

    conn = get_db_connection()
    user = conn.execute(
        "SELECT club_name, table_no, session_token FROM table_users WHERE user_id = ?",
        (user_id,)
    ).fetchone()

    if not user:
        conn.close()
        return jsonify({"valid": False, "message": "존재하지 않는 사용자 계정입니다."}), 404

    active_tokens = [t.strip() for t in str(user['session_token'] or '').split(',') if t.strip()]
    if not active_tokens or session_token not in active_tokens:
        conn.close()
        return jsonify({
            "valid": False,
            "message": "관리자에 의해 해당 당구대의 경기 및 접속이 강제 종료되었습니다."
        }), 401

    live_sync_payload = None
    try:
        adj_row = conn.execute(
            "SELECT value FROM system_config WHERE key = ?",
            (f"remote_adjust_sync:{user['club_name']}:{user['table_no']}",)
        ).fetchone()
        if adj_row and adj_row['value']:
            live_row = conn.execute(
                "SELECT * FROM club_live_tables WHERE club_name = ? AND table_no = ? AND status = 'playing'",
                (user['club_name'], user['table_no'])
            ).fetchone()
            if live_row:
                live_sync_payload = {
                    "adjust_token": str(adj_row['value']),
                    "club_name": live_row['club_name'],
                    "table_no": live_row['table_no'],
                    "inning": live_row['inning'],
                    "turn": live_row['turn'],
                    "p1_score": live_row['p1_score'],
                    "p2_score": live_row['p2_score'],
                    "p3_score": live_row['p3_score'],
                    "p4_score": live_row['p4_score']
                }
    except sqlite3.OperationalError:
        pass

    conn.close()
    resp = {"valid": True}
    if live_sync_payload:
        resp["live_sync"] = live_sync_payload
    return jsonify(resp)


@auth_bp.route('/api/system/logout', methods=['POST'])
def system_logout():
    """
    시스템 로그아웃 API
    - 관리자/동호회 운영자 로그아웃 시 DB 토큰 폐기 및 Flask 세션 초기화
    - 당구대 사용자 로그아웃 시 해당 기기 토큰만 제거하고, 남은 기기가 없을 때 라이브 상태를 'finished'로 전환
    """
    req = request.get_json(silent=True) or {}
    user_id = req.get('user_id', '').strip()
    session_token = req.get('session_token', '').strip()
    role = req.get('role', '').strip()

    admin_tok = session_token if role in ('admin', 'club_admin') else extract_admin_token()
    if admin_tok:
        revoke_admin_session_token(admin_tok)

    if user_id and session_token and role not in ('admin', 'club_admin'):
        conn = get_db_connection()
        t_user = conn.execute(
            "SELECT club_name, table_no, session_token FROM table_users WHERE user_id = ?",
            (user_id,)
        ).fetchone()
        if t_user:
            existing_tokens = [t.strip() for t in str(t_user['session_token'] or '').split(',') if t.strip()]
            if session_token in existing_tokens:
                remaining_tokens = [t for t in existing_tokens if t != session_token]
                new_token_str = ','.join(remaining_tokens)
                conn.execute(
                    "UPDATE table_users SET session_token = ? WHERE user_id = ?",
                    (new_token_str, user_id)
                )
                if not remaining_tokens:
                    conn.execute(
                        "UPDATE club_live_tables SET status = 'finished' WHERE club_name = ? AND table_no = ?",
                        (t_user['club_name'], t_user['table_no'])
                    )
        conn.commit()
        conn.close()

    session.clear()
    return jsonify({"status": "ok"})


@auth_bp.route('/api/system/admins', methods=['GET'])
@admin_required
def list_system_admins():
    """등록된 최고 시스템 관리자 목록 및 초기 비밀번호('0031') 사용 여부 조회 API"""
    conn = get_db_connection()
    rows = conn.execute("SELECT admin_id, password FROM admins ORDER BY admin_id ASC").fetchall()
    conn.close()

    admins_list = []
    for r in rows:
        pwd_val = r['password'] or ''
        is_default = False
        if pwd_val.startswith('pbkdf2:') or pwd_val.startswith('scrypt:'):
            is_default = check_password_hash(pwd_val, '0031')
        else:
            is_default = (pwd_val == '0031')
        admins_list.append({
            "admin_id": r['admin_id'],
            "is_default_password": is_default
        })

    return jsonify({"status": "ok", "admins": admins_list})


@auth_bp.route('/api/system/admins/<admin_id>', methods=['DELETE'])
@admin_required
def delete_system_admin(admin_id):
    """최고 시스템 관리자 계정 삭제 API (최소 1개 계정은 유지)"""
    target_id = (admin_id or '').strip()
    if not target_id:
        return jsonify({"status": "error", "message": "삭제할 관리자 ID가 필요합니다."}), 400

    conn = get_db_connection()
    cnt = conn.execute("SELECT COUNT(*) AS cnt FROM admins").fetchone()['cnt']
    if cnt <= 1:
        conn.close()
        return jsonify({"status": "error", "message": "최소 1개의 시스템 관리자 계정은 남겨두어야 합니다."}), 400

    target_row = conn.execute("SELECT admin_id FROM admins WHERE admin_id = ?", (target_id,)).fetchone()
    if not target_row:
        conn.close()
        return jsonify({"status": "error", "message": "해당 관리자 계정을 찾을 수 없습니다."}), 404

    conn.execute("DELETE FROM admins WHERE admin_id = ?", (target_id,))
    conn.execute("DELETE FROM admin_sessions WHERE admin_id = ? AND role = 'admin'", (target_id,))
    conn.commit()
    conn.close()

    return jsonify({"status": "ok", "message": f"'{target_id}' 관리자 계정이 삭제되었습니다."})


@auth_bp.route('/api/system/admin/update', methods=['POST'])
@admin_required
def update_system_admin():
    """시스템 관리자 계정 ID 및 비밀번호 추가/변경 API (시스템 관리자 인증 필수)"""
    req = request.get_json(force=True)
    new_id = req.get('admin_id', '').strip()
    new_pwd = req.get('admin_password', '').strip()

    if not new_id or not new_pwd:
        return jsonify({"status": "error", "message": "관리자 ID와 비밀번호를 모두 입력하세요."}), 400

    new_pwd_hash = generate_password_hash(new_pwd)

    conn = get_db_connection()
    conn.execute("INSERT OR REPLACE INTO admins (admin_id, password) VALUES (?, ?)", (new_id, new_pwd_hash))
    if new_id in ('admin', 'jungjg'):
        conn.execute("INSERT OR REPLACE INTO system_config (key, value) VALUES ('admin_password', ?)", (new_pwd_hash,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@auth_bp.route('/api/system_config', methods=['GET', 'POST'])
@auth_bp.route('/api/system/config', methods=['GET', 'POST'])
def handle_system_config():
    """
    시스템 환경설정 조회(GET: 전체 클라이언트 허용) 및 저장(POST: 시스템 관리자 인증 필수)
    - 민감 내부 키(flask_secret_key, admin_password, gemini_api_key, remote_adjust_sync:*)는 GET 응답에서 제외합니다.
    """
    if request.method == 'GET':
        conn = get_db_connection()
        rows = conn.execute("SELECT key, value FROM system_config").fetchall()
        conn.close()
        hidden_keys = {'flask_secret_key', 'admin_password', 'gemini_api_key'}
        cfg = {
            r['key']: r['value']
            for r in rows
            if r['key'] not in hidden_keys and not str(r['key']).startswith('remote_adjust_sync:')
        }
        return jsonify(cfg)

    if not is_valid_admin_request():
        return jsonify({
            "status": "error",
            "message": "시스템 관리자 인증이 필요하거나 세션이 만료되었습니다. 다시 로그인해주세요."
        }), 401

    req = request.get_json(force=True)
    conn = get_db_connection()
    for k, v in req.items():
        if k in ('flask_secret_key', 'gemini_api_key') or str(k).startswith('remote_adjust_sync:'):
            continue
        conn.execute("INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)", (k, str(v)))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@auth_bp.route('/api/admin/reset_all', methods=['POST'])
@auth_bp.route('/api/reset_all', methods=['POST'])
@admin_required
def reset_all_data():
    """전체 데이터 초기화 (모든 선수, 전적, 계정, 출석·회비·영수증 품목 데이터, 운영자 세션 및 영수증 이미지 삭제 후 기본 동호회 생성 - 시스템 관리자 인증 필수)"""
    conn = get_db_connection()
    conn.execute('DELETE FROM players')
    conn.execute('DELETE FROM clubs')
    conn.execute('DELETE FROM table_users')
    conn.execute('DELETE FROM tournament_state')
    conn.execute('DELETE FROM club_match_history')
    conn.execute('DELETE FROM club_live_tables')
    conn.execute('DELETE FROM match_detailed_history')
    conn.execute('DELETE FROM special_users')
    conn.execute('DELETE FROM player_handicap_history')
    for extra_tbl in (
        'player_name_history',
        'club_attendance',
        'club_meeting_dates',
        'club_fee_ledger_items',
        'club_fee_ledger',
    ):
        try:
            conn.execute(f'DELETE FROM {extra_tbl}')
        except sqlite3.OperationalError:
            pass
    try:
        conn.execute("DELETE FROM admin_sessions WHERE role = 'club_admin'")
    except sqlite3.OperationalError:
        pass
    try:
        conn.execute("DELETE FROM system_config WHERE key LIKE 'remote_adjust_sync:%'")
    except sqlite3.OperationalError:
        pass
    conn.execute("INSERT OR IGNORE INTO clubs (name) VALUES ('광주당구모임')")
    conn.commit()
    conn.close()

    project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for receipts_dir in (
        os.path.join(project_root, 'uploads', 'receipts'),
        os.path.join(project_root, 'static', 'uploads', 'receipts'),
    ):
        if os.path.isdir(receipts_dir):
            for fname in os.listdir(receipts_dir):
                fpath = os.path.join(receipts_dir, fname)
                if os.path.isfile(fpath):
                    try:
                        os.remove(fpath)
                    except OSError:
                        pass

    return jsonify({"status": "ok"})


@auth_bp.route('/api/admin/backup_db', methods=['GET'])
@auth_bp.route('/api/backup', methods=['GET'])
@admin_required
def backup_db():
    """WAL 모드에서도 최신 쓰기 유실 없이 일관된 billiards.db 스냅샷을 생성하여 다운로드하는 API (시스템 관리자 인증 필수)"""
    utc_now = datetime.now(timezone.utc)
    kst_now = utc_now.astimezone(timezone(timedelta(hours=9))).strftime('%Y%m%d_%H%M%S')
    filename = f"billiards_backup_{kst_now}.db"

    with tempfile.TemporaryDirectory() as tmp_dir:
        snapshot_path = os.path.join(tmp_dir, 'snapshot.db')
        src_conn = sqlite3.connect(DB_PATH, timeout=15.0)
        dst_conn = sqlite3.connect(snapshot_path)
        try:
            src_conn.backup(dst_conn)
        finally:
            dst_conn.close()
            src_conn.close()

        with open(snapshot_path, 'rb') as sf:
            db_bytes = sf.read()

    return send_file(
        io.BytesIO(db_bytes),
        mimetype='application/x-sqlite3',
        as_attachment=True,
        download_name=filename
    )


@auth_bp.route('/api/admin/restore_db', methods=['POST'])
@auth_bp.route('/api/restore', methods=['POST'])
@admin_required
def restore_db():
    """업로드된 .db 파일 헤더·필수 테이블·무결성 검증 후 WAL 정리 및 원자적 DB 복원 API (시스템 관리자 인증 필수)"""
    file = request.files.get('db_file') or request.files.get('backup_file')
    if not file:
        return jsonify({"status": "error", "message": "파일이 전송되지 않았습니다."}), 400

    if not file.filename.lower().endswith('.db'):
        return jsonify({"status": "error", "message": "올바른 .db 파일이 아닙니다."}), 400

    temp_path = f"{DB_PATH}.restore_temp_{os.getpid()}"
    file.save(temp_path)

    try:
        with open(temp_path, 'rb') as hf:
            header = hf.read(16)
        if header != b'SQLite format 3\x00':
            if os.path.exists(temp_path):
                os.remove(temp_path)
            return jsonify({"status": "error", "message": "유효한 SQLite 데이터베이스 파일이 아닙니다."}), 400

        test_conn = sqlite3.connect(temp_path)
        cur = test_conn.cursor()
        integrity_row = cur.execute("PRAGMA integrity_check").fetchone()
        if not integrity_row or integrity_row[0] != 'ok':
            test_conn.close()
            if os.path.exists(temp_path):
                os.remove(temp_path)
            return jsonify({"status": "error", "message": "손상된 SQLite 데이터베이스 파일입니다."}), 400

        cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
        tables = [t[0] for t in cur.fetchall()]
        test_conn.close()

        required = ['admins', 'clubs', 'players', 'table_users']
        for r in required:
            if r not in tables:
                if os.path.exists(temp_path):
                    os.remove(temp_path)
                return jsonify({"status": "error", "message": f"필수 테이블({r})이 없는 비정상 DB 파일입니다."}), 400

        for suffix in ('-wal', '-shm'):
            wal_path = DB_PATH + suffix
            if os.path.exists(wal_path):
                try:
                    os.remove(wal_path)
                except OSError:
                    pass

        os.replace(temp_path, DB_PATH)
        init_db()

        return jsonify({"status": "ok"})
    except Exception as e:
        if os.path.exists(temp_path):
            os.remove(temp_path)
        return jsonify({"status": "error", "message": f"DB 복원 실패: {str(e)}"}), 500