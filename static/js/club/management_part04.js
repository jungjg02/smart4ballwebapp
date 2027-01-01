// static/js/club/management_part04.js — management.js 분할본 (4/4, 원본 L1061-L1369)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function submitEditTableUser (원본 L1061-L1095)
//   - function deleteTableUser (원본 L1097-L1111)
//   - function forceTerminateTableUser (원본 L1113-L1126)
//   - function bulkLogoutIdleTables (원본 L1128-L1149)
//   - function loadSpecialUsers (원본 L1155-L1164)
//   - function renderSpecialUsers (원본 L1166-L1204)
//   - function addSpecialUser (원본 L1206-L1237)
//   - function editSpecialUser (원본 L1239-L1250)
//   - function closeEditSpecialUserModal (원본 L1252-L1254)
//   - function submitEditSpecialUser (원본 L1256-L1280)
//   - function deleteSpecialUser (원본 L1282-L1291)
//   - function backupDatabase (원본 L1297-L1305)
//   - function restoreDatabase (원본 L1307-L1347)
//   - function resetAllData (원본 L1349-L1362)
//   - window.syncCustomRulesFromConfigPayload = ... (원본 L1365-L1365)
//   - window.toggleClubFeatureFlag = ... (원본 L1366-L1366)
//   - window.openHandicapHistoryModal = ... (원본 L1367-L1367)
//   - window.closeHandicapHistoryModal = ... (원본 L1368-L1368)
//   - window.clearPlayerHandicapHistory = ... (원본 L1369-L1369)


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

function forceLogoutTableUser(id) {
    if (!confirm('해당 당구대 기기의 접속만 강제 로그아웃하시겠습니까?\n진행 중인 경기는 서버에 보관되어 다시 로그인하면 복원됩니다.')) return;
    fetch(`/api/table_users/force_logout/${id}`, { method: 'POST' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                alert('강제 로그아웃 완료. 경기는 서버에 보관 중입니다.');
                loadTableUsers();
                loadClubsAndPlayers();
            } else {
                alert(data.message || '로그아웃 실패');
            }
        });
}

function decideTableHandover(requestId, approve) {
    fetch(`/api/recovery/handover/${requestId}/decide`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ approve: !!approve })
    }).then(res => res.json()).then(data => {
        alert(data.status === 'ok'
            ? (approve ? '기기 인계를 승인했습니다.' : '기기 인계를 거절했습니다.')
            : (data.message || '처리 실패'));
        if (typeof loadTableUsers === 'function') loadTableUsers();
    }).catch(() => alert('인계 처리 중 네트워크 오류'));
}
window.forceLogoutTableUser = forceLogoutTableUser;
window.decideTableHandover = decideTableHandover;

function forceTerminateTableUser(id) {
    if (!confirm('해당 당구대의 경기를 강제 종료하시겠습니까? 진행 중인 경기 데이터와 복구 스냅샷이 종료 처리됩니다.\n접속만 끊으려면 [강제 로그아웃]을 사용하세요.')) return;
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