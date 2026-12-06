// static/js/auth/system_config_part02.js — system_config.js 분할본 (2/2, 원본 L360-L717)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function updateFoulFloorZero (원본 L360-L382)
//   - function updateInactivityTimeout (원본 L385-L409)
//   - function updateBracketTabVisible (원본 L412-L435)
//   - function applyBracketTabVisibility (원본 L438-L451)
//   - function updateSimTestVisible (원본 L454-L474)
//   - function applySimTestVisibility (원본 L477-L482)
//   - function updateAllowTableDupLogin (원본 L485-L510)
//   - function updateTvMonitorId (원본 L513-L533)
//   - function setGeminiVisionModelPreset (원본 L539-L545)
//   - function renderGeminiVisionConfigUI (원본 L547-L588)
//   - function loadGeminiVisionConfig (원본 L590-L602)
//   - function saveGeminiVisionConfig (원본 L604-L635)
//   - function clearGeminiVisionApiKey (원본 L637-L660)
//   - function testGeminiVisionConnection (원본 L662-L695)
//   - window.initSettingsCardCollapsibles = ... (원본 L698-L698)
//   - window.toggleSettingsCard = ... (원본 L699-L699)
//   - window.setAllSettingsCards = ... (원본 L700-L700)
//   - window.saveCurrentSettingsCardsAsDefault = ... (원본 L701-L701)
//   - window.resetSettingsCardsToDefault = ... (원본 L702-L702)
//   - window.loadSystemConfig = ... (원본 L703-L703)
//   - window.updateVoiceDialect = ... (원본 L704-L704)
//   - window.updateFoulFloorZero = ... (원본 L705-L705)
//   - window.updateInactivityTimeout = ... (원본 L706-L706)
//   - window.updateBracketTabVisible = ... (원본 L707-L707)
//   - window.applyBracketTabVisibility = ... (원본 L708-L708)
//   - window.updateSimTestVisible = ... (원본 L709-L709)
//   - window.applySimTestVisibility = ... (원본 L710-L710)
//   - window.updateAllowTableDupLogin = ... (원본 L711-L711)
//   - window.updateTvMonitorId = ... (원본 L712-L712)
//   - window.setGeminiVisionModelPreset = ... (원본 L713-L713)
//   - window.loadGeminiVisionConfig = ... (원본 L714-L714)
//   - window.saveGeminiVisionConfig = ... (원본 L715-L715)
//   - window.clearGeminiVisionApiKey = ... (원본 L716-L716)
//   - window.testGeminiVisionConnection = ... (원본 L717-L717)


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