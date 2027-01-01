# services/match/analytics.py
# -*- coding: utf-8 -*-
# (services/match_service.py에서 분할 · 로직 변경 없음)

import json
from database import (
    get_db_connection,
    get_next_standard_handicap,
    get_player_identity_bundle,
)
from services.handicap_service import get_player_handicap_history
from .play_style import _build_player_play_style
from .utils import (
    _build_duration_and_trend_stats,
    _build_match_highlight_summary,
    _ensure_match_history_columns,
    _is_same_player_slot,
    _resolve_multi_match_meta,
)


def _empty_analytics_result(pid, canonical_name, former_names, name_history,
                            resolved_club, current_handicap, next_standard_hc,
                            points_to_next, rec_step_text, limit, limit_label,
                            handicap_history):
    """경기 기록이 없을 때 반환하는 빈 분석 결과 페이로드를 구성합니다."""
    empty_multi_stats = {
        'multi_matches': 0,
        'duel_matches': 0,
        'duel_wins': 0,
        'duel_win_rate': 0.0,
        'multi_avg': '0.000',
        'podium_rate': 0.0,
        'rank_1': 0,
        'rank_2': 0,
        'rank_3': 0,
        'rank_4': 0,
        'rank_5': 0,
        'rank_6': 0
    }

    empty_mode_comp = {
        'official': {'matches': 0, 'wins': 0, 'losses': 0, 'win_rate': 0.0, 'avg': '0.000', 'max_hr': 0},
        'tournament': {'matches': 0, 'wins': 0, 'losses': 0, 'win_rate': 0.0, 'avg': '0.000', 'max_hr': 0, 'championships': 0},
        'friendly': {'matches': 0, 'wins': 0, 'losses': 0, 'win_rate': 0.0, 'avg': '0.000', 'max_hr': 0}
    }

    empty_duration_stats, empty_trend_summary = _build_duration_and_trend_stats([], 0.0, 0.0)

    return {
            'player_id': pid,
            'player_name': canonical_name,
            'former_names': former_names,
            'name_history': name_history,
            'club': resolved_club or '소속없음',
            'current_handicap': current_handicap,
            'next_standard_handicap': next_standard_hc,
            'points_to_next': points_to_next,
            'recommended_step_text': rec_step_text,
            'total_matches': 0,
            'analyzed_count': 0,
            'limit_selected': limit,
            'limit_label': limit_label,
            'wins': 0,
            'losses': 0,
            'win_rate': 0.0,
            'overall_avg': 0.0,
            'recent_avg': 0.0,
            'recent_win_rate': 0.0,
            'max_highrun': 0,
            'overall_blank_rate': 0.0,
            'multi_player_stats': empty_multi_stats,
            'mode_comparison': empty_mode_comp,
            'duration_stats': empty_duration_stats,
            'trend_summary': empty_trend_summary,
            'trend_data': [],
            'inning_pattern': {'early': {'avg': 0, 'count': 0}, 'mid': {'avg': 0, 'count': 0}, 'late': {'avg': 0, 'count': 0}},
            'point_distribution': {'blank': 0, 'single': 0, 'medium': 0, 'high': 0, 'total': 0},
            'upgrade_evaluation': {
                'eligible': False,
                'status_label': '기록 집계 중',
                'reasons': ['분석을 위한 상세 이닝 데이터가 부족합니다 (최소 5경기 이상 권장).']
            },
            'scoring_factors': {
                'first_attack_early_hr_rate': 0.0,
                'second_attack_early_hr_rate': 0.0,
                'vs_higher_avg': 0.0,
                'vs_lower_avg': 0.0,
                'momentum_rate': 0.0
            },
            'play_style_summary': _build_player_play_style(
                canonical_name, current_handicap, [], 0.0, 0.0, 0.0, 0.0, 0.0
            ),
            'handicap_history': handicap_history
        }


def _build_trend_entry(canonical_name, opp_name, my_score, opp_score,
                       my_target, opp_target, inns_list, opp_inns_list,
                       my_cushion_start, opp_cushion_start, resolved_winner,
                       match_inns, is_multi_row, multi_rank, multi_p_count,
                       is_win, played_at, recorded_my_name, opp_id, opp_handicap,
                       match_duration_sec, my_avg, my_hr, r_match_type, r_t_round):
    """단일 경기 행의 하이라이트 요약과 trend_data 항목을 구성합니다."""
    highlight_summary = _build_match_highlight_summary(
        canonical_name, opp_name, my_score, opp_score, my_target, opp_target,
        inns_list, opp_inns_list, my_cushion_start, opp_cushion_start,
        resolved_winner, match_inns,
        is_multi=is_multi_row,
        player_rank=multi_rank if is_multi_row else (1 if is_win else 2),
        player_count=multi_p_count
    )

    return {
        'date': played_at[:10] if played_at else '',
        'my_recorded_name': recorded_my_name,
        'opponent': opp_name,
        'opponent_id': opp_id,
        'opp_handicap': opp_handicap,
        'my_score': my_score,
        'opp_score': opp_score,
        'innings': match_inns,
        'duration_seconds': match_duration_sec,
        'cushion_start': my_cushion_start,
        'average': my_avg,
        'highrun': my_hr,
        'is_win': is_win,
        'is_multi': is_multi_row,
        'rank': multi_rank if is_multi_row else (1 if is_win else 2),
        'player_count': multi_p_count,
        'match_type': r_match_type,
        'tournament_round': r_t_round,
        'highlight_summary': highlight_summary,
        'innings_breakdown': inns_list
    }


def _apply_ma5(trend_data):
    """trend_data 각 항목에 5경기 이동평균(MA5)을 채워 반환합니다."""
    # 전체 흐름 기준 5경기 이동평균(MA5) 계산 후 분석 대상 구간 슬라이싱
    for t_idx, item in enumerate(trend_data):
        win_start = max(0, t_idx - 4)
        window_vals = [float(trend_data[j]['average'] or 0.0) for j in range(win_start, t_idx + 1)]
        item['ma5_average'] = round(sum(window_vals) / len(window_vals), 3)

    return trend_data


def _build_mode_comparison(mode_acc):
    """공식/대회/연습 경기 모드별 전적 비교표를 구성합니다."""
    mode_comparison = {}
    for m_key, b in mode_acc.items():
        m_cnt = b['matches']
        m_inns = b['innings']
        entry = {
            'matches': m_cnt,
            'wins': b['wins'],
            'losses': b['losses'],
            'win_rate': round((b['wins'] / m_cnt) * 100, 1) if m_cnt > 0 else 0.0,
            'avg': f"{(b['score'] / m_inns):.3f}" if m_inns > 0 else "0.000",
            'max_hr': b['max_hr']
        }
        if m_key == 'tournament':
            entry['championships'] = b.get('championships', 0)
        mode_comparison[m_key] = entry

    return mode_comparison


def _build_multi_player_stats(duel_matches, duel_wins, multi_matches,
                              multi_score, multi_innings, rank_counts):
    """다인전/대결전 집계 통계를 구성합니다."""
    duel_win_rate = round((duel_wins / duel_matches) * 100, 1) if duel_matches > 0 else 0.0
    multi_avg_str = f"{(multi_score / multi_innings):.3f}" if multi_innings > 0 else "0.000"
    podium_count = rank_counts.get(1, 0) + rank_counts.get(2, 0)
    podium_rate = round((podium_count / multi_matches) * 100, 1) if multi_matches > 0 else 0.0

    return {
        'multi_matches': multi_matches,
        'duel_matches': duel_matches,
        'duel_wins': duel_wins,
        'duel_win_rate': duel_win_rate,
        'multi_avg': multi_avg_str,
        'podium_rate': podium_rate,
        'rank_1': rank_counts.get(1, 0),
        'rank_2': rank_counts.get(2, 0),
        'rank_3': rank_counts.get(3, 0),
        'rank_4': rank_counts.get(4, 0),
        'rank_5': rank_counts.get(5, 0),
        'rank_6': rank_counts.get(6, 0)
    }


def _evaluate_upgrade(analyzed_trend, limit_label, overall_avg, recent_avg,
                      recent_win_rate, total_matches, qualifying_highrun_matches):
    """공식·대회전 기준 수지 등업 평가 지표와 추천 여부를 산출합니다."""
    official_trend = [m for m in analyzed_trend if m.get('match_type') != 'friendly']
    official_count = len(official_trend)
    if official_count > 0:
        eval_avg = round(sum(m['average'] for m in official_trend) / official_count, 3)
        eval_win_rate = round((sum(1 for m in official_trend if m['is_win']) / official_count) * 100, 1)
    else:
        eval_avg = recent_avg
        eval_win_rate = recent_win_rate

    c_avg = eval_avg >= (overall_avg * 1.15) and (eval_avg > 0)
    c_win = eval_win_rate >= 65.0
    hr_freq_rate = round((qualifying_highrun_matches / total_matches) * 100, 1) if total_matches > 0 else 0.0
    c_hr = hr_freq_rate >= 30.0

    upgrade_eligible = False
    reasons = []
    if total_matches >= 8:
        if c_avg:
            reasons.append(f"{limit_label} 공식·대회전 에버리지 급상승 ({eval_avg} / 통산대비 +15% 초과)")
        if c_win:
            reasons.append(f"{limit_label} 공식·대회전 승률 65% 이상 달성 ({eval_win_rate}%)")
        if c_hr:
            reasons.append(f"수지 20%급 하이런 빈도 우수 ({hr_freq_rate}% / 기준 30% 충족)")

        if (c_avg and c_win) or (c_win and c_hr) or len(reasons) >= 2:
            upgrade_eligible = True

    return eval_avg, eval_win_rate, hr_freq_rate, upgrade_eligible, reasons


def _build_scoring_factors(first_att_early_runs, second_att_early_runs,
                           vs_higher_pts, vs_lower_pts,
                           momentum_prev_scored, momentum_next_scored):
    """선·후공 초반 하이런율, 상대 수지별 평균, 모멘텀 지표를 산출합니다."""
    def get_hr_pct(pts_arr):
        if not pts_arr:
            return 0.0
        hrs = sum(1 for p in pts_arr if p >= 2)
        return round((hrs / len(pts_arr)) * 100, 1)

    momentum_pct = round((momentum_next_scored / momentum_prev_scored) * 100, 1) if momentum_prev_scored > 0 else 0.0
    first_att_rate = get_hr_pct(first_att_early_runs)
    second_att_rate = get_hr_pct(second_att_early_runs)
    vs_higher_avg_val = round(sum(vs_higher_pts) / len(vs_higher_pts), 3) if vs_higher_pts else 0.0
    vs_lower_avg_val = round(sum(vs_lower_pts) / len(vs_lower_pts), 3) if vs_lower_pts else 0.0

    scoring_factors = {
        'first_attack_early_hr_rate': first_att_rate,
        'second_attack_early_hr_rate': second_att_rate,
        'vs_higher_avg': vs_higher_avg_val,
        'vs_lower_avg': vs_lower_avg_val,
        'momentum_rate': momentum_pct
    }

    return (scoring_factors, first_att_rate, second_att_rate,
            vs_higher_avg_val, vs_lower_avg_val, momentum_pct)


def get_player_detailed_analytics(player_name, club_name=None, limit=15, player_id=None):
    """
    선수 고유번호(player_id)를 기준으로 최근 전적(limit 경기 수)을 통합 분석합니다.
    - 이름을 변경한 뒤에도 과거 이름 시절 경기 기록이 모두 한 사람으로 묶여 분석되며,
      이름 변경 이력(name_history, former_names), 경기 시간·템포 통계(duration_stats),
      5경기 이동평균(MA5)·기복·연승 요약(trend_summary)도 함께 반환됩니다.
    """
    try:
        limit = int(limit) if limit is not None else 15
    except (ValueError, TypeError):
        limit = 15
    if limit < 0:
        limit = 0

    if isinstance(club_name, str):
        club_name = club_name.strip() or None
    if club_name == 'ALL':
        club_name = None

    limit_label = f"최근 {limit}G" if limit > 0 else "전체"

    conn = get_db_connection()
    cursor = conn.cursor()
    _ensure_match_history_columns(cursor)

    bundle = get_player_identity_bundle(cursor, player_name=player_name, club_name=club_name, player_id=player_id)
    pid = bundle['player_id']
    canonical_name = bundle['name'] or player_name
    current_handicap = bundle['handicap']
    resolved_club = (bundle['club'] if bundle['club'] and bundle['club'] != '소속없음' else None) or club_name
    known_names = bundle['known_names'] or {canonical_name}
    known_list = list(known_names)
    former_names = bundle['former_names']
    name_history = bundle['name_history']

    ph = ','.join(['?'] * len(known_list))
    if pid is not None:
        player_cond = f"(p1_id = ? OR p2_id = ? OR (p1_id IS NULL AND p1_name IN ({ph})) OR (p2_id IS NULL AND p2_name IN ({ph})))"
        player_params = [pid, pid, *known_list, *known_list]
    else:
        player_cond = f"((p1_id IS NULL AND p1_name IN ({ph})) OR (p2_id IS NULL AND p2_name IN ({ph})))"
        player_params = [*known_list, *known_list]

    if club_name:
        rows = cursor.execute(f'''
            SELECT * FROM match_detailed_history
            WHERE (club_name = ? OR (club_name = '전체 통합 대회' AND COALESCE(match_type, 'official') = 'tournament'))
              AND {player_cond}
            ORDER BY id ASC
        ''', [club_name, *player_params]).fetchall()
    else:
        rows = cursor.execute(f'''
            SELECT * FROM match_detailed_history
            WHERE {player_cond}
            ORDER BY id ASC
        ''', player_params).fetchall()

    handicap_history = get_player_handicap_history(canonical_name, resolved_club, player_id=pid)
    next_standard_hc = get_next_standard_handicap(current_handicap)
    points_to_next = next_standard_hc - current_handicap

    if current_handicap < 100:
        rec_step_text = "+20~30점"
    elif current_handicap < 200:
        rec_step_text = "+30~50점"
    elif current_handicap < 500:
        rec_step_text = "+50~100점"
    elif current_handicap < 1000:
        rec_step_text = "+100~200점"
    else:
        rec_step_text = "+200~500점"

    total_matches = len(rows)
    if total_matches == 0:
        conn.close()
        return _empty_analytics_result(pid, canonical_name, former_names, name_history,
                                     resolved_club, current_handicap, next_standard_hc,
                                     points_to_next, rec_step_text, limit, limit_label,
                                     handicap_history)
    wins = 0
    losses = 0
    total_score = 0
    total_innings = 0
    total_blanks = 0
    max_highrun = 0
    trend_data = []

    duel_matches = 0
    duel_wins = 0
    multi_matches = 0
    multi_score = 0
    multi_innings = 0
    rank_counts = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0}
    child_rank_cache = {}

    mode_acc = {
        'official': {'matches': 0, 'wins': 0, 'losses': 0, 'score': 0, 'innings': 0, 'max_hr': 0},
        'tournament': {'matches': 0, 'wins': 0, 'losses': 0, 'score': 0, 'innings': 0, 'max_hr': 0, 'championships': 0},
        'friendly': {'matches': 0, 'wins': 0, 'losses': 0, 'score': 0, 'innings': 0, 'max_hr': 0}
    }

    early_pts, early_inns = 0, 0
    mid_pts, mid_inns = 0, 0
    late_pts, late_inns = 0, 0

    dist_blank = 0
    dist_single = 0
    dist_medium = 0
    dist_high = 0

    first_att_early_runs = []
    second_att_early_runs = []
    vs_higher_pts = []
    vs_lower_pts = []
    momentum_prev_scored = 0
    momentum_next_scored = 0
    qualifying_highrun_matches = 0

    for r in rows:
        r_dict = dict(r)
        is_p1 = _is_same_player_slot(r_dict.get('p1_id'), r_dict.get('p1_name'), pid, known_names)
        if not is_p1 and not _is_same_player_slot(r_dict.get('p2_id'), r_dict.get('p2_name'), pid, known_names):
            continue

        is_multi_row, multi_rank, multi_p_count = _resolve_multi_match_meta(
            r_dict, is_p1, child_rank_cache, cursor
        )

        recorded_my_name = str((r['p1_name'] if is_p1 else r['p2_name']) or '').strip()
        my_score = r['score1'] if is_p1 else r['score2']
        opp_score = r['score2'] if is_p1 else r['score1']
        opp_name = r['p2_name'] if is_p1 else r['p1_name']
        opp_id = r_dict.get('p2_id') if is_p1 else r_dict.get('p1_id')
        my_handicap = r['p1_handicap'] if is_p1 else r['p2_handicap']
        opp_handicap = r['p2_handicap'] if is_p1 else r['p1_handicap']
        match_inns = max(1, r['innings'])
        match_duration_sec = max(0, int(r_dict.get('duration_seconds') or 0))

        my_cushion_start = r['p1_cushion_start_inning'] if is_p1 else r['p2_cushion_start_inning']
        opp_cushion_start = r['p2_cushion_start_inning'] if is_p1 else r['p1_cushion_start_inning']

        my_target = max(1, my_handicap // 10)
        opp_target = max(1, opp_handicap // 10)

        my_done = (my_score >= my_target)
        opp_done = (opp_score >= opp_target)

        w_id = r_dict.get('winner_id')
        raw_winner_str = str(r['winner'] or '').strip()
        if w_id is not None and pid is not None:
            is_winner_me = (int(w_id) == int(pid))
        else:
            is_winner_me = (raw_winner_str == recorded_my_name)

        if is_multi_row:
            is_win = (multi_rank == 1 or is_winner_me)
            if is_win and multi_rank != 1:
                multi_rank = 1
        elif raw_winner_str and raw_winner_str != '무승부':
            is_win = is_winner_me
        elif my_done and not opp_done:
            is_win = True
        elif opp_done and not my_done:
            is_win = False
        else:
            is_win = (my_score / my_target) > (opp_score / opp_target)

        if is_win:
            wins += 1
        else:
            losses += 1

        if is_multi_row:
            multi_matches += 1
            multi_score += my_score
            multi_innings += match_inns
            clamped_rank = min(6, max(1, multi_rank))
            rank_counts[clamped_rank] = rank_counts.get(clamped_rank, 0) + 1
        else:
            duel_matches += 1
            if is_win:
                duel_wins += 1

        total_score += my_score
        total_innings += match_inns

        my_avg = r['p1_average'] if is_p1 else r['p2_average']
        raw_hr = r['p1_highrun'] if is_p1 else r['p2_highrun']

        inns_json = r['p1_innings_json'] if is_p1 else r['p2_innings_json']
        opp_inns_json = r['p2_innings_json'] if is_p1 else r['p1_innings_json']
        inns_list = json.loads(inns_json) if inns_json else []
        opp_inns_list = json.loads(opp_inns_json) if opp_inns_json else []

        calc_hr = max(0, max(inns_list) if inns_list else 0)
        my_hr = raw_hr if (raw_hr is not None and raw_hr > 0) else calc_hr

        if my_hr > max_highrun:
            max_highrun = my_hr

        cutoff_hr = max(3, round(my_target * 0.20))
        if my_hr >= cutoff_hr:
            qualifying_highrun_matches += 1

        raw_mt = (r_dict.get('match_type') or 'official').strip()
        r_match_type = raw_mt if raw_mt in ('official', 'tournament', 'friendly') else 'official'
        r_t_round = (r_dict.get('tournament_round') or '').strip()

        m_bucket = mode_acc[r_match_type]
        m_bucket['matches'] += 1
        m_bucket['score'] += my_score
        m_bucket['innings'] += match_inns
        m_bucket['max_hr'] = max(m_bucket['max_hr'], my_hr)
        if is_win:
            m_bucket['wins'] += 1
            if r_match_type == 'tournament' and ('결승' in r_t_round and '준결승' not in r_t_round):
                m_bucket['championships'] += 1
        else:
            m_bucket['losses'] += 1

        resolved_winner = canonical_name if is_win else (opp_name if raw_winner_str != '무승부' else '무승부')

        trend_data.append(_build_trend_entry(
            canonical_name, opp_name, my_score, opp_score, my_target, opp_target,
            inns_list, opp_inns_list, my_cushion_start, opp_cushion_start,
            resolved_winner, match_inns, is_multi_row, multi_rank, multi_p_count,
            is_win, r['played_at'], recorded_my_name, opp_id, opp_handicap,
            match_duration_sec, my_avg, my_hr, r_match_type, r_t_round))

        if not is_multi_row:
            if opp_handicap > my_handicap:
                vs_higher_pts.append(my_avg)
            elif opp_handicap < my_handicap:
                vs_lower_pts.append(my_avg)

        fa_id = r_dict.get('first_attacker_id')
        if fa_id is not None and pid is not None:
            is_first = (int(fa_id) == int(pid))
        else:
            is_first = (str(r['first_attacker'] or '').strip() == recorded_my_name)

        for idx, pt in enumerate(inns_list):
            if pt <= 0:
                dist_blank += 1
                total_blanks += 1
            elif pt == 1:
                dist_single += 1
            elif 2 <= pt <= 3:
                dist_medium += 1
            else:
                dist_high += 1

            if idx < 5:
                early_pts += pt
                early_inns += 1
            elif idx < 10:
                mid_pts += pt
                mid_inns += 1
            else:
                late_pts += pt
                late_inns += 1

            if idx < 3:
                if is_first:
                    first_att_early_runs.append(pt)
                else:
                    second_att_early_runs.append(pt)

            if idx < len(inns_list) - 1:
                if pt > 0:
                    momentum_prev_scored += 1
                    if inns_list[idx + 1] > 0:
                        momentum_next_scored += 1

    conn.close()

    trend_data = _apply_ma5(trend_data)
    total_matches = len(trend_data)
    overall_avg = round(total_score / total_innings, 3) if total_innings > 0 else 0.0
    win_rate = round((wins / total_matches) * 100, 1) if total_matches > 0 else 0.0
    overall_blank_rate = round((total_blanks / total_innings) * 100, 1) if total_innings > 0 else 0.0

    mode_comparison = _build_mode_comparison(mode_acc)
    multi_player_stats = _build_multi_player_stats(duel_matches, duel_wins, multi_matches,
                                                  multi_score, multi_innings, rank_counts)
    analyzed_trend = trend_data[-limit:] if limit > 0 else trend_data
    analyzed_count = len(analyzed_trend)
    recent_wins = sum(1 for m in analyzed_trend if m['is_win'])
    recent_win_rate = round((recent_wins / analyzed_count) * 100, 1) if analyzed_count else win_rate
    recent_avg = round(sum(m['average'] for m in analyzed_trend) / analyzed_count, 3) if analyzed_count else overall_avg

    duration_stats, trend_summary = _build_duration_and_trend_stats(analyzed_trend, overall_avg, recent_avg)

    eval_avg, eval_win_rate, hr_freq_rate, upgrade_eligible, reasons = _evaluate_upgrade(
        analyzed_trend, limit_label, overall_avg, recent_avg, recent_win_rate,
        total_matches, qualifying_highrun_matches)
    scoring_factors, first_att_rate, second_att_rate, vs_higher_avg_val, \
        vs_lower_avg_val, momentum_pct = _build_scoring_factors(
            first_att_early_runs, second_att_early_runs, vs_higher_pts, vs_lower_pts,
            momentum_prev_scored, momentum_next_scored)
    play_style_summary = _build_player_play_style(
        canonical_name, current_handicap, analyzed_trend,
        vs_higher_avg_val, vs_lower_avg_val, first_att_rate, second_att_rate, momentum_pct
    )

    total_dist = dist_blank + dist_single + dist_medium + dist_high

    return {
        'player_id': pid,
        'player_name': canonical_name,
        'former_names': former_names,
        'name_history': name_history,
        'club': resolved_club or '소속없음',
        'current_handicap': current_handicap,
        'next_standard_handicap': next_standard_hc,
        'points_to_next': points_to_next,
        'recommended_step_text': rec_step_text,
        'total_matches': total_matches,
        'analyzed_count': analyzed_count,
        'limit_selected': limit,
        'limit_label': limit_label,
        'wins': wins,
        'losses': losses,
        'win_rate': win_rate,
        'overall_avg': overall_avg,
        'recent_avg': recent_avg,
        'recent_win_rate': recent_win_rate,
        'max_highrun': max_highrun,
        'overall_blank_rate': overall_blank_rate,
        'multi_player_stats': multi_player_stats,
        'mode_comparison': mode_comparison,
        'duration_stats': duration_stats,
        'trend_summary': trend_summary,
        'trend_data': analyzed_trend,
        'inning_pattern': {
            'early': {'avg': round(early_pts / early_inns, 2) if early_inns else 0.0, 'count': early_inns},
            'mid': {'avg': round(mid_pts / mid_inns, 2) if mid_inns else 0.0, 'count': mid_inns},
            'late': {'avg': round(late_pts / late_inns, 2) if late_inns else 0.0, 'count': late_inns}
        },
        'point_distribution': {
            'blank': dist_blank,
            'single': dist_single,
            'medium': dist_medium,
            'high': dist_high,
            'total': total_dist
        },
        'upgrade_evaluation': {
            'eligible': upgrade_eligible,
            'recent_avg': eval_avg,
            'recent_win_rate': eval_win_rate,
            'hr_freq_rate': hr_freq_rate,
            'status_label': '수지 등업 적극 추천' if upgrade_eligible else '현 수지 유지 적정',
            'reasons': reasons if reasons else ['현재 수지에서 표준적인 경기력을 유지 중입니다.']
        },
        'scoring_factors': scoring_factors,
        'play_style_summary': play_style_summary,
        'handicap_history': handicap_history
    }


# 하위 호환성 별칭
get_player_analytics = get_player_detailed_analytics
