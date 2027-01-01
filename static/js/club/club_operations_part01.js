// static/js/club/club_operations_part01.js — club_operations.js 분할본 (1/4, 원본 L4-L356)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - const GAME_RULE_LABELS (원본 L4-L10)
//   - const GUEST_HANDICAP_PRESETS (원본 L12-L14)
//   - const tableSetupContextMap (원본 L16-L16)
//   - const clubRankingStateMap (원본 L17-L17)
//   - let userAssignedMatchPollInterval (원본 L18-L18)
//   - let cachedAssignedTournamentMatch (원본 L19-L19)
//   - let assignedTournamentPollClub (원본 L20-L20)
//   - let assignedTournamentPollTableNo (원본 L21-L21)
//   - function _hasClubOperatorRole (원본 L23-L25)
//   - function _isClubScopedOperator (원본 L27-L34)
//   - function normalizeClubKey (원본 L36-L39)
//   - function isKnownGameRule (원본 L41-L46)
//   - function resolveGameRuleDisplayLabel (원본 L48-L60)
//   - function buildGameRuleSelectOptionsHtml (원본 L62-L74)
//   - function buildCustomRuleSummaryBannerHtml (원본 L76-L117)
//   - function scrollToClubSection (원본 L123-L129)
//   - function startAdminLivePolling (원본 L131-L149)
//   - function renderClubTabs (원본 L151-L179)
//   - function renderAdminClubContent (원본 L181-L242)
//   - const RANKING_SCOPE_LABELS (원본 L248-L253)
//   - function getClubRankingState (원본 L255-L270)
//   - function loadClubRankings (원본 L272-L294)
//   - function setClubRankingPeriod (원본 L296-L300)
//   - function changeClubRankingTarget (원본 L302-L313)
//   - function toggleClubRankingScope (원본 L315-L320)
//   - function toggleClubRankingFullTable (원본 L322-L326)
//   - function copyClubRankingReport (원본 L328-L356)
// static/js/club_operations.js
// 동호회 탭 렌더링, 관제 센터(시스템 관리자 및 동호회 전용 운영자 4초 실시간 자동 갱신·원격 점수/이닝 보정·상단 회비장부/영수증등록/출석부 즉시 바로가기), 명예의 전당(월간/연간/전체 랭킹 보드 · 일반 공식전/대진표 대회전/공식+대회 통합/전체 4단계 필터 및 대회 우승 집계), 당구대 대기·진행 UI 및 사용자 정의 경기방식 연동·설정 요약 표시(마지막화면 자동 캡쳐 포함) 전담 모듈

const GAME_RULE_LABELS = {
    '2p_4ball_1cushion': '개인전 2인 4구',
    '2p_4ball_100': '개인전 2인 4구 100알치기',
    '3p_4ball_1cushion': '개인전 3인 4구',
    '4p_3ball_1cushion': '개인전 4인 4구',
    '5p_4ball_1cushion': '개인전 5인 4구',
    '6p_4ball_1cushion': '개인전 6인 4구',
    'team_2v2_special': '팀전 4구 (2:2)'
};

const GUEST_HANDICAP_PRESETS = [
    30, 50, 80, 100, 120, 150, 180, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1500, 2000
];

const tableSetupContextMap = {};
const clubRankingStateMap = {};
let userAssignedMatchPollInterval = null;
let cachedAssignedTournamentMatch = null;
let assignedTournamentPollClub = '';
let assignedTournamentPollTableNo = 0;

function _hasClubOperatorRole() {
    return typeof currentUserRole !== 'undefined' && (currentUserRole === 'admin' || currentUserRole === 'club_admin');
}

function _isClubScopedOperator(clubName) {
    if (typeof currentUserRole === 'undefined') return false;
    if (currentUserRole === 'admin') return true;
    if (currentUserRole === 'club_admin') {
        return Boolean(assignedClubName && (!clubName || String(clubName).trim() === String(assignedClubName).trim()));
    }
    return false;
}

function normalizeClubKey(val) {
    if (val === null || val === undefined) return '';
    return String(val).normalize('NFC').trim();
}

function isKnownGameRule(ruleId) {
    if (!ruleId) return false;
    if (GAME_RULE_LABELS[ruleId]) return true;
    if (typeof getCustomGameRuleById === 'function' && getCustomGameRuleById(ruleId)) return true;
    return false;
}

function resolveGameRuleDisplayLabel(ruleId) {
    if (!ruleId) return '개인전 2인 4구';
    if (GAME_RULE_LABELS[ruleId]) return GAME_RULE_LABELS[ruleId];
    if (typeof getCustomGameRuleById === 'function') {
        const custom = getCustomGameRuleById(ruleId);
        if (custom) {
            const pCnt = parseInt(custom.player_count, 10) || 2;
            const gType = custom.game_type === '3ball' ? '3구' : '4구';
            return `★ ${custom.name} (${pCnt}인 ${gType})`;
        }
    }
    return ruleId;
}

function buildGameRuleSelectOptionsHtml(selectedRule) {
    if (typeof getAllGameRuleOptions === 'function') {
        const allOpts = getAllGameRuleOptions();
        if (allOpts && allOpts.length > 0) {
            return allOpts.map(opt =>
                `<option value="${opt.value}" ${opt.value === selectedRule ? 'selected' : ''}>${opt.label}</option>`
            ).join('');
        }
    }
    return Object.entries(GAME_RULE_LABELS).map(([val, lbl]) =>
        `<option value="${val}" ${val === selectedRule ? 'selected' : ''}>${lbl}</option>`
    ).join('');
}

function buildCustomRuleSummaryBannerHtml(ruleId) {
    const customRule = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(ruleId) : null;
    if (!customRule) return '';

    const hcMap = {
        player: '선수핸디',
        n_ball: `${parseInt(customRule.n_ball_target, 10) || 100}알 목표`,
        unlimited: '무제한'
    };
    const posMap = {
        left: '왼쪽',
        center: '가운데',
        right: '오른쪽'
    };

    const gTypeStr = customRule.game_type === '3ball' ? '3구' : '4구';
    const hcStr = hcMap[customRule.handicap_mode] || '선수핸디';
    const posStr = posMap[customRule.control_panel_pos] || '가운데';
    const c3Val = parseInt(customRule.c3_count, 10) || 0;
    const bankVal = parseInt(customRule.bank_count, 10) || 0;
    const shotStr = customRule.shot_clock_enabled
        ? `${parseInt(customRule.shot_clock_sec, 10) || 40}초`
        : '미사용';
    const matchTimeStr = customRule.match_time_limit_enabled
        ? ` · 경기시간 ${parseInt(customRule.match_time_minutes, 10) || 40}분`
        : '';
    const captureStr = customRule.auto_capture_final_screen
        ? ' · 📸마지막화면캡쳐'
        : '';
    const descLine = customRule.description
        ? `<div style="color:#94a3b8; font-size:0.86em; margin-top:2px;">${String(customRule.description).replace(/</g, '&lt;')}</div>`
        : '';

    return `
        <div style="background:rgba(0,230,118,0.09); border:1px solid rgba(0,230,118,0.4); border-radius:6px; padding:7px 10px; font-size:0.82em; line-height:1.45;">
            <div style="color:#00e676; font-weight:bold;">
                ★ 사용자 정의: ${customRule.player_count || 2}인 · ${gTypeStr} · ${hcStr} · 3C:${c3Val}/BS:${bankVal} · 제어판:${posStr} · 샷클락:${shotStr}${matchTimeStr}${captureStr}
            </div>
            ${descLine}
        </div>
    `;
}

// =========================================================================
// 1. 동호회 탭 및 관제 센터 레이아웃 렌더링 (상단 회비장부·출석부 바로가기 포함)
// =========================================================================

function scrollToClubSection(clubName, sectionPrefix) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const targetEl = document.getElementById(`${sectionPrefix}_${clubId}`);
    if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function startAdminLivePolling(clubName) {
    currentPolledClubName = clubName;
    if (adminLivePollInterval) {
        clearInterval(adminLivePollInterval);
        adminLivePollInterval = null;
    }
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName) || !clubName) return;

    adminLivePollInterval = setInterval(() => {
        if (!_hasClubOperatorRole() || !currentPolledClubName || !_isClubScopedOperator(currentPolledClubName)) {
            clearInterval(adminLivePollInterval);
            adminLivePollInterval = null;
            return;
        }
        const tabEl = document.getElementById(`tab-club-${currentPolledClubName.replace(/\s/g, '')}`);
        if (!tabEl || !tabEl.classList.contains('active')) return;
        loadAdminLiveTables(currentPolledClubName, true);
    }, 4000);
}

function renderClubTabs(clubs) {
    if (!_hasClubOperatorRole()) return;
    const tabButtons = document.getElementById('tabButtons');
    const clubTabsContainer = document.getElementById('clubTabsContainer');
    if (!tabButtons || !clubTabsContainer) return;

    const targetClubs = (currentUserRole === 'club_admin' && assignedClubName)
        ? (clubs || []).filter(c => c && c.name === assignedClubName)
        : (clubs || []);

    // 재렌더 전 활성 탭을 기억한다. 점수판 종료 후 비동기 조회가
    // 뒤늦게 도착하면 여기서 활성 동호회 탭이 지워져 버튼만 남고
    // 아래가 검게 보이는 문제가 생겼다 (2027-01-02).
    const prevActiveContent = document.querySelector('.tab-content.active');
    const prevActiveTabId = (prevActiveContent && prevActiveContent.id
        && prevActiveContent.id.startsWith('tab-'))
        ? prevActiveContent.id.slice(4) : null;

    document.querySelectorAll('.club-tab-btn').forEach(btn => btn.remove());
    clubTabsContainer.innerHTML = '';

    targetClubs.forEach(c => {
        const clubId = 'club-' + c.name.replace(/\s/g, '');
        const btn = document.createElement('button');
        btn.className = 'tab-btn club-tab-btn';
        btn.setAttribute('data-tab-id', clubId);
        btn.innerText = `🏢 ${c.name}`;
        btn.onclick = () => accessClubTab(c.name);
        tabButtons.appendChild(btn);

        const tabContent = document.createElement('div');
        tabContent.id = `tab-${clubId}`;
        tabContent.className = 'tab-content';
        tabContent.innerHTML = renderAdminClubContent(c.name);
        clubTabsContainer.appendChild(tabContent);
    });

    // 보던 동호회 탭이면 재생성된 탭·버튼에 활성 표시를 되돌린다.
    // 설정·대진표 탭을 보는 중이면 그 화면을 그대로 둔다.
    if (prevActiveTabId && prevActiveTabId.startsWith('club-')) {
        const restoredContent = document.getElementById(`tab-${prevActiveTabId}`);
        if (restoredContent) {
            restoredContent.classList.add('active');
            document.querySelectorAll('.club-tab-btn').forEach(btn => {
                if (btn.getAttribute('data-tab-id') === prevActiveTabId) {
                    btn.classList.add('active');
                }
            });
        }
    }
    // 활성 탭이 하나도 없으면(보던 동호회 삭제 등) 검은 화면 대신
    // 설정 탭, 없으면 첫 동호회 탭을 활성화한다.
    if (!document.querySelector('.tab-content.active')) {
        const fallbackContent = document.getElementById('tab-settings')
            || clubTabsContainer.querySelector('.tab-content');
        if (fallbackContent) {
            fallbackContent.classList.add('active');
            const fallbackTabId = fallbackContent.id.startsWith('tab-')
                ? fallbackContent.id.slice(4) : null;
            document.querySelectorAll('.tab-btn').forEach(btn => {
                btn.classList.toggle('active',
                    btn.getAttribute('data-tab-id') === fallbackTabId);
            });
        }
    }
}

function renderAdminClubContent(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const safeClubJs = escapeJsStr(clubName);
    const clubObj = (cachedClubs || []).find(c => c.name === clubName);
    const attOn = clubObj?.attendance_enabled !== undefined ? Boolean(clubObj.attendance_enabled) : true;
    const feeOn = clubObj?.fee_enabled !== undefined ? Boolean(clubObj.fee_enabled) : true;

    const feeQuickBtnsHtml = feeOn ? `
        <button type="button" onclick="openFeeSettlementModal('${safeClubJs}')" style="background:#00e676; color:#000; font-weight:bold; padding:6px 12px; font-size:0.85em; border-radius:6px; box-shadow:0 2px 8px rgba(0,230,118,0.28);">
            💰 회비장부 바로열기
        </button>
        <button type="button" onclick="openFeeSettlementModal('${safeClubJs}', null, true)" style="background:#f59e0b; color:#000; font-weight:bold; padding:6px 12px; font-size:0.85em; border-radius:6px;">
            🧾 영수증·지출 등록
        </button>
    ` : '';

    const attQuickBtnHtml = (attOn || feeOn) ? `
        <button type="button" onclick="scrollToClubSection('${safeClubJs}', 'attendanceSection')" style="background:#1e293b; color:#7dd3fc; border:1px solid #38bdf8; font-weight:bold; padding:6px 11px; font-size:0.85em; border-radius:6px;">
            📋 출석·회비 이동
        </button>
    ` : '';

    const simBtnHtml = (currentUserRole === 'admin')
        ? `<button class="btn-sim-test" onclick="startSimulation('${safeClubJs}', 1)" style="display:${currentSimTestVisible ? 'inline-block' : 'none'}; background:#9c27b0; color:#fff; font-weight:bold; padding:6px 12px; font-size:0.85em; border-radius:6px;">🤖 1,000건 가상 대전 테스트</button>`
        : '';

    const roleHeadingPrefix = (currentUserRole === 'club_admin')
        ? '🏢 동호회 전용 관제 센터'
        : '👑 관리자 관제 센터';

    return `
        <div class="card" style="border: 2px solid var(--accent); background: #161a1e;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <h2 style="margin:0; color:var(--accent);">${roleHeadingPrefix} [${clubName}]</h2>
                    <span style="background:rgba(0,230,118,0.15); color:#00e676; border:1px solid #00e676; font-size:0.78em; font-weight:bold; padding:2px 8px; border-radius:12px;">● LIVE 4초 자동갱신</span>
                    <span id="adminLiveSummaryBadge_${clubId}" style="background:#21262d; color:#38bdf8; border:1px solid #30363d; font-size:0.82em; font-weight:bold; padding:2px 9px; border-radius:12px;">진행 중: 0대 / 대기: 0대</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    ${feeQuickBtnsHtml}
                    ${attQuickBtnHtml}
                    <a href="/tv_monitor/${encodeURIComponent(clubName)}" target="_blank" style="background:#ff9800; color:#000; font-weight:bold; padding:6px 12px; border-radius:6px; text-decoration:none; font-size:0.85em;">📺 대형 TV 모니터링 열기</a>
                    ${simBtnHtml}
                    <button onclick="loadAdminLiveTables('${safeClubJs}', false)" style="background:#2196F3; color:#fff; padding:6px 12px; font-size:0.85em; border-radius:6px;">🔄 즉시 갱신</button>
                </div>
            </div>
            <p style="color:#aaa; font-size:0.86em; margin:6px 0 12px 0;">현재 동호회에 등록된 당구대의 실시간 게임 상황을 4초 주기로 자동 감시하며 점수판 개설, 원격 보정 및 출석·회비 관리를 수행합니다.</p>
            <div style="border-top:1px solid #2d333b; padding-top:14px;">
                <div id="adminTableCards_${clubId}" style="display:grid; grid-template-columns: repeat(auto-fill, minmax(350px, 1fr)); gap: 16px; margin-bottom: 0;"></div>
            </div>
        </div>
        <div class="card" style="margin-top:15px;">
            <h2 style="margin:0 0 10px 0;">👤 회원 추가 [${clubName}]</h2>
            <div class="form-group" style="flex-wrap: wrap; gap: 8px;">
                <select id="clubAddClub_${clubId}" style="width: 190px;">
                    <option value="${clubName}" selected>${clubName} 정회원</option>
                    <option value="소속없음">게스트 (소속없음)</option>
                </select>
                <input type="text" id="clubAddName_${clubId}" placeholder="선수 이름" style="width: 140px;" onkeydown="if(event.key==='Enter') addClubMemberFromTab('${safeClubJs}')">
                <div style="display: flex; align-items: center; gap: 5px;">
                    <input type="number" id="clubAddHandicapInput_${clubId}" value="100" min="1" max="10000" style="width: 85px; text-align: center; font-weight: bold; color: var(--accent);" placeholder="수지 직접입력" oninput="document.getElementById('clubAddHandicapSelect_${clubId}').value = this.value;">
                    <select id="clubAddHandicapSelect_${clubId}" style="font-weight: bold; color: var(--accent);" onchange="document.getElementById('clubAddHandicapInput_${clubId}').value = this.value;">
                        <option value="30">30</option><option value="50">50</option><option value="80">80</option>
                        <option value="100" selected>100</option><option value="120">120</option><option value="150">150</option>
                        <option value="180">180</option><option value="200">200</option><option value="250">250</option>
                        <option value="300">300</option><option value="400">400</option><option value="500">500</option>
                        <option value="600">600</option><option value="700">700</option><option value="800">800</option>
                        <option value="1000">1000</option><option value="1500">1500</option><option value="2000">2000</option>
                    </select>
                </div>
                <div style="display: flex; align-items: center; gap: 4px; background: #222; padding: 4px 8px; border-radius: 6px; border: 1px solid #444;">
                    <span style="font-size: 0.85em; color: #ffeb3b;">개인회비:</span>
                    <input type="number" id="clubAddFee_${clubId}" min="0" step="1000" style="width: 95px; text-align: right; font-weight: bold; color: #ffeb3b;" placeholder="동호회 기본">
                    <span style="font-size: 0.82em; color: #aaa;">원</span>
                </div>
                <button onclick="addClubMemberFromTab('${safeClubJs}')">회원 추가</button>
            </div>
            <p style="color:#aaa; font-size:0.84em; margin:8px 0 0 0;">정회원은 이 동호회 소속으로, 게스트는 소속없음으로 등록됩니다. 개인회비를 비워 두면 동호회 기본 회비가 적용됩니다.</p>
        </div>
        <div class="card" style="margin-top:15px; border:1.5px solid #f59e0b; background:#15181e;">
            <div id="rankingSection_${clubId}"></div>
        </div>
        <div class="card" style="margin-top:15px; border:1px solid #334155; ${(!attOn && !feeOn) ? 'display:none;' : ''}">
            <div id="attendanceSection_${clubId}"></div>
        </div>
        <div class="card" style="margin-top:15px;">
            <div id="historyContainer_${clubId}"></div>
        </div>
    `;
}

// 동호회 탭 회원 추가 (2026-12-21): 설정 탭 선수 등록과 같은 API 재사용.
// 동호회 탭 자체가 관리자·동호회 운영자만 렌더링되고, 운영자는 서버가 자기 동호회만 허용한다.
function addClubMemberFromTab(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const clubSelEl = document.getElementById(`clubAddClub_${clubId}`);
    const targetClub = clubSelEl ? clubSelEl.value : clubName;
    const nameEl = document.getElementById(`clubAddName_${clubId}`);
    const handicapEl = document.getElementById(`clubAddHandicapInput_${clubId}`);
    const feeEl = document.getElementById(`clubAddFee_${clubId}`);
    const name = nameEl ? nameEl.value.trim() : '';
    const handicap = handicapEl ? parseInt(handicapEl.value, 10) : NaN;
    const rawFee = feeEl ? feeEl.value.trim() : '';
    const defaultFee = rawFee === '' ? null : Math.max(0, parseInt(rawFee, 10) || 0);

    if (!name || isNaN(handicap) || handicap <= 0) return alert('선수 이름과 점수를 올바르게 입력하세요.');

    fetch('/api/players', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ name, handicap, club: targetClub, default_fee: defaultFee })
    }).then(res => res.json()).then(async data => {
        if (data.status === 'ok') {
            if (targetClub !== '소속없음' && defaultFee !== null) {
                try {
                    await fetch('/api/clubs/member_fees', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({
                            club_name: clubName,
                            player_name: name,
                            default_fee: defaultFee
                        })
                    });
                } catch (e) {}
            }
            alert(targetClub === '소속없음'
                ? `✅ ${name} 선수가 게스트(소속없음)로 등록되었습니다.`
                : `✅ ${name} 선수가 ${clubName} 회원으로 등록되었습니다.`);
            await loadClubsAndPlayers();
            accessClubTab(clubName);
            if (typeof loadClubRankings === 'function') loadClubRankings(clubName);
        } else {
            alert(data.message || '등록 실패');
        }
    }).catch(() => alert('등록 실패: 서버 응답을 확인하세요.'));
}

// =========================================================================
// 2. 동호회 월간/연간 랭킹 보드 (명예의 전당 · 4단계 경기 구분 필터)
// =========================================================================

const RANKING_SCOPE_LABELS = {
    official: '일반 공식전만',
    tournament: '🥇 대진표 대회전만',
    combined: '📊 공식+대회 통합',
    all: '🤝 전체(친선포함)'
};

function getClubRankingState(clubName) {
    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const curYear = String(now.getFullYear());
    if (!clubRankingStateMap[clubName]) {
        clubRankingStateMap[clubName] = {
            period: 'month', // 'month' | 'year' | 'all'
            monthTarget: curMonth,
            yearTarget: curYear,
            matchScope: 'official', // 'official' | 'tournament' | 'combined' | 'all'
            showFullTable: false,
            data: null
        };
    }
    return clubRankingStateMap[clubName];
}

function loadClubRankings(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`rankingSection_${clubId}`);
    if (!container) return;

    const st = getClubRankingState(clubName);
    const targetVal = st.period === 'month' ? st.monthTarget : (st.period === 'year' ? st.yearTarget : '');
    const qs = new URLSearchParams({
        period: st.period,
        target: targetVal,
        match_scope: st.matchScope,
        t: String(Date.now())
    });

    fetch(`/api/clubs/rankings/${encodeURIComponent(clubName)}?${qs.toString()}`, { cache: 'no-store' })
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'ok') return;
            st.data = data;
            renderClubRankingSection(clubName);
        })
        .catch(err => console.warn('명예의 전당 랭킹 로드 실패:', err));
}

function setClubRankingPeriod(clubName, newPeriod) {
    const st = getClubRankingState(clubName);
    st.period = ['month', 'year', 'all'].includes(newPeriod) ? newPeriod : 'month';
    loadClubRankings(clubName);
}

function changeClubRankingTarget(clubName, delta) {
    const st = getClubRankingState(clubName);
    if (st.period === 'month') {
        const [y, m] = (st.monthTarget || new Date().toISOString().slice(0, 7)).split('-').map(Number);
        const d = new Date(y, m - 1 + delta, 1);
        st.monthTarget = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    } else if (st.period === 'year') {
        const y = parseInt(st.yearTarget, 10) || new Date().getFullYear();
        st.yearTarget = String(y + delta);
    }
    loadClubRankings(clubName);
}

function toggleClubRankingScope(clubName, scopeVal) {
    const st = getClubRankingState(clubName);
    const allowed = ['official', 'tournament', 'combined', 'all'];
    st.matchScope = allowed.includes(scopeVal) ? scopeVal : 'official';
    loadClubRankings(clubName);
}

function toggleClubRankingFullTable(clubName) {
    const st = getClubRankingState(clubName);
    st.showFullTable = !st.showFullTable;
    renderClubRankingSection(clubName);
}

function copyClubRankingReport(clubName) {
    const st = getClubRankingState(clubName);
    const d = st.data;
    if (!d) return;

    const periodTitle = st.period === 'month' ? `${d.target} 월간` : (st.period === 'year' ? `${d.target}년 연간` : '통산 전체');
    const scopeTitle = RANKING_SCOPE_LABELS[st.matchScope] || '일반 공식전만';
    const isTourneyScope = (st.matchScope === 'tournament');
    const t = d.titles || {};
    const fmtTop = (arr, valFn) => {
        if (!arr || !arr.length) return '기록 없음';
        return arr.map((x, i) => `${i === 0 ? '🥇' : (i === 1 ? '🥈' : '🥉')}${x.name}(${valFn(x)})`).join(' / ');
    };

    const text = [
        `🏆 [${clubName}] ${periodTitle} 명예의 전당 랭킹 (${scopeTitle})`,
        `==============================`,
        `🔥 승률왕: ${fmtTop(t.win_rate, x => `${x.win_rate}% · ${x.wins}승/${x.matches}전`)}`,
        `👑 ${isTourneyScope ? '대회 다승·우승왕' : '다승왕'}: ${fmtTop(t.most_wins, x => isTourneyScope ? `${x.wins}승${x.championships > 0 ? ` · 우승 ${x.championships}회` : ''} · ${x.win_rate}%` : `${x.wins}승 · ${x.win_rate}%`)}`,
        `🎯 최고 에버: ${fmtTop(t.best_average, x => `${x.average_str}`)}`,
        `💥 하이런왕: ${fmtTop(t.best_highrun, x => `${x.max_highrun}점`)}`,
        `📅 출석왕: ${fmtTop(t.most_attendance, x => `${x.attendance_days}회`)}`,
        `==============================`
    ].join('\n');

    if (typeof copyTextToClipboardWithAlert === 'function') {
        copyTextToClipboardWithAlert(text, `✅ [${clubName}] ${periodTitle} 랭킹 요약이 클립보드에 복사되었습니다.`);
    }
}