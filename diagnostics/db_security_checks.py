# diagnostics/db_security_checks.py
# -*- coding: utf-8 -*-
# 1단계: DB 스키마·운영 데이터 무결성, 미참조 영수증 파일 및 보안·무인증 차단(HTTP 401) 진단 모듈

import os
import sqlite3
from database import get_db_connection
from diagnostics.common import PROJECT_ROOT, DIAG_CLUB


def run_db_security_checks(flask_app, add_result):
    """DB 스키마, 운영 데이터 무결성, 영수증 보호경로 및 백엔드 무인증 접근 차단(HTTP 401)을 검증합니다."""
    conn = get_db_connection()
    try:
        required_tables = [
            "admins", "system_config", "clubs", "players", "table_users",
            "tournament_state", "club_match_history", "club_live_tables",
            "match_detailed_history", "special_users", "player_handicap_history",
            "club_attendance"
        ]
        existing_tables = {
            r["name"] for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        missing_tables = [t for t in required_tables if t not in existing_tables]
        if missing_tables:
            add_result(
                "1. DB 스키마 및 무결성",
                "필수 테이블 존재 여부",
                "FAIL",
                f"누락된 테이블: {', '.join(missing_tables)}"
            )
        else:
            add_result(
                "1. DB 스키마 및 무결성",
                "필수 테이블 존재 여부",
                "PASS",
                f"필수 {len(required_tables)}개 테이블 모두 정상 존재"
            )

        required_columns = {
            "club_live_tables": ["game_rule", "p3_score", "p4_score", "turn"],
            "players": ["club", "is_playing", "is_active", "handicap", "default_fee"],
            "table_users": ["game_rule", "c3_count", "free_count", "session_token"],
            "match_detailed_history": ["p1_innings_json", "p2_innings_json", "match_type"],
            "clubs": ["default_fee", "attendance_enabled", "fee_enabled"]
        }
        col_errors = []
        for tbl, cols in required_columns.items():
            tbl_cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({tbl})").fetchall()}
            for c in cols:
                if c not in tbl_cols:
                    col_errors.append(f"{tbl}.{c}")
        if col_errors:
            add_result(
                "1. DB 스키마 및 무결성",
                "핵심 마이그레이션 컬럼 검증",
                "FAIL",
                f"누락 컬럼: {', '.join(col_errors)}"
            )
        else:
            add_result(
                "1. DB 스키마 및 무결성",
                "핵심 마이그레이션 컬럼 검증",
                "PASS",
                "다인전/쿠션/세션/회비/상세이닝 컬럼 모두 정상"
            )

        active_live_clubs = {
            r["club_name"] for r in conn.execute(
                "SELECT DISTINCT club_name FROM club_live_tables WHERE status = 'playing'"
            ).fetchall()
        }
        stuck_players = conn.execute("SELECT name, club FROM players WHERE is_playing = 1").fetchall()
        real_stuck = [f"{r['name']}({r['club']})" for r in stuck_players if r["club"] not in active_live_clubs]
        if real_stuck:
            add_result(
                "1. DB 스키마 및 무결성",
                "선수 경기중(is_playing) 상태 고착 여부",
                "WARN",
                f"진행 중인 테이블 없이 경기중 표시 {len(real_stuck)}명: {', '.join(real_stuck[:5])}"
            )
        else:
            add_result(
                "1. DB 스키마 및 무결성",
                "선수 경기중(is_playing) 상태 고착 여부",
                "PASS",
                "고착된 경기중 상태 선수 없음"
            )

        valid_clubs = {r["name"] for r in conn.execute("SELECT name FROM clubs").fetchall()}
        orphan_specials = [
            f"{r['user_id']}->{r['club_name']}"
            for r in conn.execute("SELECT user_id, club_name FROM special_users").fetchall()
            if r["club_name"] not in valid_clubs
        ]
        if orphan_specials:
            add_result(
                "1. DB 스키마 및 무결성",
                "특수목적 계정 소속 동호회 참조 무결성",
                "FAIL",
                f"존재하지 않는 동호회 참조: {', '.join(orphan_specials)}"
            )
        else:
            add_result(
                "1. DB 스키마 및 무결성",
                "특수목적 계정 소속 동호회 참조 무결성",
                "PASS",
                "모든 특수목적 계정이 유효한 동호회와 연결됨"
            )

        invalid_hc = conn.execute("SELECT name, handicap FROM players WHERE handicap <= 0").fetchall()
        if invalid_hc:
            add_result(
                "1. DB 스키마 및 무결성",
                "선수 핸디캡(수지) 유효 범위",
                "FAIL",
                f"0 이하 비정상 수지 선수 {len(invalid_hc)}명 발견"
            )
        else:
            add_result(
                "1. DB 스키마 및 무결성",
                "선수 핸디캡(수지) 유효 범위",
                "PASS",
                "모든 등록 선수의 수지가 양수(+)로 정상"
            )

        # 미참조(고아) 영수증 이미지 파일 및 구버전 static/uploads/receipts 잔존 점검
        protected_rec_dir = os.path.join(PROJECT_ROOT, 'uploads', 'receipts')
        legacy_rec_dir = os.path.join(PROJECT_ROOT, 'static', 'uploads', 'receipts')
        db_receipt_names = set()
        try:
            for rr in conn.execute(
                "SELECT receipt_image FROM club_fee_ledger WHERE COALESCE(receipt_image, '') != ''"
            ).fetchall():
                bn = os.path.basename(str(rr["receipt_image"] or "").strip())
                if bn:
                    db_receipt_names.add(bn)
        except sqlite3.OperationalError:
            pass

        orphan_receipts = []
        legacy_exposed = []
        if os.path.isdir(protected_rec_dir):
            for fname in os.listdir(protected_rec_dir):
                if not fname.startswith('.') and os.path.isfile(os.path.join(protected_rec_dir, fname)):
                    if fname not in db_receipt_names:
                        orphan_receipts.append(fname)
        if os.path.isdir(legacy_rec_dir):
            for fname in os.listdir(legacy_rec_dir):
                if not fname.startswith('.') and os.path.isfile(os.path.join(legacy_rec_dir, fname)):
                    legacy_exposed.append(fname)

        if legacy_exposed:
            add_result(
                "1. DB 스키마 및 무결성",
                "영수증 파일 보호 경로 및 미참조(고아) 파일 점검",
                "WARN",
                f"구버전 정적 경로(static/uploads/receipts)에 파일 {len(legacy_exposed)}개 잔존 (영수증 조회 시 uploads/receipts로 자동 이관됨)"
            )
        elif orphan_receipts:
            add_result(
                "1. DB 스키마 및 무결성",
                "영수증 파일 보호 경로 및 미참조(고아) 파일 점검",
                "WARN",
                f"DB에 참조되지 않은 영수증 파일 {len(orphan_receipts)}개 감지: {', '.join(orphan_receipts[:3])}"
            )
        else:
            add_result(
                "1. DB 스키마 및 무결성",
                "영수증 파일 보호 경로 및 미참조(고아) 파일 점검",
                "PASS",
                f"영수증 파일이 정적 경로 외부(uploads/receipts)에 정상 보관 중이며 미참조 파일 0건 (DB 참조 {len(db_receipt_names)}건)"
            )
    finally:
        conn.close()

    # 보안 점검
    flask_env = (os.environ.get("FLASK_ENV") or "").strip().lower()
    is_debug_flag = bool(getattr(flask_app, "debug", False))
    has_secret_key = bool(getattr(flask_app, "secret_key", None))
    if not is_debug_flag and has_secret_key:
        add_result(
            "1-2. 보안 및 권한 인증",
            "운영 환경 디버거 노출 차단 및 영구 시크릿 키",
            "PASS",
            f"debug=False (FLASK_ENV='{flask_env or 'production'}'), 시크릿 키 설정 완료"
        )
    elif is_debug_flag:
        add_result(
            "1-2. 보안 및 권한 인증",
            "운영 환경 디버거 노출 차단 및 영구 시크릿 키",
            "WARN",
            "FLASK_ENV=development 로 디버그 모드 활성 상태"
        )
    else:
        add_result(
            "1-2. 보안 및 권한 인증",
            "운영 환경 디버거 노출 차단 및 영구 시크릿 키",
            "FAIL",
            "Flask secret_key가 설정되지 않았습니다."
        )

    with flask_app.test_client() as unauth_client:
        protected_probes = [
            ("POST", "/api/reset_all"),
            ("GET", "/api/backup_full"),
            ("GET", "/api/system/admins"),
            ("POST", "/api/system/admin/update"),
            ("GET", "/api/backups/browse_local"),
            ("GET", "/api/special_users"),
            ("GET", f"/api/clubs/attendance/{DIAG_CLUB}"),
            ("POST", "/api/clubs/fee_ledger/add"),
            ("GET", "/api/clubs/fee_ledger/receipt/__diag_probe__.png"),
            ("POST", "/api/clubs/live/update"),
            ("POST", "/api/clubs/live/close"),
            ("POST", "/api/clubs/match/save"),
            ("POST", "/api/update"),
        ]
        unprotected = []
        for m_type, p_url in protected_probes:
            probe_resp = unauth_client.open(p_url, method=m_type)
            if probe_resp.status_code != 401:
                unprotected.append(f"{m_type} {p_url} -> HTTP {probe_resp.status_code}")

        if not unprotected:
            add_result(
                "1-2. 보안 및 권한 인증",
                "백엔드 무인증 요청 차단(HTTP 401)",
                "PASS",
                f"핵심 보호 API {len(protected_probes)}종(관리·출석/회비·영수증·태블릿 쓰기 포함) 무인증 접근 시 모두 HTTP 401 차단 확인"
            )
        else:
            add_result(
                "1-2. 보안 및 권한 인증",
                "백엔드 무인증 요청 차단(HTTP 401)",
                "FAIL",
                f"무인증 차단 누락: {', '.join(unprotected)}"
            )