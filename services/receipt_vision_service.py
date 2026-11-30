# services/receipt_vision_service.py
# -*- coding: utf-8 -*-
# Gemini Vision REST API 연동 영수증 품목 자동 스캔·구조화 파싱 전담 서비스 모듈
# - 외부 Python 패키지 추가 설치 없이 표준 라이브러리(urllib.request)만 사용하여 도커/NAS 환경에서 즉시 동작
# - API 키는 system_config(DB) 우선 조회 후 환경변수(GEMINI_API_KEY) 폴백
# - 일시적 혼잡(HTTP 429/500/502/503/504) 발생 시 자동 재시도 지원

import os
import re
import json
import time
import base64
import sqlite3
import urllib.request
import urllib.error
from urllib.parse import quote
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


def _call_gemini_generate_content(api_key, model, parts, timeout_sec=35, expect_json=True, max_retries=2):
    """Gemini REST API(generateContent)를 표준 urllib로 호출하고 일시 혼잡(503/429) 시 자동 재시도합니다."""
    clean_key = str(api_key or '').strip()
    clean_model = _normalize_model_name(model)
    if not clean_key:
        raise ValueError("Gemini API 키가 설정되지 않았습니다.")

    url = f"{GEMINI_API_BASE_URL}/{quote(clean_model, safe='')}:generateContent?key={quote(clean_key, safe='')}"
    gen_config = {"temperature": 0.1}
    if expect_json:
        gen_config["responseMimeType"] = "application/json"

    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": gen_config,
    }
    body_bytes = json.dumps(payload, ensure_ascii=False).encode('utf-8')

    raw_resp = ''
    total_attempts = max(1, int(max_retries) + 1)
    for attempt in range(total_attempts):
        req = urllib.request.Request(
            url,
            data=body_bytes,
            headers={'Content-Type': 'application/json; charset=utf-8'},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                raw_resp = resp.read().decode('utf-8', errors='replace')
            break
        except urllib.error.HTTPError as http_err:
            err_body = ''
            try:
                err_body = http_err.read().decode('utf-8', errors='replace')
                err_json = json.loads(err_body)
                err_msg = err_json.get('error', {}).get('message') or err_body[:200]
            except Exception:
                err_msg = err_body[:200] or str(http_err)

            if http_err.code in RETRYABLE_HTTP_CODES and attempt < total_attempts - 1:
                time.sleep(1.2 * (attempt + 1))
                continue
            raise RuntimeError(f"Gemini API 오류 (HTTP {http_err.code}): {err_msg}")
        except urllib.error.URLError as url_err:
            if attempt < total_attempts - 1:
                time.sleep(1.0)
                continue
            raise RuntimeError(f"Gemini API 네트워크 연결 실패: {url_err.reason}")
        except TimeoutError:
            if attempt < total_attempts - 1:
                time.sleep(1.0)
                continue
            raise RuntimeError("Gemini API 응답 시간이 초과되었습니다.")

    try:
        parsed = json.loads(raw_resp)
    except Exception:
        raise RuntimeError("Gemini API 응답을 JSON으로 해석하지 못했습니다.")

    candidates = parsed.get('candidates') or []
    if not candidates:
        block_reason = (parsed.get('promptFeedback') or {}).get('blockReason') or '응답 없음'
        raise RuntimeError(f"Gemini 응답이 비어 있습니다. ({block_reason})")

    res_parts = (candidates[0].get('content') or {}).get('parts') or []
    texts = [str(p.get('text') or '') for p in res_parts if isinstance(p, dict) and p.get('text')]
    combined_text = '\n'.join(texts).strip()
    if not combined_text:
        raise RuntimeError("Gemini 응답에 텍스트 결과가 포함되지 않았습니다.")
    return combined_text


def _extract_json_object(raw_text):
    """응답 문자열에서 JSON 객체만 안전하게 파싱합니다."""
    text = str(raw_text or '').strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*', '', text, flags=re.IGNORECASE)
        if text.endswith('```'):
            text = text[:-3]
        text = text.strip()

    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass

    start_idx = text.find('{')
    end_idx = text.rfind('}')
    if start_idx >= 0 and end_idx > start_idx:
        obj = json.loads(text[start_idx:end_idx + 1])
        if isinstance(obj, dict):
            return obj

    raise RuntimeError("AI 영수증 분석 결과를 JSON 형식으로 파싱하지 못했습니다.")


def _safe_int(val, default_val=0):
    if val is None or isinstance(val, bool):
        return default_val
    if isinstance(val, (int, float)):
        return int(round(val))
    cleaned = re.sub(r'[^\d-]', '', str(val).strip())
    if not cleaned or cleaned == '-':
        return default_val
    try:
        return int(cleaned)
    except (ValueError, TypeError):
        return default_val


def _normalize_date_str(raw_date):
    s = str(raw_date or '').strip()
    if not s:
        return ''
    m = re.search(r'(20\d{2})\s*[-./년]\s*(0?[1-9]|1[0-2])\s*[-./월]\s*(0?[1-9]|[12]\d|3[01])', s)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return ''


def _normalize_category(raw_cat, fallback='기타지출'):
    s = str(raw_cat or '').strip()
    if s in VALID_EXPENSE_CATEGORIES:
        return s
    if any(k in s for k in ('당구', '구장', '게임비', '테이블')):
        return '구장비'
    if any(k in s for k in ('음료', '주류', '커피', '카페', '맥주', '소주', '생수', '콜라')):
        return '음료/주류'
    if any(k in s for k in ('식대', '식사', '간식', '음식', '식당', '치킨', '고기', '배달', '마트')):
        return '식대/간식'
    if any(k in s for k in ('상품', '시상', '대회', '트로피')):
        return '대회/상품비'
    if any(k in s for k in ('경조', '조의', '축의', '화환')):
        return '경조사비'
    if any(k in s for k in ('비품', '소모품', '초크', '팁', '장갑', '큐', '수건', '휴지')):
        return '비품/소모품'
    return fallback


def _guess_mime_type(filename, fallback_mime='image/jpeg'):
    ext = os.path.splitext(str(filename or '').lower())[1]
    ext_map = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.heic': 'image/heic',
        '.heif': 'image/heif',
        '.bmp': 'image/bmp',
    }
    if ext in ext_map:
        return ext_map[ext]
    if fallback_mime and str(fallback_mime).startswith('image/'):
        return str(fallback_mime)
    return 'image/jpeg'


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