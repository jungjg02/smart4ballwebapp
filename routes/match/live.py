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


# 라이브 선수 슬롯은 최대 6인(p1~p6). 스키마가 p5/p6 컬럼을 추가하지만,
# 구 DB(컬럼 없음)에서도 깨지지 않도록 실제 컬럼 존재 여부를 확인해 슬롯을 정한다.
_LIVE_MAX_PLAYERS = 6


def _live_player_slots(conn):
    """club_live_tables에 실제로 존재하는 선수 슬롯 번호 목록(1..6, 구 DB는 1..4)."""
    try:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(club_live_tables)").fetchall()}
    except Exception:
        cols = set()
    if cols and not {'p5_name', 'p6_name'}.issubset(cols):
        return [i for i in range(1, _LIVE_MAX_PLAYERS + 1) if f'p{i}_name' in cols] or [1, 2, 3, 4]
    return list(range(1, _LIVE_MAX_PLAYERS + 1))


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

    slots = _live_player_slots(conn)
    p_names = {i: str(req.get(f'p{i}_name') or '').strip() for i in slots}
    p_ids = {
        i: (resolve_player_id(conn, p_names[i], club_name=club_name, explicit_id=req.get(f'p{i}_id'))
            if p_names[i] else None)
        for i in slots
    }

    def _slot_value(i, field, default):
        # 이름 없는 슬롯(인원 축소 등)은 이전 p5/p6 등 잔여 값을 남기지 않고 비운다.
        return req.get(f'p{i}_{field}', default) if p_names[i] else default

    columns = ['club_name', 'table_no', 'game_rule']
    columns += [f'p{i}_id' for i in slots]
    columns += [f'p{i}_name' for i in slots]
    columns += [f'p{i}_target' for i in slots]
    columns += [f'p{i}_score' for i in slots]
    columns += ['inning', 'turn']
    columns += [f'p{i}_avg' for i in slots]
    columns += [f'p{i}_hr' for i in slots]
    columns += ['status', 'cushion_c3', 'cushion_free']
    columns += [f'p{i}_finishing' for i in slots]
    columns += [f'p{i}_cushions_made' for i in slots]
    columns += [f'p{i}_cushion_start_inning' for i in slots]

    values = [club_name, table_no, game_rule]
    values += [p_ids[i] for i in slots]
    values += [p_names[i] for i in slots]
    values += [_slot_value(i, 'target', 0) for i in slots]
    values += [_slot_value(i, 'score', 0) for i in slots]
    values += [req.get('inning', 1), req.get('turn', 1)]
    values += [str(_slot_value(i, 'avg', '0.000')) for i in slots]
    values += [_slot_value(i, 'hr', 0) for i in slots]
    values += [
        req.get('status', 'playing'),
        int((req.get('cushion_config') or {}).get('c3', 0) or 0),
        int((req.get('cushion_config') or {}).get('free', 0) or 0),
    ]
    values += [1 if _slot_value(i, 'finishing', 0) else 0 for i in slots]
    values += [int(_slot_value(i, 'cushions_made', 0) or 0) for i in slots]
    values += [int(_slot_value(i, 'cushion_start_inning', 0) or 0) for i in slots]

    update_set = ',\n            '.join(
        f'{col} = excluded.{col}' for col in columns if col not in ('club_name', 'table_no'))
    conn.execute(f'''
        INSERT INTO club_live_tables ({', '.join(columns)})
        VALUES ({', '.join('?' for _ in columns)})
        ON CONFLICT(club_name, table_no) DO UPDATE SET
            {update_set}
    ''', values)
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

    slots = _live_player_slots(conn)
    row_keys = set(row.keys())
    try:
        new_inning = max(1, int(req.get('inning', row['inning'] or 1)))
        new_turn = max(1, min(_LIVE_MAX_PLAYERS, int(req.get('turn', row['turn'] or 1))))
        scores = {
            i: int(req.get(f'p{i}_score',
                           (row[f'p{i}_score'] or 0) if f'p{i}_score' in row_keys else 0))
            for i in slots
        }
    except (ValueError, TypeError):
        conn.close()
        return jsonify({"status": "error", "message": "점수와 이닝은 올바른 정수여야 합니다."}), 400

    set_parts = ([f'p{i}_score = ?' for i in slots] + ['inning = ?', 'turn = ?']
                 + [f'p{i}_avg = ?' for i in slots])
    params = ([scores[i] for i in slots] + [new_inning, new_turn]
              + [f"{scores[i] / new_inning:.3f}" for i in slots]
              + [club_name, table_no])
    conn.execute(f'''
        UPDATE club_live_tables
        SET {', '.join(set_parts)}
        WHERE TRIM(club_name) = ? AND table_no = ?
    ''', params)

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
        for i in range(1, _LIVE_MAX_PLAYERS + 1):
            # 구 DB에 p5/p6 컬럼이 없어도 응답 키 형태는 6인 기준으로 맞춘다.
            d.setdefault(f'p{i}_id', None)
            d.setdefault(f'p{i}_name', '')
            d.setdefault(f'p{i}_target', 0)
            d.setdefault(f'p{i}_score', 0)
            d.setdefault(f'p{i}_avg', '0.000')
            d.setdefault(f'p{i}_hr', 0)
            d.setdefault(f'p{i}_finishing', 0)
            d.setdefault(f'p{i}_cushions_made', 0)
            d.setdefault(f'p{i}_cushion_start_inning', 0)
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
