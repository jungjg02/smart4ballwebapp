# services/match/play_style.py
# -*- coding: utf-8 -*-
# (services/match_service.py에서 분할 · 로직 변경 없음)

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
        secondary_tags.append('초구 선공 유리')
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
