# services/handicap_service.py
# -*- coding: utf-8 -*-
# 선수 수지(핸디캡) 승급 조건 평가 알고리즘, 표준 수지 계산, 고유번호(player_id) 기반 승급 승인·원복(취소) 및 수지/이름 변경 이력 조회 서비스 모듈

import sqlite3
from datetime import datetime
from database import (
    get_db_connection,
    STANDARD_HANDICAPS,
    resolve_player_id,
    get_player_identity_bundle
)


def _ensure_history_schema(conn):
    """구버전 DB 및 핫리로드 환경에서도 수지·이름 변경 이력 테이블과 player_id 컬럼을 보장합니다."""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS player_handicap_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER DEFAULT NULL,
            player_name TEXT NOT NULL,
            club_name TEXT NOT NULL DEFAULT '',
            old_handicap INTEGER NOT NULL,
            new_handicap INTEGER NOT NULL,
            points_added INTEGER NOT NULL,
            reason TEXT DEFAULT '',
            promoted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    try:
        conn.execute("ALTER TABLE player_handicap_history ADD COLUMN player_id INTEGER DEFAULT NULL")
    except sqlite3.OperationalError:
        pass

    conn.execute("""
        CREATE TABLE IF NOT EXISTS player_name_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER NOT NULL,
            club_name TEXT NOT NULL DEFAULT '',
            old_name TEXT NOT NULL,
            new_name TEXT NOT NULL,
            reason TEXT DEFAULT '선수 이름 변경',
            changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)


def get_next_standard_handicap(current_handicap):
    """현재 수지보다 높은 바로 다음 표준 수지를 반환합니다."""
    for hc in STANDARD_HANDICAPS:
        if hc > current_handicap:
            return hc
    return current_handicap + 50


def get_player_handicap_history(player_name, club_name=None, player_id=None):
    """
    선수의 수지 승급 및 변경 이력 목록을 고유번호(player_id) 기준으로 최신순 조회합니다.
    - 개명 전·후의 모든 수지 이력이 한 사람으로 통합 조회되며, 각 행의 당시 이름(player_name)은 그대로 유지됩니다.
    """
    conn = get_db_connection()
    try:
        _ensure_history_schema(conn)
        bundle = get_player_identity_bundle(conn, player_name=player_name, club_name=club_name, player_id=player_id)
        pid = bundle['player_id']
        known_names = list(bundle['known_names'])

        if pid is not None:
            if known_names:
                placeholders = ','.join(['?'] * len(known_names))
                if club_name and club_name not in ('ALL', '소속없음'):
                    rows = conn.execute(
                        f"""SELECT * FROM player_handicap_history
                            WHERE player_id = ?
                               OR (player_id IS NULL AND club_name = ? AND player_name IN ({placeholders}))
                            ORDER BY id DESC""",
                        [pid, club_name, *known_names]
                    ).fetchall()
                else:
                    rows = conn.execute(
                        f"""SELECT * FROM player_handicap_history
                            WHERE player_id = ?
                               OR (player_id IS NULL AND player_name IN ({placeholders}))
                            ORDER BY id DESC""",
                        [pid, *known_names]
                    ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM player_handicap_history WHERE player_id = ? ORDER BY id DESC",
                    (pid,)
                ).fetchall()
        elif club_name and club_name != '소속없음':
            rows = conn.execute(
                "SELECT * FROM player_handicap_history WHERE player_name = ? AND club_name = ? ORDER BY id DESC",
                (player_name, club_name)
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM player_handicap_history WHERE player_name = ? ORDER BY id DESC",
                (player_name,)
            ).fetchall()

        return [dict(r) for r in rows]
    except Exception:
        return []
    finally:
        conn.close()


# 호환성을 위한 별칭 제공
get_handicap_history = get_player_handicap_history


def get_player_name_history(player_name=None, club_name=None, player_id=None):
    """선수의 이름 변경 이력(변경 전 이름, 변경 후 이름, 변경 일시)을 최신순으로 반환합니다."""
    conn = get_db_connection()
    try:
        _ensure_history_schema(conn)
        bundle = get_player_identity_bundle(conn, player_name=player_name, club_name=club_name, player_id=player_id)
        return bundle['name_history']
    except Exception:
        return []
    finally:
        conn.close()


def evaluate_upgrade(*args, **kwargs):
    """
    최근 전적 및 에버리지를 기반으로 수지 승급 추천 여부를 자동 평가합니다.
    인자 전달 형태(stats, trend_data, current_handicap)에 유연하게 대응합니다.
    """
    trend_data = kwargs.get('trend_data', None)
    current_handicap = kwargs.get('current_handicap', 100)

    for a in args:
        if isinstance(a, list):
            trend_data = a
        elif isinstance(a, (int, float)) and not isinstance(a, bool):
            current_handicap = int(a)

    matches = trend_data or []
    recent_count = len(matches)

    if recent_count < 5:
        return {
            'eligible': False,
            'status_label': '평가 데이터 부족',
            'recent_win_rate': 0.0,
            'recent_avg': '0.000',
            'reasons': [f'최소 5경기 이상의 공식 경기 기록이 필요합니다 (현재 {recent_count}경기).'],
            'recommended_step_text': '+30~50점'
        }

    wins = sum(1 for m in matches if m.get('is_win'))
    recent_win_rate = round((wins / recent_count) * 100, 1)

    total_score = sum(m.get('my_score', 0) for m in matches)
    total_inns = sum(m.get('innings', 1) for m in matches)
    recent_avg_val = (total_score / total_inns) if total_inns > 0 else 0.0
    recent_avg_str = f"{recent_avg_val:.3f}"

    target_score = max(1, current_handicap // 10)
    expected_avg = target_score / 18.0

    eligible = False
    reasons = []

    if recent_win_rate >= 70.0:
        eligible = True
        reasons.append(f'압도적인 승률 달성: 최근 {recent_count}경기 승률 {recent_win_rate}% (기준치 70% 이상)')
    elif recent_win_rate >= 60.0 and recent_avg_val >= expected_avg:
        eligible = True
        reasons.append(f'안정적인 고승률 및 고에버리지: 승률 {recent_win_rate}% / 최근 에버리지 {recent_avg_str}')

    if recent_avg_val >= (expected_avg * 1.25):
        eligible = True
        reasons.append(f'탁월한 타격 경기력: 최근 에버리지({recent_avg_str})가 현재 수지 기대치({expected_avg:.3f})를 25% 이상 상회')

    next_hc = get_next_standard_handicap(current_handicap)
    step_diff = next_hc - current_handicap
    recommended_text = f'+{step_diff}점 ({next_hc}점)'

    if eligible:
        status_label = f'수지 등업 적극 추천 (+{step_diff}점)'
    else:
        status_label = '현 수지 유지 적정'

    return {
        'eligible': eligible,
        'status_label': status_label,
        'recent_win_rate': recent_win_rate,
        'recent_avg': recent_avg_str,
        'reasons': reasons,
        'recommended_step_text': recommended_text
    }


def promote_player(player_name, club_name=None, points=None, target_handicap=None, reason="관리자 승급", player_id=None):
    """
    선수의 수지를 승급 처리하고, player_handicap_history 테이블에 고유번호(player_id)와 현재 이름을 함께 기록합니다.
    """
    conn = get_db_connection()
    try:
        _ensure_history_schema(conn)

        pid = resolve_player_id(conn, player_name, club_name=club_name, explicit_id=player_id, allow_history_lookup=True)
        player = conn.execute("SELECT * FROM players WHERE id = ?", (pid,)).fetchone() if pid else None

        if not player and club_name and club_name != '소속없음':
            player = conn.execute(
                "SELECT * FROM players WHERE name = ? AND club = ?",
                (player_name, club_name)
            ).fetchone()
        if not player and player_id is None:
            player = conn.execute(
                "SELECT * FROM players WHERE name = ?",
                (player_name,)
            ).fetchone()

        if not player:
            return {'status': 'error', 'message': f"'{player_name}' 선수를 데이터베이스에서 찾을 수 없습니다."}

        old_handicap = player['handicap']

        if target_handicap is not None and str(target_handicap).strip() != '':
            new_handicap = int(target_handicap)
            points_added = new_handicap - old_handicap
        elif points is not None and str(points).strip() != '':
            points_added = int(points)
            new_handicap = old_handicap + points_added
        else:
            points_added = 50
            new_handicap = old_handicap + points_added

        if points_added == 0:
            return {'status': 'error', 'message': '현재 수지와 변경할 수지가 동일합니다.'}

        now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        actual_club = player['club'] or club_name or '소속없음'

        conn.execute("UPDATE players SET handicap = ? WHERE id = ?", (new_handicap, player['id']))
        conn.execute(
            """INSERT INTO player_handicap_history
               (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (player['id'], player['name'], actual_club, old_handicap, new_handicap, points_added, reason, now_str)
        )
        conn.commit()

        pts_label = f"+{points_added}" if points_added > 0 else f"{points_added}"
        return {
            'status': 'ok',
            'player_id': player['id'],
            'message': f"'{player['name']}' 선수의 수지가 {old_handicap}점에서 {new_handicap}점으로 승급되었습니다 ({pts_label}점).",
            'old_handicap': old_handicap,
            'new_handicap': new_handicap,
            'points_added': points_added
        }
    except Exception as e:
        conn.rollback()
        return {'status': 'error', 'message': f'데이터베이스 처리 중 오류가 발생했습니다: {str(e)}'}
    finally:
        conn.close()


def revert_player_handicap(player_name, club_name=None, player_id=None):
    """
    고유번호(player_id)를 기준으로 선수의 가장 최근 승급 기록을 취소하고 이전 수지로 원복합니다.
    (이름을 변경한 직후라도 이전 이름으로 받았던 승급 기록을 정확히 찾아 원복합니다.)
    """
    conn = get_db_connection()
    try:
        _ensure_history_schema(conn)

        pid = resolve_player_id(conn, player_name, club_name=club_name, explicit_id=player_id, allow_history_lookup=True)
        player = conn.execute("SELECT * FROM players WHERE id = ?", (pid,)).fetchone() if pid else None

        if not player and club_name and club_name != '소속없음':
            player = conn.execute(
                "SELECT * FROM players WHERE name = ? AND club = ?",
                (player_name, club_name)
            ).fetchone()
        if not player and player_id is None:
            player = conn.execute(
                "SELECT * FROM players WHERE name = ?",
                (player_name,)
            ).fetchone()

        if not player:
            return {'status': 'error', 'message': f"'{player_name}' 선수를 찾을 수 없습니다."}

        actual_club = player['club'] or club_name or '소속없음'

        last_hist = conn.execute(
            """SELECT * FROM player_handicap_history
               WHERE player_id = ? AND points_added > 0 AND reason NOT LIKE '%취소%'
               ORDER BY id DESC LIMIT 1""",
            (player['id'],)
        ).fetchone()

        if not last_hist and actual_club and actual_club != '소속없음':
            last_hist = conn.execute(
                """SELECT * FROM player_handicap_history
                   WHERE player_id IS NULL AND player_name = ? AND club_name = ? AND points_added > 0 AND reason NOT LIKE '%취소%'
                   ORDER BY id DESC LIMIT 1""",
                (player['name'], actual_club)
            ).fetchone()

        if not last_hist:
            last_hist = conn.execute(
                """SELECT * FROM player_handicap_history
                   WHERE player_id IS NULL AND player_name = ? AND points_added > 0 AND reason NOT LIKE '%취소%'
                   ORDER BY id DESC LIMIT 1""",
                (player['name'],)
            ).fetchone()

        if not last_hist:
            return {'status': 'error', 'message': '취소(원복)할 수 있는 이전 승급 이력이 존재하지 않습니다.'}

        revert_to_handicap = last_hist['old_handicap']
        current_handicap = player['handicap']
        diff = revert_to_handicap - current_handicap
        now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

        conn.execute("UPDATE players SET handicap = ? WHERE id = ?", (revert_to_handicap, player['id']))
        conn.execute(
            """INSERT INTO player_handicap_history
               (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
               VALUES (?, ?, ?, ?, ?, ?, '승급 취소 (원복)', ?)""",
            (player['id'], player['name'], actual_club, current_handicap, revert_to_handicap, diff, now_str)
        )
        conn.commit()

        return {
            'status': 'ok',
            'player_id': player['id'],
            'message': f"'{player['name']}' 선수의 최근 승급이 취소되어 {current_handicap}점에서 이전 수지({revert_to_handicap}점)로 정상 원복되었습니다.",
            'old_handicap': current_handicap,
            'new_handicap': revert_to_handicap
        }
    except Exception as e:
        conn.rollback()
        return {'status': 'error', 'message': f'원복 처리 중 오류 발생: {str(e)}'}
    finally:
        conn.close()