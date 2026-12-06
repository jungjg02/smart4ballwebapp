// static/js/fee/club_fee_settlement_receipt_part01.js — club_fee_settlement_receipt.js 분할본 (1/4, 원본 L14-L323)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function _stripReceiptQueryParams (원본 L14-L19)
//   - function _buildCacheBustedReceiptUrl (원본 L21-L26)
//   - function fallbackLoadAuthenticatedReceiptImg (원본 L28-L50)
//   - function downloadReceiptImageFile (원본 L52-L67)
//   - function compressReceiptImageIfNeeded (원본 L73-L127)
//   - function cloneFileToMemory (원본 L129-L143)
//   - function prepareReceiptFileForUpload (원본 L145-L157)
//   - function loadTesseractLibraryOnce (원본 L159-L175)
//   - function parseReceiptDateAndAmountFromText (원본 L177-L261)
//   - function _applyGeminiScanResultToForm (원본 L263-L323)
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