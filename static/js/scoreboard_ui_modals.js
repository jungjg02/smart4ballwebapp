// static/js/scoreboard_ui_modals.js
// 점수판 경기 시작 전 닉네임 클릭 선수 선택·교체 모달(동호회 회원 검색 + 게스트 직접 입력 · 대회전 임의 교체 보호), 자리 교대 및 공 색상 교대(시작 후 잠금 · 흰공 선공 턴 동기화), 전체화면 유지형 닫기 확인 모달 전담 모듈

const SB_PLAYER_SELECT_HC_PRESETS = [30, 50, 80, 100, 120, 150, 180, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1500, 2000];
let __sbPlayerSelectTargetIndex = 0;

// =========================================================================
// 1. 게임 시작 전 점수판 내 닉네임 클릭 시 선수 선택·교체 모달
//    - 일반 공식/친선전 시작 전(!sbState.isMatchStarted): 닉네임 클릭 시 선수 선택 모달 표시
//    - 토너먼트 대회전 또는 게임 시작 후: 대진 보호 및 점수판 득점·차례 영역으로 동작
// =========================================================================

function isSbNicknameSelectionAllowed() {
    if (typeof sbState === 'undefined' || !sbState || !Array.isArray(sbState.players)) return false;
    if (sbState.matchFinished) return false;
    if (sbState.isTournamentTableMatch || sbState.matchType === 'tournament') return false;
    return !sbState.isMatchStarted && !sbState.bankingCompleted && (typeof proMatchElapsedSeconds === 'undefined' || proMatchElapsedSeconds === 0);
}

function escapeSbSelectHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function escapeSbSelectJs(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function resolveTargetByCurrentRule(handicapVal) {
    const hc = Math.max(1, parseInt(handicapVal, 10) || 100);
    const customCfg = (typeof resolveLatestCustomRuleForUI === 'function') ? resolveLatestCustomRuleForUI() : null;
    if (sbState && sbState.gameRule === '2p_4ball_100') {
        return 100;
    }
    if (customCfg) {
        if (customCfg.handicap_mode === 'n_ball') {
            return Math.max(1, parseInt(customCfg.n_ball_target, 10) || 100);
        }
        if (customCfg.handicap_mode === 'unlimited') {
            return 999999;
        }
    }
    return Math.max(1, Math.floor(hc / 10));
}

function ensureSbPlayerSelectModal() {
    let overlay = document.getElementById('sbPlayerSelectOverlay');
    if (overlay) return overlay;

    const hostShell = document.querySelector('#scoreModal .pro-sb-shell') || document.body;
    const hcOptionsHtml = SB_PLAYER_SELECT_HC_PRESETS
        .map(v => `<option value="${v}" ${v === 100 ? 'selected' : ''}>${v}점</option>`)
        .join('');

    const modalHtml = `
        <div id="sbPlayerSelectOverlay" class="pro-sb-drawer-backdrop" style="display: none; z-index: 4800;" onclick="if(event.target.id==='sbPlayerSelectOverlay') closeSbPlayerSelectModal();">
            <div class="pro-sb-drawer-box" style="max-width: 580px; border-color: #00e676;">
                <div class="pro-sb-drawer-header">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <h3 id="sbPlayerSelectTitle" style="margin: 0; color: #00e676; font-size: 1.15em;">👤 선수 선택</h3>
                        <span id="sbPlayerSelectCurrentBadge" class="sb-device-profile-badge">현재: -</span>
                    </div>
                    <button type="button" class="btn-danger" onclick="closeSbPlayerSelectModal()" style="padding: 6px 14px; font-size: 0.92em;">닫기</button>
                </div>

                <div style="display: flex; gap: 6px; margin-bottom: 8px; flex-wrap: wrap;">
                    <select id="sbPlayerSelectClubFilter" onchange="renderSbPlayerSelectGrid()" style="background: #0d1117; color: #ffeb3b; border: 1px solid #334155; border-radius: 6px; padding: 6px 9px; font-weight: bold; font-size: 0.88em; min-width: 135px;">
                        <option value="ALL">전체 동호회</option>
                    </select>
                    <input type="text" id="sbPlayerSelectSearchInput" placeholder="🔍 선수 이름 검색..." oninput="renderSbPlayerSelectGrid()" style="flex: 1; min-width: 130px; background: #0d1117; color: #fff; border: 1px solid #334155; border-radius: 6px; padding: 6px 10px; font-size: 0.9em;">
                </div>

                <div id="sbPlayerSelectGrid" class="pro-sb-drawer-scroll" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); gap: 7px; max-height: 44vh; padding: 4px 2px;"></div>

                <div style="margin-top: 10px; padding-top: 10px; border-top: 1px solid #2d3748; flex-shrink: 0;">
                    <div style="font-size: 0.84em; color: #38bdf8; font-weight: bold; margin-bottom: 6px;">✍️ 게스트 직접 입력</div>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                        <input type="text" id="sbPlayerSelectGuestName" placeholder="게스트 이름" onkeydown="if(event.key==='Enter') applySbGuestPlayerSelection();" style="flex: 1 1 120px; min-width: 110px; background: #0d1117; color: #fff; border: 1px solid #334155; border-radius: 6px; padding: 7px 9px; font-size: 0.9em;">
                        <select id="sbPlayerSelectGuestHcSel" onchange="document.getElementById('sbPlayerSelectGuestHcInput').value = this.value;" style="background: #0d1117; color: #00e676; border: 1px solid #334155; border-radius: 6px; padding: 7px 6px; font-weight: bold; font-size: 0.88em;">
                            ${hcOptionsHtml}
                        </select>
                        <input type="number" id="sbPlayerSelectGuestHcInput" value="100" min="1" max="10000" oninput="const s=document.getElementById('sbPlayerSelectGuestHcSel'); if(s){ s.value = Array.from(s.options).some(o=>o.value===this.value) ? this.value : ''; }" style="width: 72px; background: #0d1117; color: #00e676; border: 1px solid #334155; border-radius: 6px; padding: 7px 6px; text-align: center; font-weight: bold; font-size: 0.9em;">
                        <button type="button" onclick="applySbGuestPlayerSelection()" style="background: #00e676; color: #000; border: none; border-radius: 6px; padding: 7px 14px; font-weight: 900; font-size: 0.9em; cursor: pointer;">게스트 적용</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    hostShell.insertAdjacentHTML('beforeend', modalHtml);
    return document.getElementById('sbPlayerSelectOverlay');
}

function closeSbPlayerSelectModal() {
    const overlay = document.getElementById('sbPlayerSelectOverlay');
    if (overlay) overlay.style.display = 'none';
}

function openSbPlayerSelectModal(playerIndex) {
    if (sbState && (sbState.isTournamentTableMatch || sbState.matchType === 'tournament')) {
        if (typeof showInlineScoreboardNotice === 'function') {
            showInlineScoreboardNotice('🔒 대회 대진 경기는 배정 선수를 변경할 수 없습니다. ([⇄ 자리] · [🎱 공] 이용)', 2500);
        }
        return;
    }

    if (!isSbNicknameSelectionAllowed()) {
        return;
    }

    const idx = Math.max(0, Math.min((sbState.players.length || 1) - 1, parseInt(playerIndex, 10) || 0));
    __sbPlayerSelectTargetIndex = idx;

    const overlay = ensureSbPlayerSelectModal();
    const curPlayer = sbState.players[idx];
    const titleEl = document.getElementById('sbPlayerSelectTitle');
    const badgeEl = document.getElementById('sbPlayerSelectCurrentBadge');
    const searchEl = document.getElementById('sbPlayerSelectSearchInput');
    const guestNameEl = document.getElementById('sbPlayerSelectGuestName');
    const guestHcEl = document.getElementById('sbPlayerSelectGuestHcInput');
    const guestHcSel = document.getElementById('sbPlayerSelectGuestHcSel');

    let slotLabel = `선수 ${idx + 1}`;
    if (sbState.gameRule === 'team_2v2_special' && sbState.players.length === 4) {
        slotLabel = (idx % 2 === 0) ? `A팀 선수 ${Math.floor(idx / 2) + 1}` : `B팀 선수 ${Math.floor(idx / 2) + 1}`;
    }

    if (titleEl) titleEl.innerText = `👤 ${slotLabel} 선택`;
    if (badgeEl && curPlayer) {
        badgeEl.innerText = `현재: ${curPlayer.name} (${curPlayer.handicap || 100}점)`;
    }
    if (searchEl) searchEl.value = '';
    if (guestNameEl) {
        guestNameEl.value = curPlayer && curPlayer.isGuest ? curPlayer.name.replace(/\(게스트\)$/, '') : '';
    }
    const initHc = curPlayer ? (parseInt(curPlayer.handicap, 10) || 100) : 100;
    if (guestHcEl) guestHcEl.value = initHc;
    if (guestHcSel) {
        guestHcSel.value = SB_PLAYER_SELECT_HC_PRESETS.includes(initHc) ? String(initHc) : '';
    }

    populateSbPlayerSelectClubFilter();
    renderSbPlayerSelectGrid();
    overlay.style.display = 'flex';

    if ((!Array.isArray(cachedPlayers) || cachedPlayers.length === 0)) {
        fetch(`/api/players?t=${Date.now()}`, { cache: 'no-store' })
            .then(r => r.json())
            .then(list => {
                if (Array.isArray(list)) {
                    cachedPlayers = list;
                    populateSbPlayerSelectClubFilter();
                    renderSbPlayerSelectGrid();
                }
            })
            .catch(() => {});
    }
}

function populateSbPlayerSelectClubFilter() {
    const sel = document.getElementById('sbPlayerSelectClubFilter');
    if (!sel) return;

    const currentClub = (typeof activeClubContext !== 'undefined' && activeClubContext)
        ? activeClubContext
        : ((typeof assignedClubName !== 'undefined' && assignedClubName) ? assignedClubName : '');

    const clubSet = new Set();
    if (currentClub) clubSet.add(currentClub);
    (Array.isArray(cachedClubs) ? cachedClubs : []).forEach(c => {
        if (c && c.name) clubSet.add(c.name);
    });
    (Array.isArray(cachedPlayers) ? cachedPlayers : []).forEach(p => {
        if (p && p.club) clubSet.add(p.club);
    });

    const opts = ['<option value="ALL">전체 동호회 선수</option>'];
    clubSet.forEach(cName => {
        const label = (cName === currentClub) ? `★ ${cName} (현재)` : cName;
        opts.push(`<option value="${escapeSbSelectHtml(cName)}">${escapeSbSelectHtml(label)}</option>`);
    });
    sel.innerHTML = opts.join('');
    sel.value = 'ALL';
}

function renderSbPlayerSelectGrid() {
    const gridEl = document.getElementById('sbPlayerSelectGrid');
    if (!gridEl) return;

    const clubFilter = document.getElementById('sbPlayerSelectClubFilter')?.value || 'ALL';
    const keyword = (document.getElementById('sbPlayerSelectSearchInput')?.value || '').trim().toLowerCase();
    const currentClub = (typeof activeClubContext !== 'undefined' && activeClubContext)
        ? activeClubContext
        : ((typeof assignedClubName !== 'undefined' && assignedClubName) ? assignedClubName : '');

    const attSet = (currentClub && typeof getClubAttendanceSet === 'function')
        ? getClubAttendanceSet(currentClub)
        : new Set();

    const curTargetPlayer = sbState.players[__sbPlayerSelectTargetIndex];
    const otherSlotNames = new Map();
    sbState.players.forEach((pl, i) => {
        if (i !== __sbPlayerSelectTargetIndex && pl && pl.name) {
            otherSlotNames.set(pl.name, i + 1);
        }
    });

    let list = Array.isArray(cachedPlayers) ? [...cachedPlayers] : [];
    if (clubFilter !== 'ALL') {
        list = list.filter(p => (p.club || '소속없음') === clubFilter);
    }
    if (keyword) {
        list = list.filter(p =>
            (p.name && p.name.toLowerCase().includes(keyword)) ||
            (p.club && p.club.toLowerCase().includes(keyword))
        );
    }

    list.sort((a, b) => {
        const aAtt = attSet.has(a.name) && !a.is_playing;
        const bAtt = attSet.has(b.name) && !b.is_playing;
        if (aAtt !== bAtt) return aAtt ? -1 : 1;

        const aSameClub = (a.club === currentClub);
        const bSameClub = (b.club === currentClub);
        if (aSameClub !== bSameClub) return aSameClub ? -1 : 1;

        return (a.name || '').localeCompare(b.name || '', 'ko');
    });

    if (list.length === 0) {
        gridEl.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; color: #94a3b8; padding: 20px; font-size: 0.9em;">검색 조건에 맞는 등록 선수가 없습니다.<br>아래에서 게스트 이름을 직접 입력하여 적용할 수 있습니다.</div>';
        return;
    }

    gridEl.innerHTML = list.map(p => {
        const pName = p.name || '';
        const pHc = parseInt(p.handicap, 10) || 100;
        const pClub = p.club || '소속없음';
        const isCurrentSlot = curTargetPlayer && curTargetPlayer.name === pName;
        const otherSeatNo = otherSlotNames.get(pName);
        const isAtt = attSet.has(pName);
        const isBusy = Boolean(p.is_playing) && !isCurrentSlot && !otherSeatNo;

        let borderStyle = 'border: 1.5px solid #334155; background: #161b22;';
        let statusTag = '';
        if (isCurrentSlot) {
            borderStyle = 'border: 2px solid #00e676; background: #152b20;';
            statusTag = '<span style="background:#00e676; color:#000; font-size:0.7em; font-weight:900; padding:1px 5px; border-radius:4px;">현재 선택</span>';
        } else if (otherSeatNo) {
            borderStyle = 'border: 1.5px solid #38bdf8; background: #132333;';
            statusTag = `<span style="background:#38bdf8; color:#000; font-size:0.7em; font-weight:900; padding:1px 5px; border-radius:4px;">${otherSeatNo}번과 교대</span>`;
        } else if (isBusy) {
            borderStyle = 'border: 1px solid #334155; background: #12151a; opacity: 0.45;';
            statusTag = '<span style="background:#475569; color:#cbd5e1; font-size:0.7em; font-weight:bold; padding:1px 5px; border-radius:4px;">타대 경기중</span>';
        } else if (isAtt) {
            borderStyle = 'border: 1.5px solid #10b981; background: #13221c;';
            statusTag = '<span style="color:#00e676; font-size:0.72em; font-weight:bold;">★출석</span>';
        }

        const clickAttr = isBusy
            ? `onclick="if(typeof showInlineScoreboardNotice==='function') showInlineScoreboardNotice('⚠️ 다른 당구대에서 경기 중인 선수입니다.', 2000);"`
            : `onclick="applySbPlayerSelection('${escapeSbSelectJs(pName)}', ${pHc}, false)"`;

        return `
            <div ${clickAttr} style="${borderStyle} border-radius: 8px; padding: 8px 10px; cursor: ${isBusy ? 'not-allowed' : 'pointer'}; display: flex; flex-direction: column; justify-content: space-between; gap: 4px; transition: transform 0.1s;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 4px;">
                    <strong style="color: #ffffff; font-size: 0.96em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeSbSelectHtml(pName)}</strong>
                    <span style="color: #00e676; font-weight: 900; font-size: 0.88em; flex-shrink: 0;">${pHc}</span>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 4px;">
                    <span style="color: #94a3b8; font-size: 0.76em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeSbSelectHtml(pClub)}</span>
                    ${statusTag}
                </div>
            </div>
        `;
    }).join('');
}

function applySbPlayerSelection(selectedName, selectedHandicap, isGuest = false) {
    if (!isSbNicknameSelectionAllowed()) {
        closeSbPlayerSelectModal();
        return;
    }

    const idx = __sbPlayerSelectTargetIndex;
    const targetPlayer = sbState.players[idx];
    if (!targetPlayer) return;

    const cleanName = String(selectedName || '').trim();
    const cleanHc = Math.max(1, parseInt(selectedHandicap, 10) || 100);
    if (!cleanName) return;

    // 다른 슬롯에 동일 선수가 이미 배치되어 있다면 해당 슬롯과 선수 정보를 자동 맞교환
    const existingOtherIdx = sbState.players.findIndex((pl, i) => i !== idx && pl && pl.name === cleanName);
    if (existingOtherIdx >= 0) {
        const otherPlayer = sbState.players[existingOtherIdx];
        const prevName = targetPlayer.name;
        const prevHc = targetPlayer.handicap;
        const prevTarget = targetPlayer.target;
        const prevGuest = Boolean(targetPlayer.isGuest);
        const prevBracketSlot = targetPlayer.bracketSlot;

        targetPlayer.name = otherPlayer.name;
        targetPlayer.handicap = otherPlayer.handicap;
        targetPlayer.target = otherPlayer.target;
        targetPlayer.isGuest = Boolean(otherPlayer.isGuest);
        targetPlayer.bracketSlot = otherPlayer.bracketSlot;

        otherPlayer.name = prevName;
        otherPlayer.handicap = prevHc;
        otherPlayer.target = prevTarget;
        otherPlayer.isGuest = prevGuest;
        otherPlayer.bracketSlot = prevBracketSlot;

        if (activeClubContext && typeof saveLastPlayedPlayersForClub === 'function') {
            saveLastPlayedPlayersForClub(activeClubContext, activeTableNoContext, sbState.players);
        }

        closeSbPlayerSelectModal();
        if (typeof recordAction === 'function') {
            recordAction(`선수 자리 맞교환 (${targetPlayer.name} ↔ ${otherPlayer.name})`);
        }
        if (typeof speak === 'function') {
            speak(`${targetPlayer.name}, ${otherPlayer.name} 자리 교대`);
        }
        if (typeof updateScoreboardUI === 'function') {
            updateScoreboardUI();
        }
        return;
    }

    targetPlayer.name = cleanName;
    targetPlayer.handicap = cleanHc;
    targetPlayer.target = resolveTargetByCurrentRule(cleanHc);
    targetPlayer.isGuest = Boolean(isGuest);

    // 게스트 포함 여부에 따라 경기 유형(official / friendly) 자동 동기화 (대회전 제외)
    if (sbState.matchType !== 'tournament') {
        const anyGuest = sbState.players.some(pl => Boolean(pl && pl.isGuest));
        sbState.matchType = anyGuest ? 'friendly' : 'official';
    }

    if (activeClubContext && typeof saveLastPlayedPlayersForClub === 'function') {
        saveLastPlayedPlayersForClub(activeClubContext, activeTableNoContext, sbState.players);
    }

    closeSbPlayerSelectModal();
    if (typeof recordAction === 'function') {
        recordAction(`선수 ${idx + 1} 변경: ${cleanName}(${cleanHc}점)`);
    }
    if (typeof speak === 'function') {
        speak(`${cleanName} 선수 선택`);
    }
    if (typeof updateScoreboardUI === 'function') {
        updateScoreboardUI();
    }
}

function applySbGuestPlayerSelection() {
    const nameInp = document.getElementById('sbPlayerSelectGuestName');
    const hcInp = document.getElementById('sbPlayerSelectGuestHcInput');
    const rawName = (nameInp ? nameInp.value : '').trim();
    const rawHc = Math.max(1, parseInt(hcInp ? hcInp.value : '100', 10) || 100);

    if (!rawName) {
        alert('게스트 이름을 입력해주세요.');
        if (nameInp) nameInp.focus();
        return;
    }

    const formattedName = rawName.endsWith('(게스트)') ? rawName : `${rawName}(게스트)`;
    applySbPlayerSelection(formattedName, rawHc, true);
}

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
                showInlineScoreboardNotice('🎱 홀수 인원은 <strong>매 이닝마다 흰공 ↔ 노랑 교대</strong>', 2400);
            }
            if (typeof speak === 'function') speak('홀수 인원 경기는 매 이닝마다 본인 공 색상이 흰공과 노란공으로 교대됩니다.');
        } else {
            if (typeof showInlineScoreboardNotice === 'function') {
                showInlineScoreboardNotice('🎱 4인전은 <strong>초구 흰공 → 노랑 → 흰공 → 노랑</strong> 고정', 2400);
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

// 전역 바인딩
window.isSbNicknameSelectionAllowed = isSbNicknameSelectionAllowed;
window.openSbPlayerSelectModal = openSbPlayerSelectModal;
window.closeSbPlayerSelectModal = closeSbPlayerSelectModal;
window.renderSbPlayerSelectGrid = renderSbPlayerSelectGrid;
window.applySbPlayerSelection = applySbPlayerSelection;
window.applySbGuestPlayerSelection = applySbGuestPlayerSelection;
window.swapProSingleSeat = swapProSingleSeat;
window.swapProPlayerSeats = swapProPlayerSeats;
window.swapProPlayerBalls = swapProPlayerBalls;
window.confirmCloseScoreboard = confirmCloseScoreboard;
window.cancelCloseScoreboardConfirm = cancelCloseScoreboardConfirm;
window.proceedCloseScoreboardConfirm = proceedCloseScoreboardConfirm;