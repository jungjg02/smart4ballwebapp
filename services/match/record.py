# services/match/record.py
# -*- coding: utf-8 -*-
# (services/match_service.py에서 분할 · 로직 변경 없음)

import json
import re
from datetime import datetime
from database import get_db_connection, resolve_player_id
from .utils import KST, _ensure_match_history_columns, _normalize_inning_array


# 팀전 라벨('A팀(이름1, 이름2)' / 'B팀(이름3, 이름4)') — 프론트엔드
# determineMatchResult가 팀전 승자·선공을 팀 라벨로 보내기 때문에
# 단일 선수 고유번호로 바로 해석되지 않는다.
_TEAM_LABEL_RE = re.compile(r'^[AB]팀\((.+)\)$')


def _resolve_team_label_member_id(cursor, team_label, club_name, allow_history_lookup):
    """팀전 라벨에서 승리 팀의 첫 번째 팀원을 대표 선수로 해석합니다.

    팀 승리는 단일 선수의 승리가 아니므로 winner_id/first_attacker_id에
    단일 선수 고유번호를 넣을 수 없고, NULL로 남으면 전적·랭킹 집계에서
    해당 경기의 승자가 사라집니다. 팀 라벨에 적힌 첫 번째 팀원을
    대표값으로 기록합니다 (개인 전적에는 팀 경기로 별도 표시됨).
    """
    m = _TEAM_LABEL_RE.match(str(team_label or '').strip())
    if not m:
        return None
    first_name = m.group(1).split(',')[0].strip()
    if not first_name:
        return None
    return resolve_player_id(
        cursor, first_name, club_name=club_name,
        allow_history_lookup=allow_history_lookup
    )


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

    # [토너먼트 자동 저장] 멱등성: 같은 동호회·같은 날·같은 라운드·같은 선수 조합·같은 점수의
    # 토너먼트 기록이 이미 있으면 새로 저장하지 않고 기존 행 id를 반환합니다.
    # - 대진 마감(/api/update) 반복 호출, 같은 대진 재마감, 내장 진단의 토너먼트 체크 반복,
    #   자동 저장 후 수동 저장(/api/clubs/match/save) 등 모든 경로의 중복 저장을 한 곳에서 차단합니다.
    # - official/friendly 경기는 동일 점수 재대결이 가능하므로 멱등성 대상에서 제외합니다.
    # - 날짜(played_at 일자)를 키에 포함하므로 다른 날짜의 동명 대회·동일 대결은 정상 저장됩니다.
    if match_type == 'tournament':
        play_date = (played_at or '')[:10]
        existing = cursor.execute('''
            SELECT id FROM club_match_history
            WHERE club_name = ?
              AND COALESCE(match_type, 'official') = 'tournament'
              AND COALESCE(tournament_round, '') = ?
              AND substr(played_at, 1, 10) = ?
              AND (
                (p1_name = ? AND p2_name = ? AND score1 = ? AND score2 = ?)
                OR (p1_name = ? AND p2_name = ? AND score1 = ? AND score2 = ?)
              )
            LIMIT 1
        ''', (club_name, tournament_round, play_date,
              p1_name, p2_name, score1, score2,
              p2_name, p1_name, score2, score1)).fetchone()
        if existing:
            conn.close()
            return int(existing['id'])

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

    # 팀전(team_2v2_special): 승자가 'A팀(이름1, 이름2)' 같은 팀 라벨이라
    # 단일 선수로 해석되지 않아 winner_id가 NULL이 된다. 승리 팀의 첫 번째
    # 팀원을 대표 winner_id로 기록한다 (무승부는 NULL 유지).
    if winner_id is None and game_rule == 'team_2v2_special' and winner not in (None, '', '무승부'):
        winner_id = _resolve_team_label_member_id(cursor, winner, club_name, allow_hist)

    if first_attacker == p1_name:
        first_attacker_id = p1_id
    elif not is_multi_individual and first_attacker == p2_name:
        first_attacker_id = p2_id
    else:
        first_attacker_id = resolve_player_id(cursor, first_attacker, club_name=club_name, explicit_id=data.get('first_attacker_id'), allow_history_lookup=allow_hist)

    # 선공도 팀 라벨이면 같은 방식으로 대표 선수를 기록한다.
    if first_attacker_id is None and game_rule == 'team_2v2_special' and first_attacker:
        first_attacker_id = _resolve_team_label_member_id(cursor, first_attacker, club_name, allow_hist)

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
