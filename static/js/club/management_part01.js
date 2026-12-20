// static/js/club/management_part01.js — management.js 분할본 (1/4, 원본 L4-L327)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - let simulationRunning (원본 L4-L4)
//   - let simulationAbort (원본 L5-L5)
//   - let cachedClubMatchesMap (원본 L6-L6)
//   - let cachedClubLiveTablesMap (원본 L7-L7)
//   - let cachedSpecialUsers (원본 L8-L8)
//   - let lastSimulationReport (원본 L9-L9)
//   - let lastSystemDiagnosticReport (원본 L10-L10)
//   - let adminLivePollInterval (원본 L13-L13)
//   - let currentPolledClubName (원본 L14-L14)
//   - let clubAttendanceStateMap (원본 L15-L15)
//   - function _isClubAdminOnly (원본 L17-L19)
//   - function _canManageClub (원본 L21-L29)
//   - function syncCustomRulesFromConfigPayload (원본 L35-L46)
//   - function getRequiredPlayerCount (원본 L48-L59)
//   - function onGameRuleChange (원본 L61-L84)
//   - function escapeJsStr (원본 L86-L88)
//   - function getTodayDatePrefix (원본 L90-L96)
//   - function loadClubsAndPlayers (원본 L102-L157)
//   - function loadClubsAndPlayersForUser (원본 L159-L211)
//   - function renderClubSelectOptions (원본 L213-L267)
//   - function renderClubsList (원본 L269-L327)
// static/js/management.js
// 공통 유틸리티 및 상태 관리, 동호회(출석·회비 기능 개별 ON/OFF 포함)/선수(고유번호·구 이름 이력·개인별 기본 회비 포함)/당구대 태블릿 계정/특수목적 ID(동호회 전용 운영·관리 및 TV 모니터링) CRUD, 동호회 전용 운영자(club_admin) 소속 동호회 격리, 사용자 정의 경기방식 동기화 및 연동, 수지 승급·이름 변경 이력 모달, 소스코드+DB 통합 백업/복원/초기화 전담 모듈

let simulationRunning = false;
let simulationAbort = false;
let cachedClubMatchesMap = {};
let cachedClubLiveTablesMap = {};
let cachedSpecialUsers = [];
let lastSimulationReport = null;
let lastSystemDiagnosticReport = null;

// 관리자 관제 센터 자동 갱신 타이머 및 DB 연동 출석·예정·회비·캘린더 상태 (club_attendance.js / club_operations.js 공유)
let adminLivePollInterval = null;
let currentPolledClubName = null;
let clubAttendanceStateMap = {};

function _isClubAdminOnly() {
    return (typeof currentUserRole !== 'undefined' && currentUserRole === 'club_admin' && Boolean(assignedClubName));
}

function _canManageClub(clubName) {
    if (typeof currentUserRole === 'undefined') return false;
    if (currentUserRole === 'admin') return true;
    if (currentUserRole === 'club_admin') {
        if (!clubName) return Boolean(assignedClubName);
        return Boolean(assignedClubName && String(clubName).trim() === String(assignedClubName).trim());
    }
    return false;
}

// =========================================================================
// 1. 공통 유틸리티 및 룰별 인원/쿠션 동기화 (사용자 정의 경기방식 포함)
// =========================================================================

function syncCustomRulesFromConfigPayload(cfgData) {
    if (!cfgData || cfgData.custom_game_rules === undefined) return;
    try {
        const parsedRules = JSON.parse(cfgData.custom_game_rules);
        if (Array.isArray(parsedRules)) {
            cachedCustomGameRules = parsedRules;
            if (typeof CUSTOM_GAME_RULES_STORAGE_KEY !== 'undefined') {
                localStorage.setItem(CUSTOM_GAME_RULES_STORAGE_KEY, JSON.stringify(parsedRules));
            }
        }
    } catch (e) {}
}

function getRequiredPlayerCount(rule) {
    if (typeof getCustomGameRuleById === 'function') {
        const customRule = getCustomGameRuleById(rule);
        if (customRule) {
            const cnt = parseInt(customRule.player_count, 10);
            return (cnt >= 2 && cnt <= 6) ? cnt : 2;
        }
    }
    if (rule === '3p_4ball_1cushion') return 3;
    if (rule === '5p_4ball_1cushion') return 5;
    if (rule === '6p_4ball_1cushion') return 6;
    if (rule === '4p_3ball_1cushion' || rule === 'team_2v2_special') return 4;
    return 2;
}

function onGameRuleChange(prefix) {
    const ruleSel = document.getElementById(`${prefix}GameRuleSelect`);
    const c3Input = document.getElementById(`${prefix}C3Input`);
    const freeInput = document.getElementById(`${prefix}FreeInput`);
    if (!ruleSel || !c3Input || !freeInput) return;

    const rule = ruleSel.value;
    if (typeof getCustomGameRuleById === 'function') {
        const customRule = getCustomGameRuleById(rule);
        if (customRule) {
            c3Input.value = parseInt(customRule.c3_count, 10) || 0;
            freeInput.value = parseInt(customRule.bank_count, 10) || 0;
            return;
        }
    }

    if (rule === 'team_2v2_special') {
        c3Input.value = 2;
        freeInput.value = 1;
    } else {
        c3Input.value = 1;
        freeInput.value = 0;
    }
}

function escapeJsStr(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getTodayDatePrefix() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// =========================================================================
// 2. 동호회 및 선수 목록 조회, 렌더링, 필터링
// =========================================================================

function loadClubsAndPlayers() {
    return Promise.all([
        fetch('/api/clubs').then(r => r.json()),
        fetch('/api/players').then(r => r.json()),
        fetch(`/api/system/config?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null)
    ]).then(([clubs, players, sysCfg]) => {
        if (sysCfg) {
            syncCustomRulesFromConfigPayload(sysCfg);
        }

        const safeClubs = Array.isArray(clubs) ? clubs : [];
        cachedClubs = _isClubAdminOnly()
            ? safeClubs.filter(c => c && c.name === assignedClubName)
            : safeClubs;
        cachedPlayers = Array.isArray(players) ? players : [];

        // 각 동호회별 출석/회비 ON·OFF 설정 상태 캐시 동기화
        if (Array.isArray(cachedClubs) && typeof getClubAttendanceState === 'function') {
            cachedClubs.forEach(c => {
                const st = getClubAttendanceState(c.name);
                st.attendanceEnabled = c.attendance_enabled !== undefined ? Boolean(c.attendance_enabled) : true;
                st.feeEnabled = c.fee_enabled !== undefined ? Boolean(c.fee_enabled) : true;
                if (c.default_fee !== undefined && c.default_fee !== null) {
                    st.defaultFee = Number(c.default_fee);
                }
            });
        }

        renderClubsList(cachedClubs);
        renderClubSelectOptions(cachedClubs);
        renderClubTabs(cachedClubs);
        filterPlayersList();
        if (currentUserRole === 'admin') {
            loadSpecialUsers();
        }

        if (typeof syncAllGameRuleDropdowns === 'function') {
            syncAllGameRuleDropdowns();
        }

        // 현재 열려 있는 동호회 탭이 있다면 출석부·회비·캘린더 및 당구대 상태 최신화
        if (currentPolledClubName && _canManageClub(currentPolledClubName)) {
            if (typeof fetchClubAttendance === 'function') {
                fetchClubAttendance(currentPolledClubName, null, null, true);
            }
            if (typeof loadAdminLiveTables === 'function') {
                loadAdminLiveTables(currentPolledClubName, true);
            }
        }

        // 1,000건 가상 대전 테스트 버튼 표시 상태 동기화
        if (typeof applySimTestVisibility === 'function') {
            applySimTestVisibility();
        }
    }).catch(err => console.error('동호회 및 선수 목록 조회 실패:', err));
}

function loadClubsAndPlayersForUser(clubName, tableNo, gameRule) {
    Promise.all([
        fetch('/api/clubs').then(r => r.json()),
        fetch('/api/players').then(r => r.json()),
        fetch(`/api/clubs/attendance/${encodeURIComponent(clubName)}`).then(r => r.json()).catch(() => null),
        fetch(`/api/system/config?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null)
    ]).then(([clubs, players, attData, sysCfg]) => {
        if (sysCfg) {
            syncCustomRulesFromConfigPayload(sysCfg);
        }
        cachedClubs = clubs;
        cachedPlayers = players || [];

        if (attData && attData.status === 'ok' && typeof getClubAttendanceState === 'function') {
            const st = getClubAttendanceState(clubName);
            st.attendanceEnabled = attData.attendance_enabled !== undefined ? Boolean(attData.attendance_enabled) : true;
            st.feeEnabled = attData.fee_enabled !== undefined ? Boolean(attData.fee_enabled) : true;
            st.defaultFee = attData.default_fee !== undefined ? Number(attData.default_fee) : 10000;
            st.memberFees = attData.member_fees || {};
            st.memberCustomFees = attData.member_custom_fees || {};
            st.dailyRecords = attData.daily_records || {};
            st.dailyDetails = attData.daily_details || {};
            st.monthlyPlayerCounts = attData.monthly_player_counts || {};
            st.monthlyPlannedCounts = attData.monthly_planned_counts || {};
            st.loaded = true;
        }

        if (typeof refreshUserRoleHeaderLabel === 'function') {
            refreshUserRoleHeaderLabel();
        }

        const clubPlayersOnly = cachedPlayers.filter(p => p.club === clubName);
        const clubContainer = document.getElementById('clubTabsContainer');
        if (clubContainer && typeof buildUserTableUI === 'function') {
            const clubId = 'club-' + clubName.replace(/\s/g, '');
            clubContainer.innerHTML = `
                <div id="tab-${clubId}" class="tab-content active">
                    ${buildUserTableUI(clubName, tableNo, gameRule, clubPlayersOnly)}
                    <div class="card" style="margin-top: 15px;">
                        <div id="historyContainer_${clubId}"></div>
                    </div>
                </div>
            `;
        }

        if (typeof loadClubHistory === 'function') {
            loadClubHistory(clubName);
        }
        if (typeof refreshClubTableStatus === 'function') {
            refreshClubTableStatus(clubName);
        }
    }).catch(err => console.error('사용자 동호회 데이터 로드 실패:', err));
}

function renderClubSelectOptions(clubs) {
    const isLockedClubAdmin = _isClubAdminOnly();
    const selects = [
        document.getElementById('newPlayerClub'),
        document.getElementById('newUserClubSelect'),
        document.getElementById('newSpecialUserClubSelect'),
        document.getElementById('editClub'),
        document.getElementById('editTableUserClubSelect'),
        document.getElementById('editSpecialUserClubSelect'),
        document.getElementById('playerFilterClubSelect'),
        document.getElementById('bracketClubSelect')
    ];

    selects.forEach(sel => {
        if (!sel) return;

        // 동호회 전용 운영자(club_admin)인 경우 모든 드롭다운을 본인 소속 동호회로 고정
        if (isLockedClubAdmin) {
            const labelText = sel.id === 'bracketClubSelect'
                ? `🏢 ${assignedClubName} (전용 대회)`
                : assignedClubName;
            sel.innerHTML = `<option value="${assignedClubName}" selected>${labelText}</option>`;
            sel.value = assignedClubName;
            sel.disabled = true;
            return;
        }

        sel.disabled = false;
        const currentVal = sel.value;
        const isFilter = (sel.id === 'playerFilterClubSelect');
        const isBracketClub = (sel.id === 'bracketClubSelect');

        let opts = '';
        if (isBracketClub) {
            opts = '<option value="ALL">🏆 전체 통합 대회 (모든 동호회)</option>';
        } else if (isFilter) {
            opts = '<option value="ALL">전체 동호회 보기</option>';
        }
        opts += (clubs || []).map(c => `<option value="${c.name}">${c.name}</option>`).join('');
        if (isBracketClub) {
            opts += '<option value="소속없음">소속없음</option>';
        } else if (!isFilter && (sel.id === 'newPlayerClub' || sel.id === 'editClub')) {
            opts += '<option value="소속없음">소속없음</option>';
        }

        sel.innerHTML = opts;
        if (currentVal && Array.from(sel.options).some(o => o.value === currentVal)) {
            sel.value = currentVal;
        }
    });

    if (isLockedClubAdmin && typeof onBracketClubFilterChange === 'function') {
        onBracketClubFilterChange();
    }
}

function renderClubsList(clubs) {
    const container = document.getElementById('allClubsList');
    if (!container) return;

    const visibleList = _isClubAdminOnly()
        ? (clubs || []).filter(c => c && c.name === assignedClubName)
        : (clubs || []);

    if (!visibleList || visibleList.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; grid-column: 1 / -1;">등록된 동호회가 없습니다.</p>';
        return;
    }

    const isSysAdmin = (currentUserRole === 'admin');

    container.innerHTML = visibleList.map(c => {
        const feeVal = Number(c.default_fee !== undefined && c.default_fee !== null ? c.default_fee : 10000);
        const attOn = c.attendance_enabled !== undefined ? Boolean(c.attendance_enabled) : true;
        const feeOn = c.fee_enabled !== undefined ? Boolean(c.fee_enabled) : true;

        const attBadgeStyle = attOn
            ? 'background: rgba(56,189,248,0.18); color: #38bdf8; border: 1px solid #38bdf8; font-weight: bold;'
            : 'background: #1f242c; color: #64748b; border: 1px solid #334155;';
        const feeBadgeStyle = feeOn
            ? 'background: rgba(255,235,59,0.18); color: #ffeb3b; border: 1px solid #ffeb3b; font-weight: bold;'
            : 'background: #1f242c; color: #64748b; border: 1px solid #334155;';

        const deleteBtnHtml = isSysAdmin
            ? `<button onclick="deleteClub(${c.id})" class="btn-del">삭제</button>`
            : '';

        return `
            <div class="player-item" style="flex-direction: column; align-items: stretch; gap: 6px;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
                    <div>
                        <span style="font-weight: bold; color: var(--accent);">${c.name} ${c.has_password ? '🔒' : ''}</span>
                        ${feeOn ? `<span style="font-size: 0.78em; color: #ffeb3b; margin-left: 6px;">(기본회비 ${feeVal.toLocaleString('ko-KR')}원)</span>` : ''}
                    </div>
                    <div style="display: flex; gap: 4px;">
                        <button onclick="editClub(${c.id})" style="background: #2196F3; color: #fff; font-size: 0.8em; padding: 2px 6px;">수정</button>
                        ${deleteBtnHtml}
                    </div>
                </div>
                <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                    <button type="button" onclick="toggleClubFeatureFlag(${c.id}, 'attendance_enabled')"
                            title="클릭하여 출석/예정 관리 기능 ON/OFF 전환"
                            style="${attBadgeStyle} font-size: 0.75em; padding: 2px 8px; border-radius: 12px; cursor: pointer;">
                        📋 출석 ${attOn ? 'ON' : 'OFF'}
                    </button>
                    <button type="button" onclick="toggleClubFeatureFlag(${c.id}, 'fee_enabled')"
                            title="클릭하여 회비 관리 기능 ON/OFF 전환"
                            style="${feeBadgeStyle} font-size: 0.75em; padding: 2px 8px; border-radius: 12px; cursor: pointer;">
                        💰 회비 ${feeOn ? 'ON' : 'OFF'}
                    </button>
                </div>
            </div>
        `;
    }).join('');
}