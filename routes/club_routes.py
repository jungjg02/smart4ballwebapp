# routes/club_routes.py
# -*- coding: utf-8 -*-
"""하위 호환 shim — routes/club_routes.py가 routes/club/ 패키지로 분할됨.

기존 import 경로(`from routes.club_routes import club_bp` 등)가 그대로
동작하도록 모든 공개 이름을 재노출한다. 로직은 routes/club/* 에 있다.
"""

from routes.club import club_bp

from routes.club.core import (  # noqa: F401
    get_clubs,
    verify_club_password,
    add_club,
    update_club,
    delete_club,
)
from routes.club.table_users import (  # noqa: F401
    get_table_users,
    add_table_user,
    update_table_user,
    delete_table_user,
    force_terminate_table_user,
    bulk_logout_idle_tables,
)
from routes.club.special_users import (  # noqa: F401
    get_special_users,
    add_special_user,
    update_special_user,
    delete_special_user,
    tv_monitor_view,
)
from routes.club.rankings import (  # noqa: F401
    _build_club_player_lookup,
    get_club_rankings,
)
from routes.club.tv_board import get_club_tv_board  # noqa: F401

# =========================================================================
# 5. 분할된 하위 라우트 모듈 등록 및 공용 헬퍼 재노출
# =========================================================================

try:
    from routes.club_attendance_routes import (  # noqa: E402, F401
        _ensure_attendance_and_fee_schema,
        _get_meeting_type_for_date,
        _get_club_settings,
        _get_club_default_fee,
        _get_player_fee,
        _get_club_member_fees_map,
    )
    from routes.club_backup_routes import (  # noqa: E402, F401
        ensure_daily_auto_backup,
        _get_auto_backup_settings,
        _build_full_backup_zip_bytes,
    )
except ImportError:
    from club_attendance_routes import (  # noqa: E402, F401
        _ensure_attendance_and_fee_schema,
        _get_meeting_type_for_date,
        _get_club_settings,
        _get_club_default_fee,
        _get_player_fee,
        _get_club_member_fees_map,
    )
    from club_backup_routes import (  # noqa: E402, F401
        ensure_daily_auto_backup,
        _get_auto_backup_settings,
        _build_full_backup_zip_bytes,
    )
__all__ = [
    "club_bp",
    "_build_club_player_lookup",
    "get_clubs",
    "verify_club_password",
    "add_club",
    "update_club",
    "delete_club",
    "get_table_users",
    "add_table_user",
    "update_table_user",
    "delete_table_user",
    "force_terminate_table_user",
    "bulk_logout_idle_tables",
    "get_special_users",
    "add_special_user",
    "update_special_user",
    "delete_special_user",
    "tv_monitor_view",
    "get_club_rankings",
    "get_club_tv_board",
    "_ensure_attendance_and_fee_schema",
    "_get_meeting_type_for_date",
    "_get_club_settings",
    "_get_club_default_fee",
    "_get_player_fee",
    "_get_club_member_fees_map",
    "ensure_daily_auto_backup",
    "_get_auto_backup_settings",
    "_build_full_backup_zip_bytes",
]
