// static/js/club_fee_modals.js
// 출석·회비 공통 스타일/모달/클립보드 헬퍼, 고유번호(player_id) 기반 정회원 매칭 및 당시 이름 보존 납부 세부내역 모달, 개인별 차등 회비 설정 모달, 외부·타동호회 선수 추가 패널, 단톡방 정산·미납 안내 복사 모듈

// =========================================================================
// 1. 공통 스타일 주입 및 유틸리티 헬퍼
// =========================================================================

function ensureAttendanceStyles() {
    if (document.getElementById('clubAttendanceStyles')) return;
    const style = document.createElement('style');
    style.id = 'clubAttendanceStyles';
    style.textContent = `
        .att-layout { display:grid; grid-template-columns:repeat(auto-fit, minmax(360px, 1fr)); gap:14px; align-items:start; }
        .att-bar { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; }
        .att-fee-bar { background:#12161d; border:1px solid #2d333b; border-radius:7px; padding:7px 10px; }
        .att-btn { border:none; border-radius:5px; font-size:0.78em; font-weight:bold; padding:4px 9px; cursor:pointer; }
        .att-btn-sm { border-radius:4px; font-size:0.76em; font-weight:bold; padding:3px 7px; cursor:pointer; }
        .att-chips-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(185px, 1fr)); gap:7px; max-height:220px; overflow-y:auto; padding-right:2px; }
        .att-chip { cursor:pointer; user-select:none; border-radius:7px; padding:6px 9px; display:flex; align-items:center; justify-content:space-between; gap:4px; transition:0.15s; }
        .att-box { margin-top:12px; background:#0d1117; border:1px solid #30363d; border-radius:8px; padding:11px; }
        .att-row { padding:6px 4px; border-bottom:1px solid #262c36; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; }
        .att-tabs { display:flex; gap:6px; margin-bottom:8px; border-bottom:1px solid #262c36; padding-bottom:8px; flex-wrap:wrap; }
        .att-tab { flex:1; min-width:95px; padding:6px 10px; border-radius:6px; font-size:0.82em; font-weight:bold; cursor:pointer; }
        .att-cal-grid { display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:4px; }
        .att-cal-cell { cursor:pointer; min-height:56px; border-radius:6px; padding:4px 2px; text-align:center; display:flex; flex-direction:column; justify-content:space-between; }
        .att-badge { font-size:0.7em; font-weight:bold; padding:1px 5px; border-radius:3px; }
        .att-pill { font-size:0.75em; font-weight:bold; padding:2px 7px; border-radius:10px; }
        .att-input-box { display:flex; align-items:center; gap:2px; background:#161b22; border:1px solid #30363d; border-radius:4px; padding:1px 5px; }
        .pay-cal-wrap { background:#0d1117; border:1px solid #2d3748; border-radius:8px; padding:9px; margin-bottom:12px; }
        .pay-cal-grid { display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:3px; text-align:center; }
        .pay-cal-cell { cursor:pointer; user-select:none; padding:5px 2px; border-radius:5px; font-size:0.82em; font-weight:bold; transition:0.12s; }
        .pay-cal-cell:hover { filter:brightness(1.25); }
    `;
    document.head.appendChild(style);
}

function formatWon(amount) {
    return `${(Number(amount) || 0).toLocaleString('ko-KR')}원`;
}

function escapeHtmlAttr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function openReusableModal(overlayId, borderColor, title, bodyHtml, maxWidth = '460px') {
    ensureAttendanceStyles();
    let overlay = document.getElementById(overlayId);
    if (!overlay) {
        document.body.insertAdjacentHTML('beforeend', `
            <div id="${overlayId}" class="overlay" style="display:none; z-index:3380; align-items:center; justify-content:center;">
                <div class="modal-container" style="max-width:${maxWidth}; width:95%; max-height:88vh; overflow-y:auto; background:#181c20; border:2px solid ${borderColor}; color:#fff; border-radius:12px; padding:20px; box-shadow:0 12px 32px rgba(0,0,0,0.88);">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:12px;">
                        <h3 id="${overlayId}_title" style="color:${borderColor}; margin:0; font-size:1.12em;"></h3>
                        <button type="button" class="btn-danger" onclick="document.getElementById('${overlayId}').style.display='none'" style="padding:4px 11px; font-weight:bold; border-radius:6px; cursor:pointer;">✕ 닫기</button>
                    </div>
                    <div id="${overlayId}_body"></div>
                </div>
            </div>
        `);
        overlay = document.getElementById(overlayId);
        overlay.addEventListener('click', (e) => { if (e.target.id === overlayId) overlay.style.display = 'none'; });
    }
    document.getElementById(`${overlayId}_title`).innerText = title;
    document.getElementById(`${overlayId}_body`).innerHTML = bodyHtml;
    overlay.style.display = 'flex';
}

// =========================================================================
// 2. 계좌이체 / 현장현금 납부 세부내역 모달 & 날짜 클릭 시 열리는 미니 캘린더
// =========================================================================

let payDetailCalendarState = {
    selectedDate: '',
    viewMonth: '',
    todayStr: '',
    meetingDate: '',
    isOpen: false
};

function closePaymentDetailModal() {
    const el = document.getElementById('paymentDetailModalOverlay');
    if (el) el.style.display = 'none';
}

function togglePayDetailCalendar() {
    payDetailCalendarState.isOpen = !payDetailCalendarState.isOpen;
    renderPayDetailCalendar();
}

function changePayDetailCalendarMonth(deltaMonths) {
    const [y, m] = (payDetailCalendarState.viewMonth || getTodayDatePrefix().slice(0, 7)).split('-').map(Number);
    const d = new Date(y, m - 1 + deltaMonths, 1);
    payDetailCalendarState.viewMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    payDetailCalendarState.isOpen = true;
    renderPayDetailCalendar();
}

function selectPayDetailCalendarDate(dateStr, closeAfter = false) {
    if (!dateStr) return;
    payDetailCalendarState.selectedDate = dateStr;
    payDetailCalendarState.viewMonth = dateStr.slice(0, 7);
    if (closeAfter) {
        payDetailCalendarState.isOpen = false;
    }

    const hiddenInp = document.getElementById('payDetailDateInput');
    const labelEl = document.getElementById('payDetailDateLabel');
    if (hiddenInp) hiddenInp.value = dateStr;
    if (labelEl) labelEl.innerText = dateStr;

    renderPayDetailCalendar();
}

function renderPayDetailCalendar() {
    const box = document.getElementById('payDetailCalendarBox');
    const arrowEl = document.getElementById('payDetailCalArrow');
    if (arrowEl) {
        arrowEl.innerText = payDetailCalendarState.isOpen ? '📅 ▴' : '📅 ▾';
    }
    if (!box) return;

    if (!payDetailCalendarState.isOpen) {
        box.style.display = 'none';
        return;
    }
    box.style.display = 'block';

    const { selectedDate, viewMonth, todayStr, meetingDate } = payDetailCalendarState;
    const [yearNum, monthNum] = (viewMonth || getTodayDatePrefix().slice(0, 7)).split('-').map(Number);
    const firstDow = new Date(yearNum, monthNum - 1, 1).getDay();
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();

    const headersHtml = ['일', '월', '화', '수', '목', '금', '토'].map((w, i) =>
        `<div style="font-size:0.74em; font-weight:bold; color:${i === 0 ? '#ff5252' : (i === 6 ? '#38bdf8' : '#94a3b8')}; padding:2px 0;">${w}</div>`
    ).join('');

    let cellsHtml = '<div></div>'.repeat(firstDow);
    for (let day = 1; day <= daysInMonth; day++) {
        const dateKey = `${viewMonth}-${String(day).padStart(2, '0')}`;
        const dow = (firstDow + day - 1) % 7;
        const isSel = dateKey === selectedDate;
        const isToday = dateKey === todayStr;
        const isMeeting = dateKey === meetingDate;

        let bg = '#161b22';
        let color = dow === 0 ? '#ff8a80' : (dow === 6 ? '#7dd3fc' : '#e2e8f0');
        let border = '1px solid #262c36';

        if (isSel) {
            bg = '#00e676';
            color = '#000';
            border = '1.5px solid #00e676';
        } else if (isMeeting) {
            bg = '#272315';
            color = '#ffeb3b';
            border = '1.5px solid #ffeb3b';
        } else if (isToday) {
            bg = '#132436';
            color = '#38bdf8';
            border = '1.5px solid #38bdf8';
        }

        const titleHint = [isSel && '선택된 입금일', isMeeting && '정기모임일', isToday && '오늘'].filter(Boolean).join(' · ') || dateKey;
        cellsHtml += `
            <div onclick="selectPayDetailCalendarDate('${dateKey}', true)" title="${titleHint}" class="pay-cal-cell"
                 style="background:${bg}; color:${color}; border:${border};">
                ${day}
            </div>
        `;
    }

    box.innerHTML = `
        <div class="pay-cal-wrap">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px;">
                <div style="display:flex; align-items:center; gap:6px;">
                    <button type="button" onclick="changePayDetailCalendarMonth(-1)" class="att-btn-sm" style="background:#21262d; color:#fff; border:1px solid #444;">◀</button>
                    <strong style="color:#ffeb3b; font-size:0.92em;">${yearNum}년 ${monthNum}월</strong>
                    <button type="button" onclick="changePayDetailCalendarMonth(1)" class="att-btn-sm" style="background:#21262d; color:#fff; border:1px solid #444;">▶</button>
                </div>
                <div style="display:flex; gap:6px; font-size:0.72em; color:#94a3b8;">
                    <span><span style="color:#00e676;">●</span>선택일</span>
                    <span><span style="color:#ffeb3b;">●</span>모임일</span>
                    <span><span style="color:#38bdf8;">●</span>오늘</span>
                </div>
            </div>
            <div class="pay-cal-grid" style="margin-bottom:3px;">${headersHtml}</div>
            <div class="pay-cal-grid">${cellsHtml}</div>
        </div>
    `;
}

function openPaymentDetailModal(clubName, playerName, preferredMethod = null, inputId = null) {
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const isRegularDay = typeof getDateRegularMeetingFlag === 'function'
        ? getDateRegularMeetingFlag(clubName, targetDate)
        : true;
    if (!isRegularDay) {
        return alert('일반모임(매월 3째주 토요일 정기모임 외)에서는 회비를 걷지 않습니다.\n회비를 수납하려면 상단에서 [🗓️ 정기모임]으로 전환해주세요.');
    }

    const todayStr = getTodayDatePrefix();
    const rawInfo = st.dailyDetails[targetDate]?.[playerName];
    const resolvedPid = rawInfo?.player_id ?? ((cachedPlayers || []).find(p => p.club === clubName && p.name === playerName)?.id ?? null);
    const currentName = rawInfo?.current_name || playerName;
    const effectiveDefault = getMemberEffectiveFee(clubName, currentName);
    const curInfo = rawInfo || {
        player_id: resolvedPid,
        current_name: currentName,
        attendance_status: targetDate > todayStr ? 'planned' : 'attended',
        plus_count: 0, fee_paid: false, fee_amount: effectiveDefault, payment_method: '', paid_date: '', bank_name: '', payment_memo: ''
    };
    const headcount = 1 + Math.max(0, Number(curInfo.plus_count || 0));
    let currentAmt = Number(curInfo.fee_amount ?? effectiveDefault * headcount);
    if (inputId && document.getElementById(inputId)) {
        const parsed = parseInt(document.getElementById(inputId).value, 10);
        if (!isNaN(parsed) && parsed >= 0) currentAmt = parsed;
        document.getElementById(inputId).blur();
    }

    const activeMethod = preferredMethod || (curInfo.payment_method === 'transfer' ? 'transfer' : 'cash');
    const rawPaidDate = curInfo.paid_date || (activeMethod === 'transfer' ? todayStr : targetDate);
    const validPaidDate = /^\d{4}-\d{2}-\d{2}$/.test(rawPaidDate) ? rawPaidDate : todayStr;

    payDetailCalendarState = {
        selectedDate: validPaidDate,
        viewMonth: validPaidDate.slice(0, 7),
        todayStr: todayStr,
        meetingDate: targetDate,
        isOpen: false
    };

    const safeClubJs = escapeJsStr(clubName), safePlayerJs = escapeJsStr(playerName);
    const banks = ['광주은행', '농협', '국민', '신한', '우리', '하나', '기업', '카카오뱅크', '토스뱅크'];
    const renamedTagHtml = (currentName && currentName !== playerName)
        ? `<span style="color:#a5b4fc; font-size:0.84em; margin-left:4px;">[현: ${escapeHtmlAttr(currentName)}]</span>`
        : '';

    const bodyHtml = `
        <div style="background:#101419; border:1px solid #2d333b; border-radius:8px; padding:10px 12px; margin-bottom:12px; display:flex; justify-content:space-between; align-items:center;">
            <div>
                <strong style="color:#fff; font-size:1.05em;">${escapeHtmlAttr(playerName)}</strong>${renamedTagHtml} ${headcount > 1 ? `<span style="color:#a5b4fc; font-size:0.86em;">(+${headcount - 1}, 총 ${headcount}명)</span>` : ''}
                <div style="font-size:0.8em; color:#94a3b8; margin-top:2px;">정기모임 일자: ${targetDate} ${st.attendanceEnabled ? (curInfo.attendance_status === 'planned' ? '· 📅 참석 예정' : '· ✅ 출석 완료') : ''}</div>
            </div>
            <span class="att-pill" style="background:${curInfo.fee_paid ? 'rgba(0,230,118,0.18)' : 'rgba(255,82,82,0.18)'}; color:${curInfo.fee_paid ? '#00e676' : '#ff8a80'};">
                ${curInfo.fee_paid ? (curInfo.payment_method === 'transfer' ? '이체 완료' : '현금 완료') : '미납'}
            </span>
        </div>
        <input type="hidden" id="payDetailPlayerIdHidden" value="${resolvedPid !== null && resolvedPid !== undefined ? resolvedPid : ''}">
        <input type="hidden" id="payDetailMethodHidden" value="${activeMethod}">
        <input type="hidden" id="payDetailDateInput" value="${escapeHtmlAttr(validPaidDate)}">
        <div style="display:flex; gap:8px; margin-bottom:12px;">
            <button type="button" id="payDetailBtnTransfer" onclick="selectPaymentDetailMethod('transfer')" style="flex:1; padding:10px; border-radius:7px; font-weight:bold; cursor:pointer;">🏦 계좌이체</button>
            <button type="button" id="payDetailBtnCash" onclick="selectPaymentDetailMethod('cash')" style="flex:1; padding:10px; border-radius:7px; font-weight:bold; cursor:pointer;">💵 현장현금</button>
        </div>
        <div style="display:flex; gap:10px; margin-bottom:8px; flex-wrap:wrap;">
            <div style="flex:1; min-width:190px;">
                <label style="display:block; font-size:0.84em; color:#cbd5e1; font-weight:bold; margin-bottom:4px;">입금일 / 수납일 (클릭 시 캘린더):</label>
                <div style="display:flex; gap:4px; align-items:center;">
                    <div onclick="togglePayDetailCalendar()" title="날짜를 클릭하면 캘린더가 열립니다"
                         style="flex:1; background:#101419; color:#fff; border:1.5px solid #38bdf8; border-radius:6px; padding:6px 10px; font-weight:bold; cursor:pointer; display:flex; justify-content:space-between; align-items:center; font-size:0.92em;">
                        <span id="payDetailDateLabel">${escapeHtmlAttr(validPaidDate)}</span>
                        <span id="payDetailCalArrow" style="color:#38bdf8; font-size:0.84em;">📅 ▾</span>
                    </div>
                    <button type="button" onclick="selectPayDetailCalendarDate('${todayStr}', false)" class="att-btn-sm" style="background:#21262d; color:#38bdf8; border:1px solid #444; padding:6px 7px;">오늘</button>
                    <button type="button" onclick="selectPayDetailCalendarDate('${targetDate}', false)" class="att-btn-sm" style="background:#21262d; color:#ffeb3b; border:1px solid #444; padding:6px 7px;">모임일</button>
                </div>
            </div>
            <div style="width:135px;">
                <label style="display:block; font-size:0.84em; color:#cbd5e1; font-weight:bold; margin-bottom:4px;">납부 금액 (원):</label>
                <input type="number" id="payDetailAmountInput" value="${currentAmt}" min="0" step="1000" style="width:100%; box-sizing:border-box; background:#101419; color:#ffeb3b; border:1px solid #444; border-radius:6px; padding:6px 9px; text-align:right; font-weight:bold;">
            </div>
        </div>
        <div id="payDetailCalendarBox" style="display:none;"></div>
        <div id="payDetailBankSection" style="margin-bottom:12px; background:#121720; border:1px solid #263244; border-radius:8px; padding:10px;">
            <label style="display:block; font-size:0.84em; color:#38bdf8; font-weight:bold; margin-bottom:5px;">입금 은행:</label>
            <input type="text" id="payDetailBankInput" value="${escapeHtmlAttr(curInfo.bank_name || '')}" placeholder="예: 광주은행, 농협, 국민, 카카오뱅크..." style="width:100%; box-sizing:border-box; background:#0d1117; color:#fff; border:1px solid #444; border-radius:6px; padding:6px 9px; margin-bottom:6px;">
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
                ${banks.map(b => `<button type="button" onclick="document.getElementById('payDetailBankInput').value='${b}'" class="att-btn-sm" style="background:#1e293b; color:#cbd5e1; border:1px solid #334155;">${b}</button>`).join('')}
            </div>
        </div>
        <div style="margin-bottom:14px;">
            <label style="display:block; font-size:0.84em; color:#cbd5e1; font-weight:bold; margin-bottom:4px;">입금자명 / 비고 메모 (선택):</label>
            <input type="text" id="payDetailMemoInput" value="${escapeHtmlAttr(curInfo.payment_memo || '')}" placeholder="예: 배우자 명의 입금, 총무 직접 수령" style="width:100%; box-sizing:border-box; background:#101419; color:#fff; border:1px solid #444; border-radius:6px; padding:6px 9px;">
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; border-top:1px solid #2d333b; padding-top:12px;">
            <div>${curInfo.fee_paid ? `<button type="button" onclick="setPaymentDetailUnpaid('${safeClubJs}', '${safePlayerJs}')" class="att-btn" style="background:#451a1a; color:#fca5a5; border:1px solid #ef4444; padding:8px 12px;">❌ 미납 전환</button>` : ''}</div>
            <div style="display:flex; gap:8px;">
                <button type="button" onclick="closePaymentDetailModal()" class="att-btn" style="background:#334155; color:#fff; padding:8px 14px;">취소</button>
                <button type="button" onclick="submitPaymentDetailModal('${safeClubJs}', '${safePlayerJs}')" class="att-btn" style="background:#00e676; color:#000; padding:8px 16px;">납부 내역 저장 💾</button>
            </div>
        </div>
    `;
    openReusableModal('paymentDetailModalOverlay', '#38bdf8', `💳 [${playerName}] 정기회비 납부 세부내역`, bodyHtml, '460px');
    selectPaymentDetailMethod(activeMethod);
    renderPayDetailCalendar();
}

function selectPaymentDetailMethod(method) {
    const hiddenEl = document.getElementById('payDetailMethodHidden');
    const btnT = document.getElementById('payDetailBtnTransfer');
    const btnC = document.getElementById('payDetailBtnCash');
    const bankSec = document.getElementById('payDetailBankSection');
    if (hiddenEl) hiddenEl.value = method;
    if (btnT) Object.assign(btnT.style, { border: method === 'transfer' ? '2px solid #38bdf8' : '1px solid #334155', background: method === 'transfer' ? '#0284c7' : '#161b22', color: method === 'transfer' ? '#fff' : '#7dd3fc' });
    if (btnC) Object.assign(btnC.style, { border: method === 'cash' ? '2px solid #00e676' : '1px solid #334155', background: method === 'cash' ? '#00e676' : '#161b22', color: method === 'cash' ? '#000' : '#86efac' });
    if (bankSec) bankSec.style.display = method === 'transfer' ? 'block' : 'none';
}

function submitPaymentDetailModal(clubName, playerName) {
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    const method = (document.getElementById('payDetailMethodHidden')?.value || 'cash').trim();
    const chosenDate = (document.getElementById('payDetailDateInput')?.value || payDetailCalendarState.selectedDate || getTodayDatePrefix()).trim();
    const rawPid = (document.getElementById('payDetailPlayerIdHidden')?.value || '').trim();
    const playerId = rawPid ? parseInt(rawPid, 10) : null;

    postAttendanceAction('/api/clubs/attendance/fee', {
        club_name: clubName,
        attendance_date: targetDate,
        player_id: isNaN(playerId) ? null : playerId,
        player_name: playerName,
        fee_paid: true,
        payment_method: method,
        fee_amount: Math.max(0, parseInt(document.getElementById('payDetailAmountInput')?.value, 10) || 0),
        paid_date: chosenDate,
        bank_name: method === 'transfer' ? (document.getElementById('payDetailBankInput')?.value || '').trim() : '',
        payment_memo: (document.getElementById('payDetailMemoInput')?.value || '').trim()
    }, clubName, targetDate, false, closePaymentDetailModal);
}

function setPaymentDetailUnpaid(clubName, playerName) {
    const targetDate = getClubAttendanceState(clubName).selectedDate || getTodayDatePrefix();
    const rawPid = (document.getElementById('payDetailPlayerIdHidden')?.value || '').trim();
    const playerId = rawPid ? parseInt(rawPid, 10) : null;

    postAttendanceAction('/api/clubs/attendance/fee', {
        club_name: clubName,
        attendance_date: targetDate,
        player_id: isNaN(playerId) ? null : playerId,
        player_name: playerName,
        fee_paid: false,
        payment_method: ''
    }, clubName, targetDate, false, closePaymentDetailModal);
}

function toggleMemberPaymentMethod(clubName, playerName, targetMethod, inputId = null) {
    openPaymentDetailModal(clubName, playerName, targetMethod, inputId);
}

function toggleMemberAttendanceFee(clubName, playerName, inputId = null) {
    openPaymentDetailModal(clubName, playerName, 'cash', inputId);
}

// =========================================================================
// 3. 개인별 차등 회비 설정 모달 & 외부·타동호회 선수 추가 패널
// =========================================================================

function closeMemberFeeModal() {
    const el = document.getElementById('memberFeeModalOverlay');
    if (el) el.style.display = 'none';
}

function openMemberFeeModal(clubName) {
    const st = getClubAttendanceState(clubName);
    const clubDefault = Number(st.defaultFee ?? 10000);
    const clubPlayers = (cachedPlayers || []).filter(p => p.club === clubName);
    const safeClubJs = escapeJsStr(clubName);

    const rowsHtml = clubPlayers.length === 0
        ? '<p style="text-align:center; color:#888; padding:20px;">이 동호회에 등록된 회원이 없습니다.</p>'
        : clubPlayers.map((p, idx) => {
            const customVal = getMemberCustomFee(clubName, p.name);
            const formerList = Array.isArray(p.former_names) ? p.former_names.filter(Boolean) : [];
            const formerTag = formerList.length > 0
                ? `<span style="color:#a5b4fc; font-size:0.74em; margin-left:4px;">(구: ${escapeHtmlAttr(formerList.join(', '))})</span>`
                : '';
            const hint = customVal === null ? `<span style="color:#94a3b8; font-size:0.78em;">기본(${formatWon(clubDefault)})</span>`
                : (Number(customVal) === 0 ? `<span style="color:#38bdf8; font-size:0.78em; font-weight:bold;">면제(0원)</span>` : `<span style="color:#ffeb3b; font-size:0.78em; font-weight:bold;">개별지정</span>`);
            return `
                <div class="att-row" style="padding:8px 10px;">
                    <div><span style="color:#64748b; font-size:0.82em;">${idx + 1}.</span> <strong style="color:#fff;">${escapeHtmlAttr(p.name)}</strong> <span style="color:var(--accent); font-size:0.84em;">(${p.handicap})</span>${formerTag} ${hint}</div>
                    <div style="display:flex; align-items:center; gap:5px;">
                        <input type="number" class="member-fee-modal-input" data-player-name="${escapeHtmlAttr(p.name)}" value="${customVal ?? ''}" min="0" step="1000" placeholder="기본 (${clubDefault.toLocaleString('ko-KR')})"
                               style="width:110px; background:#101419; color:#ffeb3b; border:1px solid #444; border-radius:5px; padding:4px 7px; text-align:right; font-weight:bold;">
                        <span style="font-size:0.8em; color:#aaa;">원</span>
                        <button type="button" onclick="this.parentElement.querySelector('input').value='0'" class="att-btn-sm" style="background:#1e293b; color:#38bdf8; border:1px solid #334155;">면제</button>
                        <button type="button" onclick="this.parentElement.querySelector('input').value=''" class="att-btn-sm" style="background:#1e293b; color:#94a3b8; border:1px solid #334155;">기본</button>
                    </div>
                </div>
            `;
        }).join('');

    openReusableModal('memberFeeModalOverlay', '#ffeb3b', `👤 [${clubName}] 회원별 1인 정기회비 개별 설정`, `
        <div style="background:#12161d; border:1px solid #2d333b; border-radius:8px; padding:9px 12px; margin-bottom:10px; font-size:0.84em; color:#cbd5e1;">
            동호회 1인 기본 정기회비: <strong style="color:#00e676;">${formatWon(clubDefault)}</strong> · 매월 3째주 토요일 정기모임 시 자동 적용 (동반 <strong>+1</strong> 배수 계산)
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
        if (pName) feesMap[pName] = raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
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
    const isRegularDay = typeof getDateRegularMeetingFlag === 'function'
        ? getDateRegularMeetingFlag(clubName, targetDate)
        : true;
    const effectiveFeeOn = feeOn && isRegularDay;

    const dayDetails = st.dailyDetails[targetDate] || {};
    const { allAttending } = getCombinedDateAttendees(clubName, targetDate);
    if (allAttending.length === 0) return alert(`[${targetDate}]에 등록된 인원이 없습니다.`);

    let totalPeople = 0, attendedCnt = 0, plannedCnt = 0, paidCnt = 0, paidSum = 0, transferSum = 0, cashSum = 0, unpaidCnt = 0, unpaidSum = 0;
    const rowsText = allAttending.map((p, idx) => {
        const curName = p.currentName || p.name;
        const effectiveDefault = isRegularDay ? getMemberEffectiveFee(clubName, curName) : 0;
        const info = dayDetails[p.name] || { attendance_status: 'attended', plus_count: 0, fee_paid: false, fee_amount: effectiveDefault, payment_method: '', paid_date: '', bank_name: '', payment_memo: '' };
        const isPlanned = info.attendance_status === 'planned';
        isPlanned ? plannedCnt++ : attendedCnt++;
        const plusCnt = Math.max(0, Number(info.plus_count || 0)), headcount = 1 + plusCnt;
        totalPeople += headcount;
        const amt = isRegularDay ? Number(info.fee_amount ?? effectiveDefault * headcount) : 0;
        if (effectiveFeeOn) {
            if (info.fee_paid) { paidCnt++; paidSum += amt; info.payment_method === 'transfer' ? (transferSum += amt) : (cashSum += amt); }
            else { unpaidCnt++; unpaidSum += amt; }
        }

        let feeTag = '';
        if (effectiveFeeOn) {
            if (!info.fee_paid) feeTag = ` - ❌미납(${formatWon(amt)})`;
            else {
                const sub = [info.payment_method === 'transfer' && info.bank_name, info.paid_date && info.paid_date !== targetDate && `${info.paid_date.slice(5)} 입금`, info.payment_memo].filter(Boolean).join(', ');
                feeTag = ` - ${info.payment_method === 'transfer' ? '🏦계좌이체' : '💵현장현금'}(${formatWon(amt)}${sub ? ' · ' + sub : ''})`;
            }
        }
        const displayName = p.isRenamed ? `${p.name}(현:${curName})` : p.name;
        const monthCnt = st.monthlyPlayerCounts[curName] ?? st.monthlyPlayerCounts[p.name] ?? 0;
        return `${idx + 1}. ${attOn ? (isPlanned ? '[📅참석예정] ' : '[✅출석] ') : ''}${displayName}${plusCnt > 0 ? `+${plusCnt}(총${headcount}인)` : ''}${p.isExternal ? ` [${p.club || '소속없음'}]` : ''} (${p.handicap}점${attOn ? ` / 월 ${monthCnt}회` : ''})${feeTag}`;
    });

    const meetingPrefix = isRegularDay ? '정기모임' : '일반모임';
    const title = (attOn && effectiveFeeOn) ? '출석·예정 및 회비 정산' : (attOn ? '출석 및 참석 예정 명단' : '회비 수납 정산');
    let text = `🎱 [${clubName}] ${meetingPrefix} ${title} (${targetDate})\n`;
    text += attOn ? `등록 인원: ${allAttending.length}명${plannedCnt > 0 ? ` (출석 ${attendedCnt}명 / 예정 ${plannedCnt}명)` : ''} · 동반 포함 총 ${totalPeople}명\n` : `정산 인원: ${allAttending.length}팀 (총 ${totalPeople}명)\n`;
    text += `--------------------------\n${rowsText.join('\n')}\n`;
    if (effectiveFeeOn) {
        text += `--------------------------\n💰 정기회비 수납: ${paidCnt}팀 / 총 ${formatWon(paidSum)}\n   └ 🏦 계좌이체: ${formatWon(transferSum)} / 💵 현장현금: ${formatWon(cashSum)}\n`;
        if (unpaidCnt > 0) text += `⚠️ 미납 인원: ${unpaidCnt}팀 (${formatWon(unpaidSum)})\n`;
        text += `📅 ${st.currentMonth} 월 누적 수납: ${formatWon(st.monthlyFeeTotal)}`;
    }
    copyTextToClipboardWithAlert(text, `✅ [${targetDate}] ${meetingPrefix} 명단이 클립보드에 복사되었습니다.`);
}

function copyUnpaidMembersReminder(clubName) {
    const st = getClubAttendanceState(clubName);
    const targetDate = st.selectedDate || getTodayDatePrefix();
    const isRegularDay = typeof getDateRegularMeetingFlag === 'function'
        ? getDateRegularMeetingFlag(clubName, targetDate)
        : true;
    if (!isRegularDay) {
        return alert('일반모임(매월 3째주 토요일 정기모임 외)에서는 회비를 걷지 않습니다.');
    }

    const dayDetails = st.dailyDetails[targetDate] || {};
    const unpaidList = getCombinedDateAttendees(clubName, targetDate).allAttending.filter(p => !dayDetails[p.name]?.fee_paid);
    if (unpaidList.length === 0) return alert(`[${targetDate}]에는 미납 회원이 없습니다.`);

    let unpaidSum = 0;
    const lines = unpaidList.map((p, idx) => {
        const curName = p.currentName || p.name;
        const info = dayDetails[p.name] || { plus_count: 0 };
        const headcount = 1 + Math.max(0, Number(info.plus_count || 0));
        const amt = Number(info.fee_amount ?? getMemberEffectiveFee(clubName, curName) * headcount);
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