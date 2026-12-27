# routes/fee_ledger/settlement.py
# -*- coding: utf-8 -*-
# routes/club_fee_ledger_routes.py(977줄)에서 분할: 회비 정산 리포트. 로직 변경 없음.
# get_club_fee_settlement(457줄)은 그대로 두되, `# 1. 전기 이월 잔액 계산` 블록만
# 같은 파일 안의 _calc_prev_balances 헬퍼로 추출했다 (입력/출력만 있고 로직 동일).

import calendar
import os
import re
import sqlite3
from urllib.parse import quote
from flask import request, jsonify, send_from_directory, current_app
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
from database import get_db_connection

try:
    from routes.club_routes import club_bp
except ImportError:
    from club_routes import club_bp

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
    from routes.club_attendance_helpers import (
        VALID_LEDGER_PAYMENT_METHODS,
        _now_kst_str,
        _today_kst_str,
        _get_receipt_upload_dir,
        _save_receipt_file,
        _remove_receipt_file,
        _shift_year_month,
        _ensure_attendance_and_fee_schema,
        _get_meeting_type_for_date,
        _get_meeting_note_for_date,
        _replace_ledger_items,
        _get_ledger_items_map,
    )
except ImportError:
    from club_attendance_helpers import (
        VALID_LEDGER_PAYMENT_METHODS,
        _now_kst_str,
        _today_kst_str,
        _get_receipt_upload_dir,
        _save_receipt_file,
        _remove_receipt_file,
        _shift_year_month,
        _ensure_attendance_and_fee_schema,
        _get_meeting_type_for_date,
        _get_meeting_note_for_date,
        _replace_ledger_items,
        _get_ledger_items_map,
    )

try:
    from services.receipt_vision_service import (
        get_gemini_vision_config,
        save_gemini_vision_config,
        analyze_receipt_image_with_gemini,
        test_gemini_vision_connection,
    )
except ImportError:
    from receipt_vision_service import (
        get_gemini_vision_config,
        save_gemini_vision_config,
        analyze_receipt_image_with_gemini,
        test_gemini_vision_connection,
    )


from .receipt import _build_signed_receipt_url


def _month_end_ym(ym):
    """'YYYY-MM' 형태 월 문자열의 실제 마지막 날을 'YYYY-MM-DD'로 반환.

    월말을 '-31'로 고정하면 2월('2027-02-31') 등 존재하지 않는 날짜가
    end_date로 노출된다. calendar.monthrange로 해당 월의 실제 일수를 구한다.
    """
    y, m = int(ym[:4]), int(ym[5:7])
    return f"{ym}-{calendar.monthrange(y, m)[1]:02d}"


def _calc_prev_balances(conn, club_name, start_date, period):
    """전기 이월 잔액(계좌/현금 입·출금 합계)을 계산합니다."""
    """get_club_fee_settlement의 `# 1. 전기 이월 잔액 계산` 블록을 그대로 옮긴 헬퍼.
    입력(conn, club_name, start_date, period)과 반환(4개 합계)만 있으며 로직 변경 없음."""
    prev_transfer_in = 0
    prev_cash_in = 0
    prev_transfer_out = 0
    prev_cash_out = 0

    if period != 'all':
        prev_att_rows = conn.execute('''
            SELECT COALESCE(payment_method, 'cash') AS payment_method,
                   COALESCE(SUM(fee_amount), 0) AS total_amt
            FROM club_attendance
            WHERE club_name = ? AND COALESCE(fee_paid, 0) = 1 AND attendance_date < ?
            GROUP BY COALESCE(payment_method, 'cash')
        ''', (club_name, start_date)).fetchall()

        for r in prev_att_rows:
            amt = int(r['total_amt'] or 0)
            if r['payment_method'] == 'transfer':
                prev_transfer_in += amt
            else:
                prev_cash_in += amt

        prev_ledger_rows = conn.execute('''
            SELECT entry_type,
                   COALESCE(payment_method, 'transfer') AS payment_method,
                   COALESCE(SUM(amount), 0) AS total_amt
            FROM club_fee_ledger
            WHERE club_name = ? AND entry_date < ?
            GROUP BY entry_type, COALESCE(payment_method, 'transfer')
        ''', (club_name, start_date)).fetchall()

        for r in prev_ledger_rows:
            amt = int(r['total_amt'] or 0)
            is_bank_side = (r['payment_method'] in ('transfer', 'card'))
            if r['entry_type'] == 'income':
                if is_bank_side:
                    prev_transfer_in += amt
                else:
                    prev_cash_in += amt
            else:
                if is_bank_side:
                    prev_transfer_out += amt
                else:
                    prev_cash_out += amt
    return prev_transfer_in, prev_cash_in, prev_transfer_out, prev_cash_out


@club_bp.route('/api/clubs/fee_settlement/<club_name>', methods=['GET'])
@club_or_admin_required
def get_club_fee_settlement(club_name):
    """
    동호회 기간별 회비 정산 리포트 및 통장식 통합 거래내역 조회 API
    - 통장식 거래내역(bank_transactions): 입금 당시 이름 보존 + 영수증 세부 품목(items) 병행 반환
    - 회원별 납부 현황(member_summary): 고유 회원번호(player_id)를 기준으로 개명 전·후 납부/미납 내역을 한 사람으로 합산
    - 영수증 이미지 URL(receipt_url): <img> 태그에서도 인증이 유지되도록 단기 서명 토큰(?rt=...)을 자동 부착
    """
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회의 회비 정산 장부에는 접근할 수 없습니다."}), 403

    today_str = _today_kst_str()
    period = (request.args.get('period') or 'month').strip().lower()
    if period not in ('month', '3months', 'year', 'year_full', 'all'):
        period = 'month'

    raw_month = (request.args.get('month') or today_str[:7]).strip()
    target_month = raw_month if re.match(r'^\d{4}-\d{2}$', raw_month) else today_str[:7]

    raw_year = (request.args.get('year') or target_month[:4] or today_str[:4]).strip()
    target_year = raw_year if re.match(r'^\d{4}$', raw_year) else today_str[:4]

    if period == 'month':
        start_date = f"{target_month}-01"
        end_date = _month_end_ym(target_month)
        period_label = f"{int(target_month[:4])}년 {int(target_month[5:7])}월"
    elif period == '3months':
        start_ym = _shift_year_month(target_month, -2)
        start_date = f"{start_ym}-01"
        end_date = _month_end_ym(target_month)
        period_label = f"최근 3개월 ({start_ym} ~ {target_month})"
    elif period == 'year':
        # 연 누계(YTD): 조회 월(target_month)까지만 집계한다. 조회 월이 속한
        # 연도와 같은 해면 1월 1일 ~ 조회 월 말일, 이미 끝난 과거 연도는
        # 해당 연도 전체(12월 31일까지), 미래 연도는 전체 구간(데이터 없음)이다.
        # 조회 월과 무관하게 연도 전체를 보던 기존 동작은 'year_full'로 유지한다.
        start_date = f"{target_year}-01-01"
        asof_year = int(target_month[:4])
        if int(target_year) == asof_year:
            end_date = _month_end_ym(target_month)
            period_label = f"{target_year}년 연간 누계 (1~{int(target_month[5:7])}월)"
        else:
            end_date = f"{target_year}-12-31"
            period_label = f"{target_year}년 연간"
    elif period == 'year_full':
        start_date = f"{target_year}-01-01"
        end_date = f"{target_year}-12-31"
        period_label = f"{target_year}년 연간 (전체)"
    else:
        start_date = "0000-01-01"
        end_date = "9999-12-31"
        period_label = "전체 기간 누적"

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)
    club_row = conn.execute(
        "SELECT default_fee FROM clubs WHERE name = ?", (club_name,)
    ).fetchone()
    club_default_fee = int(club_row['default_fee']) if club_row and club_row['default_fee'] is not None else 10000

    # 1. 전기 이월 잔액 계산
    prev_transfer_in, prev_cash_in, prev_transfer_out, prev_cash_out = _calc_prev_balances(
        conn, club_name, start_date, period
    )

    prev_transfer_balance = prev_transfer_in - prev_transfer_out
    prev_cash_balance = prev_cash_in - prev_cash_out
    prev_balance = prev_transfer_balance + prev_cash_balance

    # 2. 기간 내 모임 출석 및 정기회비 납부 내역 조회 (고유번호 기반 회원 통합)
    month_att_rows = conn.execute('''
        SELECT id, attendance_date, player_id, player_name,
               COALESCE(attendance_status, 'attended') AS attendance_status,
               COALESCE(plus_count, 0) AS plus_count,
               COALESCE(fee_paid, 0) AS fee_paid,
               COALESCE(fee_amount, 0) AS fee_amount,
               COALESCE(payment_method, '') AS payment_method,
               COALESCE(paid_date, '') AS paid_date,
               COALESCE(bank_name, '') AS bank_name,
               COALESCE(payment_memo, '') AS payment_memo
        FROM club_attendance
        WHERE club_name = ? AND attendance_date >= ? AND attendance_date <= ?
        ORDER BY attendance_date ASC, id ASC
    ''', (club_name, start_date, end_date)).fetchall()

    month_fee_transfer = 0
    month_fee_cash = 0
    month_fee_unpaid = 0
    daily_map = {}
    member_map = {}
    date_regular_cache = {}
    date_note_cache = {}
    raw_tx_list = []

    all_players_rows = conn.execute("SELECT id, name, handicap, club, COALESCE(is_active, 1) AS is_active, COALESCE(fee_exempt, 0) AS fee_exempt FROM players ORDER BY name ASC").fetchall()
    players_by_id = {int(p['id']): dict(p) for p in all_players_rows}
    club_name_to_pid = {}

    former_names_by_pid = {}
    try:
        for nr in conn.execute("SELECT player_id, old_name, new_name FROM player_name_history ORDER BY id DESC").fetchall():
            npid = int(nr['player_id'])
            flist = former_names_by_pid.setdefault(npid, [])
            for cand in (nr['old_name'], nr['new_name']):
                c_nm = str(cand or '').strip()
                if c_nm and c_nm not in flist:
                    flist.append(c_nm)
    except sqlite3.OperationalError:
        pass

    for p in all_players_rows:
        if (p['club'] or '').strip() != club_name:
            continue
        pid = int(p['id'])
        cur_nm = str(p['name']).strip()
        f_names = [fn for fn in former_names_by_pid.get(pid, []) if fn != cur_nm]
        # 탈퇴자(is_active=0)는 과거 납부 내역과 함께 유지하되 is_member=False로 표시
        # (삭제 전에는 행 자체가 없어 is_member=False로 떨어졌던 선례와 동일)
        p_active = bool(int(p['is_active'] or 0)) if p['is_active'] is not None else True
        member_map[f"id:{pid}"] = {
            "player_id": pid,
            "player_name": cur_nm,
            "former_names": f_names,
            "handicap": int(p['handicap'] or 100),
            "is_member": p_active,
            "fee_exempt": bool(int(p['fee_exempt'] or 0)),
            "attended_days": 0,
            "total_headcount": 0,
            "paid_count": 0,
            "paid_amount": 0,
            "unpaid_count": 0,
            "unpaid_amount": 0
        }
        club_name_to_pid[cur_nm] = pid
        for fn in f_names:
            club_name_to_pid.setdefault(fn, pid)

    for r in month_att_rows:
        d_str = r['attendance_date']
        if d_str not in date_regular_cache:
            date_regular_cache[d_str] = _get_meeting_type_for_date(conn, club_name, d_str)
            date_note_cache[d_str] = _get_meeting_note_for_date(conn, club_name, d_str)
        is_reg_day = date_regular_cache[d_str]
        day_note_str = date_note_cache[d_str]

        p_name = str(r['player_name'] or '').strip()
        raw_pid = r['player_id']
        pid = int(raw_pid) if raw_pid is not None else club_name_to_pid.get(p_name)

        if pid is not None:
            m_key = f"id:{pid}"
            p_info_db = players_by_id.get(pid)
            cur_display_name = str(p_info_db['name']).strip() if p_info_db else p_name
            cur_hc = int(p_info_db['handicap'] or 100) if p_info_db else 100
            p_active = bool(int(p_info_db['is_active'] or 0)) if (p_info_db and p_info_db.get('is_active') is not None) else True
            is_club_mem = bool(p_info_db and (p_info_db.get('club') or '').strip() == club_name and p_active)
            f_names = [fn for fn in former_names_by_pid.get(pid, []) if fn != cur_display_name]
            if p_name != cur_display_name and p_name not in f_names:
                f_names.append(p_name)
        else:
            m_key = f"name:{p_name}"
            cur_display_name = p_name
            cur_hc = 100
            is_club_mem = False
            f_names = []

        plus_cnt = max(0, int(r['plus_count'] or 0))
        headcount = 1 + plus_cnt
        fee_exempt = bool(
            pid is not None
            and players_by_id.get(pid)
            and int(players_by_id[pid].get('fee_exempt') or 0)
            and (players_by_id[pid].get('club') or '').strip() == club_name
        )
        paid = bool(r['fee_paid'])
        amt = int(r['fee_amount'] or 0)
        method = (r['payment_method'] or 'cash').strip()
        paid_dt = (r['paid_date'] or d_str).strip() or d_str
        bank_nm = (r['bank_name'] or '').strip()
        pay_memo = (r['payment_memo'] or '').strip()

        m_info = member_map.setdefault(m_key, {
            "player_id": pid,
            "player_name": cur_display_name,
            "former_names": f_names,
            "handicap": cur_hc,
            "is_member": is_club_mem,
            "fee_exempt": fee_exempt,
            "attended_days": 0,
            "total_headcount": 0,
            "paid_count": 0,
            "paid_amount": 0,
            "unpaid_count": 0,
            "unpaid_amount": 0
        })
        if p_name != m_info["player_name"] and p_name not in m_info["former_names"]:
            m_info["former_names"].append(p_name)
        if fee_exempt:
            m_info["fee_exempt"] = True

        m_info["attended_days"] += 1
        m_info["total_headcount"] += headcount

        if not is_reg_day and not paid:
            continue

        d_info = daily_map.setdefault(d_str, {
            "date": d_str,
            "is_regular_meeting": is_reg_day,
            "meeting_note": day_note_str,
            "total_teams": 0,
            "total_headcount": 0,
            "paid_teams": 0,
            "unpaid_teams": 0,
            "exempt_teams": 0,
            "transfer_amount": 0,
            "cash_amount": 0,
            "paid_amount": 0,
            "unpaid_amount": 0
        })
        d_info["total_teams"] += 1
        d_info["total_headcount"] += headcount

        if paid:
            d_info["paid_teams"] += 1
            d_info["paid_amount"] += amt
            m_info["paid_count"] += 1
            m_info["paid_amount"] += amt
            if method == 'transfer':
                month_fee_transfer += amt
                d_info["transfer_amount"] += amt
            elif method == 'sponsor':
                d_info["sponsor_amount"] = d_info.get("sponsor_amount", 0) + amt
            else:
                month_fee_cash += amt
                d_info["cash_amount"] += amt

            if amt > 0:
                plus_label = f" (+{plus_cnt}명)" if plus_cnt > 0 else ""
                sub_notes = []
                if day_note_str:
                    sub_notes.append(day_note_str)
                if paid_dt != d_str:
                    sub_notes.append(f"모임일 {d_str[5:]}")
                if bank_nm and method == 'transfer':
                    sub_notes.append(bank_nm)
                if pay_memo:
                    sub_notes.append(pay_memo)

                raw_tx_list.append({
                    "tx_id": f"att_{r['id']}",
                    "ledger_id": None,
                    "player_id": pid,
                    "current_name": cur_display_name,
                    "recorded_name": p_name,
                    "tx_date": paid_dt,
                    "meeting_date": d_str,
                    "tx_type": "fee_income",
                    "category": "정기회비",
                    "title": f"{p_name}{plus_label}",
                    "description": " · ".join(sub_notes),
                    "payment_method": method if method in ('transfer', 'cash', 'sponsor') else 'cash',
                    "in_amount": amt,
                    "out_amount": 0,
                    "receipt_image": "",
                    "receipt_url": "",
                    "items": [],
                    "items_count": 0,
                    "_sort_key": (paid_dt, 0, int(r['id']))
                })
        else:
            if fee_exempt:
                # 면제 회원은 본인분이 미납이 아니다(과거 기록 포함).
                # 동반자분만 동호회 기본 회비로 부과되며 그 금액은 미납으로 센다.
                # 옛 계산으로 0원이 남은 동반 기록은 동반자분 기본 부과로 본다.
                unpaid_amt = amt if amt > 0 else int(club_default_fee) * plus_cnt
            else:
                unpaid_amt = amt
            if fee_exempt and unpaid_amt == 0:
                d_info["exempt_teams"] += 1
            if unpaid_amt > 0:
                d_info["unpaid_teams"] += 1
                d_info["unpaid_amount"] += unpaid_amt
                m_info["unpaid_count"] += 1
                m_info["unpaid_amount"] += unpaid_amt
                month_fee_unpaid += unpaid_amt

    month_fee_income = month_fee_transfer + month_fee_cash

    # 3. 기간 내 지출 및 기타수입 장부 조회 + 연결된 영수증 세부 품목 일괄 조회
    ledger_rows = conn.execute('''
        SELECT id, entry_date, entry_type, category, payment_method, amount, description,
               COALESCE(receipt_image, '') AS receipt_image,
               created_at
        FROM club_fee_ledger
        WHERE club_name = ? AND entry_date >= ? AND entry_date <= ?
        ORDER BY entry_date DESC, id DESC
    ''', (club_name, start_date, end_date)).fetchall()

    ledger_items_map = _get_ledger_items_map(conn, [int(r['id']) for r in ledger_rows])
    gemini_cfg = get_gemini_vision_config(conn)

    month_extra_transfer = 0
    month_extra_card = 0
    month_extra_cash = 0
    month_exp_transfer = 0
    month_exp_card = 0
    month_exp_cash = 0
    ledger_entries = []
    expense_cat_acc = {}

    for r in ledger_rows:
        item = dict(r)
        lid = int(item['id'])
        amt = int(item['amount'] or 0)
        item['amount'] = amt
        rec_file = (item.get('receipt_image') or '').strip()
        item['receipt_image'] = rec_file
        item['receipt_url'] = _build_signed_receipt_url(rec_file, club_name) if rec_file else ''
        item_lines = ledger_items_map.get(lid, [])
        item['items'] = item_lines
        item['items_count'] = len(item_lines)
        method = item['payment_method'] if item['payment_method'] in VALID_LEDGER_PAYMENT_METHODS else 'transfer'
        item['payment_method'] = method
        is_inc = (item['entry_type'] == 'income')

        if is_inc:
            if method == 'transfer':
                month_extra_transfer += amt
            elif method == 'card':
                month_extra_card += amt
            else:
                month_extra_cash += amt
        else:
            if method == 'transfer':
                month_exp_transfer += amt
            elif method == 'card':
                month_exp_card += amt
            else:
                month_exp_cash += amt

            cat_name = (item.get('category') or '기타지출').strip() or '기타지출'
            cat_stat = expense_cat_acc.setdefault(cat_name, {
                "category": cat_name,
                "amount": 0,
                "count": 0,
                "receipt_count": 0
            })
            cat_stat["amount"] += amt
            cat_stat["count"] += 1
            if rec_file:
                cat_stat["receipt_count"] += 1

        ledger_entries.append(item)

        raw_tx_list.append({
            "tx_id": f"ldg_{lid}",
            "ledger_id": lid,
            "player_id": None,
            "current_name": "",
            "recorded_name": "",
            "tx_date": item['entry_date'],
            "meeting_date": "",
            "tx_type": "extra_income" if is_inc else "expense",
            "category": item['category'],
            "title": item['description'] or item['category'],
            "description": item['description'] or "",
            "payment_method": method,
            "in_amount": amt if is_inc else 0,
            "out_amount": 0 if is_inc else amt,
            "receipt_image": rec_file,
            "receipt_url": item['receipt_url'],
            "items": item_lines,
            "items_count": len(item_lines),
            "_sort_key": (item['entry_date'], 1 if is_inc else 2, lid)
        })

    month_extra_income = month_extra_transfer + month_extra_card + month_extra_cash
    month_expense = month_exp_transfer + month_exp_card + month_exp_cash
    month_total_income = month_fee_income + month_extra_income
    month_net = month_total_income - month_expense

    ending_transfer_balance = (
        prev_transfer_balance
        + month_fee_transfer
        + month_extra_transfer
        + month_extra_card
        - month_exp_transfer
        - month_exp_card
    )
    ending_cash_balance = prev_cash_balance + month_fee_cash + month_extra_cash - month_exp_cash
    ending_balance = ending_transfer_balance + ending_cash_balance

    sponsorships = []
    try:
        for r in conn.execute('''
            SELECT id, sponsor_date, player_name, amount, memo, COALESCE(photo, '') AS photo, COALESCE(photos, '') AS photos
            FROM club_sponsorships
            WHERE club_name = ? AND sponsor_date >= ? AND sponsor_date <= ?
            ORDER BY sponsor_date, id
        ''', (club_name, start_date, end_date)).fetchall():
            import json as _json
            try:
                _files = [str(x) for x in _json.loads(r['photos'] or '[]') if x]
            except Exception:
                _files = []
            if r['photo'] and r['photo'] not in _files:
                _files.insert(0, r['photo'])
            _urls = [_build_signed_receipt_url(pf, club_name) for pf in _files]
            sponsorships.append({"id": r['id'], "date": r['sponsor_date'], "player_name": r['player_name'],
                                 "amount": int(r['amount'] or 0), "memo": r['memo'] or '',
                                 "photo_url": _urls[0] if _urls else '', "photo_urls": _urls})
    except Exception:
        sponsorships = []
    sponsorship_total = sum(s['amount'] for s in sponsorships)

    conn.close()

    raw_tx_list.sort(key=lambda x: x['_sort_key'])
    cur_transfer_bal = prev_transfer_balance
    cur_cash_bal = prev_cash_balance
    for tx in raw_tx_list:
        delta = int(tx['in_amount']) - int(tx['out_amount'])
        if tx['payment_method'] in ('transfer', 'card'):
            cur_transfer_bal += delta
        else:
            cur_cash_bal += delta
        tx['running_transfer_balance'] = cur_transfer_bal
        tx['running_cash_balance'] = cur_cash_bal
        tx['running_balance'] = cur_transfer_bal + cur_cash_bal
        tx.pop('_sort_key', None)

    bank_transactions = list(reversed(raw_tx_list))

    expense_by_category = sorted(
        expense_cat_acc.values(),
        key=lambda x: (-x['amount'], x['category'])
    )
    for c_item in expense_by_category:
        c_item['ratio'] = round((c_item['amount'] / month_expense) * 100, 1) if month_expense > 0 else 0.0

    member_summary = sorted(
        member_map.values(),
        key=lambda x: (-x['unpaid_amount'], -x['paid_amount'], x['player_name'])
    )

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "period": period,
        "month": target_month,
        "year": target_year,
        "period_label": period_label,
        "start_date": start_date,
        "end_date": end_date,
        "ai_vision_configured": bool(gemini_cfg['configured']),
        "ai_vision_model": gemini_cfg['model'],
        "summary": {
            "prev_balance": prev_balance,
            "prev_transfer_balance": prev_transfer_balance,
            "prev_cash_balance": prev_cash_balance,
            "month_fee_income": month_fee_income,
            "month_fee_transfer": month_fee_transfer,
            "month_fee_cash": month_fee_cash,
            "month_fee_unpaid": month_fee_unpaid,
            "month_extra_income": month_extra_income,
            "month_extra_transfer": month_extra_transfer,
            "month_extra_card": month_extra_card,
            "month_extra_cash": month_extra_cash,
            "month_total_income": month_total_income,
            "month_expense": month_expense,
            "month_exp_transfer": month_exp_transfer,
            "month_exp_card": month_exp_card,
            "month_exp_cash": month_exp_cash,
            "month_net": month_net,
            "ending_balance": ending_balance,
            "ending_transfer_balance": ending_transfer_balance,
            "ending_cash_balance": ending_cash_balance
        },
        "expense_by_category": expense_by_category,
        "bank_transactions": bank_transactions,
        "daily_fee_summary": list(daily_map.values()),
        "ledger_entries": ledger_entries,
        "member_summary": member_summary,
        "sponsorships": sponsorships,
        "sponsorship_total": sponsorship_total
    })
