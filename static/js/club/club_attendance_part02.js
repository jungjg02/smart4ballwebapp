// static/js/club/club_attendance_part02.js — club_attendance.js 분할본 (2/3, 원본 L359-L508)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function updateMemberAttendanceFeeAmount (원본 L359-L372)
//   - function saveMemberDefaultFeeFromRow (원본 L374-L392)
//   - function bulkUpdateAttendanceFee (원본 L394-L416)
//   - function buildAttendanceCalendarHtml (원본 L422-L508)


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
    if (!getDateFeeCollectFlag(clubName, targetDate)) {
        return alert('이 날짜는 회비 징수가 꺼져 있습니다. 상단에서 [💰 오늘 회비 걷음]을 먼저 켜 주세요.');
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
        const dayReview = (st.dailyMeetingReviews || {})[dateKey] || '';
        const dayFeeOn = feeOn && getDateFeeCollectFlag(clubName, dateKey);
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

        const daySponsors = (st.dailySponsorships || {})[dateKey] || [];
        const tooltipAttr = escapeHtmlAttr(`[${dateKey}]${dayNote ? ' ' + dayNote : ''}${dayReview.trim() ? ' 📖후기 있음' : ''}${daySponsors.length ? ' 🎁후원 ' + daySponsors.length + '건' : ''}`);
        const reviewTagHtml = dayReview.trim()
            ? `<div style="margin-top:2px; padding:1px 3px; background:rgba(125,211,252,0.16); border:1px solid rgba(125,211,252,0.42); border-radius:4px; color:#7dd3fc; font-size:0.65em; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; box-sizing:border-box;">📖 후기</div>`
            : '';
        const sponsorTagHtml = daySponsors.length
            ? `<div style="margin-top:2px; padding:1px 3px; background:rgba(253,224,71,0.16); border:1px solid rgba(253,224,71,0.42); border-radius:4px; color:#fde047; font-size:0.65em; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; box-sizing:border-box;">🎁 후원</div>`
            : '';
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
                ${reviewTagHtml}
                ${sponsorTagHtml}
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