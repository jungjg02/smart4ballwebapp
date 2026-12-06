# routes/player/__init__.py
# -*- coding: utf-8 -*-
# player_bp 블루프린트를 가장 먼저 정의하고 서브모듈을 import한다.
# 원 routes/player_routes.py의 공개 이름은 여기서 전량 re-export한다.

from flask import Blueprint

player_bp = Blueprint('player_bp', __name__)

from . import common, crud, analytics, handicap  # noqa: E402,F401
from .common import _anchor_legacy_null_ids_before_rename  # noqa: E402
from .crud import get_players, add_player, update_player, delete_player  # noqa: E402
from .analytics import player_analytics, head_to_head  # noqa: E402
from .handicap import (  # noqa: E402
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
