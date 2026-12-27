// static/js/scoreboard/action/add-score.js
// [분할] 원본: static/js/scoreboard_engine_action.js (L490–L805) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: addScore/undo/history modal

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

            // 이미 마무리 쿠션(3C)을 달성한 상태(완료 상태인데 승리 판정이 안 된 경우 포함)면
            // 추가 터치로 점수를 올리지 않고 아래 승리 판정으로 그대로 진행한다.
            let actualCushionGain = Math.min(pts, remainingCushions);
            if (actualCushionGain > 0) {
                cur.cushionsMade = (cur.cushionsMade || 0) + actualCushionGain;
                cur.history.push({ type: 'cushion', val: actualCushionGain });
            }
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
                // 팀전: 본인 몫이 0이어도 팀 합계에서 1개를 차감한다(동료 몫 차감).
                // 취소 시 정확히 되돌릴 수 있도록 차감된 선수를 기록한다.
                let deductedPlayer = cur;
                if ((cur.cushionsMade || 0) <= 0 && isTeamGame) {
                    deductedPlayer = tPlayers.find(p => (p.cushionsMade || 0) > 0) || cur;
                }
                deductedPlayer.cushionsMade = Math.max(0, (deductedPlayer.cushionsMade || 0) - 1);
                cur.history.push({ type: 'cushion_foul', val: -1, deductedFrom: sbState.players.indexOf(deductedPlayer) });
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
    // 연속득점은 실제 연속 성공 기준: 파울(0점 하한선 포함)이 끼면 끊긴다.
    cur.currentInningRun = actualPts > 0 ? (cur.currentInningRun || 0) + actualPts : 0;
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
            const restorePlayer = (typeof lastAction.deductedFrom === 'number' && sbState.players[lastAction.deductedFrom])
                ? sbState.players[lastAction.deductedFrom] : cur;
            restorePlayer.cushionsMade = (restorePlayer.cushionsMade || 0) + 1;
        } else if (lastAction.type === 'adjust') {
            cur.score -= (Number(lastAction.val) || 0);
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

    // 오입력 후 턴이 이미 넘어간 경우: 현재 선수가 아직 아무것도 하지 않았으면
    // 턴교체 스냅샷을 되돌려 직전 선수의 마지막 득점까지 한 번에 취소한다.
    // (턴취소 후 점수취소를 또 눌러야 하이런이 내려가던 문제 방지)
    while (cur && !_hasPlayerActedInCurrentTurn(cur)
        && sbState.inningHistoryStack && sbState.inningHistoryStack.length > 0) {
        const topSnap = sbState.inningHistoryStack[sbState.inningHistoryStack.length - 1];
        if (!topSnap || topSnap.isRankConfirmSnapshot) break;
        const restored = sbState.inningHistoryStack.pop();
        sbState.turn = restored.turn;
        sbState.inning = restored.inning;
        sbState.players = restored.players;
        sbState.matchFinished = false;
        sbState.limitReached = false;
        cur = sbState.players[sbState.turn - 1];
    }

    if (!cur || !cur.history || !cur.history.length) {
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        return;
    }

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
