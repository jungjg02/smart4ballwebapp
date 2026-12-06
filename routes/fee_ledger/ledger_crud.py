# routes/fee_ledger/ledger_crud.py
# -*- coding: utf-8 -*-
# routes/club_fee_ledger_routes.py(977줄)에서 분할: 장부 추가·수정·삭제. 로직 변경 없음.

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
