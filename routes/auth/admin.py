# routes/auth/admin.py
# -*- coding: utf-8 -*-
# routes/auth_routes.py(941줄)에서 분할: 관리자 관리·시스템 설정·초기화·DB 백업/복원. 로직 변경 없음.
from functools import wraps
from urllib.parse import unquote
from flask import Blueprint, request, jsonify, send_file, session, current_app
from database import get_db_connection, DB_PATH, init_db
import io
import os
import time
import uuid
import secrets
import sqlite3
import tempfile
import unicodedata
from datetime import datetime, timedelta, timezone
from werkzeug.security import generate_password_hash, check_password_hash

from . import auth_bp
from .tokens import (  # noqa: F401
    ADMIN_SESSION_TTL_HOURS,
    LOGIN_MAX_ATTEMPTS,
    LOGIN_LOCKOUT_SECONDS,
    _normalize_club_str,
    _get_client_ip,
    _check_login_rate_limit,
    _record_login_failure,
    _clear_login_failure,
    create_admin_session_token,
    revoke_admin_session_token,
    extract_admin_token,
    get_request_auth_context,
    get_table_user_auth_context,
    is_valid_table_user_request,
    is_valid_admin_request,
    is_authorized_for_club,
    admin_required,
    club_or_admin_required,
    table_or_club_or_admin_required,
    _is_table_duplicate_login_allowed,
)
from .tokens import new_password_error

@auth_bp.route('/api/system/admins', methods=['GET'])
@admin_required
def list_system_admins():
    """등록된 최고 시스템 관리자 목록 및 초기/기본 비밀번호 사용 여부 조회 API"""
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT admin_id, password, COALESCE(must_change_password, 0) AS must_change_password "
            "FROM admins ORDER BY admin_id ASC"
        ).fetchall()
    except sqlite3.OperationalError:
        rows = conn.execute("SELECT admin_id, password FROM admins ORDER BY admin_id ASC").fetchall()
    conn.close()

    admins_list = []
    for r in rows:
        pwd_val = r['password'] or ''
        is_default = False
        if pwd_val.startswith('pbkdf2:') or pwd_val.startswith('scrypt:'):
            is_default = check_password_hash(pwd_val, '1234')
        else:
            is_default = (pwd_val == '1234')
        must_change_flag = r['must_change_password'] if 'must_change_password' in r.keys() else 0
        admins_list.append({
            "admin_id": r['admin_id'],
            "is_default_password": is_default,
            # 초기 비밀번호(무작위) 사용 중이거나 알려진 기본값이면 True.
            "must_change_password": bool(must_change_flag or is_default),
            "must_change": bool(must_change_flag or is_default)
        })

    return jsonify({"status": "ok", "admins": admins_list})


@auth_bp.route('/api/system/admins/<admin_id>', methods=['DELETE'])
@admin_required
def delete_system_admin(admin_id):
    """최고 시스템 관리자 계정 삭제 API (최소 1개 계정은 유지)"""
    target_id = (admin_id or '').strip()
    if not target_id:
        return jsonify({"status": "error", "message": "삭제할 관리자 ID가 필요합니다."}), 400

    conn = get_db_connection()
    cnt = conn.execute("SELECT COUNT(*) AS cnt FROM admins").fetchone()['cnt']
    if cnt <= 1:
        conn.close()
        return jsonify({"status": "error", "message": "최소 1개의 시스템 관리자 계정은 남겨두어야 합니다."}), 400

    target_row = conn.execute("SELECT admin_id FROM admins WHERE admin_id = ?", (target_id,)).fetchone()
    if not target_row:
        conn.close()
        return jsonify({"status": "error", "message": "해당 관리자 계정을 찾을 수 없습니다."}), 404

    conn.execute("DELETE FROM admins WHERE admin_id = ?", (target_id,))
    conn.execute("DELETE FROM admin_sessions WHERE admin_id = ? AND role = 'admin'", (target_id,))
    conn.commit()
    conn.close()

    return jsonify({"status": "ok", "message": f"'{target_id}' 관리자 계정이 삭제되었습니다."})


@auth_bp.route('/api/system/admin/update', methods=['POST'])
@admin_required
def update_system_admin():
    """시스템 관리자 계정 ID 및 비밀번호 추가/변경 API (시스템 관리자 인증 필수)"""
    req = request.get_json(force=True)
    new_id = req.get('admin_id', '').strip()
    new_pwd = req.get('admin_password', '').strip()

    if not new_id or not new_pwd:
        return jsonify({"status": "error", "message": "관리자 ID와 비밀번호를 모두 입력하세요."}), 400

    pwd_error = new_password_error(new_pwd)
    if pwd_error:
        return jsonify({"status": "error", "message": pwd_error}), 400

    new_pwd_hash = generate_password_hash(new_pwd)

    conn = get_db_connection()
    try:
        # 비밀번호를 변경했으므로 초기/기본 비밀번호 변경 필요 플래그를 해제한다.
        conn.execute(
            "INSERT OR REPLACE INTO admins (admin_id, password, must_change_password) VALUES (?, ?, 0)",
            (new_id, new_pwd_hash)
        )
    except sqlite3.OperationalError:
        conn.execute("INSERT OR REPLACE INTO admins (admin_id, password) VALUES (?, ?)", (new_id, new_pwd_hash))
    if new_id in ('admin', 'jungjg'):
        conn.execute("INSERT OR REPLACE INTO system_config (key, value) VALUES ('admin_password', ?)", (new_pwd_hash,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@auth_bp.route('/api/system_config', methods=['GET', 'POST'])
@auth_bp.route('/api/system/config', methods=['GET', 'POST'])
def handle_system_config():
    """
    시스템 환경설정 조회(GET: 전체 클라이언트 허용) 및 저장(POST: 시스템 관리자 인증 필수)
    - 민감 내부 키(flask_secret_key, admin_password, gemini_api_key, remote_adjust_sync:*)는 GET 응답에서 제외합니다.
    """
    if request.method == 'GET':
        conn = get_db_connection()
        rows = conn.execute("SELECT key, value FROM system_config").fetchall()
        conn.close()
        hidden_keys = {'flask_secret_key', 'admin_password', 'gemini_api_key'}
        cfg = {
            r['key']: r['value']
            for r in rows
            if r['key'] not in hidden_keys and not str(r['key']).startswith('remote_adjust_sync:')
        }
        return jsonify(cfg)

    if not is_valid_admin_request():
        return jsonify({
            "status": "error",
            "message": "시스템 관리자 인증이 필요하거나 세션이 만료되었습니다. 다시 로그인해주세요."
        }), 401

    req = request.get_json(force=True)
    conn = get_db_connection()
    for k, v in req.items():
        if k in ('flask_secret_key', 'gemini_api_key') or str(k).startswith('remote_adjust_sync:'):
            continue
        conn.execute("INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)", (k, str(v)))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@auth_bp.route('/api/admin/reset_all', methods=['POST'])
@auth_bp.route('/api/reset_all', methods=['POST'])
@admin_required
def reset_all_data():
    """전체 데이터 초기화 (모든 선수, 전적, 계정, 출석·회비·영수증 품목 데이터, 운영자 세션 및 영수증 이미지 삭제 후 기본 동호회 생성 - 시스템 관리자 인증 필수)"""
    conn = get_db_connection()
    conn.execute('DELETE FROM players')
    conn.execute('DELETE FROM clubs')
    conn.execute('DELETE FROM table_users')
    conn.execute('DELETE FROM tournament_state')
    conn.execute('DELETE FROM club_match_history')
    conn.execute('DELETE FROM club_live_tables')
    conn.execute('DELETE FROM match_detailed_history')
    conn.execute('DELETE FROM special_users')
    conn.execute('DELETE FROM player_handicap_history')
    for extra_tbl in (
        'player_name_history',
        'club_attendance',
        'club_meeting_dates',
        'club_fee_ledger_items',
        'club_fee_ledger',
    ):
        try:
            conn.execute(f'DELETE FROM {extra_tbl}')
        except sqlite3.OperationalError:
            pass
    try:
        conn.execute("DELETE FROM admin_sessions WHERE role = 'club_admin'")
    except sqlite3.OperationalError:
        pass
    try:
        conn.execute("DELETE FROM system_config WHERE key LIKE 'remote_adjust_sync:%'")
    except sqlite3.OperationalError:
        pass
    conn.execute("INSERT OR IGNORE INTO clubs (name) VALUES ('광주당구모임')")
    conn.commit()
    conn.close()

    # 주의: 이 파일이 routes/auth/admin.py로 이동하면서 한 단계 깊어졌으므로
    # 원래 routes/auth_routes.py에서와 같은 프로젝트 루트를 얻으려면 dirname을 한 번 더 적용한다.
    project_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    for receipts_dir in (
        os.path.join(project_root, 'uploads', 'receipts'),
        os.path.join(project_root, 'static', 'uploads', 'receipts'),
    ):
        if os.path.isdir(receipts_dir):
            for fname in os.listdir(receipts_dir):
                fpath = os.path.join(receipts_dir, fname)
                if os.path.isfile(fpath):
                    try:
                        os.remove(fpath)
                    except OSError:
                        pass

    return jsonify({"status": "ok"})


@auth_bp.route('/api/admin/backup_db', methods=['GET'])
@auth_bp.route('/api/backup', methods=['GET'])
@admin_required
def backup_db():
    """WAL 모드에서도 최신 쓰기 유실 없이 일관된 billiards.db 스냅샷을 생성하여 다운로드하는 API (시스템 관리자 인증 필수)"""
    utc_now = datetime.now(timezone.utc)
    kst_now = utc_now.astimezone(timezone(timedelta(hours=9))).strftime('%Y%m%d_%H%M%S')
    filename = f"billiards_backup_{kst_now}.db"

    with tempfile.TemporaryDirectory() as tmp_dir:
        snapshot_path = os.path.join(tmp_dir, 'snapshot.db')
        src_conn = sqlite3.connect(DB_PATH, timeout=15.0)
        dst_conn = sqlite3.connect(snapshot_path)
        try:
            src_conn.backup(dst_conn)
        finally:
            dst_conn.close()
            src_conn.close()

        with open(snapshot_path, 'rb') as sf:
            db_bytes = sf.read()

    return send_file(
        io.BytesIO(db_bytes),
        mimetype='application/x-sqlite3',
        as_attachment=True,
        download_name=filename
    )


@auth_bp.route('/api/admin/restore_db', methods=['POST'])
@auth_bp.route('/api/restore', methods=['POST'])
@admin_required
def restore_db():
    """업로드된 .db 파일 헤더·필수 테이블·무결성 검증 후 WAL 정리 및 원자적 DB 복원 API (시스템 관리자 인증 필수)"""
    file = request.files.get('db_file') or request.files.get('backup_file')
    if not file:
        return jsonify({"status": "error", "message": "파일이 전송되지 않았습니다."}), 400

    if not file.filename.lower().endswith('.db'):
        return jsonify({"status": "error", "message": "올바른 .db 파일이 아닙니다."}), 400

    temp_path = f"{DB_PATH}.restore_temp_{os.getpid()}"
    file.save(temp_path)

    try:
        with open(temp_path, 'rb') as hf:
            header = hf.read(16)
        if header != b'SQLite format 3\x00':
            if os.path.exists(temp_path):
                os.remove(temp_path)
            return jsonify({"status": "error", "message": "유효한 SQLite 데이터베이스 파일이 아닙니다."}), 400

        test_conn = sqlite3.connect(temp_path)
        cur = test_conn.cursor()
        integrity_row = cur.execute("PRAGMA integrity_check").fetchone()
        if not integrity_row or integrity_row[0] != 'ok':
            test_conn.close()
            if os.path.exists(temp_path):
                os.remove(temp_path)
            return jsonify({"status": "error", "message": "손상된 SQLite 데이터베이스 파일입니다."}), 400

        cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
        tables = [t[0] for t in cur.fetchall()]
        test_conn.close()

        required = ['admins', 'clubs', 'players', 'table_users']
        for r in required:
            if r not in tables:
                if os.path.exists(temp_path):
                    os.remove(temp_path)
                return jsonify({"status": "error", "message": f"필수 테이블({r})이 없는 비정상 DB 파일입니다."}), 400

        for suffix in ('-wal', '-shm'):
            wal_path = DB_PATH + suffix
            if os.path.exists(wal_path):
                try:
                    os.remove(wal_path)
                except OSError:
                    pass

        os.replace(temp_path, DB_PATH)
        init_db()

        return jsonify({"status": "ok"})
    except Exception as e:
        if os.path.exists(temp_path):
            os.remove(temp_path)
        return jsonify({"status": "error", "message": f"DB 복원 실패: {str(e)}"}), 500
