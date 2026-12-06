# services/receipt_vision_service.py
# -*- coding: utf-8 -*-
# 하위 호환성 shim: 실제 구현은 services/receipt_vision/ 패키지로 이동했습니다.
# 기존 `from services.receipt_vision_service import ...` 경로는 그대로 동작합니다.

from services.receipt_vision import (
    DEFAULT_GEMINI_VISION_MODEL,
    GEMINI_API_BASE_URL,
    RETRYABLE_HTTP_CODES,
    VALID_EXPENSE_CATEGORIES,
    VALID_PAYMENT_METHODS,
    _RECEIPT_SCAN_PROMPT,
    _call_gemini_generate_content,
    _ensure_system_config_table,
    _extract_json_object,
    _guess_mime_type,
    _mask_api_key,
    _normalize_category,
    _normalize_date_str,
    _normalize_model_name,
    _safe_int,
    analyze_receipt_image_with_gemini,
    get_gemini_vision_config,
    save_gemini_vision_config,
    test_gemini_vision_connection,
)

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
    '_normalize_model_name',
    '_safe_int',
    'analyze_receipt_image_with_gemini',
    'get_gemini_vision_config',
    'save_gemini_vision_config',
    'test_gemini_vision_connection',
]
