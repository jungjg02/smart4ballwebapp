# routes/club_attendance_routes.py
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

try:
    from routes.club_attendance_helpers import (  # noqa: F401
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
        _find_attendance_row,
    )
except ImportError:
    from club_attendance_helpers import (  # noqa: F401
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
        _find_attendance_row,
    )


def _norm_club_name(val):
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


# =========================================================================
# 1. 정기모임 출석·예정 관리 & 모임메모 & 회비 수납 관리 API
# =========================================================================

@club_bp.route('/api/clubs/attendance/<club_name>', methods=['GET'])
@table_or_club_or_admin_required
def get_club_attendance(club_name):
    """
    특정 동호회의 월별 출석/참석예정·회비 수납 현황 조회 API
    - 시스템 관리자(admin) · 해당 동호회 운영자(club_admin): 출석 및 회비 세부내역 전체 반환
    - 당구대 태블릿(user): 본인 소속 동호회만 조회 허용하며, 출석 여부만 반환하고 회비·은행·메모 등 민감정보는 마스킹
    - 과거 날짜 기록은 당시 이름(player_name)을 그대로 보존하여 반환하되, 각 항목에 player_id와 current_name을 함께 내려줍니다.
    - 월간 출석 횟수(monthly_player_counts)는 고유 회원번호(player_id) 기준으로 개명 전·후 기록을 통합 집계합니다.
    """
    ctx = get_request_auth_context()
    is_manager_view = False

    if ctx['valid'] and ctx['role'] in ('admin', 'club_admin'):
        if ctx['role'] == 'club_admin' and not is_authorized_for_club(club_name):
            return jsonify({"status": "error", "message": "타 동호회의 출석·회비 내역에는 접근할 수 없습니다."}), 403
        is_manager_view = True
    else:
        t_ctx = get_table_user_auth_context()
        if t_ctx['club_name'] and _norm_club_name(t_ctx['club_name']) != _norm_club_name(club_name):
            return jsonify({"status": "error", "message": "본인 소속 동호회의 출석 현황만 조회할 수 있습니다."}), 403
        is_manager_view = False

    today_str = _today_kst_str()
    target_date = (request.args.get('date') or today_str).strip()
    target_month = (request.args.get('month') or target_date[:7]).strip()

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    default_fee, attendance_enabled, fee_enabled = _get_club_settings(conn, club_name)
    member_fees, member_custom_fees = (
        _get_club_member_fees_map(conn, club_name, default_fee)
        if is_manager_view
        else ({}, {})
    )

    # 현재 등록 선수 고유번호 -> 현재 이름·소속 매핑
    all_players = conn.execute("SELECT id, name, club FROM players").fetchall()
    current_name_by_pid = {int(p['id']): str(p['name']).strip() for p in all_players}
    club_pid_by_name = {
        str(p['name']).strip(): int(p['id'])
        for p in all_players if (p['club'] or '').strip() == club_name
    }

    meeting_override_rows = conn.execute('''
        SELECT meeting_date, is_regular, COALESCE(meeting_note, '') AS meeting_note
        FROM club_meeting_dates
        WHERE club_name = ? AND meeting_date LIKE ?
    ''', (club_name, f"{target_month}%")).fetchall()

    daily_meeting_types = {}
    daily_meeting_notes = {}
    for r in meeting_override_rows:
        m_dt = r['meeting_date']
        daily_meeting_types[m_dt] = bool(int(r['is_regular']))
        note_val = str(r['meeting_note'] or '').strip()
        if note_val:
            daily_meeting_notes[m_dt] = note_val

    is_regular_meeting = _get_meeting_type_for_date(conn, club_name, target_date)
    meeting_note = _get_meeting_note_for_date(conn, club_name, target_date)
    is_third_saturday = _is_third_saturday_of_month(target_date)
    daily_meeting_types[target_date] = is_regular_meeting
    if meeting_note:
        daily_meeting_notes[target_date] = meeting_note

    month_rows = conn.execute('''
        SELECT attendance_date, player_id, player_name,
               COALESCE(attendance_status, 'attended') AS attendance_status,
               COALESCE(plus_count, 0) AS plus_count,
               COALESCE(fee_paid, 0) AS fee_paid,
               COALESCE(fee_amount, 0) AS fee_amount,
               COALESCE(payment_method, '') AS payment_method,
               COALESCE(paid_date, '') AS paid_date,
               COALESCE(bank_name, '') AS bank_name,
               COALESCE(payment_memo, '') AS payment_memo
        FROM club_attendance
        WHERE club_name = ? AND attendance_date LIKE ?
        ORDER BY attendance_date ASC, id ASC
    ''', (club_name, f"{target_month}%")).fetchall()

    daily_records = {}
    daily_details = {}
    monthly_player_counts = {}
    monthly_planned_counts = {}
    alias_to_canonical = {}
    monthly_headcount = 0
    monthly_fee_total = 0
    monthly_transfer_total = 0
    monthly_cash_total = 0
    monthly_paid_count = 0

    def _build_detail_dict(row_obj, fallback_date):
        p_name = str(row_obj['player_name'] or '').strip()
        raw_pid = row_obj['player_id']
        pid = int(raw_pid) if raw_pid is not None else club_pid_by_name.get(p_name)
        cur_name = current_name_by_pid.get(pid, p_name) if pid is not None else p_name

        att_status = (row_obj['attendance_status'] or 'attended').strip()
        if att_status not in ('planned', 'attended'):
            att_status = 'attended'
        plus_cnt = max(0, int(row_obj['plus_count'] or 0))

        if is_manager_view:
            paid = bool(row_obj['fee_paid'])
            amt = int(row_obj['fee_amount'] or 0)
            method = (row_obj['payment_method'] or ('cash' if paid else '')).strip() if paid else ''
            paid_dt = (row_obj['paid_date'] or (fallback_date if paid else '')).strip() if paid else ''
            bank_nm = (row_obj['bank_name'] or '').strip() if paid else ''
            pay_memo = (row_obj['payment_memo'] or '').strip() if paid else ''

            if cur_name in member_fees:
                member_fees.setdefault(p_name, member_fees[cur_name])
                member_custom_fees.setdefault(p_name, member_custom_fees.get(cur_name))
            else:
                member_fees.setdefault(p_name, default_fee)
                member_custom_fees.setdefault(p_name, None)
        else:
            paid = False
            amt = 0
            method = ''
            paid_dt = ''
            bank_nm = ''
            pay_memo = ''

        return p_name, pid, cur_name, {
            "player_id": pid,
            "current_name": cur_name,
            "attendance_status": att_status,
            "plus_count": plus_cnt,
            "fee_paid": paid,
            "fee_amount": amt,
            "payment_method": method,
            "paid_date": paid_dt,
            "bank_name": bank_nm,
            "payment_memo": pay_memo
        }

    for r in month_rows:
        d_str = r['attendance_date']
        if d_str not in daily_meeting_types:
            daily_meeting_types[d_str] = _is_third_saturday_of_month(d_str)

        p_name, pid, cur_name, detail_obj = _build_detail_dict(r, d_str)
        daily_records.setdefault(d_str, []).append(p_name)
        daily_details.setdefault(d_str, {})[p_name] = detail_obj

        if cur_name != p_name:
            alias_to_canonical[p_name] = cur_name

        if detail_obj['attendance_status'] == 'attended':
            monthly_player_counts[cur_name] = monthly_player_counts.get(cur_name, 0) + 1
            monthly_headcount += (1 + detail_obj['plus_count'])
        else:
            monthly_planned_counts[cur_name] = monthly_planned_counts.get(cur_name, 0) + 1

        if is_manager_view and detail_obj['fee_paid']:
            monthly_fee_total += detail_obj['fee_amount']
            monthly_paid_count += 1
            if detail_obj['payment_method'] == 'transfer':
                monthly_transfer_total += detail_obj['fee_amount']
            else:
                monthly_cash_total += detail_obj['fee_amount']

    # 과거 이름으로 조회하는 UI 영역에서도 동일한 통합 월간 출석 횟수를 참조할 수 있도록 동기화
    for old_nm, canon_nm in alias_to_canonical.items():
        if old_nm not in club_pid_by_name:
            if canon_nm in monthly_player_counts:
                monthly_player_counts[old_nm] = monthly_player_counts[canon_nm]
            if canon_nm in monthly_planned_counts:
                monthly_planned_counts[old_nm] = monthly_planned_counts[canon_nm]

    if target_date in daily_records:
        attendees = daily_records[target_date]
        attendee_details = daily_details.get(target_date, {})
    else:
        day_rows = conn.execute('''
            SELECT player_id, player_name,
                   COALESCE(attendance_status, 'attended') AS attendance_status,
                   COALESCE(plus_count, 0) AS plus_count,
                   COALESCE(fee_paid, 0) AS fee_paid,
                   COALESCE(fee_amount, 0) AS fee_amount,
                   COALESCE(payment_method, '') AS payment_method,
                   COALESCE(paid_date, '') AS paid_date,
                   COALESCE(bank_name, '') AS bank_name,
                   COALESCE(payment_memo, '') AS payment_memo
            FROM club_attendance
            WHERE club_name = ? AND attendance_date = ?
            ORDER BY id ASC
        ''', (club_name, target_date)).fetchall()
        attendees = []
        attendee_details = {}
        for r in day_rows:
            p_name, _, _, detail_obj = _build_detail_dict(r, target_date)
            attendees.append(p_name)
            attendee_details[p_name] = detail_obj
        daily_details[target_date] = attendee_details

    daily_headcount = sum(1 + int(v.get('plus_count', 0)) for v in attendee_details.values())
    daily_attended_count = sum(1 for v in attendee_details.values() if v.get('attendance_status', 'attended') == 'attended')
    daily_planned_count = sum(1 for v in attendee_details.values() if v.get('attendance_status') == 'planned')

    if is_manager_view:
        daily_fee_total = sum(v['fee_amount'] for v in attendee_details.values() if v['fee_paid'])
        daily_transfer_total = sum(v['fee_amount'] for v in attendee_details.values() if v['fee_paid'] and v.get('payment_method') == 'transfer')
        daily_cash_total = sum(v['fee_amount'] for v in attendee_details.values() if v['fee_paid'] and v.get('payment_method') != 'transfer')
        daily_paid_count = sum(1 for v in attendee_details.values() if v['fee_paid'])
    else:
        daily_fee_total = 0
        daily_transfer_total = 0
        daily_cash_total = 0
        daily_paid_count = 0

    conn.close()

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "attendance_enabled": attendance_enabled,
        "fee_enabled": fee_enabled,
        "is_regular_meeting": is_regular_meeting,
        "meeting_note": meeting_note,
        "is_third_saturday": is_third_saturday,
        "is_third_week": is_third_saturday,
        "daily_meeting_types": daily_meeting_types,
        "daily_meeting_notes": daily_meeting_notes,
        "default_fee": default_fee if is_manager_view else 0,
        "member_fees": member_fees if is_manager_view else {},
        "member_custom_fees": member_custom_fees if is_manager_view else {},
        "month": target_month,
        "date": target_date,
        "attendees": attendees,
        "attendee_details": attendee_details,
        "daily_records": daily_records,
        "daily_details": daily_details,
        "monthly_player_counts": monthly_player_counts,
        "monthly_planned_counts": monthly_planned_counts,
        "daily_headcount": daily_headcount,
        "daily_attended_count": daily_attended_count,
        "daily_planned_count": daily_planned_count,
        "daily_fee_total": daily_fee_total,
        "daily_transfer_total": daily_transfer_total,
        "daily_cash_total": daily_cash_total,
        "daily_paid_count": daily_paid_count,
        "monthly_headcount": monthly_headcount,
        "monthly_fee_total": monthly_fee_total,
        "monthly_transfer_total": monthly_transfer_total,
        "monthly_cash_total": monthly_cash_total,
        "monthly_paid_count": monthly_paid_count
    })


@club_bp.route('/api/clubs/attendance/meeting_note', methods=['POST'])
@club_or_admin_required
def update_club_meeting_note():
    """특정 일자의 출석 캘린더 모임이름·간단메모를 저장/수정/삭제하는 API"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    meeting_note = str(req.get('meeting_note') or '').strip()[:60]

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 모임 메모만 변경할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    cur_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)

    conn.execute('''
        INSERT INTO club_meeting_dates (club_name, meeting_date, is_regular, meeting_note)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(club_name, meeting_date) DO UPDATE SET
            meeting_note = excluded.meeting_note
    ''', (club_name, attendance_date, 1 if cur_regular else 0, meeting_note))
    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "date": attendance_date,
        "meeting_note": meeting_note,
        "is_regular_meeting": cur_regular
    })


@club_bp.route('/api/clubs/attendance/meeting_type', methods=['POST'])
@club_or_admin_required
def toggle_club_meeting_type():
    """특정 일자의 모임 구분(정기모임: 회비 징수 / 일반모임: 회비 미징수)을 전환하는 API"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 모임 일정만 변경할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    cur_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)
    new_regular = bool(req['is_regular']) if ('is_regular' in req and req['is_regular'] is not None) else (not cur_regular)

    conn.execute('''
        INSERT INTO club_meeting_dates (club_name, meeting_date, is_regular)
        VALUES (?, ?, ?)
        ON CONFLICT(club_name, meeting_date) DO UPDATE SET
            is_regular = excluded.is_regular
    ''', (club_name, attendance_date, 1 if new_regular else 0))

    if not new_regular:
        conn.execute('''
            UPDATE club_attendance
            SET fee_paid = 0, fee_amount = 0, payment_method = '', paid_date = '', bank_name = '', payment_memo = ''
            WHERE club_name = ? AND attendance_date = ?
        ''', (club_name, attendance_date))
    else:
        default_fee = _get_club_default_fee(conn, club_name)
        att_rows = conn.execute('''
            SELECT id, player_id, player_name, COALESCE(plus_count, 0) AS plus_count, COALESCE(fee_paid, 0) AS fee_paid
            FROM club_attendance
            WHERE club_name = ? AND attendance_date = ?
        ''', (club_name, attendance_date)).fetchall()
        for ar in att_rows:
            if not ar['fee_paid']:
                plus_cnt = max(0, int(ar['plus_count'] or 0))
                p_fee = _get_player_fee(conn, club_name, ar['player_name'], default_fee, player_id=ar['player_id']) * (1 + plus_cnt)
                conn.execute("UPDATE club_attendance SET fee_amount = ? WHERE id = ?", (p_fee, ar['id']))

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "date": attendance_date,
        "is_regular_meeting": new_regular
    })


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
            "SELECT id, name, default_fee FROM players WHERE club = ? ORDER BY name ASC",
            (club_name,)
        ).fetchall()
        for m in member_rows:
            mid = int(m['id'])
            mname = str(m['name']).strip()
            if mid in existing_pids or mname in existing_names:
                continue
            p_fee = (int(m['default_fee']) if m['default_fee'] is not None else default_fee) if is_regular else 0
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


@club_bp.route('/api/clubs/attendance/fee', methods=['POST'])
@club_or_admin_required
def update_club_attendance_fee():
    """개별 회원의 동반 인원, 회비 납부 상태, 납부 방식, 입금일, 은행, 메모 및 금액 저장 API (당시 이름 유지 · KST 기록)"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    player_name = (req.get('player_name') or '').strip()
    explicit_pid = req.get('player_id')

    if not club_name or not attendance_date or (not player_name and not explicit_pid):
        return jsonify({"status": "error", "message": "동호회명, 일자, 선수 이름이 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 회비 내역만 처리할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    is_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)
    default_fee = _get_club_default_fee(conn, club_name)

    is_only_plus_change = (
        'plus_count' in req
        and req.get('fee_paid') is None
        and not req.get('payment_method')
        and req.get('fee_amount') is None
    )
    if not is_regular and not is_only_plus_change:
        conn.close()
        return jsonify({
            "status": "error",
            "message": "일반모임(매월 3째주 토요일 정기모임 외)에서는 회비를 걷지 않습니다. 회비를 수납하려면 상단에서 [🗓️ 정기모임]으로 전환해주세요."
        }), 400

    row = _find_attendance_row(conn, club_name, attendance_date, player_name, explicit_pid=explicit_pid)
    resolved_pid = (row['player_id'] if row and row['player_id'] is not None else resolve_player_id(conn, player_name, club_name=club_name, explicit_id=explicit_pid))
    unit_fee = _get_player_fee(conn, club_name, row['player_name'] if row else player_name, default_fee, player_id=resolved_pid) if is_regular else 0

    if not row:
        default_status = 'planned' if attendance_date > today_str else 'attended'
        conn.execute('''
            INSERT INTO club_attendance (
                club_name, attendance_date, player_id, player_name, attendance_status,
                plus_count, fee_paid, fee_amount,
                payment_method, paid_date, bank_name, payment_memo, created_at
            )
            VALUES (?, ?, ?, ?, ?, 0, 0, ?, '', '', '', '', ?)
        ''', (club_name, attendance_date, resolved_pid, player_name, default_status, unit_fee, _now_kst_str()))
        row = _find_attendance_row(conn, club_name, attendance_date, player_name, explicit_pid=resolved_pid)

    cur_plus = max(0, int(row['plus_count'] or 0))
    cur_paid = bool(row['fee_paid'])
    cur_amt = int(row['fee_amount'] or 0)
    cur_method = (row['payment_method'] or '').strip()
    cur_paid_date = (row['paid_date'] or '').strip()
    cur_bank = (row['bank_name'] or '').strip()
    cur_memo = (row['payment_memo'] or '').strip()

    plus_changed = False
    if 'plus_count' in req and req['plus_count'] is not None:
        try:
            new_plus = max(0, min(10, int(req['plus_count'])))
        except (ValueError, TypeError):
            new_plus = cur_plus
        if new_plus != cur_plus:
            plus_changed = True
    else:
        new_plus = cur_plus

    if not is_regular:
        new_paid, new_method, new_amt = 0, '', 0
        new_paid_date, new_bank, new_memo = '', '', ''
    else:
        if 'payment_method' in req and req['payment_method'] is not None:
            req_method = str(req['payment_method']).strip()
            new_paid, new_method = (1, req_method) if req_method in ('transfer', 'cash') else (0, '')
        elif 'fee_paid' in req and req['fee_paid'] is not None:
            new_paid = 1 if bool(req['fee_paid']) else 0
            new_method = (cur_method if cur_method in ('transfer', 'cash') else 'cash') if new_paid == 1 else ''
        else:
            new_paid = 1 if cur_paid else 0
            new_method = cur_method if new_paid == 1 else ''

        if 'fee_amount' in req and req['fee_amount'] is not None and not plus_changed:
            try:
                new_amt = max(0, int(req['fee_amount']))
            except (ValueError, TypeError):
                new_amt = cur_amt if cur_amt > 0 else unit_fee * (1 + new_plus)
        elif plus_changed:
            prev_headcount = 1 + cur_plus
            derived_unit = int(round(cur_amt / prev_headcount)) if (cur_amt > 0 and prev_headcount > 0) else unit_fee
            new_amt = derived_unit * (1 + new_plus)
        else:
            new_amt = cur_amt if cur_amt >= 0 else unit_fee * (1 + new_plus)

        if new_paid == 1:
            new_paid_date = (str(req['paid_date']).strip() or today_str) if ('paid_date' in req and req['paid_date'] is not None) else (cur_paid_date or today_str)
            new_bank = str(req['bank_name']).strip() if ('bank_name' in req and req['bank_name'] is not None) else cur_bank
            new_memo = str(req['payment_memo']).strip() if ('payment_memo' in req and req['payment_memo'] is not None) else cur_memo
        else:
            new_paid_date, new_bank, new_memo = '', '', ''

    conn.execute('''
        UPDATE club_attendance
        SET plus_count = ?, fee_paid = ?, fee_amount = ?, payment_method = ?,
            paid_date = ?, bank_name = ?, payment_memo = ?
        WHERE id = ?
    ''', (new_plus, new_paid, new_amt, new_method, new_paid_date, new_bank, new_memo, row['id']))

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "player_id": row['player_id'],
        "player_name": row['player_name'],
        "attendance_status": row['attendance_status'],
        "plus_count": new_plus,
        "fee_paid": bool(new_paid),
        "fee_amount": new_amt,
        "payment_method": new_method,
        "paid_date": new_paid_date,
        "bank_name": new_bank,
        "payment_memo": new_memo
    })


@club_bp.route('/api/clubs/attendance/fee/bulk', methods=['POST'])
@club_or_admin_required
def bulk_update_club_attendance_fee():
    """특정 일자의 등록 인원 전체를 일괄 납부(계좌이체/현장현금) 또는 일괄 미납 처리하는 API"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    paid = 1 if bool(req.get('fee_paid', True)) else 0
    req_method = (req.get('payment_method') or 'cash').strip()
    target_method = req_method if req_method in ('transfer', 'cash') else 'cash'
    bulk_paid_date = (req.get('paid_date') or today_str).strip()
    bulk_bank_name = (req.get('bank_name') or '').strip()

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 회비만 일괄 처리할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    if not _get_meeting_type_for_date(conn, club_name, attendance_date):
        conn.close()
        return jsonify({
            "status": "error",
            "message": "일반모임(매월 3째주 토요일 정기모임 외)에서는 회비를 걷지 않습니다."
        }), 400

    default_fee = _get_club_default_fee(conn, club_name)

    if paid == 1:
        att_rows = conn.execute('''
            SELECT id, player_id, player_name,
                   COALESCE(plus_count, 0) AS plus_count,
                   COALESCE(fee_amount, 0) AS fee_amount,
                   COALESCE(paid_date, '') AS paid_date,
                   COALESCE(bank_name, '') AS bank_name
            FROM club_attendance
            WHERE club_name = ? AND attendance_date = ?
        ''', (club_name, attendance_date)).fetchall()

        for ar in att_rows:
            cur_amt = int(ar['fee_amount'] or 0)
            plus_cnt = max(0, int(ar['plus_count'] or 0))
            p_default = _get_player_fee(conn, club_name, ar['player_name'], default_fee, player_id=ar['player_id']) * (1 + plus_cnt)
            final_amt = cur_amt if cur_amt > 0 else p_default
            final_paid_date = bulk_paid_date or ar['paid_date'] or today_str
            final_bank = bulk_bank_name if bulk_bank_name else (ar['bank_name'] if target_method == 'transfer' else '')
            conn.execute('''
                UPDATE club_attendance
                SET fee_paid = 1, fee_amount = ?, payment_method = ?, paid_date = ?, bank_name = ?
                WHERE id = ?
            ''', (final_amt, target_method, final_paid_date, final_bank, ar['id']))
    else:
        conn.execute('''
            UPDATE club_attendance
            SET fee_paid = 0, payment_method = '', paid_date = '', bank_name = '', payment_memo = ''
            WHERE club_name = ? AND attendance_date = ?
        ''', (club_name, attendance_date))

    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "fee_paid": bool(paid), "payment_method": target_method if paid == 1 else ''})


@club_bp.route('/api/clubs/default_fee', methods=['POST'])
@club_or_admin_required
def update_club_default_fee():
    """동호회의 기본 정기모임 회비(1인 기준)를 저장하고 미납 회원에게 반영하는 API"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    attendance_date = (req.get('attendance_date') or '').strip()

    if not club_name:
        return jsonify({"status": "error", "message": "동호회명이 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 기본 회비만 변경할 수 있습니다."}), 403

    try:
        default_fee = max(0, int(req.get('default_fee', 10000)))
    except (ValueError, TypeError):
        return jsonify({"status": "error", "message": "올바른 회비 금액을 입력해주세요."}), 400

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    conn.execute("UPDATE clubs SET default_fee = ? WHERE name = ?", (default_fee, club_name))

    if attendance_date and _get_meeting_type_for_date(conn, club_name, attendance_date):
        custom_rows = conn.execute(
            "SELECT id, name FROM players WHERE club = ? AND default_fee IS NOT NULL",
            (club_name,)
        ).fetchall()
        custom_ids = {int(r['id']) for r in custom_rows}
        custom_names = {str(r['name']).strip() for r in custom_rows}

        att_rows = conn.execute('''
            SELECT id, player_id, player_name, COALESCE(plus_count, 0) AS plus_count
            FROM club_attendance
            WHERE club_name = ? AND attendance_date = ? AND COALESCE(fee_paid, 0) = 0
        ''', (club_name, attendance_date)).fetchall()

        for ar in att_rows:
            is_custom = (ar['player_id'] is not None and int(ar['player_id']) in custom_ids) or (ar['player_name'] in custom_names)
            if not is_custom:
                plus_cnt = max(0, int(ar['plus_count'] or 0))
                conn.execute(
                    "UPDATE club_attendance SET fee_amount = ? WHERE id = ?",
                    (default_fee * (1 + plus_cnt), ar['id'])
                )

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "default_fee": default_fee
    })


@club_bp.route('/api/clubs/member_fees', methods=['POST'])
@club_or_admin_required
def update_club_member_fees():
    """동호회 소속 회원들의 개인별 1인 기본 회비를 단건 또는 일괄 저장하는 API"""
    req = request.get_json(force=True)
    ctx = get_request_auth_context()
    club_name = (req.get('club_name') or '').strip()
    attendance_date = (req.get('attendance_date') or '').strip()
    fees_map = req.get('fees')

    if not club_name:
        return jsonify({"status": "error", "message": "동호회명이 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회 회원의 회비만 설정할 수 있습니다."}), 403

    if fees_map is None and req.get('player_name'):
        fees_map = {req.get('player_name').strip(): req.get('default_fee')}

    if not isinstance(fees_map, dict):
        return jsonify({"status": "error", "message": "저장할 회원 회비 데이터가 올바르지 않습니다."}), 400

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    club_default_fee = _get_club_default_fee(conn, club_name)
    is_regular_date = bool(attendance_date and _get_meeting_type_for_date(conn, club_name, attendance_date))

    updated_count = 0
    for p_name, raw_val in fees_map.items():
        clean_name = (p_name or '').strip()
        if not clean_name:
            continue

        if raw_val is None or str(raw_val).strip() == '':
            db_fee = None
            effective_unit_fee = club_default_fee
        else:
            try:
                db_fee = max(0, int(raw_val))
                effective_unit_fee = db_fee
            except (ValueError, TypeError):
                continue

        target_pid = resolve_player_id(conn, clean_name, club_name=club_name, allow_history_lookup=True)
        if target_pid is not None:
            cur = conn.execute(
                "UPDATE players SET default_fee = ? WHERE id = ? AND club = ?",
                (db_fee, target_pid, club_name)
            )
            if cur.rowcount == 0 and ctx['role'] == 'admin':
                conn.execute("UPDATE players SET default_fee = ? WHERE id = ?", (db_fee, target_pid))
        else:
            cur = conn.execute(
                "UPDATE players SET default_fee = ? WHERE club = ? AND name = ?",
                (db_fee, club_name, clean_name)
            )
            if cur.rowcount == 0 and ctx['role'] == 'admin':
                same_name_cnt = conn.execute("SELECT COUNT(*) FROM players WHERE name = ?", (clean_name,)).fetchone()[0]
                if same_name_cnt == 1:
                    conn.execute("UPDATE players SET default_fee = ? WHERE name = ?", (db_fee, clean_name))

        updated_count += 1

        if is_regular_date:
            att_row = _find_attendance_row(conn, club_name, attendance_date, clean_name, explicit_pid=target_pid)
            if att_row:
                plus_cnt = max(0, int(att_row['plus_count'] or 0))
                conn.execute(
                    "UPDATE club_attendance SET fee_amount = ? WHERE id = ?",
                    (effective_unit_fee * (1 + plus_cnt), att_row['id'])
                )

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "updated_count": updated_count
    })


# =========================================================================
# 2. 분할된 회비 정산 장부 라우트 모듈 자동 등록
# =========================================================================

try:
    from routes import club_fee_ledger_routes  # noqa: E402, F401
except ImportError:
    import club_fee_ledger_routes  # noqa: E402, F401