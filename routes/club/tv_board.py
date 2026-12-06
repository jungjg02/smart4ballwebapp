# routes/club/tv_board.py
# -*- coding: utf-8 -*-
"""TV 모니터링 보조 보드 API — 원본 routes/club_routes.py §4에서 이동 (로직 변경 없음)."""

from flask import jsonify
from database import get_db_connection
from datetime import datetime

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

@club_bp.route('/api/clubs/tv_board/<club_name>', methods=['GET'])
def get_club_tv_board(club_name):
    """대형 TV 모니터링 화면용 실시간 보조 보드 API (고유번호 기준 대기열 필터링 + 과거 당시 이름 유지)"""
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회의 모니터링 보드에는 접근할 수 없습니다."}), 403

    today_str = datetime.now().strftime('%Y-%m-%d')
    conn = get_db_connection()

    live_rows = conn.execute(
        """SELECT p1_id, p2_id, p3_id, p4_id, p1_name, p2_name, p3_name, p4_name
           FROM club_live_tables WHERE club_name = ? AND status = 'playing'""",
        (club_name,)
    ).fetchall()
    playing_ids = set()
    playing_names = set()
    for lr in live_rows:
        for id_col in ('p1_id', 'p2_id', 'p3_id', 'p4_id'):
            if lr[id_col] is not None:
                playing_ids.add(int(lr[id_col]))
        for name_col in ('p1_name', 'p2_name', 'p3_name', 'p4_name'):
            val = (lr[name_col] or '').strip()
            if val:
                playing_names.add(val)

    att_rows = conn.execute('''
        SELECT a.player_id, a.player_name, COALESCE(a.plus_count, 0) AS plus_count,
               COALESCE(p.id, a.player_id) AS resolved_pid,
               COALESCE(p.name, a.player_name) AS current_name,
               COALESCE(p.handicap, 100) AS handicap
        FROM club_attendance a
        LEFT JOIN players p
          ON (a.player_id IS NOT NULL AND p.id = a.player_id)
          OR (a.player_id IS NULL AND p.name = a.player_name AND p.club = a.club_name)
        WHERE a.club_name = ? AND a.attendance_date = ?
          AND COALESCE(a.attendance_status, 'attended') = 'attended'
        ORDER BY a.id ASC
    ''', (club_name, today_str)).fetchall()

    waiting_players = []
    for ar in att_rows:
        pname = (ar['player_name'] or '').strip()
        rpid = int(ar['resolved_pid']) if ar['resolved_pid'] is not None else None
        if not pname:
            continue
        if (rpid is not None and rpid in playing_ids) or (pname in playing_names):
            continue
        waiting_players.append({
            "player_id": rpid,
            "name": pname,
            "current_name": (ar['current_name'] or pname).strip(),
            "handicap": int(ar['handicap'] or 100),
            "plus_count": int(ar['plus_count'] or 0)
        })

    recent_rows = conn.execute('''
        SELECT c.id, c.p1_name, c.p2_name, c.score1, c.score2, c.innings, c.winner, c.played_at,
               COALESCE(m.p1_highrun, 0) AS p1_highrun,
               COALESCE(m.p2_highrun, 0) AS p2_highrun,
               COALESCE(m.match_type, c.match_type, 'official') AS match_type,
               COALESCE(m.tournament_round, c.tournament_round, '') AS tournament_round
        FROM club_match_history c
        LEFT JOIN match_detailed_history m ON c.id = m.match_id
        WHERE c.club_name = ?
        ORDER BY c.played_at DESC, c.id DESC
        LIMIT 6
    ''', (club_name,)).fetchall()

    recent_matches = []
    for rr in recent_rows:
        inn = max(1, int(rr['innings'] or 1))
        s1 = int(rr['score1'] or 0)
        s2 = int(rr['score2'] or 0)
        played_str = str(rr['played_at'] or '')
        recent_matches.append({
            "id": rr['id'],
            "p1_name": rr['p1_name'],
            "p2_name": rr['p2_name'],
            "score1": s1,
            "score2": s2,
            "innings": inn,
            "winner": rr['winner'] or '무승부',
            "p1_avg": f"{s1 / inn:.3f}",
            "p2_avg": f"{s2 / inn:.3f}",
            "p1_hr": int(rr['p1_highrun'] or 0),
            "p2_hr": int(rr['p2_highrun'] or 0),
            "match_type": rr['match_type'],
            "tournament_round": rr['tournament_round'],
            "time_label": played_str[11:16] if len(played_str) >= 16 else played_str[:10]
        })

    conn.close()

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "date": today_str,
        "waiting_players": waiting_players,
        "recent_matches": recent_matches
    })
