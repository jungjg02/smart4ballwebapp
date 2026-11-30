# diagnostics/club_feature_checks.py
# -*- coding: utf-8 -*-
# 4단계: 전적·통계·랭킹 분석 및 5단계: 출석·회비 정산 장부·영수증 보호서빙 진단 모듈

import io
from urllib.parse import quote
from diagnostics.common import (
    DIAG_PREFIX,
    DIAG_CLUB_OTHER,
    DIAG_TINY_PNG,
)


def run_history_ranking_checks(client, admin_headers, fixtures, add_result):
    """4단계: 전적 저장, 상대전적(H2H), 개인 분석, 게스트 분리, 다인전 수정/선택 삭제 및 명예의 전당 재집계를 검증합니다."""
    active_club_name = fixtures["active_club_name"]
    p1_n = f"{DIAG_PREFIX}_선수1"
    p2_n = f"{DIAG_PREFIX}_선수2"
    p3_n = f"{DIAG_PREFIX}_선수3"

    save_official = client.post("/api/clubs/match/save", json={
        "club_name": active_club_name,
        "p1_name": p1_n, "p2_name": p2_n,
        "p1_handicap": 100, "p2_handicap": 150,
        "score1": 10, "score2": 12, "innings": 5, "winner": p1_n,
        "p1_innings": [2, 0, 3, -1, 6], "p2_innings": [3, 4, 0, 2, 3],
        "p1_highrun": 6, "p2_highrun": 4,
        "p1_cushion_start_inning": 5, "p2_cushion_start_inning": 0,
        "match_type": "official", "first_attacker": p1_n
    }, headers=admin_headers)
    hist_list = client.get(f"/api/clubs/history/{active_club_name}", headers=admin_headers).get_json() or []
    h2h_data = client.post("/api/analytics/head_to_head", json={
        "p1_name": p1_n, "p2_name": p2_n, "club_name": active_club_name
    }, headers=admin_headers).get_json() or {}
    an_data = client.get(
        f"/api/players/analytics/{p1_n}?club_name={active_club_name}&limit=15",
        headers=admin_headers
    ).get_json() or {}

    hist_ok = save_official.status_code == 200 and len(hist_list) >= 1 and hist_list[0].get("winner") == p1_n
    h2h_ok = h2h_data.get("total_matches") == 1 and h2h_data.get("p1_wins") == 1
    an_ok = an_data.get("total_matches") == 1 and an_data.get("max_highrun") == 6
    add_result(
        "4. 전적·통계·랭킹 분석",
        "전적 저장·상대전적(H2H)·개인 경기력 분석 API",
        "PASS" if (hist_ok and h2h_ok and an_ok) else "FAIL",
        "파울(-1점) 포함 이닝 저장, 상대전적(1승), 개인 분석(HR 6) 모두 정상 산출" if (hist_ok and h2h_ok and an_ok) else "전적 또는 H2H/개인 분석 통계 불일치"
    )

    # 게스트전(friendly) 추가 저장 후 공식 승급 평가(eval_avg) 제외 확인
    client.post("/api/clubs/match/save", json={
        "club_name": active_club_name,
        "p1_name": p1_n, "p2_name": f"{DIAG_PREFIX}_게스트(게스트)",
        "p1_handicap": 100, "p2_handicap": 100,
        "score1": 10, "score2": 2, "innings": 1, "winner": p1_n,
        "p1_innings": [10], "p2_innings": [2],
        "p1_highrun": 10, "p2_highrun": 2,
        "match_type": "friendly", "first_attacker": p1_n
    }, headers=admin_headers)
    an_with_guest = client.get(
        f"/api/players/analytics/{p1_n}?club_name={active_club_name}&limit=15",
        headers=admin_headers
    ).get_json() or {}
    eval_avg = an_with_guest.get("upgrade_evaluation", {}).get("recent_avg")
    guest_sep_ok = (an_with_guest.get("total_matches") == 2 and eval_avg == 2.0)
    add_result(
        "4. 전적·통계·랭킹 분석",
        "친선·게스트전(friendly)의 공식 승급 평가 산정 제외",
        "PASS" if guest_sep_ok else "FAIL",
        f"전체 2경기 중 게스트전(10.000)을 제외한 공식전 기준 에버리지({eval_avg})로 정확히 분리 산정됨" if guest_sep_ok else f"게스트전 분리 오류 (eval_avg={eval_avg})"
    )

    # 3인 개인전 저장 + 다인전 기록 수정 + 선택 삭제 및 재집계 + 명예의 전당 랭킹 확인
    client.post("/api/clubs/match/save", json={
        "club_name": active_club_name,
        "p1_name": p1_n, "p2_name": f"{p2_n} 외 1명",
        "p1_handicap": 100, "p2_handicap": 150,
        "score1": 10, "score2": 11, "innings": 8, "winner": p1_n,
        "game_rule": "3p_4ball_1cushion",
        "match_type": "official",
        "participants": [
            {"rank": 1, "name": p1_n, "handicap": 100, "score": 10, "inningsCount": 8, "inningsBreakdown": [1, 2, 0, 1, 2, 1, 2, 1], "highRun": 2},
            {"rank": 2, "name": p2_n, "handicap": 150, "score": 11, "inningsCount": 8, "inningsBreakdown": [2, 1, 1, 2, 0, 2, 2, 1], "highRun": 2},
            {"rank": 3, "name": p3_n, "handicap": 200, "score": 8, "inningsCount": 8, "inningsBreakdown": [1, 0, 2, 1, 1, 1, 1, 1], "highRun": 2},
        ]
    }, headers=admin_headers)
    hist_three = client.get(f"/api/clubs/history/{active_club_name}", headers=admin_headers).get_json() or []
    multi_row = next((m for m in hist_three if "외 1명" in (m.get("p2_name") or "")), None)
    guest_row = next((m for m in hist_three if m.get("match_type") == "friendly"), None)

    multi_edit_ok = False
    if multi_row:
        upd_multi = client.put(f"/api/clubs/history/{multi_row['id']}", json={
            "innings": 8,
            "match_type": "official",
            "participants": [
                {"name": p1_n, "score": 8},
                {"name": p2_n, "score": 15},
                {"name": p3_n, "score": 10}
            ]
        }, headers=admin_headers).get_json() or {}
        detail_after = client.get(
            f"/api/clubs/history/match/{multi_row['id']}",
            headers=admin_headers
        ).get_json() or {}
        multi_edit_ok = (upd_multi.get("status") == "ok" and detail_after.get("winner") == p2_n)

    # 선택 삭제(게스트전 + 다인전 일괄 삭제) 후 통계 즉시 재집계 검증
    ids_to_del = [r["id"] for r in (guest_row, multi_row) if r]
    del_sel_res = client.post("/api/clubs/history/delete_selected", json={
        "ids": ids_to_del, "club_name": active_club_name
    }, headers=admin_headers).get_json() or {}
    hist_after_del = client.get(f"/api/clubs/history/{active_club_name}", headers=admin_headers).get_json() or []
    an_after_del = client.get(
        f"/api/players/analytics/{p1_n}?club_name={active_club_name}&limit=15",
        headers=admin_headers
    ).get_json() or {}
    rank_res = client.get(
        f"/api/clubs/rankings/{active_club_name}?period=all&match_scope=official",
        headers=admin_headers
    ).get_json() or {}

    recalc_ok = (
        multi_edit_ok
        and del_sel_res.get("status") == "ok"
        and len(hist_after_del) == 1
        and an_after_del.get("total_matches") == 1
        and an_after_del.get("max_highrun") == 6
        and rank_res.get("status") == "ok"
        and rank_res.get("total_matches_count") == 1
    )
    add_result(
        "4. 전적·통계·랭킹 분석",
        "3인전 수정·선택 삭제 후 통계/명예의 전당 즉시 재집계",
        "PASS" if recalc_ok else "FAIL",
        "3인전 순위 재정렬 수정, 다중 선택 삭제(하위 참가자 포함), 개인 분석 및 명예의 전당 재집계 정상" if recalc_ok else f"수정/삭제 재집계 불일치 (multi_edit={multi_edit_ok}, rem_hist={len(hist_after_del)})"
    )


def run_attendance_fee_checks(client, admin_headers, fixtures, add_result):
    """5단계: 정기/일반모임 출석, 태블릿 회비 마스킹, 동반배수, 차등회비, 장부 수정/삭제, 영수증 보호서빙 및 기간별 이월 정산을 검증합니다."""
    active_club_name = fixtures["active_club_name"]
    t_user_id = fixtures["t_user_id"]
    p1_n = f"{DIAG_PREFIX}_선수1"
    p2_n = f"{DIAG_PREFIX}_선수2"
    p3_n = f"{DIAG_PREFIX}_선수3"
    test_date = "2026-03-21"  # 2026년 3월 3째주 토요일 (정기모임)

    client.post("/api/clubs/default_fee", json={
        "club_name": active_club_name, "default_fee": 10000, "attendance_date": test_date
    }, headers=admin_headers)
    client.post("/api/clubs/attendance/toggle", json={
        "club_name": active_club_name, "attendance_date": test_date, "player_name": p1_n
    }, headers=admin_headers)
    # 동반 +1명 -> 20,000원 자동 배수 확인 후 계좌이체 납부
    plus_res = client.post("/api/clubs/attendance/fee", json={
        "club_name": active_club_name, "attendance_date": test_date, "player_name": p1_n,
        "plus_count": 1
    }, headers=admin_headers).get_json() or {}
    paid_res = client.post("/api/clubs/attendance/fee", json={
        "club_name": active_club_name, "attendance_date": test_date, "player_name": p1_n,
        "fee_paid": True, "payment_method": "transfer", "fee_amount": 20000, "bank_name": "광주은행"
    }, headers=admin_headers).get_json() or {}

    # 당구대 태블릿(user)의 출석 조회 시 회비·은행정보 마스킹 및 타 동호회 차단(403) 검증
    client.post("/api/table_users/bulk_logout_idle", json={"club_name": active_club_name}, headers=admin_headers)
    att_tu_login = client.post("/api/system/login", json={"user_id": t_user_id, "password": "test_pw_1234"}).get_json() or {}
    att_tu_tok = att_tu_login.get("session_token") or ""
    att_tu_headers = {"X-Table-User": quote(t_user_id), "X-Table-Token": att_tu_tok}
    tu_att_own = client.get(
        f"/api/clubs/attendance/{active_club_name}?date={test_date}&month=2026-03",
        headers=att_tu_headers
    )
    tu_att_json = tu_att_own.get_json() or {}
    tu_p1_det = (tu_att_json.get("attendee_details") or {}).get(p1_n) or {}
    tu_att_other = client.get(
        f"/api/clubs/attendance/{DIAG_CLUB_OTHER}?date={test_date}&month=2026-03",
        headers=att_tu_headers
    )
    client.post("/api/system/logout", json={"user_id": t_user_id, "session_token": att_tu_tok, "role": "user"})
    att_mask_ok = (
        tu_att_own.status_code == 200
        and p1_n in (tu_att_json.get("attendees") or [])
        and tu_att_json.get("default_fee") == 0
        and tu_att_json.get("monthly_fee_total") == 0
        and tu_p1_det.get("fee_amount") == 0
        and tu_p1_det.get("bank_name") == ""
        and tu_att_other.status_code == 403
    )

    # 카드 지출 7,000원 + 현금 찬조금(기타수입) 5,000원 등록 -> 마감잔액 = 20000 + 5000 - 7000 = 18,000원
    exp_res = client.post("/api/clubs/fee_ledger/add", json={
        "club_name": active_club_name, "entry_date": test_date,
        "entry_type": "expense", "category": "구장비",
        "payment_method": "card", "amount": 7000, "description": "점검용 카드 지출"
    }, headers=admin_headers).get_json() or {}
    inc_res = client.post("/api/clubs/fee_ledger/add", json={
        "club_name": active_club_name, "entry_date": test_date,
        "entry_type": "income", "category": "찬조금",
        "payment_method": "cash", "amount": 5000, "description": "점검용 현금 찬조"
    }, headers=admin_headers).get_json() or {}

    settle = client.get(
        f"/api/clubs/fee_settlement/{active_club_name}?period=month&month=2026-03",
        headers=admin_headers
    ).get_json() or {}
    sm = settle.get("summary") or {}

    fee_ok = (
        plus_res.get("fee_amount") == 20000
        and paid_res.get("fee_paid") is True
        and att_mask_ok
        and exp_res.get("status") == "ok"
        and inc_res.get("status") == "ok"
        and sm.get("month_fee_income") == 20000
        and sm.get("month_extra_income") == 5000
        and sm.get("month_expense") == 7000
        and sm.get("month_exp_card") == 7000
        and sm.get("ending_balance") == 18000
        and sm.get("ending_transfer_balance") == 13000
        and sm.get("ending_cash_balance") == 5000
    )
    add_result(
        "5. 출석·회비 정산 장부",
        "정기모임(+1 동반배수)·태블릿 회비마스킹·이체/카드/현금 장부 누적잔액 정합성",
        "PASS" if fee_ok else "FAIL",
        "태블릿 회비 마스킹·타동호회 차단(403) 및 회비(+20,000)+찬조(+5,000)-카드(-7,000)=18,000원 정확 일치" if fee_ok else f"장부 잔액/마스킹 불일치 (mask={att_mask_ok}, summary={sm})"
    )

    # 영수증 첨부 등록 -> 정적 경로 직접 접근 차단(404) -> 인증 API 조회(200) -> 장부 수정(PUT) -> 삭제(DELETE) 및 디스크 제거 검증
    rec_add = client.post(
        "/api/clubs/fee_ledger/add",
        data={
            "club_name": active_club_name,
            "entry_date": test_date,
            "entry_type": "expense",
            "category": "식대/간식",
            "payment_method": "cash",
            "amount": "3000",
            "description": "점검용 영수증 테스트",
            "receipt_file": (io.BytesIO(DIAG_TINY_PNG), "diag_receipt.png")
        },
        content_type="multipart/form-data",
        headers=admin_headers
    ).get_json() or {}
    rec_filename = rec_add.get("receipt_image") or ""
    static_direct_resp = client.get(f"/static/uploads/receipts/{rec_filename}") if rec_filename else None
    static_bypass_blocked = bool(static_direct_resp and static_direct_resp.status_code == 404)
    if static_direct_resp:
        static_direct_resp.close()

    rec_get_resp = client.get(f"/api/clubs/fee_ledger/receipt/{rec_filename}", headers=admin_headers) if rec_filename else None
    rec_bytes_ok = bool(rec_get_resp and rec_get_resp.status_code == 200 and rec_get_resp.get_data().startswith(b"\x89PNG"))
    if rec_get_resp:
        rec_get_resp.close()

    settle_with_rec = client.get(
        f"/api/clubs/fee_settlement/{active_club_name}?period=month&month=2026-03",
        headers=admin_headers
    ).get_json() or {}
    rec_entry = next(
        (e for e in (settle_with_rec.get("ledger_entries") or []) if e.get("receipt_image") == rec_filename),
        None
    )
    rec_edit_ok = False
    rec_del_ok = False
    if rec_entry:
        upd_rec = client.put(f"/api/clubs/fee_ledger/{rec_entry['id']}", json={
            "entry_date": test_date, "entry_type": "expense", "category": "식대/간식",
            "payment_method": "card", "amount": 4000, "description": "점검용 수정 완료"
        }, headers=admin_headers).get_json() or {}
        settle_after_upd = client.get(
            f"/api/clubs/fee_settlement/{active_club_name}?period=month&month=2026-03",
            headers=admin_headers
        ).get_json() or {}
        rec_edit_ok = (
            upd_rec.get("status") == "ok"
            and (settle_after_upd.get("summary") or {}).get("ending_balance") == 14000
        )
        del_rec = client.delete(f"/api/clubs/fee_ledger/{rec_entry['id']}", headers=admin_headers).get_json() or {}
        rec_after_del = client.get(f"/api/clubs/fee_ledger/receipt/{rec_filename}", headers=admin_headers)
        rec_del_ok = (del_rec.get("status") == "ok" and rec_after_del.status_code == 404)

    add_result(
        "5. 출석·회비 정산 장부",
        "장부 수정(PUT)·삭제(DELETE) 및 영수증 보호경로(static 차단)·조회·자동삭제",
        "PASS" if (static_bypass_blocked and rec_bytes_ok and rec_edit_ok and rec_del_ok) else "FAIL",
        "정적 경로 직접 접근 차단(404), 영수증 API 조회, 금액/수단 수정(18,000➔14,000원), 삭제 후 파일 제거(404) 정상" if (static_bypass_blocked and rec_bytes_ok and rec_edit_ok and rec_del_ok) else f"장부/영수증 처리 오류 (static_blk={static_bypass_blocked}, png={rec_bytes_ok}, edit={rec_edit_ok}, del={rec_del_ok})"
    )

    # 기간별 정산(다음달 이월 / 최근 3개월 / 연간 / 전체) 정합성 검증
    settle_next_m = (client.get(
        f"/api/clubs/fee_settlement/{active_club_name}?period=month&month=2026-04",
        headers=admin_headers
    ).get_json() or {}).get("summary") or {}
    settle_3m = (client.get(
        f"/api/clubs/fee_settlement/{active_club_name}?period=3months&month=2026-05",
        headers=admin_headers
    ).get_json() or {}).get("summary") or {}
    settle_year = (client.get(
        f"/api/clubs/fee_settlement/{active_club_name}?period=year&year=2026",
        headers=admin_headers
    ).get_json() or {}).get("summary") or {}
    settle_all = (client.get(
        f"/api/clubs/fee_settlement/{active_club_name}?period=all",
        headers=admin_headers
    ).get_json() or {}).get("summary") or {}

    carryover_ok = (
        settle_next_m.get("prev_balance") == 18000
        and settle_next_m.get("prev_transfer_balance") == 13000
        and settle_next_m.get("prev_cash_balance") == 5000
        and settle_next_m.get("ending_balance") == 18000
        and settle_3m.get("ending_balance") == 18000
        and settle_year.get("ending_balance") == 18000
        and settle_all.get("ending_balance") == 18000
    )
    add_result(
        "5. 출석·회비 정산 장부",
        "기간별 정산(3개월·연간·전체) 및 전기 이월 잔액 정합성",
        "PASS" if carryover_ok else "FAIL",
        "익월 전기이월(18,000원: 통장 13,000/현금 5,000) 및 3개월·연간·전체 누적 마감잔액 완벽 일치" if carryover_ok else f"이월/기간 정산 불일치 (next={settle_next_m}, 3m={settle_3m.get('ending_balance')})"
    )

    # 개인별 차등 회비(반액/면제) 및 정기↔일반모임 수동 전환·일반모임 오징수 차단 검증
    mem_fee_res = client.post("/api/clubs/member_fees", json={
        "club_name": active_club_name,
        "attendance_date": test_date,
        "fees": {p2_n: 5000, p3_n: 0}
    }, headers=admin_headers).get_json() or {}
    client.post("/api/clubs/attendance/toggle", json={
        "club_name": active_club_name, "attendance_date": test_date, "player_name": p2_n
    }, headers=admin_headers)
    client.post("/api/clubs/attendance/toggle", json={
        "club_name": active_club_name, "attendance_date": test_date, "player_name": p3_n
    }, headers=admin_headers)
    att_check = client.get(
        f"/api/clubs/attendance/{active_club_name}?date={test_date}&month=2026-03",
        headers=admin_headers
    ).get_json() or {}
    att_det = att_check.get("attendee_details") or {}
    diff_fee_ok = (
        mem_fee_res.get("status") == "ok"
        and (att_det.get(p2_n) or {}).get("fee_amount") == 5000
        and (att_det.get(p3_n) or {}).get("fee_amount") == 0
    )

    general_date = "2026-03-22"  # 일요일 (기본 일반모임)
    gen_fee_block = client.post("/api/clubs/attendance/fee", json={
        "club_name": active_club_name, "attendance_date": general_date, "player_name": p1_n,
        "fee_paid": True, "payment_method": "cash", "fee_amount": 10000
    }, headers=admin_headers)
    mt_on = client.post("/api/clubs/attendance/meeting_type", json={
        "club_name": active_club_name, "attendance_date": general_date, "is_regular": True
    }, headers=admin_headers).get_json() or {}
    mt_off = client.post("/api/clubs/attendance/meeting_type", json={
        "club_name": active_club_name, "attendance_date": general_date, "is_regular": False
    }, headers=admin_headers).get_json() or {}

    mt_and_diff_ok = (
        diff_fee_ok
        and gen_fee_block.status_code == 400
        and mt_on.get("is_regular_meeting") is True
        and mt_off.get("is_regular_meeting") is False
    )
    add_result(
        "5. 출석·회비 정산 장부",
        "개인 차등회비(반액/면제)·정기↔일반모임 수동 전환 및 일반모임 오징수 차단",
        "PASS" if mt_and_diff_ok else "FAIL",
        "회원별 차등회비(5,000원/0원 면제), 정기↔일반모임 수동 전환 및 일반모임 회비 차단(HTTP 400) 정상" if mt_and_diff_ok else f"차등회비/모임전환 오류 (diff={diff_fee_ok}, block={gen_fee_block.status_code})"
    )