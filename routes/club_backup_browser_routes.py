# routes/club_backup_browser_routes.py
# -*- coding: utf-8 -*-
# Shim: 실제 구현은 패키지로 이동. 기존 import 경로 유지용으로만 남김.
# 로직 없음 — 아래 re-export만 수행한다.
from routes.backup.browser import (  # noqa: F401
    browse_local_backup_folders,
    mkdir_local_backup_folder,
    browse_rclone_remote_folders,
    mkdir_rclone_remote_folder,
    test_rclone_connection,
)

__all__ = [
    'browse_local_backup_folders',
    'mkdir_local_backup_folder',
    'browse_rclone_remote_folders',
    'mkdir_rclone_remote_folder',
    'test_rclone_connection',
]
