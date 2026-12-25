// static/js/scoreboard/engine/clock.js
// [분할] 원본: static/js/scoreboard_engine_core.js (L1–L132) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: match clock state + rule/time-format funcs

// static/js/scoreboard_engine_core.js
// 점수판 핵심 상태 관리, 타이머(전체 경기시간·선수별 경기시간·제한시간 판정), 선수 영구 고유번호(player_id) 안전 매핑·세션 유지, 3인 진행 시 매 이닝 공 색상 교대 및 1위 확정 후 잔여 2인 공 색상 고정, 사용자 정의 경기방식(룰) 적용, 경기 시작(선수 미선택 시 이전 마지막 대결 선수 또는 선수1·선수2 자동 적용 · 기본 공식랭킹전 유지 · 흰공 선공 기준 이닝 계산 · 대회 대진 원래 슬롯 보존)/시간 일시정지·재개/정지(시작 제어판 복귀)/종료(대진표 대회전 matchType='tournament' 및 라운드 정보 연동 포함) 및 헤드리스 시뮬레이션 전담 모듈

window.isSimulationMode = false; // 시뮬레이션 구동 시 DOM 조작 및 음성 출력을 차단하기 위한 플래그

// 경기 경과 시간 타이머 상태
let proMatchElapsedSeconds = 0;
let proMatchClockRunning = false;
let proMatchClockInterval = null;
let startNoticeTimer = null;
let wrongTurnNoticeTimer = null;
let finishSaveTimer = null;

const MATCH_100_BALL_TIME_LIMIT_SEC = 40 * 60; // 개인전 2인 4구 100알치기 제한시간 (40분 = 2,400초)

// =========================================================================
// 1. 기본 유틸리티, 사용자 정의 경기방식 조회, 경과 타이머 및 전체화면 제어
// =========================================================================

function getActiveCustomRuleConfig() {
    if (sbState && sbState.customRuleConfig && typeof sbState.customRuleConfig === 'object') {
        return sbState.customRuleConfig;
    }
    if (sbState && sbState.gameRule && typeof getCustomGameRuleById === 'function') {
        const found = getCustomGameRuleById(sbState.gameRule);
        if (found) {
            sbState.customRuleConfig = found;
            return found;
        }
    }
    return null;
}

function isUnlimitedHandicapRule() {
    const cfg = getActiveCustomRuleConfig();
    return Boolean(cfg && cfg.handicap_mode === 'unlimited');
}

function getActiveMatchTimeLimitSec() {
    const cfg = getActiveCustomRuleConfig();
    if (cfg) {
        if (cfg.match_time_limit_enabled) {
            const mins = Math.max(1, parseInt(cfg.match_time_minutes, 10) || 40);
            return mins * 60;
        }
        return 0;
    }
    if (sbState && sbState.gameRule === '2p_4ball_100') {
        return MATCH_100_BALL_TIME_LIMIT_SEC;
    }
    return 0;
}

function formatMatchClockMMSS(totalSec) {
    const sec = Math.max(0, parseInt(totalSec, 10) || 0);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
}

function formatMatchClockByRule(totalSec) {
    const sec = Math.max(0, parseInt(totalSec, 10) || 0);
    const cfg = getActiveCustomRuleConfig();
    if (cfg && cfg.clock_format === 'hm') {
        const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
        const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
        const ss = String(sec % 60).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
    }
    return formatMatchClockMMSS(sec);
}

function formatMatchClockHtmlByRule(totalSec) {
    const sec = Math.max(0, parseInt(totalSec, 10) || 0);
    const cfg = getActiveCustomRuleConfig();
    if (cfg && cfg.clock_format === 'hm') {
        const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
        const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
        const ss = String(sec % 60).padStart(2, '0');
        return `${hh}:${mm}<span style="font-size:0.52em; opacity:0.82; margin-left:2px;">:${ss}</span>`;
    }
    return formatMatchClockMMSS(sec);
}

function clearFinishSaveTimer() {
    if (finishSaveTimer) {
        clearTimeout(finishSaveTimer);
        finishSaveTimer = null;
    }
}

function isMultiIndividualGame() {
    return Boolean(
        sbState &&
        sbState.gameRule !== 'team_2v2_special' &&
        Array.isArray(sbState.players) &&
        sbState.players.length >= 3
    );
}

function getActiveUnrankedPlayers() {
    return (sbState.players || []).filter(p => !(p.rank > 0));
}

function getNextConfirmedRank() {
    return ((sbState.players || []).filter(p => p.rank > 0).length) + 1;
}

function assignRemainingRanksByPercentage() {
    const cfg = getActiveCustomRuleConfig();
    const isFixedTargetMode = (sbState && sbState.gameRule === '2p_4ball_100') ||
                              Boolean(cfg && (cfg.handicap_mode === 'n_ball' || cfg.handicap_mode === 'unlimited'));

    const cushionCfg = sbState.cushionConfig || { c3: 0, free: 0 };
    const totalCushions = Math.max(0, (cushionCfg.c3 || 0) + (cushionCfg.free || 0));
    const unranked = (sbState.players || [])
        .map((pl, idx) => {
            const hc = (pl.handicap && pl.handicap > 0) ? pl.handicap : ((pl.target || 10) * 10);
            const denom = isFixedTargetMode ? Math.max(1, pl.target || 100) : Math.max(0.1, hc / 10);
            // 목표 달성 후 마무리 쿠션을 못 끝낸 선수는 백분율 100%로 우승하지 않도록
            // 목표-1점 달성으로 환산한다(쿠션 파울 시 목표-1로 복귀하는 규칙과 동일).
            let effectiveScore = pl.score;
            if (totalCushions > 0 && pl.score >= (pl.target || 0) && (pl.cushionsMade || 0) < totalCushions) {
                effectiveScore = Math.max(0, (pl.target || 1) - 1);
            }
            const pct = (cfg && cfg.handicap_mode === 'unlimited') ? effectiveScore : ((effectiveScore / denom) * 100);
            return { pl, idx, pct };
        })
        .filter(item => !(item.pl.rank > 0))
        .sort((a, b) => {
            if (Math.abs(b.pct - a.pct) > 1e-6) return b.pct - a.pct;
            return a.idx - b.idx;
        });

    // 백분율 동점은 같은 순위로 부여하고 다음 순위는 동점 인원만큼 건너뛴다(예: 1,1,3).
    let nextRank = getNextConfirmedRank();
    let prevPct = null;
    let prevRank = nextRank;
    unranked.forEach((item, i) => {
        if (prevPct === null || Math.abs(item.pct - prevPct) > 1e-6) {
            prevRank = nextRank + i;
            prevPct = item.pct;
        }
        item.pl.rank = prevRank;
        item.pl.finishing = false;
    });
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.getActiveCustomRuleConfig = getActiveCustomRuleConfig;
window.isUnlimitedHandicapRule = isUnlimitedHandicapRule;
window.getActiveMatchTimeLimitSec = getActiveMatchTimeLimitSec;
window.formatMatchClockMMSS = formatMatchClockMMSS;
window.formatMatchClockByRule = formatMatchClockByRule;
window.formatMatchClockHtmlByRule = formatMatchClockHtmlByRule;
