// static/js/club_attendance.js
// 정기모임(매월 3째주 토요일 · 회비 징수) 및 일반모임(회비 미징수) 자동 구분, 일자별 모임이름·간단메모 기록, 고유번호(player_id) 기반 출석·예정(planned/attended) 및 과거 이름 보존 관리, 동반 인원(+1) 배수 계산, 입금완료·미납 탭 분리 조회, 월간 출석·회비 캘린더 렌더링 및 회비 정산 장부 연동 모듈

// =========================================================================
// 1. 매월 3째주 토요일 정기모임 판별 및 출석·예정·모임메모·회비 상태 관리
// =========================================================================

function isThirdSaturdayOfMonth(dateStr) {
    try {
        const parts = String(dateStr || '').slice(0, 10).split('-').map(Number);
        if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return false;
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        return dt.getDay() === 6 && parts[2] >= 15 && parts[2] <= 21;
    } catch (e) {
        return false;
    }
}

function getDateRegularMeetingFlag(clubName, dateStr) {
    const st = getClubAttendanceState(clubName);
    const target = String(dateStr || st.selectedDate || getTodayDatePrefix()).slice(0, 10);
    if (st.dailyMeetingTypes && Object.prototype.hasOwnProperty.call(st.dailyMeetingTypes, target)) {
        return Boolean(st.dailyMeetingTypes[target]);
    }
    return isThirdSaturdayOfMonth(target);
}

function getDateMeetingNote(clubName, dateStr) {
    const st = getClubAttendanceState(clubName);
    const target = String(dateStr || st.selectedDate || getTodayDatePrefix()).slice(0, 10);
    if (st.dailyMeetingNotes && Object.prototype.hasOwnProperty.call(st.dailyMeetingNotes, target)) {
        return String(st.dailyMeetingNotes[target] || '').trim();
    }
    return '';
}

function getClubAttendanceState(clubName) {
    const todayStr = getTodayDatePrefix();
    const clubObj = (cachedClubs || []).find(c => c.name === clubName);
    if (!clubAttendanceStateMap[clubName]) {
        const defaultRegular = isThirdSaturdayOfMonth(todayStr);
        clubAttendanceStateMap[clubName] = {
            selectedDate: todayStr,
            currentMonth: todayStr.slice(0, 7),
            attendanceEnabled: clubObj?.attendance_enabled !== undefined ? Boolean(clubObj.attendance_enabled) : true,
            feeEnabled: clubObj?.fee_enabled !== undefined ? Boolean(clubObj.fee_enabled) : true,
            isRegularMeeting: defaultRegular,
            meetingNote: '',
            isThirdSaturday: defaultRegular,
            isThirdWeek: defaultRegular,
            dailyMeetingTypes: { [todayStr]: defaultRegular },
            dailyMeetingNotes: {},
            defaultFee: clubObj?.default_fee !== undefined ? Number(clubObj.default_fee) : 10000,
            memberFees: {}, memberCustomFees: {}, dailyRecords: {}, dailyDetails: {},
            monthlyPlayerCounts: {}, monthlyPlannedCounts: {},
            dailyHeadcount: 0, dailyAttendedCount: 0, dailyPlannedCount: 0,
            dailyFeeTotal: 0, dailyTransferTotal: 0, dailyCashTotal: 0, dailyPaidCount: 0,
            monthlyHeadcount: 0, monthlyFeeTotal: 0, monthlyTransferTotal: 0, monthlyCashTotal: 0, monthlyPaidCount: 0,
            feeFilterTab: 'ALL',
            externalPickerOpen: false, externalClubFilter: 'ALL', externalSearchKeyword: '',
            loaded: false
        };
    }
    return clubAttendanceStateMap[clubName];
}

function getMemberEffectiveFee(clubName, playerName) {
    const st = getClubAttendanceState(clubName);
    const pObj = (cachedPlayers || []).find(p => p.club === clubName && p.name === playerName);
    if (pObj) {
        if (st.memberFees?.[playerName] !== undefined && st.memberFees[playerName] !== null) return Number(st.memberFees[playerName]);
        if (pObj.default_fee !== null && pObj.default_fee !== undefined && pObj.default_fee !== '') return Number(pObj.default_fee);
    }
    return Number(st.defaultFee ?? 10000);
}

function getMemberCustomFee(clubName, playerName) {
    const st = getClubAttendanceState(clubName);
    const pObj = (cachedPlayers || []).find(p => p.club === clubName && p.name === playerName);
    if (!pObj) return null;
    if (st.memberCustomFees && Object.prototype.hasOwnProperty.call(st.memberCustomFees, playerName)) return st.memberCustomFees[playerName];
    return (pObj.default_fee !== null && pObj.default_fee !== undefined && pObj.default_fee !== '') ? Number(pObj.default_fee) : null;
}

function getClubAttendanceSet(clubName) {
    const st = getClubAttendanceState(clubName);
    if (st.attendanceEnabled === false) return new Set();
    const todayStr = getTodayDatePrefix();
    const details = st.dailyDetails[todayStr] || {};
    const attendedSet = new Set();
    (st.dailyRecords[todayStr] || []).forEach(n => {
        const info = details[n];
        if ((info?.attendance_status || 'attended') === 'attended') {
            attendedSet.add(n);
            if (info?.current_name) attendedSet.add(info.current_name);
        }
    });
    return attendedSet;
}

// =========================================================================
// 2. 서버 통신 및 출석·예정·모임구분·모임메모·회비 조작 액션
// =========================================================================

async function postAttendanceAction(url, payload, clubName, targetDate, syncLive = false, onSuccess = null) {
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.status !== 'ok') return alert(data.message || '요청 처리에 실패했습니다.');
        if (onSuccess) onSuccess(data);
        await fetchClubAttendance(clubName, targetDate, targetDate.slice(0, 7), true);
        if (syncLive && typeof currentUserRole !== 'undefined' && (currentUserRole === 'admin' || currentUserRole === 'club_admin') && targetDate === getTodayDatePrefix() && typeof loadAdminLiveTables === 'function') {
            loadAdminLiveTables(clubName, true);
        }
    } catch (err) {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    }
}

function fetchClubAttendance(clubName, targetDate = null, targetMonth = null, isSilent = false) {
    const st = getClubAttendanceState(clubName);
    const dStr = targetDate || st.selectedDate || getTodayDatePrefix();
    const mStr = targetMonth || dStr.slice(0, 7);
    st.selectedDate = dStr;
    st.currentMonth = mStr;

    return fetch(`/api/clubs/attendance/${encodeURIComponent(clubName)}?date=${encodeURIComponent(dStr)}&month=${encodeURIComponent(mStr)}`)
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'ok') return;
            const resolvedDate = data.date || dStr;
            const resolvedRegular = data.is_regular_meeting !== undefined
                ? Boolean(data.is_regular_meeting)
                : isThirdSaturdayOfMonth(resolvedDate);
            const resolvedNote = String(data.meeting_note || '').trim();
            const resolvedThirdSat = data.is_third_saturday !== undefined
                ? Boolean(data.is_third_saturday)
                : isThirdSaturdayOfMonth(resolvedDate);
            const meetingTypesMap = Object.assign({}, data.daily_meeting_types || {});
            meetingTypesMap[resolvedDate] = resolvedRegular;

            const meetingNotesMap = Object.assign({}, data.daily_meeting_notes || {});
            if (resolvedNote) {
                meetingNotesMap[resolvedDate] = resolvedNote;
            } else {
                delete meetingNotesMap[resolvedDate];
            }

            Object.assign(st, {
                selectedDate: resolvedDate,
                currentMonth: data.month || mStr,
                attendanceEnabled: data.attendance_enabled !== undefined ? Boolean(data.attendance_enabled) : true,
                feeEnabled: data.fee_enabled !== undefined ? Boolean(data.fee_enabled) : true,
                isRegularMeeting: resolvedRegular,
                meetingNote: resolvedNote,
                isThirdSaturday: resolvedThirdSat,
                isThirdWeek: resolvedThirdSat,
                dailyMeetingTypes: meetingTypesMap,
                dailyMeetingNotes: meetingNotesMap,
                defaultFee: data.default_fee !== undefined ? Number(data.default_fee) : 10000,
                memberFees: data.member_fees || {},
                memberCustomFees: data.member_custom_fees || {},
                dailyRecords: data.daily_records || {},
                dailyDetails: data.daily_details || {},
                monthlyPlayerCounts: data.monthly_player_counts || {},
                monthlyPlannedCounts: data.monthly_planned_counts || {},
                dailyHeadcount: Number(data.daily_headcount || 0),
                dailyAttendedCount: Number(data.daily_attended_count || 0),
                dailyPlannedCount: Number(data.daily_planned_count || 0),
                dailyFeeTotal: Number(data.daily_fee_total || 0),
                dailyTransferTotal: Number(data.daily_transfer_total || 0),
                dailyCashTotal: Number(data.daily_cash_total || 0),
                dailyPaidCount: Number(data.daily_paid_count || 0),
                monthlyHeadcount: Number(data.monthly_headcount || 0),
                monthlyFeeTotal: Number(data.monthly_fee_total || 0),
                monthlyTransferTotal: Number(data.monthly_transfer_total || 0),
                monthlyCashTotal: Number(data.monthly_cash_total || 0),
                monthlyPaidCount: Number(data.monthly_paid_count || 0),
                loaded: true
            });
            if (Array.isArray(data.attendees)) st.dailyRecords[st.selectedDate] = data.attendees;
            if (data.attendee_details) st.dailyDetails[st.selectedDate] = data.attendee_details;

            const cObj = (cachedClubs || []).find(c => c.name === clubName);
            if (cObj) Object.assign(cObj, { attendance_enabled: st.attendanceEnabled, fee_enabled: st.feeEnabled, default_fee: st.defaultFee });
            (cachedPlayers || []).forEach(p => {
                if (p.club === clubName && data.member_custom_fees && Object.prototype.hasOwnProperty.call(data.member_custom_fees, p.name)) {
                    p.default_fee = data.member_custom_fees[p.name];
                }
            });
            renderClubAttendanceSection(clubName);
        })
        .catch(err => { if (!isSilent) console.error('출석·예정 및 회비 조회 실패:', err); });
}

function toggleClubMeetingType(clubName, targetRegular = null) {
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const curRegular = getDateRegularMeetingFlag(clubName, targetDate);
    const nextRegular = (targetRegular !== null && targetRegular !== undefined) ? Boolean(targetRegular) : !curRegular;

    if (!nextRegular) {
        const dayDetails = st.dailyDetails[targetDate] || {};
        const hasPaid = Object.values(dayDetails).some(v => v && v.fee_paid);
        const msg = hasPaid
            ? `[${targetDate}]을(를) [🎱 일반모임 (회비 미징수)]으로 전환하시겠습니까?\n\n⚠️ 일반모임에서는 회비를 걷지 않으므로, 해당 날짜에 등록된 기존 회비 납부 내역이 0원으로 초기화됩니다.`
            : `[${targetDate}]을(를) [🎱 일반모임 (회비 미징수)]으로 전환하시겠습니까?\n\n일반모임에서는 출석 인원만 관리하며 회비를 징수하지 않습니다.`;
        if (!confirm(msg)) return;
    }

    postAttendanceAction('/api/clubs/attendance/meeting_type', {
        club_name: clubName,
        attendance_date: targetDate,
        is_regular: nextRegular
    }, clubName, targetDate, false);
}

function saveClubMeetingNote(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const inp = document.getElementById(`meetingNoteInput_${clubId}`);
    if (!inp) return;

    const noteVal = String(inp.value || '').trim().slice(0, 60);
    inp.blur();

    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/attendance/meeting_note', {
        club_name: clubName,
        attendance_date: targetDate,
        meeting_note: noteVal
    }, clubName, targetDate, false);
}

function clearClubMeetingNote(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const inp = document.getElementById(`meetingNoteInput_${clubId}`);
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    const existingNote = getDateMeetingNote(clubName, targetDate);

    if (!existingNote) {
        if (inp) inp.value = '';
        return;
    }
    if (!confirm(`[${targetDate}]에 기록된 모임 이름/메모("${existingNote}")를 삭제하시겠습니까?`)) return;
    if (inp) {
        inp.value = '';
        inp.blur();
    }

    postAttendanceAction('/api/clubs/attendance/meeting_note', {
        club_name: clubName,
        attendance_date: targetDate,
        meeting_note: ''
    }, clubName, targetDate, false);
}

function setAttendanceFeeTab(clubName, tabKey) {
    const st = getClubAttendanceState(clubName);
    st.feeFilterTab = ['ALL', 'PAID', 'UNPAID'].includes(tabKey) ? tabKey : 'ALL';
    const listEl = document.getElementById(`attFeeListScroll_club-${clubName.replace(/\s/g, '')}`);
    if (listEl) listEl.scrollTop = 0;
    renderClubAttendanceSection(clubName);
}

function selectAttendanceDate(clubName, dateStr) {
    if (document.activeElement && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) {
        document.activeElement.blur();
    }
    const st = getClubAttendanceState(clubName);
    const newMonth = dateStr.slice(0, 7);
    st.selectedDate = dateStr;
    st.isRegularMeeting = getDateRegularMeetingFlag(clubName, dateStr);
    st.meetingNote = getDateMeetingNote(clubName, dateStr);
    st.isThirdSaturday = isThirdSaturdayOfMonth(dateStr);
    st.isThirdWeek = st.isThirdSaturday;
    if (newMonth !== st.currentMonth || !st.loaded) fetchClubAttendance(clubName, dateStr, newMonth, false);
    else renderClubAttendanceSection(clubName);
}

function changeAttendanceMonth(clubName, deltaMonths) {
    const st = getClubAttendanceState(clubName);
    const [y, m] = (st.currentMonth || getTodayDatePrefix().slice(0, 7)).split('-').map(Number);
    const d = new Date(y, m - 1 + deltaMonths, 1);
    const nextMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const todayStr = getTodayDatePrefix();
    fetchClubAttendance(clubName, todayStr.startsWith(nextMonth) ? todayStr : `${nextMonth}-01`, nextMonth, false);
}

function goToTodayAttendance(clubName) {
    const t = getTodayDatePrefix();
    fetchClubAttendance(clubName, t, t.slice(0, 7), false);
}

function toggleClubAttendance(clubName, playerName, playerId = null) {
    const st = getClubAttendanceState(clubName);
    const todayStr = getTodayDatePrefix();
    const targetDate = st.selectedDate || todayStr;
    postAttendanceAction('/api/clubs/attendance/toggle', {
        club_name: clubName,
        attendance_date: targetDate,
        player_id: playerId,
        player_name: playerName,
        attendance_status: targetDate > todayStr ? 'planned' : 'attended'
    }, clubName, targetDate, true);
}

function toggleMemberAttendanceStatus(clubName, playerName, targetStatus = null, playerId = null) {
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/attendance/status', {
        club_name: clubName,
        attendance_date: targetDate,
        player_id: playerId,
        player_name: playerName,
        attendance_status: targetStatus
    }, clubName, targetDate, true);
}

function confirmAllPlannedAttendance(clubName) {
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/attendance/status', {
        club_name: clubName, attendance_date: targetDate, attendance_status: 'attended'
    }, clubName, targetDate, true);
}

function selectAllClubAttendance(clubName, selectAll) {
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    if (!selectAll && !confirm(`[${targetDate}]의 모든 등록 내역을 해제하시겠습니까?`)) return;
    postAttendanceAction('/api/clubs/attendance/bulk', {
        club_name: clubName, attendance_date: targetDate, action: selectAll ? 'all' : 'clear'
    }, clubName, targetDate, true);
}

function saveClubDefaultFee(clubName) {
    const inp = document.getElementById(`defaultFeeInput_club-${clubName.replace(/\s/g, '')}`);
    if (!inp) return;
    const feeVal = Math.max(0, parseInt(inp.value, 10) || 0);
    inp.blur();
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/default_fee', {
        club_name: clubName, default_fee: feeVal, attendance_date: targetDate
    }, clubName, targetDate, false, (data) => alert(`✅ [${clubName}] 1인 기본 정기회비가 ${formatWon(data.default_fee)}으로 저장되었습니다.`));
}

function updateMemberPlusCount(clubName, playerName, plusValStr, playerId = null) {
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/attendance/fee', {
        club_name: clubName,
        attendance_date: targetDate,
        player_id: playerId,
        player_name: playerName,
        plus_count: Math.max(0, Math.min(10, parseInt(plusValStr, 10) || 0))
    }, clubName, targetDate, false);
}

function updateMemberAttendanceFeeAmount(clubName, playerName, amountStr, playerId = null) {
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const curInfo = st.dailyDetails[targetDate]?.[playerName] || { fee_paid: false, payment_method: '' };
    postAttendanceAction('/api/clubs/attendance/fee', {
        club_name: clubName,
        attendance_date: targetDate,
        player_id: playerId ?? curInfo.player_id ?? null,
        player_name: playerName,
        fee_paid: Boolean(curInfo.fee_paid),
        payment_method: curInfo.fee_paid ? (curInfo.payment_method || 'cash') : '',
        fee_amount: Math.max(0, parseInt(amountStr, 10) || 0)
    }, clubName, targetDate, false);
}

function saveMemberDefaultFeeFromRow(clubName, playerName, inputId, currentName = null) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    const totalAmt = Math.max(0, parseInt(inp.value, 10) || 0);
    inp.blur();

    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const headcount = 1 + Math.max(0, Number(st.dailyDetails[targetDate]?.[playerName]?.plus_count || 0));
    const unitAmt = Math.round(totalAmt / headcount);
    const targetPlayerName = currentName || st.dailyDetails[targetDate]?.[playerName]?.current_name || playerName;

    postAttendanceAction('/api/clubs/member_fees', {
        club_name: clubName, attendance_date: targetDate, fees: { [targetPlayerName]: unitAmt }
    }, clubName, targetDate, false, () => {
        if (typeof filterPlayersList === 'function') filterPlayersList();
        alert(`✅ [${targetPlayerName}] 회원의 1인 개인 기본 회비가 ${formatWon(unitAmt)}으로 저장되었습니다.`);
    });
}

function bulkUpdateAttendanceFee(clubName, isPaid, paymentMethod = 'cash') {
    const st = getClubAttendanceState(clubName);
    const todayStr = getTodayDatePrefix();
    const targetDate = st.selectedDate || todayStr;
    if (!getDateRegularMeetingFlag(clubName, targetDate)) {
        return alert('일반모임(매월 3째주 토요일 정기모임 외)에서는 회비를 걷지 않습니다.');
    }
    const attendees = st.dailyRecords[targetDate] || [];
    if (attendees.length === 0) return alert(`[${targetDate}]에 등록된 인원이 없습니다.`);

    let bankName = '';
    if (!isPaid && !confirm(`[${targetDate}] 등록 인원 ${attendees.length}명을 모두 [전체 미납] 처리하시겠습니까?`)) return;
    if (isPaid && paymentMethod === 'transfer') {
        const res = prompt(`[${targetDate}] 출석자 ${attendees.length}명을 모두 [계좌이체 납부] 처리합니다.\n입금받은 은행명을 입력하세요 (예: 광주은행, 농협 / 생략 가능):`, '');
        if (res === null) return;
        bankName = res.trim();
    } else if (isPaid && !confirm(`[${targetDate}] 등록 인원 ${attendees.length}명을 모두 [전체 현장현금 납부] 처리하시겠습니까?`)) return;

    postAttendanceAction('/api/clubs/attendance/fee/bulk', {
        club_name: clubName, attendance_date: targetDate, fee_paid: Boolean(isPaid),
        payment_method: isPaid ? paymentMethod : '', paid_date: isPaid ? todayStr : '', bank_name: bankName
    }, clubName, targetDate, false);
}

// =========================================================================
// 3. 월간 출석·예정·회비·모임메모 캘린더 및 출석부 섹션 전체 렌더링
// =========================================================================

function buildAttendanceCalendarHtml(clubName, st) {
    const attOn = Boolean(st.attendanceEnabled), feeOn = Boolean(st.feeEnabled);
    const todayStr = getTodayDatePrefix(), selectedDate = st.selectedDate || todayStr, monthStr = st.currentMonth || todayStr.slice(0, 7);
    const [yearNum, monthNum] = monthStr.split('-').map(Number);
    const firstDow = new Date(yearNum, monthNum - 1, 1).getDay(), daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const safeClubJs = escapeJsStr(clubName);

    const headers = ['일', '월', '화', '수', '목', '금', '토'].map((w, i) =>
        `<div style="text-align:center; font-size:0.78em; font-weight:bold; color:${i === 0 ? '#ff5252' : (i === 6 ? '#38bdf8' : '#94a3b8')}; padding:4px 0;">${w}</div>`
    ).join('');

    let cellsHtml = '<div style="min-height:54px; background:rgba(255,255,255,0.015); border-radius:6px;"></div>'.repeat(firstDow);
    let activeDays = 0, totalPeople = 0;

    for (let day = 1; day <= daysInMonth; day++) {
        const dateKey = `${monthStr}-${String(day).padStart(2, '0')}`;
        const isRegDay = getDateRegularMeetingFlag(clubName, dateKey);
        const dayNote = getDateMeetingNote(clubName, dateKey);
        const dayFeeOn = feeOn && isRegDay;
        const attendees = st.dailyRecords[dateKey] || [], dayMap = st.dailyDetails[dateKey] || {}, cnt = attendees.length;
        let dayPeople = 0, dayAtt = 0, dayPlan = 0, dayPaid = 0, daySum = 0;
        if (cnt > 0) {
            activeDays++;
            attendees.forEach(n => {
                const info = dayMap[n] || {};
                dayPeople += 1 + Math.max(0, Number(info.plus_count || 0));
                info.attendance_status === 'planned' ? dayPlan++ : dayAtt++;
                if (info.fee_paid) { dayPaid++; daySum += Number(info.fee_amount || 0); }
            });
            totalPeople += dayPeople;
        }
        const isSelected = dateKey === selectedDate, isToday = dateKey === todayStr, dow = (firstDow + day - 1) % 7;
        const isOnlyPlanned = attOn && cnt > 0 && dayAtt === 0 && dayPlan > 0;
        const pLabel = dayPeople > cnt ? `총 ${dayPeople}인` : `${cnt}명`;
        const badgeText = cnt === 0 ? '' : (isOnlyPlanned ? `예정 ${pLabel}${dayFeeOn ? ` (${dayPaid}/${cnt})` : ''}` : (attOn && dayPlan > 0 ? `출${dayAtt}·예${dayPlan}` : `${pLabel}${dayFeeOn ? ` (${dayPaid}/${cnt})` : ''}`));

        const cellBg = isSelected
            ? '#1c2b3a'
            : (cnt > 0 ? (isOnlyPlanned ? '#1e162e' : '#13241d') : (dayNote ? '#1f1d14' : (isRegDay && feeOn ? '#1b1912' : '#161b22')));
        const cellBorder = isSelected
            ? '2px solid #ffeb3b'
            : (isToday ? '1.5px solid #38bdf8' : (cnt > 0 ? (isOnlyPlanned ? '1px solid #581c87' : '1px solid #1f4d36') : (dayNote ? '1px solid #a16207' : (isRegDay && feeOn ? '1px dashed #6b5b1e' : '1px solid #262c36'))));

        const tooltipAttr = escapeHtmlAttr(dayNote ? `[${dateKey}] ${dayNote}` : dateKey);
        const noteTagHtml = dayNote
            ? `<div style="margin-top:2px; padding:1px 3px; background:rgba(251,191,36,0.16); border:1px solid rgba(251,191,36,0.42); border-radius:4px; color:#fde047; font-size:0.65em; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; box-sizing:border-box;">${escapeHtmlAttr(dayNote)}</div>`
            : '';

        cellsHtml += `
            <div onclick="selectAttendanceDate('${safeClubJs}', '${dateKey}')" class="att-cal-cell" title="${tooltipAttr}"
                 style="background:${cellBg}; border:${cellBorder}; min-width:0; overflow:hidden;">
                <div style="display:flex; justify-content:space-between; align-items:center; padding:0 2px;">
                    <span style="font-size:0.8em; font-weight:bold; color:${dow === 0 ? '#ff8a80' : (dow === 6 ? '#7dd3fc' : '#e2e8f0')};">${day}</span>
                    ${isToday ? '<span style="font-size:0.65em; color:#38bdf8; font-weight:bold;">오늘</span>' : (isRegDay && feeOn ? '<span style="font-size:0.62em; color:#ffeb3b; font-weight:bold;">정기</span>' : (dayNote ? '<span style="font-size:0.62em; color:#fde047;">📝</span>' : ''))}
                </div>
                ${noteTagHtml}
                <div style="min-width:0;">
                    ${cnt > 0 ? `<div style="margin-top:2px; background:${isOnlyPlanned ? '#a855f7' : '#00e676'}; color:${isOnlyPlanned ? '#fff' : '#000'}; font-size:0.69em; font-weight:bold; border-radius:10px; padding:1px 4px; display:inline-block;">${badgeText}</div>` : (dayNote ? '' : '<div style="margin-top:3px; font-size:0.68em; color:#475569;">-</div>')}
                    ${dayFeeOn && cnt > 0 && daySum > 0 ? `<div style="font-size:0.65em; color:#ffeb3b; margin-top:1px;">${(daySum / 10000).toFixed(daySum % 10000 === 0 ? 0 : 1)}만</div>` : ''}
                </div>
            </div>
        `;
    }

    const calTitle = (attOn && feeOn) ? `📅 ${yearNum}년 ${monthNum}월 출석·예정·회비 캘린더` : (attOn ? `📅 ${yearNum}년 ${monthNum}월 출석·예정 캘린더` : `📅 ${yearNum}년 ${monthNum}월 회비 정산 캘린더`);
    const footerStats = (attOn && feeOn) ? `모임: <strong style="color:#00e676;">${activeDays}일</strong> · 월 총인원: <strong style="color:#38bdf8;">${totalPeople}명</strong> · 월 회비: <strong style="color:#ffeb3b;">${formatWon(st.monthlyFeeTotal)}</strong>`
        : (attOn ? `모임: <strong style="color:#00e676;">${activeDays}일</strong> · 월 누적 참석: <strong style="color:#38bdf8;">${totalPeople}명</strong>` : `정산일: <strong style="color:#00e676;">${activeDays}일</strong> · 월 누적 회비: <strong style="color:#ffeb3b;">${formatWon(st.monthlyFeeTotal)}</strong>`);

    return `
        <div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:12px;">
            <div class="att-bar">
                <strong style="color:#ffeb3b; font-size:0.98em;">${calTitle}</strong>
                <div style="display:flex; gap:4px;">
                    <button type="button" onclick="changeAttendanceMonth('${safeClubJs}', -1)" class="att-btn-sm" style="background:#21262d; color:#fff; border:1px solid #444;">◀</button>
                    <button type="button" onclick="goToTodayAttendance('${safeClubJs}')" class="att-btn-sm" style="background:#2196F3; color:#fff; border:none;">오늘</button>
                    <button type="button" onclick="changeAttendanceMonth('${safeClubJs}', 1)" class="att-btn-sm" style="background:#21262d; color:#fff; border:1px solid #444;">▶</button>
                </div>
            </div>
            <div class="att-cal-grid" style="margin-bottom:4px;">${headers}</div>
            <div class="att-cal-grid">${cellsHtml}</div>
            <div style="margin-top:10px; padding-top:8px; border-top:1px solid #262c36; display:flex; justify-content:space-between; font-size:0.8em; color:#94a3b8; flex-wrap:wrap; gap:4px;">
                <span>${footerStats}</span>
                <span style="color:#ffeb3b;">날짜 클릭 후 모임이름·메모 기록 가능</span>
            </div>
        </div>
    `;
}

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
    if (activeEl && container.contains(activeEl) && ['INPUT', 'SELECT'].includes(activeEl.tagName)) return;

    const prevChipsScroll = document.getElementById(`attMemberChipsGrid_${clubId}`)?.scrollTop || 0;
    const prevFeeListScroll = document.getElementById(`attFeeListScroll_${clubId}`)?.scrollTop || 0;
    const prevExtGridScroll = document.getElementById(`extPlayersGrid_${clubId}`)?.scrollTop || 0;

    const todayStr = getTodayDatePrefix(), selectedDate = st.selectedDate || todayStr;
    const isToday = selectedDate === todayStr, isFuture = selectedDate > todayStr;
    const isRegularDay = getDateRegularMeetingFlag(clubName, selectedDate);
    const currentNote = getDateMeetingNote(clubName, selectedDate);
    const isThirdSaturday = isThirdSaturdayOfMonth(selectedDate);
    const effectiveFeeOn = feeOn && isRegularDay;

    const attSet = new Set(st.dailyRecords[selectedDate] || []), dayDetails = st.dailyDetails[selectedDate] || {};
    const { clubMembers, externalAttendees, allAttending, recNameByPid } = getCombinedDateAttendees(clubName, selectedDate);
    const safeClubJs = escapeJsStr(clubName);

    const activeNames = new Set();
    const activePids = new Set();
    if (isToday && attOn) {
        (cachedClubLiveTablesMap[clubName] || []).forEach(t => {
            if (t.status === 'playing') {
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name].forEach(n => n?.trim() && activeNames.add(n.trim()));
                [t.p1_id, t.p2_id, t.p3_id, t.p4_id].forEach(pid => { if (pid !== null && pid !== undefined) activePids.add(Number(pid)); });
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
    let paidSum = 0, transferSum = 0, cashSum = 0, unpaidSum = 0;
    const paidList = [], unpaidList = [];

    allAttending.forEach(p => {
        const curName = p.currentName || p.name;
        const effFee = isRegularDay ? getMemberEffectiveFee(clubName, curName) : 0;
        const info = dayDetails[p.name] || { attendance_status: isFuture ? 'planned' : 'attended', plus_count: 0, fee_paid: false, fee_amount: effFee, payment_method: '' };
        const isPlanned = info.attendance_status === 'planned';
        const isBusyNow = Boolean(p.is_playing || activeNames.has(p.name) || activeNames.has(curName) || (p.id != null && activePids.has(Number(p.id))));
        if (isPlanned) plannedCnt++;
        else { attendedCnt++; if (isToday) isBusyNow ? playingCnt++ : waitingCnt++; }
        const headcnt = 1 + Math.max(0, Number(info.plus_count || 0));
        totalHeadcount += headcnt;
        const amt = isRegularDay ? Number(info.fee_amount ?? effFee * headcnt) : 0;
        if (effectiveFeeOn) {
            if (info.fee_paid) { paidList.push(p); paidSum += amt; info.payment_method === 'transfer' ? (transferSum += amt) : (cashSum += amt); }
            else { unpaidList.push(p); unpaidSum += amt; }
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
            const feeTag = (effectiveFeeOn && isChecked) ? (!info.fee_paid ? '<span class="att-badge" style="background:rgba(255,82,82,0.18); color:#ff8a80; border:1px solid #ff5252;">미납</span>'
                : (info.payment_method === 'transfer' ? `<span class="att-badge" style="background:rgba(56,189,248,0.22); color:#38bdf8; border:1px solid #38bdf8;">이체${info.bank_name ? `(${info.bank_name.replace('은행', '')})` : ''}</span>`
                : '<span class="att-badge" style="background:rgba(0,230,118,0.2); color:#00e676; border:1px solid #00e676;">현금</span>')) : '';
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
                        ${effectiveFeeOn && customFee !== null ? `<span style="font-size:0.68em; color:${Number(customFee) === 0 ? '#38bdf8' : '#ffeb3b'};">${Number(customFee) === 0 ? '면제' : (Number(customFee) % 10000 === 0 ? `${Number(customFee) / 10000}만` : `${(Number(customFee) / 1000).toFixed(0)}천`)}</span>` : ''}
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
                const effFee = isRegularDay ? getMemberEffectiveFee(clubName, curName) : 0;
                const customFee = getMemberCustomFee(clubName, curName);
                const info = dayDetails[p.name] || { attendance_status: isFuture ? 'planned' : 'attended', plus_count: 0, fee_paid: false, fee_amount: effFee, payment_method: '', paid_date: '', bank_name: '', payment_memo: '' };
                const isPlanned = info.attendance_status === 'planned';
                const isBusy = isToday && attOn && !isPlanned && Boolean(p.is_playing || activeNames.has(p.name) || activeNames.has(curName) || (p.id != null && activePids.has(Number(p.id))));
                const plusCnt = Math.max(0, Number(info.plus_count || 0)), headcount = 1 + plusCnt;
                const isPaid = Boolean(info.fee_paid), isTransfer = isPaid && info.payment_method === 'transfer', isCash = isPaid && info.payment_method !== 'transfer';
                const feeAmt = Number(info.fee_amount ?? effFee * headcount), feeInputId = `feeAmtInput_${clubId}_${activeTab}_${idx}`;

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
                const detailBadge = (effectiveFeeOn && isPaid) ? `<span onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', '${isTransfer ? 'transfer' : 'cash'}', '${feeInputId}')" style="cursor:pointer; background:#111827; color:${isTransfer ? '#7dd3fc' : '#6ee7b7'}; border:1px solid ${isTransfer ? '#0284c7' : '#059669'}; font-size:0.73em; padding:1px 6px; border-radius:4px;">${[isTransfer && info.bank_name && `🏦${info.bank_name}`, info.paid_date?.slice(5), info.payment_memo].filter(Boolean).join(' · ') || '세부내역'}</span>` : '';

                return `
                    <div class="att-row">
                        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                            <span style="color:#64748b; font-size:0.82em;">${idx + 1}.</span>${statusBadge}<strong style="color:#fff;">${escapeHtmlAttr(p.name)}</strong>${renamedBadge}
                            <select onchange="updateMemberPlusCount('${safeClubJs}', '${escapeJsStr(p.name)}', this.value, ${pidArg})" style="background:${plusCnt > 0 ? '#312e81' : '#161b22'}; color:${plusCnt > 0 ? '#c7d2fe' : '#94a3b8'}; border:1px solid ${plusCnt > 0 ? '#6366f1' : '#30363d'}; border-radius:4px; padding:1px 4px; font-size:0.76em; font-weight:bold;">
                                ${[0, 1, 2, 3].map(n => `<option value="${n}" ${plusCnt === n ? 'selected' : ''}>${n === 0 ? '본인(1명)' : `+${n} (총${n + 1}명)`}</option>`).join('')}
                            </select>
                            <small style="color:#94a3b8;">(${p.handicap})</small>
                            ${p.isExternal ? `<span class="att-badge" style="background:rgba(168,85,247,0.22); color:#d8b4fe; border:1px solid #a855f7;">외부·${escapeHtmlAttr(p.club || '소속없음')}</span>` : ''}
                            ${effectiveFeeOn && !p.isExternal && customFee !== null ? `<span style="font-size:0.73em; color:${Number(customFee) === 0 ? '#38bdf8' : '#ffeb3b'};">[개인1인:${formatWon(customFee)}]</span>` : ''}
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
                                ${!p.isExternal ? `<button type="button" onclick="saveMemberDefaultFeeFromRow('${safeClubJs}', '${escapeJsStr(p.name)}', '${feeInputId}', '${escapeJsStr(curName)}')" class="att-btn-sm" style="background:#1e293b; color:#cbd5e1; border:1px solid #334155; font-size:0.72em;">💾기본</button>` : ''}
                                <button type="button" onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', 'transfer', '${feeInputId}')" class="att-btn-sm" style="${isTransfer ? 'background:#0284c7; color:#fff; border:1px solid #38bdf8;' : 'background:#161b22; color:#7dd3fc; border:1px solid #2d3748; opacity:0.78;'}">🏦이체</button>
                                <button type="button" onclick="openPaymentDetailModal('${safeClubJs}', '${escapeJsStr(p.name)}', 'cash', '${feeInputId}')" class="att-btn-sm" style="${isCash ? 'background:#00e676; color:#000; border:1px solid #00e676;' : 'background:#161b22; color:#86efac; border:1px solid #2d3748; opacity:0.78;'}">💵현금</button>
                                ${!isPaid ? '<span style="color:#ff8a80; font-size:0.74em; font-weight:bold;">미납</span>' : ''}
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
                        <span>✅ 총 수납: <strong style="color:#00e676;">${paidList.length}팀 / ${formatWon(paidSum)}</strong> (<span style="color:#38bdf8;">🏦이체 ${formatWon(transferSum)}</span> · <span style="color:#86efac;">💵현금 ${formatWon(cashSum)}</span>)</span>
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
                    ? `<strong style="color:#ffeb3b;">🗓️ 정기모임${isThirdSaturday ? ' (매월 3째주 토요일 자동)' : ''}</strong> <span style="color:#cbd5e1;">· 회비 징수 대상일입니다.</span>`
                    : `<strong style="color:#38bdf8;">🎱 일반모임 (회비 미징수)</strong> <span style="color:#94a3b8;">· 정기모임(매월 3째주 토요일) 외 날짜는 회비를 걷지 않고 출석만 관리합니다.</span>`}
            </div>
            <button type="button" onclick="toggleClubMeetingType('${safeClubJs}')" class="att-btn-sm"
                    style="background:${isRegularDay ? '#1e293b' : '#eab308'}; color:${isRegularDay ? '#93c5fd' : '#000'}; border:1px solid ${isRegularDay ? '#475569' : '#facc15'};">
                ${isRegularDay ? '🎱 일반모임 전환 (회비 미징수)' : '🗓️ 정기모임 전환 (회비 징수)'}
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
    getClubAttendanceState, getMemberEffectiveFee, getMemberCustomFee, getClubAttendanceSet,
    postAttendanceAction, fetchClubAttendance, toggleClubMeetingType,
    saveClubMeetingNote, clearClubMeetingNote,
    setAttendanceFeeTab, selectAttendanceDate,
    changeAttendanceMonth, goToTodayAttendance, toggleClubAttendance, toggleMemberAttendanceStatus,
    confirmAllPlannedAttendance, selectAllClubAttendance, saveClubDefaultFee,
    updateMemberPlusCount, updateMemberAttendanceFeeAmount, saveMemberDefaultFeeFromRow,
    bulkUpdateAttendanceFee, renderClubAttendanceSection
});