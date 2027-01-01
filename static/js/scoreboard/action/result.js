// static/js/scoreboard/action/result.js
// [분할] 원본: static/js/scoreboard_engine_action.js (L806–L1181) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: determineMatchResult + capture + reset state

// =========================================================================
// 4. 상태 분석 및 승자 결정 (실제 점수판 저장 및 시뮬레이션 공통 사용 · player_id 및 실제 선공 반영)
// =========================================================================

function determineMatchResult(state, isInningLimitReached, totalCushions, clubHint = '') {
    let currentMatchInnings = Math.max(1, state.inning);
    let gameRule = state.gameRule || '2p_4ball_1cushion';
    const customCfg = state.customRuleConfig || (typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(gameRule) : null);
    const isUnlimited = Boolean(customCfg && customCfg.handicap_mode === 'unlimited');
    const isFixedTarget = (gameRule === '2p_4ball_100') || Boolean(customCfg && customCfg.handicap_mode === 'n_ball');

    const resolvedClubHint = clubHint ||
        ((typeof activeClubContext !== 'undefined' && activeClubContext) ? activeClubContext : (state.tournamentClubName || ''));
    const resolvePid = (pl) => {
        if (!pl) return null;
        if (typeof resolveScoreboardPlayerId === 'function') {
            return resolveScoreboardPlayerId(pl.name, resolvedClubHint, !!pl.isGuest, pl.player_id);
        }
        return (pl.player_id !== null && pl.player_id !== undefined && pl.player_id !== '') ? Number(pl.player_id) : null;
    };

    let p1Name = "", p2Name = "", s1 = 0, s2 = 0;
    let p1Id = null, p2Id = null, winnerId = null;
    let firstAttacker = "", firstAttackerId = null;
    let p1Target = 0, p2Target = 0, p1Avg = '0.000', p2Avg = '0.000', p1Hr = 0, p2Hr = 0;
    let p1InningsArr = [], p2InningsArr = [];
    let p1Hc = 100, p2Hc = 100;
    let p1CushionStart = 0, p2CushionStart = 0;
    let matchWinner = '무승부';
    let participants = [];

    if (gameRule === 'team_2v2_special' && state.players.length === 4) {
        p1Name = `A팀(${state.players[0].name}, ${state.players[2].name})`;
        p2Name = `B팀(${state.players[1].name}, ${state.players[3].name})`;
        s1 = state.players[0].score + state.players[2].score;
        s2 = state.players[1].score + state.players[3].score;
        p1Target = state.players[0].target + state.players[2].target;
        p2Target = state.players[1].target + state.players[3].target;
        p1Hc = (state.players[0].handicap || state.players[0].target * 10) + (state.players[2].handicap || state.players[2].target * 10);
        p2Hc = (state.players[1].handicap || state.players[1].target * 10) + (state.players[3].handicap || state.players[3].target * 10);
        p1Avg = (s1 / currentMatchInnings).toFixed(3);
        p2Avg = (s2 / currentMatchInnings).toFixed(3);
        p1Hr = Math.max(state.players[0].highRun || 0, state.players[2].highRun || 0);
        p2Hr = Math.max(state.players[1].highRun || 0, state.players[3].highRun || 0);
        p1InningsArr = extractTeamInnings(state.players[0], state.players[2], currentMatchInnings);
        p2InningsArr = extractTeamInnings(state.players[1], state.players[3], currentMatchInnings);
        p1CushionStart = state.players[0].cushionStartInning || state.players[2].cushionStartInning || 0;
        p2CushionStart = state.players[1].cushionStartInning || state.players[3].cushionStartInning || 0;

        let teamAMade = (state.players[0].cushionsMade || 0) + (state.players[2].cushionsMade || 0);
        let teamBMade = (state.players[1].cushionsMade || 0) + (state.players[3].cushionsMade || 0);
        let p1Done = !isUnlimited && !isInningLimitReached && (s1 >= p1Target) && (totalCushions === 0 || teamAMade >= totalCushions);
        let p2Done = !isUnlimited && !isInningLimitReached && (s2 >= p2Target) && (totalCushions === 0 || teamBMade >= totalCushions);

        if (p1Done && !p2Done) matchWinner = p1Name;
        else if (p2Done && !p1Done) matchWinner = p2Name;
        else if (isUnlimited) {
            if (s1 > s2) matchWinner = p1Name;
            else if (s2 > s1) matchWinner = p2Name;
        } else {
            // 쿠션 미완료 팀은 목표-1점 환산으로 백분율을 계산한다.
            let eff1 = (totalCushions > 0 && s1 >= p1Target && teamAMade < totalCushions) ? Math.max(0, p1Target - 1) : s1;
            let eff2 = (totalCushions > 0 && s2 >= p2Target && teamBMade < totalCushions) ? Math.max(0, p2Target - 1) : s2;
            let pct1 = (eff1 / Math.max(0.1, p1Hc / 10)) * 100;
            let pct2 = (eff2 / Math.max(0.1, p2Hc / 10)) * 100;
            if (Math.abs(pct1 - pct2) > 1e-6) matchWinner = pct1 > pct2 ? p1Name : p2Name;
        }

        const openingTurnNum = parseInt(state.openingTurn, 10) || 1;
        firstAttacker = (openingTurnNum === 2 || openingTurnNum === 4) ? p2Name : p1Name;
        firstAttackerId = null;
    } else if (state.players.length > 2) {
        let ranked = state.players.map((pl, idx) => {
            let hc = (pl.handicap && pl.handicap > 0) ? pl.handicap : ((pl.target || 10) * 10);
            let target = Math.max(1, pl.target || 1);
            let confirmedRank = (pl.rank && pl.rank > 0) ? pl.rank : 999;
            let completed = !isUnlimited && (((confirmedRank < 999) && !isInningLimitReached) || (!isInningLimitReached && (pl.score >= target) && (totalCushions === 0 || (pl.cushionsMade || 0) >= totalCushions)));
            let denom = isFixedTarget ? target : Math.max(0.1, hc / 10);
            let effectiveScore = pl.score;
            if (!completed && totalCushions > 0 && pl.score >= target && (pl.cushionsMade || 0) < totalCushions) {
                effectiveScore = Math.max(0, target - 1);
            }
            let pct = isUnlimited ? effectiveScore : ((effectiveScore / denom) * 100);
            return { pl, idx, confirmedRank, completed, pct };
        }).sort((a, b) => {
            if (a.confirmedRank !== b.confirmedRank) return a.confirmedRank - b.confirmedRank;
            if (a.completed !== b.completed) return a.completed ? -1 : 1;
            if (Math.abs(b.pct - a.pct) > 1e-6) return b.pct - a.pct;
            return a.idx - b.idx;
        });

        // 3인·4인 개인전: 확정된 순위(1등, 2등, 3등, 4등) 순서대로 모든 참가자 상세 기록 및 player_id 보존
        let tieRank = 1;
        participants = ranked.map((item, rIdx) => {
            let pInns = Math.max(1, item.pl.inningsCount || currentMatchInnings);
            let pHc = (item.pl.handicap && item.pl.handicap > 0) ? item.pl.handicap : ((item.pl.target || 10) * 10);
            // 확정 순위가 있으면 그 순위를 쓰고, 백분율 동점은 같은 순위로 기록한다.
            if (rIdx === 0) {
                tieRank = item.confirmedRank < 999 ? item.confirmedRank : 1;
            } else if (item.confirmedRank < 999) {
                tieRank = item.confirmedRank;
            } else if (ranked[rIdx - 1].completed !== item.completed || Math.abs(ranked[rIdx - 1].pct - item.pct) > 1e-6) {
                tieRank = rIdx + 1;
            }
            return {
                player_id: resolvePid(item.pl),
                rank: tieRank,
                name: item.pl.name,
                handicap: pHc,
                score: item.pl.score || 0,
                inningsCount: pInns,
                inningsBreakdown: extractPlayerInnings(item.pl, pInns),
                highRun: item.pl.highRun || 0,
                cushionStartInning: item.pl.cushionStartInning || 0
            };
        });

        let top = ranked[0], second = ranked[1] || ranked[0];
        p1Name = top.pl.name;
        p1Id = resolvePid(top.pl);
        p2Name = state.players.length === 3 ? `${second.pl.name} 외 1명` : `${second.pl.name} 외 ${state.players.length - 2}명`;
        p2Id = null;
        s1 = top.pl.score; s2 = second.pl.score;
        p1Target = isUnlimited ? Math.max(1, s1) : top.pl.target;
        p2Target = isUnlimited ? Math.max(1, s2) : second.pl.target;
        p1Hc = (top.pl.handicap && top.pl.handicap > 0) ? top.pl.handicap : ((top.pl.target || 10) * 10);
        p2Hc = (second.pl.handicap && second.pl.handicap > 0) ? second.pl.handicap : ((second.pl.target || 10) * 10);
        p1Avg = (s1 / Math.max(1, top.pl.inningsCount)).toFixed(3); p2Avg = (s2 / Math.max(1, second.pl.inningsCount)).toFixed(3);
        p1Hr = top.pl.highRun || 0; p2Hr = second.pl.highRun || 0;
        p1InningsArr = extractPlayerInnings(top.pl, currentMatchInnings);
        p2InningsArr = extractPlayerInnings(second.pl, currentMatchInnings);
        p1CushionStart = top.pl.cushionStartInning || 0; p2CushionStart = second.pl.cushionStartInning || 0;
        const topTied = !top.completed && !second.completed && Math.abs(top.pct - second.pct) <= 1e-6
            && !(top.confirmedRank === 1 && second.confirmedRank !== 1);
        if (!topTied && (top.confirmedRank === 1 || top.completed || (top.pct - second.pct) > 1e-6)) {
            matchWinner = p1Name;
            winnerId = p1Id;
        }

        const openingIdx = Math.max(0, Math.min(state.players.length - 1, (parseInt(state.openingTurn, 10) || 1) - 1));
        const openingPl = state.players[openingIdx] || state.players[0];
        firstAttacker = openingPl ? openingPl.name : p1Name;
        firstAttackerId = openingPl ? resolvePid(openingPl) : p1Id;
    } else {
        let p1 = state.players[0] || {name:'', handicap: 100, target: 10, score:0, highRun: 0, inningsCount: 1, cushionStartInning: 0};
        let p2 = state.players[1] || {name:'', handicap: 100, target: 10, score:0, highRun: 0, inningsCount: 1, cushionStartInning: 0};
        p1Name = p1.name; p2Name = p2.name; s1 = p1.score; s2 = p2.score;
        p1Id = resolvePid(p1); p2Id = resolvePid(p2);
        p1Target = isUnlimited ? Math.max(1, s1) : p1.target;
        p2Target = isUnlimited ? Math.max(1, s2) : p2.target;
        p1Hc = (p1.handicap && p1.handicap > 0) ? p1.handicap : ((p1.target || 10) * 10);
        p2Hc = (p2.handicap && p2.handicap > 0) ? p2.handicap : ((p2.target || 10) * 10);
        p1Avg = (s1 / Math.max(1, p1.inningsCount)).toFixed(3); p2Avg = (s2 / Math.max(1, p2.inningsCount)).toFixed(3);
        p1Hr = p1.highRun || 0; p2Hr = p2.highRun || 0;
        p1InningsArr = extractPlayerInnings(p1, currentMatchInnings);
        p2InningsArr = extractPlayerInnings(p2, currentMatchInnings);
        p1CushionStart = p1.cushionStartInning || 0; p2CushionStart = p2.cushionStartInning || 0;

        let p1Done = !isUnlimited && !isInningLimitReached && (s1 >= p1Target) && (totalCushions === 0 || (p1.cushionsMade || 0) >= totalCushions);
        let p2Done = !isUnlimited && !isInningLimitReached && (s2 >= p2Target) && (totalCushions === 0 || (p2.cushionsMade || 0) >= totalCushions);

        if (p1Done && !p2Done) matchWinner = p1Name;
        else if (p2Done && !p1Done) matchWinner = p2Name;
        else if (isUnlimited || isFixedTarget) {
            if (s1 > s2) matchWinner = p1Name;
            else if (s2 > s1) matchWinner = p2Name;
        } else {
            let eff1 = (totalCushions > 0 && s1 >= p1Target && (p1.cushionsMade || 0) < totalCushions) ? Math.max(0, p1Target - 1) : s1;
            let eff2 = (totalCushions > 0 && s2 >= p2Target && (p2.cushionsMade || 0) < totalCushions) ? Math.max(0, p2Target - 1) : s2;
            let pct1 = (eff1 / Math.max(0.1, p1Hc / 10)) * 100;
            let pct2 = (eff2 / Math.max(0.1, p2Hc / 10)) * 100;
            if (Math.abs(pct1 - pct2) > 1e-6) matchWinner = pct1 > pct2 ? p1Name : p2Name;
        }

        if (matchWinner === p1Name) winnerId = p1Id;
        else if (matchWinner === p2Name) winnerId = p2Id;

        const openingIdx = Math.max(0, Math.min((state.players.length || 1) - 1, (parseInt(state.openingTurn, 10) || 1) - 1));
        const openingPl = state.players[openingIdx] || p1;
        firstAttacker = openingPl ? openingPl.name : p1Name;
        firstAttackerId = openingPl ? resolvePid(openingPl) : p1Id;
    }

    return {
        p1Name, p2Name, p1Id, p2Id, winnerId, firstAttacker, firstAttackerId,
        score1: s1, score2: s2, p1Target, p2Target, p1Hc, p2Hc,
        p1Avg, p2Avg, p1Hr, p2Hr, p1InningsArr, p2InningsArr, p1CushionStart, p2CushionStart,
        matchWinner, innings: currentMatchInnings, gameRule, participants
    };
}

// 토너먼트 대회 경기 시작 전 좌·우 자리 교대를 수행하더라도 대진표 원래 슬롯(p1 / p2) 기준 점수를 정확히 매핑
function resolveBracketAlignedScores(state, result) {
    if (!state || !Array.isArray(state.players) || state.players.length < 2) {
        return { bracketScore1: result.score1, bracketScore2: result.score2 };
    }

    const pSlot0 = state.players.find(p => p && p.bracketSlot === 0);
    const pSlot1 = state.players.find(p => p && p.bracketSlot === 1);
    if (pSlot0 && pSlot1) {
        return {
            bracketScore1: Number(pSlot0.score) || 0,
            bracketScore2: Number(pSlot1.score) || 0
        };
    }

    if (state.tournamentBracketP1 && state.tournamentBracketP2) {
        const p1BaseName = (typeof parseNameHandicap === 'function')
            ? parseNameHandicap(state.tournamentBracketP1).name
            : state.tournamentBracketP1;
        const p2BaseName = (typeof parseNameHandicap === 'function')
            ? parseNameHandicap(state.tournamentBracketP2).name
            : state.tournamentBracketP2;

        const foundP1 = state.players.find(p =>
            p && (`${p.name}(${p.handicap})` === state.tournamentBracketP1 || p.name === p1BaseName)
        );
        const foundP2 = state.players.find(p =>
            p && p !== foundP1 && (`${p.name}(${p.handicap})` === state.tournamentBracketP2 || p.name === p2BaseName)
        );
        if (foundP1 && foundP2) {
            return {
                bracketScore1: Number(foundP1.score) || 0,
                bracketScore2: Number(foundP2.score) || 0
            };
        }
    }

    return { bracketScore1: result.score1, bracketScore2: result.score2 };
}

// =========================================================================
// 5. 경기 마지막 화면 자동 캡쳐 (PNG 다운로드), 경기 상태 초기화 및 결과 저장
// =========================================================================

function _sanitizeCaptureFilePart(str) {
    return String(str || '')
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
}

function captureAndDownloadFinalScoreboardScreen(resultObj, clubName, tableNo) {
    if (window.isSimulationMode) return Promise.resolve(false);

    const scoreModal = document.getElementById('scoreModal');
    if (!scoreModal || scoreModal.style.display === 'none') {
        return Promise.resolve(false);
    }

    // 캡쳐 전 최종 점수·순위 배지가 점수판 화면에 반영되도록 1회 갱신
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }

    const targetEl = scoreModal.querySelector('.pro-sb-shell') || document.getElementById('sbPlayersGrid') || scoreModal;
    if (!targetEl || typeof html2canvas !== 'function') {
        return Promise.resolve(false);
    }

    // 캡쳐 순간 방해가 되는 인라인 알림/드로어 임시 숨김
    const hiddenTemp = [];
    ['sbDrawerOverlay', 'sbCloseConfirmOverlay', 'proStartRequiredNotice', 'proWrongTurnNotice'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.style.display !== 'none') {
            hiddenTemp.push({ el, prev: el.style.display });
            el.style.display = 'none';
        }
    });

    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const dateStamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    const clubPart = _sanitizeCaptureFilePart(clubName || '대회');
    const tablePart = tableNo ? `${tableNo}번대` : '점수판';
    const p1Part = _sanitizeCaptureFilePart(resultObj?.p1Name || '선수1');
    const p2Part = _sanitizeCaptureFilePart(resultObj?.p2Name || '선수2');
    const filename = `경기종료화면_${clubPart}_${tablePart}_${p1Part}_vs_${p2Part}_${dateStamp}.png`;

    const capturePromise = new Promise((resolve) => {
        requestAnimationFrame(() => {
            html2canvas(targetEl, {
                backgroundColor: '#0b0e14',
                scale: Math.min(2, window.devicePixelRatio || 1.5),
                useCORS: true,
                logging: false
            }).then((canvas) => {
                try {
                    if (canvas.toBlob) {
                        canvas.toBlob((blob) => {
                            if (blob) {
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = filename;
                                document.body.appendChild(a);
                                a.click();
                                a.remove();
                                setTimeout(() => URL.revokeObjectURL(url), 4000);
                            }
                            resolve(true);
                        }, 'image/png');
                    } else {
                        const dataUrl = canvas.toDataURL('image/png');
                        const a = document.createElement('a');
                        a.href = dataUrl;
                        a.download = filename;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        resolve(true);
                    }
                } catch (err) {
                    console.warn('마지막 화면 이미지 저장 실패:', err);
                    resolve(false);
                }
            }).catch((err) => {
                console.warn('html2canvas 캡쳐 실패:', err);
                resolve(false);
            }).finally(() => {
                hiddenTemp.forEach(({ el, prev }) => {
                    el.style.display = prev;
                });
            });
        });
    });

    // 네트워크/렌더링 지연으로 경기 저장이 막히지 않도록 최대 3초 타임아웃 보장
    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(false), 3000));
    return Promise.race([capturePromise, timeoutPromise]);
}

// 점수판 UI의 상태를 초기 게임 시작 대기 화면으로 초기화하여 모달을 유지합니다.
function resetMatchStateForNextGame() {
    sbState.matchFinished = false;
    sbState.isMatchStarted = false;
    sbState.bankingCompleted = false;
    sbState.openingTouchDone = false;
    sbState.inning = 1;
    sbState.turn = 1;
    sbState.openingTurn = 1;
    sbState.actionHistory = [];
    sbState.inningHistoryStack = [];
    proMatchElapsedSeconds = 0;
    sbState.limitReached = false;
    sbState.__lets2ExtraPlayed = false; // 후구는 경기마다 1회 (다음 경기로 이월 금지)
    sbState.extraInningPlayed = false;
    sbState.matchSessionId = '';
    sbState.bothLimitsIgnored = false; // 동시 제한 계속진행 상태가 다음 경기로 넘어가지 않게 초기화 (2026-12-29)
    sbState.bothLimitsIgnoredUntilInning = 0;

    const customCfg = typeof getActiveCustomRuleConfig === 'function' ? getActiveCustomRuleConfig() : null;
    if (Array.isArray(sbState.players)) {
        sbState.players.forEach((p) => {
            p.score = 0;
            p.inningsCount = 0;
            p.currentInningRun = 0;
            p.highRun = 0;
            p.history = [];
            p.finishing = false;
            p.cushionsMade = 0;
            p.cushionStartInning = 0;
            p.warnedLast10 = false; // 새 경기에서는 마지막 10점 경고를 다시 받을 수 있게 초기화
            p.rank = 0;
            p.elapsedSeconds = 0;
            p.timeExtensionsRemaining = (typeof normalizeShotClockExtensionConfig === 'function') ? normalizeShotClockExtensionConfig(customCfg).count : 2;
            delete p.bracketSlot;
        });
    }

    if (typeof enforceMultiPlayerBallOrder === 'function') {
        enforceMultiPlayerBallOrder();
    }

    // 2인전·팀전에서 이전 경기 공 색상 교대 상태가 남아 있더라도 흰색 공 선수가 선공이 되도록 턴 정렬
    if (Array.isArray(sbState.players) && sbState.players.length > 0) {
        const isMultiIndiv = (typeof isMultiIndividualGame === 'function') && isMultiIndividualGame();
        const whiteIdx = !isMultiIndiv ? sbState.players.findIndex(p => p && p.ball === 'white') : 0;
        const starterTurn = whiteIdx >= 0 ? (whiteIdx + 1) : 1;
        sbState.turn = starterTurn;
        sbState.openingTurn = starterTurn;
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx + 1 === starterTurn) ? 1 : 0;
        });
    }

    // 연결된 대진표 인덱스 및 슬롯 정보 초기화 (다음 경기는 일반 공식/친선전으로 전환됨)
    currentRIdx = null;
    currentMIdx = null;
    sbState.isTournamentTableMatch = false;
    sbState.tournamentRoundLabel = '';
    sbState.tournamentClubName = '';
    sbState.tournamentBracketP1 = '';
    sbState.tournamentBracketP2 = '';

    const anyGuest = Array.isArray(sbState.players) && sbState.players.some(pl => Boolean(pl && pl.isGuest));
    sbState.matchType = anyGuest ? 'friendly' : 'official';

    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}
