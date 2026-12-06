# diagnostics/common.py
# -*- coding: utf-8 -*-
# 진단 엔진 공용 상수, 프로젝트 루트 경로, 테스트 픽스처 생성 및 임시 아티팩트 정리 모듈

import os
import sqlite3
from database import get_db_connection

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DIAG_PREFIX = "__DIAG_TEST__"
DIAG_CLUB = f"{DIAG_PREFIX}_동호회A"
DIAG_CLUB_RENAMED = f"{DIAG_PREFIX}_동호회A_변경"
DIAG_CLUB_OTHER = f"{DIAG_PREFIX}_동호회B"
DIAG_ADMIN_ID = f"{DIAG_PREFIX}_admin"
DIAG_TEMP_ADMIN_ID = f"{DIAG_PREFIX}_temp_admin"

# 영수증 업로드 테스트용 최소 유효 1x1 PNG 바이너리
DIAG_TINY_PNG = (
    b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01'
    b'\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01'
    b'\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82'
)

SCAN_EXCLUDE_DIRS = {
    '__pycache__', '.git', '.venv', 'venv', 'env', 'node_modules',
    'backups', 'merged_txt', 'uploads', '.pytest_cache', '.idea', '.vscode'
}


def setup_diagnostic_fixtures(client, admin_headers):
    """API 통합 점검용 공통 테스트 데이터(동호회 2개, 선수, 당구대 계정, 특수목적 계정)를 생성합니다."""
    res_club_a = client.post(
        "/api/clubs",
        json={"name": DIAG_CLUB, "password": ""},
        headers=admin_headers
    )
    res_club_b = client.post(
        "/api/clubs",
        json={"name": DIAG_CLUB_OTHER, "password": "club_pw_99"},
        headers=admin_headers
    )

    test_players = [
        (f"{DIAG_PREFIX}_선수1", 100),
        (f"{DIAG_PREFIX}_선수2", 150),
        (f"{DIAG_PREFIX}_선수3", 200),
        (f"{DIAG_PREFIX}_선수4", 250),
        (f"{DIAG_PREFIX}_선수5", 120),
        (f"{DIAG_PREFIX}_선수6", 180),
    ]
    p_ok = all(
        client.post(
            "/api/players",
            json={"name": pn, "handicap": phc, "club": DIAG_CLUB},
            headers=admin_headers
        ).status_code == 200
        for pn, phc in test_players
    )
    client.post(
        "/api/players",
        json={"name": f"{DIAG_PREFIX}_타동호회선수", "handicap": 150, "club": DIAG_CLUB_OTHER},
        headers=admin_headers
    )
    client.post(
        "/api/players",
        json={"name": f"{DIAG_PREFIX}_선수3", "handicap": 150, "club": DIAG_CLUB_OTHER},
        headers=admin_headers
    )

    t_user_id = f"{DIAG_PREFIX}_table1"
    s_tv_id = f"{DIAG_PREFIX}_tv1"
    s_club_mgr_id = f"{DIAG_PREFIX}_clubmgr1"

    r_tu = client.post("/api/table_users", json={
        "user_id": t_user_id,
        "password": "test_pw_1234",
        "club_name": DIAG_CLUB,
        "table_no": 99,
        "game_rule": "4p_3ball_1cushion",
        "cushion_config": {"c3": 1, "free": 0}
    }, headers=admin_headers)
    r_tv = client.post("/api/special_users", json={
        "user_id": s_tv_id,
        "password": "test_pw_1234",
        "club_name": DIAG_CLUB,
        "purpose": "tv_monitor",
        "description": "점검용 TV"
    }, headers=admin_headers)
    r_cm = client.post("/api/special_users", json={
        "user_id": s_club_mgr_id,
        "password": "test_pw_1234",
        "club_name": DIAG_CLUB,
        "purpose": "club_admin",
        "description": "점검용 동호회 운영자"
    }, headers=admin_headers)

    return {
        "res_club_a": res_club_a,
        "res_club_b": res_club_b,
        "p_ok": p_ok,
        "t_user_id": t_user_id,
        "s_tv_id": s_tv_id,
        "s_club_mgr_id": s_club_mgr_id,
        "r_tu": r_tu,
        "r_tv": r_tv,
        "r_cm": r_cm,
        "active_club_name": DIAG_CLUB,
    }


def _diag_like_pattern(prefix):
    """LIKE 패턴용 접두사 이스케이프: '_'와 '%'를 와일드카드가 아닌 문자 그대로 매칭합니다.

    기존 패턴 '__DIAG_TEST__%'은 '_'가 와일드카드라 의도하지 않은 ID까지
    매칭할 수 있었습니다 (과다 삭제 위험). ESCAPE '\'와 함께 사용합니다.
    """
    escaped = (
        str(prefix)
        .replace('\\', '\\\\')
        .replace('_', '\\_')
        .replace('%', '\\%')
    )
    return escaped + '%'


def cleanup_diagnostic_artifacts(saved_tournament_row, saved_configs):
    """점검에 사용된 임시 테스트 데이터·영수증 파일·세션·로그인 실패 카운터를 완전히 정리하고 기존 대회/시스템 설정을 원상복구합니다.

    임시 데이터 삭제분은 원복 단계보다 먼저 커밋합니다. 원복 단계에서
    오류가 나면 그전에는 전체 트랜잭션이 롤백되어 임시 관리자 계정까지
    그대로 남았는데, 이제는 삭제분이 확정된 뒤 원복만 별도로 시도합니다.
    """
    conn = get_db_connection()
    cursor = conn.cursor()
    receipt_dirs = (
        os.path.join(PROJECT_ROOT, 'uploads', 'receipts'),
        os.path.join(PROJECT_ROOT, 'static', 'uploads', 'receipts'),
    )

    try:
        clubs_to_clean = (DIAG_CLUB, DIAG_CLUB_RENAMED, DIAG_CLUB_OTHER)
        for cname in clubs_to_clean:
            # 점검 중 업로드된 임시 영수증 이미지 파일 디스크 정리 (신규 보호 경로 및 구버전 경로 모두 정리)
            try:
                rec_rows = cursor.execute(
                    "SELECT receipt_image FROM club_fee_ledger WHERE club_name = ? AND COALESCE(receipt_image, '') != ''",
                    (cname,)
                ).fetchall()
                for rr in rec_rows:
                    rf = os.path.basename(str(rr["receipt_image"] or "").strip())
                    if rf:
                        for rdir in receipt_dirs:
                            rpath = os.path.join(rdir, rf)
                            if os.path.isfile(rpath):
                                try:
                                    os.remove(rpath)
                                except OSError:
                                    pass
            except sqlite3.OperationalError:
                pass

            for tbl, col in [
                ("club_live_tables", "club_name"),
                ("club_match_history", "club_name"),
                ("match_detailed_history", "club_name"),
                ("player_handicap_history", "club_name"),
                ("table_users", "club_name"),
                ("special_users", "club_name"),
                ("club_attendance", "club_name"),
                ("club_meeting_dates", "club_name"),
                ("club_fee_ledger", "club_name"),
                ("players", "club"),
                ("clubs", "name"),
            ]:
                try:
                    cursor.execute(f"DELETE FROM {tbl} WHERE {col} = ?", (cname,))
                except sqlite3.OperationalError:
                    pass
            try:
                cursor.execute("DELETE FROM system_config WHERE key LIKE ?", (f"remote_adjust_sync:{cname}:%",))
            except sqlite3.OperationalError:
                pass

        diag_pattern = _diag_like_pattern(DIAG_PREFIX)
        for tbl, col in [
            ("players", "name"),
            ("player_handicap_history", "player_name"),
            ("table_users", "user_id"),
            ("special_users", "user_id"),
            ("admin_sessions", "admin_id"),
            ("admins", "admin_id"),
        ]:
            try:
                cursor.execute(f"DELETE FROM {tbl} WHERE {col} LIKE ? ESCAPE '\\'", (diag_pattern,))
            except sqlite3.OperationalError:
                pass

        try:
            cursor.execute(
                "DELETE FROM login_rate_limits WHERE LOWER(user_id) LIKE ? ESCAPE '\\'",
                (_diag_like_pattern(DIAG_PREFIX.lower()),)
            )
        except sqlite3.OperationalError:
            pass

        # 임시 데이터 삭제분을 먼저 커밋합니다. 이후 원복 단계에서 오류가 나도
        # 임시 관리자 계정 등 삭제분이 롤백되지 않습니다.
        conn.commit()

        # 기존 토너먼트 상태 원복 (실패해도 삭제분에는 영향 없음)
        try:
            if saved_tournament_row is not None:
                cursor.execute(
                    "INSERT OR REPLACE INTO tournament_state (id, data) VALUES (1, ?)",
                    (saved_tournament_row,)
                )
            else:
                cursor.execute("DELETE FROM tournament_state WHERE id = 1")
            conn.commit()
        except sqlite3.OperationalError:
            conn.rollback()

        # 기존 system_config 원복 (점검 중 새로 생긴 키는 제거하고 원래 키/값 복원; 실패해도 삭제분에는 영향 없음)
        if saved_configs is not None:
            try:
                saved_keys = set(saved_configs.keys())
                try:
                    cur_keys = {r["key"] for r in cursor.execute("SELECT key FROM system_config").fetchall()}
                    for extra_key in (cur_keys - saved_keys):
                        if extra_key != 'flask_secret_key':
                            cursor.execute("DELETE FROM system_config WHERE key = ?", (extra_key,))
                except sqlite3.OperationalError:
                    pass

                for k, v in saved_configs.items():
                    cursor.execute(
                        "INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)",
                        (k, v)
                    )
                conn.commit()
            except sqlite3.OperationalError:
                conn.rollback()
    finally:
        conn.close()