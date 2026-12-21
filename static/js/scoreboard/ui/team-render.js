// static/js/scoreboard/ui/team-render.js
// [분할] 원본: static/js/scoreboard_engine_ui.js (L389–L729) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: team card HTML + updateScoreboardUI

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
            ? Math.min(100, (Math.max(0, teamScore) / teamInnings) * 100)
            : Math.max(0, (teamScore / Math.max(1, targetVal)) * 100);
        const pls = (sbState && Array.isArray(sbState.players)) ? sbState.players : [];
        const teamRate = idxs => {
            const s = idxs.reduce((a, i) => a + ((pls[i] && pls[i].score) || 0), 0);
            if (isUnlimited) {
                const inn = Math.max(1, idxs.reduce((a, i) => a + ((pls[i] && pls[i].inningsCount) || 0), 0));
                return Math.min(100, (Math.max(0, s) / inn) * 100);
            }
            const tg = idxs.reduce((a, i) => a + ((pls[i] && pls[i].target) || 0), 0);
            return Math.max(0, (s / Math.max(1, tg)) * 100);
        };
        const rateLeader = (typeof isRateLeader === 'function') && isRateLeader(ratePct, [teamRate([0, 2]), teamRate([1, 3])]);
        rateColHtml = `
            <div class="pro-stat-col ${rateLeader ? 'is-rate-leader' : ''}" title="득점율${rateLeader ? ' · 현재 최고 득점율' : ''}">
                <span class="pro-stat-label">득점율</span>
                <span class="pro-stat-value">${ratePct.toFixed(1)}%</span>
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
        if (playerCount >= 5) {
            const panel = 'clamp(200px, 20%, 300px)';
            const cols = `repeat(${playerCount}, minmax(0, 1fr))`;
            if (controlPos === 'left') {
                grid.style.setProperty('grid-template-columns', `${panel} ${cols}`, 'important');
            } else if (controlPos === 'center') {
                const before = Math.floor(playerCount / 2);
                grid.style.setProperty('grid-template-columns',
                    `repeat(${before}, minmax(0, 1fr)) ${panel} repeat(${playerCount - before}, minmax(0, 1fr))`, 'important');
            } else {
                grid.style.setProperty('grid-template-columns', `${cols} ${panel}`, 'important');
            }
        } else if (playerCount >= 4) {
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
        const visibleCount = sbState.players.length;
        grid.className = `${visibleCount >= 4 ? 'pro-sb-board pro-sb-board-4p' : 'pro-sb-board pro-sb-board-3p'} ${posClass}`;
        applyBoardGridColumnsByPosition(grid, true, visibleCount, controlPos);

        const visiblePlayers = sbState.players.slice(0, visibleCount);
        const cardCols = visiblePlayers.map((pl, idx) =>
            buildProSingleCardHtml(pl, idx + 1, sbState.turn === (idx + 1), totalCushions, true)
        );

        if (controlPos === 'left') {
            grid.innerHTML = `${panelHtml}${cardCols.join('')}`;
        } else if (controlPos === 'center') {
            const splitAt = visibleCount >= 5 ? Math.floor(visibleCount / 2) : 2;
            const firstPart = cardCols.slice(0, splitAt).join('');
            const secondPart = cardCols.slice(splitAt).join('');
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
                p1_hr: p1.highRun, p2_hr: p2.highRun, p3_hr: p3.highRun, p4_hr: p4.highRun, status: 'playing',
                cushion_config: sbState.cushionConfig || { c3: 0, free: 0 },
                p1_finishing: p1.finishing ? 1 : 0, p2_finishing: p2.finishing ? 1 : 0,
                p3_finishing: p3.finishing ? 1 : 0, p4_finishing: p4.finishing ? 1 : 0,
                p1_cushions_made: p1.cushionsMade || 0, p2_cushions_made: p2.cushionsMade || 0,
                p3_cushions_made: p3.cushionsMade || 0, p4_cushions_made: p4.cushionsMade || 0,
                p1_cushion_start_inning: p1.cushionStartInning || 0, p2_cushion_start_inning: p2.cushionStartInning || 0,
                p3_cushion_start_inning: p3.cushionStartInning || 0, p4_cushion_start_inning: p4.cushionStartInning || 0,
                ...(typeof lets2MetaFields === 'function' ? lets2MetaFields() : {})
            })
        }).catch(() => {});
    }
}

// =========================================================================
// 4. 관리자 원격 보정(remote_adjust) 수신 시 태블릿 점수판 즉시 역동기화
//    (이닝별 득점 합계 · 하이런 · 마무리 쿠션 상태 정합성 동시 보정)
// =========================================================================

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.buildProTeamCardHtml = buildProTeamCardHtml;
window.applyBoardGridColumnsByPosition = applyBoardGridColumnsByPosition;
window.updateScoreboardUI = updateScoreboardUI;
