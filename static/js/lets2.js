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
            (d.players || []).forEach(p => { profiles[p.name] = p; });
            clubMark = d.club_mark || clubMark;
            profilesLoadedClub = club;
            decorate();
        } catch (e) { /* 표시만 생략 */ }
    }
    function markHtml(flagUrl) {
        const showFlag = clubMark.show_flag !== false;
        const showMark = clubMark.show_mark !== false;
        if (showMark && clubMark.mark_image) {
            const flag = (showFlag && flagUrl) ? `<img src="${flagUrl}" alt="" style="position:absolute;left:-40%;top:38%;height:24%;border-radius:1px;box-shadow:0 0 2px rgba(0,0,0,.6);">` : '';
            return `<span class="lets2-markwrap" style="position:relative;display:inline-block;vertical-align:middle;margin-left:.62em;margin-right:6px;line-height:0;"><img src="${clubMark.mark_image}" alt="" style="height:1.5em;border-radius:4px;">${flag}</span>`;
        }
        if (showFlag && flagUrl) {
            return `<span class="lets2-markwrap" style="display:inline-block;vertical-align:middle;margin-right:6px;line-height:0;"><img src="${flagUrl}" alt="" style="height:1em;border-radius:2px;"></span>`;
        }
        if (showMark && clubMark.mark_text) {
            return `<span style="font-size:.55em;background:#14532d;color:#fff;padding:1px 6px;border-radius:999px;vertical-align:middle;margin-right:4px;">${esc(clubMark.mark_text)}</span>`;
        }
        return '';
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
            const doneKey = p.name + nameMode + '|' + profilesLoadedClub + '|' + (clubMark.mark_image || '').length + '|' + (clubMark.show_flag !== false) + '|' + (clubMark.show_mark !== false);
            if (!p || el.dataset.lets2Done === doneKey) return;
            const prof = profiles[p.name] || {};
            let label = p.name;
            if (nameMode === 'nickname' && prof.nickname) label = prof.nickname;
            if (nameMode === 'name_handicap') label = `${p.name} (${p.handicap || p.target * 10})`;
            const flagUrl = prof.flag_url || 'https://flagcdn.com/w80/kr.png';
            const rep = prof.is_representative ? '⭐' : '';
            el.innerHTML = `${markHtml(flagUrl)}${rep}${esc(label)}` +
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
        ensurePanelButton(modal);
    }

    function ensurePanelButton(modal) {
        if (document.getElementById('lets2PanelBtn')) return;
        const btn = document.createElement('button');
        btn.id = 'lets2PanelBtn';
        btn.type = 'button';
        btn.textContent = '🎱 경기 설정';
        btn.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:2600;background:#14532d;' +
            'color:#fff;font-weight:900;border:2px solid #00e676;border-radius:999px;padding:8px 14px;cursor:pointer;';
        btn.onclick = openPanel;
        document.body.appendChild(btn);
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

    function openPanel() {
        closePanel();
        const m = meta();
        const panel = document.createElement('div');
        panel.id = 'lets2Panel';
        panel.style.cssText = 'position:fixed;inset:0;z-index:2700;background:rgba(0,0,0,.72);' +
            'display:flex;align-items:center;justify-content:center;padding:14px;';
        panel.innerHTML = `
        <div style="background:#181c20;color:#eee;border:2px solid #00e676;border-radius:14px;
                    padding:18px;max-width:520px;width:100%;max-height:92vh;overflow:auto;">
          <h3 style="margin:0 0 12px;color:#00e676;">🎱 경기 문구 · 공 · 자리</h3>
          ${[['match_title', '경기명', m.match_title], ['match_host', '주관', m.match_host],
             ['match_place', '장소', m.match_place]].map(([k, label, v]) =>
            `<label style="display:block;margin:8px 0;">${label}
               <input id="l2_${k}" type="text" value="${esc(v || '')}"
                 style="width:100%;padding:9px;background:#111;color:#fff;border:1px solid #444;border-radius:6px;"></label>`).join('')}
          <label style="display:block;margin:8px 0;">공 조합
            <select id="l2_ball_combo" style="width:100%;padding:9px;background:#111;color:#fff;border:1px solid #444;border-radius:6px;">
              ${['', '흰·노랑·빨강', '흰·노랑·흰', '노랑·흰·빨강', '흰·빨강·노랑'].map(v =>
                `<option value="${v}" ${v === (m.ball_combo || '') ? 'selected' : ''}>${v || '기본'}</option>`).join('')}
            </select></label>
          <label style="display:block;margin:8px 0;">수구(내 공)
            <select id="l2_cue_ball" style="width:100%;padding:9px;background:#111;color:#fff;border:1px solid #444;border-radius:6px;">
              ${['', '흰공', '노란공'].map(v =>
                `<option value="${v}" ${v === (m.cue_ball || '') ? 'selected' : ''}>${v || '자동'}</option>`).join('')}
            </select></label>
          <label style="display:block;margin:10px 0;">
            <input id="l2_extra" type="checkbox" ${localStorage.getItem('sb_extra_inning') === '1' ? 'checked' : ''}>
            후구 사용 (동점 시 연장 이닝)</label>
          <label style="display:block;margin:10px 0;">
            <input id="l2_portrait" type="checkbox" ${localStorage.getItem('sb_portrait_mode') === '1' ? 'checked' : ''}>
            세로 전용 레이아웃</label>
          <label style="display:block;margin:10px 0;">
            <input id="l2_ultrawide" type="checkbox" ${localStorage.getItem('sb_ultrawide_289') === '1' ? 'checked' : ''}>
            4인 28:9 초광폭 배치</label>
          <label style="display:block;margin:10px 0;">득점 표시 방식
            <select id="l2_score_mode" style="width:100%;padding:9px;background:#111;color:#fff;border:1px solid #444;border-radius:6px;">
              <option value="full" ${(localStorage.getItem('sb_score_display_mode') || 'full') === 'full' ? 'selected' : ''}>전체 표시 (3C·뱅크샷 개수까지)</option>
              <option value="stage" ${localStorage.getItem('sb_score_display_mode') === 'stage' ? 'selected' : ''}>단계별 표시 (현재 단계만)</option>
            </select></label>

          <div style="margin:14px 0;padding-top:12px;border-top:1px solid #333;">
            <div style="font-weight:bold;margin-bottom:6px;">상단 문구</div>
            <div id="l2_banner_list"></div>
            <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
              <input id="l2_banner_text" type="text" placeholder="새 문구 입력"
                style="flex:1;min-width:180px;padding:9px;background:#111;color:#fff;border:1px solid #444;border-radius:6px;">
              <button type="button" id="l2_banner_save" onclick="lets2SaveBanner()" style="background:#00e676;color:#000;font-weight:900;border:none;padding:9px 14px;border-radius:8px;cursor:pointer;">문구 저장</button>
              <button type="button" id="l2_banner_off" onclick="lets2BannerOff()" style="background:#334155;color:#fff;font-weight:bold;border:none;padding:9px 14px;border-radius:8px;cursor:pointer;">끄기</button>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
            <button type="button" onclick="lets2SaveMeta()" style="background:#00e676;color:#000;font-weight:900;border:none;padding:10px 16px;border-radius:8px;cursor:pointer;">저장</button>
            <button type="button" onclick="lets2SwapSeatsInGame()" style="background:#334155;color:#fff;font-weight:bold;border:none;padding:10px 14px;border-radius:8px;cursor:pointer;">⇄ 자리 바꾸기(경기 중)</button>
            <button type="button" onclick="lets2SwapBallsInGame()" style="background:#334155;color:#fff;font-weight:bold;border:none;padding:10px 14px;border-radius:8px;cursor:pointer;">⚪ 수구 변경(경기 중)</button>
            <button type="button" onclick="lets2CaptureScoreboardOnly()" style="background:#334155;color:#fff;font-weight:bold;border:none;padding:10px 14px;border-radius:8px;cursor:pointer;">📸 점수판만 캡처</button>
            <a href="/lets2" target="_blank" style="background:#334155;color:#fff;font-weight:bold;padding:10px 14px;border-radius:8px;text-decoration:none;">선수·프리셋 설정</a>
            <button type="button" onclick="lets2ClosePanel()" style="background:#b91c1c;color:#fff;font-weight:bold;border:none;padding:10px 14px;border-radius:8px;cursor:pointer;">닫기</button>
          </div>
        </div>`;
        document.body.appendChild(panel);
        renderBannerSection();
        loadBanner();
    }
    function closePanel() {
        const p = document.getElementById('lets2Panel');
        if (p) p.remove();
    }
    window.lets2ClosePanel = closePanel;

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
        closePanel();
        decorate();
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
    };

    function refreshAfterSwap(msg) {
        if (typeof recordAction === 'function') recordAction(msg);
        if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
        if (typeof speak === 'function') speak(msg);
        closePanel();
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
        closePanel();
        const canvas = await html2canvas(grid, { backgroundColor: '#0e1319', scale: 2 });
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = '점수판_' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '') + '.png';
        a.click();
    };

    window.lets2OpenTrend = async function () {
        const data = (typeof currentScorecardData !== 'undefined') ? currentScorecardData : null;
        let historyId = data && data.historyId;
        if (!historyId && data && data.clubName) {
            try {
                const r = await fetch('/api/clubs/history/' + encodeURIComponent(data.clubName),
                    { cache: 'no-store' });
                const rows = await r.json();
                if (Array.isArray(rows) && rows.length) historyId = rows[0].id;
            } catch (e) { /* 안내로 */ }
        }
        if (historyId) window.open('/record/' + historyId + '#trend', '_blank');
        else alert('추이를 볼 경기 기록을 찾지 못했습니다.');
    };

    // 후구: 동점으로 종료하려 하면 연장 이닝을 제안한다.
    function wrapFinish() {
        if (typeof saveAndFinish !== 'function' || saveAndFinish.__lets2Wrapped) return;
        const original = saveAndFinish;
        const wrapped = async function () {
            const useExtra = localStorage.getItem('sb_extra_inning') === '1';
            const players = (typeof sbState !== 'undefined' && sbState.players) || [];
            if (useExtra && players.length === 2 && !sbState.__lets2ExtraPlayed) {
                const pct = players.map(p => p.score / Math.max(1, p.target || 1));
                if (Math.abs(pct[0] - pct[1]) < 1e-9 &&
                    confirm('동점입니다. 후구 1이닝을 더 진행하시겠습니까?')) {
                    sbState.__lets2ExtraPlayed = true;
                    sbState.inning = (sbState.inning || 1) + 1;
                    if (sbState.inningLimit && sbState.inningLimit < sbState.inning) {
                        sbState.inningLimit = sbState.inning;
                    }
                    sbState.turn = sbState.openingTurn || 1;
                    players.forEach((p, i) => {
                        p.inningsCount = Math.max(p.inningsCount || 0,
                            i + 1 === sbState.turn ? sbState.inning : sbState.inning - 1);
                        p.currentInningRun = 0;
                    });
                    sbState.isMatchStarted = true;
                    if (typeof updateScoreboardUI === 'function') updateScoreboardUI();
                    if (typeof speak === 'function') speak('후구 연장 이닝을 시작합니다.');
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
