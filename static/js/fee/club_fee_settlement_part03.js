// static/js/fee/club_fee_settlement_part03.js — club_fee_settlement.js 분할본 (3/3, 원본 L705-L840)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function submitFeeLedgerEntry (원본 L705-L781)
//   - function deleteFeeLedgerEntry (원본 L783-L799)
//   - function jumpToAttendanceDateFromSettlement (원본 L801-L810)
//   - call Object.assign (원본 L813-L840)


async function submitFeeLedgerEntry() {
    const clubName = feeSettlementState.clubName;
    if (!clubName) return;

    const entryType = document.getElementById('settleLedgerType')?.value || 'expense';
    const entryDate = (document.getElementById('settleLedgerDate')?.value || getTodayDatePrefix()).trim();
    const category = (document.getElementById('settleLedgerCategory')?.value || '').trim();
    const paymentMethod = document.getElementById('settleLedgerMethod')?.value || 'card';
    const amount = Math.max(0, parseInt(document.getElementById('settleLedgerAmount')?.value, 10) || 0);
    const description = (document.getElementById('settleLedgerDesc')?.value || '').trim();

    if (amount <= 0) {
        alert('0원보다 큰 금액을 입력해주세요.');
        document.getElementById('settleLedgerAmount')?.focus();
        return;
    }

    const cleanItems = _sanitizeLedgerItemsForSubmit(feeSettlementState.pendingItems, category);

    const submitBtn = document.getElementById('settleLedgerSubmitBtn');
    const origLabel = submitBtn ? submitBtn.innerText : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerText = '⏳ 저장 중...';
    }

    try {
        if (feeSettlementState.pendingReceiptReadyPromise) {
            try { await feeSettlementState.pendingReceiptReadyPromise; } catch (e) {}
        }

        const formData = new FormData();
        formData.append('club_name', clubName);
        formData.append('entry_date', entryDate);
        formData.append('entry_type', entryType);
        formData.append('category', category);
        formData.append('payment_method', paymentMethod);
        formData.append('amount', String(amount));
        formData.append('description', description);
        if (cleanItems.length > 0) {
            formData.append('items_json', JSON.stringify(cleanItems));
        }

        if (feeSettlementState.pendingReceiptFile) {
            const processed = typeof prepareReceiptFileForUpload === 'function'
                ? await prepareReceiptFileForUpload(feeSettlementState.pendingReceiptFile, 1400, 0.84)
                : feeSettlementState.pendingReceiptFile;
            formData.append('receipt_file', processed, processed.name || 'receipt.jpg');
        }

        const res = await fetch('/api/clubs/fee_ledger/add', {
            method: 'POST',
            body: formData
        });
        const rawText = await res.text();
        let data = {};
        try {
            data = rawText ? JSON.parse(rawText) : {};
        } catch (parseErr) {
            throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
        }
        if (!res.ok || data.status !== 'ok') {
            alert(data.message || `장부 등록에 실패했습니다. (HTTP ${res.status})`);
            return;
        }
        _cleanupReceiptPreviewUrls();
        const targetMonth = entryDate.slice(0, 7) || feeSettlementState.month;
        fetchClubFeeSettlement(clubName, targetMonth);
    } catch (err) {
        alert('장부 등록 중 오류가 발생했습니다: ' + err);
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerText = origLabel;
        }
    }
}

function deleteFeeLedgerEntry(entryId) {
    if (!confirm('이 입출금 장부 내역(첨부 영수증 및 세부 품목 포함)을 삭제하시겠습니까?')) return;

    fetch(`/api/clubs/fee_ledger/${entryId}`, { method: 'DELETE' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'ok') {
                if (feeSettlementState.expandedItemIds instanceof Set) {
                    feeSettlementState.expandedItemIds.delete(Number(entryId));
                }
                fetchClubFeeSettlement(feeSettlementState.clubName, feeSettlementState.month);
            } else {
                alert(data.message || '삭제에 실패했습니다.');
            }
        })
        .catch(err => alert('장부 삭제 중 오류가 발생했습니다: ' + err));
}

function jumpToAttendanceDateFromSettlement(dateStr) {
    const clubName = feeSettlementState.clubName;
    closeFeeSettlementModal();
    if (typeof selectAttendanceDate === 'function' && clubName && dateStr) {
        selectAttendanceDate(clubName, dateStr);
        const clubId = 'club-' + clubName.replace(/\s/g, '');
        const attEl = document.getElementById(`attendanceSection_${clubId}`);
        if (attEl) attEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

// 전역 바인딩
Object.assign(window, {
    ensureFeeSettlementStyles,
    getPaymentMethodBadgeHtml,
    getPaymentMethodPlainLabel,
    _sanitizeLedgerItemsForSubmit,
    _cleanupReceiptPreviewUrls,
    toggleLedgerItemsExpand,
    openFeeSettlementModal,
    closeFeeSettlementModal,
    toggleFeeSettlementFullscreen,
    toggleAddLedgerForm,
    fetchClubFeeSettlement,
    setSettlementPeriodMode,
    changeSettlementMonth,
    setSettlementMonthToCurrent,
    setSettlementTab,
    setSettlementTxTypeFilter,
    toggleSettlementCategoryFilter,
    onSettlementSearchInput,
    onSettlementEntryTypeChange,
    onEditLedgerEntryTypeChange,
    startEditFeeLedgerEntry,
    cancelEditFeeLedgerEntry,
    submitEditFeeLedgerEntry,
    submitFeeLedgerEntry,
    deleteFeeLedgerEntry,
    jumpToAttendanceDateFromSettlement
});