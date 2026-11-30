// static/js/scoreboard_engine_ui.js
// 점수판 메인 보드 UI 동적 렌더링(2인·100알치기·2:2 팀전 및 3인·4인 다인전 컬럼 레이아웃, 중앙/좌/우 제어판 위치, 시작 전/후 버튼 구성 · 게임 시작 후 원형 대형 이닝 표기, 마무리 쿠션 3C/BS 표기, 잔여점수 사각 박스 확대 표기, 하단 현이닝·하이런·에버·득점율 실시간 표기), 서버 실시간 라이브 동기화(player_id 포함) 및 관리자 원격 보정 역동기화(이닝 합계·하이런 정합성 유지) 전담 모듈
// (기기별 독립 설정·드로어·비율 전환은 scoreboard_ui_settings.js, 선수 선택 모달·자리/공 교대·닫기 확인은 scoreboard_ui_modals.js로 분리됨)

let __lastAppliedRemoteAdjustToken = '';

// =========================================================================
// 1. 타이머 버튼 및 경기 규칙 타이틀 동기화
// =========================================================================

function syncProClockButtonUI() {
    const btn = document.getElementById('btnProClockToggle');
    if (!btn) return;

    if (!sbState.isMatchStarted) {
        btn.innerHTML = '▶ 시작';
        btn.classList.remove('is-running');
        btn.style.background = '#00e676';
        btn.style.borderColor = '#00e676';
        btn.style.color = '#000000';
        return;
    }

    btn.style.background = '';
    btn.style.borderColor = '';
    btn.style.color = '';

    if (proMatchClockRunning) {
        btn.innerHTML = '⏸ 일시정지';
        btn.classList.add('is-running');
    } else {
        btn.innerHTML = '▶ 계속';
        btn.classList.remove('is-running');
    }
}

function getShortRuleTitle(rule, playerCount) {
    const customCfg = (typeof resolveLatestCustomRuleForUI === 'function') ? resolveLatestCustomRuleForUI() : null;
    if (customCfg && customCfg.name && rule && rule.startsWith('custom_')) {
        const gType = customCfg.game_type === '3ball' ? '3구' : '4구';
        return `${customCfg.name} (${gType})`;
    }
    if (rule === '2p_4ball_100') return '4구 2인 40분 100알';
    if (rule === 'team_2v2_special') return '팀전 4구 (2:2)';
    if (rule === '4p_3ball_1cushion' || playerCount === 4) return '4구 4인';
    if (rule === '3p_4ball_1cushion' || playerCount === 3) return '4구 3인';
    return '4구 2인';
}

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
        ? '🎱 공 (이닝별 교대)'
        : (activeMultiCount === 2 ? '🎱 공 (잔여 2인 고정)' : (hasEverStarted ? '🔒 공 고정' : '🎱 공 (흰·노·흰 고정)'));

    const seatAndBallHtml = isMultiMode
        ? `<button type="button" class="pro-ctrl-btn pro-ctrl-full" style="${lockedBtnStyle}" ${lockedBtnAttr} onclick="swapProPlayerBalls()">${multiBallBtnLabel}</button>`
        : `
            <button type="button" class="pro-ctrl-btn" style="${lockedBtnStyle}" ${lockedBtnAttr} onclick="swapProPlayerSeats()">${hasEverStarted ? '🔒 자리' : '⇄ 자리'}</button>
            <button type="button" class="pro-ctrl-btn" style="${lockedBtnStyle}" ${lockedBtnAttr} onclick="swapProPlayerBalls()">${hasEverStarted ? '🔒 공' : '🎱 공'}</button>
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

    const isFinalLimitInning = Boolean(currentLimit > 0 && sbState.inning >= currentLimit);
    const startedInningCircleHtml = isStarted
        ? `
            <div class="pro-started-inning-wrap">
                <div class="pro-inning-circle ${isFinalLimitInning ? 'is-final-inning' : ''}" title="${currentLimit > 0 ? `현재 ${sbState.inning}이닝 / 제한 ${currentLimit}이닝` : `현재 ${sbState.inning}이닝`}">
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
                    <button type="button" id="btnShotClockExtend" class="pro-shotclock-ext-btn" style="display:none;" onclick="event.stopPropagation(); extendShotClock();">+연장(0)</button>
                </span>
            </div>
        `
        : `
            <div class="pro-inning-chip">
                <span>${inningLabel}</span>
                ${waitingStatusHtml}
                <span id="shotClockBadge" style="display:${showShotBadgeNow ? 'inline-flex' : 'none'}; color:#ffdf33; align-items:center; gap:3px;">
                    · ⏱<strong id="shotClockDisplay">${activeShotSec}초</strong>
                    <button type="button" id="btnShotClockExtend" class="pro-shotclock-ext-btn" style="display:none;" onclick="event.stopPropagation(); extendShotClock();">+연장(0)</button>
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
            ? Math.min(100, Math.round((Math.max(0, p.score) / Math.max(1, p.inningsCount)) * 100))
            : Math.max(0, Math.round((p.score / Math.max(1, targetVal)) * 100));
        rateColHtml = `
            <div class="pro-stat-col">
                <span class="pro-stat-label">득점율</span>
                <span class="pro-stat-value">${ratePct}%</span>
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

function buildProTeamCardHtml(teamArr, teamLabel, isTeamTurn, activePlayerNum, totalCushions) {
    const customCfg = (typeof resolveLatestCustomRuleForUI === 'function') ? resolveLatestCustomRuleForUI() : null;

    const isUnlimited = Boolean(customCfg && customCfg.handicap_mode === 'unlimited');
    const showRemaining = customCfg ? (customCfg.show_remaining !== false) : true;
    const showPlayerTime = Boolean(customCfg && customCfg.show_player_time);
    const showScoringRate = customCfg ? (customCfg.show_scoring_rate !== false) : true;

    const ballClass = teamArr[0].ball === 'yellow' ? 'pro-card-yellow' : 'pro-card-white';
    const hcVal = (teamArr[0].handicap || teamArr[0].target * 10) + (teamArr[1].handicap || teamArr[1].target * 10);
    const targetVal = (teamArr[0].target || 0) + (teamArr[1].target || 0);
    const teamScore = (teamArr[0].score || 0) + (teamArr[1].score || 0);
    const remScore = isUnlimited ? 0 : Math.max(0, targetVal - teamScore);
    const teamInnings = Math.max(1, (teamArr[0].inningsCount || 0) + (teamArr[1].inningsCount || 0));
    const avgStr = (teamScore / teamInnings).toFixed(3);
    const hrVal = Math.max(teamArr[0].highRun || 0, teamArr[1].highRun || 0);
    const activeShooter = sbState.players ? sbState.players[activePlayerNum - 1] : null;
    const curRunVal = isTeamTurn && activeShooter ? Math.max(0, activeShooter.currentInningRun || 0) : 0;
    const isFinishing = teamArr[0].finishing || teamArr[1].finishing;
    const isStarted = Boolean(sbState.isMatchStarted);
    const hasEverStarted = Boolean(isStarted || sbState.bankingCompleted || proMatchElapsedSeconds > 0);
    const canSelectNickname = (typeof isSbNicknameSelectionAllowed === 'function') ? isSbNicknameSelectionAllowed() : false;
    const teamElapsed = (teamArr[0].elapsedSeconds || 0) + (teamArr[1].elapsedSeconds || 0);
    const hasRemBox = Boolean(showRemaining && !isUnlimited && !isFinishing);

    const idx0 = (teamArr[0].originalIndex !== undefined) ? teamArr[0].originalIndex : (teamLabel === 'A팀' ? 0 : 1);
    const idx1 = (teamArr[1].originalIndex !== undefined) ? teamArr[1].originalIndex : (teamLabel === 'A팀' ? 2 : 3);
    const teamNamesHtml = canSelectNickname
        ? `<span onclick="event.stopPropagation(); openSbPlayerSelectModal(${idx0});" style="cursor:pointer; text-decoration:underline dotted rgba(0,230,118,0.65); text-underline-offset:4px;" title="터치하여 첫 번째 팀원 선택">${teamArr[0].name}<span style="font-size:0.54em; color:#00e676;">▾</span></span>·<span onclick="event.stopPropagation(); openSbPlayerSelectModal(${idx1});" style="cursor:pointer; text-decoration:underline dotted rgba(0,230,118,0.65); text-underline-offset:4px;" title="터치하여 두 번째 팀원 선택">${teamArr[1].name}<span style="font-size:0.54em; color:#00e676;">▾</span></span>`
        : `${teamArr[0].name}·${teamArr[1].name}`;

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
        ? `<div class="pro-player-time-hint">⏱ ${formatMatchClockMMSS(teamElapsed)}</div>`
        : '';

    let centerContentHtml = '';
    if (isFinishing) {
        const cfg = sbState.cushionConfig || { c3: 0, free: 0 };
        const safeTotal = Math.max(1, totalCushions);
        const teamMade = Math.min(safeTotal, Math.max(0, (teamArr[0].cushionsMade || 0) + (teamArr[1].cushionsMade || 0)));
        const remCushion = Math.max(0, safeTotal - teamMade);
        const baseCushionTag = (cfg.c3 > 0 && cfg.free === 0)
            ? '3C'
            : ((cfg.free > 0 && cfg.c3 === 0) ? 'BS' : '3C · BS');
        const cushionDisplayTag = safeTotal > 1 ? `${baseCushionTag} (${teamMade}/${safeTotal})` : baseCushionTag;
        const cStartInn = teamArr[0].cushionStartInning || sbState.inning;
        const cSpent = Math.max(1, sbState.inning - cStartInn + 1);
        const statusHint = remCushion <= 0
            ? `✅ 팀 ${baseCushionTag} 성공! 경기 종료 저장 중...`
            : `${cStartInn}이닝 진입 ➔ ${cSpent}이닝째 시도 중 (성공 시 터치)`;
        centerContentHtml = `
            <div class="pro-cushion-banner">
                <div style="font-size: clamp(1.1rem, 2.5vh, 1.8rem); font-weight: 900; color: #ffb74d;">${teamScore}점 달성 · 팀 마무리</div>
                <div style="font-size: clamp(2.4rem, 7.5vh, 5.2rem); font-weight: 900; color: #ffdf33; margin: 4px 0; letter-spacing: 0.04em;">🎯 ${cushionDisplayTag}</div>
                <div style="font-size: 0.92rem; color: #ffb74d;">${statusHint}</div>
            </div>
        `;
    } else {
        const waitingHintHtml = !isStarted
            ? `<div style="position:absolute; top:8px; left:50%; transform:translateX(-50%); background:rgba(15,23,42,0.86); color:${hasEverStarted ? '#ff9800' : '#00e676'}; border:1px solid ${hasEverStarted ? '#ff9800' : '#00e676'}; padding:3px 10px; border-radius:12px; font-size:clamp(0.75rem, 1.4vh, 0.95rem); font-weight:900; white-space:nowrap; pointer-events:none;">${hasEverStarted ? '⏹ 정지 중 · [▶ 시작] 클릭' : '⏸ 대기 중 · 닉네임 선택 후 [▶ 시작]'}</div>`
            : '';
        centerContentHtml = `
            ${waitingHintHtml}
            ${playerTimeHintHtml}
            <div class="pro-giant-score-digit sb-main-score-giant">${teamScore}</div>
            ${remHintHtml}
        `;
    }

    let rateColHtml = '';
    if (showScoringRate) {
        const ratePct = isUnlimited
            ? Math.min(100, Math.round((Math.max(0, teamScore) / teamInnings) * 100))
            : Math.max(0, Math.round((teamScore / Math.max(1, targetVal)) * 100));
        rateColHtml = `
            <div class="pro-stat-col">
                <span class="pro-stat-label">득점율</span>
                <span class="pro-stat-value">${ratePct}%</span>
            </div>
        `;
    }

    const totalCols = showScoringRate ? 4 : 3;
    const footerStyleAttr = `style="display:grid; grid-template-columns:repeat(${totalCols}, minmax(0, 1fr));"`;
    const curRunDisplay = isTeamTurn ? `${curRunVal}` : '-';

    return `
        <div class="pro-player-card ${ballClass} ${isTeamTurn ? 'active-turn' : ''}" onclick="handlePlayerBoxClick(${activePlayerNum})">
            <div class="pro-card-header" onclick="event.stopPropagation(); setTurn(${activePlayerNum});">
                <div class="pro-player-name">${teamNamesHtml}${isTeamTurn ? `<span class="pro-turn-pill">${teamLabel}</span>` : ''}</div>
                <div class="pro-handicap-box">
                    ${headerHcHtml}
                </div>
            </div>
            <div class="pro-score-area ${hasRemBox ? 'has-rem-box' : ''}" onclick="event.stopPropagation(); handleZoneClick(${activePlayerNum}, 1);">
                ${centerContentHtml}
            </div>
            <div class="pro-card-footer ${showScoringRate ? 'has-rate-col' : ''}" ${footerStyleAttr} onclick="event.stopPropagation(); handleZoneClick(${activePlayerNum}, -1);">
                <div class="pro-stat-col">
                    <span class="pro-cur-run-red-box ${isTeamTurn ? '' : 'is-idle'}" title="현재 이닝 연속 득점">${curRunDisplay}</span>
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

function applyBoardGridColumnsByPosition(grid, isMultiRule, playerCount, controlPos) {
    if (!grid) return;
    if (isMultiRule) {
        if (playerCount >= 4) {
            if (controlPos === 'left') {
                grid.style.setProperty('grid-template-columns', 'clamp(230px, 25%, 340px) repeat(4, minmax(0, 1fr))', 'important');
            } else if (controlPos === 'center') {
                grid.style.setProperty('grid-template-columns', 'minmax(0, 1fr) minmax(0, 1fr) clamp(230px, 25%, 340px) minmax(0, 1fr) minmax(0, 1fr)', 'important');
            } else {
                grid.style.setProperty('grid-template-columns', 'repeat(4, minmax(0, 1fr)) clamp(230px, 25%, 340px)', 'important');
            }
        } else {
            if (controlPos === 'left') {
                grid.style.setProperty('grid-template-columns', 'clamp(240px, 27%, 360px) repeat(3, minmax(0, 1fr))', 'important');
            } else if (controlPos === 'center') {
                grid.style.setProperty('grid-template-columns', 'minmax(0, 1fr) minmax(0, 1fr) clamp(240px, 27%, 360px) minmax(0, 1fr)', 'important');
            } else {
                grid.style.setProperty('grid-template-columns', 'repeat(3, minmax(0, 1fr)) clamp(240px, 27%, 360px)', 'important');
            }
        }
    } else {
        if (controlPos === 'left') {
            grid.style.setProperty('grid-template-columns', 'clamp(260px, 31%, 430px) minmax(0, 1fr) minmax(0, 1fr)', 'important');
        } else if (controlPos === 'right') {
            grid.style.setProperty('grid-template-columns', 'minmax(0, 1fr) minmax(0, 1fr) clamp(260px, 31%, 430px)', 'important');
        } else {
            grid.style.setProperty('grid-template-columns', 'minmax(0, 1fr) clamp(260px, 31%, 430px) minmax(0, 1fr)', 'important');
        }
    }
}

// =========================================================================
// 3. 메인 점수판 UI 전체 갱신 및 서버 라이브 테이블 동기화 (player_id 포함)
// =========================================================================

function updateScoreboardUI(skipServerPush = false) {
    if (window.isSimulationMode) return;

    if (typeof isSbNicknameSelectionAllowed === 'function' && !isSbNicknameSelectionAllowed()) {
        if (typeof closeSbPlayerSelectModal === 'function') closeSbPlayerSelectModal();
    }

    if (typeof enforceMultiPlayerBallOrder === 'function') {
        enforceMultiPlayerBallOrder();
    }

    const customCfg = (typeof resolveLatestCustomRuleForUI === 'function') ? resolveLatestCustomRuleForUI() : null;
    let cfg = sbState.cushionConfig || { c3: 0, free: 0 };
    let totalCushions = (cfg.c3 || 0) + (cfg.free || 0);
    let grid = document.getElementById('sbPlayersGrid');
    if (!grid) return;

    const isTeamRule = (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4);
    const isMultiRule = (!isTeamRule && sbState.players.length >= 3);
    const defaultPos = isMultiRule ? 'right' : 'center';
    const controlPos = (customCfg && ['left', 'center', 'right'].includes(customCfg.control_panel_pos))
        ? customCfg.control_panel_pos
        : defaultPos;

    const posClass = `pos-${controlPos}`;
    const panelHtml = buildCenterControlPanelHtml(controlPos);

    if (isTeamRule) {
        grid.className = `pro-sb-board ${posClass}`;
        applyBoardGridColumnsByPosition(grid, false, 2, controlPos);

        let teamA = [sbState.players[0], sbState.players[2]];
        let teamB = [sbState.players[1], sbState.players[3]];
        let isTurn0 = sbState.turn === 1;
        let isTurn2 = sbState.turn === 3;
        let isTurn1 = sbState.turn === 2;
        let isTurn3 = sbState.turn === 4;
        let isTeamATurn = isTurn0 || isTurn2;
        let isTeamBTurn = isTurn1 || isTurn3;
        let activeA = isTurn2 ? 3 : 1;
        let activeB = isTurn3 ? 4 : 2;

        const leftHtml = `<div class="pro-sb-side-col pro-sb-left-slot">${buildProTeamCardHtml(teamA, 'A팀', isTeamATurn, activeA, totalCushions)}</div>`;
        const rightHtml = `<div class="pro-sb-side-col pro-sb-right-slot">${buildProTeamCardHtml(teamB, 'B팀', isTeamBTurn, activeB, totalCushions)}</div>`;

        if (controlPos === 'left') {
            grid.innerHTML = `${panelHtml}${leftHtml}${rightHtml}`;
        } else if (controlPos === 'right') {
            grid.innerHTML = `${leftHtml}${rightHtml}${panelHtml}`;
        } else {
            grid.innerHTML = `${leftHtml}${panelHtml}${rightHtml}`;
        }
    } else if (isMultiRule) {
        const isFour = sbState.players.length >= 4;
        const visibleCount = isFour ? 4 : 3;
        grid.className = `${isFour ? 'pro-sb-board pro-sb-board-4p' : 'pro-sb-board pro-sb-board-3p'} ${posClass}`;
        applyBoardGridColumnsByPosition(grid, true, visibleCount, controlPos);

        const visiblePlayers = sbState.players.slice(0, visibleCount);
        const cardCols = visiblePlayers.map((pl, idx) =>
            buildProSingleCardHtml(pl, idx + 1, sbState.turn === (idx + 1), totalCushions, true)
        );

        if (controlPos === 'left') {
            grid.innerHTML = `${panelHtml}${cardCols.join('')}`;
        } else if (controlPos === 'center') {
            const firstPart = cardCols.slice(0, 2).join('');
            const secondPart = cardCols.slice(2).join('');
            grid.innerHTML = `${firstPart}${panelHtml}${secondPart}`;
        } else {
            grid.innerHTML = `${cardCols.join('')}${panelHtml}`;
        }
    } else {
        grid.className = `pro-sb-board ${posClass}`;
        applyBoardGridColumnsByPosition(grid, false, 2, controlPos);

        const p1 = sbState.players[0] || { name: '선수 1', handicap: 100, target: 10, score: 0, ball: 'white', inningsCount: 1, currentInningRun: 0, highRun: 0, rank: 0, elapsedSeconds: 0 };
        const p2 = sbState.players[1] || { name: '선수 2', handicap: 100, target: 10, score: 0, ball: 'yellow', inningsCount: 0, currentInningRun: 0, highRun: 0, rank: 0, elapsedSeconds: 0 };

        const leftHtml = `<div class="pro-sb-side-col pro-sb-left-slot">${buildProSingleCardHtml(p1, 1, sbState.turn === 1, totalCushions, false)}</div>`;
        const rightHtml = `<div class="pro-sb-side-col pro-sb-right-slot">${buildProSingleCardHtml(p2, 2, sbState.turn === 2, totalCushions, false)}</div>`;

        if (controlPos === 'left') {
            grid.innerHTML = `${panelHtml}${leftHtml}${rightHtml}`;
        } else if (controlPos === 'right') {
            grid.innerHTML = `${leftHtml}${rightHtml}${panelHtml}`;
        } else {
            grid.innerHTML = `${leftHtml}${panelHtml}${rightHtml}`;
        }
    }

    if (typeof enableScreenWakeLock === 'function') {
        enableScreenWakeLock();
    }

    const shotClockEnabled = customCfg
        ? (customCfg.shot_clock_enabled !== false)
        : (typeof shotClockLimit !== 'undefined' && shotClockLimit > 0);
    const shotBadgeEl = document.getElementById('shotClockBadge');
    if (shotBadgeEl) {
        if (!shotClockEnabled || typeof shotClockLimit === 'undefined' || shotClockLimit <= 0 || !sbState.isMatchStarted) {
            shotBadgeEl.style.display = 'none';
        } else {
            shotBadgeEl.style.display = 'inline-flex';
        }
    }
    const timerSel = document.getElementById('sbTimerSelect');
    if (timerSel && typeof shotClockLimit !== 'undefined') {
        const targetSecStr = String(shotClockEnabled ? (parseInt(shotClockLimit, 10) || 0) : 0);
        if (!Array.from(timerSel.options).some(o => o.value === targetSecStr)) {
            const opt = document.createElement('option');
            opt.value = targetSecStr;
            opt.text = targetSecStr === '0' ? '미사용' : `${targetSecStr}초`;
            timerSel.appendChild(opt);
        }
        timerSel.value = targetSecStr;
    }

    if (typeof updateShotClockExtensionButtonUI === 'function') {
        updateShotClockExtensionButtonUI();
    }

    const currentRatio = (typeof getResolvedScoreboardRatioMode === 'function') ? getResolvedScoreboardRatioMode() : 'full';
    if (typeof applyScoreboardAspectRatio === 'function') {
        applyScoreboardAspectRatio(currentRatio);
    } else if (typeof fallbackApplyAspectRatioDirectly === 'function') {
        fallbackApplyAspectRatioDirectly(currentRatio);
    }

    let currentLimit = parseInt(sbState.inningLimit) || 0;
    const limitSel = document.getElementById('sbInningLimitSelect');
    if (limitSel) {
        if (!Array.from(limitSel.options).some(o => parseInt(o.value) === currentLimit)) {
            const opt = document.createElement('option');
            opt.value = String(currentLimit); opt.text = `${currentLimit}이닝`;
            limitSel.appendChild(opt);
        }
        limitSel.value = String(currentLimit);
    }

    if (typeof saveSession === 'function') {
        saveSession();
    }

    if (!skipServerPush && activeClubContext && activeTableNoContext) {
        let p1 = sbState.players[0] || {name:'', target:0, score:0, highRun:0, inningsCount:1};
        let p2 = sbState.players[1] || {name:'', target:0, score:0, highRun:0, inningsCount:1};
        let p3 = sbState.players[2] || {name:'', target:0, score:0, highRun:0, inningsCount:1};
        let p4 = sbState.players[3] || {name:'', target:0, score:0, highRun:0, inningsCount:1};
        const resolveLivePid = (pl) => {
            if (!pl || !pl.name) return null;
            if (typeof resolveScoreboardPlayerId === 'function') {
                return resolveScoreboardPlayerId(pl.name, activeClubContext, !!pl.isGuest, pl.player_id);
            }
            return (pl.player_id !== null && pl.player_id !== undefined && pl.player_id !== '') ? Number(pl.player_id) : null;
        };

        fetch('/api/clubs/live/update', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                club_name: activeClubContext, table_no: activeTableNoContext, game_rule: sbState.gameRule || '2p_4ball_1cushion',
                p1_id: resolveLivePid(p1), p2_id: resolveLivePid(p2), p3_id: resolveLivePid(p3), p4_id: resolveLivePid(p4),
                p1_name: p1.name, p2_name: p2.name, p3_name: p3.name, p4_name: p4.name,
                p1_target: p1.target, p2_target: p2.target, p3_target: p3.target, p4_target: p4.target,
                p1_score: p1.score, p2_score: p2.score, p3_score: p3.score, p4_score: p4.score,
                inning: sbState.inning, turn: sbState.turn,
                p1_avg: (p1.score / Math.max(1, p1.inningsCount)).toFixed(3), p2_avg: (p2.score / Math.max(1, p2.inningsCount)).toFixed(3),
                p3_avg: (p3.score / Math.max(1, p3.inningsCount)).toFixed(3), p4_avg: (p4.score / Math.max(1, p4.inningsCount)).toFixed(3),
                p1_hr: p1.highRun, p2_hr: p2.highRun, p3_hr: p3.highRun, p4_hr: p4.highRun, status: 'playing'
            })
        }).catch(() => {});
    }
}

// =========================================================================
// 4. 관리자 원격 보정(remote_adjust) 수신 시 태블릿 점수판 즉시 역동기화
//    (이닝별 득점 합계 · 하이런 · 마무리 쿠션 상태 정합성 동시 보정)
// =========================================================================

function _reconcilePlayerHistoryAfterRemoteAdjust(pl, targetScore, newInning) {
    if (!pl) return;
    if (!Array.isArray(pl.history)) pl.history = [];

    // 1. 보정된 이닝 수(newInning)보다 turn_end 구분자가 많으면 뒤쪽 구분자를 병합해 이닝 잘림 방지
    const maxTurnEnds = Math.max(0, newInning - 1);
    let turnEndIndices = [];
    for (let i = 0; i < pl.history.length; i++) {
        const item = pl.history[i];
        if (typeof item === 'object' && item !== null && item.type === 'turn_end') {
            turnEndIndices.push(i);
        }
    }
    while (turnEndIndices.length > maxTurnEnds) {
        const dropIdx = turnEndIndices.pop();
        pl.history.splice(dropIdx, 1);
    }

    // 2. 기존 history 상의 득점 합계와 보정 목표 점수(targetScore)의 차이를 history에 반영
    let currentHistSum = 0;
    for (const item of pl.history) {
        if (typeof item === 'object' && item !== null) {
            if (item.type === 'turn_end' || item.type === 'cushion' || item.type === 'cushion_foul') {
                continue;
            }
            currentHistSum += (Number(item.val) || 0);
        } else if (typeof item === 'number') {
            currentHistSum += item;
        }
    }

    const delta = targetScore - currentHistSum;
    pl.score = targetScore;
    if (delta !== 0) {
        pl.history.push(delta);
    }

    // 3. 보정된 점수가 목표 점수 미만으로 내려간 경우 마무리 쿠션 진입 상태 해제
    if (pl.target > 0 && pl.target < 999999 && pl.score < pl.target && pl.finishing) {
        pl.finishing = false;
        pl.cushionsMade = 0;
        pl.cushionStartInning = 0;
    }

    if (typeof recalculateCurrentInningRun === 'function') {
        recalculateCurrentInningRun(pl);
    }
    if (typeof recalculateHighRun === 'function') {
        recalculateHighRun(pl);
    }
}

function applyRemoteAdjustSync(syncPayload) {
    if (!syncPayload || !syncPayload.adjust_token) return;
    if (syncPayload.adjust_token === __lastAppliedRemoteAdjustToken) return;

    const scoreModal = document.getElementById('scoreModal');
    if (!scoreModal || scoreModal.style.display !== 'flex') return;
    if (!sbState || !Array.isArray(sbState.players) || sbState.players.length === 0) return;

    // 현재 태블릿이 열려 있는 동호회·테이블과 일치할 때만 반영
    if (activeClubContext && syncPayload.club_name && activeClubContext !== syncPayload.club_name) return;
    if (activeTableNoContext && syncPayload.table_no && Number(activeTableNoContext) !== Number(syncPayload.table_no)) return;

    __lastAppliedRemoteAdjustToken = syncPayload.adjust_token;

    const newInning = Math.max(1, parseInt(syncPayload.inning, 10) || sbState.inning || 1);
    const maxPlayers = sbState.players.length;
    const newTurn = Math.max(1, Math.min(maxPlayers, parseInt(syncPayload.turn, 10) || sbState.turn || 1));

    const newScores = [
        parseInt(syncPayload.p1_score, 10),
        parseInt(syncPayload.p2_score, 10),
        parseInt(syncPayload.p3_score, 10),
        parseInt(syncPayload.p4_score, 10)
    ];

    const openingIdx = Math.max(0, Math.min(maxPlayers - 1, (parseInt(sbState.openingTurn, 10) || 1) - 1));
    const relNewTurn = ((newTurn - 1) - openingIdx + maxPlayers) % maxPlayers;

    let anyChanged = (sbState.inning !== newInning || sbState.turn !== newTurn);
    sbState.players.forEach((pl, idx) => {
        const hasValidNewScore = (idx < newScores.length && !isNaN(newScores[idx]));
        const targetScore = hasValidNewScore ? newScores[idx] : (Number(pl.score) || 0);
        if (hasValidNewScore && pl.score !== targetScore) {
            anyChanged = true;
        }
        _reconcilePlayerHistoryAfterRemoteAdjust(pl, targetScore, newInning);

        const relIdx = (idx - openingIdx + maxPlayers) % maxPlayers;
        const expectedInnings = relIdx <= relNewTurn ? newInning : Math.max(0, newInning - 1);
        pl.inningsCount = Math.max(idx + 1 === newTurn ? 1 : 0, expectedInnings);
    });

    if (!anyChanged) return;

    sbState.inning = newInning;
    sbState.turn = newTurn;
    sbState.isMatchStarted = true;
    sbState.bankingCompleted = true;

    if (typeof recordAction === 'function') {
        recordAction(`🛠️ 관리자 원격 보정 동기화 (${newInning}이닝 · ${newTurn}번 차례)`);
    }

    // 서버 DB는 이미 관리자가 수정했으므로 skipServerPush=true로 UI와 로컬 세션만 갱신
    updateScoreboardUI(true);

    if (typeof resetShotClock === 'function') {
        resetShotClock();
    }
    if (typeof showInlineScoreboardNotice === 'function') {
        showInlineScoreboardNotice(`🛠️ <strong>관리자 원격 보정</strong>이 반영되었습니다 (${newInning}이닝)`, 3000);
    }
    if (typeof speak === 'function') {
        speak('관리자 원격 보정으로 점수와 이닝이 동기화되었습니다.');
    }
}

// 전역 바인딩
window.syncProClockButtonUI = syncProClockButtonUI;
window.getShortRuleTitle = getShortRuleTitle;
window.buildCenterControlPanelHtml = buildCenterControlPanelHtml;
window.buildProSingleCardHtml = buildProSingleCardHtml;
window.buildProTeamCardHtml = buildProTeamCardHtml;
window.applyBoardGridColumnsByPosition = applyBoardGridColumnsByPosition;
window.updateScoreboardUI = updateScoreboardUI;
window.applyRemoteAdjustSync = applyRemoteAdjustSync;