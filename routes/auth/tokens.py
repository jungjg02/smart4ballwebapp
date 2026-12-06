# routes/auth/tokens.py
# -*- coding: utf-8 -*-
# routes/auth_routes.py(941줄)에서 분할: 토큰·인증 컨텍스트·데코레이터·속도제한. 로직 변경 없음.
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
