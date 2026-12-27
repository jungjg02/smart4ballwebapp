# routes/attendance/attendance_ops.py
# -*- coding: utf-8 -*-
# routes/club_attendance_routes.py(956줄)에서 분할: 출석 토글·상태 변경·일괄 처리. 로직 변경 없음.
# -*- coding: utf-8 -*-
import unicodedata
from flask import request, jsonify
from database import get_db_connection, resolve_player_id

try:
    from routes.club_routes import club_bp
except ImportError:
    from club_routes import club_bp

try:
    from routes.auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club
    )

from .helpers import (  # noqa: F401
    _now_kst_str,
    _today_kst_str,
    _is_third_saturday_of_month,
    _ensure_attendance_and_fee_schema,
    _get_meeting_type_for_date,
    _get_meeting_note_for_date,
    _get_club_settings,
    _get_club_default_fee,
    _get_player_fee,
    _get_club_member_fees_map,
    _calc_attendance_fee,
    _find_attendance_row,
)

@club_bp.route('/api/clubs/attendance/toggle', methods=['POST'])
@club_or_admin_required
def toggle_club_attendance_api():
    """특정 동호회·일자의 회원(또는 외부·타동호회 선수) 등록/해제 API (고유번호 기반 중복 방지 · KST 기록)"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    player_name = (req.get('player_name') or '').strip()
    explicit_pid = req.get('player_id')

    if not club_name or not attendance_date or (not player_name and not explicit_pid):
        return jsonify({"status": "error", "message": "동호회명, 일자, 선수 이름이 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 출석만 관리할 수 있습니다."}), 403

    req_status = (req.get('attendance_status') or '').strip()
    default_status = req_status if req_status in ('planned', 'attended') else ('planned' if attendance_date > today_str else 'attended')

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    is_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)
    default_fee = _get_club_default_fee(conn, club_name)

    existing = _find_attendance_row(conn, club_name, attendance_date, player_name, explicit_pid=explicit_pid)

    if existing:
        conn.execute('DELETE FROM club_attendance WHERE id = ?', (existing['id'],))
        attended = False
        saved_status = ''
    else:
        pid = resolve_player_id(conn, player_name, club_name=club_name, explicit_id=explicit_pid)
        final_name = player_name
        if not final_name and pid is not None:
            pr = conn.execute("SELECT name FROM players WHERE id = ?", (pid,)).fetchone()
            final_name = pr['name'] if pr else ''
        player_fee = _get_player_fee(conn, club_name, final_name, default_fee, player_id=pid) if is_regular else 0

        conn.execute('''
            INSERT OR IGNORE INTO club_attendance (
                club_name, attendance_date, player_id, player_name, attendance_status,
                plus_count, fee_paid, fee_amount,
                payment_method, paid_date, bank_name, payment_memo, created_at
            )
            VALUES (?, ?, ?, ?, ?, 0, 0, ?, '', '', '', '', ?)
        ''', (club_name, attendance_date, pid, final_name, default_status, player_fee, _now_kst_str()))
        attended = True
        saved_status = default_status

    conn.commit()
    rows = conn.execute(
        'SELECT player_name FROM club_attendance WHERE club_name = ? AND attendance_date = ? ORDER BY id ASC',
        (club_name, attendance_date)
    ).fetchall()
    conn.close()

    return jsonify({
        "status": "ok",
        "attended": attended,
        "attendance_status": saved_status,
        "date": attendance_date,
        "attendees": [r['player_name'] for r in rows]
    })


@club_bp.route('/api/clubs/attendance/status', methods=['POST'])
@club_or_admin_required
def update_club_attendance_status():
    """참석 예정(planned) <-> 출석 확인(attended) 상태 전환 API"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    player_name = (req.get('player_name') or '').strip()
    explicit_pid = req.get('player_id')
    target_status = (req.get('attendance_status') or '').strip()

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 출석 상태만 변경할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)

    if not player_name and not explicit_pid and target_status == 'attended':
        cur = conn.execute('''
            UPDATE club_attendance
            SET attendance_status = 'attended'
            WHERE club_name = ? AND attendance_date = ? AND attendance_status = 'planned'
        ''', (club_name, attendance_date))
        conn.commit()
        updated_cnt = cur.rowcount
        conn.close()
        return jsonify({
            "status": "ok",
            "updated_count": updated_cnt,
            "attendance_status": "attended"
        })

    if not player_name and not explicit_pid:
        conn.close()
        return jsonify({"status": "error", "message": "선수 이름이 필요합니다."}), 400

    row = _find_attendance_row(conn, club_name, attendance_date, player_name, explicit_pid=explicit_pid)

    if not row:
        pid = resolve_player_id(conn, player_name, club_name=club_name, explicit_id=explicit_pid)
        is_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)
        default_fee = _get_club_default_fee(conn, club_name)
        player_fee = _get_player_fee(conn, club_name, player_name, default_fee, player_id=pid) if is_regular else 0
        new_st = target_status if target_status in ('planned', 'attended') else ('planned' if attendance_date > today_str else 'attended')
        conn.execute('''
            INSERT INTO club_attendance (
                club_name, attendance_date, player_id, player_name, attendance_status,
                plus_count, fee_paid, fee_amount, payment_method, paid_date, bank_name, payment_memo, created_at
            )
            VALUES (?, ?, ?, ?, ?, 0, 0, ?, '', '', '', '', ?)
        ''', (club_name, attendance_date, pid, player_name, new_st, player_fee, _now_kst_str()))
    else:
        cur_st = row['attendance_status']
        new_st = target_status if target_status in ('planned', 'attended') else ('attended' if cur_st == 'planned' else 'planned')
        conn.execute('UPDATE club_attendance SET attendance_status = ? WHERE id = ?', (new_st, row['id']))

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "player_name": row['player_name'] if row else player_name,
        "attendance_status": new_st
    })


@club_bp.route('/api/clubs/attendance/bulk', methods=['POST'])
@club_or_admin_required
def bulk_club_attendance_api():
    """특정 동호회·일자의 소속 회원 전체 등록 또는 전체 해제 API (고유번호 기준 기출석 회원 중복 등록 방지 · KST 기록)"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    action = (req.get('action') or 'all').strip()

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 출석만 일괄 처리할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    is_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)
    default_fee = _get_club_default_fee(conn, club_name)

    if action == 'clear':
        conn.execute(
            'DELETE FROM club_attendance WHERE club_name = ? AND attendance_date = ?',
            (club_name, attendance_date)
        )
    elif action == 'confirm_all':
        conn.execute('''
            UPDATE club_attendance
            SET attendance_status = 'attended'
            WHERE club_name = ? AND attendance_date = ? AND attendance_status = 'planned'
        ''', (club_name, attendance_date))
    else:
        default_status = 'planned' if attendance_date > today_str else 'attended'
        now_kst_ts = _now_kst_str()
        existing_rows = conn.execute(
            "SELECT player_id, player_name FROM club_attendance WHERE club_name = ? AND attendance_date = ?",
            (club_name, attendance_date)
        ).fetchall()
        existing_pids = {int(r['player_id']) for r in existing_rows if r['player_id'] is not None}
        existing_names = {str(r['player_name'] or '').strip() for r in existing_rows}

        member_rows = conn.execute(
            "SELECT id, name, default_fee, COALESCE(fee_exempt, 0) AS fee_exempt FROM players WHERE club = ? AND COALESCE(is_active, 1) = 1 ORDER BY name ASC",
            (club_name,)
        ).fetchall()
        for m in member_rows:
            mid = int(m['id'])
            mname = str(m['name']).strip()
            if mid in existing_pids or mname in existing_names:
                continue
            p_fee = _calc_attendance_fee(conn, club_name, mname, default_fee, player_id=mid, plus_count=0) if is_regular else 0
            conn.execute('''
                INSERT OR IGNORE INTO club_attendance (
                    club_name, attendance_date, player_id, player_name, attendance_status,
                    plus_count, fee_paid, fee_amount,
                    payment_method, paid_date, bank_name, payment_memo, created_at
                )
                VALUES (?, ?, ?, ?, ?, 0, 0, ?, '', '', '', '', ?)
            ''', (club_name, attendance_date, mid, mname, default_status, p_fee, now_kst_ts))

    conn.commit()
    rows = conn.execute(
        'SELECT player_name FROM club_attendance WHERE club_name = ? AND attendance_date = ? ORDER BY id ASC',
        (club_name, attendance_date)
    ).fetchall()
    conn.close()

    return jsonify({
        "status": "ok",
        "date": attendance_date,
        "attendees": [r['player_name'] for r in rows]
    })
