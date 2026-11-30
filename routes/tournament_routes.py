# routes/tournament_routes.py
# -*- coding: utf-8 -*-

import re
import unicodedata
from flask import Blueprint, request, jsonify, make_response
from database import get_db_connection
from tournament_logic import (
    load_tournament_data, save_tournament_data,
    generate_bracket_data, reassign_tables, build_next_round_matches,
    parse_target_from_str
)

try:
    from routes.auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )

tournament_bp = Blueprint('tournament_bp', __name__)


def _normalize_text(val):
    """브라우저(Chrome/Edge/Safari)별 한글 유니코드(NFC/NFD) 및 앞뒤 공백 차이를 통일합니다."""
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


def _extract_base_player_name(player_str):
    """'홍길동(150)' 형식의 문자열에서 수지 괄호를 제외한 순수 선수명을 추출합니다."""
    norm = _normalize_text(player_str)
    return re.sub(r'\(\d+\)$', '', norm).strip()


def _no_cache_json(payload, status_code=200):
    """Chrome의 적극적인 API 디스크/메모리 캐시 및 304 재사용을 원천 차단하는 JSON 응답을 생성합니다."""
    resp = make_response(jsonify(payload), status_code)
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0, s-maxage=0'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['Expires'] = '0'
    resp.headers['Surrogate-Control'] = 'no-store'
    resp.headers['Vary'] = '*'
    return resp


def _resolve_round_label(round_index, total_rounds, match_count_in_round):
    """라운드 인덱스와 매치 수에 따라 결승전/준결승/6강/12강 등의 한글 명칭을 반환합니다."""
    remaining = total_rounds - round_index
    if remaining == 1 and match_count_in_round == 1:
        return "결승전 (Final)"
    if remaining == 2 and match_count_in_round == 2:
        return "준결승 (4강)"
    slots = match_count_in_round * 2
    if slots == 2:
        return "결승전 (Final)"
    if slots == 4:
        return "준결승 (4강)"
    return f"{slots}강전"


def _release_live_table_for_tournament(club_name, table_no=None):
    """
    대진표 경기 종료·생성·초기화 시 club_live_tables의 진행 중(playing) 상태를 즉시 finished로 정리합니다.
    - 3개 테이블(1·2·3번) 동시 종료 후 다음 조(예: 7·8번)가 항상 1번 테이블부터 정확히 배정되도록 보장합니다.
    """
    clean_club = _normalize_text(club_name) or "ALL"
    conn = get_db_connection()
    try:
        if table_no is not None:
            t_no = int(table_no)
            if clean_club != "ALL":
                conn.execute(
                    "UPDATE club_live_tables SET status = 'finished' WHERE TRIM(club_name) = ? AND table_no = ?",
                    (clean_club, t_no)
                )
            else:
                conn.execute(
                    "UPDATE club_live_tables SET status = 'finished' WHERE table_no = ?",
                    (t_no,)
                )
        else:
            if clean_club != "ALL":
                conn.execute(
                    "UPDATE club_live_tables SET status = 'finished' WHERE TRIM(club_name) = ?",
                    (clean_club,)
                )
                try:
                    conn.execute("DELETE FROM system_config WHERE key LIKE ?", (f"remote_adjust_sync:{clean_club}:%",))
                except Exception:
                    pass
            else:
                conn.execute("UPDATE club_live_tables SET status = 'finished'")
                try:
                    conn.execute("DELETE FROM system_config WHERE key LIKE 'remote_adjust_sync:%'")
                except Exception:
                    pass
        conn.commit()
    finally:
        conn.close()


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


@tournament_bp.route('/api/tournament/assigned_match', methods=['GET'])
def get_assigned_tournament_match():
    """
    특정 동호회·당구대 테이블 번호(club_name, table_no)에 배정된 미완료 대회 매치를 조회하는 API
    - 당구대 태블릿 대기 화면 상단 '🏆 배정된 대회 경기 불러오기' 배너와 연동됩니다.
    """
    club_name = _normalize_text(request.args.get('club_name'))
    raw_table_no = _normalize_text(request.args.get('table_no'))
    try:
        table_no = int(float(raw_table_no)) if raw_table_no else 0
    except (ValueError, TypeError):
        table_no = 0

    if table_no <= 0:
        return _no_cache_json({"status": "ok", "assigned": False, "match": None})

    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and club_name and not is_authorized_for_club(club_name):
        return _no_cache_json({"status": "ok", "assigned": False, "match": None})

    data = load_tournament_data()
    matches = data.get("matches") or []
    tournament_club = _normalize_text(data.get("club_name")) or "ALL"

    # 대진표가 없거나 초기화된 경우 즉시 assigned: False 반환
    if not isinstance(matches, list) or len(matches) == 0:
        return _no_cache_json({"status": "ok", "assigned": False, "match": None})

    # 특정 동호회 대회인 경우 해당 동호회 테이블에만 노출 (전체 통합 대회 'ALL'인 경우는 모든 동호회 테이블 허용)
    if tournament_club != "ALL" and club_name and tournament_club != club_name:
        return _no_cache_json({
            "status": "ok",
            "assigned": False,
            "match": None,
            "reason": "club_mismatch"
        })

    has_any_assigned = any(
        not m.get("completed") and m.get("table_no")
        for r in matches if isinstance(r, list)
        for m in r if isinstance(m, dict)
    )
    if not has_any_assigned:
        reassign_tables(data)
        save_tournament_data(data)
        matches = data.get("matches") or []

    total_rounds = len(matches)
    for r_idx, round_matches in enumerate(matches):
        if not isinstance(round_matches, list):
            continue
        round_label = _resolve_round_label(r_idx, total_rounds, len(round_matches))
        for m_idx, m in enumerate(round_matches):
            if not isinstance(m, dict) or m.get("completed"):
                continue
            p1 = _normalize_text(m.get("p1"))
            p2 = _normalize_text(m.get("p2"))
            if not p1 or not p2 or p1 == "BYE" or p2 == "BYE":
                continue

            assigned_raw = m.get("table_no")
            try:
                assigned_tno = int(float(str(assigned_raw).strip())) if assigned_raw is not None and str(assigned_raw).strip() != '' else None
            except (ValueError, TypeError):
                assigned_tno = None

            if assigned_tno is not None and assigned_tno == table_no:
                return _no_cache_json({
                    "status": "ok",
                    "assigned": True,
                    "club_name": tournament_club,
                    "match": {
                        "rIdx": r_idx,
                        "mIdx": m_idx,
                        "match_no": m_idx + 1,
                        "round_label": round_label,
                        "table_no": table_no,
                        "p1": p1,
                        "p2": p2,
                        "score1": int(m.get("score1") or 0),
                        "score2": int(m.get("score2") or 0),
                        "innings": int(m.get("innings") or 1),
                        "is_wildcard_match": bool(m.get("is_wildcard_match")),
                        "wildcard_info": m.get("wildcard_info")
                    }
                })

    return _no_cache_json({"status": "ok", "assigned": False, "match": None})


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


@tournament_bp.route('/api/update', methods=['POST'])
@table_or_club_or_admin_required
def update_score():
    """
    토너먼트 경기 점수 갱신 및 승자 확정 API (당구대 태블릿·운영자·관리자 인증 필수)
    - 3개 테이블(1·2·3번) 동시 진행 조의 경기가 모두 완료되어야 다음 조(예: 7·8번)를 1번 테이블부터 배정합니다.
    - 현재 라운드의 모든 경기가 완료되면 다음 라운드 매칭(홀수 승리자 시 득점률 최고 탈락자 패자부활 포함)을 생성합니다.
    """
    req = request.get_json(force=True)
    try:
        r_idx = int(req['rIdx'])
        m_idx = int(req['mIdx'])
        s1 = int(req['score1'])
        s2 = int(req['score2'])
        inn = max(1, int(req.get('innings', 1)))
    except (KeyError, ValueError, TypeError):
        return _no_cache_json({"status": "error", "message": "잘못된 경기 결과 요청 형식입니다."}, 400)

    data = load_tournament_data()
    tournament_club = _normalize_text(data.get("club_name")) or "ALL"

    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and tournament_club != ctx['club_name']:
        return _no_cache_json({"status": "error", "message": "타 동호회의 대진표 경기 결과는 갱신할 수 없습니다."}, 403)

    matches_all = data.get("matches") or []
    if r_idx < 0 or r_idx >= len(matches_all) or m_idx < 0 or m_idx >= len(matches_all[r_idx]):
        return _no_cache_json({"status": "error", "message": "유효하지 않은 대진표 라운드 또는 매치 번호입니다."}, 400)

    match = matches_all[r_idx][m_idx]
    prev_assigned_table = match.get("table_no")
    match["score1"] = s1
    match["score2"] = s2
    match["innings"] = inn

    explicit_winner = _normalize_text(req.get('winner'))
    p1_norm = _normalize_text(match.get("p1"))
    p2_norm = _normalize_text(match.get("p2"))
    p1_base = _extract_base_player_name(p1_norm)
    p2_base = _extract_base_player_name(p2_norm)

    if explicit_winner and explicit_winner in (p1_norm, p2_norm):
        match["winner"] = match["p1"] if explicit_winner == p1_norm else match["p2"]
        match["completed"] = True
        match["table_no"] = None
    elif explicit_winner and p1_base != p2_base and explicit_winner in (p1_base, p2_base):
        match["winner"] = match["p1"] if explicit_winner == p1_base else match["p2"]
        match["completed"] = True
        match["table_no"] = None
    else:
        # 승자가 명시되지 않은 경우 각 선수의 수지(목표점수) 달성 여부 및 달성률(score / target) 기준으로 판정
        t1 = parse_target_from_str(match.get("p1"))
        t2 = parse_target_from_str(match.get("p2"))
        p1_done = (s1 >= t1)
        p2_done = (s2 >= t2)

        if p1_done and not p2_done:
            match["winner"] = match["p1"]
            match["completed"] = True
            match["table_no"] = None
        elif p2_done and not p1_done:
            match["winner"] = match["p2"]
            match["completed"] = True
            match["table_no"] = None
        else:
            r1 = s1 / t1
            r2 = s2 / t2
            if abs(r1 - r2) > 1e-6:
                match["winner"] = match["p1"] if r1 > r2 else match["p2"]
                match["completed"] = True
                match["table_no"] = None
            else:
                match["winner"] = None
                match["completed"] = False

    # 경기가 완료되면 해당 테이블의 club_live_tables 점유 상태를 즉시 해제하여 다음 조 배정 시 1번 테이블부터 정확히 배정되도록 처리
    if match.get("completed") and prev_assigned_table is not None:
        _release_live_table_for_tournament(data.get("club_name"), prev_assigned_table)

    current_round = data["matches"][r_idx]
    if all(m.get("completed") for m in current_round) and len(current_round) > 1:
        next_round = build_next_round_matches(current_round)
        if next_round:
            if len(data["matches"]) <= r_idx + 1:
                data["matches"].append(next_round)
            else:
                data["matches"][r_idx + 1] = next_round

    reassign_tables(data)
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