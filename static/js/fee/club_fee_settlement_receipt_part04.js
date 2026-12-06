// static/js/fee/club_fee_settlement_receipt_part04.js — club_fee_settlement_receipt.js 분할본 (4/4, 원본 L1030-L1198)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function exportFeeSettlementToCsv (원본 L1030-L1168)
//   - call Object.assign (원본 L1171-L1198)


function exportFeeSettlementToCsv() {
    const data = feeSettlementState.data;
    if (!data || !data.summary) {
        alert('내보낼 정산 데이터가 없습니다.');
        return;
    }

    const clubName = data.club_name;
    const periodLabel = data.period_label || data.month;
    const s = data.summary;
    const bankTxs = data.bank_transactions || [];
    const ledger = data.ledger_entries || [];
    const dailyList = data.daily_fee_summary || [];
    const memberList = data.member_summary || [];
    const expCard = Number(s.month_exp_card || 0);
    const extraCard = Number(s.month_extra_card || 0);

    const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rowCsv = (cols) => cols.map(escCsv).join(',');

    const lines = [];
    lines.push(rowCsv([`[${clubName}] ${periodLabel} 회비 정산 장부`]));
    lines.push('');

    // 1. 재무 요약
    lines.push(rowCsv(['1. 재무 결산 요약']));
    lines.push(rowCsv(['항목', '합계(원)', '계좌이체(원)', '카드결제(원)', '현금(원)', '비고']));
    lines.push(rowCsv(['전기 이월 잔액', s.prev_balance, s.prev_transfer_balance, 0, s.prev_cash_balance, '']));
    lines.push(rowCsv(['정기회비 수입', s.month_fee_income, s.month_fee_transfer, 0, s.month_fee_cash, `미납 잔액: ${s.month_fee_unpaid}원`]));
    lines.push(rowCsv(['기타 수입', s.month_extra_income, s.month_extra_transfer, extraCard, s.month_extra_cash, '찬조금 등']));
    lines.push(rowCsv(['총 지출', s.month_expense, s.month_exp_transfer, expCard, s.month_exp_cash, '']));
    lines.push(rowCsv(['기간 순수지 (수입-지출)', s.month_net, '', '', '', '']));
    lines.push(rowCsv(['현재 마감 잔액', s.ending_balance, s.ending_transfer_balance, '', s.ending_cash_balance, '카드결제는 통장 측 차감 반영']));
    lines.push('');

    // 2. 통장식 통합 거래내역
    lines.push(rowCsv(['2. 통장식 통합 거래내역 (시간순 누적잔액 포함)']));
    lines.push(rowCsv(['일자', '구분', '분류', '내용/입금자', '결제수단', '입금액(+)', '출금액(-)', '누적잔액(원)', '영수증 URL']));
    bankTxs.slice().reverse().forEach(tx => {
        const typeStr = tx.tx_type === 'fee_income' ? '회비입금' : (tx.tx_type === 'extra_income' ? '기타수입' : '지출');
        const cleanRecPath = _stripReceiptQueryParams(tx.receipt_url);
        const recUrl = cleanRecPath ? `${window.location.origin}${cleanRecPath}` : '';
        lines.push(rowCsv([
            tx.tx_date,
            typeStr,
            tx.category,
            tx.description && tx.description !== tx.title ? `${tx.title} (${tx.description})` : tx.title,
            getPaymentMethodPlainLabel(tx.payment_method),
            tx.in_amount || 0,
            tx.out_amount || 0,
            tx.running_balance || 0,
            recUrl
        ]));
    });
    lines.push('');

    // 3. 지출 및 기타수입 장부
    lines.push(rowCsv(['3. 지출 및 기타수입 원본 내역']));
    lines.push(rowCsv(['일자', '구분', '분류', '결제수단', '금액(원)', '내용 메모', '세부품목수', '영수증 첨부']));
    ledger.forEach(item => {
        const cleanRecPath = _stripReceiptQueryParams(item.receipt_url);
        const receiptFullUrl = cleanRecPath ? `${window.location.origin}${cleanRecPath}` : '없음';
        lines.push(rowCsv([
            item.entry_date,
            item.entry_type === 'income' ? '기타수입' : '지출',
            item.category,
            getPaymentMethodPlainLabel(item.payment_method),
            item.amount,
            item.description || '',
            Array.isArray(item.items) ? item.items.length : 0,
            receiptFullUrl
        ]));
    });
    lines.push('');

    // 4. 영수증 세부 품목 내역
    const allItemRows = [];
    ledger.forEach(item => {
        if (Array.isArray(item.items) && item.items.length > 0) {
            item.items.forEach(sub => {
                allItemRows.push([
                    item.entry_date,
                    item.description || item.category,
                    sub.item_name,
                    sub.category,
                    sub.quantity,
                    sub.unit_price,
                    sub.amount
                ]);
            });
        }
    });
    if (allItemRows.length > 0) {
        lines.push(rowCsv(['4. 영수증 세부 품목 내역']));
        lines.push(rowCsv(['일자', '대표 장부 메모', '품목명', '품목분류', '수량', '단가(원)', '금액(원)']));
        allItemRows.forEach(r => lines.push(rowCsv(r)));
        lines.push('');
    }

    // 5. 모임 일자별 수납
    lines.push(rowCsv(['5. 모임 일자별 회비 수납 현황']));
    lines.push(rowCsv(['모임일자', '등록팀수', '총인원', '납부팀수', '미납팀수', '계좌이체(원)', '현장현금(원)', '수납합계(원)', '미납액(원)']));
    dailyList.forEach(d => {
        lines.push(rowCsv([
            d.date, d.total_teams, d.total_headcount, d.paid_teams, d.unpaid_teams,
            d.transfer_amount, d.cash_amount, d.paid_amount, d.unpaid_amount
        ]));
    });
    lines.push('');

    // 6. 회원별 납부 현황
    lines.push(rowCsv(['6. 회원별 회비 납부 현황']));
    lines.push(rowCsv(['선수명', '구분', '수지', '참석횟수', '총인원(동반포함)', '납부건수', '납부총액(원)', '미납건수', '미납잔액(원)']));
    memberList.forEach(m => {
        lines.push(rowCsv([
            m.player_name,
            m.is_member ? '정회원' : '외부',
            m.handicap,
            m.attended_days,
            m.total_headcount,
            m.paid_count,
            m.paid_amount,
            m.unpaid_count,
            m.unpaid_amount
        ]));
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const fileSuffix = data.period === 'year' ? `${data.year}년` : (data.period === 'all' ? '전체기간' : data.month);
    a.href = url;
    a.download = `${clubName}_회비정산장부_${fileSuffix}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// 전역 바인딩
Object.assign(window, {
    fallbackLoadAuthenticatedReceiptImg,
    downloadReceiptImageFile,
    compressReceiptImageIfNeeded,
    cloneFileToMemory,
    prepareReceiptFileForUpload,
    loadTesseractLibraryOnce,
    parseReceiptDateAndAmountFromText,
    runReceiptAutoRecognition,
    runEditReceiptAiScan,
    buildReceiptItemsEditorHtml,
    renderNewReceiptItemsEditor,
    renderEditReceiptItemsEditor,
    addReceiptItemRow,
    removeReceiptItemRow,
    clearAllReceiptItems,
    updateReceiptItemField,
    applyItemsSumToLedgerAmount,
    onSelectNewReceiptFile,
    clearNewReceiptFile,
    updateNewReceiptPreviewUI,
    onSelectEditReceiptFile,
    toggleEditRemoveReceipt,
    updateEditReceiptPreviewUI,
    openReceiptViewerModal,
    copyMonthlySettlementReport,
    exportFeeSettlementToCsv
});