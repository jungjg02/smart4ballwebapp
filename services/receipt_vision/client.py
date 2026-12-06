# services/receipt_vision/client.py
# -*- coding: utf-8 -*-
# (services/receipt_vision_service.py에서 분할 · 로직 변경 없음)

import json
import time
import urllib.request
import urllib.error
from urllib.parse import quote
from .config import GEMINI_API_BASE_URL, RETRYABLE_HTTP_CODES, _normalize_model_name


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
