# routes/match/__init__.py
# -*- coding: utf-8 -*-
# match_bp 블루프린트를 가장 먼저 정의하고 서브모듈을 import한다
# (순환 import 방지: 기존 club_routes.py 끝부분 import 패턴과 동일).
# 원 routes/match_routes.py의 공개 이름은 여기서 전량 re-export한다.

from flask import Blueprint

match_bp = Blueprint('match_bp', __name__)

from . import common, live, history, history_edit, diagnostics_api  # noqa: E402,F401
from .common import _normalize_club_name, _parse_table_no, _validate_actor_scope  # noqa: E402
from .live import update_live_table, remote_adjust_live_table, get_live_tables, close_live_table  # noqa: E402
from .history import save_club_match, get_club_history, get_match_scorecard_detail, clear_club_history  # noqa: E402
from .history_edit import (  # noqa: E402
    update_club_history_item,
    delete_club_history_item,
    delete_selected_club_history,
)
from .diagnostics_api import run_system_diagnostics_api  # noqa: E402

__all__ = [
    "match_bp",
    "_normalize_club_name", "_parse_table_no", "_validate_actor_scope",
    "update_live_table", "remote_adjust_live_table", "get_live_tables", "close_live_table",
    "save_club_match", "get_club_history", "get_match_scorecard_detail",
    "update_club_history_item", "delete_club_history_item",
    "delete_selected_club_history", "clear_club_history",
    "run_system_diagnostics_api",
]
