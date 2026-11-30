# routes/club_backup_browser_routes.py
# -*- coding: utf-8 -*-

import os
import subprocess
from flask import request, jsonify

try:
    from routes.club_routes import club_bp
except ImportError:
    from club_routes import club_bp

try:
    from routes.auth_routes import admin_required
except ImportError:
    from auth_routes import admin_required

try:
    from routes.club_backup_helpers import (
        DEFAULT_RCLONE_BIN_PATH,
        DEFAULT_RCLONE_CONFIG_PATH,
        _get_project_root_dir,
        _find_rclone_executable,
        _build_rclone_base_cmd,
        _parse_extra_args,
        _split_rclone_remote,
        _compose_rclone_remote,
        _get_auto_backup_settings,
    )
except ImportError:
    from club_backup_helpers import (
        DEFAULT_RCLONE_BIN_PATH,
        DEFAULT_RCLONE_CONFIG_PATH,
        _get_project_root_dir,
        _find_rclone_executable,
        _build_rclone_base_cmd,
        _parse_extra_args,
        _split_rclone_remote,
        _compose_rclone_remote,
        _get_auto_backup_settings,
    )


# =========================================================================
# 로컬/마운트 경로 및 rclone 원격 폴더 탐색기 · 연결 테스트 API (관리자 인증 필수)
# =========================================================================

@club_bp.route('/api/backups/browse_local', methods=['GET'])
@admin_required
def browse_local_backup_folders():
    """서버 로컬 및 rclone 마운트(/volume1/Plex/rclone 등) 폴더·설정파일·실행파일을 탐색하는 API"""
    req_path = (request.args.get('path') or '').strip()
    mode = (request.args.get('mode') or 'dir').strip()  # 'dir' | 'file'

    project_root = _get_project_root_dir()
    candidate_defaults = [
        req_path,
        '/volume1/Plex/rclone',
        '/volume1/docker/ff/db',
        '/usr/bin',
        '/volume1',
        '/volume',
        project_root
    ]

    resolved = None
    for cand in candidate_defaults:
        if not cand:
            continue
        abs_c = os.path.abspath(cand)
        if os.path.isfile(abs_c):
            resolved = os.path.dirname(abs_c)
            break
        if os.path.isdir(abs_c):
            resolved = abs_c
            break
        parent_c = os.path.dirname(abs_c)
        if parent_c and os.path.isdir(parent_c):
            resolved = parent_c
            break

    if not resolved:
        resolved = '/'

    parent_path = os.path.dirname(resolved) if resolved != '/' else None

    dirs = []
    files = []
    read_error = ''
    try:
        for entry in sorted(os.listdir(resolved)):
            if entry.startswith('.'):
                continue
            full_e = os.path.join(resolved, entry)
            if os.path.isdir(full_e):
                dirs.append(entry)
            elif mode == 'file' and os.path.isfile(full_e):
                files.append(entry)
    except OSError as e:
        read_error = str(e)

    shortcuts = []
    for label, spath in [
        ('rclone 마운트 (/volume1/Plex/rclone)', '/volume1/Plex/rclone'),
        ('rclone.conf 폴더 (/volume1/docker/ff/db)', '/volume1/docker/ff/db'),
        ('바이너리 폴더 (/usr/bin)', '/usr/bin'),
        ('NAS 볼륨1 (/volume1)', '/volume1'),
        ('프로젝트 폴더', project_root)
    ]:
        if os.path.isdir(spath):
            shortcuts.append({"label": label, "path": os.path.abspath(spath)})

    return jsonify({
        "status": "ok",
        "current_path": resolved,
        "parent_path": parent_path,
        "dirs": dirs,
        "files": files,
        "shortcuts": shortcuts,
        "error": read_error
    })


@club_bp.route('/api/backups/mkdir_local', methods=['POST'])
@admin_required
def mkdir_local_backup_folder():
    """로컬/마운트 탐색기 현재 위치에 새 하위 폴더를 생성하는 API"""
    req = request.get_json(force=True)
    parent_path = (req.get('parent_path') or '').strip()
    folder_name = (req.get('folder_name') or '').strip()

    if not parent_path or not os.path.isdir(parent_path):
        return jsonify({"status": "error", "message": "상위 폴더 경로가 유효하지 않습니다."}), 400
    if not folder_name or '/' in folder_name or '\\' in folder_name or folder_name in ('.', '..'):
        return jsonify({"status": "error", "message": "올바른 새 폴더 이름을 입력해주세요."}), 400

    new_path = os.path.abspath(os.path.join(parent_path, folder_name))
    if os.path.dirname(new_path) != os.path.abspath(parent_path):
        return jsonify({"status": "error", "message": "허용되지 않는 폴더 경로입니다."}), 400

    try:
        os.makedirs(new_path, exist_ok=True)
        return jsonify({"status": "ok", "created_path": new_path})
    except OSError as e:
        return jsonify({"status": "error", "message": f"폴더 생성 실패: {str(e)}"}), 500


@club_bp.route('/api/backups/browse_rclone', methods=['GET'])
@admin_required
def browse_rclone_remote_folders():
    """rclone.conf에 등록된 리모트 목록 및 클라우드 원격지 하위 폴더를 실시간 탐색하는 API"""
    settings = _get_auto_backup_settings()
    bin_path = (request.args.get('bin_path') or settings['rclone_bin_path'] or DEFAULT_RCLONE_BIN_PATH).strip()
    config_path = (request.args.get('config_path') or settings['rclone_config_path'] or DEFAULT_RCLONE_CONFIG_PATH).strip()
    req_remote = (request.args.get('remote') or '').strip()
    req_subpath = (request.args.get('subpath') or '').strip().strip('/')

    rclone_bin = _find_rclone_executable(bin_path)
    if not rclone_bin:
        return jsonify({
            "status": "error",
            "message": f"지정한 경로에서 rclone 실행 파일을 찾을 수 없습니다: {bin_path}",
            "remotes": [],
            "dirs": []
        }), 400

    base_cmd = _build_rclone_base_cmd(rclone_bin, config_path)

    remotes = []
    try:
        rem_proc = subprocess.run(
            [*base_cmd, 'listremotes'],
            capture_output=True,
            text=True,
            timeout=15
        )
        if rem_proc.returncode == 0:
            remotes = [line.strip() for line in rem_proc.stdout.splitlines() if line.strip()]
    except Exception:
        remotes = []

    default_rem_with_colon = f"{settings['rclone_remote_name']}:"
    if not req_remote:
        if default_rem_with_colon in remotes:
            req_remote = default_rem_with_colon
        elif remotes:
            req_remote = remotes[0]
        else:
            req_remote = default_rem_with_colon
    elif ':' not in req_remote:
        req_remote = f"{req_remote}:"
    else:
        r_part, p_part = req_remote.split(':', 1)
        req_remote = f"{r_part}:"
        if not req_subpath and p_part.strip('/'):
            req_subpath = p_part.strip('/')

    if req_remote not in remotes:
        remotes.insert(0, req_remote)

    full_remote_path = f"{req_remote}{req_subpath}" if req_subpath else req_remote

    dirs = []
    browse_err = ''
    try:
        lsf_proc = subprocess.run(
            [*base_cmd, 'lsf', '--dirs-only', full_remote_path],
            capture_output=True,
            text=True,
            timeout=25
        )
        if lsf_proc.returncode == 0:
            dirs = sorted([
                line.strip().rstrip('/')
                for line in lsf_proc.stdout.splitlines()
                if line.strip()
            ])
        else:
            browse_err = (lsf_proc.stderr or lsf_proc.stdout or '원격 폴더 조회 실패').strip().splitlines()[-1][:140]
    except subprocess.TimeoutExpired:
        browse_err = '원격 클라우드 응답 시간 초과 (25초)'
    except Exception as e:
        browse_err = str(e)[:140]

    return jsonify({
        "status": "ok",
        "bin_path": rclone_bin,
        "config_path": config_path,
        "config_exists": os.path.isfile(config_path),
        "remotes": remotes,
        "current_remote": req_remote,
        "subpath": req_subpath,
        "full_remote_path": full_remote_path,
        "dirs": dirs,
        "error": browse_err
    })


@club_bp.route('/api/backups/mkdir_rclone', methods=['POST'])
@admin_required
def mkdir_rclone_remote_folder():
    """rclone 클라우드 원격지 현재 위치에 새 하위 폴더를 생성하는 API"""
    req = request.get_json(force=True)
    settings = _get_auto_backup_settings()
    bin_path = (req.get('bin_path') or settings['rclone_bin_path'] or DEFAULT_RCLONE_BIN_PATH).strip()
    config_path = (req.get('config_path') or settings['rclone_config_path'] or DEFAULT_RCLONE_CONFIG_PATH).strip()
    remote = (req.get('remote') or f"{settings['rclone_remote_name']}:").strip()
    subpath = (req.get('subpath') or '').strip().strip('/')
    folder_name = (req.get('folder_name') or '').strip().strip('/')

    if ':' not in remote:
        remote = f"{remote}:"
    else:
        remote = remote.split(':', 1)[0] + ':'

    if not folder_name or '/' in folder_name or '\\' in folder_name or folder_name in ('.', '..'):
        return jsonify({"status": "error", "message": "올바른 새 폴더 이름을 입력해주세요."}), 400

    rclone_bin = _find_rclone_executable(bin_path)
    if not rclone_bin:
        return jsonify({"status": "error", "message": f"rclone 실행 파일을 찾을 수 없습니다: {bin_path}"}), 400

    new_subpath = f"{subpath}/{folder_name}" if subpath else folder_name
    target_remote_path = f"{remote}{new_subpath}"
    base_cmd = _build_rclone_base_cmd(rclone_bin, config_path)

    try:
        proc = subprocess.run(
            [*base_cmd, 'mkdir', target_remote_path],
            capture_output=True,
            text=True,
            timeout=25
        )
        if proc.returncode != 0:
            err_msg = (proc.stderr or proc.stdout or '원격 폴더 생성 실패').strip().splitlines()[-1][:140]
            return jsonify({"status": "error", "message": f"원격 폴더 생성 실패: {err_msg}"}), 400
        return jsonify({
            "status": "ok",
            "new_subpath": new_subpath,
            "full_remote_path": target_remote_path
        })
    except Exception as e:
        return jsonify({"status": "error", "message": f"원격 폴더 생성 중 오류: {str(e)}"}), 500


@club_bp.route('/api/backups/rclone/test', methods=['POST'])
@admin_required
def test_rclone_connection():
    """사용자 지정 rclone 실행 파일, --config 설정파일, remote_name, 원격 경로 및 추가 옵션을 검증하는 연결 테스트 API"""
    req = request.get_json(force=True)
    settings = _get_auto_backup_settings()

    bin_path = (req.get('rclone_bin_path') or settings['rclone_bin_path'] or DEFAULT_RCLONE_BIN_PATH).strip()
    config_path = (req.get('rclone_config_path') or settings['rclone_config_path'] or DEFAULT_RCLONE_CONFIG_PATH).strip()
    remote_name = (req.get('rclone_remote_name') or '').strip().rstrip(':')
    remote_path = (req.get('rclone_remote_path') or '').strip().strip('/')
    raw_remote = (req.get('rclone_remote') or '').strip()
    extra_args = (req.get('rclone_extra_args') or '').strip()

    if not remote_name and raw_remote:
        remote_name, parsed_path = _split_rclone_remote(raw_remote)
        if not remote_path:
            remote_path = parsed_path

    target_remote = _compose_rclone_remote(remote_name, remote_path, raw_remote)

    resolved_bin = _find_rclone_executable(bin_path)
    if not resolved_bin:
        return jsonify({
            "status": "error",
            "message": f"❌ rclone 실행 파일을 찾을 수 없거나 실행 권한이 없습니다.\n경로: {bin_path}"
        }), 400

    if config_path and not os.path.isfile(config_path):
        return jsonify({
            "status": "error",
            "message": f"❌ 지정한 rclone 설정 파일(--config)이 존재하지 않습니다.\n경로: {config_path}"
        }), 400

    base_cmd = [resolved_bin, '--config', config_path] if config_path else [resolved_bin]

    # 1. rclone 버전 확인
    version_line = ''
    try:
        ver_proc = subprocess.run([resolved_bin, 'version'], capture_output=True, text=True, timeout=10)
        if ver_proc.returncode == 0 and ver_proc.stdout.strip():
            version_line = ver_proc.stdout.strip().splitlines()[0]
    except Exception:
        pass

    # 2. listremotes 확인
    try:
        rem_proc = subprocess.run([*base_cmd, 'listremotes'], capture_output=True, text=True, timeout=15)
        if rem_proc.returncode != 0:
            err_msg = (rem_proc.stderr or rem_proc.stdout or 'listremotes 실행 실패').strip()[:200]
            return jsonify({
                "status": "error",
                "message": f"❌ rclone 설정 파일 읽기 실패:\n{err_msg}"
            }), 400
        remotes = [line.strip() for line in rem_proc.stdout.splitlines() if line.strip()]
    except subprocess.TimeoutExpired:
        return jsonify({"status": "error", "message": "❌ rclone 응답 시간 초과 (15초)"}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"❌ rclone 실행 오류: {str(e)}"}), 400

    expected_colon = f"{remote_name}:" if remote_name else ''
    remote_found = (expected_colon in remotes) if expected_colon else bool(remotes)

    # 3. 원격 경로 접근 테스트 (lsf --dirs-only)
    remote_root = expected_colon or (remotes[0] if remotes else '')
    lsf_ok = False
    lsf_note = ''
    if remote_root:
        try:
            lsf_proc = subprocess.run(
                [*base_cmd, 'lsf', '--dirs-only', remote_root],
                capture_output=True,
                text=True,
                timeout=20
            )
            if lsf_proc.returncode == 0:
                lsf_ok = True
                dir_cnt = len([x for x in lsf_proc.stdout.splitlines() if x.strip()])
                lsf_note = f"원격 루트({remote_root}) 접근 정상 (하위 폴더 {dir_cnt}개 확인)"
            else:
                lsf_note = (lsf_proc.stderr or lsf_proc.stdout or '원격 조회 오류').strip().splitlines()[-1][:140]
        except Exception as e:
            lsf_note = str(e)[:120]

    extra_tokens = _parse_extra_args(extra_args)
    cmd_preview = ' '.join([*base_cmd, 'copy', '<백업파일.zip>', target_remote, *extra_tokens])

    if not remote_found:
        return jsonify({
            "status": "error",
            "remotes": remotes,
            "message": (
                f"⚠️ rclone 바이너리({version_line or resolved_bin}) 및 설정 파일은 정상이나,\n"
                f"입력한 remote_name '{remote_name}'이 설정 파일에 없습니다.\n"
                f"• 등록된 리모트 목록: {', '.join(remotes) if remotes else '없음'}"
            )
        }), 400

    if not lsf_ok:
        return jsonify({
            "status": "error",
            "remotes": remotes,
            "message": (
                f"⚠️ 리모트 '{expected_colon}'는 확인되었으나 원격 연결 응답에 오류가 있습니다.\n"
                f"• 상세: {lsf_note}"
            )
        }), 400

    return jsonify({
        "status": "ok",
        "remotes": remotes,
        "cmd_preview": cmd_preview,
        "message": (
            f"✅ rclone 연결 및 설정 검증 성공!\n"
            f"• 실행 파일: {resolved_bin} ({version_line})\n"
            f"• 설정 파일: {config_path or '기본 경로'}\n"
            f"• 대상 경로: {target_remote}\n"
            f"• 연결 상태: {lsf_note}"
        )
    })