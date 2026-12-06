// static/js/scoreboard/timers/inactivity-pause-logout.js
// [분할] 원본: static/js/scoreboard_timers.js (L272–L524) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: pause/inactivity/auto-logout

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

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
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
