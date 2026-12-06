# routes/match_routes.py
# -*- coding: utf-8 -*-
# Shim: routes/match/ 패키지로 이동됨. 기존 import 경로
# (from routes.match_routes import match_bp 등)가 그대로 동작하도록 re-export만 한다.

from routes.match import (
    match_bp,
    _normalize_club_name,
    _parse_table_no,
    _validate_actor_scope,
    update_live_table,
    remote_adjust_live_table,
    get_live_tables,
    close_live_table,
    save_club_match,
    get_club_history,
    get_match_scorecard_detail,
    update_club_history_item,
    delete_club_history_item,
    delete_selected_club_history,
    clear_club_history,
    run_system_diagnostics_api,
)

__all__ = [
    "match_bp",
    "_normalize_club_name", "_parse_table_no", "_validate_actor_scope",
    "update_live_table", "remote_adjust_live_table", "get_live_tables", "close_live_table",
    "save_club_match", "get_club_history", "get_match_scorecard_detail",
    "update_club_history_item", "delete_club_history_item",
    "delete_selected_club_history", "clear_club_history",
    "run_system_diagnostics_api",
]
