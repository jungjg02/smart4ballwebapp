# routes/backup/helpers.py
# -*- coding: utf-8 -*-

import os
import re
import shlex
import shutil
import sqlite3
from datetime import datetime, timedelta
from database import get_db_connection

DEFAULT_LOCAL_BACKUP_DIR = '/volume1/Plex/rclone/etc/4ball_championship_backup'
DEFAULT_RCLONE_BIN_PATH = '/usr/bin/rclone'
DEFAULT_RCLONE_CONFIG_PATH = '/volume1/docker/ff/db/rclone.conf'
DEFAULT_RCLONE_REMOTE_NAME = 'jincom_sjvame_mydrive'
DEFAULT_RCLONE_REMOTE_PATH = '4ball_championship_backup'
DEFAULT_RCLONE_REMOTE = f'{DEFAULT_RCLONE_REMOTE_NAME}:{DEFAULT_RCLONE_REMOTE_PATH}'
DEFAULT_BACKUP_FILENAME_PREFIX = 'auto_daily_4ball_webapp_'
DEFAULT_VERSION_BACKUP_MAX_KEEP = 20

_BACKUP_EXCLUDE_DIRS = {
    '__pycache__', '.git', '.venv', 'venv', 'env', 'node_modules',
    '.pytest_cache', '.idea', '.vscode', 'backups'
}
_BACKUP_EXCLUDE_EXTS = {'.pyc', '.pyo', '.pyd', '.log', '.tmp'}
_DB_RELATED_NAMES = {'billiards.db', 'billiards.db-wal', 'billiards.db-shm'}
_SAFE_BACKUP_FILENAME_RE = re.compile(r'^[a-zA-Z0-9_.-]+\.zip$')
_DAILY_BACKUP_RE = re.compile(r'^auto_daily_(?:[A-Za-z0-9_-]+_)?(\d{8})_?(\d{4}|\d{6})?\.zip$')
_SAFETY_BACKUP_RE = re.compile(r'^auto_pre_restore_(\d{8})_(\d{6})\.zip$')
_VERSION_BACKUP_RE = re.compile(r'^auto_ver_v?\d+\.\d+\.\d+_(\d{8})_(\d{6})\.zip$')

_CRON_MONTH_NAMES = {
    'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
    'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12
}
_CRON_DOW_NAMES = {
    'sun': 0, 'mon': 1, 'tue': 2, 'wed': 3, 'thu': 4, 'fri': 5, 'sat': 6
}
_WEEKDAY_KO_LABELS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일']


def _parse_cron_field(field_str, min_val, max_val, name_map=None, wrap_seven_to_zero=False):
    """단일 Cron 필드를 파싱하여 허용 정수 집합(set)과 와일드카드 여부를 반환합니다."""
    raw = (field_str or '').strip().lower()
    if not raw:
        raise ValueError("빈 Cron 필드가 포함되어 있습니다.")

    if name_map:
        for k, v in name_map.items():
            raw = re.sub(rf'\b{k}\b', str(v), raw)

    is_wildcard = (raw == '*')
    result = set()

    for part in raw.split(','):
        part = part.strip()
        if not part:
            raise ValueError(f"잘못된 Cron 항목: '{field_str}'")

        step = 1
        if '/' in part:
            base_part, step_part = part.split('/', 1)
            if not step_part.isdigit() or int(step_part) <= 0:
                raise ValueError(f"잘못된 간격(step) 값: '{part}'")
            step = int(step_part)
        else:
            base_part = part

        if base_part == '*':
            start_v, end_v = min_val, max_val
        elif '-' in base_part:
            a_str, b_str = base_part.split('-', 1)
            if not a_str.isdigit() or not b_str.isdigit():
                raise ValueError(f"잘못된 범위 지정: '{part}'")
            start_v, end_v = int(a_str), int(b_str)
            if start_v > end_v:
                raise ValueError(f"시작 값이 끝 값보다 큽니다: '{part}'")
        else:
            if not base_part.isdigit():
                raise ValueError(f"숫자가 아닌 Cron 값: '{part}'")
            start_v = end_v = int(base_part)

        if start_v < min_val or end_v > max_val:
            raise ValueError(f"허용 범위({min_val}~{max_val})를 벗어났습니다: '{part}'")

        for val in range(start_v, end_v + 1, step):
            if wrap_seven_to_zero and val == 7:
                result.add(0)
            else:
                result.add(val)

    if not result:
        raise ValueError(f"유효한 값이 없는 Cron 필드: '{field_str}'")

    return result, is_wildcard


def _parse_cron_expression(cron_expr):
    """5자리 표준 Cron 표현식('분 시 일 월 요일')을 파싱·검증합니다."""
    tokens = (cron_expr or '').strip().split()
    if len(tokens) != 5:
        raise ValueError("Cron 표현식은 공백으로 구분된 5자리(분 시 일 월 요일)여야 합니다. 예: 0 3 * * *")

    minutes, _ = _parse_cron_field(tokens[0], 0, 59)
    hours, _ = _parse_cron_field(tokens[1], 0, 23)
    doms, dom_wild = _parse_cron_field(tokens[2], 1, 31)
    months, _ = _parse_cron_field(tokens[3], 1, 12, _CRON_MONTH_NAMES)
    dows, dow_wild = _parse_cron_field(tokens[4], 0, 7, _CRON_DOW_NAMES, wrap_seven_to_zero=True)

    return {
        "minutes": minutes,
        "hours": hours,
        "doms": doms,
        "dom_wild": dom_wild,
        "months": months,
        "dows": dows,
        "dow_wild": dow_wild
    }


def _cron_matches_datetime(parsed_cron, dt):
    """주어진 datetime 객체가 파싱된 Cron 표현식과 일치하는지 판정합니다."""
    if dt.month not in parsed_cron['months']:
        return False
    if dt.hour not in parsed_cron['hours']:
        return False
    if dt.minute not in parsed_cron['minutes']:
        return False

    cron_dow = (dt.weekday() + 1) % 7  # Python 월(0)~일(6) -> Cron 일(0)~토(6)
    dom_ok = dt.day in parsed_cron['doms']
    dow_ok = cron_dow in parsed_cron['dows']

    if parsed_cron['dom_wild'] and parsed_cron['dow_wild']:
        return True
    if parsed_cron['dom_wild']:
        return dow_ok
    if parsed_cron['dow_wild']:
        return dom_ok
    return dom_ok or dow_ok


def _get_next_cron_run(cron_expr, from_dt=None):
    """Cron 표현식 기준 다음 실행 예정 datetime을 계산합니다."""
    parsed = _parse_cron_expression(cron_expr)
    base_dt = from_dt or datetime.now()
    cur = base_dt.replace(second=0, microsecond=0) + timedelta(minutes=1)
    limit_dt = cur + timedelta(days=366)

    while cur < limit_dt:
        if cur.month not in parsed['months']:
            if cur.month == 12:
                cur = cur.replace(year=cur.year + 1, month=1, day=1, hour=0, minute=0)
            else:
                cur = cur.replace(month=cur.month + 1, day=1, hour=0, minute=0)
            continue

        cron_dow = (cur.weekday() + 1) % 7
        dom_ok = cur.day in parsed['doms']
        dow_ok = cron_dow in parsed['dows']
        if parsed['dom_wild'] and parsed['dow_wild']:
            day_match = True
        elif parsed['dom_wild']:
            day_match = dow_ok
        elif parsed['dow_wild']:
            day_match = dom_ok
        else:
            day_match = dom_ok or dow_ok

        if not day_match:
            cur = (cur + timedelta(days=1)).replace(hour=0, minute=0)
            continue

        if cur.hour not in parsed['hours']:
            cur = (cur + timedelta(hours=1)).replace(minute=0)
            continue

        if cur.minute in parsed['minutes']:
            return cur

        cur += timedelta(minutes=1)

    return None


def _normalize_hhmm(raw_time, default_val='03:00'):
    """HH:MM 시각 문자열을 검증·정규화합니다."""
    val = (raw_time or '').strip()
    m = re.match(r'^(\d{1,2}):(\d{1,2})$', val)
    if not m:
        return default_val
    hh = int(m.group(1))
    mm = int(m.group(2))
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        return default_val
    return f"{hh:02d}:{mm:02d}"


def _extract_daily_backup_sort_key(filename):
    """일일 자동 백업 파일명에서 타임스탬프 숫자(YYYYMMDD_HHMMSS)를 추출하여 정렬 키를 반환합니다."""
    m = _DAILY_BACKUP_RE.match(filename or '')
    if not m:
        return ('', filename or '')
    ymd = m.group(1) or ''
    hms = (m.group(2) or '000000').ljust(6, '0')
    return (f"{ymd}{hms}", filename)


def _extract_version_backup_sort_key(filename):
    """자동 버전 스냅샷 파일명(auto_ver_vX.Y.Z_YYYYMMDD_HHMMSS.zip)에서 타임스탬프 정렬 키를 추출합니다."""
    m = _VERSION_BACKUP_RE.match(filename or '')
    if not m:
        return ('', filename or '')
    return (f"{m.group(1)}{m.group(2)}", filename)


def _extract_backup_datetime(filename, fallback_mtime=None):
    """백업 파일명의 타임스탬프 또는 수정 시각에서 datetime 객체를 추출합니다."""
    fname = filename or ''
    m_daily = _DAILY_BACKUP_RE.match(fname)
    if m_daily:
        ymd = m_daily.group(1)
        hms = m_daily.group(2) or ''
        try:
            if len(hms) == 6:
                return datetime.strptime(f"{ymd}{hms}", '%Y%m%d%H%M%S')
            if len(hms) == 4:
                # 4자리 접미사는 HHMM(시:분)이다. 기존 코드는 뒤 2자리를 second로
                # 넣어 03:30을 03:00:30으로 오파싱했다 (보존 기한 경계 판단에만 영향).
                hh = min(23, int(hms[:2]))
                mm = min(59, int(hms[2:4]))
                return datetime.strptime(ymd, '%Y%m%d').replace(hour=hh, minute=mm)
            return datetime.strptime(ymd, '%Y%m%d')
        except ValueError:
            pass

    m_safety = _SAFETY_BACKUP_RE.match(fname)
    if m_safety:
        try:
            return datetime.strptime(f"{m_safety.group(1)}{m_safety.group(2)}", '%Y%m%d%H%M%S')
        except ValueError:
            pass

    m_ver = _VERSION_BACKUP_RE.match(fname)
    if m_ver:
        try:
            return datetime.strptime(f"{m_ver.group(1)}{m_ver.group(2)}", '%Y%m%d%H%M%S')
        except ValueError:
            pass

    if fallback_mtime:
        return datetime.fromtimestamp(fallback_mtime)
    return None


def _find_today_daily_backups(backup_dir, today_ymd):
    """보관 폴더 내에서 오늘 날짜(today_ymd)에 해당하는 일일 자동 백업 파일명 목록(최신순)을 반환합니다."""
    try:
        all_names = os.listdir(backup_dir)
    except OSError:
        return []

    matched = []
    for fname in all_names:
        m = _DAILY_BACKUP_RE.match(fname)
        if m and m.group(1) == today_ymd:
            matched.append(fname)

    return sorted(matched, key=_extract_daily_backup_sort_key, reverse=True)


def _get_project_root_dir():
    """프로젝트 최상위 루트 디렉토리 경로를 반환합니다."""
    # 주의: 이 파일이 routes/backup/helpers.py로 이동하면서 한 단계 깊어졌으므로
    # 원래 routes/club_backup_helpers.py에서와 같은 프로젝트 루트를 얻으려면 dirname을 한 번 더 적용한다.
    return os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _find_rclone_executable(custom_bin=None):
    """사용자 지정 rclone 경로 또는 시스템에 설치된 rclone 실행 파일 경로를 찾습니다."""
    custom_val = (custom_bin or '').strip()
    if custom_val:
        if os.path.isfile(custom_val) and os.access(custom_val, os.X_OK):
            return custom_val
        which_custom = shutil.which(custom_val)
        if which_custom:
            return which_custom
        return None

    for candidate in (DEFAULT_RCLONE_BIN_PATH, '/usr/bin/rclone', '/usr/local/bin/rclone', '/bin/rclone'):
        if candidate and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    found = shutil.which('rclone')
    if found:
        return found
    return None


def _build_rclone_base_cmd(rclone_bin, config_path=None):
    """rclone 실행 명령어 리스트를 조립합니다. rclone.conf 경로가 존재하면 --config 옵션을 자동 부착합니다."""
    cfg = (config_path or '').strip()
    if not cfg:
        cfg = _get_auto_backup_settings().get('rclone_config_path', DEFAULT_RCLONE_CONFIG_PATH)

    if cfg and os.path.isfile(cfg):
        return [rclone_bin, '--config', cfg]
    return [rclone_bin]


def _parse_extra_args(extra_args_str):
    """사용자가 입력한 추가 rclone CLI 옵션 문자열을 안전하게 토큰 리스트로 분리합니다."""
    raw = (extra_args_str or '').strip()
    if not raw:
        return []
    try:
        return [tok for tok in shlex.split(raw) if tok.strip()]
    except ValueError:
        return [tok for tok in raw.split() if tok.strip()]


def _split_rclone_remote(raw_remote, fallback_name=DEFAULT_RCLONE_REMOTE_NAME, fallback_path=DEFAULT_RCLONE_REMOTE_PATH):
    """'remote_name:path' 형태의 원격 문자열을 (remote_name, remote_path) 튜플로 분리합니다."""
    val = (raw_remote or '').strip()
    if not val:
        return fallback_name, fallback_path
    if ':' in val:
        r_part, p_part = val.split(':', 1)
        clean_name = r_part.strip() or fallback_name
        clean_path = p_part.strip().strip('/')
        return clean_name, clean_path
    if val.startswith('/'):
        return '', val
    return val.strip(), fallback_path


def _compose_rclone_remote(remote_name='', remote_path='', raw_remote=''):
    """remote_name과 remote_path를 조합하여 표준 'remote_name:path' 문자열로 정규화합니다."""
    r_name = (remote_name or '').strip().rstrip(':')
    r_path = (remote_path or '').strip().strip('/')

    if r_name:
        return f"{r_name}:{r_path}" if r_path else f"{r_name}:"

    return _normalize_rclone_remote(raw_remote)


def _normalize_rclone_remote(raw_remote):
    """rclone 원격 경로를 정규화합니다. (예: 'jincom_sjvame_mydrive'만 입력 시 'jincom_sjvame_mydrive:4ball_championship_backup'으로 보정)"""
    val = (raw_remote or '').strip()
    if not val:
        return ''
    if ':' not in val and not val.startswith('/'):
        return f"{val}:{DEFAULT_RCLONE_REMOTE_PATH}"
    return val


def _sanitize_backup_filename_prefix(raw):
    """백업 파일명 접두사를 안전한 파일명 문자(영문·숫자·_·-)만으로 정리합니다.
    빈 값이거나 정리 후 남는 게 없으면 기본값(auto_daily_4ball_webapp_)을 반환합니다.
    날짜(YYYYMMDD_HHMMSS)와 바로 붙도록 끝이 '_'가 아니면 '_'를 붙입니다."""
    cleaned = re.sub(r'[^A-Za-z0-9_-]', '', (raw or '').strip())
    if not cleaned:
        return DEFAULT_BACKUP_FILENAME_PREFIX
    if not cleaned.endswith('_'):
        cleaned += '_'
    return cleaned


def _get_auto_backup_settings(conn=None):
    """system_config 테이블에서 자동 백업, 주기(매일/간격/매주/Cron), 로컬 경로, 버전 스냅샷 상한 및 커스텀 rclone 설정을 조회합니다."""
    own_conn = False
    if conn is None:
        conn = get_db_connection()
        own_conn = True

    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS system_config (
                key TEXT PRIMARY KEY,
                value TEXT
            )
        ''')
        rows = conn.execute('''
            SELECT key, value FROM system_config
            WHERE key IN (
                'auto_backup_enabled',
                'auto_backup_retention_days',
                'auto_backup_version_max_keep',
                'auto_backup_local_dir',
                'auto_backup_rclone_enabled',
                'auto_backup_rclone_bin',
                'auto_backup_rclone_config',
                'auto_backup_rclone_remote',
                'auto_backup_rclone_remote_name',
                'auto_backup_rclone_remote_path',
                'auto_backup_rclone_extra_args',
                'auto_backup_last_rclone_status',
                'auto_backup_schedule_mode',
                'auto_backup_schedule_time',
                'auto_backup_interval_hours',
                'auto_backup_weekly_day',
                'auto_backup_cron_expr',
                'auto_backup_filename_prefix',
                'auto_backup_last_run_at',
                'auto_backup_last_run_slot'
            )
        ''').fetchall()
        cfg = {r['key']: r['value'] for r in rows}

        enabled = (str(cfg.get('auto_backup_enabled', 'true')).lower() != 'false')
        try:
            retention_days = int(cfg.get('auto_backup_retention_days', '14'))
        except (ValueError, TypeError):
            retention_days = 14
        if retention_days <= 0:
            retention_days = 0
        else:
            retention_days = max(1, min(3650, retention_days))

        if 'auto_backup_version_max_keep' in cfg and str(cfg.get('auto_backup_version_max_keep')).strip() != '':
            try:
                version_max_keep = int(cfg.get('auto_backup_version_max_keep'))
            except (ValueError, TypeError):
                version_max_keep = DEFAULT_VERSION_BACKUP_MAX_KEEP
        else:
            version_max_keep = 0 if retention_days == 0 else DEFAULT_VERSION_BACKUP_MAX_KEEP

        if version_max_keep <= 0:
            version_max_keep = 0
        else:
            version_max_keep = max(3, min(200, version_max_keep))

        local_dir = (cfg.get('auto_backup_local_dir') or DEFAULT_LOCAL_BACKUP_DIR).strip() or DEFAULT_LOCAL_BACKUP_DIR
        rclone_enabled = (str(cfg.get('auto_backup_rclone_enabled', 'true')).lower() != 'false')
        rclone_bin_path = (cfg.get('auto_backup_rclone_bin') or DEFAULT_RCLONE_BIN_PATH).strip() or DEFAULT_RCLONE_BIN_PATH
        rclone_config_path = (cfg.get('auto_backup_rclone_config') or DEFAULT_RCLONE_CONFIG_PATH).strip() or DEFAULT_RCLONE_CONFIG_PATH

        stored_remote = (cfg.get('auto_backup_rclone_remote') or '').strip()
        stored_r_name = (cfg.get('auto_backup_rclone_remote_name') or '').strip()
        stored_r_path = cfg.get('auto_backup_rclone_remote_path')

        if stored_r_name:
            rclone_remote_name = stored_r_name.rstrip(':')
            rclone_remote_path = (stored_r_path if stored_r_path is not None else '').strip().strip('/')
            rclone_remote = _compose_rclone_remote(rclone_remote_name, rclone_remote_path)
        elif stored_remote:
            rclone_remote = _normalize_rclone_remote(stored_remote)
            rclone_remote_name, rclone_remote_path = _split_rclone_remote(rclone_remote)
        else:
            rclone_remote_name = DEFAULT_RCLONE_REMOTE_NAME
            rclone_remote_path = DEFAULT_RCLONE_REMOTE_PATH
            rclone_remote = DEFAULT_RCLONE_REMOTE

        rclone_extra_args = (cfg.get('auto_backup_rclone_extra_args') or '').strip()
        last_rclone_status = (cfg.get('auto_backup_last_rclone_status') or '').strip()

        schedule_mode = (cfg.get('auto_backup_schedule_mode') or 'daily').strip()
        if schedule_mode not in ('daily', 'interval', 'weekly', 'cron'):
            schedule_mode = 'daily'

        schedule_time = _normalize_hhmm(cfg.get('auto_backup_schedule_time'), '03:00')
        try:
            interval_hours = max(1, min(168, int(cfg.get('auto_backup_interval_hours', '6'))))
        except (ValueError, TypeError):
            interval_hours = 6

        try:
            weekly_day = max(0, min(6, int(cfg.get('auto_backup_weekly_day', '6'))))
        except (ValueError, TypeError):
            weekly_day = 6

        cron_expr = (cfg.get('auto_backup_cron_expr') or '0 3 * * *').strip() or '0 3 * * *'
        filename_prefix = _sanitize_backup_filename_prefix(cfg.get('auto_backup_filename_prefix'))
        last_run_at = (cfg.get('auto_backup_last_run_at') or '').strip()
        last_run_slot = (cfg.get('auto_backup_last_run_slot') or '').strip()

        return {
            "enabled": enabled,
            "retention_days": retention_days,
            "version_max_keep": version_max_keep,
            "filename_prefix": filename_prefix,
            "local_dir": local_dir,
            "rclone_enabled": rclone_enabled,
            "rclone_bin_path": rclone_bin_path,
            "rclone_config_path": rclone_config_path,
            "rclone_remote": rclone_remote,
            "rclone_remote_name": rclone_remote_name,
            "rclone_remote_path": rclone_remote_path,
            "rclone_extra_args": rclone_extra_args,
            "last_rclone_status": last_rclone_status,
            "schedule_mode": schedule_mode,
            "schedule_time": schedule_time,
            "interval_hours": interval_hours,
            "weekly_day": weekly_day,
            "cron_expr": cron_expr,
            "last_run_at": last_run_at,
            "last_run_slot": last_run_slot
        }
    finally:
        if own_conn:
            conn.close()


def _compute_schedule_info(settings, now_dt=None):
    """현재 백업 주기 설정의 사람이 읽기 쉬운 요약 문구와 다음 백업 예정 시각 문자열을 반환합니다."""
    now = now_dt or datetime.now()
    mode = settings.get('schedule_mode', 'daily')
    sched_time = settings.get('schedule_time', '03:00')
    interval_h = int(settings.get('interval_hours', 6))
    weekly_day = int(settings.get('weekly_day', 6))
    cron_expr = settings.get('cron_expr', '0 3 * * *')
    last_run_at = settings.get('last_run_at', '')

    if not settings.get('enabled', True):
        return "자동 백업 중지됨", "중지됨"

    if mode == 'interval':
        desc = f"매 {interval_h}시간 간격 자동 백업"
        if last_run_at:
            try:
                last_dt = datetime.strptime(last_run_at[:19], '%Y-%m-%d %H:%M:%S')
                next_dt = last_dt + timedelta(hours=interval_h)
                if next_dt <= now:
                    next_str = "곧 실행 예정 (1분 이내)"
                else:
                    next_str = next_dt.strftime('%Y-%m-%d %H:%M')
            except ValueError:
                next_str = "곧 실행 예정"
        else:
            next_str = "곧 실행 예정 (최초 백업 대기)"
        return desc, next_str

    if mode == 'weekly':
        day_label = _WEEKDAY_KO_LABELS[weekly_day] if 0 <= weekly_day <= 6 else '일요일'
        desc = f"매주 {day_label} {sched_time}"
        hh, mm = map(int, sched_time.split(':'))
        days_ahead = (weekly_day - now.weekday()) % 7
        candidate = now.replace(hour=hh, minute=mm, second=0, microsecond=0) + timedelta(days=days_ahead)
        if candidate <= now:
            candidate += timedelta(days=7)
        return desc, candidate.strftime('%Y-%m-%d %H:%M')

    if mode == 'cron':
        desc = f"Cron ({cron_expr})"
        try:
            nxt = _get_next_cron_run(cron_expr, now)
            next_str = nxt.strftime('%Y-%m-%d %H:%M') if nxt else "예정 시각 없음"
        except ValueError as e:
            next_str = f"Cron 식 오류 ({e})"
        return desc, next_str

    # 기본 'daily' (매일 지정 시각)
    desc = f"매일 {sched_time}"
    hh, mm = map(int, sched_time.split(':'))
    candidate = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if candidate <= now:
        candidate += timedelta(days=1)
    return desc, candidate.strftime('%Y-%m-%d %H:%M')


def _set_system_config_kv(key, value):
    """system_config 테이블의 단일 설정 값을 저장합니다."""
    conn = get_db_connection()
    conn.execute('''
        CREATE TABLE IF NOT EXISTS system_config (
            key TEXT PRIMARY KEY,
            value TEXT
        )
    ''')
    conn.execute(
        "INSERT INTO system_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value))
    )
    conn.commit()
    conn.close()


def _get_backups_dir(configured_dir=None):
    """로컬 백업 보관 폴더(/volume1/Plex/rclone/etc/4ball_championship_backup)를 생성·검증하고 반환합니다.
    권한 부족 등으로 생성 불가 시 프로젝트 내부 backups/ 폴더로 안전 폴백합니다."""
    if not configured_dir:
        configured_dir = _get_auto_backup_settings().get('local_dir', DEFAULT_LOCAL_BACKUP_DIR)

    target_dir = os.path.abspath(configured_dir)
    try:
        os.makedirs(target_dir, exist_ok=True)
        probe_file = os.path.join(target_dir, f".write_probe_{os.getpid()}")
        with open(probe_file, 'w') as f:
            f.write('ok')
        os.remove(probe_file)
        return target_dir
    except OSError:
        fallback_dir = os.path.abspath(os.path.join(_get_project_root_dir(), 'backups'))
        os.makedirs(fallback_dir, exist_ok=True)
        return fallback_dir


def _resolve_safe_backup_filepath(filename):
    """경로 이탈 공격을 차단하면서 백업 보관 폴더 내 유효한 .zip 파일 절대 경로를 반환합니다."""
    clean_name = (filename or '').strip()
    if not clean_name or not _SAFE_BACKUP_FILENAME_RE.match(clean_name):
        return None
    backup_dir = os.path.abspath(_get_backups_dir())
    target_path = os.path.abspath(os.path.join(backup_dir, clean_name))
    if os.path.dirname(target_path) != backup_dir:
        return None
    return target_path


def _get_latest_active_version_backup_filename():
    """app_versions 테이블의 최신(현재) 버전과 연결된 스냅샷 파일명을 조회하여 삭제 보호 대상으로 반환합니다."""
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT backup_filename FROM app_versions ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if row and row['backup_filename']:
            return str(row['backup_filename']).strip()
    except sqlite3.OperationalError:
        pass
    finally:
        conn.close()
    return ''


def _prune_old_version_backups(backup_dir, max_keep=None, protected_filenames=None):
    """
    자동 버전 스냅샷 백업(auto_ver_*.zip)이 무한 누적되지 않도록 최신 N개만 유지하고 오래된 파일을 정리합니다.
    - max_keep이 0 이하(영구 보관)이면 삭제하지 않습니다.
    - 현재 활성 버전 및 protected_filenames에 지정된 파일은 항상 보존합니다.
    """
    if max_keep is None:
        settings = _get_auto_backup_settings()
        keep_limit = int(settings.get('version_max_keep', DEFAULT_VERSION_BACKUP_MAX_KEEP))
    else:
        keep_limit = int(max_keep)

    if keep_limit <= 0:
        return []

    keep_limit = max(3, keep_limit)
    protected = {str(p).strip() for p in (protected_filenames or set()) if str(p).strip()}
    latest_ver_zip = _get_latest_active_version_backup_filename()
    if latest_ver_zip:
        protected.add(latest_ver_zip)

    try:
        all_names = os.listdir(backup_dir)
    except OSError:
        return []

    ver_files = sorted(
        [f for f in all_names if _VERSION_BACKUP_RE.match(f)],
        key=_extract_version_backup_sort_key,
        reverse=True
    )

    removed_names = []
    kept_count = 0
    for fname in ver_files:
        if fname in protected or kept_count < keep_limit:
            kept_count += 1
            continue
        full_p = os.path.join(backup_dir, fname)
        try:
            os.remove(full_p)
            removed_names.append(fname)
        except OSError:
            pass

    return removed_names


def _prune_old_daily_backups(backup_dir, retention_days):
    """
    보관 일수(retention_days)를 초과한 오래된 자동 백업(auto_daily_*.zip),
    복원전 안전 백업(auto_pre_restore_*.zip) 및 상한 초과 버전 스냅샷(auto_ver_*.zip)을 로컬에서 정리하고
    삭제된 파일명 목록을 반환합니다.
    - retention_days가 0 이하(기간제한없음)인 경우 기존 백업 파일을 삭제하지 않고 영구 보관합니다.
    - 일일·주간·Cron 등 어떤 주기에서도 최신 최소 3개(min(keep_days, 3))를 보호한 뒤, 보관 일수(cutoff_dt)가 지난 파일을 정확히 정리합니다.
    """
    if retention_days is not None and int(retention_days) <= 0:
        return []

    keep_days = max(1, int(retention_days or 14))
    now_dt = datetime.now()
    cutoff_dt = now_dt - timedelta(days=keep_days)

    try:
        all_names = os.listdir(backup_dir)
    except OSError:
        return []

    daily_files = sorted(
        [f for f in all_names if _DAILY_BACKUP_RE.match(f)],
        key=_extract_daily_backup_sort_key,
        reverse=True
    )
    removed_names = []
    min_preserve = min(keep_days, 3)

    for idx, fname in enumerate(daily_files):
        if idx < min_preserve:
            continue
        full_p = os.path.join(backup_dir, fname)
        try:
            mtime = os.path.getmtime(full_p)
        except OSError:
            mtime = None
        f_dt = _extract_backup_datetime(fname, mtime)
        if f_dt and f_dt < cutoff_dt:
            try:
                os.remove(full_p)
                removed_names.append(fname)
            except OSError:
                pass
        elif not f_dt and idx >= keep_days:
            try:
                os.remove(full_p)
                removed_names.append(fname)
            except OSError:
                pass

    safety_files = sorted(
        [f for f in all_names if _SAFETY_BACKUP_RE.match(f)],
        reverse=True
    )
    safety_max_keep = max(min_preserve, min(keep_days, 30))
    for idx, old_safety in enumerate(safety_files):
        if idx < min_preserve:
            continue
        full_s = os.path.join(backup_dir, old_safety)
        try:
            s_mtime = os.path.getmtime(full_s)
        except OSError:
            s_mtime = None
        s_dt = _extract_backup_datetime(old_safety, s_mtime)
        if (s_dt and s_dt < cutoff_dt) or idx >= safety_max_keep:
            try:
                os.remove(full_s)
                removed_names.append(old_safety)
            except OSError:
                pass

    removed_names.extend(_prune_old_version_backups(backup_dir))
    return removed_names
