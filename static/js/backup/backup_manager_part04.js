// static/js/backup/backup_manager_part04.js — backup_manager.js 분할본 (4/4, 원본 L1121-L1388)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function syncAppReleaseVersionBadges (원본 L1121-L1127)
//   - function loadAppVersionHistory (원본 L1129-L1219)
//   - function checkAppVersionNow (원본 L1221-L1260)
//   - function editAppVersionMemo (원본 L1262-L1293)
//   - function restoreAppVersionSourceOnly (원본 L1295-L1324)
//   - call document.addEventListener (원본 L1326-L1353)
//   - window.updateAutoBackupRcloneDetailSummary = ... (원본 L1356-L1356)
//   - window.onAutoBackupScheduleModeChange = ... (원본 L1357-L1357)
//   - window.onAutoBackupFilenamePrefixChange = ... (백업 파일명 접두사 미리보기)
//   - window.setAutoBackupCronPreset = ... (원본 L1358-L1358)
//   - window.downloadAutoBackupItem = ... (원본 L1359-L1359)
//   - window.loadAutoBackupList = ... (원본 L1360-L1360)
//   - window.saveAutoBackupConfig = ... (원본 L1361-L1361)
//   - window.runAutoBackupNow = ... (원본 L1362-L1362)
//   - window.uploadBackupToRcloneNow = ... (원본 L1363-L1363)
//   - window.restoreAutoBackupItem = ... (원본 L1364-L1364)
//   - window.deleteAutoBackupItem = ... (원본 L1365-L1365)
//   - window.openRcloneCustomSettingsModal = ... (원본 L1366-L1366)
//   - window.closeRcloneCustomSettingsModal = ... (원본 L1367-L1367)
//   - window.updateRcloneCommandPreview = ... (원본 L1368-L1368)
//   - window.appendRcloneExtraArg = ... (원본 L1369-L1369)
//   - window.loadRcloneRemotesIntoModal = ... (원본 L1370-L1370)
//   - window.testRcloneCustomSettings = ... (원본 L1371-L1371)
//   - window.saveRcloneCustomSettings = ... (원본 L1372-L1372)
//   - window.openBackupFolderBrowser = ... (원본 L1373-L1373)
//   - window.closeBackupFolderBrowser = ... (원본 L1374-L1374)
//   - window.backupBrowserRefresh = ... (원본 L1375-L1375)
//   - window.backupBrowserGoUp = ... (원본 L1376-L1376)
//   - window.backupBrowserSwitchRemote = ... (원본 L1377-L1377)
//   - window.backupBrowserNavigateLocal = ... (원본 L1378-L1378)
//   - window.backupBrowserSelectLocalFile = ... (원본 L1379-L1379)
//   - window.backupBrowserSelectConfigFile = ... (원본 L1380-L1380)
//   - window.backupBrowserNavigateRclone = ... (원본 L1381-L1381)
//   - window.backupBrowserCreateFolder = ... (원본 L1382-L1382)
//   - window.backupBrowserSelectCurrent = ... (원본 L1383-L1383)
//   - window.syncAppReleaseVersionBadges = ... (원본 L1384-L1384)
//   - window.loadAppVersionHistory = ... (원본 L1385-L1385)
//   - window.checkAppVersionNow = ... (원본 L1386-L1386)
//   - window.editAppVersionMemo = ... (원본 L1387-L1387)
//   - window.restoreAppVersionSourceOnly = ... (원본 L1388-L1388)


// =========================================================================
// 4. 자동 버전 관리 (변경 감지 · 이력 조회 · 메모 수정 · 코드 전용 안전 복구)
// =========================================================================

function syncAppReleaseVersionBadges(versionStr) {
    const cleanVer = String(versionStr || '').trim();
    if (!cleanVer) return;
    document.querySelectorAll('.app-release-version-badge').forEach(el => {
        el.innerText = cleanVer;
    });
}

// 버전 이력 페이지 상태 (메모·버전번호 수정 후에도 보던 페이지를 유지합니다)
let appVersionHistoryPage = 1;
const APP_VERSION_HISTORY_PER_PAGE = 30;

function renderAppVersionPagination(page, totalPages, total) {
    const bar = document.getElementById('autoVersionPagination');
    if (!bar) return;
    if (!total || totalPages <= 1) {
        bar.innerHTML = total
            ? `<span style="color:#94a3b8; font-size:0.82em;">총 ${total}건</span>`
            : '';
        return;
    }
    const btn = (label, target, disabled, active) =>
        `<button type="button" ${disabled ? 'disabled' : ''} onclick="loadAppVersionHistory(${target})" style="background:${active ? '#a855f7' : '#1e293b'}; color:${active ? '#fff' : '#e9d5ff'}; border:1px solid #7c3aed; padding:3px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; cursor:${disabled ? 'default' : 'pointer'}; opacity:${disabled ? '0.45' : '1'};">${label}</button>`;
    // 현재 페이지 주변 번호만 보여줍니다 (처음·마지막은 별도 버튼).
    const start = Math.max(1, Math.min(page - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    let nums = '';
    for (let n = start; n <= end; n++) nums += btn(String(n), n, false, n === page);
    bar.innerHTML =
        `<span style="color:#94a3b8; font-size:0.82em; margin-right:4px;">총 ${total}건 · ${page}/${totalPages} 페이지</span>` +
        btn('⏮ 처음', 1, page <= 1, false) +
        btn('◀ 이전', page - 1, page <= 1, false) +
        nums +
        btn('다음 ▶', page + 1, page >= totalPages, false) +
        btn('마지막 ⏭', totalPages, page >= totalPages, false);
}

function loadAppVersionHistory(page) {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    const container = document.getElementById('autoVersionHistoryContainer');
    const cacheEl = document.getElementById('autoVersionCacheTokenText');
    if (!container) return;
    // 페이지 인자가 없으면 현재 페이지를 그대로 다시 불러옵니다 (메모 수정 후 유지).
    const targetPage = Number.isFinite(Number(page)) && Number(page) >= 1
        ? Math.floor(Number(page))
        : appVersionHistoryPage;

    fetch(`/api/system/versions?page=${targetPage}&per_page=${APP_VERSION_HISTORY_PER_PAGE}&t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (data.status !== 'ok') return;

            if (data.current_version) {
                syncAppReleaseVersionBadges(data.current_version);
            }
            if (cacheEl && data.cache_token) {
                cacheEl.innerHTML = `정적 캐시 토큰: <strong style="color:#38bdf8;">${_escapeBackupHtmlText(data.cache_token)}</strong>`;
            }

            const versions = Array.isArray(data.versions) ? data.versions : [];
            cachedAppVersions = versions;
            appVersionHistoryPage = Number(data.page) || targetPage;
            renderAppVersionPagination(
                appVersionHistoryPage,
                Number(data.total_pages) || 1,
                Number(data.total) || versions.length
            );

            if (versions.length === 0) {
                container.innerHTML = '<p style="color:#888; font-size:0.86em; margin:8px 0; text-align:center;">기록된 버전 이력이 없습니다. [🔍 지금 변경 감지]를 눌러 기준 버전을 생성하세요.</p>';
                return;
            }

            container.innerHTML = versions.map((v, idx) => {
                const isLatest = (appVersionHistoryPage === 1 && idx === 0);
                const latestPill = isLatest
                    ? '<span style="background:#00e676; color:#000; font-size:0.72em; font-weight:bold; padding:1px 6px; border-radius:4px;">현재 버전</span>'
                    : '';

                const changedChips = [];
                (v.modified || []).forEach(p => {
                    changedChips.push(`<span style="background:rgba(56,189,248,0.14); color:#7dd3fc; border:1px solid #0284c7; padding:1px 6px; border-radius:4px; font-size:0.76em;">M ${_escapeBackupHtmlText(p)}</span>`);
                });
                (v.added || []).forEach(p => {
                    changedChips.push(`<span style="background:rgba(0,230,118,0.14); color:#6ee7b7; border:1px solid #059669; padding:1px 6px; border-radius:4px; font-size:0.76em;">+ ${_escapeBackupHtmlText(p)}</span>`);
                });
                (v.deleted || []).forEach(p => {
                    changedChips.push(`<span style="background:rgba(248,113,113,0.14); color:#fca5a5; border:1px solid #dc2626; padding:1px 6px; border-radius:4px; font-size:0.76em;">- ${_escapeBackupHtmlText(p)}</span>`);
                });

                const filesHtml = changedChips.length > 0
                    ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">${changedChips.join('')}</div>`
                    : '';

                const safeFile = _escapeBrowserStr(v.backup_filename || '');
                const safeVer = _escapeBrowserStr(v.version || '');
                const backupActionsHtml = (v.backup_filename && v.backup_exists)
                    ? `
                        <button type="button" onclick="restoreAppVersionSourceOnly('${safeFile}', '${safeVer}')" style="background:#059669; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; cursor:pointer;" title="회원·경기 DB는 건드리지 않고 이 버전의 소스코드만 복구합니다">
                            ♻️ 코드만 복구 (DB 유지)
                        </button>
                        <button type="button" onclick="restoreAutoBackupItem('${safeFile}')" style="background:#7c3aed; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; cursor:pointer;" title="소스코드와 DB를 모두 이 시점으로 되돌립니다">
                            📦 전체 복원 (코드+DB)
                        </button>
                        <button type="button" onclick="downloadAutoBackupItem('${safeFile}')" style="background:#1e293b; color:#38bdf8; border:1px solid #38bdf8; padding:3px 8px; border-radius:4px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                            ⬇️ ZIP (${v.backup_size_kb} KB)
                        </button>
                    `
                    : '<span style="color:#64748b; font-size:0.78em;">백업 ZIP 없음</span>';

                return `
                    <div style="padding:9px 10px; border-bottom:1px solid #21262d; ${isLatest ? 'background:rgba(168,85,247,0.08); border-left:3px solid #a855f7; border-radius:4px;' : ''}">
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                            <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                                <strong style="color:#e9d5ff; font-size:0.98em;">${_escapeBackupHtmlText(v.version)}</strong>
                                ${latestPill}
                                <span style="color:#94a3b8; font-size:0.8em;">${_escapeBackupHtmlText(v.created_at)}</span>
                                <span style="color:#64748b; font-size:0.76em; font-family:monospace;">#${_escapeBackupHtmlText(v.short_hash)}</span>
                            </div>
                            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                                <button type="button" onclick="editAppVersionMemo(${v.id})" style="background:#1e293b; color:#cbd5e1; border:1px solid #475569; padding:3px 8px; border-radius:4px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                                    ✏️ 메모
                                </button>
                                <button type="button" onclick="editAppVersionNumber(${v.id})" style="background:#1e293b; color:#cbd5e1; border:1px solid #475569; padding:3px 8px; border-radius:4px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                                    🔢 버전 수정
                                </button>
                                ${backupActionsHtml}
                            </div>
                        </div>
                        <div style="color:#e2e8f0; font-size:0.86em; margin-top:5px;">
                            ${_escapeBackupHtmlText(v.summary)}
                        </div>
                        ${filesHtml}
                    </div>
                `;
            }).join('');
        })
        .catch(err => {
            console.warn('버전 이력 조회 실패:', err);
        });
}

function checkAppVersionNow() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    const btn = document.getElementById('btnCheckAppVersionNow');
    const origText = btn ? btn.innerText : '🔍 지금 변경 감지 & 버전 기록';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 소스 변경 스캔 중...';
        btn.style.opacity = '0.75';
    }

    fetch('/api/system/versions/check', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'}
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            if (data.current_version) {
                syncAppReleaseVersionBadges(data.current_version);
            }
            alert(data.message || '버전 변경 감지가 완료되었습니다.');
            loadAppVersionHistory(1);
            if (data.created) {
                loadAutoBackupList();
            }
        } else {
            alert('버전 감지 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('버전 감지 요청 중 오류가 발생했습니다: ' + err);
    })
    .finally(() => {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
            btn.style.opacity = '1';
        }
    });
}

function editAppVersionMemo(versionId) {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    const target = (cachedAppVersions || []).find(v => Number(v.id) === Number(versionId));
    const currentMemo = target ? (target.summary || '') : '';
    const nextMemo = prompt(
        `[${target ? target.version : ''}] 버전의 변경 메모를 입력하세요:`,
        currentMemo
    );
    if (nextMemo === null) return;
    const trimmed = nextMemo.trim();
    if (!trimmed) {
        alert('메모 내용을 입력해주세요.');
        return;
    }

    fetch(`/api/system/versions/${encodeURIComponent(versionId)}/memo`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ summary: trimmed })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            loadAppVersionHistory();
        } else {
            alert('메모 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('메모 저장 중 오류가 발생했습니다: ' + err);
    });
}

function editAppVersionNumber(versionId) {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    const target = (cachedAppVersions || []).find(v => Number(v.id) === Number(versionId));
    const currentVer = target ? (target.version || '') : '';
    const nextVer = prompt(
        `[${currentVer}] 버전 번호를 입력하세요 (예: v1.1.2):`,
        currentVer
    );
    if (nextVer === null) return;
    const trimmed = nextVer.trim();
    if (!/^v?\d+\.\d+\.\d+$/.test(trimmed)) {
        alert('버전은 v1.2.3 형태(예: v1.1.2)로 입력해주세요.');
        return;
    }

    fetch(`/api/system/versions/${encodeURIComponent(versionId)}/number`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ version: trimmed })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            loadAppVersionHistory();
        } else {
            alert('버전 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('버전 저장 중 오류가 발생했습니다: ' + err);
    });
}

function restoreAppVersionSourceOnly(filename, versionLabel) {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    if (!filename) return;
    if (!confirm(
        `♻️ [${versionLabel || filename}] 버전의 소스코드만 복구하시겠습니까?\n\n` +
        `• 회원·전적·출석·회비 DB(billiards.db)는 그대로 유지됩니다.\n` +
        `• 복구 직전의 현재 코드와 DB는 안전 백업(.zip)으로 자동 보관됩니다.\n` +
        `• Python(.py) 파일 변경분은 서버 재시작 후 반영됩니다.`
    )) {
        return;
    }

    fetch('/api/system/versions/restore_source', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ filename: filename })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '소스코드 복구가 완료되었습니다.');
            loadAutoBackupList();
        } else {
            alert('소스코드 복구 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('소스코드 복구 요청 중 오류가 발생했습니다: ' + err);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const browserOverlay = document.getElementById('backupFolderBrowserModalOverlay');
    if (browserOverlay) {
        browserOverlay.addEventListener('click', (e) => {
            if (e.target.id === 'backupFolderBrowserModalOverlay') {
                closeBackupFolderBrowser();
            }
        });
    }

    const rcloneModalOverlay = document.getElementById('rcloneCustomSettingsModalOverlay');
    if (rcloneModalOverlay) {
        rcloneModalOverlay.addEventListener('click', (e) => {
            if (e.target.id === 'rcloneCustomSettingsModalOverlay') {
                closeRcloneCustomSettingsModal();
            }
        });
    }

    const verCardHeader = document.querySelector('#tab-settings .card[data-settings-card="auto_version_control"] .settings-card-header');
    if (verCardHeader) {
        verCardHeader.addEventListener('click', () => {
            if (typeof currentUserRole !== 'undefined' && currentUserRole === 'admin') {
                loadAppVersionHistory();
            }
        });
    }
});

// 전역 바인딩
window.updateAutoBackupRcloneDetailSummary = updateAutoBackupRcloneDetailSummary;
window.onAutoBackupScheduleModeChange = onAutoBackupScheduleModeChange;
window.onAutoBackupFilenamePrefixChange = onAutoBackupFilenamePrefixChange;
window.setAutoBackupCronPreset = setAutoBackupCronPreset;
window.downloadAutoBackupItem = downloadAutoBackupItem;
window.loadAutoBackupList = loadAutoBackupList;
window.saveAutoBackupConfig = saveAutoBackupConfig;
window.runAutoBackupNow = runAutoBackupNow;
window.uploadBackupToRcloneNow = uploadBackupToRcloneNow;
window.restoreAutoBackupItem = restoreAutoBackupItem;
window.deleteAutoBackupItem = deleteAutoBackupItem;
window.openRcloneCustomSettingsModal = openRcloneCustomSettingsModal;
window.closeRcloneCustomSettingsModal = closeRcloneCustomSettingsModal;
window.updateRcloneCommandPreview = updateRcloneCommandPreview;
window.appendRcloneExtraArg = appendRcloneExtraArg;
window.loadRcloneRemotesIntoModal = loadRcloneRemotesIntoModal;
window.testRcloneCustomSettings = testRcloneCustomSettings;
window.saveRcloneCustomSettings = saveRcloneCustomSettings;
window.openBackupFolderBrowser = openBackupFolderBrowser;
window.closeBackupFolderBrowser = closeBackupFolderBrowser;
window.backupBrowserRefresh = backupBrowserRefresh;
window.backupBrowserGoUp = backupBrowserGoUp;
window.backupBrowserSwitchRemote = backupBrowserSwitchRemote;
window.backupBrowserNavigateLocal = backupBrowserNavigateLocal;
window.backupBrowserSelectLocalFile = backupBrowserSelectLocalFile;
window.backupBrowserSelectConfigFile = backupBrowserSelectConfigFile;
window.backupBrowserNavigateRclone = backupBrowserNavigateRclone;
window.backupBrowserCreateFolder = backupBrowserCreateFolder;
window.backupBrowserSelectCurrent = backupBrowserSelectCurrent;
window.syncAppReleaseVersionBadges = syncAppReleaseVersionBadges;
window.loadAppVersionHistory = loadAppVersionHistory;
window.checkAppVersionNow = checkAppVersionNow;
window.editAppVersionMemo = editAppVersionMemo;
window.restoreAppVersionSourceOnly = restoreAppVersionSourceOnly;