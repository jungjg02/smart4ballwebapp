# database/schema.py
# -*- coding: utf-8 -*-
# 원본 database.py의 init_db()에서 분할. DDL(테이블·트리거·인덱스 생성),
# 컬럼 보강, 출석부 정규화 UPDATE, 구버전 handicap_history 병합 정리.

from .connection import _safe_add_columns


def create_schema(cursor):
    """시스템 운영에 필요한 모든 테이블 스키마 생성, 컬럼 마이그레이션,
    트리거·인덱스 구축을 수행합니다. (원본 init_db()의 DDL 부분)"""
    # 1. 시스템 관리자 · 관리자/동호회 운영자 세션 · 로그인 브루트포스 방어 테이블
    # must_change_password: 초기 비밀번호로 생성된 계정 표시 (로그인 시
    # 변경 필요 신호를 보내기 위함. 로그인 자체를 막지는 않는다).
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS admins (
            admin_id TEXT PRIMARY KEY,
            password TEXT NOT NULL,
            must_change_password INTEGER DEFAULT 0
        )
    ''')
    _safe_add_columns(cursor, 'admins', [
        ("must_change_password", "INTEGER DEFAULT 0"),
    ])

    # token에는 평문이 아니라 해시('sha256:<hex>')가 저장된다.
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

    # 3. 동호회 테이블
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS clubs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            password TEXT DEFAULT '',
            admin_password TEXT DEFAULT '',
            default_fee INTEGER DEFAULT 10000,
            attendance_enabled INTEGER DEFAULT 1,
            fee_enabled INTEGER DEFAULT 1
        )
    ''')
    _safe_add_columns(cursor, 'clubs', [
        ("default_fee", "INTEGER DEFAULT 10000"),
        ("attendance_enabled", "INTEGER DEFAULT 1"),
        ("fee_enabled", "INTEGER DEFAULT 1"),
        ("mark_text", "TEXT DEFAULT ''"),
        ("mark_image", "TEXT DEFAULT ''"),
    ])

    # 4. 선수 정보 테이블 (id가 영구 고유 회원번호 역할)
    # is_active: 탈퇴(비활성) 플래그. 1=활동 회원, 0=탈퇴.
    # is_playing('현재 경기중' 잠금)과는 별개이며, 탈퇴 표기로 is_playing을
    # 쓰면 안 된다(진단 '경기중 상태 고착' WARN 발생). 탈퇴는 행 삭제가
    # 아니라 is_active=0으로 처리해 전적·출석·정산 기록을 보존한다.
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            handicap INTEGER NOT NULL DEFAULT 100,
            club TEXT DEFAULT '소속없음',
            is_playing INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1,
            default_fee INTEGER DEFAULT NULL,
            fee_exempt INTEGER DEFAULT 0
        )
    ''')
    _safe_add_columns(cursor, 'players', [
        ("is_playing", "INTEGER DEFAULT 0"),
        ("is_active", "INTEGER DEFAULT 1"),
        ("default_fee", "INTEGER DEFAULT NULL"),
        ("fee_exempt", "INTEGER DEFAULT 0"),
        ("country", "TEXT DEFAULT 'KR'"),
        ("flag_emoji", "TEXT DEFAULT ''"),
        ("nickname", "TEXT DEFAULT ''"),
        ("is_temporary", "INTEGER DEFAULT 0"),
        ("is_representative", "INTEGER DEFAULT 0"),
    ])
    # 회비면제는 금액 0원이 아니라 별도 체크 상태(fee_exempt)로 저장한다.
    # 기존 개인 회비 0원 회원은 면제 체크로 이관하고 개인 금액은 비운다.
    # (이후 개인 금액 0 입력은 API에서 면제 체크로 변환되므로 재실행해도 안전하다.)
    cursor.execute(
        "UPDATE players SET fee_exempt = 1, default_fee = NULL "
        "WHERE default_fee IS NOT NULL AND default_fee = 0"
    )

    # 5. 당구대 사용자 ID 테이블
    # session_token에는 평문이 아니라 해시('sha256:<hex>', 중복 로그인 시
    # 쉼표 구분)가 저장된다. session_token_expires_at은 UTC 문자열이며
    # NULL은 레거시 토큰(첫 사용 시 유예 부여)을 뜻한다.
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS table_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            club_name TEXT NOT NULL,
            table_no INTEGER NOT NULL,
            game_rule TEXT DEFAULT '2p_4ball_1cushion',
            session_token TEXT DEFAULT '',
            session_token_expires_at TEXT DEFAULT NULL,
            c3_count INTEGER DEFAULT 1,
            free_count INTEGER DEFAULT 0
        )
    ''')
    _safe_add_columns(cursor, 'table_users', [
        ("game_rule", "TEXT DEFAULT '2p_4ball_1cushion'"),
        ("session_token", "TEXT DEFAULT ''"),
        ("session_token_expires_at", "TEXT DEFAULT NULL"),
        ("c3_count", "INTEGER DEFAULT 1"),
        ("free_count", "INTEGER DEFAULT 0"),
        # 기기 인계 무응답 판정용 마지막 heartbeat (UTC ISO 문자열)
        ("last_seen_at", "TEXT DEFAULT NULL"),
    ])

    # 5-1. 기기 인계 요청 (중복 로그인 차단 시 새 기기가 승인 대기)
    # claim_token에는 평문이 아니라 해시('sha256:<hex>')만 저장한다.
    cursor.execute('''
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
        ("match_title", "TEXT DEFAULT ''"),
        ("match_host", "TEXT DEFAULT ''"),
        ("match_place", "TEXT DEFAULT ''"),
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
        ("cushion_c3", "INTEGER DEFAULT 0"), ("cushion_free", "INTEGER DEFAULT 0"),
        ("p1_finishing", "INTEGER DEFAULT 0"), ("p2_finishing", "INTEGER DEFAULT 0"),
        ("p3_finishing", "INTEGER DEFAULT 0"), ("p4_finishing", "INTEGER DEFAULT 0"),
        ("p1_cushions_made", "INTEGER DEFAULT 0"), ("p2_cushions_made", "INTEGER DEFAULT 0"),
        ("p3_cushions_made", "INTEGER DEFAULT 0"), ("p4_cushions_made", "INTEGER DEFAULT 0"),
        ("p1_cushion_start_inning", "INTEGER DEFAULT 0"), ("p2_cushion_start_inning", "INTEGER DEFAULT 0"),
        ("p3_cushion_start_inning", "INTEGER DEFAULT 0"), ("p4_cushion_start_inning", "INTEGER DEFAULT 0"),
        ("match_title", "TEXT DEFAULT ''"), ("match_host", "TEXT DEFAULT ''"),
        ("match_place", "TEXT DEFAULT ''"), ("ball_combo", "TEXT DEFAULT ''"),
        ("cue_ball", "TEXT DEFAULT ''"), ("extra_inning_rule", "INTEGER DEFAULT 0"),
        # 5·6인전 라이브 표시 (TV·오버레이·뷰어·원격 보정)
        ("p5_id", "INTEGER DEFAULT NULL"), ("p6_id", "INTEGER DEFAULT NULL"),
        ("p5_name", "TEXT DEFAULT ''"), ("p6_name", "TEXT DEFAULT ''"),
        ("p5_target", "INTEGER DEFAULT 0"), ("p6_target", "INTEGER DEFAULT 0"),
        ("p5_score", "INTEGER DEFAULT 0"), ("p6_score", "INTEGER DEFAULT 0"),
        ("p5_avg", "TEXT DEFAULT '0.000'"), ("p6_avg", "TEXT DEFAULT '0.000'"),
        ("p5_hr", "INTEGER DEFAULT 0"), ("p6_hr", "INTEGER DEFAULT 0"),
        ("p5_finishing", "INTEGER DEFAULT 0"), ("p6_finishing", "INTEGER DEFAULT 0"),
        ("p5_cushions_made", "INTEGER DEFAULT 0"), ("p6_cushions_made", "INTEGER DEFAULT 0"),
        ("p5_cushion_start_inning", "INTEGER DEFAULT 0"),
        ("p6_cushion_start_inning", "INTEGER DEFAULT 0"),
        # 비상복구 서버 스냅샷: 액션마다 전체 점수판 상태를 저장해
        # 기기 교체·브라우저 종료 후에도 새 기기에서 복원한다.
        ("snapshot_json", "TEXT DEFAULT ''"),
        ("snapshot_rev", "INTEGER DEFAULT 0"),
        ("snapshot_updated_at", "TEXT DEFAULT ''"),
        ("match_session_id", "TEXT DEFAULT ''"),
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
        ("match_title", "TEXT DEFAULT ''"),
        ("match_host", "TEXT DEFAULT ''"),
        ("match_place", "TEXT DEFAULT ''"),
    ])

    # 9-1. 기록 수신함 / 경기 프리셋 (2026-12-21)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS record_inbox (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            source TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours')),
            decided_at TEXT DEFAULT ''
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS match_presets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            name TEXT NOT NULL,
            config_json TEXT NOT NULL DEFAULT '{}',
            created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours')),
            UNIQUE(club_name, name)
        )
    """)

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
            meeting_review TEXT NOT NULL DEFAULT '',
            fee_collect INTEGER,
            UNIQUE(club_name, meeting_date)
        )
    ''')
    _safe_add_columns(cursor, 'club_meeting_dates', [
        ("meeting_note", "TEXT NOT NULL DEFAULT ''"),
        ("meeting_review", "TEXT NOT NULL DEFAULT ''"),
        ("fee_collect", "INTEGER"),
    ])

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS club_sponsorships (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL,
            sponsor_date TEXT NOT NULL,
            player_name TEXT NOT NULL DEFAULT '',
            amount INTEGER NOT NULL DEFAULT 0,
            memo TEXT NOT NULL DEFAULT '',
            photo TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT ''
        )
    ''')
    _safe_add_columns(cursor, 'club_sponsorships', [
        ("photo", "TEXT NOT NULL DEFAULT ''"),
        ("photos", "TEXT NOT NULL DEFAULT ''"),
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
