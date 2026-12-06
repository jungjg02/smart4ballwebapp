// static/js/analytics/promotion.js
// [분할] 원본: static/js/analytics.js (L175–L323) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: handicap promotion requests

// 수지 승급 즉시 승인 요청 함수 (시스템 관리자 또는 해당 동호회 운영자)
function requestHandicapPromotion(playerName, clubName, points, targetHandicap, playerId = null) {
    if (!_canPromoteInClub(clubName)) return;

    let confirmMsg = '';
    if (targetHandicap) {
        confirmMsg = `'${playerName}' 선수의 수지를 [${targetHandicap}점]으로 승급 승인하시겠습니까?\n\n승급 이력이 영구 기록되며, 선수 데이터베이스에 즉시 반영됩니다.`;
    } else {
        confirmMsg = `'${playerName}' 선수의 수지를 [+${points}점] 승급 승인하시겠습니까?\n\n승급 이력이 영구 기록되며, 선수 데이터베이스에 즉시 반영됩니다.`;
    }

    if (!confirm(confirmMsg)) return;

    fetch('/api/players/promote', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            player_id: playerId,
            player_name: playerName,
            club_name: clubName,
            points: points,
            target_handicap: targetHandicap,
            reason: `${currentAnalyticsLimit > 0 ? '최근 ' + currentAnalyticsLimit + 'G' : '전체'} 전적 분석 기반 승급 승인`
        })
    })
    .then(res => {
        if (!res.ok) {
            throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
        }
        return res.json();
    })
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '승급 처리가 완료되었습니다.');
            if (typeof loadClubsAndPlayers === 'function') {
                loadClubsAndPlayers();
            }
            const resolvedPid = data.player_id ?? playerId;
            const anOverlay = document.getElementById('analyticsModalOverlay');
            if (anOverlay && anOverlay.style.display === 'flex') {
                openPlayerAnalytics(playerName, clubName, currentAnalyticsCandidates, currentAnalyticsLimit, resolvedPid);
            }
            const hcOverlay = document.getElementById('handicapHistoryModalOverlay');
            if (hcOverlay && hcOverlay.style.display === 'flex' && typeof openHandicapHistoryModal === 'function') {
                openHandicapHistoryModal(playerName, clubName, resolvedPid);
            }
        } else {
            alert('승급 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        console.error(err);
        alert('서버 통신 중 오류가 발생했습니다: ' + err.message);
    });
}

// 수지 승급 취소 (원복) 요청 함수 (시스템 관리자 또는 해당 동호회 운영자)
function revertHandicapPromotion(playerName, clubName, playerId = null) {
    if (!_canPromoteInClub(clubName)) return;

    if (!confirm(`'${playerName}' 선수의 가장 최근 승급 기록을 취소하고 이전 수지로 원복하시겠습니까?\n\n선수의 현재 수지가 이전 상태로 복구되며, 취소 이력이 기록됩니다.`)) {
        return;
    }

    fetch('/api/players/revert_handicap', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            player_id: playerId,
            player_name: playerName,
            club_name: clubName
        })
    })
    .then(res => {
        if (!res.ok) {
            throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
        }
        return res.json();
    })
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '승급 취소(원복) 처리가 완료되었습니다.');
            if (typeof loadClubsAndPlayers === 'function') {
                loadClubsAndPlayers();
            }
            const resolvedPid = data.player_id ?? playerId;
            const anOverlay = document.getElementById('analyticsModalOverlay');
            if (anOverlay && anOverlay.style.display === 'flex') {
                openPlayerAnalytics(playerName, clubName, currentAnalyticsCandidates, currentAnalyticsLimit, resolvedPid);
            }
            const hcOverlay = document.getElementById('handicapHistoryModalOverlay');
            if (hcOverlay && hcOverlay.style.display === 'flex' && typeof openHandicapHistoryModal === 'function') {
                openHandicapHistoryModal(playerName, clubName, resolvedPid);
            }
        } else {
            alert('승급 취소 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        console.error(err);
        alert('서버 통신 중 오류가 발생했습니다: ' + err.message);
    });
}

// 수지 승급 및 변경 이력 전체 초기화 함수 (시스템 관리자 또는 해당 동호회 운영자)
function clearPlayerHandicapHistory(playerName, clubName, playerId = null) {
    if (!_canPromoteInClub(clubName)) return;

    if (!confirm(`🚨 경고: '${playerName}' 선수의 모든 승급 및 수지 변경 이력을 완전히 초기화(삭제)하시겠습니까?\n(※ 이름 변경 이력은 고유번호 추적을 위해 보존됩니다.)\n\n이 작업은 되돌릴 수 없습니다.`)) return;

    fetch('/api/players/clear_handicap_history', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            player_id: playerId,
            player_name: playerName,
            club_name: clubName
        })
    })
    .then(res => {
        if (!res.ok) {
            throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
        }
        return res.json();
    })
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '이력이 초기화되었습니다.');
            if (typeof loadClubsAndPlayers === 'function') {
                loadClubsAndPlayers();
            }
            const anOverlay = document.getElementById('analyticsModalOverlay');
            if (anOverlay && anOverlay.style.display === 'flex') {
                openPlayerAnalytics(playerName, clubName, currentAnalyticsCandidates, currentAnalyticsLimit, playerId);
            }
            const hcOverlay = document.getElementById('handicapHistoryModalOverlay');
            if (hcOverlay && hcOverlay.style.display === 'flex' && typeof openHandicapHistoryModal === 'function') {
                openHandicapHistoryModal(playerName, clubName, playerId);
            }
        } else {
            alert('초기화 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        console.error(err);
        alert('서버 통신 중 오류가 발생했습니다: ' + err.message);
    });
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.requestHandicapPromotion = requestHandicapPromotion;
window.revertHandicapPromotion = revertHandicapPromotion;
window.clearPlayerHandicapHistory = clearPlayerHandicapHistory;
