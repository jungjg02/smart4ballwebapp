# routes/attendance/__init__.py
# -*- coding: utf-8 -*-
# routes/club_attendance_routes.py(956줄) + routes/club_attendance_helpers.py(395줄)를 분할한 패키지.
# club_bp는 routes/club_routes.py에 정의되어 있으며, 각 서브모듈에서 그대로 가져다 쓴다.
# 주의: club_routes.py가 _remove_receipt_file을 가져오는 시점(모듈 상단)에는 club_bp가
# 아직 정의되지 않았다. 그래서 라우트 서브모듈(attendance/attendance_ops/fee)은
# __init__에서 즉시 import하지 않고 __getattr__로 지연 로드한다. 라우트 등록은
# routes/club_attendance_routes.py shim이 서브모듈을 직접 import할 때 일어난다.
# 헬퍼(helpers.py)는 club_bp를 쓰지 않으므로 즉시 import해도 안전하다.
# (회비 장부 자동 등록 import는 원본 파일 말미와 같은 위치인 shim 말미로 이동했다.)
from .helpers import (  # noqa: F401
    KST,
    ALLOWED_RECEIPT_EXTS,
    VALID_LEDGER_PAYMENT_METHODS,
    VALID_LEDGER_EXPENSE_CATEGORIES,
    _legacy_receipts_migrated,
    _now_kst,
    _now_kst_str,
    _today_kst_str,
    _get_legacy_receipt_upload_dir,
    _migrate_legacy_receipts_once,
    _get_receipt_upload_dir,
    _save_receipt_file,
    _remove_receipt_file,
    _shift_year_month,
    _is_third_saturday_of_month,
    _ensure_attendance_and_fee_schema,
    _safe_item_int,
    _parse_ledger_items_payload,
    _replace_ledger_items,
    _get_ledger_items_map,
    _get_meeting_type_for_date,
    _get_meeting_note_for_date,
    _get_club_settings,
    _get_club_default_fee,
    _get_player_fee,
    _get_club_member_fees_map,
    _find_attendance_row,
)

__all__ = [
    'KST',
    'ALLOWED_RECEIPT_EXTS',
    'VALID_LEDGER_PAYMENT_METHODS',
    'VALID_LEDGER_EXPENSE_CATEGORIES',
    '_legacy_receipts_migrated',
    '_now_kst',
    '_now_kst_str',
    '_today_kst_str',
    '_get_legacy_receipt_upload_dir',
    '_migrate_legacy_receipts_once',
    '_get_receipt_upload_dir',
    '_save_receipt_file',
    '_remove_receipt_file',
    '_shift_year_month',
    '_is_third_saturday_of_month',
    '_ensure_attendance_and_fee_schema',
    '_safe_item_int',
    '_parse_ledger_items_payload',
    '_replace_ledger_items',
    '_get_ledger_items_map',
    '_get_meeting_type_for_date',
    '_get_meeting_note_for_date',
    '_get_club_settings',
    '_get_club_default_fee',
    '_get_player_fee',
    '_get_club_member_fees_map',
    '_find_attendance_row',
    '_norm_club_name',
    'get_club_attendance',
    'update_club_meeting_note',
    'toggle_club_meeting_type',
    'toggle_club_attendance_api',
    'update_club_attendance_status',
    'bulk_club_attendance_api',
    'update_club_attendance_fee',
    'bulk_update_club_attendance_fee',
    'update_club_default_fee',
    'update_club_member_fees',
]

# 라우트 핸들러는 club_bp가 필요한 서브모듈에 있으므로 지연 로드한다 (위 주의 참조).
_LAZY_ROUTE_NAMES = {
    '_norm_club_name': '.attendance',
    'get_club_attendance': '.attendance',
    'update_club_meeting_note': '.attendance',
    'toggle_club_meeting_type': '.attendance',
    'toggle_club_attendance_api': '.attendance_ops',
    'update_club_attendance_status': '.attendance_ops',
    'bulk_club_attendance_api': '.attendance_ops',
    'update_club_attendance_fee': '.fee',
    'bulk_update_club_attendance_fee': '.fee',
    'update_club_default_fee': '.fee',
    'update_club_member_fees': '.fee',
}


def __getattr__(name):
    """라우트 핸들러를 첫 접근 시점에 해당 서브모듈에서 가져온다 (PEP 562)."""
    if name in _LAZY_ROUTE_NAMES:
        import importlib
        module = importlib.import_module(_LAZY_ROUTE_NAMES[name], __name__)
        return getattr(module, name)
    raise AttributeError(f'module {__name__!r} has no attribute {name!r}')
