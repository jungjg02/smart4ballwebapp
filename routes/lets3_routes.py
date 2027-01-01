# routes/lets3_routes.py
# -*- coding: utf-8 -*-
"""Lets 잔여 기능 라우트 (2026-12-21 추가)

- 엑셀/CSV 내보내기: 경기 기록·이닝별 기록·선수 통계·회비 장부·출석
  (xlsx는 표준 라이브러리만으로 생성, openpyxl 불필요). from/to
  (YYYY-MM-DD) 기간 지정 가능
- 홈 응원 문구 API: 동호회/선수 최근 연승·에버 추세
- 데이터 정리·통계 재계산: 시스템 관리자 전용, 삭제 전 자동 DB 백업
"""

import csv
import io
import json
import os
import re
import sqlite3
import zipfile
from datetime import datetime
from urllib.parse import quote as url_quote
from xml.sax.saxutils import escape as xml_escape

from flask import Blueprint, Response, jsonify, request

from database import get_db_connection
from database.connection import DB_PATH

try:
    from routes.auth_routes import admin_required, club_or_admin_required, is_authorized_for_club
    from routes.extras_routes import _player_rows, _recent_form, _summarize
except ImportError:  # pragma: no cover
    from auth_routes import admin_required, club_or_admin_required, is_authorized_for_club
    from extras_routes import _player_rows, _recent_form, _summarize

lets3_bp = Blueprint('lets3_bp', __name__)


def _attachment_headers(filename):
    # 한글 파일명은 RFC 5987(filename*=UTF-8'')로 인코딩해야 헤더가 깨지지 않는다
    return {'Content-Disposition':
            "attachment; filename*=UTF-8''" + url_quote(filename)}


# =========================================================================
# xlsx 최소 생성기 (inlineStr 방식, 외부 패키지 없음)
# =========================================================================

def _col_name(idx):
    name = ''
    idx += 1
    while idx:
        idx, rem = divmod(idx - 1, 26)
        name = chr(65 + rem) + name
    return name


def _sheet_xml(rows):
    out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
           '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
           '<sheetData>']
    for r_idx, row in enumerate(rows, start=1):
        out.append(f'<row r="{r_idx}">')
        for c_idx, val in enumerate(row):
            ref = f'{_col_name(c_idx)}{r_idx}'
            if val is None or val == '':
                continue
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                out.append(f'<c r="{ref}"><v>{val}</v></c>')
            else:
                text = xml_escape(str(val))
                out.append(f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>')
        out.append('</row>')
    out.append('</sheetData></worksheet>')
    return ''.join(out)


def make_xlsx(sheets):
    """sheets: [(시트명, [[셀,...],...]), ...] -> xlsx bytes"""
    buf = io.BytesIO()
    sheet_tags = ''.join(
        f'<sheet name="{xml_escape(name[:31])}" sheetId="{i + 1}" r:id="rId{i + 1}"/>'
        for i, (name, _rows) in enumerate(sheets))
    rels = ''.join(
        f'<Relationship Id="rId{i + 1}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        f'Target="worksheets/sheet{i + 1}.xml"/>'
        for i in range(len(sheets)))
    overrides = ''.join(
        f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        for i in range(len(sheets)))
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/xl/workbook.xml" '
                   'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                   + overrides + '</Types>')
        z.writestr('_rels/.rels',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" '
                   'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
                   'Target="xl/workbook.xml"/></Relationships>')
        z.writestr('xl/workbook.xml',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                   f'<sheets>{sheet_tags}</sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   + rels + '</Relationships>')
        for i, (_name, rows) in enumerate(sheets):
            z.writestr(f'xl/worksheets/sheet{i + 1}.xml', _sheet_xml(rows))
    return buf.getvalue()


def _csv_bytes(rows):
    buf = io.StringIO()
    writer = csv.writer(buf)
    for row in rows:
        writer.writerow(['' if v is None else v for v in row])
    return b'\xef\xbb\xbf' + buf.getvalue().encode('utf-8')  # UTF-8 BOM (엑셀 한글)


# =========================================================================
# 내보내기 데이터
# =========================================================================

def _parse_period(date_from, date_to):
    """from/to(YYYY-MM-DD, 각각 선택) 검증. (from, to, 오류메시지) 반환.

    빈 값은 제한 없음(None). 형식이 틀리거나 실제 날짜가 아니거나
    시작일이 종료일보다 늦으면 오류 메시지를 돌려준다(호출측 400).
    """
    parsed = []
    for label, raw in (('시작일', date_from), ('종료일', date_to)):
        value = (raw or '').strip()
        if not value:
            parsed.append(None)
            continue
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
            return None, None, f"{label}은 YYYY-MM-DD 형식으로 입력하세요."
        try:
            datetime.strptime(value, '%Y-%m-%d')
        except ValueError:
            return None, None, f"{label}이 올바른 날짜가 아닙니다: {value}"
        parsed.append(value)
    if parsed[0] and parsed[1] and parsed[0] > parsed[1]:
        return None, None, "시작일이 종료일보다 늦습니다."
    return parsed[0], parsed[1], None


def _period_clause(column, date_from, date_to):
    """날짜 컬럼(텍스트)에 기간 조건을 붙일 SQL 조각과 파라미터.

    played_at처럼 시각이 붙은 값도 앞 10자리(YYYY-MM-DD)만 비교한다.
    """
    clause, params = '', []
    if date_from:
        clause += f" AND substr({column}, 1, 10) >= ?"
        params.append(date_from)
    if date_to:
        clause += f" AND substr({column}, 1, 10) <= ?"
        params.append(date_to)
    return clause, params


def _in_period(date_text, date_from, date_to):
    day = str(date_text or '')[:10]
    if date_from and day < date_from:
        return False
    if date_to and day > date_to:
        return False
    return True


def _parse_inning_array(raw):
    """이닝별 득점 JSON -> int 목록. 깨졌거나 목록이 아니면 빈 목록."""
    try:
        arr = json.loads(raw or '[]')
    except (ValueError, TypeError):
        return []
    if not isinstance(arr, list):
        return []
    out = []
    for x in arr:
        try:
            out.append(int(x or 0))
        except (ValueError, TypeError):
            out.append(0)
    return out


_MATCH_TYPE_LABELS = {
    'official': '일반공식전',
    'tournament': '대진표대회전',
    'friendly': '친선전',
}


def _innings_sheet_rows(conn, club_name, date_from=None, date_to=None):
    """이닝별기록 시트 행: 참가자 1명당 1행.

    다인전은 대표 행(p1=1위) + 자식 행(parent_match_id, 각자 p1=본인)으로
    재구성한다. 자식 행의 p2_*는 1위 복제이므로 쓰지 않고, 대표 행의
    p2_*는 2위 값이지만 자식 행과 중복되므로 다인전에서는 쓰지 않는다
    (routes/match/history.py get_match_scorecard_detail과 같은 방식).
    상세 기록이 없는 경기는 이닝 칸을 0이 아닌 빈칸으로 남긴다.
    """
    clause, params = _period_clause('played_at', date_from, date_to)
    matches = conn.execute(
        "SELECT id, played_at, p1_name, score1, p2_name, score2, innings, winner, "
        "COALESCE(match_type,'official') AS match_type "
        "FROM club_match_history WHERE club_name = ?" + clause +
        " ORDER BY played_at ASC, id ASC",
        [club_name] + params).fetchall()
    match_ids = [r['id'] for r in matches]

    detail_by_match = {}
    children_by_parent = {}
    if match_ids:
        marks = ','.join('?' * len(match_ids))
        for r in conn.execute(
                "SELECT id, match_id, p1_handicap, p2_handicap, "
                "p1_innings_json, p2_innings_json, p1_highrun, p2_highrun, "
                "p1_cushion_start_inning, p2_cushion_start_inning, innings "
                f"FROM match_detailed_history WHERE match_id IN ({marks}) "
                "ORDER BY id ASC", match_ids).fetchall():
            # 대표 행이 중복돼 있어도 가장 먼저 저장된 것만 쓴다
            detail_by_match.setdefault(r['match_id'], r)
        for r in conn.execute(
                "SELECT id, parent_match_id, p1_name, p1_handicap, score1, innings, "
                "p1_innings_json, p1_highrun, p1_cushion_start_inning "
                "FROM match_detailed_history "
                f"WHERE parent_match_id IN ({marks}) AND match_id IS NULL "
                "ORDER BY parent_match_id ASC, id ASC", match_ids).fetchall():
            children_by_parent.setdefault(r['parent_match_id'], []).append(r)

    def participant(rank, name, handicap, score, innings, breakdown,
                    highrun, cushion_start):
        score = int(score or 0)
        innings = max(1, int(innings or 1))
        handicap = int(handicap) if handicap else None
        return {
            'rank': rank,
            'name': name or '',
            'handicap': handicap if handicap else '',
            'target': max(1, handicap // 10) if handicap else '',
            'score': score,
            'innings': innings,
            'highrun': int(highrun) if highrun is not None else '',
            'avg': round(score / innings, 3),
            'cushion_start': int(cushion_start) if cushion_start else '',
            'breakdown': breakdown[:100],
        }

    sheet = []
    max_innings = 0
    for m in matches:
        detail = detail_by_match.get(m['id'])
        children = children_by_parent.get(m['id']) or []
        winner = (m['winner'] or '').strip()
        parts = []
        if children:
            # 다인전: 1위는 대표 행 p1, 2위 이하는 자식 행 순서대로
            parts.append(participant(
                1, m['p1_name'],
                detail['p1_handicap'] if detail else None,
                m['score1'],
                detail['innings'] if detail else m['innings'],
                _parse_inning_array(detail['p1_innings_json']) if detail else [],
                detail['p1_highrun'] if detail else None,
                detail['p1_cushion_start_inning'] if detail else None))
            for idx, c in enumerate(children, start=2):
                parts.append(participant(
                    idx, c['p1_name'], c['p1_handicap'], c['score1'],
                    c['innings'], _parse_inning_array(c['p1_innings_json']),
                    c['p1_highrun'], c['p1_cushion_start_inning']))
        else:
            for name, score, side in ((m['p1_name'], m['score1'], 'p1'),
                                      (m['p2_name'], m['score2'], 'p2')):
                if winner and winner == (name or '').strip():
                    rank = 1
                elif winner and winner != '무승부':
                    rank = 2
                else:
                    rank = ''
                parts.append(participant(
                    rank, name,
                    detail[f'{side}_handicap'] if detail else None,
                    score, m['innings'],
                    _parse_inning_array(detail[f'{side}_innings_json']) if detail else [],
                    detail[f'{side}_highrun'] if detail else None,
                    detail[f'{side}_cushion_start_inning'] if detail else None))
        match_type = _MATCH_TYPE_LABELS.get(
            (m['match_type'] or 'official').strip(), m['match_type'] or '')
        for part in parts:
            max_innings = max(max_innings, len(part['breakdown']))
            sheet.append((m, match_type, part))

    header = ['기록번호', '일시', '경기구분', '순위', '선수', '핸디캡', '목표',
              '최종점수', '이닝', '하이런', '에버', '쿠션시작']
    header += [f'{i}이닝' for i in range(1, max_innings + 1)]
    rows = [header]
    for m, match_type, part in sheet:
        breakdown = part['breakdown']
        rows.append(
            [m['id'], m['played_at'], match_type, part['rank'], part['name'],
             part['handicap'], part['target'], part['score'], part['innings'],
             part['highrun'], part['avg'], part['cushion_start']]
            + [breakdown[i] if i < len(breakdown) else ''
               for i in range(max_innings)])
    return rows


def _export_sheets(conn, club_name, date_from=None, date_to=None):
    """내보내기 시트 묶음. 기간(from/to)이 있으면 각 시트 날짜 기준으로 거른다.

    경기기록·이닝별기록·선수통계는 played_at, 회비장부는 entry_date
    (장부 안 회비 납부 내역은 attendance_date), 출석은 attendance_date 기준.
    기간이 없으면 기존과 동일하게 전체를 내보낸다.
    """
    sheets = {}

    clause, params = _period_clause('played_at', date_from, date_to)
    rows = [['기록번호', '일시', '선수1', '점수1', '선수2', '점수2', '이닝', '승자',
             '경기구분', '경기명', '주관', '장소']]
    for r in conn.execute(
            "SELECT id, played_at, p1_name, score1, p2_name, score2, innings, winner, "
            "COALESCE(match_type,'official'), COALESCE(match_title,''), "
            "COALESCE(match_host,''), COALESCE(match_place,'') "
            "FROM club_match_history WHERE club_name = ?" + clause +
            " ORDER BY played_at ASC, id ASC",
            [club_name] + params).fetchall():
        rows.append(list(r))
    sheets['matches'] = ('경기기록', rows)

    sheets['innings'] = ('이닝별기록',
                         _innings_sheet_rows(conn, club_name, date_from, date_to))

    by_player = _player_rows(conn, club_name)
    if date_from or date_to:
        by_player = {
            name: [x for x in rows_ if _in_period(x.get('played_at'), date_from, date_to)]
            for name, rows_ in by_player.items()
        }
        by_player = {name: rows_ for name, rows_ in by_player.items() if rows_}
    rows = [['선수', '경기수', '승', '무', '패', '승률(%)', '에버리지', '하이런',
             '공타율(%)', '퍼펙트큐(%)', '최근5경기', '연승']]
    for name in sorted(by_player):
        s = _summarize(by_player[name])
        f = _recent_form(by_player[name])
        rows.append([name, s['matches'], s['wins'], s['draws'], s['losses'],
                     s['win_rate'], s['avg'], s['max_highrun'], s['blank_rate'],
                     s['perfect_rate'], f['form'], f['win_streak']])
    sheets['stats'] = ('선수통계', rows)

    clause, params = _period_clause('entry_date', date_from, date_to)
    rows = [['날짜', '구분', '항목', '결제수단', '금액', '설명']]
    for r in conn.execute(
            "SELECT entry_date, entry_type, category, payment_method, amount, description "
            "FROM club_fee_ledger WHERE club_name = ?" + clause +
            " ORDER BY entry_date ASC, id ASC",
            [club_name] + params).fetchall():
        rows.append(list(r))
    rows.append([])
    rows.append(['회비 납부 내역'])
    rows.append(['날짜', '선수', '출석상태', '회비납부', '금액', '결제수단', '납부일', '메모'])
    clause, params = _period_clause('attendance_date', date_from, date_to)
    for r in conn.execute(
            "SELECT attendance_date, player_name, attendance_status, fee_paid, fee_amount, "
            "payment_method, paid_date, payment_memo FROM club_attendance "
            "WHERE club_name = ?" + clause +
            " ORDER BY attendance_date ASC, player_name ASC",
            [club_name] + params).fetchall():
        rows.append(list(r))
    sheets['ledger'] = ('회비장부', rows)

    rows = [['날짜', '선수', '출석상태', '동반인원', '회비납부', '금액']]
    for r in conn.execute(
            "SELECT attendance_date, player_name, attendance_status, plus_count, "
            "fee_paid, fee_amount FROM club_attendance WHERE club_name = ?" + clause +
            " ORDER BY attendance_date ASC, player_name ASC",
            [club_name] + params).fetchall():
        rows.append(list(r))
    sheets['attendance'] = ('출석', rows)
    return sheets


@lets3_bp.route('/api/lets3/export/<club_name>', methods=['GET'])
@club_or_admin_required
def lets3_export(club_name):
    """경기 기록·이닝별 기록·통계·회비/출석 장부를 xlsx 또는 CSV로 내려받는다.

    kind: all|matches|innings|stats|ledger|attendance,
    from/to: YYYY-MM-DD 기간(각각 선택, 잘못된 날짜는 400).
    """
    if not is_authorized_for_club(club_name):
        return jsonify({"status": "error", "message": "타 동호회 정보에는 접근할 수 없습니다."}), 403
    kind = (request.args.get('kind') or 'all').strip().lower()
    fmt = (request.args.get('format') or 'xlsx').strip().lower()
    if kind not in ('all', 'matches', 'innings', 'stats', 'ledger', 'attendance'):
        kind = 'all'
    if fmt not in ('xlsx', 'csv'):
        fmt = 'xlsx'
    date_from, date_to, period_error = _parse_period(
        request.args.get('from'), request.args.get('to'))
    if period_error:
        return jsonify({"status": "error", "message": period_error}), 400

    conn = get_db_connection()
    try:
        sheets = _export_sheets(conn, club_name, date_from, date_to)
    finally:
        conn.close()

    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    if date_from or date_to:
        stamp = f"{date_from or '처음'}_{date_to or '끝'}_{stamp}"
    safe_club = re.sub(r'[^\w가-힣.-]+', '_', club_name)
    keys = list(sheets) if kind == 'all' else [kind]

    if fmt == 'xlsx':
        data = make_xlsx([sheets[k] for k in keys])
        filename = f'{safe_club}_{kind}_{stamp}.xlsx'
        return Response(data, mimetype=(
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            headers=_attachment_headers(filename))
    if len(keys) == 1:
        data = _csv_bytes(sheets[keys[0]][1])
        filename = f'{safe_club}_{kind}_{stamp}.csv'
        return Response(data, mimetype='text/csv; charset=utf-8',
                        headers=_attachment_headers(filename))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for k in keys:
            z.writestr(f'{sheets[k][0]}.csv', _csv_bytes(sheets[k][1]))
    filename = f'{safe_club}_all_{stamp}.zip'
    return Response(buf.getvalue(), mimetype='application/zip',
                    headers=_attachment_headers(filename))


# =========================================================================
# 홈 응원 문구
# =========================================================================

def _avg_trend(rows):
    """최근 5경기 에버 vs 그 이전 5경기 에버 차이."""
    def avg(part):
        inn = sum(x['innings'] for x in part)
        return round(sum(x['score'] for x in part) / inn, 3) if inn else 0
    recent, prev = rows[-5:], rows[-10:-5]
    if not recent:
        return {"recent_avg": 0, "prev_avg": 0, "avg_delta": None}
    ra, pa = avg(recent), avg(prev)
    return {"recent_avg": ra, "prev_avg": pa,
            "avg_delta": round(ra - pa, 3) if prev else None}


def _cheer_sentence(name, rows):
    f = _recent_form(rows)
    t = _avg_trend(rows)
    parts = []
    if f['win_streak'] >= 2:
        parts.append(f"{name} 선수 {f['win_streak']}연승 중입니다")
    elif f['form']:
        parts.append(f"{name} 선수 최근 {len(f['form'])}경기 {f['form']}")
    if t['avg_delta'] is not None and abs(t['avg_delta']) >= 0.05:
        direction = '올랐습니다' if t['avg_delta'] > 0 else '내려갔습니다'
        parts.append(f"최근 에버 {t['recent_avg']:.3f}로 이전보다 "
                     f"{abs(t['avg_delta']):.3f} {direction}")
    elif t['recent_avg']:
        parts.append(f"최근 에버 {t['recent_avg']:.3f}입니다")
    sentence = '. '.join(parts) + ('.' if parts else '')
    return {"name": name, "sentence": sentence, **f, **t,
            "matches": len(rows)}


@lets3_bp.route('/api/lets3/cheer/<club_name>', methods=['GET'])
def lets3_cheer(club_name):
    """홈 응원 문구: 선수 지정 시 그 선수, 아니면 연승·기세 좋은 선수 순."""
    player = (request.args.get('player') or '').strip()
    conn = get_db_connection()
    try:
        by_player = _player_rows(conn, club_name)
    finally:
        conn.close()
    items = [_cheer_sentence(name, rows) for name, rows in by_player.items() if rows]
    items.sort(key=lambda x: (-x['win_streak'],
                              -(x['avg_delta'] if x['avg_delta'] is not None else -9),
                              -x['matches'], x['name']))
    chosen = None
    if player:
        chosen = next((x for x in items if x['name'] == player), None)
    if chosen is None and items:
        chosen = items[0]
    club_sentence = ''
    if chosen:
        club_sentence = f"🔥 {chosen['sentence']}" if chosen['win_streak'] >= 3 \
            else f"🎱 {chosen['sentence']}"
    return jsonify({"status": "ok", "club_name": club_name,
                    "sentence": club_sentence, "player": chosen,
                    "players": items[:10]})


# =========================================================================
# 데이터 정리 · 통계 재계산 (시스템 관리자 전용)
# =========================================================================

def _make_db_backup():
    backup_dir = os.path.join(os.path.dirname(DB_PATH), 'backups')
    os.makedirs(backup_dir, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    path = os.path.join(backup_dir, f'pre_cleanup_{stamp}.db')
    src = sqlite3.connect(DB_PATH)
    try:
        dst = sqlite3.connect(path)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    return path


def _recalc_stats(conn, club_name=''):
    """이닝별 기록(JSON)에서 하이런·공타율·에버리지를 다시 계산한다."""
    query = ("SELECT id, score1, score2, innings, p1_innings_json, p2_innings_json "
             "FROM match_detailed_history")
    params = []
    if club_name:
        query += " WHERE club_name = ?"
        params.append(club_name)
    updated = 0
    for r in conn.execute(query, params).fetchall():
        def stats(raw, score, innings):
            try:
                arr = [int(x or 0) for x in json.loads(raw or '[]')]
            except (ValueError, TypeError):
                arr = []
            if not arr:
                return None
            hr = max(arr)
            blank = round(sum(1 for x in arr if x == 0) / len(arr) * 100, 1)
            avg = round(int(score or 0) / max(1, int(innings or 1)), 3)
            return hr, blank, avg
        s1 = stats(r['p1_innings_json'], r['score1'], r['innings'])
        s2 = stats(r['p2_innings_json'], r['score2'], r['innings'])
        if s1 is None and s2 is None:
            continue
        conn.execute(
            "UPDATE match_detailed_history SET "
            "p1_highrun = COALESCE(?, p1_highrun), p1_blank_rate = COALESCE(?, p1_blank_rate), "
            "p1_average = COALESCE(?, p1_average), "
            "p2_highrun = COALESCE(?, p2_highrun), p2_blank_rate = COALESCE(?, p2_blank_rate), "
            "p2_average = COALESCE(?, p2_average) WHERE id = ?",
            ((s1 or (None, None, None)) + (s2 or (None, None, None)) + (r['id'],)))
        updated += 1
    return updated


@lets3_bp.route('/api/lets3/admin/recalc', methods=['POST'])
@admin_required
def lets3_recalc():
    payload = request.get_json(silent=True) or {}
    club_name = (payload.get('club_name') or '').strip()
    backup_path = _make_db_backup()
    conn = get_db_connection()
    try:
        updated = _recalc_stats(conn, club_name)
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok", "updated": updated,
                    "backup": os.path.basename(backup_path)})


@lets3_bp.route('/api/lets3/admin/cleanup', methods=['POST'])
@admin_required
def lets3_cleanup():
    """기준일 이전 경기 기록 삭제. 삭제 전 자동 백업을 먼저 만든다."""
    payload = request.get_json(silent=True) or {}
    club_name = (payload.get('club_name') or '').strip()
    before = (payload.get('before') or '').strip()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', before):
        return jsonify({"status": "error",
                        "message": "기준일을 YYYY-MM-DD 형식으로 입력하세요."}), 400
    if payload.get('confirm') is not True:
        return jsonify({"status": "error",
                        "message": "삭제 확인(confirm)이 필요합니다."}), 400

    backup_path = _make_db_backup()
    conn = get_db_connection()
    try:
        where = "played_at < ?"
        params = [before]
        if club_name:
            where += " AND club_name = ?"
            params.append(club_name)
        ids = [r[0] for r in conn.execute(
            f"SELECT id FROM club_match_history WHERE {where}", params).fetchall()]
        deleted_detail = 0
        if ids:
            marks = ','.join('?' * len(ids))
            cur = conn.execute(
                f"DELETE FROM match_detailed_history WHERE match_id IN ({marks}) "
                f"OR parent_match_id IN ({marks})", ids + ids)
            deleted_detail = cur.rowcount
            cur = conn.execute(
                f"DELETE FROM club_match_history WHERE id IN ({marks})", ids)
            deleted = cur.rowcount
        else:
            deleted = 0
        # 고아 상세 기록(부모 없는 자식)도 함께 정리
        cur = conn.execute(
            "DELETE FROM match_detailed_history WHERE parent_match_id IS NOT NULL "
            "AND match_id IS NULL AND parent_match_id NOT IN "
            "(SELECT id FROM club_match_history)")
        orphans = cur.rowcount
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "ok", "deleted": deleted,
                    "deleted_detail": deleted_detail, "orphans": orphans,
                    "backup": os.path.basename(backup_path)})
