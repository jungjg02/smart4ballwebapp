// static/js/fee/club_fee_settlement_receipt_part03.js — club_fee_settlement_receipt.js 분할본 (3/4, 원본 L698-L1028)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function applyItemsSumToLedgerAmount (원본 L698-L706)
//   - function onSelectNewReceiptFile (원본 L712-L757)
//   - function clearNewReceiptFile (원본 L759-L776)
//   - function updateNewReceiptPreviewUI (원본 L778-L817)
//   - function onSelectEditReceiptFile (원본 L819-L843)
//   - function toggleEditRemoveReceipt (원본 L845-L856)
//   - function updateEditReceiptPreviewUI (원본 L858-L875)
//   - function openReceiptViewerModal (원본 L877-L951)
//   - function copyMonthlySettlementReport (원본 L957-L1028)


function applyItemsSumToLedgerAmount(mode, entryId = null) {
    const items = _getItemsArrayByMode(mode);
    const itemsSum = items.reduce((acc, it) => acc + (parseInt(it.amount, 10) || 0), 0);
    if (itemsSum <= 0) return;
    const amtInp = document.getElementById(mode === 'edit' ? `editLedgerAmount_${entryId}` : 'settleLedgerAmount');
    if (amtInp) amtInp.value = String(itemsSum);
    if (mode === 'edit') renderEditReceiptItemsEditor(entryId);
    else renderNewReceiptItemsEditor();
}

// =========================================================================
// 3. 영수증 첨부 미리보기 UI & 확대 뷰어 모달
// =========================================================================

function onSelectNewReceiptFile(inputEl) {
    const rawFile = inputEl?.files?.[0] || null;
    if (feeSettlementState.pendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.pendingReceiptPreviewUrl); } catch (e) {}
        feeSettlementState.pendingReceiptPreviewUrl = '';
    }
    feeSettlementState.pendingReceiptFile = rawFile;
    feeSettlementState.pendingReceiptReadyPromise = null;
    feeSettlementState.pendingItems = [];
    feeSettlementState.ocrStatusText = '';
    feeSettlementState.ocrEngineUsed = '';

    if (rawFile) {
        // 영수증 사진을 첨부하는 경우 실무상 카드영수증이 가장 많으므로 기본값을 카드결제로 우선 세팅
        const methodSel = document.getElementById('settleLedgerMethod');
        if (methodSel && methodSel.value === 'transfer') {
            methodSel.value = 'card';
        }
        feeSettlementState.pendingReceiptPreviewUrl = URL.createObjectURL(rawFile);
        updateNewReceiptPreviewUI();
        renderNewReceiptItemsEditor();

        const prepPromise = prepareReceiptFileForUpload(rawFile, 1400, 0.84).then((preparedFile) => {
            if (feeSettlementState.pendingReceiptReadyPromise !== prepPromise || !preparedFile) {
                return preparedFile;
            }
            feeSettlementState.pendingReceiptFile = preparedFile;
            if (feeSettlementState.pendingReceiptPreviewUrl) {
                try { URL.revokeObjectURL(feeSettlementState.pendingReceiptPreviewUrl); } catch (e) {}
            }
            feeSettlementState.pendingReceiptPreviewUrl = URL.createObjectURL(preparedFile);
            updateNewReceiptPreviewUI();
            return preparedFile;
        });
        feeSettlementState.pendingReceiptReadyPromise = prepPromise;

        prepPromise.then((preparedFile) => {
            if (feeSettlementState.pendingReceiptReadyPromise === prepPromise && preparedFile) {
                runReceiptAutoRecognition(preparedFile);
            }
        });
    } else {
        updateNewReceiptPreviewUI();
        renderNewReceiptItemsEditor();
    }
}

function clearNewReceiptFile() {
    if (feeSettlementState.pendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.pendingReceiptPreviewUrl); } catch (e) {}
    }
    feeSettlementState.pendingReceiptFile = null;
    feeSettlementState.pendingReceiptReadyPromise = null;
    feeSettlementState.pendingReceiptPreviewUrl = '';
    feeSettlementState.pendingItems = [];
    feeSettlementState.ocrRunning = false;
    feeSettlementState.ocrStatusText = '';
    feeSettlementState.ocrEngineUsed = '';
    const fileInp = document.getElementById('settleLedgerReceiptInput');
    if (fileInp) fileInp.value = '';
    const itemsWrap = document.getElementById('settleLedgerItemsEditorWrap');
    if (itemsWrap) itemsWrap.dataset.forceOpen = '';
    updateNewReceiptPreviewUI();
    renderNewReceiptItemsEditor();
}

function updateNewReceiptPreviewUI() {
    const wrapEl = document.getElementById('settleLedgerReceiptPreviewWrap');
    const btnLabelEl = document.getElementById('settleLedgerReceiptBtnLabel');
    const file = feeSettlementState.pendingReceiptFile;

    if (btnLabelEl) {
        btnLabelEl.innerText = file ? '📷 영수증 변경' : '📷 폰 영수증 첨부';
    }
    if (!wrapEl) return;

    if (!file) {
        wrapEl.style.display = 'none';
        wrapEl.innerHTML = '';
        return;
    }

    const kbSize = Math.max(1, Math.round(file.size / 1024));
    const sizeText = kbSize >= 1024 ? `${(kbSize / 1024).toFixed(1)}MB` : `${kbSize}KB`;
    const ocrColor = feeSettlementState.ocrRunning ? '#fbbf24' : '#00e676';

    wrapEl.style.display = 'flex';
    wrapEl.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; width:100%; background:#0d1117; border:1px solid #38bdf8; border-radius:7px; padding:6px 10px; font-size:0.82em;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                ${feeSettlementState.pendingReceiptPreviewUrl ? `<img src="${feeSettlementState.pendingReceiptPreviewUrl}" alt="미리보기" style="width:40px; height:40px; object-fit:cover; border-radius:5px; border:1px solid #334155;">` : '🧾'}
                <div>
                    <div>
                        <strong style="color:#7dd3fc;">${escapeHtmlAttr(file.name)}</strong>
                        <span style="color:#94a3b8; margin-left:4px;">(${sizeText})</span>
                    </div>
                    ${feeSettlementState.ocrStatusText ? `<div style="color:${ocrColor}; font-size:0.92em; margin-top:2px; font-weight:bold;">${escapeHtmlAttr(feeSettlementState.ocrStatusText)}</div>` : ''}
                </div>
            </div>
            <div style="display:flex; gap:5px; align-items:center;">
                ${!feeSettlementState.ocrRunning ? `<button type="button" onclick="runReceiptAutoRecognition(feeSettlementState.pendingReceiptFile)" class="att-btn-sm" style="background:#1e293b; color:#ffeb3b; border:1px solid #475569;">✨ AI 다시 스캔</button>` : ''}
                <button type="button" onclick="clearNewReceiptFile()" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d;">✕ 첨부취소</button>
            </div>
        </div>
    `;
}

function onSelectEditReceiptFile(entryId, inputEl) {
    const rawFile = inputEl?.files?.[0] || null;
    if (feeSettlementState.editPendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.editPendingReceiptPreviewUrl); } catch (e) {}
        feeSettlementState.editPendingReceiptPreviewUrl = '';
    }
    feeSettlementState.editPendingReceiptFile = rawFile;
    feeSettlementState.editPendingReceiptReadyPromise = null;

    if (rawFile) {
        feeSettlementState.editRemoveReceipt = false;
        feeSettlementState.editPendingReceiptPreviewUrl = URL.createObjectURL(rawFile);

        const prepPromise = prepareReceiptFileForUpload(rawFile, 1400, 0.84).then((preparedFile) => {
            if (feeSettlementState.editPendingReceiptReadyPromise !== prepPromise || !preparedFile) {
                return preparedFile;
            }
            feeSettlementState.editPendingReceiptFile = preparedFile;
            updateEditReceiptPreviewUI(entryId);
            return preparedFile;
        });
        feeSettlementState.editPendingReceiptReadyPromise = prepPromise;
    }
    updateEditReceiptPreviewUI(entryId);
}

function toggleEditRemoveReceipt(entryId) {
    if (feeSettlementState.editPendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.editPendingReceiptPreviewUrl); } catch (e) {}
        feeSettlementState.editPendingReceiptPreviewUrl = '';
    }
    feeSettlementState.editPendingReceiptFile = null;
    feeSettlementState.editPendingReceiptReadyPromise = null;
    const inp = document.getElementById(`editLedgerReceiptInput_${entryId}`);
    if (inp) inp.value = '';
    feeSettlementState.editRemoveReceipt = !feeSettlementState.editRemoveReceipt;
    updateEditReceiptPreviewUI(entryId);
}

function updateEditReceiptPreviewUI(entryId) {
    const statusEl = document.getElementById(`editLedgerReceiptStatus_${entryId}`);
    if (!statusEl) return;

    const ledger = feeSettlementState.data?.ledger_entries || [];
    const targetItem = ledger.find(x => Number(x.id) === Number(entryId));
    const existingReceipt = targetItem?.receipt_image || '';

    if (feeSettlementState.editPendingReceiptFile) {
        statusEl.innerHTML = `<span style="color:#00e676; font-weight:bold;">새 영수증 선택됨: ${escapeHtmlAttr(feeSettlementState.editPendingReceiptFile.name)}</span>`;
    } else if (feeSettlementState.editRemoveReceipt) {
        statusEl.innerHTML = `<span style="color:#ff8a80; font-weight:bold;">기존 영수증 삭제 예정 (저장 시 반영)</span> <button type="button" onclick="toggleEditRemoveReceipt(${entryId})" class="att-btn-sm" style="background:#334155; color:#fff; border:none; margin-left:4px;">취소</button>`;
    } else if (existingReceipt) {
        statusEl.innerHTML = `<span style="color:#7dd3fc;">기존 영수증 보관 중</span> <button type="button" onclick="toggleEditRemoveReceipt(${entryId})" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d; margin-left:4px;">영수증 삭제</button>`;
    } else {
        statusEl.innerHTML = `<span style="color:#64748b;">첨부된 영수증 없음</span>`;
    }
}

function openReceiptViewerModal(entryId) {
    const ledger = (feeSettlementState.data?.ledger_entries || []).filter(x => Boolean(x.receipt_url));
    const curIdx = ledger.findIndex(x => Number(x.id) === Number(entryId));
    if (curIdx === -1) {
        return alert('첨부된 영수증 이미지를 찾을 수 없습니다.');
    }

    const item = ledger[curIdx];
    const prevItem = curIdx > 0 ? ledger[curIdx - 1] : null;
    const nextItem = curIdx < ledger.length - 1 ? ledger[curIdx + 1] : null;

    const existingModal = document.getElementById('receiptImageViewerOverlay');
    if (existingModal) existingModal.remove();

    const imgUrl = _buildCacheBustedReceiptUrl(item.receipt_url);
    const safeRawUrlJs = escapeJsStr(item.receipt_url);
    const downloadFilename = `영수증_${item.entry_date}_${item.category}.jpg`;
    const safeDownloadNameJs = escapeJsStr(downloadFilename);
    const methodText = getPaymentMethodPlainLabel(item.payment_method);
    const titleText = `🧾 영수증 (${curIdx + 1}/${ledger.length}) — ${item.entry_date} [${item.category} · ${methodText}] ${formatWon(item.amount)}`;
    const memoLine = item.description ? `<div style="color:#cbd5e1; font-size:0.88em; margin-bottom:8px;">내용: ${escapeHtmlAttr(item.description)}</div>` : '';

    const itemLines = Array.isArray(item.items) ? item.items : [];
    const itemsSummaryHtml = itemLines.length > 0 ? `
        <div style="background:#0d141d; border:1px solid #263446; border-radius:8px; padding:8px 10px; margin-top:8px; text-align:left; max-height:140px; overflow-y:auto;">
            <div style="font-size:0.8em; font-weight:bold; color:#7dd3fc; margin-bottom:5px;">📋 영수증 세부 품목 (${itemLines.length}건)</div>
            ${itemLines.map(sub => `
                <div style="display:flex; justify-content:space-between; gap:8px; font-size:0.82em; padding:2px 0; border-bottom:1px solid #1a2330;">
                    <span style="color:#e2e8f0;">${escapeHtmlAttr(sub.item_name)} <span style="color:#94a3b8;">×${sub.quantity}</span> <span style="color:#64748b; font-size:0.9em;">[${escapeHtmlAttr(sub.category)}]</span></span>
                    <strong style="color:${sub.amount < 0 ? '#38bdf8' : '#ffeb3b'}; white-space:nowrap;">${formatWon(sub.amount)}</strong>
                </div>
            `).join('')}
        </div>
    ` : '';

    const modalHtml = `
        <div id="receiptImageViewerOverlay" class="overlay" style="display:flex; z-index:3950; align-items:center; justify-content:center; background:rgba(0,0,0,0.92);"
             onclick="if(event.target.id==='receiptImageViewerOverlay') this.remove();">
            <div class="modal-container" style="max-width:740px; width:96%; max-height:94vh; background:#141920; border:2px solid #38bdf8; border-radius:12px; padding:16px; text-align:center; display:flex; flex-direction:column;">
                <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #2d3748; padding-bottom:10px; margin-bottom:10px; gap:8px;">
                    <h3 style="margin:0; color:#38bdf8; font-size:1.05em; text-align:left;">${escapeHtmlAttr(titleText)}</h3>
                    <button type="button" class="btn-danger" onclick="document.getElementById('receiptImageViewerOverlay').remove()" style="padding:4px 12px;">✕ 닫기</button>
                </div>
                ${memoLine}
                <div style="flex:1; overflow:auto; background:#090c10; border:1px solid #26303d; border-radius:8px; padding:8px; max-height:60vh;">
                    <img src="${escapeHtmlAttr(imgUrl)}" onerror="fallbackLoadAuthenticatedReceiptImg(this, '${safeRawUrlJs}')" alt="영수증 이미지" style="max-width:100%; height:auto; border-radius:6px; display:block; margin:0 auto;">
                </div>
                ${itemsSummaryHtml}
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:12px; flex-wrap:wrap;">
                    <div style="display:flex; gap:6px;">
                        <button type="button" ${prevItem ? `onclick="openReceiptViewerModal(${prevItem.id})"` : 'disabled'}
                                class="att-btn" style="background:#21262d; color:#fff; border:1px solid #444; padding:7px 12px; opacity:${prevItem ? '1' : '0.35'};">
                            ◀ 이전 영수증
                        </button>
                        <button type="button" ${nextItem ? `onclick="openReceiptViewerModal(${nextItem.id})"` : 'disabled'}
                                class="att-btn" style="background:#21262d; color:#fff; border:1px solid #444; padding:7px 12px; opacity:${nextItem ? '1' : '0.35'};">
                            다음 영수증 ▶
                        </button>
                    </div>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <a href="${escapeHtmlAttr(item.receipt_url)}" target="_blank" rel="noopener"
                           style="background:#0284c7; color:#fff; text-decoration:none; font-weight:bold; padding:7px 13px; border-radius:6px; font-size:0.85em;">
                            🔍 원본 크게보기
                        </a>
                        <button type="button" onclick="downloadReceiptImageFile('${safeRawUrlJs}', '${safeDownloadNameJs}')"
                                style="background:#00e676; color:#000; border:none; font-weight:bold; padding:7px 13px; border-radius:6px; font-size:0.85em; cursor:pointer;">
                            💾 사진 다운로드
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

// =========================================================================
// 4. 결산 보고서 단톡방 복사 & 엑셀(CSV) 내보내기 (카드결제 · 영수증 품목 반영)
// =========================================================================

function copyMonthlySettlementReport() {
    const data = feeSettlementState.data;
    if (!data || !data.summary) return;

    const clubName = data.club_name;
    const periodLabel = data.period_label || data.month;
    const s = data.summary;
    const ledger = data.ledger_entries || [];
    const expByCat = data.expense_by_category || [];
    const dailyList = data.daily_fee_summary || [];
    const expCard = Number(s.month_exp_card || 0);

    const netSign = s.month_net > 0 ? '+' : '';
    let text = `📊 [${clubName}] ${periodLabel} 회비 결산 보고\n`;
    text += `==============================\n`;
    text += `1️⃣ 전기 이월 잔액: ${formatWon(s.prev_balance)}\n`;
    text += `   └ 🏦 통장: ${formatWon(s.prev_transfer_balance)} / 💵 현금: ${formatWon(s.prev_cash_balance)}\n\n`;

    text += `2️⃣ 기간 총 수입: +${formatWon(s.month_total_income)}\n`;
    text += `   • 정기모임 회비: ${formatWon(s.month_fee_income)} (이체 ${formatWon(s.month_fee_transfer)} / 현금 ${formatWon(s.month_fee_cash)})\n`;
    if (s.month_extra_income > 0) {
        text += `   • 기타 수입(찬조 등): ${formatWon(s.month_extra_income)}\n`;
    }
    if (s.month_fee_unpaid > 0) {
        text += `   ※ 미납 회비 잔액: ${formatWon(s.month_fee_unpaid)}\n`;
    }
    text += `\n`;

    text += `3️⃣ 기간 총 지출: -${formatWon(s.month_expense)}\n`;
    text += `   └ 🏦 이체: ${formatWon(s.month_exp_transfer)} / 💳 카드: ${formatWon(expCard)} / 💵 현금: ${formatWon(s.month_exp_cash)}\n`;
    if (expByCat.length > 0) {
        text += `   [항목별 지출 소계]\n`;
        expByCat.forEach(c => {
            text += `   - ${c.category}: ${formatWon(c.amount)} (${c.count}건 · ${c.ratio}%)\n`;
        });
    }
    const expenses = ledger.filter(e => e.entry_type === 'expense');
    if (expenses.length > 0) {
        text += `   [상세 지출 내역]\n`;
        expenses.slice().reverse().forEach(e => {
            const memo = e.description ? ` (${e.description})` : '';
            const mTag = getPaymentMethodPlainLabel(e.payment_method);
            const recTag = e.receipt_image ? ' [🧾영수증]' : '';
            text += `   • ${e.entry_date.slice(5)} [${e.category}/${mTag}]${memo}: ${formatWon(e.amount)}${recTag}\n`;
            if (Array.isArray(e.items) && e.items.length > 0) {
                e.items.forEach(sub => {
                    const qtyStr = sub.quantity && sub.quantity !== 1 ? ` x${sub.quantity}` : '';
                    text += `      ↳ ${sub.item_name}${qtyStr}: ${formatWon(sub.amount)}\n`;
                });
            }
        });
    }
    text += `\n`;

    text += `4️⃣ 현재 마감 잔액: ${formatWon(s.ending_balance)} (기간 수지 ${netSign}${formatWon(s.month_net)})\n`;
    text += `   └ 🏦 통장(카드정산 반영): ${formatWon(s.ending_transfer_balance)}\n`;
    text += `   └ 💵 현금 잔액: ${formatWon(s.ending_cash_balance)}\n`;

    if (dailyList.length > 0) {
        text += `==============================\n`;
        text += `📅 모임별 회비 수납 요약 (${dailyList.length}회)\n`;
        dailyList.forEach(d => {
            const unpaidNote = d.unpaid_teams > 0 ? ` · 미납 ${d.unpaid_teams}팀` : '';
            text += `• ${d.date}: ${d.paid_teams}/${d.total_teams}팀 (${formatWon(d.paid_amount)}${unpaidNote})\n`;
        });
    }

    copyTextToClipboardWithAlert(
        text.trim(),
        `✅ [${clubName}] ${periodLabel} 회비 결산 보고서가 클립보드에 복사되었습니다!`
    );
}