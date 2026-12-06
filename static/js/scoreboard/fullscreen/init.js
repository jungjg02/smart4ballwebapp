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
            // 화면 터치 시 주소창만 숨기고 선택된 비율(16:9, 18:9, 20:9 등)은 절대 초기화하지 않음
            scoreModal.addEventListener('pointerdown', (e) => {
                if (window.getComputedStyle(scoreModal).display !== 'none') {
                    enableScreenWakeLock();
                    if (e.target && e.target.closest('#btnSbFullscreen')) return;
                    if (!getFullscreenElement()) {
                        requestNativeFullscreen();
                    }
                }
            }, { passive: true });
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
                    lockLandscapeOrientation();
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
