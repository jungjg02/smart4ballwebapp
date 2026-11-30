// static/js/globals.js
// 애플리케이션 전역 상태 및 핵심 변수, 사용자 정의 경기방식(룰) 조회 헬퍼, 관리자·운영자 및 당구대 태블릿 인증 토큰 관리(탭별 sessionStorage 격리), PWA 설치·Service Worker 등록, 일시적 오프라인 큐 및 온라인 복귀 자동 동기화 선언부

let currentRIdx = null;
let currentMIdx = null;
let activeClubContext = null; 
let activeTableNoContext = null;

let authenticatedClubs = new Set(); 
let clubTablesMap = {}; 
let cachedClubs = [];
let cachedPlayers = [];
let cachedTableUsers = [];

let currentUserRole = null; 
let currentLoggedInUserId = null;
let assignedClubName = null;
let assignedTableNo = null;
let assignedGameRule = '2p_4ball_1cushion';
let assignedCushionConfig = null;

let currentVoiceDialect = 'standard'; 
let currentBracketTabVisible = true;    // 대진표 & 전체 전적 탭 표시 여부 (기본: 보이기)
let currentSimTestVisible = false;      // 1,000건 가상 대전 테스트 버튼 노출 여부 (기본: 숨김)
let currentFoulFloorZero = false;       // 파울(-1점) 0점 하한선 방어 여부 (기본: false = 하한선 없음, 마이너스 허용)
let currentInactivityMinutes = 10;      // 미조작 자동 로그아웃 제한시간(분) - 기본 10분
let currentAllowTableDupLogin = false;  // 테이블 ID 중복 접속 허용 여부 (기본: false = 중복 접속 차단)

// =========================================================================
// 사용자 정의 경기방식(룰) 전역 저장소 및 공용 헬퍼
// =========================================================================

const CUSTOM_GAME_RULES_STORAGE_KEY = 'billiards_custom_game_rules';

const BUILTIN_GAME_RULES = [
    { value: '2p_4ball_1cushion', label: '개인전 2인 4구', player_count: 2, c3_count: 1, bank_count: 0, isCustom: false },
    { value: '2p_4ball_100', label: '개인전 2인 4구 100알치기', player_count: 2, c3_count: 1, bank_count: 0, isCustom: false },
    { value: '3p_4ball_1cushion', label: '개인전 3인 4구', player_count: 3, c3_count: 1, bank_count: 0, isCustom: false },
    { value: '4p_3ball_1cushion', label: '개인전 4인 4구', player_count: 4, c3_count: 1, bank_count: 0, isCustom: false },
    { value: 'team_2v2_special', label: '팀전 2대2 특수전', player_count: 4, c3_count: 2, bank_count: 1, isCustom: false }
];

let cachedCustomGameRules = (function loadInitialCustomRulesFromStorage() {
    try {
        const raw = localStorage.getItem(CUSTOM_GAME_RULES_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (e) {}
    return [];
})();

function getDefaultCustomRuleTemplate() {
    return {
        id: '',
        name: 'config',
        description: '사용자가 원하는대로 설정을 변경하며 즐기는 경기',
        player_count: 2,
        game_type: '4ball',
        c3_count: 1,
        bank_count: 0,
        handicap_mode: 'player',         // 'player' | 'n_ball' | 'unlimited'
        n_ball_target: 100,
        show_remaining: true,
        show_player_time: false,
        show_scoring_rate: false,
        match_time_limit_enabled: false,
        match_time_minutes: 40,
        shot_clock_enabled: true,
        shot_clock_sec: 40,
        finish_shot_clock_sec: 40,
        time_ext_count: 0,
        warn_10s: true,
        warn_5s: true,
        warn_expired: true,
        control_panel_pos: 'center',     // 'left' | 'center' | 'right'
        clock_format: 'ms',              // 'ms' (분:초 기본) | 'hm' (시:분)
        auto_save_scorecard: true,
        auto_capture_final_screen: false,
        sfx_enabled: true,               // Web Audio 효과음(비프음) 사용 여부
        score_announce_type: 'inning',   // 'inning' (이닝득점수) | 'total' (전체득점수)
        score_announce_format: 'number_only', // 'number_unit' (숫자+점) | 'number_only' (숫자만)
        replace_18_term: false,
        warn_last_10: true,
        msg_rem_5: '5 점, 남았습니다',
        msg_rem_4: '4 점, 남았습니다',
        msg_rem_3: '3 점, 남았습니다',
        msg_rem_2: '2 점, 남았습니다',
        msg_rem_1: '1 점, 남았습니다',
        msg_win: '축하합니다'
    };
}

function getCustomGameRuleById(ruleId) {
    if (!ruleId || typeof ruleId !== 'string') return null;
    const found = (cachedCustomGameRules || []).find(r => r && r.id === ruleId);
    if (found) return found;

    try {
        const raw = localStorage.getItem(CUSTOM_GAME_RULES_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                cachedCustomGameRules = parsed;
                return parsed.find(r => r && r.id === ruleId) || null;
            }
        }
    } catch (e) {}
    return null;
}

function getAllGameRuleOptions() {
    const customOpts = (cachedCustomGameRules || []).map(r => {
        const pCnt = parseInt(r.player_count, 10) || 2;
        const gTypeLabel = r.game_type === '3ball' ? '3구' : '4구';
        return {
            value: r.id,
            label: `★ ${r.name} (${pCnt}인 · ${gTypeLabel})`,
            shortLabel: r.name,
            player_count: pCnt,
            c3_count: parseInt(r.c3_count, 10) || 0,
            bank_count: parseInt(r.bank_count, 10) || 0,
            isCustom: true,
            config: r
        };
    });
    return [...BUILTIN_GAME_RULES, ...customOpts];
}

function getGameRuleDisplayName(ruleId) {
    if (!ruleId) return '개인전 2인 4구';
    const builtin = BUILTIN_GAME_RULES.find(b => b.value === ruleId);
    if (builtin) return builtin.label;

    const custom = getCustomGameRuleById(ruleId);
    if (custom) {
        const pCnt = parseInt(custom.player_count, 10) || 2;
        const gTypeLabel = custom.game_type === '3ball' ? '3구' : '4구';
        return `${custom.name} (${pCnt}인 ${gTypeLabel})`;
    }
    return ruleId;
}

let sbState = {
    turn: 1,
    openingTurn: 1,
    inning: 1,
    inningLimit: 0, // 제한 이닝 수 (0: 무제한 기본)
    gameRule: '2p_4ball_1cushion',
    customRuleConfig: null,
    cushionConfig: { c3: 1, free: 0 },
    players: [], 
    actionHistory: [],
    inningHistoryStack: [],
    bankingQueue: [],
    bankingCompleted: false,
    matchType: 'official'
};

let currentLoginClubName = null;

// =========================================================================
// 관리자·동호회 운영자 토큰 및 당구대 태블릿 세션 토큰 관리 (탭별 sessionStorage 격리)
// =========================================================================

let currentAdminToken = '';
let currentTableSessionToken = '';
const ADMIN_TOKEN_STORAGE_KEY = 'billiards_admin_token';

function getStoredAdminToken() {
    if (currentAdminToken && String(currentAdminToken).trim()) {
        return String(currentAdminToken).trim();
    }
    try {
        const saved = sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
        if (saved && saved.trim()) {
            currentAdminToken = saved.trim();
            return currentAdminToken;
        }
        const rawAuth = sessionStorage.getItem('billiards_auth');
        if (rawAuth) {
            const parsed = JSON.parse(rawAuth);
            if (parsed && (parsed.role === 'admin' || parsed.role === 'club_admin') && parsed.session_token) {
                currentAdminToken = String(parsed.session_token).trim();
                if (currentAdminToken) {
                    sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, currentAdminToken);
                    return currentAdminToken;
                }
            }
        }
    } catch (e) {}
    return '';
}

function setStoredAdminToken(token) {
    const clean = (token || '').trim();
    currentAdminToken = clean;
    try {
        if (clean) sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, clean);
        else sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch (e) {}
}

function setStoredTableAuth(userId, sessionToken) {
    currentTableSessionToken = String(sessionToken || '').trim();
    if (userId !== undefined && userId !== null) {
        const cleanUid = String(userId).trim();
        if (cleanUid) currentLoggedInUserId = cleanUid;
    }
}

function getStoredTableAuth() {
    if (currentUserRole === 'user' && currentLoggedInUserId && currentTableSessionToken) {
        return {
            userId: String(currentLoggedInUserId).trim(),
            token: String(currentTableSessionToken).trim()
        };
    }
    try {
        const raw = sessionStorage.getItem('billiards_auth');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.role === 'user' && parsed.user_id && parsed.session_token) {
                return {
                    userId: String(parsed.user_id).trim(),
                    token: String(parsed.session_token).trim()
                };
            }
        }
    } catch (e) {}
    return { userId: '', token: '' };
}

function getAdminAuthHeaders(extraHeaders = {}) {
    const headers = Object.assign({}, extraHeaders || {});
    const token = getStoredAdminToken();
    if (token) {
        if (!headers['Authorization'] && !headers['authorization']) headers['Authorization'] = `Bearer ${token}`;
        if (!headers['X-Admin-Token'] && !headers['x-admin-token']) headers['X-Admin-Token'] = token;
    }

    const tableAuth = getStoredTableAuth();
    if (tableAuth.userId && tableAuth.token) {
        if (!headers['X-Table-User'] && !headers['x-table-user']) headers['X-Table-User'] = encodeURIComponent(tableAuth.userId);
        if (!headers['X-Table-Token'] && !headers['x-table-token']) headers['X-Table-Token'] = tableAuth.token;
    }
    return headers;
}

// =========================================================================
// 일시적 오프라인 모드 큐 · 온라인 복귀 자동 동기화 · PWA 설치/SW 등록
// =========================================================================

const OFFLINE_SYNC_QUEUE_KEY = 'billiards_offline_sync_queue_v1';
const OFFLINE_QUEUE_PATHS = new Set([
    '/api/clubs/match/save', '/api/clubs/matches',
    '/api/clubs/live/close', '/api/live_tables/close',
    '/api/update',
    '/api/clubs/attendance/toggle', '/api/clubs/attendance/status', '/api/clubs/attendance/fee'
]);

let __nativeFetchRef = null;
let __isAppOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
let __isFlushingOfflineQueue = false;
let __deferredPwaInstallPrompt = null;

function _nowKstStr() {
    return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
}

function _loadOfflineQueue() {
    try {
        const parsed = JSON.parse(localStorage.getItem(OFFLINE_SYNC_QUEUE_KEY) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function _saveOfflineQueue(list) {
    try { localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(list || [])); } catch (e) {}
    updateNetworkSyncBadge();
}

function getOfflineSyncQueueCount() { return _loadOfflineQueue().length; }
function isAppOfflineMode() { return Boolean(__isAppOffline || (typeof navigator !== 'undefined' && navigator.onLine === false)); }

function updateNetworkSyncBadge(tempMsg = '') {
    const badge = document.getElementById('networkSyncStatusBadge');
    if (!badge) return;
    const cnt = getOfflineSyncQueueCount();

    if (tempMsg) {
        badge.style.display = 'inline-block';
        badge.style.background = 'rgba(0, 230, 118, 0.2)';
        badge.style.color = '#00e676';
        badge.style.borderColor = '#00e676';
        badge.innerText = tempMsg;
    } else if (isAppOfflineMode()) {
        badge.style.display = 'inline-block';
        badge.style.background = 'rgba(244, 67, 54, 0.22)';
        badge.style.color = '#ff8a80';
        badge.style.borderColor = '#ff5252';
        badge.innerText = cnt > 0 ? `📡 오프라인 · 대기 ${cnt}건` : '📡 오프라인 모드';
    } else if (cnt > 0) {
        badge.style.display = 'inline-block';
        badge.style.background = 'rgba(255, 152, 0, 0.2)';
        badge.style.color = '#ffeb3b';
        badge.style.borderColor = '#ff9800';
        badge.innerText = __isFlushingOfflineQueue ? `🔄 ${cnt}건 동기화 중...` : `⏳ 미전송 ${cnt}건 (클릭 동기화)`;
    } else {
        badge.style.display = 'none';
    }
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
        _setOfflineFlag(true);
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
                netFailed = true;
                remain.push(item);
            }
        } catch (e) {
            netFailed = true;
            remain.push(item);
        }
    }

    __isFlushingOfflineQueue = false;
    _saveOfflineQueue(remain);
    _setOfflineFlag(netFailed);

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
            _setOfflineFlag(true);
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
                if (__isAppOffline) {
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
    window.addEventListener('offline', () => _setOfflineFlag(true));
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