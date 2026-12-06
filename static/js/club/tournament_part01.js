// static/js/club/tournament_part01.js — tournament.js 분할본 (1/3, 원본 L4-L363)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - let cachedTournamentMatches (원본 L4-L4)
//   - let cachedTournamentClubName (원본 L5-L5)
//   - let bracketSelectedPlayersSet (원본 L6-L6)
//   - let currentTournamentStatsView (원본 L7-L7)
//   - function _isTournamentClubScopedOperator (원본 L9-L11)
//   - function _escTourneyJs (원본 L13-L15)
//   - function _escTourneyHtml (원본 L17-L23)
//   - function _findCachedPlayerByIdOrName (원본 L25-L48)
//   - function _buildTourneyRenamedBadge (원본 L50-L53)
//   - function fetchData (원본 L59-L100)
//   - function syncSelectedPlayers (원본 L102-L105)
//   - function onBracketClubFilterChange (원본 L107-L133)
//   - function getVisibleBracketPlayers (원본 L135-L187)
//   - function renderBracketPlayerSelectionList (원본 L189-L257)
//   - function toggleBracketPlayerCheckbox (원본 L259-L266)
//   - function updateBracketSelectedCountBadge (원본 L268-L273)
//   - function selectAllBracketPlayers (원본 L275-L306)
//   - function clearAllBracketPlayers (원본 L308-L311)
//   - function handleGenerateBracket (원본 L317-L360)
//   - let manualSelectedPlayers (원본 L362-L362)
//   - let manualTableCount (원본 L363-L363)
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