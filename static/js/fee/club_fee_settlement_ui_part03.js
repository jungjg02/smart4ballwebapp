// static/js/fee/club_fee_settlement_ui_part03.js — club_fee_settlement_ui.js 분할본 (3/3, 원본 L511-L736)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function renderFeeSettlementModal (원본 L511-L727)
//   - call Object.assign (원본 L730-L736)


// =========================================================================
// 3. 정산 모달 전체 레이아웃 렌더링
// =========================================================================

function renderFeeSettlementModal() {
    const bodyEl = document.getElementById('feeSettlementModalOverlay_body');
    const data = feeSettlementState.data;
    if (!bodyEl || !data) return;

    const period = feeSettlementState.period || 'month';
    const monthStr = data.month || feeSettlementState.month;
    const periodLabel = data.period_label || monthStr;
    const s = data.summary || {};
    const expByCat = data.expense_by_category || [];
    const ledger = data.ledger_entries || [];
    const bankTxs = data.bank_transactions || [];
    const dailyList = data.daily_fee_summary || [];
    const memberList = data.member_summary || [];
    const receiptTotalCount = ledger.filter(x => Boolean(x.receipt_url)).length;
    const expCard = Number(s.month_exp_card || 0);
    const activeTab = feeSettlementState.activeTab || 'BANK';

    const todayStr = getTodayDatePrefix();
    const defaultEntryDate = todayStr.startsWith(monthStr) ? todayStr : `${monthStr}-01`;
    const isIncomeMode = feeSettlementState.entryType === 'income';
    const categories = LEDGER_CATEGORIES[isIncomeMode ? 'income' : 'expense'];

    const netColor = s.month_net > 0 ? '#00e676' : (s.month_net < 0 ? '#ff8a80' : '#94a3b8');
    const netPrefix = s.month_net > 0 ? '+' : '';

    const aiStatusPillHtml = data.ai_vision_configured
        ? `<span style="background:rgba(0,230,118,0.16); color:#00e676; border:1px solid #00e676; font-size:0.75em; font-weight:bold; padding:2px 8px; border-radius:999px;">✨ Gemini AI 품목 스캔 활성 (${escapeHtmlAttr(data.ai_vision_model || 'gemini-flash-lite-latest')})</span>`
        : `<span style="background:rgba(148,163,184,0.14); color:#94a3b8; border:1px solid #475569; font-size:0.75em; font-weight:bold; padding:2px 8px; border-radius:999px;">기본 OCR 모드 (설정 탭에서 Gemini 키 등록 시 품목 자동분류)</span>`;

    // 1) 접이식 지출·수입 등록 패널 (💳 카드결제 기본 포함 · AI 품목 스캔/수동 품목 표 연동)
    const collapsibleAddFormHtml = `
        <div id="settleCollapsibleAddForm" style="display:${feeSettlementState.isAddFormOpen ? 'block' : 'none'}; background:#121a24; border:1.5px solid #f59e0b; border-radius:10px; padding:12px 14px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <strong style="color:#ffeb3b; font-size:0.92em;">✍️ 지출 / 기타 수입 등록 (영수증 첨부 시 품목별 자동 정리)</strong>
                    ${aiStatusPillHtml}
                </div>
                <button type="button" onclick="toggleAddLedgerForm(false)" class="att-btn-sm" style="background:#334155; color:#cbd5e1; border:none;">▲ 접기</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <select id="settleLedgerType" onchange="onSettlementEntryTypeChange(this.value)" style="background:#1c2128; color:#fff; border:1px solid #444; border-radius:6px; padding:7px 9px; font-weight:bold; font-size:0.86em;">
                    <option value="expense" ${!isIncomeMode ? 'selected' : ''}>➖ 지출</option>
                    <option value="income" ${isIncomeMode ? 'selected' : ''}>➕ 기타수입</option>
                </select>
                <input type="date" id="settleLedgerDate" value="${defaultEntryDate}" style="background:#1c2128; color:#fff; border:1px solid #444; border-radius:6px; padding:6px 9px; font-size:0.86em;">
                <select id="settleLedgerCategory" style="background:#1c2128; color:#38bdf8; border:1px solid #444; border-radius:6px; padding:7px 9px; font-weight:bold; font-size:0.86em;">
                    ${categories.map(c => `<option value="${c}">${c}</option>`).join('')}
                </select>
                <select id="settleLedgerMethod" style="background:#1c2128; color:#e2e8f0; border:1px solid #444; border-radius:6px; padding:7px 9px; font-weight:bold; font-size:0.86em;">
                    <option value="card" ${!isIncomeMode ? 'selected' : ''}>💳 카드결제</option>
                    <option value="transfer" ${isIncomeMode ? 'selected' : ''}>🏦 계좌이체</option>
                    <option value="cash">💵 현금</option>
                </select>
                <input type="number" id="settleLedgerAmount" min="0" step="1000" placeholder="금액 (원)"
                       oninput="if(typeof renderNewReceiptItemsEditor==='function')renderNewReceiptItemsEditor();"
                       onkeydown="if(event.key==='Enter')submitFeeLedgerEntry();"
                       style="width:120px; background:#1c2128; color:#ffeb3b; border:1px solid #444; border-radius:6px; padding:7px 9px; text-align:right; font-weight:bold; font-size:0.88em;">
                <input type="text" id="settleLedgerDesc" placeholder="내용 메모 (예: 상호명, 본인카드 결제)" onkeydown="if(event.key==='Enter')submitFeeLedgerEntry();"
                       style="flex:1; min-width:155px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:6px; padding:7px 10px; font-size:0.86em;">
                <input type="file" id="settleLedgerReceiptInput" accept="image/*" style="display:none;" onchange="onSelectNewReceiptFile(this)">
                <button type="button" onclick="document.getElementById('settleLedgerReceiptInput').click()" class="att-btn"
                        style="background:#1e293b; color:#7dd3fc; border:1px solid #38bdf8; padding:7px 11px; font-size:0.85em;">
                    <span id="settleLedgerReceiptBtnLabel">📷 폰 영수증 첨부</span>
                </button>
                <button type="button" onclick="addReceiptItemRow('new', null)" class="att-btn"
                        style="background:#162230; color:#6ee7b7; border:1px solid #10b981; padding:7px 10px; font-size:0.84em;" title="세부 품목 행을 직접 추가합니다">
                    🧾 품목 입력
                </button>
                <button type="button" id="settleLedgerSubmitBtn" onclick="submitFeeLedgerEntry()" class="att-btn"
                        style="background:${isIncomeMode ? '#38bdf8' : '#f59e0b'}; color:#000; padding:8px 15px; font-size:0.86em;">
                    ${isIncomeMode ? '➕ 수입 저장' : '➖ 지출 저장'}
                </button>
            </div>
            <div id="settleLedgerReceiptPreviewWrap" style="display:none; margin-top:8px;"></div>
            <div id="settleLedgerItemsEditorWrap" style="display:none;"></div>
        </div>
    `;

    // 2) 기간 선택 + 네비게이션 + 내보내기 바
    const showArrows = (period !== 'all');
    const prevBtnLabel = period === 'year' ? '◀ 이전해' : '◀ 이전달';
    const nextBtnLabel = period === 'year' ? '다음해 ▶' : '다음달 ▶';

    const periodToolbarHtml = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:#0f141b; border:1px solid #26303d; border-radius:9px; padding:8px 11px; margin-bottom:10px;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <div style="display:inline-flex; background:#161b22; border:1px solid #30363d; border-radius:6px; padding:2px;">
                    <button type="button" onclick="setSettlementPeriodMode('month')" class="att-btn-sm" style="border:none; background:${period === 'month' ? '#00e676' : 'transparent'}; color:${period === 'month' ? '#000' : '#94a3b8'};">월별</button>
                    <button type="button" onclick="setSettlementPeriodMode('3months')" class="att-btn-sm" style="border:none; background:${period === '3months' ? '#00e676' : 'transparent'}; color:${period === '3months' ? '#000' : '#94a3b8'};">최근3개월</button>
                    <button type="button" onclick="setSettlementPeriodMode('year')" class="att-btn-sm" style="border:none; background:${period === 'year' ? '#00e676' : 'transparent'}; color:${period === 'year' ? '#000' : '#94a3b8'};">연간</button>
                    <button type="button" onclick="setSettlementPeriodMode('all')" class="att-btn-sm" style="border:none; background:${period === 'all' ? '#00e676' : 'transparent'}; color:${period === 'all' ? '#000' : '#94a3b8'};">전체누적</button>
                </div>
                ${showArrows ? `
                    <button type="button" onclick="changeSettlementMonth(-1)" class="att-btn-sm" style="background:#21262d; color:#fff; border:1px solid #444;">${prevBtnLabel}</button>
                    <strong style="color:#ffeb3b; font-size:0.98em; padding:0 4px;">${escapeHtmlAttr(periodLabel)}</strong>
                    <button type="button" onclick="changeSettlementMonth(1)" class="att-btn-sm" style="background:#21262d; color:#fff; border:1px solid #444;">${nextBtnLabel}</button>
                    <button type="button" onclick="setSettlementMonthToCurrent()" class="att-btn-sm" style="background:#2196F3; color:#fff; border:none;">오늘기준</button>
                ` : `<strong style="color:#ffeb3b; font-size:0.98em; padding:0 6px;">${escapeHtmlAttr(periodLabel)}</strong>`}
            </div>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <button type="button" onclick="exportFeeSettlementToCsv()" class="att-btn-sm" style="background:#059669; color:#fff; border:none; padding:6px 10px;">📥 엑셀(CSV)</button>
                <button type="button" onclick="copyMonthlySettlementReport()" class="att-btn-sm" style="background:#00e676; color:#000; border:none; padding:6px 10px;">📋 결산 카톡복사</button>
            </div>
        </div>
    `;

    // 3) 4대 핵심 요약 KPI 카드
    const kpiHtml = `
        <div class="settle-kpi-grid">
            <div style="background:#11161f; border:1px solid #26303d; border-radius:8px; padding:9px 11px;">
                <div style="font-size:0.76em; color:#94a3b8; font-weight:bold;">1️⃣ 전기 이월 잔액</div>
                <div style="font-size:1.12em; font-weight:bold; color:#e2e8f0; margin:3px 0;">${formatWon(s.prev_balance)}</div>
                <div style="font-size:0.73em; color:#64748b;">🏦 ${formatWon(s.prev_transfer_balance)} · 💵 ${formatWon(s.prev_cash_balance)}</div>
            </div>
            <div style="background:#0f2019; border:1px solid #1f4d36; border-radius:8px; padding:9px 11px;">
                <div style="font-size:0.76em; color:#6ee7b7; font-weight:bold;">2️⃣ 기간 총 수입</div>
                <div style="font-size:1.12em; font-weight:bold; color:#00e676; margin:3px 0;">+${formatWon(s.month_total_income)}</div>
                <div style="font-size:0.73em; color:#94a3b8;">회비 ${formatWon(s.month_fee_income)}${s.month_extra_income > 0 ? ` + 기타 ${formatWon(s.month_extra_income)}` : ''}${s.month_fee_unpaid > 0 ? ` · <span style="color:#ff8a80;">미납 ${formatWon(s.month_fee_unpaid)}</span>` : ''}</div>
            </div>
            <div style="background:#221317; border:1px solid #5c232c; border-radius:8px; padding:9px 11px;">
                <div style="font-size:0.76em; color:#fda4af; font-weight:bold;">3️⃣ 기간 총 지출</div>
                <div style="font-size:1.12em; font-weight:bold; color:#ff8a80; margin:3px 0;">-${formatWon(s.month_expense)}</div>
                <div style="font-size:0.72em; color:#cbd5e1;">🏦이체 ${formatWon(s.month_exp_transfer)} · <span style="color:#c4b5fd; font-weight:bold;">💳카드 ${formatWon(expCard)}</span> · 💵현금 ${formatWon(s.month_exp_cash)}</div>
            </div>
            <div style="background:#142032; border:1.5px solid #38bdf8; border-radius:8px; padding:9px 11px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:0.76em; color:#7dd3fc; font-weight:bold;">4️⃣ 현재 마감 잔액</span>
                    <span style="font-size:0.72em; color:${netColor}; font-weight:bold;">(${netPrefix}${formatWon(s.month_net)})</span>
                </div>
                <div style="font-size:1.18em; font-weight:bold; color:#ffeb3b; margin:3px 0;">${formatWon(s.ending_balance)}</div>
                <div style="font-size:0.73em; color:#cbd5e1;">🏦 통장(카드반영) ${formatWon(s.ending_transfer_balance)} · 💵 현금 ${formatWon(s.ending_cash_balance)}</div>
            </div>
        </div>
    `;

    // 4) 카테고리별 지출 비중 칩 바
    const categoryBarHtml = expByCat.length > 0 ? `
        <div class="settle-cat-bar">
            <span style="font-size:0.78em; color:#94a3b8; font-weight:bold; margin-right:2px;">🏷️ 항목별 지출 합계 (클릭 필터):</span>
            <span onclick="toggleSettlementCategoryFilter('ALL')" class="settle-cat-chip ${feeSettlementState.filterCategory === 'ALL' ? 'active' : ''}">전체 보기</span>
            ${expByCat.map(c => `
                <span onclick="toggleSettlementCategoryFilter('${escapeJsStr(c.category)}')"
                      class="settle-cat-chip ${feeSettlementState.filterCategory === c.category ? 'active' : ''}">
                    ${escapeHtmlAttr(c.category)} <strong>${formatWon(c.amount)}</strong> <span style="opacity:0.75;">(${c.ratio}%)</span>
                </span>
            `).join('')}
        </div>
    ` : '';

    // 5) 5대 뷰 탭 + 검색·결제수단 필터 바
    const txFilter = feeSettlementState.filterTxType || 'ALL';
    const showTxFilterBar = ['BANK', 'LEDGER', 'GALLERY', 'MEMBER'].includes(activeTab);

    const tabsAndSearchHtml = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; border-bottom:1px solid #26303d; padding-bottom:8px;">
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                <button type="button" onclick="setSettlementTab('BANK')" class="att-btn"
                        style="padding:7px 11px; font-size:0.83em; ${activeTab === 'BANK' ? 'background:#38bdf8; color:#000;' : 'background:#161b22; color:#cbd5e1; border:1px solid #30363d;'}">
                    🏦 통장식 통합내역 (${bankTxs.length})
                </button>
                <button type="button" onclick="setSettlementTab('LEDGER')" class="att-btn"
                        style="padding:7px 11px; font-size:0.83em; ${activeTab === 'LEDGER' ? 'background:#f59e0b; color:#000;' : 'background:#161b22; color:#cbd5e1; border:1px solid #30363d;'}">
                    📒 지출·기타수입 (${ledger.length})
                </button>
                <button type="button" onclick="setSettlementTab('GALLERY')" class="att-btn"
                        style="padding:7px 11px; font-size:0.83em; ${activeTab === 'GALLERY' ? 'background:#10b981; color:#000;' : 'background:#161b22; color:#6ee7b7; border:1px solid #30363d;'}">
                    🖼️ 영수증 모아보기 (${receiptTotalCount})
                </button>
                <button type="button" onclick="setSettlementTab('DAILY')" class="att-btn"
                        style="padding:7px 11px; font-size:0.83em; ${activeTab === 'DAILY' ? 'background:#6366f1; color:#fff;' : 'background:#161b22; color:#a5b4fc; border:1px solid #30363d;'}">
                    📅 모임일별 (${dailyList.length})
                </button>
                <button type="button" onclick="setSettlementTab('MEMBER')" class="att-btn"
                        style="padding:7px 11px; font-size:0.83em; ${activeTab === 'MEMBER' ? 'background:#a855f7; color:#fff;' : 'background:#161b22; color:#d8b4fe; border:1px solid #30363d;'}">
                    👤 회원별 (${memberList.length})
                </button>
            </div>
            ${showTxFilterBar ? `
                <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                    ${['BANK', 'LEDGER', 'GALLERY'].includes(activeTab) ? `
                        <select onchange="setSettlementTxTypeFilter(this.value)" style="background:#0d1117; color:#cbd5e1; border:1px solid #334155; border-radius:6px; padding:5px 8px; font-size:0.8em; font-weight:bold;">
                            <option value="ALL" ${txFilter === 'ALL' ? 'selected' : ''}>전체 거래</option>
                            ${activeTab !== 'GALLERY' ? `<option value="IN" ${txFilter === 'IN' ? 'selected' : ''}>입금(+)만</option>` : ''}
                            ${activeTab !== 'GALLERY' ? `<option value="OUT" ${txFilter === 'OUT' ? 'selected' : ''}>출금(-)만</option>` : ''}
                            <option value="CARD" ${txFilter === 'CARD' ? 'selected' : ''}>💳 카드결제 건만</option>
                            ${activeTab !== 'GALLERY' ? `<option value="RECEIPT" ${txFilter === 'RECEIPT' ? 'selected' : ''}>🧾 영수증 있는 건만</option>` : ''}
                        </select>
                    ` : ''}
                    <input type="text" id="settleSearchKeywordInput" value="${escapeHtmlAttr(feeSettlementState.searchKeyword)}"
                           oninput="onSettlementSearchInput(this.value)"
                           placeholder="🔍 내역·품목·이름·메모 검색..."
                           style="width:185px; background:#0d1117; color:#fff; border:1px solid #334155; border-radius:6px; padding:5px 9px; font-size:0.82em;">
                </div>
            ` : ''}
        </div>
    `;

    const sponsorshipList = data.sponsorships || [];
    const sponsorshipHtml = sponsorshipList.length ? `
        <div style="background:#171408; border:1.5px solid #a16207; border-radius:10px; padding:10px 14px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                <strong style="color:#fde047; font-size:0.92em;">🎁 물품후원 내역</strong>
                <span style="color:#fde047; font-size:0.85em; font-weight:bold;">합계 ${formatWon(data.sponsorship_total || 0)} 상당 <span style="color:#94a3b8; font-weight:normal;">(현금 수입에는 포함되지 않음)</span></span>
            </div>
            ${sponsorshipList.map(sp => `<div style="display:flex; gap:8px; flex-wrap:wrap; font-size:0.86em; color:#e2e8f0; padding:2px 0;"><span style="color:#94a3b8;">${escapeHtmlAttr(sp.date)}</span><strong>${escapeHtmlAttr(sp.player_name)}</strong><span style="color:#fde047;">${sp.amount ? formatWon(sp.amount) + ' 상당' : ''}</span><span>${escapeHtmlAttr(sp.memo || '')}</span>${(sp.photo_urls && sp.photo_urls.length ? sp.photo_urls : (sp.photo_url ? [sp.photo_url] : [])).map(u => `<a href="${escapeHtmlAttr(u)}" target="_blank" rel="noopener"><img src="${escapeHtmlAttr(u)}" alt="후원 사진" style="height:44px; border-radius:5px; border:1px solid #475569; vertical-align:middle;"></a>`).join('')}</div>`).join('')}
        </div>
    ` : '';

    bodyEl.innerHTML = `
        ${collapsibleAddFormHtml}
        ${periodToolbarHtml}
        ${kpiHtml}
        ${sponsorshipHtml}
        ${categoryBarHtml}
        ${tabsAndSearchHtml}
        <div id="settleDynamicTabBody">${buildActiveTabBodyHtml()}</div>
    `;

    if (feeSettlementState.pendingReceiptFile && typeof updateNewReceiptPreviewUI === 'function') {
        updateNewReceiptPreviewUI();
    }
    if (
        (feeSettlementState.pendingReceiptFile || (Array.isArray(feeSettlementState.pendingItems) && feeSettlementState.pendingItems.length > 0))
        && typeof renderNewReceiptItemsEditor === 'function'
    ) {
        renderNewReceiptItemsEditor();
    }
}

// 전역 바인딩
Object.assign(window, {
    buildExpandedLedgerItemsHtml,
    buildInlineEditLedgerRowHtml,
    buildActiveTabBodyHtml,
    renderSettlementTabContentOnly,
    renderFeeSettlementModal
});