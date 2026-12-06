# database/connection.py
# -*- coding: utf-8 -*-
# 원본 database.py에서 분할. DB 연결 + 컬럼 보강 유틸.

import sqlite3
import os

# SQLite 데이터베이스 파일 경로
# (프로젝트 루트 기준. ADAPTED: 원본은 os.path.dirname(__file__)였으나,
# 이 모듈은 database/ 하위에 있어 한 단계 더 올라가야 원본과 동일한 경로가 된다.)
# os.path.dirname(__file__)였으나, 이 모듈은 database/ 하위에 있어 한 단계
# 더 올라가야 원본과 동일한 경로가 된다.)
DB_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'billiards.db')


def get_db_connection():
    """SQLite DB 연결 객체를 생성하고 반환합니다. (timeout 15초 + WAL 모드 + busy_timeout)"""
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL;')
    conn.execute('PRAGMA busy_timeout=15000;')
    return conn


def _safe_add_columns(cursor, table_name, columns):
    """구버전 DB 호환을 위해 누락된 컬럼을 서버 기동·복원 시 안전하게 추가합니다."""
    for col, dtype in columns:
        try:
            cursor.execute(f"ALTER TABLE {table_name} ADD COLUMN {col} {dtype}")
        except sqlite3.OperationalError:
            pass
