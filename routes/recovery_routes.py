# routes/recovery_routes.py
# -*- coding: utf-8 -*-
"""비상복구 서버 스냅샷 · 기기 인계 (2027-01-01)

- 액션마다 전체 점수판 상태를 서버(club_live_tables.snapshot_json)에 저장해
  기기 교체·브라우저 종료·강제 로그아웃 후에도 새 기기에서 복원한다.
- 중복 로그인 차단(409) 시 새 기기는 인계 요청을 만들고, 기존 기기 승인
  또는 관리자/동호회 운영자 승인, 또는 기존 기기 무응답(60초) 시
  원자적으로 토큰을 교체해 로그인한다. 경기 상태는 건드리지 않는다.
- 강제 로그아웃(토큰 회수)과 경기 종료(라이브 finished·스냅샷 폐기)는
  별도 경로로 분리한다 (table_users 라우트 참조).
"""

import json
import secrets
import sqlite3
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request

from database import get_db_connection

try:
    from routes.auth.tokens import (
        club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        hash_token_for_storage,
        is_authorized_for_club,
        log_security_event,
        table_token_expiry_str,
        token_entry_matches,
    )
except ImportError:  # pragma: no cover
    from auth.tokens import (  # type: ignore
        club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        hash_token_for_storage,
        is_authorized_for_club,
        log_security_event,
        table_token_expiry_str,
        token_entry_matches,
    )

recovery_bp = Blueprint('recovery_bp', __name__)


def _validate_actor_scope(req, club_name, table_no):
    # 순환 import 방지: 호출 시점에 가져온다.
    from routes.match.common import _validate_actor_scope as _impl
    return _impl(req, club_name, table_no)

HANDOVER_NO_RESPONSE_SECONDS = 60
HANDOVER_REQUEST_TTL_SECONDS = 600
SNAPSHOT_MAX_BYTES = 512 * 1024


def _utc_now():
    return datetime.now(timezone.utc)


def _fmt(dt):
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def _parse(value):
    if not value:
        return None
    try:
        return datetime.strptime(str(value).strip(), '%Y-%m-%dT%H:%M:%SZ').replace(
            tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def _begin_immediate(conn):
    """쓰기 트랜잭션을 즉시 잡아 읽기-판정-쓰기 경합을 직렬화한다.
    호출자는 conn.close() 전에 commit 하거나, 조기 반환 시 close의 롤백에 맡긴다."""
    if conn.in_transaction:
        conn.commit()
    conn.isolation_level = None
    conn.execute('BEGIN IMMEDIATE')


def _norm(val):
    return unicodedata.normalize('NFC', str(val or '')).strip()


def ensure_recovery_schema(conn):
    """구 DB에서도 동작하도록 스냅샷/인계 스키마를 멱등하게 보강한다."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(club_live_tables)")}
    for name, decl in [
        ('snapshot_json', "TEXT DEFAULT ''"),
        ('snapshot_rev', 'INTEGER DEFAULT 0'),
        ('snapshot_updated_at', "TEXT DEFAULT ''"),
        ('match_session_id', "TEXT DEFAULT ''"),
    ]:
        if name not in cols:
            conn.execute(f"ALTER TABLE club_live_tables ADD COLUMN {name} {decl}")
    tcols = {r[1] for r in conn.execute("PRAGMA table_info(table_users)")}
    if 'last_seen_at' not in tcols:
        conn.execute("ALTER TABLE table_users ADD COLUMN last_seen_at TEXT DEFAULT NULL")
    conn.execute('''
        CREATE TABLE IF NOT EXISTS table_handover_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            club_name TEXT NOT NULL DEFAULT '',
            table_no INTEGER DEFAULT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            claim_token_hash TEXT NOT NULL DEFAULT '',
            requested_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            decided_by TEXT NOT NULL DEFAULT '',
            decided_at TEXT NOT NULL DEFAULT ''
        )
    ''')
    # 같은 계정에 pending 인계 요청은 최대 1개 (기존 중복이 있으면 인덱스 생략)
    try:
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_handover_one_pending "
            "ON table_handover_requests(user_id) WHERE status='pending'")
    except sqlite3.Error:
        pass


def device_last_seen_stale(last_seen_at, now=None, threshold=HANDOVER_NO_RESPONSE_SECONDS):
    """기존 기기 무응답 여부. 기록이 없으면(구버전 기기) stale로 보지 않는다.
    인계 요청 후에도 heartbeat가 없으면 claim 단계에서 자동 승인한다."""
    seen = _parse(last_seen_at)
    if seen is None:
        return False
    return ((_utc_now() if now is None else now) - seen).total_seconds() >= threshold


def create_handover_request(conn, t_user):
    """409 분기에서 호출. 기존 pending 요청은 새 claim 토큰으로 교체한다."""
    ensure_recovery_schema(conn)
    now = _utc_now()
    claim_token = secrets.token_urlsafe(32)
    expires = now + timedelta(seconds=HANDOVER_REQUEST_TTL_SECONDS)
    conn.execute(
        "UPDATE table_handover_requests SET status='superseded', decided_at=? "
        "WHERE user_id=? AND status='pending'",
        (_fmt(now), t_user['user_id']))
    insert_sql = (
        "INSERT INTO table_handover_requests "
        "(user_id, club_name, table_no, status, claim_token_hash, requested_at, expires_at) "
        "VALUES (?, ?, ?, 'pending', ?, ?, ?)")
    insert_args = (t_user['user_id'], t_user['club_name'], t_user['table_no'],
                   hash_token_for_storage(claim_token), _fmt(now), _fmt(expires))
    try:
        cur = conn.execute(insert_sql, insert_args)
    except sqlite3.IntegrityError:
        # 동시 로그인 경합: 먼저 들어간 pending을 교체하고 한 번 재시도한다.
        conn.execute(
            "UPDATE table_handover_requests SET status='superseded', decided_at=? "
            "WHERE user_id=? AND status='pending'",
            (_fmt(now), t_user['user_id']))
        cur = conn.execute(insert_sql, insert_args)
    return {
        'request_id': cur.lastrowid,
        'claim_token': claim_token,
        'expires_at': _fmt(expires),
        'auto_approve_after_seconds': HANDOVER_NO_RESPONSE_SECONDS,
    }


def pending_handover_for_user(conn, user_id):
    try:
        ensure_recovery_schema(conn)
        row = conn.execute(
            "SELECT * FROM table_handover_requests WHERE user_id=? AND status='pending' "
            "ORDER BY id DESC LIMIT 1", (user_id,)).fetchone()
    except sqlite3.OperationalError:
        return None
    if not row:
        return None
    if _parse(row['expires_at']) and _parse(row['expires_at']) < _utc_now():
        conn.execute(
            "UPDATE table_handover_requests SET status='expired', decided_at=? "
            "WHERE id=? AND status='pending'",
            (_fmt(_utc_now()), row['id']))
        conn.commit()
        return None
    return row


def snapshot_available(conn, club_name, table_no):
    try:
        ensure_recovery_schema(conn)
        row = conn.execute(
            "SELECT snapshot_rev FROM club_live_tables WHERE club_name=? AND table_no=? "
            "AND snapshot_json IS NOT NULL AND snapshot_json != ''",
            (club_name, table_no)).fetchone()
        return bool(row)
    except sqlite3.OperationalError:
        return False


def _issue_table_login(conn, t_user, reason):
    """기존 기기 토큰을 원자적으로 교체하고 로그인 응답 페이로드를 만든다.
    라이브 경기 상태·스냅샷은 건드리지 않는다."""
    new_token = str(uuid.uuid4())
    keys = t_user.keys()
    if 'session_token_expires_at' in keys:
        conn.execute(
            "UPDATE table_users SET session_token=?, session_token_expires_at=?, "
            "last_seen_at=? WHERE user_id=?",
            (hash_token_for_storage(new_token), table_token_expiry_str(),
             _fmt(_utc_now()), t_user['user_id']))
    else:
        conn.execute(
            "UPDATE table_users SET session_token=? WHERE user_id=?",
            (hash_token_for_storage(new_token), t_user['user_id']))
    log_security_event('table_handover_login', user_id=t_user['user_id'],
                       role='user', club_name=t_user['club_name'], reason=reason)
    return {
        'status': 'ok',
        'role': 'user',
        'user_id': t_user['user_id'],
        'session_token': new_token,
        'club_name': t_user['club_name'],
        'table_no': t_user['table_no'],
        'game_rule': t_user['game_rule'] or '2p_4ball_1cushion',
        'cushion_config': {
            'c3': t_user['c3_count'] if 'c3_count' in keys and t_user['c3_count'] is not None else 1,
            'free': t_user['free_count'] if 'free_count' in keys and t_user['free_count'] is not None else 0,
        },
        'handover': True,
        'handover_reason': reason,
        'snapshot_available': snapshot_available(conn, t_user['club_name'], t_user['table_no']),
    }


# =========================================================================
# 서버 스냅샷 저장/조회/폐기
# =========================================================================

@recovery_bp.route('/api/recovery/snapshot', methods=['POST'])
def save_snapshot():
    req = request.get_json(silent=True) or {}
    club_name = _norm(req.get('club_name'))
    try:
        table_no = int(req.get('table_no'))
    except (TypeError, ValueError):
        return jsonify({'status': 'error', 'message': '테이블 번호가 필요합니다.'}), 400
    err = _validate_actor_scope(req, club_name, table_no)
    if err:
        return err
    payload = req.get('payload')
    if not isinstance(payload, dict) or not isinstance(payload.get('sbState'), dict):
        return jsonify({'status': 'error', 'message': '스냅샷 형식이 올바르지 않습니다.'}), 400
    try:
        rev = int(req.get('rev') or 0)
    except (TypeError, ValueError):
        rev = 0
    session_id = str(req.get('match_session_id') or '')[:80]
    blob = json.dumps(payload, ensure_ascii=False)
    if len(blob.encode('utf-8')) > SNAPSHOT_MAX_BYTES:
        return jsonify({'status': 'error', 'message': '스냅샷이 너무 큽니다.'}), 413

    conn = get_db_connection()
    try:
        ensure_recovery_schema(conn)
        _begin_immediate(conn)
        row = conn.execute(
            "SELECT snapshot_json, snapshot_rev, match_session_id FROM club_live_tables "
            "WHERE club_name=? AND table_no=?", (club_name, table_no)).fetchone()
        if row:
            stored_rev = int(row['snapshot_rev'] or 0)
            row_session = row['match_session_id'] or ''
            cleared = not row['snapshot_json']
            if session_id and row_session and session_id == row_session:
                # 종료(clear)된 경기의 늦은 저장은 부활시키지 않는다.
                # 같은 경기에서는 오래된 기기의 늦은 쓰기(낮은 리비전)도 거부한다.
                if cleared or (rev and rev < stored_rev):
                    return jsonify({'status': 'stale', 'rev': stored_rev}), 409
                new_rev = max(rev, stored_rev)
            elif session_id and row_session:
                # 다른 세션: 종료 후 새 경기면 낮은 리비전부터 새로 시작하고,
                # 진행 중 스냅샷 교체는 리비전이 뒤처지지 않을 때만 허용한다.
                if not cleared and rev and rev < stored_rev:
                    return jsonify({'status': 'stale', 'rev': stored_rev}), 409
                new_rev = rev if cleared else max(rev, stored_rev)
            else:
                # 세션 정보 없는 구 클라이언트: 기존 리비전 판정 유지.
                if rev and rev < stored_rev:
                    return jsonify({'status': 'stale', 'rev': stored_rev}), 409
                new_rev = max(rev, stored_rev)
            conn.execute(
                "UPDATE club_live_tables SET snapshot_json=?, snapshot_rev=?, "
                "snapshot_updated_at=?, match_session_id=? WHERE club_name=? AND table_no=?",
                (blob, new_rev, _fmt(_utc_now()),
                 session_id or row_session, club_name, table_no))
            rev = new_rev
        else:
            players = payload.get('sbState', {}).get('players') or []
            p1 = (players[0].get('name') if players and isinstance(players[0], dict) else '') or '선수1'
            p2 = (players[1].get('name') if len(players) > 1 and isinstance(players[1], dict) else '') or '선수2'
            conn.execute(
                "INSERT INTO club_live_tables (club_name, table_no, p1_name, p2_name, "
                "p1_target, p2_target, status, snapshot_json, snapshot_rev, "
                "snapshot_updated_at, match_session_id) VALUES (?,?,?,?,?,?, 'playing', ?,?,?,?)",
                (club_name, table_no, str(p1)[:60], str(p2)[:60], 0, 0,
                 blob, rev, _fmt(_utc_now()), session_id))
        conn.commit()
        return jsonify({'status': 'ok', 'rev': rev})
    finally:
        conn.close()


@recovery_bp.route('/api/recovery/snapshot', methods=['GET'])
def get_snapshot():
    club_name = _norm(request.args.get('club_name'))
    try:
        table_no = int(request.args.get('table_no'))
    except (TypeError, ValueError):
        return jsonify({'status': 'error', 'message': '테이블 번호가 필요합니다.'}), 400
    err = _validate_actor_scope({}, club_name, table_no)
    if err:
        return err
    conn = get_db_connection()
    try:
        ensure_recovery_schema(conn)
        row = conn.execute(
            "SELECT snapshot_json, snapshot_rev, snapshot_updated_at, match_session_id, status "
            "FROM club_live_tables WHERE club_name=? AND table_no=?",
            (club_name, table_no)).fetchone()
        if not row or not row['snapshot_json']:
            return jsonify({'status': 'ok', 'snapshot': None})
        try:
            payload = json.loads(row['snapshot_json'])
        except (ValueError, TypeError):
            return jsonify({'status': 'ok', 'snapshot': None})
        return jsonify({
            'status': 'ok',
            'snapshot': payload,
            'rev': int(row['snapshot_rev'] or 0),
            'updated_at': row['snapshot_updated_at'],
            'match_session_id': row['match_session_id'],
            'live_status': row['status'],
        })
    finally:
        conn.close()


@recovery_bp.route('/api/recovery/snapshot/clear', methods=['POST'])
def clear_snapshot():
    """경기 종료 시에만 호출: 스냅샷 폐기(리비전은 올려 옛 쓰기 차단)."""
    req = request.get_json(silent=True) or {}
    club_name = _norm(req.get('club_name'))
    try:
        table_no = int(req.get('table_no'))
    except (TypeError, ValueError):
        return jsonify({'status': 'error', 'message': '테이블 번호가 필요합니다.'}), 400
    err = _validate_actor_scope(req, club_name, table_no)
    if err:
        return err
    conn = get_db_connection()
    try:
        ensure_recovery_schema(conn)
        _begin_immediate(conn)
        # match_session_id는 남겨 종료된 경기의 늦은 저장을 판별한다.
        conn.execute(
            "UPDATE club_live_tables SET snapshot_json='', snapshot_rev=snapshot_rev+1, "
            "snapshot_updated_at=? WHERE club_name=? AND table_no=?",
            (_fmt(_utc_now()), club_name, table_no))
        conn.commit()
        return jsonify({'status': 'ok'})
    finally:
        conn.close()


# =========================================================================
# 기기 인계: 새 기기 claim / 기존 기기 결정 / 관리자 결정
# =========================================================================

@recovery_bp.route('/api/recovery/handover/claim', methods=['POST'])
def handover_claim():
    req = request.get_json(silent=True) or {}
    try:
        request_id = int(req.get('request_id'))
    except (TypeError, ValueError):
        return jsonify({'status': 'error', 'message': '요청 번호가 필요합니다.'}), 400
    claim_token = str(req.get('claim_token') or '')
    conn = get_db_connection()
    try:
        ensure_recovery_schema(conn)
        _begin_immediate(conn)
        row = conn.execute(
            "SELECT * FROM table_handover_requests WHERE id=?", (request_id,)).fetchone()
        if not row or not token_entry_matches(row['claim_token_hash'], claim_token):
            return jsonify({'status': 'error', 'message': '인계 요청을 찾을 수 없습니다.'}), 404
        now = _utc_now()
        if row['status'] == 'pending' and _parse(row['expires_at']) and _parse(row['expires_at']) < now:
            conn.execute(
                "UPDATE table_handover_requests SET status='expired', decided_at=? "
                "WHERE id=? AND status='pending'",
                (_fmt(now), request_id))
            conn.commit()
            return jsonify({'status': 'expired',
                            'message': '인계 요청이 만료되었습니다. 다시 로그인해 주세요.'}), 410
        if row['status'] in ('rejected', 'expired', 'superseded', 'claimed'):
            return jsonify({'status': row['status'],
                            'message': '인계가 승인되지 않았습니다. 다시 로그인해 주세요.'}), 409

        t_user = conn.execute(
            "SELECT * FROM table_users WHERE user_id=?", (row['user_id'],)).fetchone()
        if not t_user:
            return jsonify({'status': 'error', 'message': '당구대 계정을 찾을 수 없습니다.'}), 404

        reason = None
        if row['status'] == 'approved':
            reason = row['decided_by'] or 'approved'
        elif row['status'] == 'pending':
            # 기존 기기 무응답: 요청 후 60초가 지났고 그 사이 heartbeat가
            # 없으면(기록 없음 포함) 자동 승인한다.
            requested = _parse(row['requested_at'])
            last_seen = _parse(t_user['last_seen_at']) if 'last_seen_at' in t_user.keys() else None
            waited = (now - requested).total_seconds() if requested else 0
            seen_after_request = bool(last_seen and requested and last_seen > requested)
            if waited >= HANDOVER_NO_RESPONSE_SECONDS and not seen_after_request:
                reason = 'no_response'
            else:
                return jsonify({
                    'status': 'pending',
                    'message': '기존 기기 또는 관리자 승인을 기다리는 중입니다.',
                    'waited_seconds': int(waited),
                    'auto_approve_after_seconds': HANDOVER_NO_RESPONSE_SECONDS,
                }), 202
        if reason is None:
            return jsonify({'status': row['status']}), 409

        # 조건부 전이가 성공한 claim만 토큰을 발급한다 (이중 claim 차단).
        cur = conn.execute(
            "UPDATE table_handover_requests SET status='claimed', decided_at=? "
            "WHERE id=? AND status IN ('approved', 'pending')",
            (_fmt(now), request_id))
        if cur.rowcount != 1:
            conn.rollback()
            return jsonify({'status': 'claimed',
                            'message': '이미 인계가 완료되었습니다. 다시 로그인해 주세요.'}), 409
        payload = _issue_table_login(conn, t_user, reason)
        conn.commit()
        return jsonify(payload)
    finally:
        conn.close()


@recovery_bp.route('/api/recovery/handover/device-decide', methods=['POST'])
def handover_device_decide():
    """기존 기기가 heartbeat로 받은 인계 요청을 승인/거절한다."""
    req = request.get_json(silent=True) or {}
    t_ctx = get_table_user_auth_context(req)
    if not t_ctx['valid']:
        return jsonify({'status': 'error', 'message': '세션이 유효하지 않습니다.'}), 401
    approve = bool(req.get('approve'))
    conn = get_db_connection()
    try:
        row = pending_handover_for_user(conn, t_ctx['user_id'])
        if not row:
            return jsonify({'status': 'error', 'message': '대기 중인 인계 요청이 없습니다.'}), 404
        _begin_immediate(conn)
        cur = conn.execute(
            "UPDATE table_handover_requests SET status=?, decided_by='device', decided_at=? "
            "WHERE id=? AND status='pending'",
            ('approved' if approve else 'rejected', _fmt(_utc_now()), row['id']))
        if cur.rowcount != 1:
            conn.rollback()
            return jsonify({'status': 'error', 'message': '이미 결정된 인계 요청입니다.'}), 409
        conn.commit()
        log_security_event('table_handover_device_decide', user_id=t_ctx['user_id'],
                           role='user', approve=approve)
        return jsonify({'status': 'ok', 'approved': approve})
    finally:
        conn.close()


@recovery_bp.route('/api/recovery/handover/pending', methods=['GET'])
@club_or_admin_required
def handover_pending_list():
    club_name = _norm(request.args.get('club_name'))
    conn = get_db_connection()
    try:
        ensure_recovery_schema(conn)
        rows = conn.execute(
            "SELECT id, user_id, club_name, table_no, requested_at, expires_at "
            "FROM table_handover_requests WHERE status='pending' ORDER BY id DESC").fetchall()
        out = []
        for r in rows:
            if club_name and _norm(r['club_name']) != club_name:
                continue
            if not is_authorized_for_club(r['club_name']):
                continue
            out.append({k: r[k] for k in r.keys()})
        return jsonify({'status': 'ok', 'pending': out})
    finally:
        conn.close()


@recovery_bp.route('/api/recovery/handover/<int:request_id>/decide', methods=['POST'])
@club_or_admin_required
def handover_admin_decide(request_id):
    req = request.get_json(silent=True) or {}
    approve = bool(req.get('approve'))
    conn = get_db_connection()
    try:
        ensure_recovery_schema(conn)
        _begin_immediate(conn)
        row = conn.execute(
            "SELECT * FROM table_handover_requests WHERE id=?", (request_id,)).fetchone()
        if not row or row['status'] != 'pending':
            return jsonify({'status': 'error', 'message': '대기 중인 인계 요청이 없습니다.'}), 404
        if _parse(row['expires_at']) and _parse(row['expires_at']) < _utc_now():
            conn.execute(
                "UPDATE table_handover_requests SET status='expired', decided_at=? "
                "WHERE id=? AND status='pending'",
                (_fmt(_utc_now()), request_id))
            conn.commit()
            return jsonify({'status': 'expired', 'message': '인계 요청이 만료되었습니다.'}), 410
        if not is_authorized_for_club(row['club_name']):
            return jsonify({'status': 'error',
                            'message': '본인 소속 동호회의 인계만 결정할 수 있습니다.'}), 403
        ctx = get_request_auth_context()
        cur = conn.execute(
            "UPDATE table_handover_requests SET status=?, decided_by=?, decided_at=? "
            "WHERE id=? AND status='pending'",
            ('approved' if approve else 'rejected',
             f"admin:{ctx.get('role') or 'admin'}", _fmt(_utc_now()), request_id))
        if cur.rowcount != 1:
            conn.rollback()
            return jsonify({'status': 'error', 'message': '이미 결정된 인계 요청입니다.'}), 409
        conn.commit()
        log_security_event('table_handover_admin_decide', user_id=row['user_id'],
                           role=ctx.get('role'), approve=approve)
        return jsonify({'status': 'ok', 'approved': approve})
    finally:
        conn.close()
