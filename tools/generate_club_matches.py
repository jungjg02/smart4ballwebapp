# generate_club_matches.py
# -*- coding: utf-8 -*-
# 통합 AI · 시스템 전수 테스트 CLI 실행기 (기존 1,000건 가상 대전 시뮬레이션 통폐합 및 검증 기능 완비)
#
# 사용법:
#   1) 시스템 전체 전수 점검(기본):  python3 generate_club_matches.py
#   2) 특정 영역만 선택 점검:       python3 generate_club_matches.py --scopes db_security,admin_accounts,static_code
#   3) AI 실전·실수 복합 게임 검증:  python3 generate_club_matches.py --stress-matches 50
#   4) 레거시 대량 DB 적재 시뮬레이션: python3 generate_club_matches.py --db-sim 1000 --club 광주당구모임

import os
import sys
import random
import argparse
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from datetime import datetime, timedelta
from database import get_db_connection, init_db
from services.match_service import save_detailed_match_record
from system_diagnostics import run_full_system_diagnostics

CLUB_NAME = '광주당구모임'
DEFAULT_CLUB_NAME = CLUB_NAME
TOTAL_GAMES = 1000

# 가상 게스트(비회원) 풀
GUEST_CANDIDATES = [
    {'name': '김손님(게스트)', 'handicap': 100},
    {'name': '이방문(게스트)', 'handicap': 150},
    {'name': '동네고수(게스트)', 'handicap': 250},
    {'name': '초보게스트(게스트)', 'handicap': 80},
    {'name': '박당구(게스트)', 'handicap': 120},
    {'name': '최강자(게스트)', 'handicap': 300},
    {'name': '정연습(게스트)', 'handicap': 180},
    {'name': '강도전자(게스트)', 'handicap': 200}
]


def get_club_members(club_name=CLUB_NAME):
    """DB에서 지정된 동호회 소속 회원 목록과 핸디캡 가져오기"""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT name, handicap 
        FROM players 
        WHERE club = ? AND is_playing = 0 AND COALESCE(is_active, 1) = 1
        ORDER BY id ASC
    """, (club_name,))
    members = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return members


def get_simulation_options(club_name=CLUB_NAME):
    """DB에서 파울 하한선 옵션(foul_floor_zero) 및 동호회 마무리 쿠션 설정 조회"""
    conn = get_db_connection()
    cfg_row = conn.execute(
        "SELECT value FROM system_config WHERE key = 'foul_floor_zero'"
    ).fetchone()
    foul_floor_zero = (cfg_row['value'] == 'true') if cfg_row else False

    tu_row = conn.execute(
        "SELECT COALESCE(c3_count, 1) AS c3, COALESCE(free_count, 0) AS free FROM table_users WHERE club_name = ? LIMIT 1",
        (club_name,)
    ).fetchone()
    conn.close()

    if tu_row:
        cushion_required = int(tu_row['c3'] or 0) + int(tu_row['free'] or 0)
    else:
        cushion_required = 1

    return foul_floor_zero, cushion_required


def run_cli_ai_mistake_stress_suite(match_count=30):
    """
    CLI 환경에서 AI가 실전 경기를 진행하며 파울(-1점), 0점 하한선 ON/OFF,
    마무리 쿠션(3C) 진입 후 파울·해제·재진입·승리 판정까지 복합 시나리오를 검증합니다.
    """
    errors = []
    total_fouls = 0
    total_cushion_drops = 0

    for m_no in range(1, match_count + 1):
        foul_floor_zero = (m_no % 2 == 0)
        cushion_req = 0 if (m_no % 3 == 0) else 1
        hc1 = [80, 100, 120, 150, 200][m_no % 5]
        hc2 = [100, 120, 150, 180, 250][(m_no + 2) % 5]

        res = run_headless_match(
            {'name': f'AI_A{m_no}', 'handicap': hc1},
            {'name': f'AI_B{m_no}', 'handicap': hc2},
            foul_floor_zero=foul_floor_zero,
            cushion_required=cushion_req
        )
        total_fouls += res.get('foul_count', 0)
        total_cushion_drops += res.get('cushion_drop_count', 0)

        if res['errors']:
            errors.append(f"#{m_no}: {', '.join(res['errors'])}")

    status = 'PASS' if not errors else 'FAIL'
    detail = (
        f"{match_count}경기 완료 (파울 {total_fouls}회 · 쿠션해제 {total_cushion_drops}회 포함, 논리오류 0건)"
        if not errors
        else f"오류 {len(errors)}건 감지: {' / '.join(errors[:3])}"
    )

    return [{
        "category": "8. AI 실전·현장실수 게임 테스트 (CLI)",
        "item": f"AI 복합 실수(파울·하한선·쿠션해제) 스트레스 검증 ({match_count}경기)",
        "status": status,
        "detail": detail
    }]


def run_headless_match(p1, p2, match_type='official', foul_floor_zero=False, cushion_required=1):
    """
    프론트엔드 점수판 엔진과 동일한 룰(이닝별 타점 누적, 파울 하한선 ON/OFF, 마무리 쿠션 진입/파울해제/미달검증)로
    한 경기를 헤드리스 진행하고 정합성을 검증합니다.
    """
    target1 = max(1, p1['handicap'] // 10)
    target2 = max(1, p2['handicap'] // 10)

    p1_state = {
        'name': p1['name'],
        'target': target1,
        'score': 0,
        'finishing': False,
        'cushion_made': 0,
        'cushion_start': 0,
        'high_run': 0
    }
    p2_state = {
        'name': p2['name'],
        'target': target2,
        'score': 0,
        'finishing': False,
        'cushion_made': 0,
        'cushion_start': 0,
        'high_run': 0
    }

    inns1, inns2 = [], []
    current_inning = 1
    winner = None
    foul_count = 0
    cushion_drop_count = 0

    def generate_shot_points():
        # 실제 점수판과 동일하게 한 샷은 +1/0(공타)/-1(파울)만 생성한다.
        # 45% 공타(턴 종료), 47% 1점, 8% 파울(-1점)
        r = random.random()
        if r < 0.45:
            return 0
        if r < 0.92:
            return 1
        return -1

    def play_turn(p_state, inning_no):
        nonlocal foul_count, cushion_drop_count
        turn_pts = 0
        current_run = 0
        streak = 0

        while streak < 12:
            shot = generate_shot_points()

            if p_state['finishing']:
                if shot > 0:
                    # 마무리 쿠션 성공: 카롬 점수(score) 및 이닝 배열(turn_pts)에는 더하지 않음
                    p_state['cushion_made'] += 1
                    if p_state['cushion_made'] >= cushion_required:
                        return turn_pts, True
                    streak += 1
                    continue
                elif shot < 0:
                    # 마무리 쿠션 구간 파울
                    foul_count += 1
                    if p_state['cushion_made'] > 0:
                        p_state['cushion_made'] -= 1
                    else:
                        p_state['finishing'] = False
                        p_state['cushion_start'] = 0
                        cushion_drop_count += 1
                        next_score = p_state['target'] - 1
                        if foul_floor_zero and next_score < 0:
                            next_score = 0
                        delta = next_score - p_state['score']
                        p_state['score'] = next_score
                        turn_pts += delta
                        current_run = 0
                    return turn_pts, False
                else:
                    return turn_pts, False
            else:
                if shot > 0:
                    actual_gain = min(shot, p_state['target'] - p_state['score'])
                    p_state['score'] += actual_gain
                    turn_pts += actual_gain
                    current_run += actual_gain
                    if current_run > p_state['high_run']:
                        p_state['high_run'] = current_run

                    if p_state['score'] >= p_state['target']:
                        p_state['score'] = p_state['target']
                        if cushion_required > 0:
                            p_state['finishing'] = True
                            p_state['cushion_made'] = 0
                            if p_state['cushion_start'] == 0:
                                p_state['cushion_start'] = inning_no
                            streak += 1
                            continue
                        else:
                            return turn_pts, True
                    streak += 1
                    continue
                elif shot < 0:
                    foul_count += 1
                    delta = -1
                    if foul_floor_zero and (p_state['score'] - 1 < 0):
                        delta = -p_state['score']
                    p_state['score'] += delta
                    turn_pts += delta
                    current_run = 0
                    return turn_pts, False
                else:
                    return turn_pts, False

        return turn_pts, False

    while True:
        # 1. 선공(P1) 턴 진행
        turn_pts1, p1_won = play_turn(p1_state, current_inning)
        inns1.append(turn_pts1)
        if p1_won:
            inns2.append(0)
            winner = p1_state['name']
            break

        # 2. 후공(P2) 턴 진행
        turn_pts2, p2_won = play_turn(p2_state, current_inning)
        inns2.append(turn_pts2)
        if p2_won:
            winner = p2_state['name']
            break

        # 최대 60이닝 강제 종료
        if current_inning >= 60:
            # 쿠션 미완료자는 목표-1점 환산으로 백분율 판정한다.
            eff1 = max(0, target1 - 1) if (cushion_required > 0 and p1_state['score'] >= target1 and p1_state['cushion_made'] < cushion_required) else p1_state['score']
            eff2 = max(0, target2 - 1) if (cushion_required > 0 and p2_state['score'] >= target2 and p2_state['cushion_made'] < cushion_required) else p2_state['score']
            r1 = eff1 / target1
            r2 = eff2 / target2
            if r1 > r2:
                winner = p1_state['name']
            elif r2 > r1:
                winner = p2_state['name']
            else:
                winner = '무승부'
            break

        current_inning += 1

    # 결과 정합성 전수 검증
    errors = []
    if foul_floor_zero and (p1_state['score'] < 0 or p2_state['score'] < 0):
        errors.append(f"0점 하한선 옵션 위반 (P1:{p1_state['score']}, P2:{p2_state['score']})")
    if p1_state['score'] > target1:
        errors.append(f"P1 점수 초과 ({p1_state['score']}/{target1})")
    if p2_state['score'] > target2:
        errors.append(f"P2 점수 초과 ({p2_state['score']}/{target2})")
    if len(inns1) != current_inning or len(inns2) != current_inning:
        errors.append(f"이닝 배열 길이 불일치 (총 {current_inning}이닝 vs P1:{len(inns1)}, P2:{len(inns2)})")
    if sum(inns1) != p1_state['score'] or sum(inns2) != p2_state['score']:
        errors.append(
            f"이닝별 타점 합계와 최종 스코어 불일치 (P1합:{sum(inns1)}/점수:{p1_state['score']}, P2합:{sum(inns2)}/점수:{p2_state['score']})"
        )
    if cushion_required > 0:
        if winner == p1_state['name'] and p1_state['score'] >= target1 and p1_state['cushion_made'] < cushion_required:
            errors.append(f"P1 쿠션 미달 승리 ({p1_state['cushion_made']}/{cushion_required})")
        if winner == p2_state['name'] and p2_state['score'] >= target2 and p2_state['cushion_made'] < cushion_required:
            errors.append(f"P2 쿠션 미달 승리 ({p2_state['cushion_made']}/{cushion_required})")

    return {
        'score1': p1_state['score'],
        'score2': p2_state['score'],
        'innings': current_inning,
        'winner': winner,
        'p1_innings': inns1,
        'p2_innings': inns2,
        'p1_highrun': p1_state['high_run'],
        'p2_highrun': p2_state['high_run'],
        'p1_cushion_start_inning': p1_state['cushion_start'],
        'p2_cushion_start_inning': p2_state['cushion_start'],
        'foul_count': foul_count,
        'cushion_drop_count': cushion_drop_count,
        'errors': errors
    }


def run_legacy_db_simulation(club_name=CLUB_NAME, total_games=TOTAL_GAMES):
    """명시적으로 --db-sim 옵션이 주어진 경우에만 실제 DB에 대량 가상 전적을 적재하고 오류 보고서를 저장합니다."""
    init_db()
    members = get_club_members(club_name)
    if len(members) < 2:
        print(f"오류: [{club_name}]에 등록된 회원이 2명 이상이어야 합니다.")
        return

    foul_floor_zero, cushion_required = get_simulation_options(club_name)
    floor_label = "0점 하한선 방어(0점 미만 불가)" if foul_floor_zero else "하한선 없음(마이너스 허용 - 기본)"

    print(f"[{club_name}] 등록 회원 {len(members)}명을 확인했습니다.")
    print(f"적용 옵션 -> 파울 기준: {floor_label} | 마무리 쿠션: {cushion_required}개")
    print(f"실제 점수판 엔진 규칙으로 총 {total_games}건의 전적 시뮬레이션을 진행합니다...\n")

    start_date = datetime.now() - timedelta(days=60)
    error_report = []

    for i in range(1, total_games + 1):
        is_guest_match = (random.random() < 0.30)
        match_type = 'friendly' if is_guest_match else 'official'

        if is_guest_match:
            p1 = random.choice(members)
            p2 = random.choice(GUEST_CANDIDATES)
        else:
            p1, p2 = random.sample(members, 2)

        match_time = start_date + timedelta(minutes=random.randint(10, 60 * 24 * 60))
        played_at_str = match_time.strftime('%Y-%m-%d %H:%M:%S')
        first_attacker = random.choice([p1['name'], p2['name']])

        # 뱅킹 선공/후공 순서 반영
        if first_attacker == p2['name']:
            p1, p2 = p2, p1

        result = run_headless_match(
            p1, p2,
            match_type=match_type,
            foul_floor_zero=foul_floor_zero,
            cushion_required=cushion_required
        )

        if result['errors']:
            error_report.append({
                'match': i,
                'p1': p1['name'],
                'p2': p2['name'],
                'score1': result['score1'],
                'score2': result['score2'],
                'innings': result['innings'],
                'errors': result['errors']
            })

        save_detailed_match_record({
            'club_name': club_name,
            'p1_name': p1['name'],
            'p2_name': p2['name'],
            'p1_handicap': p1['handicap'],
            'p2_handicap': p2['handicap'],
            'score1': result['score1'],
            'score2': result['score2'],
            'innings': result['innings'],
            'winner': result['winner'],
            'p1_highrun': result['p1_highrun'],
            'p2_highrun': result['p2_highrun'],
            'p1_cushion_start_inning': result['p1_cushion_start_inning'],
            'p2_cushion_start_inning': result['p2_cushion_start_inning'],
            'first_attacker': p1['name'],
            'duration_seconds': result['innings'] * random.randint(60, 100),
            'p1_innings': result['p1_innings'],
            'p2_innings': result['p2_innings'],
            'match_type': match_type,
            'played_at': played_at_str
        })

        if i % 100 == 0 or i == total_games:
            print(f"[{i}/{total_games}] 경기 시뮬레이션 저장 진행 중...")

    print(f"\n🎉 [{club_name}] 시뮬레이션 {total_games}건 완료!")

    if error_report:
        now_tag = datetime.now().strftime('%Y%m%d_%H%M%S')
        report_filename = f"sim_error_report_{now_tag}.txt"
        report_path = os.path.join(os.path.dirname(__file__), report_filename)

        lines = [
            "========================================================================",
            f"[{club_name}] {total_games}건 가상 대전 시뮬레이션 검증 보고서",
            "========================================================================",
            f"• 실행 일시: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
            f"• 파울 하한선 옵션: {floor_label}",
            f"• 총 실행 경기수: {total_games} 경기",
            f"• 정상 완료 경기수: {total_games - len(error_report)} 경기",
            f"• 오류 감지 경기수: {len(error_report)} 경기",
            "------------------------------------------------------------------------"
        ]
        for err in error_report:
            lines.append(
                f"  #{err['match']} [{err['p1']} vs {err['p2']}] ({err['score1']}:{err['score2']}, {err['innings']}이닝) -> {', '.join(err['errors'])}"
            )
        lines.append("========================================================================")

        with open(report_path, 'w', encoding='utf-8') as f:
            f.write('\n'.join(lines))

        print(f"\n🚨 [시뮬레이션 논리 오류 리포트] - 총 {len(error_report)}건 발견 (저장 완료: {report_filename})")
        for err in error_report[:10]:
            print(f" - 매치 #{err['match']} ({err['p1']} vs {err['p2']}): {', '.join(err['errors'])}")
        if len(error_report) > 10:
            print(f"   ...외 {len(error_report) - 10}건 생략 (상세 내역은 {report_filename} 확인)")
    else:
        print("\n✅ 점수, 이닝, 마무리 쿠션, 승패 판정에 어떠한 논리적 오류도 발견되지 않았습니다. 완벽합니다!")


# 하위 호환 별칭 유지
run_simulation = run_legacy_db_simulation


def main():
    parser = argparse.ArgumentParser(description='스마트 4구 통합 AI · 시스템 전수 테스트 CLI')
    parser.add_argument('--scopes', type=str, default='all', help='실행할 영역 쉼표 구분 (기본: all)')
    parser.add_argument('--stress-matches', type=int, default=30, help='AI 복합 실수 스트레스 경기수 (기본: 30)')
    parser.add_argument('--db-sim', type=int, default=0, help='레거시 대량 DB 적재 경기수 (지정 시 해당 모드 실행)')
    parser.add_argument('--club', type=str, default=DEFAULT_CLUB_NAME, help='--db-sim 대상 동호회명')
    args = parser.parse_args()

    if args.db_sim and args.db_sim > 0:
        run_legacy_db_simulation(args.club, args.db_sim)
        return

    from app import app as flask_application
    scopes_list = [s.strip() for s in args.scopes.split(',') if s.strip()]
    ai_cli_results = run_cli_ai_mistake_stress_suite(args.stress_matches)

    summary = run_full_system_diagnostics(
        flask_application,
        save_report_file=True,
        scopes=scopes_list,
        extra_results=ai_cli_results
    )
    print(summary["report_text"])
    if summary.get("failed_checks", 0) > 0:
        sys.exit(1)


if __name__ == '__main__':
    main()