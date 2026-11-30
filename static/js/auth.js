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
    // 저장된 로그인 정보(ID/비밀번호)가 있을 경우 자동 복원
    let savedCreds = localStorage.getItem('billiards_saved_login');
    if (savedCreds) {
        try {
            let creds = JSON.parse(savedCreds);
            const idInput = document.getElementById('loginUserId');
            const pwdInput = document.getElementById('loginUserPassword');
            const remChk = document.getElementById('rememberLogin');
            if (idInput && creds.userId) idInput.value = creds.userId;
            if (pwdInput && creds.password) pwdInput.value = creds.password;
            if (remChk) remChk.checked = true;
        } catch (e) {}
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

            initAppByRole();
        } catch (e) {
            sessionStorage.removeItem('billiards_auth');
            if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
            if (typeof setStoredTableAuth === 'function') setStoredTableAuth('', '');
        }
    }
};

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
        if (data.status === 'ok') {
            // 체크박스 상태에 따른 ID/비밀번호 보관 또는 삭제
            if (rememberChk && rememberChk.checked) {
                localStorage.setItem('billiards_saved_login', JSON.stringify({ userId, password }));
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
                is_tv_monitor: data.is_tv_monitor || false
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

                localStorage.removeItem('active_match_session');
                sessionStorage.removeItem('billiards_auth');
                if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
                if (typeof setStoredTableAuth === 'function') setStoredTableAuth('', '');

                alert(data.message || '세션이 만료되었거나 관리자에 의해 접속이 종료되었습니다.');
                location.reload();
            } else if (data.live_sync && typeof applyRemoteAdjustSync === 'function') {
                applyRemoteAdjustSync(data.live_sync);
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

// =========================================================================
// 로그아웃 및 권한별 화면·기능 격리
// =========================================================================

function logoutSystem() {
    if (sessionCheckInterval) {
        clearInterval(sessionCheckInterval);
        sessionCheckInterval = null;
    }
    stopIdleTimer();
    if (idleCountdownInterval) {
        clearInterval(idleCountdownInterval);
        idleCountdownInterval = null;
    }
    if (typeof stopMatchInactivityTimer === 'function') {
        stopMatchInactivityTimer();
    }

    localStorage.removeItem('active_match_session');

    const roleSnapshot = currentUserRole;
    const tokenSnapshot = currentSessionToken || (typeof getStoredAdminToken === 'function' ? getStoredAdminToken() : '');

    if (currentLoggedInUserId || tokenSnapshot) {
        const headers = (typeof getAdminAuthHeaders === 'function')
            ? getAdminAuthHeaders({'Content-Type': 'application/json'})
            : {'Content-Type': 'application/json'};

        fetch('/api/system/logout', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                user_id: currentLoggedInUserId || '',
                session_token: tokenSnapshot || '',
                role: roleSnapshot || ''
            })
        }).finally(() => {
            sessionStorage.removeItem('billiards_auth');
            if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
            if (typeof setStoredTableAuth === 'function') setStoredTableAuth('', '');
            location.reload();
        });
    } else {
        sessionStorage.removeItem('billiards_auth');
        if (typeof setStoredAdminToken === 'function') setStoredAdminToken('');
        if (typeof setStoredTableAuth === 'function') setStoredTableAuth('', '');
        location.reload();
    }
}

function refreshUserRoleHeaderLabel() {
    const userInfoEl = document.getElementById('loginUserInfo');
    if (!userInfoEl || currentUserRole !== 'user') return;

    const ruleNames = {
        '2p_4ball_1cushion': '개인전 2인 4구',
        '2p_4ball_100': '개인전 2인 4구 100알치기',
        '3p_4ball_1cushion': '개인전 3인 4구',
        '4p_3ball_1cushion': '개인전 4인 4구',
        'team_2v2_special': '팀전 2대2 특수전'
    };
    const ruleLabel = (typeof getGameRuleDisplayName === 'function')
        ? getGameRuleDisplayName(assignedGameRule)
        : (ruleNames[assignedGameRule] || '');
    userInfoEl.innerText = `👤 사용자 (${currentLoggedInUserId}) - [${assignedClubName}] ${assignedTableNo}번 테이블 (${ruleLabel})`;
}

// 동호회 전용 운영자(club_admin) 세션에서 최고 시스템 관리자 전용 UI·기능을 제거하고 해당 동호회 전용으로 격리
function restrictFeaturesForClubAdmin() {
    if (currentUserRole !== 'club_admin') return;

    // 1. 최고 시스템 관리자 전용 버튼·카드·모달 제거 (내 동호회 당구대/회원/동호회설정 카드는 유지)
    const systemOnlySelectors = [
        'button[onclick*="backupDatabase"]',
        'button[onclick*="restoreFile"]',
        '#restoreFile',
        'button[onclick*="saveCurrentSettingsCardsAsDefault"]',
        '#tab-settings .card[data-settings-card="custom_game_rules"]',
        '#tab-settings .card[data-settings-card="voice_dialect"]',
        '#tab-settings .card[data-settings-card="foul_floor_zero"]',
        '#tab-settings .card[data-settings-card="inactivity_timeout"]',
        '#tab-settings .card[data-settings-card="bracket_tab_visible"]',
        '#tab-settings .card[data-settings-card="sim_test_visible"]',
        '#tab-settings .card[data-settings-card="allow_table_dup_login"]',
        '#tab-settings .card[data-settings-card="auto_backup"]',
        '#tab-settings .card[data-settings-card="auto_version_control"]',
        '#tab-settings .card[data-settings-card="system_diagnostics"]',
        '#tab-settings .card[data-settings-card="system_admin"]',
        '#tab-settings .card[data-settings-card="special_users"]',
        '#tab-settings .card[data-settings-card="clubs_create"]',
        '#rcloneCustomSettingsModalOverlay',
        '#backupFolderBrowserModalOverlay',
        '#editSpecialUserModal',
        '#simProgressModal'
    ];
    systemOnlySelectors.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => el.remove());
    });

    // 2. 상단 탭 명칭을 해당 동호회 전용 명칭으로 명확히 변경
    const settingsBtn = document.querySelector('#tabButtons button[onclick*="\'settings\'"]');
    if (settingsBtn && assignedClubName) {
        settingsBtn.innerText = `⚙️ [${assignedClubName}] 설정 (당구대/회원)`;
    }
    const bracketBtn = document.getElementById('btnTabBracket');
    if (bracketBtn && assignedClubName) {
        bracketBtn.innerText = `🏆 [${assignedClubName}] 대회 대진표`;
    }

    // 3. 최고 시스템 관리자 전용 전역 함수 무력화 (동호회 내부 관리 함수는 모두 유지)
    const blockedSystemOnlyFunctions = [
        'updateSystemAdmin',
        'loadSystemAdmins',
        'deleteSystemAdmin',
        'backupDatabase',
        'restoreDatabase',
        'resetAllData',
        'addClub',
        'deleteClub',
        'addSpecialUser',
        'editSpecialUser',
        'submitEditSpecialUser',
        'deleteSpecialUser',
        'saveCustomGameRule',
        'deleteCustomGameRule',
        'saveAutoBackupConfig',
        'runAutoBackupNow',
        'uploadBackupToRcloneNow',
        'restoreAutoBackupItem',
        'deleteAutoBackupItem',
        'saveRcloneCustomSettings',
        'loadAppVersionHistory',
        'checkAppVersionNow',
        'editAppVersionMemo',
        'restoreAppVersionSourceOnly',
        'runSystemDiagnostics',
        'startSimulation',
        'saveCurrentSettingsCardsAsDefault',
        'updateVoiceDialect',
        'updateFoulFloorZero',
        'updateInactivityTimeout',
        'updateBracketTabVisible',
        'updateSimTestVisible',
        'updateAllowTableDupLogin',
        'updateTvMonitorId'
    ];
    blockedSystemOnlyFunctions.forEach(fnName => {
        if (typeof window[fnName] === 'function') {
            window[fnName] = function() { return false; };
        }
    });
}

// 테이블 ID(비관리자 일반 당구대) 세션에서 관리자 전용 UI 요소 및 실행 코드를 모두 제거
function purgeAdminFeaturesForTableUser() {
    if (currentUserRole === 'admin' || currentUserRole === 'club_admin') return;

    const adminDomSelectors = [
        '.tab-container',
        '#tab-settings',
        '#tab-bracket',
        'button[onclick*="backupDatabase"]',
        'button[onclick*="restoreFile"]',
        '#restoreFile',
        '#rcloneCustomSettingsModalOverlay',
        '#backupFolderBrowserModalOverlay',
        '#remoteAdjustModalOverlay',
        '#editHistoryModalOverlay',
        '#simProgressModal',
        '#editTableUserModal',
        '#editSpecialUserModal',
        '#editClubModal',
        '#editPlayerModal',
        '#manualModal'
    ];
    adminDomSelectors.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => el.remove());
    });

    const blockedAdminFunctions = [
        'updateSystemAdmin',
        'loadSystemAdmins',
        'deleteSystemAdmin',
        'backupDatabase',
        'restoreDatabase',
        'resetAllData',
        'deleteClubHistoryItem',
        'deleteSelectedHistoryItems',
        'clearClubHistory',
        'openEditHistoryModal',
        'submitEditHistoryItem',
        'startSimulation',
        'runSystemDiagnostics',
        'requestHandicapPromotion',
        'revertHandicapPromotion',
        'clearPlayerHandicapHistory',
        'openHandicapHistoryModal',
        'openRemoteAdjustModal',
        'submitRemoteAdjust',
        'addClub',
        'editClub',
        'submitEditClub',
        'deleteClub',
        'toggleClubFeatureFlag',
        'addPlayer',
        'editPlayer',
        'submitEditPlayer',
        'deletePlayer',
        'addTableUser',
        'editTableUser',
        'submitEditTableUser',
        'deleteTableUser',
        'forceTerminateTableUser',
        'bulkLogoutIdleTables',
        'addSpecialUser',
        'editSpecialUser',
        'submitEditSpecialUser',
        'deleteSpecialUser',
        'saveCustomGameRule',
        'deleteCustomGameRule',
        'saveAutoBackupConfig',
        'runAutoBackupNow',
        'uploadBackupToRcloneNow',
        'restoreAutoBackupItem',
        'deleteAutoBackupItem',
        'saveRcloneCustomSettings',
        'loadAppVersionHistory',
        'checkAppVersionNow',
        'editAppVersionMemo',
        'restoreAppVersionSourceOnly',
        'updateVoiceDialect',
        'updateFoulFloorZero',
        'updateInactivityTimeout',
        'updateBracketTabVisible',
        'updateSimTestVisible',
        'updateAllowTableDupLogin',
        'updateTvMonitorId',
        'saveCurrentSettingsCardsAsDefault',
        'handleGenerateBracket',
        'submitManualBracket',
        'resetTournament'
    ];
    blockedAdminFunctions.forEach(fnName => {
        if (typeof window[fnName] === 'function') {
            window[fnName] = function() { return false; };
        }
    });
}

// 권한별 초기화: 시스템 관리자(admin) / 동호회 전용 운영자(club_admin) / 당구대 사용자(user) 분기
function initAppByRole() {
    const userInfoEl = document.getElementById('loginUserInfo');
    const settingsTab = document.getElementById('tab-settings');
    const bracketTab = document.getElementById('tab-bracket');
    const backupBtn = document.querySelector('button[onclick*="backupDatabase"]');
    const restoreBtn = document.querySelector('button[onclick*="restoreFile"]');
    const tabContainer = document.querySelector('.tab-container');

    if (currentUserRole === 'admin') {
        if (tabContainer) tabContainer.style.display = '';
        if (settingsTab) settingsTab.style.display = '';
        if (bracketTab) bracketTab.style.display = '';
        if (backupBtn) backupBtn.style.display = 'inline-block';
        if (restoreBtn) restoreBtn.style.display = 'inline-block';

        userInfoEl.innerText = `👑 시스템 관리자 (${currentLoggedInUserId || 'admin'})`;
        loadClubsAndPlayers();
        loadTableUsers();
        loadSystemAdmins();
        loadSystemConfig();
        fetchData(true);
        switchTab('settings');
        startSessionHeartbeat();
    } else if (currentUserRole === 'club_admin') {
        // 동호회 전용 운영자 모드: 시스템 전용 기능 제거 후 본인 동호회로 즉시 입장
        restrictFeaturesForClubAdmin();
        if (tabContainer) tabContainer.style.display = '';
        if (settingsTab) settingsTab.classList.remove('active');
        if (bracketTab) bracketTab.classList.remove('active');
        if (assignedClubName) {
            authenticatedClubs.add(assignedClubName);
        }

        userInfoEl.innerText = `🏢 동호회 운영자 (${currentLoggedInUserId}) - [${assignedClubName}] 전용`;
        loadSystemConfig();
        loadTableUsers();
        fetchData(true);

        Promise.resolve(loadClubsAndPlayers()).finally(() => {
            if (assignedClubName) {
                const targetTabId = 'club-' + assignedClubName.replace(/\s/g, '');
                switchTab(targetTabId);
            }
        });
        startSessionHeartbeat();
    } else {
        // 당구대 사용자 모드: 관리자 전용 버튼·탭·모달·함수 완전 삭제
        purgeAdminFeaturesForTableUser();

        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

        refreshUserRoleHeaderLabel();

        loadClubsAndPlayersForUser(assignedClubName, assignedTableNo, assignedGameRule);
        loadSystemConfig();
        setTimeout(() => {
            refreshUserRoleHeaderLabel();
            if (typeof syncAllGameRuleDropdowns === 'function') {
                syncAllGameRuleDropdowns();
            }
        }, 600);

        startSessionHeartbeat();
        resetIdleTimer();
    }
    checkSavedSession();
}

// =========================================================================
// 최고 시스템 관리자 계정 목록 조회 · 초기 비밀번호 점검 · 추가/변경 · 삭제
// =========================================================================

function loadSystemAdmins() {
    if (currentUserRole !== 'admin') return;
    const listEl = document.getElementById('systemAdminsList');
    if (!listEl) return;

    fetch(`/api/system/admins?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (data.status !== 'ok' || !Array.isArray(data.admins)) return;
            cachedSystemAdmins = data.admins;
            renderSystemAdminsList(cachedSystemAdmins);
        })
        .catch(() => {});
}

function renderSystemAdminsList(admins) {
    const listEl = document.getElementById('systemAdminsList');
    const warnBannerEl = document.getElementById('systemAdminDefaultPwdWarn');
    if (!listEl) return;

    const hasDefaultPwd = (admins || []).some(a => Boolean(a.is_default_password));
    if (warnBannerEl) {
        warnBannerEl.style.display = hasDefaultPwd ? 'block' : 'none';
    }

    if (!admins || admins.length === 0) {
        listEl.innerHTML = '<p style="color:#888; text-align:center; grid-column:1/-1;">등록된 관리자 계정이 없습니다.</p>';
        return;
    }

    const canDeleteAny = admins.length > 1;
    listEl.innerHTML = admins.map(a => {
        const isCurrent = (a.admin_id === currentLoggedInUserId);
        const isDefPwd = Boolean(a.is_default_password);
        const safeIdHtml = _escapeAuthHtml(a.admin_id);
        const safeIdJs = _escapeAuthJs(a.admin_id);

        const pwdBadge = isDefPwd
            ? '<span style="background:rgba(255,82,82,0.18); color:#ff8a80; border:1px solid #ff5252; font-size:0.74em; font-weight:bold; padding:1px 6px; border-radius:4px;">⚠️ 초기비번(0031) 사용중</span>'
            : '<span style="background:rgba(0,230,118,0.15); color:#00e676; border:1px solid #00e676; font-size:0.74em; font-weight:bold; padding:1px 6px; border-radius:4px;">🔒 보안 비번 설정됨</span>';

        const curBadge = isCurrent
            ? '<span style="background:#2196F3; color:#fff; font-size:0.72em; font-weight:bold; padding:1px 6px; border-radius:4px; margin-left:4px;">현재 접속</span>'
            : '';

        const delBtnHtml = canDeleteAny
            ? `<button type="button" onclick="deleteSystemAdmin('${safeIdJs}')" class="btn-del" style="font-size:0.85em;" title="이 관리자 계정 삭제">✕</button>`
            : `<button type="button" disabled style="background:#333; color:#666; font-size:0.74em; padding:2px 6px; cursor:not-allowed;" title="최소 1개의 관리자 계정은 유지되어야 합니다">유지필수</button>`;

        return `
            <div class="player-item" style="border-left: 3px solid ${isDefPwd ? '#ff5252' : '#00e676'};">
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <div>
                        <strong style="color:#fff; font-size:1.02em;">👑 ${safeIdHtml}</strong>
                        ${curBadge}
                    </div>
                    <div>${pwdBadge}</div>
                </div>
                <div style="display:flex; gap:5px; align-items:center;">
                    <button type="button" onclick="selectAdminIdForPasswordChange('${safeIdJs}')" style="background:#334155; color:#38bdf8; border:1px solid #38bdf8; font-size:0.76em; padding:3px 8px; border-radius:4px;">비번변경</button>
                    ${delBtnHtml}
                </div>
            </div>
        `;
    }).join('');
}

function selectAdminIdForPasswordChange(adminId) {
    const idInp = document.getElementById('adminIdInput');
    const pwdInp = document.getElementById('adminPasswordInput');
    if (idInp) idInp.value = adminId || '';
    if (pwdInp) {
        pwdInp.value = '';
        pwdInp.focus();
    }
}

function updateSystemAdmin() {
    if (currentUserRole !== 'admin') return;

    const idEl = document.getElementById('adminIdInput');
    const pwdEl = document.getElementById('adminPasswordInput');
    const newId = idEl ? idEl.value.trim() : '';
    const newPwd = pwdEl ? pwdEl.value.trim() : '';

    if (!newId || !newPwd) return alert('변경/추가할 관리자 ID와 새 비밀번호를 입력하세요.');

    const headers = (typeof getAdminAuthHeaders === 'function')
        ? getAdminAuthHeaders({'Content-Type': 'application/json'})
        : {'Content-Type': 'application/json'};

    fetch('/api/system/admin/update', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ admin_id: newId, admin_password: newPwd })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            if (newId === currentLoggedInUserId) {
                alert(`현재 로그인된 '${newId}' 관리자 비밀번호가 변경되었습니다. 새 비밀번호로 다시 로그인해주세요.`);
                logoutSystem();
            } else {
                if (idEl) idEl.value = '';
                if (pwdEl) pwdEl.value = '';
                alert(`✅ '${newId}' 관리자 계정이 저장되었습니다.`);
                loadSystemAdmins();
            }
        } else {
            alert(data.message || '변경 실패');
        }
    });
}

function deleteSystemAdmin(targetAdminId) {
    if (currentUserRole !== 'admin' || !targetAdminId) return;

    const isSelf = (targetAdminId === currentLoggedInUserId);
    const confirmMsg = isSelf
        ? `현재 로그인 중인 '${targetAdminId}' 관리자 계정을 삭제하시겠습니까?\n삭제 즉시 로그아웃됩니다.`
        : `'${targetAdminId}' 최고 관리자 계정을 삭제하시겠습니까?`;
    if (!confirm(confirmMsg)) return;

    const headers = (typeof getAdminAuthHeaders === 'function')
        ? getAdminAuthHeaders()
        : {};

    fetch(`/api/system/admins/${encodeURIComponent(targetAdminId)}`, {
        method: 'DELETE',
        headers: headers
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            if (isSelf) {
                alert(`'${targetAdminId}' 계정이 삭제되어 로그아웃됩니다.`);
                logoutSystem();
            } else {
                alert(data.message || `'${targetAdminId}' 관리자 계정이 삭제되었습니다.`);
                loadSystemAdmins();
            }
        } else {
            alert(data.message || '관리자 계정 삭제 실패');
        }
    })
    .catch(err => alert('관리자 삭제 요청 중 오류 발생: ' + err));
}

document.addEventListener('DOMContentLoaded', () => {
    const sysAdminHeader = document.querySelector('#tab-settings .card[data-settings-card="system_admin"] .settings-card-header');
    if (sysAdminHeader) {
        sysAdminHeader.addEventListener('click', () => {
            if (currentUserRole === 'admin') {
                loadSystemAdmins();
            }
        });
    }
});

function accessClubTab(clubName) {
    if (currentUserRole === 'admin') {
        switchTab('club-' + clubName.replace(/\s/g, ''));
        loadAdminLiveTables(clubName);
        loadClubHistory(clubName);
        return;
    }

    if (currentUserRole === 'club_admin') {
        if (!hasClubAdminAccess(clubName)) {
            alert('접근 권한이 없는 동호회입니다.');
            return;
        }
        switchTab('club-' + clubName.replace(/\s/g, ''));
        loadAdminLiveTables(clubName);
        loadClubHistory(clubName);
        return;
    }

    const clubObj = cachedClubs.find(c => c.name === clubName);
    const hasPassword = Boolean(
        clubObj && (
            clubObj.has_password === true ||
            (typeof clubObj.password === 'string' && clubObj.password.trim() !== '')
        )
    );

    if (!hasPassword || authenticatedClubs.has(clubName)) {
        switchTab('club-' + clubName.replace(/\s/g, ''));
        loadClubHistory(clubName);
        return;
    }
    
    currentLoginClubName = clubName;
    document.getElementById('clubPasswordInput').value = '';
    document.getElementById('loginModalTitle').innerText = `🔒 '${clubName}' 비밀번호 확인`;
    document.getElementById('clubLoginModal').style.display = 'flex';
}

function closeClubLoginModal() {
    document.getElementById('clubLoginModal').style.display = 'none';
}

function submitClubLogin() {
    const clubName = currentLoginClubName;
    const pwd = document.getElementById('clubPasswordInput').value.trim();

    fetch('/api/clubs/verify', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ name: clubName, password: pwd })
    })
    .then(res => res.json())
    .then(data => {
        if (data.valid) {
            authenticatedClubs.add(clubName);
            closeClubLoginModal();
            switchTab('club-' + clubName.replace(/\s/g, ''));
            loadClubHistory(clubName);
        } else {
            alert(data.message || '비밀번호가 틀렸습니다.');
        }
    });
}

window.isSystemAdmin = isSystemAdmin;
window.isClubAdmin = isClubAdmin;
window.hasClubAdminAccess = hasClubAdminAccess;
window.refreshUserRoleHeaderLabel = refreshUserRoleHeaderLabel;
window.loadSystemAdmins = loadSystemAdmins;
window.selectAdminIdForPasswordChange = selectAdminIdForPasswordChange;
window.deleteSystemAdmin = deleteSystemAdmin;