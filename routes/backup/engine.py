# routes/backup/engine.py
# -*- coding: utf-8 -*-

import os
import io
import json
import time
import shutil
import hashlib
import zipfile
import sqlite3
import tempfile
import threading
import subprocess
from contextlib import contextmanager
from datetime import datetime, timedelta
from database import init_db, DB_PATH

try:
    import fcntl
except ImportError:
    fcntl = None

try:
    from routes.club_backup_helpers import (
        _BACKUP_EXCLUDE_DIRS,
        _BACKUP_EXCLUDE_EXTS,
        _DB_RELATED_NAMES,
        _parse_cron_expression,
        _cron_matches_datetime,
        _get_project_root_dir,
        _find_rclone_executable,
        _build_rclone_base_cmd,
        _parse_extra_args,
        _normalize_rclone_remote,
        _get_auto_backup_settings,
        _set_system_config_kv,
        _get_backups_dir,
        _prune_old_daily_backups,
    )
except ImportError:
    from club_backup_helpers import (
        _BACKUP_EXCLUDE_DIRS,
        _BACKUP_EXCLUDE_EXTS,
        _DB_RELATED_NAMES,
        _parse_cron_expression,
        _cron_matches_datetime,
        _get_project_root_dir,
        _find_rclone_executable,
        _build_rclone_base_cmd,
        _parse_extra_args,
        _normalize_rclone_remote,
        _get_auto_backup_settings,
        _set_system_config_kv,
        _get_backups_dir,
        _prune_old_daily_backups,
    )

_auto_backup_lock = threading.Lock()
_scheduler_init_lock = threading.Lock()
_backup_scheduler_started = False
_scheduler_lock_fp = None
_last_scheduler_lock_attempt_ts = 0.0
_SCHEDULER_RETRY_INTERVAL_SEC = 60.0

# ZIP 복원 폭탄(zip bomb) 방지 상한. 정상 통합 백업(소스+DB+영수증 등,
# 현재 수십 MB 수준)보다 넉넉하게 잡아 정상 복원은 막지 않으면서
# 비정상적으로 부풀어 오르는 아카이브는 추출 전에 거부한다.
_MAX_RESTORE_ZIP_ENTRIES = 20000                 # 아카이브 항목(파일+폴더) 수
_MAX_RESTORE_ZIP_TOTAL_BYTES = 1024 * 1024 * 1024        # 전체 압축 해제 크기 1GB
_MAX_RESTORE_ZIP_FILE_BYTES = 256 * 1024 * 1024          # 파일 1개 압축 해제 크기 256MB
_MAX_RESTORE_ZIP_RATIO = 200                     # 압축 해제/압축 비율 상한
_RATIO_CHECK_MIN_FILE_BYTES = 1024 * 1024        # 비율 검사는 1MB 이상 파일부터
_RATIO_CHECK_MIN_TOTAL_BYTES = 10 * 1024 * 1024  # 전체 비율 검사는 합계 10MB부터

_DB_LOCK_TAG = hashlib.md5(os.path.abspath(DB_PATH).encode('utf-8')).hexdigest()[:12]
_SCHEDULER_LOCK_PATH = os.path.join(tempfile.gettempdir(), f"smart_4ball_sched_{_DB_LOCK_TAG}.lock")
_BACKUP_EXEC_LOCK_PATH = os.path.join(tempfile.gettempdir(), f"smart_4ball_bkp_exec_{_DB_LOCK_TAG}.lock")


@contextmanager
def _acquire_backup_exec_lock(blocking=False):
    """멀티 워커(다중 프로세스) 환경에서 동시 백업 압축 및 rclone 중복 업로드를 방지하는 OS 파일 잠금 컨텍스트입니다."""
    if fcntl is None:
        yield True
        return

    fp = None
    acquired = False
    try:
        fp = open(_BACKUP_EXEC_LOCK_PATH, 'a+', encoding='utf-8')
        flags = fcntl.LOCK_EX if blocking else (fcntl.LOCK_EX | fcntl.LOCK_NB)
        fcntl.flock(fp.fileno(), flags)
        acquired = True
    except (BlockingIOError, IOError, OSError):
        if fp is not None:
            try:
                fp.close()
            except OSError:
                pass
            fp = None
        acquired = False

    try:
        yield acquired
    finally:
        if fp is not None:
            if acquired:
                try:
                    fcntl.flock(fp.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass
            try:
                fp.close()
            except OSError:
                pass


def _try_acquire_scheduler_leader_lock():
    """멀티 워커 중 단 1개의 리더 프로세스만 백그라운드 스케줄러 스레드를 기동하도록 파일 락을 획득·유지합니다."""
    global _scheduler_lock_fp
    if fcntl is None:
        return True
    if _scheduler_lock_fp is not None:
        return True

    fp = None
    try:
        fp = open(_SCHEDULER_LOCK_PATH, 'a+', encoding='utf-8')
        fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        fp.seek(0)
        fp.truncate()
        fp.write(f"{os.getpid()}\n")
        fp.flush()
        _scheduler_lock_fp = fp
        return True
    except (BlockingIOError, IOError, OSError):
        if fp is not None:
            try:
                fp.close()
            except OSError:
                pass
        return False


# =========================================================================
# 1. rclone 업로드 · SQLite 스냅샷 · 통합 ZIP 생성 · 백그라운드 스케줄러 엔진
# =========================================================================

def _upload_backup_to_rclone(
    local_filepath,
    rclone_remote,
    pruned_filenames=None,
    config_path=None,
    bin_path=None,
    extra_args=None
):
    """생성된 백업 파일을 지정된 rclone 바이너리, --config 설정파일 및 추가 옵션을 사용하여 업로드하고, 만료 삭제된 구버전 파일도 원격에서 정리합니다."""
    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    settings = _get_auto_backup_settings()
    clean_remote = _normalize_rclone_remote(rclone_remote)

    if not clean_remote:
        msg = f"{now_str} | 건너뜀 (rclone 원격 경로 미지정)"
        _set_system_config_kv('auto_backup_last_rclone_status', msg)
        return {"ok": False, "message": msg}

    effective_bin = (bin_path or '').strip() or settings['rclone_bin_path']
    effective_cfg = (config_path or '').strip() or settings['rclone_config_path']
    effective_extra = extra_args if extra_args is not None else settings['rclone_extra_args']

    rclone_bin = _find_rclone_executable(effective_bin)
    if not rclone_bin:
        msg = f"{now_str} | 실패 (rclone 실행 파일을 찾을 수 없음: {effective_bin})"
        _set_system_config_kv('auto_backup_last_rclone_status', msg)
        return {"ok": False, "message": msg}

    if not os.path.isfile(local_filepath):
        msg = f"{now_str} | 실패 (업로드할 로컬 백업 파일 없음)"
        _set_system_config_kv('auto_backup_last_rclone_status', msg)
        return {"ok": False, "message": msg}

    base_cmd = _build_rclone_base_cmd(rclone_bin, effective_cfg)
    extra_tokens = _parse_extra_args(effective_extra)

    try:
        proc = subprocess.run(
            [*base_cmd, 'copy', local_filepath, clean_remote, *extra_tokens],
            capture_output=True,
            text=True,
            timeout=180
        )
        if proc.returncode != 0:
            err_detail = (proc.stderr or proc.stdout or f"종료코드 {proc.returncode}").strip().splitlines()[-1][:140]
            msg = f"{now_str} | 실패 ({err_detail})"
            _set_system_config_kv('auto_backup_last_rclone_status', msg)
            return {"ok": False, "message": msg}

        if pruned_filenames:
            remote_base = clean_remote.rstrip('/')
            for old_name in pruned_filenames:
                try:
                    subprocess.run(
                        [*base_cmd, 'deletefile', f"{remote_base}/{old_name}"],
                        capture_output=True,
                        text=True,
                        timeout=30
                    )
                except Exception:
                    pass

        fname = os.path.basename(local_filepath)
        msg = f"{now_str} | 성공 ({fname} ➔ {clean_remote})"
        _set_system_config_kv('auto_backup_last_rclone_status', msg)
        return {"ok": True, "message": msg}

    except subprocess.TimeoutExpired:
        msg = f"{now_str} | 실패 (rclone 업로드 시간 초과 - 180초)"
        _set_system_config_kv('auto_backup_last_rclone_status', msg)
        return {"ok": False, "message": msg}
    except Exception as e:
        msg = f"{now_str} | 실패 ({str(e)[:120]})"
        _set_system_config_kv('auto_backup_last_rclone_status', msg)
        return {"ok": False, "message": msg}


def _create_sqlite_snapshot(dest_db_path):
    """WAL 모드에서도 데이터 유실 없이 일관된 SQLite DB 스냅샷을 생성합니다."""
    src_conn = sqlite3.connect(DB_PATH, timeout=15.0)
    dst_conn = sqlite3.connect(dest_db_path)
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()


def _build_full_backup_zip_bytes():
    """전체 소스코드와 무결성 DB 스냅샷을 하나의 ZIP 메모리 버퍼로 생성합니다."""
    project_root = _get_project_root_dir()
    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    mem_zip = io.BytesIO()
    source_files = []

    with tempfile.TemporaryDirectory() as tmp_dir:
        snapshot_db = os.path.join(tmp_dir, 'billiards.db')
        _create_sqlite_snapshot(snapshot_db)

        with zipfile.ZipFile(mem_zip, mode='w', compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(snapshot_db, arcname='billiards.db')

            for root, dirs, files in os.walk(project_root):
                dirs[:] = [d for d in dirs if d not in _BACKUP_EXCLUDE_DIRS]
                for fname in files:
                    if fname in _DB_RELATED_NAMES:
                        continue
                    ext = os.path.splitext(fname)[1].lower()
                    if ext in _BACKUP_EXCLUDE_EXTS or fname.endswith('.zip'):
                        continue

                    abs_path = os.path.join(root, fname)
                    rel_path = os.path.relpath(abs_path, project_root).replace('\\', '/')
                    zf.write(abs_path, arcname=rel_path)
                    source_files.append(rel_path)

            manifest = {
                "backup_type": "full_source_and_db",
                "created_at": now_str,
                "db_included": True,
                "source_file_count": len(source_files),
                "source_files": sorted(source_files)
            }
            zf.writestr(
                'backup_manifest.json',
                json.dumps(manifest, ensure_ascii=False, indent=2)
            )

    mem_zip.seek(0)
    return mem_zip, len(source_files)


def _should_trigger_scheduled_backup(settings, now_dt):
    """설정된 백업 주기(매일/간격/매주/Cron)에 따라 현재 시점에 백업을 실행해야 하는지 판별하고 슬롯 키를 반환합니다."""
    if not settings.get('enabled', True):
        return False, ''

    mode = settings.get('schedule_mode', 'daily')
    last_slot = settings.get('last_run_slot', '')
    last_run_at = settings.get('last_run_at', '')

    if mode == 'interval':
        interval_h = max(1, int(settings.get('interval_hours', 6)))
        slot_key = f"interval:{now_dt.strftime('%Y-%m-%d %H:%M')}"
        if not last_run_at:
            return True, slot_key
        try:
            last_dt = datetime.strptime(last_run_at[:19], '%Y-%m-%d %H:%M:%S')
            if (now_dt - last_dt) >= timedelta(hours=interval_h):
                return True, slot_key
        except ValueError:
            return True, slot_key
        return False, slot_key

    if mode == 'weekly':
        weekly_day = int(settings.get('weekly_day', 6))
        sched_time = settings.get('schedule_time', '03:00')
        iso_year, iso_week, _ = now_dt.isocalendar()
        slot_key = f"weekly:{iso_year}-W{iso_week:02d}:{weekly_day}:{sched_time}"
        if now_dt.weekday() == weekly_day and now_dt.strftime('%H:%M') >= sched_time:
            if last_slot != slot_key:
                return True, slot_key
        return False, slot_key

    if mode == 'cron':
        cron_expr = settings.get('cron_expr', '0 3 * * *')
        slot_key = f"cron:{cron_expr}:{now_dt.strftime('%Y-%m-%d %H:%M')}"
        try:
            parsed = _parse_cron_expression(cron_expr)
            if _cron_matches_datetime(parsed, now_dt) and last_slot != slot_key:
                return True, slot_key
        except ValueError:
            return False, slot_key
        return False, slot_key

    # 기본 'daily' (매일 지정 시각)
    sched_time = settings.get('schedule_time', '03:00')
    today_key = now_dt.strftime('%Y-%m-%d')
    slot_key = f"daily:{today_key}:{sched_time}"
    if now_dt.strftime('%H:%M') >= sched_time and last_slot != slot_key:
        return True, slot_key
    return False, slot_key


def ensure_daily_auto_backup(force=False, sync_rclone=False):
    """설정된 주기(매일/간격/매주/Cron) 또는 즉시 실행 요청에 따라 통합 백업을 생성하고 rclone으로 업로드합니다. (스레드·멀티워커 중복 실행 방지)"""
    acquired_thread_lock = _auto_backup_lock.acquire(blocking=bool(force))
    if not acquired_thread_lock:
        return None

    try:
        with _acquire_backup_exec_lock(blocking=bool(force)) as acquired_proc_lock:
            if not acquired_proc_lock:
                return None

            now_dt = datetime.now()
            now_str = now_dt.strftime('%Y-%m-%d %H:%M:%S')
            today_ts = now_dt.strftime('%Y%m%d_%H%M%S')

            settings = _get_auto_backup_settings()
            retention_days = settings['retention_days']
            rclone_enabled = settings['rclone_enabled']
            rclone_bin_path = settings['rclone_bin_path']
            rclone_config_path = settings['rclone_config_path']
            rclone_remote = settings['rclone_remote']
            rclone_extra_args = settings['rclone_extra_args']

            if not force:
                should_run, slot_key = _should_trigger_scheduled_backup(settings, now_dt)
                if not should_run:
                    return None
            else:
                mode = settings.get('schedule_mode', 'daily')
                if mode == 'daily':
                    slot_key = f"daily:{now_dt.strftime('%Y-%m-%d')}:{settings.get('schedule_time', '03:00')}"
                elif mode == 'weekly':
                    iso_y, iso_w, _ = now_dt.isocalendar()
                    slot_key = f"weekly:{iso_y}-W{iso_w:02d}:{settings.get('weekly_day', 6)}:{settings.get('schedule_time', '03:00')}"
                else:
                    slot_key = f"manual:{now_dt.strftime('%Y-%m-%d %H:%M:%S')}"

            backup_dir = _get_backups_dir(settings['local_dir'])
            daily_filename = f"{settings['filename_prefix']}{today_ts}.zip"
            daily_path = os.path.join(backup_dir, daily_filename)

            zip_buf, _ = _build_full_backup_zip_bytes()
            tmp_path = os.path.join(backup_dir, f".tmp_{daily_filename}.{os.getpid()}")
            with open(tmp_path, 'wb') as f:
                f.write(zip_buf.getvalue())
            os.replace(tmp_path, daily_path)

            pruned_names = _prune_old_daily_backups(backup_dir, retention_days)
            _set_system_config_kv('auto_backup_last_run_at', now_str)
            _set_system_config_kv('auto_backup_last_run_slot', slot_key)

            rclone_result = None
            if rclone_enabled and rclone_remote:
                if sync_rclone:
                    rclone_result = _upload_backup_to_rclone(
                        daily_path, rclone_remote, pruned_names, rclone_config_path, rclone_bin_path, rclone_extra_args
                    )
                else:
                    t = threading.Thread(
                        target=_upload_backup_to_rclone,
                        args=(daily_path, rclone_remote, pruned_names, rclone_config_path, rclone_bin_path, rclone_extra_args),
                        daemon=True
                    )
                    t.start()

            return {
                "filename": daily_filename,
                "local_dir": backup_dir,
                "created": True,
                "retention_days": retention_days,
                "pruned_count": len(pruned_names),
                "rclone_result": rclone_result
            }
    finally:
        _auto_backup_lock.release()


def _backup_scheduler_worker():
    """30초 간격으로 백업 주기(Cron/매일/간격/매주)를 감시하는 백그라운드 데몬 루프입니다."""
    time.sleep(5)
    while True:
        try:
            ensure_daily_auto_backup(force=False, sync_rclone=False)
        except Exception:
            pass
        time.sleep(30)


def _ensure_backup_scheduler_started():
    """멀티 워커 환경에서도 리더 프로세스 단 1개에서만 백업 스케줄러 스레드가 기동되도록 보장합니다."""
    global _backup_scheduler_started, _last_scheduler_lock_attempt_ts
    if _backup_scheduler_started:
        return

    now_ts = time.monotonic()
    if (now_ts - _last_scheduler_lock_attempt_ts) < _SCHEDULER_RETRY_INTERVAL_SEC:
        return

    with _scheduler_init_lock:
        if _backup_scheduler_started:
            return
        now_ts = time.monotonic()
        if (now_ts - _last_scheduler_lock_attempt_ts) < _SCHEDULER_RETRY_INTERVAL_SEC:
            return
        _last_scheduler_lock_attempt_ts = now_ts

        if not _try_acquire_scheduler_leader_lock():
            return

        t = threading.Thread(target=_backup_scheduler_worker, name='AutoBackupScheduler', daemon=True)
        t.start()
        _backup_scheduler_started = True


# =========================================================================
# 2. 통합 ZIP 및 단일 SQLite DB 안전 복원 엔진
# =========================================================================

def _validate_restore_zip_members(members, extract_dir):
    """추출 전에 ZIP 항목 전체를 검증하고 [(member, norm_rel, dest_path), ...]를 반환합니다.

    경로 탈출(../·절대경로·드라이브 문자), 심볼릭 링크, 중복 항목, 암호화 항목과
    zip bomb 상한(항목 수·전체/개별 압축 해제 크기·압축 비율)을 한 번에 검사합니다.
    하나라도 어긋나면 아무것도 추출/복원하지 않고 ValueError를 냅니다.
    """
    if len(members) > _MAX_RESTORE_ZIP_ENTRIES:
        raise ValueError(
            f"백업 ZIP 항목이 너무 많습니다. (최대 {_MAX_RESTORE_ZIP_ENTRIES}개)"
        )

    extract_dir_abs = os.path.abspath(extract_dir)
    validated = []
    seen_rel_paths = set()
    total_uncompressed = 0
    total_compressed = 0

    for member in members:
        if member.flag_bits & 0x1:
            raise ValueError("암호화된 항목이 포함된 백업 ZIP은 복원할 수 없습니다.")
        # Unix 심볼릭 링크 항목은 링크 대상 경로를 파일 내용으로 위장할 수 있어 거부
        unix_mode = (member.external_attr >> 16) & 0xFFFF
        if unix_mode and (unix_mode & 0o170000) == 0o120000:
            raise ValueError(f"심볼릭 링크가 포함된 백업 파일입니다: {member.filename}")

        norm_rel = os.path.normpath(member.filename.replace('\\', '/')).replace('\\', '/')
        if member.is_dir():
            continue
        if (
            not norm_rel or norm_rel in ('.', '..')
            or norm_rel.startswith('../') or norm_rel.startswith('/')
            or ':' in norm_rel or '..' in norm_rel.split('/')
        ):
            raise ValueError(f"허용되지 않는 경로가 포함된 백업 파일입니다: {member.filename}")
        if norm_rel in seen_rel_paths:
            raise ValueError(f"중복된 항목이 포함된 백업 파일입니다: {member.filename}")
        seen_rel_paths.add(norm_rel)

        dest_path = os.path.abspath(os.path.join(extract_dir_abs, norm_rel))
        if not dest_path.startswith(extract_dir_abs + os.sep):
            raise ValueError("잘못된 압축 경로 구조입니다.")

        if member.file_size < 0 or member.compress_size < 0:
            raise ValueError("잘못된 압축 경로 구조입니다.")
        if member.file_size > _MAX_RESTORE_ZIP_FILE_BYTES:
            raise ValueError(
                f"백업 ZIP 안 파일이 너무 큽니다: {member.filename} "
                f"(파일당 최대 {_MAX_RESTORE_ZIP_FILE_BYTES // (1024 * 1024)}MB)"
            )
        total_uncompressed += member.file_size
        total_compressed += member.compress_size
        if total_uncompressed > _MAX_RESTORE_ZIP_TOTAL_BYTES:
            raise ValueError(
                "백업 ZIP 압축 해제 크기가 너무 큽니다. "
                f"(최대 {_MAX_RESTORE_ZIP_TOTAL_BYTES // (1024 * 1024)}MB)"
            )
        if (
            member.file_size >= _RATIO_CHECK_MIN_FILE_BYTES
            and member.file_size > max(member.compress_size, 1) * _MAX_RESTORE_ZIP_RATIO
        ):
            raise ValueError(
                f"압축 비율이 비정상적으로 높은 항목이 포함된 백업 파일입니다: {member.filename}"
            )
        validated.append((member, norm_rel, dest_path))

    if (
        total_uncompressed >= _RATIO_CHECK_MIN_TOTAL_BYTES
        and total_uncompressed > max(total_compressed, 1) * _MAX_RESTORE_ZIP_RATIO
    ):
        raise ValueError("압축 비율이 비정상적으로 높은 백업 ZIP입니다.")

    return validated


def _extract_zip_backup_to_system(zip_filepath):
    """검증된 통합 백업 ZIP 파일에서 DB와 소스코드를 안전하게 복원합니다."""
    project_root_abs = os.path.abspath(_get_project_root_dir())

    if not zipfile.is_zipfile(zip_filepath):
        raise ValueError("손상되었거나 올바른 ZIP 아카이브가 아닙니다.")

    with tempfile.TemporaryDirectory() as tmp_dir:
        extract_dir = os.path.join(tmp_dir, 'extracted')
        os.makedirs(extract_dir, exist_ok=True)

        with zipfile.ZipFile(zip_filepath, 'r') as zf:
            # 헤더 기준 사전 검증 후, 실제 추출 바이트 수도 다시 세어
            # 헤더가 거짓인 아카이브도 상한을 넘겨 쓰지 못하게 한다.
            validated = _validate_restore_zip_members(zf.infolist(), extract_dir)
            extracted_total = 0
            for member, _norm_rel, dest_path in validated:
                os.makedirs(os.path.dirname(dest_path), exist_ok=True)
                extracted_file = 0
                with zf.open(member) as src_f, open(dest_path, 'wb') as dst_f:
                    while True:
                        chunk = src_f.read(64 * 1024)
                        if not chunk:
                            break
                        extracted_file += len(chunk)
                        extracted_total += len(chunk)
                        if extracted_file > _MAX_RESTORE_ZIP_FILE_BYTES:
                            raise ValueError(
                                f"백업 ZIP 안 파일이 너무 큽니다: {member.filename}"
                            )
                        if extracted_total > _MAX_RESTORE_ZIP_TOTAL_BYTES:
                            raise ValueError("백업 ZIP 압축 해제 크기가 너무 큽니다.")
                        dst_f.write(chunk)

        extracted_db = os.path.join(extract_dir, 'billiards.db')
        db_restored = False
        if os.path.exists(extracted_db):
            _replace_sqlite_db_safely(extracted_db)
            db_restored = True

        restored_files = []
        for root, dirs, files in os.walk(extract_dir):
            dirs[:] = [d for d in dirs if d not in _BACKUP_EXCLUDE_DIRS]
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
                restored_files.append(rel_path.replace('\\', '/'))

        if not db_restored and not restored_files:
            raise ValueError("ZIP 파일 내에 복원할 소스코드나 데이터베이스가 없습니다.")

        return db_restored, len(restored_files)


def _save_pre_restore_safety_backup():
    """복원 직전 현재 서버의 소스+DB 상태를 백업 보관 폴더에 안전 백업으로 자동 보관합니다."""
    backup_dir = _get_backups_dir()
    ts = datetime.now().strftime('%Y%m%d_%H%M%S')
    safety_path = os.path.join(backup_dir, f'auto_pre_restore_{ts}.zip')
    zip_buf, _ = _build_full_backup_zip_bytes()
    with open(safety_path, 'wb') as f:
        f.write(zip_buf.getvalue())
    return os.path.basename(safety_path)


def _replace_sqlite_db_safely(new_db_path):
    """헤더·PRAGMA integrity_check·필수 테이블 검증을 통과한 SQLite 파일로 기존 billiards.db(WAL/SHM 정리 포함)를 원자적으로 교체합니다."""
    with open(new_db_path, 'rb') as f:
        header = f.read(16)
    if header != b'SQLite format 3\x00':
        raise ValueError("유효한 SQLite 데이터베이스 파일이 아닙니다.")

    test_conn = None
    try:
        test_conn = sqlite3.connect(new_db_path)
        cur = test_conn.cursor()
        integrity_row = cur.execute("PRAGMA integrity_check").fetchone()
        if not integrity_row or integrity_row[0] != 'ok':
            raise ValueError("손상된 SQLite 데이터베이스 파일입니다.")

        tables = {
            r[0] for r in cur.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        required_tables = ('admins', 'clubs', 'players', 'table_users')
        missing_tables = [t for t in required_tables if t not in tables]
        if missing_tables:
            raise ValueError(f"필수 테이블({', '.join(missing_tables)})이 없는 비정상 DB 파일입니다.")
    except sqlite3.DatabaseError as db_err:
        raise ValueError(f"손상되었거나 읽을 수 없는 SQLite 데이터베이스 파일입니다: {db_err}")
    finally:
        if test_conn is not None:
            test_conn.close()

    tmp_replace_path = f"{DB_PATH}.restore_staging_{os.getpid()}"
    try:
        shutil.copy2(new_db_path, tmp_replace_path)
        for suffix in ('-wal', '-shm'):
            wal_path = DB_PATH + suffix
            if os.path.exists(wal_path):
                try:
                    os.remove(wal_path)
                except OSError:
                    pass
        os.replace(tmp_replace_path, DB_PATH)
    except Exception:
        if os.path.exists(tmp_replace_path):
            try:
                os.remove(tmp_replace_path)
            except OSError:
                pass
        raise

    init_db()
