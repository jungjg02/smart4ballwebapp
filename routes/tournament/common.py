# routes/tournament/common.py
# -*- coding: utf-8 -*-
# 토너먼트 라우트 공용 헬퍼 (원 routes/tournament_routes.py에서 이동, 로직 변경 없음)

import re
import unicodedata
from flask import jsonify, make_response
from database import get_db_connection


def _normalize_text(val):
    """브라우저(Chrome/Edge/Safari)별 한글 유니코드(NFC/NFD) 및 앞뒤 공백 차이를 통일합니다."""
    if val is None:
        return ''
    return unicodedata.normalize('NFC', str(val)).strip()


def _extract_base_player_name(player_str):
    """'홍길동(150)' 형식의 문자열에서 수지 괄호를 제외한 순수 선수명을 추출합니다."""
    norm = _normalize_text(player_str)
    return re.sub(r'\(\d+\)$', '', norm).strip()


def _no_cache_json(payload, status_code=200):
    """Chrome의 적극적인 API 디스크/메모리 캐시 및 304 재사용을 원천 차단하는 JSON 응답을 생성합니다."""
    resp = make_response(jsonify(payload), status_code)
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0, s-maxage=0'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['Expires'] = '0'
    resp.headers['Surrogate-Control'] = 'no-store'
    resp.headers['Vary'] = '*'
    return resp


def _resolve_round_label(round_index, total_rounds, match_count_in_round):
    """라운드 인덱스와 매치 수에 따라 결승전/준결승/6강/12강 등의 한글 명칭을 반환합니다."""
    remaining = total_rounds - round_index
    if remaining == 1 and match_count_in_round == 1:
        return "결승전 (Final)"
    if remaining == 2 and match_count_in_round == 2:
        return "준결승 (4강)"
    slots = match_count_in_round * 2
    if slots == 2:
        return "결승전 (Final)"
    if slots == 4:
        return "준결승 (4강)"
    return f"{slots}강전"


def _release_live_table_for_tournament(club_name, table_no=None):
    """
    대진표 경기 종료·생성·초기화 시 club_live_tables의 진행 중(playing) 상태를 즉시 finished로 정리합니다.
    - 3개 테이블(1·2·3번) 동시 종료 후 다음 조(예: 7·8번)가 항상 1번 테이블부터 정확히 배정되도록 보장합니다.
    """
    clean_club = _normalize_text(club_name) or "ALL"
    conn = get_db_connection()
    try:
        if table_no is not None:
            t_no = int(table_no)
            if clean_club != "ALL":
                conn.execute(
                    "UPDATE club_live_tables SET status = 'finished' WHERE TRIM(club_name) = ? AND table_no = ?",
                    (clean_club, t_no)
                )
            else:
                conn.execute(
                    "UPDATE club_live_tables SET status = 'finished' WHERE table_no = ?",
                    (t_no,)
                )
        else:
            if clean_club != "ALL":
                conn.execute(
                    "UPDATE club_live_tables SET status = 'finished' WHERE TRIM(club_name) = ?",
                    (clean_club,)
                )
                try:
                    conn.execute("DELETE FROM system_config WHERE key LIKE ?", (f"remote_adjust_sync:{clean_club}:%",))
                except Exception:
                    pass
            else:
                conn.execute("UPDATE club_live_tables SET status = 'finished'")
                try:
                    conn.execute("DELETE FROM system_config WHERE key LIKE 'remote_adjust_sync:%'")
                except Exception:
                    pass
        conn.commit()
    finally:
        conn.close()


def _auto_save_completed_tournament_match(data, r_idx, m_idx):
    """
    완료된 토너먼트 1경기를 club_match_history에 토너먼트 기록으로 자동 저장합니다.
    - /api/update에서 경기가 완료(completed)된 직후 호출됩니다. 대진표에 기록된 양 선수·점수·
      승자·라운드 라벨을 그대로 저장하며, played_at은 저장 시점(KST)으로 기록됩니다.
    - BYE 경기·승자 미확정 경기는 저장하지 않습니다.
    - 멱등성은 save_detailed_match_record 내부의 토너먼트 중복 조회가 보장하므로,
      같은 경기를 반복 호출해도 행이 늘지 않습니다. 저장 실패 시 대진표 갱신 응답에는
      영향을 주지 않도록 예외를 삼키고 None을 반환합니다.
    - 반환값: 저장(또는 기존 중복 행)된 club_match_history id, 저장하지 않은 경우 None.
    """
    try:
        matches = data.get("matches") or []
        if r_idx < 0 or r_idx >= len(matches):
            return None
        round_matches = matches[r_idx]
        if not isinstance(round_matches, list) or m_idx < 0 or m_idx >= len(round_matches):
            return None
        m = round_matches[m_idx]
        if not isinstance(m, dict) or not m.get("completed"):
            return None

        p1_raw = _normalize_text(m.get("p1"))
        p2_raw = _normalize_text(m.get("p2"))
        if not p1_raw or not p2_raw or p1_raw == "BYE" or p2_raw == "BYE":
            return None
        winner_raw = _normalize_text(m.get("winner"))
        if not winner_raw:
            return None

        p1_name = _extract_base_player_name(p1_raw)
        p2_name = _extract_base_player_name(p2_raw)
        winner_name = _extract_base_player_name(winner_raw)
        if winner_name not in (p1_name, p2_name):
            return None

        from tournament_logic import parse_handicap_from_str
        from services.match_service import save_detailed_match_record

        round_label = _resolve_round_label(r_idx, len(matches), len(round_matches))
        club_name = _normalize_text(data.get("club_name")) or "ALL"
        return save_detailed_match_record({
            'club_name': club_name,
            'p1_name': p1_name,
            'p2_name': p2_name,
            'p1_handicap': parse_handicap_from_str(p1_raw),
            'p2_handicap': parse_handicap_from_str(p2_raw),
            'score1': int(m.get("score1") or 0),
            'score2': int(m.get("score2") or 0),
            'innings': max(1, int(m.get("innings") or 1)),
            'winner': winner_name,
            'match_type': 'tournament',
            'tournament_round': round_label,
        })
    except Exception:
        return None
