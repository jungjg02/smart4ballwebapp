# routes/player/common.py
# -*- coding: utf-8 -*-
# 선수 라우트 공용 헬퍼 (원 routes/player_routes.py에서 이동, 로직 변경 없음)


def _anchor_legacy_null_ids_before_rename(conn, player_id, old_name, old_club):
    """
    이름 변경 직전, 과거 기록의 이름 글자는 절대 변경하지 않은 채
    player_id가 비어 있던(NULL) 해당 동호회 회원의 기존 레코드에만 고유번호를 고정합니다.
    """
    clean_old = str(old_name or '').strip()
    clean_club = str(old_club or '').strip()
    if not clean_old:
        return

    conn.execute(
        "UPDATE player_handicap_history SET player_id = ? WHERE player_id IS NULL AND club_name = ? AND TRIM(player_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_attendance SET player_id = ? WHERE player_id IS NULL AND club_name = ? AND TRIM(player_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_match_history SET p1_id = ? WHERE p1_id IS NULL AND club_name = ? AND TRIM(p1_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_match_history SET p2_id = ? WHERE p2_id IS NULL AND club_name = ? AND TRIM(p2_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE club_match_history SET winner_id = ? WHERE winner_id IS NULL AND club_name = ? AND TRIM(winner) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET p1_id = ? WHERE p1_id IS NULL AND club_name = ? AND TRIM(p1_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET p2_id = ? WHERE p2_id IS NULL AND club_name = ? AND TRIM(p2_name) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET winner_id = ? WHERE winner_id IS NULL AND club_name = ? AND TRIM(winner) = ?",
        (player_id, clean_club, clean_old)
    )
    conn.execute(
        "UPDATE match_detailed_history SET first_attacker_id = ? WHERE first_attacker_id IS NULL AND club_name = ? AND TRIM(first_attacker) = ?",
        (player_id, clean_club, clean_old)
    )
    for idx in (1, 2, 3, 4):
        conn.execute(
            f"UPDATE club_live_tables SET p{idx}_id = ? WHERE p{idx}_id IS NULL AND club_name = ? AND TRIM(p{idx}_name) = ?",
            (player_id, clean_club, clean_old)
        )
