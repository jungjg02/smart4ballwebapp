// static/js/scoreboard.js
// 단톡방(카카오톡/밴드) 공유용 2인·3인·4인 경기 결과 스코어카드 Canvas 렌더링, 화면 맞춤 스케일링(스크롤 제거), 닫기 후 자동 로그아웃 순차 연동, 다운로드, 클립보드 복사 전담 스크립트

let currentScorecardData = null;
let pendingAutoLogoutAfterScorecard = false;
let scorecardAutoCloseTimer = null;

function clearScorecardAutoCloseTimer() {
    if (scorecardAutoCloseTimer) {
        clearTimeout(scorecardAutoCloseTimer);
        scorecardAutoCloseTimer = null;
    }
}

function scheduleScorecardAutoCloseIfNeeded() {
    clearScorecardAutoCloseTimer();
    if (!pendingAutoLogoutAfterScorecard) return;
    if (typeof currentUserRole === 'undefined' || currentUserRole !== 'user') return;

    scorecardAutoCloseTimer = setTimeout(() => {
        scorecardAutoCloseTimer = null;
        closeScorecardModal();
    }, 60000);
}

function fitScorecardCanvasToViewport() {
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas) return;

    const W = canvas.width || 700;
    const H = canvas.height || 850;
    const maxDisplayH = Math.max(220, window.innerHeight - 185);
    const maxDisplayW = Math.max(240, window.innerWidth - 68);
    const scale = Math.min(maxDisplayW / W, maxDisplayH / H, 1);

    canvas.style.width = `${Math.floor(W * scale)}px`;
    canvas.style.height = `${Math.floor(H * scale)}px`;
    canvas.style.maxWidth = '100%';
    canvas.style.maxHeight = 'none';
}


let scorecardUploadDoneFor = null;
function autoUploadScorecardImage(data) {
    const historyId = data && (data.historyId || data.history_id);
    if (!historyId || data.isHistoryView) return;
    if (scorecardUploadDoneFor === historyId) return;
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas) return;
    scorecardUploadDoneFor = historyId;
    try {
        fetch('/api/extras/record/' + historyId + '/scorecard-image', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({image: canvas.toDataURL('image/png')})
        }).catch(() => { scorecardUploadDoneFor = null; });
    } catch (e) { scorecardUploadDoneFor = null; }
}

function openScorecardModal(data, options = {}) {
    currentScorecardData = data;
    pendingAutoLogoutAfterScorecard = Boolean(
        options && options.triggerAutoLogoutOnClose && !(data && data.isHistoryView)
    );

    renderScorecardCanvas(data);
    autoUploadScorecardImage(data);
    const overlay = document.getElementById('scorecardModalOverlay');
    if (overlay) {
        overlay.style.zIndex = '4700';
        overlay.style.display = 'flex';
    }
    fitScorecardCanvasToViewport();
    scheduleScorecardAutoCloseIfNeeded();
}

function closeScorecardModal() {
    clearScorecardAutoCloseTimer();
    const overlay = document.getElementById('scorecardModalOverlay');
    if (overlay) overlay.style.display = 'none';

    const shouldTriggerLogout = pendingAutoLogoutAfterScorecard;
    pendingAutoLogoutAfterScorecard = false;

    const scoreModal = document.getElementById('scoreModal');
    if (scoreModal && scoreModal.style.display === 'flex' && typeof resetMatchInactivityTimer === 'function') {
        resetMatchInactivityTimer();
    }

    if (shouldTriggerLogout && typeof startAutoLogoutCountdown === 'function') {
        startAutoLogoutCountdown(30);
    }
}

// 오버레이 어두운 배경 클릭 시 닫기 및 창 크기 변경 시 비율 재맞춤
document.addEventListener('DOMContentLoaded', function() {
    const overlay = document.getElementById('scorecardModalOverlay');
    if (overlay) {
        overlay.addEventListener('click', function(e) {
            if (e.target.id === 'scorecardModalOverlay') {
                closeScorecardModal();
            }
        });
    }

    window.addEventListener('resize', function() {
        const modalEl = document.getElementById('scorecardModalOverlay');
        if (modalEl && modalEl.style.display === 'flex') {
            fitScorecardCanvasToViewport();
        }
    });
});

function renderScorecardCanvas(data) {
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas || !data) return;
    const ctx = canvas.getContext('2d');

    // 1~4등 모든 플레이어 데이터 추출 (2인전 및 구버전 데이터 호환)
    let players = Array.isArray(data.players) ? [...data.players] : [];
    if (players.length === 0) {
        if (data.p1) players.push(data.p1);
        if (data.p2) players.push(data.p2);
    }
    const pCount = players.length || 2;

    // 인원수에 따른 캔버스 크기 및 레이아웃 분기
    let W = 700;
    let H = 850;
    let summaryY = 550;
    let boxW = 290;
    const boxH = 360;

    if (pCount === 3) {
        W = 1000;
        H = 850;
        summaryY = 550;
        boxW = 280;
    } else if (pCount >= 5) {
        W = 1000;
        H = 1270;
        summaryY = 930;
        boxW = 280;
    } else if (pCount >= 4) {
        W = 700;
        H = 1270;
        summaryY = 930;
        boxW = 290;
    }

    canvas.width = W;
    canvas.height = H;
    fitScorecardCanvasToViewport();

    // 1. 배경 그라데이션
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#101418');
    bgGrad.addColorStop(0.5, '#171e24');
    bgGrad.addColorStop(1, '#0e1215');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. 외곽 테두리선
    ctx.strokeStyle = '#00e676';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, W - 24, H - 24);

    ctx.strokeStyle = '#273440';
    ctx.lineWidth = 1;
    ctx.strokeRect(20, 20, W - 40, H - 40);

    // 3. 상단 헤더 배너
    ctx.fillStyle = '#00e676';
    ctx.fillRect(40, 36, W - 80, 56);

    const matchTypeTitle = data.matchType === 'tournament'
        ? '대회 경기 결과'
        : (data.matchType === 'friendly' ? '친선 경기 결과' : '공식 경기 결과');

    ctx.fillStyle = '#000000';
    ctx.font = 'bold 26px "Pretendard", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${data.clubName || '광주당구모임'} ${matchTypeTitle}`, W / 2, 73, W - 100);

    // 서브 메타 정보 (날짜, 테이블, 이닝)
    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px sans-serif';
    const tableStr = data.tableNo ? `${data.tableNo}번 테이블` : '토너먼트 매치';
    let lets2MetaStr = '';
    try {
        const m = JSON.parse(localStorage.getItem('sb_match_meta') || '{}');
        lets2MetaStr = [m.match_title, m.match_host, m.match_place].filter(Boolean).join(' · ');
    } catch (e) { /* 문구 없음 */ }
    ctx.fillText(`${data.date || ''}  |  ${tableStr}  |  총 ${data.innings || 1}이닝` +
        (lets2MetaStr ? `  |  ${lets2MetaStr}` : ''), W / 2, 122, W - 100);

    ctx.strokeStyle = '#2d3748';
    ctx.beginPath();
    ctx.moveTo(40, 140);
    ctx.lineTo(W - 40, 140);
    ctx.stroke();

    // 4. 선수별 스코어 박스 렌더링 함수
    function drawPlayerBox(p, x, y, w, h, isWhite, fallbackRank) {
        if (!p) return;
        const displayRank = p.rank || fallbackRank || 0;
        const isFirst = Boolean(p.isWinner || displayRank === 1);

        ctx.fillStyle = isFirst ? '#192b1f' : '#1c2229';
        ctx.strokeStyle = isFirst ? '#00e676' : '#334155';
        ctx.lineWidth = isFirst ? 3 : 1;
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(x, y, w, h, 14);
        } else {
            ctx.rect(x, y, w, h);
        }
        ctx.fill();
        ctx.stroke();

        if (isFirst) {
            ctx.fillStyle = '#ffd700';
            ctx.font = 'bold 16px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(displayRank ? `👑 ${displayRank}등 WINNER` : '👑 WINNER', x + w / 2, y + 30);
        } else if (displayRank) {
            ctx.fillStyle = displayRank === 2 ? '#38bdf8' : '#94a3b8';
            ctx.font = 'bold 16px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`${displayRank}등`, x + w / 2, y + 30);
        }

        ctx.fillStyle = isWhite ? '#ffffff' : '#ffd54f';
        ctx.font = 'bold 25px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.name || '선수', x + w / 2, y + (isFirst || displayRank ? 68 : 55), w - 24);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '15px sans-serif';
        let targetText = '목표 점수 -';
        if (Number(p.target) >= 999999) {
            targetText = '목표: 무제한';
        } else if (Number(p.target) > 0) {
            targetText = `목표: ${p.target}점 (수지 ${p.target * 10})`;
        }
        ctx.fillText(targetText, x + w / 2, y + (isFirst || displayRank ? 98 : 85), w - 24);

        ctx.fillStyle = isFirst ? '#00e676' : '#ffffff';
        ctx.font = 'bold 72px sans-serif';
        ctx.fillText(String(p.score ?? 0), x + w / 2, y + 195);
        ctx.font = '15px sans-serif';
        ctx.fillStyle = '#64748b';
        ctx.fillText('FINAL SCORE', x + w / 2, y + 225);

        ctx.fillStyle = '#12161a';
        ctx.fillRect(x + 16, y + 245, w - 32, 90);
        ctx.strokeStyle = '#273440';
        ctx.strokeRect(x + 16, y + 245, w - 32, 90);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '13px sans-serif';
        ctx.fillText('에버리지 (Avg)', x + w / 4, y + 275);
        ctx.fillText('하이런 (HR)', x + (w * 3) / 4, y + 275);

        ctx.fillStyle = '#00e676';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText(p.avg || '0.000', x + w / 4, y + 312);
        ctx.fillStyle = '#ff9800';
        ctx.fillText((p.hr || 0) + '점', x + (w * 3) / 4, y + 312);
    }

    // 인원별 레이아웃 배치
    if (pCount === 2) {
        drawPlayerBox(players[0], 40, 165, boxW, boxH, true, 0);
        drawPlayerBox(players[1], 370, 165, boxW, boxH, false, 0);
        ctx.fillStyle = '#64748b';
        ctx.font = 'italic bold 26px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('VS', W / 2, 350);
    } else if (pCount === 3) {
        drawPlayerBox(players[0], 40, 165, boxW, boxH, true, 1);
        drawPlayerBox(players[1], 360, 165, boxW, boxH, false, 2);
        drawPlayerBox(players[2], 680, 165, boxW, boxH, true, 3);
        ctx.fillStyle = '#64748b';
        ctx.font = 'italic bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('VS', 340, 350);
        ctx.fillText('VS', 660, 350);
    } else if (pCount >= 5) {
        players.slice(0, 6).forEach((pl, idx) => {
            const col = idx % 3;
            const row = Math.floor(idx / 3);
            drawPlayerBox(pl, 40 + col * 320, 165 + row * 380, boxW, boxH, idx % 2 === 0, idx + 1);
        });
    } else {
        drawPlayerBox(players[0], 40, 165, boxW, boxH, true, 1);
        drawPlayerBox(players[1], 370, 165, boxW, boxH, false, 2);
        drawPlayerBox(players[2], 40, 545, boxW, boxH, true, 3);
        drawPlayerBox(players[3], 370, 545, boxW, boxH, false, 4);
        ctx.fillStyle = '#64748b';
        ctx.font = 'italic bold 26px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('VS', W / 2, 350);
        ctx.fillText('VS', W / 2, 730);
    }

    // 5. 하단 경기 핵심 요약 패널
    const summaryH = pCount >= 4 ? 225 : 205;
    ctx.fillStyle = '#171e25';
    ctx.strokeStyle = '#2d3748';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) {
        ctx.roundRect(40, summaryY, W - 80, summaryH, 12);
    } else {
        ctx.rect(40, summaryY, W - 80, summaryH);
    }
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#00e676';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📊 경기 핵심 요약', 65, summaryY + 37);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '16px sans-serif';
    const maxLineW = W - 130;

    let winText = '무승부';
    if (pCount === 2) {
        const s0 = Number(players[0]?.score ?? 0);
        const s1 = Number(players[1]?.score ?? 0);
        const p0Won = Boolean(players[0]?.isWinner);
        const p1Won = Boolean(players[1]?.isWinner);

        if (p0Won && !p1Won) {
            const detailStr = s0 > s1 ? `${s0 - s1}점 차` : `스코어 ${s0} : ${s1}`;
            winText = `${players[0].name} 승리 (${detailStr})`;
        } else if (p1Won && !p0Won) {
            const detailStr = s1 > s0 ? `${s1 - s0}점 차` : `스코어 ${s0} : ${s1}`;
            winText = `${players[1].name} 승리 (${detailStr})`;
        } else if (!p0Won && !p1Won && players[0]?.isWinner === undefined && players[1]?.isWinner === undefined) {
            const winDiff = Math.abs(s0 - s1);
            if (s0 > s1) winText = `${players[0].name} 승리 (${winDiff}점 차)`;
            else if (s1 > s0) winText = `${players[1].name} 승리 (${winDiff}점 차)`;
        }
    } else if (players.length > 0) {
        winText = players.map((p, idx) => `${p.rank || (idx + 1)}등 ${p.name}`).join(' · ');
    }

    ctx.fillText(`• 최종 순위: ${winText}`, 65, summaryY + 75, maxLineW);
    ctx.fillText(`• 경기 소요: 총 ${data.innings || 1}이닝`, 65, summaryY + 110, maxLineW);

    if (players.length > 0) {
        const maxHrPlayer = players.reduce((prev, curr) => ((curr.hr || 0) > (prev.hr || 0) ? curr : prev), players[0]);
        let hrSummary = `${maxHrPlayer.name} (${maxHrPlayer.hr || 0}점 최고 기록)`;
        if (pCount === 2 && (players[0].hr || 0) === (players[1].hr || 0)) {
            hrSummary = `${players[0].name} ${players[0].hr || 0}점 / ${players[1].name} ${players[1].hr || 0}점`;
        }
        ctx.fillText(`• 최고 연속 득점(HR): ${hrSummary}`, 65, summaryY + 145, maxLineW);

        if (pCount >= 4) {
            const line1 = players.slice(0, 2).map(p => `${p.name} ${p.avg}`).join('  vs  ');
            const line2 = players.slice(2, 4).map(p => `${p.name} ${p.avg}`).join('  vs  ');
            ctx.font = '15px sans-serif';
            ctx.fillText(`• 평균 에버리지: ${line1}`, 65, summaryY + 178, maxLineW);
            ctx.fillText(`                        ${line2}`, 65, summaryY + 204, maxLineW);
        } else {
            const avgText = players.map(p => `${p.name} ${p.avg}`).join('  vs  ');
            if (pCount === 3) ctx.font = '15px sans-serif';
            ctx.fillText(`• 평균 에버리지: ${avgText}`, 65, summaryY + 180, maxLineW);
        }
    }

    // 6. 하단 워터마크 안내 문구
    ctx.fillStyle = '#475569';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('스마트 4구 통합 운영 웹 애플리케이션', W / 2, H - 55);
    ctx.fillText('KakaoTalk & BAND 단톡방 공유용 스코어카드', W / 2, H - 32);
}

function downloadScorecardImage() {
    scheduleScorecardAutoCloseIfNeeded();
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas) return;
    const a = document.createElement('a');
    const nowStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const list = currentScorecardData?.players || [];
    const p1Name = list[0]?.name || currentScorecardData?.p1?.name || 'p1';
    const p2Name = list[1]?.name || currentScorecardData?.p2?.name || 'p2';
    const suffix = list.length >= 3 ? `${p1Name}_외_${list.length - 1}명` : `${p1Name}_vs_${p2Name}`;
    a.download = `당구스코어_${nowStr}_${suffix}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
}

async function copyScorecardImage() {
    scheduleScorecardAutoCloseIfNeeded();
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas) return;
    try {
        canvas.toBlob(async function(blob) {
            if (!blob) return alert('이미지 생성에 실패했습니다.');
            if (navigator.clipboard && window.ClipboardItem) {
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                alert('✅ 스코어카드 이미지가 클립보드에 복사되었습니다!\n\n카카오톡 대화창에서 Ctrl + V (또는 붙여넣기) 하시면 바로 전송됩니다.');
            } else {
                alert('현재 브라우저에서는 클립보드 복사를 지원하지 않습니다.\n[이미지 다운로드]를 이용해주세요.');
            }
        });
    } catch (err) {
        console.error(err);
        alert('클립보드 복사 중 오류가 발생했습니다. [이미지 다운로드]를 이용해주세요.');
    }
}

window.fitScorecardCanvasToViewport = fitScorecardCanvasToViewport;
window.openScorecardModal = openScorecardModal;
window.autoUploadScorecardImage = autoUploadScorecardImage;
window.renderScorecardCanvas = renderScorecardCanvas;
window.closeScorecardModal = closeScorecardModal;
window.downloadScorecardImage = downloadScorecardImage;
window.copyScorecardImage = copyScorecardImage;