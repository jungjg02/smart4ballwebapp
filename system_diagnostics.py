# system_diagnostics.py
# -*- coding: utf-8 -*-
# 통합 AI · 시스템 전체 정밀 진단 진입점 모듈
# - 세부 점검 로직은 diagnostics/ 패키지(common, db_security_checks, account_live_checks,
#   club_feature_checks, tournament_backup_checks, static_code_audit)로 모듈화되어 있습니다.

from datetime import datetime
import os
from database import get_db_connection, init_db

try:
    from routes.auth_routes import create_admin_session_token
except ImportError:
    from auth_routes import create_admin_session_token

from diagnostics.common import (
    DIAG_ADMIN_ID,
    setup_diagnostic_fixtures,
    cleanup_diagnostic_artifacts,
)
from diagnostics.db_security_checks import run_db_security_checks
from diagnostics.account_live_checks import (
    run_admin_account_checks,
    run_live_viewer_checks,
)
from diagnostics.club_feature_checks import (
    run_history_ranking_checks,
    run_attendance_fee_checks,
)
from diagnostics.tournament_backup_checks import (
    run_tournament_checks,
    run_backup_config_checks,
)
from diagnostics.static_code_audit import run_static_code_audit


def run_full_system_diagnostics(
    flask_app,
    save_report_file=True,
    scopes=None,
    extra_results=None,
    manual_checklist=None
):
    """
    Flask 애플리케이션의 전체 서브시스템을 실제 HTTP 요청(test_client), DB 레벨 및
    전체 소스코드 정적 스캔 레벨에서 전수 점검하고 통합 결과 리포트를 반환합니다.
    - scopes: None 또는 ['all'] 이면 전체 영역 실행
      허용 스코프: 'db_security', 'admin_accounts', 'live_viewer', 'history_ranking', 'attendance_fee', 'tournament', 'backup_config', 'static_code'
    - extra_results: 프론트엔드 AI 실전·실수 게임 테스트 결과 배열 (있으면 통합 리포트에 합산)
    - manual_checklist: 실기기 직접 점검 체크리스트 배열 (있으면 .txt 보고서에 함께 수록)
    """
    init_db()
    executed_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    results = []

    all_scopes = {
        'db_security', 'admin_accounts', 'live_viewer', 'history_ranking',
        'attendance_fee', 'tournament', 'backup_config', 'static_code'
    }
    if not scopes or 'all' in scopes:
        active_scopes = set(all_scopes)
    else:
        active_scopes = {s for s in scopes if s in all_scopes}
        if not active_scopes:
            active_scopes = set(all_scopes)

    def add_result(category, item_name, status, detail):
        results.append({
            "category": category,
            "item": item_name,
            "status": status,
            "detail": detail
        })

    # 기존 토너먼트 상태 및 환경설정 백업
    conn = get_db_connection()
    t_row = conn.execute("SELECT data FROM tournament_state WHERE id = 1").fetchone()
    saved_tournament_data = t_row["data"] if t_row else None
    cfg_rows = conn.execute("SELECT key, value FROM system_config").fetchall()
    saved_configs = {r["key"]: r["value"] for r in cfg_rows}
    conn.close()

    # 이전 점검 잔여물 사전 정리
    cleanup_diagnostic_artifacts(saved_tournament_data, saved_configs)

    try:
        # [1단계] DB 스키마·운영 무결성 & 보안/인증(@admin_required) 점검
        if 'db_security' in active_scopes:
            run_db_security_checks(flask_app, add_result)

        # API 통합 검증용 테스트 클라이언트 (필요 스코프 중 하나라도 켜져 있을 때 실행)
        needs_api_client = bool(active_scopes - {'db_security', 'static_code'})
        if needs_api_client:
            diag_admin_token = create_admin_session_token(DIAG_ADMIN_ID)
            admin_headers = {
                "Authorization": f"Bearer {diag_admin_token}",
                "X-Admin-Token": diag_admin_token
            }

            with flask_app.test_client() as client:
                fixtures = setup_diagnostic_fixtures(client, admin_headers)

                # [2단계] 관리자 CRUD · 최고관리자 추가/삭제 · 동호회 비번 · 권한 격리 · 중복접속 ON/OFF · 승급
                if 'admin_accounts' in active_scopes:
                    run_admin_account_checks(client, admin_headers, fixtures, add_result)

                # [3단계] 실시간 다인전(3인/4인/팀전), 태블릿 토큰 인증, 동명이인 격리, 원격보정 역동기화, TV 보조보드, 사용자정의룰 QR 뷰어
                if 'live_viewer' in active_scopes:
                    run_live_viewer_checks(client, admin_headers, fixtures, add_result)

                # [4단계] 전적 저장·H2H·개인 분석·게스트 분리·수정/삭제 재집계·명예의 전당 랭킹
                if 'history_ranking' in active_scopes:
                    run_history_ranking_checks(client, admin_headers, fixtures, add_result)

                # [5단계] 정기/일반모임 출석·태블릿 회비 마스킹·차등회비·수동전환·장부 수정/삭제·영수증 보호서빙·기간별 이월 정합성
                if 'attendance_fee' in active_scopes:
                    run_attendance_fee_checks(client, admin_headers, fixtures, add_result)

                # [6단계] 토너먼트 전체 사이클
                if 'tournament' in active_scopes:
                    run_tournament_checks(client, admin_headers, add_result)

                # [7단계] 환경설정 · 단일 DB/통합 ZIP 백업 무결성 · 경로이탈 ZIP 복원 방어 · Cron 스케줄러 검증
                if 'backup_config' in active_scopes:
                    run_backup_config_checks(client, admin_headers, add_result)

        # [8단계] 프론트엔드 AI 실전·실수 게임 시나리오 결과 병합 (전달된 경우)
        if isinstance(extra_results, list) and extra_results:
            for er in extra_results:
                if isinstance(er, dict) and er.get("item"):
                    add_result(
                        str(er.get("category") or "8. AI 실전·실수 게임 테스트"),
                        str(er.get("item")),
                        str(er.get("status") or "PASS").upper(),
                        str(er.get("detail") or "")
                    )

        # [9단계] 프로젝트 전체 소스코드(.py / .js / .html / .css) 정적·구조 전수 점검
        if 'static_code' in active_scopes:
            run_static_code_audit(flask_app, add_result)

    except Exception as exc:
        add_result("시스템 예외", "점검 실행 중 예기치 않은 런타임 오류", "FAIL", str(exc))
    finally:
        # 점검 완료 후 테스트 데이터·임시 영수증 완전 삭제 및 기존 대회/설정 원상복구
        cleanup_diagnostic_artifacts(saved_tournament_data, saved_configs)

    total_checks = len(results)
    passed_checks = sum(1 for r in results if r["status"] == "PASS")
    failed_checks = sum(1 for r in results if r["status"] == "FAIL")
    warning_checks = sum(1 for r in results if r["status"] == "WARN")
    skipped_checks = sum(1 for r in results if r["status"] == "SKIP")

    manual_items = [item for item in (manual_checklist or []) if isinstance(item, dict) and item.get("title")] if isinstance(manual_checklist, list) else []
    manual_total = len(manual_items)
    manual_done = sum(1 for item in manual_items if bool(item.get("checked")))

    report_lines = [
        "========================================================================",
        "🤖 스마트 4구 통합 운영 웹 애플리케이션 - 통합 AI · 시스템 전수 테스트 보고서",
        "========================================================================",
        f"• 점검 일시: {executed_at}",
        f"• 실행 영역: {', '.join(sorted(active_scopes))}",
        f"• 전체 점검 항목: {total_checks}개 (정상: {passed_checks} / 경고: {warning_checks} / 오류: {failed_checks} / 보류: {skipped_checks})",
        "------------------------------------------------------------------------"
    ]
    for idx, r in enumerate(results, 1):
        icon_map = {"PASS": "✅", "WARN": "⚠️", "FAIL": "🚨", "SKIP": "⏭️"}
        icon = icon_map.get(r["status"], "•")
        report_lines.append(f"{idx:02d}. [{r['status']}] {icon} [{r['category']}] {r['item']}")
        report_lines.append(f"     └ 상세: {r['detail']}")

    if manual_items:
        report_lines.append("------------------------------------------------------------------------")
        report_lines.append(f"📱 실기기 직접 점검 체크리스트 (완료: {manual_done} / {manual_total})")
        report_lines.append("------------------------------------------------------------------------")
        last_cat = None
        for m_idx, item in enumerate(manual_items, 1):
            cat_name = str(item.get("category") or "").strip()
            if cat_name and cat_name != last_cat:
                report_lines.append(f"[{cat_name}]")
                last_cat = cat_name
            mark = "[v]" if bool(item.get("checked")) else "[ ]"
            title_str = str(item.get("title") or "").strip()
            desc_str = str(item.get("desc") or "").strip()
            report_lines.append(f"  {m_idx:02d}. {mark} {title_str}")
            if desc_str:
                report_lines.append(f"       └ {desc_str}")

    report_lines.append("========================================================================")
    report_text = "\n".join(report_lines)

    report_filename = ""
    if save_report_file:
        tag = datetime.now().strftime("%Y%m%d_%H%M%S")
        report_filename = f"system_diagnostic_report_{tag}.txt"
        report_path = os.path.join(os.path.dirname(__file__), report_filename)
        with open(report_path, "w", encoding="utf-8") as f:
            f.write(report_text)

    return {
        "status": "ok",
        "executed_at": executed_at,
        "scopes": sorted(active_scopes),
        "total_checks": total_checks,
        "passed_checks": passed_checks,
        "failed_checks": failed_checks,
        "warning_checks": warning_checks,
        "skipped_checks": skipped_checks,
        "manual_checklist_done": manual_done,
        "manual_checklist_total": manual_total,
        "report_filename": report_filename,
        "report_text": report_text,
        "results": results
    }


if __name__ == "__main__":
    from app import app as flask_application
    summary = run_full_system_diagnostics(flask_application, save_report_file=True)
    print(summary["report_text"])