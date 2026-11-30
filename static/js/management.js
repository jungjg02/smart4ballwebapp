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
            return (cnt >= 2 && cnt <= 4) ? cnt : 2;
        }
    }
    if (rule === '3p_4ball_1cushion') return 3;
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

function filterPlayersList() {
    const container = document.getElementById('allPlayersList');
    if (!container) return;

    const filterClub = _isClubAdminOnly()
        ? assignedClubName
        : (document.getElementById('playerFilterClubSelect')?.value || 'ALL');
    const searchKeyword = (document.getElementById('playerSearchInput')?.value || '').trim().toLowerCase();

    let filtered = cachedPlayers || [];
    if (filterClub !== 'ALL') {
        filtered = filtered.filter(p => p.club === filterClub);
    }
    if (searchKeyword) {
        filtered = filtered.filter(p => {
            const nameHit = (p.name || '').toLowerCase().includes(searchKeyword);
            const formerHit = Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').toLowerCase().includes(searchKeyword));
            const idHit = `#${p.id}` === searchKeyword;
            return nameHit || formerHit || idHit;
        });
    }

    if (!filtered || filtered.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; grid-column: 1 / -1;">해당 조건의 선수가 없습니다.</p>';
    } else {
        container.innerHTML = filtered.map(p => {
            const canEditThisPlayer = _canManageClub(p.club);
            const hasCustomFee = canEditThisPlayer && (p.default_fee !== null && p.default_fee !== undefined && p.default_fee !== '');
            const customFeeNum = hasCustomFee ? Number(p.default_fee) : null;
            const feeLabelHtml = canEditThisPlayer
                ? (hasCustomFee
                    ? (customFeeNum === 0
                        ? `<span style="color: #38bdf8; font-weight: bold; margin-left: 6px;">· 회비면제(0원)</span>`
                        : `<span style="color: #ffeb3b; font-weight: bold; margin-left: 6px;">· 개인회비 ${customFeeNum.toLocaleString('ko-KR')}원</span>`)
                    : `<span style="color: #777; margin-left: 6px;">· 동호회 기본회비</span>`)
                : '';

            const formerList = Array.isArray(p.former_names) ? p.former_names.filter(Boolean) : [];
            const formerBadgeHtml = formerList.length > 0
                ? `<span style="color: #a5b4fc; font-size: 0.74em; margin-left: 5px;" title="최근 이름 변경: ${p.last_name_changed_at || ''}">(구: ${formerList.join(', ')})</span>`
                : '';

            const manageButtonsHtml = canEditThisPlayer ? `
                <button onclick="openHandicapHistoryModal('${escapeJsStr(p.name)}', '${escapeJsStr(p.club || '')}', ${p.id})" style="background: #9c27b0; color: #fff; font-size: 0.75em; padding: 3px 6px; border-radius: 4px;" title="수지 승급 및 이름 변경 이력 관리">📜 승급이력</button>
                <button onclick="editPlayer(${p.id})" style="background: #2196F3; color: #fff; font-size: 0.75em; padding: 3px 6px; border-radius: 4px;">수정</button>
                <button onclick="deletePlayer(${p.id})" class="btn-del" style="font-size: 0.85em;">✕</button>
            ` : '';

            return `
                <div class="player-item" style="${p.is_playing ? 'border-left: 4px solid #00e676; background: #1f2d24;' : ''}">
                    <div style="display:flex; flex-direction:column;">
                        <div>
                            <span style="color: #64748b; font-size: 0.76em; margin-right: 3px;">#${p.id}</span>
                            <strong style="font-size: 1.05em; color: #fff;">${p.name}</strong>
                            <span style="color: var(--accent); font-weight: bold; margin-left: 4px;">(${p.handicap}점)</span>
                            ${formerBadgeHtml}
                            ${p.is_playing ? '<span style="background: #00e676; color: #000; font-size: 0.7em; font-weight: bold; padding: 1px 4px; border-radius: 3px; margin-left: 4px;">경기중</span>' : ''}
                        </div>
                        <span style="font-size: 0.8em; color: #888;">[${p.club || '소속없음'}]${feeLabelHtml}</span>
                    </div>
                    <div style="display: flex; gap: 4px; align-items: center; flex-wrap: wrap;">
                        <button onclick="openPlayerAnalytics('${escapeJsStr(p.name)}', '${escapeJsStr(p.club || '')}', undefined, undefined, ${p.id})" style="background: #f59e0b; color: #000; font-size: 0.75em; padding: 3px 6px; border-radius: 4px;" title="개인 전적 분석">📊 분석</button>
                        ${manageButtonsHtml}
                    </div>
                </div>
            `;
        }).join('');
    }

    // 대회 참가자 선택 그리드 동기화 (tournament.js 전용 렌더러 연동)
    if (typeof renderBracketPlayerSelectionList === 'function') {
        renderBracketPlayerSelectionList();
    } else {
        const bracketContainer = document.getElementById('bracketPlayerSelection');
        if (bracketContainer) {
            bracketContainer.innerHTML = (cachedPlayers || []).map(p => `
                <div class="player-item">
                    <label>
                        <input type="checkbox" class="bracket-player-checkbox" value="${p.name}(${p.handicap})" ${p.is_playing ? 'disabled' : ''}>
                        <span>${p.name} (${p.handicap}) - <small style="color:#aaa;">${p.club}</small></span>
                    </label>
                </div>
            `).join('');
        }
    }
}

// =========================================================================
// 3. 수지(핸디캡) 승급 및 이름 변경 이력 전용 모달 관리 & 초기화
// =========================================================================

function ensureHandicapHistoryModal() {
    if (document.getElementById('handicapHistoryModalOverlay')) return;
    const modalHtml = `
    <div id="handicapHistoryModalOverlay" class="overlay" style="display:none; z-index:3050; align-items:center; justify-content:center;">
        <div class="modal-container" style="max-width:680px; width:95%; max-height:85vh; overflow-y:auto; background:#181c20; border:2px solid #9c27b0; color:#fff; border-radius:12px; padding:20px; box-shadow:0 10px 30px rgba(0,0,0,0.85);">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:12px; margin-bottom:15px;">
                <h3 id="hcHistModalTitle" style="color:#d8b4fe; margin:0; font-size:1.2em;">📜 선수 수지 승급 및 이름 변경 이력</h3>
                <button type="button" class="btn-danger" onclick="closeHandicapHistoryModal()" style="padding:6px 12px; font-weight:bold; border-radius:6px; cursor:pointer;">✕ 닫기</button>
            </div>
            <div id="hcHistModalContent">
                <p style="text-align:center; color:#aaa; padding:25px;">이력을 불러오는 중...</p>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    document.getElementById('handicapHistoryModalOverlay').addEventListener('click', function(e) {
        if (e.target.id === 'handicapHistoryModalOverlay') {
            closeHandicapHistoryModal();
        }
    });
}

function closeHandicapHistoryModal() {
    const overlay = document.getElementById('handicapHistoryModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function openHandicapHistoryModal(playerName, clubName, playerId = null) {
    ensureHandicapHistoryModal();
    const overlay = document.getElementById('handicapHistoryModalOverlay');
    const titleEl = document.getElementById('hcHistModalTitle');
    const contentEl = document.getElementById('hcHistModalContent');
    const safeClub = (clubName && clubName !== 'undefined') ? clubName : (_isClubAdminOnly() ? assignedClubName : '');

    titleEl.innerText = `📜 [${playerName}] 수지 승급 및 이름 변경 이력`;
    contentEl.innerHTML = `<p style="text-align:center; color:#aaa; padding:25px;">'${playerName}' 선수의 이력을 조회하고 있습니다...</p>`;
    overlay.style.display = 'flex';

    const pidParam = (playerId !== null && playerId !== undefined && playerId !== '') ? `&player_id=${encodeURIComponent(playerId)}` : '';
    fetch(`/api/players/analytics/${encodeURIComponent(playerName)}?club_name=${encodeURIComponent(safeClub)}&limit=0${pidParam}`)
        .then(res => {
            if (!res.ok) throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
            return res.json();
        })
        .then(data => {
            renderHandicapHistoryModalContent(data, safeClub);
        })
        .catch(err => {
            contentEl.innerHTML = `<p style="color:#ff5252; text-align:center; padding:20px;">이력 데이터 로드 실패: ${err.message}</p>`;
        });
}

function clearPlayerHandicapHistory(playerName, clubName, playerId = null) {
    if (!_canManageClub(clubName)) return;
    if (!confirm(`🚨 경고: '${playerName}' 선수의 모든 승급 및 수지 변경 이력을 완전히 초기화(삭제)하시겠습니까?\n(※ 이름 변경 이력은 고유번호 추적을 위해 보존됩니다.)\n\n이 작업은 되돌릴 수 없습니다.`)) return;

    fetch('/api/players/clear_handicap_history', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            player_id: playerId,
            player_name: playerName,
            club_name: clubName
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '이력이 초기화되었습니다.');
            openHandicapHistoryModal(playerName, clubName, playerId);
            if (typeof loadClubsAndPlayers === 'function') {
                loadClubsAndPlayers();
            }
            const anOverlay = document.getElementById('analyticsModalOverlay');
            if (anOverlay && anOverlay.style.display === 'flex' && typeof openPlayerAnalytics === 'function') {
                openPlayerAnalytics(playerName, clubName, undefined, undefined, playerId);
            }
        } else {
            alert('초기화 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        console.error(err);
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

function renderHandicapHistoryModalContent(data, clubName) {
    const container = document.getElementById('hcHistModalContent');
    const playerName = data.player_name;
    const playerId = data.player_id ?? null;
    const pidArg = playerId !== null ? playerId : 'null';
    const currentHc = data.current_handicap || 100;
    const nextHc = data.next_standard_handicap || (currentHc + 50);
    const ptsToNext = data.points_to_next || (nextHc - currentHc);
    const resolvedPlayerClub = data.club || clubName || '';
    const canPromote = _canManageClub(resolvedPlayerClub);
    const safeDomId = String(playerName || '').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

    const formerNames = Array.isArray(data.former_names) ? data.former_names.filter(Boolean) : [];
    const formerTagHtml = formerNames.length > 0
        ? `<span style="color:#a5b4fc; font-size:0.82em; margin-left:6px;">(구: ${formerNames.join(', ')})</span>`
        : '';

    const promotionControlsHtml = canPromote ? `
        <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
            <strong style="color:#00e676; font-size:0.92em; display:block; margin-bottom:8px;">🎯 수지 승급 처리</strong>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <button onclick="requestHandicapPromotion('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', null, ${nextHc}, ${pidArg})" 
                        style="background:#00e676; color:#000; font-weight:bold; border:none; padding:7px 12px; border-radius:5px; cursor:pointer; font-size:0.85em; box-shadow:0 2px 6px rgba(0,230,118,0.3);">
                    다음 표준수지 (${nextHc}점 / +${ptsToNext}점) 원클릭 승급
                </button>
                <div style="display:flex; align-items:center; gap:4px; background:#181818; padding:3px 6px; border-radius:5px; border:1px solid #444;">
                    <span style="font-size:0.8em; color:#aaa;">승점단위:</span>
                    <select id="directPromoStepSelect_${safeDomId}" style="background:#222; color:#fff; border:1px solid #555; font-size:0.85em; padding:4px 6px; border-radius:4px;">
                        <option value="10">+10점</option>
                        <option value="20">+20점</option>
                        <option value="30">+30점</option>
                        <option value="50" selected>+50점</option>
                        <option value="100">+100점</option>
                        <option value="200">+200점</option>
                        <option value="300">+300점</option>
                        <option value="500">+500점</option>
                    </select>
                    <button onclick="requestHandicapPromotion('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', parseInt(document.getElementById('directPromoStepSelect_${safeDomId}').value, 10), null, ${pidArg})" 
                            style="background:#38bdf8; color:#000; font-weight:bold; border:none; padding:5px 10px; border-radius:4px; cursor:pointer; font-size:0.82em;">
                        승급 승인
                    </button>
                </div>
            </div>
        </div>
    ` : '';

    // 이름 변경 이력 섹션
    let nameHistoryHtml = '';
    if (Array.isArray(data.name_history) && data.name_history.length > 0) {
        nameHistoryHtml = `
            <div style="background:#1c212c; border:1px solid #3b4b68; border-radius:8px; padding:12px; margin-bottom:15px;">
                <strong style="color:#93c5fd; font-size:0.93em; display:block; margin-bottom:8px;">🏷️ 선수 이름 변경 이력 (고유번호 #${playerId ?? '-'} · 과거 기록 당시 이름 보존)</strong>
                <div style="max-height:140px; overflow-y:auto; font-size:0.84em;">
                    ${data.name_history.map(nh => `
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:5px 6px; border-bottom:1px solid #283244;">
                            <span style="color:#94a3b8; font-size:0.86em;">${nh.changed_at ? String(nh.changed_at).slice(0, 16) : ''}</span>
                            <span style="font-weight:bold; color:#e2e8f0;">
                                <span style="color:#fca5a5;">${nh.old_name}</span> ➔ <span style="color:#00e676;">${nh.new_name}</span>
                            </span>
                            <span style="color:#888; font-size:0.82em;">${nh.reason || '이름 변경'}</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    let historyListHtml = '';
    if (data.handicap_history && data.handicap_history.length > 0) {
        const latestEntry = data.handicap_history[0];
        const canRevert = canPromote && latestEntry && latestEntry.points_added > 0 && !latestEntry.reason.includes('취소');

        const revertBtnHtml = canRevert 
            ? `<button onclick="revertHandicapPromotion('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', ${pidArg})" style="background:#ff5252; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                 ↩️ 최근 승급 취소 (원복)
               </button>`
            : '';

        const clearBtnHtml = canPromote ? `
            <button onclick="clearPlayerHandicapHistory('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', ${pidArg})" style="background:#e11d48; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                🚨 이력 전체 초기화
            </button>
        ` : '';

        historyListHtml = `
            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:6px;">
                    <strong style="color:#d8b4fe; font-size:0.95em;">📜 승급 및 변경 내역</strong>
                    <div style="display:flex; gap:6px; align-items:center;">
                        ${revertBtnHtml}
                        ${clearBtnHtml}
                    </div>
                </div>
                <div style="max-height:240px; overflow-y:auto; font-size:0.85em;">
                    ${data.handicap_history.map(h => {
                        const isReverted = h.points_added < 0 || h.reason.includes('취소');
                        const pointsColor = isReverted ? '#ff5252' : '#38bdf8';
                        const pointsText = h.points_added > 0 ? `+${h.points_added}` : `${h.points_added}`;
                        const oldNameNote = (h.player_name && h.player_name !== playerName)
                            ? ` <span style="color:#a5b4fc; font-size:0.82em;">[당시: ${h.player_name}]</span>`
                            : '';

                        return `
                            <div style="display:flex; justify-content:space-between; align-items:center; padding:7px 8px; border-bottom:1px solid #282828; gap:6px;">
                                <span style="color:#aaa; font-size:0.85em;">${h.promoted_at ? h.promoted_at.slice(0, 16) : ''}</span>
                                <span style="font-weight:bold; color:#fff;">
                                    ${h.old_handicap}점 ➔ <span style="color:${isReverted ? '#ff9800' : '#00e676'};">${h.new_handicap}점</span> (<span style="color:${pointsColor};">${pointsText}</span>)${oldNameNote}
                                </span>
                                <span style="color:#888; font-size:0.82em;">${h.reason || '승급'}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    } else {
        historyListHtml = `
            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:20px; text-align:center;">
                <p style="color:#aaa; margin:0; font-size:0.9em;">등록된 승급 또는 변경 이력이 없습니다.</p>
                <span style="color:#666; font-size:0.8em; margin-top:4px; display:block;">위의 승급 기능을 통해 수지를 변경하면 이력이 자동 보존됩니다.</span>
            </div>
        `;
    }

    container.innerHTML = `
        <div style="background:#101214; border:1px solid #2a2e33; border-radius:8px; padding:10px 14px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
                ${playerId !== null ? `<span style="color:#64748b; font-size:0.85em; margin-right:4px;">#${playerId}</span>` : ''}
                <strong style="color:#fff; font-size:1.1em;">${playerName}</strong>
                ${formerTagHtml}
                <span style="color:#aaa; font-size:0.85em; margin-left:6px;">[${resolvedPlayerClub || '소속없음'}]</span>
            </div>
            <div>
                <span style="font-size:0.85em; color:#aaa;">현재 수지:</span>
                <strong style="color:var(--accent); font-size:1.2em; margin-left:4px;">${currentHc}점</strong>
            </div>
        </div>
        ${promotionControlsHtml}
        ${nameHistoryHtml}
        ${historyListHtml}
    `;
}

// =========================================================================
// 4. 동호회 CRUD (출석 관리 · 회비 관리 개별 ON/OFF 포함)
// =========================================================================

function addClub() {
    if (currentUserRole !== 'admin') return;

    const name = document.getElementById('newClubName').value.trim();
    const pwd = document.getElementById('newClubPassword').value.trim();
    const attCheckbox = document.getElementById('newClubAttendanceEnabled');
    const feeCheckbox = document.getElementById('newClubFeeEnabled');
    const attendanceEnabled = attCheckbox ? Boolean(attCheckbox.checked) : true;
    const feeEnabled = feeCheckbox ? Boolean(feeCheckbox.checked) : true;

    if (!name) return alert('동호회 이름을 입력하세요.');

    fetch('/api/clubs', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            name: name,
            password: pwd,
            attendance_enabled: attendanceEnabled,
            fee_enabled: feeEnabled
        })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            document.getElementById('newClubName').value = '';
            document.getElementById('newClubPassword').value = '';
            if (attCheckbox) attCheckbox.checked = true;
            if (feeCheckbox) feeCheckbox.checked = true;
            loadClubsAndPlayers();
        } else {
            alert(data.message || '등록 실패');
        }
    });
}

function toggleClubFeatureFlag(id, fieldName) {
    const club = (cachedClubs || []).find(c => c.id === id);
    if (!club || !_canManageClub(club.name)) return;

    const currentVal = club[fieldName] !== undefined ? Boolean(club[fieldName]) : true;
    const nextVal = !currentVal;

    fetch(`/api/clubs/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ [fieldName]: nextVal })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            loadClubsAndPlayers();
        } else {
            alert(data.message || '설정 변경 실패');
        }
    }).catch(err => alert('설정 변경 중 통신 오류가 발생했습니다: ' + err));
}

function editClub(id) {
    const club = cachedClubs.find(c => c.id === id);
    if (!club || !_canManageClub(club.name)) return;

    document.getElementById('editClubId').value = id;
    const nameInput = document.getElementById('editClubNameInput');
    if (nameInput) {
        nameInput.value = club.name;
        nameInput.readOnly = _isClubAdminOnly();
        nameInput.style.background = _isClubAdminOnly() ? '#222' : '';
        nameInput.style.color = _isClubAdminOnly() ? '#aaa' : '';
    }
    document.getElementById('editClubPasswordInput').value = '';

    const attChk = document.getElementById('editClubAttendanceEnabled');
    const feeChk = document.getElementById('editClubFeeEnabled');
    if (attChk) attChk.checked = club.attendance_enabled !== undefined ? Boolean(club.attendance_enabled) : true;
    if (feeChk) feeChk.checked = club.fee_enabled !== undefined ? Boolean(club.fee_enabled) : true;

    document.getElementById('editClubModal').style.display = 'flex';
}

function closeEditClubModal() {
    document.getElementById('editClubModal').style.display = 'none';
}

function submitEditClub() {
    const id = document.getElementById('editClubId').value;
    const name = _isClubAdminOnly()
        ? assignedClubName
        : document.getElementById('editClubNameInput').value.trim();
    const pwd = document.getElementById('editClubPasswordInput').value.trim();
    const attChk = document.getElementById('editClubAttendanceEnabled');
    const feeChk = document.getElementById('editClubFeeEnabled');
    if (!name) return alert('동호회 이름을 입력하세요.');

    const body = {
        name: name,
        attendance_enabled: attChk ? Boolean(attChk.checked) : true,
        fee_enabled: feeChk ? Boolean(feeChk.checked) : true
    };
    if (pwd) body.password = pwd;

    fetch(`/api/clubs/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            closeEditClubModal();
            loadClubsAndPlayers();
        } else {
            alert(data.message || '수정 실패');
        }
    });
}

function deleteClub(id) {
    if (currentUserRole !== 'admin') return;
    if (!confirm('동호회를 삭제하시겠습니까? 소속 선수는 소속없음으로 변경되며 관련 경기 히스토리가 정리됩니다.')) return;
    fetch(`/api/clubs/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') loadClubsAndPlayers();
            else alert(data.message || '삭제 실패');
        });
}

// =========================================================================
// 5. 선수 CRUD (개인별 기본 회비 포함)
// =========================================================================

function addPlayer() {
    const club = _isClubAdminOnly()
        ? assignedClubName
        : document.getElementById('newPlayerClub').value;
    const name = document.getElementById('newName').value.trim();
    const handicap = parseInt(document.getElementById('newHandicapInput').value, 10);
    const feeInputEl = document.getElementById('newPlayerDefaultFee');
    const rawFee = (feeInputEl ? feeInputEl.value : '').trim();
    const defaultFee = rawFee === '' ? null : Math.max(0, parseInt(rawFee, 10) || 0);

    if (!name || isNaN(handicap)) return alert('선수 이름과 점수를 올바르게 입력하세요.');

    fetch('/api/players', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ name, handicap, club, default_fee: defaultFee })
    }).then(res => res.json()).then(async data => {
        if (data.status === 'ok') {
            if (club && club !== '소속없음' && defaultFee !== null) {
                try {
                    await fetch('/api/clubs/member_fees', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({
                            club_name: club,
                            player_name: name,
                            default_fee: defaultFee
                        })
                    });
                } catch (e) {}
            }
            document.getElementById('newName').value = '';
            if (feeInputEl) feeInputEl.value = '';
            loadClubsAndPlayers();
        } else {
            alert(data.message || '등록 실패');
        }
    });
}

function editPlayer(id) {
    const player = cachedPlayers.find(p => p.id === id);
    if (!player || !_canManageClub(player.club)) return;

    document.getElementById('editPlayerId').value = id;
    document.getElementById('editName').value = player.name;
    document.getElementById('editHandicapInput').value = player.handicap;
    document.getElementById('editHandicapSelect').value = player.handicap;

    const editClubSel = document.getElementById('editClub');
    if (editClubSel) {
        if (_isClubAdminOnly()) {
            editClubSel.innerHTML = `<option value="${assignedClubName}" selected>${assignedClubName}</option>`;
            editClubSel.value = assignedClubName;
            editClubSel.disabled = true;
        } else {
            editClubSel.disabled = false;
            editClubSel.value = player.club || '소속없음';
        }
    }

    const editFeeEl = document.getElementById('editPlayerDefaultFee');
    if (editFeeEl) {
        editFeeEl.value = (player.default_fee !== null && player.default_fee !== undefined && player.default_fee !== '')
            ? player.default_fee
            : '';
    }

    document.getElementById('editPlayerModal').style.display = 'flex';
}

function closeEditModal() {
    document.getElementById('editPlayerModal').style.display = 'none';
}

function submitEditPlayer() {
    const id = document.getElementById('editPlayerId').value;
    const name = document.getElementById('editName').value.trim();
    const handicap = parseInt(document.getElementById('editHandicapInput').value, 10);
    const club = _isClubAdminOnly()
        ? assignedClubName
        : document.getElementById('editClub').value;
    const editFeeEl = document.getElementById('editPlayerDefaultFee');
    const rawFee = (editFeeEl ? editFeeEl.value : '').trim();
    const defaultFee = rawFee === '' ? null : Math.max(0, parseInt(rawFee, 10) || 0);

    if (!name || isNaN(handicap)) return alert('선수 이름과 점수를 입력하세요.');

    fetch(`/api/players/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ name, handicap, club, default_fee: defaultFee })
    }).then(res => res.json()).then(async data => {
        if (data.status === 'ok') {
            if (club && club !== '소속없음') {
                try {
                    await fetch('/api/clubs/member_fees', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({
                            club_name: club,
                            player_name: name,
                            default_fee: defaultFee
                        })
                    });
                } catch (e) {}
            }
            closeEditModal();
            loadClubsAndPlayers();
        } else {
            alert(data.message || '수정 실패');
        }
    });
}

function deletePlayer(id) {
    const player = cachedPlayers.find(p => p.id === id);
    if (!player || !_canManageClub(player.club)) return;
    if (!confirm('정말 삭제하시겠습니까?')) return;
    fetch(`/api/players/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') loadClubsAndPlayers();
            else alert(data.message || '삭제 실패');
        });
}

// =========================================================================
// 6. 당구대 태블릿 사용자 계정(Table Users) 관리
// =========================================================================

function loadTableUsers() {
    fetch('/api/table_users')
        .then(res => res.json())
        .then(users => {
            const safeUsers = Array.isArray(users) ? users : [];
            cachedTableUsers = _isClubAdminOnly()
                ? safeUsers.filter(u => u && u.club_name === assignedClubName)
                : safeUsers;
            renderTableUsers(cachedTableUsers);
        })
        .catch(err => console.error('당구대 계정 로드 실패:', err));
}

function renderTableUsers(users) {
    const container = document.getElementById('tableUsersList');
    if (!container) return;

    const visibleUsers = _isClubAdminOnly()
        ? (users || []).filter(u => u && u.club_name === assignedClubName)
        : (users || []);

    if (!visibleUsers || visibleUsers.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; grid-column: 1 / -1;">등록된 당구대 사용자 ID가 없습니다.</p>';
        return;
    }

    const ruleLabels = {
        '2p_4ball_1cushion': '2인 4구',
        '2p_4ball_100': '2인 4구 100알',
        '3p_4ball_1cushion': '3인 4구',
        '4p_3ball_1cushion': '4인 4구',
        'team_2v2_special': '팀전 2v2'
    };

    container.innerHTML = visibleUsers.map(u => {
        const customRule = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(u.game_rule) : null;
        const ruleName = customRule
            ? `★ ${customRule.name}`
            : (ruleLabels[u.game_rule] || (typeof getGameRuleDisplayName === 'function' ? getGameRuleDisplayName(u.game_rule) : u.game_rule));
        const c3 = u.c3_count !== undefined ? u.c3_count : 1;
        const free = u.free_count !== undefined ? u.free_count : 0;
        const isOnline = u.is_logged_in;
        const isPlaying = u.is_playing;

        let statusBadge = '';
        if (isPlaying) {
            statusBadge = '<span style="background:#00e676; color:#000; font-size:0.7em; font-weight:bold; padding:2px 5px; border-radius:3px;">경기진행중</span>';
        } else if (isOnline) {
            statusBadge = '<span style="background:#2196F3; color:#fff; font-size:0.7em; font-weight:bold; padding:2px 5px; border-radius:3px;">접속중(대기)</span>';
        } else {
            statusBadge = '<span style="background:#555; color:#aaa; font-size:0.7em; padding:2px 5px; border-radius:3px;">미접속</span>';
        }

        return `
            <div class="player-item" style="flex-direction:column; align-items:stretch; gap:6px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <strong style="color:var(--accent); font-size:1.05em;">${u.user_id}</strong>
                        <span style="font-size:0.85em; color:#fff; margin-left:4px;">[${u.club_name} #${u.table_no}번]</span>
                    </div>
                    <div>${statusBadge}</div>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82em; color:#aaa;">
                    <span>룰: <strong style="${customRule ? 'color:#00e676;' : ''}">${ruleName}</strong> (3C:${c3} / 빈C:${free})</span>
                </div>
                <div style="display:flex; justify-content:flex-end; gap:4px; margin-top:2px;">
                    ${isOnline || isPlaying ? `<button onclick="forceTerminateTableUser(${u.id})" style="background:#ff9800; color:#000; font-size:0.75em; padding:2px 6px; font-weight:bold;">강제종료</button>` : ''}
                    <button onclick="editTableUser(${u.id})" style="background:#2196F3; color:#fff; font-size:0.75em; padding:2px 6px;">수정</button>
                    <button onclick="deleteTableUser(${u.id})" class="btn-del" style="font-size:0.85em;">✕</button>
                </div>
            </div>
        `;
    }).join('');
}

function addTableUser() {
    const userId = document.getElementById('newUserIdInput').value.trim();
    const pwd = document.getElementById('newUserPasswordInput').value.trim();
    const club = _isClubAdminOnly()
        ? assignedClubName
        : document.getElementById('newUserClubSelect').value;
    const tableNo = parseInt(document.getElementById('newUserTableNoInput').value);
    const rule = document.getElementById('newUserGameRuleSelect').value;
    const c3 = parseInt(document.getElementById('newUserC3Input').value) || 0;
    const free = parseInt(document.getElementById('newUserFreeInput').value) || 0;

    if (!userId || !pwd || !club || isNaN(tableNo)) {
        return alert('모든 필드를 올바르게 입력해주세요.');
    }

    fetch('/api/table_users', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            user_id: userId,
            password: pwd,
            club_name: club,
            table_no: tableNo,
            game_rule: rule,
            cushion_config: { c3: c3, free: free }
        })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            document.getElementById('newUserIdInput').value = '';
            document.getElementById('newUserPasswordInput').value = '';
            loadTableUsers();
            loadClubsAndPlayers();
        } else {
            alert(data.message || '등록 실패');
        }
    });
}

function editTableUser(id) {
    const u = cachedTableUsers.find(item => item.id === id);
    if (!u || !_canManageClub(u.club_name)) return;

    if (typeof syncAllGameRuleDropdowns === 'function') {
        syncAllGameRuleDropdowns();
    }

    document.getElementById('editTableUserId').value = id;
    document.getElementById('editTableUserIdInput').value = u.user_id;
    document.getElementById('editTableUserPasswordInput').value = '';

    const clubSel = document.getElementById('editTableUserClubSelect');
    if (clubSel) {
        if (_isClubAdminOnly()) {
            clubSel.innerHTML = `<option value="${assignedClubName}" selected>${assignedClubName}</option>`;
            clubSel.value = assignedClubName;
            clubSel.disabled = true;
        } else {
            clubSel.disabled = false;
            clubSel.value = u.club_name;
        }
    }

    document.getElementById('editTableUserTableNoInput').value = u.table_no;
    document.getElementById('editTableUserGameRuleSelect').value = u.game_rule || '2p_4ball_1cushion';
    document.getElementById('editTableUserC3Input').value = u.c3_count !== undefined ? u.c3_count : 1;
    document.getElementById('editTableUserFreeInput').value = u.free_count !== undefined ? u.free_count : 0;

    document.getElementById('editTableUserModal').style.display = 'flex';
}

function closeEditTableUserModal() {
    document.getElementById('editTableUserModal').style.display = 'none';
}

function submitEditTableUser() {
    const id = document.getElementById('editTableUserId').value;
    const club = _isClubAdminOnly()
        ? assignedClubName
        : document.getElementById('editTableUserClubSelect').value;
    const tableNo = parseInt(document.getElementById('editTableUserTableNoInput').value);
    const rule = document.getElementById('editTableUserGameRuleSelect').value;
    const pwd = document.getElementById('editTableUserPasswordInput').value.trim();
    const c3 = parseInt(document.getElementById('editTableUserC3Input').value) || 0;
    const free = parseInt(document.getElementById('editTableUserFreeInput').value) || 0;

    if (!club || isNaN(tableNo)) return alert('모든 필드를 올바르게 입력해주세요.');

    const body = {
        club_name: club,
        table_no: tableNo,
        game_rule: rule,
        cushion_config: { c3: c3, free: free }
    };
    if (pwd) body.password = pwd;

    fetch(`/api/table_users/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            closeEditTableUserModal();
            loadTableUsers();
            loadClubsAndPlayers();
        } else {
            alert(data.message || '수정 실패');
        }
    });
}

function deleteTableUser(id) {
    const u = cachedTableUsers.find(item => item.id === id);
    if (!u || !_canManageClub(u.club_name)) return;
    if (!confirm('이 당구대 계정을 삭제하시겠습니까?')) return;
    fetch(`/api/table_users/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                loadTableUsers();
                loadClubsAndPlayers();
            } else {
                alert(data.message || '삭제 실패');
            }
        });
}

function forceTerminateTableUser(id) {
    if (!confirm('해당 당구대의 경기 및 태블릿 접속을 강제 종료하시겠습니까? 진행 중인 데이터는 종료 처리됩니다.')) return;
    fetch(`/api/table_users/force_terminate/${id}`, { method: 'POST' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                alert('강제 종료가 완료되었습니다.');
                loadTableUsers();
                loadClubsAndPlayers();
            } else {
                alert(data.message || '종료 실패');
            }
        });
}

function bulkLogoutIdleTables() {
    const scopeMsg = _isClubAdminOnly()
        ? `[${assignedClubName}] 동호회에서 경기가 진행 중이지 않은 빈 당구대 태블릿 계정을 모두 일괄 로그아웃하시겠습니까?`
        : '경기가 진행 중이지 않은 빈 당구대 태블릿 계정을 모두 일괄 로그아웃하시겠습니까?';
    if (!confirm(scopeMsg)) return;

    const payload = _isClubAdminOnly() ? { club_name: assignedClubName } : {};
    fetch('/api/table_users/bulk_logout_idle', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
    })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                alert(`총 ${data.count}대의 미사용 당구대가 로그아웃되었습니다.`);
                loadTableUsers();
            } else {
                alert(data.message || '일괄 로그아웃 실패');
            }
        });
}

// =========================================================================
// 7. 특수목적 계정(Special Users: 동호회 전용 운영·관리 ID / TV 모니터링 ID) 관리 (최고 관리자 전용)
// =========================================================================

function loadSpecialUsers() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    fetch('/api/special_users')
        .then(res => res.json())
        .then(users => {
            cachedSpecialUsers = Array.isArray(users) ? users : [];
            renderSpecialUsers(cachedSpecialUsers);
        })
        .catch(err => console.error('특수목적 계정 로드 실패:', err));
}

function renderSpecialUsers(users) {
    const container = document.getElementById('specialUsersList');
    if (!container) return;

    if (!users || users.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; grid-column: 1 / -1;">등록된 특수목적 계정이 없습니다.</p>';
        return;
    }

    container.innerHTML = users.map(u => {
        const isClubMgr = (u.purpose === 'club_admin');
        const borderStyle = isClubMgr
            ? 'border-left: 4px solid #00e676; background: #14221b;'
            : 'border-left: 4px solid #ff9800; background: #201a14;';
        const idColor = isClubMgr ? '#00e676' : '#ff9800';
        const purposeBadge = isClubMgr
            ? '<span style="background:rgba(0,230,118,0.18); color:#00e676; border:1px solid #00e676; font-size:0.73em; font-weight:bold; padding:1px 6px; border-radius:4px;">🏢 동호회 전용 운영·관리</span>'
            : '<span style="background:rgba(255,152,0,0.18); color:#ff9800; border:1px solid #ff9800; font-size:0.73em; font-weight:bold; padding:1px 6px; border-radius:4px;">📺 TV 실시간 모니터링</span>';

        return `
            <div class="player-item" style="${borderStyle}">
                <div style="display:flex; flex-direction:column; gap:3px;">
                    <div>
                        <strong style="color:${idColor}; font-size:1.05em;">${u.user_id}</strong>
                        <span style="font-size:0.85em; color:#fff; font-weight:bold; margin-left:4px;">[${u.club_name}]</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        ${purposeBadge}
                        ${u.description ? `<span style="font-size:0.8em; color:#94a3b8;">(${u.description})</span>` : ''}
                    </div>
                </div>
                <div style="display:flex; gap:4px; align-items:center;">
                    <button onclick="editSpecialUser(${u.id})" style="background:#2196F3; color:#fff; font-size:0.75em; padding:3px 6px; border-radius:4px;">수정</button>
                    <button onclick="deleteSpecialUser(${u.id})" class="btn-del" style="font-size:0.85em;">✕</button>
                </div>
            </div>
        `;
    }).join('');
}

function addSpecialUser() {
    if (currentUserRole !== 'admin') return;

    const userId = document.getElementById('newSpecialUserIdInput').value.trim();
    const pwd = document.getElementById('newSpecialUserPasswordInput').value.trim();
    const club = document.getElementById('newSpecialUserClubSelect').value;
    const purpose = document.getElementById('newSpecialUserPurposeSelect').value;
    const desc = document.getElementById('newSpecialUserDescInput').value.trim();

    if (!userId || !pwd) return alert('특수목적 ID와 비밀번호를 모두 입력하세요.');

    fetch('/api/special_users', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            user_id: userId,
            password: pwd,
            club_name: club,
            purpose: purpose,
            description: desc
        })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            document.getElementById('newSpecialUserIdInput').value = '';
            document.getElementById('newSpecialUserPasswordInput').value = '';
            document.getElementById('newSpecialUserDescInput').value = '';
            loadSpecialUsers();
        } else {
            alert(data.message || '등록 실패');
        }
    });
}

function editSpecialUser(id, userId, clubName, purpose, desc) {
    if (currentUserRole !== 'admin') return;

    const u = cachedSpecialUsers.find(item => item.id === id);
    document.getElementById('editSpecialUserId').value = id;
    document.getElementById('editSpecialUserIdInput').value = u ? u.user_id : (userId || '');
    document.getElementById('editSpecialUserPasswordInput').value = '';
    document.getElementById('editSpecialUserClubSelect').value = u ? u.club_name : (clubName || '');
    document.getElementById('editSpecialUserPurposeSelect').value = u ? u.purpose : (purpose || 'club_admin');
    document.getElementById('editSpecialUserDescInput').value = u ? (u.description || '') : (desc || '');
    document.getElementById('editSpecialUserModal').style.display = 'flex';
}

function closeEditSpecialUserModal() {
    document.getElementById('editSpecialUserModal').style.display = 'none';
}

function submitEditSpecialUser() {
    if (currentUserRole !== 'admin') return;

    const id = document.getElementById('editSpecialUserId').value;
    const club = document.getElementById('editSpecialUserClubSelect').value;
    const purpose = document.getElementById('editSpecialUserPurposeSelect').value;
    const desc = document.getElementById('editSpecialUserDescInput').value.trim();
    const pwd = document.getElementById('editSpecialUserPasswordInput').value.trim();

    const body = { club_name: club, purpose: purpose, description: desc };
    if (pwd) body.password = pwd;

    fetch(`/api/special_users/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            closeEditSpecialUserModal();
            loadSpecialUsers();
        } else {
            alert(data.message || '수정 실패');
        }
    });
}

function deleteSpecialUser(id) {
    if (currentUserRole !== 'admin') return;
    if (!confirm('이 특수목적 ID를 삭제하시겠습니까?')) return;
    fetch(`/api/special_users/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') loadSpecialUsers();
            else alert(data.message || '삭제 실패');
        });
}

// =========================================================================
// 8. 전체 소스코드 + DB 통합 백업, 복원, 전체 데이터 초기화 (최고 관리자 전용)
// =========================================================================

function backupDatabase() {
    if (currentUserRole !== 'admin') return;
    const nowTag = getTodayDatePrefix().replace(/-/g, '');
    if (typeof downloadAuthenticatedFile === 'function') {
        downloadAuthenticatedFile('/api/backup_full', `billiards_full_backup_${nowTag}.zip`);
    } else {
        window.location.href = '/api/backup_full';
    }
}

function restoreDatabase(e) {
    if (currentUserRole !== 'admin') return;
    const file = e.target.files[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.zip') && !lowerName.endsWith('.db')) {
        alert('통합 백업(.zip) 또는 데이터베이스(.db) 파일만 복원할 수 있습니다.');
        e.target.value = '';
        return;
    }

    const isZip = lowerName.endsWith('.zip');
    const confirmMsg = isZip
        ? `선택한 통합 백업 파일(${file.name})로 전체 소스코드와 데이터베이스를 복원하시겠습니까?\n\n※ 복원 직전 현재 서버의 소스코드와 DB는 backups/ 폴더에 자동 안전 백업됩니다.`
        : `선택한 데이터베이스 파일(${file.name})로 DB를 복원하시겠습니까?\n\n※ 복원 직전 현재 서버의 소스코드와 DB는 backups/ 폴더에 자동 안전 백업됩니다.`;

    if (!confirm(confirmMsg)) {
        e.target.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('backup_file', file);

    fetch('/api/restore_full', {
        method: 'POST',
        body: formData
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            alert((data.message || '복원이 완료되었습니다.') + '\n\n페이지를 새로고침합니다.');
            location.reload();
        } else {
            alert(data.message || '복원 실패');
        }
        e.target.value = '';
    }).catch(err => {
        alert('복원 중 오류 발생: ' + err);
        e.target.value = '';
    });
}

function resetAllData() {
    if (currentUserRole !== 'admin') return;
    if (!confirm('🚨 경고: 모든 선수, 전적, 계정 데이터를 삭제하고 초기 상태로 되돌리시겠습니까?')) return;
    if (!confirm('정말로 모든 데이터를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')) return;

    fetch('/api/reset_all', { method: 'POST' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                alert('전체 데이터가 초기화되었습니다.');
                location.reload();
            }
        });
}

// 전역 바인딩
window.syncCustomRulesFromConfigPayload = syncCustomRulesFromConfigPayload;
window.toggleClubFeatureFlag = toggleClubFeatureFlag;
window.openHandicapHistoryModal = openHandicapHistoryModal;
window.closeHandicapHistoryModal = closeHandicapHistoryModal;
window.clearPlayerHandicapHistory = clearPlayerHandicapHistory;