// static/js/club_fee_settlement_ui.js
// 동호회 회비 정산 장부 UI 렌더링 모듈
// - 지출·기타수입 인라인 수정 폼 렌더링 (AI 영수증 재스캔 · 세부 품목 편집 표 포함)
// - 5대 뷰 탭 본문 렌더링 (🏦 통장식 통합내역(당시 이름 보존·현재 이름 병기·품목 펼침) · 📒 지출·기타수입(품목 펼침) · 🖼️ 영수증 모아보기(품목수 배지·인증 폴백) · 📅 모임일별 · 👤 회원별(고유번호 통합·구 이름 표기 및 검색))
// - 영수증 세부 품목명 검색 지원 및 정산 모달 전체 레이아웃(접이식 등록 폼 · Gemini AI 연동 상태 배지 · 기간 바 · 4대 KPI · 항목별 지출 비중 바 · 탭/검색 바) 렌더링

// =========================================================================
// 1. 영수증 세부 품목 펼침 박스 & 인라인 수정 폼 렌더링 헬퍼
// =========================================================================

function _getItemsSearchHaystack(itemsArr) {
    if (!Array.isArray(itemsArr) || itemsArr.length === 0) return '';
    return itemsArr
        .map(it => `${it.item_name || ''} ${it.category || ''}`)
        .join(' ');
}

function _isLedgerItemsExpanded(ledgerId) {
    const lid = Number(ledgerId);
    if (!lid || !(feeSettlementState.expandedItemIds instanceof Set)) return false;
    return feeSettlementState.expandedItemIds.has(lid);
}

function buildExpandedLedgerItemsHtml(itemsArr, ledgerId = null) {
    if (!Array.isArray(itemsArr) || itemsArr.length === 0) return '';
    const sumAmt = itemsArr.reduce((acc, it) => acc + (parseInt(it.amount, 10) || 0), 0);

    return `
        <div class="settle-items-expand-box">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                <strong style="color:#7dd3fc; font-size:0.84em;">🧾 영수증 세부 품목 내역 (${itemsArr.length}건 · 소계 ${formatWon(sumAmt)})</strong>
                ${ledgerId ? `<button type="button" onclick="toggleLedgerItemsExpand(${Number(ledgerId)})" class="att-btn-sm" style="background:#1e293b; color:#94a3b8; border:1px solid #334155;">▲ 접기</button>` : ''}
            </div>
            <div style="overflow-x:auto;">
                <table class="settle-items-table">
                    <thead>
                        <tr>
                            <th style="text-align:left;">품목명</th>
                            <th style="width:95px;">분류</th>
                            <th style="width:60px;">수량</th>
                            <th style="width:95px; text-align:right;">단가</th>
                            <th style="width:100px; text-align:right;">금액</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsArr.map(it => `
                            <tr>
                                <td style="text-align:left; color:#e2e8f0; font-weight:bold;">${escapeHtmlAttr(it.item_name || '')}</td>
                                <td style="text-align:center; color:#7dd3fc; font-size:0.9em;">${escapeHtmlAttr(it.category || '기타지출')}</td>
                                <td style="text-align:center; color:#cbd5e1;">${parseInt(it.quantity, 10) || 1}</td>
                                <td style="text-align:right; color:#94a3b8;">${formatWon(it.unit_price || 0)}</td>
                                <td style="text-align:right; color:${(parseInt(it.amount, 10) || 0) < 0 ? '#38bdf8' : '#ffeb3b'}; font-weight:bold;">${formatWon(it.amount || 0)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function buildInlineEditLedgerRowHtml(item) {
    const editMode = item.entry_type === 'income' ? 'income' : 'expense';
    const baseCats = LEDGER_CATEGORIES[editMode] || LEDGER_CATEGORIES.expense;
    const editCats = item.category && !baseCats.includes(item.category)
        ? [item.category, ...baseCats]
        : baseCats;
    const hasExistingReceipt = Boolean(item.receipt_image);
    const curMethod = item.payment_method || 'transfer';
    const itemsEditorHtml = typeof buildReceiptItemsEditorHtml === 'function'
        ? buildReceiptItemsEditorHtml('edit', item.id)
        : '';

    return `
        <div style="padding:10px; background:#141d28; border:1.5px solid #38bdf8; border-radius:8px; margin:4px 0;">
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; width:100%;">
                <select id="editLedgerType_${item.id}" onchange="onEditLedgerEntryTypeChange(${item.id}, this.value)"
                        style="background:#1c2128; color:#fff; border:1px solid #444; border-radius:5px; padding:5px 7px; font-weight:bold; font-size:0.84em;">
                    <option value="expense" ${editMode === 'expense' ? 'selected' : ''}>➖ 지출</option>
                    <option value="income" ${editMode === 'income' ? 'selected' : ''}>➕ 기타수입</option>
                </select>
                <input type="date" id="editLedgerDate_${item.id}" value="${escapeHtmlAttr(item.entry_date)}"
                       style="background:#1c2128; color:#fff; border:1px solid #444; border-radius:5px; padding:4px 7px; font-size:0.84em;">
                <select id="editLedgerCategory_${item.id}"
                        style="background:#1c2128; color:#38bdf8; border:1px solid #444; border-radius:5px; padding:5px 7px; font-weight:bold; font-size:0.84em;">
                    ${editCats.map(c => `<option value="${escapeHtmlAttr(c)}" ${c === item.category ? 'selected' : ''}>${escapeHtmlAttr(c)}</option>`).join('')}
                </select>
                <select id="editLedgerMethod_${item.id}"
                        style="background:#1c2128; color:#e2e8f0; border:1px solid #444; border-radius:5px; padding:5px 7px; font-weight:bold; font-size:0.84em;">
                    <option value="card" ${curMethod === 'card' ? 'selected' : ''}>💳 카드결제</option>
                    <option value="transfer" ${curMethod === 'transfer' ? 'selected' : ''}>🏦 계좌이체</option>
                    <option value="cash" ${curMethod === 'cash' ? 'selected' : ''}>💵 현금</option>
                </select>
                <input type="number" id="editLedgerAmount_${item.id}" value="${item.amount}" min="0" step="1000"
                       oninput="if(typeof renderEditReceiptItemsEditor==='function')renderEditReceiptItemsEditor(${item.id});"
                       onkeydown="if(event.key==='Enter')submitEditFeeLedgerEntry(${item.id});"
                       style="width:110px; background:#1c2128; color:#ffeb3b; border:1px solid #444; border-radius:5px; padding:5px 7px; text-align:right; font-weight:bold; font-size:0.85em;">
                <input type="text" id="editLedgerDesc_${item.id}" value="${escapeHtmlAttr(item.description || '')}" placeholder="내용 메모 (예: 본인카드 결제, 구장비)"
                       onkeydown="if(event.key==='Enter')submitEditFeeLedgerEntry(${item.id});"
                       style="flex:1; min-width:140px; background:#1c2128; color:#fff; border:1px solid #444; border-radius:5px; padding:5px 8px; font-size:0.84em;">
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:8px; padding-top:7px; border-top:1px dashed #2d3748;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:0.82em;">
                    <input type="file" id="editLedgerReceiptInput_${item.id}" accept="image/*" style="display:none;" onchange="onSelectEditReceiptFile(${item.id}, this)">
                    <button type="button" onclick="document.getElementById('editLedgerReceiptInput_${item.id}').click()" class="att-btn-sm" style="background:#1e293b; color:#38bdf8; border:1px solid #38bdf8;">
                        📷 ${hasExistingReceipt ? '영수증 교체' : '영수증 첨부'}
                    </button>
                    <button type="button" onclick="runEditReceiptAiScan(${item.id})" class="att-btn-sm" style="background:#1e293b; color:#ffeb3b; border:1px solid #f59e0b;" title="첨부 또는 기존 영수증을 Gemini AI로 다시 분석합니다">
                        ✨ AI 품목 스캔
                    </button>
                    <span id="editLedgerReceiptStatus_${item.id}">
                        ${hasExistingReceipt
                            ? `<span style="color:#7dd3fc;">기존 영수증 보관 중</span> <button type="button" onclick="toggleEditRemoveReceipt(${item.id})" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d; margin-left:4px;">영수증 삭제</button>`
                            : `<span style="color:#64748b;">첨부된 영수증 없음</span>`}
                    </span>
                </div>
                <div style="display:flex; gap:5px;">
                    <button type="button" onclick="submitEditFeeLedgerEntry(${item.id})" class="att-btn-sm"
                            style="background:#00e676; color:#000; border:none; font-weight:bold; padding:5px 12px;">저장</button>
                    <button type="button" onclick="cancelEditFeeLedgerEntry()" class="att-btn-sm"
                            style="background:#334155; color:#e2e8f0; border:1px solid #475569; padding:5px 12px;">취소</button>
                </div>
            </div>
            <div id="editLedgerItemsEditorWrap_${item.id}">${itemsEditorHtml}</div>
        </div>
    `;
}

// =========================================================================
// 2. 5대 뷰 탭 본문 렌더링
// =========================================================================

function buildActiveTabBodyHtml() {
    const data = feeSettlementState.data;
    if (!data) return '';

    const activeTab = feeSettlementState.activeTab || 'BANK';
    const kw = (feeSettlementState.searchKeyword || '').trim().toLowerCase();
    const txFilter = feeSettlementState.filterTxType || 'ALL';
    const catFilter = feeSettlementState.filterCategory || 'ALL';

    const ledger = data.ledger_entries || [];
    const bankTxs = data.bank_transactions || [];
    const dailyList = data.daily_fee_summary || [];
    const memberList = data.member_summary || [];

    // 1) 🏦 통장식 통합 거래내역 탭
    if (activeTab === 'BANK') {
        const filteredTxs = bankTxs.filter(tx => {
            if (txFilter === 'IN' && tx.in_amount <= 0) return false;
            if (txFilter === 'OUT' && tx.out_amount <= 0) return false;
            if (txFilter === 'CARD' && tx.payment_method !== 'card') return false;
            if (txFilter === 'RECEIPT' && !tx.receipt_image) return false;
            if (catFilter !== 'ALL' && tx.category !== catFilter) return false;
            if (kw) {
                const itemsHay = _getItemsSearchHaystack(tx.items);
                const hay = `${tx.tx_date} ${tx.category} ${tx.title} ${tx.recorded_name || ''} ${tx.current_name || ''} ${tx.description} ${itemsHay} ${getPaymentMethodPlainLabel(tx.payment_method)}`.toLowerCase();
                if (!hay.includes(kw)) return false;
            }
            return true;
        });

        if (filteredTxs.length === 0) {
            return `<div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:34px 16px; text-align:center; color:#64748b; font-size:0.9em;">조건에 일치하는 통장 거래내역이 없습니다.</div>`;
        }

        const rowsHtml = filteredTxs.map(tx => {
            if (tx.ledger_id && Number(feeSettlementState.editingEntryId) === Number(tx.ledger_id)) {
                const targetItem = ledger.find(x => Number(x.id) === Number(tx.ledger_id));
                if (targetItem) {
                    return `<tr><td colspan="7">${buildInlineEditLedgerRowHtml(targetItem)}</td></tr>`;
                }
            }

            const isFeeIn = tx.tx_type === 'fee_income';
            const isExtraIn = tx.tx_type === 'extra_income';
            const typeBadge = isFeeIn
                ? `<span class="att-badge" style="background:rgba(0,230,118,0.16); color:#00e676; border:1px solid #00e676;">회비입금</span>`
                : (isExtraIn
                    ? `<span class="att-badge" style="background:rgba(56,189,248,0.18); color:#38bdf8; border:1px solid #38bdf8;">기타수입</span>`
                    : `<span class="att-badge" style="background:rgba(244,63,94,0.18); color:#fda4af; border:1px solid #f43f5e;">지출</span>`);

            const methodTag = getPaymentMethodBadgeHtml(tx.payment_method);
            const safeRecUrlJs = escapeJsStr(tx.receipt_url || '');

            const thumbHtml = tx.receipt_url && tx.ledger_id
                ? `<img src="${escapeHtmlAttr(tx.receipt_url)}" onerror="fallbackLoadAuthenticatedReceiptImg(this, '${safeRecUrlJs}')" alt="영수증" class="settle-thumb" onclick="openReceiptViewerModal(${tx.ledger_id})" title="클릭하여 영수증 크게보기">`
                : '';

            const renamedTagHtml = (isFeeIn && tx.current_name && tx.recorded_name && tx.current_name !== tx.recorded_name)
                ? `<span class="att-badge" style="background:rgba(165,180,252,0.18); color:#a5b4fc; border:1px solid #6366f1; margin-left:4px;" title="현재 변경된 회원명">현:${escapeHtmlAttr(tx.current_name)}</span>`
                : '';

            const txItems = Array.isArray(tx.items) ? tx.items : [];
            const isExpanded = tx.ledger_id ? _isLedgerItemsExpanded(tx.ledger_id) : false;
            const itemsToggleBtnHtml = (tx.ledger_id && txItems.length > 0)
                ? `<button type="button" onclick="toggleLedgerItemsExpand(${tx.ledger_id})" class="att-btn-sm" style="background:${isExpanded ? '#0284c7' : '#162230'}; color:${isExpanded ? '#fff' : '#7dd3fc'}; border:1px solid #38bdf8; margin-left:5px;">📋 품목 ${txItems.length}건 ${isExpanded ? '▲' : '▼'}</button>`
                : '';

            const subNote = tx.description && tx.description !== tx.title
                ? `<div style="font-size:0.8em; color:#94a3b8; margin-top:2px;">${escapeHtmlAttr(tx.description)}</div>`
                : '';

            const actionHtml = tx.ledger_id
                ? `<div style="display:flex; gap:4px; justify-content:center; flex-wrap:wrap;">
                       ${tx.receipt_url ? `<button type="button" onclick="openReceiptViewerModal(${tx.ledger_id})" class="att-btn-sm" style="background:#064e3b; color:#6ee7b7; border:1px solid #10b981;">🧾영수증</button>` : ''}
                       <button type="button" onclick="startEditFeeLedgerEntry(${tx.ledger_id})" class="att-btn-sm" style="background:#1e3a5f; color:#7dd3fc; border:1px solid #0284c7;">수정</button>
                       <button type="button" onclick="deleteFeeLedgerEntry(${tx.ledger_id})" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d;">✕</button>
                   </div>`
                : `<button type="button" onclick="jumpToAttendanceDateFromSettlement('${tx.meeting_date || tx.tx_date}')" class="att-btn-sm" style="background:#1e293b; color:#94a3b8; border:1px solid #334155;">출석부</button>`;

            const expandedRowHtml = (isExpanded && txItems.length > 0)
                ? `<tr><td colspan="7" style="background:#0b1016; padding:6px 10px;">${buildExpandedLedgerItemsHtml(txItems, tx.ledger_id)}</td></tr>`
                : '';

            return `
                <tr>
                    <td style="text-align:center; color:#cbd5e1; white-space:nowrap;">${escapeHtmlAttr(tx.tx_date)}</td>
                    <td style="text-align:center; white-space:nowrap;">${typeBadge} <div style="margin-top:2px;">${methodTag}</div></td>
                    <td style="text-align:left;">
                        <div style="display:flex; align-items:center; gap:8px;">
                            ${thumbHtml}
                            <div>
                                <div>
                                    <span style="color:#38bdf8; font-weight:bold; margin-right:4px;">[${escapeHtmlAttr(tx.category)}]</span>
                                    <strong style="color:#fff;">${escapeHtmlAttr(tx.title)}</strong>${renamedTagHtml}${itemsToggleBtnHtml}
                                </div>
                                ${subNote}
                            </div>
                        </div>
                    </td>
                    <td style="text-align:right; color:#00e676; font-weight:bold; white-space:nowrap;">${tx.in_amount > 0 ? `+${formatWon(tx.in_amount)}` : '-'}</td>
                    <td style="text-align:right; color:#ff8a80; font-weight:bold; white-space:nowrap;">${tx.out_amount > 0 ? `-${formatWon(tx.out_amount)}` : '-'}</td>
                    <td style="text-align:right; white-space:nowrap;">
                        <strong style="color:#ffeb3b;">${formatWon(tx.running_balance)}</strong>
                        <div style="font-size:0.73em; color:#64748b;">🏦${(tx.running_transfer_balance / 10000).toFixed(1)}만 · 💵${(tx.running_cash_balance / 10000).toFixed(1)}만</div>
                    </td>
                    <td style="text-align:center; white-space:nowrap;">${actionHtml}</td>
                </tr>
                ${expandedRowHtml}
            `;
        }).join('');

        return `
            <div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; overflow-x:auto;">
                <table class="settle-bank-table">
                    <thead>
                        <tr>
                            <th>거래일자</th>
                            <th>구분/수단</th>
                            <th style="text-align:left;">분류 · 내역 (영수증·품목 클릭 시 상세보기)</th>
                            <th style="text-align:right;">입금액(+)</th>
                            <th style="text-align:right;">출금액(-)</th>
                            <th style="text-align:right;">누적잔액</th>
                            <th>관리</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
        `;
    }

    // 2) 📒 지출 · 기타수입 전용 탭
    if (activeTab === 'LEDGER') {
        const filteredLedger = ledger.filter(item => {
            if (txFilter === 'IN' && item.entry_type !== 'income') return false;
            if (txFilter === 'OUT' && item.entry_type !== 'expense') return false;
            if (txFilter === 'CARD' && item.payment_method !== 'card') return false;
            if (txFilter === 'RECEIPT' && !item.receipt_image) return false;
            if (catFilter !== 'ALL' && item.category !== catFilter) return false;
            if (kw) {
                const itemsHay = _getItemsSearchHaystack(item.items);
                const hay = `${item.entry_date} ${item.category} ${item.description || ''} ${itemsHay} ${getPaymentMethodPlainLabel(item.payment_method)}`.toLowerCase();
                if (!hay.includes(kw)) return false;
            }
            return true;
        });

        if (filteredLedger.length === 0) {
            return `<div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:34px 16px; text-align:center; color:#64748b; font-size:0.9em;">조건에 일치하는 지출 또는 기타 수입 내역이 없습니다.<br>우측 상단 <strong>[➕ 지출·수입 등록하기]</strong> 버튼을 눌러 카드/이체/현금 내역과 영수증을 추가하세요.</div>`;
        }

        const listHtml = filteredLedger.map(item => {
            if (Number(feeSettlementState.editingEntryId) === Number(item.id)) {
                return buildInlineEditLedgerRowHtml(item);
            }
            const isInc = item.entry_type === 'income';
            const badgeStyle = isInc
                ? 'background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid #38bdf8;'
                : 'background:rgba(244,63,94,0.2); color:#fda4af; border:1px solid #f43f5e;';
            const methodBadge = getPaymentMethodBadgeHtml(item.payment_method);
            const safeRecUrlJs = escapeJsStr(item.receipt_url || '');
            const thumbHtml = item.receipt_url
                ? `<img src="${escapeHtmlAttr(item.receipt_url)}" onerror="fallbackLoadAuthenticatedReceiptImg(this, '${safeRecUrlJs}')" alt="영수증" class="settle-thumb" onclick="openReceiptViewerModal(${item.id})" title="클릭하여 영수증 사진 확인">`
                : '';
            const receiptBtnHtml = item.receipt_image
                ? `<button type="button" onclick="openReceiptViewerModal(${item.id})" class="att-btn-sm"
                           style="background:rgba(16,185,129,0.18); color:#6ee7b7; border:1px solid #10b981;">🧾 영수증 보기</button>`
                : '';

            const itemLines = Array.isArray(item.items) ? item.items : [];
            const isExpanded = _isLedgerItemsExpanded(item.id);
            const itemsToggleBtnHtml = itemLines.length > 0
                ? `<button type="button" onclick="toggleLedgerItemsExpand(${item.id})" class="att-btn-sm"
                           style="background:${isExpanded ? '#0284c7' : '#162230'}; color:${isExpanded ? '#fff' : '#7dd3fc'}; border:1px solid #38bdf8;">📋 품목 ${itemLines.length}건 ${isExpanded ? '▲' : '▼'}</button>`
                : '';
            const expandedBoxHtml = (isExpanded && itemLines.length > 0)
                ? `<div style="padding:2px 4px 8px 4px;">${buildExpandedLedgerItemsHtml(itemLines, item.id)}</div>`
                : '';

            return `
                <div class="att-row" style="padding:10px 8px;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        ${thumbHtml}
                        <span style="color:#94a3b8; font-size:0.84em;">${escapeHtmlAttr(item.entry_date)}</span>
                        <span class="att-badge" style="${badgeStyle}">${isInc ? '기타수입' : '지출'}</span>
                        <strong style="color:#fff; font-size:0.92em;">[${escapeHtmlAttr(item.category)}]</strong>
                        ${methodBadge}
                        ${item.description ? `<span style="color:#e2e8f0; font-size:0.88em;">· ${escapeHtmlAttr(item.description)}</span>` : ''}
                        ${itemsToggleBtnHtml}
                        ${receiptBtnHtml}
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                        <strong style="color:${isInc ? '#38bdf8' : '#ff8a80'}; font-size:1em; margin-right:4px;">${isInc ? '+' : '-'}${formatWon(item.amount)}</strong>
                        <button type="button" onclick="startEditFeeLedgerEntry(${item.id})" class="att-btn-sm" style="background:#1e3a5f; color:#7dd3fc; border:1px solid #0284c7;">수정</button>
                        <button type="button" onclick="deleteFeeLedgerEntry(${item.id})" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d;">삭제</button>
                    </div>
                </div>
                ${expandedBoxHtml}
            `;
        }).join('');

        return `<div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:8px 10px;">${listHtml}</div>`;
    }

    // 3) 🖼️ 영수증 갤러리 모아보기 탭
    if (activeTab === 'GALLERY') {
        const receiptItems = ledger.filter(item => {
            if (!item.receipt_url) return false;
            if (txFilter === 'CARD' && item.payment_method !== 'card') return false;
            if (catFilter !== 'ALL' && item.category !== catFilter) return false;
            if (kw) {
                const itemsHay = _getItemsSearchHaystack(item.items);
                const hay = `${item.entry_date} ${item.category} ${item.description || ''} ${itemsHay} ${getPaymentMethodPlainLabel(item.payment_method)}`.toLowerCase();
                if (!hay.includes(kw)) return false;
            }
            return true;
        });

        if (receiptItems.length === 0) {
            return `
                <div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:40px 16px; text-align:center; color:#94a3b8;">
                    <div style="font-size:2.2em; margin-bottom:8px;">🧾</div>
                    <div style="font-weight:bold; color:#e2e8f0; margin-bottom:4px;">이 기간에 첨부된 영수증 사진이 없습니다.</div>
                    <div style="font-size:0.85em; color:#64748b;">상단 <strong>[➕ 지출·수입 등록하기]</strong>에서 폰으로 찍은 카드/현금 영수증을 첨부하면 이곳에 모아집니다.</div>
                </div>
            `;
        }

        const cardsHtml = receiptItems.map(item => {
            const safeRecUrlJs = escapeJsStr(item.receipt_url || '');
            const dlNameJs = escapeJsStr(`영수증_${item.entry_date}_${item.category}.jpg`);
            const itemCount = Array.isArray(item.items) ? item.items.length : 0;
            const itemBadgeHtml = itemCount > 0
                ? `<span style="position:absolute; top:7px; right:7px; background:rgba(2,132,199,0.88); color:#fff; font-size:0.72em; font-weight:bold; padding:2px 7px; border-radius:4px;">📋 품목 ${itemCount}건</span>`
                : '';

            return `
                <div class="settle-gallery-card">
                    <div class="settle-gallery-img-wrap" onclick="openReceiptViewerModal(${item.id})">
                        <img src="${escapeHtmlAttr(item.receipt_url)}" onerror="fallbackLoadAuthenticatedReceiptImg(this, '${safeRecUrlJs}')" alt="영수증" loading="lazy">
                        <span style="position:absolute; top:7px; left:7px; background:rgba(0,0,0,0.75); color:#ffeb3b; font-size:0.75em; font-weight:bold; padding:2px 7px; border-radius:4px;">
                            ${escapeHtmlAttr(item.entry_date)}
                        </span>
                        ${itemBadgeHtml}
                        <span style="position:absolute; bottom:7px; right:7px; background:rgba(0,0,0,0.78); color:#38bdf8; font-size:0.74em; font-weight:bold; padding:2px 7px; border-radius:4px;">
                            🔍 클릭 확대
                        </span>
                    </div>
                    <div style="padding:10px; display:flex; flex-direction:column; gap:4px; flex:1; justify-content:space-between;">
                        <div>
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
                                <span style="color:#7dd3fc; font-size:0.8em; font-weight:bold;">[${escapeHtmlAttr(item.category)}]</span>
                                <strong style="color:#ff8a80; font-size:0.95em;">-${formatWon(item.amount)}</strong>
                            </div>
                            <div style="color:#cbd5e1; font-size:0.82em; margin-top:4px; word-break:break-all;">
                                ${escapeHtmlAttr(item.description || '메모 없음')}
                            </div>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; padding-top:6px; border-top:1px solid #1f2937;">
                            <span>${getPaymentMethodBadgeHtml(item.payment_method)}</span>
                            <div style="display:flex; gap:4px;">
                                <button type="button" onclick="startEditFeeLedgerEntry(${item.id})" class="att-btn-sm" style="background:#1e3a5f; color:#7dd3fc; border:1px solid #0284c7;">수정</button>
                                <button type="button" onclick="downloadReceiptImageFile('${safeRecUrlJs}', '${dlNameJs}')"
                                        class="att-btn-sm" style="background:#064e3b; color:#6ee7b7; border:1px solid #10b981;">저장</button>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        return `<div class="settle-gallery-grid">${cardsHtml}</div>`;
    }

    // 4) 📅 모임 일자별 수납 탭
    if (activeTab === 'DAILY') {
        if (dailyList.length === 0) {
            return `<div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:30px; text-align:center; color:#64748b;">선택한 기간에 등록된 정기모임 수납 내역이 없습니다.</div>`;
        }
        return `
            <div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; overflow-x:auto;">
                <table class="settle-bank-table" style="text-align:center;">
                    <thead>
                        <tr>
                            <th>모임 일자</th>
                            <th>등록/총인원</th>
                            <th>수납팀</th>
                            <th>🏦 계좌이체</th>
                            <th>💵 현장현금</th>
                            <th>수납 합계</th>
                            <th>미납액</th>
                            <th>출석부 이동</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${dailyList.map(d => `
                            <tr>
                                <td style="font-weight:bold; color:#fff;">${d.date}</td>
                                <td style="color:#cbd5e1;">${d.total_teams}팀 (${d.total_headcount}명)</td>
                                <td style="color:#00e676; font-weight:bold;">${d.paid_teams}/${d.total_teams}팀</td>
                                <td style="color:#38bdf8;">${formatWon(d.transfer_amount)}</td>
                                <td style="color:#86efac;">${formatWon(d.cash_amount)}</td>
                                <td style="color:#ffeb3b; font-weight:bold;">${formatWon(d.paid_amount)}</td>
                                <td style="color:${d.unpaid_amount > 0 ? '#ff8a80' : '#64748b'};">${d.unpaid_amount > 0 ? formatWon(d.unpaid_amount) : '-'}</td>
                                <td>
                                    <button type="button" onclick="jumpToAttendanceDateFromSettlement('${d.date}')" class="att-btn-sm" style="background:#1e293b; color:#38bdf8; border:1px solid #334155;">출석부 보기</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    // 5) 👤 회원별 납부 현황 탭 (고유번호 통합 + 이전 이름 검색 및 표기)
    const filteredMembers = memberList.filter(m => {
        if (!kw) return true;
        const nameHit = (m.player_name || '').toLowerCase().includes(kw);
        const formerHit = Array.isArray(m.former_names) && m.former_names.some(fn => String(fn || '').toLowerCase().includes(kw));
        const idHit = m.player_id != null && `#${m.player_id}` === kw;
        return nameHit || formerHit || idHit;
    });
    if (filteredMembers.length === 0) {
        return `<div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; padding:30px; text-align:center; color:#64748b;">조회할 회원 데이터가 없습니다.</div>`;
    }
    return `
        <div style="background:#0d1117; border:1px solid #30363d; border-radius:10px; overflow-x:auto;">
            <table class="settle-bank-table" style="text-align:center;">
                <thead>
                    <tr>
                        <th style="text-align:left;">선수명</th>
                        <th>수지</th>
                        <th>참석횟수(총인원)</th>
                        <th>납부건수</th>
                        <th>납부 총액</th>
                        <th>미납건수</th>
                        <th>미납 잔액</th>
                    </tr>
                </thead>
                <tbody>
                    ${filteredMembers.map(m => {
                        const formerList = Array.isArray(m.former_names) ? m.former_names.filter(Boolean) : [];
                        const formerTag = formerList.length > 0
                            ? `<span style="color:#a5b4fc; font-size:0.78em; font-weight:normal; margin-left:5px;">(구: ${escapeHtmlAttr(formerList.join(', '))})</span>`
                            : '';
                        return `
                            <tr>
                                <td style="text-align:left; font-weight:bold; color:#fff;">
                                    ${escapeHtmlAttr(m.player_name)}${formerTag}
                                    ${!m.is_member ? '<span class="att-badge" style="background:rgba(168,85,247,0.22); color:#d8b4fe; margin-left:4px;">외부</span>' : ''}
                                </td>
                                <td style="color:var(--accent);">${m.handicap}</td>
                                <td style="color:#cbd5e1;">${m.attended_days}회${m.total_headcount > m.attended_days ? ` (${m.total_headcount}인)` : ''}</td>
                                <td style="color:#38bdf8;">${m.paid_count}건</td>
                                <td style="color:#00e676; font-weight:bold;">${formatWon(m.paid_amount)}</td>
                                <td style="color:${m.unpaid_count > 0 ? '#ff8a80' : '#64748b'};">${m.unpaid_count > 0 ? `${m.unpaid_count}건` : '-'}</td>
                                <td style="color:${m.unpaid_amount > 0 ? '#ff8a80' : '#64748b'}; font-weight:bold;">${m.unpaid_amount > 0 ? formatWon(m.unpaid_amount) : '-'}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function renderSettlementTabContentOnly() {
    const container = document.getElementById('settleDynamicTabBody');
    if (container) {
        container.innerHTML = buildActiveTabBodyHtml();
    }
}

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

    bodyEl.innerHTML = `
        ${collapsibleAddFormHtml}
        ${periodToolbarHtml}
        ${kpiHtml}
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