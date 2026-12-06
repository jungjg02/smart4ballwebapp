// static/js/live_sync.js  [신규 2026-11-28: 기능 2 - 실시간 동기화(SSE) 클라이언트]
// routes/live_sync_routes.py의 /api/live/stream/<club>에 연결한다.
// 바뀐 게 있을 때만 서버가 live-update를 보내므로, TV 모니터의
// 3초 폴링을 그대로 두는 것보다 트래픽이 줄고 반영이 빨라진다.
// SSE가 안 되거나 끊기면 기존 fetchLiveTables 3초 폴링으로 자동 폴백한다.
//
// 연동 (tv_monitor.html, 기존 setInterval(fetchLiveTables, 3000) 대신):
//   <script src=".../js/live_sync.js?v={{ app_version }}"></script>
//   connectLiveSync(CLUB_NAME, { onUpdate: (tables) => renderLiveTables(tables) });
//   // onUpdate를 안 주면 window.fetchLiveTables()가 있으면 그걸 부른다.

(function () {
    'use strict';

    let source = null;
    let fallbackTimer = null;
    let reconnectTimer = null;
    let reconnectDelayMs = 1000;
    let stopped = false;
    let currentClub = '';

    function callUpdate(tables) {
        if (typeof window.fetchLiveTables === 'function') {
            // 기존 렌더링 로직을 그대로 재사용한다. 서버가 준 tables를
            // 인자로 받는 렌더러가 있으면 그쪽을 먼저 쓴다.
            try {
                if (window.fetchLiveTables.length >= 1) {
                    window.fetchLiveTables(tables);
                    return;
                }
            } catch (e) { /* 렌더러 시그니처가 다르면 아래 폴백으로 */ }
        }
        // onUpdate 콜백이 없을 때의 최후 수단: 전체 새로고침 없이
        // 커스텀 이벤트만 쏜다. 화면 쪽에서 받아서 그리면 된다.
        window.dispatchEvent(new CustomEvent('4ball-live-update', { detail: { tables: tables } }));
    }

    function startFallback(clubName, onUpdate) {
        stopFallback();
        if (typeof window.fetchLiveTables !== 'function' && typeof onUpdate !== 'function') return;
        fallbackTimer = setInterval(function () {
            if (typeof onUpdate === 'function') {
                fetch('/api/live_tables/' + encodeURIComponent(clubName))
                    .then(function (r) { return r.json(); })
                    .then(function (tables) { onUpdate(tables); })
                    .catch(function () {});
            } else {
                window.fetchLiveTables();
            }
        }, 3000);
    }

    function stopFallback() {
        if (fallbackTimer) { clearInterval(fallbackTimer); fallbackTimer = null; }
    }

    function connect(clubName, options) {
        options = options || {};
        const onUpdate = (typeof options.onUpdate === 'function') ? options.onUpdate : null;
        currentClub = String(clubName || '').trim();
        if (!currentClub) return null;
        disconnect();
        stopped = false;
        reconnectDelayMs = 1000;

        if (typeof window.EventSource === 'undefined') {
            startFallback(currentClub, onUpdate);
            return null;
        }

        function openSource() {
            if (stopped) return;
            source = new EventSource('/api/live/stream/' + encodeURIComponent(currentClub));
            source.addEventListener('live-update', function (ev) {
                reconnectDelayMs = 1000;
                let data = {};
                try { data = JSON.parse(ev.data || '{}'); } catch (e) { return; }
                const tables = Array.isArray(data.tables) ? data.tables : [];
                if (onUpdate) {
                    onUpdate(tables, data);
                } else {
                    callUpdate(tables);
                }
            });
            source.addEventListener('error', function () {
                // 서버가 스트림을 끊었거나 네트워크가 끊긴 경우:
                // EventSource가 자동 재연결을 시도하지만, 5초 안에
                // 복구되지 않으면 폴링 폴백으로 전환한다.
                if (source) { source.close(); source = null; }
                if (stopped) return;
                reconnectTimer = setTimeout(function () {
                    if (stopped) return;
                    if (source) return;
                    startFallback(currentClub, onUpdate);
                    reconnectDelayMs = Math.min(reconnectDelayMs * 2, 30000);
                    openSource();
                }, 5000);
            });
        }

        openSource();
        return source;
    }

    function disconnect() {
        stopped = true;
        if (source) { source.close(); source = null; }
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        stopFallback();
    }

    window.connectLiveSync = connect;
    window.disconnectLiveSync = disconnect;
})();
