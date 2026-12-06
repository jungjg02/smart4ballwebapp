# routes/live_sync_routes.py  [신규 2026-11-28: 기능 2 - 실시간 동기화(SSE)]
# -*- coding: utf-8 -*-
"""
라이브 점수판을 폴링(3초마다 전체 조회)에서 서버 푸시(SSE)로 바꾼다.

문제: TV 모니터(tv_monitor.html)는 fetchLiveTables를 3초마다,
extras를 5초마다, 규칙을 15초마다 부른다. 두 단말이 동시에 치면
늦게 온 쪽이 먼저 온 점수를 덮을 수 있고, 바뀐 게 없어도 계속 조회한다.
club_live_tables에는 updated_at 컬럼이 없어서, 이 모듈은
'점수·이닝·턴·상태 전체 내용의 해시'가 바뀔 때만 이벤트를 보낸다.

연동 (app.py에 2줄):
    from routes.live_sync_routes import live_sync_bp
    app.register_blueprint(live_sync_bp)

엔드포인트:
    GET /api/live/stream/<club_name>   (text/event-stream)
        event: live-update   data: {"tables": [...], "hash": "...", "at": "..."}
        event: heartbeat     data: {"at": "..."}   (15초마다, 연결 유지용)
        처음 연결되면 현재 상태를 즉시 1회 보낸다.
    인증: 기존 get_live_tables와 동일하게, 로그인 없이 볼 수 있고
    club_admin은 본인 동호회만 볼 수 있다. EventSource는 커스텀
    헤더를 못 보내므로, 관리자 판별은 Flask 세션·쿠키에 의존한다.

클라이언트는 static/js/live_sync.js를 쓴다. SSE가 안 되면
기존 3초 폴링으로 자동 폴백한다.
"""
import hashlib
import json
import time
from datetime import datetime

from flask import Blueprint, Response, jsonify, stream_with_context

from database import get_db_connection
from routes.auth_routes import get_request_auth_context, is_authorized_for_club

live_sync_bp = Blueprint('live_sync_bp', __name__)

_POLL_SECONDS = 2
_HEARTBEAT_SECONDS = 15
_MAX_STREAM_SECONDS = 600  # 10분마다 클라이언트가 재연결한다 (리소스 누수 방지)


def _clean_club_name(club_name):
    return (club_name or '').strip()


def _snapshot(club_name):
    """현재 진행 중인 테이블 + 최근 경기 기록 수를 읽어 해시를 만든다."""
    conn = get_db_connection()
    try:
        tables = conn.execute(
            "SELECT * FROM club_live_tables "
            "WHERE TRIM(club_name) = ? AND status = 'playing' ORDER BY table_no ASC",
            (club_name,),
        ).fetchall()
        history = conn.execute(
            "SELECT COUNT(*) AS cnt, COALESCE(MAX(id), 0) AS max_id "
            "FROM club_match_history WHERE TRIM(club_name) = ?",
            (club_name,),
        ).fetchone()
    finally:
        conn.close()
    payload_tables = []
    for t in tables:
        d = dict(t)
        d['game_rule'] = d.get('game_rule') or '2p_4ball_1cushion'
        payload_tables.append(d)
    fingerprint = json.dumps(
        {'tables': payload_tables, 'history_cnt': history['cnt'], 'history_max': history['max_id']},
        ensure_ascii=False, sort_keys=True, default=str,
    )
    digest = hashlib.sha256(fingerprint.encode('utf-8')).hexdigest()
    return payload_tables, digest


def _sse_event(event, data):
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@live_sync_bp.route('/api/live/stream/<club_name>', methods=['GET'])
def live_stream(club_name):
    club_name = _clean_club_name(club_name)
    if not club_name:
        return jsonify({'status': 'error', 'message': '동호회명이 필요합니다.'}), 400

    ctx = get_request_auth_context()
    if ctx['valid'] and ctx['role'] == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({'status': 'error', 'message': '타 동호회의 실시간 테이블을 조회할 수 없습니다.'}), 403

    def generate():
        last_hash = None
        last_beat = time.monotonic()
        started = time.monotonic()
        try:
            while time.monotonic() - started < _MAX_STREAM_SECONDS:
                tables, digest = _snapshot(club_name)
                if digest != last_hash:
                    last_hash = digest
                    yield _sse_event('live-update', {
                        'tables': tables,
                        'hash': digest,
                        'at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                    })
                if time.monotonic() - last_beat >= _HEARTBEAT_SECONDS:
                    last_beat = time.monotonic()
                    yield _sse_event('heartbeat', {
                        'at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                    })
                time.sleep(_POLL_SECONDS)
        except GeneratorExit:
            return
        except Exception as e:  # noqa: BLE001 - 스트림 중 DB 오류는 이벤트로 알리고 종료
            yield _sse_event('error', {'message': f'스트림 오류: {e}'})

    return Response(
        stream_with_context(generate()),
        mimetype='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
            'Connection': 'keep-alive',
        },
    )
