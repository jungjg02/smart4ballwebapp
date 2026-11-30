// static/js/club_history_admin.js
// 통합 AI · 시스템 전수 테스트 센터 전담 모듈
// - 1) 프론트엔드 AI 실전·현장실수 게임 시나리오 엔진 (실행 중 TTS 무음 격리, 득점 오입력 Undo, 턴 실수 취소, 파울 0점 하한선 ON/OFF, 마무리 쿠션 파울·해제·취소, 3·4인전 순차 순위 확정·원복·공 색상 교대/고정, 최초 노란공 선터치·순서 오류 방어, 2:2 팀전, 100알치기/제한시간 만료/무제한/제한이닝, 대회 자리·공 교대 원래 슬롯 매핑, AI 복합 실수 스트레스 테스트)
// - 2) 실기기 직접 점검 체크리스트 (AI 검증 불가 12개 현장 항목 · 브라우저/서버 동기화 · 보고서 수록)
// - 3) 백엔드 시스템·관리자·권한격리·출석/회비·전적/랭킹·토너먼트·백업·전체 소스코드 정적 점검 통합 실행 및 리포트 모달/다운로드
// - 4) 1,000건 대량 가상 대전 스트레스 시뮬레이션 (오류 유형별 요약 모달 및 보고서 저장/복구 완비)

// =========================================================================
// 0. 실기기 직접 점검 체크리스트 (AI 검증 불가 영역 12항목 · 서버/로컬 동기화)
// =========================================================================

const MANUAL_CHECKLIST_STORAGE_KEY = 'billiards_manual_device_checklist_v1';

const MANUAL_DEVICE_CHECKLIST_ITEMS = [
    {
        id: 'm01',
        category: '📱 태블릿·스마트폰 화면 및 절전',
        title: '가로 화면 고정 및 주소창 숨김 전체화면',
        desc: '태블릿·스마트폰·갤럭시 덱스 진입 시 주소창 숨김 및 세로 회전 시 90도 강제 가로 유지 확인'
    },
    {
        id: 'm02',
        category: '📱 태블릿·스마트폰 화면 및 절전',
        title: '화면 비율 순환 전환 및 비율 유지',
        desc: '전체화면 ➔ 16:9 ➔ 18:9 ➔ 20:9 순환 시 여백·잘림 없고 터치해도 비율 초기화되지 않는지 확인'
    },
    {
        id: 'm03',
        category: '📱 태블릿·스마트폰 화면 및 절전',
        title: '스마트폰 vs 태블릿 독립 설정 프로필 분리',
        desc: '각 기기 [⚙ 설정] 드로어에서 제어판 위치·득점율 등을 다르게 저장해도 서로 영향 없는지 확인'
    },
    {
        id: 'm04',
        category: '📱 태블릿·스마트폰 화면 및 절전',
        title: '장시간 절전 방지(Wake Lock) 유지',
        desc: '미조작 로그아웃 시간을 길게 두고 10~15분 방치해도 기기 화면이 꺼지지 않는지 확인'
    },
    {
        id: 'm05',
        category: '📱 태블릿·스마트폰 화면 및 절전',
        title: '3·4인 다인전 및 스마트폰 가로(높이 540px 이하) 시인성',
        desc: '초대형 득점 숫자, 빨간 현이닝 박스, 하이런·에버·득점율 겹침·잘림 없는지 확인'
    },
    {
        id: 'm06',
        category: '🔊 음성(TTS)·캡쳐·영수증 OCR',
        title: "사투리 TTS 발화 및 18점 대체용어('열여덟') 출력",
        desc: '표준어·경상·전라·충청 사투리 실제 스피커 발화 및 18점 대체 발음 출력 확인'
    },
    {
        id: 'm07',
        category: '🔊 음성(TTS)·캡쳐·영수증 OCR',
        title: '마지막화면 자동 캡쳐(PNG) 및 스코어카드 카톡 붙여넣기',
        desc: '경기 종료 시 PNG 자동 다운로드, [📋 이미지 복사] 후 카카오톡 대화창 붙여넣기 확인'
    },
    {
        id: 'm08',
        category: '🔊 음성(TTS)·캡쳐·영수증 OCR',
        title: '스마트폰 영수증 촬영·OCR 자동인식 및 갤러리 확인',
        desc: '회비 정산 장부에서 영수증 첨부 시 날짜·금액·카드결제 자동 추출 및 확대/저장 확인'
    },
    {
        id: 'm09',
        category: '🌐 종료 동선·실네트워크·NAS/rclone',
        title: '당구대 경기 종료 후 모달 전환 동선',
        desc: '스코어카드가 가려지지 않고 먼저 표시 ➔ 닫기 후 30초 자동 로그아웃 카운트다운 이어짐 확인'
    },
    {
        id: 'm10',
        category: '🌐 종료 동선·실네트워크·NAS/rclone',
        title: '모바일 카메라 QR 스캔 실네트워크 접속',
        desc: '?club=동호회명 주소로 열리고 2초마다 실시간 점수·공격 차례 정상 동기화 확인'
    },
    {
        id: 'm11',
        category: '🌐 종료 동선·실네트워크·NAS/rclone',
        title: '대형 TV(tv_monitor) 전광판 한 화면 맞춤',
        desc: '3열 당구대 카드 + 하단 오늘 출석 대기인원·최근 종료 경기 스크롤 없이 한 화면 표시 확인'
    },
    {
        id: 'm12',
        category: '🌐 종료 동선·실네트워크·NAS/rclone',
        title: 'NAS rclone 연결 테스트·원격 폴더 탐색 및 실제 업로드',
        desc: '[⚙️ rclone 설정] 연결 테스트, 원격 폴더 탐색, [🔄 지금 백업 & rclone 업로드] 실제 클라우드 반영 확인'
    }
];

let manualChecklistStateMap = (function loadInitialManualChecklistState() {
    try {
        const raw = localStorage.getItem(MANUAL_CHECKLIST_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        }
    } catch (e) {}
    return {};
})();

let manualChecklistCollapsed = false;

function _escapeManualHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function saveManualChecklistStateToStorageAndServer() {
    try {
        localStorage.setItem(MANUAL_CHECKLIST_STORAGE_KEY, JSON.stringify(manualChecklistStateMap || {}));
    } catch (e) {}

    if (typeof currentUserRole !== 'undefined' && currentUserRole === 'admin') {
        fetch('/api/system/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                manual_device_checklist_state: JSON.stringify(manualChecklistStateMap || {})
            })
        }).catch(() => {});
    }
}

function syncManualDeviceChecklistFromServer() {
    fetch(`/api/system/config?t=${Date.now()}`, { cache: 'no-store' })
        .then(r => r.json())
        .then(cfg => {
            if (cfg && cfg.manual_device_checklist_state) {
                try {
                    const parsed = JSON.parse(cfg.manual_device_checklist_state);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        manualChecklistStateMap = parsed;
                        localStorage.setItem(MANUAL_CHECKLIST_STORAGE_KEY, JSON.stringify(parsed));
                    }
                } catch (e) {}
            }
            renderManualDeviceChecklist();
        })
        .catch(() => {
            renderManualDeviceChecklist();
        });
}

function getManualChecklistPayloadForReport() {
    return MANUAL_DEVICE_CHECKLIST_ITEMS.map(item => ({
        id: item.id,
        category: item.category,
        title: item.title,
        desc: item.desc,
        checked: Boolean(manualChecklistStateMap[item.id])
    }));
}

function renderManualDeviceChecklist() {
    const container = document.getElementById('manualDeviceChecklistContainer');
    const badge = document.getElementById('manualChecklistProgressBadge');
    const toggleBtn = document.getElementById('btnToggleManualChecklist');
    if (!container) return;

    const total = MANUAL_DEVICE_CHECKLIST_ITEMS.length;
    const doneCnt = MANUAL_DEVICE_CHECKLIST_ITEMS.filter(item => Boolean(manualChecklistStateMap[item.id])).length;

    if (badge) {
        badge.innerText = `완료 ${doneCnt} / ${total}`;
        if (doneCnt === total) {
            badge.style.background = 'rgba(0, 230, 118, 0.2)';
            badge.style.color = '#00e676';
            badge.style.borderColor = '#00e676';
        } else {
            badge.style.background = 'rgba(245, 158, 11, 0.18)';
            badge.style.color = '#ffeb3b';
            badge.style.borderColor = '#f59e0b';
        }
    }

    if (toggleBtn) {
        toggleBtn.innerText = manualChecklistCollapsed ? '▼ 펼치기' : '▲ 접기';
    }

    container.style.display = manualChecklistCollapsed ? 'none' : 'flex';
    if (manualChecklistCollapsed) return;

    const grouped = new Map();
    MANUAL_DEVICE_CHECKLIST_ITEMS.forEach(item => {
        if (!grouped.has(item.category)) grouped.set(item.category, []);
        grouped.get(item.category).push(item);
    });

    let html = '';
    grouped.forEach((items, catName) => {
        const catDone = items.filter(it => Boolean(manualChecklistStateMap[it.id])).length;
        const rowsHtml = items.map(it => {
            const isChecked = Boolean(manualChecklistStateMap[it.id]);
            const rowBg = isChecked ? 'rgba(0, 230, 118, 0.08)' : '#121820';
            const rowBorder = isChecked ? '#10b981' : '#26303d';
            const titleStyle = isChecked
                ? 'color: #6ee7b7; text-decoration: line-through; opacity: 0.85;'
                : 'color: #f1f5f9;';
            return `
                <label style="display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px; border-radius: 6px; background: ${rowBg}; border: 1px solid ${rowBorder}; cursor: pointer; transition: 0.15s;">
                    <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleManualChecklistItem('${it.id}', this.checked)"
                           style="width: 16px; height: 16px; margin-top: 2px; cursor: pointer; flex-shrink: 0;">
                    <div style="min-width: 0; flex: 1;">
                        <div style="font-weight: bold; font-size: 0.87em; ${titleStyle}">
                            ${isChecked ? '✅ ' : ''}${_escapeManualHtml(it.title)}
                        </div>
                        <div style="font-size: 0.79em; color: #94a3b8; margin-top: 2px; line-height: 1.4;">
                            ${_escapeManualHtml(it.desc)}
                        </div>
                    </div>
                </label>
            `;
        }).join('');

        html += `
            <div style="background: #0a1016; border: 1px solid #24303e; border-radius: 8px; padding: 9px 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px;">
                    <strong style="color: #7dd3fc; font-size: 0.85em;">${_escapeManualHtml(catName)}</strong>
                    <span style="font-size: 0.76em; color: ${catDone === items.length ? '#00e676' : '#94a3b8'}; font-weight: bold;">${catDone}/${items.length} 완료</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 7px;">
                    ${rowsHtml}
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
}

function toggleManualChecklistItem(itemId, isChecked) {
    if (!itemId) return;
    manualChecklistStateMap[itemId] = Boolean(isChecked);
    renderManualDeviceChecklist();
    saveManualChecklistStateToStorageAndServer();
}

function setAllManualChecklistItems(checkedVal) {
    MANUAL_DEVICE_CHECKLIST_ITEMS.forEach(item => {
        manualChecklistStateMap[item.id] = Boolean(checkedVal);
    });
    renderManualDeviceChecklist();
    saveManualChecklistStateToStorageAndServer();
}

function toggleManualChecklistVisibility() {
    manualChecklistCollapsed = !manualChecklistCollapsed;
    renderManualDeviceChecklist();
}

function copyManualChecklistText() {
    const doneCnt = MANUAL_DEVICE_CHECKLIST_ITEMS.filter(item => Boolean(manualChecklistStateMap[item.id])).length;
    const lines = [
        `📱 스마트 4구 실기기 직접 점검 체크리스트 (완료 ${doneCnt}/${MANUAL_DEVICE_CHECKLIST_ITEMS.length})`,
        '========================================'
    ];
    let lastCat = '';
    MANUAL_DEVICE_CHECKLIST_ITEMS.forEach((item, idx) => {
        if (item.category !== lastCat) {
            lines.push(`\n[${item.category}]`);
            lastCat = item.category;
        }
        const mark = manualChecklistStateMap[item.id] ? '[v]' : '[ ]';
        lines.push(`${String(idx + 1).padStart(2, '0')}. ${mark} ${item.title}`);
        lines.push(`     - ${item.desc}`);
    });
    const text = lines.join('\n');

    if (typeof copyTextToClipboardWithAlert === 'function') {
        copyTextToClipboardWithAlert(text, '✅ 실기기 직접 점검 체크리스트가 클립보드에 복사되었습니다.');
    } else if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => alert('✅ 실기기 직접 점검 체크리스트가 클립보드에 복사되었습니다.'));
    } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); alert('✅ 실기기 직접 점검 체크리스트가 클립보드에 복사되었습니다.'); } catch (e) {}
        document.body.removeChild(ta);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    renderManualDeviceChecklist();
    syncManualDeviceChecklistFromServer();
});

// =========================================================================
// 1. 프론트엔드 AI 실전 · 현장 실수(예외 상황) 게임 시나리오 테스트 엔진
// =========================================================================

function _createTestPlayer(idx, name, handicap, targetOverride = null) {
    const hc = parseInt(handicap, 10) || 100;
    const target = targetOverride !== null ? targetOverride : Math.max(1, Math.floor(hc / 10));
    return {
        originalIndex: idx,
        name: name,
        handicap: hc,
        target: target,
        score: 0,
        ball: (idx % 2 === 0) ? 'white' : 'yellow',
        inningsCount: idx === 0 ? 1 : 0,
        currentInningRun: 0,
        highRun: 0,
        history: [],
        finishing: false,
        cushionsMade: 0,
        cushionStartInning: 0,
        team: '',
        isGuest: false,
        rank: 0,
        elapsedSeconds: 0,
        timeExtensionsRemaining: 0
    };
}

function _initTestSbState(players, options = {}) {
    const rule = options.gameRule || '2p_4ball_1cushion';
    const cushion = options.cushionConfig || { c3: 1, free: 0 };
    const inningLimit = options.inningLimit || 0;
    const customRuleConfig = options.customRuleConfig || null;
    const isStarted = options.isMatchStarted !== undefined ? Boolean(options.isMatchStarted) : true;
    const bankingDone = options.bankingCompleted !== undefined ? Boolean(options.bankingCompleted) : isStarted;

    if (rule === 'team_2v2_special' && players.length === 4) {
        players.forEach((p, idx) => {
            p.team = (idx % 2 === 0) ? 'A팀' : 'B팀';
        });
    }

    sbState = {
        turn: 1,
        openingTurn: 1,
        inning: 1,
        inningLimit: inningLimit,
        gameRule: rule,
        customRuleConfig: customRuleConfig,
        cushionConfig: cushion,
        players: players,
        actionHistory: [],
        inningHistoryStack: [],
        bankingQueue: [],
        bankingCompleted: bankingDone,
        isMatchStarted: isStarted,
        matchType: options.matchType || 'official',
        isTournamentTableMatch: Boolean(options.isTournamentTableMatch),
        tournamentBracketP1: options.tournamentBracketP1 || '',
        tournamentBracketP2: options.tournamentBracketP2 || '',
        matchFinished: false,
        limitReached: false
    };

    if (typeof enforceMultiPlayerBallOrder === 'function') {
        enforceMultiPlayerBallOrder();
    }
}

function runAiGameScenarioSuite(stressMatchCount = 30) {
    const results = [];
    const addRes = (item, status, detail) => {
        results.push({
            category: '8. AI 실전·현장실수 게임 테스트',
            item: item,
            status: status,
            detail: detail
        });
    };

    if (typeof addScore !== 'function' || typeof undoScore !== 'function' || typeof nextTurn !== 'function' || typeof cancelInning !== 'function') {
        addRes('점수판 엔진 함수 로드 확인', 'FAIL', 'scoreboard_engine_action.js 핵심 함수(addScore/undoScore/nextTurn/cancelInning)를 찾을 수 없습니다.');
        return results;
    }

    const backupState = (typeof sbState !== 'undefined' && sbState) ? JSON.parse(JSON.stringify(sbState)) : null;
    const backupFoulFloor = (typeof currentFoulFloorZero !== 'undefined') ? currentFoulFloorZero : false;
    const backupElapsed = (typeof proMatchElapsedSeconds !== 'undefined') ? proMatchElapsedSeconds : 0;
    const prevSimMode = Boolean(window.isSimulationMode);
    const prevSpeakFn = window.speak;
    const voiceChkEl = document.getElementById('voiceEnabled');
    const prevVoiceChecked = voiceChkEl ? voiceChkEl.checked : null;

    // 테스트 도중 음성 합성(TTS) 폭주 원천 차단
    window.isSimulationMode = true;
    window.speak = function() {};
    if (voiceChkEl) voiceChkEl.checked = false;
    try {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch (e) {}

    try {
        // ---------------------------------------------------------------------
        // 시나리오 1: 2인 4구 득점 오입력 후 점수 취소(undoScore) 및 하이런·이닝 정합성
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([
                _createTestPlayer(0, 'AI_선수1', 100),
                _createTestPlayer(1, 'AI_선수2', 150)
            ]);
            addScore(1); addScore(1); addScore(1); addScore(1); // 4연속 득점 (HR=4)
            undoScore(); // 실수 1점 취소 -> 3점, HR=3
            undoScore(); // 추가 1점 취소 -> 2점, HR=2
            const p1 = sbState.players[0];
            const ok = (p1.score === 2 && p1.currentInningRun === 2 && p1.highRun === 2);
            addRes(
                '득점 오입력 후 점수 취소(undoScore) 및 하이런 재계산',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '4점 연속 입력 후 2회 취소 시 점수(2점)·연속득점(2)·하이런(2) 정확히 원복됨'
                    : `원복 불일치 (score=${p1.score}, run=${p1.currentInningRun}, hr=${p1.highRun})`
            );
        } catch (e) {
            addRes('득점 오입력 후 점수 취소(undoScore) 및 하이런 재계산', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 2: 실수 턴 전환 후 턴 취소(cancelInning) 복구 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([
                _createTestPlayer(0, 'AI_선수1', 100),
                _createTestPlayer(1, 'AI_선수2', 150)
            ]);
            addScore(1); addScore(1); // P1 2점
            nextTurn(); // P2 차례 (1이닝)
            addScore(1); // P2 1점
            nextTurn(); // 2이닝 P1 차례 (실수로 넘김)
            cancelInning(); // 1이닝 P2 차례로 복구
            const ok1 = (sbState.inning === 1 && sbState.turn === 2 && sbState.players[1].score === 1);
            cancelInning(); // 1이닝 P1 차례(2점 상태)로 복구
            const ok2 = (sbState.inning === 1 && sbState.turn === 1 && sbState.players[0].score === 2);
            addRes(
                '턴 오조작 후 이전 턴 취소(cancelInning) 연속 복구',
                (ok1 && ok2) ? 'PASS' : 'FAIL',
                (ok1 && ok2)
                    ? '2이닝 전환 후 2단계 연속 턴 취소 시 이닝(2➔1)·차례(1➔2➔1)·점수 스냅샷 완벽 복구'
                    : `턴 취소 불일치 (ok1=${ok1}, ok2=${ok2}, inn=${sbState.inning}, turn=${sbState.turn})`
            );
        } catch (e) {
            addRes('턴 오조작 후 이전 턴 취소(cancelInning) 연속 복구', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 3: 파울(-1점) 0점 하한선 OFF(마이너스 허용) vs ON(0점 방어) 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([_createTestPlayer(0, 'AI_선수1', 100), _createTestPlayer(1, 'AI_선수2', 100)]);
            addScore(-1);
            const minusAllowed = (sbState.players[0].score === -1);

            currentFoulFloorZero = true;
            _initTestSbState([_createTestPlayer(0, 'AI_선수1', 100), _createTestPlayer(1, 'AI_선수2', 100)]);
            addScore(-1);
            const floorBlocked = (sbState.players[0].score === 0);

            addRes(
                '파울(-1점) 하한선 옵션 양방향 검증 (마이너스 허용 vs 0점 방어)',
                (minusAllowed && floorBlocked) ? 'PASS' : 'FAIL',
                (minusAllowed && floorBlocked)
                    ? '하한선 OFF 시 -1점 허용, 하한선 ON 시 0점 방어 모두 정상 동작'
                    : `파울 하한선 오류 (minusAllowed=${minusAllowed}, floorBlocked=${floorBlocked})`
            );
        } catch (e) {
            addRes('파울(-1점) 하한선 옵션 양방향 검증', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 4: 마무리 쿠션(3C) 진입 후 실수 파울(쿠션 해제) -> 재진입 -> 성공 -> Undo
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [_createTestPlayer(0, 'AI_선수1', 30), _createTestPlayer(1, 'AI_선수2', 100)],
                { cushionConfig: { c3: 2, free: 0 } }
            );
            addScore(1); addScore(1); addScore(1); // 목표 3점 달성 -> 마무리 쿠션(2회) 진입
            const entered = (sbState.players[0].score === 3 && sbState.players[0].finishing === true);

            addScore(-1); // 마무리 쿠션 진입 직후 실수 파울 -> 쿠션 해제 & 2점으로 하락
            const droppedOut = (sbState.players[0].score === 2 && sbState.players[0].finishing === false);

            addScore(1); // 다시 1점 득점해 쿠션 재진입
            addScore(1); // cushionsMade = 1
            undoScore(); // cushionsMade = 0
            const undoneCushion = (sbState.players[0].finishing === true && sbState.players[0].cushionsMade === 0);

            addScore(1); addScore(1); // 2회 쿠션 완료 -> 승리
            const wonMatch = (sbState.matchFinished === true && sbState.players[0].score === 3);

            const ok = (entered && droppedOut && undoneCushion && wonMatch);
            addRes(
                '마무리 쿠션(3C) 진입·파울 해제·재진입·쿠션 취소(Undo)·승리 확정',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '목표 달성 후 쿠션 파울 해제(3➔2점), 재진입, 쿠션 Undo, 2쿠션 완료 시 알다마 점수(3점) 유지 및 승리 정상'
                    : `쿠션 처리 오류 (entered=${entered}, dropped=${droppedOut}, undone=${undoneCushion}, won=${wonMatch}, score=${sbState.players[0].score})`
            );
        } catch (e) {
            addRes('마무리 쿠션(3C) 진입·파울 해제·재진입·쿠션 취소·승리', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 5: 3인 개인전 매 이닝 공 색상 교대 + 1등 확정 직후 Undo 원복 + 잔여 2인 공 고정
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_3P_1', 20), // 목표 2점
                    _createTestPlayer(1, 'AI_3P_2', 20), // 목표 2점
                    _createTestPlayer(2, 'AI_3P_3', 20)  // 목표 2점
                ],
                { gameRule: '3p_4ball_1cushion', cushionConfig: { c3: 0, free: 0 } }
            );
            const inn1Ball0 = sbState.players[0].ball; // 'white'
            nextTurn(); nextTurn(); nextTurn(); // 2이닝 진입
            const inn2Ball0 = sbState.players[0].ball; // 'yellow' (홀수 인원 교대)
            const colorAlternated = (inn1Ball0 === 'white' && inn2Ball0 === 'yellow');

            addScore(1); addScore(1); // 1번 선수 2점 달성 -> 1등 확정 & 자동으로 2번 선수 차례 이동
            const rank1Confirmed = (sbState.players[0].rank === 1 && sbState.turn === 2 && !sbState.matchFinished);

            undoScore(); // 1등 확정 직후 실수 Undo -> 1등 취소 & 1번 선수 1점 상태로 원복
            const rank1Undone = (sbState.players[0].rank === 0 && sbState.turn === 1 && sbState.players[0].score === 1);

            addScore(1); // 다시 1등 확정 후 잔여 2인(2번·3번) 공 색상이 이닝 변경에도 고정되는지 확인
            const remBall2Before = sbState.players[1].ball;
            const remBall3Before = sbState.players[2].ball;
            nextTurn(); nextTurn(); // 잔여 2인 1바퀴 -> 다음 이닝
            const remBallFixed = (sbState.players[1].ball === remBall2Before && sbState.players[2].ball === remBall3Before && remBall2Before !== remBall3Before);

            addScore(1); addScore(1); // 2번 선수 2점 달성 -> 2등 확정 & 3번 자동 3등 & 경기 종료
            const allFinished = (sbState.matchFinished === true && sbState.players[1].rank === 2 && sbState.players[2].rank === 3);

            const ok = (colorAlternated && rank1Confirmed && rank1Undone && remBallFixed && allFinished);
            addRes(
                '3인 개인전 공 교대 · 1등 확정 후 Undo 원복 · 잔여 2인 공 고정 · 순위 종료',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '3인 매 이닝 백/황 교대, 1등 확정 직후 Undo 원복, 잔여 2인 공 색상 고정 및 1·2·3등 순차 종료 정상'
                    : `3인전 오류 (alt=${colorAlternated}, r1=${rank1Confirmed}, undo=${rank1Undone}, fixed=${remBallFixed}, end=${allFinished})`
            );
        } catch (e) {
            addRes('3인 개인전 공 교대·순위 확정·Undo 원복', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 6: 4인 개인전 1→2→3→4등 순차 순위 확정 · 2등 확정 직후 Undo 원복 · 잔여 2인 공 고정
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_4P_1', 20), // 목표 2점
                    _createTestPlayer(1, 'AI_4P_2', 20),
                    _createTestPlayer(2, 'AI_4P_3', 20),
                    _createTestPlayer(3, 'AI_4P_4', 20)
                ],
                { gameRule: '4p_3ball_1cushion', cushionConfig: { c3: 0, free: 0 } }
            );
            const initBallsOk = (
                sbState.players[0].ball === 'white' &&
                sbState.players[1].ball === 'yellow' &&
                sbState.players[2].ball === 'white' &&
                sbState.players[3].ball === 'yellow'
            );

            addScore(1); addScore(1); // P1 -> 1등 확정, 턴 2번 이동
            const r1Ok = (sbState.players[0].rank === 1 && sbState.turn === 2 && !sbState.matchFinished);

            addScore(1); addScore(1); // P2 -> 2등 확정, 턴 3번 이동
            const r2Ok = (sbState.players[1].rank === 2 && sbState.turn === 3 && !sbState.matchFinished);

            undoScore(); // 2등 확정 직후 즉시 Undo -> P2 1점, rank=0 복원
            const r2Undone = (sbState.players[1].rank === 0 && sbState.turn === 2 && sbState.players[1].score === 1);

            addScore(1); // 다시 2등 확정 -> 잔여 2인(P3, P4) 공 색상 고정 확인
            const p3BallBefore = sbState.players[2].ball;
            const p4BallBefore = sbState.players[3].ball;
            nextTurn(); nextTurn(); // 잔여 2인 1바퀴 경과
            const rem2Fixed = (sbState.players[2].ball === p3BallBefore && sbState.players[3].ball === p4BallBefore && p3BallBefore !== p4BallBefore);

            addScore(1); addScore(1); // P3 -> 3등 확정, P4 자동 4등 & 종료
            const res4p = determineMatchResult(sbState, false, 0);
            const r34EndOk = (
                sbState.matchFinished === true &&
                sbState.players[2].rank === 3 &&
                sbState.players[3].rank === 4 &&
                res4p.participants.length === 4 &&
                res4p.participants[0].name === 'AI_4P_1' &&
                res4p.participants[3].name === 'AI_4P_4'
            );

            const ok = (initBallsOk && r1Ok && r2Ok && r2Undone && rem2Fixed && r34EndOk);
            addRes(
                '4인 개인전 1→2→3→4등 순차 확정 · 2등 Undo 원복 · 잔여 2인 공 고정',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '4인 초기 백/황 교차, 1·2등 순차 확정 및 2등 직후 Undo 원복, 잔여 2인 공 고정, 최종 1~4등 순위 집계 정상'
                    : `4인전 오류 (init=${initBallsOk}, r1=${r1Ok}, r2=${r2Ok}, undo=${r2Undone}, rem2=${rem2Fixed}, end=${r34EndOk})`
            );
        } catch (e) {
            addRes('4인 개인전 1→2→3→4등 순차 확정 · 2등 Undo 원복', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 7: 경기 시작 최초 노란공 선터치 차단(흰공 선공 강제) 및 3인전 턴 순서 오류 방어
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([
                _createTestPlayer(0, 'AI_백구', 100),
                _createTestPlayer(1, 'AI_황구', 100)
            ]);
            handleZoneClick(2, 1); // 최초 노란공 선터치 -> 차단되어야 함
            handlePlayerBoxClick(2); // 최초 노란공 턴 교대 터치 -> 차단되어야 함
            const yellowBlocked = (sbState.turn === 1 && sbState.players[0].score === 0 && sbState.players[1].score === 0);

            handleZoneClick(1, 1); // 흰공 선공 득점 -> 정상 반영
            const whiteScored = (sbState.players[0].score === 1 && sbState.turn === 1);

            // 3인전 진행 중 다다음 순번(3번) 오터치 차단 및 다음 순번(2번) 터치 턴 전환 검증
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_순서1', 100),
                    _createTestPlayer(1, 'AI_순서2', 100),
                    _createTestPlayer(2, 'AI_순서3', 100)
                ],
                { gameRule: '3p_4ball_1cushion', cushionConfig: { c3: 0, free: 0 } }
            );
            handleZoneClick(1, 1); // 1번 득점 (이제 opening unplayed 아님)
            handleZoneClick(3, 1); // 순서 아닌 3번 터치 -> 차단 유지
            const wrongOrderBlocked = (sbState.turn === 1 && sbState.players[2].score === 0);
            handleZoneClick(2, 1); // 다음 순번 2번 터치 -> 턴 교체 (득점 가산 없이 2번 차례)
            const nextOrderTurned = (sbState.turn === 2 && sbState.players[1].score === 0);

            const ok = (yellowBlocked && whiteScored && wrongOrderBlocked && nextOrderTurned);
            addRes(
                '최초 노란공 선터치 차단(흰공 선공 강제) 및 3인전 턴 순서 오류 방어',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '1이닝 최초 노란공 선터치 차단, 흰공 정상 개시, 3인전 비순서(3번) 오터치 방어 및 다음 순번 턴 전환 정상'
                    : `터치 순서 제어 오류 (yellowBlk=${yellowBlocked}, whiteOk=${whiteScored}, wrongBlk=${wrongOrderBlocked}, nextTurn=${nextOrderTurned})`
            );
        } catch (e) {
            addRes('최초 노란공 선터치 차단 및 3인전 턴 순서 오류 방어', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 8: 2:2 팀전 합산 점수·팀 마무리 쿠션 및 승자 판정 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'A1', 20), // 목표 2
                    _createTestPlayer(1, 'B1', 20), // 목표 2
                    _createTestPlayer(2, 'A2', 20), // 목표 2 (A팀 합계 4점)
                    _createTestPlayer(3, 'B2', 20)  // 목표 2 (B팀 합계 4점)
                ],
                { gameRule: 'team_2v2_special', cushionConfig: { c3: 1, free: 0 } }
            );
            addScore(1); addScore(1); // A1 2점
            nextTurn(); // B1
            nextTurn(); // A2
            addScore(1); addScore(1); // A2 2점 -> A팀 합산 4점 달성 & 팀 마무리 쿠션 진입
            const teamFinishing = (sbState.players[0].finishing === true && sbState.players[2].finishing === true);
            addScore(1); // 팀 마무리 1쿠션 성공 -> A팀 승리
            const resTeam = determineMatchResult(sbState, false, 1);
            const teamOk = (teamFinishing && sbState.matchFinished && resTeam.matchWinner.startsWith('A팀'));

            addRes(
                '2:2 팀전 합산 목표 달성 · 팀 마무리 쿠션 · 승자 판정',
                teamOk ? 'PASS' : 'FAIL',
                teamOk
                    ? `A팀 합산 4점 달성 후 팀 마무리 쿠션 완료 및 승자(${resTeam.matchWinner}) 정상 판정`
                    : `팀전 판정 오류 (finishing=${teamFinishing}, finished=${sbState.matchFinished}, winner=${resTeam.matchWinner})`
            );
        } catch (e) {
            addRes('2:2 팀전 합산·마무리 쿠션·승자 판정', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 9: 제한 이닝 백분율 판정 및 사용자정의 무제한 핸디캡 모드 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [_createTestPlayer(0, 'AI_저점', 100), _createTestPlayer(1, 'AI_고점', 200)], // 목표 10 vs 20
                { inningLimit: 2, cushionConfig: { c3: 1, free: 0 } }
            );
            addScore(1); addScore(1); addScore(1); // P1 3점 (달성률 30%)
            nextTurn();
            addScore(1); addScore(1); addScore(1); addScore(1); // P2 4점 (달성률 20%)
            nextTurn(); // 2이닝 P1
            nextTurn(); // 2이닝 P2
            nextTurn(); // 제한 2이닝 종료 도달
            const limitRes = determineMatchResult(sbState, true, 1);
            const limitOk = (sbState.limitReached === true && limitRes.matchWinner === 'AI_저점');

            _initTestSbState(
                [_createTestPlayer(0, 'AI_무제한1', 100, 999999), _createTestPlayer(1, 'AI_무제한2', 100, 999999)],
                {
                    gameRule: 'custom_test_unlim',
                    cushionConfig: { c3: 0, free: 0 },
                    customRuleConfig: { handicap_mode: 'unlimited', c3_count: 0, bank_count: 0 }
                }
            );
            for (let k = 0; k < 15; k++) addScore(1);
            const unlimOk = (!sbState.matchFinished && sbState.players[0].score === 15);

            addRes(
                '제한 이닝 백분율 승자 판정 및 사용자정의 무제한 핸디캡 모드',
                (limitOk && unlimOk) ? 'PASS' : 'FAIL',
                (limitOk && unlimOk)
                    ? '제한 2이닝 도달 시 달성률 우위(30% vs 20%) 판정 및 무제한 모드 15점 연속 누적 정상'
                    : `제한/무제한 모드 오류 (limitOk=${limitOk}, unlimOk=${unlimOk})`
            );
        } catch (e) {
            addRes('제한 이닝 백분율 판정 및 무제한 핸디캡 모드', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 10: 100알치기(2p_4ball_100) · N-알 제한시간 산출 및 시간 만료 자동 판정
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_100_A', 100, 100),
                    _createTestPlayer(1, 'AI_100_B', 200, 100)
                ],
                { gameRule: '2p_4ball_100', cushionConfig: { c3: 1, free: 0 } }
            );
            const limit100Sec = (typeof getActiveMatchTimeLimitSec === 'function') ? getActiveMatchTimeLimitSec() : 0;
            for (let k = 0; k < 4; k++) addScore(1); // A: 4점
            nextTurn();
            for (let k = 0; k < 6; k++) addScore(1); // B: 6점

            if (typeof handleMatchTimeLimitReached === 'function') {
                handleMatchTimeLimitReached();
                if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
            }
            const res100 = determineMatchResult(sbState, true, 1);
            const timeLimit100Ok = (
                limit100Sec === 2400 &&
                sbState.matchFinished === true &&
                sbState.limitReached === true &&
                res100.matchWinner === 'AI_100_B'
            );

            // 사용자 정의 N-알(30분) 제한시간 계산 검증
            _initTestSbState(
                [_createTestPlayer(0, 'AI_N_1', 100, 50), _createTestPlayer(1, 'AI_N_2', 150, 50)],
                {
                    gameRule: 'custom_test_nball_30m',
                    customRuleConfig: {
                        handicap_mode: 'n_ball',
                        n_ball_target: 50,
                        match_time_limit_enabled: true,
                        match_time_minutes: 30
                    }
                }
            );
            const customLimitSec = (typeof getActiveMatchTimeLimitSec === 'function') ? getActiveMatchTimeLimitSec() : 0;
            const customLimitOk = (customLimitSec === 1800);

            addRes(
                '100알치기(40분) · N-알 제한시간 산출 및 시간 만료 자동 판정',
                (timeLimit100Ok && customLimitOk) ? 'PASS' : 'FAIL',
                (timeLimit100Ok && customLimitOk)
                    ? '100알치기 40분(2400초) 만료 시 절대득점(6:4) 자동 판정 및 사용자정의 N-알 30분(1800초) 산출 정상'
                    : `100알/시간제한 오류 (100sec=${limit100Sec}, winner=${res100.matchWinner}, customSec=${customLimitSec})`
            );
        } catch (e) {
            if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
            addRes('100알치기 · N-알 제한시간 및 만료 판정', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 11: 대회 경기 자리·공 교대 후 대진표 원래 슬롯(bracketSlot) 점수 매핑 및 교체 잠금
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            if (typeof proMatchElapsedSeconds !== 'undefined') proMatchElapsedSeconds = 0;

            const pSlot0 = _createTestPlayer(0, 'AI_대회A', 100);
            pSlot0.bracketSlot = 0;
            const pSlot1 = _createTestPlayer(1, 'AI_대회B', 150);
            pSlot1.bracketSlot = 1;

            _initTestSbState([pSlot0, pSlot1], {
                gameRule: '2p_4ball_1cushion',
                cushionConfig: { c3: 1, free: 0 },
                isMatchStarted: false,
                bankingCompleted: false,
                matchType: 'tournament',
                isTournamentTableMatch: true,
                tournamentBracketP1: 'AI_대회A(100)',
                tournamentBracketP2: 'AI_대회B(150)'
            });

            // 대회전에서는 임의 선수 교체 차단 확인
            const nickBlocked = (typeof isSbNicknameSelectionAllowed === 'function') ? !isSbNicknameSelectionAllowed() : true;

            // 시작 전 좌·우 자리 교대 및 공 색상 교대
            if (typeof swapProPlayerSeats === 'function') swapProPlayerSeats();
            if (typeof swapProPlayerBalls === 'function') swapProPlayerBalls();
            const swappedSeatOk = (sbState.players[0].name === 'AI_대회B' && sbState.players[0].bracketSlot === 1 && sbState.players[0].ball === 'white' && sbState.turn === 1);

            // 경기 시작 후 자리 교대 잠금 확인
            sbState.isMatchStarted = true;
            sbState.bankingCompleted = true;
            if (typeof swapProPlayerSeats === 'function') swapProPlayerSeats();
            const lockedAfterStartOk = (sbState.players[0].name === 'AI_대회B');

            // 자리 바뀐 상태에서 득점 진행: AI_대회B(현재 좌석 0, 원래 대진 슬롯 1) = 7점 / AI_대회A(현재 좌석 1, 원래 대진 슬롯 0) = 4점
            for (let k = 0; k < 7; k++) addScore(1);
            nextTurn();
            for (let k = 0; k < 4; k++) addScore(1);

            const resTourney = determineMatchResult(sbState, false, 1);
            const aligned = (typeof resolveBracketAlignedScores === 'function')
                ? resolveBracketAlignedScores(sbState, resTourney)
                : { bracketScore1: resTourney.score1, bracketScore2: resTourney.score2 };

            const alignedOk = (aligned.bracketScore1 === 4 && aligned.bracketScore2 === 7);
            const ok = (nickBlocked && swappedSeatOk && lockedAfterStartOk && alignedOk);
            addRes(
                '대회 경기 자리·공 교대 후 원래 대진 슬롯(bracketSlot) 점수 매핑 및 교체 잠금',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '대회전 임의 선수교체 차단, 시작 전 자리·공 교대 및 시작 후 잠금, 원래 대진 슬롯 기준 점수(4:7) 매핑 정상'
                    : `대회 슬롯 매핑 오류 (nickBlk=${nickBlocked}, swap=${swappedSeatOk}, lock=${lockedAfterStartOk}, aligned=${aligned.bracketScore1}:${aligned.bracketScore2})`
            );
        } catch (e) {
            addRes('대회 경기 자리·공 교대 후 대진 슬롯 점수 매핑', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 12: AI 복합 실전·실수(득점+파울+Undo+턴취소) N경기 스트레스 검증
        // ---------------------------------------------------------------------
        try {
            const totalStress = Math.max(10, Math.min(200, parseInt(stressMatchCount, 10) || 30));
            let errorCases = [];
            let totalUndoActions = 0;
            let totalCancelTurnActions = 0;
            let totalFoulActions = 0;

            for (let mNo = 1; mNo <= totalStress; mNo++) {
                const floorOpt = (mNo % 2 === 0);
                currentFoulFloorZero = floorOpt;
                const hc1 = [80, 100, 120, 150, 200][mNo % 5];
                const hc2 = [100, 120, 150, 180, 250][(mNo + 2) % 5];
                const c3Req = (mNo % 3 === 0) ? 0 : 1;

                _initTestSbState(
                    [_createTestPlayer(0, `AI_A${mNo}`, hc1), _createTestPlayer(1, `AI_B${mNo}`, hc2)],
                    { cushionConfig: { c3: c3Req, free: 0 }, inningLimit: 25 }
                );

                let loops = 0;
                while (!sbState.matchFinished && sbState.inning <= 30 && loops < 1500) {
                    loops++;
                    const r = Math.random();
                    if (r < 0.42) {
                        addScore(1);
                    } else if (r < 0.50) {
                        addScore(-1);
                        totalFoulActions++;
                        if (!sbState.matchFinished) nextTurn();
                    } else if (r < 0.58) {
                        addScore(1);
                        if (!sbState.matchFinished) {
                            undoScore();
                            totalUndoActions++;
                        }
                    } else if (r < 0.64 && sbState.inningHistoryStack.length > 0) {
                        cancelInning();
                        totalCancelTurnActions++;
                    } else {
                        nextTurn();
                    }
                }

                const res = determineMatchResult(sbState, sbState.limitReached, c3Req);
                const sum1 = res.p1InningsArr.reduce((a, b) => a + b, 0);
                const sum2 = res.p2InningsArr.reduce((a, b) => a + b, 0);

                if (floorOpt && (res.score1 < 0 || res.score2 < 0)) {
                    errorCases.push(`#${mNo} 0점 하한선 위반(${res.score1}:${res.score2})`);
                }
                if (res.score1 > res.p1Target || res.score2 > res.p2Target) {
                    errorCases.push(`#${mNo} 목표점수 초과`);
                }
                if (sum1 !== res.score1 || sum2 !== res.score2) {
                    errorCases.push(`#${mNo} 이닝합(${sum1}/${sum2}) != 최종점수(${res.score1}/${res.score2})`);
                }
                if (res.p1InningsArr.length !== res.innings || res.p2InningsArr.length !== res.innings) {
                    errorCases.push(`#${mNo} 이닝배열 길이 불일치`);
                }
            }

            addRes(
                `AI 실전·실수 복합 스트레스 테스트 (${totalStress}경기)`,
                errorCases.length === 0 ? 'PASS' : 'FAIL',
                errorCases.length === 0
                    ? `${totalStress}경기 완료 (파울 ${totalFoulActions}회 · 점수취소 ${totalUndoActions}회 · 턴취소 ${totalCancelTurnActions}회 포함, 논리오류 0건)`
                    : `오류 ${errorCases.length}건 감지: ${errorCases.slice(0, 3).join(' / ')}`
            );
        } catch (e) {
            addRes('AI 실전·실수 복합 스트레스 테스트', 'FAIL', `예외 발생: ${e.message}`);
        }
    } finally {
        if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
        window.speak = prevSpeakFn;
        if (voiceChkEl && prevVoiceChecked !== null) voiceChkEl.checked = prevVoiceChecked;
        window.isSimulationMode = prevSimMode;
        currentFoulFloorZero = backupFoulFloor;
        if (typeof proMatchElapsedSeconds !== 'undefined') proMatchElapsedSeconds = backupElapsed;
        sbState = backupState;
    }

    return results;
}

// =========================================================================
// 2. 통합 AI · 시스템 전수 테스트 실행기 (프론트 AI 게임 + 백엔드 전체 영역 통합)
// =========================================================================

function getSelectedDiagnosticScopes() {
    const checkboxes = document.querySelectorAll('.unified-test-scope-chk');
    if (!checkboxes || checkboxes.length === 0) {
        return {
            runAiGame: true,
            backendScopes: ['all']
        };
    }

    let runAiGame = false;
    const backendScopes = [];
    checkboxes.forEach(chk => {
        if (!chk.checked) return;
        const val = chk.value;
        if (val === 'ai_game') runAiGame = true;
        else if (val) backendScopes.push(val);
    });

    return { runAiGame, backendScopes };
}

async function runSystemDiagnostics(customScopes = null) {
    if (typeof currentUserRole === 'undefined' || currentUserRole !== 'admin') return;

    const btn = document.getElementById('btnRunSystemDiagnostics');
    const origText = btn ? btn.innerText : '🤖 통합 AI · 시스템 전수 테스트 실행';
    const progressEl = document.getElementById('unifiedTestLiveStatus');

    const selected = customScopes
        ? { runAiGame: customScopes.includes('all') || customScopes.includes('ai_game'), backendScopes: customScopes.filter(s => s !== 'ai_game') }
        : getSelectedDiagnosticScopes();

    if (!selected.runAiGame && selected.backendScopes.length === 0) {
        return alert('실행할 테스트 영역을 최소 1개 이상 선택해주세요.');
    }

    const stressCountInput = document.getElementById('unifiedAiStressCount');
    const stressCount = stressCountInput ? (parseInt(stressCountInput.value, 10) || 30) : 30;

    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ AI 게임 · 시스템 전수 테스트 실행 중...';
        btn.style.opacity = '0.75';
    }
    if (progressEl) {
        progressEl.style.display = 'block';
        progressEl.innerText = '1단계: 프론트엔드 AI 실전·현장실수 게임 시나리오 검증 중...';
    }

    try {
        let aiGameResults = [];
        if (selected.runAiGame) {
            await new Promise(r => setTimeout(r, 30));
            aiGameResults = runAiGameScenarioSuite(stressCount);
        }

        if (progressEl) {
            progressEl.innerText = '2단계: 백엔드 DB·권한격리·관리자 CRUD·출석/회비·토너먼트·전체 소스코드 정적 스캔 중...';
        }

        const res = await fetch('/api/system/diagnostics', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                scopes: selected.backendScopes.length > 0 ? selected.backendScopes : ['db_security'],
                extra_results: aiGameResults,
                manual_checklist: getManualChecklistPayloadForReport(),
                save_report_file: true
            })
        });

        if (!res.ok) throw new Error(`점검 API 응답 오류 (HTTP ${res.status})`);

        const report = await res.json();
        lastSystemDiagnosticReport = report;

        try { localStorage.setItem('billiards_system_diagnostic_report', JSON.stringify(report)); } catch (e) {}

        if ((report.failed_checks || 0) > 0 || (report.warning_checks || 0) > 0) {
            downloadLastSystemDiagnosticReport(report);
        }

        showSystemDiagnosticModal(report);

        if (typeof loadClubsAndPlayers === 'function') loadClubsAndPlayers();
        if (typeof loadTableUsers === 'function') loadTableUsers();
        if (typeof loadSystemConfig === 'function') loadSystemConfig();
        if (typeof fetchData === 'function') fetchData(true);
    } catch (err) {
        alert(`🚨 통합 AI · 시스템 전수 테스트 실행 중 오류가 발생했습니다:\n${err.message}`);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerText = origText;
            btn.style.opacity = '1';
        }
        if (progressEl) {
            progressEl.style.display = 'none';
            progressEl.innerText = '';
        }
    }
}

function showSystemDiagnosticModal(report) {
    const existing = document.getElementById('sysDiagModalOverlay');
    if (existing) existing.remove();

    const failCnt = report.failed_checks || 0;
    const warnCnt = report.warning_checks || 0;
    const passCnt = report.passed_checks || 0;
    const skipCnt = report.skipped_checks || 0;
    const totalCnt = report.total_checks || 0;

    let borderColor = '#00e676';
    let titleText = `✅ 통합 AI · 시스템 전수 테스트 통과 (${passCnt}/${totalCnt} 정상${skipCnt > 0 ? `, ${skipCnt} 보류` : ''})`;
    if (failCnt > 0) {
        borderColor = '#ff5252';
        titleText = `🚨 통합 전수 테스트 완료 - 오류 ${failCnt}건, 경고 ${warnCnt}건 감지`;
    } else if (warnCnt > 0) {
        borderColor = '#ff9800';
        titleText = `⚠️ 통합 전수 테스트 완료 - 경고 ${warnCnt}건 감지 (오류 0건)`;
    }

    const itemsHtml = (report.results || []).map((r, idx) => {
        let badgeBg = 'rgba(0, 230, 118, 0.15)', badgeColor = '#00e676', icon = '✅', detailColor = '#bbb';
        if (r.status === 'FAIL') { badgeBg = 'rgba(255, 82, 82, 0.18)'; badgeColor = '#ff5252'; icon = '🚨'; detailColor = '#ff8a80'; }
        else if (r.status === 'WARN') { badgeBg = 'rgba(255, 152, 0, 0.18)'; badgeColor = '#ff9800'; icon = '⚠️'; detailColor = '#ffcc80'; }
        else if (r.status === 'SKIP') { badgeBg = 'rgba(148, 163, 184, 0.18)'; badgeColor = '#94a3b8'; icon = '⏭️'; detailColor = '#94a3b8'; }

        return `
            <div style="padding: 9px 10px; border-bottom: 1px solid #2a2e35; text-align: left; background: ${r.status === 'FAIL' ? 'rgba(255,82,82,0.08)' : 'transparent'};">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div><span style="color: #888; font-size: 0.8em; margin-right: 4px;">${String(idx + 1).padStart(2, '0')}. [${r.category}]</span><strong style="color: #fff; font-size: 0.92em;">${r.item}</strong></div>
                    <span style="background: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeColor}; font-size: 0.75em; font-weight: bold; padding: 2px 7px; border-radius: 4px;">${icon} ${r.status}</span>
                </div>
                <div style="color: ${detailColor}; font-size: 0.83em; margin-top: 4px; padding-left: 18px;">└ ${r.detail}</div>
            </div>`;
    }).join('');

    const manualTotal = MANUAL_DEVICE_CHECKLIST_ITEMS.length;
    const manualDone = MANUAL_DEVICE_CHECKLIST_ITEMS.filter(it => Boolean(manualChecklistStateMap[it.id])).length;
    const manualNote = `<div style="font-size: 0.8em; color: #fbbf24; margin-bottom: 6px;">📱 실기기 직접 점검 현황: <strong>${manualDone}/${manualTotal} 완료</strong> (통합 테스트 센터 하단 체크리스트에서 관리 · 보고서 .txt에 포함됨)</div>`;
    const serverFileNote = report.report_filename ? `<div style="font-size: 0.8em; color: #38bdf8; margin-bottom: 10px;">📁 서버 저장 보고서: <strong>${report.report_filename}</strong></div>` : '';

    const modalHtml = `
        <div id="sysDiagModalOverlay" class="overlay" style="display: flex; z-index: 3700; align-items: center; justify-content: center;">
            <div class="modal-container" style="max-width: 780px; width: 95%; background: #181c20; border: 2px solid ${borderColor}; color: #fff; border-radius: 12px; padding: 20px; text-align: center;">
                <div class="sb-header" style="justify-content: space-between; margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 8px;">
                    <h3 style="margin: 0; color: ${borderColor};">${titleText}</h3>
                    <button type="button" class="btn-danger" onclick="document.getElementById('sysDiagModalOverlay').remove()" style="padding: 4px 12px;">닫기</button>
                </div>
                <p style="color: #aaa; font-size: 0.85em; margin-bottom: 6px;">점검 시각: <strong>${report.executed_at}</strong> | 전체 <strong>${totalCnt}</strong>항목 (정상 <strong style="color:#00e676;">${passCnt}</strong> / 경고 <strong style="color:#ff9800;">${warnCnt}</strong> / 오류 <strong style="color:#ff5252;">${failCnt}</strong> / 보류 <strong style="color:#94a3b8;">${skipCnt}</strong>)</p>
                ${manualNote}
                ${serverFileNote}
                <div style="background: #121518; border: 1px solid #333; border-radius: 8px; max-height: 410px; overflow-y: auto; margin-bottom: 15px;">${itemsHtml}</div>
                <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                    <button type="button" onclick="downloadLastSystemDiagnosticReport()" style="background: #38bdf8; color: #000; font-weight: bold; padding: 9px 16px; border-radius: 6px; border: none; cursor: pointer;">💾 진단 보고서(.txt) 다운로드</button>
                    <button type="button" class="btn-danger" onclick="document.getElementById('sysDiagModalOverlay').remove()" style="padding: 9px 20px; border-radius: 6px; cursor: pointer;">확인</button>
                </div>
            </div>
        </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

function downloadLastSystemDiagnosticReport(reportObj) {
    let target = reportObj || lastSystemDiagnosticReport;
    if (!target) {
        try {
            const saved = localStorage.getItem('billiards_system_diagnostic_report');
            if (saved) { lastSystemDiagnosticReport = JSON.parse(saved); target = lastSystemDiagnosticReport; }
        } catch (e) {}
    }

    if (!target || !target.report_text) return alert('저장된 진단 보고서가 없습니다. 먼저 [통합 AI · 시스템 전수 테스트 실행]을 눌러주세요.');

    const blob = new Blob([target.report_text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nowStr = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    a.download = `통합_AI_시스템_전수테스트_보고서_${nowStr}.txt`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
}

// =========================================================================
// 3. 1,000건 대량 가상 대전 스트레스 시뮬레이션 (상세 보고서 모달 및 복구 완비)
// =========================================================================

const SIM_GUEST_CANDIDATES = [
    { name: '김손님(게스트)', handicap: 100, isGuest: true },
    { name: '이방문(게스트)', handicap: 150, isGuest: true },
    { name: '동네고수(게스트)', handicap: 250, isGuest: true },
    { name: '초보게스트(게스트)', handicap: 80, isGuest: true },
    { name: '박당구(게스트)', handicap: 120, isGuest: true },
    { name: '최강자(게스트)', handicap: 300, isGuest: true }
];

function buildSimulationReportText(report) {
    const floorText = report.foulFloorZero
        ? '0점 하한선 방어 (0점 아래로 내려가지 않음)'
        : '하한선 없음 (마이너스 점수 허용 - 기본)';

    const lines = [
        '========================================================================',
        `🎱 [${report.clubName}] 1,000건 가상 대전 시뮬레이션 검증 보고서`,
        '========================================================================',
        `• 실행 일시: ${report.executedAt}`,
        `• 검증 엔진: scoreboard_engine_core.js 헤드리스(Headless) 직접 구동`,
        `• 이닝 제한 기준: 하점자 수지 400점 이하 25이닝 / 500점 이상 20이닝 (도달 시 백분율 승자 판정)`,
        `• 파울 하한선 기준: ${floorText}`,
        `• 총 실행 경기수: ${report.totalExecuted} / ${report.targetCount} 경기`,
        `• 정상 완료 경기수: ${report.totalExecuted - report.errorCount} 경기`,
        `• 오류 감지 경기수: ${report.errorCount} 경기`,
        '------------------------------------------------------------------------'
    ];

    if (report.errorCount === 0) {
        lines.push('✅ 모든 경기에서 실제 점수판 엔진의 이닝 제한, 백분율 승자 판정, 마무리 쿠션 및 DB 저장이 오류 없이 완료되었습니다.');
    } else {
        lines.push('🚨 [유형별 오류 집계]');
        Object.entries(report.summaryByType).forEach(([errType, cnt]) => {
            lines.push(`  - ${errType}: ${cnt}건`);
        });
        lines.push('------------------------------------------------------------------------');
        lines.push('📋 [상세 오류 내역]');
        report.errors.forEach(err => {
            lines.push(`  #${err.matchNo} [${err.p1} vs ${err.p2}] (${err.score1}:${err.score2}, ${err.innings}이닝) -> ${err.reasons.join(' / ')}`);
        });
    }
    lines.push('========================================================================');
    return lines.join('\n');
}

function downloadSimulationErrorReport(reportObj) {
    const report = reportObj || lastSimulationReport;
    if (!report) {
        try {
            const saved = localStorage.getItem('billiards_sim_error_report');
            if (saved) lastSimulationReport = JSON.parse(saved);
        } catch (e) {}
    }
    const targetReport = reportObj || lastSimulationReport;
    if (!targetReport) return alert('저장된 시뮬레이션 보고서가 없습니다.');

    const textContent = buildSimulationReportText(targetReport);
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const nowStr = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    a.download = `시뮬레이션_검증보고서_${targetReport.clubName}_${nowStr}.txt`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
}

function showSimulationReportModal(report) {
    const existing = document.getElementById('simReportModalOverlay');
    if (existing) existing.remove();

    const hasErrors = report.errorCount > 0;
    const borderColor = hasErrors ? '#ff5252' : '#00e676';
    const titleText = hasErrors
        ? `🚨 시뮬레이션 완료 - 오류 ${report.errorCount}건 감지 및 저장됨`
        : `✅ 시뮬레이션 완료 - ${report.totalExecuted}건 전수 검증 통과 (오류 0건)`;
    const floorText = report.foulFloorZero
        ? '0점 하한선 방어'
        : '하한선 없음 (마이너스 허용 - 기본)';

    let summaryHtml = '';
    if (hasErrors) {
        const typeRows = Object.entries(report.summaryByType).map(([k, v]) => `
            <div style="display:flex; justify-content:space-between; padding:4px 8px; border-bottom:1px solid #333; font-size:0.88em;">
                <span style="color:#ffb74d;">• ${k}</span>
                <strong style="color:#ff5252;">${v}건</strong>
            </div>
        `).join('');

        const detailRows = report.errors.slice(0, 100).map(e => `
            <div style="padding:6px 8px; border-bottom:1px solid #2a2a2a; font-size:0.83em; text-align:left;">
                <div style="color:#38bdf8; font-weight:bold;">매치 #${e.matchNo}: ${e.p1} vs ${e.p2} (${e.score1}:${e.score2}, ${e.innings}이닝)</div>
                <div style="color:#ff8a80; margin-top:2px;">➔ ${e.reasons.join(' / ')}</div>
            </div>
        `).join('');

        summaryHtml = `
            <div style="background:#261a1a; border:1px solid #ff5252; border-radius:8px; padding:10px; margin-bottom:12px; text-align:left;">
                <strong style="color:#ff5252; font-size:0.92em; display:block; margin-bottom:6px;">📊 오류 유형별 요약 (총 ${report.errorCount}건)</strong>
                ${typeRows}
            </div>
            <div style="background:#14171a; border:1px solid #333; border-radius:8px; max-height:240px; overflow-y:auto; margin-bottom:15px;">
                ${detailRows}
                ${report.errors.length > 100 ? `<div style="padding:8px; color:#888; font-size:0.8em;">...외 ${report.errors.length - 100}건은 저장된 텍스트 보고서 파일에서 모두 확인할 수 있습니다.</div>` : ''}
            </div>
        `;
    } else {
        summaryHtml = `
            <div style="background:#16261c; border:1px solid #00e676; border-radius:8px; padding:16px; margin-bottom:15px; color:#c8e6c9; font-size:0.95em; line-height:1.5;">
                실제 점수판 엔진(<code>scoreboard_engine_core.js</code>)의 <strong>addScore / nextTurn / determineMatchResult</strong>를 직접 구동하여<br>
                <strong>${report.totalExecuted}경기</strong>(이닝 제한·백분율 승자 판정·마무리 쿠션·DB 저장)를 검증한 결과 오류가 0건입니다.
            </div>
        `;
    }

    const modalHtml = `
        <div id="simReportModalOverlay" class="overlay" style="display:flex; z-index:3600; align-items:center; justify-content:center;">
            <div class="modal-container" style="max-width:650px; width:95%; background:#181c20; border:2px solid ${borderColor}; color:#fff; border-radius:12px; padding:20px; text-align:center;">
                <div class="sb-header" style="justify-content:space-between; margin-bottom:12px; border-bottom:1px solid #333; padding-bottom:8px;">
                    <h3 style="margin:0; color:${borderColor};">${titleText}</h3>
                    <button type="button" class="btn-danger" onclick="document.getElementById('simReportModalOverlay').remove()" style="padding:4px 12px;">닫기</button>
                </div>
                <p style="color:#aaa; font-size:0.85em; margin-bottom:12px;">
                    동호회: <strong>${report.clubName}</strong> | 파울 옵션: <strong>${floorText}</strong> | 실행 시각: ${report.executedAt}
                </p>
                ${summaryHtml}
                <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
                    <button type="button" onclick="downloadSimulationErrorReport()" style="background:#38bdf8; color:#000; font-weight:bold; padding:9px 16px; border-radius:6px; border:none; cursor:pointer;">
                        💾 검증 보고서 파일(.txt) 다시 저장
                    </button>
                    <button type="button" class="btn-danger" onclick="document.getElementById('simReportModalOverlay').remove()" style="padding:9px 18px; border-radius:6px; cursor:pointer;">
                        확인
                    </button>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

async function startSimulation(clubName, tableNo) {
    if (typeof currentUserRole === 'undefined' || currentUserRole !== 'admin') return;
    if (simulationRunning) return alert('이미 시뮬레이션이 실행 중입니다.');
    if (typeof runHeadlessSimulation !== 'function') {
        return alert('점수판 엔진(scoreboard_engine_core.js)의 헤드리스 시뮬레이션 함수를 불러올 수 없습니다. 페이지를 새로고침(Ctrl+Shift+R) 해주세요.');
    }

    const players = cachedPlayers.filter(p => !p.club || p.club === clubName);
    if (players.length < 2) return alert('시뮬레이션을 진행할 동호회 선수가 최소 2명 이상 필요합니다.');

    const enforceFloorZero = (typeof currentFoulFloorZero !== 'undefined') ? !!currentFoulFloorZero : false;
    const floorLabel = enforceFloorZero
        ? '0점 하한선 방어 (0점 아래로 내려가지 않음)'
        : '하한선 없음 (마이너스 점수 허용 - 기본)';

    if (!confirm(`[${clubName}] 현재 실제 점수판 엔진(scoreboard_engine_core.js)을 직접 구동하여 1,000건 가상 대전 시뮬레이션을 시작하시겠습니까?\n\n• 이닝 제한: 하점자 400점 이하 25이닝 / 500점 이상 20이닝 (도달 시 백분율 승자 판정)\n• 파울 옵션: ${floorLabel}\n• 실행 중 발생하는 모든 논리/저장 오류는 자동 수집되어 보고서로 저장됩니다.`)) return;

    simulationRunning = true;
    simulationAbort = false;

    const modal = document.getElementById('simProgressModal');
    const curCountEl = document.getElementById('simCurrentCount');
    const totalCountEl = document.getElementById('simTotalCount');
    const infoEl = document.getElementById('simMatchInfo');
    const barEl = document.getElementById('simProgressBar');

    if (modal) modal.style.display = 'flex';
    if (totalCountEl) totalCountEl.innerText = '1000';

    const clubTableUser = (cachedTableUsers || []).find(u => u.club_name === clubName && u.table_no == tableNo)
        || (cachedTableUsers || []).find(u => u.club_name === clubName);
    const cushionCfg = clubTableUser
        ? { c3: clubTableUser.c3_count ?? 1, free: clubTableUser.free_count ?? 0 }
        : { c3: 1, free: 0 };

    const totalMatches = 1000;
    const batchSize = 20;
    const collectedErrors = [];
    const summaryByType = {};
    let executedCount = 0;

    // 1,000건 구동 중에도 음성 합성 폭주 방지
    const prevSpeakFn = window.speak;
    window.speak = function() {};

    try {
        for (let i = 1; i <= totalMatches; i++) {
            if (simulationAbort) break;
            executedCount = i;

            const isGuestMatch = (Math.random() < 0.25);
            const matchType = isGuestMatch ? 'friendly' : 'official';
            const idx1 = Math.floor(Math.random() * players.length);
            const p1 = players[idx1];
            let p2 = null;

            if (isGuestMatch) {
                p2 = SIM_GUEST_CANDIDATES[Math.floor(Math.random() * SIM_GUEST_CANDIDATES.length)];
            } else {
                let idx2 = Math.floor(Math.random() * players.length);
                while (idx2 === idx1) idx2 = Math.floor(Math.random() * players.length);
                p2 = players[idx2];
            }

            const simRes = runHeadlessSimulation(p1, p2, cushionCfg, matchType, enforceFloorZero);
            const payload = simRes.payload;
            payload.club_name = clubName;
            const matchErrors = [...simRes.errors];

            try {
                const res = await fetch('/api/clubs/match/save', {
                    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
                });
                if (!res.ok) matchErrors.push(`서버 저장 HTTP 오류 (${res.status})`);
                else {
                    const resJson = await res.json();
                    if (resJson.status !== 'ok') matchErrors.push(`서버 저장 응답 오류: ${resJson.message || 'unknown'}`);
                }
            } catch (e) { matchErrors.push(`네트워크 전송 예외: ${e.message}`); }

            if (matchErrors.length > 0) {
                matchErrors.forEach(reason => {
                    const key = reason.split('(')[0].trim();
                    summaryByType[key] = (summaryByType[key] || 0) + 1;
                });
                collectedErrors.push({
                    matchNo: i, p1: payload.p1_name, p2: payload.p2_name, score1: payload.score1, score2: payload.score2,
                    innings: payload.innings, reasons: matchErrors
                });
            }

            if (i % batchSize === 0 || i === totalMatches) {
                if (curCountEl) curCountEl.innerText = i;
                if (infoEl) {
                    const errTag = collectedErrors.length > 0 ? ` | 🚨 오류 ${collectedErrors.length}건` : ' | ✅ 정상';
                    infoEl.innerText = `${payload.p1_name} vs ${payload.p2_name} (${payload.innings}이닝, ${payload.winner} 승)${errTag}`;
                }
                const pct = Math.floor((i / totalMatches) * 100);
                if (barEl) { barEl.style.width = `${pct}%`; barEl.innerText = `${pct}%`; }
                await new Promise(r => setTimeout(r, 5));
            }
        }
    } finally {
        window.speak = prevSpeakFn;
        simulationRunning = false;
        if (modal) modal.style.display = 'none';
    }

    const reportObj = {
        clubName: clubName, foulFloorZero: enforceFloorZero, executedAt: new Date().toLocaleString('ko-KR'),
        targetCount: totalMatches, totalExecuted: executedCount, errorCount: collectedErrors.length,
        summaryByType: summaryByType, errors: collectedErrors
    };

    lastSimulationReport = reportObj;
    try { localStorage.setItem('billiards_sim_error_report', JSON.stringify(reportObj)); } catch (e) {}

    if (collectedErrors.length > 0) downloadSimulationErrorReport(reportObj);
    showSimulationReportModal(reportObj);
    if (typeof loadClubHistory === 'function') loadClubHistory(clubName);
}

function stopSimulation() {
    simulationAbort = true;
}

// 전역 바인딩
window.syncManualDeviceChecklistFromServer = syncManualDeviceChecklistFromServer;
window.renderManualDeviceChecklist = renderManualDeviceChecklist;
window.toggleManualChecklistItem = toggleManualChecklistItem;
window.setAllManualChecklistItems = setAllManualChecklistItems;
window.toggleManualChecklistVisibility = toggleManualChecklistVisibility;
window.copyManualChecklistText = copyManualChecklistText;
window.runAiGameScenarioSuite = runAiGameScenarioSuite;
window.runSystemDiagnostics = runSystemDiagnostics;
window.downloadLastSystemDiagnosticReport = downloadLastSystemDiagnosticReport;
window.startSimulation = startSimulation;
window.stopSimulation = stopSimulation;
window.downloadSimulationErrorReport = downloadSimulationErrorReport;
window.showSimulationReportModal = showSimulationReportModal;