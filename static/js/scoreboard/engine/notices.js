// static/js/scoreboard/engine/notices.js
// [분할] 원본: static/js/scoreboard_engine_core.js (L374–L489) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: notices + fullscreen open/close wrappers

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
    // 정상 제스처 경로: 의도적 종료·복원 대기를 해제하고 즉시 진입한다.
    window.__sbFullscreenIntentionalExit = false;
    window.__sbPendingFullscreenRestore = false;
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
    window.__sbFullscreenIntentionalExit = true;
    window.__sbPendingFullscreenRestore = false;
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
