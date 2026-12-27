// static/js/scoreboard/action/turn.js
// [분할] 원본: static/js/scoreboard_engine_action.js (L1–L299) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: turn/click helpers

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
    // [▶ 시작] 버튼으로 시작한 경기는 흰공이 이미 터치된 상태로 본다.
    // 초구 무득점 시 노란공을 바로 터치해 턴을 넘길 수 있어야 한다.
    if (sbState.openingTouchDone) return false;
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
        let limit = parseInt(sbState.inningLimit, 10) || 100;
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

    // 턴 취소 후에는 전체 기록 기준으로 연속득점/하이런을 다시 계산해
    // 취소된 득점이 하이런에 남지 않게 한다.
    (sbState.players || []).forEach(p => {
        if (typeof recalculateCurrentInningRun === 'function') recalculateCurrentInningRun(p);
        if (typeof recalculateHighRun === 'function') recalculateHighRun(p);
    });
    enforceMultiPlayerBallOrder();
    recordAction('턴 교체 취소');
    speak('턴 취소');
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    if (typeof resetShotClock === 'function' && !window.isSimulationMode) resetShotClock();
}
