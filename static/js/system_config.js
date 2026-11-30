// static/js/system_config.js
// 시스템 환경설정(음성 사투리, 파울 하한선 옵션, 미조작 자동 로그아웃 시간, 대진표 탭 표시 여부, TV 모니터링 ID, 가상 대전 테스트 버튼 노출 여부, 테이블 ID 중복 접속 허용, Gemini AI 영수증 스캔 API 키·모델 관리) 로드/저장 및 설정 탭 카드 펼침·숨김 상태 기억/기본 보기 서버 동기화 전담 모듈

const SETTINGS_CARD_STATE_STORAGE_KEY = 'billiards_settings_card_states_v1';
const SETTINGS_CARD_DEFAULT_STORAGE_KEY = 'billiards_settings_card_default_v1';

let cachedDefaultSettingsCardLayout = (function loadInitialDefaultCardLayout() {
    try {
        const raw = localStorage.getItem(SETTINGS_CARD_DEFAULT_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        }
    } catch (e) {}
    return null;
})();

// =========================================================================
// 1. 설정 탭 카드 펼침 / 숨김, 마지막 상태 기억 및 사용자 지정 기본 보기 동기화
// =========================================================================

function getStoredSettingsCardStates() {
    try {
        const raw = localStorage.getItem(SETTINGS_CARD_STATE_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        }
    } catch (e) {}
    return {};
}

function saveStoredSettingsCardStates(statesMap) {
    try {
        localStorage.setItem(SETTINGS_CARD_STATE_STORAGE_KEY, JSON.stringify(statesMap || {}));
    } catch (e) {}
}

function collectCurrentSettingsCardStates() {
    const cards = document.querySelectorAll('#tab-settings .card[data-settings-card]');
    const currentMap = {};
    cards.forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (cardKey) {
            currentMap[cardKey] = !cardEl.classList.contains('is-collapsed');
        }
    });
    return currentMap;
}

function applySettingsCardState(cardEl, isExpanded, persist = true) {
    if (!cardEl) return;
    const cardKey = cardEl.getAttribute('data-settings-card');
    const bodyEl = cardEl.querySelector(':scope > .settings-card-body');
    const pillEl = cardEl.querySelector(':scope > .settings-card-header .settings-card-toggle-pill');

    if (isExpanded) {
        cardEl.classList.remove('is-collapsed');
        if (bodyEl) bodyEl.style.display = '';
        if (pillEl) pillEl.innerText = '▼ 펼침';
    } else {
        cardEl.classList.add('is-collapsed');
        if (bodyEl) bodyEl.style.display = 'none';
        if (pillEl) pillEl.innerText = '▶ 숨김';
    }

    if (persist && cardKey) {
        const states = getStoredSettingsCardStates();
        states[cardKey] = Boolean(isExpanded);
        saveStoredSettingsCardStates(states);
    }
}

function initSettingsCardCollapsibles() {
    // 동호회 전용 운영자(club_admin) 세션에서는 최고 관리자 전용 Gemini API 키 설정 카드 제거
    if (typeof currentUserRole !== 'undefined' && currentUserRole === 'club_admin') {
        document.querySelectorAll('#tab-settings .card[data-settings-card="gemini_vision_receipt"]').forEach(el => el.remove());
    }

    const cards = document.querySelectorAll('#tab-settings .card[data-settings-card]');
    if (!cards.length) return;

    const storedStates = getStoredSettingsCardStates();
    const customDefaultMap = (cachedDefaultSettingsCardLayout && typeof cachedDefaultSettingsCardLayout === 'object')
        ? cachedDefaultSettingsCardLayout
        : {};

    cards.forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (!cardKey) return;

        let isExpanded;
        if (Object.prototype.hasOwnProperty.call(storedStates, cardKey)) {
            isExpanded = Boolean(storedStates[cardKey]);
        } else if (Object.prototype.hasOwnProperty.call(customDefaultMap, cardKey)) {
            isExpanded = Boolean(customDefaultMap[cardKey]);
        } else {
            isExpanded = (cardEl.getAttribute('data-default-open') === 'true');
        }

        const headerEl = cardEl.querySelector(':scope > .settings-card-header');
        if (headerEl && headerEl.getAttribute('data-collapsible-bound') !== '1') {
            headerEl.setAttribute('data-collapsible-bound', '1');
            headerEl.addEventListener('click', (e) => {
                // 헤더 우측의 기능 실행 버튼(일괄 로그아웃, 전체 초기화 등) 클릭 시에는 접기/펼치기 동작 제외
                if (e.target && e.target.closest('button, a, input, select')) return;
                toggleSettingsCard(cardKey);
            });
        }

        applySettingsCardState(cardEl, isExpanded, false);
    });
}

function toggleSettingsCard(cardKey) {
    if (!cardKey) return;
    const cardEl = document.querySelector(`#tab-settings .card[data-settings-card="${cardKey}"]`);
    if (!cardEl) return;
    const currentlyCollapsed = cardEl.classList.contains('is-collapsed');
    applySettingsCardState(cardEl, currentlyCollapsed, true);

    if (currentlyCollapsed && cardKey === 'gemini_vision_receipt' && typeof currentUserRole !== 'undefined' && currentUserRole === 'admin') {
        loadGeminiVisionConfig();
    }
}

function setAllSettingsCards(isExpanded) {
    const cards = document.querySelectorAll('#tab-settings .card[data-settings-card]');
    const states = getStoredSettingsCardStates();

    cards.forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (cardKey) {
            states[cardKey] = Boolean(isExpanded);
        }
        applySettingsCardState(cardEl, Boolean(isExpanded), false);
    });

    saveStoredSettingsCardStates(states);
}

function saveCurrentSettingsCardsAsDefault() {
    const currentMap = collectCurrentSettingsCardStates();
    if (!Object.keys(currentMap).length) return;

    cachedDefaultSettingsCardLayout = currentMap;
    try {
        localStorage.setItem(SETTINGS_CARD_DEFAULT_STORAGE_KEY, JSON.stringify(currentMap));
    } catch (e) {}
    saveStoredSettingsCardStates(currentMap);

    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            settings_cards_default_layout: JSON.stringify(currentMap)
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            const openCount = Object.values(currentMap).filter(Boolean).length;
            const totalCount = Object.keys(currentMap).length;
            alert(`✅ 현재 설정 화면 구성(펼침 ${openCount}개 / 숨김 ${totalCount - openCount}개)이 [기본 보기]로 저장되었습니다.\n\n다른 PC나 태블릿에서도 동일하게 동기화되며, 언제든 [🔄 기본 보기] 버튼으로 복원할 수 있습니다.`);
        } else {
            alert('기본 보기 서버 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

function resetSettingsCardsToDefault() {
    try {
        localStorage.removeItem(SETTINGS_CARD_STATE_STORAGE_KEY);
    } catch (e) {}

    const customDefaultMap = (cachedDefaultSettingsCardLayout && typeof cachedDefaultSettingsCardLayout === 'object')
        ? cachedDefaultSettingsCardLayout
        : {};

    const cards = document.querySelectorAll('#tab-settings .card[data-settings-card]');
    const restoredMap = {};

    cards.forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        let targetOpen;
        if (cardKey && Object.prototype.hasOwnProperty.call(customDefaultMap, cardKey)) {
            targetOpen = Boolean(customDefaultMap[cardKey]);
        } else {
            targetOpen = (cardEl.getAttribute('data-default-open') === 'true');
        }
        if (cardKey) {
            restoredMap[cardKey] = targetOpen;
        }
        applySettingsCardState(cardEl, targetOpen, false);
    });

    saveStoredSettingsCardStates(restoredMap);
}

document.addEventListener('DOMContentLoaded', () => {
    initSettingsCardCollapsibles();
});

// =========================================================================
// 2. 시스템 환경설정 일괄 조회 및 UI 동기화
// =========================================================================

function loadSystemConfig() {
    initSettingsCardCollapsibles();

    fetch(`/api/system/config?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            // 서버에 저장된 사용자 지정 기본 보기 카드 레이아웃 동기화
            if (data.settings_cards_default_layout !== undefined && data.settings_cards_default_layout !== '') {
                try {
                    const parsedLayout = JSON.parse(data.settings_cards_default_layout);
                    if (parsedLayout && typeof parsedLayout === 'object' && !Array.isArray(parsedLayout)) {
                        cachedDefaultSettingsCardLayout = parsedLayout;
                        localStorage.setItem(SETTINGS_CARD_DEFAULT_STORAGE_KEY, JSON.stringify(parsedLayout));
                        initSettingsCardCollapsibles();
                    }
                } catch (e) {}
            }

            // 사용자 정의 경기방식(룰) 목록 로드 및 드롭다운 반영
            if (data.custom_game_rules !== undefined) {
                try {
                    const parsedRules = JSON.parse(data.custom_game_rules);
                    if (Array.isArray(parsedRules)) {
                        cachedCustomGameRules = parsedRules;
                        localStorage.setItem(CUSTOM_GAME_RULES_STORAGE_KEY, JSON.stringify(parsedRules));
                    }
                } catch (e) {}
            }
            if (typeof renderCustomGameRulesList === 'function') {
                renderCustomGameRulesList();
            }
            if (typeof syncAllGameRuleDropdowns === 'function') {
                syncAllGameRuleDropdowns();
            }

            // 음성(사투리) 설정 로드
            if (data.voice_dialect) {
                currentVoiceDialect = data.voice_dialect;
                const selectEl = document.getElementById('voiceDialectSelect');
                if (selectEl) selectEl.value = currentVoiceDialect;
            }

            // 파울(-1점) 0점 하한선 방어 옵션 로드 (기본: false = 하한선 없음, 마이너스 허용)
            if (data.foul_floor_zero !== undefined) {
                currentFoulFloorZero = (data.foul_floor_zero === 'true');
                const foulSelect = document.getElementById('foulFloorZeroSelect');
                if (foulSelect) foulSelect.value = data.foul_floor_zero;
            } else {
                currentFoulFloorZero = false;
                const foulSelect = document.getElementById('foulFloorZeroSelect');
                if (foulSelect) foulSelect.value = 'false';
            }

            // 미조작 자동 로그아웃 제한시간(분) 로드 (기본: 10분)
            if (data.inactivity_timeout_minutes !== undefined) {
                const parsedMins = parseInt(data.inactivity_timeout_minutes, 10);
                currentInactivityMinutes = (!isNaN(parsedMins) && parsedMins > 0) ? parsedMins : 10;
            } else {
                currentInactivityMinutes = 10;
            }
            const inactivitySelect = document.getElementById('inactivityTimeoutSelect');
            if (inactivitySelect) {
                inactivitySelect.value = String(currentInactivityMinutes);
            }
            if (typeof resetIdleTimer === 'function') {
                resetIdleTimer();
            }
            if (typeof resetMatchInactivityTimer === 'function') {
                resetMatchInactivityTimer();
            }

            // 대진표 & 전체 전적 탭 표시/숨김 설정값 로드 (기본: show)
            if (data.bracket_tab_visible !== undefined) {
                currentBracketTabVisible = (data.bracket_tab_visible !== 'hide');
                const bracketSelect = document.getElementById('bracketTabVisibleSelect');
                if (bracketSelect) bracketSelect.value = data.bracket_tab_visible;
            } else {
                currentBracketTabVisible = true;
                const bracketSelect = document.getElementById('bracketTabVisibleSelect');
                if (bracketSelect) bracketSelect.value = 'show';
            }
            applyBracketTabVisibility();

            // 안드로이드 TV 모니터링 허용 사용자 ID 설정값 로드
            if (data.tv_monitor_id !== undefined) {
                const tvInput = document.getElementById('tvMonitorIdInput');
                if (tvInput) tvInput.value = data.tv_monitor_id;
            }

            // 1,000건 가상 대전 테스트 버튼 표시/숨김 설정값 로드 (기본: hide)
            if (data.sim_test_visible !== undefined) {
                currentSimTestVisible = (data.sim_test_visible === 'show');
                const simSelect = document.getElementById('simTestVisibleSelect');
                if (simSelect) simSelect.value = data.sim_test_visible;
            } else {
                currentSimTestVisible = false;
                const simSelect = document.getElementById('simTestVisibleSelect');
                if (simSelect) simSelect.value = 'hide';
            }
            applySimTestVisibility();

            // 테이블 ID 중복 접속 허용 여부 로드 (기본: false = 중복 접속 차단)
            if (data.allow_table_duplicate_login !== undefined) {
                currentAllowTableDupLogin = (data.allow_table_duplicate_login === 'true');
                const dupSelect = document.getElementById('allowTableDupLoginSelect');
                if (dupSelect) dupSelect.value = data.allow_table_duplicate_login;
            } else {
                currentAllowTableDupLogin = false;
                const dupSelect = document.getElementById('allowTableDupLoginSelect');
                if (dupSelect) dupSelect.value = 'false';
            }

            // 관리자 모드일 때만 로컬 디스크 & rclone 자동 백업 스케줄러 및 Gemini AI 영수증 스캔 설정 동기화
            if (typeof currentUserRole !== 'undefined' && currentUserRole === 'admin') {
                if (typeof loadAutoBackupList === 'function') {
                    loadAutoBackupList();
                }
                loadGeminiVisionConfig();
            }
        })
        .catch(err => console.warn('시스템 설정 로딩 실패:', err));
}

// =========================================================================
// 3. 개별 시스템 환경설정 저장 및 즉시 반영
// =========================================================================

function updateVoiceDialect() {
    const dialect = document.getElementById('voiceDialectSelect').value;
    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ voice_dialect: dialect })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            currentVoiceDialect = dialect;
            alert('음성(사투리) 설정이 저장되었습니다.');
            if (typeof speak === 'function') {
                speak('설정이 변경되었습니다.');
            }
        }
    });
}

// 파울(-1점) 점수 하한선 옵션 저장 함수 (false: 하한선 없음/마이너스 허용, true: 0점 하한선 방어)
function updateFoulFloorZero() {
    const val = document.getElementById('foulFloorZeroSelect').value;
    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ foul_floor_zero: val })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            currentFoulFloorZero = (val === 'true');
            const label = currentFoulFloorZero
                ? '0점 하한선 방어 (0점 아래로 내려가지 않음)'
                : '하한선 없음 (마이너스 점수 허용 - 기본)';
            alert(`파울(-1점) 하한선 옵션이 [${label}]으로 저장되었습니다.`);
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

// 미조작 자동 로그아웃 제한시간(분) 저장 함수
function updateInactivityTimeout() {
    const selectEl = document.getElementById('inactivityTimeoutSelect');
    if (!selectEl) return;
    const mins = parseInt(selectEl.value, 10) || 10;

    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ inactivity_timeout_minutes: String(mins) })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            currentInactivityMinutes = mins;
            if (typeof resetIdleTimer === 'function') resetIdleTimer();
            if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();
            alert(`미조작 자동 로그아웃 제한시간이 [${mins}분]으로 저장되었습니다.`);
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

// 대진표 & 전체 전적 탭 보이기/숨기기 설정 저장 함수
function updateBracketTabVisible() {
    const selectEl = document.getElementById('bracketTabVisibleSelect');
    if (!selectEl) return;
    const val = selectEl.value;

    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ bracket_tab_visible: val })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            currentBracketTabVisible = (val !== 'hide');
            applyBracketTabVisibility();
            alert(`대진표 & 전체 전적 탭이 [${currentBracketTabVisible ? '보이기' : '숨기기'}] 처리되었습니다.`);
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

// 상단 메뉴바의 대진표 & 전체 전적 탭 표시 상태를 즉시 전환하는 헬퍼 함수
function applyBracketTabVisibility() {
    const bracketBtn = document.getElementById('btnTabBracket');
    const bracketTab = document.getElementById('tab-bracket');

    if (bracketBtn) {
        bracketBtn.style.display = currentBracketTabVisible ? '' : 'none';
    }

    if (!currentBracketTabVisible && bracketTab && bracketTab.classList.contains('active')) {
        if (typeof switchTab === 'function') {
            switchTab('settings');
        }
    }
}

// 1,000건 가상 대전 테스트 버튼 보이기/숨기기 설정 저장 함수
function updateSimTestVisible() {
    const val = document.getElementById('simTestVisibleSelect').value;
    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ sim_test_visible: val })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            currentSimTestVisible = (val === 'show');
            applySimTestVisibility();
            alert(`가상 대전 테스트 버튼이 [${val === 'show' ? '보이기' : '숨기기'}] 처리되었습니다.`);
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

// 화면에 렌더링된 가상 대전 테스트 버튼들의 표시 상태를 일괄 전환하는 헬퍼 함수
function applySimTestVisibility() {
    const buttons = document.querySelectorAll('.btn-sim-test');
    buttons.forEach(btn => {
        btn.style.display = currentSimTestVisible ? 'inline-block' : 'none';
    });
}

// 테이블 ID 중복 접속 허용(ON/OFF) 설정 저장 함수
function updateAllowTableDupLogin() {
    const selectEl = document.getElementById('allowTableDupLoginSelect');
    if (!selectEl) return;
    const val = selectEl.value;

    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ allow_table_duplicate_login: val })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            currentAllowTableDupLogin = (val === 'true');
            const label = currentAllowTableDupLogin
                ? 'ON - 중복 접속 허용 (다중 기기 동시 접속)'
                : 'OFF - 중복 접속 차단 (1기기 전용)';
            alert(`테이블 ID 중복 접속 허용 설정이 [${label}]으로 저장되었습니다.`);
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

// 관리자 모드: 안드로이드 TV 모니터링 대상 ID 저장 함수
function updateTvMonitorId() {
    const tvInput = document.getElementById('tvMonitorIdInput');
    const tvId = tvInput ? tvInput.value.trim() : '';

    fetch('/api/system/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ tv_monitor_id: tvId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert('안드로이드 TV 모니터링 허용 ID 설정이 저장되었습니다.');
        } else {
            alert(data.message || '설정 저장에 실패했습니다.');
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

// =========================================================================
// 4. Gemini Vision AI 영수증 품목 스캔 API 키 · 모델 설정 (최고 관리자 전용)
// =========================================================================

function setGeminiVisionModelPreset(modelName) {
    const inp = document.getElementById('geminiVisionModelInput');
    if (inp && modelName) {
        inp.value = modelName;
        inp.focus();
    }
}

function renderGeminiVisionConfigUI(data) {
    const badgeEl = document.getElementById('geminiVisionStatusBadge');
    const keyInfoEl = document.getElementById('geminiVisionCurrentKeyInfo');
    const modelInp = document.getElementById('geminiVisionModelInput');
    const clearBtn = document.getElementById('btnClearGeminiApiKey');

    const configured = Boolean(data && data.configured);
    const modelStr = (data && data.model) ? String(data.model) : 'gemini-flash-lite-latest';
    const maskedKey = (data && data.masked_key) ? String(data.masked_key) : '';
    const keySource = (data && data.key_source) ? String(data.key_source) : 'none';

    if (modelInp) {
        modelInp.value = modelStr;
    }

    if (badgeEl) {
        if (configured) {
            badgeEl.innerText = `✨ 연동 활성 (${modelStr})`;
            badgeEl.style.background = 'rgba(0, 230, 118, 0.16)';
            badgeEl.style.color = '#00e676';
            badgeEl.style.borderColor = '#00e676';
        } else {
            badgeEl.innerText = '미설정 (기본 OCR 폴백)';
            badgeEl.style.background = 'rgba(148, 163, 184, 0.14)';
            badgeEl.style.color = '#94a3b8';
            badgeEl.style.borderColor = '#475569';
        }
    }

    if (keyInfoEl) {
        if (configured) {
            const srcLabel = keySource === 'env' ? '환경변수' : '서버 DB';
            keyInfoEl.innerHTML = `<span style="color:#00e676; font-weight:bold;">✅ 등록됨 (${srcLabel}: ${maskedKey})</span>`;
        } else {
            keyInfoEl.innerHTML = '<span style="color:#94a3b8;">등록된 API 키 없음</span>';
        }
    }

    if (clearBtn) {
        clearBtn.style.display = (keySource === 'db') ? 'inline-block' : 'none';
    }
}

function loadGeminiVisionConfig() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    if (!document.getElementById('geminiVisionStatusBadge')) return;

    fetch(`/api/system/gemini_vision/config?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (data && data.status === 'ok') {
                renderGeminiVisionConfigUI(data);
            }
        })
        .catch(() => {});
}

function saveGeminiVisionConfig() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;

    const keyInp = document.getElementById('geminiApiKeyInput');
    const modelInp = document.getElementById('geminiVisionModelInput');
    const apiKey = keyInp ? keyInp.value.trim() : '';
    const model = modelInp ? (modelInp.value.trim() || 'gemini-flash-lite-latest') : 'gemini-flash-lite-latest';

    const payload = { model: model };
    if (apiKey) {
        payload.api_key = apiKey;
    }

    fetch('/api/system/gemini_vision/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            if (keyInp) keyInp.value = '';
            renderGeminiVisionConfigUI(data);
            alert(data.message || '✅ Gemini Vision 영수증 스캔 설정이 저장되었습니다.');
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('Gemini 설정 저장 중 오류가 발생했습니다: ' + err);
    });
}

function clearGeminiVisionApiKey() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    if (!confirm('서버 DB에 저장된 Gemini API 키를 삭제하시겠습니까?\n삭제 후에는 영수증 스캔 시 기본 OCR로 동작합니다.')) return;

    fetch('/api/system/gemini_vision/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ clear_key: true })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            const keyInp = document.getElementById('geminiApiKeyInput');
            if (keyInp) keyInp.value = '';
            renderGeminiVisionConfigUI(data);
            alert(data.message || '저장된 Gemini API 키가 삭제되었습니다.');
        } else {
            alert('API 키 삭제 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('API 키 삭제 중 오류가 발생했습니다: ' + err);
    });
}

function testGeminiVisionConnection() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;

    const btn = document.getElementById('btnTestGeminiVision');
    const origText = btn ? btn.innerText : '🔌 연결 테스트';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 연결 확인 중...';
    }

    const keyInp = document.getElementById('geminiApiKeyInput');
    const modelInp = document.getElementById('geminiVisionModelInput');
    const apiKey = keyInp ? keyInp.value.trim() : '';
    const model = modelInp ? (modelInp.value.trim() || 'gemini-flash-lite-latest') : 'gemini-flash-lite-latest';

    fetch('/api/system/gemini_vision/test', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ api_key: apiKey, model: model })
    })
    .then(res => res.json())
    .then(data => {
        alert(data.message || (data.status === 'ok' ? '✅ Gemini Vision 연결 성공!' : '❌ 연결 실패'));
    })
    .catch(err => {
        alert('연결 테스트 요청 중 오류가 발생했습니다: ' + err);
    })
    .finally(() => {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
        }
    });
}

// 전역 바인딩
window.initSettingsCardCollapsibles = initSettingsCardCollapsibles;
window.toggleSettingsCard = toggleSettingsCard;
window.setAllSettingsCards = setAllSettingsCards;
window.saveCurrentSettingsCardsAsDefault = saveCurrentSettingsCardsAsDefault;
window.resetSettingsCardsToDefault = resetSettingsCardsToDefault;
window.loadSystemConfig = loadSystemConfig;
window.updateVoiceDialect = updateVoiceDialect;
window.updateFoulFloorZero = updateFoulFloorZero;
window.updateInactivityTimeout = updateInactivityTimeout;
window.updateBracketTabVisible = updateBracketTabVisible;
window.applyBracketTabVisibility = applyBracketTabVisibility;
window.updateSimTestVisible = updateSimTestVisible;
window.applySimTestVisibility = applySimTestVisibility;
window.updateAllowTableDupLogin = updateAllowTableDupLogin;
window.updateTvMonitorId = updateTvMonitorId;
window.setGeminiVisionModelPreset = setGeminiVisionModelPreset;
window.loadGeminiVisionConfig = loadGeminiVisionConfig;
window.saveGeminiVisionConfig = saveGeminiVisionConfig;
window.clearGeminiVisionApiKey = clearGeminiVisionApiKey;
window.testGeminiVisionConnection = testGeminiVisionConnection;