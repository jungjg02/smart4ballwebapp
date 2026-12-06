# routes/tournament_routes.py
# -*- coding: utf-8 -*-
# Shim: routes/tournament/ 패키지로 이동됨. 기존 import 경로가 그대로 동작하도록 re-export만 한다.

from routes.tournament import (
    tournament_bp,
    _normalize_text,
    _extract_base_player_name,
    _no_cache_json,
    _resolve_round_label,
    _release_live_table_for_tournament,
    get_data,
    generate_bracket,
    reset_data,
    get_assigned_tournament_match,
    update_score,
)

__all__ = [
    "tournament_bp",
    "_normalize_text", "_extract_base_player_name", "_no_cache_json",
    "_resolve_round_label", "_release_live_table_for_tournament",
    "get_data", "generate_bracket", "reset_data",
    "get_assigned_tournament_match", "update_score",
]
