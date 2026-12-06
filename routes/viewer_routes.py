# routes/viewer_routes.py
# -*- coding: utf-8 -*-

import json
import re
from flask import Blueprint, render_template, jsonify, request
from database import get_db_connection

viewer_bp = Blueprint('viewer_bp', __name__)

BUILTIN_RULE_LABELS = {
    '2p_4ball_1cushion': '개인전 2인 4구',
    '2p_4ball_100': '개인전 2인 4구 100알치기',
    '3p_4ball_1cushion': '개인전 3인 4구',
    '4p_3ball_1cushion': '개인전 4인 4구',
    'team_2v2_special': '팀전 2대2 특수전'
}


def _resolve_game_rule_info(conn, game_rule):
    """
    기본 경기방식 및 system_config에 저장된 사용자 정의 경기방식(custom_game_rules)의
    한글 명칭과 무제한 핸디 여부를 조회
    """
    rule_id = (game_rule or '2p_4ball_1cushion').strip()
    if rule_id in BUILTIN_RULE_LABELS:
        return BUILTIN_RULE_LABELS[rule_id], False

    try:
        row = conn.execute(
            "SELECT value FROM system_config WHERE key = 'custom_game_rules'"
        ).fetchone()
        if row and row['value']:
            rules_list = json.loads(row['value'])
            if isinstance(rules_list, list):
                for item in rules_list:
                    if isinstance(item, dict) and item.get('id') == rule_id:
                        name = str(item.get('name') or '사용자정의 경기').strip()
                        p_cnt = int(item.get('player_count') or 2)
                        g_type = '3구' if item.get('game_type') == '3ball' else '4구'
                        is_unlim = (item.get('handicap_mode') == 'unlimited')
                        return f"{name} ({p_cnt}인 · {g_type})", is_unlim
    except Exception:
        pass

    return rule_id, False


# NOTE (공개 범위 구분 — 2026-12-06 보안 수정):
#   이 파일의 두 엔드포인트(/viewer/<match_id>, /api/viewer/<match_id>/live)는
#   의도적으로 공개입니다. QR 코드를 찍은 손님·관중이 로그인 없이 TV/모바일로
#   진행 중인 경기 점수만 볼 수 있게 하기 위함이며, 노출되는 데이터는
#   현재 진행 중인 경기의 점수·이닝·선수 이름으로 한정됩니다.
#   반면 과거 전적·상세 스코어카드(/api/clubs/history/...)는 로그인 필수입니다
#   (routes/match/history.py — table_or_club_or_admin_required).
#   공개 뷰어에 과거 전적·회비·개인정보를 추가하지 마세요.
@viewer_bp.route('/viewer/<int:match_id>')
def mobile_viewer(match_id):
    """
    모바일 카메라로 QR 코드를 스캔했을 때 접속되는 전용 뷰어 웹페이지
    """
    return render_template('viewer.html', match_id=match_id)


@viewer_bp.route('/api/viewer/<int:match_id>/live')
def get_live_match(match_id):
    """
    모바일 뷰어 화면에서 1~2초 주기로 호출하여 현재 점수와 이닝 상태를 가져오는 실시간 API
- match_id >= 100: 토너먼트 대진표 매치 ((rIdx + 1) * 100 + (mIdx + 1)) 우선 조회
- match_id < 100: 동호회 실시간 당구대 테이블 번호(table_no) 기준 조회
    """
    club_filter = (request.args.get('club') or '').strip()
    conn = get_db_connection()
    try:
        # 1. 토너먼트 대회 경기(match_id >= 100)인 경우 tournament_state 우선 조회 (club_live_tables.id와 충돌 방지)
        if match_id >= 100:
            t_row = conn.execute('SELECT data FROM tournament_state WHERE id = 1').fetchone()
            if t_row:
                try:
                    t_data = json.loads(t_row['data'])
                    r_idx = (match_id // 100) - 1
                    m_idx = (match_id % 100) - 1
                    matches = t_data.get("matches", [])
                    if 0 <= r_idx < len(matches) and 0 <= m_idx < len(matches[r_idx]):
                        match = matches[r_idx][m_idx]

                        def parse_h(p_str):
                            m = re.search(r'\((\d+)\)$', str(p_str))
                            return max(1, int(m.group(1)) // 10) if m else 10

                        p1_name = match.get('p1', '선수 1')
                        p2_name = match.get('p2', '선수 2')
                        p1_target = parse_h(p1_name)
                        p2_target = parse_h(p2_name)
                        s1 = int(match.get('score1', 0) or 0)
                        s2 = int(match.get('score2', 0) or 0)

                        p1_obj = {
                            "turn_no": 1,
                            "name": p1_name,
                            "target": p1_target,
                            "current_score": s1,
                            "remaining": max(0, p1_target - s1),
                            "is_unlimited": False
                        }
                        p2_obj = {
                            "turn_no": 2,
                            "name": p2_name,
                            "target": p2_target,
                            "current_score": s2,
                            "remaining": max(0, p2_target - s2),
                            "is_unlimited": False
                        }

                        return jsonify({
                            "success": True,
                            "type": "tournament",
                            "game_rule": "2p_4ball_1cushion",
                            "game_rule_label": BUILTIN_RULE_LABELS["2p_4ball_1cushion"],
                            "is_unlimited": False,
                            "match_id": match_id,
                            "status": "finished" if match.get('completed') else "playing",
                            "current_inning": match.get('innings', 1),
                            "current_turn": 1,
                            "player1": p1_obj,
                            "player2": p2_obj,
                            "players": [p1_obj, p2_obj]
                        })
                except Exception:
                    pass

        # 2. 동호회 실시간 경기 테이블(club_live_tables) 조회 (테이블 번호 및 선택적 동호회 기준)
        if club_filter:
            row = conn.execute('''
                SELECT * FROM club_live_tables 
                WHERE club_name = ? AND table_no = ? AND status = 'playing'
                ORDER BY id DESC LIMIT 1
            ''', (club_filter, match_id)).fetchone()
            if not row:
                row = conn.execute('''
                    SELECT * FROM club_live_tables 
                    WHERE club_name = ? AND table_no = ?
                    ORDER BY id DESC LIMIT 1
                ''', (club_filter, match_id)).fetchone()
        else:
            row = conn.execute('''
                SELECT * FROM club_live_tables 
                WHERE table_no = ? AND status = 'playing'
                ORDER BY id DESC LIMIT 1
            ''', (match_id,)).fetchone()
            if not row:
                row = conn.execute('''
                    SELECT * FROM club_live_tables 
                    WHERE table_no = ?
                    ORDER BY id DESC LIMIT 1
                ''', (match_id,)).fetchone()

        if row:
            d = dict(row)
            game_rule = (d.get('game_rule') or '2p_4ball_1cushion').strip()
            rule_label, is_unlimited = _resolve_game_rule_info(conn, game_rule)

            p1_name = d.get('p1_name', '선수 1')
            p2_name = d.get('p2_name', '선수 2')
            p3_name = (d.get('p3_name') or '').strip()
            p4_name = (d.get('p4_name') or '').strip()

            p1_target = int(d.get('p1_target') or 0)
            p1_score = int(d.get('p1_score') or 0)
            p2_target = int(d.get('p2_target') or 0)
            p2_score = int(d.get('p2_score') or 0)
            p3_target = int(d.get('p3_target') or 0)
            p3_score = int(d.get('p3_score') or 0)
            p4_target = int(d.get('p4_target') or 0)
            p4_score = int(d.get('p4_score') or 0)

            if p1_target >= 999999:
                is_unlimited = True

            turn_val = int(d.get('turn') or 1)

            # 2대2 팀전(team_2v2_special)인 경우에만 A팀/B팀 합산 스코어 및 팀 차례 반영
            if game_rule == 'team_2v2_special' and p3_name and p4_name:
                team_a_name = f"A팀({p1_name}/{p3_name})"
                team_b_name = f"B팀({p2_name}/{p4_name})"
                team_a_target = p1_target + p3_target
                team_a_score = p1_score + p3_score
                team_b_target = p2_target + p4_target
                team_b_score = p2_score + p4_score
                turn_val = 1 if turn_val in (1, 3) else 2

                p1_obj = {
                    "turn_no": 1,
                    "name": team_a_name,
                    "target": team_a_target,
                    "current_score": team_a_score,
                    "remaining": 0 if is_unlimited else max(0, team_a_target - team_a_score),
                    "is_unlimited": is_unlimited
                }
                p2_obj = {
                    "turn_no": 2,
                    "name": team_b_name,
                    "target": team_b_target,
                    "current_score": team_b_score,
                    "remaining": 0 if is_unlimited else max(0, team_b_target - team_b_score),
                    "is_unlimited": is_unlimited
                }
                players_list = [p1_obj, p2_obj]
            else:
                # 2인·3인·4인 개인전: 등록된 모든 참가자 개별 목록 구성
                raw_players = [
                    (1, p1_name, p1_target, p1_score),
                    (2, p2_name, p2_target, p2_score),
                ]
                if p3_name:
                    raw_players.append((3, p3_name, p3_target, p3_score))
                if p4_name:
                    raw_players.append((4, p4_name, p4_target, p4_score))

                players_list = [
                    {
                        "turn_no": t_no,
                        "name": name,
                        "target": target,
                        "current_score": score,
                        "remaining": 0 if is_unlimited else max(0, target - score),
                        "is_unlimited": is_unlimited
                    }
                    for (t_no, name, target, score) in raw_players
                ]
                p1_obj = players_list[0]
                p2_obj = players_list[1]

            return jsonify({
                "success": True,
                "type": "club",
                "game_rule": game_rule,
                "game_rule_label": rule_label,
                "is_unlimited": is_unlimited,
                "match_id": match_id,
                "club_name": d.get('club_name', ''),
                "table_no": d.get('table_no', 1),
                "status": d.get('status', 'playing'),
                "current_inning": d.get('inning', 1),
                "current_turn": turn_val,
                "player1": p1_obj,
                "player2": p2_obj,
                "players": players_list
            })

        return jsonify({"success": False, "message": "진행 중인 경기 정보를 찾을 수 없습니다."}), 404
    finally:
        conn.close()