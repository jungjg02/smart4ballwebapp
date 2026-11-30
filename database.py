# database.py
# -*- coding: utf-8 -*-

import sqlite3
import os
import re
import secrets
from werkzeug.security import generate_password_hash

# SQLite 데이터베이스 파일 경로
DB_PATH = os.path.join(os.path.dirname(__file__), 'billiards.db')

# 4구 표준 수지 체계 (500~1000 구간 세분화 600, 800 포함)
STANDARD_HANDICAPS = [30, 50, 80, 100, 120, 150, 180, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1500, 2000]
_MULTI_SUMMARY_RE = re.compile(r'(외\s*\d+명|\d+인\s*개인전)')


def get_next_standard_handicap(current_hc):
    """현재 수지보다 높은 바로 다음 표준 수지를 반환합니다."""
    for hc in STANDARD_HANDICAPS:
        if hc > current_hc:
            return hc
    return current_hc + 100


def get_db_connection():
    """SQLite DB 연결 객체를 생성하고 반환합니다. (timeout 15초 + WAL 모드 + busy_timeout)"""
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL;')
    conn.execute('PRAGMA busy_timeout=15000;')
    return conn


def _safe_add_columns(cursor, table_name, columns):
    """구버전 DB 호환을 위해 누락된 컬럼을 서버 기동·복원 시 안전하게 추가합니다."""
    for col, dtype in columns:
        try:
            cursor.execute(f"ALTER TABLE {table_name} ADD COLUMN {col} {dtype}")
        except sqlite3.OperationalError:
            pass


def is_non_member_or_group_label(name_str):
    """게스트, 부전승, 무승부, 팀명, 다인전 요약 표기 등 정회원 단일 식별 제외 대상인지 판별합니다."""
    clean = str(name_str or '').strip()
    if not clean or clean in ('BYE', '무승부', '기록 없음', '-'):
        return True
    return '(게스트)' in clean or clean.startswith(('A팀(', 'B팀(')) or bool(_MULTI_SUMMARY_RE.search(clean))


def resolve_player_id(conn_or_cursor, player_name, club_name=None, explicit_id=None, allow_history_lookup=False):
    """
    선수 고유번호(players.id)를 안전하게 조회합니다.
    - explicit_id가 지정된 경우: 해당 고유번호가 현존하면 반환하고, 삭제된 번호라면 동명이인 오매칭 방지를 위해 즉시 None 반환
    - 미지정 시: (소속동호회 + 이름) ➔ 전체 유일 이름 ➔ (allow_history_lookup=True일 때) 구(舊) 이름 이력 순으로 추적
    """
    if explicit_id is not None and str(explicit_id).strip() != '':
        try:
            pid = int(explicit_id)
            if pid > 0:
                chk = conn_or_cursor.execute("SELECT 1 FROM players WHERE id = ?", (pid,)).fetchone()
                return pid if chk else None
            return None
        except (ValueError, TypeError):
            return None

    clean_name = str(player_name or '').strip()
    if is_non_member_or_group_label(clean_name):
        return None

    clean_club = str(club_name or '').strip()
    valid_club = clean_club if clean_club not in ('', 'ALL', '전체 통합 대회') else ''

    if valid_club:
        row = conn_or_cursor.execute(
            "SELECT id FROM players WHERE club = ? AND name = ? LIMIT 1",
            (valid_club, clean_name)
        ).fetchone()
        if row:
            return int(row['id'])

    rows_any = conn_or_cursor.execute("SELECT id FROM players WHERE name = ?", (clean_name,)).fetchall()
    if len(rows_any) == 1:
        return int(rows_any[0]['id'])

    if allow_history_lookup:
        try:
            if valid_club:
                h_row = conn_or_cursor.execute(
                    """SELECT nh.player_id FROM player_name_history nh
                       JOIN players p ON p.id = nh.player_id
                       WHERE (nh.club_name = ? OR p.club = ?) AND (nh.old_name = ? OR nh.new_name = ?)
                       ORDER BY nh.id DESC LIMIT 1""",
                    (valid_club, valid_club, clean_name, clean_name)
                ).fetchone()
                if h_row:
                    return int(h_row['player_id'])
            h_any = conn_or_cursor.execute(
                """SELECT DISTINCT nh.player_id FROM player_name_history nh
                   JOIN players p ON p.id = nh.player_id
                   WHERE nh.old_name = ? OR nh.new_name = ?""",
                (clean_name, clean_name)
            ).fetchall()
            if len(h_any) == 1:
                return int(h_any[0]['player_id'])
        except sqlite3.OperationalError:
            pass

    return None


def get_player_identity_bundle(conn_or_cursor, player_name=None, club_name=None, player_id=None):
    """선수의 현재 정보(고유번호·이름·수지·동호회)와 과거 이름 목록·변경 이력을 통합 조회합니다."""
    clean_name = str(player_name or '').strip()
    clean_club = str(club_name or '').strip()
    valid_club = clean_club if clean_club not in ('', 'ALL', '전체 통합 대회') else ''

    pid = resolve_player_id(conn_or_cursor, clean_name, valid_club, explicit_id=player_id, allow_history_lookup=True)
    p_row = conn_or_cursor.execute("SELECT * FROM players WHERE id = ?", (pid,)).fetchone() if pid else None

    cur_name = str(p_row['name']).strip() if p_row else clean_name
    cur_hc = int(p_row['handicap'] or 100) if p_row else 100
    cur_club = str(p_row['club'] or valid_club or '소속없음').strip() if p_row else (valid_club or '소속없음')
    cur_fee = (p_row['default_fee'] if 'default_fee' in p_row.keys() else None) if p_row else None

    name_history, former_names = [], []
    known_names = {n for n in (cur_name, clean_name) if n}

    if pid:
        try:
            nh_rows = conn_or_cursor.execute(
                "SELECT id, player_id, club_name, old_name, new_name, reason, changed_at FROM player_name_history WHERE player_id = ? ORDER BY id DESC",
                (pid,)
            ).fetchall()
            for r in nh_rows:
                d = dict(r)
                name_history.append(d)
                for cand in (d.get('old_name'), d.get('new_name')):
                    c_str = str(cand or '').strip()
                    if c_str:
                        known_names.add(c_str)
                        if c_str != cur_name and c_str not in former_names:
                            former_names.append(c_str)
        except sqlite3.OperationalError:
            pass

    return {
        "player_id": pid,
        "name": cur_name,
        "handicap": cur_hc,
        "club": cur_club,
        "default_fee": cur_fee,
        "former_names": former_names,
        "known_names": known_names,
        "name_history": name_history
    }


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


def init_db():
    """시스템 운영에 필요한 모든 테이블 스키마 생성, 컬럼 마이그레이션, 트리거·인덱스 구축 및 고유 회원번호 매핑을 기동·복원 시 일괄 수행합니다."""
    conn = get_db_connection()
    cursor = conn.cursor()

    # 1. 시스템 관리자 · 관리자/동호회 운영자 세션 · 로그인 브루트포스 방어 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS admins (
            admin_id TEXT PRIMARY KEY,
            password TEXT NOT NULL
        )
    ''')
    if cursor.execute("SELECT COUNT(*) AS cnt FROM admins").fetchone()['cnt'] == 0:
        default_admin_pwd_hash = generate_password_hash('0031')
        cursor.execute("INSERT OR IGNORE INTO admins (admin_id, password) VALUES ('admin', ?)", (default_admin_pwd_hash,))
        cursor.execute("INSERT OR IGNORE INTO admins (admin_id, password) VALUES ('jungjg', ?)", (default_admin_pwd_hash,))

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS admin_sessions (
            token TEXT PRIMARY KEY,
            admin_id TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'admin',
            club_name TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            expires_at TEXT NOT NULL
        )
    ''')
    _safe_add_columns(cursor, 'admin_sessions', [
        ("role", "TEXT NOT NULL DEFAULT 'admin'"),
        ("club_name", "TEXT NOT NULL DEFAULT ''"),
    ])

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS login_rate_limits (
            client_ip TEXT NOT NULL,
            user_id TEXT NOT NULL,
            fail_count INTEGER NOT NULL DEFAULT 0,
            last_fail_ts REAL NOT NULL DEFAULT 0.0,
            locked_until REAL NOT NULL DEFAULT 0.0,
            PRIMARY KEY (client_ip, user_id)
        )
    ''')

    # 2. 시스템 기본 환경설정 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS system_config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    ''')
    legacy_admin_pwd_hash = generate_password_hash('0031')
    for k, v in [
        ('admin_id', 'admin'),
        ('admin_password', legacy_admin_pwd_hash),
        ('flask_secret_key', secrets.token_hex(32)),
        ('voice_dialect', 'standard'),
        ('sim_test_visible', 'hide'),
        ('foul_floor_zero', 'false'),
        ('inactivity_timeout_minutes', '10'),
        ('bracket_tab_visible', 'show'),
        ('allow_table_duplicate_login', 'false'),
    ]:
        cursor.execute("INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)", (k, v))

    # 3. 동호회 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS clubs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            password TEXT DEFAULT '',
            admin_password TEXT DEFAULT 'admin1234',
            default_fee INTEGER DEFAULT 10000,
            attendance_enabled INTEGER DEFAULT 1,
            fee_enabled INTEGER DEFAULT 1
        )
    ''')
    _safe_add_columns(cursor, 'clubs', [
        ("default_fee", "INTEGER DEFAULT 10000"),
        ("attendance_enabled", "INTEGER DEFAULT 1"),
        ("fee_enabled", "INTEGER DEFAULT 1"),
    ])
    cursor.execute("INSERT OR IGNORE INTO clubs (name, default_fee, attendance_enabled, fee_enabled) VALUES ('광주당구모임', 10000, 1, 1)")

    # 4. 선수 정보 테이블 (id가 영구 고유 회원번호 역할)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            handicap INTEGER NOT NULL DEFAULT 100,
            club TEXT DEFAULT '소속없음',
            is_playing INTEGER DEFAULT 0,
            default_fee INTEGER DEFAULT NULL
        )
    ''')
    _safe_add_columns(cursor, 'players', [
        ("is_playing", "INTEGER DEFAULT 0"),
        ("default_fee", "INTEGER DEFAULT NULL"),
    ])

    # 5. 당구대 사용자 ID 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS table_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            club_name TEXT NOT NULL,
            table_no INTEGER NOT NULL,
            game_rule TEXT DEFAULT '2p_4ball_1cushion',
            session_token TEXT DEFAULT '',
            c3_count INTEGER DEFAULT 1,
            free_count INTEGER DEFAULT 0
        )
    ''')
    _safe_add_columns(cursor, 'table_users', [
        ("game_rule", "TEXT DEFAULT '2p_4ball_1cushion'"),
        ("session_token", "TEXT DEFAULT ''"),
        ("c3_count", "INTEGER DEFAULT 1"),
        ("free_count", "INTEGER DEFAULT 0"),
    ])

    # 6. 토너먼트 대회 상태 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS tournament_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            data TEXT NOT NULL
        )
    ''')

    # 7. 기본 경기 전적 히스토리 테이블 (당시 이름 보존 + 고유번호 p1_id, p2_id, winner_id · KST 기본시각)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_match_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            p1_id INTEGER DEFAULT NULL,
            p2_id INTEGER DEFAULT NULL,
            winner_id INTEGER DEFAULT NULL,
            p1_name TEXT NOT NULL,
            p2_name TEXT NOT NULL,
            score1 INTEGER NOT NULL,
            score2 INTEGER NOT NULL,
            innings INTEGER NOT NULL,
            winner TEXT,
            match_type TEXT DEFAULT 'official',
            tournament_round TEXT DEFAULT '',
            played_at TIMESTAMP DEFAULT (datetime('now', '+9 hours'))
        )
    ''')
    _safe_add_columns(cursor, 'club_match_history', [
        ("p1_id", "INTEGER DEFAULT NULL"),
        ("p2_id", "INTEGER DEFAULT NULL"),
        ("winner_id", "INTEGER DEFAULT NULL"),
        ("match_type", "TEXT DEFAULT 'official'"),
        ("tournament_round", "TEXT DEFAULT ''"),
    ])

    # 8. 실시간 모니터링 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_live_tables (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            table_no INTEGER NOT NULL,
            game_rule TEXT DEFAULT '2p_4ball_1cushion',
            p1_id INTEGER DEFAULT NULL,
            p2_id INTEGER DEFAULT NULL,
            p3_id INTEGER DEFAULT NULL,
            p4_id INTEGER DEFAULT NULL,
            p1_name TEXT NOT NULL,
            p2_name TEXT NOT NULL,
            p3_name TEXT DEFAULT '',
            p4_name TEXT DEFAULT '',
            p1_target INTEGER NOT NULL,
            p2_target INTEGER NOT NULL,
            p3_target INTEGER DEFAULT 0,
            p4_target INTEGER DEFAULT 0,
            p1_score INTEGER NOT NULL DEFAULT 0,
            p2_score INTEGER NOT NULL DEFAULT 0,
            p3_score INTEGER DEFAULT 0,
            p4_score INTEGER DEFAULT 0,
            inning INTEGER NOT NULL DEFAULT 1,
            turn INTEGER NOT NULL DEFAULT 1,
            p1_avg TEXT DEFAULT '0.000',
            p2_avg TEXT DEFAULT '0.000',
            p3_avg TEXT DEFAULT '0.000',
            p4_avg TEXT DEFAULT '0.000',
            p1_hr INTEGER NOT NULL DEFAULT 0,
            p2_hr INTEGER NOT NULL DEFAULT 0,
            p3_hr INTEGER NOT NULL DEFAULT 0,
            p4_hr INTEGER NOT NULL DEFAULT 0,
            status TEXT DEFAULT 'playing',
            UNIQUE(club_name, table_no)
        )
    ''')
    _safe_add_columns(cursor, 'club_live_tables', [
        ("game_rule", "TEXT DEFAULT '2p_4ball_1cushion'"),
        ("p1_id", "INTEGER DEFAULT NULL"), ("p2_id", "INTEGER DEFAULT NULL"),
        ("p3_id", "INTEGER DEFAULT NULL"), ("p4_id", "INTEGER DEFAULT NULL"),
        ("p3_name", "TEXT DEFAULT ''"), ("p4_name", "TEXT DEFAULT ''"),
        ("p3_target", "INTEGER DEFAULT 0"), ("p4_target", "INTEGER DEFAULT 0"),
        ("p3_score", "INTEGER DEFAULT 0"), ("p4_score", "INTEGER DEFAULT 0"),
        ("p3_avg", "TEXT DEFAULT '0.000'"), ("p4_avg", "TEXT DEFAULT '0.000'"),
        ("p3_hr", "INTEGER DEFAULT 0"), ("p4_hr", "INTEGER DEFAULT 0"),
    ])

    # 9. 상세 이닝별 타점 및 지표 저장 테이블 (KST 기본시각)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS match_detailed_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            match_id INTEGER,
            parent_match_id INTEGER DEFAULT NULL,
            club_name TEXT NOT NULL,
            p1_id INTEGER DEFAULT NULL,
            p2_id INTEGER DEFAULT NULL,
            winner_id INTEGER DEFAULT NULL,
            first_attacker_id INTEGER DEFAULT NULL,
            p1_name TEXT NOT NULL,
            p2_name TEXT NOT NULL,
            p1_handicap INTEGER NOT NULL DEFAULT 100,
            p2_handicap INTEGER NOT NULL DEFAULT 100,
            score1 INTEGER NOT NULL DEFAULT 0,
            score2 INTEGER NOT NULL DEFAULT 0,
            innings INTEGER NOT NULL DEFAULT 1,
            winner TEXT,
            first_attacker TEXT,
            duration_seconds INTEGER DEFAULT 0,
            p1_innings_json TEXT NOT NULL DEFAULT '[]',
            p2_innings_json TEXT NOT NULL DEFAULT '[]',
            p1_average REAL DEFAULT 0.0,
            p2_average REAL DEFAULT 0.0,
            p1_highrun INTEGER DEFAULT 0,
            p2_highrun INTEGER DEFAULT 0,
            p1_blank_rate REAL DEFAULT 0.0,
            p2_blank_rate REAL DEFAULT 0.0,
            p1_cushion_start_inning INTEGER DEFAULT 0,
            p2_cushion_start_inning INTEGER DEFAULT 0,
            match_type TEXT DEFAULT 'official',
            tournament_round TEXT DEFAULT '',
            played_at TIMESTAMP DEFAULT (datetime('now', '+9 hours'))
        )
    ''')
    _safe_add_columns(cursor, 'match_detailed_history', [
        ("parent_match_id", "INTEGER DEFAULT NULL"),
        ("p1_id", "INTEGER DEFAULT NULL"),
        ("p2_id", "INTEGER DEFAULT NULL"),
        ("winner_id", "INTEGER DEFAULT NULL"),
        ("first_attacker_id", "INTEGER DEFAULT NULL"),
        ("p1_cushion_start_inning", "INTEGER DEFAULT 0"),
        ("p2_cushion_start_inning", "INTEGER DEFAULT 0"),
        ("match_type", "TEXT DEFAULT 'official'"),
        ("tournament_round", "TEXT DEFAULT ''"),
    ])

    # 10. 특수목적 사용자 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS special_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            club_name TEXT NOT NULL DEFAULT '광주당구모임',
            purpose TEXT NOT NULL DEFAULT 'tv_monitor',
            description TEXT
        )
    ''')
    _safe_add_columns(cursor, 'special_users', [("club_name", "TEXT NOT NULL DEFAULT '광주당구모임'")])

    # 11. 선수 수지 승급 이력 및 이름 변경 이력 테이블 (KST 기본시각)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS player_handicap_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER DEFAULT NULL,
            player_name TEXT NOT NULL,
            club_name TEXT NOT NULL DEFAULT '',
            old_handicap INTEGER NOT NULL,
            new_handicap INTEGER NOT NULL,
            points_added INTEGER NOT NULL,
            reason TEXT DEFAULT '',
            promoted_at TIMESTAMP DEFAULT (datetime('now', '+9 hours'))
        )
    ''')
    _safe_add_columns(cursor, 'player_handicap_history', [("player_id", "INTEGER DEFAULT NULL")])

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS player_name_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER NOT NULL,
            club_name TEXT NOT NULL DEFAULT '',
            old_name TEXT NOT NULL,
            new_name TEXT NOT NULL,
            reason TEXT DEFAULT '선수 이름 변경',
            changed_at TIMESTAMP DEFAULT (datetime('now', '+9 hours'))
        )
    ''')

    cursor.execute('''
        CREATE TRIGGER IF NOT EXISTS trg_players_after_delete_cleanup
        AFTER DELETE ON players
        BEGIN
            DELETE FROM player_name_history WHERE player_id = OLD.id;
            DELETE FROM player_handicap_history WHERE player_id = OLD.id;
        END
    ''')

    # 12. 모임 일자 구분·메모 및 정기모임 출석/회비 납부 내역 테이블 (당시 이름 보존 + player_id · KST 기본시각)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_meeting_dates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            meeting_date TEXT NOT NULL,
            is_regular INTEGER NOT NULL DEFAULT 1,
            meeting_note TEXT NOT NULL DEFAULT '',
            UNIQUE(club_name, meeting_date)
        )
    ''')
    _safe_add_columns(cursor, 'club_meeting_dates', [
        ("meeting_note", "TEXT NOT NULL DEFAULT ''"),
    ])

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_attendance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            attendance_date TEXT NOT NULL,
            player_id INTEGER DEFAULT NULL,
            player_name TEXT NOT NULL,
            attendance_status TEXT NOT NULL DEFAULT 'attended',
            plus_count INTEGER NOT NULL DEFAULT 0,
            fee_paid INTEGER NOT NULL DEFAULT 0,
            fee_amount INTEGER NOT NULL DEFAULT 0,
            payment_method TEXT NOT NULL DEFAULT '',
            paid_date TEXT NOT NULL DEFAULT '',
            bank_name TEXT NOT NULL DEFAULT '',
            payment_memo TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours')),
            UNIQUE(club_name, attendance_date, player_name)
        )
    ''')
    _safe_add_columns(cursor, 'club_attendance', [
        ("player_id", "INTEGER DEFAULT NULL"),
        ("attendance_status", "TEXT NOT NULL DEFAULT 'attended'"),
        ("plus_count", "INTEGER NOT NULL DEFAULT 0"),
        ("fee_paid", "INTEGER NOT NULL DEFAULT 0"),
        ("fee_amount", "INTEGER NOT NULL DEFAULT 0"),
        ("payment_method", "TEXT NOT NULL DEFAULT ''"),
        ("paid_date", "TEXT NOT NULL DEFAULT ''"),
        ("bank_name", "TEXT NOT NULL DEFAULT ''"),
        ("payment_memo", "TEXT NOT NULL DEFAULT ''"),
    ])

    cursor.execute("UPDATE club_attendance SET attendance_status = 'attended' WHERE COALESCE(attendance_status, '') NOT IN ('planned', 'attended')")
    cursor.execute("UPDATE club_attendance SET payment_method = 'cash' WHERE COALESCE(fee_paid, 0) = 1 AND COALESCE(payment_method, '') = ''")
    cursor.execute("UPDATE club_attendance SET paid_date = attendance_date WHERE COALESCE(fee_paid, 0) = 1 AND COALESCE(paid_date, '') = ''")

    # 13. 회비 정산 장부 및 영수증 세부 품목 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_fee_ledger (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            entry_date TEXT NOT NULL,
            entry_type TEXT NOT NULL DEFAULT 'expense',
            category TEXT NOT NULL DEFAULT '구장비',
            payment_method TEXT NOT NULL DEFAULT 'transfer',
            amount INTEGER NOT NULL DEFAULT 0,
            description TEXT NOT NULL DEFAULT '',
            receipt_image TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours'))
        )
    ''')
    _safe_add_columns(cursor, 'club_fee_ledger', [
        ("receipt_image", "TEXT NOT NULL DEFAULT ''"),
    ])

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_fee_ledger_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ledger_id INTEGER NOT NULL,
            club_name TEXT NOT NULL,
            item_name TEXT NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 1,
            unit_price INTEGER NOT NULL DEFAULT 0,
            amount INTEGER NOT NULL DEFAULT 0,
            category TEXT NOT NULL DEFAULT '기타지출',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours'))
        )
    ''')

    cursor.execute('''
        CREATE TRIGGER IF NOT EXISTS trg_club_fee_ledger_after_delete_items
        AFTER DELETE ON club_fee_ledger
        BEGIN
            DELETE FROM club_fee_ledger_items WHERE ledger_id = OLD.id;
        END
    ''')

    # 14. 자동 버전 관리 이력 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS app_versions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            version TEXT NOT NULL,
            tree_hash TEXT NOT NULL,
            files_json TEXT NOT NULL DEFAULT '{}',
            added_json TEXT NOT NULL DEFAULT '[]',
            modified_json TEXT NOT NULL DEFAULT '[]',
            deleted_json TEXT NOT NULL DEFAULT '[]',
            summary TEXT NOT NULL DEFAULT '',
            backup_filename TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )
    ''')

    # 15. 인덱스 일괄 생성
    for idx_sql in [
        "CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at)",
        "CREATE INDEX IF NOT EXISTS idx_club_meeting_dates_club_date ON club_meeting_dates(club_name, meeting_date)",
        "CREATE INDEX IF NOT EXISTS idx_club_attendance_club_date ON club_attendance(club_name, attendance_date)",
        "CREATE INDEX IF NOT EXISTS idx_club_attendance_club_pid ON club_attendance(club_name, player_id)",
        "CREATE INDEX IF NOT EXISTS idx_club_fee_ledger_club_date ON club_fee_ledger(club_name, entry_date)",
        "CREATE INDEX IF NOT EXISTS idx_club_fee_ledger_items_ledger_id ON club_fee_ledger_items(ledger_id, sort_order, id)",
        "CREATE INDEX IF NOT EXISTS idx_club_fee_ledger_items_club ON club_fee_ledger_items(club_name)",
        "CREATE INDEX IF NOT EXISTS idx_player_name_history_pid ON player_name_history(player_id)",
        "CREATE INDEX IF NOT EXISTS idx_player_name_history_old_name ON player_name_history(old_name, club_name)",
        "CREATE INDEX IF NOT EXISTS idx_player_handicap_history_pid ON player_handicap_history(player_id)",
        "CREATE INDEX IF NOT EXISTS idx_match_detailed_club_p1_p2 ON match_detailed_history(club_name, p1_name, p2_name)",
        "CREATE INDEX IF NOT EXISTS idx_match_detailed_club_p2 ON match_detailed_history(club_name, p2_name)",
        "CREATE INDEX IF NOT EXISTS idx_match_detailed_match_id ON match_detailed_history(match_id)",
        "CREATE INDEX IF NOT EXISTS idx_match_detailed_p1_id ON match_detailed_history(p1_id)",
        "CREATE INDEX IF NOT EXISTS idx_match_detailed_p2_id ON match_detailed_history(p2_id)",
        "CREATE INDEX IF NOT EXISTS idx_club_match_history_club_played_at ON club_match_history(club_name, played_at)",
        "CREATE INDEX IF NOT EXISTS idx_club_match_p1_id ON club_match_history(p1_id)",
        "CREATE INDEX IF NOT EXISTS idx_club_match_p2_id ON club_match_history(p2_id)",
        "CREATE INDEX IF NOT EXISTS idx_app_versions_id ON app_versions(id DESC)",
    ]:
        cursor.execute(idx_sql)

    # 구버전 handicap_history 병합 정리
    if cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='handicap_history'").fetchone():
        cursor.execute('''
            INSERT INTO player_handicap_history (player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
            SELECT player_name, COALESCE(club_name, ''), old_handicap, new_handicap, points_added, COALESCE(reason, ''), promoted_at
            FROM handicap_history
        ''')
        cursor.execute("DROP TABLE handicap_history")

    _backfill_player_ids_once(cursor)
    conn.commit()
    conn.close()


if __name__ == '__main__':
    init_db()
    print("billiards.db 테이블 초기화 및 스키마 검증 완료.")