# routes/player/analytics.py
# -*- coding: utf-8 -*-
# 선수 상세 경기력 분석 및 1:1 맞대결(Head-to-Head) API
# (원 routes/player_routes.py에서 이동, 로직 변경 없음)

from flask import request, jsonify
from services.match_service import (
    get_player_detailed_analytics,
    get_head_to_head_analytics
)

from . import player_bp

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
