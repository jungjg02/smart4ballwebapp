#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import os
import re
import json
import time
import secrets
import logging
from urllib.parse import urlparse
from datetime import datetime, timedelta, timezone

# 도커/OS 시간대와 무관하게 파이썬 프로세스 전체를 한국 표준시(KST, UTC+9)로 고정
# (슬림 컨테이너 등 tzdata 미설치 환경에서도 동작하도록 zoneinfo 유무에 따라 폴백)
if os.path.exists('/usr/share/zoneinfo/Asia/Seoul'):
    os.environ['TZ'] = 'Asia/Seoul'
else:
    os.environ['TZ'] = 'KST-9'
if hasattr(time, 'tzset'):
    time.tzset()

from flask import Flask, render_template, request, jsonify, Response, session
from werkzeug.exceptions import HTTPException
from database import init_db, get_db_connection

# 도메인별 분할 라우트 Blueprint 임포트
from routes.auth_routes import auth_bp, admin_required
from routes.auth.tokens import (
    get_request_auth_context,
    log_security_event,
    _is_trusted_proxy,
)
from routes.club_routes import club_bp
from routes.player_routes import player_bp
from routes.match_routes import match_bp
from routes.tournament_routes import tournament_bp
from routes.viewer_routes import viewer_bp
from routes.extras_routes import extras_bp
from routes.lets2_routes import lets2_bp
from routes.lets3_routes import lets3_bp
from routes.recovery_routes import recovery_bp

# 자동 버전 관리 서비스 임포트
from services.version_service import (
    check_and_record_app_version,
    get_current_release_version,
    list_app_versions,
    list_app_versions_page,
    update_app_version_memo,
    update_app_version_number,
    restore_source_only_from_backup,
)

app = Flask(__name__)
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0


def _env_bool(name, default=False):
    raw = (os.environ.get(name) or '').strip().lower()
    if not raw:
        return default
    return raw in ('1', 'true', 'yes', 'on')


def _max_content_length_bytes():
    # 통합 백업(.zip: 소스+DB+영수증)은 현재 수십 MB 수준이라 64MB는
    # 복원을 막을 수 있어 기본 128MB로 잡는다. 영수증 스캔(12MB)·이미지
    # 업로드 상한보다도 넉넉하다. 환경변수 MAX_CONTENT_LENGTH_MB로 조정.
    try:
        mb = int((os.environ.get('MAX_CONTENT_LENGTH_MB') or '128').strip())
    except ValueError:
        mb = 128
    return max(1, mb) * 1024 * 1024


app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
    # 기본은 False: 앱이 HTTP 8723으로 직접 서빙되는 환경에서 Secure를
    # 켜면 브라우저가 세션 쿠키를 버려 로그인이 깨진다. 모든 접속이
    # HTTPS 리버스 프록시를 거치는 것이 확정된 뒤에만 환경변수
    # SESSION_COOKIE_SECURE=1 로 켤 것.
    SESSION_COOKIE_SECURE=_env_bool('SESSION_COOKIE_SECURE', False),
    MAX_CONTENT_LENGTH=_max_content_length_bytes(),
    # 예외를 클라이언트로 전파하지 않는다. 상세 스택은 서버 로그에만 남기고
    # 응답은 아래 에러 핸들러의 일반 문구로 나간다 (디버그 모드는
    # FLASK_ENV=development일 때만 __main__에서 켜진다).
    PROPAGATE_EXCEPTIONS=False,
)

# 서버 재시작마다 자동 갱신되는 정적 리소스 버전 토큰 (Edge/Chrome 구버전 JS/CSS 캐시 방지 · KST 기준)
APP_VERSION = datetime.now(timezone(timedelta(hours=9))).strftime('%Y%m%d_%H%M%S')

# DB 초기화 및 WAL 모드 / 테이블 스키마 자동 구축
init_db()


def _init_auto_app_version():
    """서버 기동 시 소스코드 변경 여부를 자동 감지하여 버전을 올리고 스냅샷 백업을 기록합니다."""
    try:
        res = check_and_record_app_version(create_backup=True)
        return res.get('version') or 'v1.0.0'
    except Exception as e:
        print(f"[자동 버전 관리] 초기화 중 경고: {e}")
        return get_current_release_version()


APP_RELEASE_VERSION = _init_auto_app_version()


def _resolve_persistent_secret_key():
    """도커 재시작 및 멀티 워커 환경에서도 일관된 Flask 시크릿 키를 보장합니다."""
    env_key = (os.environ.get('FLASK_SECRET_KEY') or '').strip()
    if env_key:
        return env_key

    conn = get_db_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS system_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
        ''')
        row = conn.execute("SELECT value FROM system_config WHERE key = 'flask_secret_key'").fetchone()
        if row and row['value']:
            return row['value']

        generated = secrets.token_hex(32)
        conn.execute(
            "INSERT OR REPLACE INTO system_config (key, value) VALUES ('flask_secret_key', ?)",
            (generated,)
        )
        conn.commit()
        return generated
    finally:
        conn.close()


app.secret_key = _resolve_persistent_secret_key()


# =========================================================================
# CSRF / CORS / 에러 노출 / 보안 로깅
# =========================================================================
# 인증 방식과 CSRF 근거:
# - 주 인증은 Authorization: Bearer / X-Admin-Token / X-Table-Token 같은
#   커스텀 헤더다. 브라우저가 자동으로 붙이는 자격증명이 아니므로 고전적
#   CSRF(피해자 브라우저가 쿠키만으로 위조 요청 전송)가 성립하지 않고,
#   교차 출처에서 이런 헤더를 붙이려면 CORS 프리플라이트를 통과해야 한다.
# - 다만 로그인 시 Flask 세션 쿠키에도 토큰이 실리는 경로가 있어, 쿠키
#   인증 요청은 SameSite=Lax에 더해 아래 Origin/Referer/Fetch-Metadata
#   검사를 적용한다. 별도 CSRF 토큰을 도입하면 태블릿·TV·오버레이 등
#   기존 클라이언트 전체를 바꿔야 하므로, 출처 검사로 같은 목적을 달성한다.
# - 상태 변경 요청(POST/PUT/PATCH/DELETE)에 Origin이 있으면 동일 출처이거나
#   환경변수 CORS_ALLOWED_ORIGINS(쉼표 구분, 예: https://example.com)에
#   등록된 출처만 허용한다. 비브라우저 클라이언트(진단 도구 등)는 보통
#   Origin을 보내지 않으며 헤더 인증으로 그대로 동작한다.
# - CORS 응답 헤더는 와일드카드(*)를 쓰지 않고 허용된 출처를 그대로
#   반사한다. 허용 목록에 없는 교차 출처 프리플라이트는 403으로 막는다.

_STATE_CHANGING_METHODS = frozenset({'POST', 'PUT', 'PATCH', 'DELETE'})
_GENERIC_ERROR_MESSAGES = {
    400: '요청 형식이 올바르지 않습니다.',
    401: '인증이 필요합니다. 다시 로그인해주세요.',
    403: '요청이 허용되지 않았습니다.',
    404: '요청한 항목을 찾을 수 없습니다.',
    405: '허용되지 않은 요청 방식입니다.',
    413: '업로드 파일이 너무 큽니다.',
    429: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
    500: '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.',
}


def _configure_security_logging():
    """보안 이벤트 로거(4ball.security)를 표준 에러로 한 줄씩 남깁니다.

    비밀번호·토큰은 log_security_event 단계에서 제거된다. 이미 핸들러가
    붙어 있으면(재시작·테스트 재import) 중복으로 붙이지 않는다.
    """
    logger = logging.getLogger('4ball.security')
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter(
            '%(asctime)s %(levelname)s %(name)s %(message)s'
        ))
        logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False


_configure_security_logging()


def _allowed_cors_origins():
    raw = (os.environ.get('CORS_ALLOWED_ORIGINS') or '').strip()
    return {part.strip().rstrip('/') for part in raw.split(',') if part.strip()}


def _request_hosts():
    """동일 출처 판정에 쓸 호스트 목록 (프록시 뒤 외부 호스트 포함).

    리버스 프록시가 Host를 내부 주소로 바꿔 전달하는 환경에서는 Origin의
    외부 호스트와 request.host가 달라 정상 요청이 막힐 수 있다. 신뢰
    프록시(사설/루프백 또는 TRUSTED_PROXY_IPS)에서 온 경우에만
    X-Forwarded-Host 첫 값을 동일 출처 호스트로 인정한다.
    """
    hosts = {(request.host or '').strip().lower()}
    forwarded_host = (request.headers.get('X-Forwarded-Host') or '').strip()
    if forwarded_host and _is_trusted_proxy(request.remote_addr):
        hosts.add(forwarded_host.split(',')[0].strip().lower())
    return {h for h in hosts if h}


def _origin_is_allowed(origin):
    origin = (origin or '').strip().rstrip('/')
    if not origin:
        return False
    if origin in _allowed_cors_origins():
        return True
    try:
        netloc = (urlparse(origin).netloc or '').strip().lower()
    except ValueError:
        return False
    return bool(netloc and netloc in _request_hosts())


def _has_header_auth():
    auth_header = (request.headers.get('Authorization') or '').strip()
    return bool(
        auth_header.lower().startswith('bearer ')
        or (request.headers.get('X-Admin-Token') or '').strip()
        or (request.headers.get('X-Table-Token') or '').strip()
    )


def _has_cookie_auth():
    return bool(session.get('admin_token') or session.get('user_id') or session.get('role'))


def _forbidden_response():
    if (request.path or '').startswith('/api/'):
        return jsonify({
            'status': 'error',
            'message': _GENERIC_ERROR_MESSAGES[403],
        }), 403
    return Response(_GENERIC_ERROR_MESSAGES[403], status=403, mimetype='text/plain; charset=utf-8')


_STATIC_BACKUP_RE = re.compile(r'\.bak(_|$)')


@app.before_request
def block_static_backup_files():
    """정적 폴더의 백업 파일(.bak*)은 인증 없이 소스가 그대로 노출되므로 차단합니다.

    파일 자체는 삭제하지 않고, /static/ 아래 .bak 또는 .bak_ 접미사 경로만
    404로 응답합니다 (2027-01-01 기준 148개).
    """
    path = request.path or ''
    if path.startswith('/static/') and _STATIC_BACKUP_RE.search(path):
        return _generic_error_response(404)
    return None


@app.before_request
def csrf_and_cors_guard():
    """교차 출처 상태 변경 요청(CSRF)과 허용되지 않은 CORS를 차단합니다."""
    origin = (request.headers.get('Origin') or '').strip()

    if request.method == 'OPTIONS':
        # 프리플라이트: 허용 출처만 응답하고(헤더는 after_request가 붙임),
        # 그 외 교차 출처는 명시적으로 거부한다.
        if origin and not _origin_is_allowed(origin):
            log_security_event('cors_blocked', origin_host=urlparse(origin).netloc)
            return _forbidden_response()
        if origin:
            return Response('', status=204)
        return None

    if request.method not in _STATE_CHANGING_METHODS:
        return None

    if origin:
        if not _origin_is_allowed(origin):
            log_security_event(
                'csrf_blocked', origin_host=urlparse(origin).netloc,
                header_auth=_has_header_auth(), cookie_auth=_has_cookie_auth(),
            )
            return _forbidden_response()
        return None

    # Origin이 없는 경우: 쿠키 인증 요청에 한해 Referer와
    # Sec-Fetch-Site로 교차 출처 여부를 보조 판정한다. 헤더 인증 요청은
    # 브라우저가 자동으로 자격증명을 붙이지 않으므로 그대로 통과시킨다.
    if _has_cookie_auth() and not _has_header_auth():
        referer = (request.headers.get('Referer') or '').strip()
        if referer:
            referer_origin = '{0.scheme}://{0.netloc}'.format(urlparse(referer))
            if not _origin_is_allowed(referer_origin):
                log_security_event(
                    'csrf_blocked', referer_host=urlparse(referer).netloc,
                    cookie_auth=True,
                )
                return _forbidden_response()
        if (request.headers.get('Sec-Fetch-Site') or '').strip().lower() == 'cross-site':
            log_security_event('csrf_blocked', fetch_site='cross-site', cookie_auth=True)
            return _forbidden_response()
    return None


def _generic_error_response(status):
    message = _GENERIC_ERROR_MESSAGES.get(status, _GENERIC_ERROR_MESSAGES[500])
    if (request.path or '').startswith('/api/'):
        return jsonify({'status': 'error', 'message': message}), status
    return Response(message, status=status, mimetype='text/plain; charset=utf-8')


@app.errorhandler(400)
@app.errorhandler(401)
@app.errorhandler(403)
@app.errorhandler(404)
@app.errorhandler(405)
@app.errorhandler(413)
@app.errorhandler(429)
def handle_http_error(error):
    """HTTP 오류를 내부 정보 없이 일반 문구로 응답합니다."""
    return _generic_error_response(getattr(error, 'code', 500) or 500)


@app.errorhandler(Exception)
def handle_unexpected_error(error):
    """예상 못 한 예외: 스택·SQL·경로는 서버 로그에만, 응답은 일반 문구로."""
    if isinstance(error, HTTPException):
        return _generic_error_response(error.code or 500)
    app.logger.exception('처리되지 않은 서버 오류: %s %s', request.method, request.path)
    log_security_event('server_error', error_type=type(error).__name__)
    return _generic_error_response(500)


@app.context_processor
def inject_app_version():
    """모든 HTML 템플릿에 정적 파일 캐시 토큰(app_version)과 자동 관리 버전(app_release_version)을 자동 주입합니다."""
    return {
        'app_version': APP_VERSION,
        'app_release_version': get_current_release_version()
    }


@app.after_request
def add_no_cache_headers(response):
    """보안 헤더를 모든 응답에 붙이고, 구버전 JS/CSS·API 응답 캐시 재사용을 방지합니다.

    함께 처리하는 것:
    - CORS: 허용된 출처(동일 출처 또는 CORS_ALLOWED_ORIGINS)만 반사하고
      와일드카드는 쓰지 않는다.
    - 에러 노출: 5xx JSON 응답의 message/error를 일반 문구로 교체해
      예외 문자열(SQL·파일 경로 등)이 클라이언트로 새지 않게 한다.
    - 보안 로깅: 403 거부와 관리자·운영자의 상태 변경 작업을 기록한다.
    """
    origin = (request.headers.get('Origin') or '').strip()
    if origin and _origin_is_allowed(origin):
        response.headers['Access-Control-Allow-Origin'] = origin.rstrip('/')
        response.headers['Vary'] = 'Origin'
        response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = (
            'Authorization, Content-Type, X-Admin-Token, X-Table-User, X-Table-Token'
        )
        response.headers['Access-Control-Max-Age'] = '600'

    if response.status_code >= 500 and response.mimetype == 'application/json':
        try:
            payload = response.get_json(silent=True)
        except Exception:
            payload = None
        if isinstance(payload, dict) and ('message' in payload or 'error' in payload):
            generic = _GENERIC_ERROR_MESSAGES[500]
            if 'message' in payload:
                payload['message'] = generic
            if 'error' in payload:
                payload['error'] = generic
            response.set_data(json.dumps(payload, ensure_ascii=False))
            log_security_event('server_error_response', status=response.status_code)

    if response.status_code == 403 and (request.path or '').startswith('/api/'):
        log_security_event('http_forbidden', status=403)
    elif (
        request.method in _STATE_CHANGING_METHODS
        and response.status_code < 400
        and (request.path or '').startswith('/api/')
        and request.path not in (
            '/api/system/login', '/api/system/logout', '/api/system/check_session',
            '/api/clubs/verify', '/api/clubs/verify_password',
            '/api/clubs/live/update', '/api/live_tables/update',
            '/api/clubs/match/save', '/api/clubs/matches',
            '/api/analytics/head_to_head',
        )
    ):
        # 관리자·동호회 운영자의 상태 변경 작업을 감사 로그로 남긴다.
        # 점수판 라이브 갱신처럼 초 단위로 반복되는 경로는 제외한다.
        try:
            ctx = get_request_auth_context()
        except Exception:
            ctx = {'valid': False}
        if ctx.get('valid') and ctx.get('role') in ('admin', 'club_admin'):
            log_security_event(
                'admin_action', user_id=ctx.get('user_id'), role=ctx.get('role'),
                club_name=ctx.get('club_name'), status=response.status_code,
            )

    response.headers['X-Content-Type-Options'] = 'nosniff'
    # TV 모니터/방송 오버레이는 최상위 페이지(OBS 브라우저 소스 포함)로
    # 열리므로 SAMEORIGIN으로 충분하고, 외부 사이트 iframe 삽입은 막는다.
    response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    response.headers['Referrer-Policy'] = 'same-origin'
    # 인라인 스크립트/스타일을 대량 사용하는 기존 화면을 깨지 않도록
    # script-src/style-src는 제한하지 않고, 클릭재킹·base 태그 주입·
    # 플러그인 객체만 막는 최소 CSP를 적용한다.
    response.headers['Content-Security-Policy'] = (
        "frame-ancestors 'self'; base-uri 'self'; object-src 'none'"
    )
    path = request.path or ''
    if (
        path.startswith('/static/')
        or path.startswith('/api/')
        or path in ('/sw.js', '/manifest.json')
        or response.mimetype == 'text/html'
    ):
        response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate, max-age=0'
        response.headers['Pragma'] = 'no-cache'
        response.headers['Expires'] = '0'
    return response


# 도메인별 분할 Blueprint 등록
app.register_blueprint(auth_bp)
app.register_blueprint(club_bp)
app.register_blueprint(player_bp)
app.register_blueprint(match_bp)
app.register_blueprint(tournament_bp)
app.register_blueprint(viewer_bp)
app.register_blueprint(extras_bp)
app.register_blueprint(lets2_bp)
app.register_blueprint(lets3_bp)
app.register_blueprint(recovery_bp)


# =========================================================================
# PWA 정식 Manifest & 오프라인 캐싱 Service Worker 라우트
# =========================================================================

_PWA_SERVICE_WORKER_TEMPLATE = """// 스마트 4구 통합 운영 PWA Service Worker (자동 버전 캐시 동기화)
const CACHE_NAME = 'smart-4ball-pwa-__APP_VERSION__';
const CORE_ASSETS = [
    '/',
    '/manifest.json',
    '/static/img/favicon.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((k) => k.startsWith('smart-4ball-pwa-') && k !== CACHE_NAME)
                    .map((k) => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    let url;
    try {
        url = new URL(req.url);
    } catch (e) {
        return;
    }
    if (url.origin !== self.location.origin) return;

    // API 및 실시간 TV/QR 뷰어 요청은 캐싱 제외 (오프라인 큐·동기화는 globals.js가 전담)
    if (
        url.pathname.startsWith('/api/')
        || url.pathname.startsWith('/tv_monitor')
        || url.pathname.startsWith('/viewer/')
    ) {
        return;
    }

    const isNavigation = req.mode === 'navigate' || url.pathname === '/';
    const isStaticAsset = url.pathname.startsWith('/static/') || url.pathname === '/manifest.json';
    if (!isNavigation && !isStaticAsset) return;

    // Network-First 전략: 온라인 시 최신 자산 캐시 갱신, 오프라인 시 캐시 즉시 반환
    event.respondWith(
        fetch(req)
            .then((networkResp) => {
                if (networkResp && networkResp.ok) {
                    const copy = networkResp.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
                }
                return networkResp;
            })
            .catch(() => {
                return caches.match(req).then((cached) => {
                    if (cached) return cached;
                    if (isNavigation) return caches.match('/');
                    return new Response('Offline', { status: 503, statusText: 'Offline' });
                });
            })
    );
});
"""


@app.route('/manifest.json', methods=['GET'])
def pwa_manifest():
    """PWA(홈 화면에 추가 / 단독 풀스크린 앱 설치) 정식 Web App Manifest 응답"""
    manifest_payload = {
        "id": "/",
        "name": "스마트 4구 통합 운영 웹 애플리케이션",
        "short_name": "스마트 4구",
        "description": "당구장 태블릿 점수판 · 동호회 출석 및 회비 정산 · 토너먼트 대진 · 실시간 TV 모니터링",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "display_override": ["fullscreen", "standalone", "minimal-ui"],
        "orientation": "landscape",
        "background_color": "#0e1319",
        "theme_color": "#0e1319",
        "lang": "ko",
        "categories": ["sports", "utilities"],
        "icons": [
            {
                "src": f"/static/img/favicon.png?v={APP_VERSION}",
                "sizes": "192x192",
                "type": "image/png",
                "purpose": "any"
            },
            {
                "src": f"/static/img/favicon.png?v={APP_VERSION}",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "any maskable"
            }
        ]
    }
    return Response(
        json.dumps(manifest_payload, ensure_ascii=False, indent=2),
        mimetype='application/manifest+json; charset=utf-8'
    )


@app.route('/sw.js', methods=['GET'])
def pwa_service_worker():
    """PWA 오프라인 앱 셸 캐싱용 Service Worker 스크립트 응답"""
    sw_body = _PWA_SERVICE_WORKER_TEMPLATE.replace('__APP_VERSION__', APP_VERSION)
    resp = Response(sw_body, mimetype='application/javascript; charset=utf-8')
    resp.headers['Service-Worker-Allowed'] = '/'
    return resp


# =========================================================================
# 자동 버전 관리 API (최고 시스템 관리자 전용)
# =========================================================================

@app.route('/api/system/versions', methods=['GET'])
@admin_required
def get_system_versions():
    """현재 자동 관리 버전 및 변경 이력 목록 조회 API"""
    page = request.args.get('page', default=1, type=int)
    # per_page가 없으면 기존 limit 파라미터를 페이지 크기로 인정합니다 (기본 30).
    per_page = request.args.get('per_page', default=None, type=int)
    if per_page is None:
        per_page = request.args.get('limit', default=30, type=int)
    result = list_app_versions_page(page=page, per_page=per_page)
    return jsonify({
        "status": "ok",
        "current_version": get_current_release_version(),
        "cache_token": APP_VERSION,
        "versions": result["versions"],
        "total": result["total"],
        "page": result["page"],
        "per_page": result["per_page"],
        "total_pages": result["total_pages"]
    })


@app.route('/api/system/versions/check', methods=['POST'])
@admin_required
def check_system_version_now():
    """현재 소스코드 변경 여부를 즉시 스캔하고 변경 시 새 버전과 자동 백업을 생성하는 API"""
    global APP_RELEASE_VERSION
    try:
        res = check_and_record_app_version(create_backup=True)
        APP_RELEASE_VERSION = res.get('version') or APP_RELEASE_VERSION
        if res.get('created'):
            msg = f"✅ 코드 변경이 감지되어 새 버전 [{res['version']}]이(가) 자동 등록되었습니다.\n• 내역: {res['summary']}"
            if res.get('backup_filename'):
                msg += f"\n• 자동 백업: {res['backup_filename']}"
        else:
            msg = f"ℹ️ 현재 버전 [{res['version']}] 이후 변경된 소스 파일이 없습니다."
        return jsonify({
            "status": "ok",
            "created": bool(res.get('created')),
            "current_version": res.get('version'),
            "result": res,
            "message": msg
        })
    except Exception as e:
        return jsonify({"status": "error", "message": f"버전 변경 감지 실패: {str(e)}"}), 500


@app.route('/api/system/versions/<int:version_id>/memo', methods=['POST'])
@admin_required
def update_system_version_memo(version_id):
    """특정 버전의 요약 메모를 수정하는 API"""
    req = request.get_json(force=True)
    memo = (req.get('summary') or req.get('memo') or '').strip()
    try:
        saved = update_app_version_memo(version_id, memo)
        return jsonify({"status": "ok", "summary": saved})
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except LookupError as le:
        return jsonify({"status": "error", "message": str(le)}), 404
    except Exception as e:
        return jsonify({"status": "error", "message": f"메모 저장 실패: {str(e)}"}), 500


@app.route('/api/system/versions/<int:version_id>/number', methods=['POST'])
@admin_required
def update_system_version_number(version_id):
    """특정 버전의 버전 번호를 직접 수정하는 API (자동 증가 오적용 정정용)"""
    req = request.get_json(force=True)
    new_version = (req.get('version') or '').strip()
    try:
        saved = update_app_version_number(version_id, new_version)
        return jsonify({"status": "ok", "version": saved})
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except LookupError as le:
        return jsonify({"status": "error", "message": str(le)}), 404
    except Exception as e:
        return jsonify({"status": "error", "message": f"버전 저장 실패: {str(e)}"}), 500


@app.route('/api/system/versions/restore_source', methods=['POST'])
@admin_required
def restore_system_version_source_only():
    """운영 DB(billiards.db)는 그대로 유지하고 선택한 버전의 소스코드만 안전하게 복구하는 API"""
    req = request.get_json(force=True)
    filename = (req.get('filename') or '').strip()
    if not filename:
        return jsonify({"status": "error", "message": "복구할 버전 백업 파일명이 필요합니다."}), 400

    try:
        res = restore_source_only_from_backup(filename)
        return jsonify({
            "status": "ok",
            "source_restored_count": res['source_restored_count'],
            "safety_backup": res['safety_backup'],
            "message": (
                f"✅ [{filename}] 버전의 소스코드 {res['source_restored_count']}개 파일이 복구되었습니다! (운영 DB는 그대로 유지됨)\n"
                f"※ 복구 직전 상태는 {res['safety_backup']}에 자동 보관되었습니다.\n"
                f"※ JS/CSS/HTML은 새로고침 시 즉시 반영되며, Python(.py) 변경분은 서버 재시작 후 반영됩니다."
            )
        })
    except FileNotFoundError as fe:
        return jsonify({"status": "error", "message": str(fe)}), 404
    except ValueError as ve:
        return jsonify({"status": "error", "message": str(ve)}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"소스코드 복구 실패: {str(e)}"}), 500


@app.route('/')
def index():
    return render_template('index.html')


if __name__ == '__main__':
    # FLASK_ENV=development 일 때만 디버그 모드 활성 (도커 운영 환경 기본 False)
    is_debug = (os.environ.get('FLASK_ENV', '').strip().lower() == 'development')
    port = int(os.environ.get('PORT', 8723))

    # 8723 포트로 로컬 및 외부 접속 허용 구동
    app.run(host='0.0.0.0', port=port, debug=is_debug)