# routes/club_routes.py
# -*- coding: utf-8 -*-

from flask import Blueprint, request, jsonify, render_template, session, redirect, url_for
from database import get_db_connection, is_non_member_or_group_label
from datetime import datetime
import sqlite3
from werkzeug.security import generate_password_hash, check_password_hash

try:
    from routes.auth_routes import (
        admin_required,
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        admin_required,
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )

try:
    from routes.club_attendance_helpers import _remove_receipt_file
except ImportError:
    from club_attendance_helpers import _remove_receipt_file

club_bp = Blueprint('club_bp', __name__)


def _build_club_player_lookup(conn, club_name):
    """동호회 소속 회원의 고유번호 매핑(현재 이름·구 이름·고유번호 -> 현재 선수 id)을 구성합니다."""
    members = conn.execute(
        "SELECT id, name, handicap FROM players WHERE club = ? ORDER BY name ASC",
        (club_name,)
    ).fetchall()

    stats_by_pid = {}
    name_to_pid = {}
    for m in members:
        pid = int(m['id'])
        nm = str(m['name'] or '').strip()
        stats_by_pid[pid] = {
            "player_id": pid,
            "name": nm,
            "handicap": int(m['handicap'] or 100),
            "is_member": True,
            "matches": 0,
            "wins": 0,
            "losses": 0,
            "championships": 0,
            "total_score": 0,
            "total_innings": 0,
            "max_highrun": 0,
            "attendance_days": 0
        }
        if nm:
            name_to_pid[nm] = pid

    try:
        nh_rows = conn.execute(
            "SELECT player_id, old_name, new_name FROM player_name_history"
        ).fetchall()
        for nr in nh_rows:
            pid = int(nr['player_id'])
            if pid not in stats_by_pid:
                continue
            for cand in (nr['old_name'], nr['new_name']):
                c_nm = str(cand or '').strip()
                if c_nm and c_nm not in name_to_pid:
                    name_to_pid[c_nm] = pid
    except sqlite3.OperationalError:
        pass

    return stats_by_pid, name_to_pid


# =========================================================================
# 1. 동호회(Clubs) 관리 API
# =========================================================================

@club_bp.route('/api/clubs', methods=['GET'])
def get_clubs():
    """
    등록된 동호회 목록 조회 (비밀번호·관리자비밀번호 원본 은닉 + 기본 회비 + 출석/회비 ON·OFF 반환)
    - 동호회 전용 운영자(club_admin) 세션일 경우 본인 소속 동호회만 반환하여 타 동호회 노출 차단
    """
    ctx = get_request_auth_context()
    conn = get_db_connection()

    if ctx['valid'] and ctx['role'] == 'club_admin' and ctx['club_name']:
        clubs = conn.execute(
            "SELECT * FROM clubs WHERE name = ? ORDER BY id ASC",
            (ctx['club_name'],)
        ).fetchall()
    else:
        clubs = conn.execute("SELECT * FROM clubs ORDER BY id ASC").fetchall()
    conn.close()

    result = []
    for c in clubs:
        d = dict(c)
        d['has_password'] = bool(d.get('password') and str(d.get('password')).strip())
        d['default_fee'] = int(d.get('default_fee') if d.get('default_fee') is not None else 10000)
        d['attendance_enabled'] = bool(int(d.get('attendance_enabled') if d.get('attendance_enabled') is not None else 1))
        d['fee_enabled'] = bool(int(d.get('fee_enabled') if d.get('fee_enabled') is not None else 1))
        d.pop('password', None)
        d.pop('admin_password', None)
        result.append(d)

    return jsonify(result)


@club_bp.route('/api/clubs/verify_password', methods=['POST'])
@club_bp.route('/api/clubs/verify', methods=['POST'])
def verify_club_password():
    """동호회 접근 시 비밀번호 검증 API"""
    req = request.get_json(force=True)
    club_name = req.get('club_name') or req.get('name', '').strip()
    password = req.get('password', '').strip()

    conn = get_db_connection()
    club = conn.execute("SELECT password FROM clubs WHERE name = ?", (club_name,)).fetchone()
    conn.close()

    if not club:
        return jsonify({"status": "error", "valid": False, "message": "동호회를 찾을 수 없습니다."}), 404

    db_pwd = club['password'] or ''
    if not db_pwd:
        return jsonify({"status": "ok", "valid": True})

    if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
        matched = check_password_hash(db_pwd, password)
    else:
        matched = (db_pwd == password)

    if matched:
        return jsonify({"status": "ok", "valid": True})
    else:
        return jsonify({"status": "error", "valid": False, "message": "비밀번호가 일치하지 않습니다."}), 401


@club_bp.route('/api/clubs', methods=['POST'])
@club_bp.route('/api/clubs/add', methods=['POST'])
@admin_required
def add_club():
    """신규 동호회 등록 API (시스템 관리자 인증 필수 · 출석 관리·회비 관리 개별 ON/OFF 포함)"""
    req = request.get_json(force=True)
    name = req.get('name', '').strip()
    password = req.get('password', '').strip()
    try:
        default_fee = max(0, int(req.get('default_fee', 10000)))
    except (ValueError, TypeError):
        default_fee = 10000

    attendance_enabled = 1 if bool(req.get('attendance_enabled', True)) else 0
    fee_enabled = 1 if bool(req.get('fee_enabled', True)) else 0

    if not name:
        return jsonify({"status": "error", "message": "동호회 이름을 입력하세요."}), 400

    pwd_hash = generate_password_hash(password) if password else ''

    conn = get_db_connection()
    try:
        conn.execute(
            "INSERT INTO clubs (name, password, default_fee, attendance_enabled, fee_enabled) VALUES (?, ?, ?, ?, ?)",
            (name, pwd_hash, default_fee, attendance_enabled, fee_enabled)
        )
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"status": "error", "message": "이미 존재하는 동호회 이름입니다."}), 400
    conn.close()

    return jsonify({"status": "ok"})


@club_bp.route('/api/clubs/<int:club_id>', methods=['PUT'])
@club_bp.route('/api/clubs/update/<int:club_id>', methods=['POST'])
@club_or_admin_required
def update_club(club_id):
    """
    동호회 이름, 비밀번호, 기본 회비 및 출석/회비 관리 ON·OFF 수정
    """
    req = request.get_json(force=True)
    ctx = get_request_auth_context()

    conn = get_db_connection()
    old_club = conn.execute(
        "SELECT name, default_fee, COALESCE(attendance_enabled, 1) AS attendance_enabled, COALESCE(fee_enabled, 1) AS fee_enabled FROM clubs WHERE id = ?",
        (club_id,)
    ).fetchone()
    if not old_club:
        conn.close()
        return jsonify({"status": "error", "message": "동호회를 찾을 수 없습니다."}), 404

    old_name = old_club['name']
    if not is_authorized_for_club(old_name):
        conn.close()
        return jsonify({"status": "error", "message": "해당 동호회에 대한 수정 권한이 없습니다."}), 403

    name = req.get('name').strip() if req.get('name') is not None else old_name
    if not name:
        conn.close()
        return jsonify({"status": "error", "message": "동호회 이름을 입력하세요."}), 400

    if ctx['role'] == 'club_admin' and name != old_name:
        conn.close()
        return jsonify({"status": "error", "message": "동호회 이름 변경은 시스템 관리자만 수행할 수 있습니다."}), 403

    password = req.get('password')
    default_fee_raw = req.get('default_fee')

    try:
        new_fee = max(0, int(default_fee_raw)) if default_fee_raw is not None else int(old_club['default_fee'] or 10000)
    except (ValueError, TypeError):
        new_fee = int(old_club['default_fee'] or 10000)

    new_att_enabled = (1 if bool(req['attendance_enabled']) else 0) if 'attendance_enabled' in req and req['attendance_enabled'] is not None else int(old_club['attendance_enabled'])
    new_fee_enabled = (1 if bool(req['fee_enabled']) else 0) if 'fee_enabled' in req and req['fee_enabled'] is not None else int(old_club['fee_enabled'])

    try:
        if password is not None:
            pwd_hash = generate_password_hash(password) if password.strip() else ''
            conn.execute(
                "UPDATE clubs SET name = ?, password = ?, default_fee = ?, attendance_enabled = ?, fee_enabled = ? WHERE id = ?",
                (name, pwd_hash, new_fee, new_att_enabled, new_fee_enabled, club_id)
            )
        else:
            conn.execute(
                "UPDATE clubs SET name = ?, default_fee = ?, attendance_enabled = ?, fee_enabled = ? WHERE id = ?",
                (name, new_fee, new_att_enabled, new_fee_enabled, club_id)
            )

        if old_name != name:
            for tbl, col in [
                ("players", "club"),
                ("table_users", "club_name"),
                ("club_match_history", "club_name"),
                ("club_live_tables", "club_name"),
                ("match_detailed_history", "club_name"),
                ("player_handicap_history", "club_name"),
                ("player_name_history", "club_name"),
                ("special_users", "club_name"),
                ("club_attendance", "club_name"),
                ("club_meeting_dates", "club_name"),
                ("club_fee_ledger", "club_name"),
                ("club_fee_ledger_items", "club_name"),
            ]:
                conn.execute(f"UPDATE {tbl} SET {col} = ? WHERE {col} = ?", (name, old_name))
            try:
                conn.execute("UPDATE admin_sessions SET club_name = ? WHERE club_name = ?", (name, old_name))
            except sqlite3.OperationalError:
                pass

        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"status": "error", "message": "이미 존재하는 동호회 이름입니다."}), 400

    conn.close()
    return jsonify({
        "status": "ok",
        "attendance_enabled": bool(new_att_enabled),
        "fee_enabled": bool(new_fee_enabled)
    })


@club_bp.route('/api/clubs/<int:club_id>', methods=['DELETE'])
@club_bp.route('/api/clubs/delete/<int:club_id>', methods=['POST'])
@admin_required
def delete_club(club_id):
    """동호회 삭제 API (시스템 관리자 인증 필수 · 첨부 영수증 디스크 파일 정리 포함)"""
    conn = get_db_connection()
    club = conn.execute("SELECT name FROM clubs WHERE id = ?", (club_id,)).fetchone()
    receipt_files_to_remove = []

    if club:
        club_name = club['name']
        try:
            rec_rows = conn.execute(
                "SELECT receipt_image FROM club_fee_ledger WHERE club_name = ? AND COALESCE(receipt_image, '') != ''",
                (club_name,)
            ).fetchall()
            receipt_files_to_remove = [
                str(r['receipt_image']).strip()
                for r in rec_rows
                if r['receipt_image'] and str(r['receipt_image']).strip()
            ]
        except sqlite3.OperationalError:
            receipt_files_to_remove = []

        conn.execute("DELETE FROM clubs WHERE id = ?", (club_id,))
        conn.execute("UPDATE players SET club = '소속없음' WHERE club = ?", (club_name,))
        for tbl, col in [
            ("table_users", "club_name"),
            ("club_match_history", "club_name"),
            ("club_live_tables", "club_name"),
            ("match_detailed_history", "club_name"),
            ("player_handicap_history", "club_name"),
            ("player_name_history", "club_name"),
            ("special_users", "club_name"),
            ("club_attendance", "club_name"),
            ("club_meeting_dates", "club_name"),
            ("club_fee_ledger_items", "club_name"),
            ("club_fee_ledger", "club_name"),
        ]:
            conn.execute(f"DELETE FROM {tbl} WHERE {col} = ?", (club_name,))
        try:
            conn.execute("DELETE FROM admin_sessions WHERE club_name = ? AND role = 'club_admin'", (club_name,))
        except sqlite3.OperationalError:
            pass
        try:
            conn.execute("DELETE FROM system_config WHERE key LIKE ?", (f"remote_adjust_sync:{club_name}:%",))
        except sqlite3.OperationalError:
            pass
        conn.commit()
    conn.close()

    for rec_file in receipt_files_to_remove:
        _remove_receipt_file(rec_file)

    return jsonify({"status": "ok"})


# =========================================================================
# 2. 당구대 태블릿 사용자 ID (Table Users) 관리 API
# =========================================================================

@club_bp.route('/api/table_users', methods=['GET'])
def get_table_users():
    """당구대 계정 목록 및 실시간 경기 진행/로그인 상태 조회"""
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


@club_bp.route('/api/table_users/force_terminate/<int:user_id>', methods=['POST'])
@club_bp.route('/api/table_users/force_logout/<int:user_id>', methods=['POST'])
@club_or_admin_required
def force_terminate_table_user(user_id):
    """특정 당구대 진행 중인 경기 및 태블릿 접속 강제 종료 API"""
    conn = get_db_connection()
    user = conn.execute("SELECT user_id, club_name, table_no FROM table_users WHERE id = ?", (user_id,)).fetchone()

    if not user:
        conn.close()
        return jsonify({"status": "error", "message": "당구대 계정을 찾을 수 없습니다."}), 404

    if not is_authorized_for_club(user['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대만 강제 종료할 수 있습니다."}), 403

    conn.execute("UPDATE table_users SET session_token = '' WHERE id = ?", (user_id,))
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


# =========================================================================
# 3. 특수목적 사용자 관리 API & TV 모니터링 뷰
# =========================================================================

@club_bp.route('/api/special_users', methods=['GET'])
@admin_required
def get_special_users():
    """특수목적 계정 목록 조회 API (시스템 관리자 인증 필수)"""
    conn = get_db_connection()
    users = conn.execute("SELECT id, user_id, club_name, purpose, description FROM special_users ORDER BY id ASC").fetchall()
    conn.close()
    return jsonify([dict(u) for u in users])


@club_bp.route('/api/special_users', methods=['POST'])
@club_bp.route('/api/special_users/add', methods=['POST'])
@admin_required
def add_special_user():
    """특수목적 계정 추가 API (시스템 관리자 인증 필수)"""
    req = request.get_json(force=True)
    user_id = req.get('user_id', '').strip()
    password = req.get('password', '').strip()
    club_name = req.get('club_name', '광주당구모임').strip()
    purpose = req.get('purpose', 'club_admin').strip()
    if purpose not in ('club_admin', 'tv_monitor'):
        purpose = 'tv_monitor'
    description = req.get('description', '').strip()

    if not user_id or not password:
        return jsonify({"status": "error", "message": "아이디와 비밀번호를 모두 입력하세요."}), 400

    pwd_hash = generate_password_hash(password)

    conn = get_db_connection()
    try:
        conn.execute('''
            INSERT INTO special_users (user_id, password, club_name, purpose, description)
            VALUES (?, ?, ?, ?, ?)
        ''', (user_id, pwd_hash, club_name, purpose, description))
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"status": "error", "message": "이미 존재하는 아이디입니다."}), 400
    conn.close()

    return jsonify({"status": "ok"})


@club_bp.route('/api/special_users/<int:user_id>', methods=['PUT'])
@club_bp.route('/api/special_users/update/<int:user_id>', methods=['POST'])
@admin_required
def update_special_user(user_id):
    """특수목적 계정 수정 API (시스템 관리자 인증 필수)"""
    req = request.get_json(force=True)
    club_name = req.get('club_name', '광주당구모임').strip()
    purpose = req.get('purpose', 'tv_monitor').strip()
    if purpose not in ('club_admin', 'tv_monitor'):
        purpose = 'tv_monitor'
    description = req.get('description', '').strip()
    password = req.get('password', '').strip()

    conn = get_db_connection()
    old_row = conn.execute("SELECT user_id FROM special_users WHERE id = ?", (user_id,)).fetchone()
    if not old_row:
        conn.close()
        return jsonify({"status": "error", "message": "특수목적 계정을 찾을 수 없습니다."}), 404

    try:
        if password:
            pwd_hash = generate_password_hash(password)
            conn.execute('''
                UPDATE special_users
                SET club_name = ?, purpose = ?, description = ?, password = ?
                WHERE id = ?
            ''', (club_name, purpose, description, pwd_hash, user_id))
        else:
            conn.execute('''
                UPDATE special_users
                SET club_name = ?, purpose = ?, description = ?
                WHERE id = ?
            ''', (club_name, purpose, description, user_id))

        try:
            if purpose == 'club_admin':
                conn.execute(
                    "UPDATE admin_sessions SET club_name = ? WHERE admin_id = ? AND role = 'club_admin'",
                    (club_name, old_row['user_id'])
                )
            else:
                conn.execute(
                    "DELETE FROM admin_sessions WHERE admin_id = ? AND role = 'club_admin'",
                    (old_row['user_id'],)
                )
        except sqlite3.OperationalError:
            pass

        conn.commit()
    except Exception as e:
        conn.close()
        return jsonify({"status": "error", "message": str(e)}), 400
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/api/special_users/<int:user_id>', methods=['DELETE'])
@admin_required
def delete_special_user(user_id):
    """특수목적 계정 삭제 API (시스템 관리자 인증 필수)"""
    conn = get_db_connection()
    old_row = conn.execute("SELECT user_id FROM special_users WHERE id = ?", (user_id,)).fetchone()
    conn.execute('DELETE FROM special_users WHERE id = ?', (user_id,))
    if old_row:
        try:
            conn.execute(
                "DELETE FROM admin_sessions WHERE admin_id = ? AND role = 'club_admin'",
                (old_row['user_id'],)
            )
        except sqlite3.OperationalError:
            pass
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/tv_monitor')
@club_bp.route('/tv_monitor/<club_name>')
def tv_monitor_view(club_name=None):
    """안드로이드 TV 및 대형 모니터 전용 실시간 멀티 테이블 모니터링 뷰 라우트"""
    sess_role = (session.get('role') or '').strip()
    sess_club = (session.get('club_name') or '').strip()
    if sess_role in ('club_admin', 'special') and sess_club:
        if club_name != sess_club:
            return redirect(url_for('club_bp.tv_monitor_view', club_name=sess_club))
    return render_template('tv_monitor.html', club_name=club_name)


# =========================================================================
# 4. 동호회 월간/연간 랭킹 보드(명예의 전당) & TV 모니터링 보조 보드 API
# =========================================================================

@club_bp.route('/api/clubs/rankings/<club_name>', methods=['GET'])
def get_club_rankings(club_name):
    """
    동호회 월간/연간/전체 랭킹 보드(명예의 전당) 고유 회원번호(player_id) 기준 통합 집계 API
    - 과거 경기 당시 이름이 달라도 고유번호가 같으면 한 회원의 전적·출석으로 합산됩니다.
    - 3·4인 개인전 자식 행(match_id IS NULL)은 total_matches_count 중복 집계에서 제외합니다.
    """
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회의 랭킹 정보에는 접근할 수 없습니다."}), 403

    now_dt = datetime.now()
    period = (request.args.get('period') or 'month').strip().lower()
    if period not in ('month', 'year', 'all'):
        period = 'month'

    default_target = now_dt.strftime('%Y-%m') if period == 'month' else now_dt.strftime('%Y')
    target = (request.args.get('target') or default_target).strip()
    match_scope = (request.args.get('match_scope') or 'official').strip().lower()
    if match_scope not in ('official', 'tournament', 'combined', 'all'):
        match_scope = 'official'

    conn = get_db_connection()
    stats_by_pid, name_to_pid = _build_club_player_lookup(conn, club_name)

    def _resolve_member_pid(raw_pid, raw_name):
        if raw_pid is not None:
            try:
                ipid = int(raw_pid)
                if ipid in stats_by_pid:
                    return ipid
            except (ValueError, TypeError):
                pass
        clean_n = str(raw_name or '').strip()
        if not clean_n or is_non_member_or_group_label(clean_n):
            return None
        return name_to_pid.get(clean_n)

    query = '''
        SELECT match_id, p1_id, p2_id, winner_id,
               p1_name, p2_name, p1_handicap, p2_handicap, score1, score2,
               innings, winner, p1_highrun, p2_highrun,
               COALESCE(match_type, 'official') AS match_type,
               COALESCE(tournament_round, '') AS tournament_round,
               played_at
        FROM match_detailed_history
        WHERE (club_name = ? OR (club_name = '전체 통합 대회' AND COALESCE(match_type, 'official') = 'tournament'))
    '''
    params = [club_name]

    if period == 'month' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:7]}%")
    elif period == 'year' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:4]}%")

    if match_scope == 'official':
        query += " AND COALESCE(match_type, 'official') = 'official'"
    elif match_scope == 'tournament':
        query += " AND COALESCE(match_type, 'official') = 'tournament'"
    elif match_scope == 'combined':
        query += " AND COALESCE(match_type, 'official') != 'friendly'"

    rows = conn.execute(query, params).fetchall()
    unique_matches_count = 0

    for r in rows:
        p1_n = str(r['p1_name'] or '').strip()
        p2_n = str(r['p2_name'] or '').strip()
        s1 = int(r['score1'] or 0)
        s2 = int(r['score2'] or 0)
        inn = max(1, int(r['innings'] or 1))
        hr1 = int(r['p1_highrun'] or 0)
        hr2 = int(r['p2_highrun'] or 0)
        winner = str(r['winner'] or '').strip()
        m_type = str(r['match_type'] or 'official').strip()
        t_round = str(r['tournament_round'] or '').strip()
        is_final_win = (m_type == 'tournament' and '결승' in t_round and '준결승' not in t_round)

        is_multi_child = (r['match_id'] is None and '인 개인전' in p2_n)
        is_multi_parent = ('외 ' in p2_n and '명' in p2_n)

        if not is_multi_child:
            unique_matches_count += 1

        pid1 = _resolve_member_pid(r['p1_id'], p1_n)
        pid2 = None if (is_multi_child or is_multi_parent) else _resolve_member_pid(r['p2_id'], p2_n)

        raw_wid = r['winner_id']
        w_pid = None
        if raw_wid is not None:
            try:
                w_pid = int(raw_wid)
            except (ValueError, TypeError):
                w_pid = None
        if w_pid is None and winner and winner != '무승부':
            if winner == p1_n:
                w_pid = pid1
            elif winner == p2_n:
                w_pid = pid2
            else:
                w_pid = name_to_pid.get(winner)

        if pid1 is not None and pid1 in stats_by_pid:
            st1 = stats_by_pid[pid1]
            st1['matches'] += 1
            st1['total_score'] += s1
            st1['total_innings'] += inn
            st1['max_highrun'] = max(st1['max_highrun'], hr1)
            is_w1 = (w_pid == pid1) if w_pid is not None else (winner == p1_n)
            if is_w1:
                st1['wins'] += 1
                if is_final_win:
                    st1['championships'] += 1
            elif winner and winner != '무승부':
                st1['losses'] += 1

        if pid2 is not None and pid2 in stats_by_pid and pid2 != pid1:
            st2 = stats_by_pid[pid2]
            st2['matches'] += 1
            st2['total_score'] += s2
            st2['total_innings'] += inn
            st2['max_highrun'] = max(st2['max_highrun'], hr2)
            is_w2 = (w_pid == pid2) if w_pid is not None else (winner == p2_n)
            if is_w2:
                st2['wins'] += 1
                if is_final_win:
                    st2['championships'] += 1
            elif winner and winner != '무승부':
                st2['losses'] += 1

    att_query = '''
        SELECT player_id, player_name, COUNT(*) AS cnt
        FROM club_attendance
        WHERE club_name = ? AND COALESCE(attendance_status, 'attended') = 'attended'
    '''
    att_params = [club_name]
    if period == 'month' and target:
        att_query += " AND attendance_date LIKE ?"
        att_params.append(f"{target[:7]}%")
    elif period == 'year' and target:
        att_query += " AND attendance_date LIKE ?"
        att_params.append(f"{target[:4]}%")
    att_query += " GROUP BY player_id, player_name"

    for ar in conn.execute(att_query, att_params).fetchall():
        apid = _resolve_member_pid(ar['player_id'], ar['player_name'])
        if apid is not None and apid in stats_by_pid:
            stats_by_pid[apid]['attendance_days'] += int(ar['cnt'] or 0)

    conn.close()

    leaderboard = []
    for st in stats_by_pid.values():
        m_cnt = st['matches']
        w_cnt = st['wins']
        t_inns = st['total_innings']
        win_rate = round((w_cnt / m_cnt) * 100, 1) if m_cnt > 0 else 0.0
        avg_val = round(st['total_score'] / t_inns, 3) if t_inns > 0 else 0.0
        st['win_rate'] = win_rate
        st['average'] = avg_val
        st['average_str'] = f"{avg_val:.3f}"
        leaderboard.append(st)

    active_players = [x for x in leaderboard if x['matches'] > 0]
    min_qual = 1 if match_scope == 'tournament' else 3
    qualified_winrate = [x for x in active_players if x['matches'] >= min_qual] or active_players

    top_winrate = sorted(
        qualified_winrate,
        key=lambda x: (-x['win_rate'], -x['wins'], -x['average'])
    )[:3]

    top_wins = sorted(
        active_players,
        key=lambda x: (-x['championships'] if match_scope == 'tournament' else 0, -x['wins'], -x['win_rate'], -x['average'])
    )[:3]

    top_average = sorted(
        active_players,
        key=lambda x: (-x['average'], -x['wins'], -x['max_highrun'])
    )[:3]

    top_highrun = sorted(
        [x for x in active_players if x['max_highrun'] > 0],
        key=lambda x: (-x['max_highrun'], -x['average'], -x['wins'])
    )[:3]

    top_attendance = sorted(
        [x for x in leaderboard if x['attendance_days'] > 0],
        key=lambda x: (-x['attendance_days'], -x['matches'], x['name'])
    )[:3]

    leaderboard.sort(key=lambda x: (-x['wins'], -x['win_rate'], -x['average'], -x['attendance_days'], x['name']))

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "period": period,
        "target": target,
        "match_scope": match_scope,
        "total_matches_count": unique_matches_count,
        "titles": {
            "win_rate": top_winrate,
            "most_wins": top_wins,
            "best_average": top_average,
            "best_highrun": top_highrun,
            "most_attendance": top_attendance
        },
        "leaderboard": leaderboard
    })


@club_bp.route('/api/clubs/tv_board/<club_name>', methods=['GET'])
def get_club_tv_board(club_name):
    """대형 TV 모니터링 화면용 실시간 보조 보드 API (고유번호 기준 대기열 필터링 + 과거 당시 이름 유지)"""
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회의 모니터링 보드에는 접근할 수 없습니다."}), 403

    today_str = datetime.now().strftime('%Y-%m-%d')
    conn = get_db_connection()

    live_rows = conn.execute(
        """SELECT p1_id, p2_id, p3_id, p4_id, p1_name, p2_name, p3_name, p4_name
           FROM club_live_tables WHERE club_name = ? AND status = 'playing'""",
        (club_name,)
    ).fetchall()
    playing_ids = set()
    playing_names = set()
    for lr in live_rows:
        for id_col in ('p1_id', 'p2_id', 'p3_id', 'p4_id'):
            if lr[id_col] is not None:
                playing_ids.add(int(lr[id_col]))
        for name_col in ('p1_name', 'p2_name', 'p3_name', 'p4_name'):
            val = (lr[name_col] or '').strip()
            if val:
                playing_names.add(val)

    att_rows = conn.execute('''
        SELECT a.player_id, a.player_name, COALESCE(a.plus_count, 0) AS plus_count,
               COALESCE(p.id, a.player_id) AS resolved_pid,
               COALESCE(p.name, a.player_name) AS current_name,
               COALESCE(p.handicap, 100) AS handicap
        FROM club_attendance a
        LEFT JOIN players p
          ON (a.player_id IS NOT NULL AND p.id = a.player_id)
          OR (a.player_id IS NULL AND p.name = a.player_name AND p.club = a.club_name)
        WHERE a.club_name = ? AND a.attendance_date = ?
          AND COALESCE(a.attendance_status, 'attended') = 'attended'
        ORDER BY a.id ASC
    ''', (club_name, today_str)).fetchall()

    waiting_players = []
    for ar in att_rows:
        pname = (ar['player_name'] or '').strip()
        rpid = int(ar['resolved_pid']) if ar['resolved_pid'] is not None else None
        if not pname:
            continue
        if (rpid is not None and rpid in playing_ids) or (pname in playing_names):
            continue
        waiting_players.append({
            "player_id": rpid,
            "name": pname,
            "current_name": (ar['current_name'] or pname).strip(),
            "handicap": int(ar['handicap'] or 100),
            "plus_count": int(ar['plus_count'] or 0)
        })

    recent_rows = conn.execute('''
        SELECT c.id, c.p1_name, c.p2_name, c.score1, c.score2, c.innings, c.winner, c.played_at,
               COALESCE(m.p1_highrun, 0) AS p1_highrun,
               COALESCE(m.p2_highrun, 0) AS p2_highrun,
               COALESCE(m.match_type, c.match_type, 'official') AS match_type,
               COALESCE(m.tournament_round, c.tournament_round, '') AS tournament_round
        FROM club_match_history c
        LEFT JOIN match_detailed_history m ON c.id = m.match_id
        WHERE c.club_name = ?
        ORDER BY c.played_at DESC, c.id DESC
        LIMIT 6
    ''', (club_name,)).fetchall()

    recent_matches = []
    for rr in recent_rows:
        inn = max(1, int(rr['innings'] or 1))
        s1 = int(rr['score1'] or 0)
        s2 = int(rr['score2'] or 0)
        played_str = str(rr['played_at'] or '')
        recent_matches.append({
            "id": rr['id'],
            "p1_name": rr['p1_name'],
            "p2_name": rr['p2_name'],
            "score1": s1,
            "score2": s2,
            "innings": inn,
            "winner": rr['winner'] or '무승부',
            "p1_avg": f"{s1 / inn:.3f}",
            "p2_avg": f"{s2 / inn:.3f}",
            "p1_hr": int(rr['p1_highrun'] or 0),
            "p2_hr": int(rr['p2_highrun'] or 0),
            "match_type": rr['match_type'],
            "tournament_round": rr['tournament_round'],
            "time_label": played_str[11:16] if len(played_str) >= 16 else played_str[:10]
        })

    conn.close()

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "date": today_str,
        "waiting_players": waiting_players,
        "recent_matches": recent_matches
    })


# =========================================================================
# 5. 분할된 하위 라우트 모듈 등록 및 공용 헬퍼 재노출
# =========================================================================

try:
    from routes.club_attendance_routes import (  # noqa: E402, F401
        _ensure_attendance_and_fee_schema,
        _get_meeting_type_for_date,
        _get_club_settings,
        _get_club_default_fee,
        _get_player_fee,
        _get_club_member_fees_map,
    )
    from routes.club_backup_routes import (  # noqa: E402, F401
        ensure_daily_auto_backup,
        _get_auto_backup_settings,
        _build_full_backup_zip_bytes,
    )
except ImportError:
    from club_attendance_routes import (  # noqa: E402, F401
        _ensure_attendance_and_fee_schema,
        _get_meeting_type_for_date,
        _get_club_settings,
        _get_club_default_fee,
        _get_player_fee,
        _get_club_member_fees_map,
    )
    from club_backup_routes import (  # noqa: E402, F401
        ensure_daily_auto_backup,
        _get_auto_backup_settings,
        _build_full_backup_zip_bytes,
    )