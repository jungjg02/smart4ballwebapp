# routes/match/common.py
# -*- coding: utf-8 -*-
# match 라우트 공용 헬퍼 (원 routes/match_routes.py에서 이동, 로직 변경 없음)

import unicodedata
from flask import jsonify

try:
    from routes.auth_routes import (
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club
    )


def _normalize_club_name(val):
    """브라우저별 한글 유니코드(NFC/NFD) 및 앞뒤 공백 차이를 통일합니다."""
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


def _parse_table_no(val):
    """테이블 번호를 안전하게 정수로 변환합니다."""
    if val is None or str(val).strip() == '':
        return None
    try:
        return int(float(str(val).strip()))
    except (ValueError, TypeError):
        return None


def _validate_actor_scope(req_payload, target_club_name, target_table_no=None):
    """
    요청 주체(시스템 관리자 · 동호회 운영자 · 당구대 태블릿)가 대상 동호회 및 테이블 번호를
    조작할 권한이 있는지 교차 검증합니다. 권한이 없으면 HTTP 오류 응답 튜플을 반환합니다.
    """
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'admin':
        return None

    if ctx['valid'] and ctx['role'] == 'club_admin':
        if not is_authorized_for_club(target_club_name):
            return jsonify({
                "status": "error",
                "message": "타 동호회의 실시간 테이블 또는 경기 기록에는 접근할 수 없습니다."
            }), 403
        return None

    t_ctx = get_table_user_auth_context(req_payload)
    if not t_ctx['valid']:
        return jsonify({
            "status": "error",
            "message": "당구대 태블릿 인증 세션이 만료되었습니다. 다시 로그인해주세요."
        }), 401

    if not t_ctx['club_name'] or _normalize_club_name(t_ctx['club_name']) != _normalize_club_name(target_club_name):
        return jsonify({
            "status": "error",
            "message": "본인 소속 동호회의 당구대 및 경기 기록만 처리할 수 있습니다."
        }), 403

    if target_table_no is not None and t_ctx['table_no'] is None:
        return jsonify({"status": "error", "message": "배정된 당구대가 없는 태블릿 계정은 테이블을 제어할 수 없습니다."}), 403
    if target_table_no is not None and t_ctx['table_no'] is not None:
        if int(t_ctx['table_no']) != int(target_table_no):
            return jsonify({
                "status": "error",
                "message": f"본인에게 배정된 당구대({t_ctx['table_no']}번)만 제어할 수 있습니다."
            }), 403

    return None
