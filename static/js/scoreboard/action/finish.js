// static/js/scoreboard/action/finish.js
// [분할] 원본: static/js/scoreboard_engine_action.js (L1182–L1439) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: post-match modals + saveAndFinish

function _presentPostMatchModals(autoLogoutImmediately, shouldShowScorecard, scorecardData) {
    if (autoLogoutImmediately) {
        if (scorecardData && typeof renderScorecardCanvas === 'function' && typeof autoUploadScorecardImage === 'function') {
            renderScorecardCanvas(scorecardData);
            autoUploadScorecardImage(scorecardData);
        }
        if (typeof executeAutoLogout === 'function') executeAutoLogout();
        return;
    }
    if (shouldShowScorecard && typeof openScorecardModal === 'function' && scorecardData) {
        openScorecardModal(scorecardData, { triggerAutoLogoutOnClose: true });
    } else {
        // 모달을 안 띄워도 스코어카드 이미지는 서버에 자동 저장한다
        if (scorecardData && typeof renderScorecardCanvas === 'function' && typeof autoUploadScorecardImage === 'function') {
            renderScorecardCanvas(scorecardData);
            autoUploadScorecardImage(scorecardData);
        }
        if (typeof startAutoLogoutCountdown === 'function') {
            startAutoLogoutCountdown(30);
        }
    }
}

async function saveAndFinish(autoLogoutImmediately = false, isInningLimitReached = false) {
    const matchDurationSeconds = Math.max(
        0,
        parseInt(typeof proMatchElapsedSeconds !== 'undefined' ? proMatchElapsedSeconds : 0, 10) || 0
    );

    clearFinishSaveTimer();
    stopProMatchClock();
    if (typeof closeSbDrawers === 'function') closeSbDrawers();
    if (typeof stopShotClock === 'function') stopShotClock();
    if (typeof stopMatchInactivityTimer === 'function') stopMatchInactivityTimer();

    if (typeof isGamePaused !== 'undefined' && isGamePaused) {
        isGamePaused = false;
        if (typeof pauseCountdownInterval !== 'undefined' && pauseCountdownInterval) {
            clearInterval(pauseCountdownInterval); pauseCountdownInterval = null;
        }
        const pauseOverlay = document.getElementById('pauseModalOverlay');
        if (pauseOverlay) pauseOverlay.style.display = 'none';
    }

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : (sbState.customRuleConfig || null);
    const shouldShowScorecard = customCfg ? (customCfg.auto_save_scorecard !== false) : true;
    const shouldCaptureFinalScreen = Boolean(customCfg && customCfg.auto_capture_final_screen);

    let cfg = sbState.cushionConfig || { c3: 0, free: 0 };
    let totalCushions = (cfg.c3 || 0) + (cfg.free || 0);
    const clubHintForSave = activeClubContext || sbState.tournamentClubName || '';
    let result = determineMatchResult(sbState, isInningLimitReached, totalCushions, clubHintForSave);
    const { bracketScore1, bracketScore2 } = resolveBracketAlignedScores(sbState, result);
    let nowFormatted = new Date().toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

    // 점수판 모달을 초기화하기 직전, '마지막화면 자동 캡쳐'가 켜져 있으면 실제 점수판 화면을 PNG로 자동 다운로드
    if (shouldCaptureFinalScreen && !window.isSimulationMode) {
        await captureAndDownloadFinalScoreboardScreen(result, activeClubContext, activeTableNoContext);
    }

    let playersArr = [];
    if (result.gameRule === 'team_2v2_special') {
        playersArr = [
            { name: result.p1Name, target: result.p1Target, score: result.score1, avg: result.p1Avg, hr: result.p1Hr, cushionStart: result.p1CushionStart, inningsBreakdown: result.p1InningsArr || [], isWinner: result.matchWinner === result.p1Name },
            { name: result.p2Name, target: result.p2Target, score: result.score2, avg: result.p2Avg, hr: result.p2Hr, cushionStart: result.p2CushionStart, inningsBreakdown: result.p2InningsArr || [], isWinner: result.matchWinner === result.p2Name }
        ];
    } else if (result.participants && result.participants.length >= 3) {
        playersArr = result.participants.map(p => ({
            rank: p.rank,
            name: p.name,
            target: Math.max(1, Math.floor((p.handicap || 100) / 10)),
            score: p.score,
            avg: (p.score / Math.max(1, p.inningsCount || result.innings)).toFixed(3),
            hr: p.highRun || 0,
            cushionStart: p.cushionStartInning || 0,
            inningsBreakdown: Array.isArray(p.inningsBreakdown) ? p.inningsBreakdown : [],
            isWinner: result.matchWinner === p.name
        }));
    } else {
        playersArr = [
            { name: result.p1Name, target: result.p1Target, score: result.score1, avg: result.p1Avg, hr: result.p1Hr, cushionStart: result.p1CushionStart, inningsBreakdown: result.p1InningsArr || [], isWinner: result.matchWinner === result.p1Name },
            { name: result.p2Name, target: result.p2Target, score: result.score2, avg: result.p2Avg, hr: result.p2Hr, cushionStart: result.p2CushionStart, inningsBreakdown: result.p2InningsArr || [], isWinner: result.matchWinner === result.p2Name }
        ];
    }

    let scorecardData = null;

    if (activeClubContext && activeTableNoContext) {
        let prevClub = activeClubContext;
        let prevTableNo = activeTableNoContext;
        const linkedRIdx = currentRIdx;
        const linkedMIdx = currentMIdx;
        const isLinkedTournamentMatch = Boolean(
            (sbState.isTournamentTableMatch || sbState.matchType === 'tournament') &&
            linkedRIdx !== null && linkedRIdx !== undefined && linkedMIdx !== null && linkedMIdx !== undefined
        );
        const effectiveMatchType = isLinkedTournamentMatch ? 'tournament' : (sbState.matchType || 'official');
        const effectiveRoundLabel = isLinkedTournamentMatch ? (sbState.tournamentRoundLabel || '') : '';
        const effectiveClubName = (isLinkedTournamentMatch && sbState.tournamentClubName && sbState.tournamentClubName !== 'ALL')
            ? sbState.tournamentClubName
            : prevClub;

        // 대진표 업데이트용 표준 표기('홍길동(150)')로 승자 변환
        let bracketWinnerFormatted = '';
        if (result.matchWinner && result.matchWinner !== '무승부') {
            const winPlayerObj = (sbState.players || []).find(p => p.name === result.matchWinner);
            bracketWinnerFormatted = winPlayerObj ? `${winPlayerObj.name}(${winPlayerObj.handicap})` : result.matchWinner;
        }

        scorecardData = {
            clubName: effectiveClubName, tableNo: prevTableNo, date: nowFormatted, innings: result.innings, matchType: effectiveMatchType,
            p1: playersArr[0],
            p2: playersArr[1],
            players: playersArr
        };

        const savePromises = [
            fetch('/api/clubs/live/close', {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ club_name: prevClub, table_no: prevTableNo })
            }).catch(() => {}),
            fetch('/api/clubs/match/save', {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    club_name: effectiveClubName,
                    p1_id: result.p1Id,
                    p2_id: result.p2Id,
                    winner_id: result.winnerId,
                    first_attacker_id: result.firstAttackerId,
                    p1_name: result.p1Name, p2_name: result.p2Name,
                    p1_handicap: result.p1Hc, p2_handicap: result.p2Hc, score1: result.score1, score2: result.score2,
                    innings: result.innings, winner: result.matchWinner,
                    duration_seconds: matchDurationSeconds,
                    p1_innings: result.p1InningsArr, p2_innings: result.p2InningsArr,
                    p1_highrun: result.p1Hr, p2_highrun: result.p2Hr,
                    p1_cushion_start_inning: result.p1CushionStart, p2_cushion_start_inning: result.p2CushionStart,
                    match_type: effectiveMatchType,
                    tournament_round: effectiveRoundLabel,
                    game_rule: result.gameRule,
                    participants: result.participants,
                    first_attacker: result.firstAttacker,
                    ...(typeof lets2MetaFields === 'function' ? lets2MetaFields() : {})
                })
            }).then(r => r.json()).then(d => { if (d && d.match_id) scorecardData.historyId = d.match_id; }).catch(() => {})
        ];

        // 당구대 태블릿에서 배정된 대회 매치로 시작한 경우 토너먼트 대진표 결과도 원래 대진 슬롯 기준 점수로 동시 갱신
        if (isLinkedTournamentMatch) {
            savePromises.push(
                fetch('/api/update', {
                    method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        rIdx: linkedRIdx,
                        mIdx: linkedMIdx,
                        score1: bracketScore1,
                        score2: bracketScore2,
                        innings: result.innings,
                        winner: bracketWinnerFormatted
                    })
                })
            );
        }

        return Promise.all(savePromises).then(() => {
            localStorage.removeItem('active_match_session');

            // 점수판을 닫지 않고 초기화하여 게임 시작 대기 상태 유지
            resetMatchStateForNextGame();

            if (typeof loadClubHistory === 'function') loadClubHistory(prevClub);
            if (isLinkedTournamentMatch && typeof fetchData === 'function') fetchData();
            if (isLinkedTournamentMatch && typeof loadTournamentArchiveStats === 'function') loadTournamentArchiveStats();

            refreshCurrentPlayerList();
            if (prevClub && typeof refreshClubTableStatus === 'function') refreshClubTableStatus(prevClub);
            if (prevClub && prevTableNo && typeof fetchAssignedTournamentMatchForTable === 'function') {
                fetchAssignedTournamentMatchForTable(prevClub, prevTableNo);
            }

            _presentPostMatchModals(autoLogoutImmediately, shouldShowScorecard, scorecardData);
        }).catch(err => {
            console.error('경기 결과 저장 중 오류 발생:', err);
            localStorage.removeItem('active_match_session');
            if (autoLogoutImmediately && typeof executeAutoLogout === 'function') {
                executeAutoLogout();
            }
        });
    } else {
        if (currentRIdx === null || currentMIdx === null) {
            localStorage.removeItem('active_match_session');
            resetMatchStateForNextGame();
            if (autoLogoutImmediately && typeof executeAutoLogout === 'function') {
                executeAutoLogout();
            }
            return Promise.resolve();
        }

        const bracketClubName = sbState.tournamentClubName || '전체 통합 대회';
        const bracketRoundLabel = sbState.tournamentRoundLabel || '';

        let bracketWinnerFormatted = '';
        if (result.matchWinner && result.matchWinner !== '무승부') {
            const winPlayerObj = (sbState.players || []).find(p => p.name === result.matchWinner);
            bracketWinnerFormatted = winPlayerObj ? `${winPlayerObj.name}(${winPlayerObj.handicap})` : result.matchWinner;
        }

        scorecardData = {
            clubName: bracketClubName, tableNo: null, date: nowFormatted, innings: result.innings, matchType: 'tournament',
            p1: playersArr[0],
            p2: playersArr[1],
            players: playersArr
        };

        // 대진표 탭에서 직접 연 대회 경기 또한 원래 슬롯 점수, 실제 소요시간·선공·고유번호 및 tournament 유형으로 DB에 영구 보존
        return Promise.all([
            fetch('/api/update', {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    rIdx: currentRIdx,
                    mIdx: currentMIdx,
                    score1: bracketScore1,
                    score2: bracketScore2,
                    innings: result.innings,
                    winner: bracketWinnerFormatted
                })
            }),
            fetch('/api/clubs/match/save', {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    club_name: bracketClubName,
                    p1_id: result.p1Id,
                    p2_id: result.p2Id,
                    winner_id: result.winnerId,
                    first_attacker_id: result.firstAttackerId,
                    p1_name: result.p1Name, p2_name: result.p2Name,
                    p1_handicap: result.p1Hc, p2_handicap: result.p2Hc, score1: result.score1, score2: result.score2,
                    innings: result.innings, winner: result.matchWinner,
                    duration_seconds: matchDurationSeconds,
                    p1_innings: result.p1InningsArr, p2_innings: result.p2InningsArr,
                    p1_highrun: result.p1Hr, p2_highrun: result.p2Hr,
                    p1_cushion_start_inning: result.p1CushionStart, p2_cushion_start_inning: result.p2CushionStart,
                    match_type: 'tournament',
                    tournament_round: bracketRoundLabel,
                    game_rule: result.gameRule,
                    participants: result.participants,
                    first_attacker: result.firstAttacker,
                    ...(typeof lets2MetaFields === 'function' ? lets2MetaFields() : {})
                })
            }).then(r => r.json()).then(d => { if (d && d.match_id) scorecardData.historyId = d.match_id; }).catch(() => {})
        ]).then(() => {
            localStorage.removeItem('active_match_session');

            // 점수판 닫지 않고 초기화하여 게임 시작 대기 상태 유지
            resetMatchStateForNextGame();

            if (typeof fetchData === 'function') fetchData();
            if (typeof loadTournamentArchiveStats === 'function') loadTournamentArchiveStats();
            if (typeof loadClubHistory === 'function' && bracketClubName !== '전체 통합 대회') loadClubHistory(bracketClubName);
            refreshCurrentPlayerList();

            _presentPostMatchModals(autoLogoutImmediately, shouldShowScorecard, scorecardData);
        }).catch(err => {
            console.error('대회 경기 저장 중 오류 발생:', err);
            localStorage.removeItem('active_match_session');
            if (autoLogoutImmediately && typeof executeAutoLogout === 'function') {
                executeAutoLogout();
            }
        });
    }
}
