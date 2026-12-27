// static/js/fee/club_fee_modals_part01.js — club_fee_modals.js 분할본 (1/2, 원본 L8-L363)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function ensureAttendanceStyles (원본 L8-L35)
//   - function formatWon (원본 L37-L39)
//   - function escapeHtmlAttr (원본 L41-L45)
//   - function openReusableModal (원본 L47-L68)
//   - let payDetailCalendarState (원본 L74-L80)
//   - function closePaymentDetailModal (원본 L82-L85)
//   - function togglePayDetailCalendar (원본 L87-L90)
//   - function changePayDetailCalendarMonth (원본 L92-L98)
//   - function selectPayDetailCalendarDate (원본 L100-L114)
//   - function renderPayDetailCalendar (원본 L116-L192)
//   - function openPaymentDetailModal (원본 L194-L299)
//   - function selectPaymentDetailMethod (원본 L301-L310)
//   - function submitPaymentDetailModal (원본 L312-L331)
//   - function setPaymentDetailUnpaid (원본 L333-L346)
//   - function toggleMemberPaymentMethod (원본 L348-L350)
//   - function toggleMemberAttendanceFee (원본 L352-L354)
//   - function closeMemberFeeModal (원본 L360-L363)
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
    const isRegularDay = typeof getDateFeeCollectFlag === 'function'
        ? getDateFeeCollectFlag(clubName, targetDate)
        : true;
    if (!isRegularDay) {
        return alert('이 날짜는 회비 징수가 꺼져 있습니다.\n회비를 수납하려면 상단에서 [💰 오늘 회비 걷음]을 켜 주세요.');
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
    const isExempt = Boolean(curInfo.fee_exempt) || (typeof getMemberFeeExempt === 'function' && getMemberFeeExempt(clubName, currentName));
    let currentAmt = typeof getMemberAttendanceDue === 'function'
        ? getMemberAttendanceDue(clubName, currentName, curInfo)
        : Number(curInfo.fee_amount ?? effectiveDefault * headcount);
    if (inputId && document.getElementById(inputId)) {
        const parsed = parseInt(document.getElementById(inputId).value, 10);
        if (!isNaN(parsed) && parsed >= 0) currentAmt = parsed;
        document.getElementById(inputId).blur();
    }

    const activeMethod = preferredMethod || (['transfer', 'sponsor'].includes(curInfo.payment_method) ? curInfo.payment_method : 'cash');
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
            <span class="att-pill" style="background:${curInfo.fee_paid ? 'rgba(0,230,118,0.18)' : (isExempt && currentAmt === 0 ? 'rgba(56,189,248,0.18)' : 'rgba(255,82,82,0.18)')}; color:${curInfo.fee_paid ? '#00e676' : (isExempt && currentAmt === 0 ? '#38bdf8' : '#ff8a80')};">
                ${curInfo.fee_paid ? (curInfo.payment_method === 'transfer' ? '이체 완료' : (curInfo.payment_method === 'sponsor' ? '🎁 물품후원 완료' : '현금 완료')) : (isExempt && currentAmt === 0 ? '회비면제' : '미납')}
            </span>
        </div>
        <input type="hidden" id="payDetailPlayerIdHidden" value="${resolvedPid !== null && resolvedPid !== undefined ? resolvedPid : ''}">
        <input type="hidden" id="payDetailMethodHidden" value="${activeMethod}">
        <input type="hidden" id="payDetailDateInput" value="${escapeHtmlAttr(validPaidDate)}">
        <div style="display:flex; gap:8px; margin-bottom:12px;">
            <button type="button" id="payDetailBtnTransfer" onclick="selectPaymentDetailMethod('transfer')" style="flex:1; padding:10px; border-radius:7px; font-weight:bold; cursor:pointer;">🏦 계좌이체</button>
            <button type="button" id="payDetailBtnCash" onclick="selectPaymentDetailMethod('cash')" style="flex:1; padding:10px; border-radius:7px; font-weight:bold; cursor:pointer;">💵 현장현금</button>
            <button type="button" id="payDetailBtnSponsor" onclick="selectPaymentDetailMethod('sponsor')" style="flex:1; padding:10px; border-radius:7px; font-weight:bold; cursor:pointer;">🎁 물품후원</button>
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
            <input type="text" id="payDetailMemoInput" value="${escapeHtmlAttr(curInfo.payment_memo || '')}" placeholder="예: 배우자 명의 입금, 홍어회 후원" style="width:100%; box-sizing:border-box; background:#101419; color:#fff; border:1px solid #444; border-radius:6px; padding:6px 9px;">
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
    const btnS = document.getElementById('payDetailBtnSponsor');
    const bankSec = document.getElementById('payDetailBankSection');
    if (hiddenEl) hiddenEl.value = method;
    if (btnT) Object.assign(btnT.style, { border: method === 'transfer' ? '2px solid #38bdf8' : '1px solid #334155', background: method === 'transfer' ? '#0284c7' : '#161b22', color: method === 'transfer' ? '#fff' : '#7dd3fc' });
    if (btnC) Object.assign(btnC.style, { border: method === 'cash' ? '2px solid #00e676' : '1px solid #334155', background: method === 'cash' ? '#00e676' : '#161b22', color: method === 'cash' ? '#000' : '#86efac' });
    if (btnS) Object.assign(btnS.style, { border: method === 'sponsor' ? '2px solid #fbbf24' : '1px solid #334155', background: method === 'sponsor' ? '#f59e0b' : '#161b22', color: method === 'sponsor' ? '#000' : '#fde047' });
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