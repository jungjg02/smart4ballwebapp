# routes/player/crud.py
# -*- coding: utf-8 -*-
# 선수 등록/조회/수정/삭제 API
# (원 routes/player_routes.py에서 이동, 로직 변경 없음)

from datetime import datetime
from flask import request, jsonify
from database import get_db_connection

from . import player_bp
from .common import _anchor_legacy_null_ids_before_rename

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


@player_bp.route('/api/players', methods=['GET'])
def get_players():
    """선수 목록 조회. 기본값은 활동 회원(is_active=1)만 반환한다.
    신규 경기·출석·선수 선택 화면에서 탈퇴자가 선택지에 나오지 않게 하기 위함.
    전적·정산·랭킹 조회는 이 목록을 쓰지 않으므로 영향이 없다.
    ?include_inactive=1 을 주면 탈퇴자까지 전부 반환한다(관리용)."""
    ctx = get_request_auth_context()
    club = (request.args.get('club') or '').strip()
    include_inactive = (request.args.get('include_inactive') or '').strip() == '1'

    if ctx['valid'] and ctx['role'] == 'club_admin' and club and club != 'ALL':
        if not is_authorized_for_club(club):
            return jsonify({'status': 'error', 'message': '타 동호회의 선수 목록에는 접근할 수 없습니다.'}), 403

    conn = get_db_connection()
    active_cond = "" if include_inactive else " AND COALESCE(is_active, 1) = 1"

    if club and club != 'ALL':
        players = conn.execute(
            f"SELECT * FROM players WHERE club = ?{active_cond} ORDER BY name ASC",
            (club,)
        ).fetchall()
    else:
        players = conn.execute(
            f"SELECT * FROM players WHERE 1 = 1{active_cond} ORDER BY name ASC"
        ).fetchall()

    nh_rows = conn.execute(
        "SELECT player_id, old_name, new_name, changed_at FROM player_name_history ORDER BY id DESC"
    ).fetchall()

    live_rows = conn.execute(
        """SELECT club_name, p1_id, p2_id, p3_id, p4_id,
                  p1_name, p2_name, p3_name, p4_name
           FROM club_live_tables WHERE status = 'playing'"""
    ).fetchall()
    conn.close()

    former_map = {}
    last_changed_map = {}
    for nr in nh_rows:
        pid = int(nr['player_id'])
        if pid not in last_changed_map and nr['changed_at']:
            last_changed_map[pid] = nr['changed_at']
        lst = former_map.setdefault(pid, [])
        for cand in (nr['old_name'], nr['new_name']):
            c_str = str(cand or '').strip()
            if c_str and c_str not in lst:
                lst.append(c_str)

    playing_ids = set()
    playing_pairs = set()
    for r in live_rows:
        l_club = (r['club_name'] or '').strip()
        for id_col in ('p1_id', 'p2_id', 'p3_id', 'p4_id'):
            if r[id_col] is not None:
                playing_ids.add(int(r[id_col]))
        for name_col in ('p1_name', 'p2_name', 'p3_name', 'p4_name'):
            val = (r[name_col] or '').strip()
            if val:
                playing_pairs.add((l_club, val))

    result = []
    for p in players:
        d = dict(p)
        pid = int(d['id'])
        p_club = (d.get('club') or '').strip()
        cur_name = str(d.get('name') or '').strip()

        f_names = [fn for fn in former_map.get(pid, []) if fn != cur_name]
        d['former_names'] = f_names
        d['last_name_changed_at'] = last_changed_map.get(pid, '')
        d['is_playing'] = 1 if (pid in playing_ids or (p_club, cur_name) in playing_pairs) else 0

        # 회비 정보(default_fee·fee_exempt)는 개인 재무 정보이므로 시스템
        # 관리자, 또는 본인 동호회 선수를 보는 동호회 운영자에게만 내려준다.
        # 비로그인·태블릿·타 동호회 운영자에게는 키만 유지하고 값을 비운다
        # (점수판·선수 선택 화면은 회비 값을 쓰지 않는다).
        fee_visible = bool(ctx['valid'] and (
            ctx['role'] == 'admin'
            or (ctx['role'] == 'club_admin' and ctx['club_name']
                and d.get('club') == ctx['club_name'])))
        if not fee_visible:
            d['default_fee'] = None
            d['fee_exempt'] = 0
        # SELECT * 사용 중이므로, 향후 민감 컬럼이 추가돼도 공개 응답에
        # 새지 않도록 알려진 민감 키는 항상 제거한다.
        for sensitive in ('password', 'session_token', 'phone', 'phone_number',
                          'mobile', 'email', 'address', 'birth_date',
                          'date_of_birth'):
            d.pop(sensitive, None)
        result.append(d)

    return jsonify(result)


@player_bp.route('/api/players', methods=['POST'])
@club_or_admin_required
def add_player():
    ctx = get_request_auth_context()
    data = request.get_json(silent=True) or {}
    name = data.get('name', '').strip()
    handicap = data.get('handicap', 100)
    club = (data.get('club') or '소속없음').strip() or '소속없음'

    if ctx['role'] == 'club_admin':
        # 자기 동호회 정회원과 게스트(소속없음) 등록은 허용, 타 동호회 정회원은 차단 (2026-12-21)
        if club not in (ctx['club_name'], '소속없음'):
            return jsonify({'status': 'error', 'message': f"본인 소속 동호회('{ctx['club_name']}') 회원 또는 게스트(소속없음)만 등록할 수 있습니다."}), 403

    if not name:
        return jsonify({'status': 'error', 'message': '선수 이름을 입력하세요.'}), 400

    try:
        handicap = int(handicap)
    except (ValueError, TypeError):
        return jsonify({'status': 'error', 'message': '수지 점수는 숫자여야 합니다.'}), 400

    if handicap <= 0:
        return jsonify({'status': 'error', 'message': '수지 점수는 1 이상의 양수여야 합니다.'}), 400

    raw_fee = data.get('default_fee', None)
    default_fee = None
    if raw_fee is not None and str(raw_fee).strip() != '':
        try:
            default_fee = max(0, int(raw_fee))
        except (ValueError, TypeError):
            default_fee = None
    fee_exempt = 1 if bool(data.get('fee_exempt')) else 0
    if default_fee == 0:
        # 0원 입력은 금액이 아니라 면제 체크로 이관
        fee_exempt = 1
        default_fee = None

    conn = get_db_connection()
    existing = conn.execute(
        "SELECT id, handicap, COALESCE(is_active, 1) AS is_active FROM players WHERE name = ? AND club = ?",
        (name, club)
    ).fetchone()
    if existing and int(existing['is_active'] or 0) == 1:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 동호회에 이미 동일한 이름의 선수가 등록되어 있습니다.'}), 400
    if existing:
        # 탈퇴했던 선수 복직: 행을 살리고 활동 상태로 되돌린다.
        old_handicap = int(existing['handicap'] or handicap)
        conn.execute(
            "UPDATE players SET is_active = 1, handicap = ?, default_fee = ?, fee_exempt = ? WHERE id = ?",
            (handicap, default_fee, fee_exempt, int(existing['id']))
        )
        now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        conn.execute(
            """INSERT INTO player_handicap_history
               (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
               VALUES (?, ?, ?, ?, ?, 0, '복직(재가입)', ?)""",
            (int(existing['id']), name, club, old_handicap, handicap, now_str)
        )
        conn.commit()
        conn.close()
        return jsonify({'status': 'ok', 'player_id': int(existing['id']), 'reactivated': True})

    cur = conn.execute(
        "INSERT INTO players (name, handicap, club, is_playing, default_fee, fee_exempt) VALUES (?, ?, ?, 0, ?, ?)",
        (name, handicap, club, default_fee, fee_exempt)
    )
    new_player_id = cur.lastrowid

    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    conn.execute(
        """INSERT INTO player_handicap_history
           (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
           VALUES (?, ?, ?, ?, ?, 0, '선수 신규 등록', ?)""",
        (new_player_id, name, club, handicap, handicap, now_str)
    )
    conn.commit()
    conn.close()
    return jsonify({'status': 'ok', 'player_id': new_player_id})


@player_bp.route('/api/players/<int:id>', methods=['PUT'])
@club_or_admin_required
def update_player(id):
    ctx = get_request_auth_context()
    data = request.get_json(silent=True) or {}
    name = data.get('name', '').strip()
    handicap = data.get('handicap')
    club = (data.get('club') or '').strip()

    if not name or handicap is None:
        return jsonify({'status': 'error', 'message': '선수 이름과 점수를 모두 입력하세요.'}), 400

    try:
        handicap = int(handicap)
    except (ValueError, TypeError):
        return jsonify({'status': 'error', 'message': '수지 점수는 숫자여야 합니다.'}), 400

    if handicap <= 0:
        return jsonify({'status': 'error', 'message': '수지 점수는 1 이상의 양수여야 합니다.'}), 400

    conn = get_db_connection()
    old_player = conn.execute("SELECT * FROM players WHERE id = ?", (id,)).fetchone()
    if not old_player:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 선수를 찾을 수 없습니다.'}), 404

    old_handicap = int(old_player['handicap'])
    old_name = str(old_player['name'] or '').strip()
    old_club = str(old_player['club'] or '소속없음').strip()
    target_club = club or old_club

    if ctx['role'] == 'club_admin':
        if not is_authorized_for_club(old_club) or not is_authorized_for_club(target_club):
            conn.close()
            return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원 정보만 수정할 수 있습니다.'}), 403

    dup = conn.execute(
        "SELECT id FROM players WHERE name = ? AND club = ? AND id != ?",
        (name, target_club, id)
    ).fetchone()
    if dup:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 동호회에 이미 동일한 이름의 선수가 등록되어 있습니다.'}), 400

    if 'default_fee' in data:
        raw_fee = data.get('default_fee')
        if raw_fee is None or str(raw_fee).strip() == '':
            new_default_fee = None
        else:
            try:
                new_default_fee = max(0, int(raw_fee))
            except (ValueError, TypeError):
                new_default_fee = old_player['default_fee']
    else:
        new_default_fee = old_player['default_fee'] if 'default_fee' in old_player.keys() else None

    if 'fee_exempt' in data and data.get('fee_exempt') is not None:
        new_fee_exempt = 1 if bool(data.get('fee_exempt')) else 0
    else:
        new_fee_exempt = int(old_player['fee_exempt'] or 0) if 'fee_exempt' in old_player.keys() else 0
    if new_default_fee == 0:
        new_fee_exempt = 1
        new_default_fee = None

    # 과거 기록의 이름은 그대로 보존하되, 고유번호가 비어 있던 레코드가 있으면 변경 전에 안전하게 고정
    if old_name != name or old_club != target_club:
        _anchor_legacy_null_ids_before_rename(conn, id, old_name, old_club)

    conn.execute(
        "UPDATE players SET name = ?, handicap = ?, club = ?, default_fee = ?, fee_exempt = ? WHERE id = ?",
        (name, handicap, target_club, new_default_fee, new_fee_exempt, id)
    )

    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    # 이름 변경 시: 과거 출석부·회비·전적의 당시 이름은 보존하고 player_name_history에 변경 이력과 시각만 기록
    if old_name != name:
        name_reason = '동호회 운영자 이름 수정' if ctx['role'] == 'club_admin' else '관리자 이름 수정'
        conn.execute(
            """INSERT INTO player_name_history
               (player_id, club_name, old_name, new_name, reason, changed_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (id, target_club, old_name, name, name_reason, now_str)
        )

    # 수지가 함께 변경된 경우 고유번호(player_id)와 변경 시점 이름으로 수지 변경 이력 기록
    if old_handicap != handicap:
        diff = handicap - old_handicap
        hc_reason = '동호회 운영자 직접 수정' if ctx['role'] == 'club_admin' else '관리자 직접 수정'
        conn.execute(
            """INSERT INTO player_handicap_history
               (player_id, player_name, club_name, old_handicap, new_handicap, points_added, reason, promoted_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (id, name, target_club, old_handicap, handicap, diff, hc_reason, now_str)
        )

    conn.commit()
    conn.close()
    return jsonify({'status': 'ok', 'player_id': id})


@player_bp.route('/api/players/<int:id>', methods=['DELETE'])
@club_or_admin_required
def delete_player(id):
    """선수 탈퇴 처리. 행을 지우지 않고 is_active=0으로 바꾼다.

    - DELETE로 지우면 랭킹 리더보드에서 사라지면서 total_matches_count에는
      과거 경기가 남아 합계가 어긋나고, 정산 member_summary와도 어긋난다.
    - is_playing은 '현재 경기중' 잠금 플래그이므로 탈퇴 표기로 쓰지 않는다.
      탈퇴 시 is_playing도 0으로 함께 해제해 진단 '경기중 상태 고착' WARN이
      뜨지 않게 한다.
    - 수지·이름 변경 이력(player_handicap_history / player_name_history)은
      전적 추적을 위해 보존한다 (기존 DELETE는 함께 지웠음).
    """
    ctx = get_request_auth_context()
    conn = get_db_connection()
    player = conn.execute("SELECT id, name, club, COALESCE(is_active, 1) AS is_active FROM players WHERE id = ?", (id,)).fetchone()
    if not player:
        conn.close()
        return jsonify({'status': 'error', 'message': '해당 선수를 찾을 수 없습니다.'}), 404

    if ctx['role'] == 'club_admin' and not is_authorized_for_club(player['club']):
        conn.close()
        return jsonify({'status': 'error', 'message': '본인 소속 동호회 회원만 탈퇴 처리할 수 있습니다.'}), 403

    if int(player['is_active'] or 0) == 0:
        conn.close()
        return jsonify({'status': 'error', 'message': '이미 탈퇴 처리된 선수입니다.'}), 400

    conn.execute(
        "UPDATE players SET is_active = 0, is_playing = 0 WHERE id = ?",
        (id,)
    )
    conn.commit()
    conn.close()
    return jsonify({'status': 'ok', 'withdrawn': True, 'player_id': id})
