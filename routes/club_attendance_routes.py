# routes/club_attendance_routes.py
# -*- coding: utf-8 -*-
# Shim: 실제 구현은 패키지로 이동. 기존 import 경로 유지용으로만 남김.
# 로직 없음 — 아래 re-export만 수행한다.
from routes.attendance.attendance import (  # noqa: F401
    _norm_club_name,
    get_club_attendance,
    update_club_meeting_note,
    toggle_club_meeting_type,
)

from routes.attendance.attendance_ops import (  # noqa: F401
    toggle_club_attendance_api,
    update_club_attendance_status,
    bulk_club_attendance_api,
)

from routes.attendance.fee import (  # noqa: F401
    update_club_attendance_fee,
    bulk_update_club_attendance_fee,
    update_club_default_fee,
    update_club_member_fees,
)

from routes.attendance.helpers import (  # noqa: F401
    _ensure_attendance_and_fee_schema,
    _get_meeting_type_for_date,
    _get_club_settings,
    _get_club_default_fee,
    _get_player_fee,
    _get_club_member_fees_map,
)

__all__ = [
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
    '_ensure_attendance_and_fee_schema',
    '_get_meeting_type_for_date',
    '_get_club_settings',
    '_get_club_default_fee',
    '_get_player_fee',
    '_get_club_member_fees_map',
]

# =========================================================================
# 2. 분할된 회비 정산 장부 라우트 모듈 자동 등록
# (원본 club_attendance_routes.py 말미와 동일. attendance/__init__.py가 라우트
# 서브모듈을 지연 로드하므로, 이 등록 import는 shim 말미에 둔다.)
# =========================================================================

try:
    from routes import club_fee_ledger_routes  # noqa: E402, F401
except ImportError:
    import club_fee_ledger_routes  # noqa: E402, F401
