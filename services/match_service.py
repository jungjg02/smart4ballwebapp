# services/match_service.py
# -*- coding: utf-8 -*-
# 하위 호환성 shim: 실제 구현은 services/match/ 패키지로 이동했습니다.
# 기존 `from services.match_service import ...` 경로는 그대로 동작합니다.

from services.match import (
    KST,
    _build_duration_and_trend_stats,
    _build_match_highlight_summary,
    _build_player_play_style,
    _ensure_match_history_columns,
    _is_same_player_slot,
    _normalize_inning_array,
    _resolve_multi_match_meta,
    get_head_to_head_analytics,
    get_player_analytics,
    get_player_detailed_analytics,
    save_detailed_match_record,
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
