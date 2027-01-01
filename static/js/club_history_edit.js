// static/js/club_history_edit.js
// 자체 전적 히스토리 경기 기록 수정 모달(2인전 및 3·4인 개인전 전원 점수·순위 수정), 스코어카드 이미지 생성 연동, 단일 삭제, 체크박스 다중 선택 삭제, 전적 전체 초기화 전담 모듈

let editingMultiParticipantsSnapshot = null;

function _canManageHistoryEdit(clubName) {
    if (typeof currentUserRole === 'undefined') return false;
    if (currentUserRole === 'admin') return true;
    if (currentUserRole === 'club_admin') {
        return Boolean(assignedClubName && String(clubName).trim() === String(assignedClubName).trim());
    }
    return false;
}

// =========================================================================
// 1. 체크박스 다중 선택 삭제 제어
// =========================================================================

function toggleAllHistoryCheckboxes(clubId) {
    const chkAll = document.getElementById(`chkAllHistory_${clubId}`);
    const isChecked = chkAll ? chkAll.checked : false;
    const checkboxes = document.querySelectorAll(`.chk-hist-item_${clubId}`);
    checkboxes.forEach(chk => {
        chk.checked = isChecked;
    });
    updateSelectedHistoryCount(clubId);
}

function updateSelectedHistoryCount(clubId) {
    const checkboxes = document.querySelectorAll(`.chk-hist-item_${clubId}:checked`);
    const btn = document.getElementById(`btnDeleteSelectedHistory_${clubId}`);
    const chkAll = document.getElementById(`chkAllHistory_${clubId}`);

    if (btn) {
        if (checkboxes.length > 0) {
            btn.style.display = 'inline-block';
            btn.innerText = `☑️ 선택 삭제 (${checkboxes.length})`;
        } else {
            btn.style.display = 'none';
        }
    }

    const allCheckboxes = document.querySelectorAll(`.chk-hist-item_${clubId}`);
    if (chkAll && allCheckboxes.length > 0) {
        chkAll.checked = (checkboxes.length === allCheckboxes.length);
    }
}

function deleteSelectedHistoryItems(clubName) {
    if (!_canManageHistoryEdit(clubName)) return;

    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const checkboxes = document.querySelectorAll(`.chk-hist-item_${clubId}:checked`);
    if (checkboxes.length === 0) return;

    if (!confirm(`선택한 ${checkboxes.length}개의 경기 기록을 일괄 삭제하시겠습니까?\n(다인전의 경우 하위 참가자 기록도 모두 함께 삭제됩니다.)`)) {
        return;
    }

    const selectedIds = Array.from(checkboxes).map(chk => chk.value);

    fetch(`/api/clubs/history/delete_selected`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, club_name: clubName })
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            alert(data.message || '선택한 기록이 삭제되었습니다.');
            loadClubHistory(clubName);
            if (typeof loadClubRankings === 'function') loadClubRankings(clubName);
            if (typeof loadTournamentArchiveStats === 'function') loadTournamentArchiveStats();
        } else {
            alert(data.message || '삭제에 실패했습니다.');
        }
    })
    .catch(err => {
        alert('삭제 요청 중 오류가 발생했습니다: ' + err);
    });
}

// =========================================================================
// 2. 완료된 경기 기록 수정 모달 제어 (2인전 및 3·4인 개인전 전원 수정 지원)
// =========================================================================

function openEditHistoryModal(matchId, clubName) {
    if (!_canManageHistoryEdit(clubName)) return;

    const list = cachedClubMatchesMap[clubName] || [];
    const m = list.find(item => item.id === matchId);
    if (!m) return alert('수정할 경기 기록을 찾을 수 없습니다.');

    editingMultiParticipantsSnapshot = null;

    document.getElementById('editHistoryId').value = matchId;
    document.getElementById('editHistoryClubName').value = clubName;
    document.getElementById('editHistoryMatchType').value = m.match_type || 'official';
    document.getElementById('editHistoryInnings').value = m.innings || 1;

    const p3Row = document.getElementById('editHistoryP3Row');
    const p4Row = document.getElementById('editHistoryP4Row');
    const p5Row = document.getElementById('editHistoryP5Row');
    const p6Row = document.getElementById('editHistoryP6Row');
    if (p3Row) p3Row.style.display = 'none';
    if (p4Row) p4Row.style.display = 'none';
    if (p5Row) p5Row.style.display = 'none';
    if (p6Row) p6Row.style.display = 'none';

    // 다인전 대표 표기 "2위이름 외 N명" (3인 외 1명 ~ 6인 외 4명)
    const isMulti = Boolean(m.p2_name && /외\s*\d+\s*명/.test(m.p2_name));

    if (isMulti) {
        document.getElementById('editHistoryMatchTitle').innerText = `🎲 다인 개인전 기록 불러오는 중... (${m.played_at || ''})`;
        document.getElementById('editHistoryScore2').disabled = false;
        document.getElementById('editHistoryModalOverlay').style.display = 'flex';

        fetch(`/api/clubs/history/match/${matchId}`)
            .then(r => r.json())
            .then(detail => {
                const parts = Array.isArray(detail.participants) ? detail.participants : [];
                if (parts.length < 3) {
                    alert('다인전 참가자 상세 정보를 불러오지 못했습니다.');
                    closeEditHistoryModal();
                    return;
                }
                editingMultiParticipantsSnapshot = parts.map(p => ({
                    name: p.name,
                    handicap: p.handicap || 100,
                    score: p.score ?? 0
                }));

                document.getElementById('editHistoryMatchTitle').innerText = `🎲 ${parts.length}인 개인전 기록 수정 (${m.played_at || ''})`;
                document.getElementById('editHistoryP1Label').innerText = `👑 1위 ${parts[0].name} (${parts[0].handicap}):`;
                document.getElementById('editHistoryScore1').value = parts[0].score ?? 0;

                document.getElementById('editHistoryP2Label').innerText = `🥈 2위 ${parts[1].name} (${parts[1].handicap}):`;
                document.getElementById('editHistoryScore2').value = parts[1].score ?? 0;

                if (parts[2] && p3Row) {
                    p3Row.style.display = 'block';
                    document.getElementById('editHistoryP3Label').innerText = `🥉 3위 ${parts[2].name} (${parts[2].handicap}):`;
                    document.getElementById('editHistoryScore3').value = parts[2].score ?? 0;
                }
                if (parts[3] && p4Row) {
                    p4Row.style.display = 'block';
                    document.getElementById('editHistoryP4Label').innerText = `4️⃣ 4위 ${parts[3].name} (${parts[3].handicap}):`;
                    document.getElementById('editHistoryScore4').value = parts[3].score ?? 0;
                }
                if (parts[4] && p5Row) {
                    p5Row.style.display = 'block';
                    document.getElementById('editHistoryP5Label').innerText = `5위 ${parts[4].name} (${parts[4].handicap}):`;
                    document.getElementById('editHistoryScore5').value = parts[4].score ?? 0;
                }
                if (parts[5] && p6Row) {
                    p6Row.style.display = 'block';
                    document.getElementById('editHistoryP6Label').innerText = `6위 ${parts[5].name} (${parts[5].handicap}):`;
                    document.getElementById('editHistoryScore6').value = parts[5].score ?? 0;
                }

                document.getElementById('editHistoryWinner').innerHTML = `
                    <option value="AUTO">자동 재정렬 (점수·수지 비율 기준 순위 확정)</option>
                `;
                document.getElementById('editHistoryWinner').value = 'AUTO';
            })
            .catch(() => {
                alert('다인전 상세 기록 조회 실패');
                closeEditHistoryModal();
            });
        return;
    }

    document.getElementById('editHistoryMatchTitle').innerText = `${m.p1_name}  VS  ${m.p2_name}  (${m.played_at || ''})`;
    document.getElementById('editHistoryP1Label').innerText = `🔴 ${m.p1_name} 득점:`;
    document.getElementById('editHistoryP2Label').innerText = `🔵 ${m.p2_name} 득점:`;
    document.getElementById('editHistoryScore2').disabled = false;
    document.getElementById('editHistoryWinner').innerHTML = `
        <option value="AUTO">자동 계산 (수지 비율 기준)</option>
        <option value="${m.p1_name}">${m.p1_name} 승리</option>
        <option value="${m.p2_name}">${m.p2_name} 승리</option>
        <option value="무승부">무승부</option>
    `;
    if (m.winner === m.p1_name || m.winner === m.p2_name || m.winner === '무승부') {
        document.getElementById('editHistoryWinner').value = m.winner;
    } else {
        document.getElementById('editHistoryWinner').value = 'AUTO';
    }

    document.getElementById('editHistoryScore1').value = m.score1 ?? 0;
    document.getElementById('editHistoryScore2').value = m.score2 ?? 0;

    document.getElementById('editHistoryModalOverlay').style.display = 'flex';
}

function closeEditHistoryModal() {
    editingMultiParticipantsSnapshot = null;
    const overlay = document.getElementById('editHistoryModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function submitEditHistoryItem() {
    const clubName = document.getElementById('editHistoryClubName').value;
    if (!_canManageHistoryEdit(clubName)) return;

    const matchId = document.getElementById('editHistoryId').value;
    const matchType = document.getElementById('editHistoryMatchType').value;
    const score1 = parseInt(document.getElementById('editHistoryScore1').value, 10);
    const score2 = parseInt(document.getElementById('editHistoryScore2').value, 10);
    const innings = parseInt(document.getElementById('editHistoryInnings').value, 10);
    const winner = document.getElementById('editHistoryWinner').value;

    if (isNaN(score1) || isNaN(score2) || isNaN(innings) || innings < 1) {
        return alert('득점과 총 이닝 수(1 이상)를 올바르게 입력해주세요.');
    }

    const payload = {
        score1: score1,
        score2: score2,
        innings: innings,
        winner: winner,
        match_type: matchType
    };

    if (Array.isArray(editingMultiParticipantsSnapshot) && editingMultiParticipantsSnapshot.length >= 3) {
        // 입력칸이 없는 순위(예: 5·6위 행 미제공)는 기존 점수를 그대로 유지해
        // 수정 저장 때 0점으로 덮어쓰지 않는다
        const readScore = (id, fallback) => {
            const el = document.getElementById(id);
            if (!el) return fallback;
            const v = parseInt(el.value, 10);
            return isNaN(v) ? fallback : v;
        };
        payload.participants = editingMultiParticipantsSnapshot.map((p, idx) => {
            let score = p.score ?? 0;
            if (idx === 0) score = score1;
            else if (idx === 1) score = score2;
            else score = readScore(`editHistoryScore${idx + 1}`, score);
            return { name: p.name, score: score };
        });
    }

    fetch(`/api/clubs/history/${matchId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'ok') {
            closeEditHistoryModal();
            alert(data.message || '경기 기록이 수정되었습니다.');
            loadClubHistory(clubName);
            if (typeof loadClubRankings === 'function') {
                loadClubRankings(clubName);
            }
            if (typeof loadTournamentArchiveStats === 'function') {
                loadTournamentArchiveStats();
            }
        } else {
            alert(data.message || '경기 기록 수정 실패');
        }
    })
    .catch(err => alert('경기 기록 수정 중 오류가 발생했습니다: ' + err));
}

// =========================================================================
// 3. 단톡방 공유용 스코어카드 모달 열기 및 단일 삭제 / 전체 초기화
// =========================================================================

function buildAndOpenHistoryScorecardModal(m, clubName) {
    let p1Inns = [];
    let p2Inns = [];
    try { p1Inns = typeof m.p1_innings_json === 'string' ? JSON.parse(m.p1_innings_json || '[]') : (m.p1_innings_json || []); } catch(e) { p1Inns = []; }
    try { p2Inns = typeof m.p2_innings_json === 'string' ? JSON.parse(m.p2_innings_json || '[]') : (m.p2_innings_json || []); } catch(e) { p2Inns = []; }

    const inn = Math.max(1, m.innings || 1);
    const p1Target = Math.max(1, Math.floor((m.p1_handicap || 100) / 10));
    const p2Target = Math.max(1, Math.floor((m.p2_handicap || 100) / 10));

    let playersArr = [];
    if (Array.isArray(m.participants) && m.participants.length >= 3) {
        playersArr = m.participants.map((p, idx) => {
            const pInns = Math.max(1, p.inningsCount || inn);
            const resolvedRank = p.rank || (idx + 1);
            return {
                rank: resolvedRank,
                name: p.name,
                target: Math.max(1, Math.floor((p.handicap || 100) / 10)),
                score: p.score ?? 0,
                avg: ((p.score ?? 0) / pInns).toFixed(3),
                hr: p.highRun || 0,
                cushionStart: p.cushionStartInning || 0,
                inningsBreakdown: Array.isArray(p.inningsBreakdown) ? p.inningsBreakdown : [],
                isWinner: (m.winner === p.name || resolvedRank === 1)
            };
        });
    } else {
        playersArr = [
            {
                name: m.p1_name, target: p1Target, score: m.score1,
                avg: (m.score1 / inn).toFixed(3), hr: m.p1_highrun || 0,
                cushionStart: m.p1_cushion_start_inning || 0, isWinner: m.winner === m.p1_name, inningsBreakdown: p1Inns
            },
            {
                name: m.p2_name, target: p2Target, score: m.score2,
                avg: (m.score2 / inn).toFixed(3), hr: m.p2_highrun || 0,
                cushionStart: m.p2_cushion_start_inning || 0, isWinner: m.winner === m.p2_name, inningsBreakdown: p2Inns
            }
        ];
    }

    const cardData = {
        clubName: m.club_name || clubName,
        tableNo: m.table_no || null,
        date: m.played_at || '',
        innings: inn,
        matchType: m.match_type || 'official',
        p1: playersArr[0],
        p2: playersArr[1],
        players: playersArr,
        isHistoryView: true,
        historyId: m.id || null
    };

    if (typeof openScorecardModal === 'function') {
        openScorecardModal(cardData);
    } else {
        alert('스코어카드 모달 기능을 불러올 수 없습니다.');
    }
}

function openHistoryScorecard(matchId, clubName) {
    fetch(`/api/clubs/history/match/${matchId}`)
        .then(res => {
            if (!res.ok) throw new Error('상세 경기 기록 조회 실패');
            return res.json();
        })
        .then(m => {
            if (m.status === 'error') {
                alert(m.message || '경기 기록 데이터를 찾을 수 없습니다.');
                return;
            }
            buildAndOpenHistoryScorecardModal(m, clubName);
        })
        .catch(() => {
            const list = cachedClubMatchesMap[clubName] || [];
            const m = list.find(item => item.id === matchId);
            if (!m) return alert('경기 기록 데이터를 찾을 수 없습니다.');
            buildAndOpenHistoryScorecardModal(m, clubName);
        });
}

function deleteClubHistoryItem(id, clubName) {
    if (!_canManageHistoryEdit(clubName)) return;
    if (!confirm('해당 경기 기록을 영구 삭제하시겠습니까? (다인전의 경우 하위 참가자 기록도 함께 삭제됩니다)')) return;
    fetch(`/api/clubs/history/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'ok') {
                loadClubHistory(clubName);
                if (typeof loadClubRankings === 'function') loadClubRankings(clubName);
                if (typeof loadTournamentArchiveStats === 'function') loadTournamentArchiveStats();
            } else {
                alert(data.message || '삭제 실패');
            }
        });
}

function clearClubHistory(clubName) {
    if (!_canManageHistoryEdit(clubName)) return;
    if (!confirm(`[${clubName}]의 모든 전적 히스토리를 완전히 초기화하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`)) return;
    fetch(`/api/clubs/history/clear`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ club_name: clubName })
    }).then(res => res.json()).then(data => {
        if (data.status === 'ok') {
            alert(data.message || '초기화 완료');
            loadClubHistory(clubName);
            if (typeof loadClubRankings === 'function') loadClubRankings(clubName);
            if (typeof loadTournamentArchiveStats === 'function') loadTournamentArchiveStats();
        }
    });
}

// 전역 바인딩
window.toggleAllHistoryCheckboxes = toggleAllHistoryCheckboxes;
window.updateSelectedHistoryCount = updateSelectedHistoryCount;
window.deleteSelectedHistoryItems = deleteSelectedHistoryItems;
window.openEditHistoryModal = openEditHistoryModal;
window.closeEditHistoryModal = closeEditHistoryModal;
window.submitEditHistoryItem = submitEditHistoryItem;
window.buildAndOpenHistoryScorecardModal = buildAndOpenHistoryScorecardModal;
window.openHistoryScorecard = openHistoryScorecard;
window.deleteClubHistoryItem = deleteClubHistoryItem;
window.clearClubHistory = clearClubHistory;