# services/receipt_vision/__init__.py
# -*- coding: utf-8 -*-
# (services/receipt_vision_service.py에서 분할 · 로직 변경 없음)

# services/receipt_vision 패키지 공개 인터페이스 (기존 services.receipt_vision_service와 동일)
import base64
from .client import _call_gemini_generate_content
from .config import (
    DEFAULT_GEMINI_VISION_MODEL,
    GEMINI_API_BASE_URL,
    RETRYABLE_HTTP_CODES,
    VALID_EXPENSE_CATEGORIES,
    VALID_PAYMENT_METHODS,
    _RECEIPT_SCAN_PROMPT,
    _ensure_system_config_table,
    _mask_api_key,
    _normalize_model_name,
    get_gemini_vision_config,
    save_gemini_vision_config,
)
from .parsing import (
    _extract_json_object,
    _guess_mime_type,
    _normalize_category,
    _normalize_date_str,
    _safe_int,
)


def analyze_receipt_image_with_gemini(image_bytes, mime_type='image/jpeg', filename=''):
    """
    영수증 이미지 바이너리를 Gemini Vision API로 전송하여 상호명·일자·결제수단·카테고리·총액 및
    품목별(items) 정형 데이터를 추출합니다.
    """
    if not image_bytes:
        raise ValueError("분석할 영수증 이미지 데이터가 비어 있습니다.")

    cfg = get_gemini_vision_config()
    if not cfg['configured']:
        return {
            'configured': False,
            'model': cfg['model'],
            'data': None,
        }

    resolved_mime = _guess_mime_type(filename, mime_type)
    b64_img = base64.b64encode(image_bytes).decode('ascii')

    parts = [
        {"text": _RECEIPT_SCAN_PROMPT},
        {
            "inline_data": {
                "mime_type": resolved_mime,
                "data": b64_img,
            }
        },
    ]

    raw_text = _call_gemini_generate_content(
        cfg['api_key'],
        cfg['model'],
        parts,
        timeout_sec=35,
        expect_json=True,
        max_retries=2,
    )
    parsed = _extract_json_object(raw_text)

    merchant = str(parsed.get('merchant') or '').strip()[:60]
    entry_date = _normalize_date_str(parsed.get('entry_date'))
    raw_method = str(parsed.get('payment_method') or 'card').strip().lower()
    payment_method = raw_method if raw_method in VALID_PAYMENT_METHODS else 'card'
    category = _normalize_category(parsed.get('category'), '기타지출')

    raw_items = parsed.get('items') if isinstance(parsed.get('items'), list) else []
    clean_items = []
    for idx, it in enumerate(raw_items[:80]):
        if not isinstance(it, dict):
            continue
        item_name = str(it.get('item_name') or it.get('name') or '').strip()[:80]
        if not item_name:
            continue
        qty = _safe_int(it.get('quantity'), 1)
        if qty == 0:
            qty = 1
        unit_price = _safe_int(it.get('unit_price'), 0)
        amount = _safe_int(it.get('amount'), 0)

        if amount == 0 and unit_price != 0:
            amount = unit_price * qty
        elif unit_price == 0 and amount != 0 and qty > 0:
            unit_price = int(round(amount / qty))

        item_cat = _normalize_category(it.get('category'), category)
        clean_items.append({
            'item_name': item_name,
            'quantity': qty,
            'unit_price': unit_price,
            'amount': amount,
            'category': item_cat,
            'sort_order': idx,
        })

    items_sum = sum(int(x['amount']) for x in clean_items)
    total_amount = max(0, _safe_int(parsed.get('total_amount'), 0))
    if total_amount == 0 and items_sum > 0:
        total_amount = items_sum

    # 품목 다수일 때 가장 금액 비중이 큰 카테고리로 대표 카테고리 보정
    if clean_items and category == '기타지출':
        cat_totals = {}
        for x in clean_items:
            if x['amount'] > 0:
                cat_totals[x['category']] = cat_totals.get(x['category'], 0) + x['amount']
        if cat_totals:
            category = max(cat_totals.items(), key=lambda kv: kv[1])[0]

    description = str(parsed.get('description') or '').strip()[:80]
    if not description:
        if merchant and clean_items:
            first_nm = clean_items[0]['item_name']
            suffix = f" 외 {len(clean_items) - 1}건" if len(clean_items) > 1 else ""
            description = f"{merchant} ({first_nm}{suffix})"[:80]
        elif merchant:
            description = merchant
        elif clean_items:
            first_nm = clean_items[0]['item_name']
            suffix = f" 외 {len(clean_items) - 1}건" if len(clean_items) > 1 else ""
            description = f"{first_nm}{suffix}"[:80]

    return {
        'configured': True,
        'model': cfg['model'],
        'data': {
            'merchant': merchant,
            'entry_date': entry_date,
            'payment_method': payment_method,
            'category': category,
            'total_amount': total_amount,
            'items_sum': items_sum,
            'description': description,
            'items': clean_items,
        },
    }


def test_gemini_vision_connection(api_key=None, model=None):
    """입력되거나 저장된 Gemini API 키와 모델의 실제 응답 가능 여부를 점검합니다."""
    cfg = get_gemini_vision_config()
    target_key = (str(api_key).strip() if api_key is not None and str(api_key).strip() else cfg['api_key'])
    target_model = _normalize_model_name(
        model if (model is not None and str(model).strip()) else cfg['model']
    )

    if not target_key:
        raise ValueError("테스트할 Gemini API 키를 입력하거나 먼저 저장해주세요.")

    reply = _call_gemini_generate_content(
        target_key,
        target_model,
        [{"text": "OK 한 단어만 출력하세요."}],
        timeout_sec=15,
        expect_json=False,
        max_retries=1,
    )
    return {
        'ok': True,
        'model': target_model,
        'reply_preview': reply[:40],
    }


__all__ = [
    'DEFAULT_GEMINI_VISION_MODEL',
    'GEMINI_API_BASE_URL',
    'RETRYABLE_HTTP_CODES',
    'VALID_EXPENSE_CATEGORIES',
    'VALID_PAYMENT_METHODS',
    '_RECEIPT_SCAN_PROMPT',
    '_call_gemini_generate_content',
    '_ensure_system_config_table',
    '_extract_json_object',
    '_guess_mime_type',
    '_mask_api_key',
    '_normalize_category',
    '_normalize_date_str',
    '_safe_int',
    '_normalize_model_name',
    'analyze_receipt_image_with_gemini',
    'get_gemini_vision_config',
    'save_gemini_vision_config',
    'test_gemini_vision_connection',
]
