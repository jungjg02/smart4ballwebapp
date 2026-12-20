// static/js/auth/auth_part02.js — auth.js 분할본 (2/3, 원본 L361-L692)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function logoutSystem (원본 L361-L405)
//   - function refreshUserRoleHeaderLabel (원본 L407-L422)
//   - function restrictFeaturesForClubAdmin (원본 L425-L508)
//   - function purgeAdminFeaturesForTableUser (원본 L511-L604)
//   - function initAppByRole (원본 L607-L673)
//   - function loadSystemAdmins (원본 L679-L692)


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
        '5p_4ball_1cushion': '개인전 5인 4구',
        '6p_4ball_1cushion': '개인전 6인 4구',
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