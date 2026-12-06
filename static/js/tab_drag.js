// static/js/tab_drag.js
// 상단 탭 버튼(#tabButtons) 마우스 드래그 순서 변경 — 네이티브 HTML5 DnD, 외부 의존성 없음.
// - 버튼 순서만 재배열 (콘텐츠 패널은 id로 표시되므로 switchTab 동작 무관).
// - 순서는 localStorage 'billiards_tab_order_v1'에 탭 ID 배열 JSON으로 저장.
// - renderClubTabs()가 버튼을 전부 재생성하므로, window.renderClubTabs를 래퍼로 감싸
//   매 렌더 직후 applyTabOrder()를 실행한다 (원본 함수 파일 수정 없음).
// - switchTab / renderClubTabs / accessClubTab 로직은 수정하지 않는다.
// 로드 위치: templates/index.html에서 main.js 직후 (club_operations_part04.js의 전역 노출 이후).

(function () {
    'use strict';

    var TAB_ORDER_KEY = 'billiards_tab_order_v1';
    var DRAG_THRESHOLD_PX = 5;

    var draggedBtn = null;
    var dragStartX = 0;
    var dragStartY = 0;
    var dragMovedBeyondThreshold = false;
    var suppressNextClick = false;
    var insertTargetBtn = null;
    var insertBefore = true;

    function getTabButtonsEl() {
        return document.getElementById('tabButtons');
    }

    // 버튼의 탭 ID: data-tab-id 우선, 없으면 onclick="switchTab('...')"에서 추출.
    function getTabId(btn) {
        if (!btn) return null;
        var dataId = btn.getAttribute('data-tab-id');
        if (dataId) return dataId;
        var onclickAttr = btn.getAttribute('onclick') || '';
        var m = onclickAttr.match(/switchTab\('([^']+)'\)/);
        return m ? m[1] : null;
    }

    function getTabButtons() {
        var container = getTabButtonsEl();
        if (!container) return [];
        return Array.prototype.slice.call(container.querySelectorAll('.tab-btn'));
    }

    function currentOrderIds() {
        return getTabButtons().map(getTabId).filter(function (id) { return id; });
    }

    function loadTabOrder() {
        try {
            var raw = window.localStorage.getItem(TAB_ORDER_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return null;
            return parsed.filter(function (id) { return typeof id === 'string' && id; });
        } catch (e) {
            return null;
        }
    }

    function saveTabOrder() {
        try {
            window.localStorage.setItem(TAB_ORDER_KEY, JSON.stringify(currentOrderIds()));
        } catch (e) {
            // 저장 실패(사생활 모드 등)는 조용히 무시 — 드래그 자체는 동작한다.
        }
    }

    // 저장된 순서대로 버튼 재배열. 없는 ID(삭제된 동호회)는 무시, 신규 탭은 끝에 둔다.
    // display:none인 탭(숨김 대진표)도 순서 배열에 유지하며 display는 건드리지 않는다.
    function applyTabOrder() {
        var container = getTabButtonsEl();
        if (!container) return; // .tab-container 없는 경우(당구대 유저 모드) 조용히 종료
        if (!document.querySelector('.tab-container')) return;
        var saved = loadTabOrder();
        if (!saved || !saved.length) return;
        var buttons = getTabButtons();
        if (!buttons.length) return;
        var byId = {};
        buttons.forEach(function (btn) {
            var id = getTabId(btn);
            if (id && !byId[id]) byId[id] = btn;
        });
        var ordered = [];
        saved.forEach(function (id) {
            if (byId[id]) ordered.push(byId[id]);
        });
        buttons.forEach(function (btn) {
            if (ordered.indexOf(btn) === -1) ordered.push(btn);
        });
        ordered.forEach(function (btn) { container.appendChild(btn); });
    }

    // 모든 탭 버튼에 draggable 부여 (renderClubTabs 재생성 후 새로 만든 버튼 포함).
    function ensureDraggable() {
        getTabButtons().forEach(function (btn) {
            if (btn.getAttribute('draggable') !== 'true') {
                btn.setAttribute('draggable', 'true');
            }
        });
    }

    function clearInsertIndicator() {
        if (insertTargetBtn) {
            insertTargetBtn.classList.remove('tab-drag-insert-before', 'tab-drag-insert-after');
            insertTargetBtn = null;
        }
    }

    // 마우스 X 기준 삽입 위치 계산. 드래그 중인 버튼은 제외하고,
    // 각 버튼의 가로 중점을 넘으면 그 버튼 앞에, 끝까지 넘으면 마지막 뒤에 삽입.
    function computeInsertPosition(clientX) {
        var buttons = getTabButtons().filter(function (btn) { return btn !== draggedBtn; });
        for (var i = 0; i < buttons.length; i++) {
            var rect = buttons[i].getBoundingClientRect();
            if (clientX < rect.left + rect.width / 2) {
                return { target: buttons[i], before: true };
            }
        }
        if (buttons.length) {
            return { target: buttons[buttons.length - 1], before: false };
        }
        return { target: null, before: true };
    }

    function showInsertIndicator(clientX) {
        clearInsertIndicator();
        var pos = computeInsertPosition(clientX);
        if (!pos.target) return;
        insertTargetBtn = pos.target;
        insertBefore = pos.before;
        insertTargetBtn.classList.add(pos.before ? 'tab-drag-insert-before' : 'tab-drag-insert-after');
    }

    function moveDraggedTo(clientX) {
        if (!draggedBtn) return;
        var container = getTabButtonsEl();
        if (!container) return;
        var pos = computeInsertPosition(clientX);
        if (!pos.target) {
            container.appendChild(draggedBtn);
        } else if (pos.before) {
            container.insertBefore(draggedBtn, pos.target);
        } else {
            container.insertBefore(draggedBtn, pos.target.nextSibling);
        }
    }

    function bindContainerEvents() {
        var container = getTabButtonsEl();
        if (!container || container.__tabDragBound) return;
        container.__tabDragBound = true;

        container.addEventListener('dragstart', function (e) {
            var btn = e.target && e.target.closest ? e.target.closest('.tab-btn') : null;
            if (!btn || !container.contains(btn)) return;
            draggedBtn = btn;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            dragMovedBeyondThreshold = false;
            try {
                e.dataTransfer.setData('text/plain', getTabId(btn) || '');
                e.dataTransfer.effectAllowed = 'move';
            } catch (err) { /* 무시 */ }
            btn.classList.add('tab-dragging');
        });

        container.addEventListener('dragover', function (e) {
            if (!draggedBtn) return;
            e.preventDefault(); // drop 허용에 필수
            try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* 무시 */ }
            if (Math.abs(e.clientX - dragStartX) > DRAG_THRESHOLD_PX ||
                Math.abs(e.clientY - dragStartY) > DRAG_THRESHOLD_PX) {
                dragMovedBeyondThreshold = true;
            }
            showInsertIndicator(e.clientX);
        });

        container.addEventListener('dragleave', function (e) {
            // 컨테이너를 완전히 벗어났을 때만 표시 제거 (자식 간 이동은 무시)
            if (e.target === container && !container.contains(e.relatedTarget)) {
                clearInsertIndicator();
            }
        });

        container.addEventListener('drop', function (e) {
            if (!draggedBtn) return;
            e.preventDefault();
            if (Math.abs(e.clientX - dragStartX) > DRAG_THRESHOLD_PX ||
                Math.abs(e.clientY - dragStartY) > DRAG_THRESHOLD_PX) {
                dragMovedBeyondThreshold = true;
            }
            moveDraggedTo(e.clientX);
            clearInsertIndicator();
            if (dragMovedBeyondThreshold) {
                saveTabOrder();
                suppressNextClick = true;
                setTimeout(function () { suppressNextClick = false; }, 300);
            }
        });

        container.addEventListener('dragend', function () {
            if (draggedBtn) draggedBtn.classList.remove('tab-dragging');
            draggedBtn = null;
            clearInsertIndicator();
        });

        // 드롭 직후 발생하는 click이 switchTab을 오작동시키지 않도록 캡처 단계에서 차단.
        // (드래그 없이 한 일반 클릭에는 suppressNextClick이 false이므로 영향 없음)
        container.addEventListener('click', function (e) {
            if (suppressNextClick) {
                suppressNextClick = false;
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
    }

    // renderClubTabs 래퍼 설치: 원본 호출 후 순서 복원 + draggable 부여.
    function installRenderClubTabsWrapper() {
        if (typeof window.renderClubTabs !== 'function') return false;
        if (window.renderClubTabs.__tabDragWrapped) return true;
        var original = window.renderClubTabs;
        var wrapped = function () {
            var result = original.apply(this, arguments);
            try {
                applyTabOrder();
                ensureDraggable();
            } catch (e) { /* 순서 복원 실패가 렌더 자체를 망가뜨리지 않도록 */ }
            return result;
        };
        wrapped.__tabDragWrapped = true;
        window.renderClubTabs = wrapped;
        return true;
    }

    function init() {
        bindContainerEvents();
        ensureDraggable();
        applyTabOrder();
        if (!installRenderClubTabsWrapper()) {
            // 혹시 전역 노출이 아직 안 된 경우 DOMContentLoaded 시 재시도
            document.addEventListener('DOMContentLoaded', function () {
                bindContainerEvents();
                ensureDraggable();
                applyTabOrder();
                installRenderClubTabsWrapper();
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    // 진단/테스트용 노출 (동작 변경 없음)
    window.applyTabOrder = applyTabOrder;
    window.saveTabOrder = saveTabOrder;
    window.loadTabOrder = loadTabOrder;
})();
