// static/js/club/club_attendance_part01.js — club_attendance.js 분할본 (1/3, 원본 L8-L357)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function isThirdSaturdayOfMonth (원본 L8-L17)
//   - function getDateRegularMeetingFlag (원본 L19-L26)
//   - function getDateMeetingNote (원본 L28-L35)
//   - function getClubAttendanceState (원본 L37-L65)
//   - function getMemberEffectiveFee (원본 L67-L75)
//   - function getMemberCustomFee (원본 L77-L83)
//   - function getClubAttendanceSet (원본 L85-L99)
//   - function postAttendanceAction (원본 L105-L122)
//   - function fetchClubAttendance (원본 L124-L198)
//   - function toggleClubMeetingType (원본 L200-L220)
//   - function saveClubMeetingNote (원본 L222-L236)
//   - function clearClubMeetingNote (원본 L238-L259)
//   - function setAttendanceFeeTab (원본 L261-L267)
//   - function selectAttendanceDate (원본 L269-L282)
//   - function changeAttendanceMonth (원본 L284-L291)
//   - function goToTodayAttendance (원본 L293-L296)
//   - function toggleClubAttendance (원본 L298-L309)
//   - function toggleMemberAttendanceStatus (원본 L311-L320)
//   - function confirmAllPlannedAttendance (원본 L322-L327)
//   - function selectAllClubAttendance (원본 L329-L335)
//   - function saveClubDefaultFee (원본 L337-L346)
//   - function updateMemberPlusCount (원본 L348-L357)
// static/js/club_attendance.js
// 정기모임(정모 · 회비 징수) 및 일반모임(회비 미징수) 구분, 일자별 모임이름·간단메모 기록, 고유번호(player_id) 기반 출석·예정(planned/attended) 및 과거 이름 보존 관리, 동반 인원(+1) 배수 계산, 입금완료·미납 탭 분리 조회, 월간 출석·회비 캘린더 렌더링 및 회비 정산 장부 연동 모듈

// =========================================================================
// 1. 정기모임(정모) / 일반모임 판별 및 출석·예정·모임메모·회비 상태 관리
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
    return false;
}

function getDateFeeCollectFlag(clubName, dateStr) {
    const st = getClubAttendanceState(clubName);
    const target = String(dateStr || st.selectedDate || getTodayDatePrefix()).slice(0, 10);
    if (st.dailyFeeCollect && Object.prototype.hasOwnProperty.call(st.dailyFeeCollect, target)) {
        return Boolean(st.dailyFeeCollect[target]);
    }
    return getDateRegularMeetingFlag(clubName, target);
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
        const defaultRegular = false;
        clubAttendanceStateMap[clubName] = {
            selectedDate: todayStr,
            currentMonth: todayStr.slice(0, 7),
            attendanceEnabled: clubObj?.attendance_enabled !== undefined ? Boolean(clubObj.attendance_enabled) : true,
            feeEnabled: clubObj?.fee_enabled !== undefined ? Boolean(clubObj.fee_enabled) : true,
            isRegularMeeting: defaultRegular,
            meetingNote: '',
            meetingReview: '',
            isThirdSaturday: defaultRegular,
            isThirdWeek: defaultRegular,
            dailyMeetingTypes: { [todayStr]: defaultRegular },
            dailyFeeCollect: {},
            dailyMeetingNotes: {},
            dailyMeetingReviews: {},
            dailySponsorships: {},
            defaultFee: clubObj?.default_fee !== undefined ? Number(clubObj.default_fee) : 10000,
            memberFees: {}, memberCustomFees: {}, memberFeeExemptions: {}, dailyRecords: {}, dailyDetails: {},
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

function getMemberFeeExempt(clubName, playerName) {
    const st = getClubAttendanceState(clubName);
    if (st.memberFeeExemptions && Object.prototype.hasOwnProperty.call(st.memberFeeExemptions, playerName)) {
        return Boolean(st.memberFeeExemptions[playerName]);
    }
    const pObj = (cachedPlayers || []).find(p => p.club === clubName && p.name === playerName);
    return Boolean(pObj && Number(pObj.fee_exempt || 0));
}

function getMemberAttendanceDue(clubName, playerName, info) {
    // 출석 1건의 미납 부과 금액. 면제 회원은 본인분이 없고 동반자분만
    // 동호회 기본 회비로 부과되며, 옛 기록의 0원은 동반자분 기본 부과로 본다.
    const st = getClubAttendanceState(clubName);
    const plusCnt = Math.max(0, Number(info?.plus_count || 0));
    const headcount = 1 + plusCnt;
    const exempt = Boolean(info?.fee_exempt) || getMemberFeeExempt(clubName, playerName);
    let amt = Number(info?.fee_amount ?? (exempt ? Number(st.defaultFee ?? 10000) * plusCnt : getMemberEffectiveFee(clubName, playerName) * headcount));
    if (exempt && amt === 0 && plusCnt > 0) amt = Number(st.defaultFee ?? 10000) * plusCnt;
    return amt;
}

function getMemberEffectiveFee(clubName, playerName) {
    const st = getClubAttendanceState(clubName);
    if (getMemberFeeExempt(clubName, playerName)) return 0;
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
                : false;
            const resolvedNote = String(data.meeting_note || '').trim();
            const resolvedReview = String(data.meeting_review || '');
            const resolvedThirdSat = data.is_third_saturday !== undefined
                ? Boolean(data.is_third_saturday)
                : isThirdSaturdayOfMonth(resolvedDate);
            const meetingTypesMap = Object.assign({}, data.daily_meeting_types || {});
            meetingTypesMap[resolvedDate] = resolvedRegular;
            const feeCollectMap = Object.assign({}, data.daily_fee_collect || {});
            feeCollectMap[resolvedDate] = data.fee_collect !== undefined ? Boolean(data.fee_collect) : resolvedRegular;

            const meetingNotesMap = Object.assign({}, data.daily_meeting_notes || {});
            if (resolvedNote) {
                meetingNotesMap[resolvedDate] = resolvedNote;
            } else {
                delete meetingNotesMap[resolvedDate];
            }

            const meetingReviewsMap = Object.assign({}, data.daily_meeting_reviews || {});
            if (resolvedReview.trim()) {
                meetingReviewsMap[resolvedDate] = resolvedReview;
            } else {
                delete meetingReviewsMap[resolvedDate];
            }

            Object.assign(st, {
                selectedDate: resolvedDate,
                currentMonth: data.month || mStr,
                attendanceEnabled: data.attendance_enabled !== undefined ? Boolean(data.attendance_enabled) : true,
                feeEnabled: data.fee_enabled !== undefined ? Boolean(data.fee_enabled) : true,
                isRegularMeeting: resolvedRegular,
                meetingNote: resolvedNote,
                meetingReview: resolvedReview,
                isThirdSaturday: resolvedThirdSat,
                isThirdWeek: resolvedThirdSat,
                dailyMeetingTypes: meetingTypesMap,
                dailyFeeCollect: feeCollectMap,
                dailyMeetingNotes: meetingNotesMap,
                dailyMeetingReviews: meetingReviewsMap,
                dailySponsorships: data.daily_sponsorships || {},
                defaultFee: data.default_fee !== undefined ? Number(data.default_fee) : 10000,
                memberFees: data.member_fees || {},
                memberCustomFees: data.member_custom_fees || {},
                memberFeeExemptions: data.member_fee_exemptions || {},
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
                if (p.club === clubName && data.member_fee_exemptions && Object.prototype.hasOwnProperty.call(data.member_fee_exemptions, p.name)) {
                    p.fee_exempt = data.member_fee_exemptions[p.name] ? 1 : 0;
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
            ? `[${targetDate}]을(를) [일반모임 (회비 미징수)]으로 전환하시겠습니까?\n\n⚠️ 일반모임에서는 회비를 걷지 않으므로, 해당 날짜에 등록된 기존 회비 납부 내역이 0원으로 초기화됩니다.`
            : `[${targetDate}]을(를) [일반모임 (회비 미징수)]으로 전환하시겠습니까?\n\n일반모임에서는 출석 인원만 관리하며 회비를 징수하지 않습니다.`;
        if (!confirm(msg)) return;
    }

    postAttendanceAction('/api/clubs/attendance/meeting_type', {
        club_name: clubName,
        attendance_date: targetDate,
        is_regular: nextRegular
    }, clubName, targetDate, false);
}

function toggleClubFeeCollect(clubName) {
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const curCollect = getDateFeeCollectFlag(clubName, targetDate);
    const nextCollect = !curCollect;
    if (!nextCollect) {
        const dayDetails = st.dailyDetails[targetDate] || {};
        const hasPaid = Object.values(dayDetails).some(v => v && v.fee_paid);
        const msg = hasPaid
            ? `[${targetDate}] 회비 징수를 끄시겠습니까?\n\n⚠️ 해당 날짜에 등록된 기존 회비·물품후원 납부 내역이 0원으로 초기화됩니다.`
            : `[${targetDate}] 회비 징수를 끄시겠습니까?`;
        if (!confirm(msg)) return;
    }
    postAttendanceAction('/api/clubs/attendance/fee_collect', {
        club_name: clubName,
        attendance_date: targetDate,
        fee_collect: nextCollect
    }, clubName, targetDate, false);
}

function sponsorFormChanged(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const st = getClubAttendanceState(clubName);
    st.sponsorForm = {
        name: document.getElementById(`sponsorNameInput_${clubId}`)?.value || '',
        amount: document.getElementById(`sponsorAmountInput_${clubId}`)?.value || '',
        memo: document.getElementById(`sponsorMemoInput_${clubId}`)?.value || ''
    };
    st.sponsorFormDirty = true;
    st.sponsorFormDate = st.selectedDate || getTodayDatePrefix();
}

function addClubSponsorship(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const name = (document.getElementById(`sponsorNameInput_${clubId}`)?.value || '').trim();
    const amount = Number(document.getElementById(`sponsorAmountInput_${clubId}`)?.value || 0);
    const memo = (document.getElementById(`sponsorMemoInput_${clubId}`)?.value || '').trim();
    if (!name) return alert('후원자명을 입력해 주세요.');
    const editId = Number(document.getElementById(`sponsorEditId_${clubId}`)?.value || 0);
    const photoFiles = document.getElementById(`sponsorPhotoInput_${clubId}`)?.files || [];
    const fd = new FormData();
    fd.append('club_name', clubName);
    fd.append('attendance_date', targetDate);
    fd.append('player_name', name);
    fd.append('amount', amount);
    fd.append('memo', memo);
    if (editId) fd.append('id', editId);
    for (const pf of photoFiles) fd.append('photo', pf);
    const saveBtn = document.getElementById(`sponsorSaveBtn_${clubId}`);
    const origBtnText = saveBtn ? saveBtn.textContent : '';
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '⏳ 저장 중...'; }
    fetch(editId ? '/api/clubs/attendance/sponsorship/update' : '/api/clubs/attendance/sponsorship', {
        method: 'POST', body: fd
    }).then(r => r.json()).then(data => {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = origBtnText; }
        if (data.status !== 'ok') return alert(data.message || '저장에 실패했습니다.');
        st.sponsorEditId = 0;
        st.sponsorForm = { name: '', amount: '', memo: '' };
        st.sponsorFormDirty = false;
        const photoEl = document.getElementById(`sponsorPhotoInput_${clubId}`);
        if (photoEl) photoEl.value = '';
        fetchClubAttendance(clubName, targetDate, targetDate.slice(0, 7), true);
    }).catch(err => {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = origBtnText; }
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

function editClubSponsorship(clubName, sponsorId) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const item = ((st.dailySponsorships || {})[targetDate] || []).find(s => Number(s.id) === Number(sponsorId));
    if (!item) return;
    const nameInp = document.getElementById(`sponsorNameInput_${clubId}`);
    const amtInp = document.getElementById(`sponsorAmountInput_${clubId}`);
    const memoInp = document.getElementById(`sponsorMemoInput_${clubId}`);
    const editInp = document.getElementById(`sponsorEditId_${clubId}`);
    const btn = document.getElementById(`sponsorSaveBtn_${clubId}`);
    if (nameInp) nameInp.value = item.player_name || '';
    if (amtInp) amtInp.value = item.amount || '';
    if (memoInp) memoInp.value = item.memo || '';
    if (editInp) editInp.value = item.id;
    st.sponsorEditId = item.id;
    st.sponsorForm = { name: item.player_name || '', amount: item.amount || '', memo: item.memo || '' };
    st.sponsorFormDirty = true;
    if (btn) btn.textContent = '💾 수정 저장';
    nameInp?.focus();
}

function deleteClubSponsorship(clubName, sponsorId) {
    if (!confirm('이 물품후원 기록을 삭제하시겠습니까?')) return;
    const st = getClubAttendanceState(clubName);
    postAttendanceAction('/api/clubs/attendance/sponsorship/delete', {
        club_name: clubName, id: sponsorId
    }, clubName, st.selectedDate || getTodayDatePrefix(), false);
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

function saveClubMeetingReview(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const inp = document.getElementById(`meetingReviewInput_${clubId}`);
    if (!inp) return;
    const reviewVal = String(inp.value || '');
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    postAttendanceAction('/api/clubs/attendance/meeting_review', {
        club_name: clubName,
        attendance_date: targetDate,
        meeting_review: reviewVal
    }, clubName, targetDate, false);
}

function clearClubMeetingReview(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const inp = document.getElementById(`meetingReviewInput_${clubId}`);
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    const existing = (getClubAttendanceState(clubName).dailyMeetingReviews || {})[targetDate] || '';
    if (!existing.trim()) {
        if (inp) inp.value = '';
        return;
    }
    if (!confirm(`[${targetDate}]에 기록된 후기 메모를 삭제하시겠습니까?`)) return;
    if (inp) inp.value = '';
    postAttendanceAction('/api/clubs/attendance/meeting_review', {
        club_name: clubName,
        attendance_date: targetDate,
        meeting_review: ''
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
    st.meetingReview = (st.dailyMeetingReviews || {})[dateStr] || '';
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