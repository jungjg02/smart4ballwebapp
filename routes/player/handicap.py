# routes/player/handicap.py
# -*- coding: utf-8 -*-
# 수지 이력·이름 변경 이력 조회, 수지 승급/원복 및 이력 초기화 API
# (원 routes/player_routes.py에서 이동, 로직 변경 없음)

from flask import request, jsonify
from database import (
    get_db_connection,
    resolve_player_id,
    get_player_identity_bundle
)
from services.handicap_service import (
    get_player_handicap_history,
    get_player_name_history
)

from . import player_bp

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