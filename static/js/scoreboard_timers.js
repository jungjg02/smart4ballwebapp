// static/js/scoreboard_timers.js
// 샷클락 제한시간 타이머(일반/마무리 제한시간 분리, 10초전·5초전·만료 알림 ON/OFF, 만료 시 타이머 자동 정리, 제한시간 연장 기능), 경기 중 미조작 방치 감지(설정 시간 연동), 식사/휴식 일시정지 시간 조절, 경기 종료 후 자동 로그아웃 전담 모듈

let shotClockLimit = 25; // 기본 제한시간(초) - 0: 미사용, 20, 25, 30, 40 등
let currentShotClock = 25;
let shotClockInterval = null;
let shotClockWarned10 = false;
let shotClockWarned5 = false;
let shotClockExpiredWarned = false;

// 경기 일시 정지(식사/휴식) 및 방치 감지 변수
let isGamePaused = false;
let pauseCountdownInterval = null;
let pauseSecondsRemaining = 3600; // 기본 60분(3600초)
let lastMatchActivityAt = Date.now();
let matchInactivityInterval = null;

// 경기 중 미조작 시 경고창 팝업 및 자동 종료 카운트다운
let matchIdleCountdownInterval = null;
let matchIdleSecondsRemaining = 60;

// 경기 종료 후 자동 로그아웃 타이머 변수
let autoLogoutInterval = null;
let autoLogoutSecondsRemaining = 30;

function getMatchIdleLimitMs() {
    const mins = (typeof currentInactivityMinutes !== 'undefined' && parseInt(currentInactivityMinutes) > 0)
        ? parseInt(currentInactivityMinutes)
        : 10;
    return mins * 60 * 1000;
}

// =========================================================================
// 1. 샷클락 타이머 (사용자 정의 경기방식의 마무리 제한시간 · 알림 · 연장 연동)
// =========================================================================

function getEffectiveShotClockLimit() {
    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);

    // 현재 공격 차례 선수가 마무리 쿠션 구간에 진입해 있는지 확인
    let isCurrentFinishing = false;
    if (typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players)) {
        if (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4) {
            const isTeamA = (sbState.turn === 1 || sbState.turn === 3);
            const tPlayers = isTeamA
                ? [sbState.players[0], sbState.players[2]]
                : [sbState.players[1], sbState.players[3]];
            isCurrentFinishing = Boolean(tPlayers[0]?.finishing || tPlayers[1]?.finishing);
        } else {
            const cur = sbState.players[sbState.turn - 1];
            isCurrentFinishing = Boolean(cur && cur.finishing);
        }
    }

    if (customCfg) {
        if (customCfg.shot_clock_enabled === false) {
            return 0;
        }
        if (isCurrentFinishing) {
            const finishSec = parseInt(customCfg.finish_shot_clock_sec, 10);
            if (!isNaN(finishSec) && finishSec > 0) {
                return finishSec;
            }
        }
        if (shotClockLimit && shotClockLimit > 0) {
            return parseInt(shotClockLimit, 10);
        }
        if (customCfg.shot_clock_enabled) {
            return Math.max(5, parseInt(customCfg.shot_clock_sec, 10) || 40);
        }
        return 0;
    }

    return parseInt(shotClockLimit, 10) || 0;
}

function updateShotClockExtensionButtonUI() {
    const extBtn = document.getElementById('btnShotClockExtend');
    if (!extBtn) return;

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);

    const maxExt = customCfg ? (parseInt(customCfg.time_ext_count, 10) || 0) : 0;
    const curPlayer = (typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players))
        ? sbState.players[sbState.turn - 1]
        : null;
    const remExt = curPlayer ? (parseInt(curPlayer.timeExtensionsRemaining, 10) || 0) : 0;

    if (maxExt > 0 && curPlayer && !(curPlayer.rank > 0)) {
        extBtn.style.display = 'inline-block';
        extBtn.innerText = `+연장(${remExt})`;
        extBtn.disabled = (remExt <= 0);
        extBtn.style.opacity = (remExt > 0) ? '1' : '0.45';
    } else {
        extBtn.style.display = 'none';
    }
}

function startShotClockCountdown(customCfg) {
    if (window.isSimulationMode || isGamePaused) return;
    stopShotClock();
    if (!currentShotClock || currentShotClock <= 0) return;

    const allowWarn10 = customCfg ? (customCfg.warn_10s !== false) : true;
    const allowWarn5 = customCfg ? (customCfg.warn_5s !== false) : false;
    const allowWarnExpired = customCfg ? (customCfg.warn_expired !== false) : true;

    shotClockInterval = setInterval(() => {
        if (currentShotClock > 0) {
            currentShotClock--;
            const display = document.getElementById('shotClockDisplay');
            if (display) {
                display.innerText = `${currentShotClock}초`;
                if (currentShotClock <= 10) {
                    display.style.color = '#f44336';
                } else {
                    display.style.color = 'var(--accent)';
                }
            }

            if (currentShotClock === 10 && allowWarn10 && !shotClockWarned10) {
                shotClockWarned10 = true;
                speak('10초 남았습니다.');
            }

            if (currentShotClock === 5 && allowWarn5 && !shotClockWarned5) {
                shotClockWarned5 = true;
                speak('5초 남았습니다.');
            }

            if (currentShotClock <= 0) {
                if (allowWarnExpired && !shotClockExpiredWarned) {
                    shotClockExpiredWarned = true;
                    speak('제한 시간이 초과되었습니다.');
                }
                stopShotClock();
            }
        } else {
            stopShotClock();
        }
    }, 1000);
}

function extendShotClock() {
    if (typeof ensureMatchStarted === 'function' && !ensureMatchStarted()) return;
    if (typeof sbState !== 'undefined' && sbState && sbState.matchFinished) return;

    const curPlayer = (typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players))
        ? sbState.players[sbState.turn - 1]
        : null;
    if (!curPlayer || curPlayer.rank > 0) return;

    const remExt = parseInt(curPlayer.timeExtensionsRemaining, 10) || 0;
    if (remExt <= 0) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('⚠️ 남은 제한시간 연장 횟수가 없습니다.', 2000);
        }
        speak('남은 시간 연장 횟수가 없습니다.');
        return;
    }

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);

    const addSec = getEffectiveShotClockLimit() || 40;
    curPlayer.timeExtensionsRemaining = remExt - 1;
    currentShotClock = (parseInt(currentShotClock, 10) || 0) + addSec;
    shotClockWarned10 = false;
    shotClockWarned5 = false;
    shotClockExpiredWarned = false;

    const display = document.getElementById('shotClockDisplay');
    if (display) {
        display.innerText = `${currentShotClock}초`;
        display.style.color = '#00e676';
    }

    // 0초 만료로 타이머가 이미 정지된 상태에서 연장한 경우 카운트다운 즉시 재시작
    if (!shotClockInterval && !isGamePaused && !window.isSimulationMode) {
        startShotClockCountdown(customCfg);
    }

    updateShotClockExtensionButtonUI();
    if (typeof recordAction === 'function') {
        recordAction(`${curPlayer.name} 제한시간 연장 사용 (+${addSec}초, 잔여 ${curPlayer.timeExtensionsRemaining}회)`);
    }
    if (typeof saveSession === 'function') saveSession();
    speak(`${curPlayer.name} 선수 시간 연장. ${addSec}초 추가되었습니다.`);
}

function stopShotClock() {
    if (shotClockInterval) {
        clearInterval(shotClockInterval);
        shotClockInterval = null;
    }
}

function resetShotClock() {
    if (window.isSimulationMode) return;
    // 일시 정지 상태에서는 샷클락이 돌지 않음
    if (isGamePaused) return;

    stopShotClock();
    shotClockWarned10 = false;
    shotClockWarned5 = false;
    shotClockExpiredWarned = false;

    // 조작이 발생했으므로 경기 중 방치 타이머 리셋
    resetMatchInactivityTimer();

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);

    if (customCfg && customCfg.shot_clock_enabled === false) {
        shotClockLimit = 0;
        currentShotClock = 0;
    }

    const badge = document.getElementById('shotClockBadge');
    const display = document.getElementById('shotClockDisplay');
    const selectEl = document.getElementById('sbTimerSelect');

    if (selectEl) {
        const strVal = String(parseInt(shotClockLimit, 10) || 0);
        if (!Array.from(selectEl.options).some(o => o.value === strVal)) {
            const opt = document.createElement('option');
            opt.value = strVal;
            opt.text = strVal === '0' ? '미사용' : `${strVal}초`;
            selectEl.appendChild(opt);
        }
        selectEl.value = strVal;
    }

    const effectiveLimit = getEffectiveShotClockLimit();
    if (!effectiveLimit || effectiveLimit <= 0) {
        if (badge) badge.style.display = 'none';
        return;
    }

    if (badge) badge.style.display = 'inline-flex';
    currentShotClock = effectiveLimit;

    if (display) {
        display.innerText = `${currentShotClock}초`;
        display.style.color = 'var(--accent)';
    }
    updateShotClockExtensionButtonUI();

    startShotClockCountdown(customCfg);
}

function changeSbTimer(val) {
    shotClockLimit = parseInt(val) || 0;
    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);
    if (customCfg) {
        customCfg.shot_clock_enabled = (shotClockLimit > 0);
        if (shotClockLimit > 0) {
            customCfg.shot_clock_sec = shotClockLimit;
        }
    }
    resetShotClock();
}

// =========================================================================
// 2. 경기 진행 중 미조작(설정 시간 방치) 감지 타이머
// =========================================================================

function resetMatchInactivityTimer() {
    lastMatchActivityAt = Date.now();

    const scoreModal = document.getElementById('scoreModal');
    if (!scoreModal || scoreModal.style.display !== 'flex') {
        stopMatchInactivityTimer();
        return;
    }

    if (!matchInactivityInterval) {
        matchInactivityInterval = setInterval(() => {
            const modalEl = document.getElementById('scoreModal');
            if (!modalEl || modalEl.style.display !== 'flex') {
                stopMatchInactivityTimer();
                return;
            }
            // 일시 정지 모드 중에는 휴식 타이머가 전담하며 방치 시간은 흐르지 않음
            if (isGamePaused) {
                lastMatchActivityAt = Date.now();
                return;
            }
            const overlay = document.getElementById('inactivityWarningOverlay');
            if (overlay && overlay.style.display === 'flex') {
                return;
            }

            const elapsedMs = Date.now() - lastMatchActivityAt;
            if (elapsedMs >= getMatchIdleLimitMs()) {
                triggerMatchInactivityWarning();
            }
        }, 1000);
    }
}

function triggerMatchInactivityWarning() {
    if (matchInactivityInterval) {
        clearInterval(matchInactivityInterval);
        matchInactivityInterval = null;
    }

    if (isGamePaused) return;
    const scoreModal = document.getElementById('scoreModal');
    if (!scoreModal || scoreModal.style.display !== 'flex') return;

    const overlay = document.getElementById('inactivityWarningOverlay');
    const display = document.getElementById('inactivityTimerDisplay');
    const textEl = document.getElementById('inactivityWarningText');

    if (!overlay || !display) {
        if (typeof saveAndFinish === 'function') {
            saveAndFinish(true);
        } else if (typeof logoutSystem === 'function') {
            logoutSystem();
        }
        return;
    }

    const mins = (typeof currentInactivityMinutes !== 'undefined' && parseInt(currentInactivityMinutes) > 0)
        ? parseInt(currentInactivityMinutes)
        : 10;

    if (textEl) {
        textEl.innerHTML = `경기 중 <strong>${mins}분</strong> 동안 조작이 감지되지 않았습니다.<br>곧 <strong>경기를 자동 저장하고 로그아웃</strong> 처리됩니다.`;
    }

    matchIdleSecondsRemaining = 60;
    display.innerText = matchIdleSecondsRemaining;
    overlay.style.display = 'flex';
    speak('장시간 조작이 감지되지 않아 잠시 후 경기를 종료하고 자동 로그아웃합니다.');

    if (matchIdleCountdownInterval) clearInterval(matchIdleCountdownInterval);
    matchIdleCountdownInterval = setInterval(() => {
        if (matchIdleSecondsRemaining > 1) {
            matchIdleSecondsRemaining--;
            display.innerText = matchIdleSecondsRemaining;
        } else {
            clearInterval(matchIdleCountdownInterval);
            matchIdleCountdownInterval = null;
            overlay.style.display = 'none';
            // 60초 만료 시 경기를 저장하고 즉시 로그아웃
            if (typeof saveAndFinish === 'function') {
                saveAndFinish(true);
            } else if (typeof logoutSystem === 'function') {
                logoutSystem();
            }
        }
    }, 1000);
}

function cancelMatchInactivityWarning() {
    if (matchIdleCountdownInterval) {
        clearInterval(matchIdleCountdownInterval);
        matchIdleCountdownInterval = null;
    }
    const overlay = document.getElementById('inactivityWarningOverlay');
    if (overlay) overlay.style.display = 'none';
    resetMatchInactivityTimer();
}

function stopMatchInactivityTimer() {
    if (matchInactivityInterval) {
        clearInterval(matchInactivityInterval);
        matchInactivityInterval = null;
    }
    if (matchIdleCountdownInterval) {
        clearInterval(matchIdleCountdownInterval);
        matchIdleCountdownInterval = null;
    }
    lastMatchActivityAt = Date.now();
}

// =========================================================================
// 3. 경기 일시 정지 (식사/휴식 모드) & 시간 조절 로직
// =========================================================================

function changePauseDuration(secondsVal) {
    const newSeconds = parseInt(secondsVal) || 3600;
    pauseSecondsRemaining = newSeconds;
    updatePauseDisplay();
    speak(`휴식 시간이 ${Math.floor(newSeconds / 60)}분으로 설정되었습니다.`);
}

function togglePauseGame(forcePause = false) {
    const pauseOverlay = document.getElementById('pauseModalOverlay');
    if (!pauseOverlay) return;

    if (isGamePaused && !forcePause) {
        // 경기 재개
        isGamePaused = false;
        clearInterval(pauseCountdownInterval);
        pauseCountdownInterval = null;
        pauseOverlay.style.display = 'none';
        
        if (typeof recordAction === 'function') {
            recordAction('경기 재개 (식사/휴식 종료)');
        }
        speak('경기를 재개합니다.');
        resetMatchInactivityTimer();
        resetShotClock();
    } else {
        // 경기 일시 정지
        isGamePaused = true;
        stopShotClock();
        stopMatchInactivityTimer();

        // 선택된 드롭다운의 값(15분~120분) 반영, 기본값은 3600초(60분)
        const durSelect = document.getElementById('pauseDurationSelect');
        if (durSelect) {
            pauseSecondsRemaining = parseInt(durSelect.value) || 3600;
        } else {
            pauseSecondsRemaining = 3600;
        }

        pauseOverlay.style.display = 'flex';
        updatePauseDisplay();
        if (typeof recordAction === 'function') {
            recordAction('경기 일시 정지 (식사/휴식 시작)');
        }
        speak('경기가 일시 정지되었습니다.');

        if (pauseCountdownInterval) clearInterval(pauseCountdownInterval);
        pauseCountdownInterval = setInterval(() => {
            if (pauseSecondsRemaining > 0) {
                pauseSecondsRemaining--;
                updatePauseDisplay();
            } else {
                // 설정된 휴식 시간 초과 시 음성 안내 후 즉시 자동 저장 및 로그아웃
                clearInterval(pauseCountdownInterval);
                pauseCountdownInterval = null;
                speak('설정된 휴식 가능 시간이 초과되어 경기를 자동으로 저장하고 로그아웃합니다.');
                if (typeof saveAndFinish === 'function') {
                    saveAndFinish(true);
                }
            }
        }, 1000);
    }
}

function updatePauseDisplay() {
    const display = document.getElementById('pauseCountdownDisplay');
    if (!display) return;
    const mins = String(Math.floor(pauseSecondsRemaining / 60)).padStart(2, '0');
    const secs = String(pauseSecondsRemaining % 60).padStart(2, '0');
    display.innerText = `${mins}:${secs}`;
}

// =========================================================================
// 4. 경기 종료 후 카운트다운 자동 로그아웃
// =========================================================================

function startAutoLogoutCountdown(seconds = 30) {
    if (currentUserRole !== 'user') return;

    const overlay = document.getElementById('autoLogoutModalOverlay');
    const display = document.getElementById('autoLogoutTimerDisplay');
    if (!overlay || !display) return;

    autoLogoutSecondsRemaining = seconds;
    display.innerText = autoLogoutSecondsRemaining;
    overlay.style.display = 'flex';

    if (autoLogoutInterval) clearInterval(autoLogoutInterval);
    autoLogoutInterval = setInterval(() => {
        if (autoLogoutSecondsRemaining > 1) {
            autoLogoutSecondsRemaining--;
            display.innerText = autoLogoutSecondsRemaining;
        } else {
            clearInterval(autoLogoutInterval);
            autoLogoutInterval = null;
            executeAutoLogout();
        }
    }, 1000);
}

function cancelAutoLogout() {
    if (autoLogoutInterval) {
        clearInterval(autoLogoutInterval);
        autoLogoutInterval = null;
    }
    const overlay = document.getElementById('autoLogoutModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function executeAutoLogout() {
    cancelAutoLogout();
    if (typeof logoutSystem === 'function') {
        logoutSystem();
    } else {
        location.reload();
    }
}

// 전역 바인딩
window.getEffectiveShotClockLimit = getEffectiveShotClockLimit;
window.updateShotClockExtensionButtonUI = updateShotClockExtensionButtonUI;
window.extendShotClock = extendShotClock;
window.stopShotClock = stopShotClock;
window.resetShotClock = resetShotClock;
window.changeSbTimer = changeSbTimer;
window.resetMatchInactivityTimer = resetMatchInactivityTimer;
window.triggerMatchInactivityWarning = triggerMatchInactivityWarning;
window.cancelMatchInactivityWarning = cancelMatchInactivityWarning;
window.stopMatchInactivityTimer = stopMatchInactivityTimer;
window.changePauseDuration = changePauseDuration;
window.togglePauseGame = togglePauseGame;
window.updatePauseDisplay = updatePauseDisplay;
window.startAutoLogoutCountdown = startAutoLogoutCountdown;
window.cancelAutoLogout = cancelAutoLogout;
window.executeAutoLogout = executeAutoLogout;