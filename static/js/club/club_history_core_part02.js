// static/js/club/club_history_core_part02.js — club_history_core.js 분할본 (2/2, 원본 L330-L596)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function renderClubHistoryTableRows (원본 L330-L531)
//   - function exportClubHistoryToCsv (원본 L537-L584)
//   - window.HISTORY_PAGE_SIZE = ... (원본 L587-L587)
//   - window.clubHistoryPageMap = ... (원본 L588-L588)
//   - window.clubHistoryFilteredMap = ... (원본 L589-L589)
//   - window.loadClubHistory = ... (원본 L590-L590)
//   - window.toggleClubHistoryPlayerSearch = ... (원본 L591-L591)
//   - window.filterClubHistory = ... (원본 L592-L592)
//   - window.changeClubHistoryPage = ... (원본 L593-L593)
//   - window.renderClubHistoryPagination = ... (원본 L594-L594)
//   - window.renderClubHistoryTableRows = ... (원본 L595-L595)
//   - window.exportClubHistoryToCsv = ... (원본 L596-L596)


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
        // 다인전 대표 표기 "2위이름 외 N명" (3인 외 1명 ~ 6인 외 4명)
        const multiMatch = p2Str.match(/외\s*(\d+)\s*명/);
        const isMulti = Boolean(multiMatch);
        const playerCount = multiMatch ? parseInt(multiMatch[1], 10) + 2 : 2;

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
window.clearClubHistoryPeriod = clearClubHistoryPeriod;
window.changeClubHistoryPage = changeClubHistoryPage;
window.renderClubHistoryPagination = renderClubHistoryPagination;
window.renderClubHistoryTableRows = renderClubHistoryTableRows;
window.exportClubHistoryToCsv = exportClubHistoryToCsv;