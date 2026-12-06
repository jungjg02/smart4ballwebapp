// static/js/fee/club_fee_settlement_part01.js — club_fee_settlement.js 분할본 (1/3, 원본 L9-L375)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function ensureFeeSettlementStyles (원본 L9-L209)
//   - let feeSettlementState (원본 L211-L238)
//   - const LEDGER_CATEGORIES (원본 L240-L243)
//   - function getPaymentMethodBadgeHtml (원본 L245-L253)
//   - function getPaymentMethodPlainLabel (원본 L255-L259)
//   - function _sanitizeLedgerItemsForSubmit (원본 L261-L284)
//   - function _cleanupReceiptPreviewUrls (원본 L286-L305)
//   - function toggleLedgerItemsExpand (원본 L307-L321)
//   - function ensureFeeSettlementModalShell (원본 L327-L368)
//   - function closeFeeSettlementModal (원본 L370-L375)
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