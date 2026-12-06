// static/js/backup/backup_manager_part03.js — backup_manager.js 분할본 (3/4, 원본 L738-L1115)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function openBackupFolderBrowser (원본 L738-L826)
//   - function closeBackupFolderBrowser (원본 L828-L831)
//   - function backupBrowserRefresh (원본 L833-L839)
//   - function backupBrowserGoUp (원본 L841-L853)
//   - function backupBrowserSwitchRemote (원본 L855-L860)
//   - function backupBrowserNavigateLocal (원본 L862-L943)
//   - function backupBrowserSelectLocalFile (원본 L945-L960)
//   - function backupBrowserSelectConfigFile (원본 L962-L964)
//   - function backupBrowserNavigateRclone (원본 L966-L1035)
//   - function backupBrowserCreateFolder (원본 L1037-L1088)
//   - function backupBrowserSelectCurrent (원본 L1090-L1115)


function openBackupFolderBrowser(mode) {
    const overlay = document.getElementById('backupFolderBrowserModalOverlay');
    const titleEl = document.getElementById('backupBrowserTitle');
    const remoteRow = document.getElementById('backupBrowserRemoteRow');
    const shortcutsEl = document.getElementById('backupBrowserShortcuts');
    const newFolderInput = document.getElementById('backupBrowserNewFolderInput');
    const selectBtn = document.getElementById('backupBrowserSelectBtn');

    if (!overlay) return;

    const validModes = ['local', 'config', 'config_modal', 'bin', 'rclone', 'rclone_modal'];
    const validMode = validModes.includes(mode) ? mode : 'local';
    backupBrowserState.mode = validMode;

    const modalBinInp = document.getElementById('rcloneCustomBinInput');
    backupBrowserState.binPath = (modalBinInp && modalBinInp.value.trim())
        ? modalBinInp.value.trim()
        : (rcloneCustomSettingsState.binPath || '/usr/bin/rclone');

    const modalCfgInp = document.getElementById('rcloneCustomConfigInput');
    const mainCfgInp = document.getElementById('autoBackupRcloneConfigInput');
    const activeCfgInp = (validMode === 'config_modal' || validMode === 'rclone_modal') ? modalCfgInp : mainCfgInp;
    backupBrowserState.configPath = (activeCfgInp && activeCfgInp.value.trim())
        ? activeCfgInp.value.trim()
        : (rcloneCustomSettingsState.configPath || '/volume1/docker/ff/db/rclone.conf');

    if (newFolderInput) newFolderInput.value = '';
    overlay.style.display = 'flex';

    if (validMode === 'rclone' || validMode === 'rclone_modal') {
        if (titleEl) titleEl.innerText = '☁️ rclone 클라우드 대상 폴더 탐색기';
        if (remoteRow) remoteRow.style.display = 'flex';
        if (shortcutsEl) shortcutsEl.style.display = 'none';
        if (selectBtn) {
            selectBtn.style.display = 'inline-block';
            selectBtn.innerText = '✅ 이 원격 폴더 선택';
        }

        let parsedRemote = 'jincom_sjvame_mydrive:';
        let parsedSubpath = '';

        if (validMode === 'rclone_modal') {
            const mName = (document.getElementById('rcloneCustomRemoteNameInput')?.value || '').trim().replace(/:+$/, '') || 'jincom_sjvame_mydrive';
            const mPath = (document.getElementById('rcloneCustomRemotePathInput')?.value || '').trim().replace(/^\/+|\/+$/g, '');
            parsedRemote = `${mName}:`;
            parsedSubpath = mPath;
        } else {
            const remoteInp = document.getElementById('autoBackupRcloneRemoteInput');
            const rawRemote = (remoteInp && remoteInp.value.trim()) ? remoteInp.value.trim() : 'jincom_sjvame_mydrive:4ball_championship_backup';
            if (rawRemote.includes(':')) {
                const idx = rawRemote.indexOf(':');
                parsedRemote = rawRemote.slice(0, idx + 1);
                parsedSubpath = rawRemote.slice(idx + 1).replace(/^\/+|\/+$/g, '');
            } else {
                parsedRemote = `${rawRemote}:`;
            }
        }
        backupBrowserState.remote = parsedRemote;
        backupBrowserState.subpath = parsedSubpath;
        backupBrowserNavigateRclone(parsedSubpath);
    } else if (validMode === 'bin') {
        if (titleEl) titleEl.innerText = '📄 rclone 실행 파일(바이너리) 탐색기';
        if (remoteRow) remoteRow.style.display = 'none';
        if (shortcutsEl) shortcutsEl.style.display = 'flex';
        if (selectBtn) {
            selectBtn.style.display = 'none';
        }
        backupBrowserNavigateLocal(backupBrowserState.binPath);
    } else if (validMode === 'config' || validMode === 'config_modal') {
        if (titleEl) titleEl.innerText = '📄 rclone.conf 설정 파일 탐색기';
        if (remoteRow) remoteRow.style.display = 'none';
        if (shortcutsEl) shortcutsEl.style.display = 'flex';
        if (selectBtn) {
            selectBtn.style.display = 'none';
        }
        backupBrowserNavigateLocal(backupBrowserState.configPath);
    } else {
        if (titleEl) titleEl.innerText = '📂 로컬 / rclone 마운트 대상 폴더 탐색기';
        if (remoteRow) remoteRow.style.display = 'none';
        if (shortcutsEl) shortcutsEl.style.display = 'flex';
        if (selectBtn) {
            selectBtn.style.display = 'inline-block';
            selectBtn.innerText = '✅ 이 폴더 선택';
        }
        const localInp = document.getElementById('autoBackupLocalDirInput');
        const initDir = (localInp && localInp.value.trim()) ? localInp.value.trim() : '/volume1/Plex/rclone/etc/4ball_championship_backup';
        backupBrowserNavigateLocal(initDir);
    }
}

function closeBackupFolderBrowser() {
    const overlay = document.getElementById('backupFolderBrowserModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function backupBrowserRefresh() {
    if (backupBrowserState.mode === 'rclone' || backupBrowserState.mode === 'rclone_modal') {
        backupBrowserNavigateRclone(backupBrowserState.subpath);
    } else {
        backupBrowserNavigateLocal(backupBrowserState.currentPath);
    }
}

function backupBrowserGoUp() {
    if (backupBrowserState.mode === 'rclone' || backupBrowserState.mode === 'rclone_modal') {
        const sub = (backupBrowserState.subpath || '').replace(/^\/+|\/+$/g, '');
        if (!sub) return;
        const parts = sub.split('/');
        parts.pop();
        backupBrowserNavigateRclone(parts.join('/'));
    } else {
        if (backupBrowserState.parentPath) {
            backupBrowserNavigateLocal(backupBrowserState.parentPath);
        }
    }
}

function backupBrowserSwitchRemote(newRemote) {
    if (!newRemote) return;
    backupBrowserState.remote = newRemote.endsWith(':') ? newRemote : `${newRemote}:`;
    backupBrowserState.subpath = '';
    backupBrowserNavigateRclone('');
}

function backupBrowserNavigateLocal(targetPath) {
    const listEl = document.getElementById('backupBrowserList');
    const pathEl = document.getElementById('backupBrowserCurrentPath');
    const shortcutsEl = document.getElementById('backupBrowserShortcuts');
    const isFileMode = ['config', 'config_modal', 'bin'].includes(backupBrowserState.mode);
    const browseMode = isFileMode ? 'file' : 'dir';

    if (listEl) {
        listEl.innerHTML = '<p style="color:#888; text-align:center; padding:24px;">폴더 목록을 불러오는 중...</p>';
    }

    fetch(`/api/backups/browse_local?path=${encodeURIComponent(targetPath || '')}&mode=${browseMode}&t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (data.status !== 'ok') {
                if (listEl) listEl.innerHTML = `<p style="color:#ff8a80; text-align:center; padding:20px;">${data.message || '경로 조회 실패'}</p>`;
                return;
            }

            backupBrowserState.currentPath = data.current_path || '/';
            backupBrowserState.parentPath = data.parent_path || null;

            if (pathEl) pathEl.innerText = backupBrowserState.currentPath;

            if (shortcutsEl) {
                const scList = data.shortcuts || [];
                shortcutsEl.innerHTML = scList.map(sc => `
                    <button type="button" onclick="backupBrowserNavigateLocal('${_escapeBrowserStr(sc.path)}')"
                            style="background:#1e293b; color:#93c5fd; border:1px solid #334155; border-radius:4px; padding:3px 8px; font-size:0.78em; font-weight:bold; cursor:pointer;">
                        📌 ${sc.label}
                    </button>
                `).join('');
            }

            if (!listEl) return;
            if (data.error) {
                listEl.innerHTML = `<p style="color:#ff8a80; text-align:center; padding:20px;">⚠️ 접근 오류: ${data.error}</p>`;
                return;
            }

            const dirs = data.dirs || [];
            const files = data.files || [];
            let html = '';

            dirs.forEach(d => {
                const nextPath = backupBrowserState.currentPath === '/' ? `/${d}` : `${backupBrowserState.currentPath}/${d}`;
                html += `
                    <div onclick="backupBrowserNavigateLocal('${_escapeBrowserStr(nextPath)}')"
                         style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; border-bottom:1px solid #1e242c; cursor:pointer; border-radius:4px;"
                         onmouseover="this.style.background='#1c232d'" onmouseout="this.style.background='transparent'">
                        <span style="color:#38bdf8; font-weight:bold; font-size:0.9em;">📁 ${d}</span>
                        <span style="color:#64748b; font-size:0.78em;">열기 ➔</span>
                    </div>
                `;
            });

            if (browseMode === 'file') {
                files.forEach(f => {
                    const filePath = backupBrowserState.currentPath === '/' ? `/${f}` : `${backupBrowserState.currentPath}/${f}`;
                    const isHighlighted = (backupBrowserState.mode === 'bin')
                        ? (f.toLowerCase() === 'rclone' || f.toLowerCase().startsWith('rclone'))
                        : f.toLowerCase().endsWith('.conf');
                    html += `
                        <div onclick="backupBrowserSelectLocalFile('${_escapeBrowserStr(filePath)}')"
                             style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; border-bottom:1px solid #1e242c; cursor:pointer; border-radius:4px; ${isHighlighted ? 'background:rgba(139,92,246,0.14);' : ''}"
                             onmouseover="this.style.background='#241c35'" onmouseout="this.style.background='${isHighlighted ? 'rgba(139,92,246,0.14)' : 'transparent'}'">
                            <span style="color:${isHighlighted ? '#c4b5fd' : '#cbd5e1'}; font-weight:${isHighlighted ? 'bold' : 'normal'}; font-size:0.9em;">📄 ${f}</span>
                            <span style="background:#7c3aed; color:#fff; font-size:0.75em; font-weight:bold; padding:2px 7px; border-radius:4px;">선택</span>
                        </div>
                    `;
                });
            }

            if (!html) {
                html = '<p style="color:#64748b; text-align:center; padding:24px; font-size:0.86em;">하위 폴더가 없습니다. 아래에서 새 폴더를 만들거나 현재 폴더를 선택하세요.</p>';
            }
            listEl.innerHTML = html;
        })
        .catch(err => {
            if (listEl) listEl.innerHTML = `<p style="color:#ff8a80; text-align:center; padding:20px;">통신 오류: ${err}</p>`;
        });
}

function backupBrowserSelectLocalFile(filePath) {
    if (!filePath) return;

    if (backupBrowserState.mode === 'bin') {
        const binInp = document.getElementById('rcloneCustomBinInput');
        if (binInp) binInp.value = filePath;
        updateRcloneCommandPreview();
    } else {
        const cfgInput = document.getElementById('autoBackupRcloneConfigInput');
        const modalCfgInput = document.getElementById('rcloneCustomConfigInput');
        if (cfgInput) cfgInput.value = filePath;
        if (modalCfgInput) modalCfgInput.value = filePath;
        updateRcloneCommandPreview();
    }
    closeBackupFolderBrowser();
}

function backupBrowserSelectConfigFile(filePath) {
    backupBrowserSelectLocalFile(filePath);
}

function backupBrowserNavigateRclone(subpath) {
    const listEl = document.getElementById('backupBrowserList');
    const pathEl = document.getElementById('backupBrowserCurrentPath');
    const remoteSel = document.getElementById('backupBrowserRemoteSelect');

    const cleanSub = (subpath || '').replace(/^\/+|\/+$/g, '');
    backupBrowserState.subpath = cleanSub;

    if (listEl) {
        listEl.innerHTML = '<p style="color:#888; text-align:center; padding:24px;">☁️ rclone 원격 폴더 목록을 조회하는 중...</p>';
    }

    const qs = new URLSearchParams({
        bin_path: backupBrowserState.binPath,
        config_path: backupBrowserState.configPath,
        remote: backupBrowserState.remote,
        subpath: cleanSub,
        t: String(Date.now())
    });

    fetch(`/api/backups/browse_rclone?${qs.toString()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (data.status !== 'ok') {
                if (listEl) listEl.innerHTML = `<p style="color:#ff8a80; text-align:center; padding:20px;">⚠️ ${data.message || 'rclone 원격 조회 실패'}</p>`;
                return;
            }

            backupBrowserState.remote = data.current_remote || backupBrowserState.remote;
            backupBrowserState.subpath = data.subpath || '';
            backupBrowserState.fullRemotePath = data.full_remote_path || backupBrowserState.remote;

            if (remoteSel && Array.isArray(data.remotes)) {
                remoteSel.innerHTML = data.remotes.map(r =>
                    `<option value="${r}" ${r === backupBrowserState.remote ? 'selected' : ''}>${r}</option>`
                ).join('');
            }

            if (pathEl) {
                pathEl.innerText = backupBrowserState.fullRemotePath;
            }

            if (!listEl) return;
            if (data.error) {
                listEl.innerHTML = `<p style="color:#ff8a80; text-align:center; padding:20px;">⚠️ rclone 오류: ${data.error}</p>`;
                return;
            }

            const dirs = data.dirs || [];
            if (dirs.length === 0) {
                listEl.innerHTML = '<p style="color:#64748b; text-align:center; padding:24px; font-size:0.86em;">하위 폴더가 없습니다. 아래에서 새 폴더를 생성하거나 현재 원격 경로를 선택하세요.</p>';
                return;
            }

            listEl.innerHTML = dirs.map(d => {
                const nextSub = backupBrowserState.subpath ? `${backupBrowserState.subpath}/${d}` : d;
                return `
                    <div onclick="backupBrowserNavigateRclone('${_escapeBrowserStr(nextSub)}')"
                         style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; border-bottom:1px solid #1e242c; cursor:pointer; border-radius:4px;"
                         onmouseover="this.style.background='#132620'" onmouseout="this.style.background='transparent'">
                        <span style="color:#6ee7b7; font-weight:bold; font-size:0.9em;">☁️📁 ${d}</span>
                        <span style="color:#64748b; font-size:0.78em;">열기 ➔</span>
                    </div>
                `;
            }).join('');
        })
        .catch(err => {
            if (listEl) listEl.innerHTML = `<p style="color:#ff8a80; text-align:center; padding:20px;">통신 오류: ${err}</p>`;
        });
}

function backupBrowserCreateFolder() {
    const inp = document.getElementById('backupBrowserNewFolderInput');
    const folderName = inp ? inp.value.trim() : '';
    if (!folderName) {
        alert('생성할 새 폴더 이름을 입력해주세요.');
        if (inp) inp.focus();
        return;
    }

    if (backupBrowserState.mode === 'rclone' || backupBrowserState.mode === 'rclone_modal') {
        fetch('/api/backups/mkdir_rclone', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                bin_path: backupBrowserState.binPath,
                config_path: backupBrowserState.configPath,
                remote: backupBrowserState.remote,
                subpath: backupBrowserState.subpath,
                folder_name: folderName
            })
        })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                if (inp) inp.value = '';
                backupBrowserNavigateRclone(data.new_subpath || backupBrowserState.subpath);
            } else {
                alert(data.message || '원격 폴더 생성 실패');
            }
        })
        .catch(err => alert('원격 폴더 생성 오류: ' + err));
    } else {
        fetch('/api/backups/mkdir_local', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                parent_path: backupBrowserState.currentPath,
                folder_name: folderName
            })
        })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                if (inp) inp.value = '';
                backupBrowserNavigateLocal(data.created_path || backupBrowserState.currentPath);
            } else {
                alert(data.message || '폴더 생성 실패');
            }
        })
        .catch(err => alert('폴더 생성 오류: ' + err));
    }
}

function backupBrowserSelectCurrent() {
    if (backupBrowserState.mode === 'rclone_modal') {
        const cleanRemName = (backupBrowserState.remote || '').replace(/:+$/, '');
        const cleanSub = (backupBrowserState.subpath || '').replace(/^\/+|\/+$/g, '');
        const mNameInp = document.getElementById('rcloneCustomRemoteNameInput');
        const mPathInp = document.getElementById('rcloneCustomRemotePathInput');
        if (mNameInp && cleanRemName) mNameInp.value = cleanRemName;
        if (mPathInp) mPathInp.value = cleanSub;
        updateRcloneCommandPreview();
    } else if (backupBrowserState.mode === 'rclone') {
        const remoteInp = document.getElementById('autoBackupRcloneRemoteInput');
        const chosen = backupBrowserState.fullRemotePath || backupBrowserState.remote;
        if (remoteInp) {
            remoteInp.value = chosen;
        }
        rcloneCustomSettingsState.remoteName = (backupBrowserState.remote || '').replace(/:+$/, '') || rcloneCustomSettingsState.remoteName;
        rcloneCustomSettingsState.remotePath = (backupBrowserState.subpath || '').replace(/^\/+|\/+$/g, '');
        updateAutoBackupRcloneDetailSummary();
    } else if (backupBrowserState.mode === 'local') {
        const localInp = document.getElementById('autoBackupLocalDirInput');
        if (localInp) {
            localInp.value = backupBrowserState.currentPath;
        }
    }
    closeBackupFolderBrowser();
}