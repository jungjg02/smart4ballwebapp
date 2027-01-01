// static/js/scoreboard/engine/open-scoreboard.js
// [분할] 원본: static/js/scoreboard_engine_core.js (L1223–L1549) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: proceedGameStart/open/close + headless sim

function proceedGameStart(clubName, tableNo, rule, selectedPlayers, matchType = 'official', tableCushionCfg = null, customRuleCfgOverride = null) {
    if (typeof captureScoreboardReturnContext === 'function') captureScoreboardReturnContext();
    clearFinishSaveTimer();
    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    activeClubContext = clubName;
    activeTableNoContext = tableNo;
    currentRIdx = null;
    currentMIdx = null;

    const customRuleCfg = customRuleCfgOverride || (typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(rule) : null);

    if (customRuleCfg && typeof shotClockLimit !== 'undefined') {
        if (customRuleCfg.shot_clock_enabled === false) {
            shotClockLimit = 0;
        } else if (!shotClockLimit || shotClockLimit <= 0) {
            shotClockLimit = parseInt(customRuleCfg.shot_clock_sec, 10) || 40;
        }
        if (typeof currentShotClock !== 'undefined') {
            currentShotClock = shotClockLimit;
        }
    }

    let defaultRuleCushion = customRuleCfg
        ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
        : (rule === 'team_2v2_special' ? { c3: 2, free: 1 } : { c3: 1, free: 0 });
    let fallbackCushion = (assignedCushionConfig && assignedGameRule === rule) ? assignedCushionConfig : defaultRuleCushion;
    let cushionCfg = tableCushionCfg || fallbackCushion;

    const is100BallRule = (rule === '2p_4ball_100');
    const initialTimeExtCount = (typeof normalizeShotClockExtensionConfig === 'function') ? normalizeShotClockExtensionConfig(customRuleCfg).count : 2;

    let playersList = selectedPlayers.map((pStr, idx) => {
        let pInfo = parseNameHandicap(pStr);
        // 1이닝 기준: 1번(초구)=흰색(white), 2번=노랑(yellow), 3번=흰색(white), 4번=노랑(yellow) (3인 진행 시 매 이닝 교대, 1위 확정 후 2인 고정)
        let ballColor = (idx % 2 === 0) ? 'white' : 'yellow';
        let teamTag = rule === 'team_2v2_special' ? (idx % 2 === 0 ? 'A팀' : 'B팀') : '';

        let targetPts = Math.max(1, Math.floor(pInfo.handicap / 10));
        if (is100BallRule) {
            targetPts = 100;
        } else if (customRuleCfg) {
            if (customRuleCfg.handicap_mode === 'n_ball') {
                targetPts = Math.max(1, parseInt(customRuleCfg.n_ball_target, 10) || 100);
            } else if (customRuleCfg.handicap_mode === 'unlimited') {
                targetPts = 999999;
            }
        }

        const resolvedPid = resolveScoreboardPlayerId(pInfo.name, clubName, !!pInfo.isGuest, pInfo.player_id);
        const playerObj = {
            player_id: resolvedPid,
            originalIndex: idx, name: pInfo.name, handicap: pInfo.handicap,
            target: targetPts, score: 0, ball: ballColor,
            inningsCount: idx === 0 ? 1 : 0, currentInningRun: 0, highRun: 0, history: [],
            finishing: false, cushionsMade: 0, cushionStartInning: 0, warnedLast10: false, team: teamTag, isGuest: !!pInfo.isGuest,
            rank: 0,
            elapsedSeconds: 0,
            timeExtensionsRemaining: initialTimeExtCount
        };
        if (matchType === 'tournament') {
            playerObj.bracketSlot = idx;
        }
        return playerObj;
    });

    // 다음 경기에서 선수 미선택 시작 시 자동 불러올 수 있도록 최근 대결 선수 보관
    saveLastPlayedPlayersForClub(clubName, tableNo, playersList);

    let defaultInningLimit = getDefaultInningLimitByHandicaps(playersList, rule);

    sbState = {
        turn: 1, openingTurn: 1, inning: 1, inningLimit: defaultInningLimit,
        gameRule: rule, customRuleConfig: customRuleCfg || null, cushionConfig: cushionCfg,
        players: playersList, actionHistory: [], inningHistoryStack: [], bankingQueue: [],
        bankingCompleted: false, isMatchStarted: false, matchType: matchType || 'official', matchFinished: false, limitReached: false
    };

    enforceMultiPlayerBallOrder();

    proMatchElapsedSeconds = 0;
    stopProMatchClock();
    if (typeof stopShotClock === 'function') stopShotClock();

    const ruleLabel = typeof getGameRuleDisplayName === 'function' ? getGameRuleDisplayName(rule) : rule;
    const typeLabel = matchType === 'friendly'
        ? ' [🤝 친선·게스트전]'
        : (matchType === 'tournament' ? ' [🥇 대진표 대회전]' : ' [🏆 공식 랭킹전]');
    const namesText = selectedPlayers.map(p => typeof p === 'object' ? `${p.name}(${p.handicap})` : p).join(', ');
    recordAction(`${clubName} 테이블 #${tableNo} [${ruleLabel}] 점수판 개설${typeLabel} (${namesText}) [시작 대기 중]`);

    document.getElementById('scoreModal').style.display = 'flex';
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    enterFullscreen();
    speak(`테이블 ${tableNo}번 점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.`);

    if (typeof stopIdleTimer === 'function') stopIdleTimer();
    if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();
    setTimeout(() => {
        refreshCurrentPlayerList();
        if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
    }, 300);
}

function openScoreboard(rIdx, mIdx) {
    if (typeof captureScoreboardReturnContext === 'function') captureScoreboardReturnContext();
    clearFinishSaveTimer();
    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    currentRIdx = rIdx;
    currentMIdx = mIdx;
    activeClubContext = null;
    activeTableNoContext = null;

    // 버튼 터치 제스처 동기 타이밍에 즉시 전체화면+가로고정+절전해제 진입
    enterFullscreen();

    fetch(`/api/data?t=${Date.now()}`, { cache: 'no-store' }).then(res => res.json()).then(data => {
        let m = data.matches[rIdx][mIdx];
        let p1Info = parseNameHandicap(m.p1);
        let p2Info = parseNameHandicap(m.p2);

        const totalRounds = Array.isArray(data.matches) ? data.matches.length : 1;
        const roundMatchCount = Array.isArray(data.matches[rIdx]) ? data.matches[rIdx].length : 1;
        const remRounds = totalRounds - rIdx;
        const slots = roundMatchCount * 2;
        let resolvedRoundLabel = `${slots}강전`;
        if ((remRounds === 1 && roundMatchCount === 1) || slots === 2) {
            resolvedRoundLabel = '결승전 (Final)';
        } else if ((remRounds === 2 && roundMatchCount === 2) || slots === 4) {
            resolvedRoundLabel = '준결승 (4강)';
        }

        const resolvedTournamentClub = (data.club_name && String(data.club_name).trim() && String(data.club_name).trim() !== 'ALL')
            ? String(data.club_name).trim()
            : '전체 통합 대회';

        const activeRule = assignedGameRule || '2p_4ball_1cushion';
        const customRuleCfg = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(activeRule) : null;
        const is100BallRule = (activeRule === '2p_4ball_100');
        const initialTimeExtCount = (typeof normalizeShotClockExtensionConfig === 'function') ? normalizeShotClockExtensionConfig(customRuleCfg).count : 2;

        if (customRuleCfg && typeof shotClockLimit !== 'undefined') {
            shotClockLimit = customRuleCfg.shot_clock_enabled ? (parseInt(customRuleCfg.shot_clock_sec, 10) || 40) : 0;
            if (typeof currentShotClock !== 'undefined') {
                currentShotClock = shotClockLimit;
            }
        }

        const resolveTarget = (hc) => {
            if (is100BallRule) return 100;
            if (customRuleCfg) {
                if (customRuleCfg.handicap_mode === 'n_ball') return Math.max(1, parseInt(customRuleCfg.n_ball_target, 10) || 100);
                if (customRuleCfg.handicap_mode === 'unlimited') return 999999;
            }
            return Math.max(1, Math.floor(hc / 10));
        };

        const p1Pid = resolveScoreboardPlayerId(p1Info.name, resolvedTournamentClub, false, p1Info.player_id);
        const p2Pid = resolveScoreboardPlayerId(p2Info.name, resolvedTournamentClub, false, p2Info.player_id);

        let playersList = [
            { player_id: p1Pid, bracketSlot: 0, originalIndex: 0, name: p1Info.name, handicap: p1Info.handicap, target: resolveTarget(p1Info.handicap), score: m.score1 || 0, ball: 'white', inningsCount: 1, currentInningRun: 0, highRun: 0, history: [], finishing: false, cushionsMade: 0, cushionStartInning: 0, warnedLast10: false, isGuest: false, rank: 0, elapsedSeconds: 0, timeExtensionsRemaining: initialTimeExtCount },
            { player_id: p2Pid, bracketSlot: 1, originalIndex: 1, name: p2Info.name, handicap: p2Info.handicap, target: resolveTarget(p2Info.handicap), score: m.score2 || 0, ball: 'yellow', inningsCount: 0, currentInningRun: 0, highRun: 0, history: [], finishing: false, cushionsMade: 0, cushionStartInning: 0, warnedLast10: false, isGuest: false, rank: 0, elapsedSeconds: 0, timeExtensionsRemaining: initialTimeExtCount }
        ];
        let defaultInningLimit = getDefaultInningLimitByHandicaps(playersList, activeRule);

        const defaultCushion = customRuleCfg
            ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
            : (assignedCushionConfig || { c3: 1, free: 0 });

        sbState = {
            turn: 1, openingTurn: 1, inning: m.innings || 1, inningLimit: defaultInningLimit,
            gameRule: activeRule,
            customRuleConfig: customRuleCfg || null,
            cushionConfig: defaultCushion,
            players: playersList, actionHistory: [], inningHistoryStack: [], bankingQueue: [],
            bankingCompleted: false, isMatchStarted: false, matchType: 'tournament',
            tournamentRoundLabel: resolvedRoundLabel,
            tournamentClubName: resolvedTournamentClub,
            tournamentBracketP1: String(m.p1 || ''),
            tournamentBracketP2: String(m.p2 || ''),
            matchFinished: false, limitReached: false
        };

        proMatchElapsedSeconds = 0;
        stopProMatchClock();
        if (typeof stopShotClock === 'function') stopShotClock();

        recordAction(`대회 점수판 개설 (${resolvedRoundLabel}) [시작 대기 중]`);
        document.getElementById('scoreModal').style.display = 'flex';
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        enterFullscreen();
        speak(`점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.`);
        if (typeof stopIdleTimer === 'function') stopIdleTimer();
        if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();
    });
}

function closeScoreboard() {
    clearFinishSaveTimer();
    stopProMatchClock();
    if (typeof closeSbDrawers === 'function') closeSbDrawers();
    if (typeof stopShotClock === 'function') stopShotClock();
    if (typeof stopMatchInactivityTimer === 'function') stopMatchInactivityTimer();

    if (typeof isGamePaused !== 'undefined' && isGamePaused) {
        isGamePaused = false;
        if (typeof pauseCountdownInterval !== 'undefined' && pauseCountdownInterval) {
            clearInterval(pauseCountdownInterval);
            pauseCountdownInterval = null;
        }
        const pauseOverlay = document.getElementById('pauseModalOverlay');
        if (pauseOverlay) pauseOverlay.style.display = 'none';
    }

    localStorage.removeItem('active_match_session');

    let prevClub = activeClubContext;
    let prevTable = activeTableNoContext;
    if (activeClubContext && activeTableNoContext) {
        fetch('/api/clubs/live/close', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ club_name: activeClubContext, table_no: activeTableNoContext })
        }).then(() => {
            refreshCurrentPlayerList();
            if (prevClub && typeof refreshClubTableStatus === 'function') refreshClubTableStatus(prevClub);
            if (prevClub && prevTable && typeof fetchAssignedTournamentMatchForTable === 'function') {
                fetchAssignedTournamentMatchForTable(prevClub, prevTable);
            }
        }).catch(() => {});
    }
    // 검정화면 방지 (2027-01-02): 어느 단계에서 예외가 나도 오버레이
    // 숨김·전체화면 해제·동호회 페이지 복귀를 보장한다.
    try {
        const scoreModal = document.getElementById('scoreModal');
        if (scoreModal) scoreModal.style.display = 'none';
        try { exitFullscreen(); } catch (e) {}
        if (typeof resetIdleTimer === 'function') resetIdleTimer();
        if (typeof returnFromScoreboardClose === 'function') returnFromScoreboardClose();
    } finally {
        if (typeof ensureClubPageVisibleAfterClose === 'function') {
            ensureClubPageVisibleAfterClose();
            // 전체화면 해제 타이밍 뒤에도 다시 확인해 재렌더링 보장
            requestAnimationFrame(() => ensureClubPageVisibleAfterClose());
            setTimeout(() => ensureClubPageVisibleAfterClose(), 150);
            setTimeout(() => ensureClubPageVisibleAfterClose(), 400);
        }
    }
}

// =========================================================================
// 3. 엔진 직접 구동 방식의 헤드리스 고속 시뮬레이션 (테스트용 공통 모듈)
// =========================================================================

function runHeadlessSimulation(p1Raw, p2Raw, cushionCfg, matchType, foulFloorZero) {
    let backupState = sbState ? JSON.parse(JSON.stringify(sbState)) : null;
    let backupFoulFloor = typeof currentFoulFloorZero !== 'undefined' ? currentFoulFloorZero : false;

    window.isSimulationMode = true;
    currentFoulFloorZero = foulFloorZero;

    let ordered = Math.random() < 0.5 ? [p1Raw, p2Raw] : [p2Raw, p1Raw];
    let playersList = ordered.map((p, idx) => ({
        player_id: p.id != null ? Number(p.id) : null,
        originalIndex: idx, name: p.name, handicap: p.handicap, target: Math.max(1, Math.floor((parseInt(p.handicap, 10) || 100) / 10)),
        score: 0, ball: idx === 0 ? 'white' : 'yellow', inningsCount: idx === 0 ? 1 : 0,
        currentInningRun: 0, highRun: 0, history: [], finishing: false, cushionsMade: 0, cushionStartInning: 0, warnedLast10: false, team: '', isGuest: !!p.isGuest,
        rank: 0, elapsedSeconds: 0, timeExtensionsRemaining: 0
    }));

    sbState = {
        turn: 1, openingTurn: 1, inning: 1, inningLimit: getDefaultInningLimitByHandicaps(playersList),
        gameRule: '2p_4ball_1cushion', customRuleConfig: null, cushionConfig: cushionCfg || {c3: 1, free: 0},
        players: playersList, actionHistory: [], inningHistoryStack: [], bankingQueue: [],
        bankingCompleted: true, isMatchStarted: true, matchType: matchType, matchFinished: false, limitReached: false
    };

    let safetyLoop = 0;
    while (!sbState.matchFinished && sbState.inning <= 60 && safetyLoop < 5000) {
        safetyLoop++;
        let streak = 0;
        while (streak < 12) {
            const r = Math.random();
            let outcome = 0;
            if (r < 0.44) outcome = 1; else if (r < 0.49) outcome = -1; else outcome = 0;

            if (outcome === 0) {
                if (typeof nextTurn === 'function') nextTurn();
                break;
            }

            if (typeof addScore === 'function') addScore(outcome);

            if (sbState.matchFinished) break;
            if (outcome < 0) {
                if (typeof nextTurn === 'function') nextTurn();
                break;
            }
            streak++;
        }
        if (!sbState.matchFinished && streak >= 12 && typeof nextTurn === 'function') nextTurn();
    }

    const simFinished = !!sbState.matchFinished;
    const simInning = sbState.inning;
    let totalCushions = (sbState.cushionConfig.c3 || 0) + (sbState.cushionConfig.free || 0);
    let result = (typeof determineMatchResult === 'function') ? determineMatchResult(sbState, sbState.limitReached, totalCushions) : {};

    window.isSimulationMode = false;
    currentFoulFloorZero = backupFoulFloor;
    sbState = backupState;

    const detectedErrors = [];
    if (!simFinished) detectedErrors.push(`미종료 경기 (60이닝 상한 도달, 현재 ${simInning}이닝) - 저장 차단`);
    if (foulFloorZero && (result.score1 < 0 || result.score2 < 0)) detectedErrors.push(`0점 하한선 위반 (P1:${result.score1}, P2:${result.score2})`);
    if (result.score1 > result.p1Target || result.score2 > result.p2Target) detectedErrors.push(`목표점수 초과 (P1:${result.score1}/${result.p1Target}, P2:${result.score2}/${result.p2Target})`);
    if (result.p1InningsArr.length !== result.innings || result.p2InningsArr.length !== result.innings) detectedErrors.push(`이닝배열 불일치 (${result.innings}이닝 vs P1:${result.p1InningsArr.length}, P2:${result.p2InningsArr.length})`);

    const sum1 = result.p1InningsArr.reduce((a, b) => a + b, 0);
    const sum2 = result.p2InningsArr.reduce((a, b) => a + b, 0);
    if (sum1 !== result.score1 || sum2 !== result.score2) detectedErrors.push(`타점합 스코어 불일치 (P1합:${sum1}/점수:${result.score1}, P2합:${sum2}/점수:${result.score2})`);

    return {
        finished: simFinished,
        payload: !simFinished ? null : {
            club_name: '', p1_name: result.p1Name, p2_name: result.p2Name, p1_handicap: result.p1Hc, p2_handicap: result.p2Hc,
            score1: result.score1, score2: result.score2, innings: result.innings, winner: result.matchWinner,
            p1_innings: result.p1InningsArr, p2_innings: result.p2InningsArr, p1_highrun: result.p1Hr, p2_highrun: result.p2Hr,
            p1_cushion_start_inning: result.p1CushionStart, p2_cushion_start_inning: result.p2CushionStart,
            match_type: matchType, first_attacker: result.p1Name
        },
        errors: detectedErrors
    };
}
