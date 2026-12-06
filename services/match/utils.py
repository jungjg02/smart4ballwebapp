# services/match/utils.py
# -*- coding: utf-8 -*-
# (services/match_service.py에서 분할 · 로직 변경 없음)

import math
import re
import sqlite3
from datetime import timedelta, timezone


KST = timezone(timedelta(hours=9))


def _ensure_match_history_columns(cursor):
    """구버전 DB 호환을 위해 다인전·대회 라운드 및 선수 고유번호(player_id) 관련 컬럼을 보장합니다."""
    for tbl, col, dtype in [
        ("club_match_history", "p1_id", "INTEGER DEFAULT NULL"),
        ("club_match_history", "p2_id", "INTEGER DEFAULT NULL"),
        ("club_match_history", "winner_id", "INTEGER DEFAULT NULL"),
        ("club_match_history", "tournament_round", "TEXT DEFAULT ''"),
        ("match_detailed_history", "parent_match_id", "INTEGER DEFAULT NULL"),
        ("match_detailed_history", "p1_id", "INTEGER DEFAULT NULL"),
        ("match_detailed_history", "p2_id", "INTEGER DEFAULT NULL"),
        ("match_detailed_history", "winner_id", "INTEGER DEFAULT NULL"),
        ("match_detailed_history", "first_attacker_id", "INTEGER DEFAULT NULL"),
        ("match_detailed_history", "tournament_round", "TEXT DEFAULT ''"),
    ]:
        try:
            cursor.execute(f"ALTER TABLE {tbl} ADD COLUMN {col} {dtype}")
        except sqlite3.OperationalError:
            pass


def _is_same_player_slot(row_pid, row_pname, target_pid, known_names):
    """단일 슬롯(p1 또는 p2)이 조회 대상 선수와 동일 인물인지 고유번호 우선으로 판별합니다."""
    clean_rname = str(row_pname or '').strip()
    if target_pid is not None:
        if row_pid is not None:
            return int(row_pid) == int(target_pid)
        return clean_rname in known_names
    return row_pid is None and clean_rname in known_names


def _build_duration_and_trend_stats(analyzed_trend, overall_avg, recent_avg):
    """분석 대상 경기 목록에서 경기 시간 통계(평균 소요시간·이닝 템포·최단승/최장경기)와 에버리지 추이 요약(MA5·기복·연승)을 산출합니다."""
    empty_duration = {
        'recorded_matches': 0,
        'total_seconds': 0,
        'avg_match_seconds': 0,
        'avg_inning_seconds': 0,
        'fastest_win_seconds': 0,
        'longest_match_seconds': 0,
        'tempo_label': '⏱️ 시간 데이터 수집 중'
    }
    empty_trend = {
        'best_match_avg': 0.0,
        'worst_match_avg': 0.0,
        'avg_std_dev': 0.0,
        'consistency_label': '표본 부족',
        'avg_delta_vs_overall': 0.0,
        'current_streak': 0,
        'current_streak_label': '-',
        'max_win_streak': 0,
        'ma5_latest': 0.0
    }

    if not analyzed_trend:
        return empty_duration, empty_trend

    # 1. 경기 시간 및 이닝당 템포 통계 (duration_seconds > 0 인 실측 기록 기준)
    timed_matches = [m for m in analyzed_trend if int(m.get('duration_seconds') or 0) > 0]
    if timed_matches:
        total_sec = sum(int(m.get('duration_seconds') or 0) for m in timed_matches)
        total_timed_inns = sum(max(1, int(m.get('innings') or 1)) for m in timed_matches)
        avg_match_sec = int(round(total_sec / len(timed_matches)))
        avg_inn_sec = int(round(total_sec / max(1, total_timed_inns)))
        win_durations = [int(m.get('duration_seconds') or 0) for m in timed_matches if m.get('is_win')]
        fastest_win_sec = min(win_durations) if win_durations else 0
        longest_match_sec = max(int(m.get('duration_seconds') or 0) for m in timed_matches)

        if avg_inn_sec <= 45:
            tempo_label = '⚡ 속전속결형'
        elif avg_inn_sec <= 75:
            tempo_label = '⚖️ 표준 템포'
        else:
            tempo_label = '🧘 신중 숙고형'

        duration_stats = {
            'recorded_matches': len(timed_matches),
            'total_seconds': total_sec,
            'avg_match_seconds': avg_match_sec,
            'avg_inning_seconds': avg_inn_sec,
            'fastest_win_seconds': fastest_win_sec,
            'longest_match_seconds': longest_match_sec,
            'tempo_label': tempo_label
        }
    else:
        duration_stats = empty_duration

    # 2. 에버리지 추이 요약 (최고/최저 AVG, 표준편차 기복, 통산 대비 상승폭, 연승/연패, 최신 MA5)
    avgs = [float(m.get('average') or 0.0) for m in analyzed_trend]
    best_avg = round(max(avgs), 3)
    worst_avg = round(min(avgs), 3)
    mean_avg = sum(avgs) / len(avgs)
    variance = sum((v - mean_avg) ** 2 for v in avgs) / len(avgs)
    std_dev = round(math.sqrt(variance), 3)

    if len(avgs) < 3:
        consistency_label = '표본 부족'
    elif std_dev <= 0.25:
        consistency_label = '🛡️ 매우 안정적'
    elif std_dev <= 0.45:
        consistency_label = '⚖️ 안정적'
    else:
        consistency_label = '🎢 기복 큼'

    max_win_streak = 0
    cur_win_run = 0
    for m in analyzed_trend:
        if m.get('is_win'):
            cur_win_run += 1
            if cur_win_run > max_win_streak:
                max_win_streak = cur_win_run
        else:
            cur_win_run = 0

    last_is_win = bool(analyzed_trend[-1].get('is_win'))
    streak_cnt = 0
    for m in reversed(analyzed_trend):
        if bool(m.get('is_win')) == last_is_win:
            streak_cnt += 1
        else:
            break
    current_streak = streak_cnt if last_is_win else -streak_cnt
    current_streak_label = f"🔥 {streak_cnt}연승 중" if last_is_win else f"❄️ {streak_cnt}연패 중"

    ma5_latest = round(float(analyzed_trend[-1].get('ma5_average') or recent_avg), 3)
    delta_vs_overall = round(float(recent_avg) - float(overall_avg), 3)

    trend_summary = {
        'best_match_avg': best_avg,
        'worst_match_avg': worst_avg,
        'avg_std_dev': std_dev,
        'consistency_label': consistency_label,
        'avg_delta_vs_overall': delta_vs_overall,
        'current_streak': current_streak,
        'current_streak_label': current_streak_label,
        'max_win_streak': max_win_streak,
        'ma5_latest': ma5_latest
    }

    return duration_stats, trend_summary


def _build_match_highlight_summary(
    p1_name, p2_name, score1, score2, p1_target, p2_target,
    p1_inns, p2_inns, p1_cushion_start, p2_cushion_start, winner, total_innings,
    is_multi=False, player_rank=1, player_count=2
):
    """두 선수(또는 다인전 참가자)의 이닝별 득점 흐름과 마무리 쿠션 진입 시점을 분석하여 경기 핵심 한줄 요약을 생성합니다."""
    inns_cnt = max(1, int(total_innings or 1))
    t1 = max(1, int(p1_target or 10))
    t2 = max(1, int(p2_target or 10))

    if is_multi:
        rank_num = max(1, int(player_rank or 1))
        cnt_num = max(3, int(player_count or 3))
        c_start = int(p1_cushion_start or 0)
        base_msg = f"{cnt_num}인 개인전 {rank_num}위 기록 (최종 {score1}점 / 목표 {t1}점, 총 {inns_cnt}이닝)"
        if rank_num == 1:
            base_msg = f"{cnt_num}인 개인전 👑 1위 우승 (최종 {score1}점 / 목표 {t1}점, 총 {inns_cnt}이닝)"
        if c_start > 0 and score1 >= t1:
            spent = max(1, inns_cnt - c_start + 1)
            if spent == 1:
                base_msg += " · 마무리 쿠션 원샷원킬"
            elif spent >= 4:
                base_msg += f" · 쿠션 {spent}이닝 진땀 마무리"
        return base_msg

    arr1 = list(p1_inns or [])
    arr2 = list(p2_inns or [])
    while len(arr1) < inns_cnt:
        arr1.append(0)
    while len(arr2) < inns_cnt:
        arr2.append(0)
    arr1 = arr1[:inns_cnt]
    arr2 = arr2[:inns_cnt]

    cum1, cum2 = 0, 0
    max_p1_lead_pct = 0.0
    max_p2_lead_pct = 0.0
    lead_changes = 0
    prev_leader = 0

    for idx in range(inns_cnt):
        cum1 += arr1[idx]
        cum2 += arr2[idx]
        pct1 = (cum1 / t1) * 100.0
        pct2 = (cum2 / t2) * 100.0
        diff = pct1 - pct2

        if idx >= 1:
            if diff > max_p1_lead_pct:
                max_p1_lead_pct = diff
            if -diff > max_p2_lead_pct:
                max_p2_lead_pct = -diff

        cur_leader = 1 if diff > 3.0 else (-1 if diff < -3.0 else 0)
        if cur_leader != 0 and prev_leader != 0 and cur_leader != prev_leader:
            lead_changes += 1
        if cur_leader != 0:
            prev_leader = cur_leader

    hr1 = max(arr1) if arr1 else 0
    hr2 = max(arr2) if arr2 else 0
    blanks1 = sum(1 for x in arr1 if x <= 0)
    blanks2 = sum(1 for x in arr2 if x <= 0)

    if winner == '무승부' or not winner:
        return f"총 {inns_cnt}이닝까지 팽팽한 균형 끝에 우열을 가리지 못한 무승부"

    p1_won = (winner == p1_name)
    w_score = score1 if p1_won else score2
    l_score = score2 if p1_won else score1
    w_target = t1 if p1_won else t2
    l_target = t2 if p1_won else t1
    w_hr = hr1 if p1_won else hr2
    w_blanks = blanks1 if p1_won else blanks2
    w_cushion = int((p1_cushion_start if p1_won else p2_cushion_start) or 0)
    l_cushion = int((p2_cushion_start if p1_won else p1_cushion_start) or 0)
    opp_max_lead_pct = max_p2_lead_pct if p1_won else max_p1_lead_pct
    win_max_lead_pct = max_p1_lead_pct if p1_won else max_p2_lead_pct

    if l_cushion > 0 and (w_cushion == 0 or l_cushion < w_cushion) and w_score >= w_target:
        core_msg = "상대가 먼저 마무리 쿠션에 진입했으나 고전하는 사이 뒤집은 짜릿한 역전승"
    elif opp_max_lead_pct >= 25.0 and inns_cnt >= 4:
        core_msg = f"초중반 열세를 뒤집고 후반 집중력으로 일궈낸 {winner}의 대역전승"
    elif w_hr >= max(4, round(w_target * 0.35)):
        core_msg = f"한 이닝 {w_hr}점 장타 폭발로 단숨에 승기를 잡은 화끈한 공격승"
    elif lead_changes >= 3 or (l_score / l_target >= 0.85 and w_score >= w_target):
        core_msg = "엎치락뒤치락 시소게임 끝에 막판 집중력으로 갈린 명승부"
    elif win_max_lead_pct >= 25.0 and opp_max_lead_pct < 5.0 and inns_cnt >= 3:
        core_msg = "초반부터 주도권을 쥐고 한 번도 리드를 내주지 않은 완승"
    elif inns_cnt >= 5 and (w_blanks / inns_cnt) <= 0.25:
        core_msg = "공타를 최소화하며 매 이닝 차곡차곡 점수를 쌓은 안정적 운영승"
    elif w_score < w_target and l_score < l_target:
        core_msg = f"제한 {inns_cnt}이닝 종료 후 목표 달성률 우위로 거둔 판정승"
    else:
        core_msg = f"총 {inns_cnt}이닝 공방 끝에 {winner} 선수가 침착하게 마무리한 승리"

    if w_cushion > 0 and w_score >= w_target:
        spent = max(1, inns_cnt - w_cushion + 1)
        if spent == 1:
            core_msg += " (마무리 쿠션 원샷원킬)"
        elif spent >= 4:
            core_msg += f" (쿠션 {spent}이닝 진땀 마무리)"

    return core_msg


def _normalize_inning_array(inns_raw, target_len):
    """이닝별 득점 배열 길이를 target_len에 맞춰 정규화합니다."""
    length = max(1, int(target_len or 1))
    arr = list(inns_raw or [])
    if len(arr) < length:
        arr.extend([0] * (length - len(arr)))
    elif len(arr) > length:
        arr = arr[:length]
    return [int(x or 0) for x in arr]


def _resolve_multi_match_meta(row_dict, is_p1_target, child_rank_cache, cursor):
    """match_detailed_history 단일 행이 3·4인 개인전인지 판별하고 (is_multi, rank, player_count) 튜플을 반환합니다."""
    p2_str = str(row_dict.get('p2_name') or '').strip()
    match_id_val = row_dict.get('match_id')
    parent_id_val = row_dict.get('parent_match_id')

    if match_id_val is None and '인 개인전' in p2_str:
        m_cnt = re.search(r'^(\d+)인\s*개인전', p2_str)
        p_count = int(m_cnt.group(1)) if m_cnt else 3
        rank_val = 2
        if parent_id_val is not None:
            if parent_id_val not in child_rank_cache:
                try:
                    c_rows = cursor.execute(
                        "SELECT id FROM match_detailed_history WHERE parent_match_id = ? AND match_id IS NULL ORDER BY id ASC",
                        (parent_id_val,)
                    ).fetchall()
                    child_rank_cache[parent_id_val] = {cr['id']: idx for idx, cr in enumerate(c_rows, start=2)}
                except sqlite3.OperationalError:
                    child_rank_cache[parent_id_val] = {}
            rank_val = child_rank_cache[parent_id_val].get(row_dict.get('id'), 2)
        return True, rank_val, p_count

    m_ext = re.search(r'외\s*(\d+)명', p2_str)
    if m_ext and is_p1_target:
        p_count = int(m_ext.group(1)) + 2
        return True, 1, p_count

    return False, 0, 2
