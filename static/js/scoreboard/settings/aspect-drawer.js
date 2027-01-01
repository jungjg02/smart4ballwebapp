// static/js/scoreboard/settings/aspect-drawer.js
// [분할] 원본: static/js/scoreboard_ui_settings.js (L216–L497) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: aspect ratio + drawer controls sync

function fallbackApplyAspectRatioDirectly(targetMode) {
    const validMode = SB_UI_RATIO_MODES.includes(targetMode) ? targetMode : 'full';
    window.__sbAspectRatioMode = validMode;

    const scoreModal = document.getElementById('scoreModal');
    const shell = scoreModal ? scoreModal.querySelector('.pro-sb-shell') : null;

    if (scoreModal) {
        scoreModal.classList.remove('sb-windowed-mode');
        if (validMode === 'full') {
            scoreModal.removeAttribute('data-ratio');
        } else {
            scoreModal.setAttribute('data-ratio', validMode);
        }
    }

    if (shell) {
        if (validMode === 'full') {
            shell.style.removeProperty('width');
            shell.style.removeProperty('height');
            shell.style.removeProperty('max-width');
            shell.style.removeProperty('max-height');
        } else {
            const rawW = (scoreModal && scoreModal.clientWidth > 0)
                ? scoreModal.clientWidth
                : (window.innerWidth || document.documentElement.clientWidth || 1280);
            const rawH = (scoreModal && scoreModal.clientHeight > 0)
                ? scoreModal.clientHeight
                : (window.innerHeight || document.documentElement.clientHeight || 720);
            const isPortrait = rawH > rawW;
            const availW = isPortrait ? rawH : rawW;
            const availH = isPortrait ? rawW : rawH;

            const parts = validMode.split(':').map(Number);
            const targetRatio = (parts[0] || 16) / (parts[1] || 9);

            let targetW = availW;
            let targetH = availH;
            if ((availW / availH) > targetRatio) {
                targetH = availH;
                targetW = Math.floor(availH * targetRatio);
            } else {
                targetW = availW;
                targetH = Math.floor(availW / targetRatio);
            }

            shell.style.setProperty('width', `${targetW}px`, 'important');
            shell.style.setProperty('height', `${targetH}px`, 'important');
            shell.style.setProperty('max-width', `${targetW}px`, 'important');
            shell.style.setProperty('max-height', `${targetH}px`, 'important');
        }
    }

    const btn = document.getElementById('btnSbFullscreen');
    if (btn) {
        btn.innerHTML = SB_UI_RATIO_LABELS[validMode] || '🖥️ 전체화면';
        if (validMode === 'full') {
            btn.classList.add('is-active');
            btn.classList.remove('is-ratio-active');
        } else {
            btn.classList.remove('is-active');
            btn.classList.add('is-ratio-active');
        }
    }

    if (typeof window.fitAllGiantScoreNumbers === 'function') {
        requestAnimationFrame(window.fitAllGiantScoreNumbers);
        setTimeout(window.fitAllGiantScoreNumbers, 80);
    }
}

function handleProAspectRatioClick() {
    const beforeMode = getResolvedScoreboardRatioMode();
    const expectedNextMode = SB_UI_RATIO_MODES[(SB_UI_RATIO_MODES.indexOf(beforeMode) + 1) % SB_UI_RATIO_MODES.length];

    if (typeof window.cycleScoreboardAspectRatio === 'function') {
        window.cycleScoreboardAspectRatio();
    } else if (typeof window.toggleScoreboardFullscreen === 'function') {
        window.toggleScoreboardFullscreen();
    }

    const afterMode = getResolvedScoreboardRatioMode();
    if (afterMode === beforeMode) {
        fallbackApplyAspectRatioDirectly(expectedNextMode);
    }
}

// =========================================================================
// 3. [⚙ 설정] / [☰ 목록] 드로어 및 사용자 정의 옵션 실시간 동기화
// =========================================================================

function setSbDrawerSegActive(optKey, val) {
    const segGroup = document.querySelector(`.sb-opt-seg[data-sb-opt="${optKey}"]`);
    if (!segGroup) return;
    segGroup.querySelectorAll('.sb-seg-btn').forEach(btn => {
        if (btn.getAttribute('data-val') === String(val)) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });
}

function syncSbDrawerControlsWithConfig() {
    const devType = detectScoreboardDeviceType();
    const isMobile = devType === 'mobile';

    const devBadge = document.getElementById('sbDrawerDeviceBadge');
    const devNameText = document.getElementById('sbDrawerDeviceNameText');
    if (devBadge) {
        devBadge.innerText = isMobile ? '📱 스마트폰(폰) 전용 설정' : '🖥️ 태블릿·터치모니터 전용 설정';
        devBadge.classList.toggle('is-mobile', isMobile);
    }
    if (devNameText) {
        devNameText.innerText = isMobile ? '스마트폰(폰)' : '태블릿·터치모니터';
    }

    const cfg = resolveLatestCustomRuleForUI() || getBaseRuleConfigForCurrentMatch();
    const isVoiceOn = document.getElementById('voiceEnabled')?.checked !== false;
    let isSfxOn = cfg.sfx_enabled === true;
    try {
        if (localStorage.getItem('billiards_sfx_opt_in_20261225') !== '1') isSfxOn = false;
    } catch (e) {
        isSfxOn = false;
    }

    const sfxChk = document.getElementById('sfxEnabled');
    if (sfxChk) sfxChk.checked = isSfxOn;

    const c3Val = (sbState && sbState.cushionConfig) ? (sbState.cushionConfig.c3 || 0) : (cfg.c3_count || 0);
    const bankVal = (sbState && sbState.cushionConfig) ? (sbState.cushionConfig.free || 0) : (cfg.bank_count || 0);

    const setInputVal = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = v;
    };

    setInputVal('sbOptC3Input', c3Val);
    setInputVal('sbOptBankInput', bankVal);
    setInputVal('sbOptNBallTargetInput', cfg.n_ball_target || 100);
    setInputVal('sbOptMatchTimeMinInput', cfg.match_time_minutes || 40);
    setInputVal('sbOptFinishShotSecInput', cfg.finish_shot_clock_sec || 40);
    const extSettings = (typeof normalizeShotClockExtensionConfig === 'function')
        ? normalizeShotClockExtensionConfig(cfg)
        : { enabled: cfg.shot_clock_ext_enabled !== false, count: 2 };
    setInputVal('sbOptTimeExtCountSelect', String(extSettings.count));
    setInputVal('sbOptMsgRem5', cfg.msg_rem_5 || '5 점, 남았습니다');
    setInputVal('sbOptMsgRem4', cfg.msg_rem_4 || '4 점, 남았습니다');
    setInputVal('sbOptMsgRem3', cfg.msg_rem_3 || '3 점, 남았습니다');
    setInputVal('sbOptMsgRem2', cfg.msg_rem_2 || '2 점, 남았습니다');
    setInputVal('sbOptMsgRem1', cfg.msg_rem_1 || '1 점, 남았습니다');
    setInputVal('sbOptMsgWin', cfg.msg_win || '축하합니다');

    const limitSel = document.getElementById('sbInningLimitSelect');
    if (limitSel && sbState) {
        const curLim = String(parseInt(sbState.inningLimit, 10) || 0);
        if (!Array.from(limitSel.options).some(o => o.value === curLim)) {
            const opt = document.createElement('option');
            opt.value = curLim;
            opt.text = `${curLim}이닝`;
            limitSel.appendChild(opt);
        }
        limitSel.value = curLim;
    }

    const timerSel = document.getElementById('sbTimerSelect');
    if (timerSel && typeof shotClockLimit !== 'undefined') {
        const curSec = String(parseInt(shotClockLimit, 10) || 0);
        if (!Array.from(timerSel.options).some(o => o.value === curSec)) {
            const opt = document.createElement('option');
            opt.value = curSec;
            opt.text = curSec === '0' ? '미사용' : `${curSec}초`;
            timerSel.appendChild(opt);
        }
        timerSel.value = curSec;
    }

    const nBallRow = document.getElementById('sbOptNBallRow');
    if (nBallRow) {
        nBallRow.style.display = (cfg.handicap_mode === 'n_ball') ? 'flex' : 'none';
    }
    const matchTimeRow = document.getElementById('sbOptMatchTimeRow');
    if (matchTimeRow) {
        matchTimeRow.style.display = cfg.match_time_limit_enabled ? 'flex' : 'none';
    }

    setSbDrawerSegActive('voice_enabled', String(isVoiceOn));
    let isTurnNameOn = false;
    try { isTurnNameOn = localStorage.getItem('sb_turn_name_voice') === '1'; } catch (e) {}
    setSbDrawerSegActive('turn_name_voice', String(isTurnNameOn));
    setSbDrawerSegActive('sfx_enabled', String(isSfxOn));
    setSbDrawerSegActive('handicap_mode', cfg.handicap_mode || 'player');
    setSbDrawerSegActive('show_remaining', String(cfg.show_remaining !== false));
    setSbDrawerSegActive('show_player_time', String(Boolean(cfg.show_player_time)));
    setSbDrawerSegActive('show_scoring_rate', String(cfg.show_scoring_rate !== false));
    setSbDrawerSegActive('control_panel_pos', cfg.control_panel_pos || 'center');
    setSbDrawerSegActive('clock_format', cfg.clock_format || 'ms');
    setSbDrawerSegActive('auto_save_scorecard', String(cfg.auto_save_scorecard !== false));
    setSbDrawerSegActive('auto_capture_final_screen', String(Boolean(cfg.auto_capture_final_screen)));
    setSbDrawerSegActive('match_time_limit_enabled', String(Boolean(cfg.match_time_limit_enabled)));
    setSbDrawerSegActive('shot_clock_ext_enabled', String(extSettings.enabled));
    setSbDrawerSegActive('warn_10s', String(cfg.warn_10s !== false));
    setSbDrawerSegActive('warn_5s', String(cfg.warn_5s !== false));
    setSbDrawerSegActive('warn_expired', String(cfg.warn_expired !== false));
    setSbDrawerSegActive('score_announce_type', cfg.score_announce_type || 'inning');
    setSbDrawerSegActive('score_announce_format', cfg.score_announce_format || 'number_only');
    setSbDrawerSegActive('replace_18_term', String(Boolean(cfg.replace_18_term)));
    setSbDrawerSegActive('warn_last_10', String(cfg.warn_last_10 !== false));
    if (typeof syncVoiceCategoryControls === 'function') syncVoiceCategoryControls();
    const bgPicker = document.getElementById('sbBgColorPicker');
    if (bgPicker) {
        try { bgPicker.value = localStorage.getItem('sb_bg_color') || '#0e1319'; } catch (e) {}
    }
}

function setScoreboardBgColor(color) {
    try {
        if (color) localStorage.setItem('sb_bg_color', color);
        else localStorage.removeItem('sb_bg_color');
    } catch (e) {}
    if (typeof applyScoreboardCustomStyle === 'function') applyScoreboardCustomStyle();
    const bgPicker = document.getElementById('sbBgColorPicker');
    if (bgPicker && color) bgPicker.value = color;
}
window.setScoreboardBgColor = setScoreboardBgColor;

function updateSbDrawerOption(key, rawVal) {
    if (typeof sbState === 'undefined' || !sbState) return;

    const devType = detectScoreboardDeviceType();
    const cfg = resolveLatestCustomRuleForUI() || getBaseRuleConfigForCurrentMatch();
    const devOverrides = loadDeviceSpecificOverrides(devType);

    const boolKeys = new Set([
        'voice_enabled', 'sfx_enabled', 'turn_name_voice', 'show_remaining', 'show_player_time', 'show_scoring_rate',
        'auto_save_scorecard', 'auto_capture_final_screen', 'match_time_limit_enabled',
        'warn_10s', 'warn_5s', 'warn_expired', 'replace_18_term', 'warn_last_10', 'shot_clock_ext_enabled'
    ]);
    const intKeys = new Set([
        'c3_count', 'bank_count', 'n_ball_target', 'match_time_minutes',
        'finish_shot_clock_sec', 'time_ext_count'
    ]);

    let parsedVal = rawVal;
    if (boolKeys.has(key)) {
        parsedVal = (rawVal === true || rawVal === 'true');
    } else if (intKeys.has(key)) {
        parsedVal = Math.max(0, parseInt(rawVal, 10) || 0);
        if (key === 'n_ball_target') parsedVal = Math.max(1, Math.min(1000, parsedVal || 100));
        if (key === 'match_time_minutes') parsedVal = Math.max(1, Math.min(300, parsedVal || 40));
        if (key === 'finish_shot_clock_sec') parsedVal = Math.max(5, Math.min(300, parsedVal || 40));
        if (key === 'time_ext_count') parsedVal = Math.max(1, Math.min(3, parsedVal || 2));
    } else {
        parsedVal = String(rawVal || '').trim();
    }

    cfg[key] = parsedVal;
    devOverrides[key] = parsedVal;
    sbState.customRuleConfig = cfg;
    saveDeviceSpecificOverrides(devOverrides, devType);

    if (key === 'voice_enabled') {
        const chk = document.getElementById('voiceEnabled');
        if (chk) chk.checked = Boolean(parsedVal);
        syncProVoiceButtonState();
    } else if (key === 'turn_name_voice') {
        try { localStorage.setItem('sb_turn_name_voice', parsedVal ? '1' : '0'); } catch (e) {}
    } else if (key === 'sfx_enabled') {
        try {
            if (parsedVal) {
                localStorage.setItem('billiards_sfx_opt_in_20261225', '1');
            } else {
                localStorage.removeItem('billiards_sfx_opt_in_20261225');
            }
        } catch (e) {}
        const sfxChk = document.getElementById('sfxEnabled');
        if (sfxChk) sfxChk.checked = Boolean(parsedVal);
        if (parsedVal && typeof playSfx === 'function') {
            playSfx('score', true);
        }
    } else if (key === 'c3_count' || key === 'bank_count') {
        sbState.cushionConfig = {
            c3: Math.max(0, parseInt(cfg.c3_count, 10) || 0),
            free: Math.max(0, parseInt(cfg.bank_count, 10) || 0)
        };
    } else if (key === 'handicap_mode' || key === 'n_ball_target') {
        if (Array.isArray(sbState.players)) {
            sbState.players.forEach(p => {
                if (cfg.handicap_mode === 'n_ball') {
                    p.target = Math.max(1, parseInt(cfg.n_ball_target, 10) || 100);
                } else if (cfg.handicap_mode === 'unlimited') {
                    p.target = 999999;
                } else {
                    const hc = (p.handicap && p.handicap > 0) ? p.handicap : 100;
                    p.target = Math.max(1, Math.floor(hc / 10));
                }
            });
        }
    } else if (key === 'shot_clock_ext_enabled') {
        if (typeof updateShotClockExtensionButtonUI === 'function') {
            updateShotClockExtensionButtonUI();
        }
    } else if (key === 'time_ext_count') {
        if (Array.isArray(sbState.players)) {
            sbState.players.forEach(p => {
                p.timeExtensionsRemaining = parsedVal;
            });
        }
        if (typeof updateShotClockExtensionButtonUI === 'function') {
            updateShotClockExtensionButtonUI();
        }
    } else if (key === 'finish_shot_clock_sec' || key === 'warn_10s' || key === 'warn_5s' || key === 'warn_expired') {
        if (sbState.isMatchStarted && typeof resetShotClock === 'function') {
            resetShotClock();
        }
    }

    syncSbDrawerControlsWithConfig();
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.fallbackApplyAspectRatioDirectly = fallbackApplyAspectRatioDirectly;
window.handleProAspectRatioClick = handleProAspectRatioClick;
window.updateSbDrawerOption = updateSbDrawerOption;
