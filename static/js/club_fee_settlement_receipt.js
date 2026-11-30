// static/js/club_fee_settlement_receipt.js
// 동호회 회비 정산 장부 영수증·AI 품목 스캔·보고서 모듈
// - 영수증 서명 URL 안전 처리 및 토큰 만료 시 인증 Blob 자동 폴백
// - 스마트폰 영수증 이미지 메모리 복제 및 단일 자동 압축(리사이즈)
// - Gemini Vision AI 영수증 품목 자동 스캔(상호·일자·결제수단·분류·총액·품목별 수량/단가/금액) + 미설정/오류 시 Tesseract.js 자동 폴백
// - 저장 전 품목 편집 표(행 추가/수정/삭제 · 품목 합계 vs 영수증 총액 일치 검증)
// - 영수증 확대 뷰어 모달(세부 품목 요약 · 이전/다음 탐색 · 인증 다운로드)
// - 월말/기간 결산 단톡방 복사(세부 품목 포함) 및 엑셀(CSV) 내보내기(영수증 품목 시트 포함 · 임시 서명 토큰 제거)

// =========================================================================
// 0. 영수증 서명 URL 안전 처리 및 인증 폴백 헬퍼
// =========================================================================

function _stripReceiptQueryParams(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return '';
    const qIdx = str.indexOf('?');
    return qIdx >= 0 ? str.slice(0, qIdx) : str;
}

function _buildCacheBustedReceiptUrl(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return '';
    const sep = str.includes('?') ? '&' : '?';
    return `${str}${sep}t=${Date.now()}`;
}

function fallbackLoadAuthenticatedReceiptImg(imgEl, rawUrl) {
    if (!imgEl || imgEl.dataset.authFallbackTried === '1') return;
    imgEl.dataset.authFallbackTried = '1';

    const baseUrl = _stripReceiptQueryParams(rawUrl || imgEl.getAttribute('src'));
    if (!baseUrl) return;

    fetch(baseUrl, { method: 'GET', cache: 'no-store' })
        .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
        })
        .then((blob) => {
            const blobUrl = URL.createObjectURL(blob);
            imgEl.src = blobUrl;
            imgEl.addEventListener('load', () => {
                setTimeout(() => {
                    try { URL.revokeObjectURL(blobUrl); } catch (e) {}
                }, 15000);
            }, { once: true });
        })
        .catch(() => {});
}

function downloadReceiptImageFile(rawUrl, downloadFilename) {
    const safeName = String(downloadFilename || 'receipt.jpg').trim() || 'receipt.jpg';
    const baseUrl = _stripReceiptQueryParams(rawUrl);

    if (typeof downloadAuthenticatedFile === 'function' && baseUrl) {
        downloadAuthenticatedFile(baseUrl, safeName);
        return;
    }

    const a = document.createElement('a');
    a.href = rawUrl || baseUrl;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

// =========================================================================
// 1. 스마트폰 영수증 사진 압축 + Gemini Vision AI 품목 스캔 (Tesseract 폴백)
// =========================================================================

function compressReceiptImageIfNeeded(file, maxDimension = 1600, quality = 0.84) {
    return new Promise((resolve) => {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            return resolve(file);
        }
        const lowerName = (file.name || '').toLowerCase();
        if (lowerName.endsWith('.heic') || lowerName.endsWith('.heif') || file.size <= 800 * 1024) {
            return resolve(file);
        }

        const img = new Image();
        const objUrl = URL.createObjectURL(file);
        img.onload = () => {
            try {
                let w = img.naturalWidth || img.width;
                let h = img.naturalHeight || img.height;
                if (w > maxDimension || h > maxDimension) {
                    const ratio = Math.min(maxDimension / w, maxDimension / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }

                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);

                canvas.toBlob((blob) => {
                    URL.revokeObjectURL(objUrl);
                    if (!blob || blob.size >= file.size) {
                        resolve(file);
                        return;
                    }
                    const baseName = (file.name || 'receipt').replace(/\.[^/.]+$/, '');
                    const compressedFile = new File([blob], `${baseName}.jpg`, {
                        type: 'image/jpeg',
                        lastModified: file.lastModified || Date.now()
                    });
                    resolve(compressedFile);
                }, 'image/jpeg', quality);
            } catch (err) {
                URL.revokeObjectURL(objUrl);
                resolve(file);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            resolve(file);
        };
        img.src = objUrl;
    });
}

async function cloneFileToMemory(file) {
    if (!file) return null;
    if (file.__inMemoryPrepared) return file;
    try {
        const buf = await file.arrayBuffer();
        const cloned = new File([buf], file.name || 'receipt.jpg', {
            type: file.type || 'image/jpeg',
            lastModified: file.lastModified || Date.now()
        });
        cloned.__inMemoryPrepared = true;
        return cloned;
    } catch (e) {
        return file;
    }
}

async function prepareReceiptFileForUpload(file, maxDimension = 1400, quality = 0.84) {
    if (!file) return null;
    if (file.__inMemoryPrepared && file.__compressedReady) return file;

    // 1) 모바일 content:// 임시 파일 핸들 만료(ERR_UPLOAD_FILE_CHANGED) 방지를 위해 즉시 메모리로 복사
    const memFile = await cloneFileToMemory(file);
    // 2) AI 스캔과 장부 저장이 동일한 크기(1400px)의 압축 파일을 1회만 생성해 공유
    const compressed = await compressReceiptImageIfNeeded(memFile, maxDimension, quality);
    const finalFile = compressed || memFile;
    finalFile.__inMemoryPrepared = true;
    finalFile.__compressedReady = true;
    return finalFile;
}

function loadTesseractLibraryOnce() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise((resolve, reject) => {
        const existing = document.getElementById('tesseractOcrCdnScript');
        if (existing) {
            existing.addEventListener('load', () => resolve(window.Tesseract));
            existing.addEventListener('error', () => reject(new Error('OCR 모듈 로드 실패')));
            return;
        }
        const script = document.createElement('script');
        script.id = 'tesseractOcrCdnScript';
        script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
        script.onload = () => resolve(window.Tesseract);
        script.onerror = () => reject(new Error('인터넷 연결이 없거나 OCR 모듈을 불러올 수 없습니다.'));
        document.head.appendChild(script);
    });
}

function parseReceiptDateAndAmountFromText(rawText, fileLastModified) {
    const text = String(rawText || '');
    let detectedDate = '';
    let detectedAmount = 0;
    let detectedMethod = '';

    // 1) 카드/현금 결제수단 감지
    const cardPattern = /(신\s*용|체\s*크|카\s*드|승\s*인\s*번\s*호|일\s*시\s*불|할\s*부|매\s*입\s*사|BC|국민|신한|삼성|현대|롯데|하나|우리|농협카드|NH카드|VISA|MASTER)/i;
    const cashReceiptPattern = /(현\s*금\s*영\s*수\s*증|현\s*금\s*결\s*제)/i;
    if (cardPattern.test(text)) {
        detectedMethod = 'card';
    } else if (cashReceiptPattern.test(text)) {
        detectedMethod = 'cash';
    }

    // 2) 날짜 추출 (YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD, YY-MM-DD)
    const fullDateMatch = text.match(/(20\d{2})\s*[-./년]\s*(0?[1-9]|1[0-2])\s*[-./월]\s*(0?[1-9]|[12]\d|3[01])/);
    if (fullDateMatch) {
        const yyyy = fullDateMatch[1];
        const mm = String(fullDateMatch[2]).padStart(2, '0');
        const dd = String(fullDateMatch[3]).padStart(2, '0');
        detectedDate = `${yyyy}-${mm}-${dd}`;
    } else {
        const shortDateMatch = text.match(/(?:^|\D)(\d{2})\s*[-./]\s*(0?[1-9]|1[0-2])\s*[-./]\s*(0?[1-9]|[12]\d|3[01])(?:\D|$)/);
        if (shortDateMatch) {
            const yy = parseInt(shortDateMatch[1], 10);
            if (yy >= 20 && yy <= 35) {
                const mm = String(shortDateMatch[2]).padStart(2, '0');
                const dd = String(shortDateMatch[3]).padStart(2, '0');
                detectedDate = `20${yy}-${mm}-${dd}`;
            }
        }
    }

    if (!detectedDate && fileLastModified) {
        const dt = new Date(fileLastModified);
        if (!isNaN(dt.getTime())) {
            const y = dt.getFullYear();
            const m = String(dt.getMonth() + 1).padStart(2, '0');
            const d = String(dt.getDate()).padStart(2, '0');
            detectedDate = `${y}-${m}-${d}`;
        }
    }

    // 3) 결제 금액 추출
    const lines = text.split(/\r?\n/);
    const priorityKeywords = /(합\s*계|결\s*제\s*금\s*액|승\s*인\s*금\s*액|받\s*을\s*금\s*액|총\s*액|청\s*구\s*금\s*액|카\s*드\s*결\s*제|판\s*매\s*총\s*액|TOTAL)/i;
    const excludeKeywords = /(사업자|전화|TEL|승인번호|카드번호|단말기|거스름돈|부가세|V\.?A\.?T)/i;

    const extractAmountsFromStr = (str) => {
        const matches = str.match(/\b\d{1,3}(?:[.,]\d{3})+(?:\s*원)?\b|\b\d{4,7}\s*원\b/g) || [];
        return matches
            .map(tok => parseInt(tok.replace(/[^\d]/g, ''), 10))
            .filter(n => !isNaN(n) && n >= 500 && n <= 10000000 && n % 10 === 0);
    };

    for (const line of lines) {
        if (priorityKeywords.test(line)) {
            const nums = extractAmountsFromStr(line);
            if (nums.length > 0) {
                detectedAmount = Math.max(...nums);
                break;
            }
        }
    }

    if (!detectedAmount) {
        let candidates = [];
        for (const line of lines) {
            if (excludeKeywords.test(line)) continue;
            const commaMatches = line.match(/\b\d{1,3}(?:,\d{3})+\b/g) || [];
            commaMatches.forEach(tok => {
                const val = parseInt(tok.replace(/,/g, ''), 10);
                if (!isNaN(val) && val >= 1000 && val <= 5000000 && val % 10 === 0) {
                    candidates.push(val);
                }
            });
        }
        if (candidates.length > 0) {
            detectedAmount = Math.max(...candidates);
        }
    }

    return { detectedDate, detectedAmount, detectedMethod };
}

function _applyGeminiScanResultToForm(scanData, mode = 'new', entryId = null) {
    if (!scanData || typeof scanData !== 'object') return [];

    const appliedParts = [];
    const dateInp = document.getElementById(mode === 'edit' ? `editLedgerDate_${entryId}` : 'settleLedgerDate');
    const catSel = document.getElementById(mode === 'edit' ? `editLedgerCategory_${entryId}` : 'settleLedgerCategory');
    const methodSel = document.getElementById(mode === 'edit' ? `editLedgerMethod_${entryId}` : 'settleLedgerMethod');
    const amtInp = document.getElementById(mode === 'edit' ? `editLedgerAmount_${entryId}` : 'settleLedgerAmount');
    const descInp = document.getElementById(mode === 'edit' ? `editLedgerDesc_${entryId}` : 'settleLedgerDesc');
    const typeSel = document.getElementById(mode === 'edit' ? `editLedgerType_${entryId}` : 'settleLedgerType');

    if (scanData.merchant) {
        appliedParts.push(`상호 ${scanData.merchant}`);
    }
    if (scanData.entry_date && dateInp) {
        dateInp.value = scanData.entry_date;
        appliedParts.push(`날짜 ${scanData.entry_date}`);
    }
    if (scanData.payment_method && methodSel && ['card', 'transfer', 'cash'].includes(scanData.payment_method)) {
        methodSel.value = scanData.payment_method;
        appliedParts.push(getPaymentMethodPlainLabel(scanData.payment_method));
    }
    if (scanData.category && catSel && (!typeSel || typeSel.value === 'expense')) {
        if (Array.from(catSel.options).some(o => o.value === scanData.category)) {
            catSel.value = scanData.category;
        }
    }
    const totalAmt = parseInt(scanData.total_amount, 10) || 0;
    if (totalAmt > 0 && amtInp) {
        amtInp.value = String(totalAmt);
        appliedParts.push(`총액 ${formatWon(totalAmt)}`);
    }
    if (scanData.description && descInp && (mode === 'new' || !descInp.value.trim())) {
        descInp.value = scanData.description;
    }

    const parsedItems = Array.isArray(scanData.items)
        ? scanData.items.map((it, idx) => ({
            item_name: String(it.item_name || '').trim(),
            quantity: parseInt(it.quantity, 10) || 1,
            unit_price: parseInt(it.unit_price, 10) || 0,
            amount: parseInt(it.amount, 10) || 0,
            category: String(it.category || scanData.category || '기타지출').trim(),
            sort_order: idx
        })).filter(it => it.item_name)
        : [];

    if (mode === 'edit') {
        feeSettlementState.editPendingItems = parsedItems;
        renderEditReceiptItemsEditor(entryId);
    } else {
        feeSettlementState.pendingItems = parsedItems;
        renderNewReceiptItemsEditor();
    }

    if (parsedItems.length > 0) {
        appliedParts.push(`품목 ${parsedItems.length}건`);
    }

    return appliedParts;
}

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