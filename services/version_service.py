# services/version_service.py
# -*- coding: utf-8 -*-
# 서버 기동 및 수동 점검 시 소스코드(.py/.js/.html/.css) 변경 자동 감지,
# 버전 번호 자동 증가(v1.0.0 -> v1.0.1), 변경 파일 이력 DB 저장, 버전별 통합 ZIP 자동 백업,
# 상한 초과 구버전 스냅샷(auto_ver_*.zip) 자동 정리 및 DB를 유지한 소스코드 전용 롤백(복구) 전담 서비스 모듈

import os
import re
import json
import shutil
import hashlib
import zipfile
import sqlite3
import tempfile
from datetime import datetime, timedelta, timezone
from database import get_db_connection, DB_PATH

KST = timezone(timedelta(hours=9))
TRACKED_SOURCE_EXTS = {'.py', '.js', '.html', '.css'}
EXCLUDED_SCAN_DIRS = {
    '__pycache__', '.git', '.venv', 'venv', 'env', 'node_modules',
    '.pytest_cache', '.idea', '.vscode', 'backups', 'merged_txt'
}
_DB_RELATED_NAMES = {'billiards.db', 'billiards.db-wal', 'billiards.db-shm'}
_VERSION_RE = re.compile(r'^v?(\d+)\.(\d+)\.(\d+)$')


def _now_kst():
    return datetime.now(KST)


def _get_project_root():
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _import_backup_helpers():
    """기존 백업 모듈의 ZIP 생성·경로·안전백업·버전 스냅샷 정리 함수를 안전하게 가져옵니다."""
    try:
        from routes.club_backup_routes import (
            _build_full_backup_zip_bytes,
            _get_backups_dir,
            _resolve_safe_backup_filepath,
            _save_pre_restore_safety_backup,
        )
    except ImportError:
        from club_backup_routes import (
            _build_full_backup_zip_bytes,
            _get_backups_dir,
            _resolve_safe_backup_filepath,
            _save_pre_restore_safety_backup,
        )

    prune_ver_fn = None
    try:
        from routes.club_backup_helpers import _prune_old_version_backups
        prune_ver_fn = _prune_old_version_backups
    except ImportError:
        try:
            from club_backup_helpers import _prune_old_version_backups
            prune_ver_fn = _prune_old_version_backups
        except ImportError:
            prune_ver_fn = None

    return (
        _build_full_backup_zip_bytes,
        _get_backups_dir,
        _resolve_safe_backup_filepath,
        _save_pre_restore_safety_backup,
        prune_ver_fn,
    )


def ensure_version_table(conn=None):
    """자동 버전 관리 이력 테이블(app_versions) 존재를 보장합니다."""
    own_conn = False
    if conn is None:
        conn = get_db_connection()
        own_conn = True
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS app_versions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version TEXT NOT NULL,
                tree_hash TEXT NOT NULL,
                files_json TEXT NOT NULL DEFAULT '{}',
                added_json TEXT NOT NULL DEFAULT '[]',
                modified_json TEXT NOT NULL DEFAULT '[]',
                deleted_json TEXT NOT NULL DEFAULT '[]',
                summary TEXT NOT NULL DEFAULT '',
                backup_filename TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )
        ''')
        conn.execute('CREATE INDEX IF NOT EXISTS idx_app_versions_id ON app_versions(id DESC)')
        if own_conn:
            conn.commit()
    finally:
        if own_conn:
            conn.close()


def _bump_patch_version(version_str):
    """'v1.0.0' 형태의 버전 문자열에서 마지막 수정 버전(patch)을 +1 증가시킵니다."""
    m = _VERSION_RE.match((version_str or '').strip())
    if not m:
        return 'v1.0.1'
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"v{major}.{minor}.{patch + 1}"


def _bump_minor_version(version_str):
    """'v1.0.0' 형태의 버전 문자열에서 기능 버전(minor)을 +1 하고 patch를 0으로 초기화합니다. (예: v1.0.20 -> v1.1.0)"""
    m = _VERSION_RE.match((version_str or '').strip())
    if not m:
        return 'v1.1.0'
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"v{major}.{minor + 1}.0"


def _bump_major_version(version_str):
    """'v1.0.0' 형태의 버전 문자열에서 주 버전(major)을 +1 하고 minor·patch를 0으로 초기화합니다. (예: v1.0.20 -> v2.0.0)"""
    m = _VERSION_RE.match((version_str or '').strip())
    if not m:
        return 'v2.0.0'
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"v{major + 1}.0.0"


def _version_tuple(version_str):
    """버전 문자열을 비교 가능한 (major, minor, patch) 튜플로 변환합니다."""
    m = _VERSION_RE.match((version_str or '').strip())
    if not m:
        return (0, 0, 0)
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def _read_pending_bump_type():
    """프로젝트 루트의 VERSION_BUMP 파일에 적힌 다음 번 bump 방식을 읽습니다.
    내용: 'minor' / 'major' / 'patch' 또는 목표 버전 직접 지정 (예: 'v1.1.0').
    파일이 없거나 내용이 비어 있으면 None (기본 patch bump)."""
    try:
        path = os.path.join(_get_project_root(), 'VERSION_BUMP')
        with open(path, 'r', encoding='utf-8') as f:
            text = f.read().strip().lower()
    except OSError:
        return None
    if text in ('minor', 'major', 'patch'):
        return text
    m = _VERSION_RE.match(text)
    if m:
        return f"v{int(m.group(1))}.{int(m.group(2))}.{int(m.group(3))}"
    return None


def _consume_pending_bump():
    """VERSION_BUMP 파일을 삭제합니다 (다음 변경부터는 기본 patch bump로 돌아감). 삭제 실패는 무시합니다."""
    try:
        os.remove(os.path.join(_get_project_root(), 'VERSION_BUMP'))
    except OSError:
        pass


def _scan_project_source_hashes():
    """프로젝트 전체 추적 대상(.py/.js/.html/.css) 파일의 SHA-256 해시 맵과 통합 트리 해시를 계산합니다."""
    project_root = _get_project_root()
    files_map = {}

    for root, dirs, files in os.walk(project_root):
        rel_root = os.path.relpath(root, project_root).replace('\\', '/')
        dirs[:] = sorted(
            d for d in dirs
            if not d.startswith('.')
            and d not in EXCLUDED_SCAN_DIRS
            and not (rel_root == 'static' and d == 'uploads')
        )
        for fname in sorted(files):
            ext = os.path.splitext(fname)[1].lower()
            if ext not in TRACKED_SOURCE_EXTS:
                continue
            abs_path = os.path.join(root, fname)
            rel_path = os.path.relpath(abs_path, project_root).replace('\\', '/')
            try:
                h = hashlib.sha256()
                with open(abs_path, 'rb') as f:
                    for chunk in iter(lambda: f.read(65536), b''):
                        h.update(chunk)
                files_map[rel_path] = h.hexdigest()
            except OSError:
                continue

    canonical = json.dumps(files_map, sort_keys=True, ensure_ascii=False).encode('utf-8')
    tree_hash = hashlib.sha256(canonical).hexdigest()
    return files_map, tree_hash


def _diff_file_maps(old_map, new_map):
    """직전 버전과 현재 파일 해시 맵을 비교해 추가/수정/삭제된 파일 경로 목록을 반환합니다."""
    old_keys = set((old_map or {}).keys())
    new_keys = set((new_map or {}).keys())

    added = sorted(new_keys - old_keys)
    deleted = sorted(old_keys - new_keys)
    modified = sorted(k for k in (old_keys & new_keys) if old_map.get(k) != new_map.get(k))
    return added, modified, deleted


def _build_auto_summary(is_initial, total_files, added, modified, deleted):
    """변경된 파일 내역으로 사람이 읽기 쉬운 자동 요약 문구를 생성합니다."""
    if is_initial:
        return f"최초 기준 버전 자동 등록 (추적 소스 {total_files}개)"

    parts = []
    if modified:
        parts.append(f"수정 {len(modified)}")
    if added:
        parts.append(f"추가 {len(added)}")
    if deleted:
        parts.append(f"삭제 {len(deleted)}")

    changed_all = modified + added + deleted
    preview_names = [os.path.basename(p) for p in changed_all[:3]]
    preview_str = ', '.join(preview_names)
    if len(changed_all) > 3:
        preview_str += f" 외 {len(changed_all) - 3}건"

    counts_label = ' · '.join(parts) if parts else '변경 감지'
    return f"자동 감지 ({counts_label}): {preview_str}" if preview_str else f"자동 감지 ({counts_label})"


def _write_version_backup_zip(backup_filename):
    """
    해당 버전 시점의 전체 소스코드+DB 통합 백업 ZIP 파일을 로컬 백업 폴더에 저장하고,
    보관 개수 상한을 초과한 오래된 버전 스냅샷(auto_ver_*.zip)을 안전하게 정리합니다.
    """
    _build_full_backup_zip_bytes, _get_backups_dir, _, _, _prune_old_version_backups = _import_backup_helpers()
    backup_dir = _get_backups_dir()
    dest_path = os.path.join(backup_dir, backup_filename)
    tmp_path = os.path.join(backup_dir, f".tmp_{backup_filename}.{os.getpid()}")

    zip_buf, _ = _build_full_backup_zip_bytes()
    with open(tmp_path, 'wb') as f:
        f.write(zip_buf.getvalue())
    os.replace(tmp_path, dest_path)

    pruned_names = []
    if callable(_prune_old_version_backups):
        try:
            pruned_names = _prune_old_version_backups(
                backup_dir,
                protected_filenames={backup_filename}
            )
        except Exception:
            pruned_names = []

    return dest_path, pruned_names


def check_and_record_app_version(create_backup=True):
    """
    현재 소스코드의 해시를 계산해 직전 기록과 비교합니다.
    - 변경이 없으면 기존 버전을 유지합니다.
    - 변경이 있거나 최초 실행이면 버전 번호를 자동 증가시키고 변경 파일 목록과 자동 백업 ZIP을 저장합니다.
    - 상한을 초과한 오래된 버전 스냅샷 ZIP은 DB 이력(메모·변경파일 목록)을 유지한 채 디스크에서만 정리합니다.
    (멀티 워커 동시 기동 시에도 중복 버전 생성이 일어나지 않도록 BEGIN IMMEDIATE로 직렬화합니다.)
    """
    files_map, tree_hash = _scan_project_source_hashes()
    now_dt = _now_kst()
    now_str = now_dt.strftime('%Y-%m-%d %H:%M:%S')
    ts_tag = now_dt.strftime('%Y%m%d_%H%M%S')

    ensure_version_table()

    conn = sqlite3.connect(DB_PATH, timeout=15.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL;')

    created = False
    new_row_id = None
    new_version = 'v1.0.0'
    backup_filename = ''
    summary = ''
    added, modified, deleted = [], [], []

    try:
        conn.execute('BEGIN IMMEDIATE')
        latest = conn.execute(
            'SELECT id, version, tree_hash, files_json, summary, backup_filename, created_at FROM app_versions ORDER BY id DESC LIMIT 1'
        ).fetchone()

        if latest and latest['tree_hash'] == tree_hash:
            conn.execute('COMMIT')
            return {
                "created": False,
                "version": latest['version'],
                "summary": latest['summary'],
                "backup_filename": latest['backup_filename'],
                "created_at": latest['created_at'],
                "added": [],
                "modified": [],
                "deleted": [],
                "pruned_version_backups": [],
                "tracked_file_count": len(files_map)
            }

        is_initial = latest is None
        bump_note = ''
        if is_initial:
            new_version = 'v1.0.0'
            added, modified, deleted = [], [], []
        else:
            pending = _read_pending_bump_type()
            if pending == 'minor':
                new_version = _bump_minor_version(latest['version'])
                bump_note = f"minor bump 적용 ({latest['version']} -> {new_version})"
                _consume_pending_bump()
            elif pending == 'major':
                new_version = _bump_major_version(latest['version'])
                bump_note = f"major bump 적용 ({latest['version']} -> {new_version})"
                _consume_pending_bump()
            elif pending and _version_tuple(pending) > _version_tuple(latest['version']):
                new_version = pending
                bump_note = f"목표 버전 적용 ({latest['version']} -> {new_version})"
                _consume_pending_bump()
            else:
                new_version = _bump_patch_version(latest['version'])
            try:
                old_map = json.loads(latest['files_json'] or '{}')
            except Exception:
                old_map = {}
            added, modified, deleted = _diff_file_maps(old_map, files_map)

        summary = _build_auto_summary(is_initial, len(files_map), added, modified, deleted)
        if bump_note:
            summary = f"{bump_note} · {summary}"
        backup_filename = f"auto_ver_{new_version}_{ts_tag}.zip" if create_backup else ''

        cur = conn.execute('''
            INSERT INTO app_versions (
                version, tree_hash, files_json, added_json, modified_json, deleted_json,
                summary, backup_filename, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (
            new_version,
            tree_hash,
            json.dumps(files_map, ensure_ascii=False),
            json.dumps(added, ensure_ascii=False),
            json.dumps(modified, ensure_ascii=False),
            json.dumps(deleted, ensure_ascii=False),
            summary,
            backup_filename,
            now_str
        ))
        new_row_id = cur.lastrowid
        conn.execute('COMMIT')
        created = True
    except Exception:
        try:
            conn.execute('ROLLBACK')
        except Exception:
            pass
        raise
    finally:
        conn.close()

    # DB 잠금을 해제한 뒤 통합 ZIP 백업 파일 생성 및 구버전 스냅샷 정리 (SQLite WAL 스냅샷 경합 방지)
    pruned_version_backups = []
    if created and create_backup and backup_filename:
        try:
            _, pruned_version_backups = _write_version_backup_zip(backup_filename)
        except Exception:
            backup_filename = ''
            if new_row_id:
                fix_conn = get_db_connection()
                try:
                    fix_conn.execute("UPDATE app_versions SET backup_filename = '' WHERE id = ?", (new_row_id,))
                    fix_conn.commit()
                finally:
                    fix_conn.close()

    return {
        "created": created,
        "id": new_row_id,
        "version": new_version,
        "summary": summary,
        "backup_filename": backup_filename,
        "created_at": now_str,
        "added": added,
        "modified": modified,
        "deleted": deleted,
        "pruned_version_backups": pruned_version_backups,
        "tracked_file_count": len(files_map)
    }


def get_current_release_version():
    """DB에 기록된 가장 최신 앱 버전 문자열(예: 'v1.0.1')을 반환합니다."""
    conn = get_db_connection()
    try:
        ensure_version_table(conn)
        row = conn.execute('SELECT version FROM app_versions ORDER BY id DESC LIMIT 1').fetchone()
        return str(row['version']) if row and row['version'] else 'v1.0.0'
    except Exception:
        return 'v1.0.0'
    finally:
        conn.close()


def list_app_versions_page(page=1, per_page=30):
    """자동 버전 이력을 최신순 페이지 단위로 반환합니다.

    이력 행은 삭제·수정하지 않고 조회만 하며, 전체 건수(total)와
    전체 페이지 수(total_pages)를 함께 돌려줍니다. per_page는 1~100,
    page는 1 이상으로 보정하고 마지막 페이지를 넘으면 마지막 페이지로 맞춥니다.
    """
    _, _, _resolve_safe_backup_filepath, _, _ = _import_backup_helpers()
    try:
        safe_per_page = int(per_page)
    except (TypeError, ValueError):
        safe_per_page = 30
    safe_per_page = max(1, min(100, safe_per_page or 30))
    try:
        safe_page = int(page)
    except (TypeError, ValueError):
        safe_page = 1
    safe_page = max(1, safe_page)

    conn = get_db_connection()
    try:
        ensure_version_table(conn)
        total = int(conn.execute('SELECT COUNT(*) FROM app_versions').fetchone()[0])
        total_pages = max(1, (total + safe_per_page - 1) // safe_per_page)
        safe_page = min(safe_page, total_pages)
        offset = (safe_page - 1) * safe_per_page
        rows = conn.execute('''
            SELECT id, version, tree_hash, added_json, modified_json, deleted_json,
                   summary, backup_filename, created_at
            FROM app_versions
            ORDER BY id DESC
            LIMIT ? OFFSET ?
        ''', (safe_per_page, offset)).fetchall()
    finally:
        conn.close()

    items = []
    for r in rows:
        try:
            added = json.loads(r['added_json'] or '[]')
        except Exception:
            added = []
        try:
            modified = json.loads(r['modified_json'] or '[]')
        except Exception:
            modified = []
        try:
            deleted = json.loads(r['deleted_json'] or '[]')
        except Exception:
            deleted = []

        b_file = (r['backup_filename'] or '').strip()
        b_path = _resolve_safe_backup_filepath(b_file) if b_file else None
        b_exists = bool(b_path and os.path.isfile(b_path))
        size_kb = round(os.path.getsize(b_path) / 1024, 1) if b_exists else 0.0

        items.append({
            "id": int(r['id']),
            "version": r['version'],
            "short_hash": str(r['tree_hash'] or '')[:8],
            "added": added,
            "modified": modified,
            "deleted": deleted,
            "changed_count": len(added) + len(modified) + len(deleted),
            "summary": r['summary'] or '',
            "backup_filename": b_file,
            "backup_exists": b_exists,
            "backup_size_kb": size_kb,
            "created_at": r['created_at'] or ''
        })

    return {
        "versions": items,
        "total": total,
        "page": safe_page,
        "per_page": safe_per_page,
        "total_pages": total_pages,
    }


def list_app_versions(limit=30):
    """저장된 자동 버전 이력 목록을 최신순으로 반환합니다 (기존 호출 호환용)."""
    return list_app_versions_page(page=1, per_page=limit)["versions"]


def update_app_version_memo(version_id, memo_text):
    """특정 버전 이력의 설명(메모)을 수정합니다."""
    clean_memo = str(memo_text or '').strip()[:160]
    if not clean_memo:
        raise ValueError("버전 메모 내용을 입력해주세요.")

    conn = get_db_connection()
    try:
        ensure_version_table(conn)
        cur = conn.execute('UPDATE app_versions SET summary = ? WHERE id = ?', (clean_memo, int(version_id)))
        conn.commit()
        if cur.rowcount == 0:
            raise LookupError("해당 버전 이력을 찾을 수 없습니다.")
    finally:
        conn.close()

    return clean_memo


def update_app_version_number(version_id, new_version):
    """특정 버전 이력의 버전 번호를 직접 수정합니다 (자동 증가가 잘못됐을 때 정정용).
    연결된 백업 ZIP 파일명이 버전으로 시작하면 함께 이름을 바꿉니다."""
    raw = str(new_version or '').strip()
    m = _VERSION_RE.match(raw)
    if not m:
        raise ValueError("버전은 v1.2.3 형태(예: v1.1.2)로 입력해주세요.")
    clean_ver = f"v{int(m.group(1))}.{int(m.group(2))}.{int(m.group(3))}"

    conn = get_db_connection()
    try:
        ensure_version_table(conn)
        row = conn.execute(
            'SELECT id, version, backup_filename FROM app_versions WHERE id = ?',
            (int(version_id),)
        ).fetchone()
        if not row:
            raise LookupError("해당 버전 이력을 찾을 수 없습니다.")
        dup = conn.execute(
            'SELECT id FROM app_versions WHERE version = ? AND id != ?',
            (clean_ver, int(version_id))
        ).fetchone()
        if dup:
            raise ValueError(f"이미 {clean_ver} 버전이 존재합니다.")
        old_ver = str(row['version'])
        old_backup = (row['backup_filename'] or '').strip()
        new_backup = old_backup
        prefix = f"auto_ver_{old_ver}_"
        if old_backup.startswith(prefix):
            _, _, _resolve_safe_backup_filepath, _, _ = _import_backup_helpers()
            old_path = _resolve_safe_backup_filepath(old_backup)
            if old_path and os.path.isfile(old_path):
                new_backup = f"auto_ver_{clean_ver}_" + old_backup[len(prefix):]
                new_path = _resolve_safe_backup_filepath(new_backup)
                if new_path:
                    try:
                        os.rename(old_path, new_path)
                    except OSError:
                        new_backup = old_backup
        conn.execute(
            'UPDATE app_versions SET version = ?, backup_filename = ? WHERE id = ?',
            (clean_ver, new_backup, int(version_id))
        )
        conn.commit()
    finally:
        conn.close()

    return clean_ver


def restore_source_only_from_backup(filename):
    """
    운영 DB(billiards.db)는 전혀 건드리지 않고, 선택한 버전 ZIP 파일의 소스코드만 안전하게 복원합니다.
    (복원 직전 현재 상태는 auto_pre_restore_*.zip 안전 백업으로 자동 보관됩니다.)
    """
    _, _, _resolve_safe_backup_filepath, _save_pre_restore_safety_backup, _ = _import_backup_helpers()
    target_path = _resolve_safe_backup_filepath(filename)
    if not target_path or not os.path.isfile(target_path):
        raise FileNotFoundError("복구할 버전 백업 파일을 찾을 수 없습니다.")
    if not zipfile.is_zipfile(target_path):
        raise ValueError("손상되었거나 올바른 ZIP 백업 파일이 아닙니다.")

    safety_backup_name = _save_pre_restore_safety_backup()
    project_root_abs = os.path.abspath(_get_project_root())
    restored_count = 0

    with tempfile.TemporaryDirectory() as tmp_dir:
        extract_dir = os.path.join(tmp_dir, 'src_restore')
        os.makedirs(extract_dir, exist_ok=True)

        with zipfile.ZipFile(target_path, 'r') as zf:
            for member in zf.infolist():
                if member.is_dir():
                    continue
                norm_rel = os.path.normpath(member.filename).replace('\\', '/')
                if norm_rel.startswith('../') or norm_rel.startswith('/') or ':' in norm_rel:
                    raise ValueError(f"허용되지 않는 경로가 포함된 백업 파일입니다: {member.filename}")
                base_name = os.path.basename(norm_rel)
                if base_name in _DB_RELATED_NAMES or norm_rel == 'backup_manifest.json':
                    continue
                if any(part in EXCLUDED_SCAN_DIRS for part in norm_rel.split('/')):
                    continue

                dest_tmp = os.path.abspath(os.path.join(extract_dir, norm_rel))
                if not dest_tmp.startswith(os.path.abspath(extract_dir) + os.sep):
                    raise ValueError("잘못된 압축 경로 구조입니다.")
                os.makedirs(os.path.dirname(dest_tmp), exist_ok=True)
                with zf.open(member) as src_f, open(dest_tmp, 'wb') as dst_f:
                    shutil.copyfileobj(src_f, dst_f)

        for root, dirs, files in os.walk(extract_dir):
            dirs[:] = [d for d in dirs if d not in EXCLUDED_SCAN_DIRS]
            for fname in files:
                if fname in _DB_RELATED_NAMES or fname == 'backup_manifest.json':
                    continue
                src_file = os.path.join(root, fname)
                rel_path = os.path.relpath(src_file, extract_dir)
                target_file = os.path.abspath(os.path.join(project_root_abs, rel_path))
                if not target_file.startswith(project_root_abs + os.sep):
                    continue
                os.makedirs(os.path.dirname(target_file), exist_ok=True)
                shutil.copy2(src_file, target_file)
                restored_count += 1

    if restored_count == 0:
        raise ValueError("백업 ZIP 파일 내에 복구할 소스코드가 없습니다.")

    return {
        "source_restored_count": restored_count,
        "safety_backup": safety_backup_name
    }