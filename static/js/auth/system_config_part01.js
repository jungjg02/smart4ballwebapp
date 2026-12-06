// static/js/auth/system_config_part01.js — system_config.js 분할본 (1/2, 원본 L4-L357)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - const SETTINGS_CARD_STATE_STORAGE_KEY (원본 L4-L4)
//   - const SETTINGS_CARD_DEFAULT_STORAGE_KEY (원본 L5-L5)
//   - let cachedDefaultSettingsCardLayout (원본 L7-L18)
//   - function getStoredSettingsCardStates (원본 L24-L35)
//   - function saveStoredSettingsCardStates (원본 L37-L41)
//   - function collectCurrentSettingsCardStates (원본 L43-L53)
//   - function applySettingsCardState (원본 L55-L76)
//   - function initSettingsCardCollapsibles (원본 L78-L117)
//   - function toggleSettingsCard (원본 L119-L129)
//   - function setAllSettingsCards (원본 L131-L144)
//   - function saveCurrentSettingsCardsAsDefault (원본 L146-L176)
//   - function resetSettingsCardsToDefault (원본 L178-L205)
//   - call document.addEventListener (원본 L207-L209)
//   - function loadSystemConfig (원본 L215-L336)
//     + 설정 카드 드래그 순서 복원 훅: 서버 동기화 직후 applyServerSettingsCardOrder() 호출
//       (settings_card_drag.js 연동, 2026-12-01 추가 — 그 외 로직 변경 없음)
//   - function updateVoiceDialect (원본 L342-L357)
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

            // 설정 카드 드래그 순서 복원 (settings_card_drag.js 연동): 서버 저장 순서
            // settings_cards_order_layout 이 있으면 우선 적용하고, 없으면 localStorage 미러는
            // settings_card_drag.js 의 DOMContentLoaded 부팅 시 이미 적용된 상태이다.
            // initSettingsCardCollapsibles() 재호출은 펼침/숨김만 적용하고 DOM 순서를 바꾸지 않으므로
            // 여기서 적용한 순서는 유지된다.
            if (typeof initSettingsCardDrag === 'function') {
                initSettingsCardDrag();
            }
            if (data.settings_cards_order_layout !== undefined && data.settings_cards_order_layout !== '' && typeof applyServerSettingsCardOrder === 'function') {
                applyServerSettingsCardOrder(data.settings_cards_order_layout);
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