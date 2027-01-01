// static/js/scoreboard/fullscreen/init.js
// [분할] 원본: static/js/scoreboard_fullscreen.js (L710–L792) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: controller init + listeners
// [분할] 원본의 단일 IIFE를 파일별 IIFE로 나눔. 공유 상태는 window 노출 함수로만 연결.

(function () {
    let sbResizeObserver = null;

    // =========================================================================
    // 5. 초기화 및 화면 크기·회전·터치 감시 바인딩
    // =========================================================================

    function initScoreboardFullscreenController() {
        initAlwaysAwakeController();

        const grid = document.getElementById('sbPlayersGrid');
        if (grid && typeof ResizeObserver !== 'undefined' && !sbResizeObserver) {
            sbResizeObserver = new ResizeObserver(() => {
                fitAllGiantScoreNumbers();
            });
            sbResizeObserver.observe(grid);
        }

        const scoreModal = document.getElementById('scoreModal');
        if (scoreModal) {
            // 화면 터치 시 주소창만 숨기고 선택된 비율(16:9, 18:9, 20:9 등)은 절대 초기화하지 않음.
            // 단, 매 터치마다 전체화면을 재요청하지 않는다: 복원/복귀 대기
            // (pendingFullscreenRestore) 상태의 첫 pointerdown에서만 진입하고,
            // 그 클릭 1회는 억제해 득점으로 이어지지 않게 한다 (2027-01-01).
            // 의도적으로 전체화면을 나간 뒤에는 터치해도 강제로 다시 들어가지 않는다.
            document.addEventListener('pointerdown', (e) => {
                if (window.getComputedStyle(scoreModal).display === 'none') return;
                enableScreenWakeLock();
                if (!window.__sbPendingFullscreenRestore) return;
                if (getFullscreenElement()) {
                    window.__sbPendingFullscreenRestore = false;
                    return;
                }
                if (window.__sbFullscreenIntentionalExit) {
                    window.__sbPendingFullscreenRestore = false;
                    return;
                }
                window.__sbPendingFullscreenRestore = false;
                // 이어지는 click 1회 억제 (득점 구역·버튼 모두 해당)
                window.__sbSuppressNextClickUntil = Date.now() + 700;
                requestNativeFullscreen();
            }, { passive: true, capture: true });

            document.addEventListener('click', (e) => {
                if (window.__sbSuppressNextClickUntil && Date.now() <= window.__sbSuppressNextClickUntil) {
                    window.__sbSuppressNextClickUntil = 0;
                    e.preventDefault();
                    e.stopPropagation();
                    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
                }
            }, { capture: true });
        }

        const handleViewportChange = () => {
            const modalEl = document.getElementById('scoreModal');
            if (modalEl && window.getComputedStyle(modalEl).display !== 'none') {
                enableScreenWakeLock();
                lockLandscapeOrientation();
                applyScoreboardAspectRatio(getScoreboardAspectRatio());
            }
        };

        ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(evt => {
            document.addEventListener(evt, () => {
                if (getFullscreenElement()) {
                    window.__sbPendingFullscreenRestore = false;
                    if (typeof clearFullscreenIntentionalExit === 'function') clearFullscreenIntentionalExit();
                    lockLandscapeOrientation();
                } else if (document.visibilityState === 'visible') {
                    // 화면이 보이는 상태에서 전체화면을 나간 것은 의도적 종료로 본다
                    // (Esc·스와이프 등). 숨은 상태에서 나간 경우는 복귀 시 대기 플래그로 처리한다.
                    const modalEl = document.getElementById('scoreModal');
                    if (modalEl && window.getComputedStyle(modalEl).display !== 'none'
                        && typeof markFullscreenIntentionalExit === 'function') {
                        markFullscreenIntentionalExit();
                    }
                }
                handleViewportChange();
                setTimeout(handleViewportChange, 120);
            });
        });

        window.addEventListener('resize', handleViewportChange);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', handleViewportChange);
            window.visualViewport.addEventListener('scroll', handleViewportChange);
        }
        window.addEventListener('orientationchange', () => {
            setTimeout(handleViewportChange, 150);
            setTimeout(handleViewportChange, 350);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initScoreboardFullscreenController);
    } else {
        initScoreboardFullscreenController();
    }
})();
