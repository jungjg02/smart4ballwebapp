# routes/player_routes.py
# -*- coding: utf-8 -*-
# Shim: routes/player/ 패키지로 이동됨. 기존 import 경로가 그대로 동작하도록 re-export만 한다.

from routes.player import (
    player_bp,
    _anchor_legacy_null_ids_before_rename,
    get_players,
    add_player,
    update_player,
    delete_player,
    player_analytics,
    head_to_head,
    get_handicap_history_route,
    get_name_history_route,
    promote,
    revert_handicap,
    clear_handicap_history,
)

__all__ = [
    "player_bp",
    "_anchor_legacy_null_ids_before_rename",
    "get_players", "add_player", "update_player", "delete_player",
    "player_analytics", "head_to_head",
    "get_handicap_history_route", "get_name_history_route",
    "promote", "revert_handicap", "clear_handicap_history",
]
