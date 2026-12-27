// static/js/scoreboard/ui/sync.js
// [분할] 원본: static/js/scoreboard_engine_ui.js (L1–L49, L730–L857) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: clock-button UI + rule title + remote-adjust sync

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
    if (playerCount >= 5) return `4구 ${playerCount}인`;
    if (rule === '4p_3ball_1cushion' || playerCount === 4) return '4구 4인';
    if (rule === '3p_4ball_1cushion' || playerCount === 3) return '4구 3인';
    return '4구 2인';
}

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
        // 보정분은 득점이 아니므로 adjust로 표시해 연속득점·하이런 계산에서 제외한다.
        pl.history.push({ type: 'adjust', val: delta });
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

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.syncProClockButtonUI = syncProClockButtonUI;
window.getShortRuleTitle = getShortRuleTitle;
window.applyRemoteAdjustSync = applyRemoteAdjustSync;
