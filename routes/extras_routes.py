# routes/extras_routes.py
# -*- coding: utf-8 -*-
"""부가 기능 라우트 (2026-12-20 추가)

- 한 줄 방송 오버레이(/overlay/<club>) : OBS 브라우저 소스용 투명 배경
- 명예의 전당(/hall/<club>) : 일/월/년/전체 에버·하이런·다승·승률 순위
- 상대 전적(/versus/<club>) : 맞대결 전적 + 평소 에버 대비 변화량
- 경기 기록 공유(/record/<id>) : 기록 열람 페이지 + QR
- 연습 카운터(/practice)
- 부가기능 허브(/extras) : 위 기능 입구 + 점수판 배경색/상단 문구 설정

기존 테이블만 읽는다. 경기 데이터는 변경하지 않는다.
"""

import base64
import binascii
import glob
import hashlib
import hmac
import json
import os
import re
from datetime import datetime

from flask import Blueprint, current_app, jsonify, render_template, request, send_file

from database import get_db_connection

try:
    from routes.auth_routes import get_request_auth_context, is_authorized_for_club, table_or_club_or_admin_required, _normalize_club_str
except ImportError:  # pragma: no cover
    from auth_routes import get_request_auth_context, is_authorized_for_club, table_or_club_or_admin_required, _normalize_club_str

extras_bp = Blueprint('extras_bp', __name__)


def _club_scope_error(club_name):
    """동호회 전용 운영자가 타 동호회를 조회하면 차단 (기존 tv_board와 같은 규칙)."""
    ctx = get_request_auth_context()
    if ctx.get('valid') and ctx.get('role') == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회 정보에는 접근할 수 없습니다."}), 403
    return None


def _parse_innings(raw):
    try:
        arr = json.loads(raw or '[]')
        return [int(x or 0) for x in arr] if isinstance(arr, list) else []
    except (ValueError, TypeError):
        return []


def _player_rows(conn, club_name, period='all', target=''):
    """선수별 경기 행 목록을 만든다.

    match_detailed_history 기준. 2인전은 p1/p2 양쪽, 다인전 자식 행
    (match_id IS NULL, parent_match_id 있음)은 p1만 본인 기록이다.
    다인전 대표 행의 p2 '○○ 외 N명'은 실제 선수가 아니므로 제외한다
    (각 참가자는 자식 행에 본인 기록이 따로 있다).
    반환: {name: [ {score, innings, highrun, blank_rate, perfect, win, played_at, opp} ]}
    """
    query = """
        SELECT match_id, parent_match_id, p1_name, p2_name, score1, score2,
               innings, winner, p1_highrun, p2_highrun,
               p1_blank_rate, p2_blank_rate, p1_innings_json, p2_innings_json,
               played_at
        FROM match_detailed_history
        WHERE club_name = ?
    """
    params = [club_name]
    if period == 'day' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:10]}%")
    elif period == 'month' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:7]}%")
    elif period == 'year' and target:
        query += " AND played_at LIKE ?"
        params.append(f"{target[:4]}%")
    query += " ORDER BY played_at ASC, id ASC"

    # 임시 선수(통계 제외) 이름 집합
    try:
        temp_names = {r[0] for r in conn.execute(
            "SELECT name FROM players WHERE club = ? AND COALESCE(is_temporary,0) = 1",
            (club_name,)).fetchall()}
    except Exception:
        temp_names = set()
    by_player = {}
    for r in conn.execute(query, params).fetchall():
        winner = (r['winner'] or '').strip()
        is_child = r['match_id'] is None and r['parent_match_id'] is not None
        sides = [(r['p1_name'], r['score1'], r['p1_highrun'], r['p1_blank_rate'],
                  r['p1_innings_json'], r['p2_name'])]
        # 대표 행 p2('○○ 외 N명')를 가짜 선수로 집계하지 않는다. 실제 2인전 p2는 유지.
        is_representative_p2 = bool(re.search(r'\s외\s+\d+명$', (r['p2_name'] or '').strip()))
        if not is_child and not is_representative_p2:
            sides.append((r['p2_name'], r['score2'], r['p2_highrun'], r['p2_blank_rate'],
                          r['p2_innings_json'], r['p1_name']))
        for name, score, hr, blank, inns_json, opp in sides:
            nm = (name or '').strip()
            if not nm or nm in temp_names:
                continue
            inns_arr = _parse_innings(inns_json)
            # 퍼펙트큐: 기록된 이닝이 있고 공타(0점 이닝)가 하나도 없는 경기
            perfect = bool(inns_arr) and all(x > 0 for x in inns_arr)
            by_player.setdefault(nm, []).append({
                "score": int(score or 0),
                "innings": max(1, int(r['innings'] or 1)),
                "highrun": int(hr or 0),
                "blank_rate": float(blank or 0),
                "perfect": perfect,
                "win": bool(winner) and winner == nm,
                "draw": not winner or winner == '무승부',
                "played_at": str(r['played_at'] or ''),
                "opp": (opp or '').strip(),
            })
    return by_player


def _summarize(rows):
    matches = len(rows)
    total_score = sum(x['score'] for x in rows)
    total_innings = sum(x['innings'] for x in rows)
    wins = sum(1 for x in rows if x['win'])
    return {
        "matches": matches,
        "wins": wins,
        "losses": sum(1 for x in rows if not x['win'] and not x['draw']),
        "draws": sum(1 for x in rows if x['draw']),
        "avg": round(total_score / total_innings, 3) if total_innings else 0,
        "max_highrun": max([x['highrun'] for x in rows], default=0),
        "win_rate": round(wins / matches * 100, 1) if matches else 0,
        "blank_rate": round(sum(x['blank_rate'] for x in rows) / matches, 1) if matches else 0,
        "perfect_rate": round(sum(1 for x in rows if x['perfect']) / matches * 100, 1) if matches else 0,
    }


def _recent_form(rows, n=5):
    recent = rows[-n:]
    form = ''.join('승' if x['win'] else ('무' if x['draw'] else '패') for x in recent)
    streak = 0
    for x in reversed(rows):
        if x['win']:
            streak += 1
        else:
            break
    if streak >= 3:
        cheer = f"{streak}연승 중입니다. 기세가 좋습니다."
    elif recent and all(x['win'] for x in recent) and len(recent) >= 2:
        cheer = f"최근 {len(recent)}경기 전승입니다."
    elif recent and sum(1 for x in recent if x['win']) >= 3:
        cheer = "최근 흐름이 좋습니다."
    elif recent and not any(x['win'] for x in recent):
        cheer = "다음 경기에서 반등을 노려보세요."
    else:
        cheer = "꾸준히 경기 중입니다."
    return {"form": form, "win_streak": streak, "cheer": cheer}


# =========================================================================
# 페이지
# =========================================================================

@extras_bp.route('/extras')
def extras_hub():
    return render_template('extras_hub.html')


@extras_bp.route('/overlay/<club_name>')
def overlay_page(club_name):
    return render_template('extras_overlay.html', club_name=club_name)


@extras_bp.route('/hall/<club_name>')
def hall_page(club_name):
    return render_template('extras_hall.html', club_name=club_name)


@extras_bp.route('/versus/<club_name>')
def versus_page(club_name):
    return render_template('extras_versus.html', club_name=club_name)


@extras_bp.route('/record/<int:history_id>')
def record_page(history_id):
    return render_template('extras_record.html', history_id=history_id)


@extras_bp.route('/practice')
def practice_page():
    return render_template('extras_practice.html')


# =========================================================================
# API
# =========================================================================

@extras_bp.route('/api/extras/live/<club_name>', methods=['GET'])
def extras_live(club_name):
    """방송 오버레이용 실시간 경기 상태 (club_live_tables 재사용)."""
    err = _club_scope_error(club_name)
    if err:
        return err
    conn = get_db_connection()
    try:
        try:
            from routes.lets2_routes import _ensure, club_mark, empty_player_mark, live_meta_for, player_profile_map
            _ensure(conn)
            conn.commit()
            profiles = player_profile_map(conn, club_name)
            mark = club_mark(conn, club_name)
        except Exception:
            profiles, mark, live_meta_for = {}, {"mark_text": club_name[:2], "mark_image": ""}, None
            empty_player_mark = lambda host=None: {"mark_text": "", "mark_image": "",
                "show_flag": (host or {}).get("show_flag", True) is not False,
                "show_mark": (host or {}).get("show_mark", True) is not False,
                "show_muni_flag": (host or {}).get("show_muni_flag", True) is not False}
        rows = conn.execute(
            "SELECT * FROM club_live_tables WHERE club_name = ? AND status = 'playing' "
            "ORDER BY table_no ASC",
            (club_name,),
        ).fetchall()
        banner_text = ""
        try:
            _banner_ensure(conn)
            brow = conn.execute(
                "SELECT banner_text FROM clubs WHERE name = ?", (club_name,)
            ).fetchone()
            if brow:
                banner_text = (brow["banner_text"] or "").strip()
            conn.commit()
        except Exception:
            banner_text = ""
        tables = []
        for r in rows:
            players = []
            row_keys = set(r.keys())
            for i in range(1, 7):
                if f'p{i}_name' not in row_keys:
                    continue  # 구 DB: p5/p6 컬럼 없음
                name = (r[f'p{i}_name'] or '').strip()
                if not name:
                    continue
                prof = profiles.get(name, {})
                players.append({
                    "name": name,
                    "country": prof.get('country', 'KR'),
                    "flag": prof.get('flag', '🇰🇷'), "flag_url": prof.get('flag_url', 'https://flagcdn.com/w80/kr.png'),
                    "nickname": prof.get('nickname', ''),
                    "is_representative": prof.get('is_representative', False),
                    "club": prof.get('club', ''),
                    "mark": prof.get('mark') or empty_player_mark(mark),
                    "municipality": prof.get('municipality_name', ''),
                    "muni_flag_url": prof.get('muni_flag_url', ''),
                    "score": int(r[f'p{i}_score'] or 0) if f'p{i}_score' in row_keys else 0,
                    "target": int(r[f'p{i}_target'] or 0) if f'p{i}_target' in row_keys else 0,
                    "avg": f"{float(r[f'p{i}_avg'] or 0):.3f}" if f'p{i}_avg' in row_keys else "0.000",
                    "hr": int(r[f'p{i}_hr'] or 0) if f'p{i}_hr' in row_keys else 0,
                    "attacking": int(r['turn'] or 1) == i,
                })
            meta = live_meta_for(conn, club_name, r['table_no'], r) if live_meta_for else {}
            tables.append({
                "table_no": r['table_no'],
                "inning": int(r['inning'] or 1),
                "turn": int(r['turn'] or 1),
                "game_rule": r['game_rule'] or '',
                "players": players,
                "club_mark": mark,
                "banner_text": banner_text,
                **meta,
            })
    finally:
        conn.close()
    return jsonify({"status": "ok", "club_name": club_name, "tables": tables})


@extras_bp.route('/api/extras/hall/<club_name>', methods=['GET'])
def extras_hall(club_name):
    """명예의 전당: 기간별 에버·하이런·다승·승률 순위."""
    err = _club_scope_error(club_name)
    if err:
        return err
    period = (request.args.get('period') or 'month').strip().lower()
    if period not in ('day', 'month', 'year', 'all'):
        period = 'month'
    now = datetime.now()
    default_target = {
        'day': now.strftime('%Y-%m-%d'),
        'month': now.strftime('%Y-%m'),
        'year': now.strftime('%Y'),
        'all': '',
    }[period]
    target = (request.args.get('target') or default_target).strip()

    conn = get_db_connection()
    try:
        by_player = _player_rows(conn, club_name, period, target)
    finally:
        conn.close()

    players = []
    for name, rows in by_player.items():
        s = _summarize(rows)
        s['name'] = name
        s.update(_recent_form(rows))
        players.append(s)

    def board(key, min_matches=1):
        cand = [p for p in players if p['matches'] >= min_matches]
        return sorted(cand, key=lambda p: (-p[key], -p['matches'], p['name']))[:10]

    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "period": period,
        "target": target,
        "boards": {
            "avg": board('avg'),
            "highrun": board('max_highrun'),
            "wins": board('wins'),
            "win_rate": board('win_rate', min_matches=3),
        },
        "players": sorted(players, key=lambda p: (-p['matches'], p['name'])),
    })


@extras_bp.route('/api/extras/players/<club_name>', methods=['GET'])
def extras_players(club_name):
    err = _club_scope_error(club_name)
    if err:
        return err
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT id, name, handicap FROM players WHERE club = ? "
            "AND COALESCE(is_active, 1) = 1 ORDER BY name ASC",
            (club_name,),
        ).fetchall()
        by_player = _player_rows(conn, club_name)
    finally:
        conn.close()
    names = {r['name'] for r in rows} | set(by_player.keys())
    return jsonify({
        "status": "ok",
        "players": [{"name": n} for n in sorted(names)],
    })


@extras_bp.route('/api/extras/versus/<club_name>', methods=['GET'])
def extras_versus(club_name):
    """상대 전적 상세: 맞대결 + 평소 에버 대비 변화량 + 최근 기세."""
    err = _club_scope_error(club_name)
    if err:
        return err
    p1 = (request.args.get('p1') or '').strip()
    p2 = (request.args.get('p2') or '').strip()
    if not p1 or not p2 or p1 == p2:
        return jsonify({"status": "error", "message": "서로 다른 두 선수를 선택하세요."}), 400

    conn = get_db_connection()
    try:
        by_player = _player_rows(conn, club_name)
    finally:
        conn.close()

    def side(name, opp):
        rows = by_player.get(name, [])
        versus = [x for x in rows if x['opp'] == opp]
        overall = _summarize(rows)
        vs = _summarize(versus)
        return {
            "name": name,
            "overall": overall,
            "versus": vs,
            "avg_delta": round(vs['avg'] - overall['avg'], 3) if versus else None,
            **_recent_form(rows),
            "recent_versus": [
                {"played_at": x['played_at'][:16], "score": x['score'],
                 "innings": x['innings'], "win": x['win'], "draw": x['draw']}
                for x in versus[-10:]
            ],
        }

    a, b = side(p1, p2), side(p2, p1)
    return jsonify({
        "status": "ok",
        "club_name": club_name,
        "p1": a,
        "p2": b,
        "meetings": a['versus']['matches'],
    })


# =========================================================================
# 스코어카드 이미지 서버 자동저장 (2026-12-21)
# 저장 위치: uploads/scorecards/<동호회>/<YYYY>/<MM>/<YYYYMMDD_HHMMSS>_<경기번호>.png
# 같은 경기번호 파일이 이미 있으면 덮어쓰지 않고 그대로 둔다(중복 방지).
# =========================================================================

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _scorecard_dir(club_name):
    safe = re.sub(r'[\\/:*?"<>|]', '_', str(club_name or '').strip()) or 'unknown'
    return os.path.join(_APP_ROOT, 'uploads', 'scorecards', safe)


def _find_scorecard_image(club_name, history_id):
    base = _scorecard_dir(club_name)
    hits = sorted(glob.glob(os.path.join(base, '*', '*', '*_%d.png' % int(history_id))))
    return hits[0] if hits else None


def _scorecard_image_token(history_id):
    """경기번호에 묶인 추측 불가능한 서명 토큰(HMAC-SHA256, 128비트).

    순차 경기번호만으로 스코어카드 이미지를 열람·열거할 수 없게 한다.
    비밀키는 앱이 영속 보장하는 Flask secret_key를 쓴다. 비밀키가 없으면
    빈 토큰을 돌려주고 조회는 닫힌 상태(fail-closed)로 둔다.
    주의: 기록 페이지(/record/<번호>) 자체가 순차 공유 링크라, 그 페이지를
    여는 사람은 서명 URL을 함께 받는다. 토큰은 이미지 직접 열거를 막는
    장치이며 기록 공유 자체를 비공개로 만들지는 않는다.
    """
    try:
        secret = current_app.secret_key
    except Exception:
        secret = None
    if not secret:
        return ''
    if isinstance(secret, str):
        secret = secret.encode('utf-8')
    msg = ('scorecard-image-v1:%d' % int(history_id)).encode('utf-8')
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()[:32]


def _scorecard_image_url(club_name, history_id):
    if _find_scorecard_image(club_name, history_id):
        token = _scorecard_image_token(history_id)
        if token:
            return '/api/extras/record/%d/scorecard-image/%s' % (int(history_id), token)
    return ''


@extras_bp.route('/api/extras/record/<int:history_id>/scorecard-image', methods=['POST'])
@table_or_club_or_admin_required
def upload_scorecard_image(history_id):
    """경기 종료 시 스코어카드 캔버스 PNG를 서버에 자동 저장한다."""
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT club_name, played_at FROM club_match_history WHERE id = ?",
            (history_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return jsonify({"status": "error", "message": "경기 기록을 찾을 수 없습니다."}), 404
    club_name = row['club_name']
    req = request.get_json(silent=True) or {}
    # 업로드 범위: 관리자 전체, 동호회 운영자·태블릿은 본인 소속 동호회 기록만.
    # (타 동호회 태블릿이 먼저 이미지를 심어 두는 것을 막는다.)
    can_upload, _role = _banner_can_edit(club_name, req)
    if not can_upload:
        return jsonify({"status": "error", "message": "본인 소속 동호회의 경기 기록에만 이미지를 저장할 수 있습니다."}), 403
    raw = str(req.get('image') or '')
    if raw.startswith('data:image/png;base64,'):
        raw = raw[len('data:image/png;base64,'):]
    if not raw or len(raw) > 8 * 1024 * 1024:
        return jsonify({"status": "error", "message": "이미지 데이터가 올바르지 않습니다."}), 400
    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        return jsonify({"status": "error", "message": "이미지 데이터가 올바르지 않습니다."}), 400
    if len(data) < 1024 or len(data) > 5 * 1024 * 1024 or not data.startswith(b'\x89PNG\r\n\x1a\n'):
        return jsonify({"status": "error", "message": "PNG 이미지만 저장할 수 있습니다."}), 400
    existing = _find_scorecard_image(club_name, history_id)
    if existing:
        return jsonify({"status": "ok", "saved": False, "exists": True,
                        "image_url": _scorecard_image_url(club_name, history_id)})
    played = str(row['played_at'] or '')
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})', played)
    if m:
        yyyy, mm, stamp = m.group(1), m.group(2), ''.join(m.groups()[:3]) + '_' + ''.join(m.groups()[3:])
    else:
        now = datetime.now()
        yyyy, mm, stamp = now.strftime('%Y'), now.strftime('%m'), now.strftime('%Y%m%d_%H%M%S')
    folder = os.path.join(_scorecard_dir(club_name), yyyy, mm)
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, '%s_%d.png' % (stamp, history_id))
    tmp = path + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(data)
    os.replace(tmp, path)
    return jsonify({"status": "ok", "saved": True, "exists": False,
                    "image_url": _scorecard_image_url(club_name, history_id)})


@extras_bp.route('/api/extras/record/<int:history_id>/scorecard-image/<token>', methods=['GET'])
def get_scorecard_image(history_id, token):
    """저장된 스코어카드 이미지를 보여주거나(?download=1) 내려받게 한다.

    순차 경기번호만으로는 열 수 없고, 기록 응답이 발급하는 서명 토큰이
    경로에 있어야 한다. 관리자·해당 동호회 운영자·소속 태블릿의 인증
    요청은 토큰이 달라도 허용한다(비밀키 교체 시 운영 화면 보호).
    """
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT club_name FROM club_match_history WHERE id = ?", (history_id,)
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return jsonify({"status": "error", "message": "경기 기록을 찾을 수 없습니다."}), 404
    expected = _scorecard_image_token(history_id)
    token_ok = bool(expected) and hmac.compare_digest(str(token or ''), expected)
    if not token_ok:
        can_view, _role = _banner_can_edit(row['club_name'])
        if not can_view:
            return jsonify({"status": "error", "message": "이미지 링크가 올바르지 않습니다."}), 403
    path = _find_scorecard_image(row['club_name'], history_id)
    if not path or not os.path.isfile(path):
        return jsonify({"status": "error", "message": "저장된 스코어카드 이미지가 없습니다."}), 404
    download = str(request.args.get('download') or '') in ('1', 'true')
    return send_file(path, mimetype='image/png', as_attachment=download,
                     download_name=os.path.basename(path))


@extras_bp.route('/api/extras/record/<int:history_id>', methods=['GET'])
def extras_record(history_id):
    """경기 기록 열람 (QR 공유 링크 대상)."""
    conn = get_db_connection()
    try:
        try:
            from routes.lets2_routes import _ensure
            _ensure(conn)
            conn.commit()
        except Exception:
            pass
        row = conn.execute(
            """
            SELECT c.id, c.club_name, c.p1_name, c.p2_name, c.score1, c.score2,
                   c.innings, c.winner, c.played_at,
                   COALESCE(m.p1_highrun, 0) AS p1_highrun,
                   COALESCE(m.p2_highrun, 0) AS p2_highrun,
                   COALESCE(m.p1_innings_json, '[]') AS p1_innings_json,
                   COALESCE(m.p2_innings_json, '[]') AS p2_innings_json,
                   COALESCE(m.match_type, c.match_type, 'official') AS match_type,
                   COALESCE(c.match_title, '') AS match_title,
                   COALESCE(c.match_host, '') AS match_host,
                   COALESCE(c.match_place, '') AS match_place,
                   COALESCE(m.p1_handicap, 100) AS p1_handicap,
                   COALESCE(m.p2_handicap, 100) AS p2_handicap
            FROM club_match_history c
            LEFT JOIN match_detailed_history m ON c.id = m.match_id
            WHERE c.id = ?
            """,
            (history_id,),
        ).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "경기 기록을 찾을 수 없습니다."}), 404
        children = conn.execute(
            "SELECT p1_name, score1, innings, p1_highrun, p1_innings_json "
            "FROM match_detailed_history WHERE parent_match_id = ? AND match_id IS NULL "
            "ORDER BY score1 DESC",
            (history_id,),
        ).fetchall()
    finally:
        conn.close()

    d = dict(row)
    d['scorecard_image_url'] = _scorecard_image_url(d.get('club_name'), history_id)
    d['p1_innings'] = _parse_innings(d.pop('p1_innings_json'))
    d['p2_innings'] = _parse_innings(d.pop('p2_innings_json'))
    d['extra_players'] = [
        {"name": c['p1_name'], "score": int(c['score1'] or 0),
         "innings": int(c['innings'] or 0), "highrun": int(c['p1_highrun'] or 0),
         "innings_breakdown": _parse_innings(c['p1_innings_json'])}
        for c in children
    ]
    return jsonify({"status": "ok", "record": d})


# =========================================================================
# 상단 문구 서버 저장 (2026-12-21)
# 관리자 설정으로 동호회별 문구 목록·선택 문구를 DB에 저장한다.
# 수정 권한: 시스템 관리자, 해당 동호회 운영자, 사용자 테이블(table_users)
# 로그인 사용자(소속 동호회). 비로그인/게스트는 조회만 가능하다.
# =========================================================================

def _banner_ensure(conn):
    cols = {r[1] for r in conn.execute("PRAGMA table_info(clubs)").fetchall()}
    if 'banner_list' not in cols:
        conn.execute("ALTER TABLE clubs ADD COLUMN banner_list TEXT DEFAULT '[]'")
    if 'banner_text' not in cols:
        conn.execute("ALTER TABLE clubs ADD COLUMN banner_text TEXT DEFAULT ''")


def _banner_state(conn, club_name):
    _banner_ensure(conn)
    row = conn.execute(
        "SELECT banner_list, banner_text FROM clubs WHERE name = ?", (club_name,)
    ).fetchone()
    if not row:
        return None
    try:
        items = json.loads(row['banner_list'] or '[]')
    except (ValueError, TypeError):
        items = []
    items = [str(x).strip() for x in items if isinstance(x, str) and str(x).strip()]
    return {"list": items, "current": (row['banner_text'] or '').strip()}


def _banner_can_edit(club_name, payload=None):
    """(가능여부, 역할) 반환. 관리자 기본, 사용자 테이블도 수정 가능."""
    ctx = get_request_auth_context()
    if ctx.get('valid'):
        role = ctx.get('role') or ''
        if role == 'admin':
            return True, 'admin'
        if role == 'club_admin' and is_authorized_for_club(club_name):
            return True, 'club_admin'
    try:
        from routes.auth_routes import get_table_user_auth_context
    except ImportError:  # pragma: no cover
        from auth_routes import get_table_user_auth_context  # type: ignore
    tctx = get_table_user_auth_context(payload or {})
    if tctx.get('valid'):
        tclub = _normalize_club_str(tctx.get('club_name'))
        # 소속 동호회가 비어 있는 태블릿 계정은 범위를 특정할 수 없으므로
        # 어떤 동호회의 문구도 수정할 수 없다. 본인 소속 동호회만 허용한다.
        if tclub and tclub == _normalize_club_str(club_name):
            return True, 'user'
    return False, ''


@extras_bp.route('/api/extras/banner/<club_name>', methods=['GET'])
def extras_banner_get(club_name):
    conn = get_db_connection()
    try:
        state = _banner_state(conn, club_name)
        conn.commit()
    finally:
        conn.close()
    if state is None:
        return jsonify({"status": "error", "message": "동호회를 찾을 수 없습니다."}), 404
    can_edit, role = _banner_can_edit(club_name)
    return jsonify({"status": "ok", "club": club_name, "list": state['list'],
                    "current": state['current'], "can_edit": can_edit, "role": role})


@extras_bp.route('/api/extras/banner/<club_name>', methods=['POST'])
def extras_banner_post(club_name):
    payload = request.get_json(silent=True) or {}
    can_edit, role = _banner_can_edit(club_name, payload)
    if not can_edit:
        return jsonify({"status": "error",
                        "message": "문구 수정 권한이 없습니다. 관리자 또는 사용자 로그인 후 이용하세요."}), 403
    action = str(payload.get('action') or '').strip()
    text = str(payload.get('text') or '').strip()[:100]
    conn = get_db_connection()
    try:
        state = _banner_state(conn, club_name)
        if state is None:
            return jsonify({"status": "error", "message": "동호회를 찾을 수 없습니다."}), 404
        items, current = state['list'], state['current']
        if action == 'add':  # 추가 + 선택
            if not text:
                return jsonify({"status": "error", "message": "문구를 입력하세요."}), 400
            if text not in items:
                items.append(text)
            current = text
        elif action == 'select':
            if text not in items:
                return jsonify({"status": "error", "message": "목록에 없는 문구입니다."}), 400
            current = text
        elif action == 'delete':
            items = [x for x in items if x != text]
            if current == text:
                current = ''
        elif action == 'off':
            current = ''
        elif action == 'merge':  # 기기 localStorage 문구를 서버 목록에 합치기
            raw = payload.get('items') or []
            for x in raw:
                v = str(x or '').strip()[:100]
                if v and v not in items:
                    items.append(v)
            if not current:
                cur = str(payload.get('current') or '').strip()[:100]
                if cur and cur in items:
                    current = cur
        else:
            return jsonify({"status": "error", "message": "알 수 없는 동작입니다."}), 400
        conn.execute("UPDATE clubs SET banner_list = ?, banner_text = ? WHERE name = ?",
                     (json.dumps(items, ensure_ascii=False), current, club_name))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok", "club": club_name, "list": items,
                    "current": current, "can_edit": True, "role": role})
