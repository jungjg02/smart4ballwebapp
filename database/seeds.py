# database/seeds.py
# -*- coding: utf-8 -*-
# 원본 database.py의 init_db()에서 분할. 기본 데이터 시드(관리자 계정,
# 시스템 기본 환경설정, 기본 동호회). initial_admin_password.txt 경로는
# ADAPTED: 원본 database.py 기준 프로젝트 루트를 유지하도록 한 단계 더 올라간다.

import os
import secrets
from werkzeug.security import generate_password_hash


def seed_initial_data(cursor):
    """기본 데이터(관리자 계정·시스템 설정·기본 동호회)를 시드합니다.
    (원본 init_db()의 시드 부분. INSERT OR IGNORE라 기존 DB에는 영향 없음)"""
    if cursor.execute("SELECT COUNT(*) AS cnt FROM admins").fetchone()['cnt'] == 0:
        # 알려진 기본 비밀번호('1234' 등)를 쓰지 않는다. 최초 1회만 무작위 초기
        # 비밀번호를 생성해 해시로 저장하고, 평문은 관리자만 읽을 수 있는 파일에
        # 남긴다. 로그인 후 반드시 변경할 것. (기존 DB에는 영향 없음)
        initial_pwd = secrets.token_urlsafe(12)
        initial_pwd_hash = generate_password_hash(initial_pwd)
        # must_change_password=1: 로그인 응답에 변경 필요 신호를 싣기 위함.
        # 두 계정이 같은 초기 비밀번호를 공유하므로, 한쪽만 변경하면 다른
        # 쪽은 여전히 초기 비밀번호 상태로 남는다 (플래그도 계정별로 유지).
        cursor.execute("INSERT OR IGNORE INTO admins (admin_id, password, must_change_password) VALUES ('admin', ?, 1)", (initial_pwd_hash,))
        cursor.execute("INSERT OR IGNORE INTO admins (admin_id, password, must_change_password) VALUES ('jungjg', ?, 1)", (initial_pwd_hash,))
        try:
            _init_pw_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'initial_admin_password.txt')
            with open(_init_pw_path, 'w', encoding='utf-8') as _f:
                _f.write('초기 시스템 관리자 비밀번호 (admin / jungjg 공용): ' + initial_pwd + '\n로그인 후 반드시 변경하세요. 변경 후 이 파일을 삭제하세요.\n')
            os.chmod(_init_pw_path, 0o600)
        except OSError:
            pass
        print('[4ball] 초기 관리자 비밀번호를 initial_admin_password.txt 파일에 생성했습니다. 로그인 후 반드시 변경하세요.', flush=True)

    for k, v in [
        ('admin_id', 'admin'),
        ('flask_secret_key', secrets.token_hex(32)),
        ('voice_dialect', 'standard'),
        ('sim_test_visible', 'hide'),
        ('foul_floor_zero', 'false'),
        ('inactivity_timeout_minutes', '10'),
        ('bracket_tab_visible', 'show'),
        ('allow_table_duplicate_login', 'false'),
    ]:
        cursor.execute("INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)", (k, v))

    cursor.execute("INSERT OR IGNORE INTO clubs (name, default_fee, attendance_enabled, fee_enabled) VALUES ('광주당구모임', 10000, 1, 1)")
