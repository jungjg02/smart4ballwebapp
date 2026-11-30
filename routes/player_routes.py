# routes/player_routes.py
# -*- coding: utf-8 -*-
# 선수 등록/조회/수정(과거 기록 이름 보존 + 고유번호 기반 이름 변경 일시 기록)/삭제, 상세 경기력 분석, 1:1 맞대결(Head-to-Head), 수지 승급/원복 및 이력 초기화 API 라우트

from datetime import datetime
from flask import Blueprint, request, jsonify
from database import (
    get_db_connection,
    resolve_player_id,
    get_player_identity_bundle
)
from services.match_service import (
    get_player_detailed_analytics,
    get_head_to_head_analytics
)
from services.handicap_service import (
    get_player_handicap_history,
    get_player_name_history
)

try:
    from routes.auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )

player_bp = Blueprint('player_bp', __name__)


def _anchor_legacy_null_ids_before_rename(conn, player_id, old_name, old_club):
    """
    이름 변경 직전, 과거 기록의 이름 글자는 절대 변경하지 않은 채
    player_id가 비어 있던(NULL) 해당 동호회 회원의 기존 레코드에만 고유번호를 고정합니다.
    """
    clean_old = str(old_name or '').strip()
    clean_club = str(old_club or '').strip()
    if not clean_old:
        return

    conn.execute(
        "UPDATE player_handicap_history SET player_id = ? WHERE player_id IS NULL AND club_name = ? AND TRIM(player_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_attendance SET player_id = ? WHERE player_id IS NULL AND club_name = ? AND TRIM(player_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_match_history SET p1_id = ? WHERE p1_id IS NULL AND club_name = ? AND TRIM(p1_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_match_history SET p2_id = ? WHERE p2_id IS NULL AND club_name = ? AND TRIM(p2_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_match_history SET winner_id = ? WHERE winner_id IS NULL AND club_name = ? AND TRIM(winner) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET p1_id = ? WHERE p1_id IS NULL AND club_name = ? AND TRIM(p1_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET p2_id = ? WHERE p2_id IS NULL AND club_name = ? AND TRIM(p2_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET winner_id = ? WHERE winner_id IS NULL AND club_name = ? AND TRIM(winner) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET first_attacker_id = ? WHERE first_attacker_id IS NULL AND club_name = ? AND TRIM(first_attacker) = ?",
        (player_id, clean_club, clean_old)
    )
    for idx in (1, 2, 3, 4):
        conn.execute(
            f"UPDATE club_live_tables SET p{idx}_id = ? WHERE p{idx}_id IS NULL AND club_name = ? AND TRIM(p{idx}_name) = ?",
            (player_id, clean_club, clean_old)
        )


@player_bp.route('/api/players', methods=['GET'])
def get_players():
    ctx = get_request_auth_context()
    club = (request.args.get('club') or '').strip()

    if ctx['valid'] and ctx['role'] == 'club_admin' and club and club != 'ALL':
        if not is_authorized_for_club(club):
            return jsonify({'status': 'error', 'message': '타 동호회의 선수 목록에는 접근할 수 없습니다.'}), 403

    conn = get_db_connection()

    if club and club != 'ALL':
        players = conn.execute(
            "SELECT * FROM players WHERE club = ? ORDER BY name ASC",
            (club,)
        ).fetchall()
    else:
        players = conn.execute(
            "SELECT * FROM players ORDER BY name ASC"
        ).fetchall()

    nh_rows = conn.execute(
        "SELECT player_id, old_name, new_name, changed_at FROM player_name_history ORDER BY id DESC"
    ).fetchall()

    live_rows = conn.execute(
        """SELECT club_name, p1_id, p2_id, p3_id, p4_id,
                  p1_name, p2_name, p3_name, p4_name
           FROM club_live_tables WHERE status = 'playing'"""
    ).fetchall()
    conn.close()

    former_map = {}
    last_changed_map = {}
    for nr in nh_rows:
        pid = int(nr['player_id'])
        if pid not in last_changed_map and nr['changed_at']:
            last_changed_map[pid] = nr['changed_at']
        lst = former_map.setdefault(pid, [])
        for cand in (nr['old_name'], nr['new_name']):
            c_str = str(cand or '').strip()
            if c_str and c_str not in lst:
                lst.append(c_str)

    playing_ids = set()
    playing_pairs = set()
    for r in live_rows:
        l_club = (r['club_name'] or '').strip()
        for id_col in ('p1_id', 'p2_id', 'p3_id', 'p4_id'):
            if r[id_col] is not None:
                playing_ids.add(int(r[id_col]))
        for name_col in ('p1_name', 'p2_name', 'p3_name', 'p4_name'):
            val = (r[name_col] or '').strip()
            if val:
                playing_pairs.add((l_club, val))

    result = []
    for p in players:
        d = dict(p)
        pid = int(d['id'])
        p_club = (d.get('club') or '').strip()
        cur_name = str(d.get('name') or '').strip()

        f_names = [fn for fn in former_map.get(pid, []) if fn != cur_name]
        d['former_names'] = f_names
        d['last_name_changed_at'] = last_changed_map.get(pid, '')
        d['is_playing'] = 1 if (pid in playing_ids or (p_club, cur_name) in playing_pairs) else 0

        if ctx['valid'] and ctx['role'] == 'club_admin' and d.get('club') != ctx['club_name']:
            d['default_fee'] = None
        result.append(d)

    return jsonify(result)


@player_bp.route('/api/players', methods=['POST'])
@club_or_admin_required
def add_player():
    ctx = get_request_auth_context()
    data = request.get_json(silent=True) or {}
    name = data.get('name', '').strip()
    handicap = data.get('handicap', 100)
    club = (data.get('club') or '소속없음').strip() or '소속없음'

    if ctx['role'] == 'club_admin':
        if club and club != ctx['club_name']:
            return jsonify({'status': 'error', 'message': f"본인 소속 동호회('{ctx['club_name']}') 회원만 등록할 수 있습니다."}), 403
        club = ctx['club_name']

    if not name:
        return jsonify({'status': 'error', 'message': '선수 이름을 입력하세요.'}), 400

    try:
        handicap = int(handicap)
    except (ValueError, TypeError):
        return jsonify({'status': 'error', 'message': '수지 점수는 숫자여야 합니다.'}), 400

    if handicap <= 0:
        return jsonify({'status': 'error', 'message': '수지 점수는 1 이상의 양수여야 합니다.'}), 400

    raw_fee = data.get('default_fee', None)
    default_fee = None
    if raw_fee is not None and str(raw_fee).strip() != '':
        try:
            default_fee = max(0, int(raw_fee))
        except (ValueError, TypeError):
            default_fee = None

    conn = get_db_connection()
    existing = conn.execute(
        "SELECT id FROM players WHERE name = ? AND club = ?",
        (name, club)
    ).fetchone()
    if existing:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 동호회에 이미 동일한 이름의 선수가 등록되어 있습니다.'}), 400

    cur = conn.execute(
        "INSERT INTO players (name, handicap, club, is_playing, default_fee) VALUES (?, ?, ?, 0, ?)",
        (name, handicap, club, default_fee)
    )
    new_player_id = cur.lastrowid

    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    conn.execute(
        """INSERT INTO player_handicap_history
           (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
           VALUES (?, ?, ?, ?, ?, 0, '선수 신규 등록', ?)""",
        (new_player_id, name, club, handicap, handicap, now_str)
    )
    conn.commit()
    conn.close()
    return jsonify({'status': 'ok', 'player_id': new_player_id})


@player_bp.route('/api/players/<int:id>', methods=['PUT'])
@club_or_admin_required
def update_player(id):
    ctx = get_request_auth_context()
    data = request.get_json(silent=True) or {}
    name = data.get('name', '').strip()
    handicap = data.get('handicap')
    club = (data.get('club') or '').strip()

    if not name or handicap is None:
        return jsonify({'status': 'error', 'message': '선수 이름과 점수를 모두 입력하세요.'}), 400

    try:
        handicap = int(handicap)
    except (ValueError, TypeError):
        return jsonify({'status': 'error', 'message': '수지 점수는 숫자여야 합니다.'}), 400

    if handicap <= 0:
        return jsonify({'status': 'error', 'message': '수지 점수는 1 이상의 양수여야 합니다.'}), 400

    conn = get_db_connection()
    old_player = conn.execute("SELECT * FROM players WHERE id = ?", (id,)).fetchone()
    if not old_player:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 선수를 찾을 수 없습니다.'}), 404

    old_handicap = int(old_player['handicap'])
    old_name = str(old_player['name'] or '').strip()
    old_club = str(old_player['club'] or '소속없음').strip()
    target_club = club or old_club

    if ctx['role'] == 'club_admin':
        if not is_authorized_for_club(old_club) or not is_authorized_for_club(target_club):
            conn.close()
            return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원 정보만 수정할 수 있습니다.'}), 403

    dup = conn.execute(
        "SELECT id FROM players WHERE name = ? AND club = ? AND id != ?",
        (name, target_club, id)
    ).fetchone()
    if dup:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 동호회에 이미 동일한 이름의 선수가 등록되어 있습니다.'}), 400

    if 'default_fee' in data:
        raw_fee = data.get('default_fee')
        if raw_fee is None or str(raw_fee).strip() == '':
            new_default_fee = None
        else:
            try:
                new_default_fee = max(0, int(raw_fee))
            except (ValueError, TypeError):
                new_default_fee = old_player['default_fee']
    else:
        new_default_fee = old_player['default_fee'] if 'default_fee' in old_player.keys() else None

    # 과거 기록의 이름은 그대로 보존하되, 고유번호가 비어 있던 레코드가 있으면 변경 전에 안전하게 고정
    if old_name != name or old_club != target_club:
        _anchor_legacy_null_ids_before_rename(conn, id, old_name, old_club)

    conn.execute(
        "UPDATE players SET name = ?, handicap = ?, club = ?, default_fee = ? WHERE id = ?",
        (name, handicap, target_club, new_default_fee, id)
    )

    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    # 이름 변경 시: 과거 출석부·회비·전적의 당시 이름은 보존하고 player_name_history에 변경 이력과 시각만 기록
    if old_name != name:
        name_reason = '동호회 운영자 이름 수정' if ctx['role'] == 'club_admin' else '관리자 이름 수정'
        conn.execute(
            """INSERT INTO player_name_history
               (player_id, club_name, old_name, new_name, reason, changed_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (id, target_club, old_name, name, name_reason, now_str)
        )

    # 수지가 함께 변경된 경우 고유번호(player_id)와 변경 시점 이름으로 수지 변경 이력 기록
    if old_handicap != handicap:
        diff = handicap - old_handicap
        hc_reason = '동호회 운영자 직접 수정' if ctx['role'] == 'club_admin' else '관리자 직접 수정'
        conn.execute(
            """INSERT INTO player_handicap_history
               (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (id, name, target_club, old_handicap, handicap, diff, hc_reason, now_str)
        )

    conn.commit()
    conn.close()
    return jsonify({'status': 'ok', 'player_id': id})


@player_bp.route('/api/players/<int:id>', methods=['DELETE'])
@club_or_admin_required
def delete_player(id):
    ctx = get_request_auth_context()
    conn = get_db_connection()
    player = conn.execute("SELECT id, name, club FROM players WHERE id = ?", (id,)).fetchone()
    if not player:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 선수를 찾을 수 없습니다.'}), 404

    if ctx['role'] == 'club_admin' and not is_authorized_for_club(player['club']):
        conn.close()
        return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원만 삭제할 수 있습니다.'}), 403

    conn.execute(
        "DELETE FROM player_handicap_history WHERE player_id = ? OR (player_id IS NULL AND player_name = ? AND club_name = ?)",
        (id, player['name'], player['club'])
    )
    conn.execute("DELETE FROM player_name_history WHERE player_id = ?", (id,))
    conn.execute("DELETE FROM players WHERE id = ?", (id,))
    conn.commit()
    conn.close()
    return jsonify({'status': 'ok'})


@player_bp.route('/api/players/analytics/<path:player_name>', methods=['GET'])
def player_analytics(player_name):
    try:
        ctx = get_request_auth_context()
        club_name = request.args.get('club_name', '').strip() or None
        player_id = request.args.get('player_id', default=None, type=int)

        if ctx['valid'] and ctx['role'] == 'club_admin':
            if club_name and club_name != 'ALL' and not is_authorized_for_club(club_name):
                return jsonify({'status': 'error', 'message': '타 동호회의 분석 데이터에는 접근할 수 없습니다.'}), 403
            club_name = ctx['club_name']

        limit = request.args.get('limit', default=15, type=int)
        data = get_player_detailed_analytics(player_name, club_name=club_name, limit=limit, player_id=player_id)
        return jsonify(data)
    except Exception as e:
        return jsonify({'status': 'error', 'message': f'분석 데이터 조회 중 오류가 발생했습니다: {str(e)}'}), 500


@player_bp.route('/api/analytics/head_to_head', methods=['GET', 'POST'])
def head_to_head():
    try:
        ctx = get_request_auth_context()
        if request.method == 'POST':
            req = request.get_json(silent=True) or {}
            p1 = (req.get('p1_name') or req.get('p1') or '').strip()
            p2 = (req.get('p2_name') or req.get('p2') or '').strip()
            club_name = (req.get('club_name') or '').strip()
            p1_id = req.get('p1_id')
            p2_id = req.get('p2_id')
        else:
            p1 = request.args.get('p1', '').strip()
            p2 = request.args.get('p2', '').strip()
            club_name = request.args.get('club_name', '').strip()
            p1_id = request.args.get('p1_id', default=None, type=int)
            p2_id = request.args.get('p2_id', default=None, type=int)

        if ctx['valid'] and ctx['role'] == 'club_admin':
            if club_name and club_name != 'ALL' and not is_authorized_for_club(club_name):
                return jsonify({'status': 'error', 'message': '타 동호회의 상대전적에는 접근할 수 없습니다.'}), 403
            club_name = ctx['club_name']

        if (not p1 and not p1_id) or (not p2 and not p2_id):
            return jsonify({'status': 'error', 'message': '두 선수의 이름을 모두 입력하세요.'}), 400

        result = get_head_to_head_analytics(
            p1, p2,
            club_name=club_name or None,
            p1_id=p1_id,
            p2_id=p2_id
        )
        return jsonify(result)
    except Exception as e:
        return jsonify({
            'total_matches': 0,
            'p1_wins': 0,
            'p2_wins': 0,
            'draws': 0,
            'p1_win_rate': 0.0,
            'p2_win_rate': 0.0,
            'p1_avg': '0.000',
            'p2_avg': '0.000',
            'p1_highrun': 0,
            'p2_highrun': 0,
            'recent_winner': '-',
            'player1': {'name': request.args.get('p1', ''), 'handicap': 100, 'target': 10, 'club': ''},
            'player2': {'name': request.args.get('p2', ''), 'handicap': 100, 'target': 10, 'club': ''},
            'matches': [],
            'error': str(e)
        }), 200


@player_bp.route('/api/players/handicap_history/<path:player_name>', methods=['GET'])
def get_handicap_history_route(player_name):
    try:
        ctx = get_request_auth_context()
        club_name = request.args.get('club_name', '').strip()
        player_id = request.args.get('player_id', default=None, type=int)
        if ctx['valid'] and ctx['role'] == 'club_admin':
            club_name = ctx['club_name']

        return jsonify(get_player_handicap_history(player_name, club_name=club_name or None, player_id=player_id))
    except Exception:
        return jsonify([])


@player_bp.route('/api/players/name_history/<path:player_name>', methods=['GET'])
def get_name_history_route(player_name):
    try:
        ctx = get_request_auth_context()
        club_name = request.args.get('club_name', '').strip()
        player_id = request.args.get('player_id', default=None, type=int)
        if ctx['valid'] and ctx['role'] == 'club_admin':
            club_name = ctx['club_name']

        return jsonify(get_player_name_history(player_name=player_name, club_name=club_name or None, player_id=player_id))
    except Exception:
        return jsonify([])


@player_bp.route('/api/players/promote', methods=['POST'])
@club_or_admin_required
def promote():
    try:
        from services.handicap_service import promote_player
        ctx = get_request_auth_context()
        data = request.get_json(silent=True) or {}
        player_name = (data.get('player_name') or '').strip()
        club_name = (data.get('club_name') or '').strip()
        player_id = data.get('player_id')
        points = data.get('points')
        if points is None:
            points = data.get('points_added')
        target_handicap = data.get('target_handicap')
        if target_handicap is None:
            target_handicap = data.get('new_handicap')
        reason = data.get('reason', '관리자 승급')

        if not player_name and not player_id:
            return jsonify({'status': 'error', 'message': '선수 이름이 누락되었습니다.'}), 400

        if ctx['role'] == 'club_admin':
            if club_name and not is_authorized_for_club(club_name):
                return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원만 승급할 수 있습니다.'}), 403
            club_name = ctx['club_name']
            conn = get_db_connection()
            resolved_pid = resolve_player_id(conn, player_name, club_name=club_name, explicit_id=player_id, allow_history_lookup=True)
            member_chk = conn.execute(
                "SELECT id FROM players WHERE id = ? AND club = ?",
                (resolved_pid, club_name)
            ).fetchone() if resolved_pid else None
            conn.close()
            if not member_chk:
                return jsonify({'status': 'error', 'message': f"'{player_name}' 선수는 '{club_name}' 소속 정회원이 아니므로 수지를 변경할 수 없습니다."}), 403
            player_id = member_chk['id']

        result = promote_player(
            player_name,
            club_name,
            points=points,
            target_handicap=target_handicap,
            reason=reason,
            player_id=player_id
        )
        return jsonify(result)
    except Exception as e:
        return jsonify({'status': 'error', 'message': f'승급 처리 중 서버 오류가 발생했습니다: {str(e)}'}), 500


@player_bp.route('/api/players/revert_handicap', methods=['POST'])
@club_or_admin_required
def revert_handicap():
    try:
        from services.handicap_service import revert_player_handicap
        ctx = get_request_auth_context()
        data = request.get_json(silent=True) or {}
        player_name = (data.get('player_name') or '').strip()
        club_name = (data.get('club_name') or '').strip()
        player_id = data.get('player_id')

        if not player_name and not player_id:
            return jsonify({'status': 'error', 'message': '선수 이름이 누락되었습니다.'}), 400

        if ctx['role'] == 'club_admin':
            if club_name and not is_authorized_for_club(club_name):
                return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원의 승급만 취소할 수 있습니다.'}), 403
            club_name = ctx['club_name']
            conn = get_db_connection()
            resolved_pid = resolve_player_id(conn, player_name, club_name=club_name, explicit_id=player_id, allow_history_lookup=True)
            member_chk = conn.execute(
                "SELECT id FROM players WHERE id = ? AND club = ?",
                (resolved_pid, club_name)
            ).fetchone() if resolved_pid else None
            conn.close()
            if not member_chk:
                return jsonify({'status': 'error', 'message': f"'{player_name}' 선수는 '{club_name}' 소속 정회원이 아닙니다."}), 403
            player_id = member_chk['id']

        result = revert_player_handicap(player_name, club_name, player_id=player_id)
        return jsonify(result)
    except Exception as e:
        return jsonify({'status': 'error', 'message': f'승급 취소 중 서버 오류가 발생했습니다: {str(e)}'}), 500


@player_bp.route('/api/players/clear_handicap_history', methods=['POST'])
@club_or_admin_required
def clear_handicap_history():
    try:
        ctx = get_request_auth_context()
        data = request.get_json(silent=True) or {}
        player_name = (data.get('player_name') or '').strip()
        club_name = (data.get('club_name') or '').strip()
        player_id = data.get('player_id')

        if not player_name and not player_id:
            return jsonify({'status': 'error', 'message': '선수 이름이 지정되지 않았습니다.'}), 400

        if ctx['role'] == 'club_admin':
            if club_name and not is_authorized_for_club(club_name):
                return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원의 이력만 초기화할 수 있습니다.'}), 403
            club_name = ctx['club_name']

        conn = get_db_connection()
        bundle = get_player_identity_bundle(conn, player_name=player_name, club_name=club_name or None, player_id=player_id)
        pid = bundle['player_id']
        known_list = list(bundle['known_names'] or {player_name})

        if pid is not None:
            ph = ','.join(['?'] * len(known_list))
            if club_name and club_name != '소속없음':
                conn.execute(
                    f"DELETE FROM player_handicap_history WHERE player_id = ? OR (player_id IS NULL AND club_name = ? AND player_name IN ({ph}))",
                    [pid, club_name, *known_list]
                )
            else:
                conn.execute(
                    f"DELETE FROM player_handicap_history WHERE player_id = ? OR (player_id IS NULL AND player_name IN ({ph}))",
                    [pid, *known_list]
                )
        elif club_name and club_name != '소속없음':
            conn.execute(
                "DELETE FROM player_handicap_history WHERE player_name = ? AND club_name = ?",
                (player_name, club_name)
            )
        else:
            conn.execute(
                "DELETE FROM player_handicap_history WHERE player_name = ?",
                (player_name,)
            )
        conn.commit()
        conn.close()
        display_name = bundle['name'] or player_name
        return jsonify({'status': 'ok', 'message': f"'{display_name}' 선수의 승급 및 변경 이력이 모두 초기화되었습니다."})
    except Exception as e:
        return jsonify({'status': 'error', 'message': f'이력 초기화 중 서버 오류가 발생했습니다: {str(e)}'}), 500