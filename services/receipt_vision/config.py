# services/receipt_vision/config.py
# -*- coding: utf-8 -*-
# (services/receipt_vision_service.py에서 분할 · 로직 변경 없음)

import os
import re
import sqlite3
from database import get_db_connection


DEFAULT_GEMINI_VISION_MODEL = 'gemini-flash-lite-latest'
GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
RETRYABLE_HTTP_CODES = (429, 500, 502, 503, 504)

VALID_EXPENSE_CATEGORIES = (
    '구장비',
    '식대/간식',
    '음료/주류',
    '대회/상품비',
    '경조사비',
    '비품/소모품',
    '기타지출',
)
VALID_PAYMENT_METHODS = ('card', 'transfer', 'cash')

_RECEIPT_SCAN_PROMPT = """당신은 동호회 회비 장부 정리를 돕는 한국어 영수증 정밀 분석기입니다.
첨부된 영수증(식당, 마트, 편의점, 카페, 당구장, 배달앱 캡쳐 등) 이미지를 분석하여 아래 JSON 스키마로만 정확하게 응답하세요.
마크다운 코드블록이나 부가 설명 없이 순수 JSON 객체만 출력해야 합니다.

{
  "merchant": "상호명 또는 매장명 (확인 불가 시 빈 문자열)",
  "entry_date": "결제일자 YYYY-MM-DD 형식 (확인 불가 시 빈 문자열)",
  "payment_method": "card | transfer | cash 중 하나 (신용/체크카드·승인번호 있으면 card, 계좌이체면 transfer, 현금이면 cash, 불명확하면 card)",
  "category": "구장비 | 식대/간식 | 음료/주류 | 대회/상품비 | 경조사비 | 비품/소모품 | 기타지출 중 가장 적합한 1개",
  "total_amount": 0,
  "description": "상호명과 핵심 품목을 30자 이내로 요약한 장부 메모",
  "items": [
    {
      "item_name": "품목명",
      "quantity": 1,
      "unit_price": 0,
      "amount": 0,
      "category": "구장비 | 식대/간식 | 음료/주류 | 대회/상품비 | 경조사비 | 비품/소모품 | 기타지출 중 1개"
    }
  ]
}

규칙:
1. 모든 금액(total_amount, unit_price, amount)과 수량(quantity)은 쉼표/원 기호 없는 정수(int)로 반환하세요.
2. 할인/쿠폰/에누리 항목이 별도 줄로 찍혀 있으면 amount를 음수 정수로 items에 포함하세요.
3. 부가세(VAT), 과세물품가액, 면세물품가액, 합계, 받은금액, 거스름돈, 카드승인번호 같은 요약/세금 행은 items에 넣지 마세요.
4. items에 적힌 개별 품목 금액의 합이 가능하면 실제 결제 총액(total_amount)과 일치하도록 정확히 읽으세요.
5. 품목 상세 내역이 영수증에 전혀 보이지 않는 단순 카드 전표라면 items는 빈 배열([])로 두고 상호명·날짜·총액만 정확히 추출하세요.
"""


def _mask_api_key(api_key):
    """관리자 화면 표시용으로 API 키 중간 문자열을 마스킹합니다."""
    clean = str(api_key or '').strip()
    if not clean:
        return ''
    if len(clean) <= 10:
        return f"{clean[:2]}***{clean[-2:]}"
    return f"{clean[:6]}••••••••{clean[-4:]}"


def _normalize_model_name(raw_model):
    """모델명 앞의 'models/' 접두사 및 앞뒤 공백을 제거하고 유효한 모델 ID 형식인지 검증합니다."""
    clean_model = str(raw_model or '').strip()
    if clean_model.startswith('models/'):
        clean_model = clean_model[len('models/'):].strip()
    if not clean_model:
        clean_model = DEFAULT_GEMINI_VISION_MODEL
    if not re.fullmatch(r'[a-zA-Z0-9._-]+', clean_model):
        raise ValueError("올바른 Gemini 모델명 형식이 아닙니다. (예: gemini-flash-lite-latest)")
    return clean_model


def _ensure_system_config_table(conn):
    conn.execute('''
        CREATE TABLE IF NOT EXISTS system_config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    ''')


def get_gemini_vision_config(conn=None):
    """DB system_config 및 환경변수에서 Gemini Vision API 키와 모델 설정을 조회합니다."""
    own_conn = False
    if conn is None:
        conn = get_db_connection()
        own_conn = True

    db_key = ''
    db_model = ''
    try:
        _ensure_system_config_table(conn)
        rows = conn.execute(
            "SELECT key, value FROM system_config WHERE key IN ('gemini_api_key', 'gemini_vision_model')"
        ).fetchall()
        cfg = {r['key']: str(r['value'] or '').strip() for r in rows}
        db_key = cfg.get('gemini_api_key', '')
        db_model = cfg.get('gemini_vision_model', '')
    except sqlite3.OperationalError:
        pass
    finally:
        if own_conn:
            conn.close()

    env_key = (os.environ.get('GEMINI_API_KEY') or '').strip()
    env_model = (os.environ.get('GEMINI_VISION_MODEL') or '').strip()

    if db_key:
        effective_key = db_key
        key_source = 'db'
    elif env_key:
        effective_key = env_key
        key_source = 'env'
    else:
        effective_key = ''
        key_source = 'none'

    effective_model = db_model or env_model or DEFAULT_GEMINI_VISION_MODEL
    if effective_model.startswith('models/'):
        effective_model = effective_model[len('models/'):].strip() or DEFAULT_GEMINI_VISION_MODEL

    return {
        'api_key': effective_key,
        'model': effective_model,
        'configured': bool(effective_key),
        'key_source': key_source,
        'masked_key': _mask_api_key(effective_key),
    }


def save_gemini_vision_config(api_key=None, model=None, clear_key=False):
    """Gemini Vision API 키 및 모델명을 system_config 테이블에 저장합니다."""
    conn = get_db_connection()
    try:
        _ensure_system_config_table(conn)

        if clear_key:
            conn.execute("DELETE FROM system_config WHERE key = 'gemini_api_key'")
        elif api_key is not None and str(api_key).strip():
            conn.execute(
                "INSERT INTO system_config (key, value) VALUES ('gemini_api_key', ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (str(api_key).strip(),)
            )

        if model is not None:
            clean_model = _normalize_model_name(model)
            conn.execute(
                "INSERT INTO system_config (key, value) VALUES ('gemini_vision_model', ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (clean_model,)
            )

        conn.commit()
        return get_gemini_vision_config(conn)
    finally:
        conn.close()
