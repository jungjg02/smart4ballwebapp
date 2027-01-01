// static/js/scoreboard/engine/session.js
// [분할] 원본: static/js/scoreboard_engine_core.js (L491–L840) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: player-id/session/last-played

// 선수 영구 고유번호(players.id) 안전 조회 헬퍼 (게스트·기본명·팀명 제외, 시작 전 닉네임 교체 시 구 ID 잔존 방어)
function resolveScoreboardPlayerId(playerName, clubName = '', isGuest = false, explicitId = null) {
    const cleanName = String(playerName || '').trim();
    if (
        !cleanName ||
        isGuest ||
        cleanName.includes('(게스트)') ||
        cleanName === 'BYE' ||
        cleanName === '무승부' ||
        cleanName.startsWith('A팀(') ||
        cleanName.startsWith('B팀(') ||
        /^선수\d+$/.test(cleanName) ||
        /(외\s*\d+명|\d+인\s*개인전)/.test(cleanName)
    ) {
        return null;
    }

    const list = (typeof cachedPlayers !== 'undefined' && Array.isArray(cachedPlayers)) ? cachedPlayers : [];
    if (list.length === 0) {
        const parsedExplicit = parseInt(explicitId, 10);
        return (!isNaN(parsedExplicit) && parsedExplicit > 0) ? parsedExplicit : null;
    }

    const cleanClub = String(clubName || '').trim();
    const validClub = (cleanClub && cleanClub !== 'ALL' && cleanClub !== '전체 통합 대회') ? cleanClub : '';

    // 1. explicitId가 전달된 경우, cachedPlayers 상 현재 이름(또는 과거 이름)이 일치할 때만 신뢰
    if (explicitId !== null && explicitId !== undefined && explicitId !== '') {
        const numId = parseInt(explicitId, 10);
        if (!isNaN(numId) && numId > 0) {
            const byId = list.find(p => p && p.id != null && Number(p.id) === numId);
            if (byId) {
                const nameMatches = (String(byId.name || '').trim() === cleanName) ||
                    (Array.isArray(byId.former_names) && byId.former_names.some(fn => String(fn || '').trim() === cleanName));
                if (nameMatches) {
                    return numId;
                }
            }
        }
    }

    // 2. 소속 동호회 + 현재 이름 정확 일치 우선
    if (validClub) {
        const sameClub = list.find(p => p && p.id != null && String(p.club || '').trim() === validClub && String(p.name || '').trim() === cleanName);
        if (sameClub) return Number(sameClub.id);
    }

    // 3. 전체 등록 선수 중 유일 이름 일치
    const allSameName = list.filter(p => p && p.id != null && String(p.name || '').trim() === cleanName);
    if (allSameName.length === 1) {
        return Number(allSameName[0].id);
    }

    // 4. 소속 동호회 + 과거 이름 이력 일치
    if (validClub) {
        const sameClubFormer = list.find(p =>
            p && p.id != null && String(p.club || '').trim() === validClub &&
            Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').trim() === cleanName)
        );
        if (sameClubFormer) return Number(sameClubFormer.id);
    }

    // 5. 전체 등록 선수 중 유일 과거 이름 일치
    const allFormer = list.filter(p =>
        p && p.id != null &&
        Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').trim() === cleanName)
    );
    if (allFormer.length === 1) {
        return Number(allFormer[0].id);
    }

    return null;
}

function parseNameHandicap(str) {
    if (typeof str === 'object' && str !== null) {
        const rawPid = str.player_id !== undefined ? str.player_id : str.id;
        const parsedPid = (rawPid !== null && rawPid !== undefined && rawPid !== '') ? parseInt(rawPid, 10) : null;
        return {
            player_id: (!isNaN(parsedPid) && parsedPid > 0) ? parsedPid : null,
            name: str.name || '게스트',
            handicap: parseInt(str.handicap, 10) || 100,
            isGuest: !!str.isGuest
        };
    }
    let match = String(str).match(/^(.*?)\((\d+)\)$/);
    return match
        ? { player_id: null, name: match[1], handicap: parseInt(match[2], 10), isGuest: false }
        : { player_id: null, name: str, handicap: 100, isGuest: false };
}

function getDefaultInningLimitByHandicaps(playersList, ruleOverride = null) {
    // 모든 경기의 기본 이닝 제한을 '무제한(0)'으로 설정 (필요 시 설정 메뉴에서 수동 변경 가능)
    return 0;
}

function changeSbInningLimit(val) {
    let newLimit = parseInt(val, 10);
    if (isNaN(newLimit) || newLimit < 0) newLimit = 0;

    sbState.inningLimit = newLimit;
    let label = newLimit > 0 ? `${newLimit}이닝 제한` : '무제한';
    recordAction(`이닝 제한 변경: ${label}`);
    speak(`이닝 제한이 ${label}으로 변경되었습니다.`);
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();

    if (newLimit > 0 && sbState.inning > newLimit) {
        if (confirm(`⚠️ 현재 진행 이닝(${sbState.inning}이닝)이 설정한 제한 이닝(${newLimit}이닝)을 초과했습니다.\n즉시 경기를 종료하고 백분율로 승자를 판정하시겠습니까?`)) {
            assignRemainingRanksByPercentage();
            if (typeof saveAndFinish === 'function') saveAndFinish(false, true);
        }
    }
}

// 비상복구 서버 스냅샷: 액션마다 전체 상태를 서버에도 저장한다.
// 전송 중 새 액션이 오면 최신본만 이어서 보내고, 실패하면 다음 액션/복귀 때 재전송된다.
let __snapshotRev = 0;
let __snapshotInFlight = false;
let __snapshotPending = null;
let __snapshotClearedSessionId = '';

function __snapshotClubTable() {
    const club = (typeof activeClubContext !== 'undefined' && activeClubContext)
        || (typeof assignedClubName !== 'undefined' && assignedClubName) || '';
    const table = (typeof activeTableNoContext !== 'undefined' && activeTableNoContext)
        || (typeof assignedTableNo !== 'undefined' && assignedTableNo) || null;
    return { club, table };
}

function __flushServerSnapshot() {
    if (__snapshotInFlight || !__snapshotPending) return;
    const job = __snapshotPending;
    __snapshotPending = null;
    __snapshotInFlight = true;
    const __snapBody = JSON.stringify(job);
    fetch('/api/recovery/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: __snapBody,
        keepalive: __snapBody.length < 60000
    }).catch(() => {
        // 오프라인 등 실패 시 최신본을 보관해 다음 액션 때 다시 보낸다.
        if (!__snapshotPending) __snapshotPending = job;
    }).finally(() => {
        __snapshotInFlight = false;
        if (__snapshotPending) __flushServerSnapshot();
    });
}

function __clearServerSnapshot(club, table, sessionId) {
    if (!club || !table || __snapshotClearedSessionId === sessionId) return;
    __snapshotClearedSessionId = sessionId;
    fetch('/api/recovery/snapshot/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ club_name: club, table_no: table }),
        keepalive: true
    }).catch(() => {});
}


// 경기 닫기 복귀 경로 (2027-01-02): 진입 전 페이지/탭을 저장해 닫을 때 명시적으로 복귀한다.
// 우선순위: 검증된 ?next -> sessionStorage 저장본 -> 기본 경로(아래 깔린 화면).
// referrer/history.back() 단독 사용 금지, 외부 URL은 검증에서 차단한다.
let __sbReturnContext = null;

function validateSbReturnPath(raw) {
    if (typeof raw !== 'string') return null;
    const p = raw.trim();
    if (!p || p[0] !== '/' || p.startsWith('//') || p.includes('\\') || /[\u0000-\u001f\u007f]/.test(p)) return null;
    try {
        const u = new URL(p, window.location.origin);
        if (u.origin !== window.location.origin) return null;
        return u.pathname + u.search + u.hash;
    } catch (e) { return null; }
}

function __normalizeSbReturnContext(ctx) {
    if (!ctx || typeof ctx !== 'object') return null;
    const path = validateSbReturnPath(ctx.path);
    if (!path) return null;
    const tabId = (typeof ctx.tabId === 'string' && /^[^\s\"'<>]+$/.test(ctx.tabId)) ? ctx.tabId : null;
    const scrollY = Number.isFinite(Number(ctx.scrollY)) ? Math.max(0, Number(ctx.scrollY)) : 0;
    return { path, tabId, scrollY };
}

function setScoreboardReturnContext(ctx) {
    const norm = __normalizeSbReturnContext(ctx);
    if (!norm) return null;
    __sbReturnContext = norm;
    try { sessionStorage.setItem('sb_return_context', JSON.stringify(norm)); } catch (e) {}
    return norm;
}

function getScoreboardReturnContext() {
    if (__sbReturnContext) return __sbReturnContext;
    try {
        const raw = sessionStorage.getItem('sb_return_context');
        if (raw) __sbReturnContext = __normalizeSbReturnContext(JSON.parse(raw));
    } catch (e) {}
    return __sbReturnContext;
}

function captureScoreboardReturnContext() {
    // 검증된 ?next가 있으면 그 경로가 복귀지, 없으면 현재 페이지+활성 탭이 복귀지다.
    let nextPath = null;
    try { nextPath = validateSbReturnPath(new URLSearchParams(window.location.search).get('next')); } catch (e) {}
    if (nextPath) return setScoreboardReturnContext({ path: nextPath, tabId: null, scrollY: 0 });
    const active = document.querySelector('.tab-content.active');
    const tabId = active && active.id && active.id.startsWith('tab-') ? active.id.slice(4) : null;
    return setScoreboardReturnContext({
        path: window.location.pathname + window.location.search + window.location.hash,
        tabId,
        scrollY: window.scrollY || 0
    });
}

function ensureClubPageVisibleAfterClose() {
    // 검정화면 방지 (2027-01-02): 점수판 관련 오버레이를 모두 숨기고,
    // 활성 탭 콘텐츠가 없으면 동호회/설정/첫 탭 순으로 강제 활성화한다.
    ['scoreModal', 'sbCloseConfirmOverlay', 'sbDrawerOverlay', 'pauseModalOverlay',
     'inactivityWarningOverlay', 'autoLogoutModalOverlay', 'sbPlayerSelectOverlay',
     'keyboardHelpOverlay'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    window.__sbPendingFullscreenRestore = false;
    window.__sbSuppressNextClickUntil = 0;
    const active = document.querySelector('.tab-content.active');
    if (active) return true;
    const candidates = [];
    if (typeof activeClubContext !== 'undefined' && activeClubContext) {
        candidates.push('club-' + String(activeClubContext).replace(/\s/g, ''));
    }
    if (typeof assignedClubName !== 'undefined' && assignedClubName) {
        candidates.push('club-' + String(assignedClubName).replace(/\s/g, ''));
    }
    candidates.push('settings', 'bracket');
    for (const tabId of candidates) {
        const el = document.getElementById('tab-' + tabId);
        if (!el) continue;
        try {
            if (typeof switchTab === 'function') switchTab(tabId);
        } catch (e) {}
        if (el.classList.contains('active')) return true;
        // switchTab이 권한 가드로 막힌 경우(당구대 모드) 직접 활성화
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        el.classList.add('active');
        return true;
    }
    const first = document.querySelector('.tab-content');
    if (first) { first.classList.add('active'); return true; }
    return false;
}

function returnFromScoreboardClose() {
    const ctx = getScoreboardReturnContext();
    __sbReturnContext = null;
    try { sessionStorage.removeItem('sb_return_context'); } catch (e) {}
    try {
        if (ctx) {
            const here = window.location.pathname + window.location.search;
            const target = ctx.path.split('#')[0];
            if (target && target !== here) {
                window.location.href = ctx.path; // 명시적 이동 (history.back 아님)
                return true;
            }
            if (ctx.tabId && document.getElementById('tab-' + ctx.tabId) && typeof switchTab === 'function') {
                switchTab(ctx.tabId);
                if (ctx.scrollY) window.scrollTo(0, ctx.scrollY);
            }
        }
    } catch (e) {
        // 복귀 직후 예외가 나도 아래 보장 정리로 화면을 살린다.
    }
    return ensureClubPageVisibleAfterClose();
}

function saveSession() {
    if (window.isSimulationMode) return;
    if (sbState && !sbState.matchSessionId && sbState.isMatchStarted) {
        sbState.matchSessionId = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    __snapshotRev += 1;
    const payload = {
        rIdx: currentRIdx,
        mIdx: currentMIdx,
        activeClubContext: activeClubContext,
        activeTableNoContext: activeTableNoContext,
        sbState: sbState,
        proMatchElapsedSeconds: proMatchElapsedSeconds,
        shotClockLimit: (typeof shotClockLimit !== 'undefined') ? shotClockLimit : 25,
        snapshotRev: __snapshotRev,
        matchSessionId: (sbState && sbState.matchSessionId) || '',
        returnContext: getScoreboardReturnContext()
    };
    localStorage.setItem('active_match_session', JSON.stringify(payload));

    const { club, table } = __snapshotClubTable();
    if (!club || !table || !sbState || !Array.isArray(sbState.players) || sbState.players.length < 2) return;
    if (sbState.matchFinished) {
        __clearServerSnapshot(club, table, payload.matchSessionId || 'finished');
        return;
    }
    __snapshotPending = {
        club_name: club,
        table_no: table,
        match_session_id: payload.matchSessionId,
        rev: __snapshotRev,
        payload: payload
    };
    __flushServerSnapshot();
}

function checkSavedSession() {
    let saved = localStorage.getItem('active_match_session');
    const { club, table } = __snapshotClubTable();
    if (club && table && typeof fetch === 'function') {
        // 새 기기(로컬본 없음)거나 서버본이 더 최신이면 서버 스냅샷으로 복원한다.
        fetch('/api/recovery/snapshot?club_name=' + encodeURIComponent(club)
            + '&table_no=' + encodeURIComponent(table), { cache: 'no-store' })
            .then(r => r.json())
            .then(data => {
                let localParsed = null;
                try { localParsed = saved ? JSON.parse(saved) : null; } catch (e) {}
                const serverPayload = data && data.snapshot ? data.snapshot : null;
                const localRev = (localParsed && localParsed.snapshotRev) || 0;
                const serverRev = (data && data.rev) || (serverPayload && serverPayload.snapshotRev) || 0;
                if (serverPayload && (!localParsed || serverRev > localRev)) {
                    __snapshotRev = Math.max(__snapshotRev, serverRev);
                    localStorage.setItem('active_match_session', JSON.stringify(serverPayload));
                    checkSavedSessionLocal(JSON.stringify(serverPayload));
                } else if (saved) {
                    checkSavedSessionLocal(saved);
                }
            })
            .catch(() => { if (saved) checkSavedSessionLocal(saved); });
        return;
    }
    if (!saved) return;
    checkSavedSessionLocal(saved);
}

function checkSavedSessionLocal(saved) {
    try {
        let parsed = JSON.parse(saved);
        if (parsed && parsed.snapshotRev) {
            __snapshotRev = Math.max(__snapshotRev, parsed.snapshotRev);
        }
        const isTourneySession = Boolean(
            parsed?.sbState?.isTournamentTableMatch || parsed?.sbState?.matchType === 'tournament'
        );

        const restoreSession = () => {
            if (confirm('이전에 진행 중이던 점수판 히스토리가 존재합니다. 복원하시겠습니까?')) {
                clearFinishSaveTimer();
                if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
                // confirm·비동기 복원 뒤에는 제스처가 만료돼 전체화면 요청이
                // 조용히 실패하므로 즉시 진입하지 않는다. 아래에서 모달을 연 뒤
                // pending 플래그를 세우고 첫 pointerdown에서 진입한다.
                if (typeof enableScreenWakeLock === 'function') enableScreenWakeLock();
                currentRIdx = parsed.rIdx;
                currentMIdx = parsed.mIdx;
                if (parsed.returnContext) setScoreboardReturnContext(parsed.returnContext);
                activeClubContext = parsed.activeClubContext;
                activeTableNoContext = parsed.activeTableNoContext;
                sbState = parsed.sbState;
                sbState.matchFinished = false;
                if (!sbState.openingTurn) {
                    const whiteIdx = Array.isArray(sbState.players) ? sbState.players.findIndex(p => p && p.ball === 'white') : -1;
                    sbState.openingTurn = whiteIdx >= 0 ? (whiteIdx + 1) : (sbState.turn || 1);
                }
                if (!sbState.customRuleConfig && sbState.gameRule && typeof getCustomGameRuleById === 'function') {
                    sbState.customRuleConfig = getCustomGameRuleById(sbState.gameRule) || null;
                }
                const restoreClubHint = activeClubContext || sbState.tournamentClubName || '';
                if (Array.isArray(sbState.players)) {
                    sbState.players.forEach(p => {
                        p.player_id = resolveScoreboardPlayerId(p.name, restoreClubHint, !!p.isGuest, p.player_id);
                        if (p.rank === undefined) p.rank = 0;
                        if (p.elapsedSeconds === undefined) p.elapsedSeconds = 0;
                        if (p.timeExtensionsRemaining === undefined) {
                            p.timeExtensionsRemaining = (typeof normalizeShotClockExtensionConfig === 'function') ? normalizeShotClockExtensionConfig(sbState.customRuleConfig).count : 2;
                        }
                        if (p.warnedLast10 === undefined) {
                            // 구 세션 복원: 이미 남은 점수 10 이하이면 경고가 지난 것으로 봐 중복 경고를 막는다.
                            // (팀전은 아래에서 팀 합계로 다시 맞춘다)
                            p.warnedLast10 = ((parseInt(p.target, 10) || 0) - (parseInt(p.score, 10) || 0)) <= 10;
                        }
                        if (sbState.gameRule === '2p_4ball_100') {
                            p.target = 100;
                        } else if (sbState.customRuleConfig) {
                            if (sbState.customRuleConfig.handicap_mode === 'n_ball') {
                                p.target = Math.max(1, parseInt(sbState.customRuleConfig.n_ball_target, 10) || 100);
                            } else if (sbState.customRuleConfig.handicap_mode === 'unlimited') {
                                p.target = 999999;
                            }
                        }
                    });
                }
                if (sbState.gameRule === 'team_2v2_special' && Array.isArray(sbState.players) && sbState.players.length === 4) {
                    [[0, 2], [1, 3]].forEach(([a, b]) => {
                        const teamLeft = (sbState.players[a].target + sbState.players[b].target)
                            - (sbState.players[a].score + sbState.players[b].score);
                        const warned = Boolean(sbState.players[a].warnedLast10 || sbState.players[b].warnedLast10 || teamLeft <= 10);
                        sbState.players[a].warnedLast10 = warned;
                        sbState.players[b].warnedLast10 = warned;
                    });
                }
                proMatchElapsedSeconds = parseInt(parsed.proMatchElapsedSeconds, 10) || 0;
                if (typeof shotClockLimit !== 'undefined') {
                    if (sbState.customRuleConfig && sbState.customRuleConfig.shot_clock_enabled === false) {
                        shotClockLimit = 0;
                    } else {
                        shotClockLimit = (parsed.shotClockLimit !== undefined) ? parsed.shotClockLimit : 25;
                    }
                }
                if (!sbState.inningHistoryStack) sbState.inningHistoryStack = [];
                if (!sbState.bankingQueue) sbState.bankingQueue = [];
                if (sbState.bankingCompleted === undefined) {
                    sbState.bankingCompleted = (sbState.inning > 1 || sbState.players.some(p => p.score !== 0 || (p.history && p.history.length > 0)));
                }
                if (sbState.isMatchStarted === undefined) {
                    sbState.isMatchStarted = Boolean(sbState.bankingCompleted);
                }
                if (!sbState.matchType) sbState.matchType = 'official';
                if (sbState.inningLimit === undefined || sbState.inningLimit === null) {
                    sbState.inningLimit = getDefaultInningLimitByHandicaps(sbState.players, sbState.gameRule);
                }
                // 복원본의 현이닝·하이런도 유효 이닝 기준 재계산 (취소분 상쇄)
                if (Array.isArray(sbState.players)) {
                    sbState.players.forEach(p => {
                        if (typeof recalculateCurrentInningRun === 'function') recalculateCurrentInningRun(p);
                        if (typeof recalculateHighRun === 'function') recalculateHighRun(p);
                    });
                }
                enforceMultiPlayerBallOrder();
                document.getElementById('scoreModal').style.display = 'flex';
                if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                // 첫 pointerdown에서 전체화면 진입 + 그 클릭 1회 억제 (득점 방지)
                if (typeof armPendingFullscreenRestore === 'function') {
                    armPendingFullscreenRestore(true);
                } else {
                    window.__sbPendingFullscreenRestore = true;
                    window.__sbFullscreenIntentionalExit = false;
                }
                if (typeof stopIdleTimer === 'function') stopIdleTimer();
                if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();

                const activeTimeLimitSec = getActiveMatchTimeLimitSec();
                if (sbState.isMatchStarted) {
                    if (activeTimeLimitSec > 0 && proMatchElapsedSeconds >= activeTimeLimitSec) {
                        handleMatchTimeLimitReached();
                    } else {
                        startProMatchClock();
                        if (typeof resetShotClock === 'function') resetShotClock();
                    }
                } else {
                    stopProMatchClock();
                    if (typeof stopShotClock === 'function') stopShotClock();
                }
            } else {
                localStorage.removeItem('active_match_session');
            }
        };

        if (isTourneySession && parsed.activeClubContext && parsed.activeTableNoContext) {
            const qs = new URLSearchParams({
                club_name: parsed.activeClubContext,
                table_no: String(parsed.activeTableNoContext),
                _ts: String(Date.now())
            });
            fetch(`/api/tournament/assigned_match?${qs.toString()}`, { cache: 'no-store' })
                .then(r => r.json())
                .then(res => {
                    if (res && res.assigned === true) {
                        restoreSession();
                    } else {
                        localStorage.removeItem('active_match_session');
                    }
                })
                .catch(() => restoreSession());
        } else {
            restoreSession();
        }
    } catch (e) {
        localStorage.removeItem('active_match_session');
    }
}

function recordAction(desc) {
    if (window.isSimulationMode) return;
    let time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    let p1Scr = sbState.players[0] ? sbState.players[0].score : 0;
    let p2Scr = sbState.players[1] ? sbState.players[1].score : 0;
    sbState.actionHistory.unshift({
        time: time,
        inning: sbState.inning,
        desc: desc,
        p1Score: p1Scr,
        p2Score: p2Scr
    });
    saveSession();
}

// =========================================================================
// 2. 경기 시작 및 점수판 열기/닫기 (사용자 정의 경기방식 · 당구대 배정 대회 매치 포함)
// =========================================================================

function saveLastPlayedPlayersForClub(clubName, tableNo, playersList) {
    if (window.isSimulationMode || !clubName || !Array.isArray(playersList) || playersList.length === 0) return;
    const validPlayers = playersList
        .map(p => ({
            player_id: resolveScoreboardPlayerId(p.name, clubName, Boolean(p.isGuest), p.player_id),
            name: String(p.name || '').trim(),
            handicap: Math.max(1, parseInt(p.handicap, 10) || 100),
            isGuest: Boolean(p.isGuest)
        }))
        .filter(p => p.name && !/^선수\d+$/.test(p.name));

    if (validPlayers.length === 0) return;

    try {
        if (tableNo) {
            localStorage.setItem(`billiards_last_players_${clubName}_${tableNo}`, JSON.stringify(validPlayers));
        }
        localStorage.setItem(`billiards_last_players_${clubName}`, JSON.stringify(validPlayers));
    } catch (e) {}
}

function loadLastPlayedPlayersFromStorage(clubName, tableNo) {
    if (!clubName) return [];
    const keys = [];
    if (tableNo) keys.push(`billiards_last_players_${clubName}_${tableNo}`);
    keys.push(`billiards_last_players_${clubName}`);

    for (const k of keys) {
        try {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed
                    .filter(item => item && item.name && !/^선수\d+$/.test(String(item.name).trim()))
                    .map(item => ({
                        player_id: (item.player_id !== null && item.player_id !== undefined && item.player_id !== '')
                            ? (parseInt(item.player_id, 10) || null)
                            : null,
                        name: String(item.name).trim(),
                        handicap: Math.max(1, parseInt(item.handicap, 10) || 100),
                        isGuest: Boolean(item.isGuest || String(item.name).includes('(게스트)'))
                    }));
            }
        } catch (e) {}
    }
    return [];
}

function extractPlayersFromHistoryRow(matchRow) {
    if (!matchRow) return [];
    const p1Raw = String(matchRow.p1_name || '').trim();
    const p2Raw = String(matchRow.p2_name || '').trim();
    const p1Hc = Math.max(1, parseInt(matchRow.p1_handicap, 10) || 100);
    const p2Hc = Math.max(1, parseInt(matchRow.p2_handicap, 10) || 100);

    // 2:2 팀전('A팀(홍길동, 김철수)' vs 'B팀(이영희, 박민수)') 파싱
    const teamAMatch = p1Raw.match(/^A팀\((.+?),\s*(.+?)\)$/);
    const teamBMatch = p2Raw.match(/^B팀\((.+?),\s*(.+?)\)$/);
    if (teamAMatch && teamBMatch) {
        return [
            { player_id: null, name: teamAMatch[1].trim(), handicap: 100, isGuest: teamAMatch[1].includes('(게스트)') },
            { player_id: null, name: teamBMatch[1].trim(), handicap: 100, isGuest: teamBMatch[1].includes('(게스트)') },
            { player_id: null, name: teamAMatch[2].trim(), handicap: 100, isGuest: teamAMatch[2].includes('(게스트)') },
            { player_id: null, name: teamBMatch[2].trim(), handicap: 100, isGuest: teamBMatch[2].includes('(게스트)') }
        ].filter(item => item.name && !/^선수\d+$/.test(item.name));
    }

    const result = [];
    if (p1Raw && p1Raw !== 'BYE' && !/^선수\d+$/.test(p1Raw)) {
        result.push({
            player_id: matchRow.p1_id != null ? Number(matchRow.p1_id) : null,
            name: p1Raw,
            handicap: p1Hc,
            isGuest: p1Raw.includes('(게스트)')
        });
    }
    if (p2Raw && p2Raw !== 'BYE' && !/^선수\d+$/.test(p2Raw) && !p2Raw.includes('외 ') && !p2Raw.includes('인 개인전')) {
        result.push({
            player_id: matchRow.p2_id != null ? Number(matchRow.p2_id) : null,
            name: p2Raw,
            handicap: p2Hc,
            isGuest: p2Raw.includes('(게스트)')
        });
    }
    return result;
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.resolveScoreboardPlayerId = resolveScoreboardPlayerId;
window.saveLastPlayedPlayersForClub = saveLastPlayedPlayersForClub;
window.loadLastPlayedPlayersFromStorage = loadLastPlayedPlayersFromStorage;
