// static/js/fee/club_fee_settlement_receipt_part02.js — club_fee_settlement_receipt.js 분할본 (2/4, 원본 L325-L696)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function runReceiptAutoRecognition (원본 L325-L422)
//   - function runEditReceiptAiScan (원본 L424-L489)
//   - function _getItemsArrayByMode (원본 L495-L502)
//   - function _getLedgerAmountInputValue (원본 L504-L507)
//   - function buildReceiptItemsEditorHtml (원본 L509-L601)
//   - function renderNewReceiptItemsEditor (원본 L603-L615)
//   - function renderEditReceiptItemsEditor (원본 L617-L621)
//   - function addReceiptItemRow (원본 L623-L644)
//   - function removeReceiptItemRow (원본 L646-L653)
//   - function clearAllReceiptItems (원본 L655-L665)
//   - function updateReceiptItemField (원본 L667-L696)


async function runReceiptAutoRecognition(file) {
    if (!file) return;

    if (file.lastModified) {
        const dt = new Date(file.lastModified);
        if (!isNaN(dt.getTime())) {
            const fileDateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            const dateInp = document.getElementById('settleLedgerDate');
            if (dateInp && fileDateStr.startsWith('20')) {
                dateInp.value = fileDateStr;
            }
        }
    }

    feeSettlementState.ocrRunning = true;
    feeSettlementState.ocrEngineUsed = '';
    feeSettlementState.ocrStatusText = '✨ Gemini AI가 영수증 상호·날짜·총액 및 품목별 내역을 분석 중...';
    updateNewReceiptPreviewUI();

    const compressedFile = await prepareReceiptFileForUpload(file, 1400, 0.84);

    // 1순위: 서버 Gemini Vision API 호출
    let fallbackReason = '';
    try {
        const fd = new FormData();
        fd.append('club_name', feeSettlementState.clubName || '');
        fd.append('receipt_file', compressedFile, compressedFile.name || 'receipt.jpg');

        const res = await fetch('/api/clubs/fee_ledger/scan_receipt', {
            method: 'POST',
            body: fd
        });
        const json = await res.json().catch(() => ({}));

        if (res.ok && json.status === 'ok' && json.data) {
            const appliedParts = _applyGeminiScanResultToForm(json.data, 'new', null);
            const modelTag = json.model ? ` (${json.model})` : '';
            feeSettlementState.ocrRunning = false;
            feeSettlementState.ocrEngineUsed = 'gemini';
            feeSettlementState.ocrStatusText = appliedParts.length > 0
                ? `✨ Gemini AI 분석 완료${modelTag}: ${appliedParts.join(' · ')} — 아래 품목 표 확인 후 저장하세요`
                : `✨ Gemini AI 분석 완료${modelTag} (내용을 직접 확인·입력해주세요)`;
            updateNewReceiptPreviewUI();
            return;
        }

        if (json.status === 'unconfigured') {
            fallbackReason = 'Gemini 키 미설정';
        } else {
            fallbackReason = json.message ? `Gemini 오류(${String(json.message).slice(0, 45)})` : 'Gemini 응답 오류';
        }
    } catch (err) {
        fallbackReason = 'AI 통신 지연';
    }

    // 2순위: Gemini 미설정 또는 통신 오류 시 기존 Tesseract.js 자동 폴백
    feeSettlementState.ocrStatusText = `🔍 ${fallbackReason} ➔ 기본 OCR로 날짜·금액 분석 중...`;
    updateNewReceiptPreviewUI();

    try {
        const TesseractLib = await loadTesseractLibraryOnce();
        const result = await TesseractLib.recognize(compressedFile, 'kor+eng');
        const rawText = result?.data?.text || '';
        const { detectedDate, detectedAmount, detectedMethod } = parseReceiptDateAndAmountFromText(rawText, file.lastModified);

        const appliedParts = [];
        if (detectedDate) {
            const dateInp = document.getElementById('settleLedgerDate');
            if (dateInp) dateInp.value = detectedDate;
            appliedParts.push(`날짜 ${detectedDate}`);
        }
        if (detectedMethod) {
            const methodSel = document.getElementById('settleLedgerMethod');
            if (methodSel) methodSel.value = detectedMethod;
            appliedParts.push(detectedMethod === 'card' ? '💳카드결제' : '💵현금');
        }
        if (detectedAmount > 0) {
            const amtInp = document.getElementById('settleLedgerAmount');
            if (amtInp && (!amtInp.value || parseInt(amtInp.value, 10) === 0)) {
                amtInp.value = String(detectedAmount);
                appliedParts.push(`금액 ${formatWon(detectedAmount)}`);
            } else if (amtInp) {
                appliedParts.push(`인식금액 ${formatWon(detectedAmount)}`);
            }
        }

        feeSettlementState.ocrRunning = false;
        feeSettlementState.ocrEngineUsed = 'tesseract';
        feeSettlementState.ocrStatusText = appliedParts.length > 0
            ? `ℹ️ 기본 OCR 반영 (${fallbackReason}): ${appliedParts.join(' · ')} (품목은 아래에서 수동 추가 가능)`
            : `ℹ️ 사진 첨부 완료 (${fallbackReason} · 금액 및 품목을 직접 입력해주세요)`;
    } catch (err) {
        feeSettlementState.ocrRunning = false;
        feeSettlementState.ocrEngineUsed = '';
        feeSettlementState.ocrStatusText = 'ℹ️ 사진 첨부 완료 (결제수단·금액·품목을 직접 입력해주세요)';
    }
    updateNewReceiptPreviewUI();
}

async function runEditReceiptAiScan(entryId) {
    const statusEl = document.getElementById(`editLedgerReceiptStatus_${entryId}`);
    const ledger = feeSettlementState.data?.ledger_entries || [];
    const targetItem = ledger.find(x => Number(x.id) === Number(entryId));

    if (feeSettlementState.editPendingReceiptReadyPromise) {
        try { await feeSettlementState.editPendingReceiptReadyPromise; } catch (e) {}
    }

    let sourceFile = feeSettlementState.editPendingReceiptFile;
    if (!sourceFile && targetItem?.receipt_url && !feeSettlementState.editRemoveReceipt) {
        try {
            if (statusEl) {
                statusEl.innerHTML = '<span style="color:#fbbf24; font-weight:bold;">⏳ 저장된 영수증 이미지를 불러오는 중...</span>';
            }
            const baseUrl = _stripReceiptQueryParams(targetItem.receipt_url);
            const resp = await fetch(baseUrl, { method: 'GET', cache: 'no-store' });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const blob = await resp.blob();
            sourceFile = new File([blob], targetItem.receipt_image || 'receipt.jpg', {
                type: blob.type || 'image/jpeg'
            });
        } catch (err) {
            alert('저장된 영수증 이미지를 불러오지 못했습니다: ' + err.message);
            updateEditReceiptPreviewUI(entryId);
            return;
        }
    }

    if (!sourceFile) {
        alert('스캔할 영수증 이미지가 없습니다. 먼저 영수증을 첨부해주세요.');
        return;
    }

    if (statusEl) {
        statusEl.innerHTML = '<span style="color:#fbbf24; font-weight:bold;">✨ Gemini AI로 영수증 품목을 스캔 중...</span>';
    }

    try {
        const compressed = await prepareReceiptFileForUpload(sourceFile, 1400, 0.84);
        const fd = new FormData();
        fd.append('club_name', feeSettlementState.clubName || '');
        fd.append('receipt_file', compressed, compressed.name || 'receipt.jpg');

        const res = await fetch('/api/clubs/fee_ledger/scan_receipt', {
            method: 'POST',
            body: fd
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json.status === 'ok' && json.data) {
            const appliedParts = _applyGeminiScanResultToForm(json.data, 'edit', entryId);
            if (statusEl) {
                statusEl.innerHTML = `<span style="color:#00e676; font-weight:bold;">✨ AI 스캔 완료: ${escapeHtmlAttr(appliedParts.join(' · ') || '분석 완료')}</span>`;
            }
        } else if (json.status === 'unconfigured') {
            alert('Gemini API 키가 설정되지 않았습니다.\n[⚙️ 설정 ➔ ✨ Gemini AI 영수증 품목 자동 스캔 설정]에서 API 키를 등록해주세요.');
            updateEditReceiptPreviewUI(entryId);
        } else {
            alert('AI 영수증 스캔 실패: ' + (json.message || '오류 발생'));
            updateEditReceiptPreviewUI(entryId);
        }
    } catch (err) {
        alert('AI 영수증 스캔 중 오류가 발생했습니다: ' + err.message);
        updateEditReceiptPreviewUI(entryId);
    }
}

// =========================================================================
// 2. 영수증 품목별 편집 표 UI (신규 등록 & 인라인 수정 공용 · 합계 검증)
// =========================================================================

function _getItemsArrayByMode(mode) {
    if (mode === 'edit') {
        if (!Array.isArray(feeSettlementState.editPendingItems)) feeSettlementState.editPendingItems = [];
        return feeSettlementState.editPendingItems;
    }
    if (!Array.isArray(feeSettlementState.pendingItems)) feeSettlementState.pendingItems = [];
    return feeSettlementState.pendingItems;
}

function _getLedgerAmountInputValue(mode, entryId = null) {
    const inp = document.getElementById(mode === 'edit' ? `editLedgerAmount_${entryId}` : 'settleLedgerAmount');
    return Math.max(0, parseInt(inp?.value, 10) || 0);
}

function buildReceiptItemsEditorHtml(mode, entryId = null) {
    const items = _getItemsArrayByMode(mode);
    const totalAmt = _getLedgerAmountInputValue(mode, entryId);
    const itemsSum = items.reduce((acc, it) => acc + (parseInt(it.amount, 10) || 0), 0);
    const diff = totalAmt - itemsSum;
    const idArg = entryId !== null && entryId !== undefined ? Number(entryId) : 'null';
    const categories = LEDGER_CATEGORIES.expense;

    let matchStatusHtml = '';
    if (items.length > 0) {
        if (totalAmt > 0 && diff === 0) {
            matchStatusHtml = `<span style="background:rgba(0,230,118,0.16); color:#00e676; border:1px solid #00e676; padding:2px 8px; border-radius:999px; font-size:0.78em; font-weight:bold;">✅ 품목 합계 일치 (${formatWon(itemsSum)})</span>`;
        } else {
            const diffSign = diff > 0 ? `+${formatWon(diff)}` : formatWon(diff);
            matchStatusHtml = `
                <span style="background:rgba(245,158,11,0.18); color:#fbbf24; border:1px solid #f59e0b; padding:2px 8px; border-radius:999px; font-size:0.78em; font-weight:bold;">
                    ⚠️ 품목합계 ${formatWon(itemsSum)} ${totalAmt > 0 ? `(총액과 차이 ${diffSign})` : ''}
                </span>
                ${itemsSum > 0 ? `<button type="button" onclick="applyItemsSumToLedgerAmount('${mode}', ${idArg})" class="att-btn-sm" style="background:#f59e0b; color:#000; border:none;">총액을 ${formatWon(itemsSum)}으로 맞추기</button>` : ''}
            `;
        }
    }

    const rowsHtml = items.length === 0
        ? `<div style="font-size:0.8em; color:#64748b; padding:6px 2px;">등록된 세부 품목이 없습니다. 영수증을 첨부하면 Gemini AI가 자동 추출하거나 <strong>[➕ 품목 행 추가]</strong>로 직접 입력할 수 있습니다.</div>`
        : `
            <div style="overflow-x:auto;">
                <table class="settle-items-table">
                    <thead>
                        <tr>
                            <th style="text-align:left; min-width:140px;">품목명</th>
                            <th style="width:105px;">분류</th>
                            <th style="width:62px;">수량</th>
                            <th style="width:88px;">단가(원)</th>
                            <th style="width:94px;">금액(원)</th>
                            <th style="width:42px;">삭제</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((it, idx) => `
                            <tr>
                                <td>
                                    <input type="text" value="${escapeHtmlAttr(it.item_name || '')}"
                                           placeholder="품목명 입력"
                                           oninput="updateReceiptItemField('${mode}', ${idx}, 'item_name', this.value, ${idArg}, false)"
                                           style="width:100%;">
                                </td>
                                <td>
                                    <select onchange="updateReceiptItemField('${mode}', ${idx}, 'category', this.value, ${idArg}, false)" style="width:100%; color:#7dd3fc;">
                                        ${categories.map(c => `<option value="${escapeHtmlAttr(c)}" ${c === it.category ? 'selected' : ''}>${escapeHtmlAttr(c)}</option>`).join('')}
                                    </select>
                                </td>
                                <td>
                                    <input type="number" value="${parseInt(it.quantity, 10) || 1}" step="1"
                                           onchange="updateReceiptItemField('${mode}', ${idx}, 'quantity', this.value, ${idArg}, true)"
                                           style="width:100%; text-align:center;">
                                </td>
                                <td>
                                    <input type="number" value="${parseInt(it.unit_price, 10) || 0}" step="100"
                                           onchange="updateReceiptItemField('${mode}', ${idx}, 'unit_price', this.value, ${idArg}, true)"
                                           style="width:100%; text-align:right;">
                                </td>
                                <td>
                                    <input type="number" value="${parseInt(it.amount, 10) || 0}" step="100"
                                           onchange="updateReceiptItemField('${mode}', ${idx}, 'amount', this.value, ${idArg}, true)"
                                           style="width:100%; text-align:right; color:#ffeb3b; font-weight:bold;">
                                </td>
                                <td style="text-align:center;">
                                    <button type="button" onclick="removeReceiptItemRow('${mode}', ${idx}, ${idArg})" class="att-btn-sm" style="background:#451a1a; color:#fca5a5; border:1px solid #7f1d1d;">✕</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;

    return `
        <div class="settle-items-editor">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                    <strong style="color:#7dd3fc; font-size:0.84em;">🧾 영수증 품목별 내역 (${items.length}건)</strong>
                    ${matchStatusHtml}
                </div>
                <div style="display:flex; gap:5px; align-items:center;">
                    <button type="button" onclick="addReceiptItemRow('${mode}', ${idArg})" class="att-btn-sm" style="background:#1e293b; color:#00e676; border:1px solid #10b981;">➕ 품목 행 추가</button>
                    ${items.length > 0 ? `<button type="button" onclick="clearAllReceiptItems('${mode}', ${idArg})" class="att-btn-sm" style="background:#3f1515; color:#fca5a5; border:1px solid #7f1d1d;">비우기</button>` : ''}
                </div>
            </div>
            ${rowsHtml}
        </div>
    `;
}

function renderNewReceiptItemsEditor() {
    const wrap = document.getElementById('settleLedgerItemsEditorWrap');
    if (!wrap) return;
    const hasItems = Array.isArray(feeSettlementState.pendingItems) && feeSettlementState.pendingItems.length > 0;
    const hasReceipt = Boolean(feeSettlementState.pendingReceiptFile);
    if (!hasItems && !hasReceipt && wrap.dataset.forceOpen !== '1') {
        wrap.style.display = 'none';
        wrap.innerHTML = '';
        return;
    }
    wrap.style.display = 'block';
    wrap.innerHTML = buildReceiptItemsEditorHtml('new', null);
}

function renderEditReceiptItemsEditor(entryId) {
    const wrap = document.getElementById(`editLedgerItemsEditorWrap_${entryId}`);
    if (!wrap) return;
    wrap.innerHTML = buildReceiptItemsEditorHtml('edit', entryId);
}

function addReceiptItemRow(mode, entryId = null) {
    const items = _getItemsArrayByMode(mode);
    const defaultCat = document.getElementById(mode === 'edit' ? `editLedgerCategory_${entryId}` : 'settleLedgerCategory')?.value || '식대/간식';
    const validCat = LEDGER_CATEGORIES.expense.includes(defaultCat) ? defaultCat : '기타지출';

    items.push({
        item_name: '',
        quantity: 1,
        unit_price: 0,
        amount: 0,
        category: validCat,
        sort_order: items.length
    });

    if (mode === 'edit') {
        renderEditReceiptItemsEditor(entryId);
    } else {
        const wrap = document.getElementById('settleLedgerItemsEditorWrap');
        if (wrap) wrap.dataset.forceOpen = '1';
        renderNewReceiptItemsEditor();
    }
}

function removeReceiptItemRow(mode, idx, entryId = null) {
    const items = _getItemsArrayByMode(mode);
    if (idx >= 0 && idx < items.length) {
        items.splice(idx, 1);
    }
    if (mode === 'edit') renderEditReceiptItemsEditor(entryId);
    else renderNewReceiptItemsEditor();
}

function clearAllReceiptItems(mode, entryId = null) {
    if (mode === 'edit') {
        feeSettlementState.editPendingItems = [];
        renderEditReceiptItemsEditor(entryId);
    } else {
        feeSettlementState.pendingItems = [];
        const wrap = document.getElementById('settleLedgerItemsEditorWrap');
        if (wrap) wrap.dataset.forceOpen = '';
        renderNewReceiptItemsEditor();
    }
}

function updateReceiptItemField(mode, idx, field, rawVal, entryId = null, rerender = true) {
    const items = _getItemsArrayByMode(mode);
    const it = items[idx];
    if (!it) return;

    if (field === 'item_name') {
        it.item_name = String(rawVal || '');
    } else if (field === 'category') {
        it.category = String(rawVal || '기타지출');
    } else if (field === 'quantity') {
        const q = parseInt(rawVal, 10);
        it.quantity = (!isNaN(q) && q !== 0) ? q : 1;
        if (it.unit_price) {
            it.amount = it.unit_price * it.quantity;
        }
    } else if (field === 'unit_price') {
        it.unit_price = parseInt(rawVal, 10) || 0;
        it.amount = it.unit_price * (it.quantity || 1);
    } else if (field === 'amount') {
        it.amount = parseInt(rawVal, 10) || 0;
        if (it.quantity > 0) {
            it.unit_price = Math.round(it.amount / it.quantity);
        }
    }

    if (rerender) {
        if (mode === 'edit') renderEditReceiptItemsEditor(entryId);
        else renderNewReceiptItemsEditor();
    }
}