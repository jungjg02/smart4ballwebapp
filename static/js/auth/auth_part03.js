// static/js/auth/auth_part03.js — auth.js 분할본 (3/3, 원본 L694-L909)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function renderSystemAdminsList (원본 L694-L744)
//   - function selectAdminIdForPasswordChange (원본 L746-L754)
//   - function updateSystemAdmin (원본 L756-L791)
//   - function deleteSystemAdmin (원본 L793-L825)
//   - call document.addEventListener (원본 L827-L836)
//   - function accessClubTab (원본 L838-L875)
//   - function closeClubLoginModal (원본 L877-L879)
//   - function submitClubLogin (원본 L881-L901)
//   - window.isSystemAdmin = ... (원본 L903-L903)
//   - window.isClubAdmin = ... (원본 L904-L904)
//   - window.hasClubAdminAccess = ... (원본 L905-L905)
//   - window.refreshUserRoleHeaderLabel = ... (원본 L906-L906)
//   - window.loadSystemAdmins = ... (원본 L907-L907)
//   - window.selectAdminIdForPasswordChange = ... (원본 L908-L908)
//   - window.deleteSystemAdmin = ... (원본 L909-L909)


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
            ? '<span style="background:rgba(255,82,82,0.18); color:#ff8a80; border:1px solid #ff5252; font-size:0.74em; font-weight:bold; padding:1px 6px; border-radius:4px;">⚠️ 초기비번(1234) 사용중</span>'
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