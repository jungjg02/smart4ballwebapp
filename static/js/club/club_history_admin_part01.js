// static/js/club/club_history_admin_part01.js — club_history_admin.js 분할본 (1/4, 원본 L12-L360)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - const MANUAL_CHECKLIST_STORAGE_KEY (원본 L12-L12)
//   - const MANUAL_DEVICE_CHECKLIST_ITEMS (원본 L14-L87)
//   - let manualChecklistStateMap (원본 L89-L100)
//   - let manualChecklistCollapsed (원본 L102-L102)
//   - function _escapeManualHtml (원본 L104-L110)
//   - function saveManualChecklistStateToStorageAndServer (원본 L112-L126)
//   - function syncManualDeviceChecklistFromServer (원본 L128-L146)
//   - function getManualChecklistPayloadForReport (원본 L148-L156)
//   - function renderManualDeviceChecklist (원본 L158-L233)
//   - function toggleManualChecklistItem (원본 L235-L240)
//   - function setAllManualChecklistItems (원본 L242-L248)
//   - function toggleManualChecklistVisibility (원본 L250-L253)
//   - function copyManualChecklistText (원본 L255-L285)
//   - call document.addEventListener (원본 L287-L290)
//   - function _createTestPlayer (원본 L296-L319)
//   - function _initTestSbState (원본 L321-L360)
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