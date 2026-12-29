# database/migrations.py
# -*- coding: utf-8 -*-
# 원본 database.py에서 분할. 1회성 데이터 마이그레이션.

import hashlib
import sqlite3
from werkzeug.security import generate_password_hash, check_password_hash

from .identity import is_non_member_or_group_label


def _ensure_player_is_active_column(cursor):
    """players.is_active(탈퇴 플래그) 컬럼을 기존 DB에 추가합니다 (1회성 마이그레이션).

    ALTER TABLE ADD COLUMN ... DEFAULT 1 이므로 기존 행은 모두 1(활동)로
    채워집니다. 이미 컬럼이 있으면 OperationalError를 무시합니다.
    NULL이 남아 있는 행이 있으면 1로 보정합니다.
    """
    try:
        cursor.execute("ALTER TABLE players ADD COLUMN is_active INTEGER DEFAULT 1")
    except sqlite3.OperationalError:
        pass
    try:
        cursor.execute("UPDATE players SET is_active = 1 WHERE is_active IS NULL")
    except sqlite3.OperationalError:
        pass


def _backfill_player_ids_once(cursor):
    """기존 저장 데이터(출석부·전적·수지이력)에 고유 회원번호(player_id)를 최초 1회 자동 매핑합니다. (당시 이름 유지)"""
    if cursor.execute("SELECT 1 FROM system_config WHERE key = 'player_id_backfill_v1' AND value = 'done'").fetchone():
        return

    p_rows = cursor.execute("SELECT id, TRIM(name) AS name, TRIM(COALESCE(club, '')) AS club FROM players").fetchall()
    by_club = {(r['club'], r['name']): int(r['id']) for r in p_rows if r['name']}
    counts = {}
    for r in p_rows:
        if r['name']:
            counts[r['name']] = counts.get(r['name'], 0) + 1
    by_unique = {r['name']: int(r['id']) for r in p_rows if counts.get(r['name']) == 1}

    def _lookup_pid(nm, cl):
        clean_nm = str(nm or '').strip()
        if is_non_member_or_group_label(clean_nm):
            return None
        return by_club.get((str(cl or '').strip(), clean_nm)) or by_unique.get(clean_nm)

    for tbl in ('player_handicap_history', 'club_attendance'):
        rows = cursor.execute(f"SELECT id, player_name, club_name FROM {tbl} WHERE player_id IS NULL").fetchall()
        updates = [(pid, r['id']) for r in rows if (pid := _lookup_pid(r['player_name'], r['club_name'])) is not None]
        if updates:
            cursor.executemany(f"UPDATE {tbl} SET player_id = ? WHERE id = ?", updates)

    cm_rows = cursor.execute(
        "SELECT id, club_name, p1_name, p2_name, winner, p1_id, p2_id, winner_id FROM club_match_history WHERE p1_id IS NULL OR p2_id IS NULL OR winner_id IS NULL"
    ).fetchall()
    cm_updates = []
    for r in cm_rows:
        p1_nm, p2_nm, w_nm = str(r['p1_name'] or '').strip(), str(r['p2_name'] or '').strip(), str(r['winner'] or '').strip()
        p1_id = r['p1_id'] or _lookup_pid(p1_nm, r['club_name'])
        p2_id = r['p2_id'] or _lookup_pid(p2_nm, r['club_name'])
        w_id = r['winner_id'] or (p1_id if w_nm and w_nm == p1_nm else (p2_id if w_nm and w_nm == p2_nm else _lookup_pid(w_nm, r['club_name'])))
        if (p1_id, p2_id, w_id) != (r['p1_id'], r['p2_id'], r['winner_id']):
            cm_updates.append((p1_id, p2_id, w_id, r['id']))
    if cm_updates:
        cursor.executemany("UPDATE club_match_history SET p1_id = ?, p2_id = ?, winner_id = ? WHERE id = ?", cm_updates)

    md_rows = cursor.execute(
        "SELECT id, club_name, p1_name, p2_name, winner, first_attacker, p1_id, p2_id, winner_id, first_attacker_id FROM match_detailed_history WHERE p1_id IS NULL OR p2_id IS NULL OR winner_id IS NULL OR first_attacker_id IS NULL"
    ).fetchall()
    md_updates = []
    for r in md_rows:
        p1_nm, p2_nm = str(r['p1_name'] or '').strip(), str(r['p2_name'] or '').strip()
        w_nm, fa_nm = str(r['winner'] or '').strip(), str(r['first_attacker'] or '').strip()
        p1_id = r['p1_id'] or _lookup_pid(p1_nm, r['club_name'])
        p2_id = r['p2_id'] or _lookup_pid(p2_nm, r['club_name'])
        w_id = r['winner_id'] or (p1_id if w_nm and w_nm == p1_nm else (p2_id if w_nm and w_nm == p2_nm else _lookup_pid(w_nm, r['club_name'])))
        fa_id = r['first_attacker_id'] or (p1_id if fa_nm and fa_nm == p1_nm else (p2_id if fa_nm and fa_nm == p2_nm else _lookup_pid(fa_nm, r['club_name'])))
        if (p1_id, p2_id, w_id, fa_id) != (r['p1_id'], r['p2_id'], r['winner_id'], r['first_attacker_id']):
            md_updates.append((p1_id, p2_id, w_id, fa_id, r['id']))
    if md_updates:
        cursor.executemany("UPDATE match_detailed_history SET p1_id = ?, p2_id = ?, winner_id = ?, first_attacker_id = ? WHERE id = ?", md_updates)

    cursor.execute("INSERT OR REPLACE INTO system_config (key, value) VALUES ('player_id_backfill_v1', 'done')")



def _migrate_plaintext_passwords(cursor):
    """평문으로 저장된 비밀번호를 해시로 전환한다 (1회성 마이그레이션).

    기존 DB에는 special_users·table_users·clubs 비밀번호가 평문으로 들어
    있다. 로그인 검증을 해시 전용으로 바꾸면 이 계정들이 잠기므로, 먼저
    같은 비밀번호를 해시로 바꿔 저장한다. 이미 해시인 값은 건드리지 않는다.
    clubs.admin_password에 들어 있는 알려진 기본값 'admin1234'은 해시가
    아니라 비워버린다 (이 값은 코드 어디에서도 검증하지 않는다).
    """
    def _is_hash(v):
        v = v or ''
        return v.startswith('pbkdf2:') or v.startswith('scrypt:')

    def _rehash_table(table, id_col, pwd_cols):
        try:
            cols = [r[1] for r in cursor.execute(f"PRAGMA table_info({table})").fetchall()]
        except sqlite3.Error:
            return
        for pwd_col in pwd_cols:
            if pwd_col not in cols or id_col not in cols:
                continue
            for row in cursor.execute(f"SELECT {id_col}, {pwd_col} FROM {table}").fetchall():
                val = row[pwd_col] or ''
                if not val or _is_hash(val):
                    continue
                if table == 'clubs' and pwd_col == 'admin_password' and val == 'admin1234':
                    cursor.execute(f"UPDATE {table} SET {pwd_col} = '' WHERE {id_col} = ?", (row[id_col],))
                else:
                    cursor.execute(
                        f"UPDATE {table} SET {pwd_col} = ? WHERE {id_col} = ?",
                        (generate_password_hash(val), row[id_col]),
                    )

    _rehash_table('admins', 'admin_id', ['password'])
    _rehash_table('special_users', 'user_id', ['password'])
    _rehash_table('table_users', 'user_id', ['password'])
    _rehash_table('clubs', 'name', ['password', 'admin_password'])

    try:
        row = cursor.execute("SELECT value FROM system_config WHERE key = 'admin_password'").fetchone()
        if row and row['value'] and not _is_hash(row['value']):
            cursor.execute(
                "UPDATE system_config SET value = ? WHERE key = 'admin_password'",
                (generate_password_hash(row['value']),),
            )
    except sqlite3.Error:
        pass

    # 세션 토큰 해시 이관 + 기본 비밀번호 플래그. database/__init__.py의
    # init_db 배선은 이 파일 세트 밖이라, 매 기동·복원 시 호출되는 이
    # 마이그레이션 끝에서 함께 수행한다 (전부 멱등).
    _migrate_plaintext_session_tokens(cursor)


def _hash_token_entry(token):
    return 'sha256:' + hashlib.sha256(str(token).encode('utf-8')).hexdigest()


def _migrate_plaintext_session_tokens(cursor):
    """평문 세션 토큰을 해시 저장으로 이관하고 보안 컬럼을 보강한다 (멱등).

    - admin_sessions.token / table_users.session_token(쉼표 구분)의 레거시
      평문 항목을 'sha256:<hex>'로 바꾼다. 클라이언트가 보유한 토큰은
      그대로 유효하므로 기존 로그인 세션이 끊기지 않는다.
    - table_users.session_token_expires_at 컬럼을 보장한다. 레거시 토큰의
      만료는 여기서 채우지 않는다(NULL 유지): 첫 사용 시점에 유예 기간이
      부여되므로, 오래 꺼져 있던 태블릿도 배포 직후 한 번은 접속된다.
    - 알려진 기본 비밀번호('1234')를 쓰는 관리자는 must_change_password를
      1로 표시한다 (해제 조건은 비밀번호 변경뿐이며 여기서 끄지 않는다).
    """
    def _columns(table):
        try:
            return [r[1] for r in cursor.execute(f"PRAGMA table_info({table})").fetchall()]
        except sqlite3.Error:
            return []

    # 태블릿 토큰 만료 컬럼 보장 (schema.py와 중복이지만 단독 호출 대비)
    tu_cols = _columns('table_users')
    if tu_cols and 'session_token_expires_at' not in tu_cols:
        try:
            cursor.execute("ALTER TABLE table_users ADD COLUMN session_token_expires_at TEXT DEFAULT NULL")
            tu_cols.append('session_token_expires_at')
        except sqlite3.Error:
            pass

    if 'token' in _columns('admin_sessions'):
        try:
            rows = cursor.execute(
                "SELECT token FROM admin_sessions WHERE token != '' AND token NOT LIKE 'sha256:%'"
            ).fetchall()
        except sqlite3.Error:
            rows = []
        for row in rows:
            plain = row['token']
            try:
                cursor.execute(
                    "UPDATE admin_sessions SET token = ? WHERE token = ?",
                    (_hash_token_entry(plain), plain),
                )
            except sqlite3.IntegrityError:
                # 동일 토큰의 해시 행이 이미 있으면 평문 행만 제거한다.
                cursor.execute("DELETE FROM admin_sessions WHERE token = ?", (plain,))

    if 'session_token' in tu_cols and 'user_id' in tu_cols:
        try:
            rows = cursor.execute(
                "SELECT user_id, session_token FROM table_users "
                "WHERE session_token IS NOT NULL AND session_token != ''"
            ).fetchall()
        except sqlite3.Error:
            rows = []
        for row in rows:
            entries = [t.strip() for t in str(row['session_token'] or '').split(',') if t.strip()]
            hashed_entries = [
                e if e.startswith('sha256:') else _hash_token_entry(e) for e in entries
            ]
            if hashed_entries != entries:
                cursor.execute(
                    "UPDATE table_users SET session_token = ? WHERE user_id = ?",
                    (','.join(hashed_entries), row['user_id']),
                )

    admin_cols = _columns('admins')
    if 'must_change_password' in admin_cols and 'password' in admin_cols:
        try:
            rows = cursor.execute("SELECT admin_id, password FROM admins").fetchall()
        except sqlite3.Error:
            rows = []
        for row in rows:
            pwd_val = row['password'] or ''
            is_default = False
            if pwd_val.startswith('pbkdf2:') or pwd_val.startswith('scrypt:'):
                is_default = check_password_hash(pwd_val, '1234')
            else:
                is_default = (pwd_val == '1234')
            if is_default:
                cursor.execute(
                    "UPDATE admins SET must_change_password = 1 WHERE admin_id = ?",
                    (row['admin_id'],),
                )

