# routes/backup/routes.py
# -*- coding: utf-8 -*-

import os
import tempfile
from datetime import datetime
from flask import request, jsonify, send_file
from database import get_db_connection

try:
    from routes.club_routes import club_bp
except ImportError:
    from club_routes import club_bp

try:
    from routes.auth_routes import admin_required
except ImportError:
    from auth_routes import admin_required

try:
    from routes.club_backup_helpers import (  # noqa: F401
        DEFAULT_LOCAL_BACKUP_DIR,
        DEFAULT_RCLONE_BIN_PATH,
        DEFAULT_RCLONE_CONFIG_PATH,
        DEFAULT_RCLONE_REMOTE_NAME,
        DEFAULT_RCLONE_REMOTE,
        DEFAULT_BACKUP_FILENAME_PREFIX,
        _DAILY_BACKUP_RE,
        _parse_cron_expression,
        _normalize_hhmm,
        _sanitize_backup_filename_prefix,
        _find_rclone_executable,
        _split_rclone_remote,
        _compose_rclone_remote,
        _normalize_rclone_remote,
        _get_auto_backup_settings,
        _compute_schedule_info,
        _get_backups_dir,
        _resolve_safe_backup_filepath,
        _prune_old_daily_backups,
    )
    from routes.club_backup_engine import (  # noqa: F401
        _upload_backup_to_rclone,
        _build_full_backup_zip_bytes,
        ensure_daily_auto_backup,
        _ensure_backup_scheduler_started,
        _extract_zip_backup_to_system,
        _save_pre_restore_safety_backup,
        _replace_sqlite_db_safely,
    )
except ImportError:
    from club_backup_helpers import (  # noqa: F401
        DEFAULT_LOCAL_BACKUP_DIR,
        DEFAULT_RCLONE_BIN_PATH,
        DEFAULT_RCLONE_CONFIG_PATH,
        DEFAULT_RCLONE_REMOTE_NAME,
        DEFAULT_RCLONE_REMOTE,
        DEFAULT_BACKUP_FILENAME_PREFIX,
        _DAILY_BACKUP_RE,
        _parse_cron_expression,
        _normalize_hhmm,
        _sanitize_backup_filename_prefix,
        _find_rclone_executable,
        _split_rclone_remote,
        _compose_rclone_remote,
        _normalize_rclone_remote,
        _get_auto_backup_settings,
        _compute_schedule_info,
        _get_backups_dir,
        _resolve_safe_backup_filepath,
        _prune_old_daily_backups,
    )
    from club_backup_engine import (  # noqa: F401
        _upload_backup_to_rclone,
        _build_full_backup_zip_bytes,
        ensure_daily_auto_backup,
        _ensure_backup_scheduler_started,
        _extract_zip_backup_to_system,
        _save_pre_restore_safety_backup,
        _replace_sqlite_db_safely,
    )


# 복원 업로드 파일(.zip/.db) 자체의 크기 상한 (1GB).
# 엔진의 압축 해제 상한(전체 1GB)과 같은 수준으로, 거대한 업로드가
# 임시 디스크를 채우는 것을 막는다. 정상 백업은 수십 MB 수준이다.
_MAX_RESTORE_UPLOAD_BYTES = 1024 * 1024 * 1024


def _save_restore_upload_bounded(upload, dest_path):
    """업로드 파일을 상한까지만 저장합니다. 상한 초과 시 ValueError."""
    stream = getattr(upload, 'stream', None) or upload
    try:
        stream.seek(0)
    except (AttributeError, OSError, ValueError):
        pass
    total = 0
    with open(dest_path, 'wb') as out_f:
        while total <= _MAX_RESTORE_UPLOAD_BYTES:
            chunk = stream.read(min(64 * 1024, _MAX_RESTORE_UPLOAD_BYTES + 1 - total))
            if not chunk:
                break
            total += len(chunk)
            if total > _MAX_RESTORE_UPLOAD_BYTES:
                raise ValueError(
                    "복원 파일이 너무 큽니다. "
                    f"(최대 {_MAX_RESTORE_UPLOAD_BYTES // (1024 * 1024)}MB)"
                )
            out_f.write(chunk)
    return total


# =========================================================================
# 1. 백그라운드 스케줄러 기동 훅
# =========================================================================

@club_bp.record_once
def _on_club_bp_registered(state):
    """블루프린트 등록 시 백그라운드 자동 백업 스케줄러 스레드를 즉시 기동합니다."""
    _ensure_backup_scheduler_started()


@club_bp.before_app_request
def _auto_daily_backup_hook():
    """
    백그라운드 자동 백업 스케줄러 스레드 생존만 보장합니다.
    (실제 주기 점검 및 백업 실행은 30초 주기의 AutoBackupScheduler 백그라운드 스레드가 전담하여
    매 API 요청마다 발생하는 불필요한 DB 연결 및 락 경합을 방지합니다.)
    """
    if request.path.startswith('/static/'):
        return
    _ensure_backup_scheduler_started()


# =========================================================================
# 2. 백업 설정 · 목록 조회 · 즉시 실행 · rclone 업로드 · 시점 복원 API (관리자 인증 필수)
# =========================================================================

@club_bp.route('/api/backups/auto', methods=['GET'])
@admin_required
def list_auto_backups():
    """로컬 디스크 및 rclone 백업 설정·주기(Cron 포함)·보관 목록을 조회하는 API"""
    try:
        ensure_daily_auto_backup(force=False, sync_rclone=False)
    except Exception:
        pass

    settings = _get_auto_backup_settings()
    enabled = settings['enabled']
    retention_days = settings['retention_days']
    configured_local_dir = settings['local_dir']
    rclone_enabled = settings['rclone_enabled']
    rclone_bin_path = settings['rclone_bin_path']
    rclone_config_path = settings['rclone_config_path']
    rclone_remote = settings['rclone_remote']
    rclone_remote_name = settings['rclone_remote_name']
    rclone_remote_path = settings['rclone_remote_path']
    rclone_extra_args = settings['rclone_extra_args']
    last_rclone_status = settings['last_rclone_status']

    schedule_desc, next_run_at = _compute_schedule_info(settings)
    backup_dir = _get_backups_dir(configured_local_dir)
    now_dt = datetime.now()
    today_ymd = now_dt.strftime('%Y%m%d')

    files_info = []
    try:
        names = sorted(os.listdir(backup_dir), reverse=True)
    except OSError:
        names = []

    for fname in names:
        if not fname.endswith('.zip') or fname.startswith('.tmp_'):
            continue
        full_path = os.path.join(backup_dir, fname)
        if not os.path.isfile(full_path):
            continue

        stat = os.stat(full_path)
        mtime_str = datetime.fromtimestamp(stat.st_mtime).strftime('%Y-%m-%d %H:%M:%S')
        size_bytes = stat.st_size
        size_kb = round(size_bytes / 1024, 1)

        m_daily = _DAILY_BACKUP_RE.match(fname)
        if m_daily:
            b_type = 'daily'
            b_label = '자동백업'
            raw_ymd = m_daily.group(1)
            date_label = f"{raw_ymd[:4]}-{raw_ymd[4:6]}-{raw_ymd[6:8]}"
            is_today_item = (raw_ymd == today_ymd)
        elif fname.startswith('auto_pre_restore_'):
            b_type = 'safety'
            b_label = '복원전 안전백업'
            date_label = mtime_str[:10]
            is_today_item = False
        else:
            b_type = 'manual'
            b_label = '수동 보관백업'
            date_label = mtime_str[:10]
            is_today_item = False

        files_info.append({
            "filename": fname,
            "backup_type": b_type,
            "type_label": b_label,
            "date_label": date_label,
            "modified_at": mtime_str,
            "size_bytes": size_bytes,
            "size_kb": size_kb,
            "is_today": is_today_item
        })

    files_info.sort(key=lambda x: (x['modified_at'], x['filename']), reverse=True)
    today_daily_files = [x for x in files_info if x['backup_type'] == 'daily' and x['is_today']]
    today_backed_up = len(today_daily_files) > 0
    today_filename = (
        today_daily_files[0]['filename']
        if today_backed_up
        else f"{settings['filename_prefix']}{now_dt.strftime('%Y%m%d_%H%M%S')}.zip"
    )

    return jsonify({
        "status": "ok",
        "enabled": enabled,
        "retention_days": retention_days,
        "filename_prefix": settings['filename_prefix'],
        "local_dir": configured_local_dir,
        "actual_dir": backup_dir,
        "rclone_enabled": rclone_enabled,
        "rclone_bin_path": rclone_bin_path,
        "rclone_config_path": rclone_config_path,
        "rclone_config_exists": os.path.isfile(rclone_config_path),
        "rclone_remote": rclone_remote,
        "rclone_remote_name": rclone_remote_name,
        "rclone_remote_path": rclone_remote_path,
        "rclone_extra_args": rclone_extra_args,
        "rclone_available": bool(_find_rclone_executable(rclone_bin_path)),
        "last_rclone_status": last_rclone_status,
        "schedule_mode": settings['schedule_mode'],
        "schedule_time": settings['schedule_time'],
        "interval_hours": settings['interval_hours'],
        "weekly_day": settings['weekly_day'],
        "cron_expr": settings['cron_expr'],
        "schedule_desc": schedule_desc,
        "last_run_at": settings['last_run_at'],
        "next_run_at": next_run_at,
        "today_backed_up": today_backed_up,
        "today_filename": today_filename,
        "total_count": len(files_info),
        "daily_count": sum(1 for x in files_info if x['backup_type'] == 'daily'),
        "backups": files_info
    })


@club_bp.route('/api/backups/auto/config', methods=['POST'])
@admin_required
def update_auto_backup_config():
    """자동 백업 사용 여부, 주기(매일/간격/매주/Cron), 보관 일수, 로컬 경로 및 커스텀 rclone 설정을 저장하는 API"""
    req = request.get_json(force=True)
    prev_settings = _get_auto_backup_settings()

    raw_enabled = req.get('auto_backup_enabled', prev_settings['enabled'])
    enabled = (raw_enabled.lower() != 'false') if isinstance(raw_enabled, str) else bool(raw_enabled)

    try:
        retention_days = int(req.get('auto_backup_retention_days', prev_settings['retention_days']))
    except (ValueError, TypeError):
        retention_days = prev_settings['retention_days']
    if retention_days <= 0:
        retention_days = 0
    else:
        retention_days = max(1, min(3650, retention_days))

    local_dir = (req.get('auto_backup_local_dir') or prev_settings['local_dir'] or DEFAULT_LOCAL_BACKUP_DIR).strip() or DEFAULT_LOCAL_BACKUP_DIR

    raw_rclone_en = req.get('auto_backup_rclone_enabled', prev_settings['rclone_enabled'])
    rclone_enabled = (raw_rclone_en.lower() != 'false') if isinstance(raw_rclone_en, str) else bool(raw_rclone_en)

    rclone_bin_path = (
        req.get('auto_backup_rclone_bin')
        or prev_settings['rclone_bin_path']
        or DEFAULT_RCLONE_BIN_PATH
    ).strip() or DEFAULT_RCLONE_BIN_PATH

    rclone_config_path = (
        req.get('auto_backup_rclone_config')
        if req.get('auto_backup_rclone_config') is not None
        else prev_settings['rclone_config_path']
    ).strip()

    if 'auto_backup_rclone_remote_name' in req or 'auto_backup_rclone_remote_path' in req:
        r_name = (req.get('auto_backup_rclone_remote_name') or '').strip().rstrip(':')
        r_path = (req.get('auto_backup_rclone_remote_path') or '').strip().strip('/')
        if not r_name and req.get('auto_backup_rclone_remote'):
            r_name, parsed_p = _split_rclone_remote(req.get('auto_backup_rclone_remote'))
            if not r_path:
                r_path = parsed_p
        r_name = r_name or prev_settings['rclone_remote_name'] or DEFAULT_RCLONE_REMOTE_NAME
        rclone_remote = _compose_rclone_remote(r_name, r_path)
        rclone_remote_name = r_name
        rclone_remote_path = r_path
    else:
        raw_rem = (req.get('auto_backup_rclone_remote') or prev_settings['rclone_remote'] or DEFAULT_RCLONE_REMOTE).strip()
        rclone_remote = _normalize_rclone_remote(raw_rem)
        rclone_remote_name, rclone_remote_path = _split_rclone_remote(rclone_remote)

    rclone_extra_args = (
        req.get('auto_backup_rclone_extra_args')
        if req.get('auto_backup_rclone_extra_args') is not None
        else prev_settings['rclone_extra_args']
    ).strip()

    schedule_mode = (req.get('auto_backup_schedule_mode') or prev_settings['schedule_mode'] or 'daily').strip()
    if schedule_mode not in ('daily', 'interval', 'weekly', 'cron'):
        schedule_mode = 'daily'

    schedule_time = _normalize_hhmm(req.get('auto_backup_schedule_time') or prev_settings['schedule_time'], '03:00')
    try:
        interval_hours = max(1, min(168, int(req.get('auto_backup_interval_hours', prev_settings['interval_hours']))))
    except (ValueError, TypeError):
        interval_hours = prev_settings['interval_hours']

    try:
        weekly_day = max(0, min(6, int(req.get('auto_backup_weekly_day', prev_settings['weekly_day']))))
    except (ValueError, TypeError):
        weekly_day = prev_settings['weekly_day']

    cron_expr = (req.get('auto_backup_cron_expr') or prev_settings['cron_expr'] or '0 3 * * *').strip() or '0 3 * * *'
    if schedule_mode == 'cron':
        try:
            _parse_cron_expression(cron_expr)
        except ValueError as ve:
            return jsonify({"status": "error", "message": f"Cron 표현식 오류: {str(ve)}"}), 400

    filename_prefix = _sanitize_backup_filename_prefix(
        req.get('auto_backup_filename_prefix')
        if req.get('auto_backup_filename_prefix') is not None
        else prev_settings.get('filename_prefix')
    )

    conn = get_db_connection()
    conn.execute('''
        CREATE TABLE IF NOT EXISTS system_config (
            key TEXT PRIMARY KEY,
            value TEXT
        )
    ''')
    pairs = [
        ('auto_backup_enabled', 'true' if enabled else 'false'),
        ('auto_backup_retention_days', str(retention_days)),
        ('auto_backup_local_dir', local_dir),
        ('auto_backup_rclone_enabled', 'true' if rclone_enabled else 'false'),
        ('auto_backup_rclone_bin', rclone_bin_path),
        ('auto_backup_rclone_config', rclone_config_path),
        ('auto_backup_rclone_remote', rclone_remote),
        ('auto_backup_rclone_remote_name', rclone_remote_name),
        ('auto_backup_rclone_remote_path', rclone_remote_path),
        ('auto_backup_rclone_extra_args', rclone_extra_args),
        ('auto_backup_schedule_mode', schedule_mode),
        ('auto_backup_schedule_time', schedule_time),
        ('auto_backup_interval_hours', str(interval_hours)),
        ('auto_backup_weekly_day', str(weekly_day)),
        ('auto_backup_cron_expr', cron_expr),
        ('auto_backup_filename_prefix', filename_prefix),
        ('auto_backup_last_run_slot', '')
    ]
    for k, v in pairs:
        conn.execute(
            "INSERT INTO system_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (k, v)
        )
    conn.commit()
    conn.close()

    actual_dir = _get_backups_dir(local_dir)
    _prune_old_daily_backups(actual_dir, retention_days)

    updated_settings = _get_auto_backup_settings()
    schedule_desc, next_run_at = _compute_schedule_info(updated_settings)

    if enabled:
        try:
            ensure_daily_auto_backup(force=False, sync_rclone=False)
        except Exception:
            pass

    return jsonify({
        "status": "ok",
        "enabled": enabled,
        "retention_days": retention_days,
        "filename_prefix": filename_prefix,
        "local_dir": local_dir,
        "actual_dir": actual_dir,
        "rclone_enabled": rclone_enabled,
        "rclone_bin_path": rclone_bin_path,
        "rclone_config_path": rclone_config_path,
        "rclone_remote": rclone_remote,
        "rclone_remote_name": rclone_remote_name,
        "rclone_remote_path": rclone_remote_path,
        "rclone_extra_args": rclone_extra_args,
        "schedule_mode": schedule_mode,
        "schedule_desc": schedule_desc,
        "next_run_at": next_run_at
    })


@club_bp.route('/api/backups/auto/run', methods=['POST'])
@admin_required
def run_auto_backup_now():
    """통합 백업을 로컬 디스크에 즉시 생성하고 rclone 원격지에도 즉시 업로드하는 API"""
    try:
        res = ensure_daily_auto_backup(force=True, sync_rclone=True)
        retention_label = '기간제한없음' if int(res['retention_days']) <= 0 else f"최근 {res['retention_days']}일"
        msg_lines = [
            f"✅ 로컬 백업 저장 완료: {res['local_dir']}/{res['filename']} (보관 한도: {retention_label})"
        ]
        if res.get('rclone_result'):
            rc = res['rclone_result']
            msg_lines.append(f"☁️ rclone 업로드: {rc['message']}")
        return jsonify({
            "status": "ok",
            "result": res,
            "message": "\n".join(msg_lines)
        })
    except Exception as e:
        return jsonify({"status": "error", "message": f"자동 백업 실행 실패: {str(e)}"}), 500


@club_bp.route('/api/backups/auto/rclone_upload', methods=['POST'])
@admin_required
def upload_specific_backup_to_rclone():
    """보관 중인 특정 백업 파일을 지정된 rclone 원격지로 즉시 업로드하는 API"""
    req = request.get_json(force=True)
    filename = (req.get('filename') or '').strip()
    target_path = _resolve_safe_backup_filepath(filename)
    if not target_path or not os.path.isfile(target_path):
        return jsonify({"status": "error", "message": "업로드할 백업 파일을 찾을 수 없습니다."}), 404

    settings = _get_auto_backup_settings()
    bin_path = (req.get('rclone_bin_path') or settings['rclone_bin_path'] or DEFAULT_RCLONE_BIN_PATH).strip()
    config_path = (req.get('rclone_config_path') or settings['rclone_config_path'] or DEFAULT_RCLONE_CONFIG_PATH).strip()
    rclone_remote = _normalize_rclone_remote(req.get('rclone_remote') or settings['rclone_remote'] or DEFAULT_RCLONE_REMOTE)
    extra_args = req.get('rclone_extra_args') if req.get('rclone_extra_args') is not None else settings['rclone_extra_args']

    rc = _upload_backup_to_rclone(target_path, rclone_remote, None, config_path, bin_path, extra_args)

    if rc['ok']:
        return jsonify({"status": "ok", "message": f"☁️ rclone 업로드 완료!\n{rc['message']}"})
    return jsonify({"status": "error", "message": f"rclone 업로드 실패: {rc['message']}"}), 400


@club_bp.route('/api/backups/auto/download/<filename>', methods=['GET'])
@admin_required
def download_auto_backup_file(filename):
    """로컬 백업 보관 폴더에 있는 특정 백업 .zip 파일을 다운로드하는 API"""
    target_path = _resolve_safe_backup_filepath(filename)
    if not target_path or not os.path.isfile(target_path):
        return jsonify({"status": "error", "message": "요청한 백업 파일을 찾을 수 없습니다."}), 404

    return send_file(
        target_path,
        mimetype='application/zip',
        as_attachment=True,
        download_name=os.path.basename(target_path)
    )


@club_bp.route('/api/backups/auto/restore', methods=['POST'])
@admin_required
def restore_auto_backup_file():
    """로컬 백업 보관 폴더에 있는 특정 날짜 백업 파일로 즉시 복원하는 API"""
    req = request.get_json(force=True)
    filename = (req.get('filename') or '').strip()
    target_path = _resolve_safe_backup_filepath(filename)

    if not target_path or not os.path.isfile(target_path):
        return jsonify({"status": "error", "message": "복원할 백업 파일을 찾을 수 없습니다."}), 404

    try:
        safety_backup_name = _save_pre_restore_safety_backup()
        db_restored, src_count = _extract_zip_backup_to_system(target_path)
        return jsonify({
            "status": "ok",
            "db_restored": db_restored,
            "source_restored_count": src_count,
            "safety_backup": safety_backup_name,
            "message": (
                f"[{os.path.basename(target_path)}] 시점으로 복원이 완료되었습니다!\n"
                f"(DB 복원: {'O' if db_restored else 'X'}, 소스코드 {src_count}개 파일 복원)\n"
                f"※ 복원 직전 상태는 {safety_backup_name} 에 안전 보관되었습니다."
            )
        })
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"백업 복원 중 오류 발생: {str(e)}"}), 500


@club_bp.route('/api/backups/auto/<filename>', methods=['DELETE'])
@admin_required
def delete_auto_backup_file(filename):
    """로컬 백업 보관 폴더의 특정 백업 파일을 삭제하는 API"""
    target_path = _resolve_safe_backup_filepath(filename)
    if not target_path or not os.path.isfile(target_path):
        return jsonify({"status": "error", "message": "삭제할 백업 파일을 찾을 수 없습니다."}), 404

    try:
        os.remove(target_path)
        return jsonify({"status": "ok"})
    except Exception as e:
        return jsonify({"status": "error", "message": f"삭제 실패: {str(e)}"}), 500


@club_bp.route('/api/backup_full', methods=['GET'])
@admin_required
def backup_full_system():
    """전체 소스코드와 DB(billiards.db)를 하나의 .zip 파일로 다운로드하는 API"""
    try:
        zip_buf, _ = _build_full_backup_zip_bytes()
        ts = datetime.now().strftime('%Y%m%d_%H%M%S')
        filename = f"billiards_full_backup_{ts}.zip"
        return send_file(
            zip_buf,
            mimetype='application/zip',
            as_attachment=True,
            download_name=filename
        )
    except Exception as e:
        return jsonify({"status": "error", "message": f"통합 백업 생성 실패: {str(e)}"}), 500


@club_bp.route('/api/restore_full', methods=['POST'])
@admin_required
def restore_full_system():
    """통합 백업(.zip: 소스코드+DB) 또는 기존 단일 DB(.db) 파일을 안전하게 복원하는 API"""
    upload = request.files.get('backup_file')
    if not upload or not upload.filename:
        return jsonify({"status": "error", "message": "복원할 백업 파일(.zip 또는 .db)을 선택해주세요."}), 400

    filename = upload.filename.strip()
    lower_name = filename.lower()
    if not (lower_name.endswith('.zip') or lower_name.endswith('.db')):
        return jsonify({"status": "error", "message": ".zip 통합 백업 파일 또는 .db 데이터베이스 파일만 업로드할 수 있습니다."}), 400

    try:
        with tempfile.TemporaryDirectory() as tmp_dir:
            uploaded_path = os.path.join(tmp_dir, 'uploaded_backup')
            # 크기 상한을 먼저 검사해, 거부될 업로드 때문에 안전 백업까지
            # 만들지 않고 거대한 파일이 디스크를 채우지 않게 한다.
            _save_restore_upload_bounded(upload, uploaded_path)

            safety_backup_name = _save_pre_restore_safety_backup()

            if lower_name.endswith('.db'):
                _replace_sqlite_db_safely(uploaded_path)
                return jsonify({
                    "status": "ok",
                    "mode": "db_only",
                    "db_restored": True,
                    "source_restored_count": 0,
                    "safety_backup": safety_backup_name,
                    "message": f"데이터베이스(.db) 복원이 완료되었습니다. (이전 상태 자동 백업: {safety_backup_name})"
                })

            db_restored, src_count = _extract_zip_backup_to_system(uploaded_path)
            return jsonify({
                "status": "ok",
                "mode": "full_zip",
                "db_restored": db_restored,
                "source_restored_count": src_count,
                "safety_backup": safety_backup_name,
                "message": (
                    f"통합 복원 완료! (DB 복원: {'O' if db_restored else 'X'}, "
                    f"소스코드 {src_count}개 파일 복원)\n"
                    f"※ 복원 전 상태는 {safety_backup_name} 에 안전 보관되었습니다."
                )
            })

    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"복원 중 오류가 발생했습니다: {str(e)}"}), 500


# =========================================================================
# 3. 분할된 로컬/rclone 폴더 탐색기 및 연결 테스트 라우트 모듈 자동 등록
# =========================================================================

try:
    from routes import club_backup_browser_routes  # noqa: E402, F401
except ImportError:
    import club_backup_browser_routes  # noqa: E402, F401
