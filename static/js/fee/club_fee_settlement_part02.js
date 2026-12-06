// static/js/fee/club_fee_settlement_part02.js — club_fee_settlement.js 분할본 (2/3, 원본 L377-L703)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function toggleFeeSettlementFullscreen (원본 L377-L387)
//   - function toggleAddLedgerForm (원본 L389-L407)
//   - function openFeeSettlementModal (원본 L409-L445)
//   - function fetchClubFeeSettlement (원본 L447-L488)
//   - function setSettlementPeriodMode (원본 L494-L501)
//   - function changeSettlementMonth (원본 L503-L515)
//   - function setSettlementMonthToCurrent (원본 L517-L522)
//   - function setSettlementTab (원본 L524-L531)
//   - function setSettlementTxTypeFilter (원본 L533-L539)
//   - function toggleSettlementCategoryFilter (원본 L541-L553)
//   - function onSettlementSearchInput (원본 L555-L560)
//   - function onSettlementEntryTypeChange (원본 L566-L582)
//   - function onEditLedgerEntryTypeChange (원본 L584-L591)
//   - function startEditFeeLedgerEntry (원본 L593-L622)
//   - function cancelEditFeeLedgerEntry (원본 L624-L633)
//   - function submitEditFeeLedgerEntry (원본 L635-L703)


function toggleFeeSettlementFullscreen() {
    feeSettlementState.isFullscreen = !feeSettlementState.isFullscreen;
    const overlay = document.getElementById('feeSettlementModalOverlay');
    const btn = document.getElementById('btnToggleSettleFullscreen');
    if (overlay) {
        overlay.classList.toggle('is-fullscreen', feeSettlementState.isFullscreen);
    }
    if (btn) {
        btn.innerText = feeSettlementState.isFullscreen ? '🗗 창모드' : '⛶ 전체화면';
    }
}

function toggleAddLedgerForm(forceState = null) {
    feeSettlementState.isAddFormOpen = forceState !== null ? Boolean(forceState) : !feeSettlementState.isAddFormOpen;
    const btn = document.getElementById('btnToggleAddLedgerForm');
    if (btn) {
        btn.innerText = feeSettlementState.isAddFormOpen ? '▲ 입력창 접기' : '➕ 지출·수입 등록하기';
        btn.style.background = feeSettlementState.isAddFormOpen ? '#334155' : '#f59e0b';
        btn.style.color = feeSettlementState.isAddFormOpen ? '#e2e8f0' : '#000';
    }
    const formBox = document.getElementById('settleCollapsibleAddForm');
    if (formBox) {
        formBox.style.display = feeSettlementState.isAddFormOpen ? 'block' : 'none';
        if (feeSettlementState.isAddFormOpen) {
            const scrollEl = document.getElementById('feeSettlementModalOverlay_body');
            if (scrollEl) scrollEl.scrollTop = 0;
        }
    } else if (typeof renderFeeSettlementModal === 'function') {
        renderFeeSettlementModal();
    }
}

function openFeeSettlementModal(clubName, targetMonth = null, openAddFormImmediately = false) {
    const st = typeof getClubAttendanceState === 'function' ? getClubAttendanceState(clubName) : null;
    const todayPrefix = getTodayDatePrefix();
    const initialMonth = targetMonth || st?.currentMonth || todayPrefix.slice(0, 7);

    feeSettlementState.clubName = clubName;
    feeSettlementState.period = feeSettlementState.period || 'month';
    feeSettlementState.month = initialMonth;
    feeSettlementState.year = initialMonth.slice(0, 4) || todayPrefix.slice(0, 4);
    feeSettlementState.activeTab = feeSettlementState.activeTab || 'BANK';
    feeSettlementState.isAddFormOpen = Boolean(openAddFormImmediately);
    feeSettlementState.editingEntryId = null;
    feeSettlementState.filterCategory = 'ALL';
    feeSettlementState.searchKeyword = '';
    feeSettlementState.expandedItemIds = new Set();
    _cleanupReceiptPreviewUrls();

    const overlay = ensureFeeSettlementModalShell();
    overlay.classList.toggle('is-fullscreen', feeSettlementState.isFullscreen);
    const titleEl = document.getElementById('feeSettlementModalOverlay_title');
    if (titleEl) titleEl.innerText = `💰 [${clubName}] 회비 정산 및 통장 장부`;

    const addBtn = document.getElementById('btnToggleAddLedgerForm');
    if (addBtn) {
        addBtn.innerText = feeSettlementState.isAddFormOpen ? '▲ 입력창 접기' : '➕ 지출·수입 등록하기';
        addBtn.style.background = feeSettlementState.isAddFormOpen ? '#334155' : '#f59e0b';
        addBtn.style.color = feeSettlementState.isAddFormOpen ? '#e2e8f0' : '#000';
    }

    const bodyEl = document.getElementById('feeSettlementModalOverlay_body');
    if (bodyEl) {
        bodyEl.innerHTML = `<div style="text-align:center; color:#94a3b8; padding:40px;">정산 장부 데이터를 불러오는 중입니다...</div>`;
    }
    overlay.style.display = 'flex';

    fetchClubFeeSettlement(clubName, initialMonth);
}

function fetchClubFeeSettlement(clubName, monthStr = null) {
    const targetClub = clubName || feeSettlementState.clubName;
    if (!targetClub) return Promise.resolve();

    const targetMonth = monthStr || feeSettlementState.month || getTodayDatePrefix().slice(0, 7);
    const targetYear = feeSettlementState.year || targetMonth.slice(0, 4);
    const period = feeSettlementState.period || 'month';

    feeSettlementState.clubName = targetClub;
    feeSettlementState.month = targetMonth;
    feeSettlementState.year = targetYear;
    feeSettlementState.editingEntryId = null;

    const qs = new URLSearchParams({
        period: period,
        month: targetMonth,
        year: targetYear,
        t: String(Date.now())
    });

    return fetch(`/api/clubs/fee_settlement/${encodeURIComponent(targetClub)}?${qs.toString()}`, { cache: 'no-store' })
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'ok') {
                alert(data.message || '회비 정산 내역을 불러오지 못했습니다.');
                return;
            }
            feeSettlementState.data = data;
            const badgeEl = document.getElementById('feeSettlementPeriodBadge');
            if (badgeEl) badgeEl.innerText = data.period_label || targetMonth;
            if (typeof renderFeeSettlementModal === 'function') {
                renderFeeSettlementModal();
            }
        })
        .catch(err => {
            console.error('회비 정산 조회 오류:', err);
            const bodyEl = document.getElementById('feeSettlementModalOverlay_body');
            if (bodyEl) {
                bodyEl.innerHTML = `<div style="text-align:center; color:#ff8a80; padding:24px;">정산 데이터 조회 중 오류가 발생했습니다: ${err.message}</div>`;
            }
        });
}

// =========================================================================
// 3. 기간 · 탭 · 검색 · 카테고리 필터 제어
// =========================================================================

function setSettlementPeriodMode(mode) {
    feeSettlementState.period = ['month', '3months', 'year', 'all'].includes(mode) ? mode : 'month';
    feeSettlementState.filterCategory = 'ALL';
    if (feeSettlementState.period === 'year' && !feeSettlementState.year) {
        feeSettlementState.year = (feeSettlementState.month || getTodayDatePrefix()).slice(0, 4);
    }
    fetchClubFeeSettlement(feeSettlementState.clubName, feeSettlementState.month);
}

function changeSettlementMonth(delta) {
    if (feeSettlementState.period === 'year') {
        const curY = parseInt(feeSettlementState.year || getTodayDatePrefix().slice(0, 4), 10);
        feeSettlementState.year = String(curY + delta);
        fetchClubFeeSettlement(feeSettlementState.clubName, feeSettlementState.month);
        return;
    }
    const [y, m] = (feeSettlementState.month || getTodayDatePrefix().slice(0, 7)).split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    const nextMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    feeSettlementState.year = String(d.getFullYear());
    fetchClubFeeSettlement(feeSettlementState.clubName, nextMonth);
}

function setSettlementMonthToCurrent() {
    const todayPrefix = getTodayDatePrefix();
    feeSettlementState.month = todayPrefix.slice(0, 7);
    feeSettlementState.year = todayPrefix.slice(0, 4);
    fetchClubFeeSettlement(feeSettlementState.clubName, feeSettlementState.month);
}

function setSettlementTab(tabKey) {
    const validTabs = ['BANK', 'LEDGER', 'GALLERY', 'DAILY', 'MEMBER'];
    feeSettlementState.activeTab = validTabs.includes(tabKey) ? tabKey : 'BANK';
    feeSettlementState.editingEntryId = null;
    if (typeof renderFeeSettlementModal === 'function') {
        renderFeeSettlementModal();
    }
}

function setSettlementTxTypeFilter(filterKey) {
    const validFilters = ['ALL', 'IN', 'OUT', 'CARD', 'RECEIPT'];
    feeSettlementState.filterTxType = validFilters.includes(filterKey) ? filterKey : 'ALL';
    if (typeof renderFeeSettlementModal === 'function') {
        renderFeeSettlementModal();
    }
}

function toggleSettlementCategoryFilter(catName) {
    if (!catName || catName === 'ALL' || feeSettlementState.filterCategory === catName) {
        feeSettlementState.filterCategory = 'ALL';
    } else {
        feeSettlementState.filterCategory = catName;
        if (!['BANK', 'LEDGER', 'GALLERY'].includes(feeSettlementState.activeTab)) {
            feeSettlementState.activeTab = 'BANK';
        }
    }
    if (typeof renderFeeSettlementModal === 'function') {
        renderFeeSettlementModal();
    }
}

function onSettlementSearchInput(val) {
    feeSettlementState.searchKeyword = String(val || '');
    if (typeof renderSettlementTabContentOnly === 'function') {
        renderSettlementTabContentOnly();
    }
}

// =========================================================================
// 4. 지출 / 기타 수입 장부 등록 · 수정 · 삭제 · 출석부 이동 (세부 품목 items_json 포함)
// =========================================================================

function onSettlementEntryTypeChange(newType) {
    feeSettlementState.entryType = newType === 'income' ? 'income' : 'expense';
    const catSel = document.getElementById('settleLedgerCategory');
    const methodSel = document.getElementById('settleLedgerMethod');
    const submitBtn = document.getElementById('settleLedgerSubmitBtn');
    if (catSel) {
        const categories = LEDGER_CATEGORIES[feeSettlementState.entryType] || LEDGER_CATEGORIES.expense;
        catSel.innerHTML = categories.map(c => `<option value="${c}">${c}</option>`).join('');
    }
    if (methodSel && feeSettlementState.entryType === 'income' && methodSel.value === 'card') {
        methodSel.value = 'transfer';
    }
    if (submitBtn) {
        submitBtn.style.background = feeSettlementState.entryType === 'income' ? '#38bdf8' : '#f59e0b';
        submitBtn.innerText = feeSettlementState.entryType === 'income' ? '➕ 수입 저장' : '➖ 지출 저장';
    }
}

function onEditLedgerEntryTypeChange(entryId, newType) {
    const mode = newType === 'income' ? 'income' : 'expense';
    const catSel = document.getElementById(`editLedgerCategory_${entryId}`);
    if (catSel) {
        const categories = LEDGER_CATEGORIES[mode] || LEDGER_CATEGORIES.expense;
        catSel.innerHTML = categories.map(c => `<option value="${c}">${c}</option>`).join('');
    }
}

function startEditFeeLedgerEntry(entryId) {
    if (feeSettlementState.editPendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.editPendingReceiptPreviewUrl); } catch (e) {}
    }
    feeSettlementState.editPendingReceiptFile = null;
    feeSettlementState.editPendingReceiptReadyPromise = null;
    feeSettlementState.editPendingReceiptPreviewUrl = '';
    feeSettlementState.editRemoveReceipt = false;
    feeSettlementState.editingEntryId = Number(entryId);

    const ledger = feeSettlementState.data?.ledger_entries || [];
    const target = ledger.find(x => Number(x.id) === Number(entryId));
    feeSettlementState.editPendingItems = Array.isArray(target?.items)
        ? target.items.map((it, idx) => ({
            item_name: String(it.item_name || ''),
            quantity: Number(it.quantity) || 1,
            unit_price: Number(it.unit_price) || 0,
            amount: Number(it.amount) || 0,
            category: String(it.category || target?.category || '기타지출'),
            sort_order: idx
        }))
        : [];

    if (!['LEDGER', 'BANK'].includes(feeSettlementState.activeTab)) {
        feeSettlementState.activeTab = 'LEDGER';
    }
    if (typeof renderFeeSettlementModal === 'function') {
        renderFeeSettlementModal();
    }
}

function cancelEditFeeLedgerEntry() {
    feeSettlementState.editingEntryId = null;
    feeSettlementState.editPendingReceiptFile = null;
    feeSettlementState.editPendingReceiptReadyPromise = null;
    feeSettlementState.editRemoveReceipt = false;
    feeSettlementState.editPendingItems = [];
    if (typeof renderFeeSettlementModal === 'function') {
        renderFeeSettlementModal();
    }
}

async function submitEditFeeLedgerEntry(entryId) {
    const clubName = feeSettlementState.clubName;
    if (!clubName) return;

    const entryType = document.getElementById(`editLedgerType_${entryId}`)?.value || 'expense';
    const entryDate = (document.getElementById(`editLedgerDate_${entryId}`)?.value || '').trim();
    const category = (document.getElementById(`editLedgerCategory_${entryId}`)?.value || '').trim();
    const paymentMethod = document.getElementById(`editLedgerMethod_${entryId}`)?.value || 'transfer';
    const amount = Math.max(0, parseInt(document.getElementById(`editLedgerAmount_${entryId}`)?.value, 10) || 0);
    const description = (document.getElementById(`editLedgerDesc_${entryId}`)?.value || '').trim();

    if (!entryDate) {
        alert('일자를 선택해주세요.');
        return;
    }
    if (amount <= 0) {
        alert('0원보다 큰 금액을 입력해주세요.');
        document.getElementById(`editLedgerAmount_${entryId}`)?.focus();
        return;
    }

    const cleanItems = _sanitizeLedgerItemsForSubmit(feeSettlementState.editPendingItems, category);

    try {
        if (feeSettlementState.editPendingReceiptReadyPromise) {
            try { await feeSettlementState.editPendingReceiptReadyPromise; } catch (e) {}
        }

        const formData = new FormData();
        formData.append('entry_date', entryDate);
        formData.append('entry_type', entryType);
        formData.append('category', category);
        formData.append('payment_method', paymentMethod);
        formData.append('amount', String(amount));
        formData.append('description', description);
        formData.append('items_json', JSON.stringify(cleanItems));

        if (feeSettlementState.editPendingReceiptFile) {
            const processed = typeof prepareReceiptFileForUpload === 'function'
                ? await prepareReceiptFileForUpload(feeSettlementState.editPendingReceiptFile, 1400, 0.84)
                : feeSettlementState.editPendingReceiptFile;
            formData.append('receipt_file', processed, processed.name || 'receipt.jpg');
        } else if (feeSettlementState.editRemoveReceipt) {
            formData.append('remove_receipt', '1');
        }

        const res = await fetch(`/api/clubs/fee_ledger/${entryId}`, {
            method: 'PUT',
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
            alert(data.message || `장부 내역 수정에 실패했습니다. (HTTP ${res.status})`);
            return;
        }
        feeSettlementState.editingEntryId = null;
        _cleanupReceiptPreviewUrls();
        const targetMonth = entryDate.slice(0, 7) || feeSettlementState.month;
        fetchClubFeeSettlement(clubName, targetMonth);
    } catch (err) {
        alert('장부 수정 중 오류가 발생했습니다: ' + err);
    }
}