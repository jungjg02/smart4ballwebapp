// static/js/backup_manager.js
// 로컬/마운트 디스크 & rclone (--config) 자동 백업 스케줄러(매일/간격/매주/Cron), 커스텀 rclone 설정 모달, 로컬·클라우드 폴더 탐색기, 자동 버전 관리(변경 이력 · 메모 · 코드 전용 원클릭 복구) 전담 모듈

let rcloneCustomSettingsState = {
    binPath: '/usr/bin/rclone',
    configPath: '/volume1/docker/ff/db/rclone.conf',
    remoteName: 'jincom_sjvame_mydrive',
    remotePath: '4ball_championship_backup',
    extraArgs: ''
};

let cachedAppVersions = [];

function _escapeBackupHtmlText(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// =========================================================================
// 1. 로컬/마운트 디스크 & rclone 자동 백업 스케줄러 (매일/간격/매주/Cron) 관리
// =========================================================================

function updateAutoBackupRcloneDetailSummary() {
    const summaryEl = document.getElementById('autoBackupRcloneDetailSummary');
    if (!summaryEl) return;

    const binStr = _escapeBackupHtmlText(rcloneCustomSettingsState.binPath || '/usr/bin/rclone');
    const remName = _escapeBackupHtmlText(rcloneCustomSettingsState.remoteName || 'jincom_sjvame_mydrive');
    const remPath = _escapeBackupHtmlText(rcloneCustomSettingsState.remotePath || '(루트)');
    const extraStr = (rcloneCustomSettingsState.extraArgs || '').trim();
    const extraHtml = extraStr
        ? `<strong style="color:#c4b5fd;">${_escapeBackupHtmlText(extraStr)}</strong>`
        : `<span style="color:#94a3b8;">없음</span>`;

    summaryEl.innerHTML = `🔧 실행파일: <strong style="color:#38bdf8;">${binStr}</strong> | 리모트: <strong style="color:#ffeb3b;">${remName}</strong> | 경로: <strong style="color:#6ee7b7;">${remPath}</strong> | 추가옵션: ${extraHtml}`;
}

function onAutoBackupScheduleModeChange() {
    const modeSel = document.getElementById('autoBackupScheduleModeSelect');
    const weeklyWrap = document.getElementById('autoBackupWeeklyDayWrap');
    const timeWrap = document.getElementById('autoBackupScheduleTimeWrap');
    const intervalWrap = document.getElementById('autoBackupIntervalWrap');
    const cronWrap = document.getElementById('autoBackupCronWrap');

    const mode = modeSel ? modeSel.value : 'daily';

    if (weeklyWrap) weeklyWrap.style.display = (mode === 'weekly') ? 'flex' : 'none';
    if (timeWrap) timeWrap.style.display = (mode === 'daily' || mode === 'weekly') ? 'flex' : 'none';
    if (intervalWrap) intervalWrap.style.display = (mode === 'interval') ? 'flex' : 'none';
    if (cronWrap) cronWrap.style.display = (mode === 'cron') ? 'flex' : 'none';
}

function setAutoBackupCronPreset(expr) {
    const cronInp = document.getElementById('autoBackupCronExprInput');
    if (cronInp && expr) {
        cronInp.value = expr;
        cronInp.focus();
    }
}

function downloadAutoBackupItem(filename) {
    if (!filename) return;
    const url = `/api/backups/auto/download/${encodeURIComponent(filename)}`;
    if (typeof downloadAuthenticatedFile === 'function') {
        downloadAuthenticatedFile(url, filename);
    } else {
        window.location.href = url;
    }
}

function loadAutoBackupList() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;

    loadAppVersionHistory();

    const statusBadge = document.getElementById('autoBackupStatusText');
    const listContainer = document.getElementById('autoBackupListContainer');
    const enabledSel = document.getElementById('autoBackupEnabledSelect');
    const retentionSel = document.getElementById('autoBackupRetentionSelect');
    const localDirInput = document.getElementById('autoBackupLocalDirInput');
    const rcloneConfigInput = document.getElementById('autoBackupRcloneConfigInput');
    const rcloneEnSel = document.getElementById('autoBackupRcloneEnabledSelect');
    const rcloneRemoteInput = document.getElementById('autoBackupRcloneRemoteInput');
    const actualDirText = document.getElementById('autoBackupActualDirText');
    const rcloneStatusText = document.getElementById('autoBackupRcloneStatusText');

    const scheduleModeSel = document.getElementById('autoBackupScheduleModeSelect');
    const scheduleTimeInp = document.getElementById('autoBackupScheduleTimeInput');
    const intervalHoursSel = document.getElementById('autoBackupIntervalHoursSelect');
    const weeklyDaySel = document.getElementById('autoBackupWeeklyDaySelect');
    const cronExprInp = document.getElementById('autoBackupCronExprInput');
    const scheduleStatusText = document.getElementById('autoBackupScheduleStatusText');

    if (!statusBadge && !listContainer) return;

    fetch(`/api/backups/auto?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            if (data.status !== 'ok') return;

            if (enabledSel) {
                enabledSel.value = data.enabled ? 'true' : 'false';
            }
            const rawDays = (data.retention_days !== undefined && data.retention_days !== null)
                ? Number(data.retention_days)
                : 14;
            const normalizedDays = rawDays <= 0 ? 0 : rawDays;

            if (retentionSel) {
                const daysStr = String(normalizedDays);
                if (!Array.from(retentionSel.options).some(o => o.value === daysStr)) {
                    const opt = document.createElement('option');
                    opt.value = daysStr;
                    opt.text = normalizedDays <= 0 ? '기간제한없음 (영구 보관)' : `최근 ${daysStr}일치 보관`;
                    retentionSel.appendChild(opt);
                }
                retentionSel.value = daysStr;
            }
            if (scheduleModeSel && data.schedule_mode) {
                scheduleModeSel.value = data.schedule_mode;
            }
            if (scheduleTimeInp && data.schedule_time) {
                scheduleTimeInp.value = data.schedule_time;
            }
            if (intervalHoursSel && data.interval_hours !== undefined) {
                const ihStr = String(data.interval_hours);
                if (!Array.from(intervalHoursSel.options).some(o => o.value === ihStr)) {
                    const opt = document.createElement('option');
                    opt.value = ihStr;
                    opt.text = `${ihStr}시간마다`;
                    intervalHoursSel.appendChild(opt);
                }
                intervalHoursSel.value = ihStr;
            }
            if (weeklyDaySel && data.weekly_day !== undefined) {
                weeklyDaySel.value = String(data.weekly_day);
            }
            if (cronExprInp && data.cron_expr) {
                cronExprInp.value = data.cron_expr;
            }
            onAutoBackupScheduleModeChange();

            if (localDirInput && data.local_dir) {
                localDirInput.value = data.local_dir;
            }
            if (rcloneConfigInput && data.rclone_config_path !== undefined) {
                rcloneConfigInput.value = data.rclone_config_path;
            }
            if (rcloneEnSel) {
                rcloneEnSel.value = data.rclone_enabled ? 'true' : 'false';
            }
            if (rcloneRemoteInput && data.rclone_remote) {
                rcloneRemoteInput.value = data.rclone_remote;
            }

            // 커스텀 rclone 설정 상태 동기화
            rcloneCustomSettingsState = {
                binPath: data.rclone_bin_path || '/usr/bin/rclone',
                configPath: data.rclone_config_path !== undefined ? data.rclone_config_path : '/volume1/docker/ff/db/rclone.conf',
                remoteName: data.rclone_remote_name || 'jincom_sjvame_mydrive',
                remotePath: data.rclone_remote_path !== undefined ? data.rclone_remote_path : '4ball_championship_backup',
                extraArgs: data.rclone_extra_args || ''
            };
            updateAutoBackupRcloneDetailSummary();

            if (scheduleStatusText) {
                const descStr = data.schedule_desc || '매일 03:00';
                const nextStr = data.next_run_at || '확인 중';
                const lastStr = data.last_run_at ? ` · 최근 실행: ${data.last_run_at}` : '';
                scheduleStatusText.innerHTML = `주기: <strong style="color:#fbbf24;">${descStr}</strong> | 다음 예정: <strong style="color:#00e676;">${nextStr}</strong>${lastStr}`;
            }

            if (actualDirText) {
                const isFallback = data.local_dir && data.actual_dir && data.local_dir !== data.actual_dir;
                actualDirText.innerHTML = isFallback
                    ? `실제 저장 경로: <strong style="color:#fbbf24;">${data.actual_dir}</strong> <span style="color:#ff8a80;">(지정 경로 쓰기 권한 부족으로 내부 backups 폴백)</span>`
                    : `실제 저장 경로: <strong style="color:#e2e8f0;">${data.actual_dir || data.local_dir}</strong>`;
            }

            if (rcloneStatusText) {
                if (!data.rclone_enabled) {
                    rcloneStatusText.innerHTML = '최근 rclone 상태: <span style="color:#94a3b8;">업로드 비활성(OFF)</span>';
                } else if (!data.rclone_available) {
                    rcloneStatusText.innerHTML = `최근 rclone 상태: <span style="color:#ff8a80;">⚠️ rclone 실행 파일을 찾을 수 없음 (${_escapeBackupHtmlText(data.rclone_bin_path)})</span>`;
                } else if (data.rclone_config_path && data.rclone_config_exists === false) {
                    rcloneStatusText.innerHTML = `최근 rclone 상태: <span style="color:#fbbf24;">⚠️ 설정 파일 없음 (${_escapeBackupHtmlText(data.rclone_config_path)})</span>`;
                } else if (data.last_rclone_status) {
                    const isFail = data.last_rclone_status.includes('실패');
                    rcloneStatusText.innerHTML = `최근 rclone 상태: <strong style="color:${isFail ? '#ff8a80' : '#00e676'};">${_escapeBackupHtmlText(data.last_rclone_status)}</strong>`;
                } else {
                    rcloneStatusText.innerHTML = `최근 rclone 상태: <span style="color:#7dd3fc;">대기 중 (${_escapeBackupHtmlText(data.rclone_remote || '미지정')})</span>`;
                }
            }

            if (statusBadge) {
                const retentionBadgeStr = normalizedDays <= 0
                    ? `보관 ${data.daily_count}개 · 기간제한없음`
                    : `보관 ${data.daily_count}/${normalizedDays}일`;

                if (!data.enabled) {
                    statusBadge.innerText = '⏸️ 자동 백업 중지됨';
                    statusBadge.style.color = '#94a3b8';
                    statusBadge.style.borderColor = '#475569';
                    statusBadge.style.background = 'rgba(148, 163, 184, 0.12)';
                } else if (data.today_backed_up) {
                    statusBadge.innerText = `✅ 오늘 백업 완료 (${retentionBadgeStr})`;
                    statusBadge.style.color = '#00e676';
                    statusBadge.style.borderColor = '#00e676';
                    statusBadge.style.background = 'rgba(0, 230, 118, 0.14)';
                } else {
                    statusBadge.innerText = `🟢 스케줄 가동 중 (${retentionBadgeStr})`;
                    statusBadge.style.color = '#38bdf8';
                    statusBadge.style.borderColor = '#38bdf8';
                    statusBadge.style.background = 'rgba(56, 189, 248, 0.14)';
                }
            }

            if (!listContainer) return;
            const backups = data.backups || [];
            if (backups.length === 0) {
                listContainer.innerHTML = '<p style="color:#888; font-size:0.86em; margin:8px 0; text-align:center;">아직 생성된 서버 백업 파일이 없습니다. 상단 [🔄 지금 백업 & rclone 업로드]를 눌러 생성할 수 있습니다.</p>';
                return;
            }

            listContainer.innerHTML = backups.map(b => {
                const isDaily = b.backup_type === 'daily';
                const isAutoVer = String(b.filename || '').startsWith('auto_ver_');
                const badgeBg = isDaily
                    ? 'rgba(0, 230, 118, 0.16)'
                    : (isAutoVer ? 'rgba(168, 85, 247, 0.2)' : 'rgba(245, 158, 11, 0.16)');
                const badgeColor = isDaily
                    ? '#00e676'
                    : (isAutoVer ? '#d8b4fe' : '#fbbf24');
                const typeLabelText = isAutoVer ? '버전 스냅샷' : b.type_label;
                const todayTag = b.is_today
                    ? '<span style="background:#00e676; color:#000; font-size:0.72em; font-weight:bold; padding:1px 6px; border-radius:4px; margin-left:4px;">오늘</span>'
                    : '';
                const safeFile = String(b.filename || '').replace(/'/g, "\\'");

                return `
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 8px; border-bottom:1px solid #21262d; font-size:0.86em;">
                        <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                            <span style="background:${badgeBg}; color:${badgeColor}; border:1px solid ${badgeColor}; font-size:0.76em; font-weight:bold; padding:2px 6px; border-radius:4px;">
                                ${typeLabelText}
                            </span>
                            <strong style="color:#e2e8f0;">${b.filename}</strong>
                            ${todayTag}
                            <span style="color:#8b949e; font-size:0.84em;">(${b.modified_at} · ${b.size_kb} KB)</span>
                        </div>
                        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                            <button type="button" onclick="uploadBackupToRcloneNow('${safeFile}', this)" style="background:#065f46; color:#6ee7b7; border:1px solid #10b981; padding:3px 8px; border-radius:4px; font-size:0.82em; font-weight:bold; cursor:pointer;">
                                ☁️ rclone 업로드
                            </button>
                            <button type="button" onclick="downloadAutoBackupItem('${safeFile}')" style="background:#1e293b; color:#38bdf8; border:1px solid #38bdf8; padding:3px 8px; border-radius:4px; font-size:0.82em; font-weight:bold; cursor:pointer;">
                                ⬇️ 다운로드
                            </button>
                            <button type="button" onclick="restoreAutoBackupItem('${safeFile}')" style="background:#7c3aed; color:#fff; border:none; padding:4px 9px; border-radius:4px; font-size:0.82em; font-weight:bold; cursor:pointer;">
                                ♻️ 이 시점 복원
                            </button>
                            <button type="button" onclick="deleteAutoBackupItem('${safeFile}')" style="background:#3f1515; color:#fca5a5; border:1px solid #7f1d1d; padding:3px 8px; border-radius:4px; font-size:0.82em; font-weight:bold; cursor:pointer;">
                                ✕
                            </button>
                        </div>
                    </div>
                `;
            }).join('');
        })
        .catch(err => {
            console.warn('자동 백업 목록 조회 실패:', err);
        });
}

function saveAutoBackupConfig() {
    const enabledEl = document.getElementById('autoBackupEnabledSelect');
    const retentionEl = document.getElementById('autoBackupRetentionSelect');
    const localDirEl = document.getElementById('autoBackupLocalDirInput');
    const rcloneConfigEl = document.getElementById('autoBackupRcloneConfigInput');
    const rcloneEnEl = document.getElementById('autoBackupRcloneEnabledSelect');
    const rcloneRemoteEl = document.getElementById('autoBackupRcloneRemoteInput');

    const scheduleModeEl = document.getElementById('autoBackupScheduleModeSelect');
    const scheduleTimeEl = document.getElementById('autoBackupScheduleTimeInput');
    const intervalHoursEl = document.getElementById('autoBackupIntervalHoursSelect');
    const weeklyDayEl = document.getElementById('autoBackupWeeklyDaySelect');
    const cronExprEl = document.getElementById('autoBackupCronExprInput');

    const enabled = enabledEl ? (enabledEl.value !== 'false') : true;
    let retentionDays = 14;
    if (retentionEl && retentionEl.value !== '') {
        const parsedRet = parseInt(retentionEl.value, 10);
        if (!isNaN(parsedRet)) {
            retentionDays = parsedRet <= 0 ? 0 : parsedRet;
        }
    }
    const localDir = localDirEl ? localDirEl.value.trim() : '/volume1/Plex/rclone/etc/4ball_championship_backup';
    const rcloneConfigPath = rcloneConfigEl ? rcloneConfigEl.value.trim() : '/volume1/docker/ff/db/rclone.conf';
    const rcloneEnabled = rcloneEnEl ? (rcloneEnEl.value !== 'false') : true;
    const rcloneRemote = rcloneRemoteEl ? rcloneRemoteEl.value.trim() : 'jincom_sjvame_mydrive:4ball_championship_backup';

    const scheduleMode = scheduleModeEl ? scheduleModeEl.value : 'daily';
    const scheduleTime = scheduleTimeEl ? (scheduleTimeEl.value || '03:00') : '03:00';
    const intervalHours = intervalHoursEl ? (parseInt(intervalHoursEl.value, 10) || 6) : 6;
    const weeklyDay = weeklyDayEl ? (parseInt(weeklyDayEl.value, 10) || 0) : 6;
    const cronExpr = cronExprEl ? cronExprEl.value.trim() : '0 3 * * *';

    fetch('/api/backups/auto/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            auto_backup_enabled: enabled,
            auto_backup_retention_days: retentionDays,
            auto_backup_local_dir: localDir,
            auto_backup_rclone_bin: rcloneCustomSettingsState.binPath || '/usr/bin/rclone',
            auto_backup_rclone_config: rcloneConfigPath,
            auto_backup_rclone_enabled: rcloneEnabled,
            auto_backup_rclone_remote: rcloneRemote,
            auto_backup_rclone_extra_args: rcloneCustomSettingsState.extraArgs || '',
            auto_backup_schedule_mode: scheduleMode,
            auto_backup_schedule_time: scheduleTime,
            auto_backup_interval_hours: intervalHours,
            auto_backup_weekly_day: weeklyDay,
            auto_backup_cron_expr: cronExpr
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            const savedDays = Number(data.retention_days);
            const retentionLabel = savedDays <= 0 ? '기간제한없음 (영구 보관)' : `최근 ${savedDays}일치 보관`;
            alert(
                `로컬 디스크 & rclone 자동 백업 스케줄이 저장되었습니다.\n` +
                `• 스케줄 상태: ${data.enabled ? '사용함' : '중지됨'} (${retentionLabel})\n` +
                `• 백업 주기: ${data.schedule_desc || scheduleMode}\n` +
                `• 다음 실행 예정: ${data.next_run_at || '-'}\n` +
                `• 실제 로컬 경로: ${data.actual_dir}\n` +
                `• rclone 클라우드: ${data.rclone_enabled ? `ON (${data.rclone_remote})` : 'OFF'}`
            );
            loadAutoBackupList();
        } else {
            alert('설정 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

function runAutoBackupNow() {
    const btn = document.getElementById('btnRunAutoBackupNow');
    const origText = btn ? btn.innerText : '🔄 지금 백업 & rclone 업로드';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 로컬 저장 & rclone 업로드 중...';
        btn.style.opacity = '0.7';
    }

    fetch('/api/backups/auto/run', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'}
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '백업 및 rclone 업로드가 완료되었습니다.');
            loadAutoBackupList();
        } else {
            alert('백업 실행 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    })
    .finally(() => {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
            btn.style.opacity = '1';
        }
    });
}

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

function loadAppVersionHistory() {
    if (typeof currentUserRole !== 'undefined' && currentUserRole !== 'admin') return;
    const container = document.getElementById('autoVersionHistoryContainer');
    const cacheEl = document.getElementById('autoVersionCacheTokenText');
    if (!container) return;

    fetch(`/api/system/versions?limit=30&t=${Date.now()}`, { cache: 'no-store' })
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

            if (versions.length === 0) {
                container.innerHTML = '<p style="color:#888; font-size:0.86em; margin:8px 0; text-align:center;">기록된 버전 이력이 없습니다. [🔍 지금 변경 감지]를 눌러 기준 버전을 생성하세요.</p>';
                return;
            }

            container.innerHTML = versions.map((v, idx) => {
                const isLatest = (idx === 0);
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
            loadAppVersionHistory();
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