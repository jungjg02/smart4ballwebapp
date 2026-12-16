// static/js/backup/backup_manager_part01.js — backup_manager.js 분할본 (1/4, 원본 L4-L383)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - let rcloneCustomSettingsState (원본 L4-L10)
//   - let cachedAppVersions (원본 L12-L12)
//   - function _escapeBackupHtmlText (원본 L14-L20)
//   - function updateAutoBackupRcloneDetailSummary (원본 L26-L39)
//   - function onAutoBackupScheduleModeChange (원본 L41-L54)
//   - function setAutoBackupCronPreset (원본 L56-L62)
//   - function downloadAutoBackupItem (원본 L64-L72)
//   - function loadAutoBackupList (원본 L74-L274)
//   - function saveAutoBackupConfig (원본 L276-L349)
//   - function runAutoBackupNow (원본 L351-L383)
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
    const filenamePrefixInput = document.getElementById('autoBackupFilenamePrefixInput');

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
            if (filenamePrefixInput && data.filename_prefix) {
                filenamePrefixInput.value = data.filename_prefix;
            }
            onAutoBackupFilenamePrefixChange();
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

function onAutoBackupFilenamePrefixChange() {
    const prefixInput = document.getElementById('autoBackupFilenamePrefixInput');
    const preview = document.getElementById('autoBackupFilenamePreview');
    if (!preview) return;
    let prefix = prefixInput ? prefixInput.value.replace(/[^A-Za-z0-9_-]/g, '') : '';
    if (!prefix) prefix = 'auto_daily_4ball_webapp_';
    if (!prefix.endsWith('_')) prefix += '_';
    preview.textContent = prefix + 'YYYYMMDD_HHMMSS.zip';
}

function saveAutoBackupConfig() {
    const enabledEl = document.getElementById('autoBackupEnabledSelect');
    const retentionEl = document.getElementById('autoBackupRetentionSelect');
    const filenamePrefixEl = document.getElementById('autoBackupFilenamePrefixInput');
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
    const filenamePrefix = filenamePrefixEl ? filenamePrefixEl.value.trim() : 'auto_daily_4ball_webapp_';

    fetch('/api/backups/auto/config', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            auto_backup_enabled: enabled,
            auto_backup_retention_days: retentionDays,
            auto_backup_filename_prefix: filenamePrefix,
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