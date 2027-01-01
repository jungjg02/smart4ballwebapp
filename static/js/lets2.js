// static/js/lets2.js
// Lets 대비 추가 기능 연동 (2026-12-21): 국기·동호회 마크, 경기 문구,
// 표시 토글, 이름 표시, 경기 중 자리/공 교대, 후구, 세로 레이아웃,
// 점수판만 캡처, 추이 그래프. 설정은 /lets2 화면에서 한다.

(function () {
    'use strict';
    let profiles = {};
    let clubMark = { mark_text: '', mark_image: '' };
    let profilesClub = '';
    let profilesLoadedClub = '';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>\"']/g, c =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function meta() {
        try { return JSON.parse(localStorage.getItem('sb_match_meta') || '{}'); } catch (e) { return {}; }
    }
    window.lets2MetaFields = function () {
        const m = meta();
        return {
            match_title: m.match_title || '', match_host: m.match_host || '',
            match_place: m.match_place || '', ball_combo: m.ball_combo || '',
            cue_ball: m.cue_ball || '',
            extra_inning_rule: localStorage.getItem('sb_extra_inning') === '1' ? 1 : 0
        };
    };
    function toggles() {
        try { return JSON.parse(localStorage.getItem('sb_display_toggles') || '{}'); } catch (e) { return {}; }
    }
    async function loadProfiles() {
        const club = (typeof activeClubContext !== 'undefined' && activeClubContext) || '';
        if (!club || club === profilesClub) return;
        profilesClub = club;
        try {
            const r = await fetch('/api/lets2/profiles/' + encodeURIComponent(club), { cache: 'no-store' });
            const d = await r.json();
            profiles = {};
            (d.player_profiles || d.players || []).forEach(p => { profiles[p.name] = p; });
            clubMark = d.club_mark || clubMark;
            profilesLoadedClub = club;
            decorate();
        } catch (e) { /* 표시만 생략 */ }
    }
    function markHtml(flagUrl, prof) {
        // 순서: 태극기 -> 지자체 깃발 -> 동호회 마크. 토글은 현재 동호회 기준,
        // 마크는 선수 소속 동호회, 지자체는 선수 설정 기준. 미선택 선수는 지자체 없음.
        const showFlag = clubMark.show_flag !== false;
        const showMark = clubMark.show_mark !== false;
        const showMuni = clubMark.show_muni_flag !== false;
        const pm = (prof && prof.mark) || {};
        const parts = [];
        if (showFlag && flagUrl) parts.push(`<img src="${esc(flagUrl)}" alt="${prof && prof.country === 'NONE' ? '소속없음' : ''}" style="height:${prof && prof.country === 'NONE' ? '1.1em' : '.85em'};border-radius:2px;">`);
        if (showMuni && prof && prof.muni_flag_url) parts.push(`<img src="${esc(prof.muni_flag_url)}" alt="${esc(prof.municipality_name || '')}" title="${esc((prof.municipality_region || '') + ' ' + (prof.municipality_name || ''))}" style="height:1.1em;border-radius:2px;">`);
        if (showMark && pm.mark_image) parts.push(`<img src="${esc(pm.mark_image)}" alt="" style="height:1.5em;border-radius:4px;">`);
        else if (showMark && pm.mark_text) parts.push(`<span style="font-size:.55em;background:#14532d;color:#fff;padding:1px 6px;border-radius:999px;line-height:1.6;">${esc(pm.mark_text)}</span>`);
        if (!parts.length) return '';
        return `<span class="lets2-markwrap" style="display:inline-flex;align-items:center;gap:4px;vertical-align:middle;margin-right:6px;line-height:0;">${parts.join('')}</span>`;
    }
    let decorating = false;
    function decorate() {
        if (decorating) return;
        decorating = true;
        try { decorateInner(); } finally { decorating = false; }
    }
    function decorateInner() {
        const modal = document.getElementById('scoreModal');
        if (!modal || modal.style.display === 'none') return;
        loadProfiles();
        const t = toggles();
        const nameMode = localStorage.getItem('sb_name_mode') || 'name';
        const players = (typeof sbState !== 'undefined' && sbState.players) || [];

        modal.querySelectorAll('.pro-player-name').forEach((el, idx) => {
            const p = players[idx];
            const prof = (p && profiles[p.name]) || {};
            const pm = prof.mark || {};
            const doneKey = (p && p.name) + nameMode + '|' + profilesLoadedClub + '|' + (prof.club || '') + '|' + (pm.mark_image || '').length + '|' + (pm.mark_text || '') + '|' + (prof.municipality || '') + '|' + (prof.country || '') + '|' + (clubMark.show_flag !== false) + '|' + (clubMark.show_mark !== false) + '|' + (clubMark.show_muni_flag !== false);
            if (!p || el.dataset.lets2Done === doneKey) return;
            let label = p.name;
            if (nameMode === 'nickname' && prof.nickname) label = prof.nickname;
            if (nameMode === 'name_handicap') label = `${p.name} (${p.handicap || p.target * 10})`;
            const flagUrl = prof.flag_url || 'https://flagcdn.com/w80/kr.png';
            const rep = prof.is_representative ? '⭐' : '';
            el.innerHTML = `${markHtml(flagUrl, prof)}${rep}${esc(label)}` +
                el.innerHTML.replace(/^(<span class=\"lets2-markwrap\"[\s\S]*?<\/span>|<img[^>]*>|<span[^>]*>[^<]*<\/span>|[^<])*/, '').replace(/^\s+/, ' ');
            el.dataset.lets2Done = doneKey;
        });

        // 표시 항목 토글
        modal.querySelectorAll('.pro-stat-col').forEach(col => {
            const label = (col.querySelector('.pro-stat-label') || {}).textContent || '';
            let key = null;
            if (label.includes('에버')) key = 'avg';
            else if (label.includes('하이런')) key = 'hr';
            else if (label.includes('득점율')) key = 'rate';
            if (key) col.style.display = t[key] === false ? 'none' : '';
        });
        modal.querySelectorAll('.pro-handicap-box').forEach(el => {
            el.style.display = t.target === false ? 'none' : '';
        });
        modal.querySelectorAll('.pro-rem-box').forEach(el => {
            el.style.display = t.remaining === false ? 'none' : '';
        });
        const inningCircle = modal.querySelector('.pro-started-inning-wrap');
        if (inningCircle) inningCircle.style.display = t.inning === false ? 'none' : '';
        const shotBadge = document.getElementById('shotClockBadge');
        if (shotBadge && t.shotclock === false) shotBadge.style.display = 'none';

        // 경기 문구 배너 (기기별 상단 문구와 함께 표시)
        const m = meta();
        const parts = [m.match_title, m.match_host, m.match_place].filter(Boolean);
        let banner = document.getElementById('sbMatchMetaBanner');
        if (parts.length) {
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'sbMatchMetaBanner';
                banner.style.cssText = 'text-align:center;font-weight:900;color:#7dd3fc;' +
                    'font-size:clamp(15px,2.2vw,28px);padding:5px 10px;';
                const shell = modal.querySelector('.pro-sb-shell') || modal;
                shell.insertBefore(banner, shell.firstChild);
            }
            const text = parts.join(' · ') + (m.ball_combo ? ` · 공 ${m.ball_combo}` : '') +
                (m.cue_ball ? ` · 수구 ${m.cue_ball}` : '');
            if (banner.textContent !== text) banner.textContent = text;
            banner.style.display = 'block';
        } else if (banner) {
            banner.style.display = 'none';
        }

        // 세로 전용 레이아웃
        modal.classList.toggle('lets2-portrait', localStorage.getItem('sb_portrait_mode') === '1');
        // 4인 28:9 초광폭 배치 (2026-12-21)
        modal.classList.toggle('lets2-289', localStorage.getItem('sb_ultrawide_289') === '1');
        // 득점 표시 방식: 단계별(3C·BS 단계만) / 전체(개수까지) (2026-12-21)
        const scoreMode = localStorage.getItem('sb_score_display_mode') || 'full';
        modal.querySelectorAll('.pro-cushion-text').forEach(el => {
            el.style.display = scoreMode === 'stage' ? 'none' : '';
        });
    }



    // 상단 문구: 서버 저장 (관리자 기본, 사용자 테이블 로그인도 수정 가능, 게스트 조회만)
    let bannerState={list:[],current:'',can_edit:false,role:''};
    function bannerClub(){
        return (typeof activeClubContext!=='undefined'&&activeClubContext)||
               (typeof assignedClubName!=='undefined'&&assignedClubName)||
               localStorage.getItem('extras_club')||'';
    }
    function applyBannerNow(){
        if (typeof refreshServerBanner==='function'){ window.sbBannerForce=true; refreshServerBanner(); }
        if (typeof applyScoreboardCustomStyle==='function') applyScoreboardCustomStyle();
    }
    async function bannerApi(action,extra){
        const club=bannerClub(); if(!club) return null;
        const opts={cache:'no-store',headers:{'Content-Type':'application/json'}};
        if(action){ opts.method='POST'; opts.body=JSON.stringify(Object.assign({action:action},extra||{})); }
        try{
            const r=await fetch('/api/extras/banner/'+encodeURIComponent(club)+'?t='+Date.now(),opts);
            const d=await r.json().catch(()=>null);
            if(!r.ok||!d||d.status!=='ok'){ alert((d&&d.message)||'문구 처리에 실패했습니다.'); return null; }
            bannerState=d; renderBannerSection(); return d;
        }catch(e){ alert('문구 서버 연결에 실패했습니다.'); return null; }
    }
    async function loadBanner(){
        const d=await bannerApi(null); if(!d) return;
        if(d.can_edit&&!localStorage.getItem('sb_banner_migrated')){
            let items=[]; try{ items=JSON.parse(localStorage.getItem('sb_banner_list')||'[]'); }catch(e){}
            items=Array.isArray(items)?items.filter(x=>typeof x==='string'&&x.trim()):[];
            const cur=(localStorage.getItem('sb_banner_text')||'').trim();
            if(cur&&!items.includes(cur)) items.unshift(cur);
            if(items.some(v=>!d.list.includes(v))||(!d.current&&cur))
                await bannerApi('merge',{items:items,current:cur});
            localStorage.setItem('sb_banner_migrated','1');
        }
        renderBannerSection();
    }
    function renderBannerSection(){
        const el=document.getElementById('l2_banner_list'); if(!el) return;
        const list=bannerState.list||[]; const cur=bannerState.current||'';
        const can=!!bannerState.can_edit;
        let html='';
        if(!can) html+='<div style="color:#999;font-size:.9em;margin-bottom:6px;">문구 수정은 관리자 또는 사용자 로그인 후 가능합니다.</div>';
        html+=list.length?list.map((v,i)=>
          `<span style="display:inline-flex;align-items:center;gap:6px;margin:4px 6px 4px 0;padding:7px 11px;border-radius:999px;${can?'cursor:pointer;':''}border:2px solid ${v===cur?'#00e676':'#444'};background:${v===cur?'#06351f':'#111'};color:#fff"${can?` onclick="lets2SelectBanner(${i})"`:''}>${v===cur?'✓ ':''}${esc(v)}${can?`<button type="button" title="삭제" style="background:#b91c1c;color:#fff;border:none;padding:2px 8px;border-radius:999px;font-size:.85em;cursor:pointer" onclick="event.stopPropagation();lets2DeleteBanner(${i})">삭제</button>`:''}</span>`).join('')
          :'<span style="color:#999;">저장된 문구가 없습니다.</span>';
        el.innerHTML=html;
        const input=document.getElementById('l2_banner_text');
        if(input){ input.value=cur; input.disabled=!can; }
        const saveBtn=document.getElementById('l2_banner_save');
        if(saveBtn) saveBtn.disabled=!can;
        const offBtn=document.getElementById('l2_banner_off');
        if(offBtn) offBtn.disabled=!can;
    }
    window.lets2SelectBanner=async function(i){
        const v=(bannerState.list||[])[i]; if(v==null) return;
        if(await bannerApi('select',{text:v})) applyBannerNow();
    };
    window.lets2DeleteBanner=async function(i){
        const v=(bannerState.list||[])[i]; if(v==null) return;
        if(await bannerApi('delete',{text:v})) applyBannerNow();
    };
    window.lets2SaveBanner=async function(){
        const input=document.getElementById('l2_banner_text');
        const v=input?input.value.trim():'';
        if(!v){ if(await bannerApi('off')) applyBannerNow(); return; }
        if(await bannerApi('add',{text:v})) applyBannerNow();
    };
    window.lets2BannerOff=async function(){
        if(await bannerApi('off')) applyBannerNow();
    };

    window.lets2SyncDrawerControls = function () {
        const m = meta();
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
        setVal('l2_match_title', m.match_title);
        setVal('l2_match_host', m.match_host);
        setVal('l2_match_place', m.match_place);
        setVal('l2_ball_combo', m.ball_combo);
        setVal('l2_cue_ball', m.cue_ball);
        setChk('l2_extra', localStorage.getItem('sb_extra_inning') === '1');
        setChk('l2_portrait', localStorage.getItem('sb_portrait_mode') === '1');
        setChk('l2_ultrawide', localStorage.getItem('sb_ultrawide_289') === '1');
        setVal('l2_score_mode', localStorage.getItem('sb_score_display_mode') || 'full');
    };

    window.lets2SaveMeta = async function () {
        const m = {
            match_title: document.getElementById('l2_match_title').value.trim(),
            match_host: document.getElementById('l2_match_host').value.trim(),
            match_place: document.getElementById('l2_match_place').value.trim(),
            ball_combo: document.getElementById('l2_ball_combo').value,
            cue_ball: document.getElementById('l2_cue_ball').value
        };
        localStorage.setItem('sb_match_meta', JSON.stringify(m));
        localStorage.setItem('sb_extra_inning', document.getElementById('l2_extra').checked ? '1' : '0');
        localStorage.setItem('sb_portrait_mode', document.getElementById('l2_portrait').checked ? '1' : '0');
        localStorage.setItem('sb_ultrawide_289', document.getElementById('l2_ultrawide').checked ? '1' : '0');
        localStorage.setItem('sb_score_display_mode', document.getElementById('l2_score_mode').value);
        const club = (typeof activeClubContext !== 'undefined' && activeClubContext) || '';
        const table = (typeof activeTableNoContext !== 'undefined' && activeTableNoContext) || null;
        if (club && table) {
            try {
                await fetch('/api/lets2/live-meta', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.assign({ club_name: club, table_no: table },
                        window.lets2MetaFields()))
                });
            } catch (e) { /* 기기 저장만으로 표시 유지 */ }
        }
        if (typeof closeSbDrawers === 'function') closeSbDrawers();
        decorate();
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    };

    function refreshAfterSwap(msg) {
        if (typeof recordAction === 'function') recordAction(msg);
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        if (typeof speak === 'function') speak(msg);
        if (typeof closeSbDrawers === 'function') closeSbDrawers();
        setTimeout(decorate, 60);
    }
    window.lets2SwapSeatsInGame = function () {
        if (typeof sbState === 'undefined' || !sbState.players || sbState.players.length < 2) return;
        const players = sbState.players;
        if (players.length === 2) {
            [players[0], players[1]] = [players[1], players[0]];
            sbState.turn = sbState.turn === 1 ? 2 : 1;
            if (sbState.openingTurn) sbState.openingTurn = sbState.openingTurn === 1 ? 2 : 1;
        } else {
            players.push(players.shift());
            sbState.turn = sbState.turn === 1 ? players.length : sbState.turn - 1;
        }
        players.forEach((p, i) => { p.originalIndex = i; });
        refreshAfterSwap('선수 자리를 교대했습니다.');
    };
    window.lets2SwapBallsInGame = function () {
        if (typeof sbState === 'undefined' || !sbState.players || sbState.players.length < 2) return;
        const players = sbState.players;
        if (players.length === 2) {
            const b = players[0].ball;
            players[0].ball = players[1].ball;
            players[1].ball = b;
        } else {
            players.forEach(p => { p.ball = p.ball === 'yellow' ? 'white' : 'yellow'; });
        }
        const m = meta();
        m.cue_ball = m.cue_ball === '노란공' ? '흰공' : '노란공';
        localStorage.setItem('sb_match_meta', JSON.stringify(m));
        refreshAfterSwap('수구를 변경했습니다.');
    };

    window.lets2CaptureScoreboardOnly = async function () {
        const grid = document.getElementById('sbPlayersGrid');
        if (!grid || typeof html2canvas !== 'function') {
            alert('캡처 기능을 불러오지 못했습니다.');
            return;
        }
        const canvas = await html2canvas(grid, { backgroundColor: '#0e1319', scale: 2 });
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = '점수판_' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '') + '.png';
        a.click();
    };

    window.lets2OpenTrend = async function () {
        const data = (typeof currentScorecardData !== 'undefined') ? currentScorecardData : null;
        const historyId = data && data.historyId;
        if (historyId) window.open('/record/' + historyId + '#trend', '_blank');
        else alert('추이를 볼 경기 기록을 찾지 못했습니다.');
    };

    // 후구 정식 규칙: 기본은 후구 없음. 설정에서 켠 경우에만,
    // 2인전 동점 종료 시 확인 없이 후구 1이닝을 자동 진행한다.
    // 후구에서도 동점이면 무승부로 확정한다 (연장은 1회만).
    function wrapFinish() {
        if (typeof saveAndFinish !== 'function' || saveAndFinish.__lets2Wrapped) return;
        const original = saveAndFinish;
        const wrapped = async function (autoLogoutImmediately, isInningLimitReached) {
            const useExtra = localStorage.getItem('sb_extra_inning') === '1';
            const players = (typeof sbState !== 'undefined' && sbState.players) || [];
            const totalScore = players.reduce((sum, p) => sum + (Number(p.score) || 0), 0);
            if (useExtra && !autoLogoutImmediately && players.length === 2
                && sbState.isMatchStarted && !sbState.__lets2ExtraPlayed
                && (totalScore > 0 || isInningLimitReached)) {
                let isTie = false;
                if (typeof determineMatchResult === 'function') {
                    try {
                        const cfg = sbState.cushionConfig || { c3: 0, free: 0 };
                        const totalCushions = Math.max(0, (cfg.c3 || 0) + (cfg.free || 0));
                        isTie = determineMatchResult(sbState, !!isInningLimitReached, totalCushions).matchWinner === '무승부';
                    } catch (e) { isTie = false; }
                } else {
                    const pct = players.map(p => p.score / Math.max(1, p.target || 1));
                    isTie = Math.abs(pct[0] - pct[1]) < 1e-9;
                }
                if (isTie) {
                    sbState.__lets2ExtraPlayed = true;
                    sbState.extraInningPlayed = true;
                    sbState.matchFinished = false;
                    sbState.limitReached = false;
                    if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
                    sbState.inning = (sbState.inning || 1) + 1;
                    // 후구는 정확히 1이닝: 제한이 없거나 더 작으면 후구 이닝으로 맞춘다.
                    if (!sbState.inningLimit || sbState.inningLimit < sbState.inning) {
                        sbState.inningLimit = sbState.inning;
                    }
                    sbState.turn = sbState.openingTurn || 1;
                    players.forEach((p, i) => {
                        p.inningsCount = Math.max(p.inningsCount || 0,
                            i + 1 === sbState.turn ? sbState.inning : sbState.inning - 1);
                        p.currentInningRun = 0;
                    });
                    sbState.isMatchStarted = true;
                    if (typeof recordAction === 'function') {
                        recordAction(`후구 연장 이닝 시작 (${sbState.inning}이닝 · 동점)`);
                    }
                    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                    if (typeof showInlineScoreboardNotice === 'function') {
                        showInlineScoreboardNotice('🔁 <strong>동점입니다. 후구 1이닝</strong>을 진행합니다.', 4000);
                    }
                    if (typeof speak === 'function') speak('동점입니다. 후구 연장 이닝을 시작합니다.');
                    if (typeof startProMatchClock === 'function') startProMatchClock();
                    if (typeof resetShotClock === 'function') resetShotClock();
                    if (typeof resetMatchInactivityTimer === 'function') resetMatchInactivityTimer();
                    return;
                }
            }
            return original.apply(this, arguments);
        };
        wrapped.__lets2Wrapped = true;
        window.saveAndFinish = wrapped;
    }

    // 초성 검색: 선수 검색 입력들에 적용
    const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
    function chosung(s) {
        let o = '';
        for (const ch of String(s || '')) {
            const c = ch.charCodeAt(0);
            o += (c >= 0xAC00 && c <= 0xD7A3) ? CHO[Math.floor((c - 0xAC00) / 588)] : ch;
        }
        return o;
    }
    window.lets2Chosung = chosung;
    window.lets2NameMatches = function (name, q) {
        q = String(q || '').trim();
        if (!q) return true;
        return String(name).includes(q) || chosung(name).includes(q.replace(/\s/g, ''));
    };

    const style = document.createElement('style');
    style.textContent = `
      #scoreModal.lets2-portrait .pro-sb-shell {
        transform: none !important; width: 100vw !important; height: 100dvh !important;
        max-width: 100vw !important; max-height: 100dvh !important; left: 0 !important; top: 0 !important;
      }
      #scoreModal.lets2-portrait .pro-sb-board {
        grid-template-columns: 1fr !important;
        grid-template-rows: repeat(auto-fit, minmax(0, 1fr)) !important;
        overflow-y: auto !important;
      }
      @media (orientation: portrait) {
        #scoreModal.lets2-portrait .pro-sb-shell { position: fixed !important; }
      }
      #scoreModal.lets2-289 .pro-sb-shell {
        width: min(100vw, calc(100dvh * 28 / 9)) !important;
        height: min(100dvh, calc(100vw * 9 / 28)) !important;
        max-width: 100vw !important; max-height: 100dvh !important;
        margin: auto !important;
      }
      #scoreModal.lets2-289 .pro-sb-board {
        grid-template-columns: repeat(4, 1fr) !important;
      }`;
    document.head.appendChild(style);

    document.addEventListener('DOMContentLoaded', function () {
        wrapFinish();
        const modal = document.getElementById('scoreModal');
        if (modal && window.MutationObserver) {
            let queued = false;
            new MutationObserver(function () {
                if (queued) return;
                queued = true;
                requestAnimationFrame(function () { queued = false; decorate(); });
            }).observe(modal, { attributes: true, attributeFilter: ['style', 'class'],
                                childList: true, subtree: true });
        }
        decorate();
    });
})();
