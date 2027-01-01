// static/js/scoreboard/engine/start-game.js
// [분할] 원본: static/js/scoreboard_engine_core.js (L841–L1222) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: assigned tournament + manual game start

// 당구대 태블릿 대기 화면의 '🏆 배정된 대회 경기 불러오기' 버튼 클릭 시 즉시 대회 점수판 개설
function startAssignedTournamentMatch(clubName, tableNo, matchInfo) {
    if (!matchInfo || matchInfo.rIdx === undefined || matchInfo.mIdx === undefined) {
        return alert('배정된 대회 매치 정보가 올바르지 않습니다.');
    }

    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const ruleSel = document.getElementById(`userGameRuleSelect_${clubId}_${tableNo}`);
    const timerSel = document.getElementById(`userTimerSelect_${clubId}_${tableNo}`);

    const rule = (ruleSel && ruleSel.value) ? ruleSel.value : (assignedGameRule || '2p_4ball_1cushion');
    const customRuleCfg = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(rule) : null;

    if (typeof shotClockLimit !== 'undefined') {
        if (customRuleCfg && customRuleCfg.shot_clock_enabled === false) {
            shotClockLimit = 0;
        } else if (timerSel) {
            shotClockLimit = parseInt(timerSel.value, 10) || 0;
        } else if (customRuleCfg) {
            shotClockLimit = customRuleCfg.shot_clock_enabled ? (parseInt(customRuleCfg.shot_clock_sec, 10) || 25) : 0;
        } else {
            shotClockLimit = 25;
        }
        if (typeof currentShotClock !== 'undefined') {
            currentShotClock = shotClockLimit;
        }
    }

    const selectedPlayers = [matchInfo.p1, matchInfo.p2];

    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    enterFullscreen();

    const applyTournamentMetadata = () => {
        currentRIdx = Number(matchInfo.rIdx);
        currentMIdx = Number(matchInfo.mIdx);
        sbState.isTournamentTableMatch = true;
        sbState.tournamentRoundLabel = matchInfo.round_label || '대회 경기';
        sbState.tournamentClubName = clubName;
        sbState.tournamentBracketP1 = String(matchInfo.p1 || '');
        sbState.tournamentBracketP2 = String(matchInfo.p2 || '');
        if (Array.isArray(sbState.players)) {
            sbState.players.forEach((pl, idx) => {
                pl.bracketSlot = idx;
            });
        }
        saveSession();
    };

    Promise.all([
        fetch(`/api/players?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/clubs/live/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/table_users?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json())
    ]).then(async ([allPlayers, liveTables, allTableUsers]) => {
        if (Array.isArray(allPlayers)) {
            cachedPlayers = allPlayers;
        }
        const clubTables = (allTableUsers || []).filter(u => u.club_name === clubName);
        const activeLive = (liveTables || []).filter(t => t.status === 'playing');
        const existingLive = activeLive.find(t => Number(t.table_no) === Number(tableNo));

        if (existingLive) {
            const prevNames = [existingLive.p1_name, existingLive.p2_name, existingLive.p3_name, existingLive.p4_name, existingLive.p5_name, existingLive.p6_name].filter(n => (n || '').trim());
            const prevDesc = prevNames.length > 2
                ? `${prevNames[0]} 외 ${prevNames.length - 1}명 (${existingLive.inning || 1}이닝)`
                : `${existingLive.p1_name || '선수1'} vs ${existingLive.p2_name || '선수2'} (${existingLive.inning || 1}이닝)`;
            if (!confirm(`⚠️ [${clubName}] ${tableNo}번 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다.\n\n이전 기록을 종료하고 배정된 대회 경기를 바로 시작하시겠습니까?`)) {
                exitFullscreen();
                if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
                return;
            }
            await fetch('/api/clubs/live/close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ club_name: clubName, table_no: Number(tableNo) })
            }).catch(() => {});
        }

        const otherActiveTables = activeLive.filter(t => Number(t.table_no) !== Number(tableNo));
        for (let pStr of selectedPlayers) {
            let pInfo = parseNameHandicap(pStr);
            const busyOnOtherTable = otherActiveTables.some(t =>
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name, t.p5_name, t.p6_name].some(n => (n || '').trim() === pInfo.name)
            );
            if (busyOnOtherTable) {
                exitFullscreen();
                alert(`⚠️ '${pInfo.name}' 선수는 이미 다른 당구대에서 경기 중입니다!`);
                refreshCurrentPlayerList();
                return;
            }
        }

        const matchedTableUser = clubTables.find(u => Number(u.table_no) === Number(tableNo));
        const tableCushionCfg = customRuleCfg
            ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
            : ((matchedTableUser && matchedTableUser.game_rule === rule)
                ? { c3: matchedTableUser.c3_count ?? 1, free: matchedTableUser.free_count ?? 0 }
                : null);

        proceedGameStart(clubName, tableNo, rule, selectedPlayers, 'tournament', tableCushionCfg, customRuleCfg);
        applyTournamentMetadata();
    }).catch(() => {
        proceedGameStart(clubName, tableNo, rule, selectedPlayers, 'tournament', null, customRuleCfg);
        applyTournamentMetadata();
    });
}

function startClubManualGame(clubName, tableNo, ruleOverride, reqCount, timerOverride, matchTypeOverride) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const ruleSel = document.getElementById(`userGameRuleSelect_${clubId}_${tableNo}`) || document.getElementById(`adminGameRuleSelect_${clubId}_${tableNo}`);
    const rule = (ruleSel && ruleSel.value) ? ruleSel.value : (ruleOverride || assignedGameRule || '2p_4ball_1cushion');
    const customRuleCfg = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(rule) : null;

    const fallbackCount = customRuleCfg
        ? (parseInt(customRuleCfg.player_count, 10) || 2)
        : (rule === '6p_4ball_1cushion' ? 6 : (rule === '5p_4ball_1cushion' ? 5
            : (rule === 'team_2v2_special' || rule === '4p_3ball_1cushion' ? 4
            : (rule === '3p_4ball_1cushion' ? 3 : 2))));
    const count = (typeof getRequiredPlayerCount === 'function') ? getRequiredPlayerCount(rule) : (reqCount || fallbackCount);

    if (typeof shotClockLimit !== 'undefined') {
        if (customRuleCfg && customRuleCfg.shot_clock_enabled === false) {
            shotClockLimit = 0;
        } else if (timerOverride !== undefined && timerOverride !== null) {
            shotClockLimit = parseInt(timerOverride, 10) || 0;
        } else {
            const timerSel = document.getElementById(`userTimerSelect_${clubId}_${tableNo}`) || document.getElementById(`timerSelect_${clubId}_${tableNo}`);
            if (timerSel) {
                shotClockLimit = parseInt(timerSel.value, 10) || 0;
            } else if (customRuleCfg) {
                shotClockLimit = customRuleCfg.shot_clock_enabled ? (parseInt(customRuleCfg.shot_clock_sec, 10) || 40) : 0;
            }
        }
        if (typeof currentShotClock !== 'undefined') {
            currentShotClock = shotClockLimit;
        }
    }

    let matchType = matchTypeOverride;
    if (!matchType) {
        const typeSel = document.getElementById(`matchType_${clubId}_${tableNo}`) || document.getElementById(`userMatchTypeSelect_${clubId}_${tableNo}`);
        matchType = typeSel ? typeSel.value : 'official';
    }
    if (!['official', 'friendly', 'tournament'].includes(matchType)) {
        matchType = 'official';
    }

    // 선택된 슬롯과 미선택 슬롯을 분리 수집 (미선택 시 기본 공식랭킹전 유지 + 이전 마지막 대결 선수 또는 선수1·선수2 자동 구성)
    const slotEntries = [];
    let hasExplicitGuest = false;
    let hasUnselectedSlot = false;

    for (let i = 1; i <= count; i++) {
        const guestChk = document.getElementById(`chk_guest${i}_${clubId}_${tableNo}`);
        if (guestChk && guestChk.checked) {
            const gName = (document.getElementById(`guest_name${i}_${clubId}_${tableNo}`)?.value || '').trim();
            const gHc = parseInt(document.getElementById(`guest_hc${i}_${clubId}_${tableNo}`)?.value, 10) || 100;
            if (!gName) return alert(`선수 ${i} (게스트)의 이름을 입력해주세요.`);
            const formattedGuestName = gName.endsWith('(게스트)') ? gName : `${gName}(게스트)`;
            slotEntries.push({
                explicit: true,
                value: { player_id: null, name: formattedGuestName, handicap: gHc, isGuest: true }
            });
            hasExplicitGuest = true;
        } else {
            let sel = document.getElementById(`c_p${i}_${clubId}_${tableNo}`);
            if (sel && sel.value) {
                slotEntries.push({ explicit: true, value: sel.value });
            } else {
                slotEntries.push({ explicit: false, value: null });
                hasUnselectedSlot = true;
            }
        }
    }

    const explicitNames = slotEntries
        .filter(s => s.explicit && s.value !== null)
        .map(s => (typeof s.value === 'object' ? s.value.name : parseNameHandicap(s.value).name));
    if (new Set(explicitNames).size !== explicitNames.length) {
        return alert('서로 다른 선수들을 선택해주세요.');
    }

    // 모바일/태블릿/덱스 브라우저 정책 대응: 비동기 fetch 이전에 터치 제스처 동기 타이밍에 즉시 전체화면+가로고정+절전해제 진입
    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    enterFullscreen();

    const historyFetchPromise = hasUnselectedSlot
        ? fetch(`/api/clubs/history/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' })
            .then(r => r.json())
            .catch(() => (cachedClubMatchesMap[clubName] || []))
        : Promise.resolve([]);

    Promise.all([
        fetch(`/api/players?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/clubs/live/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/table_users?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        historyFetchPromise
    ]).then(async ([allPlayers, liveTables, allTableUsers, clubHistoryRows]) => {
        if (Array.isArray(allPlayers)) {
            cachedPlayers = allPlayers;
        }
        const clubTables = allTableUsers.filter(u => u.club_name === clubName);
        const activeLive = liveTables.filter(t => t.status === 'playing');
        const existingLive = activeLive.find(t => Number(t.table_no) === Number(tableNo));

        if (existingLive) {
            const prevNames = [existingLive.p1_name, existingLive.p2_name, existingLive.p3_name, existingLive.p4_name, existingLive.p5_name, existingLive.p6_name].filter(n => (n || '').trim());
            const prevDesc = prevNames.length > 2
                ? `${prevNames[0]} 외 ${prevNames.length - 1}명 (${existingLive.inning || 1}이닝)`
                : `${existingLive.p1_name || '선수1'} vs ${existingLive.p2_name || '선수2'} (${existingLive.inning || 1}이닝)`;
            if (!confirm(`⚠️ [${clubName}] ${tableNo}번 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다.\n\n이전 기록을 종료하고 새 경기를 바로 시작하시겠습니까?`)) {
                exitFullscreen();
                if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
                return;
            }
            await fetch('/api/clubs/live/close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ club_name: clubName, table_no: Number(tableNo) })
            }).catch(() => {});
        }

        const otherActiveTables = activeLive.filter(t => Number(t.table_no) !== Number(tableNo));
        if (clubTables.length > 0 && otherActiveTables.length >= clubTables.length) {
            exitFullscreen();
            alert(`⚠️ [${clubName}]의 모든 등록된 당구대(${clubTables.length}대)가 이미 게임 진행 중입니다!`);
            if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
            return;
        }

        // 명시적으로 선택한 선수의 타 테이블 중복 출전 검증
        for (let slot of slotEntries) {
            if (!slot.explicit || !slot.value) continue;
            let pInfo = parseNameHandicap(slot.value);
            if (pInfo.isGuest) continue;
            const busyOnOtherTable = otherActiveTables.some(t =>
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name, t.p5_name, t.p6_name].some(n => (n || '').trim() === pInfo.name)
            );
            if (busyOnOtherTable) {
                exitFullscreen();
                alert(`⚠️ '${pInfo.name}' 선수는 이미 다른 당구대에서 경기 중입니다!`);
                refreshCurrentPlayerList();
                return;
            }
        }

        // 미선택 슬롯이 있는 경우: 이전 마지막 대결 선수 -> 없으면 최초 경기로 간주하여 선수1, 선수2... 자동 채움 (공식랭킹전 기본 유지)
        if (hasUnselectedSlot) {
            let lastCandidates = loadLastPlayedPlayersFromStorage(clubName, tableNo);

            if (lastCandidates.length === 0 && Array.isArray(clubHistoryRows) && clubHistoryRows.length > 0) {
                const latestMatch = clubHistoryRows[0];
                const p2Str = String(latestMatch.p2_name || '');
                if ((p2Str.includes('외 ') || p2Str.includes('인 개인전')) && latestMatch.id) {
                    try {
                        const detailRes = await fetch(`/api/clubs/history/match/${latestMatch.id}?t=${Date.now()}`, { cache: 'no-store' });
                        const detailJson = await detailRes.json();
                        if (Array.isArray(detailJson.participants) && detailJson.participants.length > 0) {
                            lastCandidates = detailJson.participants
                                .map(pt => ({
                                    player_id: pt.player_id != null ? Number(pt.player_id) : null,
                                    name: String(pt.name || '').trim(),
                                    handicap: Math.max(1, parseInt(pt.handicap, 10) || 100),
                                    isGuest: String(pt.name || '').includes('(게스트)')
                                }))
                                .filter(pt => pt.name && !/^선수\d+$/.test(pt.name));
                        }
                    } catch (e) {}
                }
                if (lastCandidates.length === 0) {
                    lastCandidates = extractPlayersFromHistoryRow(latestMatch);
                }
            }

            const usedNames = new Set(explicitNames);
            const busyNamesSet = new Set();
            otherActiveTables.forEach(t => {
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name, t.p5_name, t.p6_name].forEach(n => {
                    if (n && String(n).trim()) busyNamesSet.add(String(n).trim());
                });
            });

            const playersListAll = Array.isArray(allPlayers) ? allPlayers : [];
            const resolvedQueue = [];
            for (const cand of lastCandidates) {
                if (!cand || !cand.name || /^선수\d+$/.test(cand.name) || usedNames.has(cand.name)) continue;
                const candIsGuest = Boolean(cand.isGuest || String(cand.name).includes('(게스트)'));
                if (candIsGuest && matchType === 'official') continue;

                const registeredPlayer = (cand.player_id != null ? playersListAll.find(p => p && Number(p.id) === Number(cand.player_id)) : null)
                    || playersListAll.find(
                        p => p && p.club === clubName && (p.name === cand.name || (Array.isArray(p.former_names) && p.former_names.includes(cand.name)))
                    )
                    || playersListAll.find(
                        p => p && (p.name === cand.name || (Array.isArray(p.former_names) && p.former_names.includes(cand.name)))
                    );

                if (registeredPlayer && !candIsGuest) {
                    if (busyNamesSet.has(registeredPlayer.name) || usedNames.has(registeredPlayer.name)) continue;
                    resolvedQueue.push({
                        player_id: Number(registeredPlayer.id),
                        name: registeredPlayer.name,
                        handicap: registeredPlayer.handicap || cand.handicap || 100,
                        isGuest: false
                    });
                    usedNames.add(registeredPlayer.name);
                } else if (matchType === 'friendly') {
                    resolvedQueue.push({
                        player_id: null,
                        name: cand.name,
                        handicap: cand.handicap || 100,
                        isGuest: true
                    });
                    usedNames.add(cand.name);
                }
            }

            for (let idx = 0; idx < slotEntries.length; idx++) {
                if (slotEntries[idx].explicit && slotEntries[idx].value !== null) continue;

                if (resolvedQueue.length > 0) {
                    slotEntries[idx].value = resolvedQueue.shift();
                } else {
                    // 최초 경기(이전 대결 기록 없음): 선수1, 선수2, ... 기본 이름으로 공식랭킹전 시작
                    let defaultNum = idx + 1;
                    let defaultName = `선수${defaultNum}`;
                    while (usedNames.has(defaultName)) {
                        defaultNum++;
                        defaultName = `선수${defaultNum}`;
                    }
                    usedNames.add(defaultName);
                    slotEntries[idx].value = { player_id: null, name: defaultName, handicap: 100, isGuest: false };
                }
            }
        }

        const selectedPlayers = slotEntries.map(s => s.value);
        if (hasExplicitGuest && matchType === 'official') matchType = 'friendly';

        const matchedTableUser = clubTables.find(u => Number(u.table_no) === Number(tableNo));
        const tableCushionCfg = customRuleCfg
            ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
            : ((matchedTableUser && matchedTableUser.game_rule === rule)
                ? { c3: matchedTableUser.c3_count ?? 1, free: matchedTableUser.free_count ?? 0 }
                : null);
        proceedGameStart(clubName, tableNo, rule, selectedPlayers, matchType, tableCushionCfg, customRuleCfg);
    }).catch(() => {
        // 오프라인/통신 지연 시에도 로컬 저장소 또는 선수1·선수2 기본값으로 공식랭킹전 즉시 시작 보장
        let lastCandidates = loadLastPlayedPlayersFromStorage(clubName, tableNo);
        const usedNames = new Set(explicitNames);
        const resolvedQueue = lastCandidates
            .filter(c => {
                if (!c || !c.name || /^선수\d+$/.test(c.name) || usedNames.has(c.name)) return false;
                const candIsGuest = Boolean(c.isGuest || String(c.name).includes('(게스트)'));
                if (candIsGuest && matchType === 'official') return false;
                return true;
            })
            .map(c => {
                usedNames.add(c.name);
                const candIsGuest = Boolean(c.isGuest || String(c.name).includes('(게스트)'));
                return {
                    player_id: candIsGuest ? null : (c.player_id || null),
                    name: c.name,
                    handicap: c.handicap || 100,
                    isGuest: candIsGuest
                };
            });

        for (let idx = 0; idx < slotEntries.length; idx++) {
            if (slotEntries[idx].explicit && slotEntries[idx].value !== null) continue;
            if (resolvedQueue.length > 0) {
                slotEntries[idx].value = resolvedQueue.shift();
            } else {
                let defaultNum = idx + 1;
                let defaultName = `선수${defaultNum}`;
                while (usedNames.has(defaultName)) {
                    defaultNum++;
                    defaultName = `선수${defaultNum}`;
                }
                usedNames.add(defaultName);
                slotEntries[idx].value = { player_id: null, name: defaultName, handicap: 100, isGuest: false };
            }
        }

        const selectedPlayers = slotEntries.map(s => s.value);
        if (hasExplicitGuest && matchType === 'official') matchType = 'friendly';
        proceedGameStart(clubName, tableNo, rule, selectedPlayers, matchType, null, customRuleCfg);
    });
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.startAssignedTournamentMatch = startAssignedTournamentMatch;
