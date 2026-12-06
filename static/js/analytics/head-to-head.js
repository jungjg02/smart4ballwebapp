// static/js/analytics/head-to-head.js
// [분할] 원본: static/js/analytics.js (L915–L1223) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: head-to-head modal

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
    content.innerHTML = `<p style="text-align:center; color:#aaa; padding:25px;">'${escapeHtml(p1Name)}' vs '${escapeHtml(p2Name)}' 맞대결 전적을 분석하고 있습니다...</p>`;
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
            content.innerHTML = `<p style="color:#ff5252; text-align:center; padding:20px;">맞대결 전적 로드 실패: ${escapeHtml(err.message)}</p>`;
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
                <p style="font-size:0.88em; color:#aaa;">[${escapeHtml(p1.name)}] 선수와 [${escapeHtml(p2.name)}] 선수가 함께 치른 정식 경기 전적이 쌓이면 상대 전적과 맞대결 에버리지가 이곳에 자동 집계됩니다.</p>
            </div>
        `;
        return;
    }

    const p1WinPct = data.p1_win_rate || 0.0;
    const p2WinPct = data.p2_win_rate || 0.0;
    const p1FormerHtml = (Array.isArray(p1.former_names) && p1.former_names.length > 0)
        ? `<div style="font-size:0.75em; color:#a5b4fc;">(구: ${p1.former_names.map(escapeHtml).join(', ')})</div>`
        : '';
    const p2FormerHtml = (Array.isArray(p2.former_names) && p2.former_names.length > 0)
        ? `<div style="font-size:0.75em; color:#a5b4fc;">(구: ${p2.former_names.map(escapeHtml).join(', ')})</div>`
        : '';

    const matchesRows = (data.matches || []).map(m => {
        const isP1Win = m.winner === p1.name;
        const isP2Win = m.winner === p2.name;
        const resultBadge = isP1Win
            ? `<span style="color:#00e676; font-weight:bold;">${escapeHtml(p1.name)} 승</span>`
            : (isP2Win ? `<span style="color:#38bdf8; font-weight:bold;">${escapeHtml(p2.name)} 승</span>` : `<span style="color:#aaa;">무승부</span>`);

        const isFriendly = m.match_type === 'friendly';
        const isTournament = m.match_type === 'tournament';
        const typeBadge = isFriendly
            ? `<span style="background:rgba(255,152,0,0.2); color:#ff9800; border:1px solid #ff9800; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">친선</span>`
            : (isTournament ? `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">대회</span>`
                            : `<span style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid #38bdf8; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">공식</span>`);
        const tRoundLabel = (isTournament && m.tournament_round) ? `<div style="font-size:0.72em; color:#fbbf24; margin-top:2px;">${escapeHtml(m.tournament_round)}</div>` : '';

        const p1RecNote = (m.p1_recorded_name && m.p1_recorded_name !== p1.name)
            ? `<div style="font-size:0.72em; color:#a5b4fc;">[당시: ${escapeHtml(m.p1_recorded_name)}]</div>`
            : '';
        const p2RecNote = (m.p2_recorded_name && m.p2_recorded_name !== p2.name)
            ? `<div style="font-size:0.72em; color:#a5b4fc;">[당시: ${escapeHtml(m.p2_recorded_name)}]</div>`
            : '';

        let cInfo = '';
        if (m.p1_cushion_start > 0 || m.p2_cushion_start > 0) {
            let p1C = m.p1_cushion_start > 0 ? `${escapeHtml(p1.name)} ${m.p1_cushion_start}이닝 진입` : '';
            let p2C = m.p2_cushion_start > 0 ? `${escapeHtml(p2.name)} ${m.p2_cushion_start}이닝 진입` : '';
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
                        <span style="font-size:0.8em; color:#aaa; background:#222; padding:2px 8px; border-radius:4px;">${escapeHtml(p1.club)}</span>
                        <div style="font-size:1.4em; font-weight:bold; color:#00e676; margin-top:4px;">${escapeHtml(p1.name)}</div>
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
                        <span style="font-size:0.8em; color:#aaa; background:#222; padding:2px 8px; border-radius:4px;">${escapeHtml(p2.club)}</span>
                        <div style="font-size:1.4em; font-weight:bold; color:#38bdf8; margin-top:4px;">${escapeHtml(p2.name)}</div>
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

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.openHeadToHeadModal = openHeadToHeadModal;
window.closeHeadToHeadModal = closeHeadToHeadModal;
window.switchH2HPlayers = switchH2HPlayers;
