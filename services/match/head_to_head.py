# services/match/head_to_head.py
# -*- coding: utf-8 -*-
# (services/match_service.py에서 분할 · 로직 변경 없음)

import json
from database import get_db_connection, get_player_identity_bundle
from .utils import _ensure_match_history_columns, _is_same_player_slot


def get_head_to_head_analytics(p1_name, p2_name, club_name=None, p1_id=None, p2_id=None):
    """
    두 선수 간의 역대 맞대결 기록을 고유 회원번호(player_id) 기준으로 통합 비교 분석하여 반환합니다.
    (개명 전·후 맞대결 전적이 모두 두 사람의 기록으로 합산됩니다.)
    """
    if isinstance(club_name, str):
        club_name = club_name.strip() or None
    if club_name == 'ALL':
        club_name = None

    conn = get_db_connection()
    cursor = conn.cursor()
    _ensure_match_history_columns(cursor)

    b1 = get_player_identity_bundle(cursor, player_name=p1_name, club_name=club_name, player_id=p1_id)
    b2 = get_player_identity_bundle(cursor, player_name=p2_name, club_name=club_name, player_id=p2_id)

    pid1, pid2 = b1['player_id'], b2['player_id']
    canon1 = b1['name'] or p1_name
    canon2 = b2['name'] or p2_name
    known1, known2 = list(b1['known_names'] or {canon1}), list(b2['known_names'] or {canon2})

    def _slot_cond(col_id, col_name, pid, names_list, out_params):
        if pid is not None:
            ph = ','.join(['?'] * len(names_list))
            out_params.extend([pid, *names_list])
            return f"({col_id} = ? OR ({col_id} IS NULL AND TRIM({col_name}) IN ({ph})))"
        ph = ','.join(['?'] * len(names_list))
        out_params.extend(names_list)
        return f"({col_id} IS NULL AND TRIM({col_name}) IN ({ph}))"

    rows = []
    for table_name in ('match_detailed_history', 'club_match_history'):
        params = []
        c1_p1 = _slot_cond('p1_id', 'p1_name', pid1, known1, params)
        c2_p2 = _slot_cond('p2_id', 'p2_name', pid2, known2, params)
        c2_p1 = _slot_cond('p1_id', 'p1_name', pid2, known2, params)
        c1_p2 = _slot_cond('p2_id', 'p2_name', pid1, known1, params)

        query = f"SELECT * FROM {table_name} WHERE (({c1_p1} AND {c2_p2}) OR ({c2_p1} AND {c1_p2}))"
        if club_name:
            query += """
                AND (
                    club_name = ?
                    OR club_name IS NULL
                    OR club_name = ''
                    OR club_name = '소속없음'
                    OR (club_name = '전체 통합 대회' AND COALESCE(match_type, 'official') = 'tournament')
                )
            """
            params.append(club_name)
        query += " ORDER BY id DESC"
        rows = cursor.execute(query, params).fetchall()
        if rows:
            break

    conn.close()

    p1_profile = {
        'id': pid1,
        'name': canon1,
        'former_names': b1['former_names'],
        'handicap': b1['handicap'],
        'club': b1['club'],
        'target': max(1, b1['handicap'] // 10)
    }
    p2_profile = {
        'id': pid2,
        'name': canon2,
        'former_names': b2['former_names'],
        'handicap': b2['handicap'],
        'club': b2['club'],
        'target': max(1, b2['handicap'] // 10)
    }

    total_matches = len(rows)
    if total_matches == 0:
        return {
            'player1': p1_profile,
            'player2': p2_profile,
            'total_matches': 0,
            'p1_wins': 0,
            'p2_wins': 0,
            'draws': 0,
            'p1_win_rate': 0.0,
            'p2_win_rate': 0.0,
            'p1_avg': '0.000',
            'p2_avg': '0.000',
            'p1_highrun': 0,
            'p2_highrun': 0,
            'recent_winner': '-',
            'matches': []
        }

    p1_wins = 0
    p2_wins = 0
    draws = 0
    p1_total_score = 0
    p2_total_score = 0
    total_innings = 0
    p1_max_hr = 0
    p2_max_hr = 0
    matches_list = []

    known1_set, known2_set = set(known1), set(known2)

    for r in rows:
        rd = dict(r)
        is_first = _is_same_player_slot(rd.get('p1_id'), rd.get('p1_name'), pid1, known1_set)

        rec_p1_name = str((rd.get('p1_name') if is_first else rd.get('p2_name')) or '').strip()
        rec_p2_name = str((rd.get('p2_name') if is_first else rd.get('p1_name')) or '').strip()

        score_p1 = int((rd.get('score1') if is_first else rd.get('score2')) or 0)
        score_p2 = int((rd.get('score2') if is_first else rd.get('score1')) or 0)
        inns = max(1, int(rd.get('innings') or 1))

        cushion_start1 = int((rd.get('p1_cushion_start_inning') if is_first else rd.get('p2_cushion_start_inning')) or 0)
        cushion_start2 = int((rd.get('p2_cushion_start_inning') if is_first else rd.get('p1_cushion_start_inning')) or 0)

        hc_p1 = int((rd.get('p1_handicap') if is_first else rd.get('p2_handicap')) or b1['handicap'])
        hc_p2 = int((rd.get('p2_handicap') if is_first else rd.get('p1_handicap')) or b2['handicap'])
        target_p1 = max(1, hc_p1 // 10)
        target_p2 = max(1, hc_p2 // 10)

        w_id = rd.get('winner_id')
        raw_winner = str(rd.get('winner') or '').strip()

        if w_id is not None and pid1 is not None and int(w_id) == int(pid1):
            match_winner = canon1
        elif w_id is not None and pid2 is not None and int(w_id) == int(pid2):
            match_winner = canon2
        elif raw_winner and raw_winner != '무승부':
            if raw_winner == rec_p1_name or raw_winner in known1_set:
                match_winner = canon1
            elif raw_winner == rec_p2_name or raw_winner in known2_set:
                match_winner = canon2
            else:
                match_winner = '무승부'
        else:
            p1_done, p2_done = (score_p1 >= target_p1), (score_p2 >= target_p2)
            if p1_done and not p2_done:
                match_winner = canon1
            elif p2_done and not p1_done:
                match_winner = canon2
            else:
                r1, r2 = score_p1 / target_p1, score_p2 / target_p2
                match_winner = canon1 if r1 > r2 else (canon2 if r2 > r1 else '무승부')

        if match_winner == canon1:
            p1_wins += 1
        elif match_winner == canon2:
            p2_wins += 1
        else:
            draws += 1

        raw_hr1 = rd.get('p1_highrun') if is_first else rd.get('p2_highrun')
        raw_hr2 = rd.get('p2_highrun') if is_first else rd.get('p1_highrun')
        inns_json1 = rd.get('p1_innings_json') if is_first else rd.get('p2_innings_json')
        inns_json2 = rd.get('p2_innings_json') if is_first else rd.get('p1_innings_json')

        inns1 = json.loads(inns_json1) if inns_json1 else []
        inns2 = json.loads(inns_json2) if inns_json2 else []

        hr1 = int(raw_hr1) if (raw_hr1 is not None and int(raw_hr1) > 0) else max(0, max(inns1) if inns1 else 0)
        hr2 = int(raw_hr2) if (raw_hr2 is not None and int(raw_hr2) > 0) else max(0, max(inns2) if inns2 else 0)

        p1_max_hr = max(p1_max_hr, hr1)
        p2_max_hr = max(p2_max_hr, hr2)
        p1_total_score += score_p1
        p2_total_score += score_p2
        total_innings += inns

        played_str = str(rd.get('played_at') or '')
        matches_list.append({
            'id': rd.get('match_id') or rd.get('id'),
            'match_id': rd.get('match_id') or rd.get('id'),
            'date': played_str[:10] if played_str else '',
            'p1_recorded_name': rec_p1_name,
            'p2_recorded_name': rec_p2_name,
            'p1_score': score_p1,
            'p2_score': score_p2,
            'innings': inns,
            'duration_seconds': max(0, int(rd.get('duration_seconds') or 0)),
            'p1_cushion_start': cushion_start1,
            'p2_cushion_start': cushion_start2,
            'winner': match_winner,
            'match_type': rd.get('match_type') or 'official',
            'tournament_round': rd.get('tournament_round') or '',
            'p1_avg': f"{score_p1 / inns:.3f}",
            'p2_avg': f"{score_p2 / inns:.3f}",
            'p1_hr': hr1,
            'p2_hr': hr2,
            'p1_innings': inns1,
            'p2_innings': inns2
        })

    p1_win_rate = round((p1_wins / total_matches) * 100, 1) if total_matches > 0 else 0.0
    p2_win_rate = round((p2_wins / total_matches) * 100, 1) if total_matches > 0 else 0.0
    p1_overall_avg = f"{p1_total_score / total_innings:.3f}" if total_innings > 0 else "0.000"
    p2_overall_avg = f"{p2_total_score / total_innings:.3f}" if total_innings > 0 else "0.000"
    recent_winner = matches_list[0]['winner'] if matches_list else '-'

    return {
        'player1': p1_profile,
        'player2': p2_profile,
        'total_matches': total_matches,
        'p1_wins': p1_wins,
        'p2_wins': p2_wins,
        'draws': draws,
        'p1_win_rate': p1_win_rate,
        'p2_win_rate': p2_win_rate,
        'p1_avg': p1_overall_avg,
        'p2_avg': p2_overall_avg,
        'p1_highrun': p1_max_hr,
        'p2_highrun': p2_max_hr,
        'recent_winner': recent_winner,
        'matches': matches_list
    }
