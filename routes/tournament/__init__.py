# routes/tournament/__init__.py
# -*- coding: utf-8 -*-
# tournament_bp 블루프린트를 가장 먼저 정의하고 서브모듈을 import한다.
# 원 routes/tournament_routes.py의 공개 이름은 여기서 전량 re-export한다.

from flask import Blueprint

tournament_bp = Blueprint('tournament_bp', __name__)

from . import common, bracket, matches  # noqa: E402,F401
from .common import (  # noqa: E402
    _normalize_text,
    _extract_base_player_name,
    _no_cache_json,
    _resolve_round_label,
    _release_live_table_for_tournament,
)
from .bracket import get_data, generate_bracket, reset_data  # noqa: E402
from .matches import get_assigned_tournament_match, update_score  # noqa: E402

__all__ = [
    "tournament_bp",
    "_normalize_text", "_extract_base_player_name", "_no_cache_json",
    "_resolve_round_label", "_release_live_table_for_tournament",
    "get_data", "generate_bracket", "reset_data",
    "get_assigned_tournament_match", "update_score",
]
