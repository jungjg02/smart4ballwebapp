#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
기존 billiards.db에 UTC(또는 구 시간대)로 저장된 시각을 한국 표준시(KST)로 일괄 보정하는 1회용 스크립트
사용법:
  1) 미리보기(실제 변경 안 함): python3 fix_db_kst.py
  2) 실제 적용(자동 백업 포함): python3 fix_db_kst.py --apply
  3) 기준 시각 이전 데이터만 보정(이미 KST로 저장된 최신 경기 제외 시):
     python3 fix_db_kst.py --apply --before "2026-11-28 12:00:00"
  4) 수지/이름 이력이 태평양시각(PST -17시간 등)으로 찍힌 경우:
     python3 fix_db_kst.py --apply --py-hours 17
"""

import os
import shutil
import sqlite3
import argparse
from datetime import datetime, timedelta, timezone

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'billiards.db')
KST = timezone(timedelta(hours=9))

# 1) SQLite CURRENT_TIMESTAMP(항상 UTC)로 기록된 컬럼
SQLITE_UTC_TARGETS = [
    ('club_match_history', 'played_at'),
    ('match_detailed_history', 'played_at'),
    ('club_attendance', 'created_at'),
    ('club_fee_ledger', 'created_at'),
]

# 2) Python datetime.now()로 기록된 컬럼 (기존 도커/OS 시간대 영향)
PYTHON_LOCAL_TARGETS = [
    ('player_handicap_history', 'promoted_at'),
    ('player_name_history', 'changed_at'),
]


def table_exists(conn, table_name):
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table_name,)
    ).fetchone()
    return row is not None


def preview_and_fix(apply_changes=False, utc_hours=9, py_hours=9, before_ts=None):
    if not os.path.exists(DB_PATH):
        print(f"오류: DB 파일을 찾을 수 없습니다 -> {DB_PATH}")
        return

    if apply_changes:
        stamp = datetime.now(KST).strftime('%Y%m%d_%H%M%S')
        backup_path = f"{DB_PATH}.before_kst_fix_{stamp}.bak"
        shutil.copy2(DB_PATH, backup_path)
        print(f"[백업 완료] {backup_path}\n")

    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row

    all_jobs = [
        (tbl, col, utc_hours, 'SQLite UTC 기준') for tbl, col in SQLITE_UTC_TARGETS
    ] + [
        (tbl, col, py_hours, 'Python 로컬 기준') for tbl, col in PYTHON_LOCAL_TARGETS
    ]

    try:
        for tbl, col, hours, label in all_jobs:
            if not table_exists(conn, tbl):
                continue

            where_sql = f"{col} IS NOT NULL AND TRIM({col}) != ''"
            params = []
            if before_ts:
                where_sql += f" AND {col} < ?"
                params.append(before_ts)

            cnt = conn.execute(
                f"SELECT COUNT(*) AS cnt FROM {tbl} WHERE {where_sql}",
                params
            ).fetchone()['cnt']

            sample = conn.execute(
                f"SELECT {col} AS old_val, datetime({col}, '{hours:+d} hours') AS new_val "
                f"FROM {tbl} WHERE {where_sql} ORDER BY id DESC LIMIT 1",
                params
            ).fetchone()

            print(f"• {tbl}.{col} [{label} {hours:+d}시간] — 대상 {cnt}건")
            if sample:
                print(f"  최근 1건 예시: {sample['old_val']}  ➔  {sample['new_val']}")

            if apply_changes and cnt > 0:
                conn.execute(
                    f"UPDATE {tbl} SET {col} = datetime({col}, '{hours:+d} hours') "
                    f"WHERE {where_sql}",
                    params
                )

        if apply_changes:
            conn.commit()
            print("\n✅ 모든 대상 테이블의 한국시간(KST) 보정이 완료되었습니다.")
        else:
            print("\nℹ️ 미리보기 모드입니다. 위 예시 시간이 맞으면 '--apply' 옵션을 붙여 실행하세요.")
    finally:
        conn.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='기존 DB 시각을 한국시간(KST)으로 일괄 보정')
    parser.add_argument('--apply', action='store_true', help='실제 DB 업데이트 실행 (미지정 시 미리보기만 출력)')
    parser.add_argument('--utc-hours', type=int, default=9, help='전적/생성시각 보정 시간 (기본: +9)')
    parser.add_argument('--py-hours', type=int, default=9, help='승급/개명 이력 보정 시간 (UTC였다면 9, 태평양시각이면 16 또는 17)')
    parser.add_argument('--before', type=str, default=None, help='이 시각 이전 기록만 보정 (예: "2026-11-28 12:00:00")')
    args = parser.parse_args()

    preview_and_fix(
        apply_changes=args.apply,
        utc_hours=args.utc_hours,
        py_hours=args.py_hours,
        before_ts=args.before
    )