// static/js/tournament.js
// 토너먼트 대회 관리, 동호회별 대회 및 타동호회·소속없음 회원 초청/합류, 동호회 전용 운영자(club_admin) 소속 동호회 고정 및 격리, 선수 일괄 선택(전체선택·주최동호회만·부분추가선택·전체해제), 대진표 생성(12명 등 짝수 인원 부전승 없는 전원 출전 · 수지 유사/랜덤/수동), 실시간 대진표 렌더링, 이번 대회 실시간 통계 및 고유번호(player_id) 기반 역대 대회 누적 통계 영구 조회 전담 모듈

let cachedTournamentMatches = [];
let cachedTournamentClubName = 'ALL';
let bracketSelectedPlayersSet = new Set();
let currentTournamentStatsView = 'current'; // 'current' | 'archive'

function _isTournamentClubScopedOperator() {
    return typeof currentUserRole !== 'undefined' && currentUserRole === 'club_admin' && Boolean(assignedClubName);
}

function _escTourneyJs(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function _escTourneyHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function _findCachedPlayerByIdOrName(playerId, rawName, clubHint = '') {
    const list = Array.isArray(cachedPlayers) ? cachedPlayers : [];
    if (playerId !== null && playerId !== undefined && playerId !== '') {
        const numId = Number(playerId);
        const byId = list.find(p => p && p.id != null && Number(p.id) === numId);
        if (byId) return byId;
    }
    const cleanName = String(rawName || '').trim();
    if (!cleanName) return null;
    const cleanClub = String(clubHint || '').trim();

    if (cleanClub && cleanClub !== 'ALL' && cleanClub !== '전체 통합 대회') {
        const byClubName = list.find(p =>
            p && p.club === cleanClub &&
            (p.name === cleanName || (Array.isArray(p.former_names) && p.former_names.includes(cleanName)))
        );
        if (byClubName) return byClubName;
    }
    const byName = list.find(p => p && p.name === cleanName);
    if (byName) return byName;

    const byFormer = list.filter(p => p && Array.isArray(p.former_names) && p.former_names.includes(cleanName));
    return byFormer.length === 1 ? byFormer[0] : null;
}

function _buildTourneyRenamedBadge(recordedName, currentName) {
    if (!currentName || currentName === recordedName) return '';
    return `<span style="background:rgba(165,180,252,0.16); color:#a5b4fc; border:1px solid #6366f1; font-size:0.74em; font-weight:bold; padding:0 4px; border-radius:3px; margin-left:3px;" title="현재 변경된 이름">현:${_escTourneyHtml(currentName)}</span>`;
}

// =========================================================================
// 1. 토너먼트 데이터 조회 및 동호회/선수 선택 상태 동기화
// =========================================================================

function fetchData(refreshSelection = false) {
    fetch(`/api/data?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
            cachedTournamentMatches = data.matches || [];
            if (_isTournamentClubScopedOperator()) {
                cachedTournamentClubName = assignedClubName;
            } else {
                cachedTournamentClubName = (data.club_name && String(data.club_name).trim()) ? String(data.club_name).trim() : 'ALL';
            }

            const clubSel = document.getElementById('bracketClubSelect');
            if (clubSel) {
                if (_isTournamentClubScopedOperator()) {
                    clubSel.innerHTML = `<option value="${_escTourneyHtml(assignedClubName)}" selected>🏢 ${_escTourneyHtml(assignedClubName)} (전용 대회)</option>`;
                    clubSel.value = assignedClubName;
                    clubSel.disabled = true;
                } else {
                    clubSel.disabled = false;
                    if (Array.from(clubSel.options).some(o => o.value === cachedTournamentClubName)) {
                        clubSel.value = cachedTournamentClubName;
                    }
                }
            }

            syncArchiveTournamentClubOptions();

            if (refreshSelection) {
                syncSelectedPlayers(data.players || []);
            } else {
                renderBracketPlayerSelectionList();
            }

            renderBracket(data);
            renderTournamentStats(data.matches || []);

            if (currentTournamentStatsView === 'archive') {
                loadTournamentArchiveStats();
            }
        })
        .catch(err => console.error('토너먼트 데이터 로드 실패:', err));
}

function syncSelectedPlayers(tournamentPlayers) {
    bracketSelectedPlayersSet = new Set(Array.isArray(tournamentPlayers) ? tournamentPlayers : []);
    renderBracketPlayerSelectionList();
}

function onBracketClubFilterChange() {
    const clubSel = document.getElementById('bracketClubSelect');
    const selectedClub = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (clubSel ? clubSel.value : 'ALL');
    const extWrap = document.getElementById('bracketIncludeExternalWrap');
    const hostOnlyBtn = document.getElementById('btnSelectHostClubOnly');

    const isSpecificClub = (selectedClub && selectedClub !== 'ALL');
    if (extWrap) {
        extWrap.style.display = isSpecificClub ? 'inline-flex' : 'none';
    }
    if (hostOnlyBtn) {
        hostOnlyBtn.style.display = isSpecificClub ? 'inline-block' : 'none';
    }

    const visibleSet = new Set(
        getVisibleBracketPlayers().map(p => `${p.name}(${p.handicap})`)
    );
    bracketSelectedPlayersSet.forEach(val => {
        if (!visibleSet.has(val)) {
            bracketSelectedPlayersSet.delete(val);
        }
    });

    renderBracketPlayerSelectionList();
}

function getVisibleBracketPlayers() {
    const clubSel = document.getElementById('bracketClubSelect');
    const selectedClub = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (clubSel ? clubSel.value : 'ALL');
    const includeExternal = document.getElementById('bracketIncludeExternalChk')?.checked !== false;
    const keyword = (document.getElementById('bracketPlayerSearchInput')?.value || '').trim().toLowerCase();

    const allList = Array.isArray(cachedPlayers) ? [...cachedPlayers] : [];
    const isSpecificClub = (selectedClub && selectedClub !== 'ALL');

    let filtered = allList.filter(p => {
        if (!p || !p.name) return false;
        const pClub = (p.club || '소속없음').trim() || '소속없음';

        if (isSpecificClub && !includeExternal && pClub !== selectedClub) {
            return false;
        }

        if (keyword) {
            const matchName = p.name.toLowerCase().includes(keyword);
            const matchFormer = Array.isArray(p.former_names) && p.former_names.some(fn => String(fn || '').toLowerCase().includes(keyword));
            const matchClub = pClub.toLowerCase().includes(keyword);
            if (!matchName && !matchFormer && !matchClub) return false;
        }
        return true;
    });

    filtered.sort((a, b) => {
        const clubA = (a.club || '소속없음').trim() || '소속없음';
        const clubB = (b.club || '소속없음').trim() || '소속없음';

        if (isSpecificClub) {
            const isHostA = (clubA === selectedClub);
            const isHostB = (clubB === selectedClub);
            if (isHostA !== isHostB) return isHostA ? -1 : 1;
        }

        if (Boolean(a.is_playing) !== Boolean(b.is_playing)) {
            return a.is_playing ? 1 : -1;
        }

        if (clubA !== clubB) {
            if (clubA === '소속없음') return 1;
            if (clubB === '소속없음') return -1;
            return clubA.localeCompare(clubB, 'ko');
        }

        return (a.name || '').localeCompare(b.name || '', 'ko');
    });

    return filtered;
}

function renderBracketPlayerSelectionList() {
    const container = document.getElementById('bracketPlayerSelection');
    if (!container) return;

    const clubSel = document.getElementById('bracketClubSelect');
    const selectedClub = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (clubSel ? clubSel.value : 'ALL');
    const isSpecificClub = (selectedClub && selectedClub !== 'ALL');
    const extWrap = document.getElementById('bracketIncludeExternalWrap');
    const hostOnlyBtn = document.getElementById('btnSelectHostClubOnly');

    if (extWrap) extWrap.style.display = isSpecificClub ? 'inline-flex' : 'none';
    if (hostOnlyBtn) hostOnlyBtn.style.display = isSpecificClub ? 'inline-block' : 'none';

    const visiblePlayers = getVisibleBracketPlayers();

    const allValidValues = new Set(
        (Array.isArray(cachedPlayers) ? cachedPlayers : []).map(p => `${p.name}(${p.handicap})`)
    );
    if (allValidValues.size > 0) {
        bracketSelectedPlayersSet.forEach(val => {
            if (!allValidValues.has(val)) {
                bracketSelectedPlayersSet.delete(val);
            }
        });
    }

    if (!visiblePlayers.length) {
        container.innerHTML = '<p style="color:#888; text-align:center; grid-column: 1 / -1; padding: 20px;">조건에 맞는 참가 가능 선수가 없습니다.</p>';
        updateBracketSelectedCountBadge();
        return;
    }

    container.innerHTML = visiblePlayers.map(p => {
        const pClub = (p.club || '소속없음').trim() || '소속없음';
        const valStr = `${p.name}(${p.handicap})`;
        const isChecked = bracketSelectedPlayersSet.has(valStr);
        const isGuestClub = isSpecificClub && (pClub !== selectedClub);
        const escapedVal = _escTourneyJs(valStr);

        const clubBadgeHtml = isGuestClub
            ? `<span style="background: rgba(168, 85, 247, 0.22); color: #d8b4fe; border: 1px solid #a855f7; font-size: 0.74em; padding: 1px 5px; border-radius: 4px; font-weight: bold;">초청·${_escTourneyHtml(pClub)}</span>`
            : `<small style="color:#aaa;">${_escTourneyHtml(pClub)}</small>`;

        const itemBorderStyle = isChecked
            ? 'border: 1.5px solid #00e676; background: #182b20;'
            : (isGuestClub ? 'border-left: 3px solid #a855f7;' : '');

        return `
            <div class="player-item" style="${itemBorderStyle}">
                <label>
                    <input type="checkbox" class="bracket-player-checkbox" value="${_escTourneyHtml(valStr)}"
                           ${isChecked ? 'checked' : ''}
                           ${p.is_playing ? 'disabled' : ''}
                           onchange="toggleBracketPlayerCheckbox('${escapedVal}', this.checked)">
                    <span>
                        <strong style="color:${isChecked ? '#00e676' : '#fff'};">${_escTourneyHtml(p.name)}</strong>
                        <span style="color:var(--accent);">(${p.handicap})</span>
                        - ${clubBadgeHtml}
                        ${p.is_playing ? '<span style="color:#ff9800; font-size:0.78em;">[경기중]</span>' : ''}
                    </span>
                </label>
            </div>
        `;
    }).join('');

    updateBracketSelectedCountBadge();
}

function toggleBracketPlayerCheckbox(playerVal, isChecked) {
    if (isChecked) {
        bracketSelectedPlayersSet.add(playerVal);
    } else {
        bracketSelectedPlayersSet.delete(playerVal);
    }
    renderBracketPlayerSelectionList();
}

function updateBracketSelectedCountBadge() {
    const badge = document.getElementById('bracketSelectedCountBadge');
    if (badge) {
        badge.innerText = `선택 인원: ${bracketSelectedPlayersSet.size}명`;
    }
}

function selectAllBracketPlayers(mode = 'visible') {
    const clubSel = document.getElementById('bracketClubSelect');
    const selectedClub = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (clubSel ? clubSel.value : 'ALL');
    const visiblePlayers = getVisibleBracketPlayers();

    if (mode === 'visible') {
        bracketSelectedPlayersSet.clear();
        visiblePlayers.forEach(p => {
            if (!p.is_playing) {
                bracketSelectedPlayersSet.add(`${p.name}(${p.handicap})`);
            }
        });
    } else if (mode === 'host_only') {
        bracketSelectedPlayersSet.clear();
        (cachedPlayers || []).forEach(p => {
            const pClub = (p.club || '소속없음').trim() || '소속없음';
            if (!p.is_playing && (selectedClub === 'ALL' || pClub === selectedClub)) {
                bracketSelectedPlayersSet.add(`${p.name}(${p.handicap})`);
            }
        });
    } else if (mode === 'append_visible') {
        visiblePlayers.forEach(p => {
            if (!p.is_playing) {
                bracketSelectedPlayersSet.add(`${p.name}(${p.handicap})`);
            }
        });
    }

    renderBracketPlayerSelectionList();
}

function clearAllBracketPlayers() {
    bracketSelectedPlayersSet.clear();
    renderBracketPlayerSelectionList();
}

// =========================================================================
// 2. 대진표 생성 및 수동 대진 모달
// =========================================================================

function handleGenerateBracket() {
    const selectedPlayers = Array.from(bracketSelectedPlayersSet);

    if (selectedPlayers.length < 2) {
        return alert('대진표를 생성하려면 최소 2명 이상의 선수를 선택해야 합니다.');
    }

    const clubSel = document.getElementById('bracketClubSelect');
    const selectedClub = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (clubSel ? clubSel.value : 'ALL');
    const clubTitle = selectedClub === 'ALL' ? '전체 통합 대회' : `[${selectedClub}] 대회`;

    const mode = document.querySelector('input[name="matchMode"]:checked')?.value || 'similar';
    const tableCount = parseInt(document.getElementById('tableCount')?.value) || 3;

    if (mode === 'manual') {
        openManualModal(selectedPlayers, tableCount);
    } else {
        if (!confirm(`${clubTitle} — 선택한 ${selectedPlayers.length}명의 선수로 대진표를 생성하시겠습니까?\n(테이블 ${tableCount}대 일괄 진행·동시 종료 후 다음 조 배정 / 4강 2대 사용·1대 공석 / 결승 1·2번 테이블 전용)\n현재 대진표는 초기화되지만 역대 대회 누적 통계는 영구 보존됩니다.`)) {
            return;
        }

        fetch('/api/generate', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                players: selectedPlayers,
                mode: mode,
                table_count: tableCount,
                club_name: selectedClub
            })
        })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                alert('대진표가 성공적으로 생성되었습니다.');
                fetchData();
            } else {
                alert(data.message || '대진표 생성 실패');
            }
        });
    }
}

let manualSelectedPlayers = [];
let manualTableCount = 3;

function refreshManualModalOptions() {
    const container = document.getElementById('manualMatchList');
    if (!container) return;

    const selects = Array.from(container.querySelectorAll('select'));
    const chosenSet = new Set();
    selects.forEach(sel => {
        if (sel.value && sel.value !== 'BYE') {
            chosenSet.add(sel.value);
        }
    });

    selects.forEach(sel => {
        const curVal = sel.value;
        Array.from(sel.options).forEach(opt => {
            if (!opt.value || opt.value === 'BYE') return;
            opt.disabled = chosenSet.has(opt.value) && opt.value !== curVal;
        });
    });
}

function openManualModal(players, tableCount) {
    manualSelectedPlayers = players;
    manualTableCount = tableCount;

    const modal = document.getElementById('manualModal');
    const container = document.getElementById('manualMatchList');
    if (!modal || !container) return;

    const pCount = players.length;
    const matchCount = Math.ceil(pCount / 2);

    let rowsHtml = '';
    for (let i = 0; i < matchCount; i++) {
        rowsHtml += `
            <div class="manual-match-row">
                <span style="font-weight:bold; color:var(--accent); min-width:60px;">매치 ${i + 1}:</span>
                <select id="manual_p1_${i}" onchange="refreshManualModalOptions()" style="flex:1;">
                    <option value="">선수 1 선택...</option>
                    <option value="BYE">BYE (부전승)</option>
                    ${players.map(p => `<option value="${_escTourneyHtml(p)}">${_escTourneyHtml(p)}</option>`).join('')}
                </select>
                <span style="font-weight:bold; color:#ff9800; padding:0 6px;">VS</span>
                <select id="manual_p2_${i}" onchange="refreshManualModalOptions()" style="flex:1;">
                    <option value="">선수 2 선택...</option>
                    <option value="BYE">BYE (부전승)</option>
                    ${players.map(p => `<option value="${_escTourneyHtml(p)}">${_escTourneyHtml(p)}</option>`).join('')}
                </select>
            </div>
        `;
    }

    container.innerHTML = rowsHtml;
    modal.style.display = 'flex';
    refreshManualModalOptions();
}

function closeManualModal() {
    const modal = document.getElementById('manualModal');
    if (modal) modal.style.display = 'none';
}

function submitManualBracket() {
    const container = document.getElementById('manualMatchList');
    const rows = container.querySelectorAll('.manual-match-row');
    let customPairs = [];
    let usedPlayers = new Set();

    for (let i = 0; i < rows.length; i++) {
        const p1 = document.getElementById(`manual_p1_${i}`)?.value;
        const p2 = document.getElementById(`manual_p2_${i}`)?.value;

        if (!p1 || !p2) {
            return alert(`매치 ${i + 1}의 양쪽 선수를 모두 지정해주세요.`);
        }
        if (p1 === 'BYE' && p2 === 'BYE') {
            return alert(`매치 ${i + 1}의 양쪽 모두 부전승(BYE)으로 지정할 수 없습니다.`);
        }
        if (p1 === p2) {
            return alert(`매치 ${i + 1}에 동일한 선수가 중복 지정되었습니다.`);
        }

        if (p1 !== 'BYE') {
            if (usedPlayers.has(p1)) return alert(`'${p1}' 선수가 중복으로 편성되었습니다.`);
            usedPlayers.add(p1);
        }
        if (p2 !== 'BYE') {
            if (usedPlayers.has(p2)) return alert(`'${p2}' 선수가 중복으로 편성되었습니다.`);
            usedPlayers.add(p2);
        }

        customPairs.push([p1, p2]);
    }

    if (usedPlayers.size !== manualSelectedPlayers.length) {
        return alert(`선택한 참가선수(${manualSelectedPlayers.length}명)가 모두 대진표에 편성되어야 합니다.`);
    }

    const clubSel = document.getElementById('bracketClubSelect');
    const selectedClub = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (clubSel ? clubSel.value : 'ALL');

    fetch('/api/generate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
            players: manualSelectedPlayers,
            mode: 'manual',
            custom_pairs: customPairs,
            table_count: manualTableCount,
            club_name: selectedClub
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            closeManualModal();
            alert('수동 대진표가 성공적으로 생성되었습니다.');
            fetchData();
        } else {
            alert(data.message || '대진표 생성 실패');
        }
    });
}

function resetTournament() {
    if (!confirm('현재 진행 중인 대진표를 초기화하시겠습니까?\n(※ 이미 완료된 대회 경기 전적과 역대 대회 누적 통계는 DB에 영구 보존됩니다.)')) return;

    fetch('/api/reset', { method: 'POST' })
        .then(async res => {
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.status !== 'ok') {
                throw new Error(data.message || `초기화 실패 (HTTP ${res.status})`);
            }
            bracketSelectedPlayersSet.clear();
            if (typeof clearAssignedTournamentMatchState === 'function') {
                clearAssignedTournamentMatchState();
            }
            alert('현재 대진표 및 테이블 배정이 초기화되었습니다. 역대 대회 누적 통계는 영구 보존됩니다.');
            fetchData(true);
            if (currentTournamentStatsView === 'archive') {
                loadTournamentArchiveStats();
            }
        })
        .catch(err => {
            alert(`⚠️ 대진표 초기화에 실패했습니다: ${err.message}`);
        });
}

// =========================================================================
// 3. 실시간 대진표 렌더링
// =========================================================================

function ensureBracketAllocationNoteBanner() {
    const bracketDisplay = document.getElementById('bracketDisplay');
    if (!bracketDisplay || !bracketDisplay.parentElement) return null;

    let banner = document.getElementById('bracketAllocationNoteBanner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'bracketAllocationNoteBanner';
        banner.style.cssText = 'display:none; margin: 0 auto 12px auto; padding: 9px 14px; border-radius: 8px; background: rgba(56, 189, 248, 0.14); border: 1.5px solid #38bdf8; color: #e0f2fe; font-size: 0.92em; font-weight: bold; text-align: center; max-width: 820px;';
        bracketDisplay.parentElement.insertBefore(banner, bracketDisplay);
    }
    return banner;
}

function renderBracket(data) {
    const container = document.getElementById('bracketDisplay');
    const clubBadge = document.getElementById('activeTournamentClubBadge');
    const noteBanner = ensureBracketAllocationNoteBanner();
    if (!container) return;

    const rounds = data.matches || [];
    const activeClub = (data.club_name && data.club_name !== 'ALL') ? data.club_name : '';
    const allocationNote = (data.table_allocation_note || '').trim();
    const tableCount = parseInt(data.table_count, 10) || 3;

    if (clubBadge) {
        if (rounds.length > 0 && activeClub) {
            clubBadge.style.display = 'inline-block';
            clubBadge.innerText = `🏢 주최: ${activeClub} (초청 합류 포함)`;
        } else if (rounds.length > 0) {
            clubBadge.style.display = 'inline-block';
            clubBadge.innerText = '🏆 전체 통합 대회';
        } else {
            clubBadge.style.display = 'none';
        }
    }

    if (noteBanner) {
        if (rounds.length > 0 && allocationNote) {
            noteBanner.style.display = 'block';
            noteBanner.innerText = allocationNote;
        } else {
            noteBanner.style.display = 'none';
            noteBanner.innerText = '';
        }
    }

    if (!rounds.length) {
        container.innerHTML = '<p style="color:#888; padding:30px; text-align:center;">생성된 대진표가 없습니다. 위에서 주최 동호회와 선수를 선택한 후 대진표를 생성하세요.</p>';
        return;
    }

    const roundCount = rounds.length;
    container.innerHTML = rounds.map((roundMatches, rIdx) => {
        let roundTitle = '';
        const remainingRounds = roundCount - rIdx;
        const slots = roundMatches.length * 2;
        const isFinalRound = (remainingRounds === 1 && roundMatches.length === 1) || slots === 2;
        const isSemiFinalRound = (remainingRounds === 2 && roundMatches.length === 2) || slots === 4;

        if (isFinalRound) {
            roundTitle = '결승전 (Final · 1·2번 테이블 전용)';
        } else if (isSemiFinalRound) {
            roundTitle = '준결승 (4강 · 2대 사용 / 1대 공석)';
        } else {
            roundTitle = `${slots}강전`;
        }

        const totalPlayableInRound = roundMatches.filter(
            m => m.p1 && m.p2 && m.p1 !== 'BYE' && m.p2 !== 'BYE'
        ).length;
        const hasMultipleBatches = totalPlayableInRound > tableCount;

        const matchesHtml = roundMatches.map((m, mIdx) => {
            const isCompleted = m.completed;
            const isAssigned = !!m.table_no && !isCompleted;
            const isBye = (m.p1 === 'BYE' || m.p2 === 'BYE');
            const isWildcard = Boolean(m.is_wildcard_match && m.wildcard_info);
            const batchNo = parseInt(m.batch_no, 10) || 1;
            const batchPrefix = (hasMultipleBatches && !isBye) ? `${batchNo}조 · ` : '';

            let statusClass = 'waiting';
            if (isCompleted) statusClass = 'completed';
            else if (isAssigned) statusClass = 'active';

            let tableBadge = '';
            if (isAssigned) {
                tableBadge = `<span class="table-badge">${batchPrefix}테이블 #${m.table_no}</span>`;
            } else if (isCompleted) {
                tableBadge = `<span style="color:#aaa; font-size:0.8em;">${batchPrefix}경기 종료</span>`;
            } else if (isBye) {
                tableBadge = `<span style="color:#38bdf8; font-size:0.8em;">부전승</span>`;
            } else if (hasMultipleBatches) {
                tableBadge = `<span style="color:#ff9800; font-size:0.8em;">${batchNo}조 · 앞 조(${tableCount}대) 종료 대기</span>`;
            } else {
                tableBadge = `<span style="color:#ff9800; font-size:0.8em;">테이블 대기 중</span>`;
            }

            const wildcardBadgeHtml = isWildcard
                ? `<div style="background: rgba(168, 85, 247, 0.2); border: 1px solid #a855f7; color: #e9d5ff; font-size: 0.78em; font-weight: bold; padding: 3px 7px; border-radius: 5px; margin-bottom: 6px;">
                     🌟 패자부활 선발 (${_escTourneyHtml(m.wildcard_info.player)} · 득점률 ${m.wildcard_info.scoring_rate}%)
                   </div>`
                : '';

            const p1Class = (isCompleted && m.winner === m.p1) ? 'player winner' : 'player';
            const p2Class = (isCompleted && m.winner === m.p2) ? 'player winner' : 'player';

            let actionBtn = '';
            if (!isCompleted && !isBye && m.p1 && m.p2) {
                actionBtn = `<button class="btn-open-score" onclick="openScoreboard(${rIdx}, ${mIdx})">점수판 열기 🎯</button>`;
            }

            return `
                <div class="match ${statusClass}" style="${isWildcard ? 'border-left-color: #a855f7;' : ''}">
                    <div class="match-header">
                        <span>#${mIdx + 1} (${m.innings || 1}이닝)</span>
                        ${tableBadge}
                    </div>
                    ${wildcardBadgeHtml}
                    <div class="${p1Class}">
                        <span>${_escTourneyHtml(m.p1 || '미정')}</span>
                        <strong style="color:var(--accent);">${m.score1 || 0}</strong>
                    </div>
                    <div class="${p2Class}">
                        <span>${_escTourneyHtml(m.p2 || '미정')}</span>
                        <strong style="color:#ffeb3b;">${m.score2 || 0}</strong>
                    </div>
                    ${actionBtn}
                </div>
            `;
        }).join('');

        return `
            <div class="round">
                <h3 style="margin-bottom:10px; font-size:1.05em; color:var(--accent);">${roundTitle}</h3>
                ${matchesHtml}
            </div>
        `;
    }).join('');
}

// =========================================================================
// 4. 이번 대회 실시간 통계 & 고유번호(player_id) 기반 역대 대회 누적 통계 영구 조회
// =========================================================================

function renderTournamentStats(rounds) {
    const tableBody = document.getElementById('statsTable');
    if (!tableBody) return;

    let stats = {};

    rounds.forEach(roundMatches => {
        roundMatches.forEach(m => {
            if (!m.completed || m.p1 === 'BYE' || m.p2 === 'BYE') return;

            const inn = Math.max(1, m.innings || 1);
            const pList = [
                { name: m.p1, score: m.score1, isWinner: m.winner === m.p1 },
                { name: m.p2, score: m.score2, isWinner: m.winner === m.p2 }
            ];

            pList.forEach(p => {
                if (!p.name) return;
                const pInfo = parseNameHandicap(p.name);
                const rawName = pInfo.name;
                const found = _findCachedPlayerByIdOrName(null, rawName, cachedTournamentClubName);
                const statKey = found && found.id != null ? `id:${found.id}` : `name:${rawName}`;
                const displayName = found ? found.name : rawName;

                if (!stats[statKey]) {
                    stats[statKey] = {
                        playerId: found ? found.id : null,
                        name: displayName,
                        club: found ? (found.club || '소속없음') : '소속없음',
                        matches: 0,
                        wins: 0,
                        losses: 0,
                        totalScore: 0,
                        totalInnings: 0
                    };
                }

                stats[statKey].matches++;
                if (p.isWinner) stats[statKey].wins++;
                else stats[statKey].losses++;
                stats[statKey].totalScore += p.score;
                stats[statKey].totalInnings += inn;
            });
        });
    });

    const statList = Object.values(stats);
    if (!statList.length) {
        tableBody.innerHTML = '<tr><td colspan="9" style="color:#888; padding:20px;">현재 진행 중인 대진표에 집계된 경기 통계가 없습니다.</td></tr>';
        return;
    }

    statList.sort((a, b) => {
        const avgA = a.totalInnings > 0 ? (a.totalScore / a.totalInnings) : 0;
        const avgB = b.totalInnings > 0 ? (b.totalScore / b.totalInnings) : 0;
        return avgB - avgA;
    });

    tableBody.innerHTML = statList.map(s => {
        const winRate = s.matches > 0 ? ((s.wins / s.matches) * 100).toFixed(1) : '0.0';
        const avg = s.totalInnings > 0 ? (s.totalScore / s.totalInnings).toFixed(3) : '0.000';

        return `
            <tr>
                <td style="font-weight:bold; color:#fff;">${_escTourneyHtml(s.name)}</td>
                <td style="color:#aaa;">${_escTourneyHtml(s.club)}</td>
                <td>${s.matches}</td>
                <td style="color:#00e676; font-weight:bold;">${s.wins}</td>
                <td style="color:#ff5252;">${s.losses}</td>
                <td style="font-weight:bold; color:var(--accent);">${winRate}%</td>
                <td>${s.totalScore}</td>
                <td>${s.totalInnings}</td>
                <td style="font-weight:bold; color:#38bdf8;">${avg}</td>
            </tr>
        `;
    }).join('');
}

function syncArchiveTournamentClubOptions() {
    const sel = document.getElementById('archiveTournamentClubFilter');
    if (!sel) return;

    if (_isTournamentClubScopedOperator()) {
        sel.innerHTML = `<option value="${_escTourneyHtml(assignedClubName)}" selected>🏢 ${_escTourneyHtml(assignedClubName)}</option>`;
        sel.value = assignedClubName;
        sel.disabled = true;
        return;
    }

    sel.disabled = false;
    const prevVal = sel.value || 'ALL';
    const clubNames = new Set(['ALL']);
    (cachedClubs || []).forEach(c => {
        if (c && c.name) clubNames.add(c.name);
    });
    clubNames.add('전체 통합 대회');

    let optsHtml = '<option value="ALL">전체 동호회 대회 (통합 누적)</option>';
    clubNames.forEach(cName => {
        if (cName === 'ALL') return;
        const label = (cName === '전체 통합 대회') ? '🏆 전체 통합 대회' : `🏢 ${cName}`;
        optsHtml += `<option value="${_escTourneyHtml(cName)}">${_escTourneyHtml(label)}</option>`;
    });

    sel.innerHTML = optsHtml;
    if (Array.from(sel.options).some(o => o.value === prevVal)) {
        sel.value = prevVal;
    }
}

function switchTournamentStatsView(viewMode) {
    currentTournamentStatsView = (viewMode === 'archive') ? 'archive' : 'current';

    const btnCur = document.getElementById('btnTournamentStatsCurrent');
    const btnArc = document.getElementById('btnTournamentStatsArchive');
    const curWrap = document.getElementById('currentTournamentStatsWrap');
    const arcWrap = document.getElementById('archiveTournamentStatsWrap');
    const clubFilter = document.getElementById('archiveTournamentClubFilter');

    if (currentTournamentStatsView === 'archive') {
        if (btnCur) {
            btnCur.style.background = 'transparent';
            btnCur.style.color = '#94a3b8';
        }
        if (btnArc) {
            btnArc.style.background = '#f59e0b';
            btnArc.style.color = '#000';
        }
        if (curWrap) curWrap.style.display = 'none';
        if (arcWrap) arcWrap.style.display = 'block';
        if (clubFilter) {
            clubFilter.style.display = 'inline-block';
            syncArchiveTournamentClubOptions();
        }
        loadTournamentArchiveStats();
    } else {
        if (btnCur) {
            btnCur.style.background = '#00e676';
            btnCur.style.color = '#000';
        }
        if (btnArc) {
            btnArc.style.background = 'transparent';
            btnArc.style.color = '#94a3b8';
        }
        if (curWrap) curWrap.style.display = 'block';
        if (arcWrap) arcWrap.style.display = 'none';
        if (clubFilter) clubFilter.style.display = 'none';
    }
}

function loadTournamentArchiveStats() {
    const tbody = document.getElementById('archiveStatsTable');
    const listEl = document.getElementById('archiveTournamentMatchesList');
    if (!tbody && !listEl) return;

    syncArchiveTournamentClubOptions();
    const clubFilter = _isTournamentClubScopedOperator()
        ? assignedClubName
        : (document.getElementById('archiveTournamentClubFilter')?.value || 'ALL');

    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="12" style="color:#888; padding:20px;">역대 대진표 대회 기록을 집계하는 중...</td></tr>';
    }

    const clubsPromise = (Array.isArray(cachedClubs) && cachedClubs.length > 0)
        ? Promise.resolve(cachedClubs)
        : fetch(`/api/clubs?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).catch(() => []);

    clubsPromise.then(clubs => {
        const targetClubs = [];
        if (_isTournamentClubScopedOperator()) {
            targetClubs.push(assignedClubName);
        } else if (clubFilter === 'ALL') {
            (clubs || []).forEach(c => {
                if (c && c.name && !targetClubs.includes(c.name)) {
                    targetClubs.push(c.name);
                }
            });
            if (!targetClubs.includes('전체 통합 대회')) {
                targetClubs.push('전체 통합 대회');
            }
        } else {
            targetClubs.push(clubFilter);
        }

        return Promise.all(
            targetClubs.map(cName =>
                fetch(`/api/clubs/history/${encodeURIComponent(cName)}?t=${Date.now()}`, { cache: 'no-store' })
                    .then(r => r.json())
                    .catch(() => [])
            )
        );
    }).then(resultsArrays => {
        const dedupMap = new Map();
        (resultsArrays || []).forEach(arr => {
            (arr || []).forEach(m => {
                if (m && m.match_type === 'tournament' && !dedupMap.has(m.id)) {
                    dedupMap.set(m.id, m);
                }
            });
        });

        const tournamentMatches = Array.from(dedupMap.values()).sort((a, b) => {
            const dA = String(a.played_at || '');
            const dB = String(b.played_at || '');
            if (dA !== dB) return dB.localeCompare(dA);
            return (Number(b.id) || 0) - (Number(a.id) || 0);
        });

        renderTournamentArchiveStats(tournamentMatches);
    }).catch(err => {
        console.error('역대 대회 누적 통계 로드 실패:', err);
        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="12" style="color:#ff5252; padding:20px;">역대 대회 기록 조회 중 오류가 발생했습니다.</td></tr>';
        }
    });
}

function renderTournamentArchiveStats(tournamentMatches) {
    const tbody = document.getElementById('archiveStatsTable');
    const listEl = document.getElementById('archiveTournamentMatchesList');

    const stats = {};

    (tournamentMatches || []).forEach(m => {
        const inn = Math.max(1, Number(m.innings) || 1);
        const winner = (m.winner || '').trim();
        const winnerId = m.winner_id != null ? Number(m.winner_id) : null;
        const tRound = (m.tournament_round || '').trim();
        const isFinalRound = tRound.includes('결승') && !tRound.includes('준결승');

        const p1Name = (m.p1_name || '').trim();
        const p2Name = (m.p2_name || '').trim();
        const isMultiChild = p2Name.includes('인 개인전');
        const isMultiParent = p2Name.includes('외 ') && p2Name.includes('명');

        const entries = [];
        if (p1Name) {
            const p1Pid = m.p1_id != null ? Number(m.p1_id) : null;
            entries.push({
                playerId: p1Pid,
                recordedName: p1Name,
                currentName: (m.p1_current_name || '').trim(),
                score: Number(m.score1) || 0,
                hr: Number(m.p1_highrun) || 0,
                isWinner: (winnerId !== null && p1Pid !== null) ? (winnerId === p1Pid) : (winner === p1Name)
            });
        }
        if (p2Name && !isMultiChild && !isMultiParent && p2Name !== 'BYE') {
            const p2Pid = m.p2_id != null ? Number(m.p2_id) : null;
            entries.push({
                playerId: p2Pid,
                recordedName: p2Name,
                currentName: (m.p2_current_name || '').trim(),
                score: Number(m.score2) || 0,
                hr: Number(m.p2_highrun) || 0,
                isWinner: (winnerId !== null && p2Pid !== null) ? (winnerId === p2Pid) : (winner === p2Name)
            });
        }

        entries.forEach(ent => {
            const found = _findCachedPlayerByIdOrName(ent.playerId, ent.currentName || ent.recordedName, m.club_name);
            const resolvedPid = ent.playerId !== null ? ent.playerId : (found && found.id != null ? Number(found.id) : null);
            const displayName = ent.currentName || (found ? found.name : ent.recordedName);
            const statKey = resolvedPid !== null ? `id:${resolvedPid}` : `name:${displayName}`;

            if (!stats[statKey]) {
                const formerInit = (found && Array.isArray(found.former_names)) ? [...found.former_names] : [];
                stats[statKey] = {
                    playerId: resolvedPid,
                    name: displayName,
                    formerNames: formerInit,
                    club: found ? (found.club || '소속없음') : (m.club_name || '소속없음'),
                    matches: 0,
                    wins: 0,
                    losses: 0,
                    championships: 0,
                    maxHr: 0,
                    totalScore: 0,
                    totalInnings: 0
                };
            }

            const st = stats[statKey];
            if (ent.recordedName && ent.recordedName !== st.name && !st.formerNames.includes(ent.recordedName)) {
                st.formerNames.push(ent.recordedName);
            }
            st.matches++;
            if (ent.isWinner) {
                st.wins++;
                if (isFinalRound) {
                    st.championships++;
                }
            } else if (winner && winner !== '무승부') {
                st.losses++;
            }
            st.maxHr = Math.max(st.maxHr, ent.hr);
            st.totalScore += ent.score;
            st.totalInnings += inn;
        });
    });

    const statList = Object.values(stats).sort((a, b) => {
        if (b.championships !== a.championships) return b.championships - a.championships;
        if (b.wins !== a.wins) return b.wins - a.wins;
        const avgA = a.totalInnings > 0 ? (a.totalScore / a.totalInnings) : 0;
        const avgB = b.totalInnings > 0 ? (b.totalScore / b.totalInnings) : 0;
        return avgB - avgA;
    });

    if (tbody) {
        if (!statList.length) {
            tbody.innerHTML = '<tr><td colspan="12" style="color:#888; padding:24px;">아직 영구 저장된 역대 대진표 대회 기록이 없습니다.</td></tr>';
        } else {
            tbody.innerHTML = statList.map((s, idx) => {
                const winRate = s.matches > 0 ? ((s.wins / s.matches) * 100).toFixed(1) : '0.0';
                const avg = s.totalInnings > 0 ? (s.totalScore / s.totalInnings).toFixed(3) : '0.000';
                const champBadge = s.championships > 0
                    ? `<span style="color:#ffd700; font-weight:bold;">👑 ${s.championships}회</span>`
                    : `<span style="color:#64748b;">-</span>`;
                const formerTag = (Array.isArray(s.formerNames) && s.formerNames.length > 0)
                    ? `<span style="color:#a5b4fc; font-size:0.78em; font-weight:normal; margin-left:4px;">(구: ${_escTourneyHtml(s.formerNames.join(', '))})</span>`
                    : '';
                const pidArg = s.playerId !== null && s.playerId !== undefined ? s.playerId : 'null';

                return `
                    <tr onclick="if(typeof openPlayerAnalytics==='function') openPlayerAnalytics('${_escTourneyJs(s.name)}', '${_escTourneyJs(s.club)}', undefined, undefined, ${pidArg})" style="cursor:pointer;">
                        <td style="font-weight:bold; color:${idx < 3 ? '#ffeb3b' : '#94a3b8'};">${idx + 1}</td>
                        <td style="font-weight:bold; color:#fff;">${_escTourneyHtml(s.name)}${formerTag}</td>
                        <td style="color:#aaa;">${_escTourneyHtml(s.club)}</td>
                        <td>${s.matches}</td>
                        <td style="color:#00e676; font-weight:bold;">${s.wins}</td>
                        <td style="color:#ff5252;">${s.losses}</td>
                        <td>${champBadge}</td>
                        <td style="font-weight:bold; color:var(--accent);">${winRate}%</td>
                        <td style="color:#ff9800; font-weight:bold;">${s.maxHr}</td>
                        <td>${s.totalScore}</td>
                        <td>${s.totalInnings}</td>
                        <td style="font-weight:bold; color:#38bdf8;">${avg}</td>
                    </tr>
                `;
            }).join('');
        }
    }

    if (listEl) {
        if (!tournamentMatches || tournamentMatches.length === 0) {
            listEl.innerHTML = '<p style="color:#64748b; text-align:center; padding:14px; margin:0;">저장된 역대 대회 경기 기록이 없습니다.</p>';
        } else {
            listEl.innerHTML = tournamentMatches.slice(0, 20).map(m => {
                const roundTag = m.tournament_round
                    ? `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; padding:1px 6px; border-radius:4px; font-size:0.78em; font-weight:bold;">${_escTourneyHtml(m.tournament_round)}</span>`
                    : `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; padding:1px 6px; border-radius:4px; font-size:0.78em; font-weight:bold;">대회전</span>`;
                const safeClub = _escTourneyJs(m.club_name || '전체 통합 대회');

                return `
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 4px; border-bottom:1px solid #222933;">
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span style="color:#888; font-size:0.84em;">${_escTourneyHtml(m.played_at || '')}</span>
                            <span style="color:#38bdf8; font-size:0.84em;">[${_escTourneyHtml(m.club_name || '')}]</span>
                            ${roundTag}
                            <strong style="color:#fff;">${_escTourneyHtml(m.p1_name)}${_buildTourneyRenamedBadge(m.p1_name, m.p1_current_name)} (${m.score1})</strong>
                            <span style="color:#888;">vs</span>
                            <strong style="color:#fff;">${_escTourneyHtml(m.p2_name)}${_buildTourneyRenamedBadge(m.p2_name, m.p2_current_name)} (${m.score2})</strong>
                            <span style="color:#94a3b8; font-size:0.84em;">· ${m.innings}이닝</span>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <span style="color:#00e676; font-weight:bold;">👑 ${_escTourneyHtml(m.winner || '무승부')}${_buildTourneyRenamedBadge(m.winner, m.winner_current_name)}</span>
                            <button type="button" onclick="if(typeof openHistoryScorecard==='function') openHistoryScorecard(${m.id}, '${safeClub}')" style="background:#1e293b; color:#38bdf8; border:1px solid #334155; padding:2px 7px; border-radius:4px; font-size:0.78em; cursor:pointer;">📷 카드</button>
                        </div>
                    </div>
                `;
            }).join('');
        }
    }
}

window.onBracketClubFilterChange = onBracketClubFilterChange;
window.renderBracketPlayerSelectionList = renderBracketPlayerSelectionList;
window.toggleBracketPlayerCheckbox = toggleBracketPlayerCheckbox;
window.selectAllBracketPlayers = selectAllBracketPlayers;
window.clearAllBracketPlayers = clearAllBracketPlayers;
window.refreshManualModalOptions = refreshManualModalOptions;
window.switchTournamentStatsView = switchTournamentStatsView;
window.loadTournamentArchiveStats = loadTournamentArchiveStats;