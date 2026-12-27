// static/js/club/management_part02.js — management.js 분할본 (2/4, 원본 L329-L707)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function filterPlayersList (원본 L329-L414)
//   - function ensureHandicapHistoryModal (원본 L420-L441)
//   - function closeHandicapHistoryModal (원본 L443-L446)
//   - function openHandicapHistoryModal (원본 L448-L471)
//   - function clearPlayerHandicapHistory (원본 L473-L506)
//   - function renderHandicapHistoryModalContent (원본 L508-L649)
//   - function addClub (원본 L655-L687)
//   - function toggleClubFeatureFlag (원본 L689-L707)


function filterPlayersList() {
    const container = document.getElementById('allPlayersList');
    if (!container) return;

    const filterClub = _isClubAdminOnly()
        ? assignedClubName
        : (document.getElementById('playerFilterClubSelect')?.value || 'ALL');
    const searchKeyword = (document.getElementById('playerSearchInput')?.value || '').trim().toLowerCase();

    let filtered = cachedPlayers || [];
    if (filterClub !== 'ALL') {
        filtered = filtered.filter(p => p.club === filterClub);
    }
    if (searchKeyword) {
        filtered = filtered.filter(p => {
            const nameHit = (p.name || '').toLowerCase().includes(searchKeyword);
            const formerHit = Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').toLowerCase().includes(searchKeyword));
            const idHit = `#${p.id}` === searchKeyword;
            return nameHit || formerHit || idHit;
        });
    }

    if (!filtered || filtered.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; grid-column: 1 / -1;">해당 조건의 선수가 없습니다.</p>';
    } else {
        container.innerHTML = filtered.map(p => {
            const canEditThisPlayer = _canManageClub(p.club);
            const hasCustomFee = canEditThisPlayer && (p.default_fee !== null && p.default_fee !== undefined && p.default_fee !== '');
            const customFeeNum = hasCustomFee ? Number(p.default_fee) : null;
            const feeLabelHtml = canEditThisPlayer
                ? (Number(p.fee_exempt || 0)
                    ? `<span style="color: #38bdf8; font-weight: bold; margin-left: 6px;">· 회비면제</span>`
                    : (hasCustomFee
                        ? `<span style="color: #ffeb3b; font-weight: bold; margin-left: 6px;">· 개인회비 ${customFeeNum.toLocaleString('ko-KR')}원</span>`
                        : `<span style="color: #777; margin-left: 6px;">· 동호회 기본회비</span>`))
                : '';

            const formerList = Array.isArray(p.former_names) ? p.former_names.filter(Boolean) : [];
            const formerBadgeHtml = formerList.length > 0
                ? `<span style="color: #a5b4fc; font-size: 0.74em; margin-left: 5px;" title="최근 이름 변경: ${p.last_name_changed_at || ''}">(구: ${formerList.join(', ')})</span>`
                : '';

            const manageButtonsHtml = canEditThisPlayer ? `
                <button onclick="openHandicapHistoryModal('${escapeJsStr(p.name)}', '${escapeJsStr(p.club || '')}', ${p.id})" style="background: #9c27b0; color: #fff; font-size: 0.75em; padding: 3px 6px; border-radius: 4px;" title="수지 승급 및 이름 변경 이력 관리">📜 승급이력</button>
                <button onclick="editPlayer(${p.id})" style="background: #2196F3; color: #fff; font-size: 0.75em; padding: 3px 6px; border-radius: 4px;">수정</button>
                <button onclick="deletePlayer(${p.id})" class="btn-del" style="font-size: 0.85em;">✕</button>
            ` : '';

            return `
                <div class="player-item" style="${p.is_playing ? 'border-left: 4px solid #00e676; background: #1f2d24;' : ''}">
                    <div style="display:flex; flex-direction:column;">
                        <div>
                            <span style="color: #64748b; font-size: 0.76em; margin-right: 3px;">#${p.id}</span>
                            <strong style="font-size: 1.05em; color: #fff;">${p.name}</strong>
                            <span style="color: var(--accent); font-weight: bold; margin-left: 4px;">(${p.handicap}점)</span>
                            ${formerBadgeHtml}
                            ${p.is_playing ? '<span style="background: #00e676; color: #000; font-size: 0.7em; font-weight: bold; padding: 1px 4px; border-radius: 3px; margin-left: 4px;">경기중</span>' : ''}
                        </div>
                        <span style="font-size: 0.8em; color: #888;">[${p.club || '소속없음'}]${feeLabelHtml}</span>
                    </div>
                    <div style="display: flex; gap: 4px; align-items: center; flex-wrap: wrap;">
                        <button onclick="openPlayerAnalytics('${escapeJsStr(p.name)}', '${escapeJsStr(p.club || '')}', undefined, undefined, ${p.id})" style="background: #f59e0b; color: #000; font-size: 0.75em; padding: 3px 6px; border-radius: 4px;" title="개인 전적 분석">📊 분석</button>
                        ${manageButtonsHtml}
                    </div>
                </div>
            `;
        }).join('');
    }

    // 대회 참가자 선택 그리드 동기화 (tournament.js 전용 렌더러 연동)
    if (typeof renderBracketPlayerSelectionList === 'function') {
        renderBracketPlayerSelectionList();
    } else {
        const bracketContainer = document.getElementById('bracketPlayerSelection');
        if (bracketContainer) {
            bracketContainer.innerHTML = (cachedPlayers || []).map(p => `
                <div class="player-item">
                    <label>
                        <input type="checkbox" class="bracket-player-checkbox" value="${p.name}(${p.handicap})" ${p.is_playing ? 'disabled' : ''}>
                        <span>${p.name} (${p.handicap}) - <small style="color:#aaa;">${p.club}</small></span>
                    </label>
                </div>
            `).join('');
        }
    }
}

// =========================================================================
// 3. 수지(핸디캡) 승급 및 이름 변경 이력 전용 모달 관리 & 초기화
// =========================================================================

function ensureHandicapHistoryModal() {
    if (document.getElementById('handicapHistoryModalOverlay')) return;
    const modalHtml = `
    <div id="handicapHistoryModalOverlay" class="overlay" style="display:none; z-index:3050; align-items:center; justify-content:center;">
        <div class="modal-container" style="max-width:680px; width:95%; max-height:85vh; overflow-y:auto; background:#181c20; border:2px solid #9c27b0; color:#fff; border-radius:12px; padding:20px; box-shadow:0 10px 30px rgba(0,0,0,0.85);">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:12px; margin-bottom:15px;">
                <h3 id="hcHistModalTitle" style="color:#d8b4fe; margin:0; font-size:1.2em;">📜 선수 수지 승급 및 이름 변경 이력</h3>
                <button type="button" class="btn-danger" onclick="closeHandicapHistoryModal()" style="padding:6px 12px; font-weight:bold; border-radius:6px; cursor:pointer;">✕ 닫기</button>
            </div>
            <div id="hcHistModalContent">
                <p style="text-align:center; color:#aaa; padding:25px;">이력을 불러오는 중...</p>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    document.getElementById('handicapHistoryModalOverlay').addEventListener('click', function(e) {
        if (e.target.id === 'handicapHistoryModalOverlay') {
            closeHandicapHistoryModal();
        }
    });
}

function closeHandicapHistoryModal() {
    const overlay = document.getElementById('handicapHistoryModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function openHandicapHistoryModal(playerName, clubName, playerId = null) {
    ensureHandicapHistoryModal();
    const overlay = document.getElementById('handicapHistoryModalOverlay');
    const titleEl = document.getElementById('hcHistModalTitle');
    const contentEl = document.getElementById('hcHistModalContent');
    const safeClub = (clubName && clubName !== 'undefined') ? clubName : (_isClubAdminOnly() ? assignedClubName : '');

    titleEl.innerText = `📜 [${playerName}] 수지 승급 및 이름 변경 이력`;
    contentEl.innerHTML = `<p style="text-align:center; color:#aaa; padding:25px;">'${playerName}' 선수의 이력을 조회하고 있습니다...</p>`;
    overlay.style.display = 'flex';

    const pidParam = (playerId !== null && playerId !== undefined && playerId !== '') ? `&player_id=${encodeURIComponent(playerId)}` : '';
    fetch(`/api/players/analytics/${encodeURIComponent(playerName)}?club_name=${encodeURIComponent(safeClub)}&limit=0${pidParam}`)
        .then(res => {
            if (!res.ok) throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
            return res.json();
        })
        .then(data => {
            renderHandicapHistoryModalContent(data, safeClub);
        })
        .catch(err => {
            contentEl.innerHTML = `<p style="color:#ff5252; text-align:center; padding:20px;">이력 데이터 로드 실패: ${err.message}</p>`;
        });
}

function clearPlayerHandicapHistory(playerName, clubName, playerId = null) {
    if (!_canManageClub(clubName)) return;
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
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '이력이 초기화되었습니다.');
            openHandicapHistoryModal(playerName, clubName, playerId);
            if (typeof loadClubsAndPlayers === 'function') {
                loadClubsAndPlayers();
            }
            const anOverlay = document.getElementById('analyticsModalOverlay');
            if (anOverlay && anOverlay.style.display === 'flex' && typeof openPlayerAnalytics === 'function') {
                openPlayerAnalytics(playerName, clubName, undefined, undefined, playerId);
            }
        } else {
            alert('초기화 실패: ' + (data.message || '오류 발생'));
        }
    })
    .catch(err => {
        console.error(err);
        alert('서버 통신 중 오류가 발생했습니다: ' + err);
    });
}

function renderHandicapHistoryModalContent(data, clubName) {
    const container = document.getElementById('hcHistModalContent');
    const playerName = data.player_name;
    const playerId = data.player_id ?? null;
    const pidArg = playerId !== null ? playerId : 'null';
    const currentHc = data.current_handicap || 100;
    const nextHc = data.next_standard_handicap || (currentHc + 50);
    const ptsToNext = data.points_to_next || (nextHc - currentHc);
    const resolvedPlayerClub = data.club || clubName || '';
    const canPromote = _canManageClub(resolvedPlayerClub);
    const safeDomId = String(playerName || '').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

    const formerNames = Array.isArray(data.former_names) ? data.former_names.filter(Boolean) : [];
    const formerTagHtml = formerNames.length > 0
        ? `<span style="color:#a5b4fc; font-size:0.82em; margin-left:6px;">(구: ${formerNames.join(', ')})</span>`
        : '';

    const promotionControlsHtml = canPromote ? `
        <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
            <strong style="color:#00e676; font-size:0.92em; display:block; margin-bottom:8px;">🎯 수지 승급 처리</strong>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <button onclick="requestHandicapPromotion('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', null, ${nextHc}, ${pidArg})" 
                        style="background:#00e676; color:#000; font-weight:bold; border:none; padding:7px 12px; border-radius:5px; cursor:pointer; font-size:0.85em; box-shadow:0 2px 6px rgba(0,230,118,0.3);">
                    다음 표준수지 (${nextHc}점 / +${ptsToNext}점) 원클릭 승급
                </button>
                <div style="display:flex; align-items:center; gap:4px; background:#181818; padding:3px 6px; border-radius:5px; border:1px solid #444;">
                    <span style="font-size:0.8em; color:#aaa;">승점단위:</span>
                    <select id="directPromoStepSelect_${safeDomId}" style="background:#222; color:#fff; border:1px solid #555; font-size:0.85em; padding:4px 6px; border-radius:4px;">
                        <option value="10">+10점</option>
                        <option value="20">+20점</option>
                        <option value="30">+30점</option>
                        <option value="50" selected>+50점</option>
                        <option value="100">+100점</option>
                        <option value="200">+200점</option>
                        <option value="300">+300점</option>
                        <option value="500">+500점</option>
                    </select>
                    <button onclick="requestHandicapPromotion('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', parseInt(document.getElementById('directPromoStepSelect_${safeDomId}').value, 10), null, ${pidArg})" 
                            style="background:#38bdf8; color:#000; font-weight:bold; border:none; padding:5px 10px; border-radius:4px; cursor:pointer; font-size:0.82em;">
                        승급 승인
                    </button>
                </div>
            </div>
        </div>
    ` : '';

    // 이름 변경 이력 섹션
    let nameHistoryHtml = '';
    if (Array.isArray(data.name_history) && data.name_history.length > 0) {
        nameHistoryHtml = `
            <div style="background:#1c212c; border:1px solid #3b4b68; border-radius:8px; padding:12px; margin-bottom:15px;">
                <strong style="color:#93c5fd; font-size:0.93em; display:block; margin-bottom:8px;">🏷️ 선수 이름 변경 이력 (고유번호 #${playerId ?? '-'} · 과거 기록 당시 이름 보존)</strong>
                <div style="max-height:140px; overflow-y:auto; font-size:0.84em;">
                    ${data.name_history.map(nh => `
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:5px 6px; border-bottom:1px solid #283244;">
                            <span style="color:#94a3b8; font-size:0.86em;">${nh.changed_at ? String(nh.changed_at).slice(0, 16) : ''}</span>
                            <span style="font-weight:bold; color:#e2e8f0;">
                                <span style="color:#fca5a5;">${nh.old_name}</span> ➔ <span style="color:#00e676;">${nh.new_name}</span>
                            </span>
                            <span style="color:#888; font-size:0.82em;">${nh.reason || '이름 변경'}</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    let historyListHtml = '';
    if (data.handicap_history && data.handicap_history.length > 0) {
        const latestEntry = data.handicap_history[0];
        const canRevert = canPromote && latestEntry && latestEntry.points_added > 0 && !latestEntry.reason.includes('취소');

        const revertBtnHtml = canRevert 
            ? `<button onclick="revertHandicapPromotion('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', ${pidArg})" style="background:#ff5252; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                 ↩️ 최근 승급 취소 (원복)
               </button>`
            : '';

        const clearBtnHtml = canPromote ? `
            <button onclick="clearPlayerHandicapHistory('${escapeJsStr(playerName)}', '${escapeJsStr(resolvedPlayerClub)}', ${pidArg})" style="background:#e11d48; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                🚨 이력 전체 초기화
            </button>
        ` : '';

        historyListHtml = `
            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:6px;">
                    <strong style="color:#d8b4fe; font-size:0.95em;">📜 승급 및 변경 내역</strong>
                    <div style="display:flex; gap:6px; align-items:center;">
                        ${revertBtnHtml}
                        ${clearBtnHtml}
                    </div>
                </div>
                <div style="max-height:240px; overflow-y:auto; font-size:0.85em;">
                    ${data.handicap_history.map(h => {
                        const isReverted = h.points_added < 0 || h.reason.includes('취소');
                        const pointsColor = isReverted ? '#ff5252' : '#38bdf8';
                        const pointsText = h.points_added > 0 ? `+${h.points_added}` : `${h.points_added}`;
                        const oldNameNote = (h.player_name && h.player_name !== playerName)
                            ? ` <span style="color:#a5b4fc; font-size:0.82em;">[당시: ${h.player_name}]</span>`
                            : '';

                        return `
                            <div style="display:flex; justify-content:space-between; align-items:center; padding:7px 8px; border-bottom:1px solid #282828; gap:6px;">
                                <span style="color:#aaa; font-size:0.85em;">${h.promoted_at ? h.promoted_at.slice(0, 16) : ''}</span>
                                <span style="font-weight:bold; color:#fff;">
                                    ${h.old_handicap}점 ➔ <span style="color:${isReverted ? '#ff9800' : '#00e676'};">${h.new_handicap}점</span> (<span style="color:${pointsColor};">${pointsText}</span>)${oldNameNote}
                                </span>
                                <span style="color:#888; font-size:0.82em;">${h.reason || '승급'}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    } else {
        historyListHtml = `
            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:20px; text-align:center;">
                <p style="color:#aaa; margin:0; font-size:0.9em;">등록된 승급 또는 변경 이력이 없습니다.</p>
                <span style="color:#666; font-size:0.8em; margin-top:4px; display:block;">위의 승급 기능을 통해 수지를 변경하면 이력이 자동 보존됩니다.</span>
            </div>
        `;
    }

    container.innerHTML = `
        <div style="background:#101214; border:1px solid #2a2e33; border-radius:8px; padding:10px 14px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
                ${playerId !== null ? `<span style="color:#64748b; font-size:0.85em; margin-right:4px;">#${playerId}</span>` : ''}
                <strong style="color:#fff; font-size:1.1em;">${playerName}</strong>
                ${formerTagHtml}
                <span style="color:#aaa; font-size:0.85em; margin-left:6px;">[${resolvedPlayerClub || '소속없음'}]</span>
            </div>
            <div>
                <span style="font-size:0.85em; color:#aaa;">현재 수지:</span>
                <strong style="color:var(--accent); font-size:1.2em; margin-left:4px;">${currentHc}점</strong>
            </div>
        </div>
        ${promotionControlsHtml}
        ${nameHistoryHtml}
        ${historyListHtml}
    `;
}

// =========================================================================
// 4. 동호회 CRUD (출석 관리 · 회비 관리 개별 ON/OFF 포함)
// =========================================================================

function addClub() {
    if (currentUserRole !== 'admin') return;

    const name = document.getElementById('newClubName').value.trim();
    const pwd = document.getElementById('newClubPassword').value.trim();
    const attCheckbox = document.getElementById('newClubAttendanceEnabled');
    const feeCheckbox = document.getElementById('newClubFeeEnabled');
    const attendanceEnabled = attCheckbox ? Boolean(attCheckbox.checked) : true;
    const feeEnabled = feeCheckbox ? Boolean(feeCheckbox.checked) : true;

    if (!name) return alert('동호회 이름을 입력하세요.');

    fetch('/api/clubs', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            name: name,
            password: pwd,
            attendance_enabled: attendanceEnabled,
            fee_enabled: feeEnabled
        })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            document.getElementById('newClubName').value = '';
            document.getElementById('newClubPassword').value = '';
            if (attCheckbox) attCheckbox.checked = true;
            if (feeCheckbox) feeCheckbox.checked = true;
            loadClubsAndPlayers();
        } else {
            alert(data.message || '등록 실패');
        }
    });
}

function toggleClubFeatureFlag(id, fieldName) {
    const club = (cachedClubs || []).find(c => c.id === id);
    if (!club || !_canManageClub(club.name)) return;

    const currentVal = club[fieldName] !== undefined ? Boolean(club[fieldName]) : true;
    const nextVal = !currentVal;

    fetch(`/api/clubs/${id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ [fieldName]: nextVal })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            loadClubsAndPlayers();
        } else {
            alert(data.message || '설정 변경 실패');
        }
    }).catch(err => alert('설정 변경 중 통신 오류가 발생했습니다: ' + err));
}