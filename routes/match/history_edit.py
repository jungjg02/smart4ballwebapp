# routes/match/history_edit.py
# -*- coding: utf-8 -*-
# 전적 히스토리 수정·삭제 API
# (원 routes/match_routes.py 섹션 2 후반에서 이동, 로직 변경 없음)

import json
import sqlite3
from flask import request, jsonify
from database import get_db_connection

from . import match_bp
from .common import _normalize_club_name

try:
    from routes.auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )
except ImportError:
    from auth_routes import (
        club_or_admin_required,
        get_request_auth_context,
        is_authorized_for_club
    )


@match_bp.route('/api/clubs/history/<int:history_id>', methods=['PUT'])
@club_or_admin_required
def update_club_history_item(history_id):
    """
    완료된 단일 경기 기록 수정 API (다인전 순위 재정렬 및 2인전 승자 변경 시 고유번호 동기화 포함)
    """
    req = request.get_json(force=True)
    conn = get_db_connection()
    base_row = conn.execute('SELECT * FROM club_match_history WHERE id = ?', (history_id,)).fetchone()
    if not base_row:
        conn.close()
        return jsonify({"status": "error", "message": "수정할 경기 기록을 찾을 수 없습니다."}), 404

    if not is_authorized_for_club(base_row['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록만 수정할 수 있습니다."}), 403

    detail_row = conn.execute('SELECT * FROM match_detailed_history WHERE match_id = ?', (history_id,)).fetchone()

    try:
        innings = max(1, int(req.get('innings', base_row['innings'] or 1)))
    except (ValueError, TypeError):
        conn.close()
        return jsonify({"status": "error", "message": "총 이닝 수는 1 이상의 정수여야 합니다."}), 400

    match_type = (req.get('match_type') or base_row['match_type'] or 'official').strip()
    if match_type not in ('official', 'friendly', 'tournament'):
        match_type = 'official'

    req_participants = req.get('participants')

    if isinstance(req_participants, list) and len(req_participants) >= 3:
        child_rows = conn.execute('''
            SELECT * FROM match_detailed_history
            WHERE parent_match_id = ? AND match_id IS NULL
            ORDER BY id ASC
        ''', (history_id,)).fetchall()

        existing_entries = []
        if detail_row:
            try:
                top_inns = json.loads(detail_row['p1_innings_json'] or '[]')
            except Exception:
                top_inns = []
            existing_entries.append({
                "player_id": detail_row['p1_id'] if detail_row['p1_id'] is not None else base_row['p1_id'],
                "name": detail_row['p1_name'],
                "handicap": int(detail_row['p1_handicap'] or 100),
                "score": int(detail_row['score1'] or 0),
                "highrun": int(detail_row['p1_highrun'] or 0),
                "cushion_start": int(detail_row['p1_cushion_start_inning'] or 0),
                "inns": top_inns
            })
        else:
            existing_entries.append({
                "player_id": base_row['p1_id'],
                "name": base_row['p1_name'],
                "handicap": 100,
                "score": int(base_row['score1'] or 0),
                "highrun": 0,
                "cushion_start": 0,
                "inns": []
            })

        for cr in child_rows:
            try:
                c_inns = json.loads(cr['p1_innings_json'] or '[]')
            except Exception:
                c_inns = []
            existing_entries.append({
                "player_id": cr['p1_id'],
                "name": cr['p1_name'],
                "handicap": int(cr['p1_handicap'] or 100),
                "score": int(cr['score1'] or 0),
                "highrun": int(cr['p1_highrun'] or 0),
                "cushion_start": int(cr['p1_cushion_start_inning'] or 0),
                "inns": c_inns
            })

        score_by_name = {}
        for item in req_participants:
            if isinstance(item, dict) and item.get('name'):
                try:
                    score_by_name[str(item['name']).strip()] = int(item.get('score', 0))
                except (ValueError, TypeError):
                    pass

        for idx, ent in enumerate(existing_entries):
            if ent['name'] in score_by_name:
                ent['score'] = score_by_name[ent['name']]
            elif idx < len(req_participants) and isinstance(req_participants[idx], dict):
                try:
                    ent['score'] = int(req_participants[idx].get('score', ent['score']))
                except (ValueError, TypeError):
                    pass

        existing_entries.sort(
            key=lambda x: (x['score'] / max(1, x['handicap'] // 10), x['score']),
            reverse=True
        )

        top_ent = existing_entries[0]
        sec_ent = existing_entries[1]
        total_cnt = len(existing_entries)
        new_winner = top_ent['name']
        new_winner_id = top_ent['player_id']
        new_p2_label = f"{sec_ent['name']} 외 1명" if total_cnt == 3 else f"{sec_ent['name']} 외 {total_cnt - 2}명"

        conn.execute('''
            UPDATE club_match_history
            SET p1_id = ?, p2_id = NULL, winner_id = ?,
                p1_name = ?, p2_name = ?, score1 = ?, score2 = ?, innings = ?, winner = ?, match_type = ?
            WHERE id = ?
        ''', (
            top_ent['player_id'], new_winner_id,
            top_ent['name'], new_p2_label, top_ent['score'], sec_ent['score'],
            innings, new_winner, match_type, history_id
        ))

        if detail_row:
            top_inns_adj = (list(top_ent['inns']) + [0] * innings)[:innings]
            sec_inns_adj = (list(sec_ent['inns']) + [0] * innings)[:innings]

            conn.execute('''
                UPDATE match_detailed_history
                SET p1_id = ?, p2_id = NULL, winner_id = ?,
                    p1_name = ?, p2_name = ?, p1_handicap = ?, p2_handicap = ?,
                    score1 = ?, score2 = ?, innings = ?, winner = ?, match_type = ?,
                    p1_average = ?, p2_average = ?, p1_highrun = ?, p2_highrun = ?,
                    p1_cushion_start_inning = ?, p2_cushion_start_inning = ?,
                    p1_innings_json = ?, p2_innings_json = ?
                WHERE match_id = ?
            ''', (
                top_ent['player_id'], new_winner_id,
                top_ent['name'], new_p2_label, top_ent['handicap'], sec_ent['handicap'],
                top_ent['score'], sec_ent['score'], innings, new_winner, match_type,
                round(top_ent['score'] / innings, 3), round(sec_ent['score'] / innings, 3),
                top_ent['highrun'], sec_ent['highrun'],
                top_ent['cushion_start'], sec_ent['cushion_start'],
                json.dumps(top_inns_adj), json.dumps(sec_inns_adj),
                history_id
            ))

        child_opp_label = f"{total_cnt}인 개인전 (1위: {top_ent['name']})"
        for c_idx, cr in enumerate(child_rows):
            if (c_idx + 1) >= len(existing_entries):
                break
            ent = existing_entries[c_idx + 1]
            c_inns_adj = (list(ent['inns']) + [0] * innings)[:innings]

            conn.execute('''
                UPDATE match_detailed_history
                SET p1_id = ?, p2_id = NULL, winner_id = ?,
                    p1_name = ?, p2_name = ?, p1_handicap = ?, p2_handicap = ?,
                    score1 = ?, score2 = ?, innings = ?, winner = ?, match_type = ?,
                    p1_average = ?, p2_average = ?, p1_highrun = ?, p2_highrun = ?,
                    p1_cushion_start_inning = ?, p2_cushion_start_inning = ?,
                    p1_innings_json = ?
                WHERE id = ?
            ''', (
                ent['player_id'], new_winner_id,
                ent['name'], child_opp_label, ent['handicap'], top_ent['handicap'],
                ent['score'], top_ent['score'], innings, new_winner, match_type,
                round(ent['score'] / innings, 3), round(top_ent['score'] / innings, 3),
                ent['highrun'], top_ent['highrun'],
                ent['cushion_start'], top_ent['cushion_start'],
                json.dumps(c_inns_adj),
                cr['id']
            ))

        conn.commit()
        conn.close()
        return jsonify({"status": "ok", "message": f"{total_cnt}인 개인전 경기 기록 및 순위가 수정되었습니다."})

    try:
        score1 = int(req.get('score1', base_row['score1']))
        score2 = int(req.get('score2', base_row['score2']))
    except (ValueError, TypeError):
        conn.close()
        return jsonify({"status": "error", "message": "점수는 올바른 숫자여야 합니다."}), 400

    p1_name = base_row['p1_name']
    p2_name = base_row['p2_name']
    p1_id = detail_row['p1_id'] if detail_row and detail_row['p1_id'] is not None else base_row['p1_id']
    p2_id = detail_row['p2_id'] if detail_row and detail_row['p2_id'] is not None else base_row['p2_id']
    p1_hc = (detail_row['p1_handicap'] if detail_row and detail_row['p1_handicap'] else 100)
    p2_hc = (detail_row['p2_handicap'] if detail_row and detail_row['p2_handicap'] else 100)

    winner = (req.get('winner') or '').strip()
    if not winner or winner == 'AUTO':
        t1 = max(1, p1_hc // 10)
        t2 = max(1, p2_hc // 10)
        d1 = score1 >= t1
        d2 = score2 >= t2
        if d1 and not d2:
            winner = p1_name
        elif d2 and not d1:
            winner = p2_name
        else:
            r1 = score1 / t1
            r2 = score2 / t2
            if abs(r1 - r2) > 1e-6:
                winner = p1_name if r1 > r2 else p2_name
            else:
                winner = '무승부'

    if winner == p1_name:
        winner_id = p1_id
    elif winner == p2_name:
        winner_id = p2_id
    else:
        winner_id = None

    p1_avg = round(score1 / innings, 3)
    p2_avg = round(score2 / innings, 3)

    conn.execute('''
        UPDATE club_match_history
        SET score1 = ?, score2 = ?, innings = ?, winner = ?, winner_id = ?, match_type = ?
        WHERE id = ?
    ''', (score1, score2, innings, winner, winner_id, match_type, history_id))

    if detail_row:
        try:
            p1_inns = json.loads(detail_row['p1_innings_json'] or '[]')
        except Exception:
            p1_inns = []
        try:
            p2_inns = json.loads(detail_row['p2_innings_json'] or '[]')
        except Exception:
            p2_inns = []

        p1_inns = (list(p1_inns) + [0] * innings)[:innings]
        p2_inns = (list(p2_inns) + [0] * innings)[:innings]

        conn.execute('''
            UPDATE match_detailed_history
            SET score1 = ?, score2 = ?, innings = ?, winner = ?, winner_id = ?, match_type = ?,
                p1_average = ?, p2_average = ?,
                p1_innings_json = ?, p2_innings_json = ?
            WHERE match_id = ?
        ''', (
            score1, score2, innings, winner, winner_id, match_type,
            p1_avg, p2_avg,
            json.dumps(p1_inns), json.dumps(p2_inns),
            history_id
        ))

    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "message": "경기 기록이 수정되었습니다."})


@match_bp.route('/api/clubs/history/<int:history_id>', methods=['DELETE'])
@match_bp.route('/api/clubs/history/item/<int:history_id>', methods=['DELETE'])
@club_or_admin_required
def delete_club_history_item(history_id):
    """특정 경기 기록 삭제 API (다인전 하위 참가자 레코드 포함 일괄 삭제)"""
    conn = get_db_connection()
    cursor = conn.cursor()
    base_row = cursor.execute('SELECT club_name FROM club_match_history WHERE id = ?', (history_id,)).fetchone()
    if base_row and not is_authorized_for_club(base_row['club_name']):
        conn.close()
        return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록만 삭제할 수 있습니다."}), 403

    cursor.execute('DELETE FROM club_match_history WHERE id = ?', (history_id,))
    try:
        cursor.execute(
            'DELETE FROM match_detailed_history WHERE match_id = ? OR parent_match_id = ?',
            (history_id, history_id)
        )
    except sqlite3.OperationalError:
        cursor.execute('DELETE FROM match_detailed_history WHERE match_id = ?', (history_id,))
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "message": "경기 기록이 삭제되었습니다."})


@match_bp.route('/api/clubs/history/delete_selected', methods=['POST'])
@club_or_admin_required
def delete_selected_club_history():
    """선택된 다수의 경기 기록 일괄 삭제 API (다인전 하위 참가자 레코드 포함 일괄 삭제)"""
    ctx = get_request_auth_context()
    req = request.get_json(silent=True) or {}
    raw_ids = req.get('ids') or []
    club_name = _normalize_club_name(req.get('club_name'))

    if ctx['role'] == 'club_admin':
        if club_name and not is_authorized_for_club(club_name):
            return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록만 삭제할 수 있습니다."}), 403
        club_name = ctx['club_name']

    clean_ids = []
    for item in raw_ids:
        try:
            val = int(item)
            if val > 0 and val not in clean_ids:
                clean_ids.append(val)
        except (ValueError, TypeError):
            continue

    if not clean_ids:
        return jsonify({"status": "error", "message": "삭제할 경기 기록을 선택해주세요."}), 400

    placeholders = ','.join(['?'] * len(clean_ids))
    conn = get_db_connection()
    cursor = conn.cursor()

    if club_name:
        matched_rows = cursor.execute(
            f'SELECT id FROM club_match_history WHERE club_name = ? AND id IN ({placeholders})',
            [club_name, *clean_ids]
        ).fetchall()
        target_ids = [r['id'] for r in matched_rows]
    else:
        target_ids = clean_ids

    if not target_ids:
        conn.close()
        return jsonify({
            "status": "ok",
            "deleted_count": 0,
            "message": "삭제할 수 있는 경기 기록이 없습니다."
        })

    target_placeholders = ','.join(['?'] * len(target_ids))
    cursor.execute(
        f'DELETE FROM club_match_history WHERE id IN ({target_placeholders})',
        target_ids
    )
    deleted_count = cursor.rowcount

    try:
        cursor.execute(
            f'DELETE FROM match_detailed_history WHERE match_id IN ({target_placeholders}) OR parent_match_id IN ({target_placeholders})',
            [*target_ids, *target_ids]
        )
    except sqlite3.OperationalError:
        cursor.execute(
            f'DELETE FROM match_detailed_history WHERE match_id IN ({target_placeholders})',
            target_ids
        )

    conn.commit()
    conn.close()
    return jsonify({
        "status": "ok",
        "deleted_count": deleted_count,
        "message": f"선택한 {deleted_count}건의 경기 기록이 삭제되었습니다."
    })
