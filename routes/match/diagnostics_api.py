# routes/match/diagnostics_api.py
# -*- coding: utf-8 -*-
# 통합 AI · 시스템 전체 정밀 점검 및 진단 보고서 API
# (원 routes/match_routes.py 섹션 3에서 이동, 로직 변경 없음)

from flask import request, jsonify, current_app
from system_diagnostics import run_full_system_diagnostics

from . import match_bp

try:
    from routes.auth_routes import (
        admin_required
    )
except ImportError:
    from auth_routes import (
        admin_required
    )


@match_bp.route('/api/system/diagnostics', methods=['GET', 'POST'])
@admin_required
def run_system_diagnostics_api():
    """통합 AI · 시스템 전수 테스트 실행 API (시스템 관리자 인증 필수 · 실기기 체크리스트 수록 연동)"""
    req = request.get_json(silent=True) or {} if request.method == 'POST' else {}
    scopes = req.get('scopes')
    extra_results = req.get('extra_results')
    manual_checklist = req.get('manual_checklist')
    save_report_file = bool(req.get('save_report_file', True))

    report = run_full_system_diagnostics(
        current_app._get_current_object(),
        save_report_file=save_report_file,
        scopes=scopes,
        extra_results=extra_results,
        manual_checklist=manual_checklist
    )
    return jsonify(report)