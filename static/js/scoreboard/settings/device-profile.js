// static/js/scoreboard/settings/device-profile.js
// [분할] 원본: static/js/scoreboard_ui_settings.js (L1–L215) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: device profile + base rule config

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
            shot_clock_ext_enabled: true,
            time_ext_count: 2,
            warn_10s: true,
            warn_5s: false,
            warn_expired: true,
            control_panel_pos: 'center',
            clock_format: 'ms',
            auto_save_scorecard: true,
            auto_capture_final_screen: false,
            sfx_enabled: false,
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
        merged.sfx_enabled = false;
    }
    const extSettings = (typeof normalizeShotClockExtensionConfig === 'function')
        ? normalizeShotClockExtensionConfig(merged)
        : { enabled: merged.shot_clock_ext_enabled !== false, count: 2 };
    merged.shot_clock_ext_enabled = extSettings.enabled;
    merged.time_ext_count = extSettings.count;
    // 2026-12-25: 효과음 기본 꺼짐 전환. 기존 기기에 켜짐으로 저장돼 있어도
    // 사용자가 설정에서 다시 '사용'을 누르기 전까지는 꺼진 상태로 본다.
    try {
        if (localStorage.getItem('billiards_sfx_opt_in_20261225') !== '1') {
            merged.sfx_enabled = false;
        }
    } catch (e) {
        merged.sfx_enabled = false;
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
    if (sfxChk) sfxChk.checked = (merged.sfx_enabled === true);

    if (Array.isArray(sbState.players)) {
        const extCnt = merged.time_ext_count;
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

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.detectScoreboardDeviceType = detectScoreboardDeviceType;
window.resolveLatestCustomRuleForUI = resolveLatestCustomRuleForUI;
window.getResolvedScoreboardRatioMode = getResolvedScoreboardRatioMode;
