// static/js/scoreboard/timers/shot-clock.js
// [분할] 원본: static/js/scoreboard_timers.js (L1–L271) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: shot-clock state + shot-clock funcs

// static/js/scoreboard_timers.js
// 샷클락 제한시간 타이머(일반/마무리 제한시간 분리, 10초전·5초전·만료 알림 ON/OFF, 만료 시 타이머 자동 정리, 제한시간 연장 기능), 경기 중 미조작 방치 감지(설정 시간 연동), 식사/휴식 일시정지 시간 조절, 경기 종료 후 자동 로그아웃 전담 모듈

let shotClockLimit = 25; // 기본 제한시간(초) - 0: 미사용, 20, 25, 30, 40 등
let currentShotClock = 25;
let shotClockInterval = null;
let shotClockWarned10 = false;
let shotClockWarned5 = false;
let shotClockExpiredWarned = false;
let shotClockRingTotal = 25; // 이닝 원 링 한 바퀴 기준 초 (연장 시 함께 늘어남)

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
    const corrBtn = document.getElementById('btnShotClockExtendCorrect');
    if (!extBtn && !corrBtn) return;

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);

    const extSettings = (typeof normalizeShotClockExtensionConfig === 'function')
        ? normalizeShotClockExtensionConfig(customCfg)
        : { enabled: !customCfg || customCfg.shot_clock_ext_enabled !== false, count: 2 };
    const maxExt = extSettings.count;
    const curPlayer = (typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players))
        ? sbState.players[sbState.turn - 1]
        : null;
    const remExt = curPlayer
        ? Math.max(0, Math.min(maxExt, parseInt(curPlayer.timeExtensionsRemaining, 10) || 0))
        : 0;

    const shotClockOn = (typeof getEffectiveShotClockLimit === 'function') ? getEffectiveShotClockLimit() > 0 : true;
    if (extSettings.enabled && shotClockOn && curPlayer && !(curPlayer.rank > 0)) {
        if (extBtn) {
            extBtn.style.display = 'inline-block';
            extBtn.innerText = `+연장 ${'●'.repeat(remExt)}${'○'.repeat(maxExt - remExt)}`;
            extBtn.disabled = (remExt <= 0);
            extBtn.style.opacity = (remExt > 0) ? '1' : '0.45';
        }
        if (corrBtn) {
            // 연장 횟수 정정: 이미 쓴 횟수가 있을 때만 활성화 (2026-12-29)
            corrBtn.style.display = 'inline-block';
            corrBtn.disabled = (remExt >= maxExt);
            corrBtn.style.opacity = (remExt < maxExt) ? '1' : '0.45';
        }
    } else {
        if (extBtn) extBtn.style.display = 'none';
        if (corrBtn) corrBtn.style.display = 'none';
    }
}

// 연장 횟수 정정: 실수로 누른 연장의 횟수를 하나 되돌리고, 그 연장으로 추가됐던 시간만큼 남은 샷클락에서 차감한다 (0 아래로는 내려가지 않음, 2026-12-29)
function correctShotClockExtension() {
    if (typeof getEffectiveShotClockLimit === 'function' && getEffectiveShotClockLimit() <= 0) return;
    if (typeof isGamePaused !== 'undefined' && isGamePaused) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('⚠️ 일시정지 중에는 연장 횟수를 정정할 수 없습니다.', 2000);
        }
        return;
    }
    if (typeof ensureMatchStarted === 'function' && !ensureMatchStarted()) return;
    if (typeof sbState !== 'undefined' && sbState && sbState.matchFinished) return;

    const curPlayer = (typeof sbState !== 'undefined' && sbState && Array.isArray(sbState.players))
        ? sbState.players[sbState.turn - 1]
        : null;
    if (!curPlayer || curPlayer.rank > 0) return;

    const customCfg = (typeof getActiveCustomRuleConfig === 'function')
        ? getActiveCustomRuleConfig()
        : ((typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null);
    const extSettings = (typeof normalizeShotClockExtensionConfig === 'function')
        ? normalizeShotClockExtensionConfig(customCfg)
        : { enabled: !customCfg || customCfg.shot_clock_ext_enabled !== false, count: 2 };
    if (!extSettings.enabled) return;

    const remExt = parseInt(curPlayer.timeExtensionsRemaining, 10) || 0;
    if (remExt >= extSettings.count) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('⚠️ 정정할 연장 사용 기록이 없습니다.', 2000);
        }
        return;
    }

    curPlayer.timeExtensionsRemaining = remExt + 1;

    // 그 연장으로 추가됐던 시간만큼 차감 (연장 사용 시 선수별 스택에 기록, 없으면 현재 제한시간 기준)
    const addedStack = Array.isArray(curPlayer.timeExtensionAddedStack) ? curPlayer.timeExtensionAddedStack : [];
    let deductSec = parseInt(addedStack.pop(), 10);
    if (!deductSec || deductSec <= 0) deductSec = getEffectiveShotClockLimit();
    curPlayer.timeExtensionAddedStack = addedStack;
    const beforeSec = Math.max(0, parseInt(currentShotClock, 10) || 0);
    currentShotClock = Math.max(0, beforeSec - deductSec);
    const actualDeductSec = beforeSec - currentShotClock;
    shotClockRingTotal = Math.max(getEffectiveShotClockLimit() || 0, currentShotClock);
    shotClockWarned10 = currentShotClock <= 10;
    shotClockWarned5 = currentShotClock <= 5;
    shotClockExpiredWarned = currentShotClock <= 0;

    const display = document.getElementById('shotClockDisplay');
    if (display) {
        display.innerText = `${currentShotClock}초`;
        display.style.color = currentShotClock <= 10 ? '#f44336' : 'var(--accent)';
    }
    updateShotClockRing(false);
    if (currentShotClock <= 0) {
        // 차감으로 0초가 되면 만료 상태로 타이머 정지 (정정 동작이라 만료 음성은 내지 않음)
        stopShotClock();
    } else if (!shotClockInterval && !isGamePaused && !window.isSimulationMode) {
        startShotClockCountdown(customCfg);
    }

    updateShotClockExtensionButtonUI();
    if (typeof recordAction === 'function') {
        recordAction(`${curPlayer.name} 제한시간 연장 횟수 정정 (-${actualDeductSec}초, 잔여 ${curPlayer.timeExtensionsRemaining}회)`);
    }
    if (typeof saveSession === 'function') saveSession();
    if (typeof showInlineScoreboardNotice === 'function') {
        showInlineScoreboardNotice(`↩ ${curPlayer.name} 연장 횟수 정정 (-${actualDeductSec}초, 잔여 ${curPlayer.timeExtensionsRemaining}회)`, 2000);
    }
}

// 이닝 원 테두리 링·점 갱신: 제한시간(예: 25초)에 점이 한 바퀴 돈다
function updateShotClockRing(instant) {
    const circle = document.querySelector('.pro-inning-circle');
    if (!circle) return;
    const arc = document.getElementById('shotClockRingArc');
    const dot = document.getElementById('shotClockRingDot');
    if (!arc || !dot) return;

    const limit = getEffectiveShotClockLimit();
    if (!limit || limit <= 0) {
        circle.classList.remove('has-shot-ring');
        return;
    }
    circle.classList.add('has-shot-ring');

    const total = Math.max(1, shotClockRingTotal || limit);
    const remain = Math.max(0, Math.min(total, parseInt(currentShotClock, 10) || 0));
    const elapsedRatio = 1 - (remain / total);
    const circumference = 289.03; // 2 * pi * 46
    const color = remain <= 5 ? '#ff5252' : (remain <= 10 ? '#ffdf33' : '#38bdf8');

    const svg = arc.ownerSVGElement;
    if (instant && svg) svg.classList.add('no-transition');

    arc.style.strokeDashoffset = String(circumference * (1 - elapsedRatio));
    arc.style.stroke = color;

    const angle = (-90 + elapsedRatio * 360) * Math.PI / 180;
    dot.setAttribute('cx', String(50 + 46 * Math.cos(angle)));
    dot.setAttribute('cy', String(50 + 46 * Math.sin(angle)));
    dot.style.fill = color;

    if (instant && svg) {
        // 리셋 점프가 애니메이션으로 되돌아가지 않도록 한 프레임 뒤 전환 복원
        requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.remove('no-transition')));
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

            updateShotClockRing(false);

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
    // 샷클락 미사용 경기에서는 연장 자체를 차단한다 (버튼 숨김과 이중 방어, 2026-12-29)
    if (typeof getEffectiveShotClockLimit === 'function' && getEffectiveShotClockLimit() <= 0) return;
    // 일시정지 중 연장은 횟수만 차감되고 재개 시 사라지므로 차단한다 (2026-12-29)
    if (typeof isGamePaused !== 'undefined' && isGamePaused) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('⚠️ 일시정지 중에는 제한시간을 연장할 수 없습니다.', 2000);
        }
        return;
    }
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

    const extSettings = (typeof normalizeShotClockExtensionConfig === 'function')
        ? normalizeShotClockExtensionConfig(customCfg)
        : { enabled: !customCfg || customCfg.shot_clock_ext_enabled !== false, count: 2 };
    if (!extSettings.enabled) return;

    const addSec = getEffectiveShotClockLimit();
    if (!addSec || addSec <= 0) return;
    curPlayer.timeExtensionsRemaining = remExt - 1;
    if (!Array.isArray(curPlayer.timeExtensionAddedStack)) curPlayer.timeExtensionAddedStack = [];
    curPlayer.timeExtensionAddedStack.push(addSec);
    currentShotClock = (parseInt(currentShotClock, 10) || 0) + addSec;
    shotClockRingTotal = Math.max(shotClockRingTotal || 0, currentShotClock);
    shotClockWarned10 = false;
    shotClockWarned5 = false;
    shotClockExpiredWarned = false;

    const display = document.getElementById('shotClockDisplay');
    if (display) {
        display.innerText = `${currentShotClock}초`;
        display.style.color = '#00e676';
    }

    updateShotClockRing(false);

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
        updateShotClockRing(true);
        return;
    }

    if (badge) badge.style.display = 'inline-flex';
    currentShotClock = effectiveLimit;
    shotClockRingTotal = effectiveLimit;
    updateShotClockRing(true);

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

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.getEffectiveShotClockLimit = getEffectiveShotClockLimit;
window.updateShotClockRing = updateShotClockRing;
window.updateShotClockExtensionButtonUI = updateShotClockExtensionButtonUI;
window.extendShotClock = extendShotClock;
window.correctShotClockExtension = correctShotClockExtension;
window.stopShotClock = stopShotClock;
window.resetShotClock = resetShotClock;
window.changeSbTimer = changeSbTimer;
