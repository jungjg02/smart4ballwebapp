// static/js/club_fee_settlement.js
// 동호회 회비 정산 장부 코어 모듈 (전용 스타일 · 전역 상태 · 모달 셸 · API 데이터 패치 · 기간/탭/검색 필터 · 영수증 품목 상태/펼침 제어 · 장부 등록/수정/삭제)
// (영수증 압축/Gemini AI 품목 스캔/Tesseract 폴백/품목 편집표/뷰어/복사/CSV는 club_fee_settlement_receipt.js, 레이아웃/탭 렌더링은 club_fee_settlement_ui.js로 분리됨)

// =========================================================================
// 1. 전용 스타일 주입 및 상태 관리
// =========================================================================

function ensureFeeSettlementStyles() {
    if (document.getElementById('feeSettlementEnhancedStyles')) return;
    const style = document.createElement('style');
    style.id = 'feeSettlementEnhancedStyles';
    style.textContent = `
        #feeSettlementModalOverlay .settle-modal-shell {
            width: 96vw;
            max-width: 1120px;
            height: 90vh;
            max-height: 92vh;
            background: #141920;
            border: 2px solid #00e676;
            color: #fff;
            border-radius: 14px;
            padding: 16px 18px;
            box-shadow: 0 16px 42px rgba(0,0,0,0.9);
            display: flex;
            flex-direction: column;
            overflow: hidden;
            box-sizing: border-box;
            transition: all 0.18s ease;
        }
        #feeSettlementModalOverlay.is-fullscreen .settle-modal-shell {
            width: 100vw;
            max-width: 100vw;
            height: 100vh;
            height: 100dvh;
            max-height: 100dvh;
            border-radius: 0;
            border-width: 0;
            padding: 12px 16px;
        }
        .settle-scroll-area {
            flex: 1 1 auto;
            min-height: 0;
            overflow-y: auto;
            padding-right: 4px;
            -webkit-overflow-scrolling: touch;
        }
        .settle-kpi-grid {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 8px;
            margin-bottom: 10px;
        }
        @media (max-width: 760px) {
            .settle-kpi-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
        }
        .settle-cat-bar {
            display: flex;
            gap: 6px;
            flex-wrap: wrap;
            align-items: center;
            background: #0f141b;
            border: 1px solid #26303d;
            border-radius: 8px;
            padding: 7px 10px;
            margin-bottom: 10px;
        }
        .settle-cat-chip {
            cursor: pointer;
            padding: 4px 9px;
            border-radius: 999px;
            font-size: 0.78em;
            font-weight: bold;
            border: 1px solid #334155;
            background: #18202b;
            color: #cbd5e1;
            transition: 0.15s;
        }
        .settle-cat-chip:hover {
            border-color: #38bdf8;
            color: #fff;
        }
        .settle-cat-chip.active {
            background: #f59e0b;
            color: #000;
            border-color: #fbbf24;
        }
        .settle-bank-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.86em;
        }
        .settle-bank-table th {
            position: sticky;
            top: 0;
            z-index: 2;
            background: #18212d;
            color: #94a3b8;
            padding: 9px 7px;
            border-bottom: 2px solid #30363d;
            white-space: nowrap;
        }
        .settle-bank-table td {
            padding: 8px 7px;
            border-bottom: 1px solid #212832;
            vertical-align: middle;
        }
        .settle-bank-table tr:hover td {
            background: rgba(56, 189, 248, 0.05);
        }
        .settle-thumb {
            width: 38px;
            height: 38px;
            object-fit: cover;
            border-radius: 6px;
            border: 1.5px solid #10b981;
            cursor: pointer;
            vertical-align: middle;
            background: #090d12;
            transition: transform 0.15s;
        }
        .settle-thumb:hover {
            transform: scale(1.12);
        }
        .settle-gallery-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
            gap: 12px;
            padding: 4px 2px;
        }
        .settle-gallery-card {
            background: #121720;
            border: 1px solid #2d3748;
            border-radius: 10px;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            transition: border-color 0.15s, transform 0.15s;
        }
        .settle-gallery-card:hover {
            border-color: #38bdf8;
            transform: translateY(-2px);
        }
        .settle-gallery-img-wrap {
            width: 100%;
            height: 170px;
            background: #090c10;
            overflow: hidden;
            cursor: pointer;
            position: relative;
        }
        .settle-gallery-img-wrap img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
        }
        .settle-items-editor {
            width: 100%;
            margin-top: 8px;
            background: #0a1017;
            border: 1px solid #2b3a4d;
            border-radius: 8px;
            padding: 9px 10px;
            box-sizing: border-box;
        }
        .settle-items-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.82em;
            margin-top: 6px;
        }
        .settle-items-table th {
            background: #151e29;
            color: #94a3b8;
            padding: 5px 6px;
            border-bottom: 1px solid #2b3a4d;
            font-weight: bold;
            text-align: center;
            white-space: nowrap;
        }
        .settle-items-table td {
            padding: 4px 5px;
            border-bottom: 1px solid #1c2430;
            vertical-align: middle;
        }
        .settle-items-table input,
        .settle-items-table select {
            background: #141b24;
            color: #fff;
            border: 1px solid #334155;
            border-radius: 4px;
            padding: 4px 6px;
            font-size: 0.94em;
            box-sizing: border-box;
        }
        .settle-items-expand-box {
            background: #0c121a;
            border: 1px solid #283648;
            border-left: 3px solid #38bdf8;
            border-radius: 7px;
            padding: 8px 10px;
            margin: 4px 0;
        }
    `;
    document.head.appendChild(style);
}

let feeSettlementState = {
    clubName: '',
    period: 'month', // 'month' | '3months' | 'year' | 'all'
    month: '',
    year: '',
    activeTab: 'BANK', // 'BANK'(통장식 통합내역) | 'LEDGER'(지출·기타수입) | 'GALLERY'(영수증 모아보기) | 'DAILY'(일자별) | 'MEMBER'(회원별)
    isFullscreen: false,
    isAddFormOpen: false,
    entryType: 'expense', // 'expense' | 'income'
    filterTxType: 'ALL', // 'ALL' | 'IN' | 'OUT' | 'CARD' | 'RECEIPT'
    filterCategory: 'ALL',
    searchKeyword: '',
    editingEntryId: null,
    pendingReceiptFile: null,
    pendingReceiptReadyPromise: null,
    pendingReceiptPreviewUrl: '',
    pendingItems: [],
    ocrRunning: false,
    ocrStatusText: '',
    ocrEngineUsed: '',
    editPendingReceiptFile: null,
    editPendingReceiptReadyPromise: null,
    editPendingReceiptPreviewUrl: '',
    editRemoveReceipt: false,
    editPendingItems: [],
    expandedItemIds: new Set(),
    data: null
};

const LEDGER_CATEGORIES = {
    income: ['찬조금', '이월보정', '대회상금/지원', '기타수입'],
    expense: ['구장비', '식대/간식', '음료/주류', '대회/상품비', '경조사비', '비품/소모품', '기타지출']
};

function getPaymentMethodBadgeHtml(method) {
    if (method === 'card') {
        return `<span style="color:#c4b5fd; font-size:0.8em; font-weight:bold;">💳카드</span>`;
    }
    if (method === 'transfer') {
        return `<span style="color:#7dd3fc; font-size:0.8em;">🏦이체</span>`;
    }
    return `<span style="color:#86efac; font-size:0.8em;">💵현금</span>`;
}

function getPaymentMethodPlainLabel(method) {
    if (method === 'card') return '카드결제';
    if (method === 'transfer') return '계좌이체';
    return '현금';
}

function _sanitizeLedgerItemsForSubmit(itemsArr, fallbackCategory = '기타지출') {
    if (!Array.isArray(itemsArr)) return [];
    const cleaned = [];
    itemsArr.forEach((it, idx) => {
        if (!it || typeof it !== 'object') return;
        const name = String(it.item_name || '').trim();
        if (!name) return;
        const qtyRaw = parseInt(it.quantity, 10);
        const qty = (!isNaN(qtyRaw) && qtyRaw !== 0) ? qtyRaw : 1;
        const unitPrice = parseInt(it.unit_price, 10) || 0;
        let amount = parseInt(it.amount, 10);
        if (isNaN(amount)) amount = unitPrice * qty;
        const cat = String(it.category || fallbackCategory || '기타지출').trim() || '기타지출';
        cleaned.push({
            item_name: name,
            quantity: qty,
            unit_price: unitPrice,
            amount: amount,
            category: cat,
            sort_order: idx
        });
    });
    return cleaned;
}

function _cleanupReceiptPreviewUrls() {
    if (feeSettlementState.pendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.pendingReceiptPreviewUrl); } catch (e) {}
    }
    if (feeSettlementState.editPendingReceiptPreviewUrl) {
        try { URL.revokeObjectURL(feeSettlementState.editPendingReceiptPreviewUrl); } catch (e) {}
    }
    feeSettlementState.pendingReceiptFile = null;
    feeSettlementState.pendingReceiptReadyPromise = null;
    feeSettlementState.pendingReceiptPreviewUrl = '';
    feeSettlementState.pendingItems = [];
    feeSettlementState.ocrRunning = false;
    feeSettlementState.ocrStatusText = '';
    feeSettlementState.ocrEngineUsed = '';
    feeSettlementState.editPendingReceiptFile = null;
    feeSettlementState.editPendingReceiptReadyPromise = null;
    feeSettlementState.editPendingReceiptPreviewUrl = '';
    feeSettlementState.editRemoveReceipt = false;
    feeSettlementState.editPendingItems = [];
}

function toggleLedgerItemsExpand(ledgerId) {
    const lid = Number(ledgerId);
    if (!lid) return;
    if (!(feeSettlementState.expandedItemIds instanceof Set)) {
        feeSettlementState.expandedItemIds = new Set();
    }
    if (feeSettlementState.expandedItemIds.has(lid)) {
        feeSettlementState.expandedItemIds.delete(lid);
    } else {
        feeSettlementState.expandedItemIds.add(lid);
    }
    if (typeof renderSettlementTabContentOnly === 'function') {
        renderSettlementTabContentOnly();
    }
}

// =========================================================================
// 2. 모달 열기 · 닫기 · 전체화면 토글 · 데이터 패치
// =========================================================================

function ensureFeeSettlementModalShell() {
    ensureAttendanceStyles();
    ensureFeeSettlementStyles();

    let overlay = document.getElementById('feeSettlementModalOverlay');
    if (overlay && !overlay.querySelector('.settle-modal-shell')) {
        overlay.remove();
        overlay = null;
    }

    if (!overlay) {
        document.body.insertAdjacentHTML('beforeend', `
            <div id="feeSettlementModalOverlay" class="overlay" style="display:none; z-index:3420; align-items:center; justify-content:center; background:rgba(0,0,0,0.86);">
                <div class="settle-modal-shell">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #2d3748; padding-bottom:10px; margin-bottom:10px; gap:8px; flex-wrap:wrap; flex-shrink:0;">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <h3 id="feeSettlementModalOverlay_title" style="color:#00e676; margin:0; font-size:1.18em;">📊 회비 정산 장부</h3>
                            <span id="feeSettlementPeriodBadge" style="background:#1e293b; color:#ffeb3b; border:1px solid #475569; font-size:0.78em; font-weight:bold; padding:2px 9px; border-radius:999px;"></span>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <button type="button" id="btnToggleAddLedgerForm" onclick="toggleAddLedgerForm()" class="att-btn" style="background:#f59e0b; color:#000; padding:6px 12px; font-size:0.84em;">
                                ➕ 지출·수입 등록하기
                            </button>
                            <button type="button" id="btnToggleSettleFullscreen" onclick="toggleFeeSettlementFullscreen()" class="att-btn" style="background:#1e293b; color:#7dd3fc; border:1px solid #38bdf8; padding:6px 11px; font-size:0.82em;">
                                ⛶ 전체화면
                            </button>
                            <button type="button" class="btn-danger" onclick="closeFeeSettlementModal()" style="padding:6px 12px; font-weight:bold; border-radius:6px; cursor:pointer; font-size:0.84em;">
                                ✕ 닫기
                            </button>
                        </div>
                    </div>
                    <div id="feeSettlementModalOverlay_body" class="settle-scroll-area"></div>
                </div>
            </div>
        `);
        overlay = document.getElementById('feeSettlementModalOverlay');
        overlay.addEventListener('click', (e) => {
            if (e.target.id === 'feeSettlementModalOverlay') closeFeeSettlementModal();
        });
    }
    return overlay;
}

function closeFeeSettlementModal() {
    feeSettlementState.editingEntryId = null;
    _cleanupReceiptPreviewUrls();
    const el = document.getElementById('feeSettlementModalOverlay');
    if (el) el.style.display = 'none';
}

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