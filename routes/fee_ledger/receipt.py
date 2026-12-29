# routes/fee_ledger/receipt.py
# -*- coding: utf-8 -*-
# routes/club_fee_ledger_routes.py(977줄)에서 분할: 영수증 서명 토큰·Gemini 설정·AI 스캔·영수증 제공. 로직 변경 없음.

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
    # 매직 바이트 검증은 저장 경로와 같은 구현을 공유한다 (shim 재노출 목록에 없어 직접 import).
    from routes.attendance.helpers import _validate_receipt_image_header
except ImportError:
    from attendance.helpers import _validate_receipt_image_header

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

    # 상한+1바이트까지만 읽어, 거대한 업로드를 통째로 메모리에 올리지 않는다.
    img_bytes = receipt_file.read(MAX_SCAN_IMAGE_BYTES + 1)
    if not img_bytes:
        return jsonify({"status": "error", "message": "영수증 이미지 파일이 비어 있습니다."}), 400
    if len(img_bytes) > MAX_SCAN_IMAGE_BYTES:
        return jsonify({"status": "error", "message": "영수증 이미지 크기가 너무 큽니다. (최대 12MB)"}), 400

    # 클라이언트가 보낸 확장자/MIME을 신뢰하지 않고 매직 바이트로 실제 형식을
    # 판정한다. 확장자가 있으면 실제 형식과 일치해야 하며, Gemini에는 판정된
    # MIME/대표 확장자만 넘긴다 (분석 서비스가 파일명 확장자로 MIME을 다시
    # 추정하므로 원본 파일명을 그대로 넘기지 않는다).
    _, upload_ext = os.path.splitext((receipt_file.filename or '').strip().lower())
    try:
        _kind, detected_mime, canonical_ext = _validate_receipt_image_header(
            img_bytes[:1024], upload_ext
        )
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400

    try:
        result = analyze_receipt_image_with_gemini(
            img_bytes,
            mime_type=detected_mime,
            filename=f'receipt{canonical_ext}'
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
