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

    const unranked = (sbState.players || [])
        .map((pl, idx) => {
            const hc = (pl.handicap && pl.handicap > 0) ? pl.handicap : ((pl.target || 10) * 10);
            const denom = isFixedTargetMode ? Math.max(1, pl.target || 100) : Math.max(0.1, hc / 10);
            const pct = (cfg && cfg.handicap_mode === 'unlimited') ? pl.score : ((pl.score / denom) * 100);
            return { pl, idx, pct };
        })
        .filter(item => !(item.pl.rank > 0))
        .sort((a, b) => {
            if (Math.abs(b.pct - a.pct) > 1e-6) return b.pct - a.pct;
            return b.pl.score - a.pl.score;
        });

    let nextRank = getNextConfirmedRank();
    unranked.forEach(item => {
        item.pl.rank = nextRank++;
        item.pl.finishing = false;
    });
}

// 현재 턴에서 순위 미확정(rank === 0)인 다음 선수를 찾아 턴/이닝을 진행하는 공통 헬퍼
function advanceTurnToNextActivePlayer() {
    const totalCount = sbState.players.length;
    const curIdx = sbState.turn - 1;
    const openingIdx = Math.max(0, Math.min(totalCount - 1, (parseInt(sbState.openingTurn, 10) || 1) - 1));
    let nextIdx = -1;
    let didWrapInning = false;

    for (let step = 1; step <= totalCount; step++) {
        const candIdx = (curIdx + step) % totalCount;
        if (!(sbState.players[candIdx].rank > 0)) {
            nextIdx = candIdx;
            const relCur = (curIdx - openingIdx + totalCount) % totalCount;
            const relNext = (candIdx - openingIdx + totalCount) % totalCount;
            didWrapInning = (relNext <= relCur);
            break;
        }
    }

    if (nextIdx === -1) {
        sbState.matchFinished = true;
        return { matchEndedByLimit: false, allRanked: true, nextPlayer: null, didWrapInning: false };
    }

    if (didWrapInning) {
        const limit = parseInt(sbState.inningLimit, 10) || 0;
        if (limit > 0 && sbState.inning >= limit) {
            assignRemainingRanksByPercentage();
            sbState.matchFinished = true;
            sbState.limitReached = true;
            return { matchEndedByLimit: true, allRanked: false, nextPlayer: null, didWrapInning: true };
        }
        sbState.inning++;
    }

    sbState.turn = nextIdx + 1;
    sbState.players[nextIdx].inningsCount++;
    enforceMultiPlayerBallOrder();

    return {
        matchEndedByLimit: false,
        allRanked: false,
        nextPlayer: sbState.players[nextIdx],
        didWrapInning
    };
}

// 3인 진행 중(활성 홀수 인원)에는 매 이닝 본인 공 색상(흰공↔노란공)을 교대하고,
// 1위 확정 후 잔여 2인(활성 짝수 인원) 진행 시에는 백구·황구 색상을 고정하여 이닝이 바뀌어도 공 색상이 변경되지 않도록 처리
function enforceMultiPlayerBallOrder() {
    if (!isMultiIndividualGame()) return;

    const currentInning = Math.max(1, parseInt(sbState.inning, 10) || 1);
    const activePlayers = [];

    sbState.players.forEach((p, idx) => {
        p.originalIndex = idx;
        if (p.rank === undefined) p.rank = 0;
        if (!(p.rank > 0)) {
            activePlayers.push(p);
        }
    });

    const activeCount = activePlayers.length;
    const isOddActive = (activeCount % 2 === 1);

    if (isOddActive) {
        const isEvenInning = (currentInning % 2 === 0);
        activePlayers.forEach((p, activeIdx) => {
            const baseWhite = (activeIdx % 2 === 0);
            const useWhite = isEvenInning ? !baseWhite : baseWhite;
            p.ball = useWhite ? 'white' : 'yellow';
        });
    } else if (activeCount === 2) {
        // 1위 확정 후 남은 2인전: 한 명은 백구, 한 명은 황구로 고정하고 이닝이 바뀌어도 색상 변경 안 함
        const firstBall = (activePlayers[0].ball === 'yellow') ? 'yellow' : 'white';
        activePlayers[0].ball = firstBall;
        activePlayers[1].ball = (firstBall === 'white') ? 'yellow' : 'white';
    } else {
        // 4인 초기 등 짝수 인원: 흰공·노란공 교차 배치 고정
        activePlayers.forEach((p, activeIdx) => {
            p.ball = (activeIdx % 2 === 0) ? 'white' : 'yellow';
        });
    }

    if (!sbState.isMatchStarted && !sbState.bankingCompleted && proMatchElapsedSeconds === 0) {
        sbState.turn = 1;
        sbState.openingTurn = 1;
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx === 0) ? 1 : 0;
        });
    }
}

function handleMatchTimeLimitReached() {
    if (sbState.matchFinished) return;
    stopProMatchClock();
    if (typeof stopShotClock === 'function') stopShotClock();

    const limitSec = getActiveMatchTimeLimitSec();
    const limitMins = Math.max(1, Math.round(limitSec / 60));

    assignRemainingRanksByPercentage();
    sbState.matchFinished = true;
    sbState.limitReached = true;
    recordAction(`제한 시간(${limitMins}분) 종료 - 자동 판정 종료`);
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    speak(`${limitMins}분 경기 시간이 모두 종료되었습니다. 점수로 승자를 판정합니다.`);

    if (!finishSaveTimer) {
        finishSaveTimer = setTimeout(() => {
            finishSaveTimer = null;
            if (typeof saveAndFinish === 'function') saveAndFinish(false, true);
        }, 1200);
    }
}

function handle100BallTimeLimitReached() {
    handleMatchTimeLimitReached();
}

function startProMatchClock() {
    if (window.isSimulationMode) return;
    proMatchClockRunning = true;
    if (proMatchClockInterval) clearInterval(proMatchClockInterval);
    proMatchClockInterval = setInterval(() => {
        if (!proMatchClockRunning) return;
        if (typeof isGamePaused !== 'undefined' && isGamePaused) return;
        const scoreModal = document.getElementById('scoreModal');
        if (!scoreModal || scoreModal.style.display === 'none') {
            stopProMatchClock();
            return;
        }
        proMatchElapsedSeconds++;

        // 현재 공격 차례 선수의 개인 경기 시간(초) 누적
        const activePlayer = sbState.players ? sbState.players[sbState.turn - 1] : null;
        if (activePlayer && !(activePlayer.rank > 0)) {
            activePlayer.elapsedSeconds = (activePlayer.elapsedSeconds || 0) + 1;
            const pTimeEl = document.getElementById(`proPlayerTime_${sbState.turn}`);
            if (pTimeEl) {
                pTimeEl.innerText = `⏱ ${formatMatchClockMMSS(activePlayer.elapsedSeconds)}`;
            }
        }

        const timeLimitSec = getActiveMatchTimeLimitSec();
        const clockEl = document.getElementById('proMatchClock');
        if (clockEl) {
            clockEl.innerHTML = formatMatchClockHtmlByRule(proMatchElapsedSeconds);
            if (timeLimitSec > 0 && proMatchElapsedSeconds >= (timeLimitSec - 300)) {
                clockEl.style.color = '#ff5252';
            }
        }

        if (timeLimitSec > 0 && proMatchElapsedSeconds >= timeLimitSec) {
            handleMatchTimeLimitReached();
        }
    }, 1000);
    if (typeof syncProClockButtonUI === 'function') syncProClockButtonUI();
}

function stopProMatchClock() {
    proMatchClockRunning = false;
    if (proMatchClockInterval) {
        clearInterval(proMatchClockInterval);
        proMatchClockInterval = null;
    }
    if (typeof syncProClockButtonUI === 'function') syncProClockButtonUI();
}

// 게임 시작 제어판의 [▶ 시작] 버튼 클릭 시 경기 개시 또는 재개
function toggleProMatchClock() {
    if (!sbState.isMatchStarted) {
        const isResuming = Boolean(sbState.bankingCompleted || proMatchElapsedSeconds > 0);
        if (!isResuming) {
            enforceMultiPlayerBallOrder();
            proMatchElapsedSeconds = 0;
            // 2인전·팀전에서도 흰색 공 선수가 항상 1이닝 선공이 되도록 보장
            if (!isMultiIndividualGame() && Array.isArray(sbState.players) && sbState.players.length >= 2) {
                const whiteIdx = sbState.players.findIndex(p => p && p.ball === 'white');
                if (whiteIdx >= 0) {
                    sbState.turn = whiteIdx + 1;
                    sbState.openingTurn = whiteIdx + 1;
                    sbState.players.forEach((p, idx) => {
                        p.inningsCount = (idx === whiteIdx) ? 1 : 0;
                    });
                }
            }
        }
        sbState.isMatchStarted = true;
        sbState.bankingCompleted = true;
        recordAction(isResuming ? '경기 재개 ([▶ 시작] 버튼 클릭)' : '경기 시작 ([▶ 시작] 버튼 클릭)');
        startProMatchClock();
        if (typeof enableScreenWakeLock === 'function') enableScreenWakeLock();
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();

        if (isResuming) {
            speak('경기를 재개합니다.');
        } else {
            const timeLimitSec = getActiveMatchTimeLimitSec();
            if (timeLimitSec > 0) {
                const mins = Math.round(timeLimitSec / 60);
                speak(`${mins}분 제한 경기를 시작합니다.`);
            } else {
                speak('경기를 시작합니다.');
            }
        }
        if (typeof resetShotClock === 'function') resetShotClock();
        return;
    }

    toggleProClockPauseResume();
}

// 경기 진행 중 제어판의 [⏸ 일시정지] / [▶ 계속] 버튼: 화면을 유지한 채 시간만 일시정지·재개
function toggleProClockPauseResume() {
    if (proMatchClockRunning) {
        stopProMatchClock();
        if (typeof stopShotClock === 'function') stopShotClock();
        recordAction('경기 시간 일시 정지');
        speak('경기 시간을 일시 정지했습니다.');
    } else {
        startProMatchClock();
        if (typeof enableScreenWakeLock === 'function') enableScreenWakeLock();
        recordAction('경기 시간 재개');
        speak('경기 시간을 재개합니다.');
        if (typeof resetShotClock === 'function') resetShotClock();
    }
}

// 경기 진행 중 제어판의 [⏹ 정지] 버튼: 시간을 멈추고 이전 화면인 게임 시작 제어판으로 복귀
function stopMatchToStartControlPanel() {
    sbState.isMatchStarted = false;
    stopProMatchClock();
    if (typeof stopShotClock === 'function') stopShotClock();
    recordAction('경기 정지 - 게임 시작 제어판으로 복귀');
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    speak('경기를 정지하고 시작 제어판으로 돌아갑니다.');
}

function notifyMustPressStart() {
    if (window.isSimulationMode) return;
    const noticeEl = document.getElementById('proStartRequiredNotice');
    if (noticeEl) {
        noticeEl.style.display = 'block';
        if (startNoticeTimer) clearTimeout(startNoticeTimer);
        startNoticeTimer = setTimeout(() => {
            if (noticeEl) noticeEl.style.display = 'none';
        }, 2500);
    }

    const startBtn = document.getElementById('btnProClockToggle');
    if (startBtn) {
        startBtn.style.transform = 'scale(1.08)';
        startBtn.style.boxShadow = '0 0 18px rgba(0, 230, 118, 0.95)';
        setTimeout(() => {
            if (startBtn) {
                startBtn.style.transform = '';
                startBtn.style.boxShadow = '';
            }
        }, 500);
    }

    speak('먼저 시작 버튼을 눌러 경기를 시작하세요.');
}

function showInlineScoreboardNotice(htmlText, durationMs = 2200) {
    if (window.isSimulationMode) return;
    const noticeEl = document.getElementById('proWrongTurnNotice');
    if (noticeEl) {
        noticeEl.innerHTML = htmlText;
        noticeEl.style.display = 'block';
        if (wrongTurnNoticeTimer) clearTimeout(wrongTurnNoticeTimer);
        wrongTurnNoticeTimer = setTimeout(() => {
            if (noticeEl) noticeEl.style.display = 'none';
        }, durationMs);
    }
}

// 전체화면을 해제하지 않는 인라인 순서 오류 알림 (alert 대신 사용하여 주소창 노출 원천 차단)
function notifyWrongTurnInline(targetLabel, playerName) {
    if (window.isSimulationMode) return;

    showInlineScoreboardNotice(`⚠️ 순서 아님! 현재 <strong>[${targetLabel}]</strong> 차례`, 2200);

    const activeCard = document.querySelector('.pro-player-card.active-turn');
    if (activeCard) {
        activeCard.classList.remove('pro-turn-pulse');
        void activeCard.offsetWidth;
        activeCard.classList.add('pro-turn-pulse');
    }

    speak(`지정된 순서가 아닙니다. ${playerName} 선수 차례입니다.`);
}

function ensureMatchStarted() {
    if (window.isSimulationMode) return true;
    if (!sbState.isMatchStarted) {
        notifyMustPressStart();
        return false;
    }
    return true;
}

function refreshCurrentPlayerList() {
    if (window.isSimulationMode) return;
    if (currentUserRole === 'admin' || currentUserRole === 'club_admin') {
        if (typeof loadClubsAndPlayers === 'function') loadClubsAndPlayers();
    } else if (assignedClubName && assignedTableNo) {
        if (typeof loadClubsAndPlayersForUser === 'function') loadClubsAndPlayersForUser(assignedClubName, assignedTableNo, assignedGameRule);
    }
}

function enterFullscreen() {
    if (window.isSimulationMode) return;
    if (typeof enableScreenWakeLock === 'function') {
        enableScreenWakeLock();
    }
    if (typeof enterScoreboardFullscreen === 'function') {
        enterScoreboardFullscreen();
        return;
    }
    let elem = document.documentElement;
    if (elem.requestFullscreen) {
        elem.requestFullscreen({ navigationUI: 'hide' }).then(() => {
            if (typeof lockLandscapeOrientation === 'function') lockLandscapeOrientation();
        }).catch(() => {
            if (typeof lockLandscapeOrientation === 'function') lockLandscapeOrientation();
        });
    } else if (elem.webkitRequestFullscreen) {
        elem.webkitRequestFullscreen();
        if (typeof lockLandscapeOrientation === 'function') lockLandscapeOrientation();
    } else if (elem.msRequestFullscreen) {
        elem.msRequestFullscreen();
        if (typeof lockLandscapeOrientation === 'function') lockLandscapeOrientation();
    }
}

function exitFullscreen() {
    if (window.isSimulationMode) return;
    if (typeof exitScoreboardFullscreen === 'function') {
        exitScoreboardFullscreen();
        return;
    }
    if (typeof disableScreenWakeLock === 'function') {
        disableScreenWakeLock();
    }
    if (typeof unlockLandscapeOrientation === 'function') {
        unlockLandscapeOrientation();
    }
    if (document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        else if (document.msExitFullscreen) document.msExitFullscreen();
    }
}

// 선수 영구 고유번호(players.id) 안전 조회 헬퍼 (게스트·기본명·팀명 제외, 시작 전 닉네임 교체 시 구 ID 잔존 방어)
function resolveScoreboardPlayerId(playerName, clubName = '', isGuest = false, explicitId = null) {
    const cleanName = String(playerName || '').trim();
    if (
        !cleanName ||
        isGuest ||
        cleanName.includes('(게스트)') ||
        cleanName === 'BYE' ||
        cleanName === '무승부' ||
        cleanName.startsWith('A팀(') ||
        cleanName.startsWith('B팀(') ||
        /^선수\d+$/.test(cleanName) ||
        /(외\s*\d+명|\d+인\s*개인전)/.test(cleanName)
    ) {
        return null;
    }

    const list = (typeof cachedPlayers !== 'undefined' && Array.isArray(cachedPlayers)) ? cachedPlayers : [];
    if (list.length === 0) {
        const parsedExplicit = parseInt(explicitId, 10);
        return (!isNaN(parsedExplicit) && parsedExplicit > 0) ? parsedExplicit : null;
    }

    const cleanClub = String(clubName || '').trim();
    const validClub = (cleanClub && cleanClub !== 'ALL' && cleanClub !== '전체 통합 대회') ? cleanClub : '';

    // 1. explicitId가 전달된 경우, cachedPlayers 상 현재 이름(또는 과거 이름)이 일치할 때만 신뢰
    if (explicitId !== null && explicitId !== undefined && explicitId !== '') {
        const numId = parseInt(explicitId, 10);
        if (!isNaN(numId) && numId > 0) {
            const byId = list.find(p => p && p.id != null && Number(p.id) === numId);
            if (byId) {
                const nameMatches = (String(byId.name || '').trim() === cleanName) ||
                    (Array.isArray(byId.former_names) && byId.former_names.some(fn => String(fn || '').trim() === cleanName));
                if (nameMatches) {
                    return numId;
                }
            }
        }
    }

    // 2. 소속 동호회 + 현재 이름 정확 일치 우선
    if (validClub) {
        const sameClub = list.find(p => p && p.id != null && String(p.club || '').trim() === validClub && String(p.name || '').trim() === cleanName);
        if (sameClub) return Number(sameClub.id);
    }

    // 3. 전체 등록 선수 중 유일 이름 일치
    const allSameName = list.filter(p => p && p.id != null && String(p.name || '').trim() === cleanName);
    if (allSameName.length === 1) {
        return Number(allSameName[0].id);
    }

    // 4. 소속 동호회 + 과거 이름 이력 일치
    if (validClub) {
        const sameClubFormer = list.find(p =>
            p && p.id != null && String(p.club || '').trim() === validClub &&
            Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').trim() === cleanName)
        );
        if (sameClubFormer) return Number(sameClubFormer.id);
    }

    // 5. 전체 등록 선수 중 유일 과거 이름 일치
    const allFormer = list.filter(p =>
        p && p.id != null &&
        Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').trim() === cleanName)
    );
    if (allFormer.length === 1) {
        return Number(allFormer[0].id);
    }

    return null;
}

function parseNameHandicap(str) {
    if (typeof str === 'object' && str !== null) {
        const rawPid = str.player_id !== undefined ? str.player_id : str.id;
        const parsedPid = (rawPid !== null && rawPid !== undefined && rawPid !== '') ? parseInt(rawPid, 10) : null;
        return {
            player_id: (!isNaN(parsedPid) && parsedPid > 0) ? parsedPid : null,
            name: str.name || '게스트',
            handicap: parseInt(str.handicap, 10) || 100,
            isGuest: !!str.isGuest
        };
    }
    let match = String(str).match(/^(.*?)\((\d+)\)$/);
    return match
        ? { player_id: null, name: match[1], handicap: parseInt(match[2], 10), isGuest: false }
        : { player_id: null, name: str, handicap: 100, isGuest: false };
}

function getDefaultInningLimitByHandicaps(playersList, ruleOverride = null) {
    // 모든 경기의 기본 이닝 제한을 '무제한(0)'으로 설정 (필요 시 설정 메뉴에서 수동 변경 가능)
    return 0;
}

function changeSbInningLimit(val) {
    let newLimit = parseInt(val, 10);
    if (isNaN(newLimit) || newLimit < 0) newLimit = 0;

    sbState.inningLimit = newLimit;
    let label = newLimit > 0 ? `${newLimit}이닝 제한` : '무제한';
    recordAction(`이닝 제한 변경: ${label}`);
    speak(`이닝 제한이 ${label}으로 변경되었습니다.`);
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();

    if (newLimit > 0 && sbState.inning > newLimit) {
        if (confirm(`⚠️ 현재 진행 이닝(${sbState.inning}이닝)이 설정한 제한 이닝(${newLimit}이닝)을 초과했습니다.\n즉시 경기를 종료하고 백분율로 승자를 판정하시겠습니까?`)) {
            assignRemainingRanksByPercentage();
            if (typeof saveAndFinish === 'function') saveAndFinish(false, true);
        }
    }
}

function saveSession() {
    if (window.isSimulationMode) return;
    localStorage.setItem('active_match_session', JSON.stringify({
        rIdx: currentRIdx,
        mIdx: currentMIdx,
        activeClubContext: activeClubContext,
        activeTableNoContext: activeTableNoContext,
        sbState: sbState,
        proMatchElapsedSeconds: proMatchElapsedSeconds,
        shotClockLimit: (typeof shotClockLimit !== 'undefined') ? shotClockLimit : 25
    }));
}

function checkSavedSession() {
    let saved = localStorage.getItem('active_match_session');
    if (!saved) return;

    try {
        let parsed = JSON.parse(saved);
        const isTourneySession = Boolean(
            parsed?.sbState?.isTournamentTableMatch || parsed?.sbState?.matchType === 'tournament'
        );

        const restoreSession = () => {
            if (confirm('이전에 진행 중이던 점수판 히스토리가 존재합니다. 복원하시겠습니까?')) {
                clearFinishSaveTimer();
                if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
                enterFullscreen();
                currentRIdx = parsed.rIdx;
                currentMIdx = parsed.mIdx;
                activeClubContext = parsed.activeClubContext;
                activeTableNoContext = parsed.activeTableNoContext;
                sbState = parsed.sbState;
                sbState.matchFinished = false;
                if (!sbState.openingTurn) {
                    const whiteIdx = Array.isArray(sbState.players) ? sbState.players.findIndex(p => p && p.ball === 'white') : -1;
                    sbState.openingTurn = whiteIdx >= 0 ? (whiteIdx + 1) : (sbState.turn || 1);
                }
                if (!sbState.customRuleConfig && sbState.gameRule && typeof getCustomGameRuleById === 'function') {
                    sbState.customRuleConfig = getCustomGameRuleById(sbState.gameRule) || null;
                }
                const restoreClubHint = activeClubContext || sbState.tournamentClubName || '';
                if (Array.isArray(sbState.players)) {
                    sbState.players.forEach(p => {
                        p.player_id = resolveScoreboardPlayerId(p.name, restoreClubHint, !!p.isGuest, p.player_id);
                        if (p.rank === undefined) p.rank = 0;
                        if (p.elapsedSeconds === undefined) p.elapsedSeconds = 0;
                        if (p.timeExtensionsRemaining === undefined) {
                            p.timeExtensionsRemaining = sbState.customRuleConfig ? (parseInt(sbState.customRuleConfig.time_ext_count, 10) || 0) : 0;
                        }
                        if (sbState.gameRule === '2p_4ball_100') {
                            p.target = 100;
                        } else if (sbState.customRuleConfig) {
                            if (sbState.customRuleConfig.handicap_mode === 'n_ball') {
                                p.target = Math.max(1, parseInt(sbState.customRuleConfig.n_ball_target, 10) || 100);
                            } else if (sbState.customRuleConfig.handicap_mode === 'unlimited') {
                                p.target = 999999;
                            }
                        }
                    });
                }
                proMatchElapsedSeconds = parseInt(parsed.proMatchElapsedSeconds, 10) || 0;
                if (typeof shotClockLimit !== 'undefined') {
                    if (sbState.customRuleConfig && sbState.customRuleConfig.shot_clock_enabled === false) {
                        shotClockLimit = 0;
                    } else {
                        shotClockLimit = (parsed.shotClockLimit !== undefined) ? parsed.shotClockLimit : 25;
                    }
                }
                if (!sbState.inningHistoryStack) sbState.inningHistoryStack = [];
                if (!sbState.bankingQueue) sbState.bankingQueue = [];
                if (sbState.bankingCompleted === undefined) {
                    sbState.bankingCompleted = (sbState.inning > 1 || sbState.players.some(p => p.score !== 0 || (p.history && p.history.length > 0)));
                }
                if (sbState.isMatchStarted === undefined) {
                    sbState.isMatchStarted = Boolean(sbState.bankingCompleted);
                }
                if (!sbState.matchType) sbState.matchType = 'official';
                if (sbState.inningLimit === undefined || sbState.inningLimit === null) {
                    sbState.inningLimit = getDefaultInningLimitByHandicaps(sbState.players, sbState.gameRule);
                }
                enforceMultiPlayerBallOrder();
                document.getElementById('scoreModal').style.display = 'flex';
                if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                enterFullscreen();
                if (typeof stopIdleTimer === 'function') stopIdleTimer();
                if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();

                const activeTimeLimitSec = getActiveMatchTimeLimitSec();
                if (sbState.isMatchStarted) {
                    if (activeTimeLimitSec > 0 && proMatchElapsedSeconds >= activeTimeLimitSec) {
                        handleMatchTimeLimitReached();
                    } else {
                        startProMatchClock();
                        if (typeof resetShotClock === 'function') resetShotClock();
                    }
                } else {
                    stopProMatchClock();
                    if (typeof stopShotClock === 'function') stopShotClock();
                }
            } else {
                localStorage.removeItem('active_match_session');
            }
        };

        if (isTourneySession && parsed.activeClubContext && parsed.activeTableNoContext) {
            const qs = new URLSearchParams({
                club_name: parsed.activeClubContext,
                table_no: String(parsed.activeTableNoContext),
                _ts: String(Date.now())
            });
            fetch(`/api/tournament/assigned_match?${qs.toString()}`, { cache: 'no-store' })
                .then(r => r.json())
                .then(res => {
                    if (res && res.assigned === true) {
                        restoreSession();
                    } else {
                        localStorage.removeItem('active_match_session');
                    }
                })
                .catch(() => restoreSession());
        } else {
            restoreSession();
        }
    } catch (e) {
        localStorage.removeItem('active_match_session');
    }
}

function recordAction(desc) {
    if (window.isSimulationMode) return;
    let time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    let p1Scr = sbState.players[0] ? sbState.players[0].score : 0;
    let p2Scr = sbState.players[1] ? sbState.players[1].score : 0;
    sbState.actionHistory.unshift({
        time: time,
        inning: sbState.inning,
        desc: desc,
        p1Score: p1Scr,
        p2Score: p2Scr
    });
    saveSession();
}

// =========================================================================
// 2. 경기 시작 및 점수판 열기/닫기 (사용자 정의 경기방식 · 당구대 배정 대회 매치 포함)
// =========================================================================

function saveLastPlayedPlayersForClub(clubName, tableNo, playersList) {
    if (window.isSimulationMode || !clubName || !Array.isArray(playersList) || playersList.length === 0) return;
    const validPlayers = playersList
        .map(p => ({
            player_id: resolveScoreboardPlayerId(p.name, clubName, Boolean(p.isGuest), p.player_id),
            name: String(p.name || '').trim(),
            handicap: Math.max(1, parseInt(p.handicap, 10) || 100),
            isGuest: Boolean(p.isGuest)
        }))
        .filter(p => p.name && !/^선수\d+$/.test(p.name));

    if (validPlayers.length === 0) return;

    try {
        if (tableNo) {
            localStorage.setItem(`billiards_last_players_${clubName}_${tableNo}`, JSON.stringify(validPlayers));
        }
        localStorage.setItem(`billiards_last_players_${clubName}`, JSON.stringify(validPlayers));
    } catch (e) {}
}

function loadLastPlayedPlayersFromStorage(clubName, tableNo) {
    if (!clubName) return [];
    const keys = [];
    if (tableNo) keys.push(`billiards_last_players_${clubName}_${tableNo}`);
    keys.push(`billiards_last_players_${clubName}`);

    for (const k of keys) {
        try {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed
                    .filter(item => item && item.name && !/^선수\d+$/.test(String(item.name).trim()))
                    .map(item => ({
                        player_id: (item.player_id !== null && item.player_id !== undefined && item.player_id !== '')
                            ? (parseInt(item.player_id, 10) || null)
                            : null,
                        name: String(item.name).trim(),
                        handicap: Math.max(1, parseInt(item.handicap, 10) || 100),
                        isGuest: Boolean(item.isGuest || String(item.name).includes('(게스트)'))
                    }));
            }
        } catch (e) {}
    }
    return [];
}

function extractPlayersFromHistoryRow(matchRow) {
    if (!matchRow) return [];
    const p1Raw = String(matchRow.p1_name || '').trim();
    const p2Raw = String(matchRow.p2_name || '').trim();
    const p1Hc = Math.max(1, parseInt(matchRow.p1_handicap, 10) || 100);
    const p2Hc = Math.max(1, parseInt(matchRow.p2_handicap, 10) || 100);

    // 2:2 팀전('A팀(홍길동, 김철수)' vs 'B팀(이영희, 박민수)') 파싱
    const teamAMatch = p1Raw.match(/^A팀\((.+?),\s*(.+?)\)$/);
    const teamBMatch = p2Raw.match(/^B팀\((.+?),\s*(.+?)\)$/);
    if (teamAMatch && teamBMatch) {
        return [
            { player_id: null, name: teamAMatch[1].trim(), handicap: 100, isGuest: teamAMatch[1].includes('(게스트)') },
            { player_id: null, name: teamBMatch[1].trim(), handicap: 100, isGuest: teamBMatch[1].includes('(게스트)') },
            { player_id: null, name: teamAMatch[2].trim(), handicap: 100, isGuest: teamAMatch[2].includes('(게스트)') },
            { player_id: null, name: teamBMatch[2].trim(), handicap: 100, isGuest: teamBMatch[2].includes('(게스트)') }
        ].filter(item => item.name && !/^선수\d+$/.test(item.name));
    }

    const result = [];
    if (p1Raw && p1Raw !== 'BYE' && !/^선수\d+$/.test(p1Raw)) {
        result.push({
            player_id: matchRow.p1_id != null ? Number(matchRow.p1_id) : null,
            name: p1Raw,
            handicap: p1Hc,
            isGuest: p1Raw.includes('(게스트)')
        });
    }
    if (p2Raw && p2Raw !== 'BYE' && !/^선수\d+$/.test(p2Raw) && !p2Raw.includes('외 ') && !p2Raw.includes('인 개인전')) {
        result.push({
            player_id: matchRow.p2_id != null ? Number(matchRow.p2_id) : null,
            name: p2Raw,
            handicap: p2Hc,
            isGuest: p2Raw.includes('(게스트)')
        });
    }
    return result;
}

// 당구대 태블릿 대기 화면의 '🏆 배정된 대회 경기 불러오기' 버튼 클릭 시 즉시 대회 점수판 개설
function startAssignedTournamentMatch(clubName, tableNo, matchInfo) {
    if (!matchInfo || matchInfo.rIdx === undefined || matchInfo.mIdx === undefined) {
        return alert('배정된 대회 매치 정보가 올바르지 않습니다.');
    }

    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const ruleSel = document.getElementById(`userGameRuleSelect_${clubId}_${tableNo}`);
    const timerSel = document.getElementById(`userTimerSelect_${clubId}_${tableNo}`);

    const rule = (ruleSel && ruleSel.value) ? ruleSel.value : (assignedGameRule || '2p_4ball_1cushion');
    const customRuleCfg = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(rule) : null;

    if (typeof shotClockLimit !== 'undefined') {
        if (customRuleCfg && customRuleCfg.shot_clock_enabled === false) {
            shotClockLimit = 0;
        } else if (timerSel) {
            shotClockLimit = parseInt(timerSel.value, 10) || 0;
        } else if (customRuleCfg) {
            shotClockLimit = customRuleCfg.shot_clock_enabled ? (parseInt(customRuleCfg.shot_clock_sec, 10) || 25) : 0;
        } else {
            shotClockLimit = 25;
        }
        if (typeof currentShotClock !== 'undefined') {
            currentShotClock = shotClockLimit;
        }
    }

    const selectedPlayers = [matchInfo.p1, matchInfo.p2];

    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    enterFullscreen();

    const applyTournamentMetadata = () => {
        currentRIdx = Number(matchInfo.rIdx);
        currentMIdx = Number(matchInfo.mIdx);
        sbState.isTournamentTableMatch = true;
        sbState.tournamentRoundLabel = matchInfo.round_label || '대회 경기';
        sbState.tournamentClubName = clubName;
        sbState.tournamentBracketP1 = String(matchInfo.p1 || '');
        sbState.tournamentBracketP2 = String(matchInfo.p2 || '');
        if (Array.isArray(sbState.players)) {
            sbState.players.forEach((pl, idx) => {
                pl.bracketSlot = idx;
            });
        }
        saveSession();
    };

    Promise.all([
        fetch(`/api/players?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/clubs/live/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/table_users?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json())
    ]).then(async ([allPlayers, liveTables, allTableUsers]) => {
        if (Array.isArray(allPlayers)) {
            cachedPlayers = allPlayers;
        }
        const clubTables = (allTableUsers || []).filter(u => u.club_name === clubName);
        const activeLive = (liveTables || []).filter(t => t.status === 'playing');
        const existingLive = activeLive.find(t => Number(t.table_no) === Number(tableNo));

        if (existingLive) {
            const prevDesc = `${existingLive.p1_name || '선수1'} vs ${existingLive.p2_name || '선수2'} (${existingLive.inning || 1}이닝)`;
            if (!confirm(`⚠️ [${clubName}] ${tableNo}번 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다.\n\n이전 기록을 종료하고 배정된 대회 경기를 바로 시작하시겠습니까?`)) {
                exitFullscreen();
                if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
                return;
            }
            await fetch('/api/clubs/live/close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ club_name: clubName, table_no: Number(tableNo) })
            }).catch(() => {});
        }

        const otherActiveTables = activeLive.filter(t => Number(t.table_no) !== Number(tableNo));
        for (let pStr of selectedPlayers) {
            let pInfo = parseNameHandicap(pStr);
            const busyOnOtherTable = otherActiveTables.some(t =>
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name].some(n => (n || '').trim() === pInfo.name)
            );
            if (busyOnOtherTable) {
                exitFullscreen();
                alert(`⚠️ '${pInfo.name}' 선수는 이미 다른 당구대에서 경기 중입니다!`);
                refreshCurrentPlayerList();
                return;
            }
        }

        const matchedTableUser = clubTables.find(u => Number(u.table_no) === Number(tableNo));
        const tableCushionCfg = customRuleCfg
            ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
            : ((matchedTableUser && matchedTableUser.game_rule === rule)
                ? { c3: matchedTableUser.c3_count ?? 1, free: matchedTableUser.free_count ?? 0 }
                : null);

        proceedGameStart(clubName, tableNo, rule, selectedPlayers, 'tournament', tableCushionCfg, customRuleCfg);
        applyTournamentMetadata();
    }).catch(() => {
        proceedGameStart(clubName, tableNo, rule, selectedPlayers, 'tournament', null, customRuleCfg);
        applyTournamentMetadata();
    });
}

function startClubManualGame(clubName, tableNo, ruleOverride, reqCount, timerOverride, matchTypeOverride) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const ruleSel = document.getElementById(`userGameRuleSelect_${clubId}_${tableNo}`) || document.getElementById(`adminGameRuleSelect_${clubId}_${tableNo}`);
    const rule = (ruleSel && ruleSel.value) ? ruleSel.value : (ruleOverride || assignedGameRule || '2p_4ball_1cushion');
    const customRuleCfg = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(rule) : null;

    const fallbackCount = customRuleCfg
        ? (parseInt(customRuleCfg.player_count, 10) || 2)
        : (rule === 'team_2v2_special' || rule === '4p_3ball_1cushion' ? 4 : (rule === '3p_4ball_1cushion' ? 3 : 2));
    const count = (typeof getRequiredPlayerCount === 'function') ? getRequiredPlayerCount(rule) : (reqCount || fallbackCount);

    if (typeof shotClockLimit !== 'undefined') {
        if (customRuleCfg && customRuleCfg.shot_clock_enabled === false) {
            shotClockLimit = 0;
        } else if (timerOverride !== undefined && timerOverride !== null) {
            shotClockLimit = parseInt(timerOverride, 10) || 0;
        } else {
            const timerSel = document.getElementById(`userTimerSelect_${clubId}_${tableNo}`) || document.getElementById(`timerSelect_${clubId}_${tableNo}`);
            if (timerSel) {
                shotClockLimit = parseInt(timerSel.value, 10) || 0;
            } else if (customRuleCfg) {
                shotClockLimit = customRuleCfg.shot_clock_enabled ? (parseInt(customRuleCfg.shot_clock_sec, 10) || 40) : 0;
            }
        }
        if (typeof currentShotClock !== 'undefined') {
            currentShotClock = shotClockLimit;
        }
    }

    let matchType = matchTypeOverride;
    if (!matchType) {
        const typeSel = document.getElementById(`matchType_${clubId}_${tableNo}`) || document.getElementById(`userMatchTypeSelect_${clubId}_${tableNo}`);
        matchType = typeSel ? typeSel.value : 'official';
    }
    if (!['official', 'friendly', 'tournament'].includes(matchType)) {
        matchType = 'official';
    }

    // 선택된 슬롯과 미선택 슬롯을 분리 수집 (미선택 시 기본 공식랭킹전 유지 + 이전 마지막 대결 선수 또는 선수1·선수2 자동 구성)
    const slotEntries = [];
    let hasExplicitGuest = false;
    let hasUnselectedSlot = false;

    for (let i = 1; i <= count; i++) {
        const guestChk = document.getElementById(`chk_guest${i}_${clubId}_${tableNo}`);
        if (guestChk && guestChk.checked) {
            const gName = (document.getElementById(`guest_name${i}_${clubId}_${tableNo}`)?.value || '').trim();
            const gHc = parseInt(document.getElementById(`guest_hc${i}_${clubId}_${tableNo}`)?.value, 10) || 100;
            if (!gName) return alert(`선수 ${i} (게스트)의 이름을 입력해주세요.`);
            const formattedGuestName = gName.endsWith('(게스트)') ? gName : `${gName}(게스트)`;
            slotEntries.push({
                explicit: true,
                value: { player_id: null, name: formattedGuestName, handicap: gHc, isGuest: true }
            });
            hasExplicitGuest = true;
        } else {
            let sel = document.getElementById(`c_p${i}_${clubId}_${tableNo}`);
            if (sel && sel.value) {
                slotEntries.push({ explicit: true, value: sel.value });
            } else {
                slotEntries.push({ explicit: false, value: null });
                hasUnselectedSlot = true;
            }
        }
    }

    const explicitNames = slotEntries
        .filter(s => s.explicit && s.value !== null)
        .map(s => (typeof s.value === 'object' ? s.value.name : parseNameHandicap(s.value).name));
    if (new Set(explicitNames).size !== explicitNames.length) {
        return alert('서로 다른 선수들을 선택해주세요.');
    }

    // 모바일/태블릿/덱스 브라우저 정책 대응: 비동기 fetch 이전에 터치 제스처 동기 타이밍에 즉시 전체화면+가로고정+절전해제 진입
    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    enterFullscreen();

    const historyFetchPromise = hasUnselectedSlot
        ? fetch(`/api/clubs/history/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' })
            .then(r => r.json())
            .catch(() => (cachedClubMatchesMap[clubName] || []))
        : Promise.resolve([]);

    Promise.all([
        fetch(`/api/players?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/clubs/live/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        fetch(`/api/table_users?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()),
        historyFetchPromise
    ]).then(async ([allPlayers, liveTables, allTableUsers, clubHistoryRows]) => {
        if (Array.isArray(allPlayers)) {
            cachedPlayers = allPlayers;
        }
        const clubTables = allTableUsers.filter(u => u.club_name === clubName);
        const activeLive = liveTables.filter(t => t.status === 'playing');
        const existingLive = activeLive.find(t => Number(t.table_no) === Number(tableNo));

        if (existingLive) {
            const prevDesc = `${existingLive.p1_name || '선수1'} vs ${existingLive.p2_name || '선수2'} (${existingLive.inning || 1}이닝)`;
            if (!confirm(`⚠️ [${clubName}] ${tableNo}번 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다.\n\n이전 기록을 종료하고 새 경기를 바로 시작하시겠습니까?`)) {
                exitFullscreen();
                if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
                return;
            }
            await fetch('/api/clubs/live/close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ club_name: clubName, table_no: Number(tableNo) })
            }).catch(() => {});
        }

        const otherActiveTables = activeLive.filter(t => Number(t.table_no) !== Number(tableNo));
        if (clubTables.length > 0 && otherActiveTables.length >= clubTables.length) {
            exitFullscreen();
            alert(`⚠️ [${clubName}]의 모든 등록된 당구대(${clubTables.length}대)가 이미 게임 진행 중입니다!`);
            if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
            return;
        }

        // 명시적으로 선택한 선수의 타 테이블 중복 출전 검증
        for (let slot of slotEntries) {
            if (!slot.explicit || !slot.value) continue;
            let pInfo = parseNameHandicap(slot.value);
            if (pInfo.isGuest) continue;
            const busyOnOtherTable = otherActiveTables.some(t =>
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name].some(n => (n || '').trim() === pInfo.name)
            );
            if (busyOnOtherTable) {
                exitFullscreen();
                alert(`⚠️ '${pInfo.name}' 선수는 이미 다른 당구대에서 경기 중입니다!`);
                refreshCurrentPlayerList();
                return;
            }
        }

        // 미선택 슬롯이 있는 경우: 이전 마지막 대결 선수 -> 없으면 최초 경기로 간주하여 선수1, 선수2... 자동 채움 (공식랭킹전 기본 유지)
        if (hasUnselectedSlot) {
            let lastCandidates = loadLastPlayedPlayersFromStorage(clubName, tableNo);

            if (lastCandidates.length === 0 && Array.isArray(clubHistoryRows) && clubHistoryRows.length > 0) {
                const latestMatch = clubHistoryRows[0];
                const p2Str = String(latestMatch.p2_name || '');
                if ((p2Str.includes('외 ') || p2Str.includes('인 개인전')) && latestMatch.id) {
                    try {
                        const detailRes = await fetch(`/api/clubs/history/match/${latestMatch.id}?t=${Date.now()}`, { cache: 'no-store' });
                        const detailJson = await detailRes.json();
                        if (Array.isArray(detailJson.participants) && detailJson.participants.length > 0) {
                            lastCandidates = detailJson.participants
                                .map(pt => ({
                                    player_id: pt.player_id != null ? Number(pt.player_id) : null,
                                    name: String(pt.name || '').trim(),
                                    handicap: Math.max(1, parseInt(pt.handicap, 10) || 100),
                                    isGuest: String(pt.name || '').includes('(게스트)')
                                }))
                                .filter(pt => pt.name && !/^선수\d+$/.test(pt.name));
                        }
                    } catch (e) {}
                }
                if (lastCandidates.length === 0) {
                    lastCandidates = extractPlayersFromHistoryRow(latestMatch);
                }
            }

            const usedNames = new Set(explicitNames);
            const busyNamesSet = new Set();
            otherActiveTables.forEach(t => {
                [t.p1_name, t.p2_name, t.p3_name, t.p4_name].forEach(n => {
                    if (n && String(n).trim()) busyNamesSet.add(String(n).trim());
                });
            });

            const playersListAll = Array.isArray(allPlayers) ? allPlayers : [];
            const resolvedQueue = [];
            for (const cand of lastCandidates) {
                if (!cand || !cand.name || /^선수\d+$/.test(cand.name) || usedNames.has(cand.name)) continue;
                const candIsGuest = Boolean(cand.isGuest || String(cand.name).includes('(게스트)'));
                if (candIsGuest && matchType === 'official') continue;

                const registeredPlayer = (cand.player_id != null ? playersListAll.find(p => p && Number(p.id) === Number(cand.player_id)) : null)
                    || playersListAll.find(
                        p => p && p.club === clubName && (p.name === cand.name || (Array.isArray(p.former_names) && p.former_names.includes(cand.name)))
                    )
                    || playersListAll.find(
                        p => p && (p.name === cand.name || (Array.isArray(p.former_names) && p.former_names.includes(cand.name)))
                    );

                if (registeredPlayer && !candIsGuest) {
                    if (busyNamesSet.has(registeredPlayer.name) || usedNames.has(registeredPlayer.name)) continue;
                    resolvedQueue.push({
                        player_id: Number(registeredPlayer.id),
                        name: registeredPlayer.name,
                        handicap: registeredPlayer.handicap || cand.handicap || 100,
                        isGuest: false
                    });
                    usedNames.add(registeredPlayer.name);
                } else if (matchType === 'friendly') {
                    resolvedQueue.push({
                        player_id: null,
                        name: cand.name,
                        handicap: cand.handicap || 100,
                        isGuest: true
                    });
                    usedNames.add(cand.name);
                }
            }

            for (let idx = 0; idx < slotEntries.length; idx++) {
                if (slotEntries[idx].explicit && slotEntries[idx].value !== null) continue;

                if (resolvedQueue.length > 0) {
                    slotEntries[idx].value = resolvedQueue.shift();
                } else {
                    // 최초 경기(이전 대결 기록 없음): 선수1, 선수2, ... 기본 이름으로 공식랭킹전 시작
                    let defaultNum = idx + 1;
                    let defaultName = `선수${defaultNum}`;
                    while (usedNames.has(defaultName)) {
                        defaultNum++;
                        defaultName = `선수${defaultNum}`;
                    }
                    usedNames.add(defaultName);
                    slotEntries[idx].value = { player_id: null, name: defaultName, handicap: 100, isGuest: false };
                }
            }
        }

        const selectedPlayers = slotEntries.map(s => s.value);
        if (hasExplicitGuest && matchType === 'official') matchType = 'friendly';

        const matchedTableUser = clubTables.find(u => Number(u.table_no) === Number(tableNo));
        const tableCushionCfg = customRuleCfg
            ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
            : ((matchedTableUser && matchedTableUser.game_rule === rule)
                ? { c3: matchedTableUser.c3_count ?? 1, free: matchedTableUser.free_count ?? 0 }
                : null);
        proceedGameStart(clubName, tableNo, rule, selectedPlayers, matchType, tableCushionCfg, customRuleCfg);
    }).catch(() => {
        // 오프라인/통신 지연 시에도 로컬 저장소 또는 선수1·선수2 기본값으로 공식랭킹전 즉시 시작 보장
        let lastCandidates = loadLastPlayedPlayersFromStorage(clubName, tableNo);
        const usedNames = new Set(explicitNames);
        const resolvedQueue = lastCandidates
            .filter(c => {
                if (!c || !c.name || /^선수\d+$/.test(c.name) || usedNames.has(c.name)) return false;
                const candIsGuest = Boolean(c.isGuest || String(c.name).includes('(게스트)'));
                if (candIsGuest && matchType === 'official') return false;
                return true;
            })
            .map(c => {
                usedNames.add(c.name);
                const candIsGuest = Boolean(c.isGuest || String(c.name).includes('(게스트)'));
                return {
                    player_id: candIsGuest ? null : (c.player_id || null),
                    name: c.name,
                    handicap: c.handicap || 100,
                    isGuest: candIsGuest
                };
            });

        for (let idx = 0; idx < slotEntries.length; idx++) {
            if (slotEntries[idx].explicit && slotEntries[idx].value !== null) continue;
            if (resolvedQueue.length > 0) {
                slotEntries[idx].value = resolvedQueue.shift();
            } else {
                let defaultNum = idx + 1;
                let defaultName = `선수${defaultNum}`;
                while (usedNames.has(defaultName)) {
                    defaultNum++;
                    defaultName = `선수${defaultNum}`;
                }
                usedNames.add(defaultName);
                slotEntries[idx].value = { player_id: null, name: defaultName, handicap: 100, isGuest: false };
            }
        }

        const selectedPlayers = slotEntries.map(s => s.value);
        if (hasExplicitGuest && matchType === 'official') matchType = 'friendly';
        proceedGameStart(clubName, tableNo, rule, selectedPlayers, matchType, null, customRuleCfg);
    });
}

function proceedGameStart(clubName, tableNo, rule, selectedPlayers, matchType = 'official', tableCushionCfg = null, customRuleCfgOverride = null) {
    clearFinishSaveTimer();
    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    activeClubContext = clubName;
    activeTableNoContext = tableNo;
    currentRIdx = null;
    currentMIdx = null;

    const customRuleCfg = customRuleCfgOverride || (typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(rule) : null);

    if (customRuleCfg && typeof shotClockLimit !== 'undefined') {
        if (customRuleCfg.shot_clock_enabled === false) {
            shotClockLimit = 0;
        } else if (!shotClockLimit || shotClockLimit <= 0) {
            shotClockLimit = parseInt(customRuleCfg.shot_clock_sec, 10) || 40;
        }
        if (typeof currentShotClock !== 'undefined') {
            currentShotClock = shotClockLimit;
        }
    }

    let defaultRuleCushion = customRuleCfg
        ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
        : (rule === 'team_2v2_special' ? { c3: 2, free: 1 } : { c3: 1, free: 0 });
    let fallbackCushion = (assignedCushionConfig && assignedGameRule === rule) ? assignedCushionConfig : defaultRuleCushion;
    let cushionCfg = tableCushionCfg || fallbackCushion;

    const is100BallRule = (rule === '2p_4ball_100');
    const initialTimeExtCount = customRuleCfg ? (parseInt(customRuleCfg.time_ext_count, 10) || 0) : 0;

    let playersList = selectedPlayers.map((pStr, idx) => {
        let pInfo = parseNameHandicap(pStr);
        // 1이닝 기준: 1번(초구)=흰색(white), 2번=노랑(yellow), 3번=흰색(white), 4번=노랑(yellow) (3인 진행 시 매 이닝 교대, 1위 확정 후 2인 고정)
        let ballColor = (idx % 2 === 0) ? 'white' : 'yellow';
        let teamTag = rule === 'team_2v2_special' ? (idx % 2 === 0 ? 'A팀' : 'B팀') : '';

        let targetPts = Math.max(1, Math.floor(pInfo.handicap / 10));
        if (is100BallRule) {
            targetPts = 100;
        } else if (customRuleCfg) {
            if (customRuleCfg.handicap_mode === 'n_ball') {
                targetPts = Math.max(1, parseInt(customRuleCfg.n_ball_target, 10) || 100);
            } else if (customRuleCfg.handicap_mode === 'unlimited') {
                targetPts = 999999;
            }
        }

        const resolvedPid = resolveScoreboardPlayerId(pInfo.name, clubName, !!pInfo.isGuest, pInfo.player_id);
        const playerObj = {
            player_id: resolvedPid,
            originalIndex: idx, name: pInfo.name, handicap: pInfo.handicap,
            target: targetPts, score: 0, ball: ballColor,
            inningsCount: idx === 0 ? 1 : 0, currentInningRun: 0, highRun: 0, history: [],
            finishing: false, cushionsMade: 0, cushionStartInning: 0, team: teamTag, isGuest: !!pInfo.isGuest,
            rank: 0,
            elapsedSeconds: 0,
            timeExtensionsRemaining: initialTimeExtCount
        };
        if (matchType === 'tournament') {
            playerObj.bracketSlot = idx;
        }
        return playerObj;
    });

    // 다음 경기에서 선수 미선택 시작 시 자동 불러올 수 있도록 최근 대결 선수 보관
    saveLastPlayedPlayersForClub(clubName, tableNo, playersList);

    let defaultInningLimit = getDefaultInningLimitByHandicaps(playersList, rule);

    sbState = {
        turn: 1, openingTurn: 1, inning: 1, inningLimit: defaultInningLimit,
        gameRule: rule, customRuleConfig: customRuleCfg || null, cushionConfig: cushionCfg,
        players: playersList, actionHistory: [], inningHistoryStack: [], bankingQueue: [],
        bankingCompleted: false, isMatchStarted: false, matchType: matchType || 'official', matchFinished: false, limitReached: false
    };

    enforceMultiPlayerBallOrder();

    proMatchElapsedSeconds = 0;
    stopProMatchClock();
    if (typeof stopShotClock === 'function') stopShotClock();

    const ruleLabel = typeof getGameRuleDisplayName === 'function' ? getGameRuleDisplayName(rule) : rule;
    const typeLabel = matchType === 'friendly'
        ? ' [🤝 친선·게스트전]'
        : (matchType === 'tournament' ? ' [🥇 대진표 대회전]' : ' [🏆 공식 랭킹전]');
    const namesText = selectedPlayers.map(p => typeof p === 'object' ? `${p.name}(${p.handicap})` : p).join(', ');
    recordAction(`${clubName} 테이블 #${tableNo} [${ruleLabel}] 점수판 개설${typeLabel} (${namesText}) [시작 대기 중]`);

    document.getElementById('scoreModal').style.display = 'flex';
    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    enterFullscreen();
    speak(`테이블 ${tableNo}번 점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.`);

    if (typeof stopIdleTimer === 'function') stopIdleTimer();
    if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();
    setTimeout(() => {
        refreshCurrentPlayerList();
        if (typeof refreshClubTableStatus === 'function') refreshClubTableStatus(clubName);
    }, 300);
}

function openScoreboard(rIdx, mIdx) {
    clearFinishSaveTimer();
    if (typeof resetScoreboardWindowedMode === 'function') resetScoreboardWindowedMode();
    currentRIdx = rIdx;
    currentMIdx = mIdx;
    activeClubContext = null;
    activeTableNoContext = null;

    // 버튼 터치 제스처 동기 타이밍에 즉시 전체화면+가로고정+절전해제 진입
    enterFullscreen();

    fetch(`/api/data?t=${Date.now()}`, { cache: 'no-store' }).then(res => res.json()).then(data => {
        let m = data.matches[rIdx][mIdx];
        let p1Info = parseNameHandicap(m.p1);
        let p2Info = parseNameHandicap(m.p2);

        const totalRounds = Array.isArray(data.matches) ? data.matches.length : 1;
        const roundMatchCount = Array.isArray(data.matches[rIdx]) ? data.matches[rIdx].length : 1;
        const remRounds = totalRounds - rIdx;
        const slots = roundMatchCount * 2;
        let resolvedRoundLabel = `${slots}강전`;
        if ((remRounds === 1 && roundMatchCount === 1) || slots === 2) {
            resolvedRoundLabel = '결승전 (Final)';
        } else if ((remRounds === 2 && roundMatchCount === 2) || slots === 4) {
            resolvedRoundLabel = '준결승 (4강)';
        }

        const resolvedTournamentClub = (data.club_name && String(data.club_name).trim() && String(data.club_name).trim() !== 'ALL')
            ? String(data.club_name).trim()
            : '전체 통합 대회';

        const activeRule = assignedGameRule || '2p_4ball_1cushion';
        const customRuleCfg = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(activeRule) : null;
        const is100BallRule = (activeRule === '2p_4ball_100');
        const initialTimeExtCount = customRuleCfg ? (parseInt(customRuleCfg.time_ext_count, 10) || 0) : 0;

        if (customRuleCfg && typeof shotClockLimit !== 'undefined') {
            shotClockLimit = customRuleCfg.shot_clock_enabled ? (parseInt(customRuleCfg.shot_clock_sec, 10) || 40) : 0;
            if (typeof currentShotClock !== 'undefined') {
                currentShotClock = shotClockLimit;
            }
        }

        const resolveTarget = (hc) => {
            if (is100BallRule) return 100;
            if (customRuleCfg) {
                if (customRuleCfg.handicap_mode === 'n_ball') return Math.max(1, parseInt(customRuleCfg.n_ball_target, 10) || 100);
                if (customRuleCfg.handicap_mode === 'unlimited') return 999999;
            }
            return Math.max(1, Math.floor(hc / 10));
        };

        const p1Pid = resolveScoreboardPlayerId(p1Info.name, resolvedTournamentClub, false, p1Info.player_id);
        const p2Pid = resolveScoreboardPlayerId(p2Info.name, resolvedTournamentClub, false, p2Info.player_id);

        let playersList = [
            { player_id: p1Pid, bracketSlot: 0, originalIndex: 0, name: p1Info.name, handicap: p1Info.handicap, target: resolveTarget(p1Info.handicap), score: m.score1 || 0, ball: 'white', inningsCount: 1, currentInningRun: 0, highRun: 0, history: [], finishing: false, cushionsMade: 0, cushionStartInning: 0, isGuest: false, rank: 0, elapsedSeconds: 0, timeExtensionsRemaining: initialTimeExtCount },
            { player_id: p2Pid, bracketSlot: 1, originalIndex: 1, name: p2Info.name, handicap: p2Info.handicap, target: resolveTarget(p2Info.handicap), score: m.score2 || 0, ball: 'yellow', inningsCount: 0, currentInningRun: 0, highRun: 0, history: [], finishing: false, cushionsMade: 0, cushionStartInning: 0, isGuest: false, rank: 0, elapsedSeconds: 0, timeExtensionsRemaining: initialTimeExtCount }
        ];
        let defaultInningLimit = getDefaultInningLimitByHandicaps(playersList, activeRule);

        const defaultCushion = customRuleCfg
            ? { c3: parseInt(customRuleCfg.c3_count, 10) || 0, free: parseInt(customRuleCfg.bank_count, 10) || 0 }
            : (assignedCushionConfig || { c3: 1, free: 0 });

        sbState = {
            turn: 1, openingTurn: 1, inning: m.innings || 1, inningLimit: defaultInningLimit,
            gameRule: activeRule,
            customRuleConfig: customRuleCfg || null,
            cushionConfig: defaultCushion,
            players: playersList, actionHistory: [], inningHistoryStack: [], bankingQueue: [],
            bankingCompleted: false, isMatchStarted: false, matchType: 'tournament',
            tournamentRoundLabel: resolvedRoundLabel,
            tournamentClubName: resolvedTournamentClub,
            tournamentBracketP1: String(m.p1 || ''),
            tournamentBracketP2: String(m.p2 || ''),
            matchFinished: false, limitReached: false
        };

        proMatchElapsedSeconds = 0;
        stopProMatchClock();
        if (typeof stopShotClock === 'function') stopShotClock();

        recordAction(`대회 점수판 개설 (${resolvedRoundLabel}) [시작 대기 중]`);
        document.getElementById('scoreModal').style.display = 'flex';
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        enterFullscreen();
        speak(`점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.`);
        if (typeof stopIdleTimer === 'function') stopIdleTimer();
        if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();
    });
}

function closeScoreboard() {
    clearFinishSaveTimer();
    stopProMatchClock();
    if (typeof closeSbDrawers === 'function') closeSbDrawers();
    if (typeof stopShotClock === 'function') stopShotClock();
    if (typeof stopMatchInactivityTimer === 'function') stopMatchInactivityTimer();

    if (typeof isGamePaused !== 'undefined' && isGamePaused) {
        isGamePaused = false;
        if (typeof pauseCountdownInterval !== 'undefined' && pauseCountdownInterval) {
            clearInterval(pauseCountdownInterval);
            pauseCountdownInterval = null;
        }
        const pauseOverlay = document.getElementById('pauseModalOverlay');
        if (pauseOverlay) pauseOverlay.style.display = 'none';
    }

    localStorage.removeItem('active_match_session');

    let prevClub = activeClubContext;
    let prevTable = activeTableNoContext;
    if (activeClubContext && activeTableNoContext) {
        fetch('/api/clubs/live/close', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ club_name: activeClubContext, table_no: activeTableNoContext })
        }).then(() => {
            refreshCurrentPlayerList();
            if (prevClub && typeof refreshClubTableStatus === 'function') refreshClubTableStatus(prevClub);
            if (prevClub && prevTable && typeof fetchAssignedTournamentMatchForTable === 'function') {
                fetchAssignedTournamentMatchForTable(prevClub, prevTable);
            }
        }).catch(() => {});
    }
    document.getElementById('scoreModal').style.display = 'none';
    exitFullscreen();
    if (typeof resetIdleTimer === 'function') resetIdleTimer();
}

// =========================================================================
// 3. 엔진 직접 구동 방식의 헤드리스 고속 시뮬레이션 (테스트용 공통 모듈)
// =========================================================================

function runHeadlessSimulation(p1Raw, p2Raw, cushionCfg, matchType, foulFloorZero) {
    let backupState = sbState ? JSON.parse(JSON.stringify(sbState)) : null;
    let backupFoulFloor = typeof currentFoulFloorZero !== 'undefined' ? currentFoulFloorZero : false;

    window.isSimulationMode = true;
    currentFoulFloorZero = foulFloorZero;

    let ordered = Math.random() < 0.5 ? [p1Raw, p2Raw] : [p2Raw, p1Raw];
    let playersList = ordered.map((p, idx) => ({
        player_id: p.id != null ? Number(p.id) : null,
        originalIndex: idx, name: p.name, handicap: p.handicap, target: Math.max(1, Math.floor((parseInt(p.handicap, 10) || 100) / 10)),
        score: 0, ball: idx === 0 ? 'white' : 'yellow', inningsCount: idx === 0 ? 1 : 0,
        currentInningRun: 0, highRun: 0, history: [], finishing: false, cushionsMade: 0, cushionStartInning: 0, team: '', isGuest: !!p.isGuest,
        rank: 0, elapsedSeconds: 0, timeExtensionsRemaining: 0
    }));

    sbState = {
        turn: 1, openingTurn: 1, inning: 1, inningLimit: getDefaultInningLimitByHandicaps(playersList),
        gameRule: '2p_4ball_1cushion', customRuleConfig: null, cushionConfig: cushionCfg || {c3: 1, free: 0},
        players: playersList, actionHistory: [], inningHistoryStack: [], bankingQueue: [],
        bankingCompleted: true, isMatchStarted: true, matchType: matchType, matchFinished: false, limitReached: false
    };

    let safetyLoop = 0;
    while (!sbState.matchFinished && sbState.inning <= 60 && safetyLoop < 5000) {
        safetyLoop++;
        let streak = 0;
        while (streak < 12) {
            const r = Math.random();
            let outcome = 0;
            if (r < 0.44) outcome = 1; else if (r < 0.49) outcome = -1; else outcome = 0;

            if (outcome === 0) {
                if (typeof nextTurn === 'function') nextTurn();
                break;
            }

            if (typeof addScore === 'function') addScore(outcome);

            if (sbState.matchFinished) break;
            if (outcome < 0) {
                if (typeof nextTurn === 'function') nextTurn();
                break;
            }
            streak++;
        }
        if (!sbState.matchFinished && streak >= 12 && typeof nextTurn === 'function') nextTurn();
    }

    let totalCushions = (sbState.cushionConfig.c3 || 0) + (sbState.cushionConfig.free || 0);
    let result = (typeof determineMatchResult === 'function') ? determineMatchResult(sbState, sbState.limitReached, totalCushions) : {};

    window.isSimulationMode = false;
    currentFoulFloorZero = backupFoulFloor;
    sbState = backupState;

    const detectedErrors = [];
    if (foulFloorZero && (result.score1 < 0 || result.score2 < 0)) detectedErrors.push(`0점 하한선 위반 (P1:${result.score1}, P2:${result.score2})`);
    if (result.score1 > result.p1Target || result.score2 > result.p2Target) detectedErrors.push(`목표점수 초과 (P1:${result.score1}/${result.p1Target}, P2:${result.score2}/${result.p2Target})`);
    if (result.p1InningsArr.length !== result.innings || result.p2InningsArr.length !== result.innings) detectedErrors.push(`이닝배열 불일치 (${result.innings}이닝 vs P1:${result.p1InningsArr.length}, P2:${result.p2InningsArr.length})`);

    const sum1 = result.p1InningsArr.reduce((a, b) => a + b, 0);
    const sum2 = result.p2InningsArr.reduce((a, b) => a + b, 0);
    if (sum1 !== result.score1 || sum2 !== result.score2) detectedErrors.push(`타점합 스코어 불일치 (P1합:${sum1}/점수:${result.score1}, P2합:${sum2}/점수:${result.score2})`);

    return {
        payload: {
            club_name: '', p1_name: result.p1Name, p2_name: result.p2Name, p1_handicap: result.p1Hc, p2_handicap: result.p2Hc,
            score1: result.score1, score2: result.score2, innings: result.innings, winner: result.matchWinner,
            p1_innings: result.p1InningsArr, p2_innings: result.p2InningsArr, p1_highrun: result.p1Hr, p2_highrun: result.p2Hr,
            p1_cushion_start_inning: result.p1CushionStart, p2_cushion_start_inning: result.p2CushionStart,
            match_type: matchType, first_attacker: result.p1Name
        },
        errors: detectedErrors
    };
}

window.resolveScoreboardPlayerId = resolveScoreboardPlayerId;
window.getActiveCustomRuleConfig = getActiveCustomRuleConfig;
window.isUnlimitedHandicapRule = isUnlimitedHandicapRule;
window.getActiveMatchTimeLimitSec = getActiveMatchTimeLimitSec;
window.formatMatchClockMMSS = formatMatchClockMMSS;
window.formatMatchClockByRule = formatMatchClockByRule;
window.formatMatchClockHtmlByRule = formatMatchClockHtmlByRule;
window.saveLastPlayedPlayersForClub = saveLastPlayedPlayersForClub;
window.loadLastPlayedPlayersFromStorage = loadLastPlayedPlayersFromStorage;
window.startAssignedTournamentMatch = startAssignedTournamentMatch;
window.toggleProClockPauseResume = toggleProClockPauseResume;
window.stopMatchToStartControlPanel = stopMatchToStartControlPanel;