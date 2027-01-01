# -*- coding: utf-8 -*-
"""5·6인 개인전 회귀 테스트 (합성 DB 전용, 실 DB·실서버 무접촉).

경로: 라이브 payload 저장 -> 원격 보정 -> TV 조회 payload -> 기록 저장
     -> 순위 해석(_resolve_multi_match_meta).
알려진 한계: services/match/analytics.py의 rank_counts는 1~4위로 clamp되어
5·6위는 rank_4에 합산된다 (순위 해석 자체는 5·6위를 반환함).
실행: python3 tests/test_multi_player_5_6.py
"""
import importlib.util
import os
import sqlite3
import sys
import tempfile
import types

APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(tempfile.mkdtemp(prefix='multi56_test_'), 'synthetic.db')
CLUB = '테스트동호회'
NAMES = ['선수갑', '선수을', '선수병', '선수정', '선수무', '선수기']


def connect():
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA busy_timeout=15000')
    return conn


def reset_db():
    conn = connect()
    slot_cols = []
    for i in range(1, 7):
        slot_cols += [f"p{i}_id INTEGER", f"p{i}_name TEXT DEFAULT ''",
                      f"p{i}_target INTEGER DEFAULT 0", f"p{i}_score INTEGER DEFAULT 0",
                      f"p{i}_avg TEXT DEFAULT '0.000'", f"p{i}_hr INTEGER DEFAULT 0",
                      f"p{i}_finishing INTEGER DEFAULT 0",
                      f"p{i}_cushions_made INTEGER DEFAULT 0",
                      f"p{i}_cushion_start_inning INTEGER DEFAULT 0"]
    conn.executescript(f'''
        DROP TABLE IF EXISTS club_live_tables;
        DROP TABLE IF EXISTS table_users;
        DROP TABLE IF EXISTS system_config;
        DROP TABLE IF EXISTS club_match_history;
        DROP TABLE IF EXISTS match_detailed_history;
        CREATE TABLE club_live_tables (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL, table_no INTEGER NOT NULL,
            game_rule TEXT DEFAULT '', inning INTEGER DEFAULT 1,
            turn INTEGER DEFAULT 1, status TEXT DEFAULT 'playing',
            cushion_c3 INTEGER DEFAULT 0, cushion_free INTEGER DEFAULT 0,
            match_title TEXT DEFAULT '', match_host TEXT DEFAULT '',
            match_place TEXT DEFAULT '', ball_combo TEXT DEFAULT '',
            cue_ball TEXT DEFAULT '', extra_inning_rule INTEGER DEFAULT 0,
            {', '.join(slot_cols)},
            UNIQUE(club_name, table_no));
        CREATE TABLE table_users (id INTEGER PRIMARY KEY, user_id TEXT,
            club_name TEXT, table_no INTEGER, game_rule TEXT);
        CREATE TABLE system_config (key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE club_match_history (id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT, p1_name TEXT, p2_name TEXT, score1 INTEGER,
            score2 INTEGER, innings INTEGER, winner TEXT, played_at TEXT,
            match_type TEXT, tournament_round TEXT, p1_id INTEGER, p2_id INTEGER,
            winner_id INTEGER, match_title TEXT, match_host TEXT, match_place TEXT);
        CREATE TABLE match_detailed_history (id INTEGER PRIMARY KEY AUTOINCREMENT,
            match_id INTEGER, club_name TEXT, p1_name TEXT, p2_name TEXT,
            p1_handicap INTEGER, p2_handicap INTEGER, score1 INTEGER, score2 INTEGER,
            innings INTEGER, winner TEXT, first_attacker TEXT, duration_seconds INTEGER,
            p1_innings_json TEXT, p2_innings_json TEXT, p1_average REAL, p2_average REAL,
            p1_highrun INTEGER, p2_highrun INTEGER, p1_blank_rate REAL, p2_blank_rate REAL,
            played_at TEXT, p1_cushion_start_inning INTEGER, p2_cushion_start_inning INTEGER,
            match_type TEXT, parent_match_id INTEGER, tournament_round TEXT,
            p1_id INTEGER, p2_id INTEGER, winner_id INTEGER, first_attacker_id INTEGER,
            match_title TEXT, match_host TEXT, match_place TEXT);
    ''')
    conn.commit(); conn.close()


# ---------- stubs ----------
class _Request:
    def __init__(self):
        self.body = {}
        self.args = {}
    def get_json(self, silent=False, force=False):
        return self.body


flask_stub = types.ModuleType('flask')
class _BP:
    def __init__(self, *a, **k): pass
    def route(self, *a, **k):
        return lambda f: f
flask_stub.Blueprint = _BP
flask_stub.jsonify = lambda obj=None, **kw: obj if obj is not None else kw
flask_stub.request = _Request()
sys.modules['flask'] = flask_stub

_player_ids = {}
def resolve_player_id(conn, name, club_name=None, explicit_id=None, allow_history_lookup=True):
    if explicit_id:
        return int(explicit_id)
    if not name:
        return None
    return _player_ids.setdefault(str(name), len(_player_ids) + 1)

db_stub = types.ModuleType('database')
db_stub.get_db_connection = connect
db_stub.resolve_player_id = resolve_player_id
sys.modules['database'] = db_stub

auth = types.ModuleType('routes.auth_routes')
auth.club_or_admin_required = lambda f: f
auth.table_or_club_or_admin_required = lambda f: f
auth.get_request_auth_context = lambda: {'valid': True, 'role': 'admin'}
auth.get_table_user_auth_context = lambda req: {'valid': False}
auth.is_authorized_for_club = lambda club: True
sys.modules['routes'] = types.ModuleType('routes')
sys.modules['routes.auth_routes'] = auth


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


matchpkg = types.ModuleType('matchpkg'); matchpkg.__path__ = []
matchpkg.match_bp = _BP()
sys.modules['matchpkg'] = matchpkg
load('matchpkg.common', os.path.join(APP_ROOT, 'routes', 'match', 'common.py'))
live = load('matchpkg.live', os.path.join(APP_ROOT, 'routes', 'match', 'live.py'))

svcpkg = types.ModuleType('svcpkg'); svcpkg.__path__ = []
sys.modules['svcpkg'] = svcpkg
utils = load('svcpkg.utils', os.path.join(APP_ROOT, 'services', 'match', 'utils.py'))
record = load('svcpkg.record', os.path.join(APP_ROOT, 'services', 'match', 'record.py'))


def call(fn, body=None, **kw):
    flask_stub.request.body = body or {}
    out = fn(**kw)
    return (out[1], out[0]) if isinstance(out, tuple) else (200, out)


FAILURES = []
def check(name, cond, detail=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f' :: {detail}' if detail and not cond else ''))
    if not cond:
        FAILURES.append(name)


def live_payload(n, table=1):
    body = {'club_name': CLUB, 'table_no': table, 'game_rule': f'{n}p_4ball',
            'inning': 10, 'turn': n, 'status': 'playing',
            'cushion_config': {'c3': 1, 'free': 0}, 'match_title': f'{n}인 테스트'}
    for i in range(1, n + 1):
        body[f'p{i}_name'] = NAMES[i - 1]
        body[f'p{i}_target'] = 10 + i
        body[f'p{i}_score'] = i
        body[f'p{i}_avg'] = f'{i / 10:.3f}'
        body[f'p{i}_hr'] = i
        body[f'p{i}_finishing'] = 0
        body[f'p{i}_cushions_made'] = 0
        body[f'p{i}_cushion_start_inning'] = 0
    return body


def reference_ranks(parts):
    """백분율 동률 공동순위 기준 구현 (클라이언트 순위 산정 표준)."""
    pcts = [p['score'] / max(1, p['handicap'] // 10) for p in parts]
    return [1 + sum(1 for q in pcts if q > pct) for pct in pcts]


for n in (5, 6):
    reset_db()
    # 1) 라이브 payload
    code, _ = call(live.update_live_table, live_payload(n))
    conn = connect()
    row = dict(conn.execute("SELECT * FROM club_live_tables WHERE club_name=? AND table_no=1",
                            (CLUB,)).fetchone())
    check(f'{n}인 live payload saved (p{n} slot, turn={n})',
          code == 200 and row[f'p{n}_name'] == NAMES[n - 1]
          and row[f'p{n}_score'] == n and row['turn'] == n, f'code={code} row={row}')

    # 2) 원격 보정 p5/p6 점수 + 차례
    body = {'club_name': CLUB, 'table_no': 1, 'inning': 12, 'turn': n,
            'p5_score': 7, f'p{n}_score': 9}
    code, payload = call(live.remote_adjust_live_table, body)
    row = dict(conn.execute("SELECT * FROM club_live_tables WHERE club_name=? AND table_no=1",
                            (CLUB,)).fetchone())
    token_row = conn.execute("SELECT value FROM system_config WHERE key=?",
                             (f'remote_adjust_sync:{CLUB}:1',)).fetchone()
    check(f'{n}인 remote adjust (p{n} score/avg, sync token)',
          code == 200 and row[f'p{n}_score'] == 9
          and row[f'p{n}_avg'] == f'{9 / 12:.3f}'
          and bool(payload.get('adjust_token')) and bool(token_row),
          f'code={code} row={row} payload={payload}')

    # 3) TV 조회 payload
    code, tables = call(live.get_live_tables, club_name=CLUB)
    t = tables[0] if tables else {}
    check(f'{n}인 TV payload (p1~p{n} keys, no secrets)',
          code == 200 and t.get(f'p{n}_name') == NAMES[n - 1]
          and t.get(f'p{n}_score') == 9
          and all(f'p{i}_flag' in t and f'p{i}_mark' in t for i in range(1, n + 1))
          and 'password' not in t and 'session_token' not in t,
          f'code={code} keys={sorted(t)[:20]}')
    conn.close()

    # 4) 인원 축소 시 잔여 슬롯 비움 (6->5)
    if n == 6:
        code, _ = call(live.update_live_table, live_payload(5))
        conn = connect()
        row = dict(conn.execute("SELECT * FROM club_live_tables WHERE club_name=? AND table_no=1",
                                (CLUB,)).fetchone())
        conn.close()
        check('6->5 shrink clears p6 slot',
              code == 200 and row['p6_name'] == '' and row['p6_score'] == 0, str(row))

    # 5) 기록 저장 + 순위 해석 (동률 공동순위 포함)
    parts = []
    scores = [20, 18, 15, 15, 10, 5][:n]          # 3·4위 동점(동일 핸디)
    for i in range(n):
        parts.append({'name': NAMES[i], 'handicap': 200, 'score': scores[i],
                      'inningsCount': 12, 'inningsBreakdown': [1] * 12,
                      'highRun': 3, 'cushionStartInning': 0})
    ranks = reference_ranks(parts)
    check(f'{n}인 reference ranks with tie', ranks == [1, 2, 3, 3, 5, 6][:n], str(ranks))
    mid = record.save_detailed_match_record({
        'club_name': CLUB, 'p1_name': NAMES[0], 'p2_name': NAMES[1],
        'score1': scores[0], 'score2': scores[1], 'innings': 12,
        'p1_handicap': 200, 'p2_handicap': 200, 'winner': NAMES[0],
        'game_rule': f'{n}p_4ball', 'participants': parts,
        'played_at': '2027-01-01 12:00:00'})
    conn = connect()
    rows = [dict(r) for r in conn.execute(
        "SELECT * FROM match_detailed_history WHERE parent_match_id=? ORDER BY id", (mid,))]
    check(f'{n}인 record rows (base + {n - 1} participants)',
          len(rows) == n and all(r['p1_name'] in NAMES[:n] for r in rows),
          f'mid={mid} rows={[(r["p1_name"], r["p2_name"]) for r in rows]}')
    child_ranks = []
    for r in rows:
        is_multi, rank, p_count = utils._resolve_multi_match_meta(
            r, r['p1_name'] == NAMES[0], {}, conn)
        if r['match_id'] is None:
            child_ranks.append((r['p1_name'], rank, p_count,
                                r['p2_name'].startswith(f'{n}인 개인전')))
    expect = [(NAMES[i], i + 1, n, True) for i in range(1, n)]
    check(f'{n}인 rank resolution 2..{n} (label/player_count)',
          child_ranks == expect, f'{child_ranks} != {expect}')
    conn.close()

print()
if FAILURES:
    print('FAILURES:', FAILURES); sys.exit(1)
print('ALL 5/6-PLAYER REGRESSION TESTS PASS')
