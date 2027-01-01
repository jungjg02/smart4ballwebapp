// static/js/club/club_attendance_part03.js — club_attendance.js 분할본 (3/3, 원본 L510-L849)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function renderClubAttendanceSection (원본 L510-L835)
//   - call Object.assign (원본 L838-L849)


function renderClubAttendanceSection(clubName) {
    ensureAttendanceStyles();
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`attendanceSection_${clubId}`);
    if (!container) return;

    const st = getClubAttendanceState(clubName);
    const attOn = Boolean(st.attendanceEnabled), feeOn = Boolean(st.feeEnabled);
    if (container.parentElement?.classList.contains('card')) {
        container.parentElement.style.display = (!attOn && !feeOn) ? 'none' : '';
    }
    if (!attOn && !feeOn) { container.innerHTML = ''; return; }

    const activeEl = document.activeElement;
    if (activeEl && container.contains(activeEl) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName)) return;
    const sponsorPhotoEl = document.getElementById(`sponsorPhotoInput_${clubId}`);
    if (st.sponsorFormDirty && sponsorPhotoEl && sponsorPhotoEl.files && sponsorPhotoEl.files.length) return;
    if (st.sponsorFormDirty && st.sponsorFormDate === (st.selectedDate || getTodayDatePrefix()) && document.getElementById(`sponsorNameInput_${clubId}`)) return;

    const prevChipsScroll = document.getElementById(`attMemberChipsGrid_${clubId}`)?.scrollTop || 0;
    const prevFeeListScroll = document.getElementById(`attFeeListScroll_${clubId}`)?.scrollTop || 0;
    const prevExtGridScroll = document.getElementById(`extPlayersGrid_${clubId}`)?.scrollTop || 0;

    const todayStr = getTodayDatePrefix(), selectedDate = st.selectedDate || todayStr;
    const isToday = selectedDate === todayStr, isFuture = selectedDate > todayStr;
    const isRegularDay = getDateRegularMeetingFlag(clubName, selectedDate);
    const currentNote = getDateMeetingNote(clubName, selectedDate);
    const currentReview = (st.dailyMeetingReviews || {})[selectedDate] || st.meetingReview || '';
    const feeCollectDay = getDateFeeCollectFlag(clubName, selectedDate);
    const effectiveFeeOn = feeOn && feeCollectDay;

    const attSet = new Set(st.dailyRecords[selectedDate] || []), dayDetails = st.dailyDetails[selectedDate] || {};
    const { clubMembers, externalAttendees, allAttending, recNameByPid } = getCombinedDateAttendees(clubName, selectedDate);
    const safeClubJs = escapeJsStr(clubName);
    const sponsorNameOptions = [...new Set([
        ...Object.values(st.dailySponsorships || {}).flat().map(s => s.player_name),
        ...clubMembers.map(p => p.currentName || p.name)
    ].filter(Boolean))];
    const sponsorOptionsHtml = sponsorNameOptions.map(n => `<option value="${escapeHtmlAttr(n)}"></option>`).join('');

    const activeNames = new Set();
    const activePids = new Set();
    if (isToday && attOn) {
        (cachedClubLiveTablesMap[clubName] || []).forEach(t => {
            if (t.status === 'playing') {
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name, t.p5_name, t.p6_name].forEach(n => n?.trim() && activeNames.add(n.trim()));
                [t.p1_id, t.p2_id, t.p3_id, t.p4_id, t.p5_id, t.p6_id].forEach(pid => { if (pid !== null && pid !== undefined) activePids.add(Number(pid)); });
            }
        });
    }

    const playedCountMap = {};
    const playedCountByPid = {};
    (cachedClubMatchesMap[clubName] || []).filter(m => (m.played_at || '').startsWith(selectedDate)).forEach(m => {
        if (m.p1_name) playedCountMap[m.p1_name] = (playedCountMap[m.p1_name] || 0) + 1;
        if (m.p2_name) playedCountMap[m.p2_name] = (playedCountMap[m.p2_name] || 0) + 1;
        if (m.p1_id != null) playedCountByPid[Number(m.p1_id)] = (playedCountByPid[Number(m.p1_id)] || 0) + 1;
        if (m.p2_id != null) playedCountByPid[Number(m.p2_id)] = (playedCountByPid[Number(m.p2_id)] || 0) + 1;
        if (Array.isArray(m.extra_participant_ids)) {
            m.extra_participant_ids.forEach(eid => {
                if (eid != null) playedCountByPid[Number(eid)] = (playedCountByPid[Number(eid)] || 0) + 1;
            });
        }
    });

    let totalHeadcount = 0, attendedCnt = 0, plannedCnt = 0, waitingCnt = 0, playingCnt = 0;
    let paidSum = 0, transferSum = 0, cashSum = 0, sponsorSum = 0, unpaidSum = 0;
    const paidList = [], unpaidList = [];

    allAttending.forEach(p => {
        const curName = p.currentName || p.name;
        const effFee = feeCollectDay ? getMemberEffectiveFee(clubName, curName) : 0;
        const info = dayDetails[p.name] || { attendance_status: isFuture ? 'planned' : 'attended', plus_count: 0, fee_paid: false, fee_amount: effFee, payment_method: '' };
        const isPlanned = info.attendance_status === 'planned';
        const isBusyNow = Boolean(p.is_playing || activeNames.has(p.name) || activeNames.has(curName) || (p.id != null && activePids.has(Number(p.id))));
        if (isPlanned) plannedCnt++;
        else { attendedCnt++; if (isToday) isBusyNow ? playingCnt++ : waitingCnt++; }
        const headcnt = 1 + Math.max(0, Number(info.plus_count || 0));
        totalHeadcount += headcnt;
        const amt = feeCollectDay ? getMemberAttendanceDue(clubName, curName, info) : 0;
        if (effectiveFeeOn) {
            if (info.fee_paid) { paidList.push(p); paidSum += amt; info.payment_method === 'transfer' ? (transferSum += amt) : (info.payment_method === 'sponsor' ? (sponsorSum += amt) : (cashSum += amt)); }
            else if (amt > 0) { unpaidList.push(p); unpaidSum += amt; }
            // 면제 회원 본인분(부과 0원)은 납부도 미납도 아니다
        }
    });

    const chipsHtml = clubMembers.length === 0
        ? '<p style="color:#888; font-size:0.88em; margin:0;">등록된 소속 회원이 없습니다.</p>'
        : clubMembers.map(p => {
            const matchedRecName = (p.id != null && recNameByPid && recNameByPid.has(Number(p.id)))
                ? recNameByPid.get(Number(p.id))
                : (attSet.has(p.name) ? p.name : null);
            const isChecked = Boolean(matchedRecName);
            const toggleName = matchedRecName || p.name;
            const pidArg = p.id != null ? p.id : 'null';

            const customFee = getMemberCustomFee(clubName, p.name);
            const info = (matchedRecName ? dayDetails[matchedRecName] : null) || { attendance_status: isFuture ? 'planned' : 'attended', plus_count: 0, fee_paid: false, payment_method: '', bank_name: '' };
            const isPlanned = info.attendance_status === 'planned';
            const isBusy = isToday && attOn && !isPlanned && Boolean(p.is_playing || activeNames.has(p.name) || (matchedRecName && activeNames.has(matchedRecName)) || (p.id != null && activePids.has(Number(p.id))));
            const plusCnt = Math.max(0, Number(info.plus_count || 0));

            let bg = '#1a1e24', border = '#3a3f47', statusTag = '';
            if (isChecked) {
                if (!attOn) { bg = '#1b2620'; border = '#10b981'; statusTag = '<span class="att-badge" style="background:#10b981; color:#000;">대상</span>'; }
                else if (isBusy) { bg = '#1b2e22'; border = '#00e676'; statusTag = '<span class="att-badge" style="background:#00e676; color:#000;">경기중</span>'; }
                else if (isPlanned) { bg = '#231736'; border = '#a855f7'; statusTag = '<span class="att-badge" style="background:#a855f7; color:#fff;">📅 예정</span>'; }
                else { bg = '#162738'; border = '#38bdf8'; statusTag = `<span class="att-badge" style="background:${isToday ? '#38bdf8' : '#0ea5e9'}; color:${isToday ? '#000' : '#fff'};">${isToday ? '출석·대기' : '출석완료'}</span>`; }
            }
            const chipExempt = getMemberFeeExempt(clubName, p.name);
            const chipDue = getMemberAttendanceDue(clubName, p.name, info);
            const feeTag = (effectiveFeeOn && isChecked) ? (!info.fee_paid ? (chipDue > 0 ? '<span class="att-badge" style="background:rgba(255,82,82,0.18); color:#ff8a80; border:1px solid #ff5252;">미납</span>' : '<span class="att-badge" style="background:rgba(56,189,248,0.18); color:#38bdf8; border:1px solid #38bdf8;">면제</span>')
                : (info.payment_method === 'transfer' ? `<span class="att-badge" style="background:rgba(56,189,248,0.22); color:#38bdf8; border:1px solid #38bdf8;">이체${info.bank_name ? `(${info.bank_name.replace('은행', '')})` : ''}</span>`
                : (info.payment_method === 'sponsor' ? '<span class="att-badge" style="background:rgba(251,191,36,0.2); color:#fde047; border:1px solid #f59e0b;">🎁물품후원</span>'
                : '<span class="att-badge" style="background:rgba(0,230,118,0.2); color:#00e676; border:1px solid #00e676;">현금</span>'))) : '';
            const oldRecTag = (isChecked && matchedRecName !== p.name)
                ? `<span class="att-badge" style="background:rgba(165,180,252,0.18); color:#a5b4fc; border:1px solid #6366f1;" title="당일 기록된 이전 이름">구:${escapeHtmlAttr(matchedRecName)}</span>`
                : '';

            return `
                <div onclick="toggleClubAttendance('${safeClubJs}', '${escapeJsStr(toggleName)}', ${pidArg})" class="att-chip" style="background:${bg}; border:1.5px solid ${border};">
                    <div style="display:flex; align-items:center; gap:5px; min-width:0;">
                        <input type="checkbox" ${isChecked ? 'checked' : ''} onclick="event.stopPropagation(); toggleClubAttendance('${safeClubJs}', '${escapeJsStr(toggleName)}', ${pidArg})" style="cursor:pointer; width:15px; height:15px;">
                        <strong style="color:${isChecked ? '#fff' : '#ccc'}; font-size:0.9em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtmlAttr(p.name)}</strong>
                        <span style="color:var(--accent); font-size:0.78em; font-weight:bold;">(${p.handicap})</span>
                        ${oldRecTag}
                        ${isChecked && plusCnt > 0 ? `<span class="att-badge" style="background:#312e81; color:#c7d2fe; border:1px solid #6366f1;">+${plusCnt}</span>` : ''}
                    </div>
                    <div style="display:flex; align-items:center; gap:3px; flex-shrink:0;">
                        ${effectiveFeeOn && chipExempt ? '<span style="font-size:0.68em; color:#38bdf8;">면제</span>' : (effectiveFeeOn && customFee !== null ? `<span style="font-size:0.68em; color:#ffeb3b;">${Number(customFee) % 10000 === 0 ? `${Number(customFee) / 10000}만` : `${(Number(customFee) / 1000).toFixed(0)}천`}</span>` : '')}
                        ${attOn ? `<span style="font-size:0.71em; color:#94a3b8;">월${st.monthlyPlayerCounts[p.name] || 0}회</span>` : ''}
                        ${feeTag}${statusTag}
                    </div>
                </div>
            `;
        }).join('');

    const clubOptions = Array.from(new Set(['ALL', '소속없음', ...(cachedClubs || []).filter(c => c.name !== clubName).map(c => c.name)]));
    const externalPickerHtml = st.externalPickerOpen ? `
        <div style="margin-top:8px; background:#12151e; border:1.5px solid #a855f7; border-radius:8px; padding:10px;">
            <div class="att-bar">
                <strong style="color:#d8b4fe; font-size:0.88em;">🌐 외부·타동호회 선수 추가 (${selectedDate})</strong>
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    <select id="extClubFilter_${clubId}" onchange="filterExternalAttendancePlayers('${safeClubJs}')" style="background:#1c2128; color:#ffeb3b; border:1px solid #444; border-radius:4px; padding:3px 7px; font-size:0.8em; font-weight:bold;">
                        ${clubOptions.map(o => `<option value="${o}" ${st.externalClubFilter === o ? 'selected' : ''}>${o === 'ALL' ? '전체 외부·타동호회' : o}</option>`).join('')}
                    </select>
                    <input type="text" id="extSearchInput_${clubId}" value="${escapeHtmlAttr(st.externalSearchKeyword || '')}" oninput="filterExternalAttendancePlayers('${safeClubJs}')" placeholder="이름 검색..." style="width:120px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:4px; padding:3px 7px; font-size:0.8em;">
                    <button type="button" onclick="toggleExternalAttendancePanel('${safeClubJs}')" class="att-btn-sm" style="background:#334155; color:#ccc; border:none;">닫기</button>
                </div>
            </div>
            <div id="extPlayersGrid_${clubId}" class="att-chips-grid" style="max-height:165px;">${buildExternalCandidateItemsHtml(clubName, st)}</div>
        </div>
    ` : '';

    let attendanceListHtml = '';
    if (allAttending.length > 0) {
        const activeTab = effectiveFeeOn && ['ALL', 'PAID', 'UNPAID'].includes(st.feeFilterTab) ? st.feeFilterTab : 'ALL';
        const displayed = activeTab === 'PAID' ? paidList : (activeTab === 'UNPAID' ? unpaidList : allAttending);
        const rowsHtml = displayed.length === 0
            ? `<div style="padding:18px; text-align:center; color:#94a3b8; font-size:0.86em;">${activeTab === 'UNPAID' ? '🎉 미납 회원이 없습니다!' : '아직 입금 완료된 회원이 없습니다.'}</div>`
            : displayed.map((p, idx) => {
                const curName = p.currentName || p.name;
                const pidArg = (p.id !== null && p.id !== undefined) ? p.id : 'null';
                const effFee = feeCollectDay ? getMemberEffectiveFee(clubName, curName) : 0;
                const customFee = getMemberCustomFee(clubName, curName);
                const info = dayDetails[p.name] || { attendance_status: isFuture ? 'planned' : 'attended', plus_count: 0, fee_paid: false, fee_amount: effFee, payment_method: '', paid_date: '', bank_name: '', payment_memo: '' };
                const isPlanned = info.attendance_status === 'planned';
                const isBusy = isToday && attOn && !isPlanned && Boolean(p.is_playing || activeNames.has(p.name) || activeNames.has(curName) || (p.id != null && activePids.has(Number(p.id))));
                const plusCnt = Math.max(0, Number(info.plus_count || 0)), headcount = 1 + plusCnt;
                const isPaid = Boolean(info.fee_paid), isTransfer = isPaid && info.payment_method === 'transfer', isSponsor = isPaid && info.payment_method === 'sponsor', isCash = isPaid && info.payment_method !== 'transfer' && info.payment_method !== 'sponsor';
                const rowExempt = Boolean(info.fee_exempt) || getMemberFeeExempt(clubName, curName);
                const feeAmt = getMemberAttendanceDue(clubName, curName, info), feeInputId = `feeAmtInput_${clubId}_${activeTab}_${idx}`;

                const monthCnt = st.monthlyPlayerCounts[curName] ?? st.monthlyPlayerCounts[p.name] ?? 0;
                const dayPlayedCnt = (p.id != null && playedCountByPid[Number(p.id)] !== undefined)
                    ? playedCountByPid[Number(p.id)]
                    : (playedCountMap[p.name] || playedCountMap[curName] || 0);

                const renamedBadge = p.isRenamed
                    ? `<span class="att-badge" style="background:rgba(165,180,252,0.18); color:#a5b4fc; border:1px solid #6366f1;" title="현재 변경된 회원명">현:${escapeHtmlAttr(curName)}</span>`
                    : '';
                const statusBadge = !attOn ? '' : (isPlanned ? '<span class="att-badge" style="background:rgba(168,85,247,0.22); color:#d8b4fe; border:1px solid #a855f7;">📅 예정</span>'
                    : `<span style="color:${isBusy ? '#00e676' : '#38bdf8'}; font-size:0.8em; font-weight:bold;">[${isToday ? (isBusy ? '경기중' : '출석·대기') : '출석'}]</span>`);
                const confirmBtn = (!attOn || isFuture) ? '' : (isPlanned
                    ? `<button type="button" onclick="toggleMemberAttendanceStatus('${safeClubJs}', '${escapeJsStr(p.name)}', 'attended', ${pidArg})" class="att-btn-sm" style="background:#00e676; color:#000; border:none;">✅ 출석확인</button>`
                    : `<button type="button" onclick="toggleMemberAttendanceStatus('${safeClubJs}', '${escapeJsStr(p.name)}', 'planned', ${pidArg})" class="att-btn-sm" style="background:#1e293b; color:#94a3b8; border:1px solid #334155; font-size:0.71em;">예정전환</button>`);
                const detailBadge = (effectiveFeeOn && isPaid) ? `<span onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', '${isTransfer ? 'transfer' : (isSponsor ? 'sponsor' : 'cash')}', '${feeInputId}')" style="cursor:pointer; background:#111827; color:${isTransfer ? '#7dd3fc' : (isSponsor ? '#fde047' : '#6ee7b7')}; border:1px solid ${isTransfer ? '#0284c7' : (isSponsor ? '#f59e0b' : '#059669')}; font-size:0.73em; padding:1px 6px; border-radius:4px;">${[isTransfer && info.bank_name && `🏦${info.bank_name}`, info.paid_date?.slice(5), info.payment_memo].filter(Boolean).join(' · ') || '세부내역'}</span>` : '';

                return `
                    <div class="att-row">
                        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                            <span style="color:#64748b; font-size:0.82em;">${idx + 1}.</span>${statusBadge}<strong style="color:#fff;">${escapeHtmlAttr(p.name)}</strong>${renamedBadge}
                            <select onchange="updateMemberPlusCount('${safeClubJs}', '${escapeJsStr(p.name)}', this.value, ${pidArg})" style="background:${plusCnt > 0 ? '#312e81' : '#161b22'}; color:${plusCnt > 0 ? '#c7d2fe' : '#94a3b8'}; border:1px solid ${plusCnt > 0 ? '#6366f1' : '#30363d'}; border-radius:4px; padding:1px 4px; font-size:0.76em; font-weight:bold;">
                                ${[0, 1, 2, 3].map(n => `<option value="${n}" ${plusCnt === n ? 'selected' : ''}>${n === 0 ? '본인(1명)' : `+${n} (총${n + 1}명)`}</option>`).join('')}
                            </select>
                            <small style="color:#94a3b8;">(${p.handicap})</small>
                            ${p.isExternal ? `<span class="att-badge" style="background:rgba(168,85,247,0.22); color:#d8b4fe; border:1px solid #a855f7;">외부·${escapeHtmlAttr(p.club || '소속없음')}</span>` : ''}
                            ${effectiveFeeOn && rowExempt ? '<span class="att-badge" style="background:rgba(56,189,248,0.18); color:#38bdf8; border:1px solid #38bdf8;">회비면제</span>' : (effectiveFeeOn && !p.isExternal && customFee !== null ? `<span style="font-size:0.73em; color:#ffeb3b;">[개인1인:${formatWon(customFee)}]</span>` : '')}
                            ${detailBadge}
                            ${attOn ? `<span style="color:#64748b; font-size:0.75em;">· 당일 ${dayPlayedCnt}게임 · 월${monthCnt}회</span>` : ''}
                        </div>
                        <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
                            ${confirmBtn}
                            ${effectiveFeeOn ? `
                                <div class="att-input-box">
                                    <input type="number" id="${feeInputId}" value="${feeAmt}" min="0" step="1000" onchange="updateMemberAttendanceFeeAmount('${safeClubJs}', '${escapeJsStr(p.name)}', this.value, ${pidArg})" onkeydown="if(event.key==='Enter')this.blur();"
                                           style="width:66px; background:transparent; border:none; color:${isPaid ? (isTransfer ? '#38bdf8' : '#00e676') : '#ffeb3b'}; font-weight:bold; font-size:0.84em; text-align:right; padding:2px;">
                                    <span style="font-size:0.78em; color:#888;">원</span>
                                </div>
                                ${!p.isExternal && !rowExempt ? `<button type="button" onclick="saveMemberDefaultFeeFromRow('${safeClubJs}', '${escapeJsStr(p.name)}', '${feeInputId}', '${escapeJsStr(curName)}')" class="att-btn-sm" style="background:#1e293b; color:#cbd5e1; border:1px solid #334155; font-size:0.72em;">💾기본</button>` : ''}
                                <button type="button" onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', 'transfer', '${feeInputId}')" class="att-btn-sm" style="${isTransfer ? 'background:#0284c7; color:#fff; border:1px solid #38bdf8;' : 'background:#161b22; color:#7dd3fc; border:1px solid #2d3748; opacity:0.78;'}">🏦이체</button>
                                <button type="button" onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', 'cash', '${feeInputId}')" class="att-btn-sm" style="${isCash ? 'background:#00e676; color:#000; border:1px solid #00e676;' : 'background:#161b22; color:#86efac; border:1px solid #2d3748; opacity:0.78;'}">💵현금</button>
                                <button type="button" onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', 'sponsor', '${feeInputId}')" class="att-btn-sm" style="${isSponsor ? 'background:#f59e0b; color:#000; border:1px solid #fbbf24;' : 'background:#161b22; color:#fde047; border:1px solid #2d3748; opacity:0.78;'}">🎁물품후원</button>
                                ${!isPaid && feeAmt > 0 ? '<span style="color:#ff8a80; font-size:0.74em; font-weight:bold;">미납</span>' : ''}
                            ` : ''}
                            ${p.isExternal ? `<button type="button" onclick="toggleClubAttendance('${safeClubJs}', '${escapeJsStr(p.name)}', ${pidArg})" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d;">✕</button>` : ''}
                        </div>
                    </div>
                `;
            }).join('');

        const noteInListTitle = currentNote ? ` [${escapeHtmlAttr(currentNote)}]` : '';
        const listTitle = `${(attOn && effectiveFeeOn) ? `📋 ${selectedDate}${noteInListTitle} 정기모임 출석·예정 및 회비 내역` : (attOn ? `📋 ${selectedDate}${noteInListTitle} ${isRegularDay ? '정기모임' : '일반모임'} 출석 및 참석 예정 명단` : `💰 ${selectedDate}${noteInListTitle} 회비 정산 내역`)} (${allAttending.length}명${attOn && plannedCnt > 0 ? ` · 출석 ${attendedCnt}/예정 ${plannedCnt}` : ''}${externalAttendees.length > 0 ? ` · 외부 ${externalAttendees.length}명` : ''}${totalHeadcount > allAttending.length ? ` · 총 ${totalHeadcount}인` : ''})`;

        attendanceListHtml = `
            <div class="att-box">
                <div class="att-bar" style="border-bottom:1px solid #30363d; padding-bottom:7px;">
                    <strong style="color:#fff; font-size:0.92em;">${listTitle}</strong>
                    <div style="display:flex; gap:4px; flex-wrap:wrap;">
                        ${attOn && plannedCnt > 0 && !isFuture ? `<button type="button" onclick="confirmAllPlannedAttendance('${safeClubJs}')" class="att-btn-sm" style="background:#a855f7; color:#fff; border:none;">✅ 예정자 일괄 출석(${plannedCnt})</button>` : ''}
                        ${effectiveFeeOn ? `
                            <button type="button" onclick="bulkUpdateAttendanceFee('${safeClubJs}', true, 'transfer')" class="att-btn-sm" style="background:#0284c7; color:#fff; border:none;">🏦 일괄 이체</button>
                            <button type="button" onclick="bulkUpdateAttendanceFee('${safeClubJs}', true, 'cash')" class="att-btn-sm" style="background:#059669; color:#fff; border:none;">💵 일괄 현금</button>
                            <button type="button" onclick="bulkUpdateAttendanceFee('${safeClubJs}', false, '')" class="att-btn-sm" style="background:#334155; color:#ccc; border:none;">전체 미납</button>
                            ${activeTab === 'UNPAID' && unpaidList.length > 0 ? `<button type="button" onclick="copyUnpaidMembersReminder('${safeClubJs}')" class="att-btn-sm" style="background:#e11d48; color:#fff; border:none;">📢 미납 안내 복사</button>` : ''}
                        ` : ''}
                        <button type="button" onclick="copyAttendanceList('${safeClubJs}')" class="att-btn-sm" style="background:#2196F3; color:#fff; border:none;">📋 카톡 복사</button>
                    </div>
                </div>
                ${effectiveFeeOn ? `
                    <div class="att-tabs">
                        <button type="button" onclick="setAttendanceFeeTab('${safeClubJs}', 'ALL')" class="att-tab" style="${activeTab === 'ALL' ? 'background:#2563eb; color:#fff; border:1.5px solid #60a5fa;' : 'background:#161b22; color:#94a3b8; border:1px solid #30363d;'}">📋 전체 (${allAttending.length}명)</button>
                        <button type="button" onclick="setAttendanceFeeTab('${safeClubJs}', 'PAID')" class="att-tab" style="${activeTab === 'PAID' ? 'background:#059669; color:#fff; border:1.5px solid #34d399;' : 'background:#161b22; color:#6ee7b7; border:1px solid #30363d;'}">✅ 입금완료 (${paidList.length}팀 · ${formatWon(paidSum)})</button>
                        <button type="button" onclick="setAttendanceFeeTab('${safeClubJs}', 'UNPAID')" class="att-tab" style="${activeTab === 'UNPAID' ? 'background:#dc2626; color:#fff; border:1.5px solid #f87171;' : 'background:#161b22; color:#fca5a5; border:1px solid #30363d;'}">❌ 미납 (${unpaidList.length}팀 · ${formatWon(unpaidSum)})</button>
                    </div>
                ` : ''}
                <div id="attFeeListScroll_${clubId}" style="max-height:245px; overflow-y:auto; font-size:0.88em; padding-right:4px;">${rowsHtml}</div>
                ${effectiveFeeOn ? `
                    <div style="margin-top:8px; padding-top:8px; border-top:1px solid #262c36; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; font-size:0.83em;">
                        <span>✅ 총 수납: <strong style="color:#00e676;">${paidList.length}팀 / ${formatWon(paidSum)}</strong> (<span style="color:#38bdf8;">🏦이체 ${formatWon(transferSum)}</span> · <span style="color:#86efac;">💵현금 ${formatWon(cashSum)}</span>${sponsorSum > 0 ? ` · <span style="color:#fde047;">🎁물품후원 ${formatWon(sponsorSum)}</span>` : ''})</span>
                        <span>❌ 미납: <strong style="color:${unpaidList.length > 0 ? '#ff8a80' : '#94a3b8'};">${unpaidList.length}팀 (${formatWon(unpaidSum)})</strong></span>
                    </div>
                ` : ''}
            </div>
        `;
    } else {
        attendanceListHtml = `<div class="att-box" style="border-style:dashed; padding:14px; text-align:center; color:#64748b; font-size:0.86em;">[${selectedDate}]에 등록된 인원이 없습니다. 위 회원 카드를 클릭해 ${isFuture && attOn ? '참석 예정자를' : '참석자를'} 등록하세요.</div>`;
    }

    const sectionTitle = (attOn && feeOn) ? `📋 정기모임 출석·예정 및 회비 관리 (${selectedDate})` : (attOn ? `📋 모임 출석 및 참석 예정 관리 (${selectedDate})` : `💰 정기모임 회비 수납 관리 (${selectedDate})`);
    const modeBadge = (isFuture && attOn) ? '<span class="att-pill" style="background:rgba(168,85,247,0.2); color:#d8b4fe; border:1px solid #a855f7;">📅 모임 예정일</span>'
        : (isToday ? '<span class="att-pill" style="background:rgba(0,230,118,0.15); color:#00e676; border:1px solid #00e676;">오늘 모임</span>' : '<span class="att-pill" style="background:rgba(56,189,248,0.16); color:#7dd3fc; border:1px solid #0284c7;">지난 날짜 수정</span>');
    const headerNoteBadge = currentNote
        ? `<span class="att-pill" style="background:rgba(251,191,36,0.18); color:#fde047; border:1px solid #f59e0b;">📌 ${escapeHtmlAttr(currentNote)}</span>`
        : '';

    const meetingNoteBarHtml = `
        <div class="att-bar" style="background:#121720; border:1px solid #2d3748; border-radius:7px; padding:7px 10px;">
            <div style="display:flex; align-items:center; gap:6px; flex:1; min-width:210px;">
                <span style="font-size:0.83em; color:#fde047; font-weight:bold; white-space:nowrap;">📝 모임이름·메모:</span>
                <input type="text"
                       id="meetingNoteInput_${clubId}"
                       value="${escapeHtmlAttr(currentNote)}"
                       maxlength="60"
                       placeholder="예: 정기모임, 번개모임, 친선대회, 회식장소 등 기록..."
                       onkeydown="if(event.key==='Enter'){ event.preventDefault(); saveClubMeetingNote('${safeClubJs}'); }"
                       style="flex:1; min-width:140px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:5px; padding:4px 8px; font-size:0.85em;">
            </div>
            <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                <button type="button" onclick="saveClubMeetingNote('${safeClubJs}')" class="att-btn-sm" style="background:#fde047; color:#000; border:none; padding:4px 10px;">💾 저장</button>
                ${currentNote ? `<button type="button" onclick="clearClubMeetingNote('${safeClubJs}')" class="att-btn-sm" style="background:#3f1515; color:#fca5a5; border:1px solid #7f1d1d; padding:4px 8px;">삭제</button>` : ''}
            </div>
        </div>
    `;

    const meetingTypeBannerHtml = feeOn ? `
        <div class="att-bar" style="background:${isRegularDay ? 'rgba(255,235,59,0.11)' : 'rgba(56,189,248,0.09)'}; border:1.5px solid ${isRegularDay ? '#eab308' : '#334155'}; border-radius:7px; padding:7px 10px;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:0.84em;">
                ${isRegularDay
                    ? `<strong style="color:#ffeb3b;">🗓️ 정기모임</strong> <span style="color:#cbd5e1;">· ${feeCollectDay ? '회비를 걷는 날입니다.' : '회비 징수가 꺼져 있습니다.'}</span>`
                    : `<strong style="color:#38bdf8;"><img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 일반모임 (번개)</strong> <span style="color:#94a3b8;">· ${feeCollectDay ? '번개지만 오늘은 회비를 걷습니다.' : '회비를 걷으려면 [💰 오늘 회비 걷음]을 켜 주세요.'}</span>`}
            </div>
            <button type="button" onclick="toggleClubMeetingType('${safeClubJs}')" class="att-btn-sm"
                    style="background:${isRegularDay ? '#1e293b' : '#eab308'}; color:${isRegularDay ? '#93c5fd' : '#000'}; border:1px solid ${isRegularDay ? '#475569' : '#facc15'};">
                ${isRegularDay ? '<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 일반모임 전환' : '🗓️ 정기모임 전환'}
            </button>
            <button type="button" onclick="toggleClubFeeCollect('${safeClubJs}')" class="att-btn-sm"
                    style="background:${feeCollectDay ? '#065f46' : '#161b22'}; color:${feeCollectDay ? '#6ee7b7' : '#94a3b8'}; border:1px solid ${feeCollectDay ? '#059669' : '#475569'};">
                ${feeCollectDay ? '💰 오늘 회비 걷음 (켜짐)' : '💰 오늘 회비 걷음 (꺼짐)'}
            </button>
        </div>
    ` : '';

    const summaryText = `등록: <strong style="color:#fff;">${allAttending.length}명</strong>${totalHeadcount > allAttending.length ? ` (<strong style="color:#a5b4fc;">총 ${totalHeadcount}인</strong>)` : ''}${attOn ? ` · 출석 <strong style="color:#00e676;">${attendedCnt}</strong> / 예정 <strong style="color:#d8b4fe;">${plannedCnt}</strong>` : ''}${isToday && attOn ? ` (대기 ${waitingCnt} / 경기중 ${playingCnt})` : ''}${effectiveFeeOn ? ` · 당일 회비: <strong style="color:#ffeb3b;">${formatWon(paidSum)}</strong>` : ''}`;

    container.innerHTML = `
        <div class="att-layout">
            <div>
                <div class="att-bar">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;"><h3 style="margin:0; color:#38bdf8; font-size:1.08em;">${sectionTitle}</h3>${modeBadge}${headerNoteBadge}</div>
                    <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        <button type="button" onclick="toggleExternalAttendancePanel('${safeClubJs}')" class="att-btn" style="background:${st.externalPickerOpen ? '#a855f7' : '#2e1065'}; color:#f3e8ff; border:1px solid #a855f7;">➕ 외부·타동호회 추가</button>
                        <button type="button" onclick="selectAllClubAttendance('${safeClubJs}', true)" class="att-btn" style="background:#334155; color:#fff;">${!attOn ? '전체 선택' : (isFuture ? '전체 예정' : '전체 출석')}</button>
                        <button type="button" onclick="selectAllClubAttendance('${safeClubJs}', false)" class="att-btn" style="background:#334155; color:#ccc;">전체 해제</button>
                    </div>
                </div>
                ${meetingNoteBarHtml}
                <div class="att-bar" style="background:#121720; border:1px solid #2d3748; border-radius:7px; padding:7px 10px; display:block;">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:5px;">
                        <span style="font-size:0.83em; color:#7dd3fc; font-weight:bold;">📖 정모·번개 후기 메모:</span>
                        <span style="display:flex; gap:4px;">
                            <button type="button" onclick="saveClubMeetingReview('${safeClubJs}')" class="att-btn-sm" style="background:#7dd3fc; color:#000; border:none; padding:4px 10px;">💾 저장</button>
                            ${currentReview.trim() ? `<button type="button" onclick="clearClubMeetingReview('${safeClubJs}')" class="att-btn-sm" style="background:#3f1515; color:#fca5a5; border:1px solid #7f1d1d; padding:4px 8px;">삭제</button>` : ''}
                        </span>
                    </div>
                    <textarea id="meetingReviewInput_${clubId}" rows="4" placeholder="정모 후기, 번개 후기를 자유롭게 적어주세요. 글자 제한이 없습니다." style="width:100%; box-sizing:border-box; background:#1c2128; color:#fff; border:1px solid #444; border-radius:5px; padding:6px 8px; font-size:0.85em; line-height:1.5; resize:vertical;">${escapeHtmlAttr(currentReview).replace(/</g, '&lt;')}</textarea>
                </div>
                <div class="att-bar" style="background:#121720; border:1px solid #2d3748; border-radius:7px; padding:7px 10px; display:block;">
                    <div style="font-size:0.83em; color:#fde047; font-weight:bold; margin-bottom:5px;">🎁 물품후원 기록 <span style="color:#94a3b8; font-weight:normal;">(회비 징수 여부와 상관없이 기록)</span></div>
                    ${((st.dailySponsorships || {})[selectedDate] || []).map(s => `<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:0.84em; color:#e2e8f0; margin-bottom:3px;"><span>🎁 <strong>${escapeHtmlAttr(s.player_name)}</strong>${s.amount ? ' · ' + formatWon(s.amount) + ' 상당' : ''}${s.memo ? ' · ' + escapeHtmlAttr(s.memo) : ''}</span>${(s.photo_urls && s.photo_urls.length ? s.photo_urls : (s.photo_url ? [s.photo_url] : [])).map(u => `<a href="${escapeHtmlAttr(u)}" target="_blank" rel="noopener"><img src="${escapeHtmlAttr(u)}" alt="후원 사진" style="height:44px; border-radius:5px; border:1px solid #475569; vertical-align:middle;"></a>`).join('')}<button type="button" onclick="editClubSponsorship('${safeClubJs}', ${s.id})" class="att-btn-sm" style="background:#1e293b; color:#7dd3fc; border:1px solid #475569; padding:2px 7px;">수정</button><button type="button" onclick="deleteClubSponsorship('${safeClubJs}', ${s.id})" class="att-btn-sm" style="background:#3f1515; color:#fca5a5; border:1px solid #7f1d1d; padding:2px 7px;">삭제</button></div>`).join('')}
                    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:4px;">
                        <input type="text" id="sponsorNameInput_${clubId}" list="sponsorNameList_${clubId}" value="${escapeHtmlAttr(st.sponsorForm?.name || '')}" oninput="sponsorFormChanged('${safeClubJs}')" placeholder="후원자명 (회원 선택·직접 입력)" style="width:170px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:4px; padding:5px 7px; font-size:0.85em;">
                        <datalist id="sponsorNameList_${clubId}">${sponsorOptionsHtml}</datalist>
                        <input type="number" id="sponsorAmountInput_${clubId}" value="${escapeHtmlAttr(st.sponsorForm?.amount || '')}" oninput="sponsorFormChanged('${safeClubJs}')" placeholder="상당금액" min="0" step="1000" style="width:110px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:4px; padding:5px 7px; font-size:0.85em;">
                        ${[50000, 100000, 150000, 200000].map(v => `<button type="button" onclick="document.getElementById('sponsorAmountInput_${clubId}').value=${v}; sponsorFormChanged('${safeClubJs}')" class="att-btn-sm" style="background:#1e293b; color:#fde047; border:1px solid #475569; padding:5px 8px;">${v / 10000}만</button>`).join('')}
                        <input type="text" id="sponsorMemoInput_${clubId}" value="${escapeHtmlAttr(st.sponsorForm?.memo || '')}" oninput="sponsorFormChanged('${safeClubJs}')" placeholder="예: 홍어회 후원" style="flex:1; min-width:130px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:4px; padding:5px 7px; font-size:0.85em;">
                        <button type="button" id="sponsorPhotoBtn_${clubId}" onclick="document.getElementById('sponsorPhotoInput_${clubId}').click()" class="att-btn-sm" style="background:#1e293b; color:#7dd3fc; border:1px solid #475569; padding:5px 10px; cursor:pointer;">📷 사진 선택</button><input type="file" id="sponsorPhotoInput_${clubId}" accept="image/*,.jfif" multiple style="position:absolute; width:1px; height:1px; opacity:0; overflow:hidden;" onchange="sponsorFormChanged('${safeClubJs}'); var b=document.getElementById('sponsorPhotoBtn_${clubId}'); if(b) b.textContent = this.files.length ? '📷 사진 ' + this.files.length + '장 선택됨' : '📷 사진 선택';">
                        <input type="hidden" id="sponsorEditId_${clubId}" value="${st.sponsorEditId || '' }">
                        <button type="button" id="sponsorSaveBtn_${clubId}" onclick="addClubSponsorship('${safeClubJs}')" class="att-btn-sm" style="background:#fde047; color:#000; border:none; padding:5px 12px;">${st.sponsorEditId ? '💾 수정 저장' : '➕ 후원 기록'}</button>
                    </div>
                </div>
                ${meetingTypeBannerHtml}
                ${feeOn ? `
                    <div class="att-bar att-fee-bar">
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span style="font-size:0.83em; color:#ffeb3b; font-weight:bold;">💰 1인 정기회비:</span>
                            <input type="number" id="defaultFeeInput_${clubId}" value="${st.defaultFee ?? 10000}" min="0" step="1000" onkeydown="if(event.key==='Enter')saveClubDefaultFee('${safeClubJs}');" style="width:80px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:4px; padding:3px 6px; font-weight:bold; text-align:right; font-size:0.86em;">
                            <span style="font-size:0.82em; color:#aaa;">원</span>
                            <button type="button" onclick="saveClubDefaultFee('${safeClubJs}')" class="att-btn-sm" style="background:#ffeb3b; color:#000; border:none;">저장</button>
                            <button type="button" onclick="openMemberFeeModal('${safeClubJs}')" class="att-btn-sm" style="background:#38bdf8; color:#000; border:none;">👤 개인별 회비 설정</button>
                            <button type="button" onclick="openFeeSettlementModal('${safeClubJs}', '${st.currentMonth}')" class="att-btn-sm" style="background:#00e676; color:#000; border:none;">📊 회비 정산 장부</button>
                        </div>
                        <div style="font-size:0.81em; color:#94a3b8;">${st.currentMonth} 누적: <strong style="color:#00e676;">${formatWon(st.monthlyFeeTotal)}</strong> (이체 ${(st.monthlyTransferTotal / 10000).toFixed(st.monthlyTransferTotal % 10000 === 0 ? 0 : 1)}만 · 현금 ${(st.monthlyCashTotal / 10000).toFixed(st.monthlyCashTotal % 10000 === 0 ? 0 : 1)}만)</div>
                    </div>
                ` : ''}
                <div style="font-size:0.84em; color:#aaa; margin-bottom:8px;">${summaryText}</div>
                <div id="attMemberChipsGrid_${clubId}" class="att-chips-grid">${chipsHtml}</div>
                ${externalPickerHtml}
                ${attendanceListHtml}
            </div>
            <div>${buildAttendanceCalendarHtml(clubName, st)}</div>
        </div>
    `;

    const cGrid = document.getElementById(`attMemberChipsGrid_${clubId}`); if (cGrid && prevChipsScroll > 0) cGrid.scrollTop = prevChipsScroll;
    const fList = document.getElementById(`attFeeListScroll_${clubId}`); if (fList && prevFeeListScroll > 0) fList.scrollTop = prevFeeListScroll;
    const eGrid = document.getElementById(`extPlayersGrid_${clubId}`); if (eGrid && prevExtGridScroll > 0) eGrid.scrollTop = prevExtGridScroll;
}

// 전역 바인딩
Object.assign(window, {
    isThirdSaturdayOfMonth, isThirdWeekOfMonth: isThirdSaturdayOfMonth,
    getDateRegularMeetingFlag, getDateMeetingNote,
    getClubAttendanceState, getMemberEffectiveFee, getMemberCustomFee, getMemberFeeExempt, getMemberAttendanceDue, getClubAttendanceSet,
    postAttendanceAction, fetchClubAttendance, toggleClubMeetingType,
    saveClubMeetingNote, clearClubMeetingNote,
    setAttendanceFeeTab, selectAttendanceDate,
    changeAttendanceMonth, goToTodayAttendance, toggleClubAttendance, toggleMemberAttendanceStatus,
    confirmAllPlannedAttendance, selectAllClubAttendance, saveClubDefaultFee,
    updateMemberPlusCount, updateMemberAttendanceFeeAmount, saveMemberDefaultFeeFromRow,
    bulkUpdateAttendanceFee, renderClubAttendanceSection
});