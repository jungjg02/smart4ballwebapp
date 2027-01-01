# -*- coding: utf-8 -*-
"""스냅샷/기기 인계 동시성 회귀 테스트 (합성 DB 전용, 실 DB·실서버 무접촉).

Flask 없이 routes/recovery_routes.py를 스텁으로 불러 스레드 경합을 검증한다.
실행: python3 tests/test_recovery_concurrency.py
"""
import hashlib
import importlib.util
import json
import os
import random
import sqlite3
import sys
import tempfile
import threading
import types
from datetime import datetime, timedelta, timezone

APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(tempfile.mkdtemp(prefix='recovery_test_'), 'synthetic.db')
CLUB, TABLE, USER = '테스트동호회', 1, 'table1'


def connect():
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA busy_timeout=15000')
    return conn


def reset_db():
    conn = connect()
    conn.executescript('''
        DROP TABLE IF EXISTS club_live_tables;
        DROP TABLE IF EXISTS table_users;
        DROP TABLE IF EXISTS table_handover_requests;
        CREATE TABLE club_live_tables (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            club_name TEXT NOT NULL, table_no INTEGER NOT NULL,
            p1_name TEXT DEFAULT '', p2_name TEXT DEFAULT '',
            p1_target INTEGER DEFAULT 0, p2_target INTEGER DEFAULT 0,
            status TEXT DEFAULT 'playing',
            UNIQUE(club_name, table_no));
        CREATE TABLE table_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL, club_name TEXT DEFAULT '',
            table_no INTEGER, game_rule TEXT DEFAULT '2p_4ball_1cushion',
            session_token TEXT DEFAULT '', c3_count INTEGER DEFAULT 1,
            free_count INTEGER DEFAULT 0, session_token_expires_at TEXT);
    ''')
    conn.execute("INSERT INTO table_users (user_id, club_name, table_no, session_token) "
                 "VALUES (?, ?, ?, 'old-token-hash')", (USER, CLUB, TABLE))
    conn.commit(); conn.close()


# ---------- stubs ----------
class _Request:
    def __init__(self):
        self._local = threading.local()
    def set(self, body=None, args=None):
        self._local.body = body or {}
        self._local.args = args or {}
    def get_json(self, silent=False, force=False):
        return getattr(self._local, 'body', {})
    @property
    def args(self):
        return getattr(self._local, 'args', {})


flask_stub = types.ModuleType('flask')
class _BP:
    def __init__(self, *a, **k): pass
    def route(self, *a, **k):
        return lambda f: f
flask_stub.Blueprint = _BP
flask_stub.jsonify = lambda obj=None, **kw: obj if obj is not None else kw
flask_stub.request = _Request()
sys.modules['flask'] = flask_stub

db_stub = types.ModuleType('database')
db_stub.get_db_connection = connect
sys.modules['database'] = db_stub

tokens = types.ModuleType('routes.auth.tokens')
tokens.club_or_admin_required = lambda f: f
tokens.get_request_auth_context = lambda: {'valid': True, 'role': 'admin'}
tokens.get_table_user_auth_context = lambda req: {
    'valid': (req or {}).get('user_id') == USER, 'user_id': USER}
tokens.hash_token_for_storage = lambda t: hashlib.sha256(str(t).encode()).hexdigest()
tokens.is_authorized_for_club = lambda club: True
tokens.log_security_event = lambda *a, **k: None
tokens.table_token_expiry_str = lambda: '2099-01-01T00:00:00Z'
tokens.token_entry_matches = lambda stored, plain: bool(plain) and stored == tokens.hash_token_for_storage(plain)
for pkg in ('routes', 'routes.auth', 'routes.match'):
    sys.modules[pkg] = types.ModuleType(pkg)
sys.modules['routes.auth.tokens'] = tokens
common = types.ModuleType('routes.match.common')
common._validate_actor_scope = lambda req, club, table: None
sys.modules['routes.match.common'] = common

spec = importlib.util.spec_from_file_location(
    'recovery_routes', os.path.join(APP_ROOT, 'routes', 'recovery_routes.py'))
rec = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rec)


def call(fn, body=None, args=None, **kw):
    flask_stub.request.set(body, args)
    out = fn(**kw)
    if isinstance(out, tuple):
        return out[1], out[0]
    return 200, out


def save(rev, session='sess-A', marker=None):
    return call(rec.save_snapshot, {
        'club_name': CLUB, 'table_no': TABLE, 'rev': rev,
        'match_session_id': session,
        'payload': {'sbState': {'players': [{'name': '갑'}, {'name': '을'}]},
                    'marker': marker if marker is not None else rev}})


def clear():
    return call(rec.clear_snapshot, {'club_name': CLUB, 'table_no': TABLE})


def live_row():
    conn = connect()
    row = conn.execute("SELECT * FROM club_live_tables WHERE club_name=? AND table_no=?",
                       (CLUB, TABLE)).fetchone()
    conn.close()
    return dict(row) if row else None


def make_handover(status='pending', expires_in=600, requested_ago=0):
    reset_db()
    conn = connect()
    rec.ensure_recovery_schema(conn)
    now = datetime.now(timezone.utc)
    token = 'claim-token-xyz'
    cur = conn.execute(
        "INSERT INTO table_handover_requests (user_id, club_name, table_no, status, "
        "claim_token_hash, requested_at, expires_at) VALUES (?,?,?,?,?,?,?)",
        (USER, CLUB, TABLE, status, tokens.hash_token_for_storage(token),
         rec._fmt(now - timedelta(seconds=requested_ago)),
         rec._fmt(now + timedelta(seconds=expires_in))))
    conn.commit(); rid = cur.lastrowid; conn.close()
    return rid, token


def handover_row(rid):
    conn = connect()
    row = conn.execute("SELECT * FROM table_handover_requests WHERE id=?", (rid,)).fetchone()
    conn.close()
    return dict(row)


def run_concurrent(jobs):
    """jobs: list of callables. Returns list of results (exceptions captured)."""
    barrier = threading.Barrier(len(jobs))
    results = [None] * len(jobs)
    def worker(i, job):
        try:
            barrier.wait(timeout=10)
            results[i] = job()
        except Exception as e:  # noqa
            results[i] = ('EXC', repr(e))
    threads = [threading.Thread(target=worker, args=(i, j)) for i, j in enumerate(jobs)]
    for t in threads: t.start()
    for t in threads: t.join(timeout=30)
    return results


FAILURES = []
def check(name, cond, detail=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f' :: {detail}' if detail and not cond else ''))
    if not cond:
        FAILURES.append(name)


# 1) 같은 rev 동시 저장
reset_db(); save(4)
res = run_concurrent([lambda i=i: save(5, marker=f'm{i}') for i in range(8)])
row = live_row()
check('same-rev concurrent: no exception', all(r[0] in (200, 409) for r in res), str(res))
check('same-rev concurrent: final rev=5 payload consistent',
      row['snapshot_rev'] == 5 and json.loads(row['snapshot_json'])['marker'].startswith('m'),
      str(row))

# 2) rev 순서 경합: 1..20 동시, 최종은 rev20 본문이어야 한다 (여러 라운드)
bad = 0
for rnd in range(30):
    reset_db(); save(0, marker=0)
    revs = list(range(1, 21)); random.Random(rnd).shuffle(revs)
    res = run_concurrent([lambda r=r: save(r) for r in revs])
    row = live_row()
    marker = json.loads(row['snapshot_json'])['marker'] if row['snapshot_json'] else None
    if any(r[0] == 'EXC' for r in res) or row['snapshot_rev'] != 20 or marker != 20:
        bad += 1
        if bad == 1:
            print(f'  rev-order round {rnd}: rev={row["snapshot_rev"]} marker={marker} res={res}')
check('rev-order concurrent: highest rev wins (30 rounds)', bad == 0, f'bad rounds={bad}')

# 3) clear + save: 종료 후 같은 세션 늦은 저장은 부활 금지, 새 세션 rev1은 허용
reset_db(); save(10, session='sess-A')
clear()
code, _ = save(11, session='sess-A')
row = live_row()
check('clear+save: late same-session save rejected, snapshot stays cleared',
      code == 409 and not row['snapshot_json'], f'code={code} row={row}')
code, _ = save(1, session='sess-B')
row = live_row()
check('clear+save: new session low rev accepted',
      code == 200 and bool(row['snapshot_json']), f'code={code} row={row}')
code, _ = save(2, session='sess-B')
check('clear+save: new session subsequent rev accepted', code == 200, f'code={code}')
# 동시 clear vs save(같은 세션): 최종 상태는 비어 있거나 rev11, 예외 없음
bad = 0
for rnd in range(20):
    reset_db(); save(10, session='sess-A')
    res = run_concurrent([lambda: clear(), lambda: save(11, session='sess-A')])
    row = live_row()
    ok = all(r[0] in (200, 409) for r in res) and (
        not row['snapshot_json'] or json.loads(row['snapshot_json'])['marker'] == 11)
    if not ok:
        bad += 1
check('clear vs save concurrent: consistent final state (20 rounds)', bad == 0, f'bad={bad}')

# 4) double claim: 승인된 요청 동시 claim은 정확히 1개만 성공
bad = 0
for rnd in range(20):
    rid, token = make_handover(status='approved')
    res = run_concurrent([
        lambda: call(rec.handover_claim, {'request_id': rid, 'claim_token': token})
        for _ in range(8)])
    oks = [r for r in res if r[0] == 200]
    if len(oks) != 1 or handover_row(rid)['status'] != 'claimed':
        bad += 1
        if bad == 1:
            print(f'  double-claim round {rnd}: oks={len(oks)} res={[r[0] for r in res]}')
check('double claim: exactly one succeeds (20 rounds)', bad == 0, f'bad={bad}')

# 5) approve vs reject 동시: 정확히 한쪽만 성공, 최종 상태=승자
bad = 0
for rnd in range(30):
    rid, token = make_handover(status='pending')
    res = run_concurrent([
        lambda: call(rec.handover_device_decide, {'user_id': USER, 'approve': True}),
        lambda: call(rec.handover_admin_decide, {'approve': False}, request_id=rid),
    ])
    oks = [i for i, r in enumerate(res) if r[0] == 200]
    final = handover_row(rid)['status']
    expect = 'approved' if oks == [0] else 'rejected' if oks == [1] else None
    if len(oks) != 1 or final != expect:
        bad += 1
        if bad == 1:
            print(f'  approve/reject round {rnd}: res={res} final={final}')
check('approve vs reject: exactly one wins (30 rounds)', bad == 0, f'bad={bad}')

# 6) claim vs expiry: 만료된 pending은 claim 불가, 최종 expired
rid, token = make_handover(status='pending', expires_in=-10, requested_ago=700)
res = run_concurrent([
    lambda: call(rec.handover_claim, {'request_id': rid, 'claim_token': token}),
    lambda: (200, rec.pending_handover_for_user(connect(), USER)),
])
check('claim vs expiry: expired request cannot be claimed',
      res[0][0] in (409, 410) and handover_row(rid)['status'] == 'expired', str(res))
# 만료된 pending을 관리자가 승인하려 해도 거부
rid, token = make_handover(status='pending', expires_in=-10, requested_ago=700)
code, _ = call(rec.handover_admin_decide, {'approve': True}, request_id=rid)
check('admin decide on expired pending rejected',
      code in (404, 409, 410) and handover_row(rid)['status'] == 'expired',
      f'code={code} status={handover_row(rid)["status"]}')
# 무응답 자동승인 claim은 정상 동작 (요청 61초 전, heartbeat 없음)
rid, token = make_handover(status='pending', expires_in=600, requested_ago=61)
code, payload = call(rec.handover_claim, {'request_id': rid, 'claim_token': token})
check('no-response auto-approve claim still works',
      code == 200 and payload.get('handover_reason') == 'no_response', f'{code} {payload}')

# 7) 동시 인계 요청 생성: pending은 최대 1개
reset_db()
conn = connect(); rec.ensure_recovery_schema(conn); conn.commit(); conn.close()
def create_req():
    c = connect()
    t_user = c.execute("SELECT * FROM table_users WHERE user_id=?", (USER,)).fetchone()
    out = rec.create_handover_request(c, t_user)
    c.commit(); c.close()
    return out
res = run_concurrent([create_req for _ in range(8)])
conn = connect()
pending = conn.execute("SELECT COUNT(*) FROM table_handover_requests WHERE status='pending'").fetchone()[0]
conn.close()
check('concurrent handover create: at most one pending',
      pending == 1 and all(isinstance(r, dict) for r in res), f'pending={pending} res={res}')

print()
if FAILURES:
    print('FAILURES:', FAILURES); sys.exit(1)
print('ALL RECOVERY CONCURRENCY TESTS PASS')
