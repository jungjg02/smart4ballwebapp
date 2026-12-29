// static/js/scoreboard/settings/drawer.js
// [분할] 원본: static/js/scoreboard_ui_settings.js (L498–L627) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: drawer open/close + voice toggle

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
                p.timeExtensionsRemaining = (typeof normalizeShotClockExtensionConfig === 'function') ? normalizeShotClockExtensionConfig(baseCfg).count : 2;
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
    if (typeof window.lets2SyncDrawerControls === 'function') window.lets2SyncDrawerControls();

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

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.openSbDrawer = openSbDrawer;
window.closeSbDrawers = closeSbDrawers;
window.toggleProVoice = toggleProVoice;
window.syncProVoiceButtonState = syncProVoiceButtonState;
window.resetCurrentDeviceSbOptions = resetCurrentDeviceSbOptions;
