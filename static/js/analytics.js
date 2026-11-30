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
    contentEl.innerHTML = `<p style="text-align:center; color:#aaa; padding:25px;">'${playerName}' 선수의 경기 기록(${limitLabel})을 분석하고 있습니다...</p>`;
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
            contentEl.innerHTML = `<p style="color:#ff5252; text-align:center; padding:20px;">데이터 분석 로드 실패: ${err.message}</p>`;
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

function renderAnalyticsModalContent(data, clubName, candidates) {
    const container = document.getElementById('anModalContent');
    const resolvedClub = (data.club && data.club !== 'undefined') ? data.club : ((clubName && clubName !== 'undefined') ? clubName : (currentAnalyticsClub || ''));
    const safeClubJs = escapeAnalyticsJs(resolvedClub);
    const canPromote = _canPromoteInClub(resolvedClub);
    const pidVal = (data && data.player_id !== undefined && data.player_id !== null) ? data.player_id : null;
    const pidArg = pidVal !== null ? pidVal : 'null';

    const formerNames = Array.isArray(data?.former_names) ? data.former_names.filter(Boolean) : [];
    const formerTagHtml = formerNames.length > 0
        ? ` <span style="color:#a5b4fc; font-size:0.9em;">(구: ${formerNames.join(', ')})</span>`
        : '';

    const nameHistoryHtml = (Array.isArray(data?.name_history) && data.name_history.length > 0) ? `
        <div style="background:#1c212c; border:1px solid #3b4b68; border-radius:8px; padding:11px 13px; margin-bottom:15px;">
            <strong style="color:#93c5fd; font-size:0.9em; display:block; margin-bottom:6px;">🏷️ 이름 변경 이력 (고유번호 #${pidVal ?? '-'} · 개명 전/후 기록 통합 집계)</strong>
            <div style="max-height:110px; overflow-y:auto; font-size:0.83em;">
                ${data.name_history.map(nh => `
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:4px 6px; border-bottom:1px solid #283244;">
                        <span style="color:#94a3b8;">${nh.changed_at ? String(nh.changed_at).slice(0, 16) : ''}</span>
                        <span style="font-weight:bold; color:#e2e8f0;"><span style="color:#fca5a5;">${nh.old_name}</span> ➔ <span style="color:#00e676;">${nh.new_name}</span></span>
                        <span style="color:#888;">${nh.reason || '이름 변경'}</span>
                    </div>
                `).join('')}
            </div>
        </div>
    ` : '';

    if (!data || data.total_matches === 0) {
        container.innerHTML = `
            ${nameHistoryHtml}
            <div style="text-align:center; padding: 35px 15px;">
                <p style="font-size:1.1em; color:#ddd; margin-bottom:8px;">기록된 상세 경기 데이터가 없습니다.</p>
                <span style="font-size:0.85em; color:#888;">점수판에서 경기를 완료하면 매 이닝별 타점과 에버리지 추이가 자동으로 누적 집계됩니다.</span>
            </div>
        `;
        return;
    }

    const up = data.upgrade_evaluation || {};
    const sf = data.scoring_factors || {};
    const ps = data.play_style_summary || {};
    const pattern = data.inning_pattern || {};
    const dist = data.point_distribution || {};
    const mp = data.multi_player_stats || {};
    const mc = data.mode_comparison || {};
    const ds = data.duration_stats || {};
    const ts = data.trend_summary || {};
    const limitLabel = data.limit_label || (currentAnalyticsLimit > 0 ? `최근 ${currentAnalyticsLimit}G` : '전체');

    const nextHc = data.next_standard_handicap || (data.current_handicap + 50);
    const ptsToNext = data.points_to_next || (nextHc - data.current_handicap);
    const recStepText = data.recommended_step_text || '+30~50점';
    const safeDomId = String(data.player_name || '').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

    let switchTabsHtml = '';
    if (Array.isArray(candidates) && candidates.length >= 2) {
        const peerCandidate = candidates.find(c => c !== data.player_name && !formerNames.includes(c)) || candidates[1];
        const h2hBtnLabel = candidates.length >= 3 ? '⚔️ 1:1 맞대결 비교' : '⚔️ 맞대결 전적 비교';
        switchTabsHtml = `
            <div style="display:flex; gap:8px; margin-bottom:12px; background:#222; padding:6px 10px; border-radius:6px; justify-content:center; align-items:center; flex-wrap:wrap;">
                <span style="font-size:0.85em; color:#aaa;">${candidates.length >= 3 ? `참가자 전환 (${candidates.length}인전):` : '선수 전환:'}</span>
                ${candidates.map((name, idx) => {
                    const isActive = (name === data.player_name || formerNames.includes(name));
                    return `
                        <button onclick="openPlayerAnalytics('${escapeAnalyticsJs(name)}', '${safeClubJs}', currentAnalyticsCandidates, ${currentAnalyticsLimit}, null)" 
                                style="padding:4px 10px; font-size:0.85em; font-weight:bold; border-radius:4px; border:none; cursor:pointer; ${isActive ? 'background:var(--accent); color:#000;' : 'background:#333; color:#fff;'}">
                            ${candidates.length >= 3 ? `${idx + 1}위 ` : ''}${name}
                        </button>
                    `;
                }).join('')}
                <button onclick="openHeadToHeadModal('${escapeAnalyticsJs(data.player_name)}', '${escapeAnalyticsJs(peerCandidate)}', '${safeClubJs}', ${pidArg}, null)" 
                        style="background:#f59e0b; color:#000; font-weight:bold; border:none; padding:4px 10px; font-size:0.85em; border-radius:4px; cursor:pointer; margin-left:6px;">
                    ${h2hBtnLabel}
                </button>
            </div>
        `;
    }

    // 경기 시간 및 이닝당 템포 통계 대시보드 카드
    const recordedDurationCnt = Number(ds.recorded_matches) || 0;
    const durationStatsCardHtml = recordedDurationCnt > 0 ? `
        <div style="background:#111720; border:1.5px solid #0284c7; border-radius:9px; padding:11px 14px; margin-bottom:15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:9px; border-bottom:1px solid #243040; padding-bottom:6px;">
                <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <strong style="color:#38bdf8; font-size:0.93em;">⏱️ 경기 시간 및 이닝당 템포 통계</strong>
                    <span style="background:rgba(56,189,248,0.16); color:#7dd3fc; border:1px solid #38bdf8; font-size:0.75em; font-weight:bold; padding:1px 7px; border-radius:10px;">
                        ${ds.tempo_label || '⚖️ 표준 템포'}
                    </span>
                </div>
                <span style="font-size:0.78em; color:#94a3b8;">
                    실측 ${recordedDurationCnt}경기 기준 · 누적 플레이 <strong style="color:#e2e8f0;">${formatAnalyticsDuration(ds.total_seconds)}</strong>
                </span>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap:8px; text-align:center;">
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">평균 경기 시간</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#38bdf8; margin-top:2px;">${formatAnalyticsDuration(ds.avg_match_seconds)}</div>
                </div>
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">이닝당 평균 템포</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#00e676; margin-top:2px;">${formatAnalyticsDuration(ds.avg_inning_seconds)} / 이닝</div>
                </div>
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">최단 승리 시간</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#ffeb3b; margin-top:2px;">${formatAnalyticsDuration(ds.fastest_win_seconds)}</div>
                </div>
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">최장 경기 시간</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#fda4af; margin-top:2px;">${formatAnalyticsDuration(ds.longest_match_seconds)}</div>
                </div>
            </div>
        </div>
    ` : `
        <div style="background:#141920; border:1px dashed #334155; border-radius:8px; padding:8px 12px; margin-bottom:15px; font-size:0.8em; color:#94a3b8; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
            <span>⏱️ <strong style="color:#7dd3fc;">경기 시간·이닝 템포 통계</strong>: 새로 완료되는 경기부터 소요 시간과 이닝당 템포가 자동으로 누적 표시됩니다.</span>
            <span>실측 0경기</span>
        </div>
    `;

    // 에버리지 추이 대시보드 요약 스트립 (MA5 · 통산대비 증감 · 최고/최저 · 기복 · 연승)
    const avgDeltaVal = Number(ts.avg_delta_vs_overall) || 0;
    const avgDeltaColor = avgDeltaVal > 0 ? '#00e676' : (avgDeltaVal < 0 ? '#ff8a80' : '#94a3b8');
    const avgDeltaSign = avgDeltaVal > 0 ? '+' : '';
    const ma5LatestStr = Number(ts.ma5_latest ?? data.recent_avg ?? 0).toFixed(3);
    const bestAvgStr = Number(ts.best_match_avg ?? 0).toFixed(3);
    const worstAvgStr = Number(ts.worst_match_avg ?? 0).toFixed(3);
    const stdDevStr = Number(ts.avg_std_dev ?? 0).toFixed(3);
    const streakColor = (Number(ts.current_streak) || 0) > 0 ? '#00e676' : ((Number(ts.current_streak) || 0) < 0 ? '#ff8a80' : '#cbd5e1');

    const trendSummaryStripHtml = `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px; text-align:center;">
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">5G 이동평균 (MA5)</div>
                <div style="font-size:1.05em; font-weight:bold; color:#f59e0b; margin-top:2px;">${ma5LatestStr}</div>
                <div style="font-size:0.72em; color:${avgDeltaColor};">통산대비 ${avgDeltaSign}${avgDeltaVal.toFixed(3)}</div>
            </div>
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">구간 최고 / 최저 AVG</div>
                <div style="font-size:1.02em; font-weight:bold; color:#fff; margin-top:2px;">
                    <span style="color:#00e676;">${bestAvgStr}</span> / <span style="color:#fca5a5;">${worstAvgStr}</span>
                </div>
                <div style="font-size:0.72em; color:#888;">${limitLabel} 단경기 범위</div>
            </div>
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">경기력 기복 (안정성)</div>
                <div style="font-size:0.98em; font-weight:bold; color:#7dd3fc; margin-top:2px;">${ts.consistency_label || '표본 부족'}</div>
                <div style="font-size:0.72em; color:#888;">표준편차 ±${stdDevStr}</div>
            </div>
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">현재 흐름 / 최다 연승</div>
                <div style="font-size:0.98em; font-weight:bold; color:${streakColor}; margin-top:2px;">${ts.current_streak_label || '-'}</div>
                <div style="font-size:0.72em; color:#ffeb3b;">구간 최다 ${ts.max_win_streak || 0}연승</div>
            </div>
        </div>
    `;

    let modeComparisonHtml = '';
    if (mc.official?.matches > 0 || mc.tournament?.matches > 0) {
        modeComparisonHtml = `
            <div style="background: #11151a; border: 1.5px solid #2d3748; border-radius: 9px; padding: 11px 14px; margin-bottom: 15px;">
                <div style="font-size:0.92em; font-weight:bold; color:#ffeb3b; margin-bottom:10px; border-bottom:1px solid #334155; padding-bottom:6px;">
                    📈 일반 공식전 vs 대진표 대회전 성적 비교 (전체 ${data.total_matches}전 기준)
                </div>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap:10px; text-align:center;">
                    <div style="background:#161f28; border:1px solid #38bdf8; border-radius:6px; padding:8px 6px;">
                        <div style="font-size:0.86em; color:#38bdf8; font-weight:bold; margin-bottom:6px;">🏆 일반 공식전 (${mc.official?.matches || 0}전)</div>
                        <div style="display:flex; justify-content:space-around; align-items:center;">
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">승률</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#00e676;">${mc.official?.win_rate || 0}%</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">에버리지</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#fff;">${mc.official?.avg || '0.000'}</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">최고HR</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#ff9800;">${mc.official?.max_hr || 0}</div>
                            </div>
                        </div>
                    </div>
                    <div style="background:#1e1a12; border:1px solid #f59e0b; border-radius:6px; padding:8px 6px;">
                        <div style="font-size:0.86em; color:#f59e0b; font-weight:bold; margin-bottom:6px;">🥇 대회전 (${mc.tournament?.matches || 0}전)</div>
                        <div style="display:flex; justify-content:space-around; align-items:center;">
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">대회 승률</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#00e676;">${mc.tournament?.win_rate || 0}%</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">에버리지</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#fff;">${mc.tournament?.avg || '0.000'}</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">우승</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#ffd700;">${(mc.tournament?.championships || 0) > 0 ? `${mc.tournament.championships}회` : '-'}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    const multiCount = Number(mp.multi_matches) || 0;
    const duelCount = Number(mp.duel_matches) || 0;
    const duelSubNoteHtml = multiCount > 0
        ? `<div style="color:#7dd3fc; font-size:0.74em; margin-top:2px;">1:1전 ${mp.duel_win_rate ?? data.win_rate}% (${mp.duel_wins ?? 0}승/${duelCount}전)</div>`
        : '';

    const multiStatsCardHtml = multiCount > 0 ? `
        <div style="background: rgba(168, 85, 247, 0.12); border: 1.5px solid #a855f7; border-radius: 9px; padding: 11px 14px; margin-bottom: 15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                <strong style="color:#d8b4fe; font-size:0.93em;">🎲 3·4인 개인전 순위 분포 및 다인전 성적 (총 ${multiCount}경기)</strong>
                <span style="font-size:0.8em; color:#cbd5e1;">다인전 평균 에버: <strong style="color:#38bdf8;">${mp.multi_avg || '0.000'}</strong> · 입상(1~2위)율: <strong style="color:#00e676;">${mp.podium_rate || 0}%</strong></span>
            </div>
            <div style="display:grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap:8px; text-align:center;">
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#ffd700; font-weight:bold;">👑 1위 (우승)</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#00e676; margin-top:2px;">${mp.rank_1 || 0}회</div>
                </div>
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#38bdf8; font-weight:bold;">🥈 2위</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#fff; margin-top:2px;">${mp.rank_2 || 0}회</div>
                </div>
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#cbd5e1; font-weight:bold;">🥉 3위</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#fff; margin-top:2px;">${mp.rank_3 || 0}회</div>
                </div>
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#94a3b8; font-weight:bold;">4위</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#94a3b8; margin-top:2px;">${mp.rank_4 || 0}회</div>
                </div>
            </div>
        </div>
    ` : '';

    const secondaryTagsHtml = (ps.secondary_tags || []).map(tag => `
        <span style="background:rgba(56,189,248,0.14); color:#7dd3fc; border:1px solid rgba(56,189,248,0.45); font-size:0.78em; font-weight:bold; padding:3px 8px; border-radius:12px;">
            ${tag}
        </span>
    `).join('');

    const playStyleCardHtml = ps.primary_badge ? `
        <div style="background: linear-gradient(135deg, rgba(168,85,247,0.16), rgba(56,189,248,0.12)); border: 1.5px solid #a855f7; border-radius: 10px; padding: 13px 16px; margin-bottom: 15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span style="background:#a855f7; color:#fff; font-size:0.75em; font-weight:bold; padding:2px 8px; border-radius:4px;">AI 이닝 스타일 진단</span>
                    <strong style="color:#f3e8ff; font-size:1.15em;">${ps.primary_badge}</strong>
                </div>
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    ${secondaryTagsHtml}
                </div>
            </div>
            <p style="margin: 4px 0 8px 0; font-size: 0.92em; color: #f1f5f9; line-height: 1.5;">
                ${ps.one_line_summary || ''}
            </p>
            <div style="background: rgba(15, 23, 42, 0.72); border-left: 3px solid #00e676; padding: 7px 11px; border-radius: 5px; font-size: 0.85em; color: #cbd5e1; line-height: 1.45;">
                <strong style="color:#00e676;">💡 원포인트 핵심 조언:</strong> ${ps.one_point_tip || ''}
            </div>
        </div>
    ` : '';

    const promotionControlsHtml = canPromote ? `
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:8px;">
            <button onclick="requestHandicapPromotion('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', null, ${nextHc}, ${pidArg})" 
                    style="background:#00e676; color:#000; font-weight:bold; border:none; padding:6px 12px; border-radius:5px; cursor:pointer; font-size:0.85em; box-shadow:0 2px 6px rgba(0,230,118,0.3);">
                🎯 다음 표준수지 (${nextHc}점 / +${ptsToNext}점) 원클릭 승급
            </button>
            <div style="display:flex; align-items:center; gap:4px; background:#181818; padding:3px 6px; border-radius:5px; border:1px solid #444;">
                <span style="font-size:0.8em; color:#aaa;">승점단위:</span>
                <select id="anPromoStepSelect_${safeDomId}" style="background:#222; color:#fff; border:1px solid #555; font-size:0.85em; padding:3px 6px; border-radius:4px;">
                    <option value="10">+10점</option>
                    <option value="20">+20점</option>
                    <option value="30">+30점</option>
                    <option value="50" selected>+50점</option>
                    <option value="100">+100점</option>
                    <option value="200">+200점</option>
                    <option value="300">+300점</option>
                    <option value="500">+500점</option>
                </select>
                <button onclick="requestHandicapPromotion('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', parseInt(document.getElementById('anPromoStepSelect_${safeDomId}').value, 10), null, ${pidArg})" 
                        style="background:#38bdf8; color:#000; font-weight:bold; border:none; padding:4px 9px; border-radius:4px; cursor:pointer; font-size:0.82em;">
                    승급 승인
                </button>
            </div>
        </div>
    ` : '';

    const manualPromotionSectionHtml = canPromote ? `
        <div style="margin-top:6px;">
            <span style="font-size:0.8em; color:#888;">수동 승급 처리:</span>
            ${promotionControlsHtml}
        </div>
    ` : '';

    let upgradeCardHtml = up.eligible
        ? `<div style="background: rgba(0, 230, 118, 0.15); border: 1.5px solid #00e676; border-radius: 8px; padding: 12px 16px; margin-bottom: 15px;">
             <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                 <div style="display:flex; align-items:center; gap:8px;">
                   <span style="font-size:1.4em;">🎖️</span>
                   <strong style="color:#00e676; font-size:1.15em;">${up.status_label || '수지 등업 적극 추천'}</strong>
                   <span style="background:#00e676; color:#000; font-size:0.75em; font-weight:bold; padding:2px 6px; border-radius:3px;">승급 권장</span>
                 </div>
             </div>
             <ul style="margin: 8px 0 0 18px; padding:0; font-size:0.88em; color:#ddd;">
               ${(up.reasons || []).map(r => `<li>${r}</li>`).join('')}
             </ul>
             <div style="margin-top:6px; font-size:0.9em; color:#fff;">
               ➔ 현재 수지(<strong>${data.current_handicap}점</strong>) 기준 <strong>${recStepText} 등업</strong>이 적정합니다.
             </div>
             ${promotionControlsHtml}
           </div>`
        : `<div style="background: rgba(255, 255, 255, 0.05); border: 1px solid #444; border-radius: 8px; padding: 12px 16px; margin-bottom: 15px;">
             <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                 <div style="display:flex; align-items:center; gap:8px;">
                   <span style="font-size:1.3em;">🎯</span>
                   <strong style="color:#bbb; font-size:1.05em;">${up.status_label || '현 수지 유지 적정'}</strong>
                 </div>
             </div>
             <p style="margin: 4px 0 0 0; font-size:0.85em; color:#aaa;">
               ${limitLabel} 공식전 승률 ${up.recent_win_rate}% / ${limitLabel} 에버리지 ${up.recent_avg}. 현재 수지(${data.current_handicap}점)에서 안정적인 경기력을 유지하고 있습니다.
             </p>
             ${manualPromotionSectionHtml}
           </div>`;

    let handicapHistoryHtml = '';
    if (data.handicap_history && data.handicap_history.length > 0) {
        const latestEntry = data.handicap_history[0];
        const canRevert = canPromote && latestEntry && latestEntry.points_added > 0 && !latestEntry.reason.includes('취소');

        const revertBtnHtml = canRevert
            ? `<button onclick="revertHandicapPromotion('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', ${pidArg})" style="background:#ff5252; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                 ↩️ 최근 승급 취소 (원복)
               </button>`
            : '';

        const clearBtnHtml = canPromote ? `
            <button onclick="clearPlayerHandicapHistory('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', ${pidArg})" style="background:#e11d48; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                🚨 이력 전체 초기화
            </button>
        ` : '';

        const historyAdminActionsHtml = canPromote
            ? `<div style="display:flex; gap:6px; align-items:center;">
                   ${revertBtnHtml}
                   ${clearBtnHtml}
               </div>`
            : '';

        handicapHistoryHtml = `
            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
                    <strong style="color:var(--accent); font-size:0.92em;">📜 수지(핸디캡) 승급 및 변경 이력</strong>
                    ${historyAdminActionsHtml}
                </div>
                <div style="max-height:120px; overflow-y:auto; font-size:0.84em;">
                    ${data.handicap_history.map(h => {
                        const isReverted = h.points_added < 0 || h.reason.includes('취소');
                        const pointsColor = isReverted ? '#ff5252' : '#38bdf8';
                        const pointsText = h.points_added > 0 ? `+${h.points_added}` : `${h.points_added}`;
                        const oldNameNote = (h.player_name && h.player_name !== data.player_name)
                            ? ` <span style="color:#a5b4fc; font-size:0.82em;">[당시: ${h.player_name}]</span>`
                            : '';

                        return `
                            <div style="display:flex; justify-content:space-between; padding:4px 6px; border-bottom:1px solid #282828;">
                                <span style="color:#aaa;">${h.promoted_at ? h.promoted_at.slice(0, 16) : ''}</span>
                                <span style="font-weight:bold; color:#fff;">${h.old_handicap}점 ➔ <span style="color:${isReverted ? '#ff9800' : '#00e676'};">${h.new_handicap}점</span> (<span style="color:${pointsColor};">${pointsText}</span>)${oldNameNote}</span>
                                <span style="color:#888;">${h.reason || '승급'}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    const trendlineSvg = generateTrendSvg(data.trend_data || [], data.overall_avg);
    const inningBarSvg = generateInningPatternSvg(pattern);
    const pointDonutSvg = generatePointDistSvg(dist);

    const matchRows = (data.trend_data || []).slice().reverse().map(m => {
        const isMultiRow = Boolean(
            m.is_multi ||
            (m.opponent && (m.opponent.includes('외 1명') || m.opponent.includes('외 2명') || m.opponent.includes('인 개인전')))
        );
        const resultColor = m.is_win ? '#00e676' : (isMultiRow ? '#38bdf8' : '#ff5252');
        const resultText = isMultiRow
            ? (m.is_win ? '👑 1위 (승)' : (m.rank ? `${m.rank}위` : '참여'))
            : (m.is_win ? '승리' : '패배');

        const isFriendly = m.match_type === 'friendly';
        const isTournament = m.match_type === 'tournament';
        const typeBadge = isFriendly
            ? `<span style="background:rgba(255,152,0,0.2); color:#ff9800; border:1px solid #ff9800; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">친선</span>`
            : (isTournament ? `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">대회</span>`
                            : `<span style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid #38bdf8; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">공식</span>`);
        const tRoundLabel = (isTournament && m.tournament_round) ? `<div style="font-size:0.72em; color:#fbbf24; margin-top:2px;">${m.tournament_round}</div>` : '';

        const multiTag = isMultiRow
            ? `<span style="background:rgba(168,85,247,0.2); color:#d8b4fe; border:1px solid #a855f7; font-size:0.72em; padding:1px 4px; border-radius:3px; font-weight:bold; margin-left:3px;">${m.player_count || 3}인</span>`
            : '';

        const oppIdArg = (m.opponent_id !== undefined && m.opponent_id !== null) ? m.opponent_id : 'null';
        const h2hBtnHtml = !isMultiRow
            ? `<button onclick="openHeadToHeadModal('${escapeAnalyticsJs(data.player_name)}', '${escapeAnalyticsJs(m.opponent)}', '${safeClubJs}', ${pidArg}, ${oppIdArg})" style="background:#f59e0b; color:#000; font-size:0.75em; border:none; padding:1px 5px; border-radius:3px; cursor:pointer; margin-left:4px;" title="맞대결 전적">⚔️</button>`
            : '';

        const recordedAliasNote = (m.my_recorded_name && m.my_recorded_name !== data.player_name)
            ? `<div style="font-size:0.74em; color:#a5b4fc; margin-top:2px;">[당시: ${m.my_recorded_name}]</div>`
            : '';

        const innsBadges = (m.innings_breakdown && m.innings_breakdown.length)
            ? m.innings_breakdown.map((p, pIdx) => {
                const isCushionInn = m.cushion_start > 0 && (pIdx + 1) >= m.cushion_start;
                return `
                <span style="display:inline-block; padding:1px 5px; margin:1px; background:${p >= 4 ? '#ff9800' : (p >= 2 ? '#2196F3' : (p === 1 ? '#333' : '#1e1e1e'))}; 
                             color:${p >= 4 ? '#000' : '#fff'}; border:${isCushionInn ? '1.5px solid #ff9800' : 'none'}; border-radius:3px; font-size:0.8em; font-weight:${p >= 2 ? 'bold' : 'normal'};"
                             title="${pIdx + 1}이닝${isCushionInn ? ' (마무리 쿠션 구간)' : ''}: ${p}점">
                    ${p}
                </span>`;
            }).join('')
            : '-';

        let cushionDetailText = '';
        if (m.cushion_start > 0) {
            let spent = Math.max(1, m.innings - m.cushion_start + 1);
            cushionDetailText = `<span style="font-size:0.75em; color:#ff9800; display:block;" title="${m.cushion_start}이닝 쿠션진입 ➔ ${spent}이닝 소요">🎯쿠션:${m.cushion_start}이닝(${spent}이닝 소요)</span>`;
        }
        const durationBadgeHtml = (Number(m.duration_seconds) || 0) > 0
            ? `<span style="font-size:0.73em; color:#7dd3fc; display:block;">⏱ ${formatAnalyticsDuration(m.duration_seconds)}</span>`
            : '';

        const highlightLineHtml = m.highlight_summary
            ? `<div style="margin-bottom:4px; color:#e2e8f0;"><strong style="color:#ffeb3b;">📝 경기 핵심 요약:</strong> ${m.highlight_summary}</div>`
            : '';

        return `
            <tr style="border-bottom: 1px solid #282828; font-size: 0.88em;">
                <td style="padding: 6px 4px;">${m.date}${recordedAliasNote}</td>
                <td style="padding: 6px 4px;">${typeBadge}${multiTag}${tRoundLabel}</td>
                <td style="padding: 6px 4px; font-weight:bold;">
                    ${m.opponent} ${!isMultiRow ? `(${m.opp_handicap || '-'})` : ''}
                    ${h2hBtnHtml}
                </td>
                <td style="padding: 6px 4px;">${m.my_score} : ${m.opp_score}</td>
                <td style="padding: 6px 4px;">
                    ${m.innings}이닝
                    ${durationBadgeHtml}
                    ${cushionDetailText}
                </td>
                <td style="padding: 6px 4px; color:var(--accent); font-weight:bold;">${m.average}</td>
                <td style="padding: 6px 4px; color:#ff9800; font-weight:bold;">${m.highrun}</td>
                <td style="padding: 6px 4px; color:${resultColor}; font-weight:bold;">${resultText}</td>
            </tr>
            <tr style="border-bottom: 1px solid #333; background: #131518;">
                <td colspan="8" style="padding: 6px 8px; font-size: 0.79em; color: #888; text-align:left; line-height:1.5;">
                    ${highlightLineHtml}
                    <div><strong style="color:#aaa;">이닝별 득점 흐름:</strong> ${innsBadges}</div>
                </td>
            </tr>
        `;
    }).join('');

    container.innerHTML = `
        <div id="analyticsReportArea" style="background:#181c20; padding:12px; border-radius:8px;">
            ${switchTabsHtml}

            <div style="display:flex; justify-content:space-between; align-items:center; background:#101214; padding:8px 14px; border-radius:6px; margin-bottom:12px; border:1px solid #2a2e33; flex-wrap:wrap; gap:6px;">
                <span style="font-weight:bold; color:var(--accent); font-size:0.95em;">🎱 ${resolvedClub || '전체 대회'} 공식 전적 분석 보고서</span>
                <span style="font-size:0.8em; color:#888;">선수: ${pidVal !== null ? `<span style="color:#64748b;">#${pidVal}</span> ` : ''}<strong style="color:#fff;">${data.player_name}</strong>${formerTagHtml} (${data.current_handicap}점) | 분석 기준: <strong style="color:var(--accent);">${limitLabel}</strong></span>
            </div>

            ${playStyleCardHtml}

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 15px;">
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">총 전적 (승률)</div>
                    <div style="font-size:1.15em; font-weight:bold; margin-top:3px;">${data.total_matches}전 ${data.wins}승 ${data.losses}패</div>
                    <div style="color:var(--accent); font-size:0.85em; font-weight:bold;">${data.win_rate}%</div>
                    ${duelSubNoteHtml}
                </div>
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">통산 에버리지</div>
                    <div style="font-size:1.25em; font-weight:bold; color:var(--accent); margin-top:3px;">${data.overall_avg}</div>
                    <div style="color:#888; font-size:0.75em;">공타율 ${data.overall_blank_rate}%</div>
                </div>
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">${limitLabel} 에버</div>
                    <div style="font-size:1.25em; font-weight:bold; color:#38bdf8; margin-top:3px;">${data.recent_avg}</div>
                    <div style="color:${avgDeltaColor}; font-size:0.75em; font-weight:bold;">통산대비 ${avgDeltaSign}${avgDeltaVal.toFixed(3)}</div>
                </div>
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">최고 하이런</div>
                    <div style="font-size:1.25em; font-weight:bold; color:#ff9800; margin-top:3px;">${data.max_highrun}점</div>
                    <div style="color:#888; font-size:0.75em;">한 이닝 최다 득점</div>
                </div>
            </div>

            ${durationStatsCardHtml}
            ${modeComparisonHtml}
            ${multiStatsCardHtml}
            ${upgradeCardHtml}
            ${nameHistoryHtml}
            ${handicapHistoryHtml}

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                    <strong style="color:var(--accent); font-size:0.95em;">📈 ${limitLabel} 에버리지(AVG) 추이 대시보드</strong>
                    <span style="font-size:0.76em; color:#aaa;">
                        🟢 승 / 🔴 패 · <span style="color:#38bdf8;">━ 경기AVG</span> · <span style="color:#f59e0b;">━ 5G이동평균(MA5)</span> · <span style="color:#00e676;">┄ 통산평균</span>
                    </span>
                </div>
                ${trendSummaryStripHtml}
                ${trendlineSvg}
            </div>

            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:12px; margin-bottom:15px;">
                <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <strong style="color:#38bdf8; font-size:0.92em;">📊 이닝 구간대별 평균 득점력</strong>
                        <span style="font-size:0.75em; color:#888;">초반/중반/후반</span>
                    </div>
                    ${inningBarSvg}
                </div>

                <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <strong style="color:#ff9800; font-size:0.92em;">🥧 타점 구성비 (장타/단타/공타)</strong>
                        <span style="font-size:0.75em; color:#888;">전체 ${dist.total || 0}이닝</span>
                    </div>
                    ${pointDonutSvg}
                </div>
            </div>

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
                <strong style="color:#ff9800; font-size:0.95em; display:block; margin-bottom:10px;">🎯 다득점(장타) 발생 상황 & 대진 요인 분석</strong>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:10px; font-size:0.85em;">
                    <div style="background:#181818; padding:8px 10px; border-radius:6px; border-left:3px solid #00e676;">
                        <div style="font-weight:bold; color:#00e676;">선공 vs 후공 초반 다득점율</div>
                        <div style="margin-top:4px; color:#ddd;">선공 시 초반 3이닝 장타율: <strong>${sf.first_attack_early_hr_rate}%</strong></div>
                        <div style="color:#ddd;">후공 시 초반 3이닝 장타율: <strong>${sf.second_attack_early_hr_rate}%</strong></div>
                        <div style="font-size:0.8em; color:#888; margin-top:3px;">
                            ➔ ${sf.first_attack_early_hr_rate >= sf.second_attack_early_hr_rate ? '초구 선공을 잡았을 때 다득점 흐름이 유리합니다.' : '후공 시 침착하게 상대 배치를 공략하는 성향입니다.'}
                        </div>
                    </div>

                    <div style="background:#181818; padding:8px 10px; border-radius:6px; border-left:3px solid #2196F3;">
                        <div style="font-weight:bold; color:#2196F3;">상대 수지 대비 에버리지</div>
                        <div style="margin-top:4px; color:#ddd;">상위 수지자 상대: 에버 <strong>${sf.vs_higher_avg}</strong></div>
                        <div style="color:#ddd;">하위 수지자 상대: 에버 <strong>${sf.vs_lower_avg}</strong></div>
                        <div style="font-size:0.8em; color:#888; margin-top:3px;">
                            ➔ ${sf.vs_higher_avg >= sf.vs_lower_avg ? '고수와의 대진에서 더 높은 집중력을 발휘합니다.' : '공격적인 배치가 나오는 편안한 대진에서 다득점이 증가합니다.'}
                        </div>
                    </div>

                    <div style="background:#181818; padding:8px 10px; border-radius:6px; border-left:3px solid #ff9800;">
                        <div style="font-weight:bold; color:#ff9800;">연속 득점 모멘텀</div>
                        <div style="margin-top:4px; color:#ddd;">직전 이닝 득점 시 다음 이닝 연속 득점 확률: <strong>${sf.momentum_rate}%</strong></div>
                        <div style="font-size:0.8em; color:#888; margin-top:4px;">
                            ➔ 득점 성공 직후 흐름을 타는 연속 타격 유지력 지표입니다.
                        </div>
                    </div>
                </div>
            </div>

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                <strong style="color:#fff; font-size:0.92em; display:block; margin-bottom:8px;">📜 최근 경기별 상세 이닝 및 타점 흐름</strong>
                <table style="width:100%; border-collapse:collapse; text-align:center;">
                    <thead>
                        <tr style="background:#2a2a2a; color:#aaa; font-size:0.82em;">
                            <th style="padding:5px 3px;">일자</th>
                            <th style="padding:5px 3px;">구분</th>
                            <th style="padding:5px 3px;">상대(수지)</th>
                            <th style="padding:5px 3px;">스코어</th>
                            <th style="padding:5px 3px;">이닝/시간</th>
                            <th style="padding:5px 3px;">AVG</th>
                            <th style="padding:5px 3px;">HR</th>
                            <th style="padding:5px 3px;">결과</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${matchRows}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

// =========================================================================
// 2. 1:1 맞대결(Head-to-Head) 상대전적 모달 관리
// =========================================================================

function ensureHeadToHeadModal() {
    if (document.getElementById('h2hModalOverlay')) return;
    const modalHtml = `
    <div id="h2hModalOverlay" class="overlay" style="display:none; z-index:3100; align-items:center; justify-content:center;">
        <div class="modal-container" style="max-width:880px; width:95%; max-height:90vh; overflow-y:auto; background:#181c20; border:2px solid #f59e0b; color:#fff; border-radius:12px; padding:20px; box-shadow:0 10px 30px rgba(0,0,0,0.85);">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:12px; margin-bottom:15px; flex-wrap:wrap; gap:8px;">
                <h3 id="h2hModalTitle" style="color:#f59e0b; margin:0; font-size:1.25em;">⚔️ 선수 간 1:1 상대 전적 (Head-to-Head) 비교</h3>
                <div style="display:flex; gap:8px; align-items:center;">
                    <button type="button" id="btnDownloadH2H" onclick="downloadH2HImage()" style="background:#f59e0b; color:#000; font-weight:bold; padding:6px 14px; border-radius:6px; border:none; cursor:pointer; font-size:0.9em; box-shadow:0 2px 8px rgba(245,158,11,0.3);">
                        💾 맞대결 리포트 이미지 저장
                    </button>
                    <button type="button" class="btn-danger" onclick="closeHeadToHeadModal()" style="padding:6px 12px; font-weight:bold; border-radius:6px; cursor:pointer;">✕ 닫기</button>
                </div>
            </div>
            <div id="h2hSelectorBar" style="background:#202428; padding:8px 12px; border-radius:8px; margin-bottom:15px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; border:1px solid #333;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span style="font-size:0.88em; color:#aaa; font-weight:bold;">선수 1:</span>
                    <select id="h2hSelP1" onchange="switchH2HPlayers()" style="background:#111; color:#fff; border:1px solid #555; padding:4px 8px; border-radius:4px; font-weight:bold;"></select>
                    <span style="color:#f59e0b; font-weight:bold;">VS</span>
                    <span style="font-size:0.88em; color:#aaa; font-weight:bold;">선수 2:</span>
                    <select id="h2hSelP2" onchange="switchH2HPlayers()" style="background:#111; color:#fff; border:1px solid #555; padding:4px 8px; border-radius:4px; font-weight:bold;"></select>
                </div>
                <span id="h2hQuickClubBadge" style="font-size:0.8em; color:#888;"></span>
            </div>
            <div id="h2hModalContent">
                <p style="text-align:center; color:#aaa; padding:25px;">상대 전적 데이터를 불러오는 중...</p>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    document.getElementById('h2hModalOverlay').addEventListener('click', function(e) {
        if (e.target.id === 'h2hModalOverlay') {
            closeHeadToHeadModal();
        }
    });
}

function closeHeadToHeadModal() {
    const overlay = document.getElementById('h2hModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function openHeadToHeadModal(p1Name, p2Name, clubName, p1Id = null, p2Id = null) {
    ensureHeadToHeadModal();
    const safeClub = (clubName && clubName !== 'undefined') ? clubName : '';
    currentH2HP1 = p1Name;
    currentH2HP2 = p2Name;
    currentH2HClub = safeClub || '광주당구모임';

    const overlay = document.getElementById('h2hModalOverlay');
    const content = document.getElementById('h2hModalContent');
    const title = document.getElementById('h2hModalTitle');

    title.innerText = `⚔️ [${p1Name}] vs [${p2Name}] 상대 전적 비교`;
    content.innerHTML = `<p style="text-align:center; color:#aaa; padding:25px;">'${p1Name}' vs '${p2Name}' 맞대결 전적을 분석하고 있습니다...</p>`;
    overlay.style.display = 'flex';

    populateH2HSelectors(p1Name, p2Name, safeClub);

    const qs = new URLSearchParams({
        p1: p1Name || '',
        p2: p2Name || '',
        club_name: safeClub
    });
    if (p1Id !== null && p1Id !== undefined && p1Id !== '') qs.set('p1_id', String(p1Id));
    if (p2Id !== null && p2Id !== undefined && p2Id !== '') qs.set('p2_id', String(p2Id));

    fetch(`/api/analytics/head_to_head?${qs.toString()}`)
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
            if (data?.player1?.name && data?.player2?.name) {
                currentH2HP1 = data.player1.name;
                currentH2HP2 = data.player2.name;
                title.innerText = `⚔️ [${data.player1.name}] vs [${data.player2.name}] 상대 전적 비교`;
                populateH2HSelectors(data.player1.name, data.player2.name, safeClub);
            }
            renderHeadToHeadModalContent(data, safeClub);
        })
        .catch(err => {
            content.innerHTML = `<p style="color:#ff5252; text-align:center; padding:20px;">맞대결 전적 로드 실패: ${err.message}</p>`;
        });
}

function populateH2HSelectors(selectedP1, selectedP2, clubName) {
    const selP1 = document.getElementById('h2hSelP1');
    const selP2 = document.getElementById('h2hSelP2');
    const clubBadge = document.getElementById('h2hQuickClubBadge');
    if (!selP1 || !selP2) return;

    if (clubBadge) clubBadge.innerText = `[${clubName || '전체 통합 대회'}]`;

    let members = (typeof cachedPlayers !== 'undefined' && cachedPlayers) ? [...cachedPlayers] : [];
    if (clubName && clubName !== 'ALL') {
        members = members.filter(p => !p.club || p.club === clubName);
    }
    if (!members.length && typeof cachedPlayers !== 'undefined' && cachedPlayers) {
        members = [...cachedPlayers];
    }

    [selectedP1, selectedP2].forEach(targetName => {
        if (targetName && !members.some(m => m.name === targetName)) {
            members.push({ name: targetName, handicap: '-' });
        }
    });

    const buildOpts = (selected) => {
        return members.map(p => {
            const isSel = (p.name === selected) ? 'selected' : '';
            const hcLabel = (p.handicap && p.handicap !== '-') ? `${p.handicap}` : '게스트';
            return `<option value="${p.name}" ${isSel}>${p.name} (${hcLabel})</option>`;
        }).join('');
    };

    selP1.innerHTML = buildOpts(selectedP1);
    selP2.innerHTML = buildOpts(selectedP2);
}

function switchH2HPlayers() {
    const p1 = document.getElementById('h2hSelP1').value;
    const p2 = document.getElementById('h2hSelP2').value;
    if (p1 === p2) {
        alert('서로 다른 두 선수를 선택해주세요.');
        return;
    }
    openHeadToHeadModal(p1, p2, currentH2HClub);
}

function renderHeadToHeadModalContent(data, clubName) {
    const container = document.getElementById('h2hModalContent');
    const p1 = data.player1 || { name: currentH2HP1, handicap: 100, target: 10 };
    const p2 = data.player2 || { name: currentH2HP2, handicap: 100, target: 10 };

    if (!data || data.total_matches === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding: 40px 15px;">
                <div style="font-size:2.5em; margin-bottom:10px;">⚔️</div>
                <h4 style="color:#fff; margin-bottom:6px;">두 선수 간의 맞대결 기록이 아직 없습니다.</h4>
                <p style="font-size:0.88em; color:#aaa;">[${p1.name}] 선수와 [${p2.name}] 선수가 함께 치른 정식 경기 전적이 쌓이면 상대 전적과 맞대결 에버리지가 이곳에 자동 집계됩니다.</p>
            </div>
        `;
        return;
    }

    const p1WinPct = data.p1_win_rate || 0.0;
    const p2WinPct = data.p2_win_rate || 0.0;
    const p1FormerHtml = (Array.isArray(p1.former_names) && p1.former_names.length > 0)
        ? `<div style="font-size:0.75em; color:#a5b4fc;">(구: ${p1.former_names.join(', ')})</div>`
        : '';
    const p2FormerHtml = (Array.isArray(p2.former_names) && p2.former_names.length > 0)
        ? `<div style="font-size:0.75em; color:#a5b4fc;">(구: ${p2.former_names.join(', ')})</div>`
        : '';

    const matchesRows = (data.matches || []).map(m => {
        const isP1Win = m.winner === p1.name;
        const isP2Win = m.winner === p2.name;
        const resultBadge = isP1Win
            ? `<span style="color:#00e676; font-weight:bold;">${p1.name} 승</span>`
            : (isP2Win ? `<span style="color:#38bdf8; font-weight:bold;">${p2.name} 승</span>` : `<span style="color:#aaa;">무승부</span>`);

        const isFriendly = m.match_type === 'friendly';
        const isTournament = m.match_type === 'tournament';
        const typeBadge = isFriendly
            ? `<span style="background:rgba(255,152,0,0.2); color:#ff9800; border:1px solid #ff9800; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">친선</span>`
            : (isTournament ? `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">대회</span>`
                            : `<span style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid #38bdf8; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">공식</span>`);
        const tRoundLabel = (isTournament && m.tournament_round) ? `<div style="font-size:0.72em; color:#fbbf24; margin-top:2px;">${m.tournament_round}</div>` : '';

        const p1RecNote = (m.p1_recorded_name && m.p1_recorded_name !== p1.name)
            ? `<div style="font-size:0.72em; color:#a5b4fc;">[당시: ${m.p1_recorded_name}]</div>`
            : '';
        const p2RecNote = (m.p2_recorded_name && m.p2_recorded_name !== p2.name)
            ? `<div style="font-size:0.72em; color:#a5b4fc;">[당시: ${m.p2_recorded_name}]</div>`
            : '';

        let cInfo = '';
        if (m.p1_cushion_start > 0 || m.p2_cushion_start > 0) {
            let p1C = m.p1_cushion_start > 0 ? `${p1.name} ${m.p1_cushion_start}이닝 진입` : '';
            let p2C = m.p2_cushion_start > 0 ? `${p2.name} ${m.p2_cushion_start}이닝 진입` : '';
            let parts = [p1C, p2C].filter(Boolean).join(' / ');
            cInfo = `<div style="font-size:0.75em; color:#ff9800;">🎯 쿠션: ${parts}</div>`;
        }
        const durInfo = (Number(m.duration_seconds) || 0) > 0
            ? `<div style="font-size:0.73em; color:#7dd3fc;">⏱ ${formatAnalyticsDuration(m.duration_seconds)}</div>`
            : '';

        return `
            <tr style="border-bottom:1px solid #282828; font-size:0.86em;">
                <td style="padding:6px 4px;">${m.date}</td>
                <td style="padding:6px 4px;">${typeBadge}${tRoundLabel}</td>
                <td style="padding:6px 4px; font-weight:bold; color:${isP1Win ? '#00e676' : '#fff'};">${m.p1_score}점${p1RecNote}</td>
                <td style="padding:6px 4px; font-weight:bold; color:${isP2Win ? '#38bdf8' : '#fff'};">${m.p2_score}점${p2RecNote}</td>
                <td style="padding:6px 4px;">
                    ${m.innings}이닝
                    ${durInfo}
                    ${cInfo}
                </td>
                <td style="padding:6px 4px; color:#aaa;">${m.p1_avg} : ${m.p2_avg}</td>
                <td style="padding:6px 4px; color:#ff9800;">${m.p1_hr} : ${m.p2_hr}</td>
                <td style="padding:6px 4px;">${resultBadge}</td>
            </tr>
        `;
    }).join('');

    container.innerHTML = `
        <div id="h2hReportArea" style="background:#181c20; padding:12px; border-radius:8px;">
            <div style="background:#101214; border:1px solid #333; border-radius:10px; padding:16px; margin-bottom:15px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="text-align:center; flex:1;">
                        <span style="font-size:0.8em; color:#aaa; background:#222; padding:2px 8px; border-radius:4px;">${p1.club}</span>
                        <div style="font-size:1.4em; font-weight:bold; color:#00e676; margin-top:4px;">${p1.name}</div>
                        ${p1FormerHtml}
                        <div style="font-size:0.85em; color:#888;">수지 ${p1.handicap}점 (목표 ${p1.target})</div>
                        <div style="font-size:2.2em; font-weight:bold; color:#fff; margin-top:6px;">${data.p1_wins}승</div>
                    </div>

                    <div style="text-align:center; padding:0 15px;">
                        <span style="font-size:1.5em; font-weight:900; color:#f59e0b;">VS</span>
                        <div style="font-size:0.85em; color:#aaa; margin-top:4px;">총 <strong>${data.total_matches}</strong>전</div>
                        ${data.draws > 0 ? `<span style="font-size:0.75em; color:#888;">(${data.draws}무)</span>` : ''}
                    </div>

                    <div style="text-align:center; flex:1;">
                        <span style="font-size:0.8em; color:#aaa; background:#222; padding:2px 8px; border-radius:4px;">${p2.club}</span>
                        <div style="font-size:1.4em; font-weight:bold; color:#38bdf8; margin-top:4px;">${p2.name}</div>
                        ${p2FormerHtml}
                        <div style="font-size:0.85em; color:#888;">수지 ${p2.handicap}점 (목표 ${p2.target})</div>
                        <div style="font-size:2.2em; font-weight:bold; color:#fff; margin-top:6px;">${data.p2_wins}승</div>
                    </div>
                </div>

                <div style="margin-top:14px;">
                    <div style="display:flex; justify-content:space-between; font-size:0.82em; margin-bottom:4px; font-weight:bold;">
                        <span style="color:#00e676;">${p1WinPct}%</span>
                        <span style="color:#aaa;">승률 비교</span>
                        <span style="color:#38bdf8;">${p2WinPct}%</span>
                    </div>
                    <div style="background:#222; border-radius:10px; height:12px; width:100%; overflow:hidden; display:flex;">
                        <div style="width:${p1WinPct}%; background:#00e676; height:100%;"></div>
                        <div style="width:${p2WinPct}%; background:#38bdf8; height:100%;"></div>
                    </div>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px; margin-bottom:15px;">
                <div style="background:#202428; padding:10px; border-radius:8px; border:1px solid #333; text-align:center;">
                    <div style="color:#aaa; font-size:0.8em;">상대 전적 에버리지(AVG)</div>
                    <div style="display:flex; justify-content:space-around; align-items:center; margin-top:4px;">
                        <span style="font-size:1.25em; font-weight:bold; color:#00e676;">${data.p1_avg}</span>
                        <span style="color:#555;">:</span>
                        <span style="font-size:1.25em; font-weight:bold; color:#38bdf8;">${data.p2_avg}</span>
                    </div>
                </div>

                <div style="background:#202428; padding:10px; border-radius:8px; border:1px solid #333; text-align:center;">
                    <div style="color:#aaa; font-size:0.8em;">맞대결 최고 하이런(HR)</div>
                    <div style="display:flex; justify-content:space-around; align-items:center; margin-top:4px;">
                        <span style="font-size:1.25em; font-weight:bold; color:#00e676;">${data.p1_highrun}점</span>
                        <span style="color:#555;">:</span>
                        <span style="font-size:1.25em; font-weight:bold; color:#38bdf8;">${data.p2_highrun}점</span>
                    </div>
                </div>

                <div style="background:#202428; padding:10px; border-radius:8px; border:1px solid #333; text-align:center;">
                    <div style="color:#aaa; font-size:0.8em;">최근 맞대결 승자</div>
                    <div style="font-size:1.15em; font-weight:bold; color:#f59e0b; margin-top:4px;">
                        👑 ${data.recent_winner}
                    </div>
                </div>
            </div>

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                <strong style="color:#fff; font-size:0.92em; display:block; margin-bottom:8px;">📜 역대 맞대결 경기별 상세 기록</strong>
                <table style="width:100%; border-collapse:collapse; text-align:center;">
                    <thead>
                        <tr style="background:#2a2a2a; color:#aaa; font-size:0.82em;">
                            <th style="padding:5px 3px;">일자</th>
                            <th style="padding:5px 3px;">구분</th>
                            <th style="padding:5px 3px;">${p1.name}</th>
                            <th style="padding:5px 3px;">${p2.name}</th>
                            <th style="padding:5px 3px;">이닝/시간</th>
                            <th style="padding:5px 3px;">AVG</th>
                            <th style="padding:5px 3px;">HR</th>
                            <th style="padding:5px 3px;">승자</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${matchesRows}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

// =========================================================================
// 3. 리포트 이미지 저장 (html2canvas 활용)
// =========================================================================

function downloadH2HImage() {
    const reportArea = document.getElementById('h2hReportArea') || document.getElementById('h2hModalContent');
    if (!reportArea) {
        alert('저장할 분석 내용이 없습니다.');
        return;
    }

    const btn = document.getElementById('btnDownloadH2H');
    const originalText = btn ? btn.innerText : '💾 맞대결 리포트 이미지 저장';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 이미지 생성 중...';
    }

    const executeCapture = () => {
        html2canvas(reportArea, {
            backgroundColor: '#181c20',
            scale: 2,
            useCORS: true,
            logging: false
        }).then(canvas => {
            const now = new Date();
            const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
            const link = document.createElement('a');
            link.download = `상대전적_${currentH2HP1}_vs_${currentH2HP2}_${dateStr}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();

            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        }).catch(err => {
            console.error('이미지 생성 실패:', err);
            alert('이미지 생성 중 오류가 발생했습니다: ' + err.message);
            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        });
    };

    if (window.html2canvas) {
        executeCapture();
    } else {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
        script.onload = executeCapture;
        document.head.appendChild(script);
    }
}

function downloadAnalyticsImage() {
    const reportArea = document.getElementById('analyticsReportArea') || document.getElementById('anModalContent');
    if (!reportArea) {
        alert('저장할 분석 내용이 없습니다.');
        return;
    }

    const btn = document.getElementById('btnDownloadAnalytics');
    const originalText = btn ? btn.innerText : '💾 분석표 이미지 다운로드';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 이미지 생성 중...';
    }

    const executeCapture = () => {
        html2canvas(reportArea, {
            backgroundColor: '#181c20',
            scale: 2,
            useCORS: true,
            logging: false
        }).then(canvas => {
            const now = new Date();
            const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
            const timeStr = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
            const playerName = currentAnalyticsPlayer || '선수';
            const clubName = currentAnalyticsClub || '전체 대회';

            const link = document.createElement('a');
            link.download = `${clubName}_전적분석_${playerName}_${dateStr}_${timeStr}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();

            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        }).catch(err => {
            console.error('이미지 생성 실패:', err);
            alert('분석표 이미지 생성 중 오류가 발생했습니다: ' + err.message);
            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        });
    };

    if (window.html2canvas) {
        executeCapture();
    } else {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
        script.onload = executeCapture;
        script.onerror = () => {
            alert('html2canvas 라이브러리를 동적으로 불러오지 못했습니다. 인터넷 연결을 확인해주세요.');
            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        };
        document.head.appendChild(script);
    }
}

// =========================================================================
// 4. SVG 기반 반응형 데이터 시각화 차트 생성기 (5G 이동평균선 + 통산평균 기준선)
// =========================================================================

function generateTrendSvg(trendData, overallAvg = 0) {
    if (!trendData || trendData.length === 0) {
        return '<p style="color:#888; text-align:center; font-size:0.85em; padding:20px;">추이 데이터 없음</p>';
    }

    const width = 720, height = 168;
    const padL = 42, padR = 32, padT = 22, padB = 26;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const avgs = trendData.map(d => Number(d.average) || 0.0);
    const ma5s = trendData.map(d => Number(d.ma5_average ?? d.average) || 0.0);
    const baseOverall = Number(overallAvg) || 0.0;
    const maxVal = Math.max(Math.max(...avgs, ...ma5s, baseOverall, 0.5), 1.0) * 1.24;
    const minVal = 0.0;

    const n = trendData.length;
    const step = n > 1 ? chartW / (n - 1) : chartW;

    const points = trendData.map((d, i) => {
        const avgNum = Number(d.average) || 0.0;
        const ma5Num = Number(d.ma5_average ?? avgNum) || 0.0;
        const x = padL + (n > 1 ? i * step : chartW / 2);
        const y = height - padB - ((avgNum - minVal) / (maxVal - minVal)) * chartH;
        const yMa5 = height - padB - ((ma5Num - minVal) / (maxVal - minVal)) * chartH;
        return {
            idx: i,
            x,
            y,
            yMa5,
            avg: avgNum,
            ma5: ma5Num,
            opp: d.opponent,
            date: d.date || '',
            durSec: Number(d.duration_seconds) || 0,
            is_win: Boolean(d.is_win)
        };
    });

    const polylinePts = points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const ma5PolylinePts = points.map(p => `${p.x.toFixed(1)},${p.yMa5.toFixed(1)}`).join(' ');
    const areaPts = n > 1
        ? `${points[0].x.toFixed(1)},${(height - padB).toFixed(1)} ${polylinePts} ${points[n - 1].x.toFixed(1)},${(height - padB).toFixed(1)}`
        : '';

    const gridLines = [0.33, 0.66, 1.0].map(ratio => {
        const val = minVal + (maxVal - minVal) * ratio;
        const yPos = height - padB - ratio * chartH;
        return `
            <line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${width - padR}" y2="${yPos.toFixed(1)}" stroke="#333" stroke-dasharray="3,3" />
            <text x="${padL - 6}" y="${(yPos + 4).toFixed(1)}" fill="#777" font-size="9" text-anchor="end">${val.toFixed(2)}</text>
        `;
    }).join('');

    let overallRefLine = '';
    if (baseOverall > 0) {
        const yOverall = height - padB - ((baseOverall - minVal) / (maxVal - minVal)) * chartH;
        overallRefLine = `
            <line x1="${padL}" y1="${yOverall.toFixed(1)}" x2="${width - padR}" y2="${yOverall.toFixed(1)}" stroke="#00e676" stroke-width="1.2" stroke-dasharray="5,4" opacity="0.7" />
            <text x="${width - padR + 4}" y="${(yOverall + 3).toFixed(1)}" fill="#00e676" font-size="8.5" font-weight="bold" text-anchor="start">통산 ${baseOverall.toFixed(2)}</text>
        `;
    }

    const maxPointAvg = Math.max(...avgs);
    const minPointAvg = Math.min(...avgs);
    const labelStride = n <= 18 ? 1 : (n <= 35 ? 2 : Math.ceil(n / 15));

    const markers = points.map((p, idx) => {
        const color = p.is_win ? '#00e676' : '#ff5252';
        const showLabel = (
            labelStride === 1 ||
            idx === 0 ||
            idx === n - 1 ||
            idx % labelStride === 0 ||
            p.avg === maxPointAvg ||
            p.avg === minPointAvg
        );
        const durTip = p.durSec > 0 ? ` · ${formatAnalyticsDuration(p.durSec)}` : '';
        const labelSvg = showLabel
            ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 7).toFixed(1)}" fill="#eee" font-size="9" font-weight="bold" text-anchor="middle">${p.avg.toFixed(2)}</text>`
            : '';

        return `
            <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${n > 40 ? 3.2 : 4.2}" fill="${color}" stroke="#181c20" stroke-width="1.8">
                <title>${p.date ? `[${p.date}] ` : ''}${p.opp}전: Avg ${p.avg.toFixed(3)} (MA5 ${p.ma5.toFixed(3)})${durTip}</title>
            </circle>
            ${labelSvg}
        `;
    }).join('');

    const ma5LineSvg = n >= 2
        ? `<polyline fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.92" points="${ma5PolylinePts}" />`
        : '';

    const areaSvg = areaPts
        ? `<polygon points="${areaPts}" fill="rgba(56, 189, 248, 0.08)" />`
        : '';

    const xAxisLabels = n >= 2
        ? `
            <text x="${points[0].x.toFixed(1)}" y="${(height - 6).toFixed(1)}" fill="#777" font-size="8.5" text-anchor="start">${points[0].date || '1G'}</text>
            <text x="${points[n - 1].x.toFixed(1)}" y="${(height - 6).toFixed(1)}" fill="#777" font-size="8.5" text-anchor="end">${points[n - 1].date || `${n}G`}</text>
        `
        : '';

    return `
        <svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto; overflow:visible;">
            <line x1="${padL}" y1="${(height - padB).toFixed(1)}" x2="${width - padR}" y2="${(height - padB).toFixed(1)}" stroke="#444" stroke-width="1" />
            ${gridLines}
            ${overallRefLine}
            ${areaSvg}
            <polyline fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${polylinePts}" />
            ${ma5LineSvg}
            ${markers}
            ${xAxisLabels}
        </svg>
    `;
}

function generateInningPatternSvg(pattern) {
    const width = 340, height = 140;
    const padL = 35, padR = 15, padT = 20, padB = 25;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const items = [
        { label: '초반(1~5)', avg: (pattern.early && pattern.early.avg) || 0.0, color: '#00e676' },
        { label: '중반(6~10)', avg: (pattern.mid && pattern.mid.avg) || 0.0, color: '#2196F3' },
        { label: '후반(11~)', avg: (pattern.late && pattern.late.avg) || 0.0, color: '#ff9800' }
    ];

    const maxVal = Math.max(...items.map(i => i.avg), 0.5) * 1.25;
    const barW = 55;
    const spacing = (chartW - (barW * items.length)) / (items.length + 1);
    const yBase = height - padB;

    let elems = [];
    elems.push(`<line x1="${padL}" y1="${yBase}" x2="${width - padR}" y2="${yBase}" stroke="#444" stroke-width="1" />`);

    items.forEach((item, idx) => {
        const x = padL + spacing + idx * (barW + spacing);
        const bH = (item.avg / maxVal) * chartH;
        const y = yBase - bH;
        elems.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bH.toFixed(1)}" rx="4" fill="${item.color}" />`);
        elems.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" fill="#fff" font-size="10" font-weight="bold" text-anchor="middle">${item.avg.toFixed(2)}</text>`);
        elems.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${(yBase + 16).toFixed(1)}" fill="#aaa" font-size="9" text-anchor="middle">${item.label}</text>`);
    });

    return `<svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto;">${elems.join('')}</svg>`;
}

function generatePointDistSvg(dist) {
    const total = dist.total || 0;
    if (total === 0) {
        return '<p style="color:#888; text-align:center; font-size:0.85em; padding:20px;">타점 데이터 없음</p>';
    }

    const slices = [
        { label: '공타 (0점)', val: dist.blank || 0, color: '#555555' },
        { label: '단타 (1점)', val: dist.single || 0, color: '#38bdf8' },
        { label: '중타 (2~3점)', val: dist.medium || 0, color: '#00e676' },
        { label: '장타 (4점+)', val: dist.high || 0, color: '#ff9800' }
    ];

    const cx = 70, cy = 70, r = 52;
    let startAngle = 0;
    let paths = [];

    slices.forEach(s => {
        if (s.val <= 0) return;
        const pct = s.val / total;
        const angle = pct * 2 * Math.PI;
        const endAngle = startAngle + angle;

        const x1 = cx + r * Math.cos(startAngle);
        const y1 = cy + r * Math.sin(startAngle);
        const x2 = cx + r * Math.cos(endAngle);
        const y2 = cy + r * Math.sin(endAngle);

        const largeArc = angle > Math.PI ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
        paths.push(`<path d="${d}" fill="${s.color}"><title>${s.label}: ${s.val}회 (${(pct * 100).toFixed(1)}%)</title></path>`);
        startAngle = endAngle;
    });

    const legend = slices.map(s => {
        const pct = total > 0 ? ((s.val / total) * 100).toFixed(1) : 0;
        return `
            <div style="display:flex; align-items:center; gap:5px; font-size:0.8em; margin-bottom:3px;">
                <span style="display:inline-block; width:10px; height:10px; background:${s.color}; border-radius:2px;"></span>
                <span style="color:#ccc;">${s.label}: <strong>${s.val}회 (${pct}%)</strong></span>
            </div>
        `;
    }).join('');

    return `
        <div style="display:flex; align-items:center; justify-content:space-around; gap:10px;">
            <svg width="140" height="140" viewBox="0 0 140 140">
                ${paths}
                <circle cx="${cx}" cy="${cy}" r="26" fill="#202428" />
            </svg>
            <div>${legend}</div>
        </div>
    `;
}

// 전역 함수 바인딩
window.formatAnalyticsDuration = formatAnalyticsDuration;
window.openPlayerAnalytics = openPlayerAnalytics;
window.openMatchAnalytics = openMatchAnalytics;
window.closeAnalyticsModal = closeAnalyticsModal;
window.changeAnalyticsLimit = changeAnalyticsLimit;
window.requestHandicapPromotion = requestHandicapPromotion;
window.revertHandicapPromotion = revertHandicapPromotion;
window.clearPlayerHandicapHistory = clearPlayerHandicapHistory;
window.openHeadToHeadModal = openHeadToHeadModal;
window.closeHeadToHeadModal = closeHeadToHeadModal;
window.switchH2HPlayers = switchH2HPlayers;
window.downloadAnalyticsImage = downloadAnalyticsImage;
window.downloadH2HImage = downloadH2HImage;