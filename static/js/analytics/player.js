// static/js/analytics/player.js
// [분할] 원본: static/js/analytics.js (L1–L174) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: state + open/close player analytics

// static/js/analytics.js
// 데이터 시각화 및 경기력 분석 모달(고유번호 player_id 통합 집계 · 이름 변경 이력 표시), 경기 시간·이닝 템포 통계, 5경기 이동평균(MA5)·통산기준선·기복·연승 에버리지 추이 대시보드, 플레이 스타일 및 경기 핵심 한줄 요약, 2인전·다인전(3·4인전) 순위 통계 분리, 일반 공식전(official) vs 대회전(tournament) 비교 요약, 1:1 상대 전적(Head-to-Head) 비교, 수지 승급/원복 및 승급 이력 초기화, SVG 차트 렌더링, 이미지 다운로드 전담 모듈

let currentAnalyticsPlayer = '';
let currentAnalyticsPlayerId = null;
let currentAnalyticsClub = '광주당구모임';
let currentAnalyticsCandidates = null;
let currentAnalyticsLimit = 15;

let currentH2HP1 = '';
let currentH2HP2 = '';
let currentH2HClub = '광주당구모임';

function escapeAnalyticsJs(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function _canPromoteInClub(clubName) {
    if (typeof currentUserRole === 'undefined') return false;
    if (currentUserRole === 'admin') return true;
    if (currentUserRole === 'club_admin') {
        return Boolean(assignedClubName && clubName && String(clubName).trim() === String(assignedClubName).trim());
    }
    return false;
}

function formatAnalyticsDuration(totalSeconds) {
    const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (sec <= 0) return '-';
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const remSec = sec % 60;
    if (hrs > 0) {
        return mins > 0 ? `${hrs}시간 ${mins}분` : `${hrs}시간`;
    }
    if (mins > 0) {
        return remSec > 0 ? `${mins}분 ${remSec}초` : `${mins}분`;
    }
    return `${remSec}초`;
}

// =========================================================================
// 1. 개인 경기력 분석 모달 관리
// =========================================================================

function ensureAnalyticsModal() {
    if (document.getElementById('analyticsModalOverlay')) return;
    const modalHtml = `
    <div id="analyticsModalOverlay" class="overlay" style="display:none; z-index:3000; align-items:center; justify-content:center;">
        <div class="modal-container" style="max-width:880px; width:95%; max-height:90vh; overflow-y:auto; background:#181c20; border:2px solid var(--accent); color:#fff; border-radius:12px; padding:20px; box-shadow:0 10px 30px rgba(0,0,0,0.8);">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:12px; margin-bottom:15px; flex-wrap:wrap; gap:8px;">
                <h3 id="anModalTitle" style="color:var(--accent); margin:0; font-size:1.25em;">📊 광주당구모임 상세 전적 & 경기력 분석</h3>
                <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <label style="font-size:0.85em; color:#aaa; display:flex; align-items:center; gap:5px;">
                        <span>분석 경기수:</span>
                        <select id="selAnalyticsLimit" onchange="changeAnalyticsLimit(this.value)" style="background:#202428; color:#fff; border:1px solid var(--accent); border-radius:4px; padding:4px 8px; font-size:0.85em; font-weight:bold; cursor:pointer;">
                            <option value="15" selected>최근 15G</option>
                            <option value="30">최근 30G</option>
                            <option value="60">최근 60G</option>
                            <option value="100">최근 100G</option>
                            <option value="0">전체</option>
                        </select>
                    </label>
                    <button type="button" id="btnDownloadAnalytics" onclick="downloadAnalyticsImage()" style="background:#00e676; color:#000; font-weight:bold; padding:6px 14px; border-radius:6px; border:none; cursor:pointer; font-size:0.9em; box-shadow:0 2px 8px rgba(0,230,118,0.3);">
                        💾 분석표 이미지 다운로드
                    </button>
                    <button type="button" class="btn-danger" onclick="closeAnalyticsModal()" style="padding:6px 12px; font-weight:bold; border-radius:6px; cursor:pointer;">✕ 닫기</button>
                </div>
            </div>
            <div id="anModalContent">
                <p style="text-align:center; color:#aaa; padding:20px;">분석 데이터를 불러오는 중...</p>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    document.getElementById('analyticsModalOverlay').addEventListener('click', function(e) {
        if (e.target.id === 'analyticsModalOverlay') {
            closeAnalyticsModal();
        }
    });
}

function closeAnalyticsModal() {
    const overlay = document.getElementById('analyticsModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function openMatchAnalytics(h, clubName) {
    const useWinner = Boolean(h.winner && h.winner !== '무승부');
    const primaryName = useWinner ? h.winner : h.p1_name;
    const primaryId = useWinner ? (h.winner_id ?? null) : (h.p1_id ?? null);
    openPlayerAnalytics(primaryName, clubName, [h.p1_name, h.p2_name], undefined, primaryId);
}

function openPlayerAnalytics(playerName, clubName, candidates, limit, playerId) {
    ensureAnalyticsModal();
    const safeClub = (clubName && clubName !== 'undefined') ? clubName : '';
    const isSamePlayer = (playerName === currentAnalyticsPlayer);

    currentAnalyticsPlayer = playerName;
    currentAnalyticsClub = safeClub || '광주당구모임';
    if (playerId !== undefined) {
        currentAnalyticsPlayerId = (playerId !== null && playerId !== '') ? playerId : null;
    } else if (!isSamePlayer) {
        currentAnalyticsPlayerId = null;
    }
    if (candidates !== undefined) {
        currentAnalyticsCandidates = candidates;
    }
    if (limit !== undefined && limit !== null) {
        currentAnalyticsLimit = parseInt(limit, 10) || 0;
    }

    const selLimit = document.getElementById('selAnalyticsLimit');
    if (selLimit) {
        selLimit.value = String(currentAnalyticsLimit);
    }

    const overlay = document.getElementById('analyticsModalOverlay');
    const titleEl = document.getElementById('anModalTitle');
    const contentEl = document.getElementById('anModalContent');

    const limitLabel = currentAnalyticsLimit > 0 ? `최근 ${currentAnalyticsLimit}G` : '전체';
    titleEl.innerText = `📊 [${playerName}] 상세 전적 및 경기력 분석 (${limitLabel})`;
    contentEl.innerHTML = `<p style="text-align:center; color:#aaa; padding:25px;">'${escapeHtml(playerName)}' 선수의 경기 기록(${limitLabel})을 분석하고 있습니다...</p>`;
    overlay.style.display = 'flex';

    const pidParam = (currentAnalyticsPlayerId !== null && currentAnalyticsPlayerId !== undefined)
        ? `&player_id=${encodeURIComponent(currentAnalyticsPlayerId)}`
        : '';

    fetch(`/api/players/analytics/${encodeURIComponent(playerName)}?club_name=${encodeURIComponent(safeClub)}&limit=${currentAnalyticsLimit}${pidParam}`)
        .then(res => {
            if (!res.ok) {
                throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
            }
            const contentType = res.headers.get('content-type');
            if (!contentType || !contentType.includes('application/json')) {
                throw new Error('서버에서 올바른 JSON 데이터를 반환하지 않았습니다.');
            }
            return res.json();
        })
        .then(data => {
            if (data && data.player_name) {
                currentAnalyticsPlayer = data.player_name;
                titleEl.innerText = `📊 [${data.player_name}] 상세 전적 및 경기력 분석 (${limitLabel})`;
            }
            if (data && data.player_id !== undefined && data.player_id !== null) {
                currentAnalyticsPlayerId = data.player_id;
            }
            renderAnalyticsModalContent(data, safeClub, currentAnalyticsCandidates);
        })
        .catch(err => {
            contentEl.innerHTML = `<p style="color:#ff5252; text-align:center; padding:20px;">데이터 분석 로드 실패: ${escapeHtml(err.message)}</p>`;
        });
}

function changeAnalyticsLimit(limitVal) {
    currentAnalyticsLimit = parseInt(limitVal, 10);
    if (isNaN(currentAnalyticsLimit) || currentAnalyticsLimit < 0) {
        currentAnalyticsLimit = 0;
    }
    if (currentAnalyticsPlayer) {
        openPlayerAnalytics(
            currentAnalyticsPlayer,
            currentAnalyticsClub,
            currentAnalyticsCandidates,
            currentAnalyticsLimit,
            currentAnalyticsPlayerId
        );
    }
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.formatAnalyticsDuration = formatAnalyticsDuration;
window.openPlayerAnalytics = openPlayerAnalytics;
window.openMatchAnalytics = openMatchAnalytics;
window.closeAnalyticsModal = closeAnalyticsModal;
window.changeAnalyticsLimit = changeAnalyticsLimit;
