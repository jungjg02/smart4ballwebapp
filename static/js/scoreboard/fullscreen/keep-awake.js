// static/js/scoreboard/fullscreen/keep-awake.js
// [분할] 원본: static/js/scoreboard_fullscreen.js (L1–L349) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: keep-awake (wake lock/media pulse)
// [분할] 원본의 단일 IIFE를 파일별 IIFE로 나눔. 공유 상태는 window 노출 함수로만 연결.

(function () {
// static/js/scoreboard_fullscreen.js
// 점수판 브라우저 전체화면(주소창 숨김) + 가로 화면 고정(Screen Orientation Lock + CSS 강제 가로 회전 연동),
// #scoreModal 및 visualViewport 실측 픽셀 기반 화면 비율 순환 전환(전체화면 ➔ 16 : 9 ➔ 18 : 9 ➔ 20 : 9),
// 초대형 득점 숫자 스케일링 및 잔여점수 사각 박스(득점 빨간 사각 박스의 1/2 크기) 동적 크기 보정(2인/팀전 및 3인·4인 다인전 컬럼 대응 · 겹침 방지),
// 모바일·태블릿·갤럭시 덱스 절전모드 강제 해제(실시간 캔버스 비디오 스트림 + 무음 WAV 오디오 루프 + Screen Wake Lock + 활성 펄스) 전담 모듈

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
                    // 복귀 시 사용자가 선택한 비율 상태는 그대로 유지.
                    // visibilitychange는 사용자 제스처가 아니므로 전체화면을 직접
                    // 요청하지 않고 대기 플래그만 세운다. 첫 pointerdown에서 진입하고
                    // 그 클릭 1회는 억제된다 (의도적 종료 상태면 세우지 않음).
                    applyScoreboardAspectRatio(getScoreboardAspectRatio());
                    if (!getFullscreenElement()
                        && typeof armPendingFullscreenRestore === 'function') {
                        armPendingFullscreenRestore(false);
                    }
                }
            }
        });
    }

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.enableScreenWakeLock = enableScreenWakeLock;
window.disableScreenWakeLock = disableScreenWakeLock;
window.isKeepAwakeActive = () => keepAwakeActive;  // [분할 이동] 원본 말미의 화살표 바인딩 — keepAwakeActive 변수가 있는 이 파일로 이동
window.initAlwaysAwakeController = initAlwaysAwakeController;  // [분할 추가] IIFE 분할로 다른 파일에서 호출해야 하므로 노출 (동작 변경 없음)
})();
