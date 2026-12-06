# routes/club/rankings.py
# -*- coding: utf-8 -*-
"""동호회 월간/연간 랭킹 보드(명예의 전당) API — 원본 routes/club_routes.py §4에서 이동 (로직 변경 없음)."""

from flask import request, jsonify
from database import get_db_connection, is_non_member_or_group_label
from datetime import datetime
import sqlite3

from routes.club import club_bp

try:
    from routes.auth_routes import (
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        get_request_auth_context,
        is_authorized_for_club
    )

def _build_club_player_lookup(conn, club_name):
    """동호회 소속 회원의 고유번호 매핑(현재 이름·구 이름·고유번호 -> 현재 선수 id)을 구성합니다.
    탈퇴자(is_active=0)도 포함한다. 행을 남겨두는 탈퇴 모델에서는 탈퇴자를
    제외하면 리더보드 전적 합계가 total_matches_count와 어긋나기 때문이다
    (정산 member_summary가 탈퇴자를 is_member=False로 유지하는 것과 같은 방향).
    탈퇴자는 is_active=False / is_member=False 로 표시해 프론트에서
    '탈퇴' 뱃지를 붙일 수 있게 한다."""
    members = conn.execute(
        "SELECT id, name, handicap, COALESCE(is_active, 1) AS is_active FROM players WHERE club = ? ORDER BY name ASC",
        (club_name,)
    ).fetchall()

    stats_by_pid = {}
    name_to_pid = {}
    for m in members:
        pid = int(m['id'])
        nm = str(m['name'] or '').strip()
        active = bool(int(m['is_active'] or 0))
        stats_by_pid[pid] = {
            "player_id": pid,
            "name": nm,
            "handicap": int(m['handicap'] or 100),
            "is_member": active,
            "is_active": active,
            "matches": 0,
            "wins": 0,
            "losses": 0,
            "championships": 0,
            "total_score": 0,
            "total_innings": 0,
            "max_highrun": 0,
            "attendance_days": 0
        }
        if nm:
            name_to_pid[nm] = pid

    try:
        nh_rows = conn.execute(
            "SELECT player_id, old_name, new_name FROM player_name_history"
        ).fetchall()
        for nr in nh_rows:
            pid = int(nr['player_id'])
            if pid not in stats_by_pid:
                continue
            for cand in (nr['old_name'], nr['new_name']):
                c_nm = str(cand or '').strip()
                if c_nm and c_nm not in name_to_pid:
                    name_to_pid[c_nm] = pid
    except sqlite3.OperationalError:
        pass

    return stats_by_pid, name_to_pid


# =========================================================================
# 4. 동호회 월간/연간 랭킹 보드(명예의 전당) & TV 모니터링 보조 보드 API
# =========================================================================

@club_bp.route('/api/clubs/rankings/<club_name>', methods=['GET'])
def get_club_rankings(club_name):
    """
    동호회 월간/연간/전체 랭킹 보드(명예의 전당) 고유 회원번호(player_id) 기준 통합 집계 API
    - 과거 경기 당시 이름이 달라도 고유번호가 같으면 한 회원의 전적·출석으로 합산됩니다.
    - 3·4인 개인전 자식 행(match_id IS NULL)은 total_matches_count 중복 집계에서 제외합니다.
    """
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회의 랭킹 정보에는 접근할 수 없습니다."}), 403

    now_dt = datetime.now()
    period = (request.args.get('period') or 'month').strip().lower()
    if period not in ('month', 'year', 'all'):
        period = 'month'

    default_target = now_dt.strftime('%Y-%m') if period == 'month' else now_dt.strftime('%Y')
    target = (request.args.get('target') or default_target).strip()
    match_scope = (request.args.get('match_scope') or 'official').strip().lower()
    if match_scope not in ('official', 'tournament', 'combined', 'all'):
        match_scope = 'official'

    conn = get_db_connection()
    stats_by_pid, name_to_pid = _build_club_player_lookup(conn, club_name)

    def _resolve_member_pid(raw_pid, raw_name):
        if raw_pid is not None:
            try:
                ipid = int(raw_pid)
                if ipid in stats_by_pid:
                    return ipid
            except (ValueError, TypeError):
                pass
        clean_n = str(raw_name or '').strip()
        if not clean_n or is_non_member_or_group_label(clean_n):
            return None
        return name_to_pid.get(clean_n)

    query = '''
        SELECT match_id, p1_id, p2_id, winner_id,
               p1_name, p2_name, p1_handicap, p2_handicap, score1, score2,
               innings, winner, p1_highrun, p2_highrun,
               COALESCE(match_type, 'official') AS match_type,
               COALESCE(tournament_round, '') AS tournament_round,
               played_at
        FROM match_detailed_history
        WHERE (club_name = ? OR (club_name = '전체 통합 대회' AND COALESCE(match_type, 'official') = 'tournament'))
    '''
    params = [club_name]

    if period == 'month' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:7]}%")
    elif period == 'year' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:4]}%")

    if match_scope == 'official':
        query += " AND COALESCE(match_type, 'official') = 'official'"
    elif match_scope == 'tournament':
        query += " AND COALESCE(match_type, 'official') = 'tournament'"
    elif match_scope == 'combined':
        query += " AND COALESCE(match_type, 'official') != 'friendly'"

    rows = conn.execute(query, params).fetchall()
    unique_matches_count = 0

    for r in rows:
        p1_n = str(r['p1_name'] or '').strip()
        p2_n = str(r['p2_name'] or '').strip()
        s1 = int(r['score1'] or 0)
        s2 = int(r['score2'] or 0)
        inn = max(1, int(r['innings'] or 1))
        hr1 = int(r['p1_highrun'] or 0)
        hr2 = int(r['p2_highrun'] or 0)
        winner = str(r['winner'] or '').strip()
        m_type = str(r['match_type'] or 'official').strip()
        t_round = str(r['tournament_round'] or '').strip()
        is_final_win = (m_type == 'tournament' and '결승' in t_round and '준결승' not in t_round)

        is_multi_child = (r['match_id'] is None and '인 개인전' in p2_n)
        is_multi_parent = ('외 ' in p2_n and '명' in p2_n)

        if not is_multi_child:
            unique_matches_count += 1

        pid1 = _resolve_member_pid(r['p1_id'], p1_n)
        pid2 = None if (is_multi_child or is_multi_parent) else _resolve_member_pid(r['p2_id'], p2_n)

        raw_wid = r['winner_id']
        w_pid = None
        if raw_wid is not None:
            try:
                w_pid = int(raw_wid)
            except (ValueError, TypeError):
                w_pid = None
        if w_pid is None and winner and winner != '무승부':
            if winner == p1_n:
                w_pid = pid1
            elif winner == p2_n:
                w_pid = pid2
            else:
                w_pid = name_to_pid.get(winner)

        if pid1 is not None and pid1 in stats_by_pid:
            st1 = stats_by_pid[pid1]
            st1['matches'] += 1
            st1['total_score'] += s1
            st1['total_innings'] += inn
            st1['max_highrun'] = max(st1['max_highrun'], hr1)
            is_w1 = (w_pid == pid1) if w_pid is not None else (winner == p1_n)
            if is_w1:
                st1['wins'] += 1
                if is_final_win:
                    st1['championships'] += 1
            elif winner and winner != '무승부':
                st1['losses'] += 1

        if pid2 is not None and pid2 in stats_by_pid and pid2 != pid1:
            st2 = stats_by_pid[pid2]
            st2['matches'] += 1
            st2['total_score'] += s2
            st2['total_innings'] += inn
            st2['max_highrun'] = max(st2['max_highrun'], hr2)
            is_w2 = (w_pid == pid2) if w_pid is not None else (winner == p2_n)
            if is_w2:
                st2['wins'] += 1
                if is_final_win:
                    st2['championships'] += 1
            elif winner and winner != '무승부':
                st2['losses'] += 1

    att_query = '''
        SELECT player_id, player_name, COUNT(*) AS cnt
        FROM club_attendance
        WHERE club_name = ? AND COALESCE(attendance_status, 'attended') = 'attended'
    '''
    att_params = [club_name]
    if period == 'month' and target:
        att_query += " AND attendance_date LIKE ?"
        att_params.append(f"{target[:7]}%")
    elif period == 'year' and target:
        att_query += " AND attendance_date LIKE ?"
        att_params.append(f"{target[:4]}%")
    att_query += " GROUP BY player_id, player_name"

    for ar in conn.execute(att_query, att_params).fetchall():
        apid = _resolve_member_pid(ar['player_id'], ar['player_name'])
        if apid is not None and apid in stats_by_pid:
            stats_by_pid[apid]['attendance_days'] += int(ar['cnt'] or 0)

    conn.close()

    leaderboard = []
    for st in stats_by_pid.values():
        m_cnt = st['matches']
        w_cnt = st['wins']
        t_inns = st['total_innings']
        win_rate = round((w_cnt / m_cnt) * 100, 1) if m_cnt > 0 else 0.0
        avg_val = round(st['total_score'] / t_inns, 3) if t_inns > 0 else 0.0
        st['win_rate'] = win_rate
        st['average'] = avg_val
        st['average_str'] = f"{avg_val:.3f}"
        leaderboard.append(st)

    active_players = [x for x in leaderboard if x['matches'] > 0]
    min_qual = 1 if match_scope == 'tournament' else 3
    qualified_winrate = [x for x in active_players if x['matches'] >= min_qual] or active_players

    top_winrate = sorted(
        qualified_winrate,
        key=lambda x: (-x['win_rate'], -x['wins'], -x['average'])
    )[:3]

    top_wins = sorted(
        active_players,
        key=lambda x: (-x['championships'] if match_scope == 'tournament' else 0, -x['wins'], -x['win_rate'], -x['average'])
    )[:3]

    top_average = sorted(
        active_players,
        key=lambda x: (-x['average'], -x['wins'], -x['max_highrun'])
    )[:3]

    top_highrun = sorted(
        [x for x in active_players if x['max_highrun'] > 0],
        key=lambda x: (-x['max_highrun'], -x['average'], -x['wins'])
    )[:3]

    top_attendance = sorted(
        [x for x in leaderboard if x['attendance_days'] > 0],
        key=lambda x: (-x['attendance_days'], -x['matches'], x['name'])
    )[:3]

    leaderboard.sort(key=lambda x: (-x['wins'], -x['win_rate'], -x['average'], -x['attendance_days'], x['name']))

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "period": period,
        "target": target,
        "match_scope": match_scope,
        "total_matches_count": unique_matches_count,
        "titles": {
            "win_rate": top_winrate,
            "most_wins": top_wins,
            "best_average": top_average,
            "best_highrun": top_highrun,
            "most_attendance": top_attendance
        },
        "leaderboard": leaderboard
    })
