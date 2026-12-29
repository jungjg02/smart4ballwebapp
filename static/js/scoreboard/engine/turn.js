// static/js/scoreboard/engine/turn.js
// [분할] 원본: static/js/scoreboard_engine_core.js (L134–L372) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: turn advance + pro clock control

// 시간 제한과 이닝 제한이 동시에 걸렸는지 확인 (2026-12-29)
// 둘 다 걸렸으면 제한을 무시하고 계속 진행할지(턴 넘기기) 확인창으로 묻는다.
// 한쪽만 걸린 경우는 기존 동작(자동 판정 종료)을 그대로 유지한다.
function bothMatchLimitsReached() {
    const inningLimit = parseInt(sbState.inningLimit, 10) || 0;
    // 무제한 이닝(0)도 100이닝 안전 상한을 이닝 제한으로 본다:
    // 시간 제한과 겹치면 확인창 없이 자동 종료되지 않는다 (2026-12-29)
    const effectiveInningLimit = inningLimit > 0 ? inningLimit : 100;
    if (sbState.inning < effectiveInningLimit) return false;
    const timeLimitSec = (typeof getActiveMatchTimeLimitSec === 'function') ? getActiveMatchTimeLimitSec() : 0;
    return timeLimitSec > 0 && proMatchElapsedSeconds >= timeLimitSec;
}
// 계속진행 선택은 무기한이 아니라 20이닝 단위 연장이다. 연장 구간이 끝나면
// (시간 제한은 이미 지난 상태이므로) 다시 묻고, 취소하면 점수 판정 종료한다.
// 안전 상한 없이 무한히 이어지는 경로를 없애기 위함 (2026-12-29)
const BOTH_LIMITS_EXTEND_INNINGS = 20;
function bothLimitsCurrentlyIgnored() {
    return Boolean(sbState.bothLimitsIgnored)
        && sbState.inning < (parseInt(sbState.bothLimitsIgnoredUntilInning, 10) || 0);
}
function confirmContinueDespiteBothLimits() {
    if (bothLimitsCurrentlyIgnored()) return true;
    if (!bothMatchLimitsReached()) return false;
    const ok = (typeof confirm === 'function')
        ? confirm('경기 시간 제한과 이닝 제한이 모두 도달했습니다.\n제한을 무시하고 ' + BOTH_LIMITS_EXTEND_INNINGS + '이닝 더 계속 진행하시겠습니까?\n[확인] 계속 진행(턴 넘기기) · [취소] 점수로 판정 종료')
        : false;
    if (ok) {
        sbState.bothLimitsIgnored = true;
        sbState.bothLimitsIgnoredUntilInning = sbState.inning + BOTH_LIMITS_EXTEND_INNINGS;
        recordAction('시간·이닝 제한 동시 도달 - 제한 무시하고 ' + BOTH_LIMITS_EXTEND_INNINGS + '이닝 계속 진행 선택');
    }
    return ok;
}
window.bothMatchLimitsReached = bothMatchLimitsReached;
window.bothLimitsCurrentlyIgnored = bothLimitsCurrentlyIgnored;
window.confirmContinueDespiteBothLimits = confirmContinueDespiteBothLimits;

// 현재 턴에서 순위 미확정(rank === 0)인 다음 선수를 찾아 턴/이닝을 진행하는 공통 헬퍼
function advanceTurnToNextActivePlayer() {
    const totalCount = sbState.players.length;
    const curIdx = sbState.turn - 1;
    const openingIdx = Math.max(0, Math.min(totalCount - 1, (parseInt(sbState.openingTurn, 10) || 1) - 1));
    let nextIdx = -1;
    let didWrapInning = false;

    for (let step = 1; step <= totalCount; step++) {
        const candIdx = (curIdx + step) % totalCount;
        if (!(sbState.players[candIdx].rank > 0)) {
            nextIdx = candIdx;
            const relCur = (curIdx - openingIdx + totalCount) % totalCount;
            const relNext = (candIdx - openingIdx + totalCount) % totalCount;
            didWrapInning = (relNext <= relCur);
            break;
        }
    }

    if (nextIdx === -1) {
        sbState.matchFinished = true;
        return { matchEndedByLimit: false, allRanked: true, nextPlayer: null, didWrapInning: false };
    }

    if (didWrapInning) {
        const limit = parseInt(sbState.inningLimit, 10) || 0;
        // 기본 무제한(0)이어도 수동 종료 외 경로를 보장하는 안전 상한(100이닝).
        const effectiveLimit = limit > 0 ? limit : 100;
        if (sbState.inning >= effectiveLimit && !confirmContinueDespiteBothLimits()) {
            assignRemainingRanksByPercentage();
            sbState.matchFinished = true;
            sbState.limitReached = true;
            return { matchEndedByLimit: true, allRanked: false, nextPlayer: null, didWrapInning: true };
        }
        sbState.inning++;
    }

    sbState.turn = nextIdx + 1;
    sbState.players[nextIdx].inningsCount++;
    enforceMultiPlayerBallOrder();

    return {
        matchEndedByLimit: false,
        allRanked: false,
        nextPlayer: sbState.players[nextIdx],
        didWrapInning
    };
}

// 3인 진행 중(활성 홀수 인원)에는 매 이닝 본인 공 색상(흰공↔노란공)을 교대하고,
// 1위 확정 후 잔여 2인(활성 짝수 인원) 진행 시에는 백구·황구 색상을 고정하여 이닝이 바뀌어도 공 색상이 변경되지 않도록 처리
function enforceMultiPlayerBallOrder() {
    if (!isMultiIndividualGame()) return;

    const currentInning = Math.max(1, parseInt(sbState.inning, 10) || 1);
    const activePlayers = [];

    sbState.players.forEach((p, idx) => {
        p.originalIndex = idx;
        if (p.rank === undefined) p.rank = 0;
        if (!(p.rank > 0)) {
            activePlayers.push(p);
        }
    });

    const activeCount = activePlayers.length;
    const isOddActive = (activeCount % 2 === 1);

    if (isOddActive) {
        const isEvenInning = (currentInning % 2 === 0);
        activePlayers.forEach((p, activeIdx) => {
            const baseWhite = (activeIdx % 2 === 0);
            const useWhite = isEvenInning ? !baseWhite : baseWhite;
            p.ball = useWhite ? 'white' : 'yellow';
        });
    } else if (activeCount === 2) {
        // 1위 확정 후 남은 2인전: 한 명은 백구, 한 명은 황구로 고정하고 이닝이 바뀌어도 색상 변경 안 함
        const firstBall = (activePlayers[0].ball === 'yellow') ? 'yellow' : 'white';
        activePlayers[0].ball = firstBall;
        activePlayers[1].ball = (firstBall === 'white') ? 'yellow' : 'white';
    } else {
        // 4인 초기 등 짝수 인원: 흰공·노란공 교차 배치 고정
        activePlayers.forEach((p, activeIdx) => {
            p.ball = (activeIdx % 2 === 0) ? 'white' : 'yellow';
        });
    }

    if (!sbState.isMatchStarted && !sbState.bankingCompleted && proMatchElapsedSeconds === 0) {
        sbState.turn = 1;
        sbState.openingTurn = 1;
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx === 0) ? 1 : 0;
        });
    }
}

function handleMatchTimeLimitReached() {
    if (sbState.matchFinished) return;
    if (confirmContinueDespiteBothLimits()) return;
    stopProMatchClock();
    if (typeof stopShotClock === 'function') stopShotClock();

    const limitSec = getActiveMatchTimeLimitSec();
    const limitMins = Math.max(1, Math.round(limitSec / 60));

    assignRemainingRanksByPercentage();
    sbState.matchFinished = true;
    sbState.limitReached = true;
    recordAction(`제한 시간(${limitMins}분) 종료 - 자동 판정 종료`);
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    speak(`${limitMins}분 경기 시간이 모두 종료되었습니다. 점수로 승자를 판정합니다.`);

    if (!finishSaveTimer) {
        finishSaveTimer = setTimeout(() => {
            finishSaveTimer = null;
            if (typeof saveAndFinish === 'function') saveAndFinish(false, true);
        }, 1200);
    }
}

function handle100BallTimeLimitReached() {
    handleMatchTimeLimitReached();
}

function startProMatchClock() {
    if (window.isSimulationMode) return;
    proMatchClockRunning = true;
    if (proMatchClockInterval) clearInterval(proMatchClockInterval);
    proMatchClockInterval = setInterval(() => {
        if (!proMatchClockRunning) return;
        if (typeof isGamePaused !== 'undefined' && isGamePaused) return;
        const scoreModal = document.getElementById('scoreModal');
        if (!scoreModal || scoreModal.style.display === 'none') {
            stopProMatchClock();
            return;
        }
        proMatchElapsedSeconds++;

        // 현재 공격 차례 선수의 개인 경기 시간(초) 누적
        const activePlayer = sbState.players ? sbState.players[sbState.turn - 1] : null;
        if (activePlayer && !(activePlayer.rank > 0)) {
            activePlayer.elapsedSeconds = (activePlayer.elapsedSeconds || 0) + 1;
            const pTimeEl = document.getElementById(`proPlayerTime_${sbState.turn}`);
            if (pTimeEl) {
                pTimeEl.innerText = `⏱ ${formatMatchClockMMSS(activePlayer.elapsedSeconds)}`;
            }
        }

        const timeLimitSec = getActiveMatchTimeLimitSec();
        const clockEl = document.getElementById('proMatchClock');
        if (clockEl) {
            clockEl.innerHTML = formatMatchClockHtmlByRule(proMatchElapsedSeconds);
            if (timeLimitSec > 0 && proMatchElapsedSeconds >= (timeLimitSec - 300)) {
                clockEl.style.color = '#ff5252';
            }
        }

        if (timeLimitSec > 0 && proMatchElapsedSeconds >= timeLimitSec && !bothLimitsCurrentlyIgnored()) {
            handleMatchTimeLimitReached();
        }
    }, 1000);
    if (typeof syncProClockButtonUI === 'function') syncProClockButtonUI();
}

function stopProMatchClock() {
    proMatchClockRunning = false;
    if (proMatchClockInterval) {
        clearInterval(proMatchClockInterval);
        proMatchClockInterval = null;
    }
    if (typeof syncProClockButtonUI === 'function') syncProClockButtonUI();
}

// 게임 시작 제어판의 [▶ 시작] 버튼 클릭 시 경기 개시 또는 재개
function toggleProMatchClock() {
    if (!sbState.isMatchStarted) {
        const isResuming = Boolean(sbState.bankingCompleted || proMatchElapsedSeconds > 0);
        if (!isResuming) {
            enforceMultiPlayerBallOrder();
            proMatchElapsedSeconds = 0;
            // 2인전·팀전에서도 흰색 공 선수가 항상 1이닝 선공이 되도록 보장
            if (!isMultiIndividualGame() && Array.isArray(sbState.players) && sbState.players.length >= 2) {
                const whiteIdx = sbState.players.findIndex(p => p && p.ball === 'white');
                if (whiteIdx >= 0) {
                    sbState.turn = whiteIdx + 1;
                    sbState.openingTurn = whiteIdx + 1;
                    sbState.players.forEach((p, idx) => {
                        p.inningsCount = (idx === whiteIdx) ? 1 : 0;
                    });
                }
            }
        }
        sbState.isMatchStarted = true;
        sbState.bankingCompleted = true;
        // 시작 버튼을 누른 순간 흰공(선공)이 터치된 상태로 시작한다.
        if (!isResuming) sbState.openingTouchDone = true;
        recordAction(isResuming ? '경기 재개 ([▶ 시작] 버튼 클릭)' : '경기 시작 ([▶ 시작] 버튼 클릭)');
        startProMatchClock();
        if (typeof enableScreenWakeLock === 'function') enableScreenWakeLock();
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();

        if (isResuming) {
            speak('경기를 재개합니다.');
        } else {
            const timeLimitSec = getActiveMatchTimeLimitSec();
            if (timeLimitSec > 0) {
                const mins = Math.round(timeLimitSec / 60);
                speak(`${mins}분 제한 경기를 시작합니다.`);
            } else {
                speak('경기를 시작합니다.');
            }
        }
        if (typeof resetShotClock === 'function') resetShotClock();
        return;
    }

    toggleProClockPauseResume();
}

// 경기 진행 중 제어판의 [⏸ 일시정지] / [▶ 계속] 버튼: 화면을 유지한 채 시간만 일시정지·재개
function toggleProClockPauseResume() {
    if (proMatchClockRunning) {
        stopProMatchClock();
        if (typeof stopShotClock === 'function') stopShotClock();
        recordAction('경기 시간 일시 정지');
        speak('경기 시간을 일시 정지했습니다.');
    } else {
        startProMatchClock();
        if (typeof enableScreenWakeLock === 'function') enableScreenWakeLock();
        recordAction('경기 시간 재개');
        speak('경기 시간을 재개합니다.');
        if (typeof resetShotClock === 'function') resetShotClock();
    }
}

// 경기 진행 중 제어판의 [⏹ 정지] 버튼: 시간을 멈추고 이전 화면인 게임 시작 제어판으로 복귀
function stopMatchToStartControlPanel() {
    sbState.isMatchStarted = false;
    stopProMatchClock();
    if (typeof stopShotClock === 'function') stopShotClock();
    recordAction('경기 정지 - 게임 시작 제어판으로 복귀');
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    speak('경기를 정지하고 시작 제어판으로 돌아갑니다.');
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.toggleProClockPauseResume = toggleProClockPauseResume;
window.stopMatchToStartControlPanel = stopMatchToStartControlPanel;
