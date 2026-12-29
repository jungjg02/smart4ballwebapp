# routes/match/history.py
# -*- coding: utf-8 -*-
# 경기 결과 저장 및 전적 히스토리 조회 API
# (원 routes/match_routes.py 섹션 2 전반에서 이동, 로직 변경 없음)

import json
import sqlite3
from flask import request, jsonify
from database import get_db_connection
from services.match_service import save_detailed_match_record

from . import match_bp
from .common import _normalize_club_name, _validate_actor_scope

try:
    from routes.auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )


@match_bp.route('/api/clubs/matches', methods=['POST'])
@match_bp.route('/api/clubs/match/save', methods=['POST'])
@table_or_club_or_admin_required
def save_club_match():
    """
    당구대 경기 결과 저장 API (당시 이름 보존 + 선수 고유번호 동시 기록 · 소속 교차검증 필수)
    """
    req = request.get_json(force=True)
    club_name = _normalize_club_name(req.get('club_name'))
    p1_name = req.get('p1_name', '').strip()
    p2_name = req.get('p2_name', '').strip()
    score1 = req.get('score1', 0)
    score2 = req.get('score2', 0)
    innings = req.get('innings', 1)
    winner = req.get('winner', '').strip()
    p1_handicap = req.get('p1_handicap', 100)
    p2_handicap = req.get('p2_handicap', 100)
    played_at = req.get('played_at')
    match_type = req.get('match_type', 'official')
    tournament_round = req.get('tournament_round', '')

    if not club_name or not p1_name or not p2_name:
        return jsonify({"status": "error", "message": "필수 파라미터 누락"}), 400

    scope_err = _validate_actor_scope(req, club_name)
    if scope_err:
        return scope_err

    match_id = save_detailed_match_record({
        'club_name': club_name,
        'p1_id': req.get('p1_id'),
        'p2_id': req.get('p2_id'),
        'winner_id': req.get('winner_id'),
        'first_attacker_id': req.get('first_attacker_id'),
        'p1_name': p1_name,
        'p2_name': p2_name,
        'score1': score1,
        'score2': score2,
        'innings': innings,
        'winner': winner,
        'p1_handicap': p1_handicap,
        'p2_handicap': p2_handicap,
        'first_attacker': req.get('first_attacker', p1_name),
        'duration_seconds': req.get('duration_seconds', 0),
        'p1_innings': req.get('p1_innings', []),
        'p2_innings': req.get('p2_innings', []),
        'p1_highrun': req.get('p1_highrun'),
        'p2_highrun': req.get('p2_highrun'),
        'p1_cushion_start_inning': req.get('p1_cushion_start_inning', 0),
        'p2_cushion_start_inning': req.get('p2_cushion_start_inning', 0),
        'match_type': match_type,
        'tournament_round': tournament_round,
        'game_rule': req.get('game_rule', ''),
        'participants': req.get('participants', []),
        'played_at': played_at,
        'match_title': req.get('match_title', ''),
        'match_host': req.get('match_host', ''),
        'match_place': req.get('match_place', '')
    })

    return jsonify({"status": "ok", "match_id": match_id})


@match_bp.route('/api/clubs/history/<club_name>', methods=['GET'])
def get_club_history(club_name):
    """
    동호회 전적 히스토리 목록 조회 API
    - 과거 경기 당시 이름(p1_name, p2_name, winner)은 그대로 반환하면서,
      고유번호(p1_id, p2_id, winner_id)와 현재 이름(p1_current_name 등)을 함께 내려주어
      개명 후 새 이름·옛날 이름 어느 쪽으로 검색·클릭해도 한 사람으로 연동됩니다.
    """
    clean_club = _normalize_club_name(club_name)
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(clean_club):
        return jsonify({"status": "error", "message": "타 동호회의 전적 히스토리에는 접근할 수 없습니다."}), 403

    conn = get_db_connection()

    player_name_by_id = {
        int(pr['id']): pr['name']
        for pr in conn.execute("SELECT id, name FROM players").fetchall()
    }

    rows = conn.execute('''
        SELECT
            c.id, c.club_name, c.p1_name, c.p2_name, c.score1, c.score2,
            c.innings, c.winner, c.played_at,
            COALESCE(m.p1_id, c.p1_id) AS p1_id,
            COALESCE(m.p2_id, c.p2_id) AS p2_id,
            COALESCE(m.winner_id, c.winner_id) AS winner_id,
            COALESCE(m.p1_highrun, 0) AS p1_highrun,
            COALESCE(m.p2_highrun, 0) AS p2_highrun,
            COALESCE(m.p1_handicap, 100) AS p1_handicap,
            COALESCE(m.p2_handicap, 100) AS p2_handicap,
            COALESCE(m.first_attacker, '') AS first_attacker,
            COALESCE(m.p1_cushion_start_inning, 0) AS p1_cushion_start_inning,
            COALESCE(m.p2_cushion_start_inning, 0) AS p2_cushion_start_inning,
            COALESCE(m.match_type, c.match_type, 'official') AS match_type,
            COALESCE(m.tournament_round, c.tournament_round, '') AS tournament_round
        FROM club_match_history c
        LEFT JOIN match_detailed_history m ON c.id = m.match_id
        WHERE c.club_name = ?
        ORDER BY c.played_at DESC, c.id DESC
    ''', (clean_club,)).fetchall()

    child_rows = conn.execute('''
        SELECT parent_match_id, p1_id, p1_name
        FROM match_detailed_history
        WHERE club_name = ? AND parent_match_id IS NOT NULL AND match_id IS NULL
    ''', (clean_club,)).fetchall()
    conn.close()

    multi_extra_map = {}
    for cr in child_rows:
        pmid = cr['parent_match_id']
        info = multi_extra_map.setdefault(pmid, {"ids": [], "names": []})
        cid = cr['p1_id']
        cname = cr['p1_name'] or ''
        if cid is not None:
            info["ids"].append(int(cid))
            cur_nm = player_name_by_id.get(int(cid))
            if cur_nm and cur_nm not in info["names"]:
                info["names"].append(cur_nm)
        if cname and cname not in info["names"]:
            info["names"].append(cname)

    result = []
    for r in rows:
        d = dict(r)
        p1_id = int(d['p1_id']) if d.get('p1_id') is not None else None
        p2_id = int(d['p2_id']) if d.get('p2_id') is not None else None
        w_id = int(d['winner_id']) if d.get('winner_id') is not None else None
        d['p1_id'] = p1_id
        d['p2_id'] = p2_id
        d['winner_id'] = w_id
        d['p1_current_name'] = player_name_by_id.get(p1_id, '') if p1_id else ''
        d['p2_current_name'] = player_name_by_id.get(p2_id, '') if p2_id else ''
        d['winner_current_name'] = player_name_by_id.get(w_id, '') if w_id else ''

        extra = multi_extra_map.get(d['id'])
        if extra:
            d['extra_participant_ids'] = extra['ids']
            d['extra_participant_names'] = extra['names']
        result.append(d)

    return jsonify(result)


@match_bp.route('/api/clubs/history/match/<int:history_id>', methods=['GET'])
def get_match_scorecard_detail(history_id):
    """특정 단일 경기의 상세 이닝 및 지표 데이터 조회 API (다인전 확정 순위·고유번호 포함)"""
    conn = get_db_connection()
    row = conn.execute('''
        SELECT
            c.*,
            COALESCE(m.p1_id, c.p1_id) AS resolved_p1_id,
            COALESCE(m.p2_id, c.p2_id) AS resolved_p2_id,
            COALESCE(m.winner_id, c.winner_id) AS resolved_winner_id,
            COALESCE(m.p1_handicap, 100) AS p1_handicap,
            COALESCE(m.p2_handicap, 100) AS p2_handicap,
            COALESCE(m.p1_innings_json, '[]') AS p1_innings_json,
            COALESCE(m.p2_innings_json, '[]') AS p2_innings_json,
            COALESCE(m.p1_highrun, 0) AS p1_highrun,
            COALESCE(m.p2_highrun, 0) AS p2_highrun,
            COALESCE(m.first_attacker, '') AS first_attacker,
            COALESCE(m.duration_seconds, 0) AS duration_seconds,
            COALESCE(m.p1_cushion_start_inning, 0) AS p1_cushion_start_inning,
            COALESCE(m.p2_cushion_start_inning, 0) AS p2_cushion_start_inning,
            COALESCE(m.match_type, c.match_type, 'official') AS match_type,
            COALESCE(m.tournament_round, c.tournament_round, '') AS tournament_round
        FROM club_match_history c
        LEFT JOIN match_detailed_history m ON c.id = m.match_id
        WHERE c.id = ?
    ''', (history_id,)).fetchone()

    if not row:
        conn.close()
        return jsonify({"status": "error", "message": "경기 기록을 찾을 수 없습니다."}), 404

    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(row['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "타 동호회의 경기 상세 기록에는 접근할 수 없습니다."}), 403

    row_dict = dict(row)
    # c.* 사용 중이므로, 향후 민감 컬럼이 추가돼도 공개 응답에 새지 않도록
    # 알려진 민감 키는 항상 제거한다. 현재 스키마의 기록 필드는 전부 경기
    # 결과라 스코어카드 표시 동작에는 영향이 없다.
    for sensitive in ('password', 'session_token', 'phone', 'phone_number',
                      'mobile', 'email', 'address', 'birth_date',
                      'date_of_birth', 'default_fee', 'fee_exempt'):
        row_dict.pop(sensitive, None)
    row_dict['p1_id'] = row_dict.pop('resolved_p1_id', row_dict.get('p1_id'))
    row_dict['p2_id'] = row_dict.pop('resolved_p2_id', row_dict.get('p2_id'))
    row_dict['winner_id'] = row_dict.pop('resolved_winner_id', row_dict.get('winner_id'))

    child_rows = []
    try:
        child_rows = conn.execute('''
            SELECT id, p1_id, p1_name, p1_handicap, score1, innings, p1_highrun, p1_cushion_start_inning,
                   COALESCE(p1_innings_json, '[]') AS p1_innings_json
            FROM match_detailed_history
            WHERE parent_match_id = ? AND match_id IS NULL
            ORDER BY id ASC
        ''', (history_id,)).fetchall()
    except sqlite3.OperationalError:
        child_rows = []

    conn.close()

    if child_rows:
        try:
            top_inns = json.loads(row_dict.get('p1_innings_json') or '[]')
        except Exception:
            top_inns = []

        participants = [{
            "detail_id": None,
            "player_id": row_dict.get('p1_id'),
            "rank": 1,
            "name": row_dict['p1_name'],
            "handicap": row_dict['p1_handicap'],
            "score": row_dict['score1'],
            "inningsCount": row_dict['innings'],
            "inningsBreakdown": top_inns,
            "highRun": row_dict['p1_highrun'],
            "cushionStartInning": row_dict['p1_cushion_start_inning']
        }]
        for idx, c in enumerate(child_rows, start=2):
            try:
                c_inns = json.loads(c['p1_innings_json'] or '[]')
            except Exception:
                c_inns = []
            participants.append({
                "detail_id": c['id'],
                "player_id": c['p1_id'],
                "rank": idx,
                "name": c['p1_name'],
                "handicap": c['p1_handicap'],
                "score": c['score1'],
                "inningsCount": c['innings'],
                "inningsBreakdown": c_inns,
                "highRun": c['p1_highrun'],
                "cushionStartInning": c['p1_cushion_start_inning']
            })
        row_dict['participants'] = participants

    return jsonify(row_dict)


@match_bp.route('/api/clubs/history/clear', methods=['POST'])
@match_bp.route('/api/clubs/history/clear/<club_name>', methods=['POST'])
@club_or_admin_required
def clear_club_history(club_name=None):
    """특정 동호회의 전적 히스토리 전체 초기화 API"""
    if not club_name:
        req = request.get_json(silent=True) or {}
        club_name = _normalize_club_name(req.get('club_name'))
    else:
        club_name = _normalize_club_name(club_name)

    if not club_name:
        return jsonify({"status": "error", "message": "동호회 이름이 필요합니다."}), 400

    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 전적 히스토리만 초기화할 수 있습니다."}), 403

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('DELETE FROM club_match_history WHERE club_name = ?', (club_name,))
    cursor.execute('DELETE FROM match_detailed_history WHERE club_name = ?', (club_name,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "message": f"[{club_name}] 전적 히스토리가 초기화되었습니다."})
