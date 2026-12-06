# routes/auth_routes.py
# -*- coding: utf-8 -*-
# Shim: 실제 구현은 패키지로 이동. 기존 import 경로 유지용으로만 남김.
# 로직 없음 — 아래 re-export만 수행한다.
from routes.auth import (  # noqa: F401
    auth_bp,
)

from routes.auth.tokens import (  # noqa: F401
    ADMIN_SESSION_TTL_HOURS,
    LOGIN_MAX_ATTEMPTS,
    LOGIN_LOCKOUT_SECONDS,
    _normalize_club_str,
    _get_client_ip,
    _check_login_rate_limit,
    _record_login_failure,
    _clear_login_failure,
    create_admin_session_token,
    revoke_admin_session_token,
    extract_admin_token,
    get_request_auth_context,
    get_table_user_auth_context,
    is_valid_table_user_request,
    is_valid_admin_request,
    is_authorized_for_club,
    admin_required,
    club_or_admin_required,
    table_or_club_or_admin_required,
    _is_table_duplicate_login_allowed,
)

from routes.auth.login import (  # noqa: F401
    system_login,
    check_session,
    system_logout,
)

from routes.auth.admin import (  # noqa: F401
    list_system_admins,
    delete_system_admin,
    update_system_admin,
    handle_system_config,
    reset_all_data,
    backup_db,
    restore_db,
)

__all__ = [
    'auth_bp',
    'ADMIN_SESSION_TTL_HOURS',
    'LOGIN_MAX_ATTEMPTS',
    'LOGIN_LOCKOUT_SECONDS',
    '_normalize_club_str',
    '_get_client_ip',
    '_check_login_rate_limit',
    '_record_login_failure',
    '_clear_login_failure',
    'create_admin_session_token',
    'revoke_admin_session_token',
    'extract_admin_token',
    'get_request_auth_context',
    'get_table_user_auth_context',
    'is_valid_table_user_request',
    'is_valid_admin_request',
    'is_authorized_for_club',
    'admin_required',
    'club_or_admin_required',
    'table_or_club_or_admin_required',
    '_is_table_duplicate_login_allowed',
    'system_login',
    'check_session',
    'system_logout',
    'list_system_admins',
    'delete_system_admin',
    'update_system_admin',
    'handle_system_config',
    'reset_all_data',
    'backup_db',
    'restore_db',
]
