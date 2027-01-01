// static/js/auth/auth_part01.js — auth.js 분할본 (1/3, 원본 L4-L355)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - let currentSessionToken (원본 L4-L4)
//   - let sessionCheckInterval (원본 L5-L5)
//   - let cachedSystemAdmins (원본 L6-L6)
//   - let idleTimeout (원본 L9-L9)
//   - let idleCheckInterval (원본 L10-L10)
//   - let lastLobbyActivityAt (원본 L11-L11)
//   - let idleCountdownInterval (원본 L12-L12)
//   - let idleSecondsRemaining (원본 L13-L13)
//   - function isSystemAdmin (원본 L19-L21)
//   - function isClubAdmin (원본 L23-L25)
//   - function hasClubAdminAccess (원본 L27-L34)
//   - function getConfiguredInactivityMs (원본 L36-L41)
//   - function _escapeAuthHtml (원본 L43-L49)
//   - function _escapeAuthJs (원본 L51-L53)
//   - window.onload = ... (원본 L55-L114)
//   - function submitSystemLogin (원본 L116-L187)
//   - function startSessionHeartbeat (원본 L190-L231)
//   - function stopIdleTimer (원본 L237-L246)
//   - function resetIdleTimer (원본 L248-L283)
//   - function triggerInactivityWarning (원본 L285-L323)
//   - function cancelInactivityWarning (원본 L325-L339)
//   - call ['touchstart', 'pointerdown', 'click', 'keydown'].forEach (원본 L341-L351)
//   - window.resetIdleTimer = ... (원본 L353-L353)
//   - window.stopIdleTimer = ... (원본 L354-L354)
//   - window.cancelInactivityWarning = ... (원본 L355-L355)
// static/js/auth.js
// 로그인/로그아웃, 사용자 권한 분리(시스템 관리자 / 동호회 전용 운영자 / 당구대 사용자 / TV 모니터링 격리), 최고 관리자 계정 현황·초기 비번 점검·삭제, 세션 관리, 돌발상황 강제종료 대응, 대기화면 및 경기 중 방치 타이머 동기화(Inactivity Timer), 사용자 정의 경기방식 동기화 및 상단 표기 연동

let currentSessionToken = null;
let sessionCheckInterval = null;
let cachedSystemAdmins = [];

// 대기 화면 미사용(Inactivity) 감지 타이머 변수
let idleTimeout = null;
let idleCheckInterval = null;
let lastLobbyActivityAt = Date.now();
let idleCountdownInterval = null;
let idleSecondsRemaining = 60;

// =========================================================================
// 권한 판별 공용 헬퍼 (전역 모듈 공유)
// =========================================================================

function isSystemAdmin() {
    return currentUserRole === 'admin';
}

function isClubAdmin() {
    return currentUserRole === 'club_admin';
}

function hasClubAdminAccess(clubName) {
    if (currentUserRole === 'admin') return true;
    if (currentUserRole === 'club_admin') {
        if (!clubName) return Boolean(assignedClubName);
        return Boolean(assignedClubName && String(clubName).trim() === String(assignedClubName).trim());
    }
    return false;
}

function getConfiguredInactivityMs() {
    const mins = (typeof currentInactivityMinutes !== 'undefined' && parseInt(currentInactivityMinutes, 10) > 0)
        ? parseInt(currentInactivityMinutes, 10)
        : 10;
    return mins * 60 * 1000;
}

function _escapeAuthHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function _escapeAuthJs(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

window.onload = function() {
    // 저장된 로그인 ID가 있을 경우 자동 복원 (비밀번호는 저장하지 않는다)
    let savedCreds = localStorage.getItem('billiards_saved_login');
    if (savedCreds) {
        try {
            let creds = JSON.parse(savedCreds);
            // 구버전이 평문 비밀번호를 함께 저장했을 수 있으므로, 읽는 즉시
            // 비밀번호를 제거하고 ID만 남긴 형태로 다시 저장(마이그레이션)한다.
            // 비밀번호는 어떤 경우에도 입력란에 자동 채우지 않는다.
            if (creds && typeof creds === 'object' && 'password' in creds) {
                if (creds.userId) {
                    localStorage.setItem('billiards_saved_login', JSON.stringify({ userId: creds.userId }));
                } else {
                    localStorage.removeItem('billiards_saved_login');
                }
            }
            const idInput = document.getElementById('loginUserId');
            const remChk = document.getElementById('rememberLogin');
            if (idInput && creds && creds.userId) idInput.value = creds.userId;
            if (remChk && creds && creds.userId) remChk.checked = true;
        } catch (e) {
            // 파싱할 수 없는 저장값은 평문 비밀번호가 섞여 있을 수 있어 삭제한다.
            try { localStorage.removeItem('billiards_saved_login'); } catch (e2) {}
        }
    }

    let savedAuth = sessionStorage.getItem('billiards_auth');
    if (savedAuth) {
        try {
            let authData = JSON.parse(savedAuth);
            currentUserRole = authData.role;
            currentLoggedInUserId = authData.user_id;
            currentSessionToken = authData.session_token || null;
            assignedClubName = authData.club_name || null;
            assignedTableNo = authData.table_no || null;
            assignedGameRule = authData.game_rule || '2p_4ball_1cushion';
            assignedCushionConfig = authData.cushion_config || null;

            // 시스템 관리자·동호회 운영자 및 당구대 태블릿 세션 복구 시 fetch 자동 인증 헤더용 토큰 동기화
            if (typeof setStoredAdminToken === 'function') {
                const useToken = (authData.role === 'admin' || authData.role === 'club_admin')
                    ? (currentSessionToken || '')
                    : '';
                setStoredAdminToken(useToken);
            }
            if (typeof setStoredTableAuth === 'function') {
                if (authData.role === 'user') {
                    setStoredTableAuth(currentLoggedInUserId, currentSessionToken);
                } else {
                    setStoredTableAuth('', '');
                }
            }

            // 안드로이드 TV 모니터링 계정으로 저장되어 있는 경우 지정된 동호회 모니터링 화면으로 즉시 전환
            if (authData.is_tv_monitor) {
                const targetClub = authData.club_name || '광주당구모임';
                window.location.href = `/tv_monitor/${encodeURIComponent(targetClub)}`;
                return;
            }

            document.getElementById('systemLoginOverlay').style.display = 'none';
            document.getElementById('mainAppContainer').style.display = 'block';
            if (authData.must_change_password || authData.must_change) {
                alert('초기/기본 비밀번호를 사용 중입니다. 보안을 위해 설정에서 비밀번호를 8자 이상으로 변경해 주세요.');
            }

            initAppByRole();
        } catch (e) {
            sessionStorage.removeItem('billiards_auth');
            if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
            if (typeof setStoredTableAuth === 'function') setStoredTableAuth('', '');
        }
    }
};


// 기기 인계: 새 기기는 승인/무응답 자동 인계까지 claim을 폴링한다.
let __handoverPollTimer = null;
function pollHandoverClaim(handover, userId, message) {
    alert((message || '기기 인계 승인을 기다리는 중입니다.')
        + '\n\n승인되면 자동으로 로그인됩니다. 취소하려면 페이지를 새로고침하세요.');
    const startedAt = Date.now();
    const tick = () => {
        fetch('/api/recovery/handover/claim', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                request_id: handover.request_id,
                claim_token: handover.claim_token
            })
        }).then(res => res.json().then(data => ({ status: res.status, data })))
        .then(({ status, data }) => {
            if (data.status === 'ok') {
                if (__handoverPollTimer) clearTimeout(__handoverPollTimer);
                const idInput = document.getElementById('loginUserId');
                const pwInput = document.getElementById('loginUserPassword');
                if (idInput) idInput.value = userId;
                // 비밀번호는 이미 검증됐으므로 claim 결과로 바로 로그인 처리한다.
                applyTableHandoverLogin(data, userId);
                return;
            }
            if (status === 202 || data.status === 'pending') {
                if (Date.now() - startedAt > 10 * 60 * 1000) {
                    alert('인계 요청이 만료되었습니다. 다시 로그인해 주세요.');
                    return;
                }
                __handoverPollTimer = setTimeout(tick, 3000);
                return;
            }
            alert(data.message || '기기 인계가 승인되지 않았습니다.');
        }).catch(() => { __handoverPollTimer = setTimeout(tick, 3000); });
    };
    tick();
}

function applyTableHandoverLogin(data, userId) {
    currentUserRole = data.role;
    currentLoggedInUserId = userId;
    currentSessionToken = data.session_token || null;
    assignedClubName = data.club_name || null;
    assignedTableNo = data.table_no || null;
    assignedGameRule = data.game_rule || '2p_4ball_1cushion';
    assignedCushionConfig = data.cushion_config || null;
    if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
    if (typeof setStoredTableAuth === 'function') {
        setStoredTableAuth(userId, currentSessionToken);
    }
    sessionStorage.setItem('billiards_auth', JSON.stringify({
        role: currentUserRole,
        user_id: userId,
        session_token: currentSessionToken,
        club_name: assignedClubName,
        table_no: assignedTableNo,
        game_rule: assignedGameRule,
        cushion_config: assignedCushionConfig,
        is_tv_monitor: false
    }));
    document.getElementById('systemLoginOverlay').style.display = 'none';
    document.getElementById('mainAppContainer').style.display = 'block';
    initAppByRole();
}

// 기존 기기: 인계 요청이 오면 한 번만 승인/거절을 묻는다.
let __handoverPromptedRequestId = null;
function promptHandoverDecision(pending) {
    if (!pending || __handoverPromptedRequestId === pending.request_id) return;
    __handoverPromptedRequestId = pending.request_id;
    const approve = confirm('다른 기기에서 이 당구대로 접속을 인계받으려 합니다.\n\n승인하면 이 기기는 로그아웃되고, 진행 중인 경기는 새 기기에서 이어집니다.\n승인하시겠습니까?');
    fetch('/api/recovery/handover/device-decide', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ approve: !!approve })
    }).catch(() => {});
}

function submitSystemLogin() {
    const userId = document.getElementById('loginUserId').value.trim();
    const password = document.getElementById('loginUserPassword').value.trim();
    const rememberChk = document.getElementById('rememberLogin');

    if (!userId || !password) return alert('아이디와 비밀번호를 입력하세요.');

    fetch('/api/system/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ user_id: userId, password: password })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'handover_pending' && data.handover) {
            pollHandoverClaim(data.handover, userId, data.message);
            return;
        }
        if (data.status === 'ok') {
            // 체크박스 상태에 따른 ID 보관 또는 삭제 (비밀번호는 평문 저장 금지)
            if (rememberChk && rememberChk.checked) {
                localStorage.setItem('billiards_saved_login', JSON.stringify({ userId }));
            } else {
                localStorage.removeItem('billiards_saved_login');
            }

            currentUserRole = data.role;
            currentLoggedInUserId = userId;
            currentSessionToken = data.session_token || null;
            assignedClubName = data.club_name || null;
            assignedTableNo = data.table_no || null;
            assignedGameRule = data.game_rule || '2p_4ball_1cushion';
            assignedCushionConfig = data.cushion_config || null;

            // 역할별 백엔드 인증 토큰 저장
            if (typeof setStoredAdminToken === 'function') {
                const useToken = (data.role === 'admin' || data.role === 'club_admin')
                    ? (currentSessionToken || '')
                    : '';
                setStoredAdminToken(useToken);
            }
            if (typeof setStoredTableAuth === 'function') {
                if (data.role === 'user') {
                    setStoredTableAuth(userId, currentSessionToken);
                } else {
                    setStoredTableAuth('', '');
                }
            }

            sessionStorage.setItem('billiards_auth', JSON.stringify({
                role: currentUserRole,
                user_id: userId,
                session_token: currentSessionToken,
                club_name: assignedClubName,
                table_no: assignedTableNo,
                game_rule: assignedGameRule,
                cushion_config: assignedCushionConfig,
                is_tv_monitor: data.is_tv_monitor || false,
                must_change_password: !!(data.must_change_password || data.must_change)
            }));

            // 특수목적(동호회별 안드로이드 TV 모니터링) ID로 로그인한 경우 지정된 동호회 모니터링 화면으로 전환
            if (data.is_tv_monitor) {
                const targetClub = data.club_name || '광주당구모임';
                window.location.href = `/tv_monitor/${encodeURIComponent(targetClub)}`;
                return;
            }

            document.getElementById('systemLoginOverlay').style.display = 'none';
            document.getElementById('mainAppContainer').style.display = 'block';

            initAppByRole();
        } else {
            alert(data.message || '로그인 실패');
        }
    });
}

// 세션을 주기적으로 감지하여 강제 종료(당구대 3초) 또는 세션 만료(관리자·동호회 운영자 30초) 시 즉시 초기화 (Heartbeat)
function startSessionHeartbeat() {
    if (sessionCheckInterval) clearInterval(sessionCheckInterval);
    if (!currentSessionToken || !['user', 'admin', 'club_admin'].includes(currentUserRole)) return;

    const intervalMs = (currentUserRole === 'admin' || currentUserRole === 'club_admin') ? 30000 : 3000;

    sessionCheckInterval = setInterval(() => {
        const headers = (typeof getAdminAuthHeaders === 'function')
            ? getAdminAuthHeaders({'Content-Type': 'application/json'})
            : {'Content-Type': 'application/json'};

        fetch('/api/system/check_session', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                user_id: currentLoggedInUserId,
                session_token: currentSessionToken,
                role: currentUserRole
            })
        })
        .then(res => res.json())
        .then(data => {
            if (!data.valid) {
                clearInterval(sessionCheckInterval);
                sessionCheckInterval = null;

                // 강제 로그아웃/인계 시에도 경기 복구본은 서버 스냅샷과 함께
                // 유지한다 (경기 종료와 로그아웃 분리).
                sessionStorage.removeItem('billiards_auth');
                if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
                if (typeof setStoredTableAuth === 'function') setStoredTableAuth('', '');

                alert(data.message || '세션이 만료되었거나 관리자에 의해 접속이 종료되었습니다.');
                location.reload();
            } else {
                if (data.live_sync && typeof applyRemoteAdjustSync === 'function') {
                    applyRemoteAdjustSync(data.live_sync);
                }
                if (data.handover_pending) {
                    promptHandoverDecision(data.handover_pending);
                }
            }
        })
        .catch(err => {
            console.warn('세션 확인 중 일시적인 네트워크 오류 발생:', err);
        });
    }, intervalMs);
}

// =========================================================================
// 대기 화면 및 점수판 방치 감지 로직 연동
// =========================================================================

function stopIdleTimer() {
    if (idleTimeout) {
        clearTimeout(idleTimeout);
        idleTimeout = null;
    }
    if (idleCheckInterval) {
        clearInterval(idleCheckInterval);
        idleCheckInterval = null;
    }
}

function resetIdleTimer() {
    if (currentUserRole !== 'user') return;

    lastLobbyActivityAt = Date.now();

    // 점수판 모달이 열려 있는 상태(경기 중)에는 scoreboard_timers.js의 경기 방치 타이머가 전담
    const scoreModal = document.getElementById('scoreModal');
    if (scoreModal && scoreModal.style.display === 'flex') {
        stopIdleTimer();
        return;
    }

    if (!idleCheckInterval) {
        idleCheckInterval = setInterval(() => {
            if (currentUserRole !== 'user') {
                stopIdleTimer();
                return;
            }
            const modalEl = document.getElementById('scoreModal');
            if (modalEl && modalEl.style.display === 'flex') {
                stopIdleTimer();
                return;
            }
            const overlay = document.getElementById('inactivityWarningOverlay');
            if (overlay && overlay.style.display === 'flex') {
                return;
            }

            const elapsed = Date.now() - lastLobbyActivityAt;
            if (elapsed >= getConfiguredInactivityMs()) {
                stopIdleTimer();
                triggerInactivityWarning();
            }
        }, 1000);
    }
}

function triggerInactivityWarning() {
    const scoreModal = document.getElementById('scoreModal');
    if (scoreModal && scoreModal.style.display === 'flex') {
        return;
    }

    const overlay = document.getElementById('inactivityWarningOverlay');
    const display = document.getElementById('inactivityTimerDisplay');
    const textEl = document.getElementById('inactivityWarningText');
    if (!overlay || !display) {
        logoutSystem();
        return;
    }

    const mins = (typeof currentInactivityMinutes !== 'undefined' && parseInt(currentInactivityMinutes, 10) > 0)
        ? parseInt(currentInactivityMinutes, 10)
        : 10;

    if (textEl) {
        textEl.innerHTML = `대기 화면에서 <strong>${mins}분</strong> 동안 화면 터치가 감지되지 않아<br>곧 <strong>자동 로그아웃</strong> 됩니다.`;
    }

    idleSecondsRemaining = 60;
    display.innerText = idleSecondsRemaining;
    overlay.style.display = 'flex';

    if (idleCountdownInterval) clearInterval(idleCountdownInterval);
    idleCountdownInterval = setInterval(() => {
        if (idleSecondsRemaining > 1) {
            idleSecondsRemaining--;
            display.innerText = idleSecondsRemaining;
        } else {
            clearInterval(idleCountdownInterval);
            idleCountdownInterval = null;
            overlay.style.display = 'none';
            logoutSystem();
        }
    }, 1000);
}

function cancelInactivityWarning() {
    if (idleCountdownInterval) {
        clearInterval(idleCountdownInterval);
        idleCountdownInterval = null;
    }
    if (typeof cancelMatchInactivityWarning === 'function') {
        cancelMatchInactivityWarning();
    }
    const overlay = document.getElementById('inactivityWarningOverlay');
    if (overlay) overlay.style.display = 'none';
    resetIdleTimer();
    if (typeof resetMatchInactivityTimer === 'function') {
        resetMatchInactivityTimer();
    }
}

['touchstart', 'pointerdown', 'click', 'keydown'].forEach(evt => {
    window.addEventListener(evt, () => {
        const overlay = document.getElementById('inactivityWarningOverlay');
        if (!overlay || overlay.style.display !== 'flex') {
            resetIdleTimer();
            if (typeof resetMatchInactivityTimer === 'function') {
                resetMatchInactivityTimer();
            }
        }
    }, { passive: true });
});

window.resetIdleTimer = resetIdleTimer;
window.stopIdleTimer = stopIdleTimer;
window.cancelInactivityWarning = cancelInactivityWarning;