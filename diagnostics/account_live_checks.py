# diagnostics/account_live_checks.py
# -*- coding: utf-8 -*-
# 2단계: 관리자 CRUD·권한 격리·중복접속·승급 및 3단계: 실시간 다인전·원격보정·TV/QR 뷰어 진단 모듈

import json
from datetime import datetime
from urllib.parse import quote
from diagnostics.common import (
    DIAG_PREFIX,
    DIAG_CLUB,
    DIAG_CLUB_RENAMED,
    DIAG_CLUB_OTHER,
    DIAG_TEMP_ADMIN_ID,
)


def run_admin_account_checks(client, admin_headers, fixtures, add_result):
    """2단계: 관리자 CRUD, 최고관리자 추가/삭제, 동호회 비번, 권한 격리, 중복접속 ON/OFF, 강제종료 및 수지 승급/원복을 검증합니다."""
    res_club_a = fixtures["res_club_a"]
    res_club_b = fixtures["res_club_b"]
    p_ok = fixtures["p_ok"]
    t_user_id = fixtures["t_user_id"]
    s_tv_id = fixtures["s_tv_id"]
    s_club_mgr_id = fixtures["s_club_mgr_id"]
    r_tu = fixtures["r_tu"]
    r_tv = fixtures["r_tv"]
    r_cm = fixtures["r_cm"]
    active_club_name = fixtures["active_club_name"]

    admins_list_res = client.get("/api/system/admins", headers=admin_headers).get_json() or {}
    crud_ok = (
        res_club_a.status_code == 200 and res_club_b.status_code == 200
        and p_ok
        and r_tu.status_code == 200 and r_tu.get_json().get("status") == "ok"
        and r_tv.status_code == 200 and r_tv.get_json().get("status") == "ok"
        and r_cm.status_code == 200 and r_cm.get_json().get("status") == "ok"
        and admins_list_res.get("status") == "ok"
        and isinstance(admins_list_res.get("admins"), list)
    )
    add_result(
        "2. 관리자 계정·권한 격리",
        "동호회·선수·당구대·특수목적(운영자/TV) 계정 생성 및 관리자 목록 조회",
        "PASS" if crud_ok else "FAIL",
        "동호회 2개, 선수 6명, 당구대, TV, 동호회 전용 운영자 계정 생성 및 관리자 목록 조회 정상" if crud_ok else "일부 계정 또는 선수 생성 응답 오류"
    )

    # 최고 관리자 추가·로그인·삭제 및 동호회 비밀번호 검증
    add_adm = client.post("/api/system/admin/update", json={
        "admin_id": DIAG_TEMP_ADMIN_ID, "admin_password": "diag_strong_pw_77"
    }, headers=admin_headers)
    adm_login_ok = client.post("/api/system/login", json={
        "user_id": DIAG_TEMP_ADMIN_ID, "password": "diag_strong_pw_77"
    }).get_json() or {}
    adm_list_after = (client.get("/api/system/admins", headers=admin_headers).get_json() or {}).get("admins") or []
    temp_adm_entry = next((a for a in adm_list_after if a.get("admin_id") == DIAG_TEMP_ADMIN_ID), None)
    del_adm = client.delete(f"/api/system/admins/{DIAG_TEMP_ADMIN_ID}", headers=admin_headers)
    adm_login_after_del = client.post("/api/system/login", json={
        "user_id": DIAG_TEMP_ADMIN_ID, "password": "diag_strong_pw_77"
    })
    club_pw_bad = client.post("/api/clubs/verify", json={"name": DIAG_CLUB_OTHER, "password": "wrong_pw"})
    club_pw_ok = client.post("/api/clubs/verify", json={"name": DIAG_CLUB_OTHER, "password": "club_pw_99"})

    adm_crud_ok = (
        add_adm.status_code == 200
        and adm_login_ok.get("status") == "ok" and adm_login_ok.get("role") == "admin"
        and temp_adm_entry is not None and temp_adm_entry.get("is_default_password") is False
        and del_adm.status_code == 200
        and adm_login_after_del.status_code == 401
        and club_pw_bad.status_code == 401
        and club_pw_ok.status_code == 200 and (club_pw_ok.get_json() or {}).get("valid") is True
    )
    add_result(
        "2. 관리자 계정·권한 격리",
        "최고 관리자 추가·로그인·삭제 및 동호회 비밀번호 검증",
        "PASS" if adm_crud_ok else "FAIL",
        "임시 관리자 추가·보안비번 판별·삭제 후 로그인 차단(401) 및 동호회 비번 검증(401/200) 정상" if adm_crud_ok else "최고 관리자 CRUD 또는 동호회 비밀번호 검증 오류"
    )

    # 동호회 이름 변경 연쇄 동기화 검증
    clubs_list = client.get("/api/clubs", headers=admin_headers).get_json() or []
    diag_club_obj = next((c for c in clubs_list if c["name"] == DIAG_CLUB), None)
    if diag_club_obj:
        r_edit = client.put(
            f"/api/clubs/{diag_club_obj['id']}",
            json={"name": DIAG_CLUB_RENAMED},
            headers=admin_headers
        )
        if r_edit.status_code == 200:
            active_club_name = DIAG_CLUB_RENAMED
            fixtures["active_club_name"] = active_club_name
        specials_after = client.get("/api/special_users", headers=admin_headers).get_json() or []
        tusers_after = client.get("/api/table_users", headers=admin_headers).get_json() or []
        players_after = client.get(f"/api/players?club={active_club_name}", headers=admin_headers).get_json() or []

        s_synced = (
            any(u["user_id"] == s_tv_id and u["club_name"] == active_club_name for u in specials_after)
            and any(u["user_id"] == s_club_mgr_id and u["club_name"] == active_club_name for u in specials_after)
        )
        t_synced = any(u["user_id"] == t_user_id and u["club_name"] == active_club_name for u in tusers_after)
        p_synced = len(players_after) == 6
        add_result(
            "2. 관리자 계정·권한 격리",
            "동호회명 변경 시 하위 계정·선수 연쇄 동기화",
            "PASS" if (r_edit.status_code == 200 and s_synced and t_synced and p_synced) else "FAIL",
            "소속 선수 6명, 당구대 계정, TV·운영자 계정의 동호회명이 자동 동기화됨" if (s_synced and t_synced and p_synced) else "연쇄 동기화 일부 누락"
        )
    else:
        tusers_after = []
        add_result("2. 관리자 계정·권한 격리", "동호회명 변경 시 하위 계정·선수 연쇄 동기화", "FAIL", "테스트 동호회 조회 실패")

    # 동호회 전용 운영자(club_admin) 로그인 및 타 동호회/시스템 설정 차단(403/401) 검증
    login_cm = client.post("/api/system/login", json={"user_id": s_club_mgr_id, "password": "test_pw_1234"}).get_json() or {}
    cm_token = login_cm.get("session_token") or ""
    cm_headers = {"Authorization": f"Bearer {cm_token}", "X-Admin-Token": cm_token}

    cm_own_clubs = client.get("/api/clubs", headers=cm_headers).get_json() or []
    cm_other_hist = client.get(f"/api/clubs/history/{DIAG_CLUB_OTHER}", headers=cm_headers)
    cm_other_att = client.get(f"/api/clubs/attendance/{DIAG_CLUB_OTHER}", headers=cm_headers)
    cm_other_player_add = client.post("/api/players", json={"name": f"{DIAG_PREFIX}_침입", "handicap": 100, "club": DIAG_CLUB_OTHER}, headers=cm_headers)
    cm_sys_backup = client.get("/api/backup_full", headers=cm_headers)
    cm_sys_specials = client.get("/api/special_users", headers=cm_headers)

    isolation_ok = (
        login_cm.get("status") == "ok"
        and login_cm.get("role") == "club_admin"
        and login_cm.get("club_name") == active_club_name
        and len(cm_own_clubs) == 1 and cm_own_clubs[0]["name"] == active_club_name
        and cm_other_hist.status_code == 403
        and cm_other_att.status_code == 403
        and cm_other_player_add.status_code == 403
        and cm_sys_backup.status_code == 401
        and cm_sys_specials.status_code == 401
    )
    add_result(
        "2. 관리자 계정·권한 격리",
        "동호회 전용 운영자(club_admin) 타 동호회(403) 및 시스템 설정(401) 격리",
        "PASS" if isolation_ok else "FAIL",
        "본인 동호회만 조회·운영 가능하며 타 동호회(403) 및 시스템 백업·특수계정(401) 접근이 완벽 차단됨" if isolation_ok else f"격리 오류 (hist={cm_other_hist.status_code}, att={cm_other_att.status_code}, add={cm_other_player_add.status_code}, bkp={cm_sys_backup.status_code})"
    )

    # 태블릿 중복 접속 차단(OFF: 409) · 중복 허용(ON: 다중 기기 개별 로그아웃) · TV 분기 검증
    client.post("/api/system/config", json={"allow_table_duplicate_login": "false"}, headers=admin_headers)
    login_tu = client.post("/api/system/login", json={"user_id": t_user_id, "password": "test_pw_1234"}).get_json() or {}
    dup_resp = client.post("/api/system/login", json={"user_id": t_user_id, "password": "test_pw_1234"})
    login_tv = client.post("/api/system/login", json={"user_id": s_tv_id, "password": "test_pw_1234"}).get_json() or {}
    tu_token = login_tu.get("session_token")
    chk_valid = client.post("/api/system/check_session", json={
        "user_id": t_user_id, "session_token": tu_token, "role": "user"
    }).get_json() or {}

    # 중복 접속 ON 전환 -> 2번째 기기 동시 로그인 및 1번째 기기만 개별 로그아웃 검증
    client.post("/api/system/config", json={"allow_table_duplicate_login": "true"}, headers=admin_headers)
    login_tu_dev2 = client.post("/api/system/login", json={"user_id": t_user_id, "password": "test_pw_1234"})
    tu_token_dev2 = (login_tu_dev2.get_json() or {}).get("session_token") or ""
    client.post("/api/system/logout", json={"user_id": t_user_id, "session_token": tu_token, "role": "user"})
    chk_dev1_after = client.post("/api/system/check_session", json={
        "user_id": t_user_id, "session_token": tu_token, "role": "user"
    }).get_json() or {}
    chk_dev2_after = client.post("/api/system/check_session", json={
        "user_id": t_user_id, "session_token": tu_token_dev2, "role": "user"
    }).get_json() or {}
    client.post("/api/system/config", json={"allow_table_duplicate_login": "false"}, headers=admin_headers)

    login_ok = (
        login_tu.get("status") == "ok" and bool(tu_token)
        and dup_resp.status_code == 409
        and chk_valid.get("valid") is True
        and login_tv.get("is_tv_monitor") is True
        and login_tv.get("club_name") == active_club_name
        and login_tu_dev2.status_code == 200 and bool(tu_token_dev2)
        and chk_dev1_after.get("valid") is False
        and chk_dev2_after.get("valid") is True
    )
    add_result(
        "2. 관리자 계정·권한 격리",
        "태블릿 중복접속 차단(409)·허용(다중기기 개별로그아웃) 및 TV 분기",
        "PASS" if login_ok else "FAIL",
        "중복접속 OFF 차단(409), ON 다중기기 동시접속·개별 로그아웃 유지, TV 분기(is_tv_monitor) 모두 정상" if login_ok else f"로그인/중복제어 불일치 (dup={dup_resp.status_code}, dev2={login_tu_dev2.status_code}, d1={chk_dev1_after.get('valid')}, d2={chk_dev2_after.get('valid')})"
    )

    tu_obj = next((u for u in tusers_after if u["user_id"] == t_user_id), None)
    if tu_obj and tu_token_dev2:
        term_res = client.post(f"/api/table_users/force_terminate/{tu_obj['id']}", headers=cm_headers).get_json() or {}
        chk_after_term = client.post("/api/system/check_session", json={
            "user_id": t_user_id, "session_token": tu_token_dev2, "role": "user"
        }).get_json() or {}

        relogin = client.post("/api/system/login", json={"user_id": t_user_id, "password": "test_pw_1234"}).get_json() or {}
        relogin_token = relogin.get("session_token")
        bulk_res = client.post("/api/table_users/bulk_logout_idle", json={"club_name": active_club_name}, headers=cm_headers).get_json() or {}
        chk_after_bulk = client.post("/api/system/check_session", json={
            "user_id": t_user_id, "session_token": relogin_token, "role": "user"
        }).get_json() or {}

        term_ok = (
            term_res.get("status") == "ok" and chk_after_term.get("valid") is False
            and bulk_res.get("status") == "ok" and chk_after_bulk.get("valid") is False
        )
        add_result(
            "2. 관리자 계정·권한 격리",
            "강제종료 세션 차단 및 미사용 당구대 일괄 로그아웃",
            "PASS" if term_ok else "FAIL",
            "강제종료 및 일괄 로그아웃 시 태블릿 세션이 즉시 무효화(valid=false)됨" if term_ok else "세션 무효화 오류"
        )
    else:
        add_result("2. 관리자 계정·권한 격리", "강제종료 세션 차단 및 미사용 당구대 일괄 로그아웃", "FAIL", "당구대 계정 ID 조회 실패")

    # 수지(핸디캡) 승급 승인 · 원복 · 이력 초기화 검증
    p1_n = f"{DIAG_PREFIX}_선수1"
    pr_res = client.post("/api/players/promote", json={
        "player_name": p1_n,
        "club_name": active_club_name,
        "target_handicap": 120,
        "reason": "정밀점검 승급 테스트"
    }, headers=cm_headers)
    plist_promoted = client.get(f"/api/players?club={active_club_name}", headers=admin_headers).get_json() or []
    hc_after_promote = next((p["handicap"] for p in plist_promoted if p["name"] == p1_n), None)

    rv_res = client.post("/api/players/revert_handicap", json={
        "player_name": p1_n,
        "club_name": active_club_name
    }, headers=cm_headers)
    plist_reverted = client.get(f"/api/players?club={active_club_name}", headers=admin_headers).get_json() or []
    hc_after_revert = next((p["handicap"] for p in plist_reverted if p["name"] == p1_n), None)

    clr_res = client.post("/api/players/clear_handicap_history", json={
        "player_name": p1_n,
        "club_name": active_club_name
    }, headers=cm_headers)
    hist_after_clr = client.get(f"/api/players/handicap_history/{p1_n}?club_name={active_club_name}", headers=admin_headers).get_json() or []

    promo_ok = (
        pr_res.status_code == 200 and hc_after_promote == 120
        and rv_res.status_code == 200 and hc_after_revert == 100
        and clr_res.status_code == 200 and len(hist_after_clr) == 0
    )
    add_result(
        "2. 관리자 계정·권한 격리",
        "수지(핸디캡) 승급 승인 · 최근 승급 취소(원복) · 이력 초기화",
        "PASS" if promo_ok else "FAIL",
        f"수지 승급(100➔{hc_after_promote}), 원복({hc_after_promote}➔{hc_after_revert}), 이력 초기화 모두 정상" if promo_ok else f"승급/원복/초기화 불일치 (promo={hc_after_promote}, rev={hc_after_revert}, hist={len(hist_after_clr)})"
    )


def run_live_viewer_checks(client, admin_headers, fixtures, add_result):
    """3단계: 실시간 다인전(3인·4인·팀전), 태블릿 인증, 동명이인 잠금 격리, 원격보정 역동기화, TV 보드 및 사용자정의 룰 QR 뷰어를 검증합니다."""
    active_club_name = fixtures["active_club_name"]
    t_user_id = fixtures["t_user_id"]

    client.post("/api/table_users/bulk_logout_idle", json={"club_name": active_club_name}, headers=admin_headers)
    live_login = client.post("/api/system/login", json={"user_id": t_user_id, "password": "test_pw_1234"}).get_json() or {}
    live_tok = live_login.get("session_token") or ""
    table_headers = {
        "X-Table-User": quote(t_user_id),
        "X-Table-Token": live_tok
    }

    today_iso = datetime.now().strftime("%Y-%m-%d")
    client.post("/api/clubs/attendance/toggle", json={
        "club_name": active_club_name, "attendance_date": today_iso,
        "player_name": f"{DIAG_PREFIX}_선수1", "attendance_status": "attended"
    }, headers=admin_headers)
    client.post("/api/clubs/attendance/toggle", json={
        "club_name": active_club_name, "attendance_date": today_iso,
        "player_name": f"{DIAG_PREFIX}_선수4", "attendance_status": "attended"
    }, headers=admin_headers)

    upd_3p_resp = client.post("/api/clubs/live/update", json={
        "club_name": active_club_name,
        "table_no": 99,
        "game_rule": "3p_4ball_1cushion",
        "p1_name": f"{DIAG_PREFIX}_선수1",
        "p2_name": f"{DIAG_PREFIX}_선수2",
        "p3_name": f"{DIAG_PREFIX}_선수3",
        "p4_name": "",
        "p1_target": 10, "p2_target": 15, "p3_target": 20, "p4_target": 0,
        "p1_score": 3, "p2_score": 5, "p3_score": 8, "p4_score": 0,
        "inning": 4, "turn": 3, "status": "playing"
    }, headers=table_headers)
    viewer_3p = client.get(f"/api/viewer/99/live?club={active_club_name}").get_json() or {}
    viewer_3p_ok = (
        upd_3p_resp.status_code == 200
        and viewer_3p.get("success") is True
        and viewer_3p.get("game_rule") == "3p_4ball_1cushion"
        and len(viewer_3p.get("players", [])) == 3
        and viewer_3p.get("current_turn") == 3
    )
    add_result(
        "3. 실시간 다인전·원격보정·뷰어",
        "3인 개인전(3p_4ball) 태블릿 인증 갱신 및 실시간 TV·QR 뷰어 순환 표시",
        "PASS" if viewer_3p_ok else "FAIL",
        "태블릿 세션 인증 갱신, 3인 개인전 참가자 3명 개별 점수 및 3번 선수 공격 차례 정상 반환" if viewer_3p_ok else f"3인 개인전 뷰어 응답 불일치 (status={upd_3p_resp.status_code})"
    )

    # 대형 TV 보조 보드(/api/clubs/tv_board) 대기 인원 필터링 검증 (경기중 선수1 제외, 대기 선수4 노출)
    tv_board_live = client.get(f"/api/clubs/tv_board/{active_club_name}", headers=admin_headers).get_json() or {}
    wait_names_live = {w["name"] for w in (tv_board_live.get("waiting_players") or [])}
    tv_board_playing_ok = (
        tv_board_live.get("status") == "ok"
        and f"{DIAG_PREFIX}_선수4" in wait_names_live
        and f"{DIAG_PREFIX}_선수1" not in wait_names_live
    )

    # 원격 점수/이닝 보정 및 태블릿 check_session 역동기화(live_sync) 검증
    adj_res = client.post("/api/clubs/live/remote_adjust", json={
        "club_name": active_club_name,
        "table_no": 99,
        "inning": 7,
        "turn": 2,
        "p1_score": 6,
        "p2_score": 9,
        "p3_score": 11,
        "p4_score": 0
    }, headers=admin_headers).get_json() or {}
    sync_chk = client.post("/api/system/check_session", json={
        "user_id": t_user_id, "session_token": live_tok, "role": "user"
    }).get_json() or {}
    live_sync_obj = sync_chk.get("live_sync") or {}
    remote_adj_ok = (
        adj_res.get("status") == "ok"
        and live_sync_obj.get("inning") == 7
        and live_sync_obj.get("turn") == 2
        and live_sync_obj.get("p2_score") == 9
    )
    add_result(
        "3. 실시간 다인전·원격보정·뷰어",
        "관리자 원격 점수·이닝 보정 및 태블릿 역동기화(live_sync)",
        "PASS" if remote_adj_ok else "FAIL",
        "원격 보정(7이닝, 2번 턴, 점수 6:9:11)이 태블릿 check_session 역동기화로 정상 전달됨" if remote_adj_ok else f"원격 보정 역동기화 불일치 (sync={live_sync_obj})"
    )

    # 선수 중복 출전 잠금(is_playing=1) 및 타 동호회 동명이인 비간섭 확인
    plist_playing = client.get(f"/api/players?club={active_club_name}", headers=admin_headers).get_json() or []
    plist_other_club = client.get(f"/api/players?club={DIAG_CLUB_OTHER}", headers=admin_headers).get_json() or []
    locked_names = {p["name"] for p in plist_playing if p.get("is_playing")}
    other_same_name_locked = any(p["name"] == f"{DIAG_PREFIX}_선수3" and p.get("is_playing") for p in plist_other_club)
    lock_ok = (
        f"{DIAG_PREFIX}_선수1" in locked_names
        and f"{DIAG_PREFIX}_선수2" in locked_names
        and f"{DIAG_PREFIX}_선수3" in locked_names
        and f"{DIAG_PREFIX}_선수4" not in locked_names
        and not other_same_name_locked
    )

    # 4인 개인전 실시간 업데이트 및 QR 뷰어 검증
    client.post("/api/clubs/live/update", json={
        "club_name": active_club_name,
        "table_no": 99,
        "game_rule": "4p_3ball_1cushion",
        "p1_name": f"{DIAG_PREFIX}_선수1", "p2_name": f"{DIAG_PREFIX}_선수2",
        "p3_name": f"{DIAG_PREFIX}_선수3", "p4_name": f"{DIAG_PREFIX}_선수4",
        "p1_target": 10, "p2_target": 15, "p3_target": 20, "p4_target": 25,
        "p1_score": 4, "p2_score": 7, "p3_score": 11, "p4_score": 3,
        "inning": 5, "turn": 3, "status": "playing"
    }, headers=table_headers)
    live_resp = client.get(f"/api/clubs/live/{active_club_name}", headers=admin_headers).get_json() or []
    viewer_4p = client.get(f"/api/viewer/99/live?club={active_club_name}").get_json() or {}
    viewer_4p_ok = (
        len(live_resp) == 1
        and live_resp[0].get("game_rule") == "4p_3ball_1cushion"
        and viewer_4p.get("success") is True
        and len(viewer_4p.get("players", [])) == 4
        and viewer_4p.get("current_turn") == 3
    )
    add_result(
        "3. 실시간 다인전·원격보정·뷰어",
        "4인 개인전(4p_3ball) TV 모니터링 및 QR 뷰어 개별 표시",
        "PASS" if viewer_4p_ok else "FAIL",
        "4인 개인전 game_rule 유지 및 참가자 4명 개별 점수·턴 정상 반환" if viewer_4p_ok else "4인 개인전 뷰어 표시 불일치"
    )

    # 2:2 팀전 실시간 업데이트 및 QR 뷰어 합산 검증
    client.post("/api/clubs/live/update", json={
        "club_name": active_club_name,
        "table_no": 99,
        "game_rule": "team_2v2_special",
        "p1_name": f"{DIAG_PREFIX}_선수1", "p2_name": f"{DIAG_PREFIX}_선수2",
        "p3_name": f"{DIAG_PREFIX}_선수3", "p4_name": f"{DIAG_PREFIX}_선수4",
        "p1_target": 10, "p2_target": 15, "p3_target": 20, "p4_target": 25,
        "p1_score": 6, "p2_score": 8, "p3_score": 9, "p4_score": 10,
        "inning": 6, "turn": 4, "status": "playing"
    }, headers=table_headers)
    viewer_2v2 = client.get(f"/api/viewer/99/live?club={active_club_name}").get_json() or {}
    team_ok = (
        viewer_2v2.get("game_rule") == "team_2v2_special"
        and viewer_2v2.get("player1", {}).get("current_score") == 15
        and viewer_2v2.get("player2", {}).get("current_score") == 18
        and viewer_2v2.get("current_turn") == 2
    )
    add_result(
        "3. 실시간 다인전·원격보정·뷰어",
        "2:2 팀전 합산 스코어 및 팀 턴 동기화",
        "PASS" if team_ok else "FAIL",
        "A팀(15점) vs B팀(18점) 합산 및 B팀 공격 턴(2) 정확히 반영됨" if team_ok else "팀전 합산 오류"
    )

    # 사용자 정의 경기방식(무제한 3구) 저장 및 QR 뷰어 명칭·무제한 연동 검증
    custom_rules_payload = [{
        "id": "custom_diag_unlim_3ball",
        "name": "점검무제한3구",
        "player_count": 2,
        "game_type": "3ball",
        "handicap_mode": "unlimited"
    }]
    client.post("/api/system/config", json={
        "custom_game_rules": json.dumps(custom_rules_payload, ensure_ascii=False)
    }, headers=admin_headers)
    client.post("/api/clubs/live/update", json={
        "club_name": active_club_name,
        "table_no": 99,
        "game_rule": "custom_diag_unlim_3ball",
        "p1_name": f"{DIAG_PREFIX}_선수1", "p2_name": f"{DIAG_PREFIX}_선수2",
        "p1_target": 999999, "p2_target": 999999,
        "p1_score": 12, "p2_score": 9,
        "inning": 4, "turn": 1, "status": "playing"
    }, headers=table_headers)
    viewer_custom = client.get(f"/api/viewer/99/live?club={active_club_name}").get_json() or {}

    # 종료 시 라이브 테이블 해제, 선수 잠금 해제 및 TV 대기 인원 복귀 확인
    close_resp = client.post("/api/clubs/live/close", json={"club_name": active_club_name, "table_no": 99}, headers=table_headers)
    live_after_close = client.get(f"/api/clubs/live/{active_club_name}", headers=admin_headers).get_json() or []
    plist_after_close = client.get(f"/api/players?club={active_club_name}", headers=admin_headers).get_json() or []
    any_still_locked = any(p.get("is_playing") for p in plist_after_close)
    tv_board_after = client.get(f"/api/clubs/tv_board/{active_club_name}", headers=admin_headers).get_json() or {}
    wait_names_after = {w["name"] for w in (tv_board_after.get("waiting_players") or [])}

    custom_and_tv_ok = (
        viewer_custom.get("is_unlimited") is True
        and "점검무제한3구" in str(viewer_custom.get("game_rule_label") or "")
        and tv_board_playing_ok
        and f"{DIAG_PREFIX}_선수1" in wait_names_after
    )
    add_result(
        "3. 실시간 다인전·원격보정·뷰어",
        "TV 대기인원 보드 연동 및 사용자정의 룰(무제한 3구) QR 뷰어 표시",
        "PASS" if custom_and_tv_ok else "FAIL",
        "경기중 선수 대기열 제외·종료 후 복귀 및 사용자정의 무제한 3구 QR 뷰어 표기 정상" if custom_and_tv_ok else f"TV 보드/사용자정의 룰 연동 오류 (tv_live={tv_board_playing_ok}, custom={viewer_custom.get('game_rule_label')})"
    )
    add_result(
        "3. 실시간 다인전·원격보정·뷰어",
        "선수 중복출전 잠금(동명이인 격리) 및 경기 종료 후 자동 해제",
        "PASS" if (close_resp.status_code == 200 and len(live_after_close) == 0 and lock_ok and not any_still_locked) else "FAIL",
        "경기 중 출전 선수 잠금·타 동호회 동명이인 비간섭 및 종료 즉시 전체 해제(is_playing=0) 정상" if (close_resp.status_code == 200 and len(live_after_close) == 0 and lock_ok and not any_still_locked) else "출전 상태 잠금/동명이인 격리/해제 이상"
    )