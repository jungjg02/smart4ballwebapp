// static/js/club/club_operations_part02.js — club_operations.js 분할본 (2/4, 원본 L358-L739)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function renderClubRankingSection (원본 L358-L491)
//   - function clearAssignedTournamentMatchState (원본 L497-L509)
//   - function startAssignedTournamentPolling (원본 L511-L547)
//   - function fetchAssignedTournamentMatchForTable (원본 L549-L650)
//   - function renderAssignedTournamentBanner (원본 L652-L700)
//   - function launchAssignedTournamentMatch (원본 L702-L715)
//   - function buildGuestHandicapOptionsHtml (원본 L721-L733)
//   - function onGuestHandicapSelectChange (원본 L735-L739)


function renderClubRankingSection(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`rankingSection_${clubId}`);
    if (!container) return;

    const st = getClubRankingState(clubName);
    const data = st.data;
    const safeClubJs = escapeJsStr(clubName);
    const periodLabel = st.period === 'month' ? st.monthTarget : (st.period === 'year' ? `${st.yearTarget}년` : '전체 통산');
    const isTourneyScope = (st.matchScope === 'tournament');

    const navHtml = st.period !== 'all' ? `
        <div style="display:inline-flex; align-items:center; gap:4px; background:#0d1117; border:1px solid #30363d; border-radius:6px; padding:2px 6px;">
            <button type="button" onclick="changeClubRankingTarget('${safeClubJs}', -1)" style="background:#21262d; color:#fff; border:none; padding:3px 7px; border-radius:4px; font-size:0.8em; cursor:pointer;">◀</button>
            <strong style="color:#ffeb3b; font-size:0.9em; padding:0 4px;">${periodLabel}</strong>
            <button type="button" onclick="changeClubRankingTarget('${safeClubJs}', 1)" style="background:#21262d; color:#fff; border:none; padding:3px 7px; border-radius:4px; font-size:0.8em; cursor:pointer;">▶</button>
        </div>
    ` : '';

    if (!data) {
        container.innerHTML = `<p style="color:#888; text-align:center; padding:12px; margin:0;">🏅 랭킹 데이터를 불러오는 중...</p>`;
        return;
    }

    const titles = data.titles || {};
    const buildPodiumCard = (icon, title, accentColor, list, formatMetricFn) => {
        const rows = (!list || list.length === 0)
            ? `<div style="color:#64748b; font-size:0.82em; padding:14px 0; text-align:center;">집계 기록 없음</div>`
            : list.map((item, idx) => {
                const medal = idx === 0 ? '🥇' : (idx === 1 ? '🥈' : '🥉');
                return `
                    <div onclick="openPlayerAnalytics('${escapeJsStr(item.name)}', '${safeClubJs}')"
                         style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; padding:5px 6px; border-radius:5px; background:${idx === 0 ? 'rgba(255,235,59,0.08)' : 'transparent'}; border-bottom:1px solid #21262d;">
                        <div style="display:flex; align-items:center; gap:5px; min-width:0;">
                            <span>${medal}</span>
                            <strong style="color:${idx === 0 ? '#fff' : '#cbd5e1'}; font-size:0.88em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${item.name}</strong>
                            ${item.is_active === false ? '<span style="background:rgba(148,163,184,0.25); color:#cbd5e1; font-size:0.68em; padding:1px 5px; border-radius:4px; white-space:nowrap;">탈퇴</span>' : ''}
                            <span style="color:#64748b; font-size:0.74em;">(${item.handicap})</span>
                        </div>
                        <strong style="color:${accentColor}; font-size:0.86em; white-space:nowrap;">${formatMetricFn(item)}</strong>
                    </div>
                `;
            }).join('');

        return `
            <div style="background:#0e1217; border:1px solid #2d3440; border-top:3px solid ${accentColor}; border-radius:8px; padding:10px;">
                <div style="font-weight:900; color:${accentColor}; font-size:0.9em; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
                    <span>${icon} ${title}</span>
                </div>
                ${rows}
            </div>
        `;
    };

    const cardsHtml = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(195px, 1fr)); gap:10px; margin-top:10px;">
            ${buildPodiumCard('🔥', '승률왕', '#00e676', titles.win_rate, x => `${x.win_rate}% (${x.wins}승/${x.matches}전)`)}
            ${buildPodiumCard('👑', isTourneyScope ? '대회 다승·우승왕' : '다승왕', '#ffeb3b', titles.most_wins, x => isTourneyScope ? `${x.wins}승${x.championships > 0 ? ` · 우승 ${x.championships}회` : ''}` : `${x.wins}승 (${x.win_rate}%)`)}
            ${buildPodiumCard('🎯', '최고 에버리지', '#38bdf8', titles.best_average, x => `${x.average_str}`)}
            ${buildPodiumCard('💥', '최고 하이런', '#ff9800', titles.best_highrun, x => `${x.max_highrun}점`)}
            ${buildPodiumCard('📅', '최다 출석왕', '#c084fc', titles.most_attendance, x => `${x.attendance_days}회 출석`)}
        </div>
    `;

    const leaderboard = data.leaderboard || [];
    const fullTableHtml = st.showFullTable ? `
        <div style="margin-top:12px; background:#0d1117; border:1px solid #30363d; border-radius:8px; overflow-x:auto; max-height:300px; overflow-y:auto;">
            <table style="width:100%; border-collapse:collapse; font-size:0.84em; text-align:center;">
                <thead>
                    <tr style="background:#161b22; color:#fbbf24; border-bottom:1px solid #30363d;">
                        <th style="padding:7px;">순위</th>
                        <th style="padding:7px; text-align:left;">회원명</th>
                        <th style="padding:7px;">수지</th>
                        <th style="padding:7px;">경기수</th>
                        <th style="padding:7px;">승</th>
                        <th style="padding:7px;">패</th>
                        ${isTourneyScope || st.matchScope === 'combined' ? '<th style="padding:7px;">우승</th>' : ''}
                        <th style="padding:7px;">승률</th>
                        <th style="padding:7px;">에버리지</th>
                        <th style="padding:7px;">최고HR</th>
                        <th style="padding:7px;">출석일</th>
                    </tr>
                </thead>
                <tbody>
                    ${leaderboard.map((row, idx) => `
                        <tr onclick="openPlayerAnalytics('${escapeJsStr(row.name)}', '${safeClubJs}')" style="cursor:pointer; border-bottom:1px solid #1f242c;">
                            <td style="padding:6px; font-weight:bold; color:${idx < 3 ? '#ffeb3b' : '#94a3b8'};">${idx + 1}</td>
                            <td style="padding:6px; text-align:left; font-weight:bold; color:#fff;">${row.name}${row.is_active === false ? ' <span style="background:rgba(148,163,184,0.25); color:#cbd5e1; font-size:0.72em; padding:1px 5px; border-radius:4px;">탈퇴</span>' : ''}</td>
                            <td style="padding:6px; color:var(--accent);">${row.handicap}</td>
                            <td style="padding:6px;">${row.matches}</td>
                            <td style="padding:6px; color:#00e676; font-weight:bold;">${row.wins}</td>
                            <td style="padding:6px; color:#ff8a80;">${row.losses}</td>
                            ${isTourneyScope || st.matchScope === 'combined' ? `<td style="padding:6px; color:#ffd700; font-weight:bold;">${row.championships > 0 ? `👑 ${row.championships}회` : '-'}</td>` : ''}
                            <td style="padding:6px; font-weight:bold; color:#00e676;">${row.win_rate}%</td>
                            <td style="padding:6px; font-weight:bold; color:#38bdf8;">${row.average_str}</td>
                            <td style="padding:6px; color:#ff9800; font-weight:bold;">${row.max_highrun}</td>
                            <td style="padding:6px; color:#c084fc;">${row.attendance_days}회</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    ` : '';

    container.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <h3 style="margin:0; color:#fbbf24; font-size:1.15em;">🏅 [${clubName}] 명예의 전당 (${periodLabel})</h3>
                <span style="font-size:0.78em; color:#94a3b8;">분석 경기: <strong style="color:#fff;">${data.total_matches_count || 0}건</strong></span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <div style="display:inline-flex; background:#0d1117; border:1px solid #30363d; border-radius:6px; padding:2px;">
                    <button type="button" onclick="setClubRankingPeriod('${safeClubJs}', 'month')" style="padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; border:none; cursor:pointer; background:${st.period === 'month' ? '#f59e0b' : 'transparent'}; color:${st.period === 'month' ? '#000' : '#94a3b8'};">월간</button>
                    <button type="button" onclick="setClubRankingPeriod('${safeClubJs}', 'year')" style="padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; border:none; cursor:pointer; background:${st.period === 'year' ? '#f59e0b' : 'transparent'}; color:${st.period === 'year' ? '#000' : '#94a3b8'};">연간</button>
                    <button type="button" onclick="setClubRankingPeriod('${safeClubJs}', 'all')" style="padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; border:none; cursor:pointer; background:${st.period === 'all' ? '#f59e0b' : 'transparent'}; color:${st.period === 'all' ? '#000' : '#94a3b8'};">전체</button>
                </div>
                ${navHtml}
                <select onchange="toggleClubRankingScope('${safeClubJs}', this.value)" style="background:#0d1117; color:#38bdf8; border:1px solid #30363d; border-radius:6px; padding:4px 8px; font-size:0.8em; font-weight:bold;">
                    <option value="official" ${st.matchScope === 'official' ? 'selected' : ''}>일반 공식전만</option>
                    <option value="tournament" ${st.matchScope === 'tournament' ? 'selected' : ''}>🥇 대진표 대회전만</option>
                    <option value="combined" ${st.matchScope === 'combined' ? 'selected' : ''}>📊 공식+대회 통합</option>
                    <option value="all" ${st.matchScope === 'all' ? 'selected' : ''}>🤝 전체(친선포함)</option>
                </select>
                <button type="button" onclick="toggleClubRankingFullTable('${safeClubJs}')" style="background:#1e293b; color:#cbd5e1; border:1px solid #334155; padding:4px 9px; border-radius:6px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                    ${st.showFullTable ? '▲ 전체순위 접기' : '▼ 전체순위 보기'}
                </button>
                <button type="button" onclick="copyClubRankingReport('${safeClubJs}')" style="background:#2196F3; color:#fff; border:none; padding:4px 9px; border-radius:6px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                    📋 카톡 복사
                </button>
            </div>
        </div>
        ${cardsHtml}
        ${fullTableHtml}
    `;
}

// =========================================================================
// 3. 당구대 태블릿 배정된 대회 매치(🏆 대진표 연동) 조회 및 배너 렌더링
// =========================================================================

function clearAssignedTournamentMatchState(clubName, tableNo) {
    cachedAssignedTournamentMatch = null;
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 0;
    if (cleanClub && cleanTable > 0) {
        renderAssignedTournamentBanner(cleanClub, cleanTable, null, null);
    } else {
        document.querySelectorAll('[id^="assignedTournamentBanner_"]').forEach(el => {
            el.style.display = 'none';
            el.innerHTML = '';
        });
    }
}

function startAssignedTournamentPolling(clubName, tableNo) {
    const cleanClub = normalizeClubKey(clubName || (typeof assignedClubName !== 'undefined' ? assignedClubName : ''));
    const cleanTable = parseInt(tableNo || (typeof assignedTableNo !== 'undefined' ? assignedTableNo : 0), 10) || 0;

    assignedTournamentPollClub = cleanClub;
    assignedTournamentPollTableNo = cleanTable;
    clearAssignedTournamentMatchState(cleanClub, cleanTable);

    if (userAssignedMatchPollInterval) {
        clearInterval(userAssignedMatchPollInterval);
        userAssignedMatchPollInterval = null;
    }
    if (!cleanClub || cleanTable <= 0) return;

    requestAnimationFrame(() => {
        fetchAssignedTournamentMatchForTable(cleanClub, cleanTable, false);
    });
    setTimeout(() => {
        fetchAssignedTournamentMatchForTable(cleanClub, cleanTable, false);
    }, 300);

    userAssignedMatchPollInterval = setInterval(() => {
        if (currentUserRole !== 'user') {
            clearInterval(userAssignedMatchPollInterval);
            userAssignedMatchPollInterval = null;
            return;
        }
        const activeC = normalizeClubKey(assignedClubName || assignedTournamentPollClub);
        const activeT = parseInt(assignedTableNo || assignedTournamentPollTableNo, 10) || 0;
        if (!activeC || activeT <= 0) return;

        const scoreModal = document.getElementById('scoreModal');
        if (scoreModal && scoreModal.style.display === 'flex') return;

        fetchAssignedTournamentMatchForTable(activeC, activeT, false);
    }, 4000);
}

function fetchAssignedTournamentMatchForTable(clubName, tableNo, isManualClick = false) {
    const cleanClub = normalizeClubKey(clubName || (typeof assignedClubName !== 'undefined' ? assignedClubName : ''));
    const cleanTable = parseInt(tableNo || (typeof assignedTableNo !== 'undefined' ? assignedTableNo : 0), 10) || 0;
    if (!cleanClub || cleanTable <= 0) {
        clearAssignedTournamentMatchState(cleanClub, cleanTable);
        return Promise.resolve(null);
    }

    const clubId = 'club-' + cleanClub.replace(/\s/g, '');
    const refreshBtn = document.getElementById(`btnRefreshAssignedBanner_${clubId}_${cleanTable}`);
    if (isManualClick && refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.innerText = '⏳ 갱신중...';
    }

    const ts = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const qs = new URLSearchParams({
        club_name: cleanClub,
        table_no: String(cleanTable),
        _ts: ts
    });

    const noStoreOpts = {
        method: 'GET',
        cache: 'no-store',
        headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
        }
    };

    return Promise.all([
        fetch(`/api/tournament/assigned_match?${qs.toString()}`, noStoreOpts).then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
        }),
        fetch(`/api/clubs/live/${encodeURIComponent(cleanClub)}?_ts=${ts}`, noStoreOpts)
            .then(r => (r.ok ? r.json() : []))
            .catch(() => [])
    ])
        .then(async ([data, liveTables]) => {
            const stuckLiveRow = Array.isArray(liveTables)
                ? liveTables.find(t => Number(t.table_no) === cleanTable && t.status === 'playing')
                : null;

            if (data && data.status === 'ok' && data.assigned === true && data.match && data.match.p1 && data.match.p2) {
                cachedAssignedTournamentMatch = data.match;
                renderAssignedTournamentBanner(cleanClub, cleanTable, data.match, stuckLiveRow);

                if (isManualClick) {
                    if (stuckLiveRow) {
                        const prevDesc = `${stuckLiveRow.p1_name || '선수1'} vs ${stuckLiveRow.p2_name || '선수2'} (${stuckLiveRow.inning || 1}이닝)`;
                        if (confirm(`🔄 배정 정보를 새로고침했습니다.\n• 매치: ${data.match.round_label} (${data.match.p1} VS ${data.match.p2})\n\n⚠️ 현재 ${cleanTable}번 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다.\n지금 이전 진행 상태를 해제하시겠습니까?`)) {
                            await fetch('/api/clubs/live/close', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ club_name: cleanClub, table_no: cleanTable })
                            }).catch(() => {});
                            renderAssignedTournamentBanner(cleanClub, cleanTable, data.match, null);
                            alert(`✅ ${cleanTable}번 테이블의 이전 진행 상태가 해제되었습니다. 이제 [배정된 대회 경기 불러오기]를 누르세요.`);
                        }
                    } else {
                        alert(`🔄 배정 정보를 최신 상태로 새로고침했습니다.\n\n• 라운드: ${data.match.round_label} (매치 #${data.match.match_no})\n• 대진: ${data.match.p1} VS ${data.match.p2}`);
                    }
                }
                return data.match;
            } else {
                clearAssignedTournamentMatchState(cleanClub, cleanTable);
                if (isManualClick) {
                    if (stuckLiveRow) {
                        const prevDesc = `${stuckLiveRow.p1_name || '선수1'} vs ${stuckLiveRow.p2_name || '선수2'} (${stuckLiveRow.inning || 1}이닝)`;
                        if (confirm(`현재 [${cleanClub}] ${cleanTable}번 테이블에 배정된 대회 경기는 없습니다.\n\n⚠️ 단, 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다. 지금 해제하시겠습니까?`)) {
                            await fetch('/api/clubs/live/close', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ club_name: cleanClub, table_no: cleanTable })
                            }).catch(() => {});
                            alert(`✅ ${cleanTable}번 테이블의 이전 진행 상태가 해제되었습니다.`);
                        }
                    } else {
                        alert(`현재 [${cleanClub}] ${cleanTable}번 테이블에 새로 배정된 대기 경기가 없습니다.`);
                    }
                }
                return null;
            }
        })
        .catch(err => {
            console.warn('배정된 대회 매치 조회 오류:', err);
            clearAssignedTournamentMatchState(cleanClub, cleanTable);
            if (isManualClick) {
                alert('대회 배정 정보를 불러오는 중 네트워크 오류가 발생했습니다. 다시 시도해주세요.');
            }
            return null;
        })
        .finally(() => {
            const latestBtn = document.getElementById(`btnRefreshAssignedBanner_${clubId}_${cleanTable}`);
            if (latestBtn) {
                latestBtn.disabled = false;
                latestBtn.innerText = '🔄 새로고침';
            }
        });
}

function renderAssignedTournamentBanner(clubName, tableNo, matchInfo, stuckLiveRow = null) {
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 0;
    const clubId = 'club-' + cleanClub.replace(/\s/g, '');
    const bannerEl = document.getElementById(`assignedTournamentBanner_${clubId}_${cleanTable}`)
        || document.querySelector(`[id^="assignedTournamentBanner_"]`);
    if (!bannerEl) return;

    if (!matchInfo || !matchInfo.p1 || !matchInfo.p2) {
        bannerEl.style.display = 'none';
        bannerEl.innerHTML = '';
        return;
    }

    const safeClubJs = escapeJsStr(cleanClub);
    const p1Esc = String(matchInfo.p1 || '').replace(/</g, '&lt;');
    const p2Esc = String(matchInfo.p2 || '').replace(/</g, '&lt;');

    const stuckWarnHtml = stuckLiveRow
        ? `<div style="margin-top: 8px; padding: 6px 10px; border-radius: 6px; background: rgba(239, 68, 68, 0.18); border: 1px solid #ef4444; color: #fca5a5; font-size: 0.84em; font-weight: bold;">
               ⚠️ 이전 경기 기록(${String(stuckLiveRow.p1_name || '').replace(/</g, '&lt;')} vs ${String(stuckLiveRow.p2_name || '').replace(/</g, '&lt;')})이 종료되지 않고 남아 있습니다. 우측 [🔄 새로고침] 또는 [불러오기]를 눌러 해제 후 시작하세요.
           </div>`
        : '';

    bannerEl.style.display = 'block';
    bannerEl.innerHTML = `
        <div style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.2), rgba(0, 230, 118, 0.14)); border: 2px solid #f59e0b; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.22);">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <span style="background: #f59e0b; color: #000; font-size: 0.78em; font-weight: 900; padding: 2px 8px; border-radius: 999px;">🏆 대회 대진표 배정됨</span>
                    <strong style="color: #ffeb3b; font-size: 0.98em;">${matchInfo.round_label} · 매치 #${matchInfo.match_no}</strong>
                </div>
                <button type="button" id="btnRefreshAssignedBanner_${clubId}_${cleanTable}" onclick="fetchAssignedTournamentMatchForTable('${safeClubJs}', ${cleanTable}, true)" style="background: #21262d; color: #cbd5e1; border: 1px solid #444; padding: 4px 10px; border-radius: 5px; font-size: 0.82em; font-weight: bold; cursor: pointer;">🔄 새로고침</button>
            </div>
            <div style="background: #101419; border: 1px solid #30363d; border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div style="font-size: 1.05em; font-weight: 900; color: #fff;">
                    <span style="color: #00e676;">⚪ ${p1Esc}</span>
                    <span style="color: #f59e0b; margin: 0 8px;">VS</span>
                    <span style="color: #ffeb3b;">🟡 ${p2Esc}</span>
                </div>
                <button type="button" onclick="launchAssignedTournamentMatch('${safeClubJs}', ${cleanTable})"
                        style="background: #f59e0b; color: #000; font-weight: 900; padding: 9px 16px; border-radius: 8px; font-size: 0.98em; cursor: pointer; box-shadow: 0 2px 10px rgba(245, 158, 11, 0.4);">
                    🏆 배정된 대회 경기 불러오기 ➔
                </button>
            </div>
            ${stuckWarnHtml}
        </div>
    `;
}

function launchAssignedTournamentMatch(clubName, tableNo) {
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 0;

    fetchAssignedTournamentMatchForTable(cleanClub, cleanTable, false).then(latestMatch => {
        if (!latestMatch) {
            alert('현재 대회 대진표가 초기화되었거나 이 테이블에 배정된 대기 경기가 없습니다.');
            return;
        }
        if (typeof startAssignedTournamentMatch === 'function') {
            startAssignedTournamentMatch(cleanClub, cleanTable, latestMatch);
        }
    });
}

// =========================================================================
// 4. 당구대 선수 선택 드롭다운 & 사용자·관제자 공용 게임 개설 카드 UI
// =========================================================================

function buildGuestHandicapOptionsHtml(selectedVal = 100) {
    const parsed = parseInt(selectedVal, 10);
    const hasPreset = GUEST_HANDICAP_PRESETS.includes(parsed);
    const customOptHtml = hasPreset
        ? '<option value="" disabled hidden>직접입력</option>'
        : '<option value="" selected disabled hidden>직접입력</option>';

    const presetOptsHtml = GUEST_HANDICAP_PRESETS.map(hc =>
        `<option value="${hc}" ${hc === parsed ? 'selected' : ''}>${hc}점</option>`
    ).join('');

    return `${customOptHtml}${presetOptsHtml}`;
}

function onGuestHandicapSelectChange(clubId, tableNo, idx, selectedVal) {
    const numInput = document.getElementById(`guest_hc${idx}_${clubId}_${tableNo}`);
    if (!numInput || !selectedVal) return;
    numInput.value = selectedVal;
}