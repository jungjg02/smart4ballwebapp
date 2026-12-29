// static/js/scoreboard/ui/cards.js
// [분할] 원본: static/js/scoreboard_engine_ui.js (L50–L388) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: center control panel + single card HTML

// =========================================================================
// 2. 제어판 및 선수/팀 스코어 카드 HTML 빌더
// =========================================================================

function buildCenterControlPanelHtml(dockPos = 'center') {
    let cfg = sbState.cushionConfig || { c3: 0, free: 0 };
    let c3Val = cfg.c3 || 0;
    let bsVal = cfg.free || 0;
    let ruleTitle = getShortRuleTitle(sbState.gameRule, sbState.players.length);
    let currentLimit = parseInt(sbState.inningLimit) || 0;
    let inningLabel = currentLimit > 0 ? `<strong id="currentInning">${sbState.inning}</strong>/${currentLimit}이닝` : `<strong id="currentInning">${sbState.inning}</strong>이닝`;
    let isVoiceOn = document.getElementById('voiceEnabled')?.checked !== false;

    let ratioMode = (typeof getResolvedScoreboardRatioMode === 'function') ? getResolvedScoreboardRatioMode() : 'full';
    let ratioLabelsMap = (typeof SB_UI_RATIO_LABELS !== 'undefined') ? SB_UI_RATIO_LABELS : {};
    let ratioLabel = ratioLabelsMap[ratioMode] || '🖥️ 전체화면';
    let ratioBtnClass = (ratioMode === 'full') ? 'is-active' : 'is-ratio-active';

    let awakeOn = (typeof window.isKeepAwakeActive === 'function') ? window.isKeepAwakeActive() : true;
    let isStarted = Boolean(sbState.isMatchStarted);
    let hasEverStarted = Boolean(isStarted || sbState.bankingCompleted || proMatchElapsedSeconds > 0);

    const timeLimitSec = (typeof getActiveMatchTimeLimitSec === 'function') ? getActiveMatchTimeLimitSec() : 0;
    let clockColorStyle = (timeLimitSec > 0 && proMatchElapsedSeconds >= (timeLimitSec - 300))
        ? 'color:#ff5252;'
        : '';
    const formattedClockHtml = (typeof formatMatchClockHtmlByRule === 'function')
        ? formatMatchClockHtmlByRule(proMatchElapsedSeconds)
        : ((typeof formatMatchClockByRule === 'function')
            ? formatMatchClockByRule(proMatchElapsedSeconds)
            : formatMatchClockMMSS(proMatchElapsedSeconds));

    let clockBtnLabel = !isStarted ? '▶ 시작' : (proMatchClockRunning ? '⏸ 일시정지' : '▶ 계속');
    let clockBtnExtraClass = !isStarted ? '' : (proMatchClockRunning ? 'is-running' : '');

    const dockClass = dockPos === 'left' ? 'is-left-docked' : (dockPos === 'right' ? 'is-right-docked' : '');
    const isMultiMode = (typeof isMultiIndividualGame === 'function') ? isMultiIndividualGame() : false;
    const activeMultiCount = isMultiMode
        ? (sbState.players || []).filter(pl => !(pl.rank > 0)).length
        : 0;
    const isOddMultiMode = isMultiMode && (activeMultiCount % 2 === 1);

    const lockedBtnStyle = hasEverStarted ? 'opacity:0.42; cursor:not-allowed;' : '';
    const lockedBtnAttr = hasEverStarted ? 'disabled aria-disabled="true" title="경기 시작 후에는 변경할 수 없습니다"' : '';

    const multiBallBtnLabel = isOddMultiMode
        ? '<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 공 (이닝별 교대)'
        : (activeMultiCount === 2 ? '<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 공 (잔여 2인 고정)' : (hasEverStarted ? '🔒 공 고정' : '<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 공 (흰·노·흰 고정)'));

    const seatAndBallHtml = isMultiMode
        ? `<button type="button" class="pro-ctrl-btn pro-ctrl-full" style="${lockedBtnStyle}" ${lockedBtnAttr} onclick="swapProPlayerBalls()">${multiBallBtnLabel}</button>`
        : `
            <button type="button" class="pro-ctrl-btn" style="${lockedBtnStyle}" ${lockedBtnAttr} onclick="swapProPlayerSeats()">${hasEverStarted ? '🔒 자리' : '⇄ 자리'}</button>
            <button type="button" class="pro-ctrl-btn" style="${lockedBtnStyle}" ${lockedBtnAttr} onclick="swapProPlayerBalls()">${hasEverStarted ? '🔒 공' : '<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 공'}</button>
        `;

    // 게임 시작 후 중앙 제어판: [⏸ 일시정지, ✕ 닫기, ⏹ 정지, ↩ 턴 취소]
    const ctrlButtonsGridHtml = isStarted
        ? `
            <button type="button" id="btnProClockToggle" class="pro-ctrl-btn ${clockBtnExtraClass}" onclick="toggleProClockPauseResume()">
                ${clockBtnLabel}
            </button>
            <button type="button" id="btnProCloseScoreboard" class="pro-ctrl-btn" onclick="confirmCloseScoreboard()" style="background:#3b1414; border-color:#ff5252; color:#ff8a80;">
                ✕ 닫기
            </button>
            <button type="button" id="btnProStopToStartPanel" class="pro-ctrl-btn" onclick="stopMatchToStartControlPanel()" style="background:#2b2110; border-color:#ff9800; color:#ffdf33;" title="경기를 정지하고 게임 시작 제어판으로 돌아갑니다">
                ⏹ 정지
            </button>
            <button type="button" class="pro-ctrl-btn" onclick="cancelInning()" style="background:#4a1d6e; border-color:#c084fc; color:#f3e8ff;">
                ↩ 턴 취소
            </button>
            <button type="button" id="btnProVoiceToggle" class="pro-ctrl-btn ${isVoiceOn ? 'is-active' : ''}" onclick="toggleProVoice()">
                ${isVoiceOn ? '🎙 음성' : '🔇 음소거'}
            </button>
        `
        : `
            <button type="button" id="btnSbFullscreen" class="pro-ctrl-btn ${ratioBtnClass}" onclick="handleProAspectRatioClick()" title="터치 시 화면 비율 순환 (전체화면 ➔ 16:9 ➔ 18:9 ➔ 20:9)">
                ${ratioLabel}
            </button>
            <button type="button" id="btnProCloseScoreboard" class="pro-ctrl-btn" onclick="confirmCloseScoreboard()" style="background:#3b1414; border-color:#ff5252; color:#ff8a80;">
                ✕ 닫기
            </button>
            <button type="button" class="pro-ctrl-btn" onclick="openSbDrawer('settings')">⚙ 설정</button>
            <button type="button" id="btnProVoiceToggle" class="pro-ctrl-btn ${isVoiceOn ? 'is-active' : ''}" onclick="toggleProVoice()">
                ${isVoiceOn ? '🎙 음성' : '🔇 음소거'}
            </button>
            ${seatAndBallHtml}
            <button type="button" id="btnProClockToggle" class="pro-ctrl-btn" style="background:#00e676; border-color:#00e676; color:#000000; font-weight:900;" onclick="toggleProMatchClock()">
                ▶ 시작
            </button>
            <button type="button" class="pro-ctrl-btn" onclick="openSbDrawer('menu')">☰ 목록</button>
        `;

    // 게임 시작 전 화면 하단의 [다음 턴 / 턴 취소 / -1 파울] 영역 제거
    const bottomActionBarHtml = '';

    const customCfg = (typeof resolveLatestCustomRuleForUI === 'function') ? resolveLatestCustomRuleForUI() : null;
    const shotClockEnabled = customCfg
        ? (customCfg.shot_clock_enabled !== false)
        : (typeof shotClockLimit !== 'undefined' && shotClockLimit > 0);
    const activeShotSec = (typeof currentShotClock !== 'undefined' && currentShotClock > 0)
        ? currentShotClock
        : ((typeof shotClockLimit !== 'undefined' && shotClockLimit > 0) ? shotClockLimit : 25);
    const showShotBadgeNow = Boolean(isStarted && shotClockEnabled && typeof shotClockLimit !== 'undefined' && shotClockLimit > 0);
    const waitingStatusHtml = !isStarted
        ? (hasEverStarted
            ? '<span style="color:#ff9800; font-weight:900;">· 정지</span>'
            : '<span style="color:#00e676; font-weight:900;">· 대기</span>')
        : '';

    // 샷클락 링 초기 상태 (화면 다시 그릴 때 점 위치가 튀지 않도록 현재 값으로 그림)
    const shotRingLimit = (shotClockEnabled && typeof shotClockLimit !== 'undefined' && shotClockLimit > 0) ? shotClockLimit : 0;
    const shotRingTotal = Math.max(shotRingLimit, (typeof shotClockRingTotal !== 'undefined' ? shotClockRingTotal : 0), activeShotSec, 1);
    const shotRingRemain = Math.max(0, Math.min(shotRingTotal, activeShotSec));
    const shotRingRatio = shotRingLimit > 0 ? (1 - shotRingRemain / shotRingTotal) : 0;
    const shotRingColor = shotRingRemain <= 5 ? '#ff5252' : (shotRingRemain <= 10 ? '#ffdf33' : '#38bdf8');
    const shotRingAngle = (-90 + shotRingRatio * 360) * Math.PI / 180;
    const shotRingDotX = (50 + 46 * Math.cos(shotRingAngle)).toFixed(2);
    const shotRingDotY = (50 + 46 * Math.sin(shotRingAngle)).toFixed(2);
    const shotRingDashOffset = (289.03 * (1 - shotRingRatio)).toFixed(2);

    const isFinalLimitInning = Boolean(currentLimit > 0 && sbState.inning >= currentLimit);
    const startedInningCircleHtml = isStarted
        ? `
            <div class="pro-started-inning-wrap">
                <div class="pro-inning-circle ${isFinalLimitInning ? 'is-final-inning' : ''} ${shotRingLimit > 0 ? 'has-shot-ring' : ''}" title="${currentLimit > 0 ? `현재 ${sbState.inning}이닝 / 제한 ${currentLimit}이닝` : `현재 ${sbState.inning}이닝`}">
                    <svg class="pro-inning-shot-ring" viewBox="0 0 100 100" aria-hidden="true">
                        <circle class="pro-inning-shot-ring-track" cx="50" cy="50" r="46"></circle>
                        <circle id="shotClockRingArc" class="pro-inning-shot-ring-arc" cx="50" cy="50" r="46" style="stroke-dashoffset:${shotRingDashOffset}; stroke:${shotRingColor};"></circle>
                        <circle id="shotClockRingDot" class="pro-inning-shot-ring-dot" cx="${shotRingDotX}" cy="${shotRingDotY}" r="4.5" style="fill:${shotRingColor};"></circle>
                    </svg>
                    <span class="pro-inning-circle-label">이닝</span>
                    <strong id="currentInning" class="pro-inning-circle-num">${sbState.inning}</strong>
                    ${currentLimit > 0 ? `<span class="pro-inning-circle-limit">/ ${currentLimit}</span>` : ''}
                </div>
            </div>
        `
        : '';

    const topInningOrShotHtml = isStarted
        ? `
            <div style="margin-top: 3px; min-height: 0;">
                <span id="shotClockBadge" class="pro-inning-chip" style="display:${showShotBadgeNow ? 'inline-flex' : 'none'}; color:#ffdf33; align-items:center; gap:4px; margin-top:0;">
                    ⏱<strong id="shotClockDisplay">${activeShotSec}초</strong>
                    <button type="button" id="btnShotClockExtend" class="pro-shotclock-ext-btn" style="display:none;" onclick="event.stopPropagation(); extendShotClock();">+연장 ●●</button>
                    <button type="button" id="btnShotClockExtendCorrect" class="pro-shotclock-ext-btn" style="display:none;" title="연장 횟수 정정 (시간은 그대로, 횟수만 되돌리기)" onclick="event.stopPropagation(); correctShotClockExtension();">↩정정</button>
                </span>
            </div>
        `
        : `
            <div class="pro-inning-chip">
                <span>${inningLabel}</span>
                ${waitingStatusHtml}
                <span id="shotClockBadge" style="display:${showShotBadgeNow ? 'inline-flex' : 'none'}; color:#ffdf33; align-items:center; gap:3px;">
                    · ⏱<strong id="shotClockDisplay">${activeShotSec}초</strong>
                    <button type="button" id="btnShotClockExtend" class="pro-shotclock-ext-btn" style="display:none;" onclick="event.stopPropagation(); extendShotClock();">+연장 ●●</button>
                    <button type="button" id="btnShotClockExtendCorrect" class="pro-shotclock-ext-btn" style="display:none;" title="연장 횟수 정정 (시간은 그대로, 횟수만 되돌리기)" onclick="event.stopPropagation(); correctShotClockExtension();">↩정정</button>
                </span>
            </div>
        `;

    return `
        <div class="pro-center-panel ${dockClass}">
            <div class="pro-center-top" style="position: relative; z-index: 1;">
                <div id="proMatchClock" class="pro-match-clock" style="${clockColorStyle}">${formattedClockHtml}</div>
                ${topInningOrShotHtml}
                <div style="margin-top: 5px;">
                    <span id="proKeepAwakeBadge" class="pro-keep-awake-pill ${awakeOn ? 'is-on' : ''}" onclick="if(typeof enableScreenWakeLock==='function') enableScreenWakeLock();">
                        ${awakeOn ? '🔆 화면유지 ON' : '🌙 화면유지 대기'}
                    </span>
                </div>
                <div id="proStartRequiredNotice" style="display: none; margin-top: 6px; padding: 6px 8px; border-radius: 8px; background: rgba(255, 152, 0, 0.25); border: 2px solid #ff9800; color: #ffdf33; font-size: clamp(0.95rem, 1.8vh, 1.25rem); font-weight: 900;">
                    ⚠️ 먼저 [▶ 시작] 버튼을 누르세요!
                </div>
                <div id="proWrongTurnNotice" style="display: none; margin-top: 6px; padding: 6px 8px; border-radius: 8px; background: rgba(239, 68, 68, 0.28); border: 2px solid #ff5252; color: #ffeb3b; font-size: clamp(0.95rem, 1.8vh, 1.25rem); font-weight: 900; line-height: 1.3;"></div>
                <div class="pro-rule-info">
                    <div class="pro-rule-title">${ruleTitle}</div>
                    <div class="pro-cushion-text">3C: ${c3Val}, BS: ${bsVal}</div>
                </div>
            </div>

            <div class="pro-center-controls ${isStarted ? 'is-started-controls' : ''}" style="position: relative; z-index: 1;">
                ${startedInningCircleHtml}
                <div class="pro-ctrl-grid-2 ${isStarted ? 'is-started-grid' : ''}">
                    ${ctrlButtonsGridHtml}
                </div>
            </div>

            ${bottomActionBarHtml}
        </div>
    `;
}

// 득점율 최고 구분 (2026-12-21): 시간제한 종료 시 득점율 높은 쪽이 승리라 초록색으로 구분. 동률 둘 다, 전원 0%면 구분 없음
function isRateLeader(ratePct, allRates) {
    const valid = (allRates || []).filter(v => v !== null && v !== undefined && !isNaN(v));
    if (!valid.length) return false;
    const maxRate = Math.max.apply(null, valid);
    return maxRate > 0 && Math.abs(ratePct - maxRate) < 0.0001;
}
window.isRateLeader = isRateLeader;

function buildProSingleCardHtml(p, pNum, isTurn, totalCushions, isMultiCol = false) {
    const customCfg = (typeof resolveLatestCustomRuleForUI === 'function') ? resolveLatestCustomRuleForUI() : null;

    const isUnlimited = Boolean(customCfg && customCfg.handicap_mode === 'unlimited');
    const showRemaining = customCfg ? (customCfg.show_remaining !== false) : true;
    const showPlayerTime = Boolean(customCfg && customCfg.show_player_time);
    const showScoringRate = customCfg ? (customCfg.show_scoring_rate !== false) : true;

    const activePlayersList = (isMultiCol && sbState && Array.isArray(sbState.players))
        ? sbState.players.filter(pl => !(pl.rank > 0))
        : [];
    const activeMultiCount = activePlayersList.length;
    const isOddMulti = isMultiCol && (activeMultiCount % 2 === 1);
    const effectiveBall = p.ball || (isMultiCol ? ((pNum % 2 === 1) ? 'white' : 'yellow') : 'white');
    const ballClass = effectiveBall === 'yellow' ? 'pro-card-yellow'
        : (effectiveBall === 'red' ? 'pro-card-red' : (effectiveBall === 'blue' ? 'pro-card-blue' : 'pro-card-white'));
    const hcVal = (p.handicap && p.handicap > 0) ? p.handicap : ((p.target || 10) * 10);
    const targetVal = p.target || Math.max(1, Math.floor(hcVal / 10));
    const remScore = isUnlimited ? 0 : Math.max(0, targetVal - p.score);
    const avgStr = (p.score / Math.max(1, p.inningsCount)).toFixed(3);
    const hrVal = p.highRun || 0;
    const curRunVal = Math.max(0, p.currentInningRun || 0);
    const isStarted = Boolean(sbState.isMatchStarted);
    const hasEverStarted = Boolean(isStarted || sbState.bankingCompleted || proMatchElapsedSeconds > 0);
    const canSelectNickname = (typeof isSbNicknameSelectionAllowed === 'function') ? isSbNicknameSelectionAllowed() : false;
    const isRanked = Boolean(p.rank && p.rank > 0);
    const activeTurnClass = (isTurn && !isRanked) ? 'active-turn' : '';
    const hasRemBox = Boolean(showRemaining && !isUnlimited && !isRanked && !p.finishing);

    let ballBadgeHtml = '';
    if (isMultiCol && !isRanked) {
        const isWhiteNow = (effectiveBall === 'white');
        if (isOddMulti) {
            ballBadgeHtml = `<span style="font-size:0.42em; background:${isWhiteNow ? '#ffffff' : '#ffdf33'}; color:#000000; border:1px solid #334155; padding:1px 5px; border-radius:4px; margin-left:4px; vertical-align:middle;">${isWhiteNow ? '백구' : '황구'}</span>`;
        } else if (activeMultiCount === 2) {
            ballBadgeHtml = `<span style="font-size:0.42em; background:${isWhiteNow ? '#ffffff' : '#ffdf33'}; color:#000000; border:1px solid #334155; padding:1px 5px; border-radius:4px; margin-left:4px; vertical-align:middle;">${isWhiteNow ? '백구·고정' : '황구·고정'}</span>`;
        } else if (pNum === 1) {
            ballBadgeHtml = '<span style="font-size:0.42em; background:#ffffff; color:#000000; padding:1px 5px; border-radius:4px; margin-left:4px; vertical-align:middle;">초구·백</span>';
        }
    }

    const statusBadgeHtml = isRanked
        ? `<span class="pro-turn-pill" style="background:#ffdf33; color:#000000;">${p.rank === 1 ? '👑 1등' : `${p.rank}등`}</span>`
        : (isTurn ? '<span class="pro-turn-pill">공격</span>' : '');

    // 게임 시작 전에는 닉네임 클릭 시 선수 선택 모달 열기, 게임 시작 후에는 기존처럼 점수판 득점·차례 영역으로 복귀
    const nicknameSelectHintHtml = canSelectNickname
        ? '<span style="font-size:0.54em; color:#00e676; margin-left:4px; vertical-align:middle;" title="클릭하여 선수 변경">▾</span>'
        : '';
    const nicknameActionAttr = canSelectNickname
        ? `onclick="event.stopPropagation(); openSbPlayerSelectModal(${pNum - 1});" style="cursor:pointer; text-decoration:underline dotted rgba(0,230,118,0.65); text-underline-offset:4px;" title="터치하여 선수 선택/변경"`
        : '';

    const headerHcHtml = isUnlimited
        ? `<div class="pro-hc-val">무제한</div><div class="pro-target-val">∞</div>`
        : `<div class="pro-hc-val">${hcVal}</div><div class="pro-target-val">${targetVal}</div>`;

    const remHintHtml = hasRemBox
        ? `<div class="pro-rem-box" title="남은 점수 ${remScore}점">
               <span class="pro-rem-box-label">잔여</span>
               <span class="pro-rem-box-val">${remScore}</span>
           </div>`
        : '';

    const playerTimeHintHtml = showPlayerTime
        ? `<div id="proPlayerTime_${pNum}" class="pro-player-time-hint">⏱ ${formatMatchClockMMSS(p.elapsedSeconds || 0)}</div>`
        : '';

    let centerContentHtml = '';
    if (isRanked) {
        const rankBg = p.rank === 1 ? '#14532d' : '#1e293b';
        const rankBorder = p.rank === 1 ? '#00e676' : '#ffdf33';
        const rankColor = p.rank === 1 ? '#00e676' : '#ffdf33';
        const rankTitle = p.rank === 1 ? '👑 1등 확정 (승리)' : `🏅 ${p.rank}등 확정`;
        centerContentHtml = `
            <div style="position:absolute; top:10px; left:50%; transform:translateX(-50%); background:${rankBg}; color:${rankColor}; border:2px solid ${rankBorder}; padding:4px 12px; border-radius:999px; font-size:clamp(0.8rem, 1.6vh, 1.08rem); font-weight:900; white-space:nowrap; z-index:3; box-shadow:0 3px 10px rgba(0,0,0,0.35);">
                ${rankTitle}
            </div>
            ${playerTimeHintHtml}
            <div class="pro-giant-score-digit sb-main-score-giant" style="opacity:0.78;">${p.score}</div>
            <div class="pro-sub-target-hint" style="color:#0f172a; font-weight:900;">${p.rank}등 완료</div>
        `;
    } else if (p.finishing) {
        const cfg = sbState.cushionConfig || { c3: 0, free: 0 };
        const safeTotal = Math.max(1, totalCushions);
        const made = Math.min(safeTotal, Math.max(0, p.cushionsMade || 0));
        const remCushion = Math.max(0, safeTotal - made);
        const baseCushionTag = (cfg.c3 > 0 && cfg.free === 0)
            ? '3C'
            : ((cfg.free > 0 && cfg.c3 === 0) ? 'BS' : '3C · BS');
        const cushionDisplayTag = safeTotal > 1 ? `${baseCushionTag} (${made}/${safeTotal})` : baseCushionTag;
        const cStartInn = p.cushionStartInning || sbState.inning;
        const cSpent = Math.max(1, sbState.inning - cStartInn + 1);
        const rankStepHint = isMultiCol ? `${getNextConfirmedRank()}등 결정 · ` : '';
        const statusHint = remCushion <= 0
            ? `✅ ${baseCushionTag} 성공! 순위 반영 중...`
            : `${rankStepHint}${cStartInn}이닝 진입 ➔ ${cSpent}이닝째 (성공 시 터치)`;
        centerContentHtml = `
            <div class="pro-cushion-banner">
                <div style="font-size: clamp(1rem, 2.3vh, 1.7rem); font-weight: 900; color: #ffb74d;">${p.score}점 달성 · 마무리</div>
                <div style="font-size: clamp(2.3rem, 7vh, 5rem); font-weight: 900; color: #ffdf33; margin: 4px 0; letter-spacing: 0.04em;">🎯 ${cushionDisplayTag}</div>
                <div style="font-size: 0.85rem; color: #ffb74d;">${statusHint}</div>
            </div>
        `;
    } else {
        const seatBtnHtml = (isMultiCol && !hasEverStarted)
            ? `<button type="button" class="pro-seat-pill-btn" onclick="event.stopPropagation(); swapProSingleSeat(${pNum - 1});" title="터치 시 인접 선수와 자리 교대">자리 ⇄</button>`
            : '';
        const waitingHintHtml = (!isStarted && !isMultiCol)
            ? `<div style="position:absolute; top:8px; left:50%; transform:translateX(-50%); background:rgba(15,23,42,0.86); color:${hasEverStarted ? '#ff9800' : '#00e676'}; border:1px solid ${hasEverStarted ? '#ff9800' : '#00e676'}; padding:3px 10px; border-radius:12px; font-size:clamp(0.75rem, 1.4vh, 0.95rem); font-weight:900; white-space:nowrap; pointer-events:none;">${hasEverStarted ? '⏹ 정지 중 · [▶ 시작] 클릭' : '⏸ 대기 중 · 닉네임 선택 후 [▶ 시작]'}</div>`
            : '';
        centerContentHtml = `
            ${seatBtnHtml}
            ${waitingHintHtml}
            ${playerTimeHintHtml}
            <div class="pro-giant-score-digit sb-main-score-giant">${p.score}</div>
            ${remHintHtml}
        `;
    }

    let rateColHtml = '';
    if (showScoringRate) {
        const ratePct = isUnlimited
            ? Math.min(100, (Math.max(0, p.score) / Math.max(1, p.inningsCount)) * 100)
            : Math.max(0, (p.score / Math.max(1, targetVal)) * 100);
        const allRates = (sbState && Array.isArray(sbState.players))
            ? sbState.players.map(pl => isUnlimited
                ? Math.min(100, (Math.max(0, pl.score) / Math.max(1, pl.inningsCount)) * 100)
                : Math.max(0, (pl.score / Math.max(1, pl.target || Math.max(1, Math.floor(((pl.handicap && pl.handicap > 0) ? pl.handicap : ((pl.target || 10) * 10)) / 10)))) * 100))
            : [ratePct];
        const rateLeader = isRateLeader(ratePct, allRates);
        rateColHtml = `
            <div class="pro-stat-col ${rateLeader ? 'is-rate-leader' : ''}" title="득점율${rateLeader ? ' · 현재 최고 득점율' : ''}">
                <span class="pro-stat-label">득점율</span>
                <span class="pro-stat-value">${ratePct.toFixed(1)}%</span>
            </div>
        `;
    }

    const totalCols = showScoringRate ? 4 : 3;
    const footerStyleAttr = `style="display:grid; grid-template-columns:repeat(${totalCols}, minmax(0, 1fr));"`;
    const isCurActive = (isTurn && !isRanked);
    const curRunDisplay = isCurActive ? `${curRunVal}` : '-';

    return `
        <div id="playerBox_${pNum}" class="pro-player-card ${ballClass} ${isMultiCol ? 'is-multi-col' : ''} ${activeTurnClass}" style="${isRanked ? 'opacity:0.86;' : ''}" onclick="handlePlayerBoxClick(${pNum})">
            <div class="pro-card-header" onclick="event.stopPropagation(); setTurn(${pNum});" title="${isRanked ? `${p.rank}등 확정 완료` : (!hasEverStarted && isMultiCol ? '터치 시 초구(흰공) 선수로 지정' : '터치 시 공격 차례 지정')}">
                <div class="pro-player-name" ${nicknameActionAttr}>${p.name}${nicknameSelectHintHtml}${ballBadgeHtml}${statusBadgeHtml}</div>
                <div class="pro-handicap-box">
                    ${headerHcHtml}
                </div>
            </div>
            <div class="pro-score-area ${hasRemBox ? 'has-rem-box' : ''}" onclick="event.stopPropagation(); handleZoneClick(${pNum}, 1);">
                ${centerContentHtml}
            </div>
            <div class="pro-card-footer ${showScoringRate ? 'has-rate-col' : ''}" ${footerStyleAttr} onclick="event.stopPropagation(); handleZoneClick(${pNum}, -1);" title="${isRanked ? `${p.rank}등 확정 완료` : '하단 영역 터치 시 파울(-1점)'}">
                <div class="pro-stat-col">
                    <span class="pro-cur-run-red-box ${isCurActive ? '' : 'is-idle'}" title="현재 이닝 연속 득점">${curRunDisplay}</span>
                </div>
                <div class="pro-stat-col">
                    <span class="pro-stat-label">하이런</span>
                    <span class="pro-stat-value">${hrVal}</span>
                </div>
                <div class="pro-stat-col">
                    <span class="pro-stat-label">에버</span>
                    <span class="pro-stat-value">${avgStr}</span>
                </div>
                ${rateColHtml}
            </div>
        </div>
    `;
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.buildCenterControlPanelHtml = buildCenterControlPanelHtml;
window.buildProSingleCardHtml = buildProSingleCardHtml;
