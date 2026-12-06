// static/js/club/tournament_part02.js — tournament.js 분할본 (2/3, 원본 L365-L740)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function refreshManualModalOptions (원본 L365-L384)
//   - function openManualModal (원본 L386-L420)
//   - function closeManualModal (원본 L422-L425)
//   - function submitManualBracket (원본 L427-L489)
//   - function resetTournament (원본 L491-L513)
//   - function ensureBracketAllocationNoteBanner (원본 L519-L531)
//   - function renderBracket (원본 L533-L658)
//   - function renderTournamentStats (원본 L664-L740)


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