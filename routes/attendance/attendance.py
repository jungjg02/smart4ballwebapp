# routes/attendance/attendance.py
# -*- coding: utf-8 -*-
# routes/club_attendance_routes.py(956줄)에서 분할: 출석 조회·모임메모·모임종류. 로직 변경 없음.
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
    _get_fee_collect_for_date,
    _get_meeting_note_for_date,
    _get_club_settings,
    _get_club_default_fee,
    _get_player_fee,
    _get_club_member_fees_map,
    _get_club_member_exemptions_map,
    _calc_attendance_fee,
    _find_attendance_row,
    _save_receipt_file,
    _remove_receipt_file,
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
    member_fee_exemptions = (
        _get_club_member_exemptions_map(conn, club_name)
        if is_manager_view
        else {}
    )

    # 현재 등록 선수 고유번호 -> 현재 이름·소속 매핑
    all_players = conn.execute("SELECT id, name, club FROM players").fetchall()
    current_name_by_pid = {int(p['id']): str(p['name']).strip() for p in all_players}
    club_pid_by_name = {
        str(p['name']).strip(): int(p['id'])
        for p in all_players if (p['club'] or '').strip() == club_name
    }

    meeting_override_rows = conn.execute('''
        SELECT meeting_date, is_regular, fee_collect, COALESCE(meeting_note, '') AS meeting_note, COALESCE(meeting_review, '') AS meeting_review
        FROM club_meeting_dates
        WHERE club_name = ? AND meeting_date LIKE ?
    ''', (club_name, f"{target_month}%")).fetchall()

    daily_meeting_types = {}
    daily_fee_collect = {}
    daily_meeting_notes = {}
    daily_meeting_reviews = {}
    for r in meeting_override_rows:
        m_dt = r['meeting_date']
        daily_meeting_types[m_dt] = bool(int(r['is_regular']))
        daily_fee_collect[m_dt] = bool(int(r['fee_collect'])) if r['fee_collect'] is not None else bool(int(r['is_regular']))
        note_val = str(r['meeting_note'] or '').strip()
        if note_val:
            daily_meeting_notes[m_dt] = note_val
        review_val = str(r['meeting_review'] or '')
        if review_val.strip():
            daily_meeting_reviews[m_dt] = review_val

    is_regular_meeting = _get_meeting_type_for_date(conn, club_name, target_date)
    meeting_note = _get_meeting_note_for_date(conn, club_name, target_date)
    is_third_saturday = _is_third_saturday_of_month(target_date)
    daily_meeting_types[target_date] = is_regular_meeting
    fee_collect = _get_fee_collect_for_date(conn, club_name, target_date)
    daily_fee_collect[target_date] = fee_collect
    if meeting_note:
        daily_meeting_notes[target_date] = meeting_note

    sponsorships = []
    daily_sponsorships = {}
    try:
        for r in conn.execute('''
            SELECT id, sponsor_date, player_name, amount, memo, COALESCE(photo, '') AS photo, COALESCE(photos, '') AS photos
            FROM club_sponsorships
            WHERE club_name = ? AND sponsor_date LIKE ?
            ORDER BY sponsor_date, id
        ''', (club_name, f"{target_month}%")).fetchall():
            photo_files = _sponsor_photo_list(r['photo'], r['photos'])
            photo_urls = []
            for pf in photo_files:
                try:
                    from routes.fee_ledger.receipt import _build_signed_receipt_url
                    photo_urls.append(_build_signed_receipt_url(pf, club_name))
                except Exception:
                    pass
            item = {"id": r['id'], "date": r['sponsor_date'], "player_name": r['player_name'],
                    "amount": int(r['amount'] or 0), "memo": r['memo'] or '',
                    "photo_url": photo_urls[0] if photo_urls else '', "photo_urls": photo_urls}
            sponsorships.append(item)
            daily_sponsorships.setdefault(r['sponsor_date'], []).append(item)
    except Exception:
        sponsorships = []
        daily_sponsorships = {}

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
    monthly_sponsor_total = 0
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
            fee_exempt = bool(member_fee_exemptions.get(cur_name, member_fee_exemptions.get(p_name, False)))
            if cur_name in member_fee_exemptions:
                member_fee_exemptions.setdefault(p_name, member_fee_exemptions[cur_name])
            # 과거 기록: 면제 회원은 본인분이 미납이 아니며, 동반자분은
            # 동호회 기본 회비로 부과되는 것이 기본값이다. 옛 계산으로
            # 금액이 0원으로 남은 동반 기록은 동반자분만 미납 금액으로 본다.
            if fee_exempt and not paid and amt == 0 and plus_cnt > 0:
                amt = int(default_fee) * plus_cnt
        else:
            fee_exempt = False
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
            "fee_exempt": fee_exempt,
            "payment_method": method,
            "paid_date": paid_dt,
            "bank_name": bank_nm,
            "payment_memo": pay_memo
        }

    for r in month_rows:
        d_str = r['attendance_date']
        if d_str not in daily_meeting_types:
            daily_meeting_types[d_str] = False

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
            elif detail_obj['payment_method'] == 'sponsor':
                monthly_sponsor_total += detail_obj['fee_amount']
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
        daily_cash_total = sum(v['fee_amount'] for v in attendee_details.values() if v['fee_paid'] and v.get('payment_method') not in ('transfer', 'sponsor'))
        daily_sponsor_total = sum(v['fee_amount'] for v in attendee_details.values() if v['fee_paid'] and v.get('payment_method') == 'sponsor')
        daily_paid_count = sum(1 for v in attendee_details.values() if v['fee_paid'])
    else:
        daily_fee_total = 0
        daily_transfer_total = 0
        daily_cash_total = 0
        daily_sponsor_total = 0
        daily_paid_count = 0

    conn.close()

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "attendance_enabled": attendance_enabled,
        "fee_enabled": fee_enabled,
        "is_regular_meeting": is_regular_meeting,
        "fee_collect": fee_collect,
        "daily_fee_collect": daily_fee_collect,
        "meeting_note": meeting_note,
        "meeting_review": daily_meeting_reviews.get(target_date, ""),
        "daily_meeting_reviews": daily_meeting_reviews,
        "sponsorships": sponsorships,
        "daily_sponsorships": daily_sponsorships,
        "is_third_saturday": is_third_saturday,
        "is_third_week": is_third_saturday,
        "daily_meeting_types": daily_meeting_types,
        "daily_meeting_notes": daily_meeting_notes,
        "default_fee": default_fee if is_manager_view else 0,
        "member_fees": member_fees if is_manager_view else {},
        "member_custom_fees": member_custom_fees if is_manager_view else {},
        "member_fee_exemptions": member_fee_exemptions if is_manager_view else {},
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
        "daily_sponsor_total": daily_sponsor_total,
        "daily_paid_count": daily_paid_count,
        "monthly_headcount": monthly_headcount,
        "monthly_fee_total": monthly_fee_total,
        "monthly_transfer_total": monthly_transfer_total,
        "monthly_cash_total": monthly_cash_total,
        "monthly_sponsor_total": monthly_sponsor_total,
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


@club_bp.route('/api/clubs/attendance/meeting_review', methods=['POST'])
@club_or_admin_required
def update_club_meeting_review():
    """특정 일자의 정모·번개 후기 메모(글자 제한 없음)를 저장/수정/삭제하는 API"""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()
    meeting_review = str(req.get('meeting_review') or '')

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 후기 메모만 변경할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    cur_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)

    conn.execute('''
        INSERT INTO club_meeting_dates (club_name, meeting_date, is_regular, meeting_review)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(club_name, meeting_date) DO UPDATE SET
            meeting_review = excluded.meeting_review
    ''', (club_name, attendance_date, 1 if cur_regular else 0, meeting_review))
    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "date": attendance_date,
        "meeting_review": meeting_review,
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
        INSERT INTO club_meeting_dates (club_name, meeting_date, is_regular, fee_collect)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(club_name, meeting_date) DO UPDATE SET
            is_regular = excluded.is_regular,
            fee_collect = excluded.fee_collect
    ''', (club_name, attendance_date, 1 if new_regular else 0, 1 if new_regular else 0))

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
                p_fee = _calc_attendance_fee(conn, club_name, ar['player_name'], default_fee, player_id=ar['player_id'], plus_count=plus_cnt)
                conn.execute("UPDATE club_attendance SET fee_amount = ? WHERE id = ?", (p_fee, ar['id']))

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "date": attendance_date,
        "is_regular_meeting": new_regular
    })


@club_bp.route('/api/clubs/attendance/fee_collect', methods=['POST'])
@club_or_admin_required
def toggle_club_fee_collect():
    """특정 일자의 회비 징수 여부를 모임 구분과 별도로 켜고 끄는 API.
    번개(일반모임)라도 켜면 회비·물품후원을 기록할 수 있습니다. 끄면 그날 납부 내역을 초기화합니다."""
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    attendance_date = (req.get('attendance_date') or req.get('date') or today_str).strip()

    if not club_name or not attendance_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 회비 징수 여부만 변경할 수 있습니다."}), 403

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    cur_regular = _get_meeting_type_for_date(conn, club_name, attendance_date)
    cur_collect = _get_fee_collect_for_date(conn, club_name, attendance_date)
    new_collect = bool(req['fee_collect']) if ('fee_collect' in req and req['fee_collect'] is not None) else (not cur_collect)

    conn.execute('''
        INSERT INTO club_meeting_dates (club_name, meeting_date, is_regular, fee_collect)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(club_name, meeting_date) DO UPDATE SET
            fee_collect = excluded.fee_collect
    ''', (club_name, attendance_date, 1 if cur_regular else 0, 1 if new_collect else 0))

    if not new_collect:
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
                p_fee = _calc_attendance_fee(conn, club_name, ar['player_name'], default_fee, player_id=ar['player_id'], plus_count=plus_cnt)
                conn.execute("UPDATE club_attendance SET fee_amount = ? WHERE id = ?", (p_fee, ar['id']))

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "date": attendance_date,
        "is_regular_meeting": cur_regular,
        "fee_collect": new_collect
    })


def _sponsor_photo_list(photo, photos):
    import json as _json
    files = []
    try:
        parsed = _json.loads(photos or '[]')
        if isinstance(parsed, list):
            files = [str(x) for x in parsed if x]
    except Exception:
        files = []
    if photo and photo not in files:
        files.insert(0, photo)
    return files


@club_bp.route('/api/clubs/attendance/sponsorship', methods=['POST'])
@club_or_admin_required
def add_club_sponsorship():
    # 회비 징수 여부와 상관없이 물품후원 기록 추가 (사진 첨부 시 multipart)
    req = request.form if request.files or request.form else request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    sponsor_date = (req.get('attendance_date') or req.get('date') or _today_kst_str()).strip()
    player_name = str(req.get('player_name') or '').strip()
    memo = str(req.get('memo') or '').strip()
    try:
        amount = int(req.get('amount') or 0)
    except (TypeError, ValueError):
        amount = 0
    if not club_name or not sponsor_date or not player_name:
        return jsonify({"status": "error", "message": "동호회명·일자·후원자명이 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 후원만 기록할 수 있습니다."}), 403
    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    conn.execute('''
        CREATE TABLE IF NOT EXISTS club_sponsorships (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            sponsor_date TEXT NOT NULL,
            player_name TEXT NOT NULL DEFAULT '',
            amount INTEGER NOT NULL DEFAULT 0,
            memo TEXT NOT NULL DEFAULT '',
            photo TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT ''
        )
    ''')
    for _col in ('photo', 'photos'):
        try:
            conn.execute(f"ALTER TABLE club_sponsorships ADD COLUMN {_col} TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass
    import json as _json
    photo_files = []
    uploads = request.files.getlist('photo') if request.files else []
    for upload in uploads:
        if upload and getattr(upload, 'filename', ''):
            try:
                photo_files.append(_save_receipt_file(upload))
            except ValueError as e:
                for pf in photo_files:
                    _remove_receipt_file(pf)
                conn.close()
                return jsonify({"status": "error", "message": str(e)}), 400
    cur = conn.execute(
        "INSERT INTO club_sponsorships (club_name, sponsor_date, player_name, amount, memo, photo, photos, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (club_name, sponsor_date, player_name, amount, memo,
         photo_files[0] if photo_files else '', _json.dumps(photo_files), _now_kst_str()))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "id": cur.lastrowid})


@club_bp.route('/api/clubs/attendance/sponsorship/delete', methods=['POST'])
@club_or_admin_required
def delete_club_sponsorship():
    # 물품후원 기록 삭제
    req = request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    try:
        sponsor_id = int(req.get('id') or 0)
    except (TypeError, ValueError):
        sponsor_id = 0
    if not club_name or not sponsor_id:
        return jsonify({"status": "error", "message": "동호회명과 기록 번호가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 후원만 삭제할 수 있습니다."}), 403
    conn = get_db_connection()
    old = conn.execute("SELECT COALESCE(photo, '') AS photo, COALESCE(photos, '') AS photos FROM club_sponsorships WHERE id = ? AND club_name = ?",
                       (sponsor_id, club_name)).fetchone()
    conn.execute("DELETE FROM club_sponsorships WHERE id = ? AND club_name = ?", (sponsor_id, club_name))
    if old:
        for pf in _sponsor_photo_list(old['photo'], old['photos']):
            _remove_receipt_file(pf)
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/api/clubs/attendance/sponsorship/update', methods=['POST'])
@club_or_admin_required
def update_club_sponsorship():
    # 물품후원 기록 수정 (사진 첨부 시 multipart)
    req = request.form if request.files or request.form else request.get_json(force=True)
    club_name = (req.get('club_name') or '').strip()
    player_name = str(req.get('player_name') or '').strip()
    memo = str(req.get('memo') or '').strip()
    try:
        sponsor_id = int(req.get('id') or 0)
        amount = int(req.get('amount') or 0)
    except (TypeError, ValueError):
        sponsor_id = 0
        amount = 0
    if not club_name or not sponsor_id or not player_name:
        return jsonify({"status": "error", "message": "동호회명·기록 번호·후원자명이 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 후원만 수정할 수 있습니다."}), 403
    conn = get_db_connection()
    for _col in ('photo', 'photos'):
        try:
            conn.execute(f"ALTER TABLE club_sponsorships ADD COLUMN {_col} TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass
    import json as _json
    uploads = [u for u in (request.files.getlist('photo') if request.files else [])
               if u and getattr(u, 'filename', '')]
    if uploads:
        new_photos = []
        try:
            for upload in uploads:
                new_photos.append(_save_receipt_file(upload))
        except ValueError as e:
            for pf in new_photos:
                _remove_receipt_file(pf)
            conn.close()
            return jsonify({"status": "error", "message": str(e)}), 400
        old = conn.execute("SELECT COALESCE(photo, '') AS photo, COALESCE(photos, '') AS photos FROM club_sponsorships WHERE id = ? AND club_name = ?",
                           (sponsor_id, club_name)).fetchone()
        conn.execute(
            "UPDATE club_sponsorships SET player_name = ?, amount = ?, memo = ?, photo = ?, photos = ? WHERE id = ? AND club_name = ?",
            (player_name, amount, memo, new_photos[0], _json.dumps(new_photos), sponsor_id, club_name))
        if old:
            for pf in _sponsor_photo_list(old['photo'], old['photos']):
                _remove_receipt_file(pf)
    else:
        conn.execute(
            "UPDATE club_sponsorships SET player_name = ?, amount = ?, memo = ? WHERE id = ? AND club_name = ?",
            (player_name, amount, memo, sponsor_id, club_name))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})
