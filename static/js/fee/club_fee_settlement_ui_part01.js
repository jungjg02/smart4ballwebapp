// static/js/fee/club_fee_settlement_ui_part01.js — club_fee_settlement_ui.js 분할본 (1/3, 원본 L11-L127)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function _getItemsSearchHaystack (원본 L11-L16)
//   - function _isLedgerItemsExpanded (원본 L18-L22)
//   - function buildExpandedLedgerItemsHtml (원본 L24-L60)
//   - function buildInlineEditLedgerRowHtml (원본 L62-L127)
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