// static/js/club/club_operations_part04.js — club_operations.js 분할본 (4/4, 원본 L1116-L1321)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function loadAdminLiveTables (원본 L1116-L1228)
//   - function refreshClubTableStatus (원본 L1230-L1236)
//   - function openRemoteAdjustModal (원본 L1242-L1266)
//   - function closeRemoteAdjustModal (원본 L1268-L1271)
//   - function submitRemoteAdjust (원본 L1273-L1302)
//   - call document.addEventListener (원본 L1304-L1309)
//   - call Object.assign (원본 L1311-L1321)


function loadAdminLiveTables(clubName, isSilentPoll = false) {
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName)) return;

    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`adminTableCards_${clubId}`);
    if (!container) return;

    if (currentPolledClubName !== clubName) startAdminLivePolling(clubName);
    if (typeof fetchClubAttendance === 'function') {
        const attSt = getClubAttendanceState(clubName);
        if (!attSt.loaded || !isSilentPoll) fetchClubAttendance(clubName, null, null, isSilentPoll);
    }
    if (!isSilentPoll) {
        loadClubRankings(clubName);
    }

    const savedSelections = captureWaitingTableSelections(clubId, (cachedTableUsers || []).filter(u => u.club_name === clubName));

    Promise.all([
        fetch('/api/table_users').then(r => r.json()),
        fetch(`/api/clubs/live/${encodeURIComponent(clubName)}`).then(r => r.json()),
        fetch('/api/players').then(r => r.json())
    ]).then(([allUsers, liveTables, allPlayers]) => {
        cachedTableUsers = allUsers || cachedTableUsers;
        cachedClubLiveTablesMap[clubName] = liveTables || [];
        if (Array.isArray(allPlayers)) {
            cachedPlayers = allPlayers;
        }
        if (typeof renderClubAttendanceSection === 'function') renderClubAttendanceSection(clubName);

        const clubPlayers = (cachedPlayers || []).filter(p => p.club === clubName);
        const users = (allUsers || []).filter(u => u.club_name === clubName);
        const summaryBadge = document.getElementById(`adminLiveSummaryBadge_${clubId}`);
        if (summaryBadge) {
            const playingCnt = (liveTables || []).filter(t => t.status === 'playing').length;
            summaryBadge.innerHTML = `진행 중: <strong style="color:#00e676;">${playingCnt}대</strong> / 대기: <strong style="color:#ccc;">${Math.max(0, users.length - playingCnt)}대</strong>`;
        }
        if (!users.length) {
            container.innerHTML = '<p style="color:#888; text-align:center; grid-column:1/-1;">이 동호회에 등록된 당구대 계정이 없습니다. [설정] 탭에서 당구대 사용자 ID를 추가해주세요.</p>';
            return;
        }
        const activeEl = document.activeElement;
        if (isSilentPoll && activeEl && container.contains(activeEl) && ['SELECT', 'INPUT'].includes(activeEl.tagName)) return;

        const safeClubJs = escapeJsStr(clubName);
        const attSet = typeof getClubAttendanceSet === 'function' ? getClubAttendanceSet(clubName) : new Set();
        const optionsHtml = buildPlayerOptionsHtml(buildSelectablePlayersForTable(clubName, clubPlayers), attSet, ' - 경기중');

        const sortedUsers = [...users].sort((a, b) => {
            const aP = (liveTables || []).some(t => t.table_no == a.table_no && t.status === 'playing');
            const bP = (liveTables || []).some(t => t.table_no == b.table_no && t.status === 'playing');
            return aP !== bP ? (aP ? -1 : 1) : (a.table_no || 0) - (b.table_no || 0);
        });

        container.innerHTML = sortedUsers.map(u => {
            const savedState = savedSelections[u.table_no];
            const rawRule = savedState?.gameRule || u.game_rule || '2p_4ball_1cushion';
            const gameRule = isKnownGameRule(rawRule) ? rawRule : '2p_4ball_1cushion';
            const live = (liveTables || []).find(t => t.table_no == u.table_no);
            if (live && live.status === 'playing') {
                const turnMark = (n) => (live.turn == n ? ' <span style="color:#ffeb3b; font-size:0.8em;">◀ 차례</span>' : '');
                const liveRuleLabel = resolveGameRuleDisplayLabel(live.game_rule || gameRule);
                return `
                    <div class="table-card" style="background:#16221c; border:2px solid #00e676; border-radius:12px; padding:16px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; border-bottom:1px solid #2d3b33; padding-bottom:10px; gap:8px; flex-wrap:wrap;">
                            <h3 style="margin:0; color:#00e676; font-size:1.18em; text-align:left;"><img src="/static/img/favicon.png" alt="" style="height:1.2em;vertical-align:middle;border-radius:4px;"> [${clubName}] ${u.table_no}번 당구대</h3>
                            <div style="display:flex; align-items:center; gap:6px;">
                                <span style="background:#1f3328; color:#6ee7b7; border:1px solid #10b981; font-size:0.78em; font-weight:bold; padding:2px 8px; border-radius:10px;">${liveRuleLabel}</span>
                                <span style="background:#00e676; color:#000; font-size:0.8em; font-weight:bold; padding:3px 10px; border-radius:12px;">진행 중 (${live.inning}이닝)</span>
                            </div>
                        </div>
                        <div style="font-size:0.95em; margin-bottom:14px; line-height:1.7; background:#12161a; padding:10px 12px; border-radius:8px; border:1px solid #28332d;">
                            <div>🔴 <strong>${live.p1_name}</strong>: <strong style="color:#fff;">${live.p1_score}점</strong> <span style="color:#888;">(목표 ${live.p1_target >= 999999 ? '무제한' : live.p1_target})</span>${turnMark(1)}</div>
                            <div>🔵 <strong>${live.p2_name}</strong>: <strong style="color:#fff;">${live.p2_score}점</strong> <span style="color:#888;">(목표 ${live.p2_target >= 999999 ? '무제한' : live.p2_target})</span>${turnMark(2)}</div>
                            ${live.p3_name ? `<div>🟡 <strong>${live.p3_name}</strong>: <strong style="color:#fff;">${live.p3_score || 0}점</strong> <span style="color:#888;">(목표 ${(live.p3_target || 0) >= 999999 ? '무제한' : (live.p3_target || 0)})</span>${turnMark(3)}</div>` : ''}
                            ${live.p4_name ? `<div>⚪ <strong>${live.p4_name}</strong>: <strong style="color:#fff;">${live.p4_score || 0}점</strong> <span style="color:#888;">(목표 ${(live.p4_target || 0) >= 999999 ? '무제한' : (live.p4_target || 0)})</span>${turnMark(4)}</div>` : ''}
                        </div>
                        <div style="display:flex; gap:8px;">
                            <button onclick="openRemoteAdjustModal('${safeClubJs}', ${u.table_no})" style="flex:1; background:#38bdf8; color:#000; font-size:0.9em; padding:10px; font-weight:bold; border-radius:8px;">🛠️ 원격 보정</button>
                            <button onclick="forceTerminateTableUser(${u.id})" style="flex:1; background:#ff5252; color:#fff; font-size:0.9em; padding:10px; font-weight:bold; border-radius:8px;">강제 종료</button>
                        </div>
                    </div>
                `;
            }

            const setupBodyHtml = buildTableGameSetupBodyHtml({
                clubName,
                clubId,
                tableNo: u.table_no,
                gameRule,
                optionsHtml,
                ruleSelectId: `adminGameRuleSelect_${clubId}_${u.table_no}`,
                matchTypeId: `matchType_${clubId}_${u.table_no}`,
                timerId: `timerSelect_${clubId}_${u.table_no}`
            });

            return `
                <div class="table-card" style="border: 2px solid var(--accent); background:#1a1e24; border-radius:12px; padding:16px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:15px; gap:8px; flex-wrap:wrap;">
                        <h3 style="margin:0; color:var(--accent); font-size:1.18em; text-align:left;"><img src="/static/img/favicon.png" alt="" style="height:1.2em;vertical-align:middle;border-radius:4px;"> [${clubName}] ${u.table_no}번 당구대</h3>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <span id="tableRuleBadge_${clubId}_${u.table_no}" style="background:var(--accent); color:#000; font-weight:bold; padding:3px 10px; border-radius:12px; font-size:0.82em;">${resolveGameRuleDisplayLabel(gameRule)}</span>
                            <span style="background:#262c36; color:#94a3b8; border:1px solid #3b4454; font-weight:bold; padding:2px 8px; border-radius:10px; font-size:0.78em;">대기 중</span>
                        </div>
                    </div>
                    ${setupBodyHtml}
                </div>
            `;
        }).join('');

        restoreWaitingTableSelections(clubId, savedSelections);
    }).catch(err => { if (!isSilentPoll) console.error('실시간 당구대 조회 실패:', err); });
}

function refreshClubTableStatus(clubName) {
    if (_hasClubOperatorRole() && _isClubScopedOperator(clubName)) {
        loadAdminLiveTables(clubName, false);
    } else if (assignedClubName && assignedTableNo) {
        fetchAssignedTournamentMatchForTable(assignedClubName, assignedTableNo, false);
    }
}

// =========================================================================
// 5. 원격 점수·이닝 보정 모달 제어 (시스템 관리자 및 해당 동호회 운영자 허용)
// =========================================================================

function openRemoteAdjustModal(clubName, tableNo) {
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName)) return;

    const live = (cachedClubLiveTablesMap[clubName] || []).find(t => t.table_no == tableNo);
    if (!live) return alert('진행 중인 테이블 정보를 찾을 수 없습니다. 화면을 갱신한 후 다시 시도해주세요.');

    document.getElementById('remoteAdjustModalTitle').innerText = `🛠️ [${clubName}] 테이블 #${tableNo} 원격 보정`;
    document.getElementById('remoteAdjustClubName').value = clubName;
    document.getElementById('remoteAdjustTableNo').value = tableNo;
    document.getElementById('remoteAdjustInning').value = live.inning || 1;
    document.getElementById('remoteAdjustTurn').value = String(live.turn || 1);

    [1, 2, 3, 4].forEach(n => {
        const name = live[`p${n}_name`], target = live[`p${n}_target`] || 0, score = live[`p${n}_score`] ?? 0;
        const icons = ['', '🔴', '🔵', '🟡', '⚪'];
        if (n >= 3) {
            const row = document.getElementById(`remoteAdjustP${n}Row`);
            if (row) row.style.display = name ? 'flex' : 'none';
        }
        const lbl = document.getElementById(`remoteAdjustP${n}Label`), inp = document.getElementById(`remoteAdjustP${n}Score`);
        if (lbl && (n <= 2 || name)) lbl.innerText = `${icons[n]} ${name || `선수 ${n}`} (목표 ${target >= 999999 ? '무제한' : target})`;
        if (inp) inp.value = name ? score : 0;
    });
    document.getElementById('remoteAdjustModalOverlay').style.display = 'flex';
}

function closeRemoteAdjustModal() {
    const overlay = document.getElementById('remoteAdjustModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function submitRemoteAdjust() {
    const clubName = document.getElementById('remoteAdjustClubName').value;
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName)) return;

    fetch('/api/clubs/live/remote_adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            club_name: clubName,
            table_no: parseInt(document.getElementById('remoteAdjustTableNo').value, 10),
            inning: parseInt(document.getElementById('remoteAdjustInning').value, 10) || 1,
            turn: parseInt(document.getElementById('remoteAdjustTurn').value, 10) || 1,
            p1_score: parseInt(document.getElementById('remoteAdjustP1Score').value, 10) || 0,
            p2_score: parseInt(document.getElementById('remoteAdjustP2Score').value, 10) || 0,
            p3_score: parseInt(document.getElementById('remoteAdjustP3Score').value, 10) || 0,
            p4_score: parseInt(document.getElementById('remoteAdjustP4Score').value, 10) || 0
        })
    })
    .then(r => r.json())
    .then(data => {
        if (data.status === 'ok') {
            closeRemoteAdjustModal();
            alert(data.message || '원격 보정이 완료되었습니다.');
            loadAdminLiveTables(clubName, false);
        } else {
            alert(data.message || '원격 보정 실패');
        }
    })
    .catch(err => alert('원격 보정 요청 중 오류가 발생했습니다: ' + err));
}

document.addEventListener('DOMContentLoaded', () => {
    ['remoteAdjustModalOverlay', 'editHistoryModalOverlay'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', (e) => { if (e.target.id === id) el.style.display = 'none'; });
    });
});

Object.assign(window, {
    scrollToClubSection, startAdminLivePolling, renderClubTabs, renderAdminClubContent,
    loadClubRankings, setClubRankingPeriod, changeClubRankingTarget, toggleClubRankingScope,
    toggleClubRankingFullTable, copyClubRankingReport, renderClubRankingSection,
    clearAssignedTournamentMatchState, startAssignedTournamentPolling, fetchAssignedTournamentMatchForTable,
    renderAssignedTournamentBanner, launchAssignedTournamentMatch,
    onGuestHandicapSelectChange, onGuestHandicapInputChange,
    buildSelectablePlayersForTable, onTableGameRuleChange, buildUserTableUI, toggleGuestInput,
    loadAdminLiveTables, refreshClubTableStatus,
    openRemoteAdjustModal, closeRemoteAdjustModal, submitRemoteAdjust
});