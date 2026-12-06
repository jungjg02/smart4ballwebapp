// static/js/scoreboard/modals/seat-close.js
// [분할] 원본: static/js/scoreboard_ui_modals.js (L379–L609) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: seat/ball swap + close confirm

// =========================================================================
// 2. 선수 자리 교대 및 공 색상 교대 (경기 시작 전만 허용, 시작 후 잠금)
// =========================================================================

function swapProSingleSeat(playerIdx) {
    if (sbState && (sbState.isMatchStarted || sbState.bankingCompleted || proMatchElapsedSeconds > 0)) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('🔒 경기 시작 후에는 자리를 변경할 수 없습니다.', 2200);
        }
        if (typeof speak === 'function') speak('경기 시작 후에는 자리를 변경할 수 없습니다.');
        return;
    }

    if (!sbState.players || sbState.players.length < 2) return;
    const len = sbState.players.length;
    if (playerIdx < 0 || playerIdx >= len) return;

    const targetIdx = (playerIdx + 1) % len;
    const pA = sbState.players[playerIdx];
    const pB = sbState.players[targetIdx];

    sbState.players[playerIdx] = pB;
    sbState.players[targetIdx] = pA;
    sbState.players.forEach((p, idx) => { p.originalIndex = idx; });

    const numA = playerIdx + 1;
    const numB = targetIdx + 1;
    if (sbState.turn === numA) sbState.turn = numB;
    else if (sbState.turn === numB) sbState.turn = numA;

    if (typeof enforceMultiPlayerBallOrder === 'function') {
        enforceMultiPlayerBallOrder();
    }

    if (activeClubContext && typeof saveLastPlayedPlayersForClub === 'function') {
        saveLastPlayedPlayersForClub(activeClubContext, activeTableNoContext, sbState.players);
    }

    if (typeof recordAction === 'function') {
        recordAction(`자리 교대 (${pA.name} ↔ ${pB.name})`);
    }
    if (typeof speak === 'function') {
        speak(`${pA.name}, ${pB.name} 자리 교대`);
    }
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}

function swapProPlayerSeats() {
    if (sbState && (sbState.isMatchStarted || sbState.bankingCompleted || proMatchElapsedSeconds > 0)) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('🔒 경기 시작 후에는 자리를 변경할 수 없습니다.', 2200);
        }
        if (typeof speak === 'function') speak('경기 시작 후에는 자리를 변경할 수 없습니다.');
        return;
    }

    if (!sbState.players || sbState.players.length < 2) return;

    if (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4) {
        const p0 = sbState.players[0], p1 = sbState.players[1], p2 = sbState.players[2], p3 = sbState.players[3];
        sbState.players = [p1, p0, p3, p2];
        sbState.players.forEach((p, idx) => { p.originalIndex = idx; });
        const turnMap = { 1: 2, 2: 1, 3: 4, 4: 3 };
        sbState.turn = turnMap[sbState.turn] || 1;
    } else if (sbState.players.length === 2) {
        const temp = sbState.players[0];
        sbState.players[0] = sbState.players[1];
        sbState.players[1] = temp;
        sbState.players.forEach((p, idx) => { p.originalIndex = idx; });
        sbState.turn = sbState.turn === 1 ? 2 : 1;
    } else {
        const first = sbState.players.shift();
        sbState.players.push(first);
        sbState.players.forEach((p, idx) => { p.originalIndex = idx; });
        sbState.turn = sbState.turn === 1 ? sbState.players.length : (sbState.turn - 1);
        if (typeof enforceMultiPlayerBallOrder === 'function') {
            enforceMultiPlayerBallOrder();
        }
    }

    if (!sbState.isMatchStarted) {
        const whiteIdx = sbState.players.findIndex(p => p && p.ball === 'white');
        if (whiteIdx >= 0) {
            sbState.turn = whiteIdx + 1;
            sbState.openingTurn = whiteIdx + 1;
        } else {
            sbState.openingTurn = sbState.turn;
        }
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx + 1 === sbState.turn) ? 1 : 0;
        });
    }

    if (activeClubContext && typeof saveLastPlayedPlayersForClub === 'function') {
        saveLastPlayedPlayersForClub(activeClubContext, activeTableNoContext, sbState.players);
    }

    if (typeof recordAction === 'function') {
        recordAction('선수 좌·우 자리 교대');
    }
    if (typeof speak === 'function') {
        speak('선수 자리를 교대했습니다.');
    }
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}

function swapProPlayerBalls() {
    if (sbState && (sbState.isMatchStarted || sbState.bankingCompleted || proMatchElapsedSeconds > 0)) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('🔒 경기 시작 후에는 공 색상을 변경할 수 없습니다.', 2200);
        }
        if (typeof speak === 'function') speak('경기 시작 후에는 공 색상을 변경할 수 없습니다.');
        return;
    }

    if (!sbState.players || sbState.players.length < 2) return;

    if (typeof isMultiIndividualGame === 'function' && isMultiIndividualGame()) {
        if (typeof enforceMultiPlayerBallOrder === 'function') {
            enforceMultiPlayerBallOrder();
        }
        if (typeof updateScoreboardUI === 'function') {
            updateScoreboardUI();
        }
        const isOdd = (sbState.players.length % 2 === 1);
        if (isOdd) {
            if (typeof showInlineScoreboardNotice === 'function') {
                showInlineScoreboardNotice('<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 홀수 인원은 <strong>매 이닝마다 흰공 ↔ 노랑 교대</strong>', 2400);
            }
            if (typeof speak === 'function') speak('홀수 인원 경기는 매 이닝마다 본인 공 색상이 흰공과 노란공으로 교대됩니다.');
        } else {
            if (typeof showInlineScoreboardNotice === 'function') {
                showInlineScoreboardNotice('<img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> 4인전은 <strong>초구 흰공 → 노랑 → 흰공 → 노랑</strong> 고정', 2400);
            }
            if (typeof speak === 'function') speak('4인 경기는 초구 흰공, 다음 노랑 순서가 고정되어 있습니다.');
        }
        return;
    }

    if (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4) {
        const nextBallA = sbState.players[0].ball === 'white' ? 'yellow' : 'white';
        const nextBallB = nextBallA === 'white' ? 'yellow' : 'white';
        sbState.players[0].ball = nextBallA;
        sbState.players[2].ball = nextBallA;
        sbState.players[1].ball = nextBallB;
        sbState.players[3].ball = nextBallB;
    } else {
        const b0 = sbState.players[0].ball;
        sbState.players[0].ball = sbState.players[1].ball;
        sbState.players[1].ball = b0;
    }

    // 흰색 공 선수가 항상 1이닝 선공이 되도록 턴 및 선공 기록 동기화
    const whiteIdx = sbState.players.findIndex(p => p && p.ball === 'white');
    if (whiteIdx >= 0) {
        sbState.turn = whiteIdx + 1;
        sbState.openingTurn = whiteIdx + 1;
        sbState.players.forEach((p, idx) => {
            p.inningsCount = (idx === whiteIdx) ? 1 : 0;
        });
    }

    const whitePlayer = whiteIdx >= 0 ? sbState.players[whiteIdx] : sbState.players[0];
    if (typeof recordAction === 'function') {
        recordAction(`공 색상 교대 (${whitePlayer.name}: 흰공·선공)`);
    }
    if (typeof speak === 'function') {
        speak(`${whitePlayer.name} 선수 흰공 선공`);
    }
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}

// =========================================================================
// 3. 전체화면·주소창 숨김 상태를 유지하는 점수판 내부 닫기 확인 모달 제어
// =========================================================================

function confirmCloseScoreboard() {
    const drawerOverlay = document.getElementById('sbDrawerOverlay');
    if (drawerOverlay) drawerOverlay.style.display = 'none';

    const confirmOverlay = document.getElementById('sbCloseConfirmOverlay');
    if (confirmOverlay) {
        confirmOverlay.style.display = 'flex';
        return;
    }

    if (confirm('점수판을 닫으시겠습니까?\n(저장하지 않고 닫으면 관제센터에서 진행 중 상태가 종료됩니다.)')) {
        if (typeof closeScoreboard === 'function') closeScoreboard();
    } else if (typeof enterFullscreen === 'function') {
        enterFullscreen();
    }
}

function cancelCloseScoreboardConfirm() {
    const confirmOverlay = document.getElementById('sbCloseConfirmOverlay');
    if (confirmOverlay) confirmOverlay.style.display = 'none';

    if (typeof enterFullscreen === 'function') {
        enterFullscreen();
    } else if (typeof enterScoreboardFullscreen === 'function') {
        enterScoreboardFullscreen();
    }
}

function proceedCloseScoreboardConfirm() {
    const confirmOverlay = document.getElementById('sbCloseConfirmOverlay');
    if (confirmOverlay) confirmOverlay.style.display = 'none';
    if (typeof closeScoreboard === 'function') {
        closeScoreboard();
    }
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.swapProSingleSeat = swapProSingleSeat;
window.swapProPlayerSeats = swapProPlayerSeats;
window.swapProPlayerBalls = swapProPlayerBalls;
window.confirmCloseScoreboard = confirmCloseScoreboard;
window.cancelCloseScoreboardConfirm = cancelCloseScoreboardConfirm;
window.proceedCloseScoreboardConfirm = proceedCloseScoreboardConfirm;
