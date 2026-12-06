#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import os
import json
import time
import secrets
from datetime import datetime, timedelta, timezone

# 도커/OS 시간대와 무관하게 파이썬 프로세스 전체를 한국 표준시(KST, UTC+9)로 고정
# (슬림 컨테이너 등 tzdata 미설치 환경에서도 동작하도록 zoneinfo 유무에 따라 폴백)
if os.path.exists('/usr/share/zoneinfo/Asia/Seoul'):
    os.environ['TZ'] = 'Asia/Seoul'
else:
    os.environ['TZ'] = 'KST-9'
if hasattr(time, 'tzset'):
    time.tzset()

from flask import Flask, render_template, request, jsonify, Response
from database import init_db, get_db_connection

# 도메인별 분할 라우트 Blueprint 임포트
from routes.auth_routes import auth_bp, admin_required
from routes.club_routes import club_bp
from routes.player_routes import player_bp
from routes.match_routes import match_bp
from routes.tournament_routes import tournament_bp
from routes.viewer_routes import viewer_bp
from routes.live_sync_routes import live_sync_bp
from services.backup_verify import backup_verify_bp
from services.audit_log import audit_bp

# 자동 버전 관리 서비스 임포트
from services.version_service import (
    check_and_record_app_version,
    get_current_release_version,
    list_app_versions,
    update_app_version_memo,
    update_app_version_number,
    restore_source_only_from_backup,
)

app = Flask(__name__)
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0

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


@app.context_processor
def inject_app_version():
    """모든 HTML 템플릿에 정적 파일 캐시 토큰(app_version)과 자동 관리 버전(app_release_version)을 자동 주입합니다."""
    return {
        'app_version': APP_VERSION,
        'app_release_version': get_current_release_version()
    }


@app.after_request
def add_no_cache_headers(response):
    """Edge·Chrome 브라우저가 구버전 JS/CSS, PWA 워커 및 API 응답을 디스크 캐시에서 재사용하지 않도록 방지합니다."""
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
app.register_blueprint(live_sync_bp)
app.register_blueprint(backup_verify_bp)
app.register_blueprint(audit_bp)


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
    limit = request.args.get('limit', default=30, type=int)
    return jsonify({
        "status": "ok",
        "current_version": get_current_release_version(),
        "cache_token": APP_VERSION,
        "versions": list_app_versions(limit=limit)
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