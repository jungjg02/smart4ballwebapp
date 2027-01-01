// static/js/club/management_part03.js — management.js 분할본 (3/4, 원본 L709-L1059)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function editClub (원본 L709-L729)
//   - function closeEditClubModal (원본 L731-L733)
//   - function submitEditClub (원본 L735-L764)
//   - function deleteClub (원본 L766-L775)
//   - function addPlayer (원본 L781-L819)
//   - function editPlayer (원본 L821-L850)
//   - function closeEditModal (원본 L852-L854)
//   - function submitEditPlayer (원본 L856-L894)
//   - function deletePlayer (원본 L896-L906)
//   - function loadTableUsers (원본 L912-L923)
//   - function renderTableUsers (원본 L925-L985)
//   - function addTableUser (원본 L987-L1023)
//   - function editTableUser (원본 L1025-L1055)
//   - function closeEditTableUserModal (원본 L1057-L1059)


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
        editFeeEl.disabled = Boolean(Number(player.fee_exempt || 0));
    }
    const editExemptEl = document.getElementById('editPlayerFeeExempt');
    if (editExemptEl) editExemptEl.checked = Boolean(Number(player.fee_exempt || 0));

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
    const feeExempt = Boolean(document.getElementById('editPlayerFeeExempt')?.checked);

    if (!name || isNaN(handicap)) return alert('선수 이름과 점수를 입력하세요.');

    fetch(`/api/players/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ name, handicap, club, default_fee: defaultFee, fee_exempt: feeExempt })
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
                            default_fee: defaultFee,
                            fee_exempt: feeExempt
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
    if (!confirm(`'${player.name}' 선수를 탈퇴 처리하시겠습니까?\n(전적·출석·정산 기록은 그대로 보존되며, 신규 경기·출석 선택 목록에서 제외됩니다.)`)) return;
    fetch(`/api/players/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') loadClubsAndPlayers();
            else alert(data.message || '탈퇴 처리 실패');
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
            renderPendingHandovers();
        })
        .catch(err => console.error('당구대 계정 로드 실패:', err));
}

function renderPendingHandovers() {
    fetch('/api/recovery/handover/pending', { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            const list = (data && data.pending) || [];
            let box = document.getElementById('handoverPendingBox');
            if (!list.length) { if (box) box.remove(); return; }
            const container = document.getElementById('tableUsersList');
            if (!container) return;
            if (!box) {
                box = document.createElement('div');
                box.id = 'handoverPendingBox';
                box.style.cssText = 'grid-column:1/-1;background:#3b2f0b;border:1px solid #f59e0b;border-radius:8px;padding:10px;margin-bottom:8px;';
                container.insertBefore(box, container.firstChild);
            }
            box.innerHTML = '<strong style="color:#fbbf24;">📱 기기 인계 승인 대기</strong>' + list.map(r =>
                `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;color:#fff;font-size:0.9em;">
                   <span>${r.club_name} #${r.table_no}번 (${r.user_id})</span>
                   <span><button onclick="decideTableHandover(${r.id}, true)" style="background:#00e676;color:#000;font-weight:bold;padding:4px 10px;border-radius:6px;">승인</button>
                   <button onclick="decideTableHandover(${r.id}, false)" style="background:#ff5252;color:#fff;font-weight:bold;padding:4px 10px;border-radius:6px;">거절</button></span>
                 </div>`).join('');
        })
        .catch(() => {});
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
        '5p_4ball_1cushion': '5인 4구',
        '6p_4ball_1cushion': '6인 4구',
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
                    ${isOnline || isPlaying ? `<button onclick="forceLogoutTableUser(${u.id})" title="접속만 끊고 경기는 서버에 보관" style="background:#38bdf8; color:#000; font-size:0.75em; padding:2px 6px; font-weight:bold;">강제 로그아웃</button><button onclick="forceTerminateTableUser(${u.id})" title="경기까지 종료" style="background:#ff9800; color:#000; font-size:0.75em; padding:2px 6px; font-weight:bold;">경기 강제종료</button>` : ''}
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