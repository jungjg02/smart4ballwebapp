// static/js/club/club_operations_part03.js — club_operations.js 분할본 (3/4, 원본 L741-L1114)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function onGuestHandicapInputChange (원본 L741-L751)
//   - function buildSelectablePlayersForTable (원본 L753-L807)
//   - function buildPlayerOptionsHtml (원본 L809-L828)
//   - function buildPlayerSlotsHtml (원본 L830-L873)
//   - function captureTableSlotValues (원본 L875-L891)
//   - function restoreTableSlotValues (원본 L893-L911)
//   - function onTableGameRuleChange (원본 L913-L963)
//   - function buildTableGameSetupBodyHtml (원본 L965-L1035)
//   - function buildUserTableUI (원본 L1037-L1069)
//   - function toggleGuestInput (원본 L1071-L1081)
//   - function captureWaitingTableSelections (원본 L1083-L1098)
//   - function restoreWaitingTableSelections (원본 L1100-L1114)


function onGuestHandicapInputChange(clubId, tableNo, idx, rawVal) {
    const selEl = document.getElementById(`guest_hc_select${idx}_${clubId}_${tableNo}`);
    if (!selEl) return;

    const parsed = parseInt(rawVal, 10);
    if (!isNaN(parsed) && GUEST_HANDICAP_PRESETS.includes(parsed)) {
        selEl.value = String(parsed);
    } else {
        selEl.value = '';
    }
}

function buildSelectablePlayersForTable(clubName, clubPlayers) {
    const attSet = typeof getClubAttendanceSet === 'function' ? getClubAttendanceSet(clubName) : new Set();

    const baseList = (Array.isArray(cachedPlayers) && cachedPlayers.length > 0)
        ? cachedPlayers
        : (clubPlayers || []);

    const seenKeys = new Set();
    const merged = [];

    baseList.forEach(p => {
        if (!p || !p.name) return;
        const pClub = (p.club || '소속없음').trim() || '소속없음';
        const dedupKey = `${p.name}::${pClub}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        merged.push({
            ...p,
            club: pClub,
            _isOtherClub: (pClub !== clubName)
        });
    });

    (clubPlayers || []).forEach(p => {
        if (!p || !p.name) return;
        const pClub = (p.club || clubName).trim() || clubName;
        const dedupKey = `${p.name}::${pClub}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        merged.push({
            ...p,
            club: pClub,
            _isOtherClub: (pClub !== clubName)
        });
    });

    return merged.sort((a, b) => {
        const aAtt = attSet.has(a.name) && !a.is_playing;
        const bAtt = attSet.has(b.name) && !b.is_playing;
        if (aAtt !== bAtt) return aAtt ? -1 : 1;

        if (Boolean(a._isOtherClub) !== Boolean(b._isOtherClub)) {
            return a._isOtherClub ? 1 : -1;
        }

        if (a._isOtherClub && b._isOtherClub) {
            const aNoClub = (a.club === '소속없음');
            const bNoClub = (b.club === '소속없음');
            if (aNoClub !== bNoClub) return aNoClub ? 1 : -1;
            if (a.club !== b.club) return a.club.localeCompare(b.club, 'ko');
        }

        return (a.name || '').localeCompare(b.name || '', 'ko');
    });
}

function buildPlayerOptionsHtml(sortedPlayers, attSet, playingSuffix = ' - 경기중') {
    return sortedPlayers.map(p => {
        const isAtt = attSet.has(p.name) && !p.is_playing;
        const isOther = Boolean(p._isOtherClub);
        const clubTag = isOther ? ` [${p.club || '소속없음'}]` : '';

        let styleAttr = '';
        if (p.is_playing) {
            styleAttr = 'disabled style="color:#777;"';
        } else if (isAtt) {
            styleAttr = 'style="color:#00e676; font-weight:bold;"';
        } else if (isOther) {
            styleAttr = (p.club === '소속없음')
                ? 'style="color:#94a3b8;"'
                : 'style="color:#38bdf8;"';
        }

        return `<option value="${p.name}(${p.handicap})" ${styleAttr}>${isAtt ? '★ ' : ''}${p.name}${clubTag} (${p.handicap}점)${p.is_playing ? playingSuffix : ''}</option>`;
    }).join('');
}

function buildPlayerSlotsHtml(clubId, tableNo, gameRule, optionsHtml) {
    const count = getRequiredPlayerCount(gameRule);
    const guestHcOptionsHtml = buildGuestHandicapOptionsHtml(100);
    let selectorsHtml = '';
    for (let i = 1; i <= count; i++) {
        const teamTag = gameRule === 'team_2v2_special'
            ? (i % 2 === 1 ? `🔴 A팀 (선수 ${Math.ceil(i / 2)})` : `🔵 B팀 (선수 ${Math.ceil(i / 2)})`)
            : `선수 ${i}`;
        selectorsHtml += `
            <div style="background:#222; padding:10px; border-radius:8px; border:1px solid #333; margin-bottom:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <span style="font-weight:bold; color:var(--accent); font-size:0.9em;">${teamTag}:</span>
                    <label style="font-size:0.8em; color:#aaa; cursor:pointer;">
                        <input type="checkbox" id="chk_guest${i}_${clubId}_${tableNo}" onchange="toggleGuestInput('${clubId}', ${tableNo}, ${i})"> 게스트 직접입력
                    </label>
                </div>
                <div id="playerSelBox_${clubId}_${tableNo}_${i}">
                    <select id="c_p${i}_${clubId}_${tableNo}" style="width:100%; font-weight:bold; color:#fff;">
                        <option value="">선수 선택 (미선택 시 이전 대결 선수 / 선수${i} 자동)...</option>
                        ${optionsHtml}
                    </select>
                </div>
                <div id="guestInputBox_${clubId}_${tableNo}_${i}" style="display:none; gap:6px; flex-wrap:wrap; align-items:center;">
                    <input type="text" id="guest_name${i}_${clubId}_${tableNo}" placeholder="게스트 이름" style="flex:1 1 120px; min-width:110px;">
                    <div style="display:flex; align-items:center; gap:4px; flex:0 0 auto;">
                        <select id="guest_hc_select${i}_${clubId}_${tableNo}"
                                title="점수 드롭다운 선택"
                                onchange="onGuestHandicapSelectChange('${clubId}', ${tableNo}, ${i}, this.value)"
                                style="padding:8px 6px; font-weight:bold; color:var(--accent); min-width:82px;">
                            ${guestHcOptionsHtml}
                        </select>
                        <input type="number" id="guest_hc${i}_${clubId}_${tableNo}"
                               value="100" min="1" max="10000"
                               placeholder="직접입력"
                               title="점수 숫자 직접 입력"
                               oninput="onGuestHandicapInputChange('${clubId}', ${tableNo}, ${i}, this.value)"
                               style="width:78px; text-align:center; font-weight:bold; color:var(--accent); padding:8px 6px;">
                    </div>
                </div>
            </div>
        `;
    }
    return selectorsHtml;
}

function captureTableSlotValues(clubId, tableNo, maxCount = 4) {
    const players = {};
    for (let i = 1; i <= maxCount; i++) {
        const chk = document.getElementById(`chk_guest${i}_${clubId}_${tableNo}`);
        const sel = document.getElementById(`c_p${i}_${clubId}_${tableNo}`);
        const gN = document.getElementById(`guest_name${i}_${clubId}_${tableNo}`);
        const gH = document.getElementById(`guest_hc${i}_${clubId}_${tableNo}`);
        if (!chk && !sel && !gN) continue;
        players[i] = {
            isGuest: Boolean(chk?.checked),
            selectedVal: sel?.value || '',
            guestName: gN?.value || '',
            guestHc: gH?.value || '100'
        };
    }
    return players;
}

function restoreTableSlotValues(clubId, tableNo, playersSnapshot) {
    if (!playersSnapshot) return;
    Object.entries(playersSnapshot).forEach(([idx, p]) => {
        const chk = document.getElementById(`chk_guest${idx}_${clubId}_${tableNo}`);
        if (chk) {
            chk.checked = Boolean(p.isGuest);
            toggleGuestInput(clubId, tableNo, idx);
        }
        const sel = document.getElementById(`c_p${idx}_${clubId}_${tableNo}`);
        const gN = document.getElementById(`guest_name${idx}_${clubId}_${tableNo}`);
        const gH = document.getElementById(`guest_hc${idx}_${clubId}_${tableNo}`);
        if (sel && p.selectedVal) sel.value = p.selectedVal;
        if (gN && p.guestName) gN.value = p.guestName;
        if (gH && p.guestHc) {
            gH.value = p.guestHc;
            onGuestHandicapInputChange(clubId, tableNo, idx, p.guestHc);
        }
    });
}

function onTableGameRuleChange(clubId, tableNo) {
    const key = `${clubId}_${tableNo}`;
    const ctx = tableSetupContextMap[key];
    if (!ctx) return;

    const ruleSel = document.getElementById(ctx.ruleSelectId);
    const newRule = ruleSel ? ruleSel.value : '2p_4ball_1cushion';
    const newCount = getRequiredPlayerCount(newRule);

    const prevSlots = captureTableSlotValues(clubId, tableNo, 4);

    const badgeEl = document.getElementById(`tableRuleBadge_${clubId}_${tableNo}`);
    if (badgeEl) {
        badgeEl.innerText = resolveGameRuleDisplayLabel(newRule);
    }

    const summaryEl = document.getElementById(`tableCustomRuleSummary_${clubId}_${tableNo}`);
    if (summaryEl) {
        const bannerHtml = buildCustomRuleSummaryBannerHtml(newRule);
        summaryEl.innerHTML = bannerHtml;
        summaryEl.style.display = bannerHtml ? 'block' : 'none';
    }

    if (typeof getCustomGameRuleById === 'function') {
        const customRule = getCustomGameRuleById(newRule);
        const timerSel = document.getElementById(ctx.timerId);
        if (customRule && timerSel) {
            const targetSec = customRule.shot_clock_enabled
                ? String(parseInt(customRule.shot_clock_sec, 10) || 40)
                : '0';
            if (!Array.from(timerSel.options).some(o => o.value === targetSec)) {
                const opt = document.createElement('option');
                opt.value = targetSec;
                opt.text = targetSec === '0' ? '미사용' : `${targetSec}초 (사용자정의)`;
                timerSel.appendChild(opt);
            }
            timerSel.value = targetSec;
        }
    }

    const slotsWrap = document.getElementById(`tablePlayerSlots_${clubId}_${tableNo}`);
    if (slotsWrap) {
        slotsWrap.innerHTML = buildPlayerSlotsHtml(clubId, tableNo, newRule, ctx.optionsHtml);
        restoreTableSlotValues(clubId, tableNo, prevSlots);
    }

    const startBtn = document.getElementById(`btnStartTableGame_${clubId}_${tableNo}`);
    if (startBtn) {
        startBtn.setAttribute('onclick', `startClubManualGame('${escapeJsStr(ctx.clubName)}', ${tableNo}, '${newRule}', ${newCount})`);
    }
}

function buildTableGameSetupBodyHtml({ clubName, clubId, tableNo, gameRule, optionsHtml, ruleSelectId, matchTypeId, timerId }) {
    const validRule = isKnownGameRule(gameRule) ? gameRule : '2p_4ball_1cushion';
    const count = getRequiredPlayerCount(validRule);

    tableSetupContextMap[`${clubId}_${tableNo}`] = {
        clubName,
        clubId,
        tableNo,
        optionsHtml,
        ruleSelectId,
        matchTypeId,
        timerId
    };

    const selectorsHtml = buildPlayerSlotsHtml(clubId, tableNo, validRule, optionsHtml);
    const ruleOptionsHtml = buildGameRuleSelectOptionsHtml(validRule);
    const customSummaryHtml = buildCustomRuleSummaryBannerHtml(validRule);

    const customRule = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(validRule) : null;
    const defaultTimerVal = customRule
        ? (customRule.shot_clock_enabled ? String(parseInt(customRule.shot_clock_sec, 10) || 40) : '0')
        : '25';
    const baseTimerVals = ['0', '20', '25', '30', '40'];
    const extraTimerOptionHtml = !baseTimerVals.includes(defaultTimerVal)
        ? `<option value="${defaultTimerVal}" selected>${defaultTimerVal}초 (사용자정의)</option>`
        : '';

    return `
        <div id="assignedTournamentBanner_${clubId}_${tableNo}" style="display: none;"></div>
        <div style="margin-bottom:14px;">
            <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:10px; background:#12161a; padding:10px 12px; border-radius:6px; border:1px solid #2d333b;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <span style="font-size:0.88em; color:#00e676; font-weight:bold; white-space:nowrap;"><img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 게임 방식:</span>
                    <select id="${ruleSelectId}" onchange="onTableGameRuleChange('${clubId}', ${tableNo})" style="flex:1; background:#1e242b; color:#fff; font-weight:bold; border:1.5px solid #00e676; padding:5px 8px; border-radius:5px; font-size:0.92em;">
                        ${ruleOptionsHtml}
                    </select>
                </div>
                <div id="tableCustomRuleSummary_${clubId}_${tableNo}" style="display:${customSummaryHtml ? 'block' : 'none'};">
                    ${customSummaryHtml}
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span style="font-size:0.86em; color:#aaa; font-weight:bold;">경기 유형:</span>
                        <select id="${matchTypeId}" style="background:#222; color:var(--accent); font-weight:bold; border:1px solid #555; padding:4px 8px; border-radius:4px; font-size:0.88em;">
                            <option value="official" selected>🏆 공식 랭킹전 (회원간)</option>
                            <option value="friendly">🤝 친선전 (게스트/연습)</option>
                        </select>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span style="font-size:0.86em; color:#ff9800; font-weight:bold;">⏱️ 샷클락:</span>
                        <select id="${timerId}" style="background:#222; color:#ff9800; font-weight:bold; border:1px solid #555; padding:4px 8px; border-radius:4px; font-size:0.88em;">
                            <option value="0" ${defaultTimerVal === '0' ? 'selected' : ''}>미사용</option>
                            <option value="20" ${defaultTimerVal === '20' ? 'selected' : ''}>20초</option>
                            <option value="25" ${defaultTimerVal === '25' ? 'selected' : ''}>25초 (기본)</option>
                            <option value="30" ${defaultTimerVal === '30' ? 'selected' : ''}>30초</option>
                            <option value="40" ${defaultTimerVal === '40' ? 'selected' : ''}>40초</option>
                            ${extraTimerOptionHtml}
                        </select>
                    </div>
                </div>
            </div>
            <div style="font-size:0.8em; color:#94a3b8; margin:0 0 8px 2px;">
                💡 선수를 선택하지 않고 시작하면 <strong style="color:#00e676;">이전 마지막 대결 선수</strong>(최초 경기는 <strong style="color:#ffeb3b;">선수1·선수2</strong>)로 자동 시작됩니다.
            </div>
            <div id="tablePlayerSlots_${clubId}_${tableNo}">
                ${selectorsHtml}
            </div>
        </div>
        <button id="btnStartTableGame_${clubId}_${tableNo}" onclick="startClubManualGame('${escapeJsStr(clubName)}', ${tableNo}, '${validRule}', ${count})" style="width:100%; padding:14px; font-size:1.15em; font-weight:bold; border-radius:8px; background:var(--accent); color:#000; cursor:pointer;">🚀 점수판 시작하기</button>
    `;
}

function buildUserTableUI(clubName, tableNo, gameRule, players) {
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 1;
    const clubId = 'club-' + cleanClub.replace(/\s/g, '');
    const validRule = isKnownGameRule(gameRule) ? gameRule : '2p_4ball_1cushion';
    const attSet = typeof getClubAttendanceSet === 'function' ? getClubAttendanceSet(cleanClub) : new Set();
    const optionsHtml = buildPlayerOptionsHtml(buildSelectablePlayersForTable(cleanClub, players), attSet);

    const bodyHtml = buildTableGameSetupBodyHtml({
        clubName: cleanClub,
        clubId,
        tableNo: cleanTable,
        gameRule: validRule,
        optionsHtml,
        ruleSelectId: `userGameRuleSelect_${clubId}_${cleanTable}`,
        matchTypeId: `userMatchTypeSelect_${clubId}_${cleanTable}`,
        timerId: `userTimerSelect_${clubId}_${cleanTable}`
    });

    setTimeout(() => {
        startAssignedTournamentPolling(cleanClub, cleanTable);
    }, 50);

    return `
        <div class="card" style="border: 2px solid var(--accent); background:#1a1e24; max-width:650px; margin: 0 auto 20px auto;">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:15px;">
                <h2 style="margin:0; color:var(--accent);"><img src="/static/img/favicon.png" alt="" style="height:1.2em;vertical-align:middle;border-radius:4px;"> [${cleanClub}] ${cleanTable}번 당구대</h2>
                <span id="tableRuleBadge_${clubId}_${cleanTable}" style="background:var(--accent); color:#000; font-weight:bold; padding:3px 10px; border-radius:12px; font-size:0.85em;">${resolveGameRuleDisplayLabel(validRule)}</span>
            </div>
            ${bodyHtml}
        </div>
    `;
}

function toggleGuestInput(clubId, tableNo, idx) {
    const chk = document.getElementById(`chk_guest${idx}_${clubId}_${tableNo}`);
    const selBox = document.getElementById(`playerSelBox_${clubId}_${tableNo}_${idx}`);
    const guestBox = document.getElementById(`guestInputBox_${clubId}_${tableNo}_${idx}`);
    const matchTypeSel = document.getElementById(`matchType_${clubId}_${tableNo}`) || document.getElementById(`userMatchTypeSelect_${clubId}_${tableNo}`);
    if (!chk || !selBox || !guestBox) return;

    selBox.style.display = chk.checked ? 'none' : 'block';
    guestBox.style.display = chk.checked ? 'flex' : 'none';
    if (chk.checked && matchTypeSel) matchTypeSel.value = 'friendly';
}

function captureWaitingTableSelections(clubId, users) {
    const snapshot = {};
    (users || []).forEach(u => {
        const tNo = u.table_no;
        const ruleEl = document.getElementById(`adminGameRuleSelect_${clubId}_${tNo}`);
        const selectedRule = ruleEl ? ruleEl.value : (u.game_rule || '2p_4ball_1cushion');
        const players = captureTableSlotValues(clubId, tNo, 4);
        snapshot[tNo] = {
            gameRule: selectedRule,
            matchType: document.getElementById(`matchType_${clubId}_${tNo}`)?.value || 'official',
            timer: document.getElementById(`timerSelect_${clubId}_${tNo}`)?.value || '25',
            players
        };
    });
    return snapshot;
}

function restoreWaitingTableSelections(clubId, snapshot) {
    if (!snapshot) return;
    Object.entries(snapshot).forEach(([tNo, state]) => {
        const ruleEl = document.getElementById(`adminGameRuleSelect_${clubId}_${tNo}`);
        if (ruleEl && state.gameRule && ruleEl.value !== state.gameRule) {
            ruleEl.value = state.gameRule;
            onTableGameRuleChange(clubId, Number(tNo));
        }
        const typeEl = document.getElementById(`matchType_${clubId}_${tNo}`);
        const timerEl = document.getElementById(`timerSelect_${clubId}_${tNo}`);
        if (typeEl && state.matchType) typeEl.value = state.matchType;
        if (timerEl && state.timer) timerEl.value = state.timer;
        restoreTableSlotValues(clubId, tNo, state.players);
    });
}