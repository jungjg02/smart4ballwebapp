// static/js/club/club_history_core_part01.js — club_history_core.js 분할본 (1/2, 원본 L4-L328)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - const HISTORY_PAGE_SIZE (원본 L4-L4)
//   - const clubHistoryPageMap (원본 L5-L5)
//   - const clubHistoryFilteredMap (원본 L6-L6)
//   - function _canManageClubHistory (원본 L8-L15)
//   - function _collectMatchedPlayerIdsByKeyword (원본 L17-L34)
//   - function _resolveExactPlayerIdByName (원본 L36-L49)
//   - function loadClubHistory (원본 L55-L155)
//   - function toggleClubHistoryPlayerSearch (원본 L161-L177)
//   - function filterClubHistory (원본 L179-L258)
//   - function changeClubHistoryPage (원본 L260-L266)
//   - function renderClubHistoryPagination (원본 L268-L319)
//   - function _buildRenamedHintBadge (원본 L325-L328)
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
    // 새로고침해도 고른 기간은 유지한다
    const prevDateFrom = document.getElementById(`historyDateFrom_${clubId}`)?.value || '';
    const prevDateTo = document.getElementById(`historyDateTo_${clubId}`)?.value || '';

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
                        <span style="display:inline-flex; align-items:center; gap:4px; font-size:0.85em; color:#94a3b8;">
                            <input type="date" id="historyDateFrom_${clubId}" value="${prevDateFrom}"
                                   onchange="filterClubHistory('${safeClubJs}')" title="조회 시작일"
                                   style="background:#111; color:#fff; border:1px solid #444; padding:5px 8px; border-radius:6px; font-size:0.95em; color-scheme:dark;">
                            ~
                            <input type="date" id="historyDateTo_${clubId}" value="${prevDateTo}"
                                   onchange="filterClubHistory('${safeClubJs}')" title="조회 종료일"
                                   style="background:#111; color:#fff; border:1px solid #444; padding:5px 8px; border-radius:6px; font-size:0.95em; color-scheme:dark;">
                            <button type="button" onclick="clearClubHistoryPeriod('${safeClubJs}')" title="기간 초기화"
                                    style="background:#37474f; color:#fff; border:none; font-weight:bold; padding:6px 9px; border-radius:6px; font-size:0.95em; cursor:pointer;">
                                기간✕
                            </button>
                        </span>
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

function clearClubHistoryPeriod(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const fromEl = document.getElementById(`historyDateFrom_${clubId}`);
    const toEl = document.getElementById(`historyDateTo_${clubId}`);
    if (fromEl) fromEl.value = '';
    if (toEl) toEl.value = '';
    filterClubHistory(clubName);
}

function filterClubHistory(clubName, resetPage = true) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const searchInput = document.getElementById(`historySearch_${clubId}`);
    const typeFilter = document.getElementById(`historyTypeFilter_${clubId}`)?.value || 'ALL';
    const dateFrom = document.getElementById(`historyDateFrom_${clubId}`)?.value || '';
    const dateTo = document.getElementById(`historyDateTo_${clubId}`)?.value || '';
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
        if (dateFrom || dateTo) {
            const playedDay = String(m.played_at || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(playedDay)) return false;
            if (dateFrom && playedDay < dateFrom) return false;
            if (dateTo && playedDay > dateTo) return false;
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
        const isFiltered = Boolean(keyword || typeFilter !== 'ALL' || dateFrom || dateTo);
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