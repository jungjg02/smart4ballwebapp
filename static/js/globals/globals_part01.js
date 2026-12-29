// static/js/globals/globals_part01.js — globals.js 분할본 (1/2, 원본 L4-L334)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - let currentRIdx (원본 L4-L4)
//   - let currentMIdx (원본 L5-L5)
//   - let activeClubContext (원본 L6-L6)
//   - let activeTableNoContext (원본 L7-L7)
//   - let authenticatedClubs (원본 L9-L9)
//   - let clubTablesMap (원본 L10-L10)
//   - let cachedClubs (원본 L11-L11)
//   - let cachedPlayers (원본 L12-L12)
//   - let cachedTableUsers (원본 L13-L13)
//   - let currentUserRole (원본 L15-L15)
//   - let currentLoggedInUserId (원본 L16-L16)
//   - let assignedClubName (원본 L17-L17)
//   - let assignedTableNo (원본 L18-L18)
//   - let assignedGameRule (원본 L19-L19)
//   - let assignedCushionConfig (원본 L20-L20)
//   - let currentVoiceDialect (원본 L22-L22)
//   - let currentBracketTabVisible (원본 L23-L23)
//   - let currentSimTestVisible (원본 L24-L24)
//   - let currentFoulFloorZero (원본 L25-L25)
//   - let currentInactivityMinutes (원본 L26-L26)
//   - let currentAllowTableDupLogin (원본 L27-L27)
//   - const CUSTOM_GAME_RULES_STORAGE_KEY (원본 L33-L33)
//   - const BUILTIN_GAME_RULES (원본 L35-L41)
//   - let cachedCustomGameRules (원본 L43-L52)
//   - function getDefaultCustomRuleTemplate (원본 L54-L93)
//   - function getCustomGameRuleById (원본 L95-L111)
//   - function getAllGameRuleOptions (원본 L113-L129)
//   - function getGameRuleDisplayName (원본 L131-L143)
//   - let sbState (원본 L145-L159)
//   - let currentLoginClubName (원본 L161-L161)
//   - let currentAdminToken (원본 L167-L167)
//   - let currentTableSessionToken (원본 L168-L168)
//   - const ADMIN_TOKEN_STORAGE_KEY (원본 L169-L169)
//   - function getStoredAdminToken (원본 L171-L194)
//   - function setStoredAdminToken (원본 L196-L203)
//   - function setStoredTableAuth (원본 L205-L211)
//   - function getStoredTableAuth (원본 L213-L233)
//   - function getAdminAuthHeaders (원본 L235-L249)
//   - const OFFLINE_SYNC_QUEUE_KEY (원본 L255-L255)
//   - const OFFLINE_QUEUE_PATHS (원본 L256-L261)
//   - let __nativeFetchRef (원본 L263-L263)
//   - let __isAppOffline (원본 L264-L264)
//   - let __isFlushingOfflineQueue (원본 L265-L265)
//   - let __deferredPwaInstallPrompt (원본 L266-L266)
//   - function _nowKstStr (원본 L268-L270)
//   - function _loadOfflineQueue (원본 L272-L279)
//   - function _saveOfflineQueue (원본 L281-L284)
//   - const OFFLINE_FAILED_QUEUE_KEY (원본 L288-L288)
//   - function _loadOfflineFailedQueue (원본 L290-L297)
//   - function _saveOfflineFailedQueue (원본 L299-L301)
//   - function getOfflineFailedQueueCount (원본 L303-L303)
//   - function getOfflineSyncQueueCount (원본 L305-L305)
//   - function isAppOfflineMode (원본 L306-L306)
//   - function updateNetworkSyncBadge (원본 L308-L334)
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
    { value: '5p_4ball_1cushion', label: '개인전 5인 4구', player_count: 5, c3_count: 1, bank_count: 0, isCustom: false },
    { value: '6p_4ball_1cushion', label: '개인전 6인 4구', player_count: 6, c3_count: 1, bank_count: 0, isCustom: false },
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
        show_scoring_rate: true,
        match_time_limit_enabled: false,
        match_time_minutes: 40,
        shot_clock_enabled: true,
        shot_clock_sec: 40,
        finish_shot_clock_sec: 40,
        shot_clock_ext_enabled: true,
        time_ext_count: 2,
        warn_10s: true,
        warn_5s: true,
        warn_expired: true,
        control_panel_pos: 'center',     // 'left' | 'center' | 'right'
        clock_format: 'ms',              // 'ms' (분:초 기본) | 'hm' (시:분)
        auto_save_scorecard: true,
        auto_capture_final_screen: false,
        sfx_enabled: false,              // Web Audio 효과음(비프음) 사용 여부 (기본 꺼짐, 2026-12-25)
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

// 샷클락 연장 설정 정규화: 사용 가능/불가능(기본 사용 가능), 선수별 횟수 1~3회(기본 2회)
// 기존 저장값이 없거나 0회·범위 밖이어도 기본 노출 기준(사용 가능·2회)으로 맞춘다.
function normalizeShotClockExtensionConfig(cfg) {
    const src = (cfg && typeof cfg === 'object') ? cfg : {};
    const enabled = src.shot_clock_ext_enabled !== false;
    let count = parseInt(src.time_ext_count, 10);
    if (isNaN(count) || count === 0) count = 2; // 기존 0회 저장값도 기본 2회로 (2026-12-29)
    count = Math.max(1, Math.min(3, count));
    return { enabled, count };
}
window.normalizeShotClockExtensionConfig = normalizeShotClockExtensionConfig;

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

// 서버에서 거부(4xx)돼 재시도를 마친 기록은 버리지 않고 별도 실패 목록에 보존한다.
// (기존 버그는 flushOfflineSyncQueue에서 4xx 항목을 조용히 버려 경기 기록이 소실됐다.)
const OFFLINE_FAILED_QUEUE_KEY = 'billiards_offline_failed_v1';

function _loadOfflineFailedQueue() {
    try {
        const parsed = JSON.parse(localStorage.getItem(OFFLINE_FAILED_QUEUE_KEY) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function _saveOfflineFailedQueue(list) {
    try { localStorage.setItem(OFFLINE_FAILED_QUEUE_KEY, JSON.stringify(list || [])); } catch (e) {}
}

function getOfflineFailedQueueCount() { return _loadOfflineFailedQueue().length; }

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