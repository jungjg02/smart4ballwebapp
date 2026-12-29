// static/js/custom_game_rules_part01.js — custom_game_rules.js 분할본 (1/2, 원본 L4-L323)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function _escapeCgrHtmlText (원본 L4-L10)
//   - function selectCgrSegment (원본 L16-L41)
//   - function getCgrSegmentValue (원본 L43-L46)
//   - function collectCustomRuleFormValues (원본 L48-L131)
//   - function populateCustomRuleForm (원본 L133-L201)
//   - function resetCustomRuleForm (원본 L203-L206)
//   - function loadCustomRuleIntoForm (원본 L208-L212)
//   - function renderCustomGameRulesList (원본 L218-L257)
//   - function syncAllGameRuleDropdowns (원본 L259-L292)
//   - function persistCustomGameRules (원본 L298-L323)
// static/js/custom_game_rules.js
// 사용자 정의 경기방식(룰) 생성 · 다른 이름으로 저장 · 수정 · 삭제 · 드롭다운 동기화 전담 모듈

function _escapeCgrHtmlText(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// =========================================================================
// 1. 사용자 정의 경기방식(룰) 폼 세그먼트 및 데이터 수집/반영
// =========================================================================

function selectCgrSegment(groupName, val) {
    const groupEl = document.querySelector(`.cgr-seg-group[data-cgr-group="${groupName}"]`);
    if (groupEl) {
        groupEl.querySelectorAll('.cgr-seg-btn').forEach(btn => {
            if (btn.getAttribute('data-val') === String(val)) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    if (groupName === 'handicap_mode') {
        const nBallRow = document.getElementById('cgrNBallRow');
        if (nBallRow) {
            nBallRow.style.display = (String(val) === 'n_ball') ? 'flex' : 'none';
        }
    }

    if (groupName === 'match_time_limit_enabled') {
        const matchTimeRow = document.getElementById('cgrMatchTimeMinutesRow');
        if (matchTimeRow) {
            matchTimeRow.style.display = (String(val) === 'true') ? 'flex' : 'none';
        }
    }
}

function getCgrSegmentValue(groupName, fallbackVal) {
    const activeBtn = document.querySelector(`.cgr-seg-group[data-cgr-group="${groupName}"] .cgr-seg-btn.active`);
    return activeBtn ? activeBtn.getAttribute('data-val') : fallbackVal;
}

function collectCustomRuleFormValues(ruleId) {
    const def = typeof getDefaultCustomRuleTemplate === 'function' ? getDefaultCustomRuleTemplate() : {};
    const rawName = (document.getElementById('cgrNameInput')?.value || '').trim();
    const rawDesc = (document.getElementById('cgrDescInput')?.value || '').trim();

    const playerCount = Math.max(2, Math.min(6, parseInt(getCgrSegmentValue('player_count', '2'), 10) || 2));
    const gameType = getCgrSegmentValue('game_type', '4ball') === '3ball' ? '3ball' : '4ball';
    const c3Count = Math.max(0, Math.min(10, parseInt(document.getElementById('cgrC3Input')?.value, 10) || 0));
    const bankCount = Math.max(0, Math.min(10, parseInt(document.getElementById('cgrBankInput')?.value, 10) || 0));

    const handicapMode = getCgrSegmentValue('handicap_mode', 'player');
    const nBallTarget = Math.max(1, Math.min(1000, parseInt(document.getElementById('cgrNBallTargetInput')?.value, 10) || 100));

    const showRemaining = getCgrSegmentValue('show_remaining', 'true') === 'true';
    const showPlayerTime = getCgrSegmentValue('show_player_time', 'false') === 'true';
    const showScoringRate = getCgrSegmentValue('show_scoring_rate', 'false') === 'true';

    const matchTimeLimitEnabled = getCgrSegmentValue('match_time_limit_enabled', 'false') === 'true';
    const matchTimeMinutes = Math.max(1, Math.min(300, parseInt(document.getElementById('cgrMatchTimeMinutesInput')?.value, 10) || 40));

    const shotClockEnabled = getCgrSegmentValue('shot_clock_enabled', 'true') === 'true';
    const shotClockSec = Math.max(5, Math.min(300, parseInt(document.getElementById('cgrShotClockSecInput')?.value, 10) || 40));
    const finishShotClockSec = Math.max(5, Math.min(300, parseInt(document.getElementById('cgrFinishShotClockSecInput')?.value, 10) || 40));
    const shotClockExtEnabled = getCgrSegmentValue('shot_clock_ext_enabled', 'true') === 'true';
    const timeExtCount = Math.max(1, Math.min(3, parseInt(document.getElementById('cgrTimeExtCountInput')?.value, 10) || 2));

    const warn10s = getCgrSegmentValue('warn_10s', 'true') === 'true';
    const warn5s = getCgrSegmentValue('warn_5s', 'true') === 'true';
    const warnExpired = getCgrSegmentValue('warn_expired', 'true') === 'true';

    const controlPanelPos = getCgrSegmentValue('control_panel_pos', 'center');
    const clockFormat = getCgrSegmentValue('clock_format', 'ms');
    const autoSaveScorecard = getCgrSegmentValue('auto_save_scorecard', 'true') === 'true';
    const autoCaptureFinalScreen = getCgrSegmentValue('auto_capture_final_screen', 'false') === 'true';

    const scoreAnnounceType = getCgrSegmentValue('score_announce_type', 'inning');
    const scoreAnnounceFormat = getCgrSegmentValue('score_announce_format', 'number_only');
    const replace18Term = getCgrSegmentValue('replace_18_term', 'false') === 'true';
    const warnLast10 = getCgrSegmentValue('warn_last_10', 'true') === 'true';

    const msgRem5 = (document.getElementById('cgrMsgRem5Input')?.value || '').trim() || '5 점, 남았습니다';
    const msgRem4 = (document.getElementById('cgrMsgRem4Input')?.value || '').trim() || '4 점, 남았습니다';
    const msgRem3 = (document.getElementById('cgrMsgRem3Input')?.value || '').trim() || '3 점, 남았습니다';
    const msgRem2 = (document.getElementById('cgrMsgRem2Input')?.value || '').trim() || '2 점, 남았습니다';
    const msgRem1 = (document.getElementById('cgrMsgRem1Input')?.value || '').trim() || '1 점, 남았습니다';
    const msgWin = (document.getElementById('cgrMsgWinInput')?.value || '').trim() || '축하합니다';

    return Object.assign({}, def, {
        id: ruleId || `custom_${Date.now()}`,
        name: rawName || '사용자정의 경기',
        description: rawDesc,
        player_count: playerCount,
        game_type: gameType,
        c3_count: c3Count,
        bank_count: bankCount,
        handicap_mode: handicapMode,
        n_ball_target: nBallTarget,
        show_remaining: showRemaining,
        show_player_time: showPlayerTime,
        show_scoring_rate: showScoringRate,
        match_time_limit_enabled: matchTimeLimitEnabled,
        match_time_minutes: matchTimeMinutes,
        shot_clock_enabled: shotClockEnabled,
        shot_clock_sec: shotClockSec,
        finish_shot_clock_sec: finishShotClockSec,
        shot_clock_ext_enabled: shotClockExtEnabled,
        time_ext_count: timeExtCount,
        warn_10s: warn10s,
        warn_5s: warn5s,
        warn_expired: warnExpired,
        control_panel_pos: controlPanelPos,
        clock_format: clockFormat,
        auto_save_scorecard: autoSaveScorecard,
        auto_capture_final_screen: autoCaptureFinalScreen,
        score_announce_type: scoreAnnounceType,
        score_announce_format: scoreAnnounceFormat,
        replace_18_term: replace18Term,
        warn_last_10: warnLast10,
        msg_rem_5: msgRem5,
        msg_rem_4: msgRem4,
        msg_rem_3: msgRem3,
        msg_rem_2: msgRem2,
        msg_rem_1: msgRem1,
        msg_win: msgWin
    });
}

function populateCustomRuleForm(ruleObj) {
    const def = typeof getDefaultCustomRuleTemplate === 'function' ? getDefaultCustomRuleTemplate() : {};
    const r = Object.assign({}, def, ruleObj || {});

    const editIdEl = document.getElementById('cgrEditingRuleId');
    const badgeEl = document.getElementById('cgrEditingBadge');
    const overwriteBtn = document.getElementById('btnCgrOverwriteSave');

    if (editIdEl) editIdEl.value = r.id || '';
    if (badgeEl) {
        if (r.id) {
            badgeEl.innerText = `✏️ 편집 중: ${r.name}`;
            badgeEl.style.color = '#38bdf8';
            badgeEl.style.borderColor = '#38bdf8';
            badgeEl.style.background = 'rgba(56, 189, 248, 0.16)';
        } else {
            badgeEl.innerText = '새 경기방식 작성 중';
            badgeEl.style.color = '#00e676';
            badgeEl.style.borderColor = '#00e676';
            badgeEl.style.background = 'rgba(0, 230, 118, 0.16)';
        }
    }
    if (overwriteBtn) {
        overwriteBtn.style.display = r.id ? 'inline-block' : 'none';
    }

    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
    };

    setVal('cgrNameInput', r.name || 'config');
    setVal('cgrDescInput', r.description || '');
    setVal('cgrC3Input', r.c3_count ?? 1);
    setVal('cgrBankInput', r.bank_count ?? 0);
    setVal('cgrNBallTargetInput', r.n_ball_target ?? 100);
    setVal('cgrMatchTimeMinutesInput', r.match_time_minutes ?? 40);
    setVal('cgrShotClockSecInput', r.shot_clock_sec ?? 40);
    setVal('cgrFinishShotClockSecInput', r.finish_shot_clock_sec ?? 40);
    setVal('cgrTimeExtCountInput', (typeof normalizeShotClockExtensionConfig === 'function') ? normalizeShotClockExtensionConfig(r).count : 2);
    setVal('cgrMsgRem5Input', r.msg_rem_5 || '5 점, 남았습니다');
    setVal('cgrMsgRem4Input', r.msg_rem_4 || '4 점, 남았습니다');
    setVal('cgrMsgRem3Input', r.msg_rem_3 || '3 점, 남았습니다');
    setVal('cgrMsgRem2Input', r.msg_rem_2 || '2 점, 남았습니다');
    setVal('cgrMsgRem1Input', r.msg_rem_1 || '1 점, 남았습니다');
    setVal('cgrMsgWinInput', r.msg_win || '축하합니다');

    selectCgrSegment('player_count', String(r.player_count || 2));
    selectCgrSegment('game_type', r.game_type || '4ball');
    selectCgrSegment('handicap_mode', r.handicap_mode || 'player');
    selectCgrSegment('show_remaining', r.show_remaining !== false ? 'true' : 'false');
    selectCgrSegment('show_player_time', r.show_player_time ? 'true' : 'false');
    selectCgrSegment('show_scoring_rate', r.show_scoring_rate ? 'true' : 'false');
    selectCgrSegment('match_time_limit_enabled', r.match_time_limit_enabled ? 'true' : 'false');
    selectCgrSegment('shot_clock_enabled', r.shot_clock_enabled !== false ? 'true' : 'false');
    selectCgrSegment('shot_clock_ext_enabled', r.shot_clock_ext_enabled !== false ? 'true' : 'false');
    selectCgrSegment('warn_10s', r.warn_10s !== false ? 'true' : 'false');
    selectCgrSegment('warn_5s', r.warn_5s !== false ? 'true' : 'false');
    selectCgrSegment('warn_expired', r.warn_expired !== false ? 'true' : 'false');
    selectCgrSegment('control_panel_pos', r.control_panel_pos || 'center');
    selectCgrSegment('clock_format', r.clock_format || 'ms');
    selectCgrSegment('auto_save_scorecard', r.auto_save_scorecard !== false ? 'true' : 'false');
    selectCgrSegment('auto_capture_final_screen', r.auto_capture_final_screen ? 'true' : 'false');
    selectCgrSegment('score_announce_type', r.score_announce_type || 'inning');
    selectCgrSegment('score_announce_format', r.score_announce_format || 'number_only');
    selectCgrSegment('replace_18_term', r.replace_18_term ? 'true' : 'false');
    selectCgrSegment('warn_last_10', r.warn_last_10 !== false ? 'true' : 'false');

    renderCustomGameRulesList();
}

function resetCustomRuleForm() {
    const def = typeof getDefaultCustomRuleTemplate === 'function' ? getDefaultCustomRuleTemplate() : {};
    populateCustomRuleForm(def);
}

function loadCustomRuleIntoForm(ruleId) {
    const found = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(ruleId) : null;
    if (!found) return;
    populateCustomRuleForm(found);
}

// =========================================================================
// 2. 저장된 사용자 정의 경기방식 목록 렌더링 및 드롭다운 동기화
// =========================================================================

function renderCustomGameRulesList() {
    const container = document.getElementById('customGameRulesList');
    if (!container) return;

    const rules = Array.isArray(cachedCustomGameRules) ? cachedCustomGameRules : [];
    const editingId = document.getElementById('cgrEditingRuleId')?.value || '';

    if (rules.length === 0) {
        container.innerHTML = '<p style="color: #888; font-size: 0.85em; margin: 4px 0;">저장된 사용자 정의 경기방식이 없습니다. 아래 설정을 입력한 후 [💾 다른 이름으로 저장]을 눌러 추가하세요.</p>';
        return;
    }

    const hcLabels = { player: '선수핸디', n_ball: 'N-알', unlimited: '무제한' };
    const posLabels = { left: '왼쪽', center: '가운데', right: '오른쪽' };

    container.innerHTML = rules.map(r => {
        const isSel = editingId && editingId === r.id;
        const gType = r.game_type === '3ball' ? '3구' : '4구';
        const hcStr = r.handicap_mode === 'n_ball' ? `${r.n_ball_target || 100}알` : (hcLabels[r.handicap_mode] || '선수핸디');
        const posStr = posLabels[r.control_panel_pos] || '가운데';
        const capTag = r.auto_capture_final_screen ? ' · 📸자동캡쳐' : '';
        const safeId = String(r.id).replace(/'/g, "\\'");

        return `
            <div class="cgr-rule-card ${isSel ? 'is-selected' : ''}" onclick="loadCustomRuleIntoForm('${safeId}')">
                <div style="min-width: 0;">
                    <div style="font-weight: 900; color: #00e676; font-size: 0.95em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        ★ ${_escapeCgrHtmlText(r.name)}
                    </div>
                    <div style="font-size: 0.78em; color: #94a3b8; margin-top: 2px;">
                        ${r.player_count || 2}인 · ${gType} · ${hcStr} · 3C:${r.c3_count || 0}/BS:${r.bank_count || 0} · 제어판:${posStr}${capTag}
                    </div>
                </div>
                <button type="button" onclick="event.stopPropagation(); deleteCustomGameRule('${safeId}');" style="background: #3f1515; color: #fca5a5; border: 1px solid #7f1d1d; padding: 3px 8px; border-radius: 5px; font-size: 0.78em; flex-shrink: 0;">
                    삭제
                </button>
            </div>
        `;
    }).join('');
}

function syncAllGameRuleDropdowns() {
    const allOptions = typeof getAllGameRuleOptions === 'function' ? getAllGameRuleOptions() : [];
    if (!allOptions.length) return;

    const optionsHtml = allOptions.map(opt => `<option value="${_escapeCgrHtmlText(opt.value)}">${_escapeCgrHtmlText(opt.label)}</option>`).join('');

    // 1. 설정 탭의 사용자 ID 추가/수정 경기방식 드롭다운 동기화
    ['newUserGameRuleSelect', 'editTableUserGameRuleSelect'].forEach(selId => {
        const sel = document.getElementById(selId);
        if (!sel) return;
        const prevVal = sel.value;
        sel.innerHTML = optionsHtml;
        if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
            sel.value = prevVal;
        }
    });

    // 2. 사용자(당구대) 대기 화면의 게임 방식 드롭다운 동기화
    document.querySelectorAll('select[id^="userGameRuleSelect_"], select[id^="adminGameRuleSelect_"]').forEach(sel => {
        const prevVal = sel.value;
        sel.innerHTML = optionsHtml;
        if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
            sel.value = prevVal;
        }
    });

    // 3. 등록된 당구대 사용자 목록 및 관제 센터 카드 갱신
    if (typeof renderTableUsers === 'function' && Array.isArray(cachedTableUsers)) {
        renderTableUsers(cachedTableUsers);
    }
    if (typeof currentPolledClubName !== 'undefined' && currentPolledClubName && typeof loadAdminLiveTables === 'function') {
        loadAdminLiveTables(currentPolledClubName, true);
    }
}

// =========================================================================
// 3. 서버 영구 저장 · 수정 · 삭제
// =========================================================================

function persistCustomGameRules(rulesArray, successMessage) {
    const cleanArr = Array.isArray(rulesArray) ? rulesArray : [];
    cachedCustomGameRules = cleanArr;
    try {
        localStorage.setItem(CUSTOM_GAME_RULES_STORAGE_KEY, JSON.stringify(cleanArr));
    } catch (e) {}

    fetch('/api/system/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ custom_game_rules: JSON.stringify(cleanArr) })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            renderCustomGameRulesList();
            syncAllGameRuleDropdowns();
            if (successMessage) alert(successMessage);
        } else {
            alert('경기방식 저장 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}