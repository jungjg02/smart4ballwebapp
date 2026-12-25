// static/js/club/club_history_admin_part04.js — club_history_admin.js 분할본 (4/4, 원본 L1266-L1405)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function startSimulation (원본 L1266-L1386)
//   - function stopSimulation (원본 L1388-L1390)
//   - window.syncManualDeviceChecklistFromServer = ... (원본 L1393-L1393)
//   - window.renderManualDeviceChecklist = ... (원본 L1394-L1394)
//   - window.toggleManualChecklistItem = ... (원본 L1395-L1395)
//   - window.setAllManualChecklistItems = ... (원본 L1396-L1396)
//   - window.toggleManualChecklistVisibility = ... (원본 L1397-L1397)
//   - window.copyManualChecklistText = ... (원본 L1398-L1398)
//   - window.runAiGameScenarioSuite = ... (원본 L1399-L1399)
//   - window.runSystemDiagnostics = ... (원본 L1400-L1400)
//   - window.downloadLastSystemDiagnosticReport = ... (원본 L1401-L1401)
//   - window.startSimulation = ... (원본 L1402-L1402)
//   - window.stopSimulation = ... (원본 L1403-L1403)
//   - window.downloadSimulationErrorReport = ... (원본 L1404-L1404)
//   - window.showSimulationReportModal = ... (원본 L1405-L1405)


async function startSimulation(clubName, tableNo) {
    if (typeof currentUserRole === 'undefined' || currentUserRole !== 'admin') return;
    if (simulationRunning) return alert('이미 시뮬레이션이 실행 중입니다.');
    if (typeof runHeadlessSimulation !== 'function') {
        return alert('점수판 엔진(scoreboard_engine_core.js)의 헤드리스 시뮬레이션 함수를 불러올 수 없습니다. 페이지를 새로고침(Ctrl+Shift+R) 해주세요.');
    }

    const players = cachedPlayers.filter(p => !p.club || p.club === clubName);
    if (players.length < 2) return alert('시뮬레이션을 진행할 동호회 선수가 최소 2명 이상 필요합니다.');

    const enforceFloorZero = (typeof currentFoulFloorZero !== 'undefined') ? !!currentFoulFloorZero : false;
    const floorLabel = enforceFloorZero
        ? '0점 하한선 방어 (0점 아래로 내려가지 않음)'
        : '하한선 없음 (마이너스 점수 허용 - 기본)';

    if (!confirm(`[${clubName}] 현재 실제 점수판 엔진(scoreboard_engine_core.js)을 직접 구동하여 1,000건 가상 대전 시뮬레이션을 시작하시겠습니까?\n\n• 이닝 제한: 무제한(기본값 0) · 시뮬레이션은 최대 60이닝까지 진행하고, 미종료 경기는 저장하지 않고 오류로 보고합니다\n• 파울 옵션: ${floorLabel}\n• 실행 중 발생하는 모든 논리/저장 오류는 자동 수집되어 보고서로 저장됩니다.`)) return;

    simulationRunning = true;
    simulationAbort = false;

    const modal = document.getElementById('simProgressModal');
    const curCountEl = document.getElementById('simCurrentCount');
    const totalCountEl = document.getElementById('simTotalCount');
    const infoEl = document.getElementById('simMatchInfo');
    const barEl = document.getElementById('simProgressBar');

    if (modal) modal.style.display = 'flex';
    if (totalCountEl) totalCountEl.innerText = '1000';

    const clubTableUser = (cachedTableUsers || []).find(u => u.club_name === clubName && u.table_no == tableNo)
        || (cachedTableUsers || []).find(u => u.club_name === clubName);
    const cushionCfg = clubTableUser
        ? { c3: clubTableUser.c3_count ?? 1, free: clubTableUser.free_count ?? 0 }
        : { c3: 1, free: 0 };

    const totalMatches = 1000;
    const batchSize = 20;
    const collectedErrors = [];
    const summaryByType = {};
    let executedCount = 0;

    // 1,000건 구동 중에도 음성 합성 폭주 방지
    const prevSpeakFn = window.speak;
    window.speak = function() {};

    try {
        for (let i = 1; i <= totalMatches; i++) {
            if (simulationAbort) break;
            executedCount = i;

            const isGuestMatch = (Math.random() < 0.25);
            const matchType = isGuestMatch ? 'friendly' : 'official';
            const idx1 = Math.floor(Math.random() * players.length);
            const p1 = players[idx1];
            let p2 = null;

            if (isGuestMatch) {
                p2 = SIM_GUEST_CANDIDATES[Math.floor(Math.random() * SIM_GUEST_CANDIDATES.length)];
            } else {
                let idx2 = Math.floor(Math.random() * players.length);
                while (idx2 === idx1) idx2 = Math.floor(Math.random() * players.length);
                p2 = players[idx2];
            }

            const simRes = runHeadlessSimulation(p1, p2, cushionCfg, matchType, enforceFloorZero);
            const payload = simRes.payload;
            const matchErrors = [...simRes.errors];
            if (!payload || simRes.finished === false) {
                if (!matchErrors.length) matchErrors.push('미종료 경기 - 저장 차단');
            } else if (matchErrors.length > 0) {
                // 논리 오류가 있는 경기는 전적에 저장하지 않는다.
                matchErrors.push('오류 경기 - 저장 차단');
            }

            if (payload && matchErrors.length === 0) {
            payload.club_name = clubName;
            try {
                const res = await fetch('/api/clubs/match/save', {
                    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
                });
                if (!res.ok) matchErrors.push(`서버 저장 HTTP 오류 (${res.status})`);
                else {
                    const resJson = await res.json();
                    if (resJson.status !== 'ok') matchErrors.push(`서버 저장 응답 오류: ${resJson.message || 'unknown'}`);
                }
            } catch (e) { matchErrors.push(`네트워크 전송 예외: ${e.message}`); }
            }

            if (matchErrors.length > 0) {
                matchErrors.forEach(reason => {
                    const key = reason.split('(')[0].trim();
                    summaryByType[key] = (summaryByType[key] || 0) + 1;
                });
                collectedErrors.push({
                    matchNo: i, p1: payload ? payload.p1_name : p1.name, p2: payload ? payload.p2_name : p2.name,
                    score1: payload ? payload.score1 : null, score2: payload ? payload.score2 : null,
                    innings: payload ? payload.innings : null, reasons: matchErrors
                });
            }

            if (i % batchSize === 0 || i === totalMatches) {
                if (curCountEl) curCountEl.innerText = i;
                if (infoEl) {
                    const errTag = collectedErrors.length > 0 ? ` | 🚨 오류 ${collectedErrors.length}건` : ' | ✅ 정상';
                    infoEl.innerText = payload
                        ? `${payload.p1_name} vs ${payload.p2_name} (${payload.innings}이닝, ${payload.winner} 승)${errTag}`
                        : `${p1.name} vs ${p2.name} (미종료 - 저장 차단)${errTag}`;
                }
                const pct = Math.floor((i / totalMatches) * 100);
                if (barEl) { barEl.style.width = `${pct}%`; barEl.innerText = `${pct}%`; }
                await new Promise(r => setTimeout(r, 5));
            }
        }
    } finally {
        window.speak = prevSpeakFn;
        simulationRunning = false;
        if (modal) modal.style.display = 'none';
    }

    const reportObj = {
        clubName: clubName, foulFloorZero: enforceFloorZero, executedAt: new Date().toLocaleString('ko-KR'),
        targetCount: totalMatches, totalExecuted: executedCount, errorCount: collectedErrors.length,
        summaryByType: summaryByType, errors: collectedErrors
    };

    lastSimulationReport = reportObj;
    try { localStorage.setItem('billiards_sim_error_report', JSON.stringify(reportObj)); } catch (e) {}

    if (collectedErrors.length > 0) downloadSimulationErrorReport(reportObj);
    showSimulationReportModal(reportObj);
    if (typeof loadClubHistory === 'function') loadClubHistory(clubName);
}

function stopSimulation() {
    simulationAbort = true;
}

// 전역 바인딩
window.syncManualDeviceChecklistFromServer = syncManualDeviceChecklistFromServer;
window.renderManualDeviceChecklist = renderManualDeviceChecklist;
window.toggleManualChecklistItem = toggleManualChecklistItem;
window.setAllManualChecklistItems = setAllManualChecklistItems;
window.toggleManualChecklistVisibility = toggleManualChecklistVisibility;
window.copyManualChecklistText = copyManualChecklistText;
window.runAiGameScenarioSuite = runAiGameScenarioSuite;
window.runSystemDiagnostics = runSystemDiagnostics;
window.downloadLastSystemDiagnosticReport = downloadLastSystemDiagnosticReport;
window.startSimulation = startSimulation;
window.stopSimulation = stopSimulation;
window.downloadSimulationErrorReport = downloadSimulationErrorReport;
window.showSimulationReportModal = showSimulationReportModal;