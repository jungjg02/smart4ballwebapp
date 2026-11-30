# routes/match_routes.py
# -*- coding: utf-8 -*-

import uuid
import json
import sqlite3
import unicodedata
from flask import Blueprint, request, jsonify, current_app
from database import get_db_connection, resolve_player_id
from services.match_service import save_detailed_match_record
from system_diagnostics import run_full_system_diagnostics

try:
    from routes.auth_routes import (
        admin_required,
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        admin_required,
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club
    )

match_bp = Blueprint('match_bp', __name__)


def _normalize_club_name(val):
    """브라우저별 한글 유니코드(NFC/NFD) 및 앞뒤 공백 차이를 통일합니다."""
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


def _parse_table_no(val):
    """테이블 번호를 안전하게 정수로 변환합니다."""
    if val is None or str(val).strip() == '':
        return None
    try:
        return int(float(str(val).strip()))
    except (ValueError, TypeError):
        return None


def _validate_actor_scope(req_payload, target_club_name, target_table_no=None):
    """
    요청 주체(시스템 관리자 · 동호회 운영자 · 당구대 태블릿)가 대상 동호회 및 테이블 번호를
    조작할 권한이 있는지 교차 검증합니다. 권한이 없으면 HTTP 오류 응답 튜플을 반환합니다.
    """
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'admin':
        return None

    if ctx['valid'] and ctx['role'] == 'club_admin':
        if not is_authorized_for_club(target_club_name):
            return jsonify({
                "status": "error",
                "message": "타 동호회의 실시간 테이블 또는 경기 기록에는 접근할 수 없습니다."
            }), 403
        return None

    t_ctx = get_table_user_auth_context(req_payload)
    if not t_ctx['valid']:
        return jsonify({
            "status": "error",
            "message": "당구대 태블릿 인증 세션이 만료되었습니다. 다시 로그인해주세요."
        }), 401

    if t_ctx['club_name'] and _normalize_club_name(t_ctx['club_name']) != _normalize_club_name(target_club_name):
        return jsonify({
            "status": "error",
            "message": "본인 소속 동호회의 당구대 및 경기 기록만 처리할 수 있습니다."
        }), 403

    if target_table_no is not None and t_ctx['table_no'] is not None:
        if int(t_ctx['table_no']) != int(target_table_no):
            return jsonify({
                "status": "error",
                "message": f"본인에게 배정된 당구대({t_ctx['table_no']}번)만 제어할 수 있습니다."
            }), 403

    return None


# =========================================================================
# 1. 실시간 당구대 진행 상황 (Live Tables) 동기화 & 원격 보정 API
# =========================================================================

@match_bp.route('/api/live_tables/update', methods=['POST'])
@match_bp.route('/api/clubs/live/update', methods=['POST'])
@table_or_club_or_admin_required
def update_live_table():
    """점수판에서 점수 및 이닝 변경 시 실시간 모니터링 테이블 갱신 API (당구대 태블릿·운영자·관리자 소속 교차검증 필수)"""
    req = request.get_json(force=True)
    club_name = _normalize_club_name(req.get('club_name'))
    table_no = _parse_table_no(req.get('table_no'))

    if not club_name or table_no is None:
        return jsonify({"status": "error", "message": "필수 파라미터가 누락되었습니다."}), 400

    scope_err = _validate_actor_scope(req, club_name, table_no)
    if scope_err:
        return scope_err

    conn = get_db_connection()

    game_rule = (req.get('game_rule') or '').strip()
    if not game_rule:
        tu_row = conn.execute(
            "SELECT game_rule FROM table_users WHERE TRIM(club_name) = ? AND table_no = ? LIMIT 1",
            (club_name, table_no)
        ).fetchone()
        game_rule = (tu_row['game_rule'] if tu_row and tu_row['game_rule'] else '2p_4ball_1cushion')

    p_names = [str(req.get(f'p{i}_name') or '').strip() for i in (1, 2, 3, 4)]
    p_ids = [
        resolve_player_id(conn, p_names[i - 1], club_name=club_name, explicit_id=req.get(f'p{i}_id'))
        if p_names[i - 1] else None
        for i in (1, 2, 3, 4)
    ]

    conn.execute('''
        INSERT INTO club_live_tables (
            club_name, table_no, game_rule,
            p1_id, p2_id, p3_id, p4_id,
            p1_name, p2_name, p3_name, p4_name,
            p1_target, p2_target, p3_target, p4_target,
            p1_score, p2_score, p3_score, p4_score,
            inning, turn, p1_avg, p2_avg, p3_avg, p4_avg,
            p1_hr, p2_hr, p3_hr, p4_hr, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(club_name, table_no) DO UPDATE SET
            game_rule = excluded.game_rule,
            p1_id = excluded.p1_id,
            p2_id = excluded.p2_id,
            p3_id = excluded.p3_id,
            p4_id = excluded.p4_id,
            p1_name = excluded.p1_name,
            p2_name = excluded.p2_name,
            p3_name = excluded.p3_name,
            p4_name = excluded.p4_name,
            p1_target = excluded.p1_target,
            p2_target = excluded.p2_target,
            p3_target = excluded.p3_target,
            p4_target = excluded.p4_target,
            p1_score = excluded.p1_score,
            p2_score = excluded.p2_score,
            p3_score = excluded.p3_score,
            p4_score = excluded.p4_score,
            inning = excluded.inning,
            turn = excluded.turn,
            p1_avg = excluded.p1_avg,
            p2_avg = excluded.p2_avg,
            p3_avg = excluded.p3_avg,
            p4_avg = excluded.p4_avg,
            p1_hr = excluded.p1_hr,
            p2_hr = excluded.p2_hr,
            p3_hr = excluded.p3_hr,
            p4_hr = excluded.p4_hr,
            status = excluded.status
    ''', (
        club_name, table_no, game_rule,
        p_ids[0], p_ids[1], p_ids[2], p_ids[3],
        p_names[0], p_names[1], p_names[2], p_names[3],
        req.get('p1_target', 0), req.get('p2_target', 0), req.get('p3_target', 0), req.get('p4_target', 0),
        req.get('p1_score', 0), req.get('p2_score', 0), req.get('p3_score', 0), req.get('p4_score', 0),
        req.get('inning', 1), req.get('turn', 1),
        str(req.get('p1_avg', '0.000')), str(req.get('p2_avg', '0.000')), str(req.get('p3_avg', '0.000')), str(req.get('p4_avg', '0.000')),
        req.get('p1_hr', 0), req.get('p2_hr', 0), req.get('p3_hr', 0), req.get('p4_hr', 0),
        req.get('status', 'playing')
    ))
    conn.commit()
    conn.close()

    return jsonify({"status": "ok"})


@match_bp.route('/api/clubs/live/remote_adjust', methods=['POST'])
@club_or_admin_required
def remote_adjust_live_table():
    """관리자 및 해당 동호회 운영자 전용: 진행 중인 당구대의 스코어, 이닝, 공격 차례를 원격 보정하고 태블릿 역동기화 토큰을 발행하는 API"""
    req = request.get_json(force=True)
    club_name = _normalize_club_name(req.get('club_name'))
    table_no = _parse_table_no(req.get('table_no'))

    if not club_name or table_no is None:
        return jsonify({"status": "error", "message": "동호회명과 테이블 번호가 필요합니다."}), 400

    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대만 원격 보정할 수 있습니다."}), 403

    conn = get_db_connection()
    row = conn.execute(
        "SELECT * FROM club_live_tables WHERE TRIM(club_name) = ? AND table_no = ?",
        (club_name, table_no)
    ).fetchone()

    if not row:
        conn.close()
        return jsonify({"status": "error", "message": "해당 테이블의 실시간 경기 정보를 찾을 수 없습니다."}), 404

    try:
        new_inning = max(1, int(req.get('inning', row['inning'] or 1)))
        new_turn = max(1, min(4, int(req.get('turn', row['turn'] or 1))))
        p1_score = int(req.get('p1_score', row['p1_score'] or 0))
        p2_score = int(req.get('p2_score', row['p2_score'] or 0))
        p3_score = int(req.get('p3_score', row['p3_score'] or 0))
        p4_score = int(req.get('p4_score', row['p4_score'] or 0))
    except (ValueError, TypeError):
        conn.close()
        return jsonify({"status": "error", "message": "점수와 이닝은 올바른 정수여야 합니다."}), 400

    p1_avg = f"{p1_score / new_inning:.3f}"
    p2_avg = f"{p2_score / new_inning:.3f}"
    p3_avg = f"{p3_score / new_inning:.3f}"
    p4_avg = f"{p4_score / new_inning:.3f}"

    conn.execute('''
        UPDATE club_live_tables
        SET p1_score = ?, p2_score = ?, p3_score = ?, p4_score = ?,
            inning = ?, turn = ?,
            p1_avg = ?, p2_avg = ?, p3_avg = ?, p4_avg = ?
        WHERE TRIM(club_name) = ? AND table_no = ?
    ''', (
        p1_score, p2_score, p3_score, p4_score,
        new_inning, new_turn,
        p1_avg, p2_avg, p3_avg, p4_avg,
        club_name, table_no
    ))

    adjust_token = str(uuid.uuid4())
    conn.execute(
        "INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)",
        (f"remote_adjust_sync:{club_name}:{table_no}", adjust_token)
    )

    conn.commit()
    conn.close()

    return jsonify({
        "status": "ok",
        "adjust_token": adjust_token,
        "message": f"[{club_name}] {table_no}번 테이블 점수/이닝 원격 보정이 완료되었습니다. (태블릿 자동 동기화)"
    })


@match_bp.route('/api/live_tables/<club_name>', methods=['GET'])
@match_bp.route('/api/clubs/live/<club_name>', methods=['GET'])
def get_live_tables(club_name):
    """현재 진행 중(status='playing')인 당구대 테이블 목록 조회 API"""
    clean_club = _normalize_club_name(club_name)
    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(clean_club):
        return jsonify({"status": "error", "message": "타 동호회의 실시간 테이블을 조회할 수 없습니다."}), 403

    conn = get_db_connection()
    tables = conn.execute('''
        SELECT * FROM club_live_tables
        WHERE TRIM(club_name) = ? AND status = 'playing'
        ORDER BY table_no ASC
    ''', (clean_club,)).fetchall()
    conn.close()

    result = []
    for t in tables:
        d = dict(t)
        d['game_rule'] = d.get('game_rule') or '2p_4ball_1cushion'
        result.append(d)

    return jsonify(result)


@match_bp.route('/api/live_tables/close', methods=['POST'])
@match_bp.route('/api/clubs/live/close', methods=['POST'])
@table_or_club_or_admin_required
def close_live_table():
    """경기 종료 또는 점수판 닫기 시 라이브 상태를 'finished'로 전환하고 원격 보정 토큰을 정리하는 API"""
    req = request.get_json(force=True)
    club_name = _normalize_club_name(req.get('club_name'))
    table_no = _parse_table_no(req.get('table_no'))

    if not club_name or table_no is None:
        return jsonify({"status": "error"}), 400

    scope_err = _validate_actor_scope(req, club_name, table_no)
    if scope_err:
        return scope_err

    conn = get_db_connection()
    conn.execute('''
        UPDATE club_live_tables
        SET status = 'finished'
        WHERE TRIM(club_name) = ? AND table_no = ?
    ''', (club_name, table_no))
    try:
        conn.execute(
            "DELETE FROM system_config WHERE key = ?",
            (f"remote_adjust_sync:{club_name}:{table_no}",)
        )
    except sqlite3.OperationalError:
        pass
    conn.commit()
    conn.close()

    return jsonify({"status": "ok"})


# =========================================================================
# 2. 경기 결과 저장 및 전적 히스토리 조회·수정·삭제 API
# =========================================================================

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

    save_detailed_match_record({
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
        'played_at': played_at
    })

    return jsonify({"status": "ok"})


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


@match_bp.route('/api/clubs/history/<int:history_id>', methods=['PUT'])
@club_or_admin_required
def update_club_history_item(history_id):
    """
    완료된 단일 경기 기록 수정 API (다인전 순위 재정렬 및 2인전 승자 변경 시 고유번호 동기화 포함)
    """
    req = request.get_json(force=True)
    conn = get_db_connection()
    base_row = conn.execute('SELECT * FROM club_match_history WHERE id = ?', (history_id,)).fetchone()
    if not base_row:
        conn.close()
        return jsonify({"status": "error", "message": "수정할 경기 기록을 찾을 수 없습니다."}), 404

    if not is_authorized_for_club(base_row['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록만 수정할 수 있습니다."}), 403

    detail_row = conn.execute('SELECT * FROM match_detailed_history WHERE match_id = ?', (history_id,)).fetchone()

    try:
        innings = max(1, int(req.get('innings', base_row['innings'] or 1)))
    except (ValueError, TypeError):
        conn.close()
        return jsonify({"status": "error", "message": "총 이닝 수는 1 이상의 정수여야 합니다."}), 400

    match_type = (req.get('match_type') or base_row['match_type'] or 'official').strip()
    if match_type not in ('official', 'friendly', 'tournament'):
        match_type = 'official'

    req_participants = req.get('participants')

    if isinstance(req_participants, list) and len(req_participants) >= 3:
        child_rows = conn.execute('''
            SELECT * FROM match_detailed_history
            WHERE parent_match_id = ? AND match_id IS NULL
            ORDER BY id ASC
        ''', (history_id,)).fetchall()

        existing_entries = []
        if detail_row:
            try:
                top_inns = json.loads(detail_row['p1_innings_json'] or '[]')
            except Exception:
                top_inns = []
            existing_entries.append({
                "player_id": detail_row['p1_id'] if detail_row['p1_id'] is not None else base_row['p1_id'],
                "name": detail_row['p1_name'],
                "handicap": int(detail_row['p1_handicap'] or 100),
                "score": int(detail_row['score1'] or 0),
                "highrun": int(detail_row['p1_highrun'] or 0),
                "cushion_start": int(detail_row['p1_cushion_start_inning'] or 0),
                "inns": top_inns
            })
        else:
            existing_entries.append({
                "player_id": base_row['p1_id'],
                "name": base_row['p1_name'],
                "handicap": 100,
                "score": int(base_row['score1'] or 0),
                "highrun": 0,
                "cushion_start": 0,
                "inns": []
            })

        for cr in child_rows:
            try:
                c_inns = json.loads(cr['p1_innings_json'] or '[]')
            except Exception:
                c_inns = []
            existing_entries.append({
                "player_id": cr['p1_id'],
                "name": cr['p1_name'],
                "handicap": int(cr['p1_handicap'] or 100),
                "score": int(cr['score1'] or 0),
                "highrun": int(cr['p1_highrun'] or 0),
                "cushion_start": int(cr['p1_cushion_start_inning'] or 0),
                "inns": c_inns
            })

        score_by_name = {}
        for item in req_participants:
            if isinstance(item, dict) and item.get('name'):
                try:
                    score_by_name[str(item['name']).strip()] = int(item.get('score', 0))
                except (ValueError, TypeError):
                    pass

        for idx, ent in enumerate(existing_entries):
            if ent['name'] in score_by_name:
                ent['score'] = score_by_name[ent['name']]
            elif idx < len(req_participants) and isinstance(req_participants[idx], dict):
                try:
                    ent['score'] = int(req_participants[idx].get('score', ent['score']))
                except (ValueError, TypeError):
                    pass

        existing_entries.sort(
            key=lambda x: (x['score'] / max(1, x['handicap'] // 10), x['score']),
            reverse=True
        )

        top_ent = existing_entries[0]
        sec_ent = existing_entries[1]
        total_cnt = len(existing_entries)
        new_winner = top_ent['name']
        new_winner_id = top_ent['player_id']
        new_p2_label = f"{sec_ent['name']} 외 1명" if total_cnt == 3 else f"{sec_ent['name']} 외 {total_cnt - 2}명"

        conn.execute('''
            UPDATE club_match_history
            SET p1_id = ?, p2_id = NULL, winner_id = ?,
                p1_name = ?, p2_name = ?, score1 = ?, score2 = ?, innings = ?, winner = ?, match_type = ?
            WHERE id = ?
        ''', (
            top_ent['player_id'], new_winner_id,
            top_ent['name'], new_p2_label, top_ent['score'], sec_ent['score'],
            innings, new_winner, match_type, history_id
        ))

        if detail_row:
            top_inns_adj = (list(top_ent['inns']) + [0] * innings)[:innings]
            sec_inns_adj = (list(sec_ent['inns']) + [0] * innings)[:innings]

            conn.execute('''
                UPDATE match_detailed_history
                SET p1_id = ?, p2_id = NULL, winner_id = ?,
                    p1_name = ?, p2_name = ?, p1_handicap = ?, p2_handicap = ?,
                    score1 = ?, score2 = ?, innings = ?, winner = ?, match_type = ?,
                    p1_average = ?, p2_average = ?, p1_highrun = ?, p2_highrun = ?,
                    p1_cushion_start_inning = ?, p2_cushion_start_inning = ?,
                    p1_innings_json = ?, p2_innings_json = ?
                WHERE match_id = ?
            ''', (
                top_ent['player_id'], new_winner_id,
                top_ent['name'], new_p2_label, top_ent['handicap'], sec_ent['handicap'],
                top_ent['score'], sec_ent['score'], innings, new_winner, match_type,
                round(top_ent['score'] / innings, 3), round(sec_ent['score'] / innings, 3),
                top_ent['highrun'], sec_ent['highrun'],
                top_ent['cushion_start'], sec_ent['cushion_start'],
                json.dumps(top_inns_adj), json.dumps(sec_inns_adj),
                history_id
            ))

        child_opp_label = f"{total_cnt}인 개인전 (1위: {top_ent['name']})"
        for c_idx, cr in enumerate(child_rows):
            if (c_idx + 1) >= len(existing_entries):
                break
            ent = existing_entries[c_idx + 1]
            c_inns_adj = (list(ent['inns']) + [0] * innings)[:innings]

            conn.execute('''
                UPDATE match_detailed_history
                SET p1_id = ?, p2_id = NULL, winner_id = ?,
                    p1_name = ?, p2_name = ?, p1_handicap = ?, p2_handicap = ?,
                    score1 = ?, score2 = ?, innings = ?, winner = ?, match_type = ?,
                    p1_average = ?, p2_average = ?, p1_highrun = ?, p2_highrun = ?,
                    p1_cushion_start_inning = ?, p2_cushion_start_inning = ?,
                    p1_innings_json = ?
                WHERE id = ?
            ''', (
                ent['player_id'], new_winner_id,
                ent['name'], child_opp_label, ent['handicap'], top_ent['handicap'],
                ent['score'], top_ent['score'], innings, new_winner, match_type,
                round(ent['score'] / innings, 3), round(top_ent['score'] / innings, 3),
                ent['highrun'], top_ent['highrun'],
                ent['cushion_start'], top_ent['cushion_start'],
                json.dumps(c_inns_adj),
                cr['id']
            ))

        conn.commit()
        conn.close()
        return jsonify({"status": "ok", "message": f"{total_cnt}인 개인전 경기 기록 및 순위가 수정되었습니다."})

    try:
        score1 = int(req.get('score1', base_row['score1']))
        score2 = int(req.get('score2', base_row['score2']))
    except (ValueError, TypeError):
        conn.close()
        return jsonify({"status": "error", "message": "점수는 올바른 숫자여야 합니다."}), 400

    p1_name = base_row['p1_name']
    p2_name = base_row['p2_name']
    p1_id = detail_row['p1_id'] if detail_row and detail_row['p1_id'] is not None else base_row['p1_id']
    p2_id = detail_row['p2_id'] if detail_row and detail_row['p2_id'] is not None else base_row['p2_id']
    p1_hc = (detail_row['p1_handicap'] if detail_row and detail_row['p1_handicap'] else 100)
    p2_hc = (detail_row['p2_handicap'] if detail_row and detail_row['p2_handicap'] else 100)

    winner = (req.get('winner') or '').strip()
    if not winner or winner == 'AUTO':
        t1 = max(1, p1_hc // 10)
        t2 = max(1, p2_hc // 10)
        d1 = score1 >= t1
        d2 = score2 >= t2
        if d1 and not d2:
            winner = p1_name
        elif d2 and not d1:
            winner = p2_name
        else:
            r1 = score1 / t1
            r2 = score2 / t2
            if abs(r1 - r2) > 1e-6:
                winner = p1_name if r1 > r2 else p2_name
            else:
                winner = '무승부'

    if winner == p1_name:
        winner_id = p1_id
    elif winner == p2_name:
        winner_id = p2_id
    else:
        winner_id = None

    p1_avg = round(score1 / innings, 3)
    p2_avg = round(score2 / innings, 3)

    conn.execute('''
        UPDATE club_match_history
        SET score1 = ?, score2 = ?, innings = ?, winner = ?, winner_id = ?, match_type = ?
        WHERE id = ?
    ''', (score1, score2, innings, winner, winner_id, match_type, history_id))

    if detail_row:
        try:
            p1_inns = json.loads(detail_row['p1_innings_json'] or '[]')
        except Exception:
            p1_inns = []
        try:
            p2_inns = json.loads(detail_row['p2_innings_json'] or '[]')
        except Exception:
            p2_inns = []

        p1_inns = (list(p1_inns) + [0] * innings)[:innings]
        p2_inns = (list(p2_inns) + [0] * innings)[:innings]

        conn.execute('''
            UPDATE match_detailed_history
            SET score1 = ?, score2 = ?, innings = ?, winner = ?, winner_id = ?, match_type = ?,
                p1_average = ?, p2_average = ?,
                p1_innings_json = ?, p2_innings_json = ?
            WHERE match_id = ?
        ''', (
            score1, score2, innings, winner, winner_id, match_type,
            p1_avg, p2_avg,
            json.dumps(p1_inns), json.dumps(p2_inns),
            history_id
        ))

    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "message": "경기 기록이 수정되었습니다."})


@match_bp.route('/api/clubs/history/<int:history_id>', methods=['DELETE'])
@match_bp.route('/api/clubs/history/item/<int:history_id>', methods=['DELETE'])
@club_or_admin_required
def delete_club_history_item(history_id):
    """특정 경기 기록 삭제 API (다인전 하위 참가자 레코드 포함 일괄 삭제)"""
    conn = get_db_connection()
    cursor = conn.cursor()
    base_row = cursor.execute('SELECT club_name FROM club_match_history WHERE id = ?', (history_id,)).fetchone()
    if base_row and not is_authorized_for_club(base_row['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록만 삭제할 수 있습니다."}), 403

    cursor.execute('DELETE FROM club_match_history WHERE id = ?', (history_id,))
    try:
        cursor.execute(
            'DELETE FROM match_detailed_history WHERE match_id = ? OR parent_match_id = ?',
            (history_id, history_id)
        )
    except sqlite3.OperationalError:
        cursor.execute('DELETE FROM match_detailed_history WHERE match_id = ?', (history_id,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "message": "경기 기록이 삭제되었습니다."})


@match_bp.route('/api/clubs/history/delete_selected', methods=['POST'])
@club_or_admin_required
def delete_selected_club_history():
    """선택된 다수의 경기 기록 일괄 삭제 API (다인전 하위 참가자 레코드 포함 일괄 삭제)"""
    ctx = get_request_auth_context()
    req = request.get_json(silent=True) or {}
    raw_ids = req.get('ids') or []
    club_name = _normalize_club_name(req.get('club_name'))

    if ctx['role'] == 'club_admin':
        if club_name and not is_authorized_for_club(club_name):
            return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록만 삭제할 수 있습니다."}), 403
        club_name = ctx['club_name']

    clean_ids = []
    for item in raw_ids:
        try:
            val = int(item)
            if val > 0 and val not in clean_ids:
                clean_ids.append(val)
        except (ValueError, TypeError):
            continue

    if not clean_ids:
        return jsonify({"status": "error", "message": "삭제할 경기 기록을 선택해주세요."}), 400

    placeholders = ','.join(['?'] * len(clean_ids))
    conn = get_db_connection()
    cursor = conn.cursor()

    if club_name:
        matched_rows = cursor.execute(
            f'SELECT id FROM club_match_history WHERE club_name = ? AND id IN ({placeholders})',
            [club_name, *clean_ids]
        ).fetchall()
        target_ids = [r['id'] for r in matched_rows]
    else:
        target_ids = clean_ids

    if not target_ids:
        conn.close()
        return jsonify({
            "status": "ok",
            "deleted_count": 0,
            "message": "삭제할 수 있는 경기 기록이 없습니다."
        })

    target_placeholders = ','.join(['?'] * len(target_ids))
    cursor.execute(
        f'DELETE FROM club_match_history WHERE id IN ({target_placeholders})',
        target_ids
    )
    deleted_count = cursor.rowcount

    try:
        cursor.execute(
            f'DELETE FROM match_detailed_history WHERE match_id IN ({target_placeholders}) OR parent_match_id IN ({target_placeholders})',
            [*target_ids, *target_ids]
        )
    except sqlite3.OperationalError:
        cursor.execute(
            f'DELETE FROM match_detailed_history WHERE match_id IN ({target_placeholders})',
            target_ids
        )

    conn.commit()
    conn.close()
    return jsonify({
        "status": "ok",
        "deleted_count": deleted_count,
        "message": f"선택한 {deleted_count}건의 경기 기록이 삭제되었습니다."
    })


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


# =========================================================================
# 3. 통합 AI · 시스템 전체 정밀 점검 및 진단 보고서 API
# =========================================================================

@match_bp.route('/api/system/diagnostics', methods=['GET', 'POST'])
@admin_required
def run_system_diagnostics_api():
    """통합 AI · 시스템 전수 테스트 실행 API (시스템 관리자 인증 필수 · 실기기 체크리스트 수록 연동)"""
    req = request.get_json(silent=True) or {} if request.method == 'POST' else {}
    scopes = req.get('scopes')
    extra_results = req.get('extra_results')
    manual_checklist = req.get('manual_checklist')
    save_report_file = bool(req.get('save_report_file', True))

    report = run_full_system_diagnostics(
        current_app._get_current_object(),
        save_report_file=save_report_file,
        scopes=scopes,
        extra_results=extra_results,
        manual_checklist=manual_checklist
    )
    return jsonify(report)