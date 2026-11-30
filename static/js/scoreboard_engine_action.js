// static/js/scoreboard_engine_action.js
// 점수판 턴 제어(경기 시작 최초 터치 시 흰색 선공 강제 및 노란색 선터치 차단), 점수·마무리 쿠션(3C) 연산, 연속 득점 카운팅 음성 안내("1점 득점하셨습니다." ~ "100점 득점하셨습니다."), 사용자 정의 경기방식 연동, 승자 판정, 결과 저장(소요시간 duration_seconds · 실제 선공 first_attacker · 선수 고유번호 player_id 및 당구대 태블릿/대진표 대회전 연동 동시 저장) 및 히스토리 모달 전담 모듈

// =========================================================================
// 1. 선수 카드 터치 및 턴 제어 (순서 오류 시 alert 없이 인라인 경고로 전체화면 유지)
// =========================================================================

function getExpectedNextActivePlayerNum() {
    const totalCount = sbState.players.length;
    const curIdx = sbState.turn - 1;
    for (let step = 1; step <= totalCount; step++) {
        const candIdx = (curIdx + step) % totalCount;
        if (!(sbState.players[candIdx].rank > 0)) {
            return candIdx + 1;
        }
    }
    return sbState.turn;
}

// 현재 선수가 이번 턴에 득점·파울·쿠션 등의 실제 액션을 수행했는지 판별
function _hasPlayerActedInCurrentTurn(player) {
    if (!player || !Array.isArray(player.history) || player.history.length === 0) {
        return false;
    }
    const lastEntry = player.history[player.history.length - 1];
    return !(typeof lastEntry === 'object' && lastEntry !== null && lastEntry.type === 'turn_end');
}

// 경기 시작 직후(1이닝 최초 공격 전) 아직 아무도 득점·파울·턴 교대를 수행하지 않은 상태인지 판별
function isOpeningTurnUnplayed() {
    if (!sbState || !Array.isArray(sbState.players) || sbState.players.length === 0) return false;
    if ((parseInt(sbState.inning, 10) || 1) !== 1) return false;
    if (Array.isArray(sbState.inningHistoryStack) && sbState.inningHistoryStack.length > 0) return false;
    return sbState.players.every(p =>
        (Number(p.score) || 0) === 0 &&
        (!Array.isArray(p.history) || p.history.length === 0) &&
        !(p.rank > 0)
    );
}

function notifyMustTouchOpeningPlayerFirst() {
    if (window.isSimulationMode) return;
    const starter = sbState.players[sbState.turn - 1];
    const ballLabel = (starter && starter.ball === 'yellow') ? '노란색' : '흰색';
    const starterLabel = starter ? `${ballLabel}(${starter.name})` : '흰색';

    showInlineScoreboardNotice(`⚠️ 경기 시작은 <strong>${starterLabel}</strong>부터 터치해야 합니다!`, 2400);

    const activeCard = document.querySelector('.pro-player-card.active-turn');
    if (activeCard) {
        activeCard.classList.remove('pro-turn-pulse');
        void activeCard.offsetWidth;
        activeCard.classList.add('pro-turn-pulse');
    }

    speak(`경기 시작은 ${ballLabel} ${starter ? starter.name + ' 선수' : ''}부터 터치해야 합니다.`);
}

function handlePlayerBoxClick(playerNum) {
    if (!ensureMatchStarted()) return;
    if (sbState.matchFinished) return;

    const clickedPlayer = sbState.players[playerNum - 1];
    if (clickedPlayer && clickedPlayer.rank > 0) {
        showInlineScoreboardNotice(`🏆 <strong>${clickedPlayer.name}</strong> 선수는 이미 <strong>${clickedPlayer.rank}등</strong> 확정되었습니다.`, 2200);
        speak(`${clickedPlayer.name} 선수는 이미 ${clickedPlayer.rank}등으로 경기를 마쳤습니다.`);
        return;
    }

    let lastPlayerNum = sbState.players.length;
    if (sbState.gameRule === 'team_2v2_special' && lastPlayerNum === 4) {
        let isCurrentTeamA = (sbState.turn === 1 || sbState.turn === 3);
        let isClickedTeamA = (playerNum === 1 || playerNum === 3);
        if (isOpeningTurnUnplayed() && isCurrentTeamA !== isClickedTeamA) {
            notifyMustTouchOpeningPlayerFirst();
            return;
        }
        if (isCurrentTeamA !== isClickedTeamA) {
            nextTurn();
        } else {
            let currentTurnPlayer = sbState.players[sbState.turn - 1];
            notifyWrongTurnInline(`${currentTurnPlayer.team} ${currentTurnPlayer.name}`, currentTurnPlayer.name);
        }
        return;
    }

    if (isOpeningTurnUnplayed() && sbState.turn !== playerNum) {
        notifyMustTouchOpeningPlayerFirst();
        return;
    }

    if (lastPlayerNum === 2) return nextTurn();
    const expectedNextTurn = getExpectedNextActivePlayerNum();
    if (playerNum === expectedNextTurn && playerNum !== sbState.turn) return nextTurn();

    if (sbState.turn !== playerNum) {
        let currentTurnPlayer = sbState.players[sbState.turn - 1];
        notifyWrongTurnInline(currentTurnPlayer.name, currentTurnPlayer.name);
        return;
    }
    nextTurn();
}

function handleZoneClick(playerNum, delta) {
    if (!ensureMatchStarted()) return;
    if (sbState.matchFinished) return;

    const clickedPlayer = sbState.players[playerNum - 1];
    if (clickedPlayer && clickedPlayer.rank > 0) {
        showInlineScoreboardNotice(`🏆 <strong>${clickedPlayer.name}</strong> 선수는 이미 <strong>${clickedPlayer.rank}등</strong> 확정되었습니다.`, 2200);
        speak(`${clickedPlayer.name} 선수는 이미 ${clickedPlayer.rank}등으로 경기를 마쳤습니다.`);
        return;
    }

    let lastPlayerNum = sbState.players.length;
    if (sbState.gameRule === 'team_2v2_special' && lastPlayerNum === 4) {
        let isCurrentTeamA = (sbState.turn === 1 || sbState.turn === 3);
        let isClickedTeamA = (playerNum === 1 || playerNum === 3);
        if (isOpeningTurnUnplayed() && isCurrentTeamA !== isClickedTeamA) {
            notifyMustTouchOpeningPlayerFirst();
            return;
        }
        if (isCurrentTeamA !== isClickedTeamA) return nextTurn();
        let cur = sbState.players[sbState.turn - 1];
        if (sbState.turn !== playerNum) {
            notifyWrongTurnInline(`${cur.team} ${cur.name}`, cur.name);
            return;
        }
    } else {
        if (isOpeningTurnUnplayed() && sbState.turn !== playerNum) {
            notifyMustTouchOpeningPlayerFirst();
            return;
        }
        if (lastPlayerNum === 2 && sbState.turn !== playerNum) return nextTurn();
        const expectedNextTurn = getExpectedNextActivePlayerNum();
        if (sbState.turn !== playerNum && playerNum === expectedNextTurn) return nextTurn();
        if (sbState.turn !== playerNum) {
            let currentTurnPlayer = sbState.players[sbState.turn - 1];
            notifyWrongTurnInline(currentTurnPlayer.name, currentTurnPlayer.name);
            return;
        }
    }
    addScore(delta);
}

function setTurn(playerNum) {
    if (sbState.matchFinished) return;

    const targetPlayer = sbState.players[playerNum - 1];
    const hasEverStarted = Boolean(
        sbState.isMatchStarted ||
        sbState.bankingCompleted ||
        (typeof proMatchElapsedSeconds !== 'undefined' && proMatchElapsedSeconds > 0)
    );

    if (targetPlayer && targetPlayer.rank > 0) {
        showInlineScoreboardNotice(`🏆 <strong>${targetPlayer.name}</strong> 선수는 이미 <strong>${targetPlayer.rank}등</strong> 확정되었습니다.`, 2200);
        speak(`${targetPlayer.name} 선수는 이미 ${targetPlayer.rank}등 확정된 선수입니다.`);
        return;
    }

    // 3인·4인 개인전 최초 경기 시작 전 초구(선공) 지정 시: 선택한 선수를 1번(흰공) 자리로 순환 배치하여 초구는 무조건 흰공 유지
    if (!hasEverStarted && isMultiIndividualGame()) {
        const targetIdx = playerNum - 1;
        if (targetIdx > 0 && targetIdx < sbState.players.length) {
            const head = sbState.players.slice(targetIdx);
            const tail = sbState.players.slice(0, targetIdx);
            sbState.players = [...head, ...tail];
        }
        enforceMultiPlayerBallOrder();
        const firstPlayer = sbState.players[0];
        speak(`${firstPlayer.name} 선수 초구 흰공 지정`);
        recordAction(`${firstPlayer.name} 선수 초구(흰공) 지정`);
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        return;
    }

    sbState.turn = playerNum;
    let cur = sbState.players[sbState.turn - 1];
    if (!hasEverStarted) {
        sbState.openingTurn = playerNum;
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx + 1 === playerNum) ? 1 : 0;
        });
        speak(`${cur.name} 선수 선공 지정`);
        recordAction(`${cur.name} 선수 선공 지정`);
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        return;
    }

    if (cur && cur.inningsCount === 0) cur.inningsCount = 1;
    speak(`${cur.name} 선수 턴`);
    recordAction(`${cur.name} 선수 턴 지정`);
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    if (sbState.isMatchStarted && typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();
}

function nextTurn() {
    if (!ensureMatchStarted()) return;
    if (sbState.matchFinished) return;

    sbState.bankingCompleted = true;
    if (!proMatchClockRunning && !window.isSimulationMode) startProMatchClock();

    sbState.inningHistoryStack.push(JSON.parse(JSON.stringify({
        turn: sbState.turn, inning: sbState.inning, players: sbState.players
    })));

    let curPlayer = sbState.players[sbState.turn - 1];
    if (curPlayer) {
        curPlayer.history.push({ type: 'turn_end', val: 0 });
        curPlayer.currentInningRun = 0;
    }

    const prevName = curPlayer ? curPlayer.name : '';
    const adv = advanceTurnToNextActivePlayer();

    if (adv.matchEndedByLimit) {
        let limit = parseInt(sbState.inningLimit, 10) || 0;
        if (window.isSimulationMode) {
            return;
        }
        if (typeof stopShotClock === 'function') stopShotClock();
        recordAction(`제한 이닝(${limit}이닝) 도달 - 득점 백분율 승자 판정 종료`);
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        speak(`제한 이닝 ${limit}이닝이 모두 종료되었습니다. 백분율로 승자를 판정합니다.`);
        if (!finishSaveTimer) {
            finishSaveTimer = setTimeout(() => {
                finishSaveTimer = null;
                saveAndFinish(false, true);
            }, 1200);
        }
        return;
    }

    if (adv.allRanked) {
        sbState.matchFinished = true;
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        if (!window.isSimulationMode && !finishSaveTimer) {
            finishSaveTimer = setTimeout(() => {
                finishSaveTimer = null;
                saveAndFinish();
            }, 1200);
        }
        return;
    }

    const nextPlayer = adv.nextPlayer;
    if (adv.didWrapInning) {
        const limit = parseInt(sbState.inningLimit, 10) || 0;
        if (limit > 0 && sbState.inning === limit) {
            recordAction(`마지막 ${sbState.inning}이닝 시작 (${nextPlayer.name} 차례 · 제한: ${limit}이닝)`);
            speak(`마지막 ${sbState.inning}이닝 시작. ${nextPlayer.name} 선수 순서.`);
        } else {
            recordAction(`${sbState.inning}이닝 시작 (${nextPlayer.name} 차례)`);
            speak(`${sbState.inning}이닝 시작. ${nextPlayer.name} 선수 순서.`);
        }
    } else {
        recordAction(`${prevName} -> ${nextPlayer.name} 턴 교체`);
        speak(`${nextPlayer.name} 선수 순서`);
    }

    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    if (typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();
}

function cancelInning() {
    if (!ensureMatchStarted()) return;
    if (sbState.matchFinished && !finishSaveTimer) return;
    if (!sbState.inningHistoryStack.length) {
        showInlineScoreboardNotice('⚠️ 취소할 이전 턴 기록이 없습니다.', 2200);
        speak('취소할 이전 턴 기록이 없습니다.');
        return;
    }

    clearFinishSaveTimer();
    sbState.matchFinished = false;
    sbState.limitReached = false;

    let prevState = sbState.inningHistoryStack.pop();
    sbState.turn = prevState.turn;
    sbState.inning = prevState.inning;
    sbState.players = prevState.players;

    // 다인전 순위 확정 스냅샷에서 복귀한 경우, 순위 확정을 발생시킨 마지막 득점/쿠션도 함께 되돌려 일관성 유지
    if (prevState.isRankConfirmSnapshot) {
        const restoredPlayer = sbState.players[sbState.turn - 1];
        if (restoredPlayer && _hasPlayerActedInCurrentTurn(restoredPlayer)) {
            _revertSinglePlayerLastShot(restoredPlayer);
        }
    }

    enforceMultiPlayerBallOrder();
    recordAction('턴 교체 취소');
    speak('턴 취소');
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    if (typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();
}

// =========================================================================
// 2. 연속 득점 카운팅 및 사용자 정의 경기방식 음성 메시지 헬퍼
// =========================================================================

function buildScoreVoiceAnnouncement(curPlayer, totalScoreAfterGain, leftScore, customCfg) {
    const streakCount = Math.max(1, curPlayer.currentInningRun || 1);

    if (!customCfg) {
        if (leftScore <= 3 && leftScore > 0) {
            return `${streakCount}점 득점하셨습니다. 남은 점수 ${leftScore}점!`;
        }
        return `${streakCount}점 득점하셨습니다.`;
    }

    // 1. 마지막 10점 알림 옵션
    if (customCfg.warn_last_10 && leftScore === 10) {
        return `${streakCount}점 득점하셨습니다. 마지막 10점 남았습니다!`;
    }

    // 2. 마지막 5점 ~ 1점 커스텀 메시지
    const remMsgMap = {
        5: customCfg.msg_rem_5 || '5 점, 남았습니다',
        4: customCfg.msg_rem_4 || '4 점, 남았습니다',
        3: customCfg.msg_rem_3 || '3 점, 남았습니다',
        2: customCfg.msg_rem_2 || '2 점, 남았습니다',
        1: customCfg.msg_rem_1 || '1 점, 남았습니다'
    };
    if (remMsgMap[leftScore]) {
        return `${streakCount}점 득점하셨습니다. ${remMsgMap[leftScore]}`;
    }

    // 3. 득점 알림 유형(이닝득점수 vs 전체득점수) 및 형식(숫자+점 vs 숫자만)
    const numVal = (customCfg.score_announce_type === 'total')
        ? totalScoreAfterGain
        : streakCount;

    if (customCfg.score_announce_format === 'number_only') {
        return String(numVal);
    }
    return `${numVal}점 득점하셨습니다.`;
}

// =========================================================================
// 3. 점수 연산 공용 로직 (실제 + 헤드리스 공유 · 마무리 쿠션 3C 표기 · 다인전 1등→2등→3등 순차 결정)
// =========================================================================

function recalculateCurrentInningRun(player) {
    if (!player) return;
    let currentRun = 0;
    const history = Array.isArray(player.history) ? player.history : [];
    for (let item of history) {
        if (typeof item === 'object' && item !== null) {
            if (item.type === 'turn_end') {
                currentRun = 0;
                continue;
            }
            if (item.type === 'cushion' || item.type === 'cushion_foul') {
                continue;
            }
            const pts = Number(item.val) || 0;
            currentRun = Math.max(0, currentRun + pts);
        } else if (typeof item === 'number') {
            currentRun = Math.max(0, currentRun + item);
        }
    }
    player.currentInningRun = currentRun;
}

function recalculateHighRun(player) {
    let maxRun = 0, currentRun = 0;
    for (let item of player.history) {
        if (typeof item === 'object' && item.type === 'turn_end') { currentRun = 0; continue; }
        if (typeof item === 'object' && (item.type === 'cushion' || item.type === 'cushion_foul')) continue;
        let pts = (typeof item === 'object') ? item.val : item;
        if (pts > 0) {
            currentRun += pts;
            if (currentRun > maxRun) maxRun = currentRun;
        } else {
            currentRun = Math.max(0, currentRun + pts);
        }
    }
    player.highRun = maxRun;
}

function extractPlayerInnings(player, totalInnings) {
    let targetInns = Math.max(1, totalInnings);
    if (!player) return new Array(targetInns).fill(0);
    let history = player.history || [];
    let runs = [], currentInningRun = 0;

    for (let item of history) {
        if (typeof item === 'object' && item.type === 'turn_end') {
            runs.push(currentInningRun);
            currentInningRun = 0;
        } else if (typeof item === 'object' && (item.type === 'cushion' || item.type === 'cushion_foul')) {
            continue;
        } else {
            currentInningRun += (typeof item === 'object') ? item.val : item;
        }
    }
    runs.push(currentInningRun);
    while (runs.length < targetInns) runs.push(0);
    return runs.slice(0, targetInns);
}

function extractTeamInnings(pA, pB, totalInnings) {
    let arrA = extractPlayerInnings(pA, totalInnings);
    let arrB = extractPlayerInnings(pB, totalInnings);
    let result = [], targetInns = Math.max(1, totalInnings);
    for (let i = 0; i < targetInns; i++) result.push((arrA[i] || 0) + (arrB[i] || 0));
    return result;
}

// 다인 개인전(3인·4인)에서 한 선수가 목표점수 + 마무리 쿠션(3C)을 모두 완료했을 때 순위 확정 및 다음 순위 결정전 전환 처리
function handleMultiPlayerRankCompletion(cur, totalCushions, reasonLabel) {
    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : (sbState.customRuleConfig || null);
    const winPrefix = (customCfg && customCfg.msg_win) ? customCfg.msg_win : '축하합니다!';

    // 1. 순위 확정 직전 스냅샷을 저장해 실수 시 Undo / 턴 취소로 즉시 원복 가능하도록 보존
    sbState.inningHistoryStack.push(JSON.parse(JSON.stringify({
        turn: sbState.turn,
        inning: sbState.inning,
        players: sbState.players,
        isRankConfirmSnapshot: true
    })));

    const assignedRank = getNextConfirmedRank();
    cur.rank = assignedRank;
    cur.finishing = false;
    cur.cushionsMade = totalCushions;
    cur.history.push({ type: 'turn_end', val: 0 });
    cur.currentInningRun = 0;

    const remaining = getActiveUnrankedPlayers();

    // 3인전에서는 2등 확정 시 남은 1명 자동 3등 / 4인전에서는 3등 확정 시 남은 1명 자동 4등 -> 경기 종료
    if (remaining.length <= 1) {
        if (remaining.length === 1) {
            remaining[0].rank = sbState.players.length;
            remaining[0].finishing = false;
        }
        sbState.matchFinished = true;
        recordAction(`${cur.name} ${reasonLabel} (${assignedRank}등 확정 · 전체 순위 결정 완료)`);

        if (window.isSimulationMode) {
            return;
        }
        if (typeof stopShotClock === 'function') stopShotClock();
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        speak(`${winPrefix} ${cur.name} 선수 ${assignedRank}등 확정! 모든 순위가 결정되어 경기를 종료합니다.`);
        if (!finishSaveTimer) {
            finishSaveTimer = setTimeout(() => {
                finishSaveTimer = null;
                saveAndFinish();
            }, 1500);
        }
        return;
    }

    // 아직 2명 이상 남아 있으므로(예: 3인전 1등 확정 후 2등 결정전, 4인전 1등·2등 확정 후 다음 순위 결정전) 경기 계속 진행
    recordAction(`${cur.name} ${reasonLabel} (${assignedRank}등 확정 · 남은 ${remaining.length}명 순위 결정전 계속)`);
    const adv = advanceTurnToNextActivePlayer();

    if (adv.matchEndedByLimit) {
        const limit = parseInt(sbState.inningLimit, 10) || 0;
        if (window.isSimulationMode) return;
        if (typeof stopShotClock === 'function') stopShotClock();
        recordAction(`제한 이닝(${limit}이닝) 도달 - 남은 선수 백분율 순위 판정 종료`);
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        speak(`${cur.name} 선수 ${assignedRank}등 확정! 제한 이닝 도달로 나머지 순위를 백분율로 판정합니다.`);
        if (!finishSaveTimer) {
            finishSaveTimer = setTimeout(() => {
                finishSaveTimer = null;
                saveAndFinish(false, true);
            }, 1200);
        }
        return;
    }

    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    showInlineScoreboardNotice(
        `👑 <strong>${cur.name}</strong> 선수 <strong>${assignedRank}등 확정!</strong> 다음 <strong>${adv.nextPlayer.name}</strong> 선수 차례`,
        3200
    );
    speak(`${winPrefix} ${cur.name} 선수 ${assignedRank}등 확정! 다음 순위 결정을 계속합니다. ${adv.nextPlayer.name} 선수 차례입니다.`);
    if (typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();
}

function addScore(pts) {
    if (!ensureMatchStarted()) return;
    if (sbState.matchFinished) return;

    let cur = sbState.players[sbState.turn - 1];
    if (!cur) return;
    if (cur.rank > 0) {
        showInlineScoreboardNotice(`🏆 <strong>${cur.name}</strong> 선수는 이미 <strong>${cur.rank}등</strong> 확정되었습니다.`, 2200);
        return;
    }

    sbState.bankingCompleted = true;
    if (!proMatchClockRunning && !window.isSimulationMode) startProMatchClock();

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : (sbState.customRuleConfig || null);
    const isUnlimited = Boolean(customCfg && customCfg.handicap_mode === 'unlimited');
    const winPrefix = (customCfg && customCfg.msg_win) ? customCfg.msg_win : '축하합니다!';

    let cfg = sbState.cushionConfig || { c3: 0, free: 0 };
    let totalCushions = Math.max(0, (cfg.c3 || 0) + (cfg.free || 0));
    let enforceFloorZero = (typeof currentFoulFloorZero !== 'undefined') ? !!currentFoulFloorZero : false;

    const cushionLabel = (cfg.c3 > 0 && cfg.free === 0) ? '3C' : ((cfg.free > 0 && cfg.c3 === 0) ? 'BS' : '3C·BS');
    const cushionVoiceLabel = (cfg.c3 > 0 && cfg.free === 0) ? '쓰리쿠션' : ((cfg.free > 0 && cfg.c3 === 0) ? '빈쿠션' : '마무리 쿠션');

    let isTeamGame = (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4);
    let isTeamA = (sbState.turn === 1 || sbState.turn === 3);
    let tPlayers = isTeamGame ? (isTeamA ? [sbState.players[0], sbState.players[2]] : [sbState.players[1], sbState.players[3]]) : null;
    let isAlreadyFinishing = isTeamGame ? (tPlayers[0].finishing || tPlayers[1].finishing) : cur.finishing;

    if (typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();

    if (isAlreadyFinishing) {
        if (pts > 0) {
            let currentTotalMade = isTeamGame ? ((tPlayers[0].cushionsMade || 0) + (tPlayers[1].cushionsMade || 0)) : (cur.cushionsMade || 0);
            let remainingCushions = Math.max(0, totalCushions - currentTotalMade);

            // 이미 마무리 쿠션(3C)을 달성한 상태에서 추가 터치해도 점수나 현이닝 숫자가 21 등으로 올라가지 않음
            if (remainingCushions <= 0) {
                if (!isTeamGame) {
                    cur.cushionsMade = totalCushions;
                }
                return;
            }

            let actualCushionGain = Math.min(pts, remainingCushions);
            cur.cushionsMade = (cur.cushionsMade || 0) + actualCushionGain;
            cur.history.push({ type: 'cushion', val: actualCushionGain });
            // 마지막 3C는 알다마 득점(20점)이나 현이닝 연속득점에 가산하지 않음 (20 -> 21 오표기 방지)
            recalculateHighRun(cur);

            let updatedTotalMade = isTeamGame ? ((tPlayers[0].cushionsMade || 0) + (tPlayers[1].cushionsMade || 0)) : (cur.cushionsMade || 0);
            let rem = Math.max(0, totalCushions - updatedTotalMade);

            if (rem <= 0) {
                const doneReason = totalCushions > 1
                    ? `마무리 ${cushionLabel} 성공 (${updatedTotalMade}/${totalCushions})`
                    : `마무리 ${cushionLabel} 성공`;

                // 3인·4인 개인전은 1등→2등(→3등)까지 각각 쿠션 포함하여 순차 확정
                if (isMultiIndividualGame()) {
                    handleMultiPlayerRankCompletion(cur, totalCushions, doneReason);
                    return;
                }

                recordAction(`${cur.name} ${doneReason}`);
                sbState.matchFinished = true;
                if (window.isSimulationMode) {
                    return;
                }
                if (typeof stopShotClock === 'function') stopShotClock();
                if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                speak(isTeamGame ? `${winPrefix} ${isTeamA ? 'A팀' : 'B팀'}이 승리하였습니다!` : `${winPrefix} ${cur.name} 선수가 승리하였습니다!`);
                if (!finishSaveTimer) {
                    finishSaveTimer = setTimeout(() => {
                        finishSaveTimer = null;
                        saveAndFinish();
                    }, 1500);
                }
            } else {
                recordAction(`${cur.name} 마무리 ${cushionLabel} 성공 (${updatedTotalMade}/${totalCushions})`);
                if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                speak(`${cushionVoiceLabel} 성공! 남은 ${cushionVoiceLabel} ${rem}회!`);
            }
            return;
        } else if (pts < 0) {
            let currentTotalMade = isTeamGame ? ((tPlayers[0].cushionsMade || 0) + (tPlayers[1].cushionsMade || 0)) : (cur.cushionsMade || 0);
            if (currentTotalMade > 0) {
                cur.cushionsMade = Math.max(0, (cur.cushionsMade || 0) - 1);
                cur.history.push({ type: 'cushion_foul', val: -1 });
                let updatedTotal = isTeamGame ? ((tPlayers[0].cushionsMade || 0) + (tPlayers[1].cushionsMade || 0)) : cur.cushionsMade;
                let rem = Math.max(0, totalCushions - updatedTotal);
                recordAction(`${cur.name} 마무리 ${cushionLabel} 파울 (-1)`);
                if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                speak(`파울! 남은 ${cushionVoiceLabel} ${rem}회`);
            } else {
                let foulDelta = -1;
                if (isTeamGame) {
                    tPlayers[0].finishing = false; tPlayers[1].finishing = false;
                    tPlayers[0].cushionStartInning = 0; tPlayers[1].cushionStartInning = 0;
                    let tScore = tPlayers[0].score + tPlayers[1].score;
                    if (enforceFloorZero && tScore - 1 < 0) foulDelta = -tScore;
                    cur.score += foulDelta;
                } else {
                    cur.finishing = false; cur.cushionStartInning = 0;
                    let nextScore = cur.target - 1;
                    if (enforceFloorZero && nextScore < 0) nextScore = 0;
                    foulDelta = nextScore - cur.score;
                    cur.score = nextScore;
                }
                cur.history.push({ type: 'foul', val: foulDelta });
                recalculateCurrentInningRun(cur);
                recalculateHighRun(cur);
                recordAction(`${cur.name} 파울 (${cushionLabel} 해제, 남은 점수 1점)`);
                if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                const rem1Msg = (customCfg && customCfg.msg_rem_1) ? customCfg.msg_rem_1 : '남은 점수 1점';
                speak(`파울! ${rem1Msg}`);
            }
            return;
        }
    }

    let actualPts = pts;
    if (pts < 0 && enforceFloorZero) {
        if (isTeamGame) {
            let tScore = tPlayers[0].score + tPlayers[1].score;
            if (tScore + pts < 0) actualPts = -tScore;
        } else if (cur.score + pts < 0) {
            actualPts = -cur.score;
        }
    }

    cur.score += actualPts;
    cur.currentInningRun = Math.max(0, cur.currentInningRun + actualPts);
    cur.history.push(actualPts);
    recalculateHighRun(cur);

    let actionLabel = pts > 0 ? `+${pts}점 (연속 ${cur.currentInningRun}점)` : (actualPts === 0 ? '0점 (파울/0점 하한선)' : `${actualPts}점 (파울)`);
    recordAction(`${cur.name} ${actionLabel}`);

    // 무제한 핸디캡 모드: 목표 점수에 의한 종료 없이 계속 득점 누적
    if (isUnlimited) {
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        if (pts > 0) {
            const totalAfter = isTeamGame ? (tPlayers[0].score + tPlayers[1].score) : cur.score;
            speak(buildScoreVoiceAnnouncement(cur, totalAfter, 999, customCfg));
        } else {
            speak('파울');
        }
        return;
    }

    let left = isTeamGame ? ((tPlayers[0].target + tPlayers[1].target) - (tPlayers[0].score + tPlayers[1].score)) : (cur.target - cur.score);
    let totalAfterGain = isTeamGame ? (tPlayers[0].score + tPlayers[1].score) : cur.score;

    if (left <= 0 && totalCushions > 0) {
        if (isTeamGame) {
            tPlayers[0].finishing = true; tPlayers[1].finishing = true;
            tPlayers[0].cushionsMade = 0; tPlayers[1].cushionsMade = 0;
            if (!tPlayers[0].cushionStartInning) tPlayers[0].cushionStartInning = sbState.inning;
            if (!tPlayers[1].cushionStartInning) tPlayers[1].cushionStartInning = sbState.inning;
        } else {
            cur.score = cur.target;
            cur.finishing = true;
            cur.cushionsMade = 0;
            if (!cur.cushionStartInning) cur.cushionStartInning = sbState.inning;
        }
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        const voiceTargetDesc = totalCushions > 1 ? `${cushionVoiceLabel} ${totalCushions}회` : cushionVoiceLabel;
        speak(`${cur.currentInningRun}점 득점하셨습니다. 목표 점수 달성! 마무리 ${voiceTargetDesc} 차례입니다.`);
        return;
    }

    if (left <= 0 && totalCushions === 0) {
        if (!isTeamGame) cur.score = cur.target;

        if (isMultiIndividualGame()) {
            handleMultiPlayerRankCompletion(cur, 0, '목표 점수 달성');
            return;
        }

        sbState.matchFinished = true;
        if (window.isSimulationMode) {
            return;
        }
        if (typeof stopShotClock === 'function') stopShotClock();
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        speak(isTeamGame ? `${cur.currentInningRun}점 득점하셨습니다. ${winPrefix} ${isTeamA ? 'A팀' : 'B팀'}이 승리하였습니다!` : `${cur.currentInningRun}점 득점하셨습니다. ${winPrefix} ${cur.name} 선수가 승리하였습니다!`);
        if (!finishSaveTimer) {
            finishSaveTimer = setTimeout(() => {
                finishSaveTimer = null;
                saveAndFinish();
            }, 1500);
        }
    } else if (pts > 0) {
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        speak(buildScoreVoiceAnnouncement(cur, totalAfterGain, left, customCfg));
    } else {
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        speak('파울');
    }
}

function _revertSinglePlayerLastShot(cur) {
    let lastAction = cur.history.pop();
    let enforceFloorZero = (typeof currentFoulFloorZero !== 'undefined') ? !!currentFoulFloorZero : false;

    let isTeamGame = (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4);
    let isTeamA = (sbState.turn === 1 || sbState.turn === 3);
    let tPlayers = isTeamGame ? (isTeamA ? [sbState.players[0], sbState.players[2]] : [sbState.players[1], sbState.players[3]]) : null;

    if (typeof lastAction === 'object' && lastAction !== null) {
        if (lastAction.type === 'cushion') {
            cur.cushionsMade = Math.max(0, (cur.cushionsMade || 0) - lastAction.val);
        } else if (lastAction.type === 'cushion_foul') {
            cur.cushionsMade = (cur.cushionsMade || 0) + 1;
        } else if (lastAction.type === 'foul') {
            let deltaVal = (lastAction.val !== undefined) ? lastAction.val : -1;
            cur.score -= deltaVal;
            if (isTeamGame) {
                let tTarget = tPlayers[0].target + tPlayers[1].target;
                let tScore = tPlayers[0].score + tPlayers[1].score;
                if (tScore >= tTarget) {
                    tPlayers[0].finishing = true; tPlayers[1].finishing = true;
                    if (!tPlayers[0].cushionStartInning) tPlayers[0].cushionStartInning = sbState.inning;
                    if (!tPlayers[1].cushionStartInning) tPlayers[1].cushionStartInning = sbState.inning;
                }
            } else if (cur.score >= cur.target) {
                cur.finishing = true;
                if (!cur.cushionStartInning) cur.cushionStartInning = sbState.inning;
            }
        }
    } else if (typeof lastAction === 'number') {
        cur.score -= lastAction;
        if (enforceFloorZero && cur.score < 0) cur.score = 0;
        if (isTeamGame) {
            let tTarget = tPlayers[0].target + tPlayers[1].target;
            let tScore = tPlayers[0].score + tPlayers[1].score;
            if (tScore < tTarget) {
                tPlayers[0].finishing = false; tPlayers[1].finishing = false;
                tPlayers[0].cushionStartInning = 0; tPlayers[1].cushionStartInning = 0;
            }
        } else {
            if (cur.score < cur.target) {
                cur.finishing = false;
                cur.cushionStartInning = 0;
            }
        }
    }

    recalculateCurrentInningRun(cur);
    recalculateHighRun(cur);
}

function undoScore() {
    if (!ensureMatchStarted()) return;

    let cur = sbState.players[sbState.turn - 1];
    // 3인·4인 개인전에서 직전 선수가 순위(1등·2등 등)를 확정하여 자동으로 다음 선수로 턴이 넘어간 직후 Undo를 누른 경우:
    // 현재 차례 선수가 이번 턴에 아직 액션을 하지 않았다면(이전 이닝 turn_end 기록만 존재 포함) 직전 순위 확정 스냅샷을 복원
    if (!_hasPlayerActedInCurrentTurn(cur) && sbState.inningHistoryStack && sbState.inningHistoryStack.length > 0) {
        const topSnap = sbState.inningHistoryStack[sbState.inningHistoryStack.length - 1];
        if (topSnap && topSnap.isRankConfirmSnapshot) {
            const restored = sbState.inningHistoryStack.pop();
            sbState.turn = restored.turn;
            sbState.inning = restored.inning;
            sbState.players = restored.players;
            sbState.matchFinished = false;
            sbState.limitReached = false;
            enforceMultiPlayerBallOrder();
            cur = sbState.players[sbState.turn - 1];
        }
    }

    if (!cur || !cur.history || !cur.history.length) return;

    let lastItem = cur.history[cur.history.length - 1];
    if (typeof lastItem === 'object' && lastItem !== null && lastItem.type === 'turn_end') {
        showInlineScoreboardNotice('⚠️ 이전 턴은 하단 [↩ 턴 취소] 버튼을 이용하세요.', 2500);
        speak('현재 턴에서 취소할 득점 기록이 없습니다. 턴 취소 버튼을 이용하세요.');
        return;
    }

    // 승리 확정 직후(1.5초 저장 대기 중) 실수 취소 시 저장 예약 해제
    clearFinishSaveTimer();
    sbState.matchFinished = false;
    sbState.limitReached = false;

    _revertSinglePlayerLastShot(cur);
    enforceMultiPlayerBallOrder();
    recordAction(`${cur.name} 점수 취소`);
    speak(`점수 취소`);
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    if (typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();
}

function toggleHistoryModal(show) {
    document.getElementById('historyModal').style.display = show ? 'flex' : 'none';
    if (show) {
        let container = document.getElementById('historyList');
        if (!sbState.actionHistory.length) {
            container.innerHTML = '<p style="text-align:center; color:#aaa;">기록된 히스토리가 없습니다.</p>';
            return;
        }
        let p1Name = sbState.players[0] ? sbState.players[0].name : '선수1';
        let p2Name = sbState.players[1] ? sbState.players[1].name : '선수2';
        container.innerHTML = sbState.actionHistory.map(item => `
            <div class="history-item">
                <div><strong style="color:var(--accent);">${item.inning}이닝</strong> | ${item.desc}</div>
                <div class="history-time">(${p1Name} ${item.p1Score} : ${p2Name} ${item.p2Score}) [${item.time}]</div>
            </div>`).join('');
    }
}

// =========================================================================
// 4. 상태 분석 및 승자 결정 (실제 점수판 저장 및 시뮬레이션 공통 사용 · player_id 및 실제 선공 반영)
// =========================================================================

function determineMatchResult(state, isInningLimitReached, totalCushions, clubHint = '') {
    let currentMatchInnings = Math.max(1, state.inning);
    let gameRule = state.gameRule || '2p_4ball_1cushion';
    const customCfg = state.customRuleConfig || (typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(gameRule) : null);
    const isUnlimited = Boolean(customCfg && customCfg.handicap_mode === 'unlimited');
    const isFixedTarget = (gameRule === '2p_4ball_100') || Boolean(customCfg && customCfg.handicap_mode === 'n_ball');

    const resolvedClubHint = clubHint ||
        ((typeof activeClubContext !== 'undefined' && activeClubContext) ? activeClubContext : (state.tournamentClubName || ''));
    const resolvePid = (pl) => {
        if (!pl) return null;
        if (typeof resolveScoreboardPlayerId === 'function') {
            return resolveScoreboardPlayerId(pl.name, resolvedClubHint, !!pl.isGuest, pl.player_id);
        }
        return (pl.player_id !== null && pl.player_id !== undefined && pl.player_id !== '') ? Number(pl.player_id) : null;
    };

    let p1Name = "", p2Name = "", s1 = 0, s2 = 0;
    let p1Id = null, p2Id = null, winnerId = null;
    let firstAttacker = "", firstAttackerId = null;
    let p1Target = 0, p2Target = 0, p1Avg = '0.000', p2Avg = '0.000', p1Hr = 0, p2Hr = 0;
    let p1InningsArr = [], p2InningsArr = [];
    let p1Hc = 100, p2Hc = 100;
    let p1CushionStart = 0, p2CushionStart = 0;
    let matchWinner = '무승부';
    let participants = [];

    if (gameRule === 'team_2v2_special' && state.players.length === 4) {
        p1Name = `A팀(${state.players[0].name}, ${state.players[2].name})`;
        p2Name = `B팀(${state.players[1].name}, ${state.players[3].name})`;
        s1 = state.players[0].score + state.players[2].score;
        s2 = state.players[1].score + state.players[3].score;
        p1Target = state.players[0].target + state.players[2].target;
        p2Target = state.players[1].target + state.players[3].target;
        p1Hc = (state.players[0].handicap || state.players[0].target * 10) + (state.players[2].handicap || state.players[2].target * 10);
        p2Hc = (state.players[1].handicap || state.players[1].target * 10) + (state.players[3].handicap || state.players[3].target * 10);
        p1Avg = (s1 / currentMatchInnings).toFixed(3);
        p2Avg = (s2 / currentMatchInnings).toFixed(3);
        p1Hr = Math.max(state.players[0].highRun || 0, state.players[2].highRun || 0);
        p2Hr = Math.max(state.players[1].highRun || 0, state.players[3].highRun || 0);
        p1InningsArr = extractTeamInnings(state.players[0], state.players[2], currentMatchInnings);
        p2InningsArr = extractTeamInnings(state.players[1], state.players[3], currentMatchInnings);
        p1CushionStart = state.players[0].cushionStartInning || state.players[2].cushionStartInning || 0;
        p2CushionStart = state.players[1].cushionStartInning || state.players[3].cushionStartInning || 0;

        let teamAMade = (state.players[0].cushionsMade || 0) + (state.players[2].cushionsMade || 0);
        let teamBMade = (state.players[1].cushionsMade || 0) + (state.players[3].cushionsMade || 0);
        let p1Done = !isUnlimited && !isInningLimitReached && (s1 >= p1Target) && (totalCushions === 0 || teamAMade >= totalCushions);
        let p2Done = !isUnlimited && !isInningLimitReached && (s2 >= p2Target) && (totalCushions === 0 || teamBMade >= totalCushions);

        if (p1Done && !p2Done) matchWinner = p1Name;
        else if (p2Done && !p1Done) matchWinner = p2Name;
        else if (isUnlimited) {
            if (s1 > s2) matchWinner = p1Name;
            else if (s2 > s1) matchWinner = p2Name;
        } else {
            let pct1 = (s1 / Math.max(0.1, p1Hc / 10)) * 100;
            let pct2 = (s2 / Math.max(0.1, p2Hc / 10)) * 100;
            if (Math.abs(pct1 - pct2) > 1e-6) matchWinner = pct1 > pct2 ? p1Name : p2Name;
        }

        const openingTurnNum = parseInt(state.openingTurn, 10) || 1;
        firstAttacker = (openingTurnNum === 2 || openingTurnNum === 4) ? p2Name : p1Name;
        firstAttackerId = null;
    } else if (state.players.length > 2) {
        let ranked = state.players.map((pl, idx) => {
            let hc = (pl.handicap && pl.handicap > 0) ? pl.handicap : ((pl.target || 10) * 10);
            let target = Math.max(1, pl.target || 1);
            let confirmedRank = (pl.rank && pl.rank > 0) ? pl.rank : 999;
            let completed = !isUnlimited && ((confirmedRank < 999) || (!isInningLimitReached && (pl.score >= target) && (totalCushions === 0 || (pl.cushionsMade || 0) >= totalCushions)));
            let denom = isFixedTarget ? target : Math.max(0.1, hc / 10);
            let pct = isUnlimited ? pl.score : ((pl.score / denom) * 100);
            return { pl, idx, confirmedRank, completed, pct };
        }).sort((a, b) => {
            if (a.confirmedRank !== b.confirmedRank) return a.confirmedRank - b.confirmedRank;
            if (a.completed !== b.completed) return a.completed ? -1 : 1;
            if (Math.abs(b.pct - a.pct) > 1e-6) return b.pct - a.pct;
            return b.pl.score - a.pl.score;
        });

        // 3인·4인 개인전: 확정된 순위(1등, 2등, 3등, 4등) 순서대로 모든 참가자 상세 기록 및 player_id 보존
        participants = ranked.map((item, rIdx) => {
            let pInns = Math.max(1, item.pl.inningsCount || currentMatchInnings);
            let pHc = (item.pl.handicap && item.pl.handicap > 0) ? item.pl.handicap : ((item.pl.target || 10) * 10);
            return {
                player_id: resolvePid(item.pl),
                rank: rIdx + 1,
                name: item.pl.name,
                handicap: pHc,
                score: item.pl.score || 0,
                inningsCount: pInns,
                inningsBreakdown: extractPlayerInnings(item.pl, pInns),
                highRun: item.pl.highRun || 0,
                cushionStartInning: item.pl.cushionStartInning || 0
            };
        });

        let top = ranked[0], second = ranked[1] || ranked[0];
        p1Name = top.pl.name;
        p1Id = resolvePid(top.pl);
        p2Name = state.players.length === 3 ? `${second.pl.name} 외 1명` : `${second.pl.name} 외 ${state.players.length - 2}명`;
        p2Id = null;
        s1 = top.pl.score; s2 = second.pl.score;
        p1Target = isUnlimited ? Math.max(1, s1) : top.pl.target;
        p2Target = isUnlimited ? Math.max(1, s2) : second.pl.target;
        p1Hc = (top.pl.handicap && top.pl.handicap > 0) ? top.pl.handicap : ((top.pl.target || 10) * 10);
        p2Hc = (second.pl.handicap && second.pl.handicap > 0) ? second.pl.handicap : ((second.pl.target || 10) * 10);
        p1Avg = (s1 / Math.max(1, top.pl.inningsCount)).toFixed(3); p2Avg = (s2 / Math.max(1, second.pl.inningsCount)).toFixed(3);
        p1Hr = top.pl.highRun || 0; p2Hr = second.pl.highRun || 0;
        p1InningsArr = extractPlayerInnings(top.pl, currentMatchInnings);
        p2InningsArr = extractPlayerInnings(second.pl, currentMatchInnings);
        p1CushionStart = top.pl.cushionStartInning || 0; p2CushionStart = second.pl.cushionStartInning || 0;
        if (top.confirmedRank === 1 || top.completed || (top.pct - second.pct) > 1e-6) {
            matchWinner = p1Name;
            winnerId = p1Id;
        }

        const openingIdx = Math.max(0, Math.min(state.players.length - 1, (parseInt(state.openingTurn, 10) || 1) - 1));
        const openingPl = state.players[openingIdx] || state.players[0];
        firstAttacker = openingPl ? openingPl.name : p1Name;
        firstAttackerId = openingPl ? resolvePid(openingPl) : p1Id;
    } else {
        let p1 = state.players[0] || {name:'', handicap: 100, target: 10, score:0, highRun: 0, inningsCount: 1, cushionStartInning: 0};
        let p2 = state.players[1] || {name:'', handicap: 100, target: 10, score:0, highRun: 0, inningsCount: 1, cushionStartInning: 0};
        p1Name = p1.name; p2Name = p2.name; s1 = p1.score; s2 = p2.score;
        p1Id = resolvePid(p1); p2Id = resolvePid(p2);
        p1Target = isUnlimited ? Math.max(1, s1) : p1.target;
        p2Target = isUnlimited ? Math.max(1, s2) : p2.target;
        p1Hc = (p1.handicap && p1.handicap > 0) ? p1.handicap : ((p1.target || 10) * 10);
        p2Hc = (p2.handicap && p2.handicap > 0) ? p2.handicap : ((p2.target || 10) * 10);
        p1Avg = (s1 / Math.max(1, p1.inningsCount)).toFixed(3); p2Avg = (s2 / Math.max(1, p2.inningsCount)).toFixed(3);
        p1Hr = p1.highRun || 0; p2Hr = p2.highRun || 0;
        p1InningsArr = extractPlayerInnings(p1, currentMatchInnings);
        p2InningsArr = extractPlayerInnings(p2, currentMatchInnings);
        p1CushionStart = p1.cushionStartInning || 0; p2CushionStart = p2.cushionStartInning || 0;

        let p1Done = !isUnlimited && !isInningLimitReached && (s1 >= p1Target) && (totalCushions === 0 || (p1.cushionsMade || 0) >= totalCushions);
        let p2Done = !isUnlimited && !isInningLimitReached && (s2 >= p2Target) && (totalCushions === 0 || (p2.cushionsMade || 0) >= totalCushions);

        if (p1Done && !p2Done) matchWinner = p1Name;
        else if (p2Done && !p1Done) matchWinner = p2Name;
        else if (isUnlimited || isFixedTarget) {
            if (s1 > s2) matchWinner = p1Name;
            else if (s2 > s1) matchWinner = p2Name;
        } else {
            let pct1 = (s1 / Math.max(0.1, p1Hc / 10)) * 100;
            let pct2 = (s2 / Math.max(0.1, p2Hc / 10)) * 100;
            if (Math.abs(pct1 - pct2) > 1e-6) matchWinner = pct1 > pct2 ? p1Name : p2Name;
        }

        if (matchWinner === p1Name) winnerId = p1Id;
        else if (matchWinner === p2Name) winnerId = p2Id;

        const openingIdx = Math.max(0, Math.min((state.players.length || 1) - 1, (parseInt(state.openingTurn, 10) || 1) - 1));
        const openingPl = state.players[openingIdx] || p1;
        firstAttacker = openingPl ? openingPl.name : p1Name;
        firstAttackerId = openingPl ? resolvePid(openingPl) : p1Id;
    }

    return {
        p1Name, p2Name, p1Id, p2Id, winnerId, firstAttacker, firstAttackerId,
        score1: s1, score2: s2, p1Target, p2Target, p1Hc, p2Hc,
        p1Avg, p2Avg, p1Hr, p2Hr, p1InningsArr, p2InningsArr, p1CushionStart, p2CushionStart,
        matchWinner, innings: currentMatchInnings, gameRule, participants
    };
}

// 토너먼트 대회 경기 시작 전 좌·우 자리 교대를 수행하더라도 대진표 원래 슬롯(p1 / p2) 기준 점수를 정확히 매핑
function resolveBracketAlignedScores(state, result) {
    if (!state || !Array.isArray(state.players) || state.players.length < 2) {
        return { bracketScore1: result.score1, bracketScore2: result.score2 };
    }

    const pSlot0 = state.players.find(p => p && p.bracketSlot === 0);
    const pSlot1 = state.players.find(p => p && p.bracketSlot === 1);
    if (pSlot0 && pSlot1) {
        return {
            bracketScore1: Number(pSlot0.score) || 0,
            bracketScore2: Number(pSlot1.score) || 0
        };
    }

    if (state.tournamentBracketP1 && state.tournamentBracketP2) {
        const p1BaseName = (typeof parseNameHandicap === 'function')
            ? parseNameHandicap(state.tournamentBracketP1).name
            : state.tournamentBracketP1;
        const p2BaseName = (typeof parseNameHandicap === 'function')
            ? parseNameHandicap(state.tournamentBracketP2).name
            : state.tournamentBracketP2;

        const foundP1 = state.players.find(p =>
            p && (`${p.name}(${p.handicap})` === state.tournamentBracketP1 || p.name === p1BaseName)
        );
        const foundP2 = state.players.find(p =>
            p && p !== foundP1 && (`${p.name}(${p.handicap})` === state.tournamentBracketP2 || p.name === p2BaseName)
        );
        if (foundP1 && foundP2) {
            return {
                bracketScore1: Number(foundP1.score) || 0,
                bracketScore2: Number(foundP2.score) || 0
            };
        }
    }

    return { bracketScore1: result.score1, bracketScore2: result.score2 };
}

// =========================================================================
// 5. 경기 마지막 화면 자동 캡쳐 (PNG 다운로드), 경기 상태 초기화 및 결과 저장
// =========================================================================

function _sanitizeCaptureFilePart(str) {
    return String(str || '')
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
}

function captureAndDownloadFinalScoreboardScreen(resultObj, clubName, tableNo) {
    if (window.isSimulationMode) return Promise.resolve(false);

    const scoreModal = document.getElementById('scoreModal');
    if (!scoreModal || scoreModal.style.display === 'none') {
        return Promise.resolve(false);
    }

    // 캡쳐 전 최종 점수·순위 배지가 점수판 화면에 반영되도록 1회 갱신
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }

    const targetEl = scoreModal.querySelector('.pro-sb-shell') || document.getElementById('sbPlayersGrid') || scoreModal;
    if (!targetEl || typeof html2canvas !== 'function') {
        return Promise.resolve(false);
    }

    // 캡쳐 순간 방해가 되는 인라인 알림/드로어 임시 숨김
    const hiddenTemp = [];
    ['sbDrawerOverlay', 'sbCloseConfirmOverlay', 'proStartRequiredNotice', 'proWrongTurnNotice'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.style.display !== 'none') {
            hiddenTemp.push({ el, prev: el.style.display });
            el.style.display = 'none';
        }
    });

    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const dateStamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    const clubPart = _sanitizeCaptureFilePart(clubName || '대회');
    const tablePart = tableNo ? `${tableNo}번대` : '점수판';
    const p1Part = _sanitizeCaptureFilePart(resultObj?.p1Name || '선수1');
    const p2Part = _sanitizeCaptureFilePart(resultObj?.p2Name || '선수2');
    const filename = `경기종료화면_${clubPart}_${tablePart}_${p1Part}_vs_${p2Part}_${dateStamp}.png`;

    const capturePromise = new Promise((resolve) => {
        requestAnimationFrame(() => {
            html2canvas(targetEl, {
                backgroundColor: '#0b0e14',
                scale: Math.min(2, window.devicePixelRatio || 1.5),
                useCORS: true,
                logging: false
            }).then((canvas) => {
                try {
                    if (canvas.toBlob) {
                        canvas.toBlob((blob) => {
                            if (blob) {
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = filename;
                                document.body.appendChild(a);
                                a.click();
                                a.remove();
                                setTimeout(() => URL.revokeObjectURL(url), 4000);
                            }
                            resolve(true);
                        }, 'image/png');
                    } else {
                        const dataUrl = canvas.toDataURL('image/png');
                        const a = document.createElement('a');
                        a.href = dataUrl;
                        a.download = filename;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        resolve(true);
                    }
                } catch (err) {
                    console.warn('마지막 화면 이미지 저장 실패:', err);
                    resolve(false);
                }
            }).catch((err) => {
                console.warn('html2canvas 캡쳐 실패:', err);
                resolve(false);
            }).finally(() => {
                hiddenTemp.forEach(({ el, prev }) => {
                    el.style.display = prev;
                });
            });
        });
    });

    // 네트워크/렌더링 지연으로 경기 저장이 막히지 않도록 최대 3초 타임아웃 보장
    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(false), 3000));
    return Promise.race([capturePromise, timeoutPromise]);
}

// 점수판 UI의 상태를 초기 게임 시작 대기 화면으로 초기화하여 모달을 유지합니다.
function resetMatchStateForNextGame() {
    sbState.matchFinished = false;
    sbState.isMatchStarted = false;
    sbState.bankingCompleted = false;
    sbState.inning = 1;
    sbState.turn = 1;
    sbState.openingTurn = 1;
    sbState.actionHistory = [];
    sbState.inningHistoryStack = [];
    proMatchElapsedSeconds = 0;
    sbState.limitReached = false;

    const customCfg = typeof getActiveCustomRuleConfig === 'function' ? getActiveCustomRuleConfig() : null;
    if (Array.isArray(sbState.players)) {
        sbState.players.forEach((p) => {
            p.score = 0;
            p.inningsCount = 0;
            p.currentInningRun = 0;
            p.highRun = 0;
            p.history = [];
            p.finishing = false;
            p.cushionsMade = 0;
            p.cushionStartInning = 0;
            p.rank = 0;
            p.elapsedSeconds = 0;
            p.timeExtensionsRemaining = customCfg ? (parseInt(customCfg.time_ext_count, 10) || 0) : 0;
            delete p.bracketSlot;
        });
    }

    if (typeof enforceMultiPlayerBallOrder === 'function') {
        enforceMultiPlayerBallOrder();
    }

    // 2인전·팀전에서 이전 경기 공 색상 교대 상태가 남아 있더라도 흰색 공 선수가 선공이 되도록 턴 정렬
    if (Array.isArray(sbState.players) && sbState.players.length > 0) {
        const isMultiIndiv = (typeof isMultiIndividualGame === 'function') && isMultiIndividualGame();
        const whiteIdx = !isMultiIndiv ? sbState.players.findIndex(p => p && p.ball === 'white') : 0;
        const starterTurn = whiteIdx >= 0 ? (whiteIdx + 1) : 1;
        sbState.turn = starterTurn;
        sbState.openingTurn = starterTurn;
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx + 1 === starterTurn) ? 1 : 0;
        });
    }

    // 연결된 대진표 인덱스 및 슬롯 정보 초기화 (다음 경기는 일반 공식/친선전으로 전환됨)
    currentRIdx = null;
    currentMIdx = null;
    sbState.isTournamentTableMatch = false;
    sbState.tournamentRoundLabel = '';
    sbState.tournamentClubName = '';
    sbState.tournamentBracketP1 = '';
    sbState.tournamentBracketP2 = '';

    const anyGuest = Array.isArray(sbState.players) && sbState.players.some(pl => Boolean(pl && pl.isGuest));
    sbState.matchType = anyGuest ? 'friendly' : 'official';

    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}

function _presentPostMatchModals(autoLogoutImmediately, shouldShowScorecard, scorecardData) {
    if (autoLogoutImmediately) {
        if (typeof executeAutoLogout === 'function') executeAutoLogout();
        return;
    }
    if (shouldShowScorecard && typeof openScorecardModal === 'function' && scorecardData) {
        openScorecardModal(scorecardData, { triggerAutoLogoutOnClose: true });
    } else if (typeof startAutoLogoutCountdown === 'function') {
        startAutoLogoutCountdown(30);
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
            { name: result.p1Name, target: result.p1Target, score: result.score1, avg: result.p1Avg, hr: result.p1Hr, cushionStart: result.p1CushionStart, isWinner: result.matchWinner === result.p1Name },
            { name: result.p2Name, target: result.p2Target, score: result.score2, avg: result.p2Avg, hr: result.p2Hr, cushionStart: result.p2CushionStart, isWinner: result.matchWinner === result.p2Name }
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
            isWinner: result.matchWinner === p.name
        }));
    } else {
        playersArr = [
            { name: result.p1Name, target: result.p1Target, score: result.score1, avg: result.p1Avg, hr: result.p1Hr, cushionStart: result.p1CushionStart, isWinner: result.matchWinner === result.p1Name },
            { name: result.p2Name, target: result.p2Target, score: result.score2, avg: result.p2Avg, hr: result.p2Hr, cushionStart: result.p2CushionStart, isWinner: result.matchWinner === result.p2Name }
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
                    first_attacker: result.firstAttacker
                })
            })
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
                    first_attacker: result.firstAttacker
                })
            })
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