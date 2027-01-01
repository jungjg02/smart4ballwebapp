// static/js/scoreboard/fullscreen/aspect.js
// [분할] 원본: static/js/scoreboard_fullscreen.js (L349–L709) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: orientation + aspect ratio + fullscreen control
// [분할] 원본의 단일 IIFE를 파일별 IIFE로 나눔. 공유 상태는 window 노출 함수로만 연결.

(function () {
    // 화면 비율 순환 목록: 전체화면 ➔ 16:9 ➔ 18:9 ➔ 20:9
    const ASPECT_RATIO_MODES = ['full', '16:9', '18:9', '20:9'];
    const ASPECT_RATIO_LABELS = {
        'full': '🖥️ 전체화면',
        '16:9': '🖥️ 16 : 9',
        '18:9': '🖥️ 18 : 9',
        '20:9': '🖥️ 20 : 9'
    };

    if (!ASPECT_RATIO_MODES.includes(window.__sbAspectRatioMode)) {
        window.__sbAspectRatioMode = 'full';
    }

    // 전체화면 복원 대기 상태 (2027-01-01):
    // 복원 확인창·비동기 복원 뒤에는 사용자 제스처가 만료돼 enterFullscreen이
    // 조용히 실패하므로, 즉시 요청하지 않고 pending 플래그만 세운다.
    // 첫 pointerdown에서 전체화면에 들어가고 그 클릭 1회는 점수 입력으로
    // 이어지지 않게 억제한다(init.js). 사용자가 의도적으로 전체화면을
    // 나간 경우(intentionalExit)에는 강제로 다시 들어가지 않는다.
    if (typeof window.__sbPendingFullscreenRestore !== 'boolean') {
        window.__sbPendingFullscreenRestore = false;
    }
    if (typeof window.__sbFullscreenIntentionalExit !== 'boolean') {
        window.__sbFullscreenIntentionalExit = false;
    }
    if (typeof window.__sbSuppressNextClickUntil !== 'number') {
        window.__sbSuppressNextClickUntil = 0;
    }

    function canRequestNativeFullscreen() {
        const el = document.documentElement || document.body;
        if (!el) return false;
        return typeof (el.requestFullscreen || el.webkitRequestFullscreen ||
            el.mozRequestFullScreen || el.msRequestFullscreen) === 'function';
    }

    // force=true: 경기 복원처럼 사용자가 명시적으로 원한 경우 의도적 종료를 해제하고 대기시킨다.
    function armPendingFullscreenRestore(force) {
        if (getFullscreenElement()) {
            window.__sbPendingFullscreenRestore = false;
            return false;
        }
        if (window.__sbFullscreenIntentionalExit && !force) return false;
        if (force) window.__sbFullscreenIntentionalExit = false;
        if (!canRequestNativeFullscreen()) {
            window.__sbPendingFullscreenRestore = false;
            return false;
        }
        window.__sbPendingFullscreenRestore = true;
        return true;
    }

    function markFullscreenIntentionalExit() {
        window.__sbFullscreenIntentionalExit = true;
        window.__sbPendingFullscreenRestore = false;
    }

    function clearFullscreenIntentionalExit() {
        window.__sbFullscreenIntentionalExit = false;
    }
    // =========================================================================
    // 2. 가로 화면 강제 고정 (Screen Orientation Lock API + 다중 브라우저 호환)
    // =========================================================================

    function lockLandscapeOrientation() {
        try {
            if (screen.orientation && typeof screen.orientation.lock === 'function') {
                const p = screen.orientation.lock('landscape');
                if (p && typeof p.catch === 'function') {
                    p.catch(() => {});
                }
                return;
            }
            const legacyLock = screen.lockOrientation ||
                               screen.mozLockOrientation ||
                               screen.msLockOrientation;
            if (typeof legacyLock === 'function') {
                legacyLock.call(screen, ['landscape-primary', 'landscape-secondary']);
            }
        } catch (e) {}
    }

    function unlockLandscapeOrientation() {
        try {
            if (screen.orientation && typeof screen.orientation.unlock === 'function') {
                screen.orientation.unlock();
                return;
            }
            const legacyUnlock = screen.unlockOrientation ||
                                 screen.mozUnlockOrientation ||
                                 screen.msUnlockOrientation;
            if (typeof legacyUnlock === 'function') {
                legacyUnlock.call(screen);
            }
        } catch (e) {}
    }

    // =========================================================================
    // 3. 백구·황구 초대형 득점 숫자 및 잔여점수 사각 박스(빨간 득점 박스의 1/2 크기) 동적 스케일링
    // =========================================================================

    function fitAllGiantScoreNumbers() {
        const scoreModal = document.getElementById('scoreModal');
        if (!scoreModal || window.getComputedStyle(scoreModal).display === 'none') return;

        const grid = document.getElementById('sbPlayersGrid');
        if (!grid) return;

        const cards = grid.querySelectorAll('.pro-player-card');
        cards.forEach(card => {
            const scoreArea = card.querySelector('.pro-score-area') || card;
            const areaW = scoreArea.clientWidth;
            const areaH = scoreArea.clientHeight;
            if (!areaW || !areaH) return;

            const isMultiCol = card.classList.contains('is-multi-col');

            // 1) 잔여점수 사각 박스(.pro-rem-box): 득점 시 숫자가 들어가는 빨간 사각 박스(.pro-cur-run-red-box)의 1/2 비율로 크기 산출
            const remBox = card.querySelector('.pro-rem-box');
            const redBox = card.querySelector('.pro-cur-run-red-box');
            let remReserveH = 0;

            if (remBox) {
                const remValEl = remBox.querySelector('.pro-rem-box-val');
                const remLabelEl = remBox.querySelector('.pro-rem-box-label');

                const baseRedH = (redBox && redBox.clientHeight > 0) ? redBox.clientHeight : Math.floor(areaH * 0.43);
                const baseRedW = (redBox && redBox.clientWidth > 0) ? redBox.clientWidth : Math.floor(areaW * 0.24);

                const minRemH = isMultiCol ? 38 : 46;
                const maxRemH = Math.min(Math.floor(areaH * 0.30), Math.floor(areaW * (isMultiCol ? 0.36 : 0.30)));
                const targetRemH = Math.max(minRemH, Math.min(maxRemH, Math.floor(baseRedH * 0.54)));
                const targetMinW = Math.max(Math.floor(targetRemH * 1.05), Math.floor(baseRedW * 0.54));

                const labelFontPx = Math.max(isMultiCol ? 10 : 12, Math.floor(targetRemH * 0.20));
                const valFontPx = Math.max(isMultiCol ? 20 : 25, Math.floor(targetRemH * 0.54));

                remBox.style.setProperty('height', `${targetRemH}px`, 'important');
                remBox.style.setProperty('min-width', `${targetMinW}px`, 'important');
                if (remLabelEl) {
                    remLabelEl.style.setProperty('font-size', `${labelFontPx}px`, 'important');
                }
                if (remValEl) {
                    remValEl.style.setProperty('font-size', `${valFontPx}px`, 'important');
                }

                remReserveH = targetRemH + (isMultiCol ? 8 : 14);
                scoreArea.style.setProperty('padding-bottom', `${remReserveH}px`, 'important');
            } else {
                scoreArea.style.removeProperty('padding-bottom');
            }

            // 2) 메인 초대형 득점 숫자(.pro-giant-score-digit) 동적 스케일링 (잔여 박스와 겹침 방지)
            const scoreEl = card.querySelector('.pro-giant-score-digit');
            if (!scoreEl) return;

            const rawDigits = (scoreEl.textContent || '0').replace(/\s+/g, '');
            const effectiveChars = Math.max(1.4, rawDigits.length);

            const widthRatio = isMultiCol ? 0.86 : 0.88;
            const heightRatio = isMultiCol ? 0.78 : 0.88;
            const minFloorPx = isMultiCol ? 42 : 52;

            const usableH = Math.max(minFloorPx, areaH - remReserveH);
            const maxByWidth = (areaW * widthRatio) / (effectiveChars * 0.58);
            const maxByHeight = usableH * heightRatio;
            const optimalPx = Math.max(minFloorPx, Math.floor(Math.min(maxByWidth, maxByHeight)));

            scoreEl.style.setProperty('font-size', `${optimalPx}px`, 'important');
            scoreEl.style.setProperty('line-height', '0.84', 'important');
        });
    }

    // =========================================================================
    // 4. 브라우저 전체화면과 점수판 화면 비율(전체화면 ➔ 16:9 ➔ 18:9 ➔ 20:9) 분리 제어
    // =========================================================================

    function getFullscreenElement() {
        return document.fullscreenElement ||
               document.webkitFullscreenElement ||
               document.mozFullScreenElement ||
               document.msFullscreenElement ||
               null;
    }

    function getScoreboardAspectRatio() {
        return ASPECT_RATIO_MODES.includes(window.__sbAspectRatioMode) ? window.__sbAspectRatioMode : 'full';
    }

    function getScoreboardRatioButtonLabel() {
        const mode = getScoreboardAspectRatio();
        return ASPECT_RATIO_LABELS[mode] || '🖥️ 전체화면';
    }

    function updateAspectRatioButtonLabel() {
        const btn = document.getElementById('btnSbFullscreen');
        if (!btn) return;

        const mode = getScoreboardAspectRatio();
        btn.innerHTML = getScoreboardRatioButtonLabel();

        if (mode === 'full') {
            btn.classList.add('is-active');
            btn.classList.remove('is-ratio-active');
        } else {
            btn.classList.remove('is-active');
            btn.classList.add('is-ratio-active');
        }
    }

    function getActualViewportSize() {
        const vv = window.visualViewport;
        const winW = window.innerWidth || document.documentElement.clientWidth || 1280;
        const winH = window.innerHeight || document.documentElement.clientHeight || 720;

        // 최초 로그인 직후 브라우저 주소창/상단 바가 남아있는 순간에도 실제 보이는 높이(visualViewport)를 정확히 반영
        const rawW = (vv && vv.width > 0) ? Math.min(vv.width, winW) : winW;
        const rawH = (vv && vv.height > 0) ? Math.min(vv.height, winH) : winH;

        return {
            vw: Math.max(1, Math.floor(rawW)),
            vh: Math.max(1, Math.floor(rawH))
        };
    }

    function computeRatioPixelDimensions(ratioMode) {
        const { vw, vh } = getActualViewportSize();
        const isPortrait = vh > vw;

        // 세로(Portrait) 화면에서는 CSS가 90도 회전시키므로 가용 가로=vh, 가용 세로=vw
        const availW = isPortrait ? vh : vw;
        const availH = isPortrait ? vw : vh;

        if (!ratioMode || ratioMode === 'full') {
            return { width: availW, height: availH, isFull: true };
        }

        const parts = ratioMode.split(':').map(Number);
        const wRatio = parts[0] || 16;
        const hRatio = parts[1] || 9;
        const targetRatio = wRatio / hRatio;

        let targetW = availW;
        let targetH = availH;

        if ((availW / availH) > targetRatio) {
            // 기기가 목표 비율보다 더 넓으면 세로 높이를 꽉 채우고 좌우 레터박스 생성
            targetH = availH;
            targetW = Math.floor(availH * targetRatio);
        } else {
            // 기기가 목표 비율보다 좁으면 가로 폭을 꽉 채우고 상하 레터박스 생성
            targetW = availW;
            targetH = Math.floor(availW / targetRatio);
        }

        return { width: targetW, height: targetH, isFull: false };
    }

    function applyScoreboardAspectRatio(ratioMode) {
        const validMode = ASPECT_RATIO_MODES.includes(ratioMode) ? ratioMode : 'full';
        window.__sbAspectRatioMode = validMode;

        const scoreModal = document.getElementById('scoreModal');
        const shell = scoreModal ? scoreModal.querySelector('.pro-sb-shell') : null;
        const { vw, vh } = getActualViewportSize();

        if (scoreModal) {
            scoreModal.classList.remove('sb-windowed-mode');
            scoreModal.style.setProperty('width', `${vw}px`, 'important');
            scoreModal.style.setProperty('height', `${vh}px`, 'important');
            scoreModal.style.setProperty('max-width', `${vw}px`, 'important');
            scoreModal.style.setProperty('max-height', `${vh}px`, 'important');

            if (validMode === 'full') {
                scoreModal.removeAttribute('data-ratio');
            } else {
                scoreModal.setAttribute('data-ratio', validMode);
            }
        }

        if (shell) {
            const dims = computeRatioPixelDimensions(validMode);
            shell.style.setProperty('width', `${dims.width}px`, 'important');
            shell.style.setProperty('height', `${dims.height}px`, 'important');
            shell.style.setProperty('max-width', `${dims.width}px`, 'important');
            shell.style.setProperty('max-height', `${dims.height}px`, 'important');
        }

        updateAspectRatioButtonLabel();

        requestAnimationFrame(fitAllGiantScoreNumbers);
        setTimeout(fitAllGiantScoreNumbers, 60);
        setTimeout(fitAllGiantScoreNumbers, 180);
    }

    function setScoreboardAspectRatio(ratioMode) {
        applyScoreboardAspectRatio(ratioMode);
        enableScreenWakeLock();
    }

    function cycleScoreboardAspectRatio() {
        const curIdx = ASPECT_RATIO_MODES.indexOf(getScoreboardAspectRatio());
        const nextIdx = (curIdx + 1) % ASPECT_RATIO_MODES.length;
        const nextMode = ASPECT_RATIO_MODES[nextIdx];
        setScoreboardAspectRatio(nextMode);
    }

    function isScoreboardFullscreenActive() {
        return getScoreboardAspectRatio() === 'full';
    }

    function resetScoreboardWindowedMode() {
        applyScoreboardAspectRatio('full');
    }

    function requestNativeFullscreen() {
        const targets = [document.documentElement, document.body].filter(Boolean);
        for (const el of targets) {
            const reqFs = el.requestFullscreen ||
                          el.webkitRequestFullscreen ||
                          el.mozRequestFullScreen ||
                          el.msRequestFullscreen;
            if (typeof reqFs === 'function') {
                try {
                    const promise = reqFs.call(el, { navigationUI: 'hide' });
                    if (promise && typeof promise.then === 'function') {
                        promise.then(() => {
                            lockLandscapeOrientation();
                            applyScoreboardAspectRatio(getScoreboardAspectRatio());
                        }).catch(() => {
                            lockLandscapeOrientation();
                            applyScoreboardAspectRatio(getScoreboardAspectRatio());
                        });
                    } else {
                        lockLandscapeOrientation();
                    }
                    return true;
                } catch (e) {}
            }
        }
        lockLandscapeOrientation();
        return false;
    }

    function exitNativeFullscreenOnly() {
        if (!getFullscreenElement()) return;
        const exitFs = document.exitFullscreen ||
                       document.webkitExitFullscreen ||
                       document.mozCancelFullScreen ||
                       document.msExitFullscreen;
        if (typeof exitFs === 'function') {
            try {
                const promise = exitFs.call(document);
                if (promise && typeof promise.catch === 'function') {
                    promise.catch(() => {});
                }
            } catch (e) {}
        }
    }

    function enterScoreboardFullscreen() {
        // 정상 제스처 경로(점수판 열기·경기 시작 버튼 등)는 그대로 유지하고,
        // 명시적 진입이므로 의도적 종료·복원 대기 상태를 해제한다.
        clearFullscreenIntentionalExit();
        window.__sbPendingFullscreenRestore = false;
        // 브라우저 전체화면 및 가로 고정을 진입하되, 현재 선택된 비율은 초기화하지 않고 유지
        applyScoreboardAspectRatio(getScoreboardAspectRatio());
        enableScreenWakeLock();
        lockLandscapeOrientation();

        try { window.scrollTo(0, 1); } catch (e) {}

        if (!getFullscreenElement()) {
            requestNativeFullscreen();
        }

        updateAspectRatioButtonLabel();
        requestAnimationFrame(() => {
            applyScoreboardAspectRatio(getScoreboardAspectRatio());
            fitAllGiantScoreNumbers();
        });
        [120, 280, 520].forEach(delay => {
            setTimeout(() => {
                const modalEl = document.getElementById('scoreModal');
                if (modalEl && window.getComputedStyle(modalEl).display !== 'none') {
                    lockLandscapeOrientation();
                    applyScoreboardAspectRatio(getScoreboardAspectRatio());
                }
            }, delay);
        });
    }

    // 하위 호환용: 16:9 비율 전환으로 매핑
    function enterScoreboardWindowedMode() {
        setScoreboardAspectRatio('16:9');
    }

    // 점수판 모달을 완전히 닫고 대기 화면으로 복귀할 때 호출
    function exitScoreboardFullscreen() {
        // 점수판을 닫으며 나가는 것은 의도적 종료: 다음 터치·복귀 때 강제 재진입하지 않는다.
        markFullscreenIntentionalExit();
        const scoreModal = document.getElementById('scoreModal');
        const shell = scoreModal ? scoreModal.querySelector('.pro-sb-shell') : null;
        if (scoreModal) {
            scoreModal.style.removeProperty('width');
            scoreModal.style.removeProperty('height');
            scoreModal.style.removeProperty('max-width');
            scoreModal.style.removeProperty('max-height');
        }
        if (shell) {
            shell.style.removeProperty('width');
            shell.style.removeProperty('height');
            shell.style.removeProperty('max-width');
            shell.style.removeProperty('max-height');
        }
        applyScoreboardAspectRatio('full');
        disableScreenWakeLock();
        unlockLandscapeOrientation();
        exitNativeFullscreenOnly();
        setTimeout(updateAspectRatioButtonLabel, 120);
    }

    // 상단 비율 전환 버튼 클릭 시: 전체화면 ➔ 16:9 ➔ 18:9 ➔ 20:9 순환 전환
    function toggleScoreboardFullscreen() {
        cycleScoreboardAspectRatio();
    }

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.isScoreboardFullscreenActive = isScoreboardFullscreenActive;
window.getScoreboardAspectRatio = getScoreboardAspectRatio;
window.getScoreboardRatioButtonLabel = getScoreboardRatioButtonLabel;
window.applyScoreboardAspectRatio = applyScoreboardAspectRatio;
window.setScoreboardAspectRatio = setScoreboardAspectRatio;
window.cycleScoreboardAspectRatio = cycleScoreboardAspectRatio;
window.resetScoreboardWindowedMode = resetScoreboardWindowedMode;
window.lockLandscapeOrientation = lockLandscapeOrientation;
window.unlockLandscapeOrientation = unlockLandscapeOrientation;
window.fitAllGiantScoreNumbers = fitAllGiantScoreNumbers;
window.enterScoreboardFullscreen = enterScoreboardFullscreen;
window.enterScoreboardWindowedMode = enterScoreboardWindowedMode;
window.exitScoreboardFullscreen = exitScoreboardFullscreen;
window.toggleScoreboardFullscreen = toggleScoreboardFullscreen;
window.requestNativeFullscreen = requestNativeFullscreen;  // [분할 추가] IIFE 분할로 다른 파일에서 호출해야 하므로 노출 (동작 변경 없음)
window.getFullscreenElement = getFullscreenElement;  // [분할 추가] IIFE 분할로 다른 파일에서 호출해야 하므로 노출 (동작 변경 없음)
window.canRequestNativeFullscreen = canRequestNativeFullscreen;
window.armPendingFullscreenRestore = armPendingFullscreenRestore;
window.markFullscreenIntentionalExit = markFullscreenIntentionalExit;
window.clearFullscreenIntentionalExit = clearFullscreenIntentionalExit;
})();
