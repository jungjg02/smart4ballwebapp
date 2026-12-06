# services/match/__init__.py
# -*- coding: utf-8 -*-
# (services/match_service.py에서 분할 · 로직 변경 없음)

# services/match 패키지 공개 인터페이스 (기존 services.match_service와 동일)
from .analytics import get_player_analytics, get_player_detailed_analytics
from .head_to_head import get_head_to_head_analytics
from .play_style import _build_player_play_style
from .record import save_detailed_match_record
from .utils import (
    KST,
    _build_duration_and_trend_stats,
    _build_match_highlight_summary,
    _ensure_match_history_columns,
    _is_same_player_slot,
    _normalize_inning_array,
    _resolve_multi_match_meta,
)

__all__ = [
    'KST',
    'get_head_to_head_analytics',
    'get_player_analytics',
    'get_player_detailed_analytics',
    'save_detailed_match_record',
    '_build_duration_and_trend_stats',
    '_build_match_highlight_summary',
    '_build_player_play_style',
    '_ensure_match_history_columns',
    '_is_same_player_slot',
    '_normalize_inning_array',
    '_resolve_multi_match_meta',
]
