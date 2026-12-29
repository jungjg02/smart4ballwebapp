# routes/tournament/matches.py
# -*- coding: utf-8 -*-
# 토너먼트 배정 매치 조회 및 경기 점수 갱신 API
# (원 routes/tournament_routes.py에서 이동, 로직 변경 없음)

from flask import request
from tournament_logic import (
    load_tournament_data, save_tournament_data,
    reassign_tables, build_next_round_matches,
    parse_target_from_str
)

from . import tournament_bp
from .common import (
    _normalize_text, _extract_base_player_name,
    _no_cache_json, _resolve_round_label,
    _release_live_table_for_tournament,
    _auto_save_completed_tournament_match,
)

try:
    from routes.auth_routes import (
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club,
        _normalize_club_str
    )
except ImportError:
    from auth_routes import (
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club,
        _normalize_club_str
    )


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

    # 시스템 관리자(admin)는 범위 제한 없이 갱신할 수 있다. 그 외(당구대 태블릿)는
    # 토큰의 소속 동호회가 대회 동호회와 일치해야 한다. 전체 통합 대회(ALL)는
    # 어느 동호회 태블릿이든 허용하되, 소속이 비어 있는 태블릿 계정은 범위를
    # 특정할 수 없으므로 허용하지 않는다.
    if not (ctx['valid'] and ctx['role'] in ('admin', 'club_admin')):
        tctx = get_table_user_auth_context(req)
        if not tctx.get('valid'):
            return _no_cache_json({"status": "error", "message": "인증 세션이 필요하거나 만료되었습니다. 다시 로그인해주세요."}, 401)
        tclub = _normalize_club_str(tctx.get('club_name'))
        is_integrated = _normalize_club_str(tournament_club) in ('ALL', '전체 통합 대회')
        if not tclub or (not is_integrated and tclub != _normalize_club_str(tournament_club)):
            return _no_cache_json({"status": "error", "message": "본인 소속 동호회의 대회 경기 결과만 갱신할 수 있습니다."}, 403)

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

    # 완료된 토너먼트 경기를 전적 히스토리(match_type='tournament')에 자동 저장합니다.
    # 같은 경기 반복 갱신·재마감 시 중복 저장은 save_detailed_match_record 내부의
    # 토너먼트 멱등성 조회가 차단합니다. 저장 실패가 대진표 갱신 응답을 망가뜨리지 않습니다.
    if match.get("completed"):
        _auto_save_completed_tournament_match(data, r_idx, m_idx)

    reassign_tables(data)
    save_tournament_data(data)
    return _no_cache_json({"status": "ok"})
