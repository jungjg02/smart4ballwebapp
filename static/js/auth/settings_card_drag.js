// static/js/auth/settings_card_drag.js
// 설정 탭 카드 드래그 순서 변경 (HTML5 드래그앤드롭, 마우스 전용, 외부 의존성 없음)
// - 핸들: .settings-card-header (헤더 안 button/a/input/select 는 드래그 시작에서 제외, 기존 동작 유지)
// - 드래그 대상: #tab-settings 직계 .card[data-settings-card] 17개 카드 전체(헤더+본문 한 덩어리)
//   .settings-toolbar 는 카드가 아니므로 드래그 대상/삽입 대상에서 제외되고 항상 최상단에 고정됨
// - 순서 저장: 서버 키 settings_cards_order_layout (POST /api/system/config, admin만 시도,
//   실패/401 시 조용히 localStorage에만 저장) + localStorage 미러 billiards_settings_card_order_v1
// - 순서 복원: loadSystemConfig() 서버 동기화 이후(hook: system_config_part01.js) 서버값 우선,
//   없으면 localStorage 미러. 없는 키 무시, 새로 추가된 카드는 끝에 배치
// - 펼침/숨김, 기본 보기 저장/복원, 토글 동작은 건드리지 않음 (순서만 DOM appendChild 순서로 변경)
// - 로드 위치: templates/index.html, system_config_part02.js 직후

const SETTINGS_CARD_ORDER_STORAGE_KEY = 'billiards_settings_card_order_v1';
const SETTINGS_CARD_ORDER_SERVER_KEY = 'settings_cards_order_layout';

const settingsCardDragState = {
    draggedCard: null,      // 현재 드래그 중인 카드 엘리먼트
    dropTarget: null,       // 삽입 위치 표시 중인 카드 엘리먼트
    dropBefore: true,       // dropTarget 앞(true) / 뒤(false)에 삽입
    armed: false,           // 헤더 mousedown 으로 드래그 시작이 허용된 상태
    dragStarted: false,     // 이번 드래그에서 dragstart 가 실제로 발생했는지
    mouseDownX: null,
    mouseDownY: null,
    movedBeyondThreshold: false,
    originalNextSibling: null, // 드래그 시작 시점의 원래 위치 (다음 형제, null이면 맨 끝이었음)
    originalParent: null,      // 드래그 시작 시점의 부모 (#tab-settings)
    dropCompleted: false       // 유효한 드롭(카드 위)이 완료됐는지
};

let suppressHeaderClickUntil = 0;

function isSettingsCardDragClickSuppressed() {
    return Date.now() < suppressHeaderClickUntil;
}

function suppressNextHeaderClick(ms) {
    suppressHeaderClickUntil = Math.max(suppressHeaderClickUntil, Date.now() + ms);
}

// =========================================================================
// 1. 카드 목록 / 순서 수집 · 저장 · 복원
// =========================================================================

function getSettingsCards() {
    return Array.from(document.querySelectorAll('#tab-settings .card[data-settings-card]'));
}

function collectSettingsCardOrder() {
    const order = [];
    getSettingsCards().forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (cardKey) order.push(cardKey);
    });
    return order;
}

function getStoredSettingsCardOrder() {
    try {
        const raw = localStorage.getItem(SETTINGS_CARD_ORDER_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return null;
        const order = parsed.filter(key => typeof key === 'string' && key);
        return order.length ? order : null;
    } catch (e) {
        return null;
    }
}

// club_admin 저장 시: 보이는 카드 4개의 새 순서만 반영하고, 지금 보이지 않는 카드(서버 순서에
// 있던 admin 전용 카드)는 저장된 상대 위치 그대로 유지한다. 같은 브라우저를 admin과
// club_admin이 공유해도 admin의 전체 순서가 club_admin 드래그로 날아가지 않게 하기 위함.
function mergeVisibleOrderIntoStored(visibleOrder) {
    const stored = getStoredSettingsCardOrder();
    if (!stored || !stored.length) return visibleOrder.slice();
    const visibleSet = new Set(visibleOrder);
    const merged = [];
    let visibleIdx = 0;
    stored.forEach(key => {
        if (visibleSet.has(key)) {
            merged.push(visibleOrder[visibleIdx++]);
        } else {
            merged.push(key);
        }
    });
    visibleOrder.slice(visibleIdx).forEach(key => {
        if (merged.indexOf(key) === -1) merged.push(key);
    });
    return merged;
}

// 드롭 완료 시 호출: localStorage에는 항상 저장하고, admin일 때만 서버에 POST 시도.
// 서버 저장 실패/401/네트워크 오류 시 조용히 넘어간다 (alert 없음, localStorage 미러 유지).
function saveSettingsCardOrder() {
    const visibleOrder = collectSettingsCardOrder();
    if (!visibleOrder.length) return [];

    const isAdmin = (typeof currentUserRole !== 'undefined' && currentUserRole === 'admin');
    const isClubAdmin = (typeof currentUserRole !== 'undefined' && currentUserRole === 'club_admin');
    const orderToStore = isClubAdmin ? mergeVisibleOrderIntoStored(visibleOrder) : visibleOrder;

    try {
        localStorage.setItem(SETTINGS_CARD_ORDER_STORAGE_KEY, JSON.stringify(orderToStore));
    } catch (e) {}

    if (isAdmin) {
        const body = {};
        body[SETTINGS_CARD_ORDER_SERVER_KEY] = JSON.stringify(visibleOrder);
        fetch('/api/system/config', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)
        })
        .then(res => res.json())
        .then(() => {})
        .catch(() => {});
    }
    return visibleOrder;
}

// 주어진 순서대로 카드를 재배열한다. 없는 키는 무시하고, 순서에 없는 카드(새로 추가된 카드)는
// 현재 상대 순서를 유지한 채 끝에 둔다. .settings-toolbar 는 건드리지 않으므로 최상단 고정.
function applySettingsCardOrder(order) {
    if (!Array.isArray(order) || !order.length) return false;
    const container = document.getElementById('tab-settings');
    if (!container) return false;

    const byKey = {};
    getSettingsCards().forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (cardKey) byKey[cardKey] = cardEl;
    });

    const seen = {};
    const orderedKeys = [];
    order.forEach(key => {
        if (typeof key === 'string' && key && byKey[key] && !seen[key]) {
            seen[key] = true;
            orderedKeys.push(key);
        }
    });
    if (!orderedKeys.length) return false;

    orderedKeys.forEach(key => container.appendChild(byKey[key]));
    // 순서에 없던 카드(신규 카드)는 끝에, 기존 상대 순서대로
    getSettingsCards().forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (cardKey && !seen[cardKey]) container.appendChild(cardEl);
    });
    return true;
}

function applyStoredSettingsCardOrder() {
    const stored = getStoredSettingsCardOrder();
    if (!stored) return false;
    return applySettingsCardOrder(stored);
}

// loadSystemConfig() 서버 동기화 직후(system_config_part01.js hook)에서 호출됨.
// 서버 값은 JSON.stringify(배열) 형태의 문자열로 오므로 한 번 파싱한다.
function applyServerSettingsCardOrder(rawValue) {
    let parsed = rawValue;
    if (typeof parsed === 'string') {
        try {
            parsed = JSON.parse(parsed);
        } catch (e) {
            return false;
        }
    }
    if (!Array.isArray(parsed)) return false;
    const order = parsed.filter(key => typeof key === 'string' && key);
    if (!order.length) return false;
    try {
        localStorage.setItem(SETTINGS_CARD_ORDER_STORAGE_KEY, JSON.stringify(order));
    } catch (e) {}
    return applySettingsCardOrder(order);
}

// =========================================================================
// 2. 드래그-클릭 충돌 방지
//    - 드래그가 실제로 발생한 뒤 따라오는 헤더 click이 토글을 일으키지 않도록 억제.
//    - 두 겹으로 막는다: (a) #tab-settings capture 단계 click 리스너가 전파를 차단
//      (capture는 헤더의 bubble 토글 핸들러보다 먼저 실행됨),
//      (b) window.toggleSettingsCard 래퍼가 억제 기간 중 호출을 무시
//      (part01의 click 핸들러는 전역 toggleSettingsCard를 호출하므로 래퍼가 적용됨).
//    - 이동 threshold 5px: mousedown 뒤 5px 초과 이동 후 mouseup 되면 click 억제.
// =========================================================================

function installToggleSettingsCardGuard() {
    if (window.__settingsCardDragToggleGuardInstalled) return;
    if (typeof window.toggleSettingsCard !== 'function') return;
    const originalToggleSettingsCard = window.toggleSettingsCard;
    window.__settingsCardDragToggleGuardInstalled = true;
    window.toggleSettingsCard = function (cardKey) {
        if (isSettingsCardDragClickSuppressed()) return;
        return originalToggleSettingsCard.apply(this, arguments);
    };
}

function bindHeaderClickSuppressor(container) {
    if (!container || container.getAttribute('data-settings-card-drag-click-guard') === '1') return;
    container.setAttribute('data-settings-card-drag-click-guard', '1');
    container.addEventListener('click', (e) => {
        if (!isSettingsCardDragClickSuppressed()) return;
        if (e.target && e.target.closest && e.target.closest('.settings-card-header')) {
            e.stopPropagation();
            e.preventDefault();
        }
    }, true);
}

// =========================================================================
// 3. HTML5 드래그앤드롭 바인딩
// =========================================================================

function clearDropIndicator() {
    document.querySelectorAll('#tab-settings .card[data-settings-card].settings-card-drop-before, #tab-settings .card[data-settings-card].settings-card-drop-after')
        .forEach(el => el.classList.remove('settings-card-drop-before', 'settings-card-drop-after'));
    settingsCardDragState.dropTarget = null;
}

function updateDropIndicator() {
    // 주의: clearDropIndicator()는 dropTarget을 null로 지우므로, 대상을 먼저 보관한 뒤 지운다.
    const target = settingsCardDragState.dropTarget;
    const before = settingsCardDragState.dropBefore;
    document.querySelectorAll('#tab-settings .card[data-settings-card].settings-card-drop-before, #tab-settings .card[data-settings-card].settings-card-drop-after')
        .forEach(el => el.classList.remove('settings-card-drop-before', 'settings-card-drop-after'));
    if (!target || target === settingsCardDragState.draggedCard) return;
    target.classList.add(before ? 'settings-card-drop-before' : 'settings-card-drop-after');
}

function isDropBefore(cardEl, clientY) {
    const rect = cardEl.getBoundingClientRect();
    return (clientY - rect.top) < (rect.height / 2);
}

// 실수(유효하지 않은 곳에 드롭, 드래그 취소) 시 카드를 원래 자리로 되돌린다.
// originalNextSibling이 null이면 원래 맨 끝이었으므로 appendChild와 같다.
function restoreSettingsCardOriginalPosition() {
    const dragged = settingsCardDragState.draggedCard;
    const parent = settingsCardDragState.originalParent;
    if (!dragged || !parent) return;
    if (dragged.nextSibling !== settingsCardDragState.originalNextSibling) {
        parent.insertBefore(dragged, settingsCardDragState.originalNextSibling);
    }
}

// 빈 영역 드롭 등 유효하지 않은 드롭: 원래 자리로 되돌리고 저장하지 않는다.
function cancelSettingsCardDrop() {
    restoreSettingsCardOriginalPosition();
    const dragged = settingsCardDragState.draggedCard;
    if (dragged) dragged.classList.remove('settings-card-dragging');
    clearDropIndicator();
    settingsCardDragState.draggedCard = null;
    settingsCardDragState.dropTarget = null;
    settingsCardDragState.dragStarted = false;
    settingsCardDragState.armed = false;
    settingsCardDragState.originalNextSibling = null;
    settingsCardDragState.originalParent = null;
    settingsCardDragState.dropCompleted = false;
    // 드롭 직후 따라올 수 있는 헤더 click이 토글을 일으키지 않도록 억제
    suppressNextHeaderClick(400);
}

function finishSettingsCardDrop() {
    const dragged = settingsCardDragState.draggedCard;
    if (dragged) dragged.classList.remove('settings-card-dragging');
    clearDropIndicator();
    settingsCardDragState.draggedCard = null;
    settingsCardDragState.dropTarget = null;
    settingsCardDragState.dragStarted = false;
    settingsCardDragState.armed = false;
    settingsCardDragState.originalNextSibling = null;
    settingsCardDragState.originalParent = null;
    settingsCardDragState.dropCompleted = false;
    // 드롭 직후 따라올 수 있는 헤더 click이 토글을 일으키지 않도록 억제
    suppressNextHeaderClick(400);
    saveSettingsCardOrder();
}

// 카드 헤더에 "⬆ 맨 위로" 버튼을 추가한다. 아래쪽 카드를 위로 올릴 때
// 일일이 드래그하지 않고 한 번에 맨 위로 이동한다. 클릭하면 순서가 저장된다.
function addSettingsCardMoveToTopButton(cardEl) {
    if (!cardEl) return;
    const headerRight = cardEl.querySelector(':scope > .settings-card-header .settings-card-header-right')
        || cardEl.querySelector(':scope > .settings-card-header');
    if (!headerRight) return;
    if (headerRight.querySelector('.settings-card-move-top-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'settings-card-move-top-btn';
    btn.textContent = '⬆ 맨 위로';
    btn.title = '이 카드를 맨 위로 이동';
    btn.style.cssText = 'display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;font-size:0.8em;font-weight:800;white-space:nowrap;flex-shrink:0;border:1px solid #38bdf8;background:rgba(56,189,248,0.14);color:#38bdf8;cursor:pointer;';
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const container = document.getElementById('tab-settings');
        if (!container) return;
        const cards = getSettingsCards();
        if (!cards.length || cards[0] === cardEl) return;
        container.insertBefore(cardEl, cards[0]);
        saveSettingsCardOrder();
    });
    headerRight.appendChild(btn);
}

function bindSettingsCardDragHandlers(cardEl) {
    if (!cardEl || cardEl.getAttribute('data-settings-card-drag-bound') === '1') return;
    cardEl.setAttribute('data-settings-card-drag-bound', '1');
    cardEl.draggable = true;
    // 헤더에 "맨 위로" 버튼 추가
    addSettingsCardMoveToTopButton(cardEl);

    const cardKey = cardEl.getAttribute('data-settings-card');

    // mousedown: 헤더에서 시작된 좌클릭만 드래그 허용.
    // 헤더 안 button/a/input/select 위에서는 드래그를 시작하지 않고 기존 동작을 그대로 둔다.
    // 카드 본문에서 시작된 mousedown도 드래그를 시작하지 않는다.
    cardEl.addEventListener('mousedown', (e) => {
        if (e.button !== undefined && e.button !== 0) {
            settingsCardDragState.armed = false;
            return;
        }
        const inHeader = Boolean(e.target && e.target.closest && e.target.closest('.settings-card-header'));
        const onControl = Boolean(e.target && e.target.closest && e.target.closest('button, a, input, select'));
        settingsCardDragState.armed = Boolean(inHeader && !onControl);
        settingsCardDragState.mouseDownX = e.clientX;
        settingsCardDragState.mouseDownY = e.clientY;
        settingsCardDragState.movedBeyondThreshold = false;
    });

    cardEl.addEventListener('dragstart', (e) => {
        // 헤더가 아닌 곳에서 시작된 드래그는 취소 (본문 텍스트 선택·입력 필드 등 보호)
        if (!settingsCardDragState.armed) {
            e.preventDefault();
            return;
        }
        settingsCardDragState.draggedCard = cardEl;
        settingsCardDragState.dragStarted = true;
        // 실수 시 원래 자리로 되돌릴 수 있게 시작 위치를 기록한다.
        settingsCardDragState.originalParent = cardEl.parentNode;
        settingsCardDragState.originalNextSibling = cardEl.nextSibling;
        settingsCardDragState.dropCompleted = false;
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try {
                e.dataTransfer.setData('text/plain', cardKey || '');
            } catch (err) {}
        }
        cardEl.classList.add('settings-card-dragging');
    });

    cardEl.addEventListener('dragover', (e) => {
        if (!settingsCardDragState.draggedCard || settingsCardDragState.draggedCard === cardEl) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        settingsCardDragState.dropTarget = cardEl;
        settingsCardDragState.dropBefore = isDropBefore(cardEl, e.clientY);
        updateDropIndicator();
    });

    cardEl.addEventListener('dragleave', (e) => {
        // 카드 안에서 자식 요소로 이동한 경우는 표시 유지 (relatedTarget이 같은 카드 안이면 무시)
        if (e.relatedTarget && cardEl.contains(e.relatedTarget)) return;
        if (settingsCardDragState.dropTarget === cardEl) clearDropIndicator();
    });

    cardEl.addEventListener('drop', (e) => {
        if (!settingsCardDragState.draggedCard) return;
        e.preventDefault();
        e.stopPropagation();
        const container = document.getElementById('tab-settings');
        const target = settingsCardDragState.dropTarget || cardEl;
        const before = settingsCardDragState.dropBefore;
        if (container && settingsCardDragState.draggedCard !== target) {
            container.insertBefore(
                settingsCardDragState.draggedCard,
                before ? target : target.nextSibling
            );
        }
        // 카드 위에 떨어뜨린 유효한 드롭
        settingsCardDragState.dropCompleted = true;
        finishSettingsCardDrop();
    });

    cardEl.addEventListener('dragend', () => {
        // 드롭이 바깥(카드 밖)에서 끝나 click이 따라올 수 있으므로, 실제 드래그가
        // 발생했으면 헤더 click을 잠시 억제한다. (drop이 된 경우는 finish에서 이미 400ms 억제)
        cardEl.classList.remove('settings-card-dragging');
        clearDropIndicator();
        if (settingsCardDragState.dragStarted) suppressNextHeaderClick(300);
        // 유효한 드롭 없이 드래그가 끝나면(취소·바깥 드롭 등) 원래 자리로 되돌린다.
        if (settingsCardDragState.dragStarted && !settingsCardDragState.dropCompleted && settingsCardDragState.draggedCard) {
            restoreSettingsCardOriginalPosition();
        }
        settingsCardDragState.draggedCard = null;
        settingsCardDragState.dropTarget = null;
        settingsCardDragState.dragStarted = false;
        settingsCardDragState.armed = false;
        settingsCardDragState.originalNextSibling = null;
        settingsCardDragState.originalParent = null;
        settingsCardDragState.dropCompleted = false;
    });
}

// 툴바/카드 사이 빈 영역에 드롭하면: 첫 카드 위쪽이면 맨 앞, 그 외는 맨 끝에 삽입.
// (카드 위 drop은 카드의 drop 핸들러가 stopPropagation으로 처리하므로 여기로 오지 않음)
function bindSettingsCardContainerDragHandlers(container) {
    if (!container || container.getAttribute('data-settings-card-drag-container-bound') === '1') return;
    container.setAttribute('data-settings-card-drag-container-bound', '1');

    container.addEventListener('dragover', (e) => {
        if (!settingsCardDragState.draggedCard) return;
        if (e.target && e.target.closest && e.target.closest('.card[data-settings-card]')) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        // 빈 영역에서는 삽입 위치 표시를 하지 않는다 (여기에 드롭하면 원래 자리로 돌아감).
        clearDropIndicator();
    });

    container.addEventListener('drop', (e) => {
        if (!settingsCardDragState.draggedCard) return;
        if (e.target && e.target.closest && e.target.closest('.card[data-settings-card]')) return;
        e.preventDefault();
        // 빈 영역에 드롭하면 실수로 간주: 원래 자리로 되돌리고 저장하지 않는다.
        // (맨 끝으로 보내려면 마지막 카드 위에 직접 드롭하면 된다.)
        cancelSettingsCardDrop();
    });
}

function initSettingsCardDrag() {
    const container = document.getElementById('tab-settings');
    if (!container) return;
    installToggleSettingsCardGuard();
    bindHeaderClickSuppressor(container);
    bindSettingsCardContainerDragHandlers(container);
    getSettingsCards().forEach(bindSettingsCardDragHandlers);
}

// mousedown 뒤 5px 초과 이동 후 mouseup 되면(드래그가 dragstart까지 가지 않은 경우 포함)
// 그 직후의 헤더 click이 토글을 일으키지 않도록 억제한다.
document.addEventListener('mousemove', (e) => {
    if (!settingsCardDragState.armed || settingsCardDragState.mouseDownX === null) return;
    if (Math.abs(e.clientX - settingsCardDragState.mouseDownX) > 5 ||
        Math.abs(e.clientY - settingsCardDragState.mouseDownY) > 5) {
        settingsCardDragState.movedBeyondThreshold = true;
    }
});

document.addEventListener('mouseup', () => {
    if (settingsCardDragState.armed && settingsCardDragState.movedBeyondThreshold) {
        suppressNextHeaderClick(400);
    }
    settingsCardDragState.armed = false;
    settingsCardDragState.mouseDownX = null;
    settingsCardDragState.mouseDownY = null;
});

// DOMContentLoaded 시: 드래그 바인딩 + localStorage 미러 순서 복원.
// 서버 순서는 loadSystemConfig() 완료 후 hook(applyServerSettingsCardOrder)이 우선 적용한다.
function bootSettingsCardDrag() {
    initSettingsCardDrag();
    applyStoredSettingsCardOrder();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootSettingsCardDrag);
} else {
    bootSettingsCardDrag();
}

// 전역 바인딩 (system_config_part01.js hook 및 디버깅용)
window.initSettingsCardDrag = initSettingsCardDrag;
window.applySettingsCardOrder = applySettingsCardOrder;
window.applyServerSettingsCardOrder = applyServerSettingsCardOrder;
window.applyStoredSettingsCardOrder = applyStoredSettingsCardOrder;
window.saveSettingsCardOrder = saveSettingsCardOrder;
window.collectSettingsCardOrder = collectSettingsCardOrder;

// =========================================================================
// 설정 항목 바로가기 바 (2026-12-21)
// - 설정 탭 상단(#settingsShortcutBar)에 카드별 바로가기 버튼을 만든다.
// - 클릭하면 해당 카드로 스크롤 이동하고, 접혀 있으면 펼친다.
// - 정렬: 최근 클릭한 항목이 앞으로 오며, 순서를 localStorage에 저장해
//   다음 접속에도 유지한다. 처음에는 현재 카드 순서대로.
// - 카드 연결은 data-settings-card 식별자 기준이라 드래그 재정렬에도 깨지지 않는다.
// =========================================================================

const SETTINGS_SHORTCUT_RECENT_KEY = 'billiards_settings_shortcut_recent_v1';

function getSettingsShortcutRecent() {
    try {
        const parsed = JSON.parse(localStorage.getItem(SETTINGS_SHORTCUT_RECENT_KEY) || '[]');
        return Array.isArray(parsed) ? parsed.filter(k => typeof k === 'string' && k) : [];
    } catch (e) {
        return [];
    }
}

function settingsShortcutLabel(cardEl) {
    const h2 = cardEl.querySelector(':scope > .settings-card-header h2');
    let label = h2 ? h2.textContent.trim() : (cardEl.getAttribute('data-settings-card') || '');
    label = label.replace(/^[^0-9A-Za-z가-힣]+/, '').split('(')[0].trim();
    return label || cardEl.getAttribute('data-settings-card') || '';
}

function renderSettingsShortcutBar() {
    const wrap = document.getElementById('settingsShortcutButtons');
    if (!wrap) return;
    const cards = getSettingsCards().filter(cardEl => {
        return window.getComputedStyle(cardEl).display !== 'none';
    });
    const recent = getSettingsShortcutRecent();
    const recentRank = new Map(recent.map((key, idx) => [key, idx]));
    const ordered = cards.slice().sort((a, b) => {
        const ra = recentRank.has(a.getAttribute('data-settings-card'))
            ? recentRank.get(a.getAttribute('data-settings-card')) : Number.MAX_SAFE_INTEGER;
        const rb = recentRank.has(b.getAttribute('data-settings-card'))
            ? recentRank.get(b.getAttribute('data-settings-card')) : Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return cards.indexOf(a) - cards.indexOf(b);
    });

    wrap.innerHTML = '';
    ordered.forEach(cardEl => {
        const cardKey = cardEl.getAttribute('data-settings-card');
        if (!cardKey) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'settings-shortcut-btn' + (recentRank.has(cardKey) ? ' is-recent' : '');
        btn.textContent = settingsShortcutLabel(cardEl);
        btn.title = settingsShortcutLabel(cardEl);
        btn.setAttribute('data-shortcut-card', cardKey);
        btn.addEventListener('click', () => goToSettingsCard(cardKey));
        wrap.appendChild(btn);
    });
}

function goToSettingsCard(cardKey) {
    const cardEl = document.querySelector(`#tab-settings .card[data-settings-card="${cardKey}"]`);
    if (!cardEl) return;

    // 최근 클릭 순서를 앞으로 당겨 저장하고 바를 다시 정렬한다.
    const recent = getSettingsShortcutRecent().filter(k => k !== cardKey);
    recent.unshift(cardKey);
    try {
        localStorage.setItem(SETTINGS_SHORTCUT_RECENT_KEY, JSON.stringify(recent));
    } catch (e) {}
    renderSettingsShortcutBar();

    // 접혀 있으면 펼친다.
    if (cardEl.classList.contains('is-collapsed')) {
        if (typeof applySettingsCardState === 'function') {
            applySettingsCardState(cardEl, true, true);
        } else if (typeof toggleSettingsCard === 'function') {
            toggleSettingsCard(cardKey);
        }
        if (cardKey === 'gemini_vision_receipt'
            && typeof currentUserRole !== 'undefined' && currentUserRole === 'admin'
            && typeof loadGeminiVisionConfig === 'function') {
            loadGeminiVisionConfig();
        }
    }

    // 고정 바로가기 바 높이를 빼고 카드 제목이 보이게 이동한다.
    const bar = document.getElementById('settingsShortcutBar');
    const offset = (bar ? bar.offsetHeight : 0) + 10;
    const top = cardEl.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });

    // 도착한 카드를 잠깐 강조한다.
    const prevOutline = cardEl.style.outline;
    cardEl.style.outline = '2px solid var(--accent)';
    setTimeout(() => { cardEl.style.outline = prevOutline; }, 1200);
}

// 카드 순서 복원·역할별 카드 제거 뒤에도 바가 최신 상태가 되게 init에 연결한다.
const _initSettingsCardDragOriginal = initSettingsCardDrag;
initSettingsCardDrag = function () {
    _initSettingsCardDragOriginal();
    renderSettingsShortcutBar();
};
window.initSettingsCardDrag = initSettingsCardDrag;
window.renderSettingsShortcutBar = renderSettingsShortcutBar;
window.goToSettingsCard = goToSettingsCard;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderSettingsShortcutBar);
} else {
    renderSettingsShortcutBar();
}
