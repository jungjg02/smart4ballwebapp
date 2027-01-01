// static/js/globals/globals_part02.js — globals.js 분할본 (2/2, 원본 L336-L631)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function _setOfflineFlag (원본 L336-L343)
//   - function flushOfflineSyncQueue (원본 L345-L437)
//   - call function installAuthenticatedFetchInterceptor() {     if (ty (원본 L439-L525)
//   - function promptPwaInstall (원본 L527-L541)
//   - call function initPwaAndOfflineEvents() {     if (typeof window = (원본 L543-L573)
//   - function downloadAuthenticatedFile (원본 L575-L615)
//   - window.getDefaultCustomRuleTemplate = ... (원본 L617-L617)
//   - window.getCustomGameRuleById = ... (원본 L618-L618)
//   - window.getAllGameRuleOptions = ... (원본 L619-L619)
//   - window.getGameRuleDisplayName = ... (원본 L620-L620)
//   - window.getStoredAdminToken = ... (원본 L621-L621)
//   - window.setStoredAdminToken = ... (원본 L622-L622)
//   - window.setStoredTableAuth = ... (원본 L623-L623)
//   - window.getStoredTableAuth = ... (원본 L624-L624)
//   - window.getAdminAuthHeaders = ... (원본 L625-L625)
//   - window.downloadAuthenticatedFile = ... (원본 L626-L626)
//   - window.promptPwaInstall = ... (원본 L627-L627)
//   - window.flushOfflineSyncQueue = ... (원본 L628-L628)
//   - window.getOfflineSyncQueueCount = ... (원본 L629-L629)
//   - window.isAppOfflineMode = ... (원본 L630-L630)
//   - window.updateNetworkSyncBadge = ... (원본 L631-L631)


let __offlineProbeInFlight = false;
let __netFailStreak = 0;
let __netGeneration = 0;
function _noteNetworkSuccess() { __netFailStreak = 0; __netGeneration += 1; if (__isAppOffline) _setOfflineFlag(false); }
function _confirmOfflineBeforeBanner() {
    __netFailStreak += 1;
    if (__isAppOffline || __offlineProbeInFlight || !__nativeFetchRef) return;
    if (__netFailStreak < 2 && !(typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const gen = __netGeneration;
    __offlineProbeInFlight = true;
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
    __nativeFetchRef('/api/system/check_session', { method: 'POST', headers: {'Content-Type':'application/json'}, body: '{}', credentials: 'same-origin', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(() => { if (gen === __netGeneration) { __netFailStreak = 0; _setOfflineFlag(false); } })
        .catch(() => { if (gen === __netGeneration && __netFailStreak >= 2) _setOfflineFlag(true); })
        .finally(() => { if (timer) clearTimeout(timer); __offlineProbeInFlight = false; });
}
function _setOfflineFlag(flag) {
    if (__isAppOffline === Boolean(flag)) return;
    __isAppOffline = Boolean(flag);
    updateNetworkSyncBadge();
    if (__isAppOffline && typeof showInlineScoreboardNotice === 'function') {
        showInlineScoreboardNotice('📡 <strong>오프라인 전환</strong> · 경기는 계속 진행되며 복귀 시 자동 반영됩니다.', 3000);
    }
}

async function flushOfflineSyncQueue(isManual = false) {
    if (__isFlushingOfflineQueue || !__nativeFetchRef) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        _confirmOfflineBeforeBanner();
        if (isManual) alert('현재 오프라인 상태입니다. 인터넷 연결 시 자동으로 동기화됩니다.');
        return;
    }

    const wasOffline = __isAppOffline;
    const queue = _loadOfflineQueue();
    if (queue.length === 0) {
        _setOfflineFlag(false);
        if (wasOffline && document.getElementById('scoreModal')?.style.display === 'flex' && typeof updateScoreboardUI === 'function') {
            updateScoreboardUI(false);
        }
        if (isManual) {
            updateNetworkSyncBadge('✅ 온라인 연결 정상');
            setTimeout(() => updateNetworkSyncBadge(), 2000);
        }
        return;
    }

    __isFlushingOfflineQueue = true;
    updateNetworkSyncBadge();

    let synced = 0;
    let needHistoryRefresh = false;
    let needBracketRefresh = false;
    const remain = [];
    const failed = [];
    let netFailed = false;

    for (const item of queue) {
        if (netFailed) { remain.push(item); continue; }
        try {
            const resp = await __nativeFetchRef(item.url, {
                method: 'POST',
                headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
                body: item.body,
                credentials: 'same-origin'
            });
            if (resp.ok) {
                synced++;
                if (item.url.includes('/match/save') || item.url.includes('/clubs/matches')) needHistoryRefresh = true;
                if (item.url === '/api/update') needBracketRefresh = true;
            } else if (resp.status >= 500 || resp.status === 401 || resp.status === 408 || resp.status === 429) {
                // 재시도 가능한 오류(서버 오류·세션 만료·속도 제한): 큐에 유지하고 이번 동기화를 중단한다.
                netFailed = true;
                remain.push(item);
            } else {
                // 그 외 4xx(400/403/404/409/422 등): 조용히 버리면 기록이 소실된다.
                // 3회까지 재시도하고, 그래도 거부되면 실패 목록에 보존해 사용자에게 알린다.
                item.attempts = (item.attempts || 0) + 1;
                if (item.attempts < 3) {
                    remain.push(item);
                } else {
                    failed.push(item);
                }
            }
        } catch (e) {
            netFailed = true;
            remain.push(item);
        }
    }

    __isFlushingOfflineQueue = false;
    _saveOfflineQueue(remain);
    _setOfflineFlag(netFailed);

    if (failed.length > 0) {
        _saveOfflineFailedQueue(_loadOfflineFailedQueue().concat(failed));
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice(`⚠️ 동기화 실패 ${failed.length}건 · 서버에서 거부된 기록이 있습니다. 관리자에게 확인을 요청하세요.`, 8000);
        }
    }

    if (!netFailed && synced > 0) {
        updateNetworkSyncBadge(`✅ 오프라인 기록 ${synced}건 동기화 완료`);
        setTimeout(() => updateNetworkSyncBadge(), 3000);
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice(`✅ 온라인 복귀 · 대기 기록 <strong>${synced}건</strong> 동기화 완료!`, 3000);
        }
        const targetClub = activeClubContext || assignedClubName || (typeof currentPolledClubName !== 'undefined' ? currentPolledClubName : '');
        if (needHistoryRefresh && targetClub) {
            if (typeof loadClubHistory === 'function') loadClubHistory(targetClub);
            if (typeof loadClubRankings === 'function') loadClubRankings(targetClub);
        }
        if (needBracketRefresh && typeof fetchData === 'function') fetchData();
    }
    if (!netFailed && document.getElementById('scoreModal')?.style.display === 'flex' && typeof updateScoreboardUI === 'function') {
        updateScoreboardUI(false);
    }
}

(function installAuthenticatedFetchInterceptor() {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    if (window.__billiardsAuthFetchInstalled) return;
    window.__billiardsAuthFetchInstalled = true;

    const nativeFetch = window.fetch.bind(window);
    __nativeFetchRef = nativeFetch;
    let last401LogTs = 0;

    window.fetch = function(input, init) {
        const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (!urlStr.startsWith('/api/') && !urlStr.includes('/api/')) {
            return nativeFetch(input, init);
        }

        const urlPath = urlStr.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
        const method = String((init && init.method) || (input && typeof input !== 'string' && input.method) || 'GET').toUpperCase();
        const nextInit = Object.assign({}, init || {});
        const mergedHeaders = new Headers(
            nextInit.headers || (input && typeof input !== 'string' ? input.headers : undefined) || {}
        );

        const token = getStoredAdminToken();
        const tableAuth = getStoredTableAuth();
        try {
            if (token) {
                if (!mergedHeaders.has('Authorization')) mergedHeaders.set('Authorization', `Bearer ${token}`);
                if (!mergedHeaders.has('X-Admin-Token')) mergedHeaders.set('X-Admin-Token', token);
            }
            if (tableAuth.userId && tableAuth.token) {
                if (!mergedHeaders.has('X-Table-User')) mergedHeaders.set('X-Table-User', encodeURIComponent(tableAuth.userId));
                if (!mergedHeaders.has('X-Table-Token')) mergedHeaders.set('X-Table-Token', tableAuth.token);
            }
        } catch (e) {}

        nextInit.headers = mergedHeaders;
        if (!nextInit.credentials) nextInit.credentials = 'same-origin';

        const onNetworkFail = (err) => {
            if (err && (err.name === 'AbortError' || err.code === 20)) return Promise.reject(err);
            _confirmOfflineBeforeBanner();
            const okJson = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });

            if (urlPath === '/api/system/check_session') return okJson({ valid: true, offline: true });
            if (urlPath === '/api/clubs/live/update' || urlPath === '/api/live_tables/update') return okJson({ status: 'ok', offline: true });

            if (method === 'POST' && OFFLINE_QUEUE_PATHS.has(urlPath) && typeof nextInit.body === 'string') {
                let bodyStr = nextInit.body;
                if (urlPath === '/api/clubs/match/save' || urlPath === '/api/clubs/matches') {
                    try {
                        const obj = JSON.parse(bodyStr);
                        if (obj && !obj.played_at) { obj.played_at = _nowKstStr(); bodyStr = JSON.stringify(obj); }
                    } catch (e) {}
                }
                const q = _loadOfflineQueue();
                q.push({ url: urlPath, body: bodyStr });
                _saveOfflineQueue(q);
                return okJson({ status: 'ok', offline_queued: true, queued_count: q.length });
            }
            return Promise.reject(err);
        };

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return Promise.resolve(onNetworkFail(new TypeError('Offline')));
        }

        return nativeFetch(input, nextInit)
            .then(response => {
                const wasOffline = __isAppOffline; _noteNetworkSuccess();
                if (wasOffline) {
                    setTimeout(() => flushOfflineSyncQueue(false), 300);
                }
                if (
                    response.status === 401 &&
                    (currentUserRole === 'admin' || currentUserRole === 'club_admin') &&
                    !urlStr.includes('/api/system/login') &&
                    !urlStr.includes('/api/clubs/verify')
                ) {
                    const now = Date.now();
                    if (now - last401LogTs > 5000) {
                        last401LogTs = now;
                        console.warn('관리자 세션이 만료되었거나 인증이 거부되었습니다:', urlStr);
                    }
                }
                return response;
            })
            .catch(err => onNetworkFail(err));
    };
})();

async function promptPwaInstall() {
    if (!__deferredPwaInstallPrompt) {
        alert('브라우저 메뉴에서 [홈 화면에 추가] 또는 [앱 설치]를 선택해 설치할 수 있습니다.');
        return;
    }
    try {
        __deferredPwaInstallPrompt.prompt();
        const choice = await __deferredPwaInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
            __deferredPwaInstallPrompt = null;
            const btn = document.getElementById('btnPwaInstall');
            if (btn) btn.style.display = 'none';
        }
    } catch (e) {}
}

(function initPwaAndOfflineEvents() {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        __deferredPwaInstallPrompt = e;
        const btn = document.getElementById('btnPwaInstall');
        if (btn) btn.style.display = 'inline-block';
    });
    window.addEventListener('appinstalled', () => {
        __deferredPwaInstallPrompt = null;
        const btn = document.getElementById('btnPwaInstall');
        if (btn) btn.style.display = 'none';
    });
    window.addEventListener('offline', () => _confirmOfflineBeforeBanner());
    window.addEventListener('online', () => flushOfflineSyncQueue(false));

    document.addEventListener('DOMContentLoaded', () => {
        updateNetworkSyncBadge();
        if ('serviceWorker' in navigator && window.isSecureContext) {
            navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
        }
        if (getOfflineSyncQueueCount() > 0 && navigator.onLine !== false) {
            setTimeout(() => flushOfflineSyncQueue(false), 1200);
        }
        setInterval(() => {
            if (navigator.onLine !== false && (getOfflineSyncQueueCount() > 0 || __isAppOffline)) {
                flushOfflineSyncQueue(false);
            }
        }, 15000);
    });
})();

async function downloadAuthenticatedFile(url, fallbackFilename = 'download.bin') {
    try {
        const res = await fetch(url, {
            method: 'GET',
            headers: getAdminAuthHeaders()
        });
        if (!res.ok) {
            let errMsg = `다운로드 실패 (HTTP ${res.status})`;
            try {
                const errJson = await res.json();
                if (errJson && errJson.message) errMsg = errJson.message;
            } catch (e) {}
            alert(`⚠️ ${errMsg}`);
            return false;
        }

        const blob = await res.blob();
        let filename = fallbackFilename;
        const disposition = res.headers.get('Content-Disposition') || '';
        const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
        const asciiMatch = disposition.match(/filename="?([^";]+)"?/i);
        if (utf8Match && utf8Match[1]) {
            filename = decodeURIComponent(utf8Match[1].trim());
        } else if (asciiMatch && asciiMatch[1]) {
            filename = asciiMatch[1].trim();
        }

        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        return true;
    } catch (err) {
        alert(`⚠️ 파일 다운로드 중 오류가 발생했습니다: ${err.message}`);
        return false;
    }
}

window.getDefaultCustomRuleTemplate = getDefaultCustomRuleTemplate;
window.getCustomGameRuleById = getCustomGameRuleById;
window.getAllGameRuleOptions = getAllGameRuleOptions;
window.getGameRuleDisplayName = getGameRuleDisplayName;
window.getStoredAdminToken = getStoredAdminToken;
window.setStoredAdminToken = setStoredAdminToken;
window.setStoredTableAuth = setStoredTableAuth;
window.getStoredTableAuth = getStoredTableAuth;
window.getAdminAuthHeaders = getAdminAuthHeaders;
window.downloadAuthenticatedFile = downloadAuthenticatedFile;
window.promptPwaInstall = promptPwaInstall;
window.flushOfflineSyncQueue = flushOfflineSyncQueue;
window.getOfflineSyncQueueCount = getOfflineSyncQueueCount;
window.isAppOfflineMode = isAppOfflineMode;
window.updateNetworkSyncBadge = updateNetworkSyncBadge;