# routes/club/core.py
# -*- coding: utf-8 -*-
"""동호회(Clubs) CRUD API — 원본 routes/club_routes.py §1에서 이동 (로직 변경 없음)."""

from flask import request, jsonify
from database import get_db_connection
import sqlite3
from werkzeug.security import generate_password_hash, check_password_hash

from routes.club import club_bp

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

try:
    from routes.auth.tokens import (
        _check_login_rate_limit,
        _record_login_failure,
        _clear_login_failure,
        new_password_error,
        log_security_event,
    )
except ImportError:
    from auth.tokens import (  # type: ignore
        _check_login_rate_limit,
        _record_login_failure,
        _clear_login_failure,
        new_password_error,
        log_security_event,
    )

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
    """동호회 접근 시 비밀번호 검증 API (로그인과 같은 속도제한 적용)

    속도제한 키는 'club:<동호회명>'으로 로그인 계정 키와 충돌하지 않게 한다.
    연속 실패 한도/잠금 시간은 로그인 정책(5회/5분)을 그대로 재사용한다.
    """
    req = request.get_json(force=True)
    club_name = str(req.get('club_name') or req.get('name') or '').strip()
    password = str(req.get('password') or '').strip()
    rate_key = f"club:{club_name}"

    lock_remain = _check_login_rate_limit(rate_key)
    if lock_remain > 0:
        log_security_event('club_password_blocked_lockout', club_name=club_name, remain_seconds=lock_remain)
        mins, secs = divmod(lock_remain, 60)
        wait_label = f"{mins}분 {secs}초" if mins > 0 else f"{secs}초"
        return jsonify({
            "status": "error",
            "valid": False,
            "message": f"비밀번호 연속 실패 한도를 초과했습니다. 보안 보호를 위해 {wait_label} 후 다시 시도해주세요."
        }), 429

    conn = get_db_connection()
    club = conn.execute("SELECT password FROM clubs WHERE name = ?", (club_name,)).fetchone()
    conn.close()

    if not club:
        _record_login_failure(rate_key)
        log_security_event('club_password_failure', club_name=club_name, reason='club_not_found')
        return jsonify({"status": "error", "valid": False, "message": "동호회를 찾을 수 없습니다."}), 404

    db_pwd = club['password'] or ''
    if not db_pwd:
        _clear_login_failure(rate_key)
        return jsonify({"status": "ok", "valid": True})

    if db_pwd.startswith('pbkdf2:') or db_pwd.startswith('scrypt:'):
        matched = check_password_hash(db_pwd, password)
    else:
        # 평문 저장 비밀번호로는 검증 불가. init_db의 마이그레이션이
        # 기존 평문을 해시로 전환하므로 정상 동호회는 여기까지 오지 않는다.
        matched = False

    if matched:
        _clear_login_failure(rate_key)
        log_security_event('club_password_success', club_name=club_name)
        return jsonify({"status": "ok", "valid": True})
    else:
        _record_login_failure(rate_key)
        log_security_event('club_password_failure', club_name=club_name)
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

    # 비밀번호를 설정하는 경우에만 최소 길이를 강제한다 (빈 값 = 비밀번호 없음 유지).
    if password:
        pwd_error = new_password_error(password)
        if pwd_error:
            return jsonify({"status": "error", "message": pwd_error}), 400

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
    # 새 비밀번호를 설정하는 경우에만 정책 적용 (빈 값 = 비밀번호 제거, 기존 짧은 비밀번호는 변경 전까지 유지).
    if password is not None and str(password).strip():
        pwd_error = new_password_error(str(password).strip())
        if pwd_error:
            conn.close()
            return jsonify({"status": "error", "message": pwd_error}), 400
    default_fee_raw = req.get('default_fee')

    try:
        new_fee = max(0, int(default_fee_raw)) if default_fee_raw is not None else int(old_club['default_fee'] or 10000)
    except (ValueError, TypeError):
        new_fee = int(old_club['default_fee'] or 10000)

    new_att_enabled = (1 if bool(req['attendance_enabled']) else 0) if 'attendance_enabled' in req and req['attendance_enabled'] is not None else int(old_club['attendance_enabled'])
    new_fee_enabled = (1 if bool(req['fee_enabled']) else 0) if 'fee_enabled' in req and req['fee_enabled'] is not None else int(old_club['fee_enabled'])

    try:
        if password is not None:
            # 검증 시 입력값을 strip하므로 저장 해시도 strip한 값으로 만든다.
            pwd_hash = generate_password_hash(password.strip()) if password.strip() else ''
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
