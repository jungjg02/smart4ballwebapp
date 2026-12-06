// static/js/club/club_history_admin_part03.js — club_history_admin.js 분할본 (3/4, 원본 L937-L1264)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function getSelectedDiagnosticScopes (원본 L937-L956)
//   - function runSystemDiagnostics (원본 L958-L1038)
//   - function showSystemDiagnosticModal (원본 L1040-L1099)
//   - function downloadLastSystemDiagnosticReport (원본 L1101-L1120)
//   - const SIM_GUEST_CANDIDATES (원본 L1126-L1133)
//   - function buildSimulationReportText (원본 L1135-L1169)
//   - function downloadSimulationErrorReport (원본 L1171-L1191)
//   - function showSimulationReportModal (원본 L1193-L1264)


// =========================================================================
// 2. 통합 AI · 시스템 전수 테스트 실행기 (프론트 AI 게임 + 백엔드 전체 영역 통합)
// =========================================================================

function getSelectedDiagnosticScopes() {
    const checkboxes = document.querySelectorAll('.unified-test-scope-chk');
    if (!checkboxes || checkboxes.length === 0) {
        return {
            runAiGame: true,
            backendScopes: ['all']
        };
    }

    let runAiGame = false;
    const backendScopes = [];
    checkboxes.forEach(chk => {
        if (!chk.checked) return;
        const val = chk.value;
        if (val === 'ai_game') runAiGame = true;
        else if (val) backendScopes.push(val);
    });

    return { runAiGame, backendScopes };
}

async function runSystemDiagnostics(customScopes = null) {
    if (typeof currentUserRole === 'undefined' || currentUserRole !== 'admin') return;

    const btn = document.getElementById('btnRunSystemDiagnostics');
    const origText = btn ? btn.innerText : '🤖 통합 AI · 시스템 전수 테스트 실행';
    const progressEl = document.getElementById('unifiedTestLiveStatus');

    const selected = customScopes
        ? { runAiGame: customScopes.includes('all') || customScopes.includes('ai_game'), backendScopes: customScopes.filter(s => s !== 'ai_game') }
        : getSelectedDiagnosticScopes();

    if (!selected.runAiGame && selected.backendScopes.length === 0) {
        return alert('실행할 테스트 영역을 최소 1개 이상 선택해주세요.');
    }

    const stressCountInput = document.getElementById('unifiedAiStressCount');
    const stressCount = stressCountInput ? (parseInt(stressCountInput.value, 10) || 30) : 30;

    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ AI 게임 · 시스템 전수 테스트 실행 중...';
        btn.style.opacity = '0.75';
    }
    if (progressEl) {
        progressEl.style.display = 'block';
        progressEl.innerText = '1단계: 프론트엔드 AI 실전·현장실수 게임 시나리오 검증 중...';
    }

    try {
        let aiGameResults = [];
        if (selected.runAiGame) {
            await new Promise(r => setTimeout(r, 30));
            aiGameResults = runAiGameScenarioSuite(stressCount);
        }

        if (progressEl) {
            progressEl.innerText = '2단계: 백엔드 DB·권한격리·관리자 CRUD·출석/회비·토너먼트·전체 소스코드 정적 스캔 중...';
        }

        const res = await fetch('/api/system/diagnostics', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                scopes: selected.backendScopes.length > 0 ? selected.backendScopes : ['db_security'],
                extra_results: aiGameResults,
                manual_checklist: getManualChecklistPayloadForReport(),
                save_report_file: true
            })
        });

        if (!res.ok) throw new Error(`점검 API 응답 오류 (HTTP ${res.status})`);

        const report = await res.json();
        lastSystemDiagnosticReport = report;

        try { localStorage.setItem('billiards_system_diagnostic_report', JSON.stringify(report)); } catch (e) {}

        if ((report.failed_checks || 0) > 0 || (report.warning_checks || 0) > 0) {
            downloadLastSystemDiagnosticReport(report);
        }

        showSystemDiagnosticModal(report);

        if (typeof loadClubsAndPlayers === 'function') loadClubsAndPlayers();
        if (typeof loadTableUsers === 'function') loadTableUsers();
        if (typeof loadSystemConfig === 'function') loadSystemConfig();
        if (typeof fetchData === 'function') fetchData(true);
    } catch (err) {
        alert(`🚨 통합 AI · 시스템 전수 테스트 실행 중 오류가 발생했습니다:\n${err.message}`);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
            btn.style.opacity = '1';
        }
        if (progressEl) {
            progressEl.style.display = 'none';
            progressEl.innerText = '';
        }
    }
}

function showSystemDiagnosticModal(report) {
    const existing = document.getElementById('sysDiagModalOverlay');
    if (existing) existing.remove();

    const failCnt = report.failed_checks || 0;
    const warnCnt = report.warning_checks || 0;
    const passCnt = report.passed_checks || 0;
    const skipCnt = report.skipped_checks || 0;
    const totalCnt = report.total_checks || 0;

    let borderColor = '#00e676';
    let titleText = `✅ 통합 AI · 시스템 전수 테스트 통과 (${passCnt}/${totalCnt} 정상${skipCnt > 0 ? `, ${skipCnt} 보류` : ''})`;
    if (failCnt > 0) {
        borderColor = '#ff5252';
        titleText = `🚨 통합 전수 테스트 완료 - 오류 ${failCnt}건, 경고 ${warnCnt}건 감지`;
    } else if (warnCnt > 0) {
        borderColor = '#ff9800';
        titleText = `⚠️ 통합 전수 테스트 완료 - 경고 ${warnCnt}건 감지 (오류 0건)`;
    }

    const itemsHtml = (report.results || []).map((r, idx) => {
        let badgeBg = 'rgba(0, 230, 118, 0.15)', badgeColor = '#00e676', icon = '✅', detailColor = '#bbb';
        if (r.status === 'FAIL') { badgeBg = 'rgba(255, 82, 82, 0.18)'; badgeColor = '#ff5252'; icon = '🚨'; detailColor = '#ff8a80'; }
        else if (r.status === 'WARN') { badgeBg = 'rgba(255, 152, 0, 0.18)'; badgeColor = '#ff9800'; icon = '⚠️'; detailColor = '#ffcc80'; }
        else if (r.status === 'SKIP') { badgeBg = 'rgba(148, 163, 184, 0.18)'; badgeColor = '#94a3b8'; icon = '⏭️'; detailColor = '#94a3b8'; }

        return `
            <div style="padding: 9px 10px; border-bottom: 1px solid #2a2e35; text-align: left; background: ${r.status === 'FAIL' ? 'rgba(255,82,82,0.08)' : 'transparent'};">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div><span style="color: #888; font-size: 0.8em; margin-right: 4px;">${String(idx + 1).padStart(2, '0')}. [${r.category}]</span><strong style="color: #fff; font-size: 0.92em;">${r.item}</strong></div>
                    <span style="background: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeColor}; font-size: 0.75em; font-weight: bold; padding: 2px 7px; border-radius: 4px;">${icon} ${r.status}</span>
                </div>
                <div style="color: ${detailColor}; font-size: 0.83em; margin-top: 4px; padding-left: 18px;">└ ${r.detail}</div>
            </div>`;
    }).join('');

    const manualTotal = MANUAL_DEVICE_CHECKLIST_ITEMS.length;
    const manualDone = MANUAL_DEVICE_CHECKLIST_ITEMS.filter(it => Boolean(manualChecklistStateMap[it.id])).length;
    const manualNote = `<div style="font-size: 0.8em; color: #fbbf24; margin-bottom: 6px;">📱 실기기 직접 점검 현황: <strong>${manualDone}/${manualTotal} 완료</strong> (통합 테스트 센터 하단 체크리스트에서 관리 · 보고서 .txt에 포함됨)</div>`;
    const serverFileNote = report.report_filename ? `<div style="font-size: 0.8em; color: #38bdf8; margin-bottom: 10px;">📁 서버 저장 보고서: <strong>${report.report_filename}</strong></div>` : '';

    const modalHtml = `
        <div id="sysDiagModalOverlay" class="overlay" style="display: flex; z-index: 3700; align-items: center; justify-content: center;">
            <div class="modal-container" style="max-width: 780px; width: 95%; background: #181c20; border: 2px solid ${borderColor}; color: #fff; border-radius: 12px; padding: 20px; text-align: center;">
                <div class="sb-header" style="justify-content: space-between; margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 8px;">
                    <h3 style="margin: 0; color: ${borderColor};">${titleText}</h3>
                    <button type="button" class="btn-danger" onclick="document.getElementById('sysDiagModalOverlay').remove()" style="padding: 4px 12px;">닫기</button>
                </div>
                <p style="color: #aaa; font-size: 0.85em; margin-bottom: 6px;">점검 시각: <strong>${report.executed_at}</strong> | 전체 <strong>${totalCnt}</strong>항목 (정상 <strong style="color:#00e676;">${passCnt}</strong> / 경고 <strong style="color:#ff9800;">${warnCnt}</strong> / 오류 <strong style="color:#ff5252;">${failCnt}</strong> / 보류 <strong style="color:#94a3b8;">${skipCnt}</strong>)</p>
                ${manualNote}
                ${serverFileNote}
                <div style="background: #121518; border: 1px solid #333; border-radius: 8px; max-height: 410px; overflow-y: auto; margin-bottom: 15px;">${itemsHtml}</div>
                <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                    <button type="button" onclick="downloadLastSystemDiagnosticReport()" style="background: #38bdf8; color: #000; font-weight: bold; padding: 9px 16px; border-radius: 6px; border: none; cursor: pointer;">💾 진단 보고서(.txt) 다운로드</button>
                    <button type="button" class="btn-danger" onclick="document.getElementById('sysDiagModalOverlay').remove()" style="padding: 9px 20px; border-radius: 6px; cursor: pointer;">확인</button>
                </div>
            </div>
        </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

function downloadLastSystemDiagnosticReport(reportObj) {
    let target = reportObj || lastSystemDiagnosticReport;
    if (!target) {
        try {
            const saved = localStorage.getItem('billiards_system_diagnostic_report');
            if (saved) { lastSystemDiagnosticReport = JSON.parse(saved); target = lastSystemDiagnosticReport; }
        } catch (e) {}
    }

    if (!target || !target.report_text) return alert('저장된 진단 보고서가 없습니다. 먼저 [통합 AI · 시스템 전수 테스트 실행]을 눌러주세요.');

    const blob = new Blob([target.report_text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nowStr = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    a.download = `통합_AI_시스템_전수테스트_보고서_${nowStr}.txt`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
}

// =========================================================================
// 3. 1,000건 대량 가상 대전 스트레스 시뮬레이션 (상세 보고서 모달 및 복구 완비)
// =========================================================================

const SIM_GUEST_CANDIDATES = [
    { name: '김손님(게스트)', handicap: 100, isGuest: true },
    { name: '이방문(게스트)', handicap: 150, isGuest: true },
    { name: '동네고수(게스트)', handicap: 250, isGuest: true },
    { name: '초보게스트(게스트)', handicap: 80, isGuest: true },
    { name: '박당구(게스트)', handicap: 120, isGuest: true },
    { name: '최강자(게스트)', handicap: 300, isGuest: true }
];

function buildSimulationReportText(report) {
    const floorText = report.foulFloorZero
        ? '0점 하한선 방어 (0점 아래로 내려가지 않음)'
        : '하한선 없음 (마이너스 점수 허용 - 기본)';

    const lines = [
        '========================================================================',
        `[${report.clubName}] 1,000건 가상 대전 시뮬레이션 검증 보고서`,
        '========================================================================',
        `• 실행 일시: ${report.executedAt}`,
        `• 검증 엔진: scoreboard_engine_core.js 헤드리스(Headless) 직접 구동`,
        `• 이닝 제한 기준: 하점자 수지 400점 이하 25이닝 / 500점 이상 20이닝 (도달 시 백분율 승자 판정)`,
        `• 파울 하한선 기준: ${floorText}`,
        `• 총 실행 경기수: ${report.totalExecuted} / ${report.targetCount} 경기`,
        `• 정상 완료 경기수: ${report.totalExecuted - report.errorCount} 경기`,
        `• 오류 감지 경기수: ${report.errorCount} 경기`,
        '------------------------------------------------------------------------'
    ];

    if (report.errorCount === 0) {
        lines.push('✅ 모든 경기에서 실제 점수판 엔진의 이닝 제한, 백분율 승자 판정, 마무리 쿠션 및 DB 저장이 오류 없이 완료되었습니다.');
    } else {
        lines.push('🚨 [유형별 오류 집계]');
        Object.entries(report.summaryByType).forEach(([errType, cnt]) => {
            lines.push(`  - ${errType}: ${cnt}건`);
        });
        lines.push('------------------------------------------------------------------------');
        lines.push('📋 [상세 오류 내역]');
        report.errors.forEach(err => {
            lines.push(`  #${err.matchNo} [${err.p1} vs ${err.p2}] (${err.score1}:${err.score2}, ${err.innings}이닝) -> ${err.reasons.join(' / ')}`);
        });
    }
    lines.push('========================================================================');
    return lines.join('\n');
}

function downloadSimulationErrorReport(reportObj) {
    const report = reportObj || lastSimulationReport;
    if (!report) {
        try {
            const saved = localStorage.getItem('billiards_sim_error_report');
            if (saved) lastSimulationReport = JSON.parse(saved);
        } catch (e) {}
    }
    const targetReport = reportObj || lastSimulationReport;
    if (!targetReport) return alert('저장된 시뮬레이션 보고서가 없습니다.');

    const textContent = buildSimulationReportText(targetReport);
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nowStr = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    a.download = `시뮬레이션_검증보고서_${targetReport.clubName}_${nowStr}.txt`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
}

function showSimulationReportModal(report) {
    const existing = document.getElementById('simReportModalOverlay');
    if (existing) existing.remove();

    const hasErrors = report.errorCount > 0;
    const borderColor = hasErrors ? '#ff5252' : '#00e676';
    const titleText = hasErrors
        ? `🚨 시뮬레이션 완료 - 오류 ${report.errorCount}건 감지 및 저장됨`
        : `✅ 시뮬레이션 완료 - ${report.totalExecuted}건 전수 검증 통과 (오류 0건)`;
    const floorText = report.foulFloorZero
        ? '0점 하한선 방어'
        : '하한선 없음 (마이너스 허용 - 기본)';

    let summaryHtml = '';
    if (hasErrors) {
        const typeRows = Object.entries(report.summaryByType).map(([k, v]) => `
            <div style="display:flex; justify-content:space-between; padding:4px 8px; border-bottom:1px solid #333; font-size:0.88em;">
                <span style="color:#ffb74d;">• ${k}</span>
                <strong style="color:#ff5252;">${v}건</strong>
            </div>
        `).join('');

        const detailRows = report.errors.slice(0, 100).map(e => `
            <div style="padding:6px 8px; border-bottom:1px solid #2a2a2a; font-size:0.83em; text-align:left;">
                <div style="color:#38bdf8; font-weight:bold;">매치 #${e.matchNo}: ${e.p1} vs ${e.p2} (${e.score1}:${e.score2}, ${e.innings}이닝)</div>
                <div style="color:#ff8a80; margin-top:2px;">➔ ${e.reasons.join(' / ')}</div>
            </div>
        `).join('');

        summaryHtml = `
            <div style="background:#261a1a; border:1px solid #ff5252; border-radius:8px; padding:10px; margin-bottom:12px; text-align:left;">
                <strong style="color:#ff5252; font-size:0.92em; display:block; margin-bottom:6px;">📊 오류 유형별 요약 (총 ${report.errorCount}건)</strong>
                ${typeRows}
            </div>
            <div style="background:#14171a; border:1px solid #333; border-radius:8px; max-height:240px; overflow-y:auto; margin-bottom:15px;">
                ${detailRows}
                ${report.errors.length > 100 ? `<div style="padding:8px; color:#888; font-size:0.8em;">...외 ${report.errors.length - 100}건은 저장된 텍스트 보고서 파일에서 모두 확인할 수 있습니다.</div>` : ''}
            </div>
        `;
    } else {
        summaryHtml = `
            <div style="background:#16261c; border:1px solid #00e676; border-radius:8px; padding:16px; margin-bottom:15px; color:#c8e6c9; font-size:0.95em; line-height:1.5;">
                실제 점수판 엔진(<code>scoreboard_engine_core.js</code>)의 <strong>addScore / nextTurn / determineMatchResult</strong>를 직접 구동하여<br>
                <strong>${report.totalExecuted}경기</strong>(이닝 제한·백분율 승자 판정·마무리 쿠션·DB 저장)를 검증한 결과 오류가 0건입니다.
            </div>
        `;
    }

    const modalHtml = `
        <div id="simReportModalOverlay" class="overlay" style="display:flex; z-index:3600; align-items:center; justify-content:center;">
            <div class="modal-container" style="max-width:650px; width:95%; background:#181c20; border:2px solid ${borderColor}; color:#fff; border-radius:12px; padding:20px; text-align:center;">
                <div class="sb-header" style="justify-content:space-between; margin-bottom:12px; border-bottom:1px solid #333; padding-bottom:8px;">
                    <h3 style="margin:0; color:${borderColor};">${titleText}</h3>
                    <button type="button" class="btn-danger" onclick="document.getElementById('simReportModalOverlay').remove()" style="padding:4px 12px;">닫기</button>
                </div>
                <p style="color:#aaa; font-size:0.85em; margin-bottom:12px;">
                    동호회: <strong>${report.clubName}</strong> | 파울 옵션: <strong>${floorText}</strong> | 실행 시각: ${report.executedAt}
                </p>
                ${summaryHtml}
                <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
                    <button type="button" onclick="downloadSimulationErrorReport()" style="background:#38bdf8; color:#000; font-weight:bold; padding:9px 16px; border-radius:6px; border:none; cursor:pointer;">
                        💾 검증 보고서 파일(.txt) 다시 저장
                    </button>
                    <button type="button" class="btn-danger" onclick="document.getElementById('simReportModalOverlay').remove()" style="padding:9px 18px; border-radius:6px; cursor:pointer;">
                        확인
                    </button>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}