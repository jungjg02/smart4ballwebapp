// static/js/fee/club_fee_modals_part02.js — club_fee_modals.js 분할본 (2/2, 원본 L365-L681)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function openMemberFeeModal (원본 L365-L405)
//   - function submitMemberFeesModal (원본 L407-L422)
//   - function toggleExternalAttendancePanel (원본 L424-L428)
//   - function filterExternalAttendancePlayers (원본 L430-L441)
//   - function buildExternalCandidateItemsHtml (원본 L443-L482)
//   - function getCombinedDateAttendees (원본 L488-L576)
//   - function copyTextToClipboardWithAlert (원본 L578-L588)
//   - function copyAttendanceList (원본 L590-L642)
//   - function copyUnpaidMembersReminder (원본 L644-L670)
//   - call Object.assign (원본 L673-L681)


function openMemberFeeModal(clubName) {
    const st = getClubAttendanceState(clubName);
    const clubDefault = Number(st.defaultFee ?? 10000);
    const clubPlayers = (cachedPlayers || []).filter(p => p.club === clubName);
    const safeClubJs = escapeJsStr(clubName);

    const rowsHtml = clubPlayers.length === 0
        ? '<p style="text-align:center; color:#888; padding:20px;">이 동호회에 등록된 회원이 없습니다.</p>'
        : clubPlayers.map((p, idx) => {
            const customVal = getMemberCustomFee(clubName, p.name);
            const isExempt = typeof getMemberFeeExempt === 'function' ? getMemberFeeExempt(clubName, p.name) : Boolean(Number(p.fee_exempt || 0));
            const formerList = Array.isArray(p.former_names) ? p.former_names.filter(Boolean) : [];
            const formerTag = formerList.length > 0
                ? `<span style="color:#a5b4fc; font-size:0.74em; margin-left:4px;">(구: ${escapeHtmlAttr(formerList.join(', '))})</span>`
                : '';
            const hint = isExempt ? `<span style="color:#38bdf8; font-size:0.78em; font-weight:bold;">회비면제</span>`
                : (customVal === null ? `<span style="color:#94a3b8; font-size:0.78em;">기본(${formatWon(clubDefault)})</span>`
                : `<span style="color:#ffeb3b; font-size:0.78em; font-weight:bold;">개별지정</span>`);
            return `
                <div class="att-row" style="padding:8px 10px;">
                    <div><span style="color:#64748b; font-size:0.82em;">${idx + 1}.</span> <strong style="color:#fff;">${escapeHtmlAttr(p.name)}</strong> <span style="color:var(--accent); font-size:0.84em;">(${p.handicap})</span>${formerTag} ${hint}</div>
                    <div style="display:flex; align-items:center; gap:5px;">
                        <label style="display:flex; align-items:center; gap:3px; font-size:0.82em; color:#38bdf8; font-weight:bold; cursor:pointer;">
                            <input type="checkbox" class="member-fee-exempt-checkbox" data-player-name="${escapeHtmlAttr(p.name)}" ${isExempt ? 'checked' : ''}
                                   onchange="this.closest('.att-row').querySelector('.member-fee-modal-input').disabled = this.checked"
                                   style="width:16px; height:16px; cursor:pointer;">회비면제
                        </label>
                        <input type="number" class="member-fee-modal-input" data-player-name="${escapeHtmlAttr(p.name)}" value="${customVal ?? ''}" min="0" step="1000" placeholder="기본 (${clubDefault.toLocaleString('ko-KR')})" ${isExempt ? 'disabled' : ''}
                               style="width:110px; background:#101419; color:#ffeb3b; border:1px solid #444; border-radius:5px; padding:4px 7px; text-align:right; font-weight:bold;">
                        <span style="font-size:0.8em; color:#aaa;">원</span>
                        <button type="button" onclick="this.parentElement.querySelector('.member-fee-modal-input').value=''" class="att-btn-sm" style="background:#1e293b; color:#94a3b8; border:1px solid #334155;">기본</button>
                    </div>
                </div>
            `;
        }).join('');

    openReusableModal('memberFeeModalOverlay', '#ffeb3b', `👤 [${clubName}] 회원별 1인 정기회비 개별 설정`, `
        <div style="background:#12161d; border:1px solid #2d333b; border-radius:8px; padding:9px 12px; margin-bottom:10px; font-size:0.84em; color:#cbd5e1;">
            동호회 1인 기본 정기회비: <strong style="color:#00e676;">${formatWon(clubDefault)}</strong> · 정모(정기모임) 시 적용 (동반 <strong>+1</strong> 배수 계산)<br>
            <span style="color:#38bdf8;">회비면제</span>를 체크하면 본인분은 면제되고 동반자분만 동호회 기본 회비가 부과됩니다. 기본 회비가 바뀌어도 면제는 유지됩니다.
        </div>
        <div style="max-height:360px; overflow-y:auto; background:#0d1117; border:1px solid #30363d; border-radius:8px; margin-bottom:12px;">${rowsHtml}</div>
        <div style="display:flex; gap:8px; justify-content:flex-end;">
            <button type="button" onclick="closeMemberFeeModal()" class="att-btn" style="background:#334155; color:#fff; padding:8px 15px;">취소</button>
            <button type="button" onclick="submitMemberFeesModal('${safeClubJs}')" class="att-btn" style="background:#ffeb3b; color:#000; padding:8px 18px;">개인별 회비 전체 저장 💾</button>
        </div>
    `, '600px');
}

function submitMemberFeesModal(clubName) {
    const feesMap = {};
    document.querySelectorAll('#memberFeeModalOverlay_body .member-fee-modal-input').forEach(inp => {
        const pName = inp.getAttribute('data-player-name');
        const raw = inp.value.trim();
        if (pName) feesMap[pName] = { default_fee: raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0), fee_exempt: false };
    });
    document.querySelectorAll('#memberFeeModalOverlay_body .member-fee-exempt-checkbox').forEach(chk => {
        const pName = chk.getAttribute('data-player-name');
        if (pName && feesMap[pName]) feesMap[pName].fee_exempt = Boolean(chk.checked);
    });
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/member_fees', {
        club_name: clubName, attendance_date: targetDate, fees: feesMap
    }, clubName, targetDate, false, (data) => {
        closeMemberFeeModal();
        if (typeof filterPlayersList === 'function') filterPlayersList();
        alert(`✅ [${clubName}] 회원 ${data.updated_count}명의 개인별 1인 정기회비 설정이 저장되었습니다.`);
    });
}

function toggleExternalAttendancePanel(clubName) {
    const st = getClubAttendanceState(clubName);
    st.externalPickerOpen = !st.externalPickerOpen;
    renderClubAttendanceSection(clubName);
}

function filterExternalAttendancePlayers(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const st = getClubAttendanceState(clubName);
    st.externalClubFilter = document.getElementById(`extClubFilter_${clubId}`)?.value || 'ALL';
    st.externalSearchKeyword = document.getElementById(`extSearchInput_${clubId}`)?.value || '';
    const listEl = document.getElementById(`extPlayersGrid_${clubId}`);
    if (listEl) {
        const prev = listEl.scrollTop;
        listEl.innerHTML = buildExternalCandidateItemsHtml(clubName, st);
        listEl.scrollTop = prev;
    }
}

function buildExternalCandidateItemsHtml(clubName, st) {
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const attArr = st.dailyRecords[targetDate] || [];
    const attSet = new Set(attArr);
    const dayDetails = st.dailyDetails[targetDate] || {};
    const attPidSet = new Set();
    Object.values(dayDetails).forEach(info => {
        if (info && info.player_id !== null && info.player_id !== undefined) {
            attPidSet.add(Number(info.player_id));
        }
    });

    const keyword = (st.externalSearchKeyword || '').trim().toLowerCase();
    const safeClubJs = escapeJsStr(clubName);
    const candidates = (cachedPlayers || []).filter(p => {
        const origin = p.club || '소속없음';
        if (origin === clubName) return false;
        if (st.externalClubFilter !== 'ALL' && origin !== st.externalClubFilter) return false;
        if (!keyword) return true;
        const nameHit = (p.name || '').toLowerCase().includes(keyword);
        const formerHit = Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').toLowerCase().includes(keyword));
        return nameHit || formerHit;
    });
    if (candidates.length === 0) return '<div style="grid-column:1/-1; text-align:center; color:#64748b; font-size:0.84em; padding:12px;">조건에 맞는 외부·타동호회 등록 선수가 없습니다.</div>';

    return candidates.map(p => {
        const isAdded = attSet.has(p.name) || (p.id != null && attPidSet.has(Number(p.id)));
        const origin = p.club || '소속없음';
        const pidArg = p.id != null ? p.id : 'null';
        return `
            <div onclick="toggleClubAttendance('${safeClubJs}', '${escapeJsStr(p.name)}', ${pidArg})" class="att-chip" style="background:${isAdded ? '#231c2e' : '#161b22'}; border:1.5px solid ${isAdded ? '#a855f7' : '#30363d'};">
                <div style="min-width:0;">
                    <div><strong style="color:#fff; font-size:0.88em;">${escapeHtmlAttr(p.name)}</strong> <span style="color:var(--accent); font-size:0.78em; font-weight:bold;">(${p.handicap})</span></div>
                    <span style="font-size:0.74em; color:${origin === '소속없음' ? '#94a3b8' : '#f59e0b'};">[${escapeHtmlAttr(origin)}]</span>
                </div>
                <span class="att-badge" style="background:${isAdded ? '#a855f7' : '#1e293b'}; color:${isAdded ? '#fff' : '#38bdf8'};">${isAdded ? '✓ 추가됨' : '+ 추가'}</span>
            </div>
        `;
    }).join('');
}

// =========================================================================
// 4. 고유번호(player_id) 기반 통합 참석자 목록 & 단톡방 정산 / 미납 안내 복사
// =========================================================================

function getCombinedDateAttendees(clubName, selectedDate) {
    const st = getClubAttendanceState(clubName);
    const attArr = st.dailyRecords[selectedDate] || [];
    const attSet = new Set(attArr);
    const dayDetails = st.dailyDetails[selectedDate] || {};

    const recNameByPid = new Map();
    attArr.forEach(recName => {
        const info = dayDetails[recName];
        if (info && info.player_id !== null && info.player_id !== undefined) {
            const numPid = Number(info.player_id);
            if (!recNameByPid.has(numPid)) {
                recNameByPid.set(numPid, recName);
            }
        }
    });

    const clubMembers = (cachedPlayers || []).filter(p => p.club === clubName);
    const matchedRecNames = new Set();
    const attendingMembers = [];

    clubMembers.forEach(m => {
        let recordedName = null;
        if (m.id !== null && m.id !== undefined && recNameByPid.has(Number(m.id))) {
            recordedName = recNameByPid.get(Number(m.id));
        } else if (attSet.has(m.name)) {
            recordedName = m.name;
        }
        if (recordedName) {
            matchedRecNames.add(recordedName);
            attendingMembers.push({
                ...m,
                name: recordedName,
                recordedName: recordedName,
                currentName: m.name,
                isRenamed: recordedName !== m.name,
                isExternal: false
            });
        }
    });

    const playersById = new Map();
    (cachedPlayers || []).forEach(p => {
        if (p && p.id !== null && p.id !== undefined) {
            playersById.set(Number(p.id), p);
        }
    });

    const externalAttendees = attArr
        .filter(n => !matchedRecNames.has(n))
        .map(n => {
            const info = dayDetails[n];
            const recPid = (info && info.player_id !== null && info.player_id !== undefined) ? Number(info.player_id) : null;
            const found = (recPid !== null && playersById.has(recPid))
                ? playersById.get(recPid)
                : (cachedPlayers || []).find(p => p.name === n);
            if (found) {
                return {
                    ...found,
                    name: n,
                    recordedName: n,
                    currentName: found.name,
                    isRenamed: n !== found.name,
                    isExternal: true
                };
            }
            const fallbackCur = info?.current_name || n;
            return {
                id: recPid,
                name: n,
                recordedName: n,
                currentName: fallbackCur,
                isRenamed: fallbackCur !== n,
                handicap: 100,
                club: '외부선수',
                is_playing: 0,
                default_fee: null,
                isExternal: true
            };
        });

    return {
        clubMembers,
        attendingMembers,
        externalAttendees,
        allAttending: [...attendingMembers, ...externalAttendees],
        recNameByPid
    };
}

function copyTextToClipboardWithAlert(text, msg) {
    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => alert(msg)).catch(() => alert('복사 실패. 브라우저 권한을 확인하세요.'));
    } else {
        const ta = Object.assign(document.createElement('textarea'), { value: text });
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); alert(msg); } catch { alert('복사 실패.'); }
        document.body.removeChild(ta);
    }
}

function copyAttendanceList(clubName) {
    const st = getClubAttendanceState(clubName);
    const attOn = Boolean(st.attendanceEnabled), feeOn = Boolean(st.feeEnabled);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const isRegularDay = typeof getDateFeeCollectFlag === 'function'
        ? getDateFeeCollectFlag(clubName, targetDate)
        : true;
    const effectiveFeeOn = feeOn && isRegularDay;

    const dayDetails = st.dailyDetails[targetDate] || {};
    const { allAttending } = getCombinedDateAttendees(clubName, targetDate);
    if (allAttending.length === 0) return alert(`[${targetDate}]에 등록된 인원이 없습니다.`);

    let totalPeople = 0, attendedCnt = 0, plannedCnt = 0, paidCnt = 0, paidSum = 0, transferSum = 0, cashSum = 0, sponsorSum = 0, unpaidCnt = 0, unpaidSum = 0;
    const rowsText = allAttending.map((p, idx) => {
        const curName = p.currentName || p.name;
        const effectiveDefault = isRegularDay ? getMemberEffectiveFee(clubName, curName) : 0;
        const info = dayDetails[p.name] || { attendance_status: 'attended', plus_count: 0, fee_paid: false, fee_amount: effectiveDefault, payment_method: '', paid_date: '', bank_name: '', payment_memo: '' };
        const isPlanned = info.attendance_status === 'planned';
        isPlanned ? plannedCnt++ : attendedCnt++;
        const plusCnt = Math.max(0, Number(info.plus_count || 0)), headcount = 1 + plusCnt;
        totalPeople += headcount;
        const amt = isRegularDay ? getMemberAttendanceDue(clubName, curName, info) : 0;
        const isExempt = Boolean(info.fee_exempt) || (typeof getMemberFeeExempt === 'function' && getMemberFeeExempt(clubName, curName));
        if (effectiveFeeOn) {
            if (info.fee_paid) { paidCnt++; paidSum += amt; info.payment_method === 'transfer' ? (transferSum += amt) : (info.payment_method === 'sponsor' ? (sponsorSum += amt) : (cashSum += amt)); }
            else if (amt > 0) { unpaidCnt++; unpaidSum += amt; }
        }

        let feeTag = '';
        if (effectiveFeeOn) {
            if (!info.fee_paid && amt === 0 && isExempt) feeTag = ` - 회비면제`;
            else if (!info.fee_paid) feeTag = ` - ❌미납(${formatWon(amt)})${isExempt ? '(동반자분)' : ''}`;
            else {
                const sub = [info.payment_method === 'transfer' && info.bank_name, info.paid_date && info.paid_date !== targetDate && `${info.paid_date.slice(5)} 입금`, info.payment_memo].filter(Boolean).join(', ');
                feeTag = ` - ${info.payment_method === 'transfer' ? '🏦계좌이체' : (info.payment_method === 'sponsor' ? '🎁물품후원' : '💵현장현금')}(${formatWon(amt)}${sub ? ' · ' + sub : ''})`;
            }
        }
        const displayName = p.isRenamed ? `${p.name}(현:${curName})` : p.name;
        const monthCnt = st.monthlyPlayerCounts[curName] ?? st.monthlyPlayerCounts[p.name] ?? 0;
        return `${idx + 1}. ${attOn ? (isPlanned ? '[📅참석예정] ' : '[✅출석] ') : ''}${displayName}${plusCnt > 0 ? `+${plusCnt}(총${headcount}인)` : ''}${p.isExternal ? ` [${p.club || '소속없음'}]` : ''} (${p.handicap}점${attOn ? ` / 월 ${monthCnt}회` : ''})${feeTag}`;
    });

    const meetingPrefix = isRegularDay ? '정기모임' : '일반모임';
    const title = (attOn && effectiveFeeOn) ? '출석·예정 및 회비 정산' : (attOn ? '출석 및 참석 예정 명단' : '회비 수납 정산');
    let text = `[${clubName}] ${meetingPrefix} ${title} (${targetDate})\n`;
    text += attOn ? `등록 인원: ${allAttending.length}명${plannedCnt > 0 ? ` (출석 ${attendedCnt}명 / 예정 ${plannedCnt}명)` : ''} · 동반 포함 총 ${totalPeople}명\n` : `정산 인원: ${allAttending.length}팀 (총 ${totalPeople}명)\n`;
    text += `--------------------------\n${rowsText.join('\n')}\n`;
    if (effectiveFeeOn) {
        text += `--------------------------\n💰 정기회비 수납: ${paidCnt}팀 / 총 ${formatWon(paidSum)}\n   └ 🏦 계좌이체: ${formatWon(transferSum)} / 💵 현장현금: ${formatWon(cashSum)}${sponsorSum > 0 ? ` / 🎁 물품후원: ${formatWon(sponsorSum)}` : ''}\n`;
        if (unpaidCnt > 0) text += `⚠️ 미납 인원: ${unpaidCnt}팀 (${formatWon(unpaidSum)})\n`;
        text += `📅 ${st.currentMonth} 월 누적 수납: ${formatWon(st.monthlyFeeTotal)}`;
    }
    copyTextToClipboardWithAlert(text, `✅ [${targetDate}] ${meetingPrefix} 명단이 클립보드에 복사되었습니다.`);
}

function copyUnpaidMembersReminder(clubName) {
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const isRegularDay = typeof getDateFeeCollectFlag === 'function'
        ? getDateFeeCollectFlag(clubName, targetDate)
        : true;
    if (!isRegularDay) {
        return alert('일반모임에서는 회비를 걷지 않습니다.');
    }

    const dayDetails = st.dailyDetails[targetDate] || {};
    const unpaidList = getCombinedDateAttendees(clubName, targetDate).allAttending.filter(p => {
        const info = dayDetails[p.name];
        if (!info || info.fee_paid) return false;
        // 면제 회원 본인분은 미납 안내에서 제외, 동반자분만 안내 대상
        return getMemberAttendanceDue(clubName, p.currentName || p.name, info) > 0;
    });
    if (unpaidList.length === 0) return alert(`[${targetDate}]에는 미납 회원이 없습니다.`);

    let unpaidSum = 0;
    const lines = unpaidList.map((p, idx) => {
        const curName = p.currentName || p.name;
        const info = dayDetails[p.name] || { plus_count: 0 };
        const headcount = 1 + Math.max(0, Number(info.plus_count || 0));
        const amt = getMemberAttendanceDue(clubName, curName, info);
        unpaidSum += amt;
        const displayName = p.isRenamed ? `${p.name}(현:${curName})` : p.name;
        return `${idx + 1}. ${displayName}${headcount > 1 ? `+${headcount - 1}(총${headcount}인)` : ''} : ${formatWon(amt)}`;
    });
    const text = `📢 [${clubName}] 정기모임 회비 미납 안내 (${targetDate})\n미납 인원: ${unpaidList.length}팀 / 합계 ${formatWon(unpaidSum)}\n--------------------------\n${lines.join('\n')}\n--------------------------\n입금 후 말씀해 주시면 확인 처리해 드리겠습니다!`;
    copyTextToClipboardWithAlert(text, `✅ [${targetDate}] 미납자 안내(${unpaidList.length}팀)가 클립보드에 복사되었습니다.`);
}

// 전역 바인딩
Object.assign(window, {
    ensureAttendanceStyles, formatWon, escapeHtmlAttr, openReusableModal,
    togglePayDetailCalendar, changePayDetailCalendarMonth, selectPayDetailCalendarDate, renderPayDetailCalendar,
    openPaymentDetailModal, closePaymentDetailModal, selectPaymentDetailMethod,
    submitPaymentDetailModal, setPaymentDetailUnpaid, toggleMemberPaymentMethod, toggleMemberAttendanceFee,
    openMemberFeeModal, closeMemberFeeModal, submitMemberFeesModal,
    toggleExternalAttendancePanel, filterExternalAttendancePlayers, buildExternalCandidateItemsHtml,
    getCombinedDateAttendees, copyTextToClipboardWithAlert, copyAttendanceList, copyUnpaidMembersReminder
});