# database/__init__.py
# -*- coding: utf-8 -*-
# 원본 database.py를 대체하는 패키지. 기존 `from database import ...`
# 경로가 그대로 동작하도록 모든 공개 이름을 re-export하고, init_db()는
# 원래 실행 순서(스키마 -> 시드 -> 백필 -> 평문 비밀번호 마이그레이션)를 유지한다.
# 원본 init_db()는 DDL과 시드가 번갈아 나왔으나, 시드는 INSERT OR IGNORE로
# 이미 생성된 테이블에만 쓰고 다른 DDL/데이터에 의존하지 않으므로
# 스키마 전체 -> 시드 전체 순서로 묶어도 실행 결과가 동일하다.

from .connection import DB_PATH, get_db_connection, _safe_add_columns
from .identity import (
    STANDARD_HANDICAPS,
    get_next_standard_handicap,
    is_non_member_or_group_label,
    resolve_player_id,
    get_player_identity_bundle,
)
from .migrations import _backfill_player_ids_once, _ensure_player_is_active_column, _migrate_plaintext_passwords
from .schema import create_schema
from .seeds import seed_initial_data

__all__ = [
    "DB_PATH",
    "STANDARD_HANDICAPS",
    "get_db_connection",
    "get_next_standard_handicap",
    "get_player_identity_bundle",
    "init_db",
    "is_non_member_or_group_label",
    "resolve_player_id",
    "_safe_add_columns",
    "_backfill_player_ids_once",
    "_ensure_player_is_active_column",
    "_migrate_plaintext_passwords",
    "create_schema",
    "seed_initial_data",
]


def init_db():
    """시스템 운영에 필요한 모든 테이블 스키마 생성, 컬럼 마이그레이션, 트리거·인덱스 구축 및 고유 회원번호 매핑을 기동·복원 시 일괄 수행합니다."""
    conn = get_db_connection()
    cursor = conn.cursor()

    create_schema(cursor)
    seed_initial_data(cursor)
    _ensure_player_is_active_column(cursor)
    _backfill_player_ids_once(cursor)
    # 평문 비밀번호 마이그레이션: 로그인 해시 전용 전환 전에 기존 평문을 해시로 바꾼다.
    _migrate_plaintext_passwords(cursor)
    conn.commit()
    conn.close()
