# routes/lets2_routes.py
# -*- coding: utf-8 -*-
"""Lets 점수판 대비 추가 기능 (2026-12-21)

- 선수 국기·닉네임·임시 선수·대표 선수, 동호회 마크
- 경기명·주관·장소 문구, 공 조합·수구·후구 규칙 (라이브 메타)
- 기록 가져오기·선수 매핑·수신함, 기록 JSON 내보내기
- 경기 프리셋, 최근 경기, 누적 추이, 업데이트 확인
기존 데이터는 보존하고 새 컬럼/테이블만 멱등하게 추가한다.
"""

import base64
import binascii
import json
import os
import re
from datetime import datetime

from flask import Blueprint, jsonify, render_template, request

from database import get_db_connection

try:
    from routes.auth_routes import (
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club,
        _normalize_club_str,
    )
except ImportError:  # pragma: no cover
    from auth_routes import (  # type: ignore
        club_or_admin_required,
        table_or_club_or_admin_required,
        get_request_auth_context,
        get_table_user_auth_context,
        is_authorized_for_club,
        _normalize_club_str,
    )

lets2_bp = Blueprint('lets2_bp', __name__)

FLAGS = {
    'KR': '🇰🇷', 'JP': '🇯🇵', 'CN': '🇨🇳', 'TW': '🇹🇼', 'VN': '🇻🇳',
    'TH': '🇹🇭', 'PH': '🇵🇭', 'US': '🇺🇸', 'GB': '🇬🇧', 'FR': '🇫🇷',
    'DE': '🇩🇪', 'ES': '🇪🇸', 'IT': '🇮🇹', 'NL': '🇳🇱', 'BE': '🇧🇪',
    'TR': '🇹🇷', 'EG': '🇪🇬', 'GR': '🇬🇷', 'SE': '🇸🇪', 'DK': '🇩🇰',
}


def _scope_error(club_name):
    if (club_name or '').strip() in ('', '소속없음'):
        return None  # 소속없음 그룹은 어느 동호회 관리자든 선수 국기·지자체를 정할 수 있다
    ctx = get_request_auth_context()
    if ctx.get('valid') and ctx.get('role') == 'club_admin' and not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회 정보에는 접근할 수 없습니다."}), 403
    return None


# 동호회 마크 이미지: 래스터 이미지 data URL만 허용한다.
# SVG(data:image/svg+xml)는 스크립트를 품을 수 있어 차단하고, base64 문자셋과
# 실제 파일 시그니처(magic bytes)까지 확인해 확장자 위장·속성 탈출 페이로드를 막는다.
_MARK_IMAGE_RE = re.compile(
    r'^data:image/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$')
_MARK_MAGIC = {
    'png': lambda b: b.startswith(b'\x89PNG\r\n\x1a\n'),
    'jpeg': lambda b: b.startswith(b'\xff\xd8\xff'),
    'gif': lambda b: b.startswith((b'GIF87a', b'GIF89a')),
    'webp': lambda b: len(b) >= 12 and b[:4] == b'RIFF' and b[8:12] == b'WEBP',
}
_MARK_IMAGE_MAX_LEN = 400000


def _is_valid_mark_image(image):
    """마크 이미지 data URL이 허용 형식(png/jpeg/gif/webp base64)인지 검증한다. 빈 값은 '마크 없음'으로 허용."""
    if not image:
        return True
    if len(image) > _MARK_IMAGE_MAX_LEN:
        return False
    m = _MARK_IMAGE_RE.match(image)
    if not m:
        return False
    payload = m.group(2)
    if len(payload) % 4 != 0:
        return False
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError):
        return False
    return bool(raw) and _MARK_MAGIC[m.group(1)](raw)


def _safe_mark_image(value):
    """저장된 마크 이미지를 화면에 내보내기 전 정화한다.

    과거에 저장된 data URL 중 허용 형식이 아닌 것(SVG·스크립트·속성 탈출 시도)은
    빈 값으로 떨어뜨려 어떤 템플릿에서도 실행되지 않게 한다. 정상 래스터
    data URL과 상대 경로 마크는 그대로 통과시켜 기존 표시를 유지한다.
    """
    image = (value or '').strip()
    if image.lower().startswith('data:') and not _is_valid_mark_image(image):
        return ''
    return image


def _cols(conn, table):
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def _ensure(conn):
    """스키마가 아직 안 올라간 DB에서도 동작하도록 멱등 보강."""
    adds = {
        'players': [('country', "TEXT DEFAULT 'KR'"), ('flag_emoji', "TEXT DEFAULT ''"),
                    ('nickname', "TEXT DEFAULT ''"), ('is_temporary', 'INTEGER DEFAULT 0'),
                    ('is_representative', 'INTEGER DEFAULT 0'),
                    ('municipality', "TEXT DEFAULT ''"), ('country_explicit', 'INTEGER DEFAULT 0')],
        'clubs': [('mark_text', "TEXT DEFAULT ''"), ('mark_image', "TEXT DEFAULT ''"),
                          ('show_flag', 'INTEGER DEFAULT 1'), ('show_mark', 'INTEGER DEFAULT 1'),
                          ('show_muni_flag', 'INTEGER DEFAULT 1')],
        'club_live_tables': [('match_title', "TEXT DEFAULT ''"), ('match_host', "TEXT DEFAULT ''"),
                             ('match_place', "TEXT DEFAULT ''"), ('ball_combo', "TEXT DEFAULT ''"),
                             ('cue_ball', "TEXT DEFAULT ''"), ('extra_inning_rule', 'INTEGER DEFAULT 0')],
        'club_match_history': [('match_title', "TEXT DEFAULT ''"), ('match_host', "TEXT DEFAULT ''"),
                               ('match_place', "TEXT DEFAULT ''")],
        'match_detailed_history': [('match_title', "TEXT DEFAULT ''"), ('match_host', "TEXT DEFAULT ''"),
                                   ('match_place', "TEXT DEFAULT ''")],
    }
    for table, cols in adds.items():
        have = _cols(conn, table)
        for name, ddl in cols:
            if name not in have:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")
    conn.execute("""CREATE TABLE IF NOT EXISTS record_inbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT, club_name TEXT NOT NULL,
        payload_json TEXT NOT NULL, status TEXT DEFAULT 'pending', source TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours')), decided_at TEXT DEFAULT '')""")
    conn.execute("""CREATE TABLE IF NOT EXISTS match_presets (
        id INTEGER PRIMARY KEY AUTOINCREMENT, club_name TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}',
        created_at TIMESTAMP DEFAULT (datetime('now', '+9 hours')), UNIQUE(club_name, name))""")


def _flag(row):
    try:
        if (row['country'] or '').strip().upper() == 'NONE':
            return '소속없음'
    except Exception:
        pass
    try:
        fe = (row['flag_emoji'] or '').strip()
    except Exception:
        fe = ''
    if fe:
        return fe
    try:
        return FLAGS.get((row['country'] or 'KR').strip().upper(), '🏳️')
    except Exception:
        return '🇰🇷'


_MUNI_CACHE = None


def municipalities():
    global _MUNI_CACHE
    if _MUNI_CACHE is None:
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                            'data', 'municipalities.json')
        try:
            with open(path, encoding='utf-8') as f:
                _MUNI_CACHE = json.load(f)
        except Exception:
            _MUNI_CACHE = []
    return _MUNI_CACHE


def muni_info(code):
    code = (code or '').strip()
    for m in municipalities():
        if m.get('code') == code:
            return m
    return None


def flag_url(country):
    code=(country or 'KR').strip().lower()
    if code == 'none':
        return '/static/img/muni/none.svg'
    return f'https://flagcdn.com/w80/{code}.png'


NONE_BADGE_URL = '/static/img/muni/none.svg'


def _is_no_club(club):
    return (club or '').strip() in ('', '소속없음')


def _row_get(row, key, default=''):
    try:
        return row[key]
    except Exception:
        return default


def _effective_country(row):
    """표시용 국가. 소속없음 선수는 따로 고르지 않았으면 소속없음(NONE)이 기본이고,
    화면에서 대한민국 등을 직접 골라 저장하면(country_explicit=1) 그 값이 우선한다.
    동호회 소속 선수는 기존 기본값 태극기(KR) 유지."""
    country = (_row_get(row, 'country') or '').strip().upper()
    if country == 'NONE':
        return 'NONE'
    if _is_no_club(_row_get(row, 'club')) and not _row_get(row, 'country_explicit', 0) \
            and country in ('', 'KR'):
        return 'NONE'
    return country or 'KR'


def _effective_muni(row):
    """표시용 지자체. 비어 있으면 소속없음 배지가 기본 표시된다
    (소속없음 선수·동호회 선수 공통). 직접 고른 지자체가 우선한다."""
    code = (_row_get(row, 'municipality') or '').strip()
    info = muni_info(code) if code else None
    if info:
        return code, info
    return 'none', muni_info('none') or {'name': '소속없음', 'region': '', 'flag': NONE_BADGE_URL}


def _profile_dict(r, marks, host_mark):
    country = _effective_country(r)
    muni_code, muni = _effective_muni(r)
    return {
        "id": r['id'], "name": r['name'], "handicap": r['handicap'],
        "club": (r['club'] or '').strip(),
        "mark": player_club_mark(r['club'], marks, host_mark),
        "country": country,
        "flag": '소속없음' if country == 'NONE' else _flag(r),
        "flag_url": flag_url(country),
        "nickname": r['nickname'] or '', "is_temporary": bool(r['is_temporary']),
        "is_representative": bool(r['is_representative']),
        "municipality": muni_code,
        "municipality_name": muni.get('name', ''),
        "municipality_region": muni.get('region', ''),
        "muni_flag_url": muni.get('flag', ''),
    }


def _mark_from_row(row):
    """clubs 행 -> 마크 dict (텍스트 폴백 없음)."""
    return {
        "mark_text": (row['mark_text'] or '').strip() if row else '',
        "mark_image": _safe_mark_image(row['mark_image']) if row else '',
        "show_flag": True if not row or row['show_flag'] is None else bool(row['show_flag']),
        "show_mark": True if not row or row['show_mark'] is None else bool(row['show_mark']),
        "show_muni_flag": True if not row or 'show_muni_flag' not in row.keys()
        or row['show_muni_flag'] is None else bool(row['show_muni_flag']),
    }


def club_mark(conn, club_name):
    """경기(현재) 동호회 마크. 동호회명 옆 표시·설정 화면용 (기존 동작 유지)."""
    _ensure(conn)
    row = conn.execute("SELECT mark_text, mark_image, show_flag, show_mark, show_muni_flag FROM clubs WHERE name = ?", (club_name,)).fetchone()
    mark = _mark_from_row(row)
    if not mark["mark_text"]:
        mark["mark_text"] = (club_name or '')[:2]
    return mark


def all_club_marks(conn):
    """동호회명 -> 마크 dict. 선수 소속 동호회 마크 조회용 (폴백 텍스트 없음)."""
    _ensure(conn)
    rows = conn.execute(
        "SELECT name, mark_text, mark_image, show_flag, show_mark, show_muni_flag FROM clubs").fetchall()
    return {(r['name'] or '').strip(): _mark_from_row(r) for r in rows}


def empty_player_mark(host_mark=None):
    """마크 없음 (소속없음·미등록·마크 미설정 동호회). 표시 토글만 경기 동호회 기준."""
    host = host_mark or {}
    return {"mark_text": "", "mark_image": "",
            "show_flag": host.get("show_flag", True) is not False,
            "show_mark": host.get("show_mark", True) is not False,
            "show_muni_flag": host.get("show_muni_flag", True) is not False}


def player_club_mark(player_club, marks, host_mark=None):
    """선수 소속 동호회의 마크 내용 + 경기(현재) 동호회의 표시 토글.

    소속없음/빈 소속/clubs에 없는 동호회/마크 미설정 동호회는 빈 마크를
    돌려준다. 현재 동호회 마크로 대체하지 않는다.
    표시 여부(show_flag/show_mark)는 화면을 운영하는 경기 동호회 설정을 따른다.
    """
    club = (player_club or '').strip()
    if not club or club == '소속없음' or club not in marks:
        return empty_player_mark(host_mark)
    own = marks[club]
    if not own["mark_image"] and not own["mark_text"]:
        return empty_player_mark(host_mark)
    host = host_mark or {}
    return {"mark_text": own["mark_text"], "mark_image": own["mark_image"],
            "show_flag": host.get("show_flag", True) is not False,
            "show_mark": host.get("show_mark", True) is not False,
            "show_muni_flag": host.get("show_muni_flag", True) is not False}


def player_profile_map(conn, club_name):
    """선수 이름 -> 프로필 (전 동호회 선수 포함).

    club_name은 경기를 운영하는 현재 동호회로, 표시 토글 기준이다.
    각 선수의 mark는 선수 소속 동호회(players.club)의 마크이며,
    소속없음 선수는 빈 마크다. 동명이인은 현재 동호회 소속을 우선한다.
    """
    _ensure(conn)
    marks = all_club_marks(conn)
    host_mark = club_mark(conn, club_name)
    rows = conn.execute(
        "SELECT id, name, handicap, club, country, flag_emoji, nickname, is_temporary, is_representative, municipality, country_explicit "
        "FROM players ORDER BY COALESCE(is_active,1) ASC, "
        "CASE WHEN TRIM(COALESCE(club,'')) = ? THEN 1 ELSE 0 END ASC",
        ((club_name or '').strip(),)).fetchall()
    out = {}
    for r in rows:
        out[r['name']] = _profile_dict(r, marks, host_mark)
    return out


@lets2_bp.route('/lets2')
def lets2_page():
    return render_template('lets2.html')


@lets2_bp.route('/api/lets2/profiles/<club_name>', methods=['GET'])
def profiles(club_name):
    err = _scope_error(club_name)
    if err:
        return err
    conn = get_db_connection()
    try:
        _ensure(conn)
        conn.commit()
        rows = conn.execute(
            "SELECT id, name, handicap, club, country, flag_emoji, nickname, is_temporary, is_representative, municipality, country_explicit "
            "FROM players WHERE (club = ? OR (? = '소속없음' AND TRIM(COALESCE(club,'')) = '')) "
            "AND COALESCE(is_active,1)=1 "
            "ORDER BY is_representative DESC, name ASC", (club_name, club_name)).fetchall()
        mark = club_mark(conn, club_name)
        marks = all_club_marks(conn)
        players = [_profile_dict(r, marks, mark) for r in rows]
        # 게임화면에서 타 동호회 소속 선수도 소속 마크를 찾을 수 있게 전 선수 프로필 동봉
        player_profiles = list(player_profile_map(conn, club_name).values())
    finally:
        conn.close()
    return jsonify({"status": "ok", "club_name": club_name, "players": players,
                    "player_profiles": player_profiles, "club_mark": mark,
                    "countries": [{"code": "NONE", "flag": "", "name": "소속없음"}] +
                                 [{"code": k, "flag": v, "name": "대한민국" if k == "KR" else k}
                                  for k, v in FLAGS.items()],
                    "municipalities": municipalities()})


@lets2_bp.route('/api/lets2/player-profile', methods=['POST'])
@club_or_admin_required
def save_player_profile():
    req = request.get_json(force=True) or {}
    club = (req.get('club_name') or '').strip()
    name = (req.get('name') or '').strip()
    pid = req.get('player_id')
    if not club or (not name and not pid):
        return jsonify({"status": "error", "message": "동호회와 선수가 필요합니다."}), 400
    err = _scope_error(club)
    if err:
        return err
    country = (req.get('country') or 'KR').strip().upper()
    if country != 'NONE':
        country = country[:2]
        if country not in FLAGS:
            return jsonify({"status": "error", "message": "알 수 없는 국가입니다."}), 400
    muni = (req.get('municipality') or '').strip()
    if muni and not muni_info(muni):
        return jsonify({"status": "error", "message": "알 수 없는 지자체입니다."}), 400
    flag = '' if country == 'NONE' else (req.get('flag_emoji') or FLAGS.get(country, '')).strip()[:8]
    conn = get_db_connection()
    try:
        _ensure(conn)
        if pid:
            cur = conn.execute(
                "UPDATE players SET country=?, flag_emoji=?, nickname=?, is_temporary=?, is_representative=?, municipality=?, country_explicit=1 "
                "WHERE id=? AND (club=? OR (? = '소속없음' AND TRIM(COALESCE(club,'')) = ''))",
                (country, flag, (req.get('nickname') or '').strip()[:30],
                 1 if req.get('is_temporary') else 0, 1 if req.get('is_representative') else 0, muni, pid, club, club))
        else:
            cur = conn.execute(
                "UPDATE players SET country=?, flag_emoji=?, nickname=?, is_temporary=?, is_representative=?, municipality=?, country_explicit=1 "
                "WHERE name=? AND (club=? OR (? = '소속없음' AND TRIM(COALESCE(club,'')) = ''))",
                (country, flag, (req.get('nickname') or '').strip()[:30],
                 1 if req.get('is_temporary') else 0, 1 if req.get('is_representative') else 0, muni, name, club, club))
        if cur.rowcount == 0:
            return jsonify({"status": "error", "message": "선수를 찾지 못했습니다."}), 404
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok"})


@lets2_bp.route('/api/lets2/club-mark', methods=['POST'])
@club_or_admin_required
def save_club_mark():
    req = request.get_json(force=True) or {}
    club = (req.get('club_name') or '').strip()
    if not club:
        return jsonify({"status": "error", "message": "동호회가 필요합니다."}), 400
    err = _scope_error(club)
    if err:
        return err
    image = (req.get('mark_image') or '').strip()
    if not _is_valid_mark_image(image):
        return jsonify({"status": "error",
                        "message": "마크 이미지는 300KB 이하의 PNG·JPEG·GIF·WEBP 이미지여야 합니다. (SVG는 사용할 수 없습니다)"}), 400
    conn = get_db_connection()
    try:
        _ensure(conn)
        cur = conn.execute("UPDATE clubs SET mark_text=?, mark_image=? WHERE name=?",
                           ((req.get('mark_text') or '').strip()[:10], image, club))
        if cur.rowcount == 0:
            return jsonify({"status": "error", "message": "동호회를 찾지 못했습니다."}), 404
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok"})


@lets2_bp.route('/api/lets2/display-flags', methods=['POST'])
@club_or_admin_required
def save_display_flags():
    """태극기·동호회 마크 표시 여부 (서버 저장, 모든 기기 공통)."""
    req = request.get_json(force=True) or {}
    club = (req.get('club_name') or '').strip()
    if not club:
        return jsonify({"status": "error", "message": "동호회가 필요합니다."}), 400
    err = _scope_error(club)
    if err:
        return err
    conn = get_db_connection()
    try:
        _ensure(conn)
        cur_row = conn.execute(
            "SELECT show_flag, show_mark, show_muni_flag FROM clubs WHERE name=?", (club,)).fetchone()
        def _pick(key, col):
            if key in req:
                return 1 if req.get(key) else 0
            return int(cur_row[col]) if cur_row and cur_row[col] is not None else 1
        cur = conn.execute("UPDATE clubs SET show_flag=?, show_mark=?, show_muni_flag=? WHERE name=?",
                           (_pick('show_flag', 'show_flag'), _pick('show_mark', 'show_mark'),
                            _pick('show_muni_flag', 'show_muni_flag'), club))
        if cur.rowcount == 0:
            return jsonify({"status": "error", "message": "동호회를 찾지 못했습니다."}), 404
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok"})


def _live_meta_scope_error(req, club, table_no):
    """라이브 메타 저장 주체가 대상 동호회·테이블 범위 안인지 검증한다.

    - 시스템 관리자(admin): 범위 제한 없음
    - 동호회 운영자(club_admin): 본인 동호회만
    - 당구대 태블릿: 본인 소속 동호회 + 본인에게 배정된 테이블만.
      소속 동호회나 테이블 번호가 비어 있는 태블릿 계정은 범위를 특정할 수
      없으므로 어떤 동호회·테이블도 수정할 수 없다.
    """
    ctx = get_request_auth_context()
    if ctx.get('valid') and ctx.get('role') == 'admin':
        return None
    if ctx.get('valid') and ctx.get('role') == 'club_admin':
        if is_authorized_for_club(club):
            return None
        return jsonify({"status": "error", "message": "타 동호회의 라이브 정보는 수정할 수 없습니다."}), 403
    tctx = get_table_user_auth_context(req)
    if not tctx.get('valid'):
        return jsonify({"status": "error", "message": "인증 세션이 필요하거나 만료되었습니다. 다시 로그인해주세요."}), 401
    tclub = _normalize_club_str(tctx.get('club_name'))
    if not tclub or tclub != _normalize_club_str(club):
        return jsonify({"status": "error", "message": "본인 소속 동호회의 당구대만 수정할 수 있습니다."}), 403
    if tctx.get('table_no') is None or int(tctx['table_no']) != int(table_no):
        return jsonify({"status": "error", "message": "본인에게 배정된 당구대만 수정할 수 있습니다."}), 403
    return None


@lets2_bp.route('/api/lets2/live-meta', methods=['POST'])
@table_or_club_or_admin_required
def save_live_meta():
    req = request.get_json(force=True) or {}
    club = _normalize_club_str(req.get('club_name'))
    try:
        table_no = int(req.get('table_no'))
    except (TypeError, ValueError):
        return jsonify({"status": "error", "message": "테이블 번호가 필요합니다."}), 400
    if not club:
        return jsonify({"status": "error", "message": "동호회가 필요합니다."}), 400
    err = _live_meta_scope_error(req, club, table_no)
    if err:
        return err
    meta = {
        "match_title": (req.get('match_title') or '').strip()[:80],
        "match_host": (req.get('match_host') or '').strip()[:80],
        "match_place": (req.get('match_place') or '').strip()[:80],
        "ball_combo": (req.get('ball_combo') or '').strip()[:40],
        "cue_ball": (req.get('cue_ball') or '').strip()[:40],
        "extra_inning_rule": 1 if req.get('extra_inning_rule') else 0,
    }
    conn = get_db_connection()
    try:
        _ensure(conn)
        conn.execute(
            "UPDATE club_live_tables SET match_title=?, match_host=?, match_place=?, ball_combo=?, "
            "cue_ball=?, extra_inning_rule=? WHERE club_name=? AND table_no=?",
            (meta['match_title'], meta['match_host'], meta['match_place'], meta['ball_combo'],
             meta['cue_ball'], meta['extra_inning_rule'], club, table_no))
        conn.execute("INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)",
                     (f"lets2_meta:{club}:{table_no}", json.dumps(meta, ensure_ascii=False)))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok", "meta": meta})


def live_meta_for(conn, club_name, table_no, row=None):
    meta = {"match_title": "", "match_host": "", "match_place": "",
            "ball_combo": "", "cue_ball": "", "extra_inning_rule": 0}
    if row is not None:
        for k in meta:
            try:
                meta[k] = row[k] if row[k] is not None else meta[k]
            except Exception:
                pass
    if not any(str(meta[k]).strip() for k in ('match_title', 'match_host', 'match_place')):
        try:
            r = conn.execute("SELECT value FROM system_config WHERE key=?",
                             (f"lets2_meta:{club_name}:{table_no}",)).fetchone()
            if r:
                saved = json.loads(r['value'] or '{}')
                for k in meta:
                    if saved.get(k) not in (None, ''):
                        meta[k] = saved[k]
        except Exception:
            pass
    return meta


def _record_payload(conn, history_id):
    row = conn.execute(
        """SELECT c.id, c.club_name, c.p1_name, c.p2_name, c.score1, c.score2, c.innings,
                  c.winner, c.played_at,
                  COALESCE(m.p1_handicap,100) AS p1_handicap, COALESCE(m.p2_handicap,100) AS p2_handicap,
                  COALESCE(m.p1_highrun,0) AS p1_highrun, COALESCE(m.p2_highrun,0) AS p2_highrun,
                  COALESCE(m.p1_innings_json,'[]') AS p1_innings_json,
                  COALESCE(m.p2_innings_json,'[]') AS p2_innings_json,
                  COALESCE(m.match_type, c.match_type, 'official') AS match_type,
                  COALESCE(c.match_title,'') AS match_title,
                  COALESCE(c.match_host,'') AS match_host,
                  COALESCE(c.match_place,'') AS match_place
           FROM club_match_history c
           LEFT JOIN match_detailed_history m ON c.id = m.match_id
           WHERE c.id = ?""", (history_id,)).fetchone()
    if not row:
        return None
    d = dict(row)
    for k in ('p1_innings_json', 'p2_innings_json'):
        try:
            d[k.replace('_json', '')] = json.loads(d.pop(k) or '[]')
        except ValueError:
            d[k.replace('_json', '')] = []
    d['format'] = '4ball-record-v1'
    return d


@lets2_bp.route('/api/lets2/record-export/<int:history_id>', methods=['GET'])
def record_export(history_id):
    conn = get_db_connection()
    try:
        _ensure(conn)
        payload = _record_payload(conn, history_id)
    finally:
        conn.close()
    if not payload:
        return jsonify({"status": "error", "message": "기록을 찾을 수 없습니다."}), 404
    return jsonify({"status": "ok", "record": payload})


@lets2_bp.route('/api/lets2/trend/<int:history_id>', methods=['GET'])
def trend(history_id):
    conn = get_db_connection()
    try:
        _ensure(conn)
        payload = _record_payload(conn, history_id)
    finally:
        conn.close()
    if not payload:
        return jsonify({"status": "error", "message": "기록을 찾을 수 없습니다."}), 404

    def series(inns, handicap):
        target = max(1, int(handicap or 100) // 10)
        total, out = 0, []
        for i, v in enumerate(inns, 1):
            total += int(v or 0)
            out.append({"inning": i, "score": int(v or 0), "cumulative": total,
                        "pct": round(total / target * 100, 1)})
        return out

    return jsonify({"status": "ok", "record": payload,
                    "p1_series": series(payload.get('p1_innings') or [], payload.get('p1_handicap')),
                    "p2_series": series(payload.get('p2_innings') or [], payload.get('p2_handicap'))})


def _normalize_import(raw):
    if not isinstance(raw, dict):
        return None
    rec = raw.get('record') if isinstance(raw.get('record'), dict) else raw
    p1 = str(rec.get('p1_name') or '').strip()
    p2 = str(rec.get('p2_name') or '').strip()
    if not p1 or not p2:
        return None
    return {
        "p1_name": p1, "p2_name": p2,
        "score1": int(rec.get('score1') or 0), "score2": int(rec.get('score2') or 0),
        "innings": max(1, int(rec.get('innings') or 1)),
        "winner": str(rec.get('winner') or '').strip(),
        "played_at": str(rec.get('played_at') or '').strip(),
        "p1_handicap": int(rec.get('p1_handicap') or 100),
        "p2_handicap": int(rec.get('p2_handicap') or 100),
        "p1_highrun": int(rec.get('p1_highrun') or 0),
        "p2_highrun": int(rec.get('p2_highrun') or 0),
        "p1_innings": rec.get('p1_innings') or [],
        "p2_innings": rec.get('p2_innings') or [],
        "match_title": str(rec.get('match_title') or '')[:80],
        "match_host": str(rec.get('match_host') or '')[:80],
        "match_place": str(rec.get('match_place') or '')[:80],
        "source_club": str(rec.get('club_name') or ''),
    }


@lets2_bp.route('/api/lets2/inbox', methods=['GET', 'POST'])
@club_or_admin_required
def inbox():
    if request.method == 'GET':
        club = (request.args.get('club_name') or '').strip()
        err = _scope_error(club)
        if err:
            return err
        conn = get_db_connection()
        try:
            _ensure(conn)
            rows = conn.execute(
                "SELECT * FROM record_inbox WHERE club_name=? ORDER BY id DESC LIMIT 100",
                (club,)).fetchall()
            items = []
            for r in rows:
                try:
                    payload = json.loads(r['payload_json'] or '{}')
                except ValueError:
                    payload = {}
                items.append({"id": r['id'], "status": r['status'], "source": r['source'],
                              "created_at": r['created_at'], "record": payload})
        finally:
            conn.close()
        return jsonify({"status": "ok", "items": items})

    req = request.get_json(force=True) or {}
    club = (req.get('club_name') or '').strip()
    if not club:
        return jsonify({"status": "error", "message": "동호회가 필요합니다."}), 400
    err = _scope_error(club)
    if err:
        return err
    conn = get_db_connection()
    try:
        _ensure(conn)
        raw = req.get('payload')
        source = 'json'
        link = str(req.get('link') or '').strip()
        if raw is None and link:
            m = re.search(r'/record/(\d+)', link)
            if not m:
                return jsonify({"status": "error", "message": "기록 링크에서 번호를 찾지 못했습니다."}), 400
            raw = _record_payload(conn, int(m.group(1)))
            source = f"record/{m.group(1)}"
            if not raw:
                return jsonify({"status": "error", "message": "기록을 찾을 수 없습니다."}), 404
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except ValueError:
                return jsonify({"status": "error", "message": "JSON 형식이 아닙니다."}), 400
        rec = _normalize_import(raw)
        if not rec:
            return jsonify({"status": "error", "message": "선수 이름이 있는 기록 JSON이 필요합니다."}), 400
        warnings = []
        for side in ('p1', 'p2'):
            prow = conn.execute("SELECT handicap FROM players WHERE club=? AND name=?",
                                (club, rec[f'{side}_name'])).fetchone()
            if prow and int(prow['handicap']) != int(rec[f'{side}_handicap']):
                warnings.append(f"{rec[f'{side}_name']} 핸디 불일치: 기록 {rec[f'{side}_handicap']} / 등록 {prow['handicap']}")
            elif not prow:
                warnings.append(f"{rec[f'{side}_name']} 미등록 선수 (매핑 또는 신규 등록 필요)")
        cur = conn.execute(
            "INSERT INTO record_inbox (club_name, payload_json, status, source) VALUES (?, ?, 'pending', ?)",
            (club, json.dumps(rec, ensure_ascii=False), source))
        conn.commit()
        inbox_id = cur.lastrowid
    finally:
        conn.close()
    return jsonify({"status": "ok", "inbox_id": inbox_id, "warnings": warnings, "record": rec})


@lets2_bp.route('/api/lets2/inbox/<int:inbox_id>/decide', methods=['POST'])
@club_or_admin_required
def inbox_decide(inbox_id):
    req = request.get_json(force=True) or {}
    action = (req.get('action') or '').strip()
    mapping = req.get('mapping') or {}
    if action not in ('accept', 'reject'):
        return jsonify({"status": "error", "message": "accept 또는 reject가 필요합니다."}), 400
    conn = get_db_connection()
    try:
        _ensure(conn)
        row = conn.execute("SELECT * FROM record_inbox WHERE id=?", (inbox_id,)).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "수신 기록을 찾을 수 없습니다."}), 404
        err = _scope_error(row['club_name'])
        if err:
            return err
        if row['status'] != 'pending':
            return jsonify({"status": "error", "message": "이미 처리된 기록입니다."}), 409
        now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        if action == 'reject':
            conn.execute("UPDATE record_inbox SET status='rejected', decided_at=? WHERE id=?", (now, inbox_id))
            conn.commit()
            return jsonify({"status": "ok", "decision": "rejected"})
        rec = json.loads(row['payload_json'] or '{}')
        club = row['club_name']
        names = {}
        for side in ('p1', 'p2'):
            mapped = str(mapping.get(side) or '').strip()
            names[side] = mapped or rec[f'{side}_name']
            exists = conn.execute("SELECT id FROM players WHERE club=? AND name=?",
                                  (club, names[side])).fetchone()
            if not exists:
                conn.execute(
                    "INSERT INTO players (name, handicap, club, is_active, country, flag_emoji) "
                    "VALUES (?, ?, ?, 1, 'KR', '🇰🇷')",
                    (names[side], int(rec.get(f'{side}_handicap') or 100), club))
        winner = rec.get('winner') or ''
        if winner == rec.get('p1_name'):
            winner = names['p1']
        elif winner == rec.get('p2_name'):
            winner = names['p2']
        played = rec.get('played_at') or now
        cur = conn.execute(
            "INSERT INTO club_match_history (club_name, p1_name, p2_name, score1, score2, innings, "
            "winner, match_type, played_at, match_title, match_host, match_place) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'official', ?, ?, ?, ?)",
            (club, names['p1'], names['p2'], rec['score1'], rec['score2'], rec['innings'],
             winner, played, rec.get('match_title', ''), rec.get('match_host', ''), rec.get('match_place', '')))
        mid = cur.lastrowid
        conn.execute(
            "INSERT INTO match_detailed_history (match_id, parent_match_id, club_name, p1_name, p2_name, "
            "p1_handicap, p2_handicap, score1, score2, innings, winner, first_attacker, "
            "p1_innings_json, p2_innings_json, p1_average, p2_average, p1_highrun, p2_highrun, "
            "match_type, played_at, match_title, match_host, match_place) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'official', ?, ?, ?, ?)",
            (mid, mid, club, names['p1'], names['p2'], rec['p1_handicap'], rec['p2_handicap'],
             rec['score1'], rec['score2'], rec['innings'], winner, names['p1'],
             json.dumps(rec.get('p1_innings') or []), json.dumps(rec.get('p2_innings') or []),
             round(rec['score1'] / rec['innings'], 3), round(rec['score2'] / rec['innings'], 3),
             rec.get('p1_highrun', 0), rec.get('p2_highrun', 0), played,
             rec.get('match_title', ''), rec.get('match_host', ''), rec.get('match_place', '')))
        conn.execute("UPDATE record_inbox SET status='accepted', decided_at=? WHERE id=?", (now, inbox_id))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok", "decision": "accepted", "history_id": mid})


@lets2_bp.route('/api/lets2/presets/<club_name>', methods=['GET', 'POST', 'DELETE'])
@club_or_admin_required
def presets(club_name):
    err = _scope_error(club_name)
    if err:
        return err
    conn = get_db_connection()
    try:
        _ensure(conn)
        if request.method == 'GET':
            rows = conn.execute("SELECT * FROM match_presets WHERE club_name=? ORDER BY name",
                                (club_name,)).fetchall()
            items = [{"id": r['id'], "name": r['name'],
                      "config": json.loads(r['config_json'] or '{}')} for r in rows]
            return jsonify({"status": "ok", "presets": items})
        req = request.get_json(force=True) or {}
        if request.method == 'DELETE':
            conn.execute("DELETE FROM match_presets WHERE club_name=? AND id=?",
                         (club_name, req.get('id')))
            conn.commit()
            return jsonify({"status": "ok"})
        name = (req.get('name') or '').strip()[:60]
        if not name:
            return jsonify({"status": "error", "message": "프리셋 이름이 필요합니다."}), 400
        conn.execute(
            "INSERT INTO match_presets (club_name, name, config_json) VALUES (?, ?, ?) "
            "ON CONFLICT(club_name, name) DO UPDATE SET config_json=excluded.config_json",
            (club_name, name, json.dumps(req.get('config') or {}, ensure_ascii=False)))
        conn.commit()
        return jsonify({"status": "ok"})
    finally:
        conn.close()


@lets2_bp.route('/api/lets2/recent/<club_name>', methods=['GET'])
def recent(club_name):
    err = _scope_error(club_name)
    if err:
        return err
    conn = get_db_connection()
    try:
        _ensure(conn)
        row = conn.execute(
            "SELECT id, p1_name, p2_name, score1, score2, innings, winner, played_at, "
            "COALESCE(match_title,'') AS match_title FROM club_match_history "
            "WHERE club_name=? ORDER BY played_at DESC, id DESC LIMIT 1", (club_name,)).fetchone()
    finally:
        conn.close()
    return jsonify({"status": "ok", "recent": dict(row) if row else None})


@lets2_bp.route('/api/lets2/version', methods=['GET'])
def version_check():
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT version, summary, created_at FROM app_versions ORDER BY id DESC LIMIT 5").fetchall()
    except Exception:
        rows = []
    finally:
        conn.close()
    versions = [{"version": r['version'], "summary": r['summary'], "created_at": str(r['created_at'])}
                for r in rows]
    current = versions[0]['version'] if versions else ''
    return jsonify({
        "status": "ok", "current_version": current, "latest_version": current,
        "update_available": False,
        "message": "현재 실행 중인 버전이 최신 기록 버전입니다." if current else "버전 기록이 없습니다.",
        "checked_at": datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        "versions": versions,
    })
