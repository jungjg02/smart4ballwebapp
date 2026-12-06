# services/audit_log.py  [신규 2026-11-28: 기능 4 - 감사 로그]
# -*- coding: utf-8 -*-
"""
누가, 언제, 무엇을 바꿨는지 남긴다.

지금은 경기·수지·회비 변경이 recordAction 텍스트로만 남고,
'누가' 바꿨는지는 거의 안 남는다. 이 모듈은 audit_log 테이블에
행위자·역할·행위·대상·전후 값을 구조화해서 저장한다.

연동 (app.py에 2줄):
    from services.audit_log import audit_bp
    app.register_blueprint(audit_bp)

엔드포인트 (관리자 전용):
    GET /api/system/audit_log?limit=100&action=&actor=
        최근 감사 로그 조회. action/actor로 필터 가능.

코드에서 기록하는 방법 (바꾼 곳마다 1줄):
    from services.audit_log import log_audit_for_request
    log_audit_for_request(
        action='match.save', target_type='match',
        target_id=str(match_id),
        before={'score': '10:8'}, after={'score': '12:8'},
    )
    # before/after는 JSON으로 저장된다. 비밀번호·토큰 같은 민감값은
    # 절대 넣지 않는다 (이 모듈도 저장 전에 키를 검사하지 않으니,
    # 호출하는 쪽에서 넣지 않는 것이 규칙이다).
"""
import json
from datetime import datetime

from flask import Blueprint, jsonify, request

from database import get_db_connection
from routes.auth_routes import admin_required, get_request_auth_context

audit_bp = Blueprint('audit_bp', __name__)

_SENSITIVE_KEYS = {'password', 'pwd', 'token', 'session_token', 'secret'}


def _clean_json_value(value):
    """민감 키를 제거한 뒤 JSON 문자열로 만든다. 실패하면 str로 폴백."""
    if value is None:
        return None
    if isinstance(value, dict):
        cleaned = {k: v for k, v in value.items() if k.lower() not in _SENSITIVE_KEYS}
        return json.dumps(cleaned, ensure_ascii=False, default=str)
    return json.dumps(value, ensure_ascii=False, default=str)


def ensure_audit_log_table(conn):
    conn.execute('''
        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            actor TEXT NOT NULL DEFAULT '',
            role TEXT NOT NULL DEFAULT '',
            action TEXT NOT NULL,
            target_type TEXT NOT NULL DEFAULT '',
            target_id TEXT NOT NULL DEFAULT '',
            before_json TEXT,
            after_json TEXT
        )
    ''')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action)')


def log_audit(conn, actor, role, action, target_type='', target_id='',
              before=None, after=None):
    """이미 열린 DB 연결에 감사 로그 1행을 남긴다. 커밋은 호출자가 한다."""
    if not action:
        return None
    ensure_audit_log_table(conn)
    cur = conn.execute('''
        INSERT INTO audit_log
            (created_at, actor, role, action, target_type, target_id, before_json, after_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ''', (
        datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        str(actor or ''), str(role or ''), str(action),
        str(target_type or ''), str(target_id or ''),
        _clean_json_value(before), _clean_json_value(after),
    ))
    return cur.lastrowid


def log_audit_for_request(action, target_type='', target_id='', before=None, after=None):
    """현재 요청의 인증 컨텍스트를 행위자로 삼아 감사 로그를 남긴다.
    인증이 안 된 요청이면 actor를 'anonymous'로 남긴다. 실패해도
    원래 작업을 망치면 안 되므로, 오류는 삼키고 None을 반환한다."""
    try:
        ctx = get_request_auth_context()
        actor = ctx.get('user_id') or 'anonymous'
        role = ctx.get('role') or ''
        conn = get_db_connection()
        try:
            row_id = log_audit(conn, actor, role, action, target_type, target_id, before, after)
            conn.commit()
            return row_id
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - 감사 로그 실패가 본 작업을 망치면 안 된다
        return None


def get_audit_log(limit=100, action=None, actor=None):
    """최근 감사 로그를 조회한다. limit은 1~500으로 제한한다."""
    limit = max(1, min(500, int(limit or 100)))
    conn = get_db_connection()
    try:
        ensure_audit_log_table(conn)
        sql = 'SELECT * FROM audit_log WHERE 1 = 1'
        params = []
        if action:
            sql += ' AND action = ?'
            params.append(action)
        if actor:
            sql += ' AND actor = ?'
            params.append(actor)
        sql += ' ORDER BY id DESC LIMIT ?'
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@audit_bp.route('/api/system/audit_log', methods=['GET'])
@admin_required
def list_audit_log():
    limit = request.args.get('limit', '100')
    try:
        limit = int(limit)
    except ValueError:
        limit = 100
    rows = get_audit_log(
        limit=limit,
        action=request.args.get('action') or None,
        actor=request.args.get('actor') or None,
    )
    return jsonify({'status': 'ok', 'count': len(rows), 'logs': rows})
