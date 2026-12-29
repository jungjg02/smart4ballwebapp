# routes/attendance/helpers.py
# -*- coding: utf-8 -*-

import os
import re
import json
import uuid
import shutil
import sqlite3
from datetime import datetime, timedelta, timezone
from database import resolve_player_id

KST = timezone(timedelta(hours=9))
ALLOWED_RECEIPT_EXTS = {'.jpg', '.jpeg', '.jfif', '.png', '.gif', '.webp', '.heic', '.heif', '.bmp'}
# 영수증/후원 사진 1개 파일 최대 용량 (10MB). 초과 파일은 저장하지 않는다.
MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024

# 확장자 -> 허용되는 실제 파일 형식(매직 바이트 판정 결과).
# .heic/.heif는 같은 ISO-BMFF 계열이라 브랜드 표기가 서로 엇갈리는 파일이
# 흔하므로 두 확장자 모두 양쪽 브랜드를 허용한다.
_RECEIPT_EXT_KINDS = {
    '.jpg': {'jpeg'},
    '.jpeg': {'jpeg'},
    '.jfif': {'jpeg'},
    '.png': {'png'},
    '.gif': {'gif'},
    '.webp': {'webp'},
    '.bmp': {'bmp'},
    '.heic': {'heic', 'heif'},
    '.heif': {'heic', 'heif'},
}
_RECEIPT_KIND_MIMES = {
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'gif': 'image/gif',
    'webp': 'image/webp',
    'bmp': 'image/bmp',
    'heic': 'image/heic',
    'heif': 'image/heif',
}
_RECEIPT_KIND_CANONICAL_EXTS = {
    'jpeg': '.jpg',
    'png': '.png',
    'gif': '.gif',
    'webp': '.webp',
    'bmp': '.bmp',
    'heic': '.heic',
    'heif': '.heif',
}
_HEIC_BRANDS = {b'heic', b'heix', b'heim', b'heis', b'hevc', b'hevx', b'hevm', b'hevs'}
_HEIF_BRANDS = {b'mif1', b'mif2', b'msf1'}


def _detect_receipt_image_kind(header):
    """파일 앞부분 바이트(매직 바이트)로 실제 이미지 형식을 판정합니다.

    허용 형식(JPEG/PNG/GIF/WEBP/BMP/HEIC/HEIF)이 아니면 None을 반환합니다.
    확장자·클라이언트 MIME은 신뢰하지 않으므로 호출측에서 이 결과와 대조합니다.
    (PDF는 현재 허용 형식이 아니므로 여기서도 거부됩니다.)
    """
    data = bytes(header or b'')
    if len(data) >= 3 and data[:3] == b'\xff\xd8\xff':
        return 'jpeg'
    if len(data) >= 8 and data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'png'
    if len(data) >= 13 and data[:6] in (b'GIF87a', b'GIF89a'):
        # 논리 화면 너비/높이가 0인 가짜 헤더는 거부
        if int.from_bytes(data[6:8], 'little') > 0 and int.from_bytes(data[8:10], 'little') > 0:
            return 'gif'
        return None
    if len(data) >= 16 and data[:4] == b'RIFF' and data[8:12] == b'WEBP' \
            and data[12:16] in (b'VP8 ', b'VP8L', b'VP8X'):
        return 'webp'
    if len(data) >= 26 and data[:2] == b'BM' and data[6:10] == b'\x00\x00\x00\x00' \
            and int.from_bytes(data[14:18], 'little') in (12, 16, 40, 52, 56, 64, 108, 124):
        return 'bmp'
    if len(data) >= 16 and data[4:8] == b'ftyp':
        box_size = int.from_bytes(data[0:4], 'big')
        if 16 <= box_size <= 1024:
            brands = [data[8:12]]
            # compatible_brands (major_brand·minor_version 뒤 4바이트 단위)
            for off in range(16, min(box_size, len(data)) - 3, 4):
                brands.append(data[off:off + 4])
            if any(b in _HEIC_BRANDS for b in brands):
                return 'heic'
            if any(b in _HEIF_BRANDS for b in brands):
                return 'heif'
        return None
    return None


def _validate_receipt_image_header(header, ext=''):
    """매직 바이트와 확장자(있을 경우)가 일치하는지 검증하고 (형식, MIME, 대표 확장자)를 반환합니다."""
    kind = _detect_receipt_image_kind(header)
    if kind is None:
        raise ValueError(
            "지원하지 않는 이미지 형식입니다. (JPG, JFIF, PNG, WEBP, GIF, BMP, HEIC, HEIF 가능)"
        )
    clean_ext = str(ext or '').strip().lower()
    if clean_ext and kind not in _RECEIPT_EXT_KINDS.get(clean_ext, set()):
        raise ValueError("파일 확장자와 실제 이미지 형식이 일치하지 않습니다.")
    return kind, _RECEIPT_KIND_MIMES[kind], _RECEIPT_KIND_CANONICAL_EXTS[kind]


VALID_LEDGER_PAYMENT_METHODS = ('transfer', 'card', 'cash')
VALID_LEDGER_EXPENSE_CATEGORIES = (
    '구장비',
    '식대/간식',
    '음료/주류',
    '대회/상품비',
    '경조사비',
    '비품/소모품',
    '기타지출',
)

_legacy_receipts_migrated = False


def _now_kst():
    """한국 표준시(KST, UTC+9) 기준 현재 datetime 객체를 반환합니다."""
    return datetime.now(KST)


def _now_kst_str():
    """한국 표준시(KST) 기준 'YYYY-MM-DD HH:MM:SS' 문자열을 반환합니다."""
    return _now_kst().strftime('%Y-%m-%d %H:%M:%S')


def _today_kst_str():
    """한국 표준시(KST) 기준 'YYYY-MM-DD' 문자열을 반환합니다."""
    return _now_kst().strftime('%Y-%m-%d')


def _get_legacy_receipt_upload_dir():
    """구버전 영수증 저장 폴더(static/uploads/receipts) 절대 경로를 반환합니다."""
    # 주의: 이 파일이 routes/attendance/helpers.py로 이동하면서 한 단계 깊어졌으므로
    # 원래 routes/club_attendance_helpers.py에서와 같은 프로젝트 루트를 얻으려면 dirname을 한 번 더 적용한다.
    project_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.path.join(project_root, 'static', 'uploads', 'receipts')


def _migrate_legacy_receipts_once(upload_dir):
    """구버전 static/uploads/receipts/의 영수증 파일을 정적 경로 외부(uploads/receipts/)로 자동 이관합니다."""
    global _legacy_receipts_migrated
    if _legacy_receipts_migrated:
        return
    _legacy_receipts_migrated = True

    legacy_dir = _get_legacy_receipt_upload_dir()
    if not os.path.isdir(legacy_dir):
        return

    try:
        for fname in os.listdir(legacy_dir):
            src_path = os.path.join(legacy_dir, fname)
            if not os.path.isfile(src_path):
                continue
            dst_path = os.path.join(upload_dir, fname)
            try:
                if not os.path.exists(dst_path):
                    shutil.move(src_path, dst_path)
                else:
                    os.remove(src_path)
            except OSError:
                pass
    except OSError:
        pass


def _get_receipt_upload_dir():
    """영수증 사진 저장 폴더(uploads/receipts · static 외부 보호 경로)를 생성·보장하고 절대 경로를 반환합니다."""
    # 주의: 위 _get_legacy_receipt_upload_dir과 같은 이유로 dirname을 한 번 더 적용한다.
    project_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    upload_dir = os.path.join(project_root, 'uploads', 'receipts')
    os.makedirs(upload_dir, exist_ok=True)
    _migrate_legacy_receipts_once(upload_dir)
    return upload_dir


def _save_receipt_file(file_storage):
    """업로드된 영수증 이미지를 검증 후 고유 파일명으로 저장하고 파일명을 반환합니다.

    검증: 확장자 허용 목록 + 파일당 10MB 상한 + 매직 바이트와 확장자 일치.
    크기 상한을 넘는 파일은 끝까지 읽지 않고 상한+1바이트까지만 읽어 거부합니다.
    """
    if not file_storage or not getattr(file_storage, 'filename', ''):
        return ''

    raw_filename = str(file_storage.filename).strip()
    _, ext = os.path.splitext(raw_filename.lower())
    if not ext:
        ext = '.jpg'
    if ext not in ALLOWED_RECEIPT_EXTS:
        raise ValueError(
            "지원하지 않는 이미지 형식입니다. (JPG, JFIF, PNG, WEBP, GIF, BMP, HEIC, HEIF 가능)"
        )

    stream = getattr(file_storage, 'stream', None) or file_storage
    try:
        stream.seek(0)
    except (AttributeError, OSError, ValueError):
        pass
    chunks = []
    total = 0
    while total <= MAX_RECEIPT_FILE_BYTES:
        chunk = stream.read(min(64 * 1024, MAX_RECEIPT_FILE_BYTES + 1 - total))
        if not chunk:
            break
        chunks.append(chunk)
        total += len(chunk)
    if total > MAX_RECEIPT_FILE_BYTES:
        raise ValueError("영수증 이미지 크기가 너무 큽니다. (파일당 최대 10MB)")
    data = b''.join(chunks)
    if not data:
        raise ValueError("영수증 이미지 파일이 비어 있습니다.")
    # 확장자와 실제 내용(매직 바이트)이 다르면 거부 (예: 실행 파일을 .jpg로 위장)
    _validate_receipt_image_header(data[:1024], ext)

    ts_prefix = _now_kst().strftime('%Y%m%d_%H%M%S')
    unique_tag = uuid.uuid4().hex[:8]
    saved_filename = f"receipt_{ts_prefix}_{unique_tag}{ext}"
    save_path = os.path.join(_get_receipt_upload_dir(), saved_filename)
    with open(save_path, 'wb') as out_f:
        out_f.write(data)
    return saved_filename


def _remove_receipt_file(filename):
    """저장된 영수증 이미지 파일을 디스크(신규 보호 경로 및 구버전 경로)에서 안전하게 삭제합니다."""
    clean_name = os.path.basename((filename or '').strip())
    if not clean_name:
        return
    for target_dir in (_get_receipt_upload_dir(), _get_legacy_receipt_upload_dir()):
        target_path = os.path.join(target_dir, clean_name)
        if os.path.isfile(target_path):
            try:
                os.remove(target_path)
            except OSError:
                pass


def _shift_year_month(ym_str, delta_months):
    """YYYY-MM 문자열에서 delta_months만큼 이동한 YYYY-MM 문자열을 반환합니다."""
    try:
        y, m = map(int, str(ym_str)[:7].split('-'))
        total_m = (y * 12 + (m - 1)) + int(delta_months)
        ny, nm = divmod(total_m, 12)
        return f"{ny:04d}-{nm + 1:02d}"
    except Exception:
        return _now_kst().strftime('%Y-%m')


def _is_third_saturday_of_month(date_str):
    """해당 일자(YYYY-MM-DD)가 매월 3째주 토요일(토요일이면서 15일~21일 사이)인지 판별합니다."""
    try:
        dt = datetime.strptime(str(date_str)[:10], '%Y-%m-%d')
        return dt.weekday() == 5 and 15 <= dt.day <= 21
    except Exception:
        return False


def _ensure_attendance_and_fee_schema(conn):
    """스키마 생성·마이그레이션 및 초기 데이터 보정은 서버 기동·복원 시 database.init_db()에서 일괄 수행합니다. (하위 모듈 호환용 유지)"""
    return None


def _safe_item_int(val, default_val=0):
    if val is None or isinstance(val, bool):
        return default_val
    if isinstance(val, (int, float)):
        return int(round(val))
    cleaned = re.sub(r'[^\d-]', '', str(val).strip())
    if not cleaned or cleaned == '-':
        return default_val
    try:
        return int(cleaned)
    except (ValueError, TypeError):
        return default_val


def _parse_ledger_items_payload(raw_items_or_json, fallback_category='기타지출'):
    """클라이언트가 전달한 items(리스트 또는 JSON 문자열)를 정규화된 품목 딕셔너리 리스트로 변환합니다."""
    if raw_items_or_json is None:
        return []

    parsed = raw_items_or_json
    if isinstance(raw_items_or_json, str):
        stripped = raw_items_or_json.strip()
        if not stripped:
            return []
        try:
            parsed = json.loads(stripped)
        except Exception:
            return []

    if not isinstance(parsed, list):
        return []

    clean_fallback = str(fallback_category or '기타지출').strip() or '기타지출'
    items = []
    for idx, entry in enumerate(parsed[:100]):
        if not isinstance(entry, dict):
            continue
        name = str(entry.get('item_name') or entry.get('name') or '').strip()[:80]
        if not name:
            continue
        qty = _safe_item_int(entry.get('quantity'), 1)
        if qty == 0:
            qty = 1
        unit_price = _safe_item_int(entry.get('unit_price'), 0)
        amount = _safe_item_int(entry.get('amount'), 0)

        if amount == 0 and unit_price != 0:
            amount = unit_price * qty
        elif unit_price == 0 and amount != 0 and qty > 0:
            unit_price = int(round(amount / qty))

        cat = str(entry.get('category') or clean_fallback).strip() or clean_fallback
        items.append({
            'item_name': name,
            'quantity': qty,
            'unit_price': unit_price,
            'amount': amount,
            'category': cat[:30],
            'sort_order': idx,
        })

    return items


def _replace_ledger_items(conn, ledger_id, club_name, raw_items_or_json, fallback_category='기타지출'):
    """특정 장부(ledger_id)의 영수증 세부 품목 목록을 원자적으로 교체 저장하고 저장된 품목 리스트를 반환합니다."""
    items = _parse_ledger_items_payload(raw_items_or_json, fallback_category=fallback_category)
    conn.execute("DELETE FROM club_fee_ledger_items WHERE ledger_id = ?", (int(ledger_id),))

    if items:
        now_ts = _now_kst_str()
        rows_to_insert = [
            (
                int(ledger_id),
                club_name,
                it['item_name'],
                it['quantity'],
                it['unit_price'],
                it['amount'],
                it['category'],
                it['sort_order'],
                now_ts,
            )
            for it in items
        ]
        conn.executemany('''
            INSERT INTO club_fee_ledger_items (
                ledger_id, club_name, item_name, quantity, unit_price, amount, category, sort_order, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', rows_to_insert)

    return items


def _get_ledger_items_map(conn, ledger_ids):
    """주어진 장부 ID 목록에 연결된 세부 품목들을 {ledger_id: [item_dict, ...]} 형태로 일괄 조회합니다."""
    clean_ids = sorted({int(x) for x in (ledger_ids or []) if x is not None})
    if not clean_ids:
        return {}

    placeholders = ','.join(['?'] * len(clean_ids))
    try:
        rows = conn.execute(
            f'''SELECT id, ledger_id, item_name, quantity, unit_price, amount, category, sort_order
                FROM club_fee_ledger_items
                WHERE ledger_id IN ({placeholders})
                ORDER BY ledger_id ASC, sort_order ASC, id ASC''',
            clean_ids
        ).fetchall()
    except sqlite3.OperationalError:
        return {}

    items_map = {}
    for r in rows:
        lid = int(r['ledger_id'])
        items_map.setdefault(lid, []).append({
            'id': int(r['id']),
            'ledger_id': lid,
            'item_name': r['item_name'],
            'quantity': int(r['quantity'] or 1),
            'unit_price': int(r['unit_price'] or 0),
            'amount': int(r['amount'] or 0),
            'category': r['category'] or '기타지출',
            'sort_order': int(r['sort_order'] or 0),
        })
    return items_map


def _get_meeting_type_for_date(conn, club_name, date_str):
    """해당 일자가 정기모임(True, 회비 징수)인지 일반모임(False, 회비 미징수)인지 반환합니다.
    전환(지정) 기록이 없으면 일반모임(False)입니다. 3째주 토요일 자동 지정은 없습니다."""
    row = conn.execute(
        "SELECT is_regular FROM club_meeting_dates WHERE club_name = ? AND meeting_date = ?",
        (club_name, date_str)
    ).fetchone()
    if row is not None:
        return bool(int(row['is_regular']))
    return False


def _get_fee_collect_for_date(conn, club_name, date_str):
    """해당 일자에 회비를 걷는지 반환합니다. 지정 기록이 없으면 정기모임 여부와 같습니다.
    번개(일반모임)라도 fee_collect를 켜면 회비·물품후원을 기록할 수 있습니다."""
    row = conn.execute(
        "SELECT is_regular, fee_collect FROM club_meeting_dates WHERE club_name = ? AND meeting_date = ?",
        (club_name, date_str)
    ).fetchone()
    if row is None:
        return False
    if row['fee_collect'] is not None:
        return bool(int(row['fee_collect']))
    return bool(int(row['is_regular']))


def _get_meeting_note_for_date(conn, club_name, date_str):
    """해당 일자에 기록된 모임이름·간단메모 문자열을 반환합니다."""
    row = conn.execute(
        "SELECT COALESCE(meeting_note, '') AS meeting_note FROM club_meeting_dates WHERE club_name = ? AND meeting_date = ?",
        (club_name, date_str)
    ).fetchone()
    return str(row['meeting_note'] or '').strip() if row is not None else ''


def _get_club_settings(conn, club_name):
    """동호회의 기본 회비, 출석 관리 ON/OFF, 회비 관리 ON/OFF 설정을 조회합니다."""
    row = conn.execute(
        "SELECT default_fee, COALESCE(attendance_enabled, 1) AS attendance_enabled, COALESCE(fee_enabled, 1) AS fee_enabled FROM clubs WHERE name = ?",
        (club_name,)
    ).fetchone()
    if row:
        default_fee = int(row['default_fee']) if row['default_fee'] is not None else 10000
        att_enabled = bool(int(row['attendance_enabled']) if row['attendance_enabled'] is not None else 1)
        fee_enabled = bool(int(row['fee_enabled']) if row['fee_enabled'] is not None else 1)
        return default_fee, att_enabled, fee_enabled
    return 10000, True, True


def _get_club_default_fee(conn, club_name):
    """동호회에 설정된 기본 정기모임 회비를 조회합니다."""
    default_fee, _, _ = _get_club_settings(conn, club_name)
    return default_fee


def _get_player_fee_info(conn, club_name, player_name, club_default_fee=None, player_id=None):
    """회원의 본인 1인 회비와 회비면제 체크 상태를 반환합니다.

    면제는 금액 0원이 아니라 players.fee_exempt 별도 상태이며, 면제 회원의
    본인 회비는 동호회 기본 회비가 바뀌어도 0원을 유지합니다.
    반환: (본인 1인 회비, 면제 여부, 개인 지정 회비 원값 또는 None)
    """
    if club_default_fee is None:
        club_default_fee = _get_club_default_fee(conn, club_name)

    row = None
    if player_id is not None:
        row = conn.execute(
            "SELECT default_fee, COALESCE(fee_exempt, 0) AS fee_exempt FROM players WHERE id = ? AND club = ?",
            (player_id, club_name)
        ).fetchone()
    if not row and player_name:
        row = conn.execute(
            "SELECT default_fee, COALESCE(fee_exempt, 0) AS fee_exempt FROM players WHERE club = ? AND name = ?",
            (club_name, player_name)
        ).fetchone()

    if row:
        exempt = bool(int(row['fee_exempt'] or 0))
        custom_fee = int(row['default_fee']) if row['default_fee'] is not None else None
        if exempt:
            return 0, True, custom_fee
        if custom_fee is not None:
            return custom_fee, False, custom_fee
    return int(club_default_fee), False, None


def _get_player_fee(conn, club_name, player_name, club_default_fee=None, player_id=None):
    """해당 회원의 본인 1인 회비를 반환합니다. 회비면제 회원은 0원입니다."""
    unit_fee, _, _ = _get_player_fee_info(
        conn, club_name, player_name, club_default_fee, player_id=player_id
    )
    return unit_fee


def _is_player_fee_exempt(conn, club_name, player_name, player_id=None):
    """회비면제 체크 여부를 반환합니다."""
    _, exempt, _ = _get_player_fee_info(conn, club_name, player_name, 0, player_id=player_id)
    return exempt


def _calc_attendance_fee(conn, club_name, player_name, club_default_fee, player_id=None, plus_count=0):
    """출석 1건(본인+동반)의 기본 부과 금액을 계산합니다.

    - 일반 회원: 본인 1인 회비(개인 지정 또는 동호회 기본) x (1+동반)
    - 면제 회원: 본인분 0원 + 동반자분만 동호회 기본 회비 x 동반 인원
    """
    plus_cnt = max(0, int(plus_count or 0))
    unit_fee, exempt, _ = _get_player_fee_info(
        conn, club_name, player_name, club_default_fee, player_id=player_id
    )
    if exempt:
        return int(club_default_fee) * plus_cnt
    return unit_fee * (1 + plus_cnt)


def _get_club_member_exemptions_map(conn, club_name):
    """동호회 소속 회원별 회비면제 체크 상태를 {이름: bool}로 조회합니다."""
    rows = conn.execute(
        "SELECT name, COALESCE(fee_exempt, 0) AS fee_exempt FROM players "
        "WHERE club = ? AND COALESCE(is_active, 1) = 1 ORDER BY name ASC",
        (club_name,)
    ).fetchall()
    return {r['name']: bool(int(r['fee_exempt'] or 0)) for r in rows}


def _get_club_member_fees_map(conn, club_name, club_default_fee):
    """동호회 소속 회원별 1인 기준 적용 회비 및 개별 지정 원값을 조회합니다.
    탈퇴자(is_active=0)는 신규 출석·회비 대상에서 제외한다."""
    rows = conn.execute(
        "SELECT id, name, default_fee, COALESCE(fee_exempt, 0) AS fee_exempt FROM players "
        "WHERE club = ? AND COALESCE(is_active, 1) = 1 ORDER BY name ASC",
        (club_name,)
    ).fetchall()

    member_fees = {}
    member_custom_fees = {}
    for r in rows:
        p_name = r['name']
        raw_fee = r['default_fee']
        # member_fees는 본인 1인 적용 회비(면제 회원은 0원),
        # member_custom_fees는 개인 지정 금액 원값(면제 여부와 별개로 보존)
        member_custom_fees[p_name] = int(raw_fee) if raw_fee is not None else None
        if int(r['fee_exempt'] or 0):
            member_fees[p_name] = 0
        elif raw_fee is not None:
            member_fees[p_name] = int(raw_fee)
        else:
            member_fees[p_name] = int(club_default_fee)

    return member_fees, member_custom_fees


def _find_attendance_row(conn, club_name, attendance_date, player_name='', explicit_pid=None):
    """
    특정 일자 출석 레코드를 조회합니다.
    - 1순위: 정확한 당시 이름(player_name) 일치 레코드 (과거 기록 조작 시)
    - 2순위: 고유 회원번호(player_id) 일치 레코드 (개명 후 새 이름/고유번호로 과거 날짜 조작 시 중복 방지)
    """
    select_sql = '''
        SELECT id, player_id, player_name,
               COALESCE(attendance_status, 'attended') AS attendance_status,
               COALESCE(plus_count, 0) AS plus_count,
               COALESCE(fee_paid, 0) AS fee_paid,
               COALESCE(fee_amount, 0) AS fee_amount,
               COALESCE(payment_method, '') AS payment_method,
               COALESCE(paid_date, '') AS paid_date,
               COALESCE(bank_name, '') AS bank_name,
               COALESCE(payment_memo, '') AS payment_memo
        FROM club_attendance
        WHERE club_name = ? AND attendance_date = ?
    '''
    clean_name = str(player_name or '').strip()
    if clean_name:
        row = conn.execute(
            f"{select_sql} AND player_name = ? LIMIT 1",
            (club_name, attendance_date, clean_name)
        ).fetchone()
        if row:
            return row

    pid = resolve_player_id(conn, clean_name, club_name=club_name, explicit_id=explicit_pid, allow_history_lookup=False)
    if pid is not None:
        row = conn.execute(
            f"{select_sql} AND player_id = ? LIMIT 1",
            (club_name, attendance_date, pid)
        ).fetchone()
        if row:
            return row

    return None
