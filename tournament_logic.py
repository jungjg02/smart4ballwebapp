# tournament_logic.py
# -*- coding: utf-8 -*-

import sqlite3
import math
import random
import json
import re
from database import get_db_connection


def parse_handicap_from_str(player_str):
    """'홍길동(150)' 형식의 문자열에서 수지(점수)를 정수로 추출합니다."""
    if not player_str or player_str == 'BYE':
        return 100
    match = re.search(r'\((\d+)\)$', str(player_str).strip())
    return int(match.group(1)) if match else 100


def parse_target_from_str(player_str):
    """'홍길동(150)' 형식의 문자열에서 목표 점수(수지 // 10, 최소 1점)를 계산합니다."""
    handicap = parse_handicap_from_str(player_str)
    return max(1, handicap // 10)


def load_tournament_data():
    """DB에서 현재 저장된 토너먼트 진행 상태(대진표, 경기 결과, 테이블 수, 주최 동호회)를 로드합니다."""
    conn = get_db_connection()
    row = conn.execute('SELECT data FROM tournament_state WHERE id = 1').fetchone()
    conn.close()
    return json.loads(row['data']) if row else {"players": [], "matches": [], "table_count": 3, "club_name": "ALL"}


def save_tournament_data(data):
    """토너먼트 진행 상태 데이터를 DB에 영구 저장합니다."""
    conn = get_db_connection()
    conn.execute('INSERT OR REPLACE INTO tournament_state (id, data) VALUES (1, ?)', (json.dumps(data, ensure_ascii=False),))
    conn.commit()
    conn.close()


def _get_available_table_numbers(club_name, fallback_count):
    """
    주최 동호회에 등록된 실제 당구대 번호(table_users.table_no) 목록을 오름차순으로 조회하고,
    등록된 테이블이 없거나 전체 통합 대회(ALL)인 경우 1..fallback_count 번호 목록을 반환합니다.
    """
    clean_club = (club_name or '').strip()
    max_tables = max(1, int(fallback_count or 3))

    if clean_club and clean_club != 'ALL':
        conn = get_db_connection()
        try:
            rows = conn.execute(
                "SELECT DISTINCT table_no FROM table_users WHERE club_name = ? ORDER BY table_no ASC",
                (clean_club,)
            ).fetchall()
        finally:
            conn.close()

        registered_nos = [int(r['table_no']) for r in rows if r['table_no'] is not None]
        if registered_nos:
            return registered_nos[:max_tables]

    return list(range(1, max_tables + 1))


def _get_playing_table_set(club_name):
    """현재 친선경기나 일반 경기로 사용 중인 테이블 번호 집합을 조회합니다."""
    clean_club = (club_name or '').strip()
    conn = get_db_connection()
    try:
        if not clean_club or clean_club == 'ALL':
            rows = conn.execute(
                "SELECT DISTINCT table_no FROM club_live_tables WHERE status = 'playing'"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT DISTINCT table_no FROM club_live_tables WHERE club_name = ? AND status = 'playing'",
                (clean_club,)
            ).fetchall()
    finally:
        conn.close()

    return {int(r['table_no']) for r in rows if r['table_no'] is not None}


def reassign_tables(data):
    """
    라운드 및 잔여 경기 수에 맞춰 당구대 배정 규칙을 적용합니다.
    - 현재 일반/친선 경기로 사용 중인 테이블(playing)은 자동 회피하여 중복 배정을 방지합니다.
    1) 다수 경기 라운드(예: 12명 6경기, 10명 5경기, 6명 3경기):
       - 사용 가능한 빈 테이블에 일괄 배정하고, 배정된 조의 경기가 모두 종료되어야 다음 조를 배정합니다.
    2) 4강전(해당 라운드 전체 매치가 2경기인 경우 — 승리자 3명 + 패자부활 1명 등):
       - 앞쪽 2개 당구대(1번·2번)만 대회용으로 배정하고, 나머지 테이블은 공석으로 비워 탈락자가 자유롭게 사용할 수 있도록 합니다.
    3) 결승전(해당 라운드 전체 매치가 1경기인 경우):
       - 당구대 1번 또는 2번에서만 진행하도록 배정합니다(1번 우선, 1번 사용 중이면 2번 배정, 3번 제외).
    """
    table_count = max(1, int(data.get("table_count", 3)))
    club_name = (data.get("club_name") or "ALL").strip()
    matches_by_round = data.get("matches", [])

    # 라운드별 조(batch) 번호 메타데이터 갱신
    for round_matches in matches_by_round:
        playable_idx = 0
        for m in round_matches:
            if m.get("p1") and m.get("p2") and m.get("p1") != "BYE" and m.get("p2") != "BYE":
                m["batch_no"] = (playable_idx // table_count) + 1
                playable_idx += 1
            else:
                m["batch_no"] = 0

    active_matches = [
        m for r in matches_by_round for m in r
        if not m.get("completed") and m.get("table_no") and m.get("p1") != "BYE" and m.get("p2") != "BYE"
    ]

    # 현재 배정된 테이블 경기가 1개라도 진행 중이면 모두 끝날 때까지 다음 조 배정을 보류
    if len(active_matches) > 0:
        return

    for round_matches in matches_by_round:
        for m in round_matches:
            if not m.get("completed"):
                m["table_no"] = None

    all_tables = _get_available_table_numbers(club_name, table_count)
    if not all_tables:
        data["table_allocation_note"] = ""
        return

    # 미완료 경기가 남아 있는 가장 앞선 라운드를 찾음
    target_round = None
    pending_in_round = []
    for round_matches in matches_by_round:
        pending = [
            m for m in round_matches
            if not m.get("completed")
            and m.get("p1")
            and m.get("p2")
            and m.get("p1") != "BYE"
            and m.get("p2") != "BYE"
        ]
        if pending:
            target_round = round_matches
            pending_in_round = pending
            break

    if not target_round or not pending_in_round:
        data["table_allocation_note"] = "🏆 모든 대진표 경기가 완료되었습니다."
        return

    playing_set = _get_playing_table_set(club_name)
    idle_tables = [t for t in all_tables if t not in playing_set]

    total_playable_in_round = len([
        m for m in target_round
        if m.get("p1") and m.get("p2") and m.get("p1") != "BYE" and m.get("p2") != "BYE"
    ])
    is_final_round = (target_round is matches_by_round[-1]) and (total_playable_in_round == 1)
    has_wildcard_in_round = any(bool(m.get("is_wildcard_match")) for m in target_round)
    is_semifinal_round = (total_playable_in_round == 2) or has_wildcard_in_round

    # 1) 결승전 (총 1경기 라운드): 당구대 1번 · 2번에서만 사용
    if is_final_round:
        front_two_tables = all_tables[:2] if len(all_tables) >= 2 else all_tables
        idle_front = [t for t in front_two_tables if t not in playing_set]
        chosen_table = idle_front[0] if idle_front else front_two_tables[0]

        pending_in_round[0]["table_no"] = chosen_table
        front_label = " · ".join(f"#{t}" for t in front_two_tables)
        busy_warn = " (현재 사용 중으로 종료 후 자동 진입)" if not idle_front else ""
        data["table_allocation_note"] = (
            f"🏆 결승전 배정: {front_label}번 테이블 전용 (배정: #{chosen_table}번{busy_warn} / 나머지 테이블 탈락자 이용 가능)"
        )
        return

    # 2) 패자부활 합류 4강전(총 2경기 라운드): 당구대 2대(1·2번)만 사용하고 나머지는 공석(탈락자 이용 가능)
    if is_semifinal_round:
        front_two_tables = all_tables[:2] if len(all_tables) >= 2 else all_tables
        idle_front = [t for t in front_two_tables if t not in playing_set]
        candidate_tables = idle_front if idle_front else front_two_tables

        for idx, m in enumerate(pending_in_round[:len(candidate_tables)]):
            m["table_no"] = candidate_tables[idx]

        assigned_list = candidate_tables[:min(len(pending_in_round), len(candidate_tables))]
        used_label = " · ".join(f"#{t}" for t in assigned_list)
        vacant_tables = [t for t in all_tables if t not in assigned_list]
        vacant_label = (
            " · ".join(f"#{t}" for t in vacant_tables) + "번 공석 · 탈락자 자유 이용 가능"
        ) if vacant_tables else "2대 진행"
        data["table_allocation_note"] = f"🌟 패자부활 합류 4강전: {used_label}번 테이블 사용 ({vacant_label})"
        return

    # 3) 일반 다수 경기 라운드(12명 6경기 · 10명 5경기 · 6명 3경기 등): 현재 비어 있는 테이블 우선 일괄 배정
    candidate_tables = idle_tables if idle_tables else list(all_tables)
    assigned_batch_no = pending_in_round[0].get("batch_no", 1)
    for idx, m in enumerate(pending_in_round[:len(candidate_tables)]):
        m["table_no"] = candidate_tables[idx]

    used_count = min(len(pending_in_round), len(candidate_tables))
    used_label = " · ".join(f"#{t}" for t in candidate_tables[:used_count])
    busy_note = f" · 사용중 테이블({len(playing_set)}대) 제외" if (playing_set and idle_tables) else ""
    data["table_allocation_note"] = (
        f"🎱 {assigned_batch_no}조({used_count}경기 · {used_count * 2}명) {used_label}번 테이블 일괄 진행 중 "
        f"(전부 종료 후 다음 조 배정{busy_note})"
    )


def calculate_loser_scoring_rate(match):
    """
    완료된 경기에서 탈락자의 득점률(%) 및 보조 지표(에버리지, 득점수)를 계산합니다.
    - 득점률(%) = (탈락자 득점 / 탈락자 목표점수) * 100
    """
    p1 = (match.get("p1") or "").strip()
    p2 = (match.get("p2") or "").strip()
    winner = (match.get("winner") or "").strip()

    if not p1 or not p2 or p1 == "BYE" or p2 == "BYE" or not winner:
        return None

    if winner == p1:
        loser = p2
        loser_score = int(match.get("score2") or 0)
    else:
        loser = p1
        loser_score = int(match.get("score1") or 0)

    target = parse_target_from_str(loser)
    innings = max(1, int(match.get("innings") or 1))
    scoring_rate = round((loser_score / target) * 100.0, 2)
    avg = round(loser_score / innings, 3)

    return {
        "player": loser,
        "opponent": winner,
        "score": loser_score,
        "target": target,
        "innings": innings,
        "scoring_rate": scoring_rate,
        "avg": avg
    }


def build_next_round_matches(current_round):
    """
    현재 라운드의 모든 경기가 완료되었을 때 다음 라운드 매칭 목록을 생성합니다.
    - 승리자가 짝수(예: 12명 6경기 -> 승리자 6명, 또는 4명 -> 승리자 2명 결승)인 경우:
      승리자끼리 순차 매칭합니다.
    - 승리자가 홀수(예: 6명 3경기 -> 승리자 3명)인 경우:
      현재 라운드 탈락자들 중 '득점률(득점/목표점수)'이 가장 높은 1명을 패자부활(와일드카드)로 선발하여
      직전 라운드에서 맞붙지 않았던 승리자와 우선 매칭(리매치 방지)합니다.
    """
    winners = [m["winner"] for m in current_round if m.get("winner")]
    if len(winners) <= 1:
        return []

    wildcard_info = None
    if len(winners) % 2 == 1:
        loser_candidates = []
        for m in current_round:
            info = calculate_loser_scoring_rate(m)
            if info:
                loser_candidates.append(info)

        # 득점률(%) 내림차순 -> 에버리지 내림차순 -> 득점수 내림차순 정렬
        loser_candidates.sort(
            key=lambda x: (x["scoring_rate"], x["avg"], x["score"]),
            reverse=True
        )
        if loser_candidates:
            wildcard_info = loser_candidates[0]

    # 홀수 승리자 + 패자부활 1명일 때 직전 라운드 승자와 패자부활자의 즉시 리매치를 회피
    ordered_winners = list(winners)
    if wildcard_info and len(ordered_winners) >= 3:
        prev_opponent = wildcard_info.get("opponent")
        if ordered_winners[-1] == prev_opponent:
            for swap_idx in range(len(ordered_winners) - 1):
                if ordered_winners[swap_idx] != prev_opponent:
                    ordered_winners[swap_idx], ordered_winners[-1] = (
                        ordered_winners[-1],
                        ordered_winners[swap_idx],
                    )
                    break

    next_round = []
    pair_limit = len(ordered_winners) - (1 if len(ordered_winners) % 2 == 1 else 0)

    for i in range(0, pair_limit, 2):
        p1_next = ordered_winners[i]
        p2_next = ordered_winners[i + 1]
        next_round.append({
            "p1": p1_next,
            "p2": p2_next,
            "score1": 0,
            "score2": 0,
            "innings": 1,
            "winner": None,
            "completed": False,
            "table_no": None
        })

    # 홀수 승리자 1명이 남은 경우: 득점률 1위 탈락자(패자부활)와 매칭
    if len(ordered_winners) % 2 == 1:
        rem_winner = ordered_winners[-1]
        if wildcard_info:
            next_round.append({
                "p1": rem_winner,
                "p2": wildcard_info["player"],
                "score1": 0,
                "score2": 0,
                "innings": 1,
                "winner": None,
                "completed": False,
                "table_no": None,
                "is_wildcard_match": True,
                "wildcard_info": wildcard_info
            })
        else:
            next_round.append({
                "p1": rem_winner,
                "p2": "BYE",
                "score1": 0,
                "score2": 0,
                "innings": 1,
                "winner": rem_winner,
                "completed": True,
                "table_no": None
            })

    return next_round


def generate_bracket_data(players, mode, custom_pairs, table_count, club_name="ALL"):
    """
    선택된 선수 목록과 모드(수지 유사 매칭, 무작위, 수동 대진)에 따라 1라운드 대진표를 생성합니다.
    - 12명 등 짝수 인원은 불필요한 부전승(BYE) 없이 곧바로 6경기를 생성하여 전원 출전합니다.
    - 홀수 인원(예: 11명)인 경우에만 1명에게 부전승(BYE)을 배정합니다.
    """
    round1 = []

    if mode == 'manual' and custom_pairs:
        for pair in custom_pairs:
            p1, p2 = pair[0], pair[1]
            round1.append({
                "p1": p1, "p2": p2, "score1": 0, "score2": 0, "innings": 1,
                "winner": p1 if p2 == 'BYE' else (p2 if p1 == 'BYE' else None),
                "completed": p1 == 'BYE' or p2 == 'BYE', "table_no": None
            })
    else:
        players = list(players)
        if mode == 'similar':
            players = sorted(players, key=parse_handicap_from_str)
        else:
            random.shuffle(players)

        for i in range(0, len(players), 2):
            p1 = players[i]
            p2 = players[i + 1] if (i + 1) < len(players) else 'BYE'
            round1.append({
                "p1": p1,
                "p2": p2,
                "score1": 0,
                "score2": 0,
                "innings": 1,
                "winner": p1 if p2 == 'BYE' else None,
                "completed": p2 == 'BYE',
                "table_no": None
            })

    data = {
        "players": players,
        "table_count": max(1, int(table_count or 3)),
        "club_name": (club_name or "ALL").strip() or "ALL",
        "matches": [round1]
    }
    reassign_tables(data)
    return data