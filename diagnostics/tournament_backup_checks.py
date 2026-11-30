# diagnostics/tournament_backup_checks.py
# -*- coding: utf-8 -*-
# 6단계: 토너먼트 대진 엔진 전체 사이클 및 7단계: 환경설정·백업·복원 방어·Cron 스케줄러 진단 모듈

import os
import io
import json
import zipfile
import sqlite3
import tempfile
from diagnostics.common import DIAG_PREFIX, DIAG_CLUB_OTHER

try:
    from routes.club_backup_routes import _get_backups_dir
except ImportError:
    try:
        from club_backup_routes import _get_backups_dir
    except ImportError:
        _get_backups_dir = None


def run_tournament_checks(client, admin_headers, add_result):
    """6단계: 토너먼트 12강(2조 동시종료 대기), 태블릿 배정 조회, 6강 패자부활, 4강(2대), 결승(1·2번 전용) 및 초기화 후 역대기록 영구보존을 검증합니다."""
    t12_club = DIAG_CLUB_OTHER  # table_users 미등록 -> 기본 [1, 2, 3]번 테이블 배정 검증
    t12_players = [
        f"{DIAG_PREFIX}_T선수{idx}({100 + idx * 10})"
        for idx in range(1, 13)
    ]
    gen12_res = client.post("/api/generate", json={
        "players": t12_players,
        "mode": "similar",
        "table_count": 3,
        "club_name": t12_club
    }, headers=admin_headers).get_json() or {}
    t12_data = client.get("/api/data", headers=admin_headers).get_json() or {}
    r1_12 = (t12_data.get("matches") or [[]])[0]

    batch1_tables = [m.get("table_no") for m in r1_12[:3]] if len(r1_12) == 6 else []
    batch2_tables_init = [m.get("table_no") for m in r1_12[3:6]] if len(r1_12) == 6 else []

    # 당구대 태블릿 배정 매치 조회(/api/tournament/assigned_match) 검증
    assigned_t1 = client.get(
        f"/api/tournament/assigned_match?club_name={t12_club}&table_no=1"
    ).get_json() or {}
    assigned_ok = (
        assigned_t1.get("assigned") is True
        and (assigned_t1.get("match") or {}).get("rIdx") == 0
        and (assigned_t1.get("match") or {}).get("mIdx") == 0
    )

    # 1조 2경기만 완료 -> 3번 테이블 진행 중이므로 2조 배정 보류 확인
    batch_wait_ok = False
    batch2_assigned_ok = False
    semi_tables = []
    has_wildcard = False
    final_table = None

    if len(r1_12) == 6:
        client.post(
            "/api/update",
            json={"rIdx": 0, "mIdx": 0, "score1": 11, "score2": 4, "innings": 8, "winner": r1_12[0]["p1"]},
            headers=admin_headers
        )
        client.post(
            "/api/update",
            json={"rIdx": 0, "mIdx": 1, "score1": 13, "score2": 5, "innings": 9, "winner": r1_12[1]["p1"]},
            headers=admin_headers
        )
        t_mid_b1 = client.get("/api/data", headers=admin_headers).get_json() or {}
        r1_mid = (t_mid_b1.get("matches") or [[]])[0]
        batch_wait_ok = all(m.get("table_no") is None for m in r1_mid[3:6])

        # 1조 마지막 3번 경기 종료 -> 2조가 1·2·3번 테이블에 일괄 배정되는지 확인
        client.post(
            "/api/update",
            json={"rIdx": 0, "mIdx": 2, "score1": 15, "score2": 6, "innings": 10, "winner": r1_12[2]["p1"]},
            headers=admin_headers
        )
        t_after_b1 = client.get("/api/data", headers=admin_headers).get_json() or {}
        r1_after_b1 = (t_after_b1.get("matches") or [[]])[0]
        batch2_assigned_ok = ([m.get("table_no") for m in r1_after_b1[3:6]] == [1, 2, 3])

        # 2조 3경기 완료 -> 6강(Round 2, 3경기) 진입
        for m_i in (3, 4, 5):
            client.post(
                "/api/update",
                json={"rIdx": 0, "mIdx": m_i, "score1": 20, "score2": 7, "innings": 10, "winner": r1_12[m_i]["p1"]},
                headers=admin_headers
            )

        t_r2 = client.get("/api/data", headers=admin_headers).get_json() or {}
        r2_list = (t_r2.get("matches") or [[], []])[1] if len(t_r2.get("matches") or []) >= 2 else []

        # 6강 3경기 완료 (1번 매치 패자 득점률 최고 유도 -> 4강 패자부활 선발)
        if len(r2_list) == 3:
            client.post(
                "/api/update",
                json={"rIdx": 1, "mIdx": 0, "score1": 11, "score2": 12, "innings": 8, "winner": r2_list[0]["p1"]},
                headers=admin_headers
            )
            client.post(
                "/api/update",
                json={"rIdx": 1, "mIdx": 1, "score1": 15, "score2": 5, "innings": 9, "winner": r2_list[1]["p1"]},
                headers=admin_headers
            )
            client.post(
                "/api/update",
                json={"rIdx": 1, "mIdx": 2, "score1": 19, "score2": 4, "innings": 10, "winner": r2_list[2]["p1"]},
                headers=admin_headers
            )

        t_r3 = client.get("/api/data", headers=admin_headers).get_json() or {}
        r3_list = (t_r3.get("matches") or [])[2] if len(t_r3.get("matches") or []) >= 3 else []
        has_wildcard = any(m.get("is_wildcard_match") for m in r3_list)
        semi_tables = [m.get("table_no") for m in r3_list if m.get("table_no")]

        # 4강 2경기 완료 -> 결승전(Round 4, 1경기, 1·2번 테이블 전용 배정) 진입
        if len(r3_list) == 2:
            client.post(
                "/api/update",
                json={"rIdx": 2, "mIdx": 0, "score1": 11, "score2": 8, "innings": 7, "winner": r3_list[0]["p1"]},
                headers=admin_headers
            )
            client.post(
                "/api/update",
                json={"rIdx": 2, "mIdx": 1, "score1": 19, "score2": 10, "innings": 9, "winner": r3_list[1]["p1"]},
                headers=admin_headers
            )

        t_r4 = client.get("/api/data", headers=admin_headers).get_json() or {}
        r4_list = (t_r4.get("matches") or [])[3] if len(t_r4.get("matches") or []) >= 4 else []
        if len(r4_list) == 1:
            final_table = r4_list[0].get("table_no")
            client.post(
                "/api/update",
                json={"rIdx": 3, "mIdx": 0, "score1": 11, "score2": 9, "innings": 8, "winner": r4_list[0]["p1"]},
                headers=admin_headers
            )

        # 역대 대회 기록 영구 저장 후 대진표 초기화 시 보존 여부 검증
        client.post("/api/clubs/match/save", json={
            "club_name": t12_club,
            "p1_name": f"{DIAG_PREFIX}_T선수1", "p2_name": f"{DIAG_PREFIX}_T선수9",
            "p1_handicap": 110, "p2_handicap": 190,
            "score1": 11, "score2": 9, "innings": 8, "winner": f"{DIAG_PREFIX}_T선수1",
            "match_type": "tournament", "tournament_round": "결승전 (Final)"
        }, headers=admin_headers)

    reset_t = client.post("/api/reset", headers=admin_headers).get_json() or {}
    t_after_reset = client.get("/api/data", headers=admin_headers).get_json() or {}
    assigned_after_reset = client.get(
        f"/api/tournament/assigned_match?club_name={t12_club}&table_no=1"
    ).get_json() or {}
    t12_hist_after = client.get(f"/api/clubs/history/{t12_club}", headers=admin_headers).get_json() or []
    archive_preserved_ok = any(
        h.get("match_type") == "tournament" and "결승" in (h.get("tournament_round") or "")
        for h in t12_hist_after
    )

    tourney_full_ok = (
        gen12_res.get("status") == "ok"
        and batch1_tables == [1, 2, 3]
        and batch2_tables_init == [None, None, None]
        and assigned_ok
        and batch_wait_ok
        and batch2_assigned_ok
        and has_wildcard
        and semi_tables == [1, 2]
        and final_table in (1, 2)
        and reset_t.get("status") == "ok"
        and len(t_after_reset.get("matches") or []) == 0
        and assigned_after_reset.get("assigned") is False
        and archive_preserved_ok
    )
    add_result(
        "6. 토너먼트 대진 엔진",
        "12강 2조 동시종료 대기 · 태블릿 배정 · 패자부활 4강(2대) · 결승(1·2번) · 초기화 후 역대기록 보존",
        "PASS" if tourney_full_ok else "FAIL",
        "12강 1조(1·2·3번) 동시 종료 후 2조 배정, 태블릿 배정조회, 패자부활 4강(1·2번), 결승(#1), 초기화 후 대회전적 영구보존 모두 정상" if tourney_full_ok else f"토너먼트 흐름 오류 (b1={batch1_tables}, wait={batch_wait_ok}, b2={batch2_assigned_ok}, wc={has_wildcard}, semi={semi_tables}, final={final_table}, arc={archive_preserved_ok})"
    )


def run_backup_config_checks(client, admin_headers, add_result):
    """7단계: 환경설정, 단일 DB 및 통합 ZIP 백업 무결성, 손상 DB/Zip Slip 복원 차단 및 Cron 스케줄러를 검증합니다."""
    cfg_post = client.post("/api/system/config", json={"foul_floor_zero": "true"}, headers=admin_headers)
    cfg_get = client.get("/api/system/config").get_json() or {}
    backup_res = client.get("/api/backup", headers=admin_headers)
    backup_bytes = backup_res.get_data() or b""
    backup_res.close()

    backup_integrity_ok = False
    if backup_res.status_code == 200 and backup_bytes.startswith(b"SQLite format 3"):
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
                tf.write(backup_bytes)
                tmp_path = tf.name
            b_conn = sqlite3.connect(tmp_path)
            chk_row = b_conn.execute("PRAGMA integrity_check").fetchone()
            b_conn.close()
            backup_integrity_ok = (chk_row is not None and chk_row[0] == "ok")
        finally:
            if tmp_path and os.path.exists(tmp_path):
                os.remove(tmp_path)

    cfg_ok = (cfg_post.status_code == 200 and cfg_get.get("foul_floor_zero") == "true")
    add_result(
        "7. 환경설정·백업 및 복원 방어",
        "환경설정 저장/조회 및 단일 DB 백업 무결성(PRAGMA integrity_check)",
        "PASS" if (cfg_ok and backup_integrity_ok) else "FAIL",
        "파울 하한선 설정 반영 및 SQLite 백업 파일 무결성 검증(ok) 통과" if (cfg_ok and backup_integrity_ok) else f"설정/백업 오류 (cfg={cfg_ok}, integrity={backup_integrity_ok})"
    )

    # 통합 ZIP 백업(/api/backup_full) 무결성(소스+DB+매니페스트) 검증
    full_zip_res = client.get("/api/backup_full", headers=admin_headers)
    full_zip_bytes = full_zip_res.get_data() or b""
    full_zip_res.close()
    full_zip_ok = False
    full_zip_src_cnt = 0
    if full_zip_res.status_code == 200 and full_zip_bytes:
        try:
            with zipfile.ZipFile(io.BytesIO(full_zip_bytes), 'r') as zf:
                z_names = set(zf.namelist())
                if 'billiards.db' in z_names and 'backup_manifest.json' in z_names and 'app.py' in z_names:
                    manifest_obj = json.loads(zf.read('backup_manifest.json').decode('utf-8'))
                    full_zip_src_cnt = int(manifest_obj.get('source_file_count') or 0)
                    tmp_zdb = None
                    try:
                        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as ztf:
                            ztf.write(zf.read('billiards.db'))
                            tmp_zdb = ztf.name
                        z_conn = sqlite3.connect(tmp_zdb)
                        z_chk = z_conn.execute("PRAGMA integrity_check").fetchone()
                        z_conn.close()
                        full_zip_ok = (z_chk is not None and z_chk[0] == 'ok' and full_zip_src_cnt > 0)
                    finally:
                        if tmp_zdb and os.path.exists(tmp_zdb):
                            os.remove(tmp_zdb)
        except Exception:
            full_zip_ok = False

    add_result(
        "7. 환경설정·백업 및 복원 방어",
        "통합 ZIP 백업(/api/backup_full) 소스+DB 스냅샷 무결성",
        "PASS" if full_zip_ok else "FAIL",
        f"통합 ZIP 내 app.py·매니페스트(소스 {full_zip_src_cnt}개)·billiards.db(integrity ok) 모두 정상" if full_zip_ok else "통합 ZIP 백업 생성 또는 내부 DB 무결성 오류"
    )

    # 비정상 .db 및 경로이탈(Zip Slip) .zip 복원 파일 차단 검증 (임시 안전백업 자동 정리)
    bad_restore = client.post(
        "/api/restore",
        data={"backup_file": (io.BytesIO(b"INVALID_SQLITE_FILE_CONTENT"), "broken.db")},
        content_type="multipart/form-data",
        headers=admin_headers
    )

    bkp_dir_before = _get_backups_dir() if callable(_get_backups_dir) else None
    before_safety_files = set(os.listdir(bkp_dir_before)) if (bkp_dir_before and os.path.isdir(bkp_dir_before)) else set()
    evil_zip_buf = io.BytesIO()
    with zipfile.ZipFile(evil_zip_buf, 'w') as ezf:
        ezf.writestr('../__diag_escape__.txt', 'blocked')
    evil_zip_buf.seek(0)
    try:
        bad_zip_restore = client.post(
            "/api/restore_full",
            data={"backup_file": (evil_zip_buf, "evil_path.zip")},
            content_type="multipart/form-data",
            headers=admin_headers
        )
    finally:
        if bkp_dir_before and os.path.isdir(bkp_dir_before):
            for fn in (set(os.listdir(bkp_dir_before)) - before_safety_files):
                if fn.startswith("auto_pre_restore_") and fn.endswith(".zip"):
                    try:
                        os.remove(os.path.join(bkp_dir_before, fn))
                    except OSError:
                        pass

    clubs_still_ok = client.get("/api/clubs").status_code == 200
    restore_guard_ok = (
        (bad_restore.status_code in (400, 500) or (bad_restore.get_json() or {}).get("status") == "error")
        and bad_zip_restore.status_code == 400
        and clubs_still_ok
    )
    add_result(
        "7. 환경설정·백업 및 복원 방어",
        "손상 .db 및 경로이탈(Zip Slip) .zip 복원 차단·운영 DB 보호",
        "PASS" if restore_guard_ok else "FAIL",
        "손상 .db 및 경로이탈(../) .zip 업로드 시 복원을 안전 차단(HTTP 400)하고 운영 DB 무결성 유지" if restore_guard_ok else f"복원 방어 응답 확인 필요 (db={bad_restore.status_code}, zip={bad_zip_restore.status_code})"
    )

    # 자동 백업 스케줄러(Cron 표현식 유효성 검증 및 설정 저장·조회)
    bad_cron_res = client.post("/api/backups/auto/config", json={
        "auto_backup_enabled": False,
        "auto_backup_schedule_mode": "cron",
        "auto_backup_cron_expr": "invalid_cron_expr"
    }, headers=admin_headers)
    good_cron_res = client.post("/api/backups/auto/config", json={
        "auto_backup_enabled": False,
        "auto_backup_schedule_mode": "cron",
        "auto_backup_cron_expr": "0 3 * * *"
    }, headers=admin_headers)
    auto_bkp_get = client.get("/api/backups/auto", headers=admin_headers).get_json() or {}
    cron_ok = (
        bad_cron_res.status_code == 400
        and good_cron_res.status_code == 200
        and (good_cron_res.get_json() or {}).get("schedule_mode") == "cron"
        and auto_bkp_get.get("status") == "ok"
        and auto_bkp_get.get("cron_expr") == "0 3 * * *"
    )
    add_result(
        "7. 환경설정·백업 및 복원 방어",
        "자동 백업 스케줄러 Cron 표현식 검증 및 설정 조회",
        "PASS" if cron_ok else "FAIL",
        "잘못된 Cron 식 차단(400), 정상 Cron 식('0 3 * * *') 저장 및 백업 목록 API 응답 정상" if cron_ok else f"Cron 스케줄러 오류 (bad={bad_cron_res.status_code}, good={good_cron_res.status_code})"
    )