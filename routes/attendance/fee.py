# routes/attendance/fee.py
# -*- coding: utf-8 -*-
# routes/club_attendance_routes.py(956줄)에서 분할: 회비 수납·기본회비·회원별 회비. 로직 변경 없음.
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
    _find_attendance_row,
)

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
    is_regular = _get_fee_collect_for_date(conn, club_name, attendance_date)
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
            "message": "일반모임에서는 회비를 걷지 않습니다. 회비를 수납하려면 상단에서 [🗓️ 정기모임]으로 전환해주세요."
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
            new_paid, new_method = (1, req_method) if req_method in ('transfer', 'cash', 'sponsor') else (0, '')
        elif 'fee_paid' in req and req['fee_paid'] is not None:
            new_paid = 1 if bool(req['fee_paid']) else 0
            new_method = (cur_method if cur_method in ('transfer', 'cash', 'sponsor') else 'cash') if new_paid == 1 else ''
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
    if not _get_fee_collect_for_date(conn, club_name, attendance_date):
        conn.close()
        return jsonify({
            "status": "error",
            "message": "일반모임에서는 회비를 걷지 않습니다."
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
