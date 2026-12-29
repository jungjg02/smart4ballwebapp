# routes/club/special_users.py
# -*- coding: utf-8 -*-
"""특수목적 사용자 관리 API & TV 모니터링 뷰 — 원본 routes/club_routes.py §3에서 이동 (로직 변경 없음)."""

from flask import request, jsonify, render_template, session, redirect, url_for
from database import get_db_connection
import sqlite3
from werkzeug.security import generate_password_hash

from routes.club import club_bp

try:
    from routes.auth_routes import admin_required
except ImportError:
    from auth_routes import admin_required

# =========================================================================
# 3. 특수목적 사용자 관리 API & TV 모니터링 뷰
# =========================================================================

@club_bp.route('/api/special_users', methods=['GET'])
@admin_required
def get_special_users():
    """특수목적 계정 목록 조회 API (시스템 관리자 인증 필수)"""
    conn = get_db_connection()
    users = conn.execute("SELECT id, user_id, club_name, purpose, description FROM special_users ORDER BY id ASC").fetchall()
    conn.close()
    return jsonify([dict(u) for u in users])


@club_bp.route('/api/special_users', methods=['POST'])
@club_bp.route('/api/special_users/add', methods=['POST'])
@admin_required
def add_special_user():
    """특수목적 계정 추가 API (시스템 관리자 인증 필수)"""
    req = request.get_json(force=True)
    user_id = req.get('user_id', '').strip()
    password = req.get('password', '').strip()
    club_name = req.get('club_name', '광주당구모임').strip()
    purpose = req.get('purpose', 'club_admin').strip()
    if purpose not in ('club_admin', 'tv_monitor'):
        purpose = 'tv_monitor'
    description = req.get('description', '').strip()

    if password and len(password) < 8:
        return jsonify({"status": "error", "message": "비밀번호는 8자 이상이어야 합니다."}), 400
    if not user_id or not password:
        return jsonify({"status": "error", "message": "아이디와 비밀번호를 모두 입력하세요."}), 400

    pwd_hash = generate_password_hash(password)

    conn = get_db_connection()
    try:
        conn.execute('''
            INSERT INTO special_users (user_id, password, club_name, purpose, description)
            VALUES (?, ?, ?, ?, ?)
        ''', (user_id, pwd_hash, club_name, purpose, description))
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"status": "error", "message": "이미 존재하는 아이디입니다."}), 400
    conn.close()

    return jsonify({"status": "ok"})


@club_bp.route('/api/special_users/<int:user_id>', methods=['PUT'])
@club_bp.route('/api/special_users/update/<int:user_id>', methods=['POST'])
@admin_required
def update_special_user(user_id):
    """특수목적 계정 수정 API (시스템 관리자 인증 필수)"""
    req = request.get_json(force=True)
    club_name = req.get('club_name', '광주당구모임').strip()
    purpose = req.get('purpose', 'tv_monitor').strip()
    if purpose not in ('club_admin', 'tv_monitor'):
        purpose = 'tv_monitor'
    description = req.get('description', '').strip()
    password = req.get('password', '').strip()

    conn = get_db_connection()
    old_row = conn.execute("SELECT user_id FROM special_users WHERE id = ?", (user_id,)).fetchone()
    if not old_row:
        conn.close()
        return jsonify({"status": "error", "message": "특수목적 계정을 찾을 수 없습니다."}), 404

    try:
        if password and len(password) < 8:
            return jsonify({"status": "error", "message": "비밀번호는 8자 이상이어야 합니다."}), 400
        if password:
            pwd_hash = generate_password_hash(password)
            conn.execute('''
                UPDATE special_users
                SET club_name = ?, purpose = ?, description = ?, password = ?
                WHERE id = ?
            ''', (club_name, purpose, description, pwd_hash, user_id))
        else:
            conn.execute('''
                UPDATE special_users
                SET club_name = ?, purpose = ?, description = ?
                WHERE id = ?
            ''', (club_name, purpose, description, user_id))

        try:
            if purpose == 'club_admin':
                conn.execute(
                    "UPDATE admin_sessions SET club_name = ? WHERE admin_id = ? AND role = 'club_admin'",
                    (club_name, old_row['user_id'])
                )
            else:
                conn.execute(
                    "DELETE FROM admin_sessions WHERE admin_id = ? AND role = 'club_admin'",
                    (old_row['user_id'],)
                )
        except sqlite3.OperationalError:
            pass

        conn.commit()
    except Exception as e:
        conn.close()
        return jsonify({"status": "error", "message": str(e)}), 400
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/api/special_users/<int:user_id>', methods=['DELETE'])
@admin_required
def delete_special_user(user_id):
    """특수목적 계정 삭제 API (시스템 관리자 인증 필수)"""
    conn = get_db_connection()
    old_row = conn.execute("SELECT user_id FROM special_users WHERE id = ?", (user_id,)).fetchone()
    conn.execute('DELETE FROM special_users WHERE id = ?', (user_id,))
    if old_row:
        try:
            conn.execute(
                "DELETE FROM admin_sessions WHERE admin_id = ? AND role = 'club_admin'",
                (old_row['user_id'],)
            )
        except sqlite3.OperationalError:
            pass
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})


@club_bp.route('/tv_monitor')
@club_bp.route('/tv_monitor/<club_name>')
def tv_monitor_view(club_name=None):
    """안드로이드 TV 및 대형 모니터 전용 실시간 멀티 테이블 모니터링 뷰 라우트"""
    sess_role = (session.get('role') or '').strip()
    sess_club = (session.get('club_name') or '').strip()
    if sess_role in ('club_admin', 'special') and sess_club:
        if club_name != sess_club:
            return redirect(url_for('club_bp.tv_monitor_view', club_name=sess_club))
    return render_template('tv_monitor.html', club_name=club_name)
