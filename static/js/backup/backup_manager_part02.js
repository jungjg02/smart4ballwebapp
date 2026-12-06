// static/js/backup/backup_manager_part02.js — backup_manager.js 분할본 (2/4, 원본 L385-L736)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function uploadBackupToRcloneNow (원본 L385-L423)
//   - function restoreAutoBackupItem (원본 L425-L452)
//   - function deleteAutoBackupItem (원본 L454-L472)
//   - function openRcloneCustomSettingsModal (원본 L478-L514)
//   - function closeRcloneCustomSettingsModal (원본 L516-L519)
//   - function updateRcloneCommandPreview (원본 L521-L542)
//   - function appendRcloneExtraArg (원본 L544-L555)
//   - function loadRcloneRemotesIntoModal (원본 L557-L601)
//   - function testRcloneCustomSettings (원본 L603-L656)
//   - function saveRcloneCustomSettings (원본 L658-L717)
//   - let backupBrowserState (원본 L723-L732)
//   - function _escapeBrowserStr (원본 L734-L736)


function uploadBackupToRcloneNow(filename, btnEl) {
    if (!filename) return;
    const rcloneConfigEl = document.getElementById('autoBackupRcloneConfigInput');
    const rcloneRemoteEl = document.getElementById('autoBackupRcloneRemoteInput');
    const configVal = rcloneConfigEl ? rcloneConfigEl.value.trim() : '';
    const remoteVal = rcloneRemoteEl ? rcloneRemoteEl.value.trim() : '';

    const origText = btnEl ? btnEl.innerText : '☁️ rclone 업로드';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = '⏳ 업로드 중...';
    }

    fetch('/api/backups/auto/rclone_upload', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            filename: filename,
            rclone_bin_path: rcloneCustomSettingsState.binPath || '/usr/bin/rclone',
            rclone_config_path: configVal,
            rclone_remote: remoteVal,
            rclone_extra_args: rcloneCustomSettingsState.extraArgs || ''
        })
    })
    .then(res => res.json())
    .then(data => {
        alert(data.message || (data.status === 'ok' ? 'rclone 업로드 완료' : 'rclone 업로드 실패'));
        loadAutoBackupList();
    })
    .catch(err => {
        alert('rclone 업로드 요청 중 오류가 발생했습니다: ' + err);
    })
    .finally(() => {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerText = origText;
        }
    });
}

function restoreAutoBackupItem(filename) {
    if (!filename) return;
    if (!confirm(`⚠️ [${filename}] 백업 시점으로 전체 DB와 소스코드를 복원하시겠습니까?\n\n※ 복원 직전의 현재 데이터는 백업 보관 폴더에 안전 백업으로 자동 보관됩니다.`)) {
        return;
    }

    fetch('/api/backups/auto/restore', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ filename: filename })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '복원이 완료되었습니다.');
            loadAutoBackupList();
            if (typeof loadClubsAndPlayers === 'function') loadClubsAndPlayers();
            if (typeof loadTableUsers === 'function') loadTableUsers();
            if (typeof loadSpecialUsers === 'function') loadSpecialUsers();
            if (typeof fetchData === 'function') fetchData(true);
        } else {
            alert('복원 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('복원 요청 중 오류가 발생했습니다: ' + err);
    });
}

function deleteAutoBackupItem(filename) {
    if (!filename) return;
    if (!confirm(`[${filename}] 로컬 백업 파일을 삭제하시겠습니까?`)) return;

    fetch(`/api/backups/auto/${encodeURIComponent(filename)}`, {
        method: 'DELETE'
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            loadAutoBackupList();
        } else {
            alert('삭제 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('삭제 요청 중 오류가 발생했습니다: ' + err);
    });
}

// =========================================================================
// 2. rclone 상세 커스터마이징 설정 모달 제어 (다른 동호회/서버 맞춤 구성)
// =========================================================================

function openRcloneCustomSettingsModal() {
    const overlay = document.getElementById('rcloneCustomSettingsModalOverlay');
    if (!overlay) return;

    const binInp = document.getElementById('rcloneCustomBinInput');
    const cfgInp = document.getElementById('rcloneCustomConfigInput');
    const remNameInp = document.getElementById('rcloneCustomRemoteNameInput');
    const remPathInp = document.getElementById('rcloneCustomRemotePathInput');
    const extraInp = document.getElementById('rcloneCustomExtraArgsInput');

    const mainCfgInp = document.getElementById('autoBackupRcloneConfigInput');
    const mainRemInp = document.getElementById('autoBackupRcloneRemoteInput');

    const currentCfg = mainCfgInp ? mainCfgInp.value.trim() : rcloneCustomSettingsState.configPath;
    let currentRemName = rcloneCustomSettingsState.remoteName || 'jincom_sjvame_mydrive';
    let currentRemPath = rcloneCustomSettingsState.remotePath !== undefined ? rcloneCustomSettingsState.remotePath : '4ball_championship_backup';

    if (mainRemInp && mainRemInp.value.trim()) {
        const rawMain = mainRemInp.value.trim();
        if (rawMain.includes(':')) {
            const idx = rawMain.indexOf(':');
            currentRemName = rawMain.slice(0, idx).trim() || currentRemName;
            currentRemPath = rawMain.slice(idx + 1).replace(/^\/+|\/+$/g, '');
        } else {
            currentRemName = rawMain;
        }
    }

    if (binInp) binInp.value = rcloneCustomSettingsState.binPath || '/usr/bin/rclone';
    if (cfgInp) cfgInp.value = currentCfg;
    if (remNameInp) remNameInp.value = currentRemName;
    if (remPathInp) remPathInp.value = currentRemPath;
    if (extraInp) extraInp.value = rcloneCustomSettingsState.extraArgs || '';

    updateRcloneCommandPreview();
    overlay.style.display = 'flex';
}

function closeRcloneCustomSettingsModal() {
    const overlay = document.getElementById('rcloneCustomSettingsModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function updateRcloneCommandPreview() {
    const previewEl = document.getElementById('rcloneCustomCmdPreview');
    if (!previewEl) return;

    const binVal = (document.getElementById('rcloneCustomBinInput')?.value || '').trim() || '/usr/bin/rclone';
    const cfgVal = (document.getElementById('rcloneCustomConfigInput')?.value || '').trim();
    const remName = (document.getElementById('rcloneCustomRemoteNameInput')?.value || '').trim().replace(/:+$/, '') || 'jincom_sjvame_mydrive';
    const remPath = (document.getElementById('rcloneCustomRemotePathInput')?.value || '').trim().replace(/^\/+|\/+$/g, '');
    const extraVal = (document.getElementById('rcloneCustomExtraArgsInput')?.value || '').trim();

    const fullTarget = remPath ? `${remName}:${remPath}` : `${remName}:`;
    const parts = [binVal];
    if (cfgVal) {
        parts.push('--config', cfgVal);
    }
    parts.push('copy', '<백업파일.zip>', fullTarget);
    if (extraVal) {
        parts.push(extraVal);
    }

    previewEl.innerText = parts.join(' ');
}

function appendRcloneExtraArg(argStr) {
    const extraInp = document.getElementById('rcloneCustomExtraArgsInput');
    if (!extraInp || !argStr) return;

    const cur = extraInp.value.trim();
    if (!cur) {
        extraInp.value = argStr;
    } else if (!cur.includes(argStr)) {
        extraInp.value = `${cur} ${argStr}`;
    }
    updateRcloneCommandPreview();
}

function loadRcloneRemotesIntoModal() {
    const wrapEl = document.getElementById('rcloneModalDetectedRemotes');
    const binVal = (document.getElementById('rcloneCustomBinInput')?.value || '').trim() || '/usr/bin/rclone';
    const cfgVal = (document.getElementById('rcloneCustomConfigInput')?.value || '').trim();

    if (wrapEl) {
        wrapEl.innerHTML = '<span style="font-size:0.76em; color:#94a3b8;">리모트 목록 조회 중...</span>';
    }

    const qs = new URLSearchParams({
        bin_path: binVal,
        config_path: cfgVal,
        t: String(Date.now())
    });

    fetch(`/api/backups/browse_rclone?${qs.toString()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (!wrapEl) return;
            if (data.status !== 'ok') {
                wrapEl.innerHTML = `<span style="font-size:0.76em; color:#ff8a80;">⚠️ ${_escapeBackupHtmlText(data.message || '조회 실패')}</span>`;
                return;
            }
            const remotes = data.remotes || [];
            if (remotes.length === 0) {
                wrapEl.innerHTML = '<span style="font-size:0.76em; color:#94a3b8;">등록된 리모트가 없습니다.</span>';
                return;
            }
            wrapEl.innerHTML = remotes.map(r => {
                const cleanName = r.replace(/:+$/, '');
                const safeName = cleanName.replace(/'/g, "\\'");
                return `
                    <button type="button" onclick="document.getElementById('rcloneCustomRemoteNameInput').value='${safeName}'; updateRcloneCommandPreview();"
                            style="background:#1e293b; color:#ffeb3b; border:1px solid #475569; padding:2px 7px; border-radius:4px; font-size:0.76em; font-weight:bold; cursor:pointer;">
                        ${_escapeBackupHtmlText(cleanName)}
                    </button>
                `;
            }).join('');
        })
        .catch(err => {
            if (wrapEl) {
                wrapEl.innerHTML = `<span style="font-size:0.76em; color:#ff8a80;">통신 오류: ${_escapeBackupHtmlText(err.message)}</span>`;
            }
        });
}

function testRcloneCustomSettings() {
    const btn = document.getElementById('btnTestRcloneCustom');
    const origText = btn ? btn.innerText : '🔌 연결 및 설정 테스트';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 연결 확인 중...';
    }

    const binVal = (document.getElementById('rcloneCustomBinInput')?.value || '').trim() || '/usr/bin/rclone';
    const cfgVal = (document.getElementById('rcloneCustomConfigInput')?.value || '').trim();
    const remName = (document.getElementById('rcloneCustomRemoteNameInput')?.value || '').trim().replace(/:+$/, '');
    const remPath = (document.getElementById('rcloneCustomRemotePathInput')?.value || '').trim().replace(/^\/+|\/+$/g, '');
    const extraVal = (document.getElementById('rcloneCustomExtraArgsInput')?.value || '').trim();

    fetch('/api/backups/rclone/test', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            rclone_bin_path: binVal,
            rclone_config_path: cfgVal,
            rclone_remote_name: remName,
            rclone_remote_path: remPath,
            rclone_extra_args: extraVal
        })
    })
    .then(res => res.json())
    .then(data => {
        if (Array.isArray(data.remotes) && data.remotes.length > 0) {
            const wrapEl = document.getElementById('rcloneModalDetectedRemotes');
            if (wrapEl) {
                wrapEl.innerHTML = data.remotes.map(r => {
                    const cleanName = r.replace(/:+$/, '');
                    const safeName = cleanName.replace(/'/g, "\\'");
                    return `
                        <button type="button" onclick="document.getElementById('rcloneCustomRemoteNameInput').value='${safeName}'; updateRcloneCommandPreview();"
                                style="background:#1e293b; color:#ffeb3b; border:1px solid #475569; padding:2px 7px; border-radius:4px; font-size:0.76em; font-weight:bold; cursor:pointer;">
                            ${_escapeBackupHtmlText(cleanName)}
                        </button>
                    `;
                }).join('');
            }
        }
        alert(data.message || (data.status === 'ok' ? 'rclone 연결 테스트 성공!' : 'rclone 연결 테스트 실패'));
    })
    .catch(err => {
        alert('rclone 연결 테스트 요청 중 오류가 발생했습니다: ' + err);
    })
    .finally(() => {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
        }
    });
}

function saveRcloneCustomSettings() {
    const binVal = (document.getElementById('rcloneCustomBinInput')?.value || '').trim() || '/usr/bin/rclone';
    const cfgVal = (document.getElementById('rcloneCustomConfigInput')?.value || '').trim();
    const remName = (document.getElementById('rcloneCustomRemoteNameInput')?.value || '').trim().replace(/:+$/, '');
    const remPath = (document.getElementById('rcloneCustomRemotePathInput')?.value || '').trim().replace(/^\/+|\/+$/g, '');
    const extraVal = (document.getElementById('rcloneCustomExtraArgsInput')?.value || '').trim();

    if (!remName) {
        alert('remote_name (리모트 이름)을 입력해주세요.');
        document.getElementById('rcloneCustomRemoteNameInput')?.focus();
        return;
    }

    const combinedRemote = remPath ? `${remName}:${remPath}` : `${remName}:`;

    const mainCfgInp = document.getElementById('autoBackupRcloneConfigInput');
    const mainRemInp = document.getElementById('autoBackupRcloneRemoteInput');
    if (mainCfgInp) mainCfgInp.value = cfgVal;
    if (mainRemInp) mainRemInp.value = combinedRemote;

    fetch('/api/backups/auto/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            auto_backup_rclone_bin: binVal,
            auto_backup_rclone_config: cfgVal,
            auto_backup_rclone_remote: combinedRemote,
            auto_backup_rclone_remote_name: remName,
            auto_backup_rclone_remote_path: remPath,
            auto_backup_rclone_extra_args: extraVal
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            rcloneCustomSettingsState = {
                binPath: data.rclone_bin_path || binVal,
                configPath: data.rclone_config_path !== undefined ? data.rclone_config_path : cfgVal,
                remoteName: data.rclone_remote_name || remName,
                remotePath: data.rclone_remote_path !== undefined ? data.rclone_remote_path : remPath,
                extraArgs: data.rclone_extra_args !== undefined ? data.rclone_extra_args : extraVal
            };
            updateAutoBackupRcloneDetailSummary();
            closeRcloneCustomSettingsModal();
            alert(
                `✅ rclone 상세 설정이 저장되었습니다!\n` +
                `• 실행 파일: ${rcloneCustomSettingsState.binPath}\n` +
                `• 설정 파일: ${rcloneCustomSettingsState.configPath || '(기본 경로)'}\n` +
                `• 대상 경로: ${combinedRemote}\n` +
                `• 추가 옵션: ${rcloneCustomSettingsState.extraArgs || '없음'}`
            );
            loadAutoBackupList();
        } else {
            alert('rclone 설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('rclone 설정 저장 중 오류가 발생했습니다: ' + err);
    });
}

// =========================================================================
// 3. 로컬/마운트 폴더 · rclone.conf/실행파일 · rclone 원격 폴더 탐색기 모달 제어
// =========================================================================

let backupBrowserState = {
    mode: 'local', // 'local' | 'config' | 'config_modal' | 'bin' | 'rclone' | 'rclone_modal'
    currentPath: '/volume1/Plex/rclone',
    parentPath: null,
    remote: 'jincom_sjvame_mydrive:',
    subpath: '',
    fullRemotePath: 'jincom_sjvame_mydrive:',
    binPath: '/usr/bin/rclone',
    configPath: '/volume1/docker/ff/db/rclone.conf'
};

function _escapeBrowserStr(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}