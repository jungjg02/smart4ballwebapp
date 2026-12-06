// static/js/club_history_detail.js
// 자체 전적 히스토리 이닝별 상세 득점 흐름 펼치기, 단일 선수 플레이 스타일 요약 배지, 경기 핵심 한줄 요약 생성 전담 모듈

// =========================================================================
// 1. 이닝별 타점 배지 및 단일 선수 스타일 요약
// =========================================================================

function formatInningBadgesInline(innsArr, cushionStart) {
    if (!Array.isArray(innsArr) || innsArr.length === 0) {
        return '<span style="color:#666;">상세 이닝 타점 기록 없음</span>';
    }
    return innsArr.map((p, idx) => {
        const innNo = idx + 1;
        const isCushion = cushionStart > 0 && innNo >= cushionStart;
        let bg = '#1e2228';
        let color = '#94a3b8';
        if (p >= 4) { bg = '#ff9800'; color = '#000'; }
        else if (p >= 2) { bg = '#2196F3'; color = '#fff'; }
        else if (p === 1) { bg = '#334155'; color = '#fff'; }
        else if (p < 0) { bg = '#7f1d1d'; color = '#fca5a5'; }

        return `<span style="display:inline-block; min-width:22px; text-align:center; padding:2px 5px; margin:1px 2px; background:${bg}; color:${color}; border:${isCushion ? '1.5px solid #ff9800' : '1px solid #2d333b'}; border-radius:4px; font-size:0.82em; font-weight:${p !== 0 ? 'bold' : 'normal'};" title="${innNo}이닝${isCushion ? ' (마무리 쿠션 구간)' : ''}: ${p}점">${innNo}이닝:<strong>${p}</strong></span>`;
    }).join('');
}

function summarizeSinglePlayerInningStyle(innsArr, targetScore, cushionStart, totalInnings) {
    if (!Array.isArray(innsArr) || innsArr.length === 0) {
        return { badge: '📊 기록 없음', color: '#94a3b8', bg: 'rgba(148,163,184,0.12)' };
    }
    const innsCnt = Math.max(1, totalInnings || innsArr.length);
    const tScore = Math.max(1, targetScore || 10);
    const totalPts = innsArr.reduce((acc, v) => acc + (Number(v) || 0), 0);
    const blanks = innsArr.filter(v => (Number(v) || 0) <= 0).length;
    const blankRate = (blanks / innsCnt) * 100;
    const hr = Math.max(0, ...innsArr.map(v => Number(v) || 0));
    const highPts = innsArr.filter(v => (Number(v) || 0) >= 3).reduce((acc, v) => acc + (Number(v) || 0), 0);
    const highShare = totalPts > 0 ? (highPts / totalPts) * 100 : 0;

    const earlySlice = innsArr.slice(0, Math.min(5, innsCnt));
    const lateSlice = innsArr.slice(Math.max(0, innsCnt - 5));
    const earlyAvg = earlySlice.length ? earlySlice.reduce((a, b) => a + b, 0) / earlySlice.length : 0;
    const lateAvg = lateSlice.length ? lateSlice.reduce((a, b) => a + b, 0) / lateSlice.length : 0;

    if (cushionStart > 0) {
        const spent = Math.max(1, innsCnt - cushionStart + 1);
        if (spent >= 4) {
            return { badge: `⚠️ 쿠션 고전 (${spent}이닝)`, color: '#fbbf24', bg: 'rgba(251,191,36,0.15)' };
        }
    }

    if (highShare >= 40 || hr >= Math.max(4, Math.round(tScore * 0.35))) {
        return { badge: `🔥 폭발적 몰아치기형 (HR ${hr})`, color: '#fb923c', bg: 'rgba(251,146,60,0.16)' };
    }
    if (blankRate <= 35 && innsCnt >= 4) {
        return { badge: `🛡️ 안정적 적립형 (공타 ${Math.round(blankRate)}%)`, color: '#34d399', bg: 'rgba(52,211,153,0.15)' };
    }
    if (earlyAvg > 0 && earlyAvg >= lateAvg * 1.3 && innsCnt >= 5) {
        return { badge: '⚡ 초반 기선제압형', color: '#38bdf8', bg: 'rgba(56,189,248,0.15)' };
    }
    if (lateAvg > 0 && lateAvg >= earlyAvg * 1.3 && innsCnt >= 6) {
        return { badge: '🏃 후반 뒷심형', color: '#c084fc', bg: 'rgba(192,132,252,0.15)' };
    }
    return { badge: '⚖️ 균형 운영형', color: '#cbd5e1', bg: 'rgba(148,163,184,0.14)' };
}

// =========================================================================
// 2. 경기 핵심 한줄 요약 생성기
// =========================================================================

function buildHistoryMatchHighlightSummary(m, p1Inns, p2Inns) {
    const innsCnt = Math.max(1, Number(m.innings) || 1);
    const t1 = Math.max(1, Math.floor((Number(m.p1_handicap) || 100) / 10));
    const t2 = Math.max(1, Math.floor((Number(m.p2_handicap) || 100) / 10));
    const s1 = Number(m.score1) || 0;
    const s2 = Number(m.score2) || 0;
    const winner = m.winner || '무승부';

    if (Array.isArray(m.participants) && m.participants.length >= 3) {
        return `총 ${innsCnt}이닝까지 진행된 다자간 경쟁에서 ${winner} 선수가 1위 달성`;
    }

    if (winner === '무승부') {
        return `총 ${innsCnt}이닝까지 팽팽한 균형 끝에 우열을 가리지 못한 무승부`;
    }

    const arr1 = Array.isArray(p1Inns) ? p1Inns.slice(0, innsCnt) : [];
    const arr2 = Array.isArray(p2Inns) ? p2Inns.slice(0, innsCnt) : [];
    while (arr1.length < innsCnt) arr1.push(0);
    while (arr2.length < innsCnt) arr2.push(0);

    let cum1 = 0, cum2 = 0;
    let maxP1LeadPct = 0, maxP2LeadPct = 0;
    let leadChanges = 0, prevLeader = 0;

    for (let i = 0; i < innsCnt; i++) {
        cum1 += (Number(arr1[i]) || 0);
        cum2 += (Number(arr2[i]) || 0);
        const diff = (cum1 / t1) * 100 - (cum2 / t2) * 100;
        if (i >= 1) {
            if (diff > maxP1LeadPct) maxP1LeadPct = diff;
            if (-diff > maxP2LeadPct) maxP2LeadPct = -diff;
        }
        const curLeader = diff > 3 ? 1 : (diff < -3 ? -1 : 0);
        if (curLeader !== 0 && prevLeader !== 0 && curLeader !== prevLeader) {
            leadChanges++;
        }
        if (curLeader !== 0) prevLeader = curLeader;
    }

    const p1Won = (winner === m.p1_name);
    const wScore = p1Won ? s1 : s2;
    const lScore = p1Won ? s2 : s1;
    const wTarget = p1Won ? t1 : t2;
    const lTarget = p1Won ? t2 : t1;
    const wArr = p1Won ? arr1 : arr2;
    const wHr = Math.max(0, ...wArr.map(v => Number(v) || 0));
    const wBlanks = wArr.filter(v => (Number(v) || 0) <= 0).length;
    const wCushion = Number(p1Won ? m.p1_cushion_start_inning : m.p2_cushion_start_inning) || 0;
    const lCushion = Number(p1Won ? m.p2_cushion_start_inning : m.p1_cushion_start_inning) || 0;
    const oppMaxLeadPct = p1Won ? maxP2LeadPct : maxP1LeadPct;
    const winMaxLeadPct = p1Won ? maxP1LeadPct : maxP2LeadPct;

    let msg = '';
    if (lCushion > 0 && (wCushion === 0 || lCushion < wCushion) && wScore >= wTarget) {
        msg = `상대가 먼저 마무리 쿠션에 진입했으나 고전하는 사이 ${winner} 선수가 뒤집은 짜릿한 역전승`;
    } else if (oppMaxLeadPct >= 25 && innsCnt >= 4) {
        msg = `초중반 열세를 뒤집고 후반 집중력으로 일궈낸 ${winner} 선수의 대역전승`;
    } else if (wHr >= Math.max(4, Math.round(wTarget * 0.35))) {
        msg = `한 이닝 ${wHr}점 장타 폭발로 단숨에 승기를 잡은 ${winner} 선수의 화끈한 공격승`;
    } else if (leadChanges >= 3 || (lScore / lTarget >= 0.85 && wScore >= wTarget)) {
        msg = `엎치락뒤치락 시소게임 끝에 막판 집중력으로 갈린 명승부`;
    } else if (winMaxLeadPct >= 25 && oppMaxLeadPct < 5 && innsCnt >= 3) {
        msg = `초반부터 주도권을 쥐고 한 번도 리드를 내주지 않은 ${winner} 선수의 완승`;
    } else if (innsCnt >= 5 && (wBlanks / innsCnt) <= 0.25) {
        msg = `공타를 최소화하며 매 이닝 차곡차곡 점수를 쌓은 ${winner} 선수의 안정적 운영승`;
    } else if (wScore < wTarget && lScore < lTarget) {
        msg = `제한 ${innsCnt}이닝 종료 후 목표 달성률 우위로 거둔 ${winner} 선수의 판정승`;
    } else {
        msg = `총 ${innsCnt}이닝 공방 끝에 ${winner} 선수가 침착하게 마무리한 승리`;
    }

    if (wCushion > 0 && wScore >= wTarget) {
        const spent = Math.max(1, innsCnt - wCushion + 1);
        if (spent === 1) msg += ' (마무리 쿠션 원샷원킬)';
        else if (spent >= 4) msg += ` (쿠션 ${spent}이닝 진땀 마무리)`;
    }

    return msg;
}

// =========================================================================
// 3. 상세 이닝 행 토글 및 비동기 데이터 조회·확장 렌더링
// =========================================================================

function fetchAndExpandInningsDetail(matchId, clubName, detailRow) {
    fetch(`/api/clubs/history/match/${matchId}`)
        .then(res => res.json())
        .then(m => {
            if (m.status === 'error') {
                alert(m.message || '상세 경기 기록을 불러올 수 없습니다.');
                detailRow.style.display = 'none';
                return;
            }

            const inn = Math.max(1, m.innings || 1);
            let playersData = [];

            if (Array.isArray(m.participants) && m.participants.length >= 3) {
                playersData = m.participants;
            } else {
                let p1Inns = []; let p2Inns = [];
                try { p1Inns = typeof m.p1_innings_json === 'string' ? JSON.parse(m.p1_innings_json || '[]') : m.p1_innings_json; } catch (e) { p1Inns = []; }
                try { p2Inns = typeof m.p2_innings_json === 'string' ? JSON.parse(m.p2_innings_json || '[]') : m.p2_innings_json; } catch (e) { p2Inns = []; }
                playersData = [
                    { name: m.p1_name, handicap: m.p1_handicap || 100, score: m.score1, highRun: m.p1_highrun, cushionStartInning: m.p1_cushion_start_inning, inningsCount: inn, inningsBreakdown: p1Inns },
                    { name: m.p2_name, handicap: m.p2_handicap || 100, score: m.score2, highRun: m.p2_highrun, cushionStartInning: m.p2_cushion_start_inning, inningsCount: inn, inningsBreakdown: p2Inns }
                ];
            }

            const matchSummaryText = buildHistoryMatchHighlightSummary(m, playersData[0]?.inningsBreakdown, playersData[1]?.inningsBreakdown);
            const tournamentBannerHtml = (m.match_type === 'tournament')
                ? `<div style="background:rgba(245,158,11,0.16); border-left:3px solid #f59e0b; padding:5px 10px; border-radius:5px; margin-bottom:7px; font-size:0.84em; color:#fde68a;">
                       <strong style="color:#fbbf24;">🥇 대진표 토너먼트 대회 경기</strong>${m.tournament_round ? ` · 라운드: <strong>${escapeHtml(m.tournament_round)}</strong>` : ''}
                   </div>`
                : '';

            let playerRowsHtml = playersData.map((p, idx) => {
                const pInns = Math.max(1, p.inningsCount || inn);
                const pTarget = Math.max(1, Math.floor((p.handicap || 100) / 10));
                const pAvg = ((p.score || 0) / pInns).toFixed(3);
                const pStyle = summarizeSinglePlayerInningStyle(p.inningsBreakdown, pTarget, p.cushionStartInning || 0, pInns);

                let rankLabel = '';
                if (playersData.length >= 3) {
                    if (p.rank === 1 || m.winner === p.name) rankLabel = `<span style="color:#ffd700; font-weight:900; margin-right:4px;">👑 1위</span>`;
                    else rankLabel = `<span style="color:#aaa; font-size:0.9em; margin-right:4px;">${p.rank || (idx + 1)}위</span>`;
                }

                return `
                    <div style="line-height:1.9; padding:4px 0; border-bottom: ${idx < playersData.length - 1 ? '1px solid #1e242b' : 'none'};">
                        <span style="display:inline-block; min-width:160px; font-weight:bold; color:${idx === 0 ? '#00e676' : '#38bdf8'};">
                            ${rankLabel}${escapeHtml(p.name)} <small style="color:#aaa;">(Avg ${pAvg} / HR ${p.highRun || 0})</small>:
                        </span>
                        <span style="display:inline-block; background:${pStyle.bg}; color:${pStyle.color}; border:1px solid ${pStyle.color}; font-size:0.76em; font-weight:bold; padding:1px 7px; border-radius:10px; margin-right:6px;">${pStyle.badge}</span>
                        ${formatInningBadgesInline(p.inningsBreakdown, p.cushionStartInning || 0)}
                    </div>
                `;
            }).join('');

            const cell = detailRow.querySelector('td');
            if (cell) {
                cell.innerHTML = `
                    <div style="background:#12161b; border:1px solid #2e3744; border-radius:8px; padding:10px 14px; text-align:left;">
                        ${tournamentBannerHtml}
                        <div style="background:rgba(168,85,247,0.12); border-left:3px solid #a855f7; padding:6px 10px; border-radius:5px; margin-bottom:9px; font-size:0.86em; color:#f3e8ff;">
                            <strong style="color:#d8b4fe;">📝 경기 핵심 한줄 요약:</strong> ${escapeHtml(matchSummaryText)}
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
                            <strong style="color:#38bdf8; font-size:0.9em;">📊 참가자 전체 이닝별 득점 흐름 상세보기 (최대 ${inn}이닝)</strong>
                            <span style="font-size:0.78em; color:#888;">※ 주황 테두리: 마무리 쿠션 진입 구간 | 파랑: 2~3점 | 주황배경: 4점 이상 장타</span>
                        </div>
                        ${playerRowsHtml}
                    </div>
                `;
            }
        })
        .catch(() => {
            alert('이닝 상세 정보를 불러오지 못했습니다.');
            detailRow.style.display = 'none';
        });
}

function toggleHistoryInningsDetail(matchId, clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const detailRow = document.getElementById(`histInningDetail_${clubId}_${matchId}`);
    if (!detailRow) return;

    if (detailRow.style.display === 'table-row') {
        detailRow.style.display = 'none';
        return;
    }

    detailRow.style.display = 'table-row';
    const cell = detailRow.querySelector('td');
    if (cell) {
        cell.innerHTML = '<div style="padding:15px; color:#aaa; text-align:center;">상세 데이터를 불러오는 중...</div>';
    }

    fetchAndExpandInningsDetail(matchId, clubName, detailRow);
}

// 전역 바인딩
window.formatInningBadgesInline = formatInningBadgesInline;
window.summarizeSinglePlayerInningStyle = summarizeSinglePlayerInningStyle;
window.buildHistoryMatchHighlightSummary = buildHistoryMatchHighlightSummary;
window.fetchAndExpandInningsDetail = fetchAndExpandInningsDetail;
window.toggleHistoryInningsDetail = toggleHistoryInningsDetail;