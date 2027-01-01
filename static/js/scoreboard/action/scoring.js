// static/js/scoreboard/action/scoring.js
// [분할] 원본: static/js/scoreboard_engine_action.js (L300–L489) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: voice/inning-run/rank-completion helpers

// =========================================================================
// 2. 연속 득점 카운팅 및 사용자 정의 경기방식 음성 메시지 헬퍼
// =========================================================================

// 마지막 10점 경고 상태 (2027-01-01): 선수/팀별 warnedLast10 플래그를
// sbState에 두어 세션(로컬+서버 스냅샷)에 함께 저장된다. 남은 점수가
// 10 이하로 처음 들어올 때 한 번만 경고하고, 12를 초과해 다시 벌어질
// 때만 재장전(hysteresis)한다. 10↔11을 오가도 반복 경고하지 않는다.
function __last10GroupPlayers(curPlayer) {
    const players = (typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players))
        ? sbState.players : [];
    const idx = players.indexOf(curPlayer);
    if (idx < 0) return curPlayer ? [curPlayer] : [];
    if (sbState.gameRule === 'team_2v2_special' && players.length === 4) {
        return (idx % 2 === 0) ? [players[0], players[2]] : [players[1], players[3]];
    }
    return [curPlayer];
}

function __persistLast10WarnedState() {
    if (window.isSimulationMode) return;
    if (typeof saveSession === 'function'
        && typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players)
        && sbState.players.length > 0) {
        saveSession();
    }
}

// 반환값: 이번에 경고해야 하면 true. 플래그가 바뀔 때만 세션을 저장한다.
function updateLast10WarnedState(curPlayer, leftScore) {
    const group = __last10GroupPlayers(curPlayer);
    if (!group.length || !Number.isFinite(leftScore)) return false;
    if (leftScore > 12) {
        if (group.some(p => p.warnedLast10)) {
            group.forEach(p => { p.warnedLast10 = false; });
            __persistLast10WarnedState();
        }
        return false;
    }
    if (leftScore <= 10 && leftScore > 0) {
        if (group.some(p => p.warnedLast10)) {
            // 팀원 간 플래그 동기화만 맞춘다 (이미 경고한 것으로 본다).
            if (group.some(p => !p.warnedLast10)) {
                group.forEach(p => { p.warnedLast10 = true; });
                __persistLast10WarnedState();
            }
            return false;
        }
        group.forEach(p => { p.warnedLast10 = true; });
        __persistLast10WarnedState();
        return true;
    }
    return false;
}

// 파울·취소·원격 보정처럼 득점 안내를 거치지 않는 변화에서도 재장전이
// 되도록, UI 갱신 때마다 남은 점수 12 초과인 선수/팀만 재장전한다.
function refreshLast10WarnedFlags() {
    if (typeof sbState === 'undefined' || !sbState || !Array.isArray(sbState.players)) return;
    const players = sbState.players;
    if (sbState.gameRule === 'team_2v2_special' && players.length === 4) {
        [[0, 2], [1, 3]].forEach(([a, b]) => {
            const left = (players[a].target + players[b].target) - (players[a].score + players[b].score);
            if (left > 12) updateLast10WarnedState(players[a], left);
        });
        return;
    }
    players.forEach(p => {
        const left = (parseInt(p.target, 10) || 0) - (parseInt(p.score, 10) || 0);
        if (left > 12) updateLast10WarnedState(p, left);
    });
}
window.updateLast10WarnedState = updateLast10WarnedState;
window.refreshLast10WarnedFlags = refreshLast10WarnedFlags;

function buildScoreVoiceAnnouncement(curPlayer, totalScoreAfterGain, leftScore, customCfg) {
    const streakCount = Math.max(1, curPlayer.currentInningRun || 1);

    if (!customCfg) {
        if (leftScore <= 3 && leftScore > 0) {
            return `${streakCount}점 득점하셨습니다. 남은 점수 ${leftScore}점!`;
        }
        return `${streakCount}점 득점하셨습니다.`;
    }

    // 1. 마지막 10점 알림 옵션 (정확히 10에서만 울리던 것을 진입 시 1회로)
    if (customCfg.warn_last_10 && updateLast10WarnedState(curPlayer, leftScore)) {
        return `${streakCount}점 득점하셨습니다. 마지막 10점 남았습니다!`;
    }
    if (!customCfg.warn_last_10 && leftScore > 12) {
        updateLast10WarnedState(curPlayer, leftScore);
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

// 유효 이닝 기준 재계산 (2027-01-02): 취소·보정으로 지운 득점은
// 현이닝·하이런에서 상쇄한다. 하단 마이너스(-1)와 음수 보정(adjust)은
// 원래 득점을 취소한 것으로 보고 같은 이닝 득점부터, 보정은 이전
// 이닝 득점까지 거슬러 상쇄한다. 양수 보정은 득점이 아니므로 넣지
// 않는다. 이전 이닝 최고 기록은 현재 이닝 취소로 내려가지 않는다.
function __validRunStats(player) {
    const segments = [0]; // 이닝별 유효 득점
    let current = 0;       // 현재 이닝 유효 연속득점
    let broken = false;    // 쿠션 파울 등으로 연속이 끊긴 상태
    const history = (player && Array.isArray(player.history)) ? player.history : [];
    for (const item of history) {
        if (typeof item === 'object' && item !== null) {
            if (item.type === 'turn_end') {
                segments.push(0); current = 0; broken = false; continue;
            }
            if (item.type === 'cushion') continue;
            if (item.type === 'cushion_foul') { current = 0; broken = true; continue; }
            if (item.type === 'adjust') {
                let cancel = -(Number(item.val) || 0);
                if (cancel > 0) {
                    // 현재 이닝부터 이전 이닝 순으로 원래 득점 상쇄
                    for (let i = segments.length - 1; i >= 0 && cancel > 0; i--) {
                        const take = Math.min(segments[i], cancel);
                        segments[i] -= take; cancel -= take;
                        if (i === segments.length - 1) current = Math.max(0, current - take);
                    }
                }
                continue;
            }
            const pts = Number(item.val) || 0;
            if (pts > 0) {
                segments[segments.length - 1] += pts;
                current = broken ? pts : current + pts; broken = false;
            } else if (pts < 0) {
                // 마무리 해제 파울 등: 연속은 끊기되 이닝 유효 득점은 차감
                segments[segments.length - 1] = Math.max(0, segments[segments.length - 1] + pts);
                current = 0; broken = true;
            }
        } else if (typeof item === 'number') {
            if (item > 0) {
                segments[segments.length - 1] += item;
                current = broken ? item : current + item; broken = false;
            } else if (item < 0) {
                // 하단 마이너스: 득점 취소/파울 차감으로 유효 득점 상쇄
                segments[segments.length - 1] = Math.max(0, segments[segments.length - 1] + item);
                current = Math.max(0, current + item);
            }
        }
    }
    return { current, high: Math.max(0, ...segments) };
}

function recalculateCurrentInningRun(player) {
    if (!player) return;
    player.currentInningRun = __validRunStats(player).current;
}

function recalculateHighRun(player) {
    if (!player) return;
    player.highRun = __validRunStats(player).high;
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
        const limit = parseInt(sbState.inningLimit, 10) || 100;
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
