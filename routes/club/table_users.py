# routes/club/table_users.py
# -*- coding: utf-8 -*-
"""당구대 태블릿 사용자 ID (Table Users) 관리 API — 원본 routes/club_routes.py §2에서 이동 (로직 변경 없음)."""

from flask import request, jsonify
from database import get_db_connection
import sqlite3
from werkzeug.security import generate_password_hash

from routes.club import club_bp

try:
    from routes.auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )

# =========================================================================
# 2. 당구대 태블릿 사용자 ID (Table Users) 관리 API
# =========================================================================

@club_bp.route('/api/table_users', methods=['GET'])
def get_table_users():
    """당구대 계정 목록 및 실시간 경기 진행/로그인 상태 조회.

    응답 최소화: 계정 식별 정보(id·user_id)와 로그인 상태(is_logged_in)는
    시스템 관리자, 또는 본인 동호회 범위인 동호회 운영자에게만 내려준다.
    비로그인·태블릿 요청에는 점수판 시작에 필요한 동호회·테이블·룰·쿠션
    설정과 경기 진행 여부만 내려준다(로그인 ID 열거 방지).
    비밀번호·세션 토큰은 어느 경우에도 포함하지 않는다.
    """
    ctx = get_request_auth_context()
    conn = get_db_connection()

    if ctx['valid'] and ctx['role'] == 'club_admin' and ctx['club_name']:
        users = conn.execute('''
            SELECT u.id, u.user_id, u.club_name, u.table_no, u.game_rule,
                   COALESCE(u.c3_count, 1) AS c3_count,
                   COALESCE(u.free_count, 0) AS free_count,
                   CASE WHEN u.session_token IS NOT NULL AND u.session_token != '' THEN 1 ELSE 0 END AS is_logged_in,
                   CASE WHEN lt.status = 'playing' THEN 1 ELSE 0 END AS is_playing
            FROM table_users u
            LEFT JOIN club_live_tables lt
              ON lt.club_name = u.club_name
             AND lt.table_no = u.table_no
             AND lt.status = 'playing'
            WHERE u.club_name = ?
            ORDER BY u.table_no ASC, u.user_id ASC
        ''', (ctx['club_name'],)).fetchall()
    else:
        users = conn.execute('''
            SELECT u.id, u.user_id, u.club_name, u.table_no, u.game_rule,
                   COALESCE(u.c3_count, 1) AS c3_count,
                   COALESCE(u.free_count, 0) AS free_count,
                   CASE WHEN u.session_token IS NOT NULL AND u.session_token != '' THEN 1 ELSE 0 END AS is_logged_in,
                   CASE WHEN lt.status = 'playing' THEN 1 ELSE 0 END AS is_playing
            FROM table_users u
            LEFT JOIN club_live_tables lt
              ON lt.club_name = u.club_name
             AND lt.table_no = u.table_no
             AND lt.status = 'playing'
            ORDER BY u.user_id ASC
        ''').fetchall()
    conn.close()

    result = []
    for u in users:
        d = dict(u)
        d['is_logged_in'] = bool(d['is_logged_in'])
        d['is_playing'] = bool(d['is_playing'])
        # 관리자 전체, 동호회 운영자는 본인 동호회 행만 식별 정보 포함
        row_privileged = bool(ctx['valid'] and (
            ctx['role'] == 'admin'
            or (ctx['role'] == 'club_admin' and ctx['club_name']
                and d.get('club_name') == ctx['club_name'])))
        if not row_privileged:
            for sensitive in ('id', 'user_id', 'is_logged_in'):
                d.pop(sensitive, None)
        result.append(d)

    return jsonify(result)


@club_bp.route('/api/table_users', methods=['POST'])
@club_bp.route('/api/table_users/add', methods=['POST'])
@club_or_admin_required
def add_table_user():
    """당구대 전용 태블릿 계정 등록 API"""
    req = request.get_json(force=True)
    user_id = req.get('user_id', '').strip()
    password = req.get('password', '').strip()
    club_name = req.get('club_name', '').strip()
    table_no = req.get('table_no')
    game_rule = req.get('game_rule', '2p_4ball_1cushion')
    c3_count = req.get('c3_count', 1)
    free_count = req.get('free_count', 0)

    cushion_cfg = req.get('cushion_config')
    if cushion_cfg and isinstance(cushion_cfg, dict):
        if 'c3' in cushion_cfg:
            c3_count = cushion_cfg['c3']
        if 'free' in cushion_cfg:
            free_count = cushion_cfg['free']

    if password and len(password) < 8:
        return jsonify({"status": "error", "message": "비밀번호는 8자 이상이어야 합니다."}), 400
    if not user_id or not password or not club_name or table_no is None:
        return jsonify({"status": "error", "message": "모든 필드를 입력해주세요."}), 400

    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대 계정만 추가할 수 있습니다."}), 403

    pwd_hash = generate_password_hash(password)

    conn = get_db_connection()
    try:
        conn.execute('''
            INSERT INTO table_users (user_id, password, club_name, table_no, game_rule, c3_count, free_count)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', (user_id, pwd_hash, club_name, table_no, game_rule, c3_count, free_count))
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"status": "error", "message": "이미 존재하는 아이디입니다."}), 400
    conn.close()

    return jsonify({"status": "ok"})


@club_bp.route('/api/table_users/<int:user_id>', methods=['PUT'])
@club_bp.route('/api/table_users/update/<int:user_id>', methods=['POST'])
@club_or_admin_required
def update_table_user(user_id):
    """당구대 계정 정보 수정 API"""
    req = request.get_json(force=True)
    club_name = req.get('club_name', '').strip()
    table_no = req.get('table_no')
    game_rule = req.get('game_rule')
    password = req.get('password', '').strip()
    c3_count = req.get('c3_count')
    free_count = req.get('free_count')

    cushion_cfg = req.get('cushion_config')
    if cushion_cfg and isinstance(cushion_cfg, dict):
        if 'c3' in cushion_cfg:
            c3_count = cushion_cfg['c3']
        if 'free' in cushion_cfg:
            free_count = cushion_cfg['free']

    conn = get_db_connection()
    existing_user = conn.execute("SELECT club_name FROM table_users WHERE id = ?", (user_id,)).fetchone()
    if not existing_user:
        conn.close()
        return jsonify({"status": "error", "message": "당구대 계정을 찾을 수 없습니다."}), 404

    target_club = club_name or existing_user['club_name']
    if not is_authorized_for_club(existing_user['club_name']) or not is_authorized_for_club(target_club):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대 계정만 수정할 수 있습니다."}), 403

    if password and len(password) < 8:
        return jsonify({"status": "error", "message": "비밀번호는 8자 이상이어야 합니다."}), 400
    if password:
        pwd_hash = generate_password_hash(password)
        conn.execute('''
            UPDATE table_users
            SET club_name = ?, table_no = ?, game_rule = ?, password = ?, c3_count = ?, free_count = ?
            WHERE id = ?
        ''', (target_club, table_no, game_rule, pwd_hash, c3_count, free_count, user_id))
    else:
        conn.execute('''
            UPDATE table_users
            SET club_name = ?, table_no = ?, game_rule = ?, c3_count = ?, free_count = ?
            WHERE id = ?
        ''', (target_club, table_no, game_rule, c3_count, free_count, user_id))
    conn.commit()
    conn.close()

    return jsonify({"status": "ok"})


@club_bp.route('/api/table_users/<int:user_id>', methods=['DELETE'])
@club_bp.route('/api/table_users/delete/<int:user_id>', methods=['POST'])
@club_or_admin_required
def delete_table_user(user_id):
    """당구대 계정 삭제 API"""
    conn = get_db_connection()
    existing_user = conn.execute("SELECT club_name FROM table_users WHERE id = ?", (user_id,)).fetchone()
    if not existing_user:
        conn.close()
        return jsonify({"status": "error", "message": "당구대 계정을 찾을 수 없습니다."}), 404

    if not is_authorized_for_club(existing_user['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대 계정만 삭제할 수 있습니다."}), 403

    conn.execute("DELETE FROM table_users WHERE id = ?", (user_id,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/api/table_users/force_logout/<int:user_id>', methods=['POST'])
@club_or_admin_required
def force_logout_table_user(user_id):
    """강제 로그아웃: 기기 토큰만 회수한다. 진행 중인 경기·서버 스냅샷은
    유지되어 다시 로그인하면 복원된다 (경기 종료와 분리)."""
    conn = get_db_connection()
    user = conn.execute("SELECT user_id, club_name, table_no FROM table_users WHERE id = ?", (user_id,)).fetchone()
    if not user:
        conn.close()
        return jsonify({"status": "error", "message": "당구대 계정을 찾을 수 없습니다."}), 404
    if not is_authorized_for_club(user['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대만 강제 로그아웃할 수 있습니다."}), 403
    conn.execute("UPDATE table_users SET session_token='', session_token_expires_at=NULL WHERE id = ?", (user_id,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "match_preserved": True})


@club_bp.route('/api/table_users/force_terminate/<int:user_id>', methods=['POST'])
@club_or_admin_required
def force_terminate_table_user(user_id):
    """경기 강제 종료: 토큰 회수 + 라이브 종료 + 스냅샷 폐기.
    단순 접속 차단만 필요하면 force_logout을 쓴다."""
    conn = get_db_connection()
    user = conn.execute("SELECT user_id, club_name, table_no FROM table_users WHERE id = ?", (user_id,)).fetchone()

    if not user:
        conn.close()
        return jsonify({"status": "error", "message": "당구대 계정을 찾을 수 없습니다."}), 404

    if not is_authorized_for_club(user['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대만 강제 종료할 수 있습니다."}), 403

    conn.execute("UPDATE table_users SET session_token = '' WHERE id = ?", (user_id,))
    try:
        conn.execute(
            "UPDATE club_live_tables SET status = 'finished', snapshot_json = '', "
            "snapshot_rev = snapshot_rev + 1, match_session_id = '' "
            "WHERE club_name = ? AND table_no = ?",
            (user['club_name'], user['table_no'])
        )
    except Exception:
        conn.execute(
            "UPDATE club_live_tables SET status = 'finished' WHERE club_name = ? AND table_no = ?",
            (user['club_name'], user['table_no'])
        )
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/api/table_users/bulk_logout_idle', methods=['POST'])
@club_or_admin_required
def bulk_logout_idle_tables():
    """경기가 진행 중이지 않은 빈 당구대 일괄 로그아웃 API"""
    ctx = get_request_auth_context()
    req = request.get_json(silent=True) or {}
    req_club = (req.get('club_name') or '').strip()

    target_club = ctx['club_name'] if ctx['role'] == 'club_admin' else req_club

    conn = get_db_connection()
    if target_club:
        idle_users = conn.execute('''
            SELECT u.id, u.user_id, u.club_name, u.table_no
            FROM table_users u
            LEFT JOIN club_live_tables lt
              ON lt.club_name = u.club_name
             AND lt.table_no = u.table_no
             AND lt.status = 'playing'
            WHERE u.club_name = ?
              AND u.session_token IS NOT NULL AND u.session_token != ''
              AND lt.id IS NULL
        ''', (target_club,)).fetchall()
    else:
        idle_users = conn.execute('''
            SELECT u.id, u.user_id, u.club_name, u.table_no
            FROM table_users u
            LEFT JOIN club_live_tables lt
              ON lt.club_name = u.club_name
             AND lt.table_no = u.table_no
             AND lt.status = 'playing'
            WHERE u.session_token IS NOT NULL AND u.session_token != ''
              AND lt.id IS NULL
        ''').fetchall()

    count = len(idle_users)
    for u in idle_users:
        conn.execute("UPDATE table_users SET session_token = '' WHERE id = ?", (u['id'],))
        conn.execute(
            "UPDATE club_live_tables SET status = 'finished' WHERE club_name = ? AND table_no = ?",
            (u['club_name'], u['table_no'])
        )

    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "count": count})
