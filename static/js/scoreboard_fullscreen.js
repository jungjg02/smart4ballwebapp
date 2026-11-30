// static/js/scoreboard_fullscreen.js
// 점수판 브라우저 전체화면(주소창 숨김) + 가로 화면 고정(Screen Orientation Lock + CSS 강제 가로 회전 연동),
// #scoreModal 및 visualViewport 실측 픽셀 기반 화면 비율 순환 전환(전체화면 ➔ 16 : 9 ➔ 18 : 9 ➔ 20 : 9),
// 초대형 득점 숫자 스케일링 및 잔여점수 사각 박스(득점 빨간 사각 박스의 1/2 크기) 동적 크기 보정(2인/팀전 및 3인·4인 다인전 컬럼 대응 · 겹침 방지),
// 모바일·태블릿·갤럭시 덱스 절전모드 강제 해제(실시간 캔버스 비디오 스트림 + 무음 WAV 오디오 루프 + Screen Wake Lock + 활성 펄스) 전담 모듈

(function () {
    let sbResizeObserver = null;
    let wakeLockSentinel = null;
    let keepAwakeVideoEl = null;
    let keepAwakeCanvasEl = null;
    let keepAwakeCanvasTimer = null;
    let keepAwakeStream = null;
    let keepAwakeAudioEl = null;
    let keepAwakeWavUrl = null;
    let keepAwakeAudioCtx = null;
    let keepAwakePulseTimer = null;
    let keepAwakeWatchdogTimer = null;
    let keepAwakeActive = false;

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

    // =========================================================================
    // 1. 모바일 · 태블릿 · 갤럭시 덱스 절전모드 강제 해제 (동기식 미디어 세션 + Wake Lock)
    // =========================================================================

    function updateKeepAwakeStatusBadge(isOn) {
        keepAwakeActive = !!isOn;
        const badge = document.getElementById('proKeepAwakeBadge');
        if (!badge) return;
        if (keepAwakeActive) {
            badge.innerText = '🔆 화면유지 ON';
            badge.style.color = '#00e676';
            badge.style.borderColor = '#00e676';
        } else {
            badge.innerText = '🌙 화면유지 대기';
            badge.style.color = '#94a3b8';
            badge.style.borderColor = '#334155';
        }
    }

    function getSilentWavBlobUrl() {
        if (keepAwakeWavUrl) return keepAwakeWavUrl;
        try {
            // 표준 1초 무음 PCM WAV (8kHz, 8-bit, Mono) 바이너리 즉시 생성
            const sampleRate = 8000;
            const numSamples = 8000;
            const buffer = new ArrayBuffer(44 + numSamples);
            const view = new DataView(buffer);

            const writeStr = (offset, str) => {
                for (let i = 0; i < str.length; i++) {
                    view.setUint8(offset + i, str.charCodeAt(i));
                }
            };

            writeStr(0, 'RIFF');
            view.setUint32(4, 36 + numSamples, true);
            writeStr(8, 'WAVE');
            writeStr(12, 'fmt ');
            view.setUint32(16, 16, true);
            view.setUint16(20, 1, true);
            view.setUint16(22, 1, true);
            view.setUint32(24, sampleRate, true);
            view.setUint32(28, sampleRate, true);
            view.setUint16(32, 1, true);
            view.setUint16(34, 8, true);
            writeStr(36, 'data');
            view.setUint32(40, numSamples, true);

            const bytes = new Uint8Array(buffer, 44);
            bytes.fill(128); // 8-bit PCM 무음 중앙값

            const blob = new Blob([buffer], { type: 'audio/wav' });
            keepAwakeWavUrl = URL.createObjectURL(blob);
            return keepAwakeWavUrl;
        } catch (e) {
            return null;
        }
    }

    function ensureCanvasVideoStream() {
        if (!keepAwakeCanvasEl) {
            keepAwakeCanvasEl = document.createElement('canvas');
            keepAwakeCanvasEl.width = 240;
            keepAwakeCanvasEl.height = 150;
        }

        const ctx = keepAwakeCanvasEl.getContext('2d');
        if (!keepAwakeCanvasTimer && ctx) {
            let frame = 0;
            const drawTick = () => {
                ctx.fillStyle = '#12171e';
                ctx.fillRect(0, 0, 240, 150);
                // OS가 정지 화면이 아닌 활성 동영상으로 인식하도록 미세 프레임 변화 유지
                const xPos = (frame * 12) % 240;
                ctx.fillStyle = '#1e293b';
                ctx.fillRect(xPos, 0, 20, 150);
                frame++;
            };
            drawTick();
            keepAwakeCanvasTimer = setInterval(drawTick, 250);
        }

        if (!keepAwakeStream && typeof keepAwakeCanvasEl.captureStream === 'function') {
            try {
                keepAwakeStream = keepAwakeCanvasEl.captureStream(4);
            } catch (e) {
                keepAwakeStream = null;
            }
        }
        return keepAwakeStream;
    }

    function attachAndPlayKeepAwakeMedia() {
        try {
            const scoreModal = document.getElementById('scoreModal');
            if (!scoreModal || window.getComputedStyle(scoreModal).display === 'none') return;

            const hostContainer = scoreModal.querySelector('.pro-center-panel') || scoreModal;

            // 1. 화면 내 활성 비디오 엘리먼트 배치 (안드로이드 크롬·삼성 인터넷 백그라운드 일시정지 방지 규격 충족)
            if (!keepAwakeVideoEl) {
                keepAwakeVideoEl = document.createElement('video');
                keepAwakeVideoEl.id = 'sbKeepAwakeVideo';
                keepAwakeVideoEl.setAttribute('playsinline', '');
                keepAwakeVideoEl.setAttribute('webkit-playsinline', '');
                keepAwakeVideoEl.setAttribute('muted', '');
                keepAwakeVideoEl.setAttribute('autoplay', '');
                keepAwakeVideoEl.setAttribute('loop', '');
                keepAwakeVideoEl.muted = true;
                keepAwakeVideoEl.defaultMuted = true;
                keepAwakeVideoEl.autoplay = true;
                keepAwakeVideoEl.loop = true;
                keepAwakeVideoEl.playsInline = true;

                Object.assign(keepAwakeVideoEl.style, {
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: '220px',
                    height: '145px',
                    opacity: '0.08',
                    pointerEvents: 'none',
                    zIndex: '0',
                    borderRadius: '10px',
                    objectFit: 'cover'
                });
            }

            if (hostContainer && keepAwakeVideoEl.parentElement !== hostContainer) {
                if (window.getComputedStyle(hostContainer).position === 'static') {
                    hostContainer.style.position = 'relative';
                }
                hostContainer.insertBefore(keepAwakeVideoEl, hostContainer.firstChild);
            }

            const stream = ensureCanvasVideoStream();
            if (stream) {
                if (keepAwakeVideoEl.srcObject !== stream) {
                    keepAwakeVideoEl.srcObject = stream;
                }
                if (keepAwakeVideoEl.paused) {
                    const vp = keepAwakeVideoEl.play();
                    if (vp && typeof vp.then === 'function') {
                        vp.then(() => updateKeepAwakeStatusBadge(true)).catch(() => {});
                    } else {
                        updateKeepAwakeStatusBadge(!keepAwakeVideoEl.paused);
                    }
                } else {
                    updateKeepAwakeStatusBadge(true);
                }
            }

            // 2. 무음 WAV 오디오 루프 병행 (구형 WebView 및 삼성 덱스 절전 억제 보강)
            const wavUrl = getSilentWavBlobUrl();
            if (wavUrl) {
                if (!keepAwakeAudioEl) {
                    keepAwakeAudioEl = document.createElement('audio');
                    keepAwakeAudioEl.loop = true;
                    keepAwakeAudioEl.volume = 0.01;
                    keepAwakeAudioEl.src = wavUrl;
                }
                if (keepAwakeAudioEl.paused) {
                    const ap = keepAwakeAudioEl.play();
                    if (ap && typeof ap.then === 'function') {
                        ap.then(() => updateKeepAwakeStatusBadge(true)).catch(() => {});
                    }
                }
            }

            // 3. Web Audio API 초저출력 활성 세션 유지
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                if (!keepAwakeAudioCtx) {
                    keepAwakeAudioCtx = new AudioCtx();
                    const osc = keepAwakeAudioCtx.createOscillator();
                    const gain = keepAwakeAudioCtx.createGain();
                    osc.frequency.value = 1;
                    gain.gain.value = 0.0001;
                    osc.connect(gain);
                    gain.connect(keepAwakeAudioCtx.destination);
                    osc.start();
                }
                if (keepAwakeAudioCtx.state === 'suspended') {
                    keepAwakeAudioCtx.resume().catch(() => {});
                }
            }
        } catch (e) {}
    }

    function startKeepAwakePulseAndWatchdog() {
        if (!keepAwakePulseTimer) {
            let tick = 0;
            keepAwakePulseTimer = setInterval(() => {
                const scoreModal = document.getElementById('scoreModal');
                if (!scoreModal || window.getComputedStyle(scoreModal).display === 'none') return;

                tick++;
                scoreModal.setAttribute('data-awake-tick', String(tick));
                try { window.scrollTo(0, 1); } catch (e) {}
            }, 1000);
        }

        if (!keepAwakeWatchdogTimer) {
            keepAwakeWatchdogTimer = setInterval(() => {
                const scoreModal = document.getElementById('scoreModal');
                if (scoreModal && window.getComputedStyle(scoreModal).display !== 'none') {
                    enableScreenWakeLock();
                }
            }, 3000);
        }
    }

    function stopKeepAwakePulseAndWatchdog() {
        if (keepAwakePulseTimer) {
            clearInterval(keepAwakePulseTimer);
            keepAwakePulseTimer = null;
        }
        if (keepAwakeWatchdogTimer) {
            clearInterval(keepAwakeWatchdogTimer);
            keepAwakeWatchdogTimer = null;
        }
        if (keepAwakeCanvasTimer) {
            clearInterval(keepAwakeCanvasTimer);
            keepAwakeCanvasTimer = null;
        }
    }

    async function enableScreenWakeLock() {
        attachAndPlayKeepAwakeMedia();
        startKeepAwakePulseAndWatchdog();

        if ('wakeLock' in navigator && navigator.wakeLock) {
            try {
                if (!wakeLockSentinel || wakeLockSentinel.released) {
                    wakeLockSentinel = await navigator.wakeLock.request('screen');
                    updateKeepAwakeStatusBadge(true);
                    wakeLockSentinel.addEventListener('release', () => {
                        wakeLockSentinel = null;
                    });
                }
            } catch (e) {
                // HTTP 로컬 Wi-Fi 접속 환경에서는 캔버스 비디오 스트림과 무음 오디오 루프가 화면 꺼짐을 방어
            }
        }
    }

    function disableScreenWakeLock() {
        stopKeepAwakePulseAndWatchdog();
        updateKeepAwakeStatusBadge(false);

        if (keepAwakeVideoEl) {
            try {
                keepAwakeVideoEl.pause();
                keepAwakeVideoEl.srcObject = null;
            } catch (e) {}
        }

        if (keepAwakeStream) {
            try {
                keepAwakeStream.getTracks().forEach(t => t.stop());
            } catch (e) {}
            keepAwakeStream = null;
        }

        if (keepAwakeAudioEl) {
            try {
                keepAwakeAudioEl.pause();
            } catch (e) {}
        }

        if (keepAwakeAudioCtx && keepAwakeAudioCtx.state === 'running') {
            try {
                keepAwakeAudioCtx.suspend();
            } catch (e) {}
        }

        if (wakeLockSentinel) {
            try {
                wakeLockSentinel.release();
            } catch (e) {}
            wakeLockSentinel = null;
        }
    }

    function initAlwaysAwakeController() {
        getSilentWavBlobUrl();

        const reAcquireOnUserAction = () => {
            const scoreModal = document.getElementById('scoreModal');
            if (scoreModal && window.getComputedStyle(scoreModal).display !== 'none') {
                enableScreenWakeLock();
            }
        };

        ['pointerdown', 'touchstart', 'click', 'keydown'].forEach(evt => {
            document.addEventListener(evt, reAcquireOnUserAction, { passive: true });
        });

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                const scoreModal = document.getElementById('scoreModal');
                if (scoreModal && window.getComputedStyle(scoreModal).display !== 'none') {
                    enableScreenWakeLock();
                    lockLandscapeOrientation();
                    // 복귀 시 사용자가 선택한 비율 상태는 그대로 유지
                    applyScoreboardAspectRatio(getScoreboardAspectRatio());
                    if (!getFullscreenElement()) {
                        requestNativeFullscreen();
                    }
                }
            }
        });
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

    window.isKeepAwakeActive = () => keepAwakeActive;
    window.isScoreboardFullscreenActive = isScoreboardFullscreenActive;
    window.getScoreboardAspectRatio = getScoreboardAspectRatio;
    window.getScoreboardRatioButtonLabel = getScoreboardRatioButtonLabel;
    window.applyScoreboardAspectRatio = applyScoreboardAspectRatio;
    window.setScoreboardAspectRatio = setScoreboardAspectRatio;
    window.cycleScoreboardAspectRatio = cycleScoreboardAspectRatio;
    window.resetScoreboardWindowedMode = resetScoreboardWindowedMode;
    window.enableScreenWakeLock = enableScreenWakeLock;
    window.disableScreenWakeLock = disableScreenWakeLock;
    window.lockLandscapeOrientation = lockLandscapeOrientation;
    window.unlockLandscapeOrientation = unlockLandscapeOrientation;
    window.fitAllGiantScoreNumbers = fitAllGiantScoreNumbers;
    window.enterScoreboardFullscreen = enterScoreboardFullscreen;
    window.enterScoreboardWindowedMode = enterScoreboardWindowedMode;
    window.exitScoreboardFullscreen = exitScoreboardFullscreen;
    window.toggleScoreboardFullscreen = toggleScoreboardFullscreen;
})();