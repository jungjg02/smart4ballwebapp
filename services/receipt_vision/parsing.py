# services/receipt_vision/parsing.py
# -*- coding: utf-8 -*-
# (services/receipt_vision_service.py에서 분할 · 로직 변경 없음)

import json
import os
import re
from .config import VALID_EXPENSE_CATEGORIES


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
