// static/js/fee/club_fee_settlement_ui_part02.js — club_fee_settlement_ui.js 분할본 (2/3, 원본 L133-L505)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function buildActiveTabBodyHtml (원본 L133-L498)
//   - function renderSettlementTabContentOnly (원본 L500-L505)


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
                        <th>회비면제</th>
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
                                    ${m.fee_exempt ? '<span class="att-badge" style="background:rgba(56,189,248,0.18); color:#38bdf8; border:1px solid #38bdf8; margin-left:4px;">면제</span>' : ''}
                                    ${!m.is_member ? '<span class="att-badge" style="background:rgba(168,85,247,0.22); color:#d8b4fe; margin-left:4px;">외부</span>' : ''}
                                </td>
                                <td style="text-align:center;">
                                    ${m.is_member && m.player_id != null
                                        ? `<input type="checkbox" ${m.fee_exempt ? 'checked' : ''} onchange="toggleMemberFeeExemptFromSettlement(${m.player_id}, '${escapeJsStr(m.player_name)}', this.checked, this)" title="회비면제 체크" style="width:17px; height:17px; cursor:pointer;">`
                                        : '<span style="color:#475569;">-</span>'}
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

function toggleMemberFeeExemptFromSettlement(playerId, playerName, checked, checkboxEl) {
    const clubName = feeSettlementState.clubName;
    if (!clubName || playerId == null) return;
    if (checkboxEl) checkboxEl.disabled = true;
    fetch('/api/clubs/member_fees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            club_name: clubName,
            exemptions_by_id: { [playerId]: Boolean(checked) }
        })
    }).then(r => r.json()).then(data => {
        if (data.status !== 'ok') {
            alert(data.message || '회비면제 저장에 실패했습니다.');
            if (checkboxEl) { checkboxEl.checked = !checked; checkboxEl.disabled = false; }
            return;
        }
        const pObj = (cachedPlayers || []).find(p => Number(p.id) === Number(playerId));
        if (pObj) pObj.fee_exempt = checked ? 1 : 0;
        if (typeof fetchClubFeeSettlement === 'function') {
            fetchClubFeeSettlement(clubName, feeSettlementState.month);
        }
        if (typeof fetchClubAttendance === 'function') {
            const st = typeof getClubAttendanceState === 'function' ? getClubAttendanceState(clubName) : null;
            const targetDate = st?.selectedDate || getTodayDatePrefix();
            fetchClubAttendance(clubName, targetDate, targetDate.slice(0, 7), true);
        }
    }).catch(err => {
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
        if (checkboxEl) { checkboxEl.checked = !checked; checkboxEl.disabled = false; }
    });
}
