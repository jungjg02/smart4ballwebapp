// static/js/club_history_core.js
// 자체 전적 히스토리 로드, 고유번호(player_id) 기반 구·신 이름 통합 검색 및 필터링(일반 공식전·대진표 대회전·친선전), 과거 이름 보존 및 현재 이름 병기 렌더링, 대용량 페이징, 엑셀(CSV) 내보내기 전담 모듈

const HISTORY_PAGE_SIZE = 30;
const clubHistoryPageMap = {};
const clubHistoryFilteredMap = {};

function _canManageClubHistory(clubName) {
    if (typeof currentUserRole === 'undefined') return false;
    if (currentUserRole === 'admin') return true;
    if (currentUserRole === 'club_admin') {
        return Boolean(assignedClubName && String(clubName).trim() === String(assignedClubName).trim());
    }
    return false;
}

function _collectMatchedPlayerIdsByKeyword(keywordLower, clubName) {
    const idSet = new Set();
    if (!keywordLower || typeof cachedPlayers === 'undefined' || !Array.isArray(cachedPlayers)) {
        return idSet;
    }
    cachedPlayers.forEach(p => {
        if (!p || p.id == null) return;
        const nameHit = (p.name || '').toLowerCase().includes(keywordLower);
        const formerHit = Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').toLowerCase().includes(keywordLower));
        const idHit = `#${p.id}` === keywordLower;
        if (nameHit || formerHit || idHit) {
            if (!clubName || !p.club || p.club === clubName || idHit) {
                idSet.add(Number(p.id));
            }
        }
    });
    return idSet;
}

function _resolveExactPlayerIdByName(nameStr, clubName) {
    const clean = String(nameStr || '').trim();
    if (!clean || typeof cachedPlayers === 'undefined' || !Array.isArray(cachedPlayers)) return null;
    const exactClub = cachedPlayers.find(p =>
        p && p.id != null && p.club === clubName &&
        (p.name === clean || (Array.isArray(p.former_names) && p.former_names.includes(clean)))
    );
    if (exactClub) return Number(exactClub.id);
    const exactAny = cachedPlayers.find(p =>
        p && p.id != null &&
        (p.name === clean || (Array.isArray(p.former_names) && p.former_names.includes(clean)))
    );
    return exactAny ? Number(exactAny.id) : null;
}

// =========================================================================
// 1. 동호회 자체 전적 히스토리 로드 및 기본 렌더링
// =========================================================================

function loadClubHistory(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`historyContainer_${clubId}`) || document.getElementById(`historyList_${clubId}`);
    if (!container) return;

    const safeClubJs = escapeJsStr(clubName);
    const canManage = _canManageClubHistory(clubName);

    fetch(`/api/clubs/history/${encodeURIComponent(clubName)}?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(matches => {
            cachedClubMatchesMap[clubName] = matches || [];
            clubHistoryPageMap[clubName] = 1;

            const adminControlsHtml = canManage
                ? `<div style="display:flex; gap:6px; align-items:center;">
                       <button type="button" id="btnDeleteSelectedHistory_${clubId}" onclick="deleteSelectedHistoryItems('${safeClubJs}')" style="display:none; background:#ff5252; color:#fff; border:none; font-weight:bold; padding:6px 12px; border-radius:6px; font-size:0.85em; cursor:pointer;">
                           ☑️ 선택 삭제 (0)
                       </button>
                       <button type="button" onclick="clearClubHistory('${safeClubJs}')" style="background:#e11d48; color:#fff; border:none; font-weight:bold; padding:6px 12px; border-radius:6px; font-size:0.85em; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                           🗑️ 전적 전체 초기화
                       </button>
                   </div>`
                : '';

            const checkboxThHtml = canManage
                ? `<th style="padding:10px 6px; width:40px;">
                       <input type="checkbox" id="chkAllHistory_${clubId}" onclick="toggleAllHistoryCheckboxes('${clubId}')" style="cursor:pointer; width:16px; height:16px;">
                   </th>`
                : '';

            container.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:10px;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <h2 style="margin:0; color:#00e676; font-size:1.3em; display:flex; align-items:center; gap:6px;">
                            📜 ${clubName} 자체 전적 히스토리
                        </h2>
                        <span id="historyTotalBadge_${clubId}" style="background:#1c2520; color:#6ee7b7; border:1px solid #10b981; font-size:0.8em; font-weight:bold; padding:2px 9px; border-radius:12px;">
                            총 ${(matches || []).length}건
                        </span>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <button type="button" onclick="exportClubHistoryToCsv('${safeClubJs}')"
                                style="background:#059669; color:#fff; border:none; font-weight:bold; padding:6px 12px; border-radius:6px; font-size:0.85em; cursor:pointer;">
                            📥 엑셀(CSV) 내보내기
                        </button>
                        ${adminControlsHtml}
                        <select id="historyTypeFilter_${clubId}" onchange="filterClubHistory('${safeClubJs}')"
                                style="background:#111; color:#38bdf8; border:1px solid #444; padding:6px 10px; border-radius:6px; font-size:0.85em; font-weight:bold; cursor:pointer;">
                            <option value="ALL">전체 경기구분</option>
                            <option value="official">🏆 일반 공식전</option>
                            <option value="tournament">🥇 대진표 대회전</option>
                            <option value="friendly">🤝 친선전</option>
                        </select>
                        <input type="text"
                               id="historySearch_${clubId}"
                               name="history_player_search_${clubId}"
                               autocomplete="off"
                               autocorrect="off"
                               autocapitalize="off"
                               spellcheck="false"
                               readonly
                               onpointerdown="this.removeAttribute('readonly');"
                               onfocus="this.removeAttribute('readonly');"
                               placeholder="🔍 선수명(구/신)·라운드 검색..."
                               oninput="filterClubHistory('${safeClubJs}')" 
                               style="background:#111; color:#fff; border:1px solid #444; padding:6px 12px; border-radius:6px; font-size:0.85em; width:190px;">
                        <button onclick="loadClubHistory('${safeClubJs}')" 
                                style="background:#2196F3; color:#fff; border:none; font-weight:bold; padding:6px 12px; border-radius:6px; font-size:0.85em; cursor:pointer;">
                            🔄 새로고침
                        </button>
                    </div>
                </div>
                <div style="overflow-x:auto;">
                    <table style="width:100%; border-collapse:collapse; text-align:center; font-size:0.88em;">
                        <thead>
                            <tr style="background:#18201a; color:#00e676; border-bottom:2px solid #00e676;">
                                ${checkboxThHtml}
                                <th style="padding:10px 6px;">일시</th>
                                <th style="padding:10px 6px;">구분</th>
                                <th style="padding:10px 6px;" colspan="2">참가자 및 결과 (득점)</th>
                                <th style="padding:10px 6px;">진행 이닝</th>
                                <th style="padding:10px 6px;">승리(1위)</th>
                                <th style="padding:10px 6px;">관리 메뉴</th>
                            </tr>
                        </thead>
                        <tbody id="historyTbody_${clubId}"></tbody>
                    </table>
                </div>
                <div id="historyPagination_${clubId}" style="display:flex; justify-content:center; align-items:center; gap:6px; margin-top:12px; flex-wrap:wrap;"></div>
            `;

            filterClubHistory(clubName);
            if (canManage) {
                if (typeof renderClubAttendanceSection === 'function') {
                    renderClubAttendanceSection(clubName);
                }
            }
        })
        .catch(err => console.error('히스토리 로드 실패:', err));
}

// =========================================================================
// 2. 검색 및 필터링 (고유번호 기반 구·신 이름 통합 조회), 페이징 컨트롤
// =========================================================================

function toggleClubHistoryPlayerSearch(clubName, playerName, currentName = '') {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const searchInput = document.getElementById(`historySearch_${clubId}`);
    if (!searchInput || (!playerName && !currentName)) return;

    searchInput.removeAttribute('readonly');
    const targetName = String(currentName || playerName || '').trim();
    const currentVal = searchInput.value.trim();

    if (currentVal === targetName || (playerName && currentVal === String(playerName).trim())) {
        searchInput.value = '';
    } else {
        searchInput.value = targetName;
    }

    filterClubHistory(clubName);
}

function filterClubHistory(clubName, resetPage = true) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const searchInput = document.getElementById(`historySearch_${clubId}`);
    const typeFilter = document.getElementById(`historyTypeFilter_${clubId}`)?.value || 'ALL';
    const tbody = document.getElementById(`historyTbody_${clubId}`);
    if (!tbody) return;

    if (searchInput && searchInput.hasAttribute('readonly') && searchInput.value) {
        searchInput.value = '';
    }

    const chkAll = document.getElementById(`chkAllHistory_${clubId}`);
    if (chkAll) chkAll.checked = false;
    if (typeof updateSelectedHistoryCount === 'function') updateSelectedHistoryCount(clubId);

    const rawKeyword = (searchInput ? searchInput.value : '').trim();
    const keyword = rawKeyword.toLowerCase();
    const allMatches = cachedClubMatchesMap[clubName] || [];
    const matchedPlayerIds = _collectMatchedPlayerIdsByKeyword(keyword, clubName);

    const filtered = allMatches.filter(m => {
        const mType = (m.match_type || 'official').trim();
        if (typeFilter !== 'ALL' && mType !== typeFilter) {
            return false;
        }
        if (!keyword) return true;

        if (
            (m.p1_name && m.p1_name.toLowerCase().includes(keyword)) ||
            (m.p2_name && m.p2_name.toLowerCase().includes(keyword)) ||
            (m.winner && m.winner.toLowerCase().includes(keyword)) ||
            (m.p1_current_name && m.p1_current_name.toLowerCase().includes(keyword)) ||
            (m.p2_current_name && m.p2_current_name.toLowerCase().includes(keyword)) ||
            (m.winner_current_name && m.winner_current_name.toLowerCase().includes(keyword)) ||
            (m.tournament_round && m.tournament_round.toLowerCase().includes(keyword))
        ) {
            return true;
        }

        if (Array.isArray(m.extra_participant_names) && m.extra_participant_names.some(n => String(n || '').toLowerCase().includes(keyword))) {
            return true;
        }

        if (matchedPlayerIds.size > 0) {
            if (m.p1_id != null && matchedPlayerIds.has(Number(m.p1_id))) return true;
            if (m.p2_id != null && matchedPlayerIds.has(Number(m.p2_id))) return true;
            if (m.winner_id != null && matchedPlayerIds.has(Number(m.winner_id))) return true;
            if (Array.isArray(m.extra_participant_ids) && m.extra_participant_ids.some(id => id != null && matchedPlayerIds.has(Number(id)))) {
                return true;
            }
        }

        return false;
    });

    clubHistoryFilteredMap[clubName] = filtered;
    if (resetPage || !clubHistoryPageMap[clubName]) {
        clubHistoryPageMap[clubName] = 1;
    }

    const totalBadge = document.getElementById(`historyTotalBadge_${clubId}`);
    if (totalBadge) {
        const isFiltered = Boolean(keyword || typeFilter !== 'ALL');
        totalBadge.innerText = isFiltered
            ? `필터 ${filtered.length}건 / 전체 ${allMatches.length}건`
            : `총 ${allMatches.length}건`;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / HISTORY_PAGE_SIZE));
    if (clubHistoryPageMap[clubName] > totalPages) {
        clubHistoryPageMap[clubName] = totalPages;
    }

    const curPage = clubHistoryPageMap[clubName];
    const startIdx = (curPage - 1) * HISTORY_PAGE_SIZE;
    const pagedSlice = filtered.slice(startIdx, startIdx + HISTORY_PAGE_SIZE);

    renderClubHistoryTableRows(pagedSlice, clubName, tbody, rawKeyword);
    renderClubHistoryPagination(clubName, clubId, filtered.length, curPage, totalPages);
}

function changeClubHistoryPage(clubName, targetPage) {
    const filtered = clubHistoryFilteredMap[clubName] || cachedClubMatchesMap[clubName] || [];
    const totalPages = Math.max(1, Math.ceil(filtered.length / HISTORY_PAGE_SIZE));
    const nextPage = Math.max(1, Math.min(totalPages, parseInt(targetPage, 10) || 1));
    clubHistoryPageMap[clubName] = nextPage;
    filterClubHistory(clubName, false);
}

function renderClubHistoryPagination(clubName, clubId, totalItems, curPage, totalPages) {
    const pagerEl = document.getElementById(`historyPagination_${clubId}`);
    if (!pagerEl) return;

    if (totalItems <= HISTORY_PAGE_SIZE) {
        pagerEl.innerHTML = '';
        return;
    }

    const safeClubJs = escapeJsStr(clubName);
    const startItem = (curPage - 1) * HISTORY_PAGE_SIZE + 1;
    const endItem = Math.min(totalItems, curPage * HISTORY_PAGE_SIZE);

    const windowSize = 5;
    let startPage = Math.max(1, curPage - Math.floor(windowSize / 2));
    let endPage = Math.min(totalPages, startPage + windowSize - 1);
    if (endPage - startPage + 1 < windowSize) {
        startPage = Math.max(1, endPage - windowSize + 1);
    }

    let pageBtns = '';
    for (let p = startPage; p <= endPage; p++) {
        const isCur = p === curPage;
        pageBtns += `
            <button type="button" onclick="changeClubHistoryPage('${safeClubJs}', ${p})"
                    style="padding:4px 10px; border-radius:5px; font-size:0.84em; font-weight:bold; cursor:pointer; border:1px solid ${isCur ? '#00e676' : '#334155'}; background:${isCur ? '#00e676' : '#1e293b'}; color:${isCur ? '#000' : '#cbd5e1'};">
                ${p}
            </button>
        `;
    }

    pagerEl.innerHTML = `
        <span style="font-size:0.82em; color:#94a3b8; margin-right:6px;">${startItem}~${endItem} / 총 ${totalItems}건</span>
        <button type="button" ${curPage <= 1 ? 'disabled' : ''} onclick="changeClubHistoryPage('${safeClubJs}', 1)"
                style="padding:4px 8px; border-radius:5px; font-size:0.82em; background:#1e293b; color:#cbd5e1; border:1px solid #334155; cursor:pointer; opacity:${curPage <= 1 ? '0.45' : '1'};">
            ⏮ 처음
        </button>
        <button type="button" ${curPage <= 1 ? 'disabled' : ''} onclick="changeClubHistoryPage('${safeClubJs}', ${curPage - 1})"
                style="padding:4px 8px; border-radius:5px; font-size:0.82em; background:#1e293b; color:#cbd5e1; border:1px solid #334155; cursor:pointer; opacity:${curPage <= 1 ? '0.45' : '1'};">
            ◀ 이전
        </button>
        ${pageBtns}
        <button type="button" ${curPage >= totalPages ? 'disabled' : ''} onclick="changeClubHistoryPage('${safeClubJs}', ${curPage + 1})"
                style="padding:4px 8px; border-radius:5px; font-size:0.82em; background:#1e293b; color:#cbd5e1; border:1px solid #334155; cursor:pointer; opacity:${curPage >= totalPages ? '0.45' : '1'};">
            다음 ▶
        </button>
        <button type="button" ${curPage >= totalPages ? 'disabled' : ''} onclick="changeClubHistoryPage('${safeClubJs}', ${totalPages})"
                style="padding:4px 8px; border-radius:5px; font-size:0.82em; background:#1e293b; color:#cbd5e1; border:1px solid #334155; cursor:pointer; opacity:${curPage >= totalPages ? '0.45' : '1'};">
            끝 ⏭
        </button>
    `;
}

// =========================================================================
// 3. 전적 데이터 테이블 렌더링 (당시 이름 보존 + 개명 시 현재 이름 배지 병기)
// =========================================================================

function _buildRenamedHintBadge(recordedName, currentName) {
    if (!currentName || currentName === recordedName) return '';
    return `<span style="background:rgba(165,180,252,0.16); color:#a5b4fc; border:1px solid #6366f1; font-size:0.72em; font-weight:bold; padding:0 4px; border-radius:3px; margin-left:4px;" title="현재 변경된 이름">현:${currentName}</span>`;
}

function renderClubHistoryTableRows(matches, clubName, tbody, activeKeyword = '') {
    const canManage = _canManageClubHistory(clubName);
    if (!matches || matches.length === 0) {
        const colspan = canManage ? 8 : 7;
        tbody.innerHTML = `<tr><td colspan="${colspan}" style="color:#888; text-align:center; padding:30px;">조건에 해당하는 경기 전적이 없습니다.</td></tr>`;
        return;
    }

    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const normalizedActive = (activeKeyword || '').trim();
    const activeExactPid = _resolveExactPlayerIdByName(normalizedActive, clubName);
    const safeClubJs = escapeJsStr(clubName);

    const isSlotSelected = (recName, curName, slotPid) => {
        if (!normalizedActive) return false;
        if (recName === normalizedActive || (curName && curName === normalizedActive)) return true;
        if (activeExactPid !== null && slotPid != null && Number(slotPid) === activeExactPid) return true;
        return false;
    };

    tbody.innerHTML = matches.map(m => {
        const isFriendly = m.match_type === 'friendly';
        const isTournament = m.match_type === 'tournament';
        const roundTagHtml = (isTournament && m.tournament_round)
            ? `<span style="font-size:0.72em; color:#fbbf24; font-weight:bold; margin-top:2px;">${m.tournament_round}</span>`
            : '';
        const typeBadge = isFriendly
            ? `<span style="background:rgba(255,152,0,0.15); color:#ff9800; border:1px solid #ff9800; font-size:0.75em; padding:2px 6px; border-radius:4px; font-weight:bold;">🤝 친선</span>`
            : (isTournament
                ? `<div style="display:flex; flex-direction:column; align-items:center;">
                       <span style="background:rgba(245,158,11,0.18); color:#fbbf24; border:1px solid #f59e0b; font-size:0.75em; padding:2px 6px; border-radius:4px; font-weight:bold;">🥇 대회</span>
                       ${roundTagHtml}
                   </div>`
                : `<span style="background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid #38bdf8; font-size:0.75em; padding:2px 6px; border-radius:4px; font-weight:bold;">🏆 공식</span>`);

        const p1IdArg = m.p1_id != null ? m.p1_id : 'null';
        const p2IdArg = m.p2_id != null ? m.p2_id : 'null';
        const wIdArg = m.winner_id != null ? m.winner_id : 'null';

        const p2Str = m.p2_name || '';
        let isMulti = p2Str.includes('외 1명') || p2Str.includes('외 2명') || p2Str.includes('외 3명');
        let playerCount = 2;
        if (p2Str.includes('외 1명')) { isMulti = true; playerCount = 3; }
        else if (p2Str.includes('외 2명')) { isMulti = true; playerCount = 4; }

        const chkTdHtml = canManage
            ? `<td style="padding:8px 4px;">
                   <input type="checkbox" class="chk-hist-item_${clubId}" value="${m.id}" onclick="updateSelectedHistoryCount('${clubId}')" style="cursor:pointer; width:16px; height:16px;">
               </td>`
            : '';

        const editBtnHtml = canManage
            ? `<button onclick="openEditHistoryModal(${m.id}, '${safeClubJs}')" 
                       style="background:#64748b; color:#fff; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;" title="경기 스코어 및 결과 수정">
                   ✏️ 수정
               </button>`
            : '';

        const deleteBtnHtml = canManage
            ? `<button onclick="deleteClubHistoryItem(${m.id}, '${safeClubJs}')" 
                       style="background:#ff5252; color:#fff; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;">
                   ✕ 삭제
               </button>`
            : '';

        if (isMulti) {
            const multiBadge = `<span style="background:rgba(168,85,247,0.15); color:#d8b4fe; border:1px solid #a855f7; font-size:0.75em; padding:2px 6px; border-radius:4px; font-weight:bold;">${playerCount}인 개인전</span>`;
            const p1Cur = m.p1_current_name || '';
            const wCur = m.winner_current_name || '';

            return `
                <tr style="border-bottom:1px solid #282828; font-size:0.88em;">
                    ${chkTdHtml}
                    <td style="padding:8px 4px; color:#aaa;">${m.played_at || ''}</td>
                    <td style="padding:8px 4px;">
                        <div style="display:flex; flex-direction:column; gap:4px; align-items:center;">
                            ${typeBadge}
                            ${multiBadge}
                        </div>
                    </td>
                    <td colspan="2" style="padding:8px 4px; text-align:left; background:rgba(255,255,255,0.02);">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div style="font-weight:bold;">
                                <span style="color:#ffd700; font-size:0.9em; margin-right:4px;">👑 1위</span>
                                <span onclick="toggleClubHistoryPlayerSearch('${safeClubJs}', '${escapeJsStr(m.p1_name)}', '${escapeJsStr(p1Cur)}')" 
                                      style="cursor:pointer; color:#00e676; font-size:1.02em; text-decoration:underline; text-underline-offset:3px;" 
                                      title="1위 전적 통합 검색">${m.p1_name}</span>${_buildRenamedHintBadge(m.p1_name, p1Cur)}
                                <span style="color:var(--accent);"> (${m.score1})</span>
                            </div>
                            <span style="color:#aaa; font-size:0.85em;">...${p2Str} 참여</span>
                        </div>
                    </td>
                    <td style="padding:8px 4px; color:#ddd;">${m.innings} 이닝</td>
                    <td style="padding:8px 4px; font-weight:bold; color:#00e676;">${m.winner}${_buildRenamedHintBadge(m.winner, wCur)}</td>
                    <td style="padding:8px 4px;">
                        <div style="display:flex; gap:4px; justify-content:center; align-items:center; flex-wrap:wrap;">
                            <button onclick="toggleHistoryInningsDetail(${m.id}, '${safeClubJs}')" 
                                    style="background:#a855f7; color:#fff; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;" title="전체 참가자 이닝별 득점 흐름 바로보기">
                                📋 이닝
                            </button>
                            <button onclick="openPlayerAnalytics('${escapeJsStr(wCur || m.winner)}', '${safeClubJs}', undefined, undefined, ${wIdArg})" 
                                    style="background:#38bdf8; color:#000; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;">
                                📊 분석
                            </button>
                            <button onclick="openHistoryScorecard(${m.id}, '${safeClubJs}')" 
                                    style="background:#00e676; color:#000; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;" title="순위 스코어카드 저장">
                                📷 카드
                            </button>
                            ${editBtnHtml}
                            ${deleteBtnHtml}
                        </div>
                    </td>
                </tr>
                <tr id="histInningDetail_${clubId}_${m.id}" style="display:none; background:#0e1116; border-bottom:1px solid #333;">
                    <td colspan="${canManage ? '8' : '7'}" style="padding:0;"></td>
                </tr>
            `;
        }

        const p1Cur = m.p1_current_name || '';
        const p2Cur = m.p2_current_name || '';
        const wCur = m.winner_current_name || '';
        const winnerColor = m.winner === m.p1_name ? '#00e676' : (m.winner === m.p2_name ? '#38bdf8' : '#fff');
        const isP1Selected = isSlotSelected(m.p1_name, p1Cur, m.p1_id);
        const isP2Selected = isSlotSelected(m.p2_name, p2Cur, m.p2_id);
        const isWinnerPlayer = Boolean(m.winner && m.winner !== '무승부');
        const isWinnerSelected = isWinnerPlayer && isSlotSelected(m.winner, wCur, m.winner_id);

        const primaryName = isWinnerPlayer ? (wCur || m.winner) : (p1Cur || m.p1_name);
        const primaryIdArg = isWinnerPlayer ? wIdArg : p1IdArg;

        let p1CushionText = '';
        if (m.p1_cushion_start_inning > 0) {
            const spent1 = Math.max(1, (m.innings || 1) - m.p1_cushion_start_inning + 1);
            p1CushionText = `<div style="font-size:0.78em; color:#ff9800; margin-top:3px;">🎯 쿠션:${m.p1_cushion_start_inning}이닝(${spent1}소요)</div>`;
        }
        let p2CushionText = '';
        if (m.p2_cushion_start_inning > 0) {
            const spent2 = Math.max(1, (m.innings || 1) - m.p2_cushion_start_inning + 1);
            p2CushionText = `<div style="font-size:0.78em; color:#ff9800; margin-top:3px;">🎯 쿠션:${m.p2_cushion_start_inning}이닝(${spent2}소요)</div>`;
        }

        const winnerCellHtml = isWinnerPlayer
            ? `<span onclick="toggleClubHistoryPlayerSearch('${safeClubJs}', '${escapeJsStr(m.winner)}', '${escapeJsStr(wCur)}')" 
                     style="cursor:pointer; ${isWinnerSelected ? 'text-decoration:underline; text-underline-offset:3px;' : ''}" 
                     title="${isWinnerSelected ? '클릭 시 검색 해제' : `${wCur || m.winner} 전적 통합 검색`}">${m.winner}</span>${_buildRenamedHintBadge(m.winner, wCur)}`
            : `${m.winner || '무승부'}`;

        return `
            <tr style="border-bottom:1px solid #282828; font-size:0.88em;">
                ${chkTdHtml}
                <td style="padding:8px 4px; color:#aaa;">${m.played_at || ''}</td>
                <td style="padding:8px 4px;">${typeBadge}</td>
                <td style="padding:8px 4px;">
                    <div style="font-weight:bold;">
                        <span onclick="toggleClubHistoryPlayerSearch('${safeClubJs}', '${escapeJsStr(m.p1_name)}', '${escapeJsStr(p1Cur)}')" 
                              style="cursor:pointer; color:${isP1Selected ? '#ffeb3b' : '#fff'}; font-size:1.02em; ${isP1Selected ? 'text-decoration:underline; text-underline-offset:3px;' : ''}" 
                              title="${isP1Selected ? '클릭 시 검색 해제' : `${p1Cur || m.p1_name} 전적 통합 검색`}">${m.p1_name}</span>${_buildRenamedHintBadge(m.p1_name, p1Cur)}
                        <span style="color:#aaa;"> (${m.score1})</span>
                    </div>
                    ${p1CushionText}
                </td>
                <td style="padding:8px 4px;">
                    <div style="font-weight:bold;">
                        <span onclick="toggleClubHistoryPlayerSearch('${safeClubJs}', '${escapeJsStr(m.p2_name)}', '${escapeJsStr(p2Cur)}')" 
                              style="cursor:pointer; color:${isP2Selected ? '#ffeb3b' : '#fff'}; font-size:1.02em; ${isP2Selected ? 'text-decoration:underline; text-underline-offset:3px;' : ''}" 
                              title="${isP2Selected ? '클릭 시 검색 해제' : `${p2Cur || m.p2_name} 전적 통합 검색`}">${m.p2_name}</span>${_buildRenamedHintBadge(m.p2_name, p2Cur)}
                        <span style="color:#aaa;"> (${m.score2})</span>
                    </div>
                    ${p2CushionText}
                </td>
                <td style="padding:8px 4px; color:#ddd;">${m.innings} 이닝</td>
                <td style="padding:8px 4px; font-weight:bold; color:${winnerColor};">${winnerCellHtml}</td>
                <td style="padding:8px 4px;">
                    <div style="display:flex; gap:4px; justify-content:center; align-items:center; flex-wrap:wrap;">
                        <button onclick="toggleHistoryInningsDetail(${m.id}, '${safeClubJs}')" 
                                style="background:#a855f7; color:#fff; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;" title="이닝별 득점 흐름 및 한줄 요약 바로보기">
                            📋 이닝
                        </button>
                        <button onclick="openHeadToHeadModal('${escapeJsStr(p1Cur || m.p1_name)}', '${escapeJsStr(p2Cur || m.p2_name)}', '${safeClubJs}', ${p1IdArg}, ${p2IdArg})" 
                                style="background:#f59e0b; color:#000; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;">
                            ⚔️ 상대전적
                        </button>
                        <button onclick="openPlayerAnalytics('${escapeJsStr(primaryName)}', '${safeClubJs}', ['${escapeJsStr(p1Cur || m.p1_name)}', '${escapeJsStr(p2Cur || m.p2_name)}'], undefined, ${primaryIdArg})" 
                                style="background:#38bdf8; color:#000; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;">
                            📊 분석
                        </button>
                        <button onclick="openHistoryScorecard(${m.id}, '${safeClubJs}')" 
                                style="background:#00e676; color:#000; font-weight:bold; border:none; padding:4px 7px; border-radius:4px; font-size:0.78em; cursor:pointer; white-space:nowrap;">
                            📷 카드
                        </button>
                        ${editBtnHtml}
                        ${deleteBtnHtml}
                    </div>
                </td>
            </tr>
            <tr id="histInningDetail_${clubId}_${m.id}" style="display:none; background:#0e1116; border-bottom:1px solid #333;">
                <td colspan="${canManage ? '8' : '7'}" style="padding:0;"></td>
            </tr>
        `;
    }).join('');
}

// =========================================================================
// 4. 전적 데이터 엑셀(CSV) 내보내기
// =========================================================================

function exportClubHistoryToCsv(clubName) {
    const list = clubHistoryFilteredMap[clubName] || cachedClubMatchesMap[clubName] || [];
    if (!list.length) {
        alert('내보낼 전적 데이터가 없습니다.');
        return;
    }

    const escCsv = (val) => {
        const s = String(val ?? '').replace(/"/g, '""');
        return `"${s}"`;
    };

    const headers = ['번호', '일시', '구분', '대회라운드', '선수1(1위)', '선수1수지', '선수1득점', '선수2(참가자)', '선수2수지', '선수2득점', '진행이닝', '승리자', '선수1하이런', '선수2하이런'];
    const rows = list.map((m, idx) => {
        let typeLabel = '일반공식전';
        if (m.match_type === 'friendly') typeLabel = '친선전';
        else if (m.match_type === 'tournament') typeLabel = '대진표대회전';

        return [
            idx + 1,
            m.played_at || '',
            typeLabel,
            m.tournament_round || '',
            m.p1_name || '',
            m.p1_handicap || '',
            m.score1 ?? 0,
            m.p2_name || '',
            m.p2_handicap || '',
            m.score2 ?? 0,
            m.innings || 1,
            m.winner || '',
            m.p1_highrun || 0,
            m.p2_highrun || 0
        ].map(escCsv).join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escCsv).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const todayTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = `${clubName}_전적기록_${todayTag}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// 전역 바인딩
window.HISTORY_PAGE_SIZE = HISTORY_PAGE_SIZE;
window.clubHistoryPageMap = clubHistoryPageMap;
window.clubHistoryFilteredMap = clubHistoryFilteredMap;
window.loadClubHistory = loadClubHistory;
window.toggleClubHistoryPlayerSearch = toggleClubHistoryPlayerSearch;
window.filterClubHistory = filterClubHistory;
window.changeClubHistoryPage = changeClubHistoryPage;
window.renderClubHistoryPagination = renderClubHistoryPagination;
window.renderClubHistoryTableRows = renderClubHistoryTableRows;
window.exportClubHistoryToCsv = exportClubHistoryToCsv;