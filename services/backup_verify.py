# services/backup_verify.py  [신규 2026-11-28: 기능 1 - 백업 검증·실패 알림]
# -*- coding: utf-8 -*-
"""
백업 ZIP이 실제로 복원 가능한지 검증한다.

기존 백업(_build_full_backup_zip_bytes)은 ZIP 안에 billiards.db +
소스 파일 + backup_manifest.json을 넣지만, 그 ZIP이 깨졌는지,
DB가 손상됐는지 아무도 확인하지 않았다. 이 모듈은 다음을 검사한다.
  1) ZIP 자체 무결성 (testzip)
  2) backup_manifest.json 존재·파싱·db_included·파일 수 일치
  3) billiards.db 존재, 임시 추출 후 PRAGMA integrity_check == ok,
     PRAGMA foreign_key_check 위반 0건, 테이블 1개 이상
  4) 매니페스트에 적힌 소스 파일이 ZIP 안에 실제로 있는지

연동 (app.py에 2줄):
    from services.backup_verify import backup_verify_bp
    app.register_blueprint(backup_verify_bp)

그러면 아래 API가 생긴다 (관리자 전용).
    GET  /api/backups/auto/verify/<filename>   - 지정 백업 1건 검증
    POST /api/backups/auto/verify_latest       - 최신 백업 검증
    GET  /api/backups/auto/verify_status       - 마지막 검증 결과 조회
검증 결과는 system_config에 저장한다:
    auto_backup_last_verify_status  ("ok" / "fail")
    auto_backup_last_verify_at      ("2026-11-28 19:00:00")
    auto_backup_last_verify_detail  (검증 결과 JSON 문자열)

단독 실행도 된다:
    python -m services.backup_verify <백업.zip>
    python -m services.backup_verify --latest
"""
import json
import os
import re
import sqlite3
import tempfile
import zipfile
from datetime import datetime

from flask import Blueprint, jsonify

from routes.auth_routes import admin_required

try:
    from routes.club_backup_helpers import _get_backups_dir
except Exception:  # noqa: BLE001 - 헬퍼를 못 가져오면 프로젝트 내부 backups/로 폴백
    _get_backups_dir = None

_SAFE_FILENAME_RE = re.compile(r'^[a-zA-Z0-9_.\-]+\.zip$')

backup_verify_bp = Blueprint('backup_verify_bp', __name__)


def _now_str():
    return datetime.now().strftime('%Y-%m-%d %H:%M:%S')


def _set_verify_status(status, detail):
    """마지막 검증 결과를 system_config에 저장한다 (실패 알림의 근거)."""
    from database import get_db_connection
    conn = get_db_connection()
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS system_config (key TEXT PRIMARY KEY, value TEXT)"
        )
        for key, value in (
            ('auto_backup_last_verify_status', status),
            ('auto_backup_last_verify_at', _now_str()),
            ('auto_backup_last_verify_detail', json.dumps(detail, ensure_ascii=False)),
        ):
            conn.execute(
                "INSERT INTO system_config (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, str(value)),
            )
        conn.commit()
    finally:
        conn.close()


def _check_db_snapshot(db_path):
    """추출한 DB 스냅샷의 무결성을 검사한다. (오류 목록, 테이블 수)를 반환한다."""
    errors = []
    try:
        conn = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True, timeout=10.0)
    except sqlite3.Error as e:
        return [f"DB 열기 실패: {e}"], 0
    try:
        row = conn.execute("PRAGMA integrity_check").fetchone()
        if not row or str(row[0]).lower() != 'ok':
            errors.append(f"integrity_check 실패: {row[0] if row else '응답 없음'}")
        fk = conn.execute("PRAGMA foreign_key_check").fetchall()
        if fk:
            errors.append(f"foreign_key_check 위반 {len(fk)}건")
        tables = conn.execute(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table'"
        ).fetchone()[0]
        if tables < 1:
            errors.append("테이블이 0개 (빈 DB로 보임)")
        return errors, int(tables)
    except sqlite3.Error as e:
        return [f"DB 검사 중 오류: {e}"], 0
    finally:
        conn.close()


def verify_backup_zip(zip_path):
    """백업 ZIP 1건을 검증한다. 검증 결과 dict를 반환한다 (예외를 던지지 않는다)."""
    result = {
        'filename': os.path.basename(str(zip_path)),
        'checked_at': _now_str(),
        'status': 'fail',
        'checks': [],
        'errors': [],
        'manifest': None,
        'db_tables': 0,
    }

    def fail(msg):
        result['errors'].append(msg)

    if not os.path.isfile(zip_path):
        fail(f"파일이 없음: {zip_path}")
        return result
    if not _SAFE_FILENAME_RE.match(os.path.basename(str(zip_path))):
        fail("허용되지 않는 파일명 (.zip, 영문·숫자·._- 만 허용)")
        return result

    try:
        zf = zipfile.ZipFile(zip_path, 'r')
    except zipfile.BadZipFile:
        fail("ZIP 파일이 아님 (BadZipFile)")
        return result

    with zf:
        bad = zf.testzip()
        if bad:
            fail(f"ZIP 손상: {bad} 항목이 깨짐")
            return result
        result['checks'].append('zip 무결성(testzip) 통과')

        names = set(zf.namelist())
        if 'backup_manifest.json' not in names:
            fail("backup_manifest.json 없음")
            return result
        try:
            manifest = json.loads(zf.read('backup_manifest.json').decode('utf-8'))
        except (ValueError, UnicodeDecodeError) as e:
            fail(f"매니페스트 파싱 실패: {e}")
            return result
        result['manifest'] = manifest
        result['checks'].append('매니페스트 파싱 통과')
        if not manifest.get('db_included'):
            fail("매니페스트에 db_included가 아님 (DB 없음)")
        listed = manifest.get('source_files') or []
        missing = [f for f in listed if f not in names]
        if missing:
            fail(f"매니페스트 파일 {len(missing)}개가 ZIP에 없음 (예: {missing[0]})")
        else:
            result['checks'].append(f"소스 파일 {len(listed)}개 전부 존재")
        if manifest.get('source_file_count') not in (None, len(listed)):
            fail("매니페스트 source_file_count 불일치")

        if 'billiards.db' not in names:
            fail("billiards.db 없음")
            return result
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = os.path.join(tmp_dir, 'billiards.db')
            with open(db_path, 'wb') as out:
                out.write(zf.read('billiards.db'))
            db_errors, tables = _check_db_snapshot(db_path)
            result['db_tables'] = tables
            if db_errors:
                result['errors'].extend(db_errors)
                return result
            result['checks'].append(f"DB integrity_check 통과 (테이블 {tables}개)")

    result['status'] = 'ok' if not result['errors'] else 'fail'
    return result


def find_latest_backup_zip(backups_dir=None):
    """가장 최근 백업 ZIP 경로를 반환한다. 없으면 None."""
    if backups_dir:
        target = os.path.abspath(backups_dir)
    elif _get_backups_dir:
        target = _get_backups_dir()
    else:
        target = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'backups')
    try:
        names = [n for n in os.listdir(target) if n.endswith('.zip')]
    except OSError:
        return None
    if not names:
        return None
    newest = max(names, key=lambda n: os.path.getmtime(os.path.join(target, n)))
    return os.path.join(target, newest)


def verify_and_record(zip_path):
    """검증하고 결과를 system_config에 저장한 뒤 결과를 반환한다."""
    result = verify_backup_zip(zip_path)
    try:
        _set_verify_status(result['status'], result)
    except Exception:  # noqa: BLE001 - 상태 저장 실패가 검증 자체를 망치면 안 된다
        pass
    return result


def get_last_verify_status():
    """마지막 검증 결과를 조회한다. 없으면 status='never'."""
    from database import get_db_connection
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT key, value FROM system_config WHERE key LIKE 'auto_backup_last_verify_%'"
        ).fetchall()
    except Exception:  # noqa: BLE001
        return {'status': 'never', 'checked_at': '', 'detail': None}
    finally:
        conn.close()
    data = {r['key']: r['value'] for r in rows}
    detail = None
    if data.get('auto_backup_last_verify_detail'):
        try:
            detail = json.loads(data['auto_backup_last_verify_detail'])
        except ValueError:
            detail = None
    return {
        'status': data.get('auto_backup_last_verify_status', 'never'),
        'checked_at': data.get('auto_backup_last_verify_at', ''),
        'detail': detail,
    }


@backup_verify_bp.route('/api/backups/auto/verify/<filename>', methods=['GET'])
@admin_required
def verify_one_backup(filename):
    if not _SAFE_FILENAME_RE.match(filename or ''):
        return jsonify({'status': 'error', 'message': '허용되지 않는 파일명입니다.'}), 400
    backups_dir = _get_backups_dir() if _get_backups_dir else None
    zip_path = os.path.join(backups_dir, filename) if backups_dir else filename
    result = verify_and_record(zip_path)
    code = 200 if result['status'] == 'ok' else 422
    return jsonify({'status': result['status'], 'result': result}), code


@backup_verify_bp.route('/api/backups/auto/verify_latest', methods=['POST'])
@admin_required
def verify_latest_backup():
    zip_path = find_latest_backup_zip()
    if not zip_path:
        return jsonify({'status': 'error', 'message': '검증할 백업 파일이 없습니다.'}), 404
    result = verify_and_record(zip_path)
    code = 200 if result['status'] == 'ok' else 422
    return jsonify({'status': result['status'], 'result': result}), code


@backup_verify_bp.route('/api/backups/auto/verify_status', methods=['GET'])
@admin_required
def verify_status():
    return jsonify({'status': 'ok', **get_last_verify_status()})


if __name__ == '__main__':
    import sys
    target = sys.argv[1] if len(sys.argv) > 1 else '--latest'
    path = find_latest_backup_zip() if target == '--latest' else target
    if not path:
        print('검증할 백업 파일이 없습니다.')
        raise SystemExit(2)
    out = verify_backup_zip(path)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    raise SystemExit(0 if out['status'] == 'ok' else 1)
