# database/identity.py
# -*- coding: utf-8 -*-
# 원본 database.py에서 분할. 선수 식별·수지 관련 함수.

import re
import sqlite3


# 4구 표준 수지 체계 (500~1000 구간 세분화 600, 800 포함)
STANDARD_HANDICAPS = [30, 50, 80, 100, 120, 150, 180, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1500, 2000]
_MULTI_SUMMARY_RE = re.compile(r'(외\s*\d+명|\d+인\s*개인전)')


def get_next_standard_handicap(current_hc):
    """현재 수지보다 높은 바로 다음 표준 수지를 반환합니다."""
    for hc in STANDARD_HANDICAPS:
        if hc > current_hc:
            return hc
    return current_hc + 100



def is_non_member_or_group_label(name_str):
    """게스트, 부전승, 무승부, 팀명, 다인전 요약 표기 등 정회원 단일 식별 제외 대상인지 판별합니다."""
    clean = str(name_str or '').strip()
    if not clean or clean in ('BYE', '무승부', '기록 없음', '-'):
        return True
    return '(게스트)' in clean or clean.startswith(('A팀(', 'B팀(')) or bool(_MULTI_SUMMARY_RE.search(clean))



def resolve_player_id(conn_or_cursor, player_name, club_name=None, explicit_id=None, allow_history_lookup=False):
    """
    선수 고유번호(players.id)를 안전하게 조회합니다.
    - explicit_id가 지정된 경우: 해당 고유번호가 현존하면 반환하고, 삭제된 번호라면 동명이인 오매칭 방지를 위해 즉시 None 반환
    - 미지정 시: (소속동호회 + 이름) ➔ 전체 유일 이름 ➔ (allow_history_lookup=True일 때) 구(舊) 이름 이력 순으로 추적
    """
    if explicit_id is not None and str(explicit_id).strip() != '':
        try:
            pid = int(explicit_id)
            if pid > 0:
                chk = conn_or_cursor.execute("SELECT 1 FROM players WHERE id = ?", (pid,)).fetchone()
                return pid if chk else None
            return None
        except (ValueError, TypeError):
            return None

    clean_name = str(player_name or '').strip()
    if is_non_member_or_group_label(clean_name):
        return None

    clean_club = str(club_name or '').strip()
    valid_club = clean_club if clean_club not in ('', 'ALL', '전체 통합 대회') else ''

    if valid_club:
        row = conn_or_cursor.execute(
            "SELECT id FROM players WHERE club = ? AND name = ? LIMIT 1",
            (valid_club, clean_name)
        ).fetchone()
        if row:
            return int(row['id'])

    rows_any = conn_or_cursor.execute("SELECT id FROM players WHERE name = ?", (clean_name,)).fetchall()
    if len(rows_any) == 1:
        return int(rows_any[0]['id'])

    if allow_history_lookup:
        try:
            if valid_club:
                h_row = conn_or_cursor.execute(
                    """SELECT nh.player_id FROM player_name_history nh
                       JOIN players p ON p.id = nh.player_id
                       WHERE (nh.club_name = ? OR p.club = ?) AND (nh.old_name = ? OR nh.new_name = ?)
                       ORDER BY nh.id DESC LIMIT 1""",
                    (valid_club, valid_club, clean_name, clean_name)
                ).fetchone()
                if h_row:
                    return int(h_row['player_id'])
            h_any = conn_or_cursor.execute(
                """SELECT DISTINCT nh.player_id FROM player_name_history nh
                   JOIN players p ON p.id = nh.player_id
                   WHERE nh.old_name = ? OR nh.new_name = ?""",
                (clean_name, clean_name)
            ).fetchall()
            if len(h_any) == 1:
                return int(h_any[0]['player_id'])
        except sqlite3.OperationalError:
            pass

    return None



def get_player_identity_bundle(conn_or_cursor, player_name=None, club_name=None, player_id=None):
    """선수의 현재 정보(고유번호·이름·수지·동호회)와 과거 이름 목록·변경 이력을 통합 조회합니다."""
    clean_name = str(player_name or '').strip()
    clean_club = str(club_name or '').strip()
    valid_club = clean_club if clean_club not in ('', 'ALL', '전체 통합 대회') else ''

    pid = resolve_player_id(conn_or_cursor, clean_name, valid_club, explicit_id=player_id, allow_history_lookup=True)
    p_row = conn_or_cursor.execute("SELECT * FROM players WHERE id = ?", (pid,)).fetchone() if pid else None

    cur_name = str(p_row['name']).strip() if p_row else clean_name
    cur_hc = int(p_row['handicap'] or 100) if p_row else 100
    cur_club = str(p_row['club'] or valid_club or '소속없음').strip() if p_row else (valid_club or '소속없음')
    cur_fee = (p_row['default_fee'] if 'default_fee' in p_row.keys() else None) if p_row else None

    name_history, former_names = [], []
    known_names = {n for n in (cur_name, clean_name) if n}

    if pid:
        try:
            nh_rows = conn_or_cursor.execute(
                "SELECT id, player_id, club_name, old_name, new_name, reason, changed_at FROM player_name_history WHERE player_id = ? ORDER BY id DESC",
                (pid,)
            ).fetchall()
            for r in nh_rows:
                d = dict(r)
                name_history.append(d)
                for cand in (d.get('old_name'), d.get('new_name')):
                    c_str = str(cand or '').strip()
                    if c_str:
                        known_names.add(c_str)
                        if c_str != cur_name and c_str not in former_names:
                            former_names.append(c_str)
        except sqlite3.OperationalError:
            pass

    return {
        "player_id": pid,
        "name": cur_name,
        "handicap": cur_hc,
        "club": cur_club,
        "default_fee": cur_fee,
        "former_names": former_names,
        "known_names": known_names,
        "name_history": name_history
    }

