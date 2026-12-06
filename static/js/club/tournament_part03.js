// static/js/club/tournament_part03.js — tournament.js 분할본 (3/3, 원본 L742-L1048)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function syncArchiveTournamentClubOptions (원본 L742-L772)
//   - function switchTournamentStatsView (원본 L774-L812)
//   - function loadTournamentArchiveStats (원본 L814-L880)
//   - function renderTournamentArchiveStats (원본 L882-L1039)
//   - window.onBracketClubFilterChange = ... (원본 L1041-L1041)
//   - window.renderBracketPlayerSelectionList = ... (원본 L1042-L1042)
//   - window.toggleBracketPlayerCheckbox = ... (원본 L1043-L1043)
//   - window.selectAllBracketPlayers = ... (원본 L1044-L1044)
//   - window.clearAllBracketPlayers = ... (원본 L1045-L1045)
//   - window.refreshManualModalOptions = ... (원본 L1046-L1046)
//   - window.switchTournamentStatsView = ... (원본 L1047-L1047)
//   - window.loadTournamentArchiveStats = ... (원본 L1048-L1048)


function syncArchiveTournamentClubOptions() {
    const sel = document.getElementById('archiveTournamentClubFilter');
    if (!sel) return;

    if (_isTournamentClubScopedOperator()) {
        sel.innerHTML = `<option value="${_escTourneyHtml(assignedClubName)}" selected>🏢 ${_escTourneyHtml(assignedClubName)}</option>`;
        sel.value = assignedClubName;
        sel.disabled = true;
        return;
    }

    sel.disabled = false;
    const prevVal = sel.value || 'ALL';
    const clubNames = new Set(['ALL']);
    (cachedClubs || []).forEach(c => {
        if (c && c.name) clubNames.add(c.name);
    });
    clubNames.add('전체 통합 대회');

    let optsHtml = '<option value="ALL">전체 동호회 대회 (통합 누적)</option>';
    clubNames.forEach(cName => {
        if (cName === 'ALL') return;
        const label = (cName === '전체 통합 대회') ? '🏆 전체 통합 대회' : `🏢 ${cName}`;
        optsHtml += `<option value="${_escTourneyHtml(cName)}">${_escTourneyHtml(label)}</option>`;
    });

    sel.innerHTML = optsHtml;
    if (Array.from(sel.options).some(o => o.value === prevVal)) {
        sel.value = prevVal;
    }
}

function switchTournamentStatsView(viewMode) {
    currentTournamentStatsView = (viewMode === 'archive') ? 'archive' : 'current';

    const btnCur = document.getElementById('btnTournamentStatsCurrent');
    const btnArc = document.getElementById('btnTournamentStatsArchive');
    const curWrap = document.getElementById('currentTournamentStatsWrap');
    const arcWrap = document.getElementById('archiveTournamentStatsWrap');
    const clubFilter = document.getElementById('archiveTournamentClubFilter');

    if (currentTournamentStatsView === 'archive') {
        if (btnCur) {
            btnCur.style.background = 'transparent';
            btnCur.style.color = '#94a3b8';
        }
        if (btnArc) {
            btnArc.style.background = '#f59e0b';
            btnArc.style.color = '#000';
        }
        if (curWrap) curWrap.style.display = 'none';
        if (arcWrap) arcWrap.style.display = 'block';
        if (clubFilter) {
            clubFilter.style.display = 'inline-block';
            syncArchiveTournamentClubOptions();
        }
        loadTournamentArchiveStats();
    } else {
        if (btnCur) {
            btnCur.style.background = '#00e676';
            btnCur.style.color = '#000';
        }
        if (btnArc) {
            btnArc.style.background = 'transparent';
            btnArc.style.color = '#94a3b8';
        }
        if (curWrap) curWrap.style.display = 'block';
        if (arcWrap) arcWrap.style.display = 'none';
        if (clubFilter) clubFilter.style.display = 'none';
    }
}

function loadTournamentArchiveStats() {
    const tbody = document.getElementById('archiveStatsTable');
    const listEl = document.getElementById('archiveTournamentMatchesList');
    if (!tbody && !listEl) return;

    syncArchiveTournamentClubOptions();
    const clubFilter = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (document.getElementById('archiveTournamentClubFilter')?.value || 'ALL');

    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="12" style="color:#888; padding:20px;">역대 대진표 대회 기록을 집계하는 중...</td></tr>';
    }

    const clubsPromise = (Array.isArray(cachedClubs) && cachedClubs.length > 0)
        ? Promise.resolve(cachedClubs)
        : fetch(`/api/clubs?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).catch(() => []);

    clubsPromise.then(clubs => {
        const targetClubs = [];
        if (_isTournamentClubScopedOperator()) {
            targetClubs.push(assignedClubName);
        } else if (clubFilter === 'ALL') {
            (clubs || []).forEach(c => {
                if (c && c.name && !targetClubs.includes(c.name)) {
                    targetClubs.push(c.name);
                }
            });
            if (!targetClubs.includes('전체 통합 대회')) {
                targetClubs.push('전체 통합 대회');
            }
        } else {
            targetClubs.push(clubFilter);
        }

        return Promise.all(
            targetClubs.map(cName =>
                fetch(`/api/clubs/history/${encodeURIComponent(cName)}?t=${Date.now()}`, { cache: 'no-store' })
                    .then(r => r.json())
                    .catch(() => [])
            )
        );
    }).then(resultsArrays => {
        const dedupMap = new Map();
        (resultsArrays || []).forEach(arr => {
            (arr || []).forEach(m => {
                if (m && m.match_type === 'tournament' && !dedupMap.has(m.id)) {
                    dedupMap.set(m.id, m);
                }
            });
        });

        const tournamentMatches = Array.from(dedupMap.values()).sort((a, b) => {
            const dA = String(a.played_at || '');
            const dB = String(b.played_at || '');
            if (dA !== dB) return dB.localeCompare(dA);
            return (Number(b.id) || 0) - (Number(a.id) || 0);
        });

        renderTournamentArchiveStats(tournamentMatches);
    }).catch(err => {
        console.error('역대 대회 누적 통계 로드 실패:', err);
        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="12" style="color:#ff5252; padding:20px;">역대 대회 기록 조회 중 오류가 발생했습니다.</td></tr>';
        }
    });
}

function renderTournamentArchiveStats(tournamentMatches) {
    const tbody = document.getElementById('archiveStatsTable');
    const listEl = document.getElementById('archiveTournamentMatchesList');

    const stats = {};

    (tournamentMatches || []).forEach(m => {
        const inn = Math.max(1, Number(m.innings) || 1);
        const winner = (m.winner || '').trim();
        const winnerId = m.winner_id != null ? Number(m.winner_id) : null;
        const tRound = (m.tournament_round || '').trim();
        const isFinalRound = tRound.includes('결승') && !tRound.includes('준결승');

        const p1Name = (m.p1_name || '').trim();
        const p2Name = (m.p2_name || '').trim();
        const isMultiChild = p2Name.includes('인 개인전');
        const isMultiParent = p2Name.includes('외 ') && p2Name.includes('명');

        const entries = [];
        if (p1Name) {
            const p1Pid = m.p1_id != null ? Number(m.p1_id) : null;
            entries.push({
                playerId: p1Pid,
                recordedName: p1Name,
                currentName: (m.p1_current_name || '').trim(),
                score: Number(m.score1) || 0,
                hr: Number(m.p1_highrun) || 0,
                isWinner: (winnerId !== null && p1Pid !== null) ? (winnerId === p1Pid) : (winner === p1Name)
            });
        }
        if (p2Name && !isMultiChild && !isMultiParent && p2Name !== 'BYE') {
            const p2Pid = m.p2_id != null ? Number(m.p2_id) : null;
            entries.push({
                playerId: p2Pid,
                recordedName: p2Name,
                currentName: (m.p2_current_name || '').trim(),
                score: Number(m.score2) || 0,
                hr: Number(m.p2_highrun) || 0,
                isWinner: (winnerId !== null && p2Pid !== null) ? (winnerId === p2Pid) : (winner === p2Name)
            });
        }

        entries.forEach(ent => {
            const found = _findCachedPlayerByIdOrName(ent.playerId, ent.currentName || ent.recordedName, m.club_name);
            const resolvedPid = ent.playerId !== null ? ent.playerId : (found && found.id != null ? Number(found.id) : null);
            const displayName = ent.currentName || (found ? found.name : ent.recordedName);
            const statKey = resolvedPid !== null ? `id:${resolvedPid}` : `name:${displayName}`;

            if (!stats[statKey]) {
                const formerInit = (found && Array.isArray(found.former_names)) ? [...found.former_names] : [];
                stats[statKey] = {
                    playerId: resolvedPid,
                    name: displayName,
                    formerNames: formerInit,
                    club: found ? (found.club || '소속없음') : (m.club_name || '소속없음'),
                    matches: 0,
                    wins: 0,
                    losses: 0,
                    championships: 0,
                    maxHr: 0,
                    totalScore: 0,
                    totalInnings: 0
                };
            }

            const st = stats[statKey];
            if (ent.recordedName && ent.recordedName !== st.name && !st.formerNames.includes(ent.recordedName)) {
                st.formerNames.push(ent.recordedName);
            }
            st.matches++;
            if (ent.isWinner) {
                st.wins++;
                if (isFinalRound) {
                    st.championships++;
                }
            } else if (winner && winner !== '무승부') {
                st.losses++;
            }
            st.maxHr = Math.max(st.maxHr, ent.hr);
            st.totalScore += ent.score;
            st.totalInnings += inn;
        });
    });

    const statList = Object.values(stats).sort((a, b) => {
        if (b.championships !== a.championships) return b.championships - a.championships;
        if (b.wins !== a.wins) return b.wins - a.wins;
        const avgA = a.totalInnings > 0 ? (a.totalScore / a.totalInnings) : 0;
        const avgB = b.totalInnings > 0 ? (b.totalScore / b.totalInnings) : 0;
        return avgB - avgA;
    });

    if (tbody) {
        if (!statList.length) {
            tbody.innerHTML = '<tr><td colspan="12" style="color:#888; padding:24px;">아직 영구 저장된 역대 대진표 대회 기록이 없습니다.</td></tr>';
        } else {
            tbody.innerHTML = statList.map((s, idx) => {
                const winRate = s.matches > 0 ? ((s.wins / s.matches) * 100).toFixed(1) : '0.0';
                const avg = s.totalInnings > 0 ? (s.totalScore / s.totalInnings).toFixed(3) : '0.000';
                const champBadge = s.championships > 0
                    ? `<span style="color:#ffd700; font-weight:bold;">👑 ${s.championships}회</span>`
                    : `<span style="color:#64748b;">-</span>`;
                const formerTag = (Array.isArray(s.formerNames) && s.formerNames.length > 0)
                    ? `<span style="color:#a5b4fc; font-size:0.78em; font-weight:normal; margin-left:4px;">(구: ${_escTourneyHtml(s.formerNames.join(', '))})</span>`
                    : '';
                const pidArg = s.playerId !== null && s.playerId !== undefined ? s.playerId : 'null';

                return `
                    <tr onclick="if(typeof openPlayerAnalytics==='function') openPlayerAnalytics('${_escTourneyJs(s.name)}', '${_escTourneyJs(s.club)}', undefined, undefined, ${pidArg})" style="cursor:pointer;">
                        <td style="font-weight:bold; color:${idx < 3 ? '#ffeb3b' : '#94a3b8'};">${idx + 1}</td>
                        <td style="font-weight:bold; color:#fff;">${_escTourneyHtml(s.name)}${formerTag}</td>
                        <td style="color:#aaa;">${_escTourneyHtml(s.club)}</td>
                        <td>${s.matches}</td>
                        <td style="color:#00e676; font-weight:bold;">${s.wins}</td>
                        <td style="color:#ff5252;">${s.losses}</td>
                        <td>${champBadge}</td>
                        <td style="font-weight:bold; color:var(--accent);">${winRate}%</td>
                        <td style="color:#ff9800; font-weight:bold;">${s.maxHr}</td>
                        <td>${s.totalScore}</td>
                        <td>${s.totalInnings}</td>
                        <td style="font-weight:bold; color:#38bdf8;">${avg}</td>
                    </tr>
                `;
            }).join('');
        }
    }

    if (listEl) {
        if (!tournamentMatches || tournamentMatches.length === 0) {
            listEl.innerHTML = '<p style="color:#64748b; text-align:center; padding:14px; margin:0;">저장된 역대 대회 경기 기록이 없습니다.</p>';
        } else {
            listEl.innerHTML = tournamentMatches.slice(0, 20).map(m => {
                const roundTag = m.tournament_round
                    ? `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; padding:1px 6px; border-radius:4px; font-size:0.78em; font-weight:bold;">${_escTourneyHtml(m.tournament_round)}</span>`
                    : `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; padding:1px 6px; border-radius:4px; font-size:0.78em; font-weight:bold;">대회전</span>`;
                const safeClub = _escTourneyJs(m.club_name || '전체 통합 대회');

                return `
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 4px; border-bottom:1px solid #222933;">
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span style="color:#888; font-size:0.84em;">${_escTourneyHtml(m.played_at || '')}</span>
                            <span style="color:#38bdf8; font-size:0.84em;">[${_escTourneyHtml(m.club_name || '')}]</span>
                            ${roundTag}
                            <strong style="color:#fff;">${_escTourneyHtml(m.p1_name)}${_buildTourneyRenamedBadge(m.p1_name, m.p1_current_name)} (${m.score1})</strong>
                            <span style="color:#888;">vs</span>
                            <strong style="color:#fff;">${_escTourneyHtml(m.p2_name)}${_buildTourneyRenamedBadge(m.p2_name, m.p2_current_name)} (${m.score2})</strong>
                            <span style="color:#94a3b8; font-size:0.84em;">· ${m.innings}이닝</span>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <span style="color:#00e676; font-weight:bold;">👑 ${_escTourneyHtml(m.winner || '무승부')}${_buildTourneyRenamedBadge(m.winner, m.winner_current_name)}</span>
                            <button type="button" onclick="if(typeof openHistoryScorecard==='function') openHistoryScorecard(${m.id}, '${safeClub}')" style="background:#1e293b; color:#38bdf8; border:1px solid #334155; padding:2px 7px; border-radius:4px; font-size:0.78em; cursor:pointer;">📷 카드</button>
                        </div>
                    </div>
                `;
            }).join('');
        }
    }
}

window.onBracketClubFilterChange = onBracketClubFilterChange;
window.renderBracketPlayerSelectionList = renderBracketPlayerSelectionList;
window.toggleBracketPlayerCheckbox = toggleBracketPlayerCheckbox;
window.selectAllBracketPlayers = selectAllBracketPlayers;
window.clearAllBracketPlayers = clearAllBracketPlayers;
window.refreshManualModalOptions = refreshManualModalOptions;
window.switchTournamentStatsView = switchTournamentStatsView;
window.loadTournamentArchiveStats = loadTournamentArchiveStats;