# routes/auth/__init__.py
# -*- coding: utf-8 -*-
# routes/auth_routes.py(941줄)를 기능별 모듈로 분할한 패키지.
# 블루프린트를 가장 먼저 정의하고 서브모듈을 import한다 (순환 import 방지).
from flask import Blueprint

auth_bp = Blueprint('auth_bp', __name__)

from .tokens import (  # noqa: F401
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

from .login import (  # noqa: F401
    system_login,
    check_session,
    system_logout,
)

from .admin import (  # noqa: F401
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
