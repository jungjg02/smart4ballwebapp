// static/js/scoreboard_ui_settings.js
// 점수판 기기별(태블릿·터치모니터 vs 스마트폰) 독립 설정 프로필 관리, [⚙ 설정] / [☰ 목록] 드로어 제어, 음성·효과음(비프음) 토글 및 화면 비율 순환(전체화면 / 16:9 / 18:9 / 20:9) 전담 모듈

const SB_UI_RATIO_MODES = ['full', '16:9', '18:9', '20:9'];
const SB_UI_RATIO_LABELS = {
    'full': '🖥️ 전체화면',
    '16:9': '🖥️ 16 : 9',
    '18:9': '🖥️ 18 : 9',
    '20:9': '🖥️ 20 : 9'
};

const SB_DEVICE_PROFILE_STORAGE_PREFIX = 'billiards_sb_device_profile_v1_';
let __lastAppliedDeviceProfileKey = '';

// =========================================================================
// 1. 태블릿·터치모니터 vs 폰 기기 판별 및 기기별 독립 설정 프로필 관리
// =========================================================================

function detectScoreboardDeviceType() {
    const w = window.innerWidth || document.documentElement.clientWidth || 1280;
    const h = window.innerHeight || document.documentElement.clientHeight || 720;
    const shortSide = Math.min(w, h);
    const longSide = Math.max(w, h);
    const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const uaMobile = /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent || '') && !/iPad|Tablet/i.test(navigator.userAgent || '');

    if ((shortSide <= 540 && longSide <= 960 && (isCoarse || uaMobile)) || (uaMobile && shortSide < 600)) {
        return 'mobile';
    }
    return 'tablet';
}

function getDeviceProfileStorageKey(deviceType) {
    const dev = deviceType || detectScoreboardDeviceType();
    const ruleId = (typeof sbState !== 'undefined' && sbState && sbState.gameRule) ? sbState.gameRule : 'default';
    return `${SB_DEVICE_PROFILE_STORAGE_PREFIX}${dev}_${ruleId}`;
}

function getBaseRuleConfigForCurrentMatch() {
    let base = (typeof getDefaultCustomRuleTemplate === 'function')
        ? getDefaultCustomRuleTemplate()
        : {
            name: '기본 경기',
            player_count: 2,
            game_type: '4ball',
            c3_count: 1,
            bank_count: 0,
            handicap_mode: 'player',
            n_ball_target: 100,
            show_remaining: true,
            show_player_time: false,
            show_scoring_rate: true,
            match_time_limit_enabled: false,
            match_time_minutes: 40,
            shot_clock_enabled: true,
            shot_clock_sec: 25,
            finish_shot_clock_sec: 40,
            time_ext_count: 0,
            warn_10s: true,
            warn_5s: false,
            warn_expired: true,
            control_panel_pos: 'center',
            clock_format: 'ms',
            auto_save_scorecard: true,
            auto_capture_final_screen: false,
            sfx_enabled: true,
            score_announce_type: 'inning',
            score_announce_format: 'number_unit',
            replace_18_term: false,
            warn_last_10: true,
            msg_rem_5: '5 점, 남았습니다',
            msg_rem_4: '4 점, 남았습니다',
            msg_rem_3: '3 점, 남았습니다',
            msg_rem_2: '2 점, 남았습니다',
            msg_rem_1: '1 점, 남았습니다',
            msg_win: '축하합니다'
        };

    const ruleId = (typeof sbState !== 'undefined' && sbState) ? sbState.gameRule : '';
    if (ruleId && typeof getCustomGameRuleById === 'function') {
        const savedCustom = getCustomGameRuleById(ruleId);
        if (savedCustom) {
            base = Object.assign({}, base, savedCustom);
        }
    }

    if (ruleId === '2p_4ball_100') {
        base.handicap_mode = 'n_ball';
        base.n_ball_target = 100;
        base.match_time_limit_enabled = true;
        base.match_time_minutes = 40;
    } else if (ruleId === 'team_2v2_special') {
        base.c3_count = (sbState?.cushionConfig?.c3 !== undefined) ? sbState.cushionConfig.c3 : 2;
        base.bank_count = (sbState?.cushionConfig?.free !== undefined) ? sbState.cushionConfig.free : 1;
    }

    const isMulti = (typeof sbState !== 'undefined' && sbState && sbState.gameRule !== 'team_2v2_special' && Array.isArray(sbState.players) && sbState.players.length >= 3);
    if (!ruleId || !ruleId.startsWith('custom_')) {
        base.control_panel_pos = isMulti ? 'right' : 'center';
        if (typeof sbState !== 'undefined' && sbState && sbState.cushionConfig) {
            base.c3_count = parseInt(sbState.cushionConfig.c3, 10) || 0;
            base.bank_count = parseInt(sbState.cushionConfig.free, 10) || 0;
        }
        if (typeof shotClockLimit !== 'undefined') {
            base.shot_clock_enabled = shotClockLimit > 0;
            if (shotClockLimit > 0) base.shot_clock_sec = shotClockLimit;
        }
    }

    return base;
}

function loadDeviceSpecificOverrides(deviceType) {
    try {
        const raw = localStorage.getItem(getDeviceProfileStorageKey(deviceType));
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        }
    } catch (e) {}
    return {};
}

function saveDeviceSpecificOverrides(overridesObj, deviceType) {
    try {
        localStorage.setItem(getDeviceProfileStorageKey(deviceType), JSON.stringify(overridesObj || {}));
    } catch (e) {}
}

function resolveLatestCustomRuleForUI() {
    if (typeof sbState === 'undefined' || !sbState) return null;

    const devType = detectScoreboardDeviceType();
    const profileKey = `${devType}_${sbState.gameRule || 'default'}`;

    if (sbState.customRuleConfig && typeof sbState.customRuleConfig === 'object' && __lastAppliedDeviceProfileKey === profileKey) {
        return sbState.customRuleConfig;
    }

    const baseCfg = getBaseRuleConfigForCurrentMatch();
    const devOverrides = loadDeviceSpecificOverrides(devType);
    const merged = Object.assign({}, baseCfg, devOverrides);

    if (merged.show_scoring_rate === undefined) {
        merged.show_scoring_rate = true;
    }
    if (merged.sfx_enabled === undefined) {
        merged.sfx_enabled = true;
    }

    sbState.customRuleConfig = merged;
    __lastAppliedDeviceProfileKey = profileKey;

    if (devOverrides.c3_count !== undefined || devOverrides.bank_count !== undefined) {
        sbState.cushionConfig = {
            c3: Math.max(0, parseInt(merged.c3_count, 10) || 0),
            free: Math.max(0, parseInt(merged.bank_count, 10) || 0)
        };
    }

    if (devOverrides.shot_clock_enabled !== undefined || devOverrides.shot_clock_sec !== undefined) {
        if (typeof shotClockLimit !== 'undefined') {
            shotClockLimit = merged.shot_clock_enabled ? (Math.max(5, parseInt(merged.shot_clock_sec, 10) || 25)) : 0;
        }
    }

    if (devOverrides.inning_limit !== undefined) {
        sbState.inningLimit = Math.max(0, parseInt(devOverrides.inning_limit, 10) || 0);
    }

    if (devOverrides.voice_enabled !== undefined) {
        const vChk = document.getElementById('voiceEnabled');
        if (vChk) vChk.checked = Boolean(devOverrides.voice_enabled);
    }

    const sfxChk = document.getElementById('sfxEnabled');
    if (sfxChk) sfxChk.checked = (merged.sfx_enabled !== false);

    if (Array.isArray(sbState.players)) {
        const extCnt = Math.max(0, parseInt(merged.time_ext_count, 10) || 0);
        sbState.players.forEach(p => {
            if (merged.handicap_mode === 'n_ball') {
                p.target = Math.max(1, parseInt(merged.n_ball_target, 10) || 100);
            } else if (merged.handicap_mode === 'unlimited') {
                p.target = 999999;
            } else if (devOverrides.handicap_mode === 'player') {
                const hc = (p.handicap && p.handicap > 0) ? p.handicap : 100;
                p.target = Math.max(1, Math.floor(hc / 10));
            }
            if (p.timeExtensionsRemaining === undefined || devOverrides.time_ext_count !== undefined) {
                p.timeExtensionsRemaining = extCnt;
            }
        });
    }

    return merged;
}

// =========================================================================
// 2. 화면 비율 순환 전환 (전체화면 ➔ 16:9 ➔ 18:9 ➔ 20:9)
// =========================================================================

function getResolvedScoreboardRatioMode() {
    if (typeof window.getScoreboardAspectRatio === 'function') {
        const mode = window.getScoreboardAspectRatio();
        if (SB_UI_RATIO_MODES.includes(mode)) {
            window.__sbAspectRatioMode = mode;
            return mode;
        }
    }
    return SB_UI_RATIO_MODES.includes(window.__sbAspectRatioMode) ? window.__sbAspectRatioMode : 'full';
}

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
    const isSfxOn = cfg.sfx_enabled !== false;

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
    setInputVal('sbOptTimeExtCountInput', cfg.time_ext_count || 0);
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
    setSbDrawerSegActive('warn_10s', String(cfg.warn_10s !== false));
    setSbDrawerSegActive('warn_5s', String(cfg.warn_5s !== false));
    setSbDrawerSegActive('warn_expired', String(cfg.warn_expired !== false));
    setSbDrawerSegActive('score_announce_type', cfg.score_announce_type || 'inning');
    setSbDrawerSegActive('score_announce_format', cfg.score_announce_format || 'number_only');
    setSbDrawerSegActive('replace_18_term', String(Boolean(cfg.replace_18_term)));
    setSbDrawerSegActive('warn_last_10', String(cfg.warn_last_10 !== false));
}

function updateSbDrawerOption(key, rawVal) {
    if (typeof sbState === 'undefined' || !sbState) return;

    const devType = detectScoreboardDeviceType();
    const cfg = resolveLatestCustomRuleForUI() || getBaseRuleConfigForCurrentMatch();
    const devOverrides = loadDeviceSpecificOverrides(devType);

    const boolKeys = new Set([
        'voice_enabled', 'sfx_enabled', 'show_remaining', 'show_player_time', 'show_scoring_rate',
        'auto_save_scorecard', 'auto_capture_final_screen', 'match_time_limit_enabled',
        'warn_10s', 'warn_5s', 'warn_expired', 'replace_18_term', 'warn_last_10'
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
        if (key === 'time_ext_count') parsedVal = Math.max(0, Math.min(10, parsedVal));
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
    } else if (key === 'sfx_enabled') {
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

function resetCurrentDeviceSbOptions() {
    const devType = detectScoreboardDeviceType();
    const devLabel = devType === 'mobile' ? '스마트폰(폰)' : '태블릿·터치모니터';
    if (!confirm(`[${devLabel}] 기기에 저장된 사용자 설정을 현재 경기방식의 기본값으로 초기화하시겠습니까?`)) {
        return;
    }

    try {
        localStorage.removeItem(getDeviceProfileStorageKey(devType));
    } catch (e) {}

    __lastAppliedDeviceProfileKey = '';
    sbState.customRuleConfig = null;
    const baseCfg = resolveLatestCustomRuleForUI();

    if (baseCfg) {
        sbState.cushionConfig = {
            c3: Math.max(0, parseInt(baseCfg.c3_count, 10) || 0),
            free: Math.max(0, parseInt(baseCfg.bank_count, 10) || 0)
        };
        if (typeof shotClockLimit !== 'undefined') {
            shotClockLimit = baseCfg.shot_clock_enabled ? (Math.max(5, parseInt(baseCfg.shot_clock_sec, 10) || 25)) : 0;
        }
        if (Array.isArray(sbState.players)) {
            sbState.players.forEach(p => {
                if (baseCfg.handicap_mode === 'n_ball') {
                    p.target = Math.max(1, parseInt(baseCfg.n_ball_target, 10) || 100);
                } else if (baseCfg.handicap_mode === 'unlimited') {
                    p.target = 999999;
                } else {
                    const hc = (p.handicap && p.handicap > 0) ? p.handicap : 100;
                    p.target = Math.max(1, Math.floor(hc / 10));
                }
                p.timeExtensionsRemaining = Math.max(0, parseInt(baseCfg.time_ext_count, 10) || 0);
            });
        }
    }

    syncSbDrawerControlsWithConfig();
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
    if (sbState.isMatchStarted && typeof resetShotClock === 'function') {
        resetShotClock();
    }
    if (typeof speak === 'function') {
        speak(`${devLabel} 설정을 초기화했습니다.`);
    }
}

function openSbDrawer(mode) {
    const overlay = document.getElementById('sbDrawerOverlay');
    const titleEl = document.getElementById('sbDrawerTitle');
    const settingsSec = document.getElementById('sbDrawerSettingsSection');
    const menuSec = document.getElementById('sbDrawerMenuSection');
    if (!overlay) return;

    syncSbDrawerControlsWithConfig();

    if (mode === 'settings') {
        if (titleEl) titleEl.innerText = '⚙️ 경기 세부 설정';
        if (settingsSec) settingsSec.style.display = 'flex';
        if (menuSec) menuSec.style.display = 'none';
    } else {
        if (titleEl) titleEl.innerText = '☰ 경기 메뉴';
        if (settingsSec) settingsSec.style.display = 'none';
        if (menuSec) menuSec.style.display = 'grid';
    }
    overlay.style.display = 'flex';
}

function closeSbDrawers() {
    const overlay = document.getElementById('sbDrawerOverlay');
    if (overlay) overlay.style.display = 'none';

    const closeConfirmOverlay = document.getElementById('sbCloseConfirmOverlay');
    if (closeConfirmOverlay) closeConfirmOverlay.style.display = 'none';

    if (typeof closeSbPlayerSelectModal === 'function') {
        closeSbPlayerSelectModal();
    }
}

function toggleProVoice() {
    const chk = document.getElementById('voiceEnabled');
    if (!chk) return;
    const nextState = !chk.checked;
    chk.checked = nextState;
    syncProVoiceButtonState();

    const devType = detectScoreboardDeviceType();
    const cfg = resolveLatestCustomRuleForUI();
    if (cfg) cfg.voice_enabled = nextState;
    const devOverrides = loadDeviceSpecificOverrides(devType);
    devOverrides.voice_enabled = nextState;
    saveDeviceSpecificOverrides(devOverrides, devType);

    if (chk.checked && typeof speak === 'function') {
        speak('음성 안내가 켜졌습니다.');
    }
}

function syncProVoiceButtonState() {
    const chk = document.getElementById('voiceEnabled');
    if (!chk) return;
    setSbDrawerSegActive('voice_enabled', String(chk.checked));

    const btn = document.getElementById('btnProVoiceToggle');
    if (!btn) return;
    if (chk.checked) {
        btn.classList.add('is-active');
        btn.innerHTML = '🎙 음성';
    } else {
        btn.classList.remove('is-active');
        btn.innerHTML = '🔇 음소거';
    }
}

// 전역 바인딩
window.detectScoreboardDeviceType = detectScoreboardDeviceType;
window.resolveLatestCustomRuleForUI = resolveLatestCustomRuleForUI;
window.getResolvedScoreboardRatioMode = getResolvedScoreboardRatioMode;
window.fallbackApplyAspectRatioDirectly = fallbackApplyAspectRatioDirectly;
window.handleProAspectRatioClick = handleProAspectRatioClick;
window.openSbDrawer = openSbDrawer;
window.closeSbDrawers = closeSbDrawers;
window.toggleProVoice = toggleProVoice;
window.syncProVoiceButtonState = syncProVoiceButtonState;
window.updateSbDrawerOption = updateSbDrawerOption;
window.resetCurrentDeviceSbOptions = resetCurrentDeviceSbOptions;