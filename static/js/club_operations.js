// static/js/club_operations.js
// 동호회 탭 렌더링, 관제 센터(시스템 관리자 및 동호회 전용 운영자 4초 실시간 자동 갱신·원격 점수/이닝 보정·상단 회비장부/영수증등록/출석부 즉시 바로가기), 명예의 전당(월간/연간/전체 랭킹 보드 · 일반 공식전/대진표 대회전/공식+대회 통합/전체 4단계 필터 및 대회 우승 집계), 당구대 대기·진행 UI 및 사용자 정의 경기방식 연동·설정 요약 표시(마지막화면 자동 캡쳐 포함) 전담 모듈

const GAME_RULE_LABELS = {
    '2p_4ball_1cushion': '개인전 2인 4구',
    '2p_4ball_100': '개인전 2인 4구 100알치기',
    '3p_4ball_1cushion': '개인전 3인 4구',
    '4p_3ball_1cushion': '개인전 4인 4구',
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

// =========================================================================
// 2. 동호회 월간/연간 랭킹 보드 (명예의 전당 · 4단계 경기 구분 필터)
// =========================================================================

const RANKING_SCOPE_LABELS = {
    official: '🎱 일반 공식전만',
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
    const scopeTitle = RANKING_SCOPE_LABELS[st.matchScope] || '🎱 일반 공식전만';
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

function renderClubRankingSection(clubName) {
    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`rankingSection_${clubId}`);
    if (!container) return;

    const st = getClubRankingState(clubName);
    const data = st.data;
    const safeClubJs = escapeJsStr(clubName);
    const periodLabel = st.period === 'month' ? st.monthTarget : (st.period === 'year' ? `${st.yearTarget}년` : '전체 통산');
    const isTourneyScope = (st.matchScope === 'tournament');

    const navHtml = st.period !== 'all' ? `
        <div style="display:inline-flex; align-items:center; gap:4px; background:#0d1117; border:1px solid #30363d; border-radius:6px; padding:2px 6px;">
            <button type="button" onclick="changeClubRankingTarget('${safeClubJs}', -1)" style="background:#21262d; color:#fff; border:none; padding:3px 7px; border-radius:4px; font-size:0.8em; cursor:pointer;">◀</button>
            <strong style="color:#ffeb3b; font-size:0.9em; padding:0 4px;">${periodLabel}</strong>
            <button type="button" onclick="changeClubRankingTarget('${safeClubJs}', 1)" style="background:#21262d; color:#fff; border:none; padding:3px 7px; border-radius:4px; font-size:0.8em; cursor:pointer;">▶</button>
        </div>
    ` : '';

    if (!data) {
        container.innerHTML = `<p style="color:#888; text-align:center; padding:12px; margin:0;">🏅 랭킹 데이터를 불러오는 중...</p>`;
        return;
    }

    const titles = data.titles || {};
    const buildPodiumCard = (icon, title, accentColor, list, formatMetricFn) => {
        const rows = (!list || list.length === 0)
            ? `<div style="color:#64748b; font-size:0.82em; padding:14px 0; text-align:center;">집계 기록 없음</div>`
            : list.map((item, idx) => {
                const medal = idx === 0 ? '🥇' : (idx === 1 ? '🥈' : '🥉');
                return `
                    <div onclick="openPlayerAnalytics('${escapeJsStr(item.name)}', '${safeClubJs}')"
                         style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; padding:5px 6px; border-radius:5px; background:${idx === 0 ? 'rgba(255,235,59,0.08)' : 'transparent'}; border-bottom:1px solid #21262d;">
                        <div style="display:flex; align-items:center; gap:5px; min-width:0;">
                            <span>${medal}</span>
                            <strong style="color:${idx === 0 ? '#fff' : '#cbd5e1'}; font-size:0.88em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${item.name}</strong>
                            <span style="color:#64748b; font-size:0.74em;">(${item.handicap})</span>
                        </div>
                        <strong style="color:${accentColor}; font-size:0.86em; white-space:nowrap;">${formatMetricFn(item)}</strong>
                    </div>
                `;
            }).join('');

        return `
            <div style="background:#0e1217; border:1px solid #2d3440; border-top:3px solid ${accentColor}; border-radius:8px; padding:10px;">
                <div style="font-weight:900; color:${accentColor}; font-size:0.9em; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
                    <span>${icon} ${title}</span>
                </div>
                ${rows}
            </div>
        `;
    };

    const cardsHtml = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(195px, 1fr)); gap:10px; margin-top:10px;">
            ${buildPodiumCard('🔥', '승률왕', '#00e676', titles.win_rate, x => `${x.win_rate}% (${x.wins}승/${x.matches}전)`)}
            ${buildPodiumCard('👑', isTourneyScope ? '대회 다승·우승왕' : '다승왕', '#ffeb3b', titles.most_wins, x => isTourneyScope ? `${x.wins}승${x.championships > 0 ? ` · 우승 ${x.championships}회` : ''}` : `${x.wins}승 (${x.win_rate}%)`)}
            ${buildPodiumCard('🎯', '최고 에버리지', '#38bdf8', titles.best_average, x => `${x.average_str}`)}
            ${buildPodiumCard('💥', '최고 하이런', '#ff9800', titles.best_highrun, x => `${x.max_highrun}점`)}
            ${buildPodiumCard('📅', '최다 출석왕', '#c084fc', titles.most_attendance, x => `${x.attendance_days}회 출석`)}
        </div>
    `;

    const leaderboard = data.leaderboard || [];
    const fullTableHtml = st.showFullTable ? `
        <div style="margin-top:12px; background:#0d1117; border:1px solid #30363d; border-radius:8px; overflow-x:auto; max-height:300px; overflow-y:auto;">
            <table style="width:100%; border-collapse:collapse; font-size:0.84em; text-align:center;">
                <thead>
                    <tr style="background:#161b22; color:#fbbf24; border-bottom:1px solid #30363d;">
                        <th style="padding:7px;">순위</th>
                        <th style="padding:7px; text-align:left;">회원명</th>
                        <th style="padding:7px;">수지</th>
                        <th style="padding:7px;">경기수</th>
                        <th style="padding:7px;">승</th>
                        <th style="padding:7px;">패</th>
                        ${isTourneyScope || st.matchScope === 'combined' ? '<th style="padding:7px;">우승</th>' : ''}
                        <th style="padding:7px;">승률</th>
                        <th style="padding:7px;">에버리지</th>
                        <th style="padding:7px;">최고HR</th>
                        <th style="padding:7px;">출석일</th>
                    </tr>
                </thead>
                <tbody>
                    ${leaderboard.map((row, idx) => `
                        <tr onclick="openPlayerAnalytics('${escapeJsStr(row.name)}', '${safeClubJs}')" style="cursor:pointer; border-bottom:1px solid #1f242c;">
                            <td style="padding:6px; font-weight:bold; color:${idx < 3 ? '#ffeb3b' : '#94a3b8'};">${idx + 1}</td>
                            <td style="padding:6px; text-align:left; font-weight:bold; color:#fff;">${row.name}</td>
                            <td style="padding:6px; color:var(--accent);">${row.handicap}</td>
                            <td style="padding:6px;">${row.matches}</td>
                            <td style="padding:6px; color:#00e676; font-weight:bold;">${row.wins}</td>
                            <td style="padding:6px; color:#ff8a80;">${row.losses}</td>
                            ${isTourneyScope || st.matchScope === 'combined' ? `<td style="padding:6px; color:#ffd700; font-weight:bold;">${row.championships > 0 ? `👑 ${row.championships}회` : '-'}</td>` : ''}
                            <td style="padding:6px; font-weight:bold; color:#00e676;">${row.win_rate}%</td>
                            <td style="padding:6px; font-weight:bold; color:#38bdf8;">${row.average_str}</td>
                            <td style="padding:6px; color:#ff9800; font-weight:bold;">${row.max_highrun}</td>
                            <td style="padding:6px; color:#c084fc;">${row.attendance_days}회</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    ` : '';

    container.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <h3 style="margin:0; color:#fbbf24; font-size:1.15em;">🏅 [${clubName}] 명예의 전당 (${periodLabel})</h3>
                <span style="font-size:0.78em; color:#94a3b8;">분석 경기: <strong style="color:#fff;">${data.total_matches_count || 0}건</strong></span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <div style="display:inline-flex; background:#0d1117; border:1px solid #30363d; border-radius:6px; padding:2px;">
                    <button type="button" onclick="setClubRankingPeriod('${safeClubJs}', 'month')" style="padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; border:none; cursor:pointer; background:${st.period === 'month' ? '#f59e0b' : 'transparent'}; color:${st.period === 'month' ? '#000' : '#94a3b8'};">월간</button>
                    <button type="button" onclick="setClubRankingPeriod('${safeClubJs}', 'year')" style="padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; border:none; cursor:pointer; background:${st.period === 'year' ? '#f59e0b' : 'transparent'}; color:${st.period === 'year' ? '#000' : '#94a3b8'};">연간</button>
                    <button type="button" onclick="setClubRankingPeriod('${safeClubJs}', 'all')" style="padding:4px 9px; border-radius:4px; font-size:0.8em; font-weight:bold; border:none; cursor:pointer; background:${st.period === 'all' ? '#f59e0b' : 'transparent'}; color:${st.period === 'all' ? '#000' : '#94a3b8'};">전체</button>
                </div>
                ${navHtml}
                <select onchange="toggleClubRankingScope('${safeClubJs}', this.value)" style="background:#0d1117; color:#38bdf8; border:1px solid #30363d; border-radius:6px; padding:4px 8px; font-size:0.8em; font-weight:bold;">
                    <option value="official" ${st.matchScope === 'official' ? 'selected' : ''}>🎱 일반 공식전만</option>
                    <option value="tournament" ${st.matchScope === 'tournament' ? 'selected' : ''}>🥇 대진표 대회전만</option>
                    <option value="combined" ${st.matchScope === 'combined' ? 'selected' : ''}>📊 공식+대회 통합</option>
                    <option value="all" ${st.matchScope === 'all' ? 'selected' : ''}>🤝 전체(친선포함)</option>
                </select>
                <button type="button" onclick="toggleClubRankingFullTable('${safeClubJs}')" style="background:#1e293b; color:#cbd5e1; border:1px solid #334155; padding:4px 9px; border-radius:6px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                    ${st.showFullTable ? '▲ 전체순위 접기' : '▼ 전체순위 보기'}
                </button>
                <button type="button" onclick="copyClubRankingReport('${safeClubJs}')" style="background:#2196F3; color:#fff; border:none; padding:4px 9px; border-radius:6px; font-size:0.8em; font-weight:bold; cursor:pointer;">
                    📋 카톡 복사
                </button>
            </div>
        </div>
        ${cardsHtml}
        ${fullTableHtml}
    `;
}

// =========================================================================
// 3. 당구대 태블릿 배정된 대회 매치(🏆 대진표 연동) 조회 및 배너 렌더링
// =========================================================================

function clearAssignedTournamentMatchState(clubName, tableNo) {
    cachedAssignedTournamentMatch = null;
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 0;
    if (cleanClub && cleanTable > 0) {
        renderAssignedTournamentBanner(cleanClub, cleanTable, null, null);
    } else {
        document.querySelectorAll('[id^="assignedTournamentBanner_"]').forEach(el => {
            el.style.display = 'none';
            el.innerHTML = '';
        });
    }
}

function startAssignedTournamentPolling(clubName, tableNo) {
    const cleanClub = normalizeClubKey(clubName || (typeof assignedClubName !== 'undefined' ? assignedClubName : ''));
    const cleanTable = parseInt(tableNo || (typeof assignedTableNo !== 'undefined' ? assignedTableNo : 0), 10) || 0;

    assignedTournamentPollClub = cleanClub;
    assignedTournamentPollTableNo = cleanTable;
    clearAssignedTournamentMatchState(cleanClub, cleanTable);

    if (userAssignedMatchPollInterval) {
        clearInterval(userAssignedMatchPollInterval);
        userAssignedMatchPollInterval = null;
    }
    if (!cleanClub || cleanTable <= 0) return;

    requestAnimationFrame(() => {
        fetchAssignedTournamentMatchForTable(cleanClub, cleanTable, false);
    });
    setTimeout(() => {
        fetchAssignedTournamentMatchForTable(cleanClub, cleanTable, false);
    }, 300);

    userAssignedMatchPollInterval = setInterval(() => {
        if (currentUserRole !== 'user') {
            clearInterval(userAssignedMatchPollInterval);
            userAssignedMatchPollInterval = null;
            return;
        }
        const activeC = normalizeClubKey(assignedClubName || assignedTournamentPollClub);
        const activeT = parseInt(assignedTableNo || assignedTournamentPollTableNo, 10) || 0;
        if (!activeC || activeT <= 0) return;

        const scoreModal = document.getElementById('scoreModal');
        if (scoreModal && scoreModal.style.display === 'flex') return;

        fetchAssignedTournamentMatchForTable(activeC, activeT, false);
    }, 4000);
}

function fetchAssignedTournamentMatchForTable(clubName, tableNo, isManualClick = false) {
    const cleanClub = normalizeClubKey(clubName || (typeof assignedClubName !== 'undefined' ? assignedClubName : ''));
    const cleanTable = parseInt(tableNo || (typeof assignedTableNo !== 'undefined' ? assignedTableNo : 0), 10) || 0;
    if (!cleanClub || cleanTable <= 0) {
        clearAssignedTournamentMatchState(cleanClub, cleanTable);
        return Promise.resolve(null);
    }

    const clubId = 'club-' + cleanClub.replace(/\s/g, '');
    const refreshBtn = document.getElementById(`btnRefreshAssignedBanner_${clubId}_${cleanTable}`);
    if (isManualClick && refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.innerText = '⏳ 갱신중...';
    }

    const ts = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const qs = new URLSearchParams({
        club_name: cleanClub,
        table_no: String(cleanTable),
        _ts: ts
    });

    const noStoreOpts = {
        method: 'GET',
        cache: 'no-store',
        headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
        }
    };

    return Promise.all([
        fetch(`/api/tournament/assigned_match?${qs.toString()}`, noStoreOpts).then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
        }),
        fetch(`/api/clubs/live/${encodeURIComponent(cleanClub)}?_ts=${ts}`, noStoreOpts)
            .then(r => (r.ok ? r.json() : []))
            .catch(() => [])
    ])
        .then(async ([data, liveTables]) => {
            const stuckLiveRow = Array.isArray(liveTables)
                ? liveTables.find(t => Number(t.table_no) === cleanTable && t.status === 'playing')
                : null;

            if (data && data.status === 'ok' && data.assigned === true && data.match && data.match.p1 && data.match.p2) {
                cachedAssignedTournamentMatch = data.match;
                renderAssignedTournamentBanner(cleanClub, cleanTable, data.match, stuckLiveRow);

                if (isManualClick) {
                    if (stuckLiveRow) {
                        const prevDesc = `${stuckLiveRow.p1_name || '선수1'} vs ${stuckLiveRow.p2_name || '선수2'} (${stuckLiveRow.inning || 1}이닝)`;
                        if (confirm(`🔄 배정 정보를 새로고침했습니다.\n• 매치: ${data.match.round_label} (${data.match.p1} VS ${data.match.p2})\n\n⚠️ 현재 ${cleanTable}번 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다.\n지금 이전 진행 상태를 해제하시겠습니까?`)) {
                            await fetch('/api/clubs/live/close', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ club_name: cleanClub, table_no: cleanTable })
                            }).catch(() => {});
                            renderAssignedTournamentBanner(cleanClub, cleanTable, data.match, null);
                            alert(`✅ ${cleanTable}번 테이블의 이전 진행 상태가 해제되었습니다. 이제 [배정된 대회 경기 불러오기]를 누르세요.`);
                        }
                    } else {
                        alert(`🔄 배정 정보를 최신 상태로 새로고침했습니다.\n\n• 라운드: ${data.match.round_label} (매치 #${data.match.match_no})\n• 대진: ${data.match.p1} VS ${data.match.p2}`);
                    }
                }
                return data.match;
            } else {
                clearAssignedTournamentMatchState(cleanClub, cleanTable);
                if (isManualClick) {
                    if (stuckLiveRow) {
                        const prevDesc = `${stuckLiveRow.p1_name || '선수1'} vs ${stuckLiveRow.p2_name || '선수2'} (${stuckLiveRow.inning || 1}이닝)`;
                        if (confirm(`현재 [${cleanClub}] ${cleanTable}번 테이블에 배정된 대회 경기는 없습니다.\n\n⚠️ 단, 테이블에 이전 진행 기록(${prevDesc})이 남아 있습니다. 지금 해제하시겠습니까?`)) {
                            await fetch('/api/clubs/live/close', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ club_name: cleanClub, table_no: cleanTable })
                            }).catch(() => {});
                            alert(`✅ ${cleanTable}번 테이블의 이전 진행 상태가 해제되었습니다.`);
                        }
                    } else {
                        alert(`현재 [${cleanClub}] ${cleanTable}번 테이블에 새로 배정된 대기 경기가 없습니다.`);
                    }
                }
                return null;
            }
        })
        .catch(err => {
            console.warn('배정된 대회 매치 조회 오류:', err);
            clearAssignedTournamentMatchState(cleanClub, cleanTable);
            if (isManualClick) {
                alert('대회 배정 정보를 불러오는 중 네트워크 오류가 발생했습니다. 다시 시도해주세요.');
            }
            return null;
        })
        .finally(() => {
            const latestBtn = document.getElementById(`btnRefreshAssignedBanner_${clubId}_${cleanTable}`);
            if (latestBtn) {
                latestBtn.disabled = false;
                latestBtn.innerText = '🔄 새로고침';
            }
        });
}

function renderAssignedTournamentBanner(clubName, tableNo, matchInfo, stuckLiveRow = null) {
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 0;
    const clubId = 'club-' + cleanClub.replace(/\s/g, '');
    const bannerEl = document.getElementById(`assignedTournamentBanner_${clubId}_${cleanTable}`)
        || document.querySelector(`[id^="assignedTournamentBanner_"]`);
    if (!bannerEl) return;

    if (!matchInfo || !matchInfo.p1 || !matchInfo.p2) {
        bannerEl.style.display = 'none';
        bannerEl.innerHTML = '';
        return;
    }

    const safeClubJs = escapeJsStr(cleanClub);
    const p1Esc = String(matchInfo.p1 || '').replace(/</g, '&lt;');
    const p2Esc = String(matchInfo.p2 || '').replace(/</g, '&lt;');

    const stuckWarnHtml = stuckLiveRow
        ? `<div style="margin-top: 8px; padding: 6px 10px; border-radius: 6px; background: rgba(239, 68, 68, 0.18); border: 1px solid #ef4444; color: #fca5a5; font-size: 0.84em; font-weight: bold;">
               ⚠️ 이전 경기 기록(${String(stuckLiveRow.p1_name || '').replace(/</g, '&lt;')} vs ${String(stuckLiveRow.p2_name || '').replace(/</g, '&lt;')})이 종료되지 않고 남아 있습니다. 우측 [🔄 새로고침] 또는 [불러오기]를 눌러 해제 후 시작하세요.
           </div>`
        : '';

    bannerEl.style.display = 'block';
    bannerEl.innerHTML = `
        <div style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.2), rgba(0, 230, 118, 0.14)); border: 2px solid #f59e0b; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.22);">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <span style="background: #f59e0b; color: #000; font-size: 0.78em; font-weight: 900; padding: 2px 8px; border-radius: 999px;">🏆 대회 대진표 배정됨</span>
                    <strong style="color: #ffeb3b; font-size: 0.98em;">${matchInfo.round_label} · 매치 #${matchInfo.match_no}</strong>
                </div>
                <button type="button" id="btnRefreshAssignedBanner_${clubId}_${cleanTable}" onclick="fetchAssignedTournamentMatchForTable('${safeClubJs}', ${cleanTable}, true)" style="background: #21262d; color: #cbd5e1; border: 1px solid #444; padding: 4px 10px; border-radius: 5px; font-size: 0.82em; font-weight: bold; cursor: pointer;">🔄 새로고침</button>
            </div>
            <div style="background: #101419; border: 1px solid #30363d; border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div style="font-size: 1.05em; font-weight: 900; color: #fff;">
                    <span style="color: #00e676;">⚪ ${p1Esc}</span>
                    <span style="color: #f59e0b; margin: 0 8px;">VS</span>
                    <span style="color: #ffeb3b;">🟡 ${p2Esc}</span>
                </div>
                <button type="button" onclick="launchAssignedTournamentMatch('${safeClubJs}', ${cleanTable})"
                        style="background: #f59e0b; color: #000; font-weight: 900; padding: 9px 16px; border-radius: 8px; font-size: 0.98em; cursor: pointer; box-shadow: 0 2px 10px rgba(245, 158, 11, 0.4);">
                    🏆 배정된 대회 경기 불러오기 ➔
                </button>
            </div>
            ${stuckWarnHtml}
        </div>
    `;
}

function launchAssignedTournamentMatch(clubName, tableNo) {
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 0;

    fetchAssignedTournamentMatchForTable(cleanClub, cleanTable, false).then(latestMatch => {
        if (!latestMatch) {
            alert('현재 대회 대진표가 초기화되었거나 이 테이블에 배정된 대기 경기가 없습니다.');
            return;
        }
        if (typeof startAssignedTournamentMatch === 'function') {
            startAssignedTournamentMatch(cleanClub, cleanTable, latestMatch);
        }
    });
}

// =========================================================================
// 4. 당구대 선수 선택 드롭다운 & 사용자·관제자 공용 게임 개설 카드 UI
// =========================================================================

function buildGuestHandicapOptionsHtml(selectedVal = 100) {
    const parsed = parseInt(selectedVal, 10);
    const hasPreset = GUEST_HANDICAP_PRESETS.includes(parsed);
    const customOptHtml = hasPreset
        ? '<option value="" disabled hidden>직접입력</option>'
        : '<option value="" selected disabled hidden>직접입력</option>';

    const presetOptsHtml = GUEST_HANDICAP_PRESETS.map(hc =>
        `<option value="${hc}" ${hc === parsed ? 'selected' : ''}>${hc}점</option>`
    ).join('');

    return `${customOptHtml}${presetOptsHtml}`;
}

function onGuestHandicapSelectChange(clubId, tableNo, idx, selectedVal) {
    const numInput = document.getElementById(`guest_hc${idx}_${clubId}_${tableNo}`);
    if (!numInput || !selectedVal) return;
    numInput.value = selectedVal;
}

function onGuestHandicapInputChange(clubId, tableNo, idx, rawVal) {
    const selEl = document.getElementById(`guest_hc_select${idx}_${clubId}_${tableNo}`);
    if (!selEl) return;

    const parsed = parseInt(rawVal, 10);
    if (!isNaN(parsed) && GUEST_HANDICAP_PRESETS.includes(parsed)) {
        selEl.value = String(parsed);
    } else {
        selEl.value = '';
    }
}

function buildSelectablePlayersForTable(clubName, clubPlayers) {
    const attSet = typeof getClubAttendanceSet === 'function' ? getClubAttendanceSet(clubName) : new Set();

    const baseList = (Array.isArray(cachedPlayers) && cachedPlayers.length > 0)
        ? cachedPlayers
        : (clubPlayers || []);

    const seenKeys = new Set();
    const merged = [];

    baseList.forEach(p => {
        if (!p || !p.name) return;
        const pClub = (p.club || '소속없음').trim() || '소속없음';
        const dedupKey = `${p.name}::${pClub}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        merged.push({
            ...p,
            club: pClub,
            _isOtherClub: (pClub !== clubName)
        });
    });

    (clubPlayers || []).forEach(p => {
        if (!p || !p.name) return;
        const pClub = (p.club || clubName).trim() || clubName;
        const dedupKey = `${p.name}::${pClub}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        merged.push({
            ...p,
            club: pClub,
            _isOtherClub: (pClub !== clubName)
        });
    });

    return merged.sort((a, b) => {
        const aAtt = attSet.has(a.name) && !a.is_playing;
        const bAtt = attSet.has(b.name) && !b.is_playing;
        if (aAtt !== bAtt) return aAtt ? -1 : 1;

        if (Boolean(a._isOtherClub) !== Boolean(b._isOtherClub)) {
            return a._isOtherClub ? 1 : -1;
        }

        if (a._isOtherClub && b._isOtherClub) {
            const aNoClub = (a.club === '소속없음');
            const bNoClub = (b.club === '소속없음');
            if (aNoClub !== bNoClub) return aNoClub ? 1 : -1;
            if (a.club !== b.club) return a.club.localeCompare(b.club, 'ko');
        }

        return (a.name || '').localeCompare(b.name || '', 'ko');
    });
}

function buildPlayerOptionsHtml(sortedPlayers, attSet, playingSuffix = ' - 경기중') {
    return sortedPlayers.map(p => {
        const isAtt = attSet.has(p.name) && !p.is_playing;
        const isOther = Boolean(p._isOtherClub);
        const clubTag = isOther ? ` [${p.club || '소속없음'}]` : '';

        let styleAttr = '';
        if (p.is_playing) {
            styleAttr = 'disabled style="color:#777;"';
        } else if (isAtt) {
            styleAttr = 'style="color:#00e676; font-weight:bold;"';
        } else if (isOther) {
            styleAttr = (p.club === '소속없음')
                ? 'style="color:#94a3b8;"'
                : 'style="color:#38bdf8;"';
        }

        return `<option value="${p.name}(${p.handicap})" ${styleAttr}>${isAtt ? '★ ' : ''}${p.name}${clubTag} (${p.handicap}점)${p.is_playing ? playingSuffix : ''}</option>`;
    }).join('');
}

function buildPlayerSlotsHtml(clubId, tableNo, gameRule, optionsHtml) {
    const count = getRequiredPlayerCount(gameRule);
    const guestHcOptionsHtml = buildGuestHandicapOptionsHtml(100);
    let selectorsHtml = '';
    for (let i = 1; i <= count; i++) {
        const teamTag = gameRule === 'team_2v2_special'
            ? (i % 2 === 1 ? `🔴 A팀 (선수 ${Math.ceil(i / 2)})` : `🔵 B팀 (선수 ${Math.ceil(i / 2)})`)
            : `선수 ${i}`;
        selectorsHtml += `
            <div style="background:#222; padding:10px; border-radius:8px; border:1px solid #333; margin-bottom:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <span style="font-weight:bold; color:var(--accent); font-size:0.9em;">${teamTag}:</span>
                    <label style="font-size:0.8em; color:#aaa; cursor:pointer;">
                        <input type="checkbox" id="chk_guest${i}_${clubId}_${tableNo}" onchange="toggleGuestInput('${clubId}', ${tableNo}, ${i})"> 게스트 직접입력
                    </label>
                </div>
                <div id="playerSelBox_${clubId}_${tableNo}_${i}">
                    <select id="c_p${i}_${clubId}_${tableNo}" style="width:100%; font-weight:bold; color:#fff;">
                        <option value="">선수 선택 (미선택 시 이전 대결 선수 / 선수${i} 자동)...</option>
                        ${optionsHtml}
                    </select>
                </div>
                <div id="guestInputBox_${clubId}_${tableNo}_${i}" style="display:none; gap:6px; flex-wrap:wrap; align-items:center;">
                    <input type="text" id="guest_name${i}_${clubId}_${tableNo}" placeholder="게스트 이름" style="flex:1 1 120px; min-width:110px;">
                    <div style="display:flex; align-items:center; gap:4px; flex:0 0 auto;">
                        <select id="guest_hc_select${i}_${clubId}_${tableNo}"
                                title="점수 드롭다운 선택"
                                onchange="onGuestHandicapSelectChange('${clubId}', ${tableNo}, ${i}, this.value)"
                                style="padding:8px 6px; font-weight:bold; color:var(--accent); min-width:82px;">
                            ${guestHcOptionsHtml}
                        </select>
                        <input type="number" id="guest_hc${i}_${clubId}_${tableNo}"
                               value="100" min="1" max="10000"
                               placeholder="직접입력"
                               title="점수 숫자 직접 입력"
                               oninput="onGuestHandicapInputChange('${clubId}', ${tableNo}, ${i}, this.value)"
                               style="width:78px; text-align:center; font-weight:bold; color:var(--accent); padding:8px 6px;">
                    </div>
                </div>
            </div>
        `;
    }
    return selectorsHtml;
}

function captureTableSlotValues(clubId, tableNo, maxCount = 4) {
    const players = {};
    for (let i = 1; i <= maxCount; i++) {
        const chk = document.getElementById(`chk_guest${i}_${clubId}_${tableNo}`);
        const sel = document.getElementById(`c_p${i}_${clubId}_${tableNo}`);
        const gN = document.getElementById(`guest_name${i}_${clubId}_${tableNo}`);
        const gH = document.getElementById(`guest_hc${i}_${clubId}_${tableNo}`);
        if (!chk && !sel && !gN) continue;
        players[i] = {
            isGuest: Boolean(chk?.checked),
            selectedVal: sel?.value || '',
            guestName: gN?.value || '',
            guestHc: gH?.value || '100'
        };
    }
    return players;
}

function restoreTableSlotValues(clubId, tableNo, playersSnapshot) {
    if (!playersSnapshot) return;
    Object.entries(playersSnapshot).forEach(([idx, p]) => {
        const chk = document.getElementById(`chk_guest${idx}_${clubId}_${tableNo}`);
        if (chk) {
            chk.checked = Boolean(p.isGuest);
            toggleGuestInput(clubId, tableNo, idx);
        }
        const sel = document.getElementById(`c_p${idx}_${clubId}_${tableNo}`);
        const gN = document.getElementById(`guest_name${idx}_${clubId}_${tableNo}`);
        const gH = document.getElementById(`guest_hc${idx}_${clubId}_${tableNo}`);
        if (sel && p.selectedVal) sel.value = p.selectedVal;
        if (gN && p.guestName) gN.value = p.guestName;
        if (gH && p.guestHc) {
            gH.value = p.guestHc;
            onGuestHandicapInputChange(clubId, tableNo, idx, p.guestHc);
        }
    });
}

function onTableGameRuleChange(clubId, tableNo) {
    const key = `${clubId}_${tableNo}`;
    const ctx = tableSetupContextMap[key];
    if (!ctx) return;

    const ruleSel = document.getElementById(ctx.ruleSelectId);
    const newRule = ruleSel ? ruleSel.value : '2p_4ball_1cushion';
    const newCount = getRequiredPlayerCount(newRule);

    const prevSlots = captureTableSlotValues(clubId, tableNo, 4);

    const badgeEl = document.getElementById(`tableRuleBadge_${clubId}_${tableNo}`);
    if (badgeEl) {
        badgeEl.innerText = resolveGameRuleDisplayLabel(newRule);
    }

    const summaryEl = document.getElementById(`tableCustomRuleSummary_${clubId}_${tableNo}`);
    if (summaryEl) {
        const bannerHtml = buildCustomRuleSummaryBannerHtml(newRule);
        summaryEl.innerHTML = bannerHtml;
        summaryEl.style.display = bannerHtml ? 'block' : 'none';
    }

    if (typeof getCustomGameRuleById === 'function') {
        const customRule = getCustomGameRuleById(newRule);
        const timerSel = document.getElementById(ctx.timerId);
        if (customRule && timerSel) {
            const targetSec = customRule.shot_clock_enabled
                ? String(parseInt(customRule.shot_clock_sec, 10) || 40)
                : '0';
            if (!Array.from(timerSel.options).some(o => o.value === targetSec)) {
                const opt = document.createElement('option');
                opt.value = targetSec;
                opt.text = targetSec === '0' ? '미사용' : `${targetSec}초 (사용자정의)`;
                timerSel.appendChild(opt);
            }
            timerSel.value = targetSec;
        }
    }

    const slotsWrap = document.getElementById(`tablePlayerSlots_${clubId}_${tableNo}`);
    if (slotsWrap) {
        slotsWrap.innerHTML = buildPlayerSlotsHtml(clubId, tableNo, newRule, ctx.optionsHtml);
        restoreTableSlotValues(clubId, tableNo, prevSlots);
    }

    const startBtn = document.getElementById(`btnStartTableGame_${clubId}_${tableNo}`);
    if (startBtn) {
        startBtn.setAttribute('onclick', `startClubManualGame('${escapeJsStr(ctx.clubName)}', ${tableNo}, '${newRule}', ${newCount})`);
    }
}

function buildTableGameSetupBodyHtml({ clubName, clubId, tableNo, gameRule, optionsHtml, ruleSelectId, matchTypeId, timerId }) {
    const validRule = isKnownGameRule(gameRule) ? gameRule : '2p_4ball_1cushion';
    const count = getRequiredPlayerCount(validRule);

    tableSetupContextMap[`${clubId}_${tableNo}`] = {
        clubName,
        clubId,
        tableNo,
        optionsHtml,
        ruleSelectId,
        matchTypeId,
        timerId
    };

    const selectorsHtml = buildPlayerSlotsHtml(clubId, tableNo, validRule, optionsHtml);
    const ruleOptionsHtml = buildGameRuleSelectOptionsHtml(validRule);
    const customSummaryHtml = buildCustomRuleSummaryBannerHtml(validRule);

    const customRule = typeof getCustomGameRuleById === 'function' ? getCustomGameRuleById(validRule) : null;
    const defaultTimerVal = customRule
        ? (customRule.shot_clock_enabled ? String(parseInt(customRule.shot_clock_sec, 10) || 40) : '0')
        : '25';
    const baseTimerVals = ['0', '20', '25', '30', '40'];
    const extraTimerOptionHtml = !baseTimerVals.includes(defaultTimerVal)
        ? `<option value="${defaultTimerVal}" selected>${defaultTimerVal}초 (사용자정의)</option>`
        : '';

    return `
        <div id="assignedTournamentBanner_${clubId}_${tableNo}" style="display: none;"></div>
        <div style="margin-bottom:14px;">
            <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:10px; background:#12161a; padding:10px 12px; border-radius:6px; border:1px solid #2d333b;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <span style="font-size:0.88em; color:#00e676; font-weight:bold; white-space:nowrap;">🎱 게임 방식:</span>
                    <select id="${ruleSelectId}" onchange="onTableGameRuleChange('${clubId}', ${tableNo})" style="flex:1; background:#1e242b; color:#fff; font-weight:bold; border:1.5px solid #00e676; padding:5px 8px; border-radius:5px; font-size:0.92em;">
                        ${ruleOptionsHtml}
                    </select>
                </div>
                <div id="tableCustomRuleSummary_${clubId}_${tableNo}" style="display:${customSummaryHtml ? 'block' : 'none'};">
                    ${customSummaryHtml}
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span style="font-size:0.86em; color:#aaa; font-weight:bold;">경기 유형:</span>
                        <select id="${matchTypeId}" style="background:#222; color:var(--accent); font-weight:bold; border:1px solid #555; padding:4px 8px; border-radius:4px; font-size:0.88em;">
                            <option value="official" selected>🏆 공식 랭킹전 (회원간)</option>
                            <option value="friendly">🤝 친선전 (게스트/연습)</option>
                        </select>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span style="font-size:0.86em; color:#ff9800; font-weight:bold;">⏱️ 샷클락:</span>
                        <select id="${timerId}" style="background:#222; color:#ff9800; font-weight:bold; border:1px solid #555; padding:4px 8px; border-radius:4px; font-size:0.88em;">
                            <option value="0" ${defaultTimerVal === '0' ? 'selected' : ''}>미사용</option>
                            <option value="20" ${defaultTimerVal === '20' ? 'selected' : ''}>20초</option>
                            <option value="25" ${defaultTimerVal === '25' ? 'selected' : ''}>25초 (기본)</option>
                            <option value="30" ${defaultTimerVal === '30' ? 'selected' : ''}>30초</option>
                            <option value="40" ${defaultTimerVal === '40' ? 'selected' : ''}>40초</option>
                            ${extraTimerOptionHtml}
                        </select>
                    </div>
                </div>
            </div>
            <div style="font-size:0.8em; color:#94a3b8; margin:0 0 8px 2px;">
                💡 선수를 선택하지 않고 시작하면 <strong style="color:#00e676;">이전 마지막 대결 선수</strong>(최초 경기는 <strong style="color:#ffeb3b;">선수1·선수2</strong>)로 자동 시작됩니다.
            </div>
            <div id="tablePlayerSlots_${clubId}_${tableNo}">
                ${selectorsHtml}
            </div>
        </div>
        <button id="btnStartTableGame_${clubId}_${tableNo}" onclick="startClubManualGame('${escapeJsStr(clubName)}', ${tableNo}, '${validRule}', ${count})" style="width:100%; padding:14px; font-size:1.15em; font-weight:bold; border-radius:8px; background:var(--accent); color:#000; cursor:pointer;">🚀 점수판 시작하기</button>
    `;
}

function buildUserTableUI(clubName, tableNo, gameRule, players) {
    const cleanClub = normalizeClubKey(clubName);
    const cleanTable = parseInt(tableNo, 10) || 1;
    const clubId = 'club-' + cleanClub.replace(/\s/g, '');
    const validRule = isKnownGameRule(gameRule) ? gameRule : '2p_4ball_1cushion';
    const attSet = typeof getClubAttendanceSet === 'function' ? getClubAttendanceSet(cleanClub) : new Set();
    const optionsHtml = buildPlayerOptionsHtml(buildSelectablePlayersForTable(cleanClub, players), attSet);

    const bodyHtml = buildTableGameSetupBodyHtml({
        clubName: cleanClub,
        clubId,
        tableNo: cleanTable,
        gameRule: validRule,
        optionsHtml,
        ruleSelectId: `userGameRuleSelect_${clubId}_${cleanTable}`,
        matchTypeId: `userMatchTypeSelect_${clubId}_${cleanTable}`,
        timerId: `userTimerSelect_${clubId}_${cleanTable}`
    });

    setTimeout(() => {
        startAssignedTournamentPolling(cleanClub, cleanTable);
    }, 50);

    return `
        <div class="card" style="border: 2px solid var(--accent); background:#1a1e24; max-width:650px; margin: 0 auto 20px auto;">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:15px;">
                <h2 style="margin:0; color:var(--accent);">🎱 [${cleanClub}] ${cleanTable}번 당구대</h2>
                <span id="tableRuleBadge_${clubId}_${cleanTable}" style="background:var(--accent); color:#000; font-weight:bold; padding:3px 10px; border-radius:12px; font-size:0.85em;">${resolveGameRuleDisplayLabel(validRule)}</span>
            </div>
            ${bodyHtml}
        </div>
    `;
}

function toggleGuestInput(clubId, tableNo, idx) {
    const chk = document.getElementById(`chk_guest${idx}_${clubId}_${tableNo}`);
    const selBox = document.getElementById(`playerSelBox_${clubId}_${tableNo}_${idx}`);
    const guestBox = document.getElementById(`guestInputBox_${clubId}_${tableNo}_${idx}`);
    const matchTypeSel = document.getElementById(`matchType_${clubId}_${tableNo}`) || document.getElementById(`userMatchTypeSelect_${clubId}_${tableNo}`);
    if (!chk || !selBox || !guestBox) return;

    selBox.style.display = chk.checked ? 'none' : 'block';
    guestBox.style.display = chk.checked ? 'flex' : 'none';
    if (chk.checked && matchTypeSel) matchTypeSel.value = 'friendly';
}

function captureWaitingTableSelections(clubId, users) {
    const snapshot = {};
    (users || []).forEach(u => {
        const tNo = u.table_no;
        const ruleEl = document.getElementById(`adminGameRuleSelect_${clubId}_${tNo}`);
        const selectedRule = ruleEl ? ruleEl.value : (u.game_rule || '2p_4ball_1cushion');
        const players = captureTableSlotValues(clubId, tNo, 4);
        snapshot[tNo] = {
            gameRule: selectedRule,
            matchType: document.getElementById(`matchType_${clubId}_${tNo}`)?.value || 'official',
            timer: document.getElementById(`timerSelect_${clubId}_${tNo}`)?.value || '25',
            players
        };
    });
    return snapshot;
}

function restoreWaitingTableSelections(clubId, snapshot) {
    if (!snapshot) return;
    Object.entries(snapshot).forEach(([tNo, state]) => {
        const ruleEl = document.getElementById(`adminGameRuleSelect_${clubId}_${tNo}`);
        if (ruleEl && state.gameRule && ruleEl.value !== state.gameRule) {
            ruleEl.value = state.gameRule;
            onTableGameRuleChange(clubId, Number(tNo));
        }
        const typeEl = document.getElementById(`matchType_${clubId}_${tNo}`);
        const timerEl = document.getElementById(`timerSelect_${clubId}_${tNo}`);
        if (typeEl && state.matchType) typeEl.value = state.matchType;
        if (timerEl && state.timer) timerEl.value = state.timer;
        restoreTableSlotValues(clubId, tNo, state.players);
    });
}

function loadAdminLiveTables(clubName, isSilentPoll = false) {
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName)) return;

    const clubId = 'club-' + clubName.replace(/\s/g, '');
    const container = document.getElementById(`adminTableCards_${clubId}`);
    if (!container) return;

    if (currentPolledClubName !== clubName) startAdminLivePolling(clubName);
    if (typeof fetchClubAttendance === 'function') {
        const attSt = getClubAttendanceState(clubName);
        if (!attSt.loaded || !isSilentPoll) fetchClubAttendance(clubName, null, null, isSilentPoll);
    }
    if (!isSilentPoll) {
        loadClubRankings(clubName);
    }

    const savedSelections = captureWaitingTableSelections(clubId, (cachedTableUsers || []).filter(u => u.club_name === clubName));

    Promise.all([
        fetch('/api/table_users').then(r => r.json()),
        fetch(`/api/clubs/live/${encodeURIComponent(clubName)}`).then(r => r.json()),
        fetch('/api/players').then(r => r.json())
    ]).then(([allUsers, liveTables, allPlayers]) => {
        cachedTableUsers = allUsers || cachedTableUsers;
        cachedClubLiveTablesMap[clubName] = liveTables || [];
        if (Array.isArray(allPlayers)) {
            cachedPlayers = allPlayers;
        }
        if (typeof renderClubAttendanceSection === 'function') renderClubAttendanceSection(clubName);

        const clubPlayers = (cachedPlayers || []).filter(p => p.club === clubName);
        const users = (allUsers || []).filter(u => u.club_name === clubName);
        const summaryBadge = document.getElementById(`adminLiveSummaryBadge_${clubId}`);
        if (summaryBadge) {
            const playingCnt = (liveTables || []).filter(t => t.status === 'playing').length;
            summaryBadge.innerHTML = `진행 중: <strong style="color:#00e676;">${playingCnt}대</strong> / 대기: <strong style="color:#ccc;">${Math.max(0, users.length - playingCnt)}대</strong>`;
        }
        if (!users.length) {
            container.innerHTML = '<p style="color:#888; text-align:center; grid-column:1/-1;">이 동호회에 등록된 당구대 계정이 없습니다. [설정] 탭에서 당구대 사용자 ID를 추가해주세요.</p>';
            return;
        }
        const activeEl = document.activeElement;
        if (isSilentPoll && activeEl && container.contains(activeEl) && ['SELECT', 'INPUT'].includes(activeEl.tagName)) return;

        const safeClubJs = escapeJsStr(clubName);
        const attSet = typeof getClubAttendanceSet === 'function' ? getClubAttendanceSet(clubName) : new Set();
        const optionsHtml = buildPlayerOptionsHtml(buildSelectablePlayersForTable(clubName, clubPlayers), attSet, ' - 경기중');

        const sortedUsers = [...users].sort((a, b) => {
            const aP = (liveTables || []).some(t => t.table_no == a.table_no && t.status === 'playing');
            const bP = (liveTables || []).some(t => t.table_no == b.table_no && t.status === 'playing');
            return aP !== bP ? (aP ? -1 : 1) : (a.table_no || 0) - (b.table_no || 0);
        });

        container.innerHTML = sortedUsers.map(u => {
            const savedState = savedSelections[u.table_no];
            const rawRule = savedState?.gameRule || u.game_rule || '2p_4ball_1cushion';
            const gameRule = isKnownGameRule(rawRule) ? rawRule : '2p_4ball_1cushion';
            const live = (liveTables || []).find(t => t.table_no == u.table_no);
            if (live && live.status === 'playing') {
                const turnMark = (n) => (live.turn == n ? ' <span style="color:#ffeb3b; font-size:0.8em;">◀ 차례</span>' : '');
                const liveRuleLabel = resolveGameRuleDisplayLabel(live.game_rule || gameRule);
                return `
                    <div class="table-card" style="background:#16221c; border:2px solid #00e676; border-radius:12px; padding:16px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; border-bottom:1px solid #2d3b33; padding-bottom:10px; gap:8px; flex-wrap:wrap;">
                            <h3 style="margin:0; color:#00e676; font-size:1.18em; text-align:left;">🎱 [${clubName}] ${u.table_no}번 당구대</h3>
                            <div style="display:flex; align-items:center; gap:6px;">
                                <span style="background:#1f3328; color:#6ee7b7; border:1px solid #10b981; font-size:0.78em; font-weight:bold; padding:2px 8px; border-radius:10px;">${liveRuleLabel}</span>
                                <span style="background:#00e676; color:#000; font-size:0.8em; font-weight:bold; padding:3px 10px; border-radius:12px;">진행 중 (${live.inning}이닝)</span>
                            </div>
                        </div>
                        <div style="font-size:0.95em; margin-bottom:14px; line-height:1.7; background:#12161a; padding:10px 12px; border-radius:8px; border:1px solid #28332d;">
                            <div>🔴 <strong>${live.p1_name}</strong>: <strong style="color:#fff;">${live.p1_score}점</strong> <span style="color:#888;">(목표 ${live.p1_target >= 999999 ? '무제한' : live.p1_target})</span>${turnMark(1)}</div>
                            <div>🔵 <strong>${live.p2_name}</strong>: <strong style="color:#fff;">${live.p2_score}점</strong> <span style="color:#888;">(목표 ${live.p2_target >= 999999 ? '무제한' : live.p2_target})</span>${turnMark(2)}</div>
                            ${live.p3_name ? `<div>🟡 <strong>${live.p3_name}</strong>: <strong style="color:#fff;">${live.p3_score || 0}점</strong> <span style="color:#888;">(목표 ${(live.p3_target || 0) >= 999999 ? '무제한' : (live.p3_target || 0)})</span>${turnMark(3)}</div>` : ''}
                            ${live.p4_name ? `<div>⚪ <strong>${live.p4_name}</strong>: <strong style="color:#fff;">${live.p4_score || 0}점</strong> <span style="color:#888;">(목표 ${(live.p4_target || 0) >= 999999 ? '무제한' : (live.p4_target || 0)})</span>${turnMark(4)}</div>` : ''}
                        </div>
                        <div style="display:flex; gap:8px;">
                            <button onclick="openRemoteAdjustModal('${safeClubJs}', ${u.table_no})" style="flex:1; background:#38bdf8; color:#000; font-size:0.9em; padding:10px; font-weight:bold; border-radius:8px;">🛠️ 원격 보정</button>
                            <button onclick="forceTerminateTableUser(${u.id})" style="flex:1; background:#ff5252; color:#fff; font-size:0.9em; padding:10px; font-weight:bold; border-radius:8px;">강제 종료</button>
                        </div>
                    </div>
                `;
            }

            const setupBodyHtml = buildTableGameSetupBodyHtml({
                clubName,
                clubId,
                tableNo: u.table_no,
                gameRule,
                optionsHtml,
                ruleSelectId: `adminGameRuleSelect_${clubId}_${u.table_no}`,
                matchTypeId: `matchType_${clubId}_${u.table_no}`,
                timerId: `timerSelect_${clubId}_${u.table_no}`
            });

            return `
                <div class="table-card" style="border: 2px solid var(--accent); background:#1a1e24; border-radius:12px; padding:16px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:15px; gap:8px; flex-wrap:wrap;">
                        <h3 style="margin:0; color:var(--accent); font-size:1.18em; text-align:left;">🎱 [${clubName}] ${u.table_no}번 당구대</h3>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <span id="tableRuleBadge_${clubId}_${u.table_no}" style="background:var(--accent); color:#000; font-weight:bold; padding:3px 10px; border-radius:12px; font-size:0.82em;">${resolveGameRuleDisplayLabel(gameRule)}</span>
                            <span style="background:#262c36; color:#94a3b8; border:1px solid #3b4454; font-weight:bold; padding:2px 8px; border-radius:10px; font-size:0.78em;">대기 중</span>
                        </div>
                    </div>
                    ${setupBodyHtml}
                </div>
            `;
        }).join('');

        restoreWaitingTableSelections(clubId, savedSelections);
    }).catch(err => { if (!isSilentPoll) console.error('실시간 당구대 조회 실패:', err); });
}

function refreshClubTableStatus(clubName) {
    if (_hasClubOperatorRole() && _isClubScopedOperator(clubName)) {
        loadAdminLiveTables(clubName, false);
    } else if (assignedClubName && assignedTableNo) {
        fetchAssignedTournamentMatchForTable(assignedClubName, assignedTableNo, false);
    }
}

// =========================================================================
// 5. 원격 점수·이닝 보정 모달 제어 (시스템 관리자 및 해당 동호회 운영자 허용)
// =========================================================================

function openRemoteAdjustModal(clubName, tableNo) {
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName)) return;

    const live = (cachedClubLiveTablesMap[clubName] || []).find(t => t.table_no == tableNo);
    if (!live) return alert('진행 중인 테이블 정보를 찾을 수 없습니다. 화면을 갱신한 후 다시 시도해주세요.');

    document.getElementById('remoteAdjustModalTitle').innerText = `🛠️ [${clubName}] 테이블 #${tableNo} 원격 보정`;
    document.getElementById('remoteAdjustClubName').value = clubName;
    document.getElementById('remoteAdjustTableNo').value = tableNo;
    document.getElementById('remoteAdjustInning').value = live.inning || 1;
    document.getElementById('remoteAdjustTurn').value = String(live.turn || 1);

    [1, 2, 3, 4].forEach(n => {
        const name = live[`p${n}_name`], target = live[`p${n}_target`] || 0, score = live[`p${n}_score`] ?? 0;
        const icons = ['', '🔴', '🔵', '🟡', '⚪'];
        if (n >= 3) {
            const row = document.getElementById(`remoteAdjustP${n}Row`);
            if (row) row.style.display = name ? 'flex' : 'none';
        }
        const lbl = document.getElementById(`remoteAdjustP${n}Label`), inp = document.getElementById(`remoteAdjustP${n}Score`);
        if (lbl && (n <= 2 || name)) lbl.innerText = `${icons[n]} ${name || `선수 ${n}`} (목표 ${target >= 999999 ? '무제한' : target})`;
        if (inp) inp.value = name ? score : 0;
    });
    document.getElementById('remoteAdjustModalOverlay').style.display = 'flex';
}

function closeRemoteAdjustModal() {
    const overlay = document.getElementById('remoteAdjustModalOverlay');
    if (overlay) overlay.style.display = 'none';
}

function submitRemoteAdjust() {
    const clubName = document.getElementById('remoteAdjustClubName').value;
    if (!_hasClubOperatorRole() || !_isClubScopedOperator(clubName)) return;

    fetch('/api/clubs/live/remote_adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            club_name: clubName,
            table_no: parseInt(document.getElementById('remoteAdjustTableNo').value, 10),
            inning: parseInt(document.getElementById('remoteAdjustInning').value, 10) || 1,
            turn: parseInt(document.getElementById('remoteAdjustTurn').value, 10) || 1,
            p1_score: parseInt(document.getElementById('remoteAdjustP1Score').value, 10) || 0,
            p2_score: parseInt(document.getElementById('remoteAdjustP2Score').value, 10) || 0,
            p3_score: parseInt(document.getElementById('remoteAdjustP3Score').value, 10) || 0,
            p4_score: parseInt(document.getElementById('remoteAdjustP4Score').value, 10) || 0
        })
    })
    .then(r => r.json())
    .then(data => {
        if (data.status === 'ok') {
            closeRemoteAdjustModal();
            alert(data.message || '원격 보정이 완료되었습니다.');
            loadAdminLiveTables(clubName, false);
        } else {
            alert(data.message || '원격 보정 실패');
        }
    })
    .catch(err => alert('원격 보정 요청 중 오류가 발생했습니다: ' + err));
}

document.addEventListener('DOMContentLoaded', () => {
    ['remoteAdjustModalOverlay', 'editHistoryModalOverlay'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', (e) => { if (e.target.id === id) el.style.display = 'none'; });
    });
});

Object.assign(window, {
    scrollToClubSection, startAdminLivePolling, renderClubTabs, renderAdminClubContent,
    loadClubRankings, setClubRankingPeriod, changeClubRankingTarget, toggleClubRankingScope,
    toggleClubRankingFullTable, copyClubRankingReport, renderClubRankingSection,
    clearAssignedTournamentMatchState, startAssignedTournamentPolling, fetchAssignedTournamentMatchForTable,
    renderAssignedTournamentBanner, launchAssignedTournamentMatch,
    onGuestHandicapSelectChange, onGuestHandicapInputChange,
    buildSelectablePlayersForTable, onTableGameRuleChange, buildUserTableUI, toggleGuestInput,
    loadAdminLiveTables, refreshClubTableStatus,
    openRemoteAdjustModal, closeRemoteAdjustModal, submitRemoteAdjust
});