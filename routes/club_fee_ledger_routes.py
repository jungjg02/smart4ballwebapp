# routes/club_fee_ledger_routes.py
# -*- coding: utf-8 -*-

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

RECEIPT_TOKEN_SALT = 'smart-4ball-receipt-access-v1'
RECEIPT_TOKEN_MAX_AGE_SECONDS = 7200  # 영수증 서명 URL 유효시간 (2시간)
MAX_SCAN_IMAGE_BYTES = 12 * 1024 * 1024  # AI 스캔 업로드 최대 용량 (12MB)


def _get_receipt_serializer():
    """영수증 이미지 <img> 및 다운로드 전용 단기 서명 토큰 직렬화기를 반환합니다."""
    secret = current_app.secret_key or 'smart-4ball-fallback-secret'
    return URLSafeTimedSerializer(secret, salt=RECEIPT_TOKEN_SALT)


def _generate_receipt_access_token(filename, club_name):
    """특정 영수증 파일명과 소속 동호회에 바인딩된 단기 서명 토큰을 발급합니다."""
    clean_file = os.path.basename((filename or '').strip())
    clean_club = (club_name or '').strip()
    if not clean_file or not clean_club:
        return ''
    try:
        return _get_receipt_serializer().dumps({'f': clean_file, 'c': clean_club})
    except Exception:
        return ''


def _verify_receipt_access_token(token, expected_filename):
    """단기 서명 토큰의 유효성·만료 여부·파일명 일치를 검증하고 소속 동호회명을 반환합니다."""
    raw_token = (token or '').strip()
    if not raw_token:
        return None
    try:
        payload = _get_receipt_serializer().loads(raw_token, max_age=RECEIPT_TOKEN_MAX_AGE_SECONDS)
    except (BadSignature, SignatureExpired, Exception):
        return None

    if not isinstance(payload, dict):
        return None
    if os.path.basename(str(payload.get('f') or '').strip()) != expected_filename:
        return None
    club_val = str(payload.get('c') or '').strip()
    return club_val or None


def _build_signed_receipt_url(filename, club_name):
    """<img> 태그 및 다운로드 링크에서 쿠키/헤더 충돌 없이 안전하게 로드되는 서명 영수증 URL을 생성합니다."""
    clean_file = os.path.basename((filename or '').strip())
    if not clean_file:
        return ''
    base_url = f"/api/clubs/fee_ledger/receipt/{quote(clean_file)}"
    tok = _generate_receipt_access_token(clean_file, club_name)
    if tok:
        return f"{base_url}?rt={quote(tok, safe='')}"
    return base_url


# =========================================================================
# 1. Gemini Vision AI 영수증 스캔 설정 · 연결 테스트 · 이미지 분석 API
# =========================================================================

@club_bp.route('/api/system/gemini_vision/config', methods=['GET', 'POST'])
@admin_required
def handle_gemini_vision_config():
    """Gemini Vision API 키(마스킹 반환) 및 모델 설정 조회·저장 API (최고 시스템 관리자 전용)"""
    if request.method == 'GET':
        cfg = get_gemini_vision_config()
        return jsonify({
            "status": "ok",
            "configured": cfg['configured'],
            "model": cfg['model'],
            "key_source": cfg['key_source'],
            "masked_key": cfg['masked_key'],
        })

    req = request.get_json(silent=True) or {}
    api_key = req.get('api_key')
    model = req.get('model')
    clear_key = bool(req.get('clear_key', False))

    try:
        saved = save_gemini_vision_config(api_key=api_key, model=model, clear_key=clear_key)
        return jsonify({
            "status": "ok",
            "configured": saved['configured'],
            "model": saved['model'],
            "key_source": saved['key_source'],
            "masked_key": saved['masked_key'],
            "message": "Gemini API 키가 삭제되었습니다." if clear_key else "Gemini Vision 영수증 스캔 설정이 저장되었습니다."
        })
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"Gemini 설정 저장 실패: {str(e)}"}), 500


@club_bp.route('/api/system/gemini_vision/test', methods=['POST'])
@admin_required
def test_gemini_vision_api():
    """Gemini Vision API 키 및 모델 연결 테스트 API (최고 시스템 관리자 전용)"""
    req = request.get_json(silent=True) or {}
    api_key = req.get('api_key')
    model = req.get('model')

    try:
        res = test_gemini_vision_connection(api_key=api_key, model=model)
        return jsonify({
            "status": "ok",
            "model": res['model'],
            "message": f"✅ Gemini Vision API 연결 성공!\n• 사용 모델: {res['model']}\n• 응답 확인: {res['reply_preview']}"
        })
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"❌ {str(e)}"}), 400


@club_bp.route('/api/clubs/fee_ledger/scan_receipt', methods=['POST'])
@club_or_admin_required
def scan_club_fee_receipt_with_ai():
    """
    업로드된 영수증 이미지를 Gemini Vision API로 분석하여 상호명·일자·결제수단·총액·품목 목록을 반환하는 API
    - API 키 미설정 시 status='unconfigured' (HTTP 200) 반환 ➔ 프론트엔드에서 기존 Tesseract.js로 자동 폴백
    """
    club_name = (request.form.get('club_name') or '').strip()
    if club_name and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 영수증만 스캔할 수 있습니다."}), 403

    receipt_file = request.files.get('receipt_file')
    if not receipt_file or not receipt_file.filename:
        return jsonify({"status": "error", "message": "분석할 영수증 이미지 파일이 필요합니다."}), 400

    img_bytes = receipt_file.read()
    if not img_bytes:
        return jsonify({"status": "error", "message": "영수증 이미지 파일이 비어 있습니다."}), 400
    if len(img_bytes) > MAX_SCAN_IMAGE_BYTES:
        return jsonify({"status": "error", "message": "영수증 이미지 크기가 너무 큽니다. (최대 12MB)"}), 400

    try:
        result = analyze_receipt_image_with_gemini(
            img_bytes,
            mime_type=receipt_file.mimetype or 'image/jpeg',
            filename=receipt_file.filename or ''
        )
        if not result.get('configured'):
            return jsonify({
                "status": "unconfigured",
                "configured": False,
                "message": "Gemini API 키가 아직 설정되지 않아 기본 OCR로 전환합니다."
            })

        return jsonify({
            "status": "ok",
            "configured": True,
            "model": result.get('model') or '',
            "data": result.get('data') or {}
        })
    except ValueError as ve:
        return jsonify({"status": "error", "configured": True, "message": str(ve)}), 400
    except Exception as e:
        return jsonify({"status": "error", "configured": True, "message": str(e)}), 502


# =========================================================================
# 2. 회비 정산 장부 (기간별 결산 · 통장식 통합내역 · 영수증 세부 품목 연동) API
# =========================================================================

@club_bp.route('/api/clubs/fee_ledger/receipt/<filename>', methods=['GET'])
def serve_club_fee_receipt(filename):
    """
    저장된 지출 영수증 이미지 파일을 반환하는 엔드포인트 (static 외부 uploads/receipts/ 보호 경로 전용 서빙)
    - 1순위: 관리자(admin) 또는 해당 동호회 운영자(club_admin) 세션·헤더 인증
    - 2순위: 정산 장부 API가 발급한 단기 서명 토큰(?rt=...) 검증 (<img> 태그 멀티 탭·쿠키 충돌 방지)
    """
    raw_name = (filename or '').strip()
    safe_name = os.path.basename(raw_name)
    if not safe_name or safe_name != raw_name or safe_name in ('.', '..'):
        return jsonify({"status": "error", "message": "잘못된 파일명입니다."}), 400

    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] in ('admin', 'club_admin'):
        if ctx['role'] == 'club_admin':
            conn = get_db_connection()
            try:
                _ensure_attendance_and_fee_schema(conn)
                owner_row = conn.execute(
                    "SELECT club_name FROM club_fee_ledger WHERE receipt_image = ? LIMIT 1",
                    (safe_name,)
                ).fetchone()
            finally:
                conn.close()
            if not owner_row:
                return jsonify({"status": "error", "message": "영수증 파일을 찾을 수 없습니다."}), 404
            if not is_authorized_for_club(owner_row['club_name']):
                return jsonify({"status": "error", "message": "타 동호회의 영수증에는 접근할 수 없습니다."}), 403
        return send_from_directory(_get_receipt_upload_dir(), safe_name)

    signed_token = (request.args.get('rt') or '').strip()
    signed_club = _verify_receipt_access_token(signed_token, safe_name)
    if not signed_club:
        return jsonify({
            "status": "error",
            "message": "관리자 또는 동호회 운영자 인증이 필요하거나 영수증 열람 토큰이 만료되었습니다."
        }), 401

    conn = get_db_connection()
    try:
        _ensure_attendance_and_fee_schema(conn)
        owner_row = conn.execute(
            "SELECT club_name FROM club_fee_ledger WHERE receipt_image = ? AND club_name = ? LIMIT 1",
            (safe_name, signed_club)
        ).fetchone()
    finally:
        conn.close()

    if not owner_row:
        return jsonify({"status": "error", "message": "영수증 파일을 찾을 수 없습니다."}), 404

    return send_from_directory(_get_receipt_upload_dir(), safe_name)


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
    if period not in ('month', '3months', 'year', 'all'):
        period = 'month'

    raw_month = (request.args.get('month') or today_str[:7]).strip()
    target_month = raw_month if re.match(r'^\d{4}-\d{2}$', raw_month) else today_str[:7]

    raw_year = (request.args.get('year') or target_month[:4] or today_str[:4]).strip()
    target_year = raw_year if re.match(r'^\d{4}$', raw_year) else today_str[:4]

    if period == 'month':
        start_date = f"{target_month}-01"
        end_date = f"{target_month}-31"
        period_label = f"{int(target_month[:4])}년 {int(target_month[5:7])}월"
    elif period == '3months':
        start_ym = _shift_year_month(target_month, -2)
        start_date = f"{start_ym}-01"
        end_date = f"{target_month}-31"
        period_label = f"최근 3개월 ({start_ym} ~ {target_month})"
    elif period == 'year':
        start_date = f"{target_year}-01-01"
        end_date = f"{target_year}-12-31"
        period_label = f"{target_year}년 연간"
    else:
        start_date = "0000-01-01"
        end_date = "9999-12-31"
        period_label = "전체 기간 누적"

    conn = get_db_connection()
    _ensure_attendance_and_fee_schema(conn)

    # 1. 전기 이월 잔액 계산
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

    all_players_rows = conn.execute("SELECT id, name, handicap, club FROM players ORDER BY name ASC").fetchall()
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
        member_map[f"id:{pid}"] = {
            "player_id": pid,
            "player_name": cur_nm,
            "former_names": f_names,
            "handicap": int(p['handicap'] or 100),
            "is_member": True,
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
            is_club_mem = bool(p_info_db and (p_info_db.get('club') or '').strip() == club_name)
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
            "attended_days": 0,
            "total_headcount": 0,
            "paid_count": 0,
            "paid_amount": 0,
            "unpaid_count": 0,
            "unpaid_amount": 0
        })
        if p_name != m_info["player_name"] and p_name not in m_info["former_names"]:
            m_info["former_names"].append(p_name)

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
                    "payment_method": method if method in ('transfer', 'cash') else 'cash',
                    "in_amount": amt,
                    "out_amount": 0,
                    "receipt_image": "",
                    "receipt_url": "",
                    "items": [],
                    "items_count": 0,
                    "_sort_key": (paid_dt, 0, int(r['id']))
                })
        else:
            d_info["unpaid_teams"] += 1
            d_info["unpaid_amount"] += amt
            m_info["unpaid_count"] += 1
            m_info["unpaid_amount"] += amt
            month_fee_unpaid += amt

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
        "member_summary": member_summary
    })


@club_bp.route('/api/clubs/fee_ledger/add', methods=['POST'])
@club_or_admin_required
def add_club_fee_ledger_entry():
    """동호회 지출 또는 기타 수입 장부 내역 등록 API (DB 커밋 실패 시 업로드 영수증 파일 자동 롤백 정리 · KST 기록)"""
    is_multipart = bool(request.content_type and 'multipart/form-data' in request.content_type)
    req = request.form if is_multipart else (request.get_json(silent=True) or {})

    club_name = (req.get('club_name') or '').strip()
    today_str = _today_kst_str()
    entry_date = (req.get('entry_date') or today_str).strip()
    entry_type = (req.get('entry_type') or 'expense').strip()
    category = (req.get('category') or ('찬조금' if entry_type == 'income' else '구장비')).strip()
    payment_method = (req.get('payment_method') or 'transfer').strip()
    description = (req.get('description') or '').strip()

    if not club_name or not entry_date:
        return jsonify({"status": "error", "message": "동호회명과 일자가 필요합니다."}), 400
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 장부 내역만 등록할 수 있습니다."}), 403

    if entry_type not in ('expense', 'income'):
        entry_type = 'expense'
    if payment_method not in VALID_LEDGER_PAYMENT_METHODS:
        payment_method = 'transfer'

    try:
        amount = max(0, int(req.get('amount', 0)))
    except (ValueError, TypeError):
        return jsonify({"status": "error", "message": "올바른 금액을 입력해주세요."}), 400
    if amount <= 0:
        return jsonify({"status": "error", "message": "0원보다 큰 금액을 입력해주세요."}), 400

    saved_receipt = ''
    receipt_file = request.files.get('receipt_file') if is_multipart else None
    if receipt_file and receipt_file.filename:
        try:
            saved_receipt = _save_receipt_file(receipt_file)
        except ValueError as ve:
            return jsonify({"status": "error", "message": str(ve)}), 400
        except Exception as e:
            return jsonify({"status": "error", "message": f"영수증 저장 중 오류가 발생했습니다: {str(e)}"}), 500

    raw_items = req.get('items_json') if 'items_json' in req else req.get('items')

    conn = get_db_connection()
    try:
        _ensure_attendance_and_fee_schema(conn)
        cur = conn.execute('''
            INSERT INTO club_fee_ledger (club_name, entry_date, entry_type, category, payment_method, amount, description, receipt_image, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (club_name, entry_date, entry_type, category, payment_method, amount, description, saved_receipt, _now_kst_str()))
        new_ledger_id = int(cur.lastrowid)

        saved_items = []
        if raw_items is not None:
            saved_items = _replace_ledger_items(
                conn,
                new_ledger_id,
                club_name,
                raw_items,
                fallback_category=category
            )

        conn.commit()
    except Exception as e:
        try:
            conn.rollback()
        except Exception:
            pass
        if saved_receipt:
            _remove_receipt_file(saved_receipt)
        return jsonify({"status": "error", "message": f"장부 등록 중 DB 오류가 발생했습니다: {str(e)}"}), 500
    finally:
        conn.close()

    return jsonify({
        "status": "ok",
        "id": new_ledger_id,
        "receipt_image": saved_receipt,
        "items_count": len(saved_items)
    })


@club_bp.route('/api/clubs/fee_ledger/<int:entry_id>', methods=['PUT', 'POST'])
@club_or_admin_required
def update_club_fee_ledger_entry(entry_id):
    """동호회 지출/기타수입 장부 내역 수정 API (DB 커밋 성공 후 기존 영수증 삭제 · 실패 시 신규 업로드 파일 롤백)"""
    is_multipart = bool(request.content_type and 'multipart/form-data' in request.content_type)
    req = request.form if is_multipart else (request.get_json(silent=True) or {})

    conn = get_db_connection()
    uploaded_new_receipt = ''
    receipt_to_remove_after_commit = ''
    try:
        _ensure_attendance_and_fee_schema(conn)

        existing = conn.execute(
            "SELECT id, club_name, entry_date, entry_type, category, payment_method, amount, description, COALESCE(receipt_image, '') AS receipt_image FROM club_fee_ledger WHERE id = ?",
            (entry_id,)
        ).fetchone()
        if not existing:
            return jsonify({"status": "error", "message": "수정할 장부 내역을 찾을 수 없습니다."}), 404
        if not is_authorized_for_club(existing['club_name']):
            return jsonify({"status": "error", "message": "본인 소속 동호회의 장부 내역만 수정할 수 있습니다."}), 403

        entry_date = (req.get('entry_date') or existing['entry_date']).strip()
        entry_type = (req.get('entry_type') or existing['entry_type']).strip()
        if entry_type not in ('expense', 'income'):
            entry_type = existing['entry_type']

        category = (req.get('category') or existing['category'] or ('찬조금' if entry_type == 'income' else '구장비')).strip()
        payment_method = (req.get('payment_method') or existing['payment_method']).strip()
        if payment_method not in VALID_LEDGER_PAYMENT_METHODS:
            payment_method = existing['payment_method'] if existing['payment_method'] in VALID_LEDGER_PAYMENT_METHODS else 'transfer'

        description = (req.get('description') if req.get('description') is not None else existing['description']).strip()

        if not entry_date:
            return jsonify({"status": "error", "message": "일자를 입력해주세요."}), 400

        try:
            amount = max(0, int(req.get('amount', existing['amount'])))
        except (ValueError, TypeError):
            return jsonify({"status": "error", "message": "올바른 금액을 입력해주세요."}), 400
        if amount <= 0:
            return jsonify({"status": "error", "message": "0원보다 큰 금액을 입력해주세요."}), 400

        old_receipt = (existing['receipt_image'] or '').strip()
        new_receipt = old_receipt
        remove_flag = str(req.get('remove_receipt') or '').strip().lower() in ('1', 'true', 'yes', 'on')
        receipt_file = request.files.get('receipt_file') if is_multipart else None

        if receipt_file and receipt_file.filename:
            try:
                uploaded_new_receipt = _save_receipt_file(receipt_file)
                new_receipt = uploaded_new_receipt
                if old_receipt and old_receipt != new_receipt:
                    receipt_to_remove_after_commit = old_receipt
            except ValueError as ve:
                return jsonify({"status": "error", "message": str(ve)}), 400
            except Exception as e:
                return jsonify({"status": "error", "message": f"영수증 저장 오류: {str(e)}"}), 500
        elif remove_flag:
            if old_receipt:
                receipt_to_remove_after_commit = old_receipt
            new_receipt = ''

        conn.execute('''
            UPDATE club_fee_ledger
            SET entry_date = ?, entry_type = ?, category = ?, payment_method = ?, amount = ?, description = ?, receipt_image = ?
            WHERE id = ?
        ''', (entry_date, entry_type, category, payment_method, amount, description, new_receipt, entry_id))

        items_count = None
        if 'items_json' in req or 'items' in req:
            raw_items = req.get('items_json') if 'items_json' in req else req.get('items')
            saved_items = _replace_ledger_items(
                conn,
                entry_id,
                existing['club_name'],
                raw_items,
                fallback_category=category
            )
            items_count = len(saved_items)

        conn.commit()
    except Exception as e:
        try:
            conn.rollback()
        except Exception:
            pass
        if uploaded_new_receipt:
            _remove_receipt_file(uploaded_new_receipt)
        return jsonify({"status": "error", "message": f"장부 수정 중 DB 오류가 발생했습니다: {str(e)}"}), 500
    finally:
        conn.close()

    # DB 커밋이 완료된 후에만 기존 영수증 파일을 디스크에서 제거
    if receipt_to_remove_after_commit:
        _remove_receipt_file(receipt_to_remove_after_commit)

    resp = {"status": "ok", "receipt_image": new_receipt}
    if items_count is not None:
        resp["items_count"] = items_count
    return jsonify(resp)


@club_bp.route('/api/clubs/fee_ledger/<int:entry_id>', methods=['DELETE'])
@club_or_admin_required
def delete_club_fee_ledger_entry(entry_id):
    """동호회 지출/기타수입 장부 내역, 연결된 영수증 세부 품목 및 첨부 영수증 파일 삭제 API (DB 커밋 후 디스크 삭제)"""
    conn = get_db_connection()
    receipt_to_delete = ''
    try:
        _ensure_attendance_and_fee_schema(conn)
        row = conn.execute(
            "SELECT club_name, COALESCE(receipt_image, '') AS receipt_image FROM club_fee_ledger WHERE id = ?",
            (entry_id,)
        ).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "삭제할 장부 내역을 찾을 수 없습니다."}), 404
        if not is_authorized_for_club(row['club_name']):
            return jsonify({"status": "error", "message": "본인 소속 동호회의 장부 내역만 삭제할 수 있습니다."}), 403

        receipt_to_delete = (row['receipt_image'] or '').strip()
        conn.execute("DELETE FROM club_fee_ledger_items WHERE ledger_id = ?", (entry_id,))
        conn.execute("DELETE FROM club_fee_ledger WHERE id = ?", (entry_id,))
        conn.commit()
    except Exception as e:
        try:
            conn.rollback()
        except Exception:
            pass
        return jsonify({"status": "error", "message": f"장부 삭제 중 DB 오류가 발생했습니다: {str(e)}"}), 500
    finally:
        conn.close()

    # DB 삭제 커밋이 성공한 직후 디스크 파일 정리
    if receipt_to_delete:
        _remove_receipt_file(receipt_to_delete)

    return jsonify({"status": "ok"})