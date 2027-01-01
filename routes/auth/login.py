# routes/auth/login.py
# -*- coding: utf-8 -*-
# routes/auth_routes.py(941줄)에서 분할: 로그인·세션 확인·로그아웃. 로직 변경 없음.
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

from . import auth_bp
from .tokens import (  # noqa: F401
    ADMIN_SESSION_TTL_HOURS,
    LOGIN_MAX_ATTEMPTS,
    LOGIN_LOCKOUT_SECONDS,
    _normalize_club_str,
    _get_client_ip,
    _check_login_rate_limit,
    _record_login_failure,
    _clear_login_failure,
    create_admin_session_token,
    revoke_admin_session_token,
    extract_admin_token,
    get_request_auth_context,
    get_table_user_auth_context,
    is_valid_table_user_request,
    is_valid_admin_request,
    is_authorized_for_club,
    admin_required,
    club_or_admin_required,
    table_or_club_or_admin_required,
    _is_table_duplicate_login_allowed,
)
from .tokens import (
    hash_token_for_storage,
    password_must_change,
    table_token_expiry_str,
    is_table_token_expired,
    ensure_table_token_expiry_column,
    verify_table_token,
    remove_table_token,
    log_security_event,
)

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
        log_security_event('login_blocked_lockout', user_id=user_id, remain_seconds=lock_remain)
        mins, secs = divmod(lock_remain, 60)
        wait_label = f"{mins}분 {secs}초" if mins > 0 else f"{secs}초"
        return jsonify({
            "status": "error",
            "message": f"로그인 연속 실패 한도를 초과했습니다. 보안 보호를 위해 {wait_label} 후 다시 시도해주세요."
        }), 429

    conn = get_db_connection()

    # 1. 시스템 관리자 로그인 검증
    # must_change_password 컬럼이 없는 구버전 DB에서도 로그인이 깨지지 않게 방어한다.
    try:
        admin_user = conn.execute(
            "SELECT password, COALESCE(must_change_password, 0) AS must_change_password "
            "FROM admins WHERE admin_id = ?", (user_id,)
        ).fetchone()
        admin_must_change_flag = admin_user['must_change_password'] if admin_user else 0
    except sqlite3.OperationalError:
        admin_user = conn.execute("SELECT password FROM admins WHERE admin_id = ?", (user_id,)).fetchone()
        admin_must_change_flag = 0
    is_admin_matched = False

    if admin_user:
        db_pwd = admin_user['password']
        if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
            is_admin_matched = check_password_hash(db_pwd, password)
        else:
            # 평문 저장 비밀번호로는 로그인 불가. init_db의 마이그레이션이
            # 기존 평문을 해시로 전환하므로 정상 계정은 여기까지 오지 않는다.
            is_admin_matched = False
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
                    # 평문 저장 비밀번호로는 로그인 불가 (마이그레이션 대상).
                    is_admin_matched = False

    if is_admin_matched:
        conn.close()
        _clear_login_failure(user_id)
        admin_token = create_admin_session_token(user_id, role='admin', club_name='')
        session.clear()
        session['role'] = 'admin'
        session['user_id'] = user_id
        session['club_name'] = ''
        session['admin_token'] = admin_token
        # 초기/기본/짧은 비밀번호여도 로그인은 허용하고(현 관리자 잠금 방지)
        # 변경 필요 신호만 응답에 실어 보낸다. UI가 이 필드를 읽어 변경
        # 화면으로 안내해야 하며, 세션 복원 시에도 유지하려면 UI가 함께
        # 저장해야 한다. (must_change는 호환용 별칭)
        must_change = password_must_change(password, admin_must_change_flag)
        log_security_event('login_success', user_id=user_id, role='admin', must_change_password=must_change)
        return jsonify({
            "status": "ok",
            "role": "admin",
            "user_id": user_id,
            "session_token": admin_token,
            "must_change_password": must_change,
            "must_change": must_change
        })

    # 2. 특수목적 사용자(동호회 전용 운영·관리 ID / 동호회별 TV 모니터링 ID) 로그인 검증
    s_user = conn.execute("SELECT * FROM special_users WHERE user_id = ?", (user_id,)).fetchone()
    if s_user:
        db_pwd = s_user['password']
        matched = False
        if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
            matched = check_password_hash(db_pwd, password)
        # 평문 저장 비밀번호로는 로그인 불가. init_db의 마이그레이션이
        # 기존 평문을 해시로 전환하므로 정상 계정은 여기까지 오지 않는다.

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
                must_change = password_must_change(password)
                log_security_event('login_success', user_id=user_id, role='club_admin', club_name=club_val)
                return jsonify({
                    "status": "ok",
                    "role": "club_admin",
                    "user_id": user_id,
                    "club_name": club_val,
                    "purpose": "club_admin",
                    "is_tv_monitor": False,
                    "session_token": club_token,
                    "must_change_password": must_change,
                    "must_change": must_change
                })

            conn.close()
            _clear_login_failure(user_id)
            log_security_event('login_success', user_id=user_id, role='special', club_name=club_val, purpose=purpose_val)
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
        # 평문 저장 비밀번호로는 로그인 불가. init_db의 마이그레이션이
        # 기존 평문을 해시로 전환하므로 정상 계정은 여기까지 오지 않는다.

        if matched:
            has_expiry_col = ensure_table_token_expiry_column(conn)
            existing_token = t_user['session_token'] if 'session_token' in t_user.keys() else ''
            existing_tokens = [t.strip() for t in str(existing_token or '').split(',') if t.strip()]
            existing_expiry = (
                t_user['session_token_expires_at']
                if 'session_token_expires_at' in t_user.keys() else None
            )
            # 만료된 토큰은 사용 중으로 보지 않는다 (중복 로그인 차단 해제).
            # 만료 시각이 없는 레거시 토큰은 아직 유효한 것으로 본다.
            if existing_tokens and is_table_token_expired(existing_expiry):
                existing_tokens = []
            allow_dup = _is_table_duplicate_login_allowed(conn)

            if existing_tokens and not allow_dup:
                # 기기 인계: 기존 기기가 무응답(60초 이상 heartbeat 없음)이면
                # 즉시 토큰을 교체해 로그인하고, 살아 있으면 인계 요청을 만들어
                # 기존 기기/관리자 승인을 기다린다. 경기 상태는 건드리지 않는다.
                from routes.recovery_routes import (
                    create_handover_request, device_last_seen_stale,
                    ensure_recovery_schema, _issue_table_login,
                )
                ensure_recovery_schema(conn)
                last_seen = (t_user['last_seen_at']
                             if 'last_seen_at' in t_user.keys() else None)
                if device_last_seen_stale(last_seen):
                    payload = _issue_table_login(conn, t_user, 'no_response')
                    conn.commit()
                    conn.close()
                    _clear_login_failure(user_id)
                    session.clear()
                    session['role'] = 'user'
                    session['user_id'] = user_id
                    return jsonify(payload)
                handover = create_handover_request(conn, t_user)
                conn.commit()
                log_security_event('login_duplicate_handover_requested',
                                   user_id=user_id, role='user')
                conn.close()
                return jsonify({
                    "status": "handover_pending",
                    "message": f"현재 '{user_id}'(테이블 {t_user['table_no']}번)은 이미 다른 기기에서 사용 중입니다.\n\n기기 인계 요청을 보냈습니다. 기존 기기에서 승인하거나 관리자가 승인하면 자동으로 로그인됩니다. 기존 기기가 응답하지 않으면 60초 뒤 자동 인계됩니다.",
                    "handover": handover,
                }), 409
            new_token = secrets.token_urlsafe(32)
            if allow_dup and existing_tokens:
                # 기존 레거시 평문 항목도 이 시점에 해시로 이관한다.
                combined_tokens = (
                    [e if e.startswith('sha256:') else hash_token_for_storage(e) for e in existing_tokens]
                    + [hash_token_for_storage(new_token)]
                )[-20:]
                stored_token_value = ','.join(combined_tokens)
            else:
                stored_token_value = hash_token_for_storage(new_token)

            if has_expiry_col:
                conn.execute(
                    "UPDATE table_users SET session_token = ?, session_token_expires_at = ? WHERE user_id = ?",
                    (stored_token_value, table_token_expiry_str(), user_id)
                )
            else:
                conn.execute("UPDATE table_users SET session_token = ? WHERE user_id = ?", (stored_token_value, user_id))
            try:
                from routes.recovery_routes import ensure_recovery_schema, _fmt, _utc_now
                ensure_recovery_schema(conn)
                conn.execute(
                    "UPDATE table_users SET last_seen_at = ? WHERE user_id = ?",
                    (_fmt(_utc_now()), user_id))
                conn.commit()
            except Exception:
                pass

            user_keys = t_user.keys()
            c3_val = t_user['c3_count'] if 'c3_count' in user_keys and t_user['c3_count'] is not None else 1
            free_val = t_user['free_count'] if 'free_count' in user_keys and t_user['free_count'] is not None else 0

            conn.close()
            _clear_login_failure(user_id)
            log_security_event('login_success', user_id=user_id, role='user', club_name=t_user['club_name'])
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
    log_security_event('login_failure', user_id=user_id)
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
        "SELECT club_name, table_no FROM table_users WHERE user_id = ?",
        (user_id,)
    ).fetchone()

    if not user:
        conn.close()
        return jsonify({"valid": False, "message": "존재하지 않는 사용자 계정입니다."}), 404

    # 해시/레거시 이중 검증 + 만료 유예·갱신·정리는 verify_table_token이 담당한다.
    table_ctx = verify_table_token(user_id, session_token, conn=conn)
    if not table_ctx['valid']:
        conn.close()
        if table_ctx.get('expired'):
            return jsonify({
                "valid": False,
                "message": "세션이 만료되었습니다. 다시 로그인해주세요."
            }), 401
        return jsonify({
            "valid": False,
            "message": "접속이 종료되었습니다(강제 로그아웃 또는 기기 인계). 진행 중인 경기는 서버에 보관되어 있어 다시 로그인하면 복원할 수 있습니다.",
            "reason": "forced_logout_or_handover"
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
                    "p4_score": live_row['p4_score'],
                    "p5_score": live_row['p5_score'] if 'p5_score' in live_row.keys() else 0,
                    "p6_score": live_row['p6_score'] if 'p6_score' in live_row.keys() else 0
                }
    except sqlite3.OperationalError:
        pass

    handover_payload = None
    try:
        from routes.recovery_routes import (
            ensure_recovery_schema, pending_handover_for_user, _fmt, _parse, _utc_now,
        )
        ensure_recovery_schema(conn)
        now = _utc_now()
        seen_row = conn.execute(
            "SELECT last_seen_at FROM table_users WHERE user_id = ?", (user_id,)
        ).fetchone()
        last_seen = _parse(seen_row['last_seen_at']) if seen_row else None
        if last_seen is None or (now - last_seen).total_seconds() >= 10:
            conn.execute(
                "UPDATE table_users SET last_seen_at = ? WHERE user_id = ?",
                (_fmt(now), user_id))
            conn.commit()
        pending = pending_handover_for_user(conn, user_id)
        if pending:
            handover_payload = {
                "request_id": pending['id'],
                "requested_at": pending['requested_at'],
            }
    except Exception:
        pass

    conn.close()
    resp = {"valid": True}
    if live_sync_payload:
        resp["live_sync"] = live_sync_payload
    if handover_payload:
        resp["handover_pending"] = handover_payload
    return jsonify(resp)


@auth_bp.route('/api/system/logout', methods=['POST'])
def system_logout():
    """
    시스템 로그아웃 API
    - 관리자/동호회 운영자 로그아웃 시 DB 토큰 폐기 및 Flask 세션 초기화
    - 당구대 사용자 로그아웃 시 해당 기기 토큰만 제거한다. 경기 종료와
      분리되어 라이브 상태·서버 스냅샷은 유지되며, 다시 로그인하면 복원된다.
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
        remove_table_token(conn, user_id, session_token)
        conn.commit()
        conn.close()

    log_security_event('logout', user_id=user_id, role=role)
    session.clear()
    return jsonify({"status": "ok"})
