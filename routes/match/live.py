# routes/match/live.py
# -*- coding: utf-8 -*-
# 실시간 당구대 진행 상황(Live Tables) 동기화 & 원격 보정 API
# (원 routes/match_routes.py 섹션 1에서 이동, 로직 변경 없음)

import uuid
import sqlite3
from flask import request, jsonify
from database import get_db_connection, resolve_player_id

from . import match_bp
from .common import _normalize_club_name, _parse_table_no, _validate_actor_scope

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
            p1_hr, p2_hr, p3_hr, p4_hr, status,
            cushion_c3, cushion_free,
            p1_finishing, p2_finishing, p3_finishing, p4_finishing,
            p1_cushions_made, p2_cushions_made, p3_cushions_made, p4_cushions_made,
            p1_cushion_start_inning, p2_cushion_start_inning, p3_cushion_start_inning, p4_cushion_start_inning
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
            status = excluded.status,
            cushion_c3 = excluded.cushion_c3,
            cushion_free = excluded.cushion_free,
            p1_finishing = excluded.p1_finishing,
            p2_finishing = excluded.p2_finishing,
            p3_finishing = excluded.p3_finishing,
            p4_finishing = excluded.p4_finishing,
            p1_cushions_made = excluded.p1_cushions_made,
            p2_cushions_made = excluded.p2_cushions_made,
            p3_cushions_made = excluded.p3_cushions_made,
            p4_cushions_made = excluded.p4_cushions_made,
            p1_cushion_start_inning = excluded.p1_cushion_start_inning,
            p2_cushion_start_inning = excluded.p2_cushion_start_inning,
            p3_cushion_start_inning = excluded.p3_cushion_start_inning,
            p4_cushion_start_inning = excluded.p4_cushion_start_inning
    ''', (
        club_name, table_no, game_rule,
        p_ids[0], p_ids[1], p_ids[2], p_ids[3],
        p_names[0], p_names[1], p_names[2], p_names[3],
        req.get('p1_target', 0), req.get('p2_target', 0), req.get('p3_target', 0), req.get('p4_target', 0),
        req.get('p1_score', 0), req.get('p2_score', 0), req.get('p3_score', 0), req.get('p4_score', 0),
        req.get('inning', 1), req.get('turn', 1),
        str(req.get('p1_avg', '0.000')), str(req.get('p2_avg', '0.000')), str(req.get('p3_avg', '0.000')), str(req.get('p4_avg', '0.000')),
        req.get('p1_hr', 0), req.get('p2_hr', 0), req.get('p3_hr', 0), req.get('p4_hr', 0),
        req.get('status', 'playing'),
        int((req.get('cushion_config') or {}).get('c3', 0) or 0),
        int((req.get('cushion_config') or {}).get('free', 0) or 0),
        1 if req.get('p1_finishing') else 0, 1 if req.get('p2_finishing') else 0,
        1 if req.get('p3_finishing') else 0, 1 if req.get('p4_finishing') else 0,
        int(req.get('p1_cushions_made', 0) or 0), int(req.get('p2_cushions_made', 0) or 0),
        int(req.get('p3_cushions_made', 0) or 0), int(req.get('p4_cushions_made', 0) or 0),
        int(req.get('p1_cushion_start_inning', 0) or 0), int(req.get('p2_cushion_start_inning', 0) or 0),
        int(req.get('p3_cushion_start_inning', 0) or 0), int(req.get('p4_cushion_start_inning', 0) or 0)
    ))
    # 경기명·주관·장소·공 조합·수구·후구 메타 (있을 때만 갱신, 기존 값 보존)
    try:
        from routes.lets2_routes import _ensure
        _ensure(conn)
        meta_keys = ('match_title', 'match_host', 'match_place', 'ball_combo', 'cue_ball')
        if any(k in req for k in meta_keys) or 'extra_inning_rule' in req:
            conn.execute(
                "UPDATE club_live_tables SET match_title=?, match_host=?, match_place=?, "
                "ball_combo=?, cue_ball=?, extra_inning_rule=? WHERE club_name=? AND table_no=?",
                (str(req.get('match_title') or '')[:80], str(req.get('match_host') or '')[:80],
                 str(req.get('match_place') or '')[:80], str(req.get('ball_combo') or '')[:40],
                 str(req.get('cue_ball') or '')[:40], 1 if req.get('extra_inning_rule') else 0,
                 club_name, table_no))
    except Exception:
        pass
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
    try:
        from routes.lets2_routes import _ensure, club_mark, empty_player_mark, live_meta_for, player_profile_map
        _ensure(conn)
        conn.commit()
        profiles = player_profile_map(conn, clean_club)
        mark = club_mark(conn, clean_club)
    except Exception:
        profiles, mark, live_meta_for = {}, {}, None
        empty_player_mark = lambda host=None: {"mark_text": "", "mark_image": "",
            "show_flag": (host or {}).get("show_flag", True) is not False,
            "show_mark": (host or {}).get("show_mark", True) is not False,
            "show_muni_flag": (host or {}).get("show_muni_flag", True) is not False}
    tables = conn.execute('''
        SELECT * FROM club_live_tables
        WHERE TRIM(club_name) = ? AND status = 'playing'
        ORDER BY table_no ASC
    ''', (clean_club,)).fetchall()

    result = []
    for t in tables:
        d = dict(t)
        # SELECT * 사용 중이므로, 향후 민감 컬럼이 추가돼도 공개(TV) 응답에
        # 새지 않도록 알려진 민감 키는 항상 제거한다. 현재 스키마의 라이브
        # 필드는 전부 경기 상태라 표시 동작에는 영향이 없다.
        for sensitive in ('password', 'session_token', 'phone', 'phone_number',
                          'mobile', 'email', 'address', 'birth_date',
                          'date_of_birth', 'default_fee', 'fee_exempt'):
            d.pop(sensitive, None)
        d['game_rule'] = d.get('game_rule') or '2p_4ball_1cushion'
        d['club_mark'] = mark
        for i in (1, 2, 3, 4):
            prof = profiles.get((d.get(f'p{i}_name') or '').strip(), {})
            d[f'p{i}_flag'] = prof.get('flag', '🇰🇷')
            d[f'p{i}_country'] = prof.get('country', 'KR')
            d[f'p{i}_flag_url'] = prof.get('flag_url', 'https://flagcdn.com/w80/kr.png')
            d[f'p{i}_representative'] = prof.get('is_representative', False)
            # 선수 소속 동호회 마크 (소속없음·미등록은 빈 마크, 현재 동호회 마크로 대체 안 함)
            d[f'p{i}_club'] = prof.get('club', '')
            d[f'p{i}_mark'] = prof.get('mark') or empty_player_mark(mark)
            d[f'p{i}_municipality'] = prof.get('municipality_name', '')
            d[f'p{i}_muni_flag_url'] = prof.get('muni_flag_url', '')
        if live_meta_for:
            d.update(live_meta_for(conn, clean_club, d.get('table_no'), t))
        result.append(d)
    conn.close()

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
