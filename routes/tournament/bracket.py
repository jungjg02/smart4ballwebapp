# routes/tournament/bracket.py
# -*- coding: utf-8 -*-
# 토너먼트 대진표 조회·생성·초기화 API
# (원 routes/tournament_routes.py에서 이동, 로직 변경 없음)

from flask import request
from database import get_db_connection
from tournament_logic import (
    load_tournament_data, save_tournament_data,
    generate_bracket_data, reassign_tables,
)

from . import tournament_bp
from .common import _normalize_text, _no_cache_json, _release_live_table_for_tournament

try:
    from routes.auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )


@tournament_bp.route('/api/data', methods=['GET'])
def get_data():
    """
    토너먼트 대회 전체 진행 데이터(대진표, 경기 스코어, 배정 테이블, 주최 동호회) 조회 API
    - 동호회 전용 운영자(club_admin) 세션일 경우 타 동호회 대진표 노출을 차단하고 본인 동호회 기준으로 반환합니다.
    """
    ctx = get_request_auth_context()
    data = load_tournament_data()
    matches = data.get("matches") or []
    active_club = _normalize_text(data.get("club_name")) or "ALL"

    if ctx['valid'] and ctx['role'] == 'club_admin' and ctx['club_name']:
        if matches and active_club != ctx['club_name']:
            return _no_cache_json({
                "players": [],
                "matches": [],
                "table_count": 3,
                "club_name": ctx['club_name'],
                "table_allocation_note": "ℹ️ 현재 다른 동호회 또는 전체 통합 대진표가 진행 중입니다."
            })
        if not matches:
            data["club_name"] = ctx['club_name']

    if matches:
        has_assigned = any(
            not m.get("completed") and m.get("table_no")
            for r in matches if isinstance(r, list)
            for m in r if isinstance(m, dict)
        )
        if not has_assigned:
            reassign_tables(data)
            save_tournament_data(data)
    return _no_cache_json(data)


@tournament_bp.route('/api/generate', methods=['POST'])
@club_or_admin_required
def generate_bracket():
    """선택된 참가 선수 및 대진 모드 기반 토너먼트 대진표 생성 API (시스템 관리자 또는 해당 동호회 운영자 허용)"""
    ctx = get_request_auth_context()
    req = request.get_json(force=True)
    players = req.get('players', [])
    mode = req.get('mode', 'similar')
    custom_pairs = req.get('custom_pairs', [])
    table_count = int(req.get('table_count', 3))
    club_name = _normalize_text(req.get('club_name')) or 'ALL'

    if ctx['role'] == 'club_admin':
        if club_name != 'ALL' and not is_authorized_for_club(club_name):
            return _no_cache_json({"status": "error", "message": "타 동호회 명의로는 대진표를 생성할 수 없습니다."}, 403)
        club_name = ctx['club_name']

        existing_data = load_tournament_data()
        existing_matches = existing_data.get("matches") or []
        existing_club = _normalize_text(existing_data.get("club_name")) or "ALL"
        has_unfinished_other = (
            existing_club != club_name
            and any(
                not m.get("completed")
                for r in existing_matches if isinstance(r, list)
                for m in r if isinstance(m, dict)
            )
        )
        if has_unfinished_other:
            return _no_cache_json({
                "status": "error",
                "message": "현재 다른 동호회의 대진표 경기가 진행 중이어서 새 대진표를 생성할 수 없습니다. 해당 대회 종료 후 다시 시도해주세요."
            }, 409)

    if not players or len(players) < 2:
        return _no_cache_json({"status": "error", "message": "최소 2명 이상의 선수를 선택하세요."}, 400)

    # 새 대진표 생성 전 잔여 테이블 점유 상태 정리하여 1·2·3번 테이블에 동시 배정 보장
    _release_live_table_for_tournament(club_name)

    data = generate_bracket_data(players, mode, custom_pairs, table_count, club_name=club_name)
    save_tournament_data(data)
    return _no_cache_json({"status": "ok"})


@tournament_bp.route('/api/reset', methods=['POST'])
@club_or_admin_required
def reset_data():
    """토너먼트 대회 진행 데이터 및 테이블 배정·라이브 상태 완전 초기화 API (시스템 관리자 또는 해당 동호회 운영자 허용)"""
    ctx = get_request_auth_context()
    data = load_tournament_data()
    club_name = _normalize_text(data.get("club_name")) or "ALL"
    matches = data.get("matches") or []

    if ctx['role'] == 'club_admin':
        if matches and club_name != ctx['club_name']:
            return _no_cache_json({"status": "error", "message": "타 동호회 또는 전체 통합 대진표는 초기화할 수 없습니다."}, 403)
        reset_club = ctx['club_name']
    else:
        reset_club = "ALL"

    conn = get_db_connection()
    conn.execute('DELETE FROM tournament_state')
    conn.commit()
    conn.close()

    _release_live_table_for_tournament(reset_club if ctx['role'] == 'club_admin' else club_name)

    save_tournament_data({
        "players": [],
        "matches": [],
        "table_count": 3,
        "club_name": reset_club,
        "table_allocation_note": ""
    })
    return _no_cache_json({"status": "ok"})