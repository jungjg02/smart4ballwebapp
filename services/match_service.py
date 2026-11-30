# services/match_service.py
# -*- coding: utf-8 -*-

import re
import math
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from database import (
    get_db_connection,
    get_next_standard_handicap,
    resolve_player_id,
    get_player_identity_bundle
)
from services.handicap_service import get_player_handicap_history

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


def _build_player_play_style(
    player_name, current_handicap, analyzed_trend,
    vs_higher_avg, vs_lower_avg, first_att_hr_rate, second_att_hr_rate, momentum_rate
):
    """분석 대상 경기 목록(analyzed_trend)을 기반으로 선수의 플레이 스타일, 강점 태그, 한줄 진단 요약을 산출합니다."""
    if not analyzed_trend:
        return {
            'primary_badge': '📊 데이터 수집 중',
            'secondary_tags': ['경기 기록 축적 필요'],
            'one_line_summary': '상세 이닝 데이터가 쌓이면 플레이 스타일과 맞춤형 원포인트 진단이 자동으로 표시됩니다.',
            'one_point_tip': '점수판에서 경기를 완료하면 매 이닝 흐름이 자동 분석됩니다.',
            'cushion_stats': {'entered_count': 0, 'avg_spent_innings': 0.0, 'cushion_win_rate': 0.0},
            'foul_recovery_rate': 0.0
        }

    target_score = max(1, int(current_handicap or 100) // 10)
    m_count = len(analyzed_trend)
    wins = sum(1 for m in analyzed_trend if m.get('is_win'))
    win_rate = round((wins / m_count) * 100, 1)

    total_pts = 0
    total_inns = 0
    blank_inns = 0
    high_run_pts = 0
    max_hr = 0

    early_pts, early_inns = 0, 0
    mid_pts, mid_inns = 0, 0
    late_pts, late_inns = 0, 0

    c_entered_cnt = 0
    c_spent_sum = 0
    c_wins = 0

    foul_events = 0
    foul_recovered = 0

    for m in analyzed_trend:
        inns_list = m.get('innings_breakdown') or []
        m_inns = max(1, int(m.get('innings') or len(inns_list) or 1))
        m_score = int(m.get('my_score') or 0)
        m_hr = int(m.get('highrun') or 0)
        c_start = int(m.get('cushion_start') or 0)

        total_pts += m_score
        total_inns += m_inns
        if m_hr > max_hr:
            max_hr = m_hr

        if c_start > 0:
            c_entered_cnt += 1
            c_spent_sum += max(1, m_inns - c_start + 1)
            if m.get('is_win'):
                c_wins += 1

        for idx, pt in enumerate(inns_list):
            if pt <= 0:
                blank_inns += 1
            if pt >= 3:
                high_run_pts += pt

            if idx < 5:
                early_pts += pt
                early_inns += 1
            elif idx < 10:
                mid_pts += pt
                mid_inns += 1
            else:
                late_pts += pt
                late_inns += 1

            if pt < 0 and idx < len(inns_list) - 1:
                foul_events += 1
                if inns_list[idx + 1] > 0:
                    foul_recovered += 1

    avg_val = round(total_pts / total_inns, 3) if total_inns > 0 else 0.0
    blank_rate = round((blank_inns / total_inns) * 100, 1) if total_inns > 0 else 0.0
    high_share = round((high_run_pts / max(1, total_pts)) * 100, 1) if total_pts > 0 else 0.0

    early_avg = round(early_pts / early_inns, 2) if early_inns > 0 else 0.0
    mid_avg = round(mid_pts / mid_inns, 2) if mid_inns > 0 else 0.0
    late_avg = round(late_pts / late_inns, 2) if late_inns > 0 else 0.0

    avg_c_innings = round(c_spent_sum / c_entered_cnt, 1) if c_entered_cnt > 0 else 0.0
    c_win_rate = round((c_wins / c_entered_cnt) * 100, 1) if c_entered_cnt > 0 else 0.0
    foul_rec_rate = round((foul_recovered / foul_events) * 100, 1) if foul_events > 0 else 0.0

    if high_share >= 38.0 or (max_hr >= max(5, round(target_score * 0.4)) and blank_rate >= 45.0):
        primary_badge = '🔥 폭발적 몰아치기형'
        style_desc = f"공타가 다소 있더라도 한 번 기회를 잡으면 3점 이상 장타(득점 비중 {high_share}%)로 단숨에 전세를 뒤집는 공격형 승부사입니다."
    elif blank_rate <= 36.0 and total_inns >= 5:
        primary_badge = '🛡️ 안정적 적립형'
        style_desc = f"공타율 {blank_rate}%의 낮은 기복으로 매 이닝 차곡차곡 점수를 쌓아 상대에게 빈틈을 주지 않는 견고한 운영형입니다."
    elif early_avg > 0 and early_avg >= max(mid_avg, late_avg) * 1.22:
        primary_badge = '⚡ 초반 기선제압형'
        style_desc = f"초반 1~5이닝 평균 {early_avg}점의 빠른 적응력으로 경기 시작과 동시에 주도권을 잡는 속전속결 스타일입니다."
    elif late_avg > 0 and late_avg >= early_avg * 1.22 and late_inns >= 3:
        primary_badge = '🏃 후반 뒷심 역전형'
        style_desc = f"11이닝 이후 후반 평균 득점이 {late_avg}점으로 오히려 상승하며, 경기 막판 집중력과 역전 능력이 뛰어납니다."
    elif momentum_rate >= 58.0:
        primary_badge = '🌊 기세 연동(모멘텀)형'
        style_desc = f"득점 직후 다음 이닝 연속 득점 확률이 {momentum_rate}%에 달해, 한 번 손이 풀리면 무섭게 달리는 흐름형 타격가입니다."
    else:
        primary_badge = '⚖️ 균형 잡힌 올라운더형'
        style_desc = f"초·중·후반 득점 밸런스와 운영 안정감이 고르게 잡혀 있어 어떤 상대와도 대등한 경기를 펼치는 표준형 스타일입니다."

    secondary_tags = []
    tip_msg = ''

    if c_entered_cnt >= 1:
        if avg_c_innings <= 1.6:
            secondary_tags.append(f'🎯 쿠션 원샷 결정력 (평균 {avg_c_innings}이닝)')
        elif avg_c_innings >= 3.0:
            secondary_tags.append(f'⚠️ 마무리 쿠션 보완 (평균 {avg_c_innings}이닝)')
            tip_msg = f"일반 4구 득점 페이스는 좋으나 목표 달성 후 마무리 쿠션에서 평균 {avg_c_innings}이닝이 소요됩니다. 쓰리쿠션 마무리 성공률을 높이면 승률이 크게 오릅니다."
        else:
            secondary_tags.append(f'🎯 마무리 쿠션 안정 (평균 {avg_c_innings}이닝)')

    if early_avg > 0 and early_avg >= late_avg * 1.2:
        secondary_tags.append('⚡ 초반 1~5이닝 강세')
    elif late_avg > 0 and late_avg >= early_avg * 1.2 and late_inns >= 3:
        secondary_tags.append('🔥 후반 11이닝+ 뒷심')

    if vs_higher_avg > 0 and vs_lower_avg > 0 and vs_higher_avg >= vs_lower_avg * 1.05:
        secondary_tags.append('🦁 상위 수지자 상대 강심장')

    if first_att_hr_rate >= second_att_hr_rate + 12.0 and first_att_hr_rate >= 25.0:
        secondary_tags.append('🎱 초구 선공 유리')
    elif second_att_hr_rate >= first_att_hr_rate + 12.0 and second_att_hr_rate >= 25.0:
        secondary_tags.append('🧠 후공 배치 공략 우수')

    if foul_events >= 2 and foul_rec_rate >= 60.0:
        secondary_tags.append(f'💪 파울 후 즉시 회복 ({foul_rec_rate}%)')

    if not secondary_tags:
        secondary_tags.append(f'📈 분석 {m_count}경기 승률 {win_rate}%')

    if not tip_msg:
        if blank_rate >= 55.0:
            tip_msg = f"현재 공타율({blank_rate}%)을 40%대로 낮추고 수비 배치를 병행하면 에버리지({avg_val})와 승률이 한 단계 더 도약합니다."
        elif c_entered_cnt >= 1 and avg_c_innings <= 1.6:
            tip_msg = f"마무리 쿠션 진입 시 승률이 {c_win_rate}%로 매우 높습니다. 중반까지 안정적으로 목표 점수에 도달하는 운영이 가장 효과적입니다."
        else:
            tip_msg = f"최근 {m_count}경기 에버리지 {avg_val}, 최고 하이런 {max_hr}점을 기록 중이며 현재 페이스를 유지하면 상위 수지 도약이 기대됩니다."

    return {
        'primary_badge': primary_badge,
        'secondary_tags': secondary_tags[:4],
        'one_line_summary': style_desc,
        'one_point_tip': tip_msg,
        'cushion_stats': {
            'entered_count': c_entered_cnt,
            'avg_spent_innings': avg_c_innings,
            'cushion_win_rate': c_win_rate
        },
        'foul_recovery_rate': foul_rec_rate
    }


def _normalize_inning_array(inns_raw, target_len):
    """이닝별 득점 배열 길이를 target_len에 맞춰 정규화합니다."""
    length = max(1, int(target_len or 1))
    arr = list(inns_raw or [])
    if len(arr) < length:
        arr.extend([0] * (length - len(arr)))
    elif len(arr) > length:
        arr = arr[:length]
    return [int(x or 0) for x in arr]


def save_detailed_match_record(data):
    """
    club_match_history와 match_detailed_history에 당시 이름과 선수 고유번호(player_id)를 함께 저장합니다.
    - played_at 미지정 시 SQLite 기본값(UTC) 대신 한국 표준시(KST, UTC+9)로 기록합니다.
    - 3인·4인 개인전(participants 3명 이상)은 1위 대표 레코드(p2_id=NULL) 외에 2~4위 각 참가자별 개별 레코드(p1_id=각 선수 고유번호, p2_id=NULL)를
      중복 없이 저장하여 모든 참가자의 개인 통계가 고유번호 기준으로 정확히 집계되도록 합니다.
    """
    club_name = data.get('club_name', '광주당구모임')
    p1_name = str(data.get('p1_name', '')).strip()
    p2_name = str(data.get('p2_name', '')).strip()
    score1 = int(data.get('score1', 0))
    score2 = int(data.get('score2', 0))
    innings = max(1, int(data.get('innings', 1)))
    raw_played_at = data.get('played_at')
    if raw_played_at and str(raw_played_at).strip():
        played_at = str(raw_played_at).strip()
    else:
        played_at = datetime.now(KST).strftime('%Y-%m-%d %H:%M:%S')
    raw_match_type = (data.get('match_type') or 'official').strip()
    match_type = raw_match_type if raw_match_type in ('official', 'tournament', 'friendly') else 'official'
    tournament_round = (data.get('tournament_round') or '').strip()
    game_rule = (data.get('game_rule') or '').strip()
    participants = data.get('participants') or []

    p1_handicap = int(data.get('p1_handicap', 100))
    p2_handicap = int(data.get('p2_handicap', 100))
    p1_target = max(1, p1_handicap // 10)
    p2_target = max(1, p2_handicap // 10)

    winner = data.get('winner')
    if not winner or str(winner).strip() == '':
        p1_done = (score1 >= p1_target)
        p2_done = (score2 >= p2_target)
        if p1_done and not p2_done:
            winner = p1_name
        elif p2_done and not p1_done:
            winner = p2_name
        else:
            rate1 = score1 / p1_target
            rate2 = score2 / p2_target
            if rate1 > rate2:
                winner = p1_name
            elif rate2 > rate1:
                winner = p2_name
            else:
                winner = '무승부'
    else:
        winner = str(winner).strip()

    p1_inns = _normalize_inning_array(data.get('p1_innings', []), innings)
    p2_inns = _normalize_inning_array(data.get('p2_innings', []), innings)

    p1_avg = round(score1 / innings, 3)
    p2_avg = round(score2 / innings, 3)

    p1_calc_hr = max(p1_inns) if p1_inns else 0
    p2_calc_hr = max(p2_inns) if p2_inns else 0

    p1_hr_passed = data.get('p1_highrun')
    p2_hr_passed = data.get('p2_highrun')

    p1_hr = int(p1_hr_passed) if (p1_hr_passed is not None and int(p1_hr_passed) > 0) else max(0, p1_calc_hr)
    p2_hr = int(p2_hr_passed) if (p2_hr_passed is not None and int(p2_hr_passed) > 0) else max(0, p2_calc_hr)

    p1_blanks = sum(1 for p in p1_inns if p <= 0)
    p2_blanks = sum(1 for p in p2_inns if p <= 0)
    p1_blank_rate = round((p1_blanks / innings) * 100, 1)
    p2_blank_rate = round((p2_blanks / innings) * 100, 1)

    first_attacker = str(data.get('first_attacker') or p1_name).strip()
    duration_seconds = max(0, int(data.get('duration_seconds', 0) or 0))

    p1_cushion_start = int(data.get('p1_cushion_start_inning', 0))
    p2_cushion_start = int(data.get('p2_cushion_start_inning', 0))

    is_multi_individual = (
        game_rule != 'team_2v2_special'
        and isinstance(participants, list)
        and len(participants) >= 3
    )
    allow_hist = (match_type != 'friendly')

    conn = get_db_connection()
    cursor = conn.cursor()
    _ensure_match_history_columns(cursor)

    if is_multi_individual:
        top_part = participants[0]
        top_name = str(top_part.get('name') or p1_name).strip()
        p1_id = resolve_player_id(
            cursor, top_name, club_name=club_name,
            explicit_id=top_part.get('player_id') or top_part.get('id') or data.get('p1_id'),
            allow_history_lookup=allow_hist
        )
        p2_id = None
    else:
        p1_id = resolve_player_id(cursor, p1_name, club_name=club_name, explicit_id=data.get('p1_id'), allow_history_lookup=allow_hist)
        p2_id = resolve_player_id(cursor, p2_name, club_name=club_name, explicit_id=data.get('p2_id'), allow_history_lookup=allow_hist)

    if winner == p1_name:
        winner_id = p1_id
    elif not is_multi_individual and winner == p2_name:
        winner_id = p2_id
    else:
        winner_id = resolve_player_id(cursor, winner, club_name=club_name, explicit_id=data.get('winner_id'), allow_history_lookup=allow_hist)

    if first_attacker == p1_name:
        first_attacker_id = p1_id
    elif not is_multi_individual and first_attacker == p2_name:
        first_attacker_id = p2_id
    else:
        first_attacker_id = resolve_player_id(cursor, first_attacker, club_name=club_name, explicit_id=data.get('first_attacker_id'), allow_history_lookup=allow_hist)

    cursor.execute('''
        INSERT INTO club_match_history (
            club_name, p1_id, p2_id, winner_id, p1_name, p2_name,
            score1, score2, innings, winner, match_type, tournament_round, played_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', (club_name, p1_id, p2_id, winner_id, p1_name, p2_name, score1, score2, innings, winner, match_type, tournament_round, played_at))
    base_match_id = cursor.lastrowid

    def _insert_detailed_row(
        match_id_val, parent_id_val, row_p1_id, row_p2_id,
        row_p1_name, row_p2_name, row_p1_hc, row_p2_hc, row_s1, row_s2, row_inns_cnt,
        row_p1_inns, row_p2_inns, row_p1_avg, row_p2_avg,
        row_p1_hr, row_p2_hr, row_p1_blank, row_p2_blank,
        row_p1_cush, row_p2_cush
    ):
        cols_sql = '''
            match_id, parent_match_id, club_name, p1_id, p2_id, winner_id, first_attacker_id,
            p1_name, p2_name, p1_handicap, p2_handicap,
            score1, score2, innings, winner, first_attacker, duration_seconds,
            p1_innings_json, p2_innings_json, p1_average, p2_average,
            p1_highrun, p2_highrun, p1_blank_rate, p2_blank_rate,
            p1_cushion_start_inning, p2_cushion_start_inning, match_type, tournament_round, played_at
        '''
        vals = [
            match_id_val, parent_id_val, club_name, row_p1_id, row_p2_id, winner_id, first_attacker_id,
            row_p1_name, row_p2_name, row_p1_hc, row_p2_hc,
            row_s1, row_s2, row_inns_cnt, winner, first_attacker, duration_seconds,
            json.dumps(row_p1_inns), json.dumps(row_p2_inns), row_p1_avg, row_p2_avg,
            row_p1_hr, row_p2_hr, row_p1_blank, row_p2_blank,
            row_p1_cush, row_p2_cush, match_type, tournament_round, played_at
        ]
        cursor.execute(
            f"INSERT INTO match_detailed_history ({cols_sql}) VALUES ({','.join(['?'] * len(vals))})",
            vals
        )

    if is_multi_individual:
        top_part = participants[0]
        second_part = participants[1]

        top_name = str(top_part.get('name') or p1_name).strip()
        top_hc = int(top_part.get('handicap') or p1_handicap)
        top_score = int(top_part.get('score') if top_part.get('score') is not None else score1)
        top_inns_cnt = max(1, int(top_part.get('inningsCount') or innings))
        top_inns_arr = _normalize_inning_array(top_part.get('inningsBreakdown') or p1_inns, top_inns_cnt)
        top_avg = round(top_score / top_inns_cnt, 3)
        top_hr = max(int(top_part.get('highRun') or 0), max(top_inns_arr) if top_inns_arr else 0)
        top_blank = round((sum(1 for x in top_inns_arr if x <= 0) / top_inns_cnt) * 100, 1)
        top_cush = int(top_part.get('cushionStartInning') or p1_cushion_start)

        sec_hc = int(second_part.get('handicap') or p2_handicap)
        sec_score = int(second_part.get('score') if second_part.get('score') is not None else score2)
        sec_inns_cnt = max(1, int(second_part.get('inningsCount') or innings))
        sec_inns_arr = _normalize_inning_array(second_part.get('inningsBreakdown') or p2_inns, sec_inns_cnt)
        sec_avg = round(sec_score / sec_inns_cnt, 3)
        sec_hr = max(int(second_part.get('highRun') or 0), max(sec_inns_arr) if sec_inns_arr else 0)
        sec_blank = round((sum(1 for x in sec_inns_arr if x <= 0) / sec_inns_cnt) * 100, 1)
        sec_cush = int(second_part.get('cushionStartInning') or p2_cushion_start)

        _insert_detailed_row(
            base_match_id, base_match_id, p1_id, None,
            top_name, p2_name, top_hc, sec_hc, top_score, sec_score, top_inns_cnt,
            top_inns_arr, sec_inns_arr, top_avg, sec_avg,
            top_hr, sec_hr, top_blank, sec_blank,
            top_cush, sec_cush
        )

        total_cnt = len(participants)
        opp_label = f"{total_cnt}인 개인전 (1위: {top_name})"
        for part in participants[1:]:
            part_name = str(part.get('name') or '').strip()
            if not part_name:
                continue
            part_pid = resolve_player_id(
                cursor, part_name, club_name=club_name,
                explicit_id=part.get('player_id') or part.get('id'),
                allow_history_lookup=allow_hist
            )
            part_hc = int(part.get('handicap') or 100)
            part_score = int(part.get('score') or 0)
            part_inns_cnt = max(1, int(part.get('inningsCount') or innings))
            part_inns_arr = _normalize_inning_array(part.get('inningsBreakdown') or [], part_inns_cnt)
            part_avg = round(part_score / part_inns_cnt, 3)
            part_hr = max(int(part.get('highRun') or 0), max(part_inns_arr) if part_inns_arr else 0)
            part_blank = round((sum(1 for x in part_inns_arr if x <= 0) / part_inns_cnt) * 100, 1)
            part_cush = int(part.get('cushionStartInning') or 0)

            _insert_detailed_row(
                None, base_match_id, part_pid, None,
                part_name, opp_label, part_hc, top_hc, part_score, top_score, part_inns_cnt,
                part_inns_arr, top_inns_arr, part_avg, top_avg,
                part_hr, top_hr, part_blank, top_blank,
                part_cush, top_cush
            )
    else:
        _insert_detailed_row(
            base_match_id, base_match_id, p1_id, p2_id,
            p1_name, p2_name, p1_handicap, p2_handicap, score1, score2, innings,
            p1_inns, p2_inns, p1_avg, p2_avg,
            p1_hr, p2_hr, p1_blank_rate, p2_blank_rate,
            p1_cushion_start, p2_cushion_start
        )

    conn.commit()
    conn.close()
    return base_match_id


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
        'rank_4': 0
    }

    empty_mode_comp = {
        'official': {'matches': 0, 'wins': 0, 'losses': 0, 'win_rate': 0.0, 'avg': '0.000', 'max_hr': 0},
        'tournament': {'matches': 0, 'wins': 0, 'losses': 0, 'win_rate': 0.0, 'avg': '0.000', 'max_hr': 0, 'championships': 0},
        'friendly': {'matches': 0, 'wins': 0, 'losses': 0, 'win_rate': 0.0, 'avg': '0.000', 'max_hr': 0}
    }

    empty_duration_stats, empty_trend_summary = _build_duration_and_trend_stats([], 0.0, 0.0)

    total_matches = len(rows)
    if total_matches == 0:
        conn.close()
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
    rank_counts = {1: 0, 2: 0, 3: 0, 4: 0}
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
            clamped_rank = min(4, max(1, multi_rank))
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

        highlight_summary = _build_match_highlight_summary(
            canonical_name, opp_name, my_score, opp_score, my_target, opp_target,
            inns_list, opp_inns_list, my_cushion_start, opp_cushion_start,
            resolved_winner, match_inns,
            is_multi=is_multi_row,
            player_rank=multi_rank if is_multi_row else (1 if is_win else 2),
            player_count=multi_p_count
        )

        trend_data.append({
            'date': r['played_at'][:10] if r['played_at'] else '',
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
        })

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

    # 전체 흐름 기준 5경기 이동평균(MA5) 계산 후 분석 대상 구간 슬라이싱
    for t_idx, item in enumerate(trend_data):
        win_start = max(0, t_idx - 4)
        window_vals = [float(trend_data[j]['average'] or 0.0) for j in range(win_start, t_idx + 1)]
        item['ma5_average'] = round(sum(window_vals) / len(window_vals), 3)

    total_matches = len(trend_data)
    overall_avg = round(total_score / total_innings, 3) if total_innings > 0 else 0.0
    win_rate = round((wins / total_matches) * 100, 1) if total_matches > 0 else 0.0
    overall_blank_rate = round((total_blanks / total_innings) * 100, 1) if total_innings > 0 else 0.0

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

    duel_win_rate = round((duel_wins / duel_matches) * 100, 1) if duel_matches > 0 else 0.0
    multi_avg_str = f"{(multi_score / multi_innings):.3f}" if multi_innings > 0 else "0.000"
    podium_count = rank_counts[1] + rank_counts[2]
    podium_rate = round((podium_count / multi_matches) * 100, 1) if multi_matches > 0 else 0.0

    multi_player_stats = {
        'multi_matches': multi_matches,
        'duel_matches': duel_matches,
        'duel_wins': duel_wins,
        'duel_win_rate': duel_win_rate,
        'multi_avg': multi_avg_str,
        'podium_rate': podium_rate,
        'rank_1': rank_counts[1],
        'rank_2': rank_counts[2],
        'rank_3': rank_counts[3],
        'rank_4': rank_counts[4]
    }

    analyzed_trend = trend_data[-limit:] if limit > 0 else trend_data
    analyzed_count = len(analyzed_trend)
    recent_wins = sum(1 for m in analyzed_trend if m['is_win'])
    recent_win_rate = round((recent_wins / analyzed_count) * 100, 1) if analyzed_count else win_rate
    recent_avg = round(sum(m['average'] for m in analyzed_trend) / analyzed_count, 3) if analyzed_count else overall_avg

    duration_stats, trend_summary = _build_duration_and_trend_stats(analyzed_trend, overall_avg, recent_avg)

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