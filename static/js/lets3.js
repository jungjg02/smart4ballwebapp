// static/js/lets3.js
// Lets 잔여 기능 연동 (2026-12-21): 홈 응원 문구 배너.
// 설정(음성·득점 표시·언어·28:9·내보내기·정리)은 /extras 허브에서 한다.

(function () {
    'use strict';

    async function loadCheer() {
        if (localStorage.getItem('sb_cheer_enabled') === '0') return;
        const club = (typeof activeClubContext !== 'undefined' && activeClubContext)
            || localStorage.getItem('extras_club') || '';
        if (!club) return;
        const player = localStorage.getItem('sb_cheer_player') || '';
        try {
            const r = await fetch('/api/lets3/cheer/' + encodeURIComponent(club) +
                (player ? '?player=' + encodeURIComponent(player) : ''),
                { cache: 'no-store' });
            const d = await r.json();
            if (!d.sentence) return;
            let banner = document.getElementById('lets3CheerBanner');
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'lets3CheerBanner';
                banner.style.cssText = 'margin:8px 0;padding:10px 14px;border-radius:10px;' +
                    'background:linear-gradient(90deg,#14532d,#0b1e3a);color:#fff;' +
                    'font-weight:900;font-size:1.02em;border:1px solid #00e676;';
                const container = document.getElementById('mainAppContainer');
                if (!container) return;
                container.insertBefore(banner, container.children[1] || null);
            }
            banner.textContent = d.sentence;
        } catch (e) { /* 응원 문구는 표시만 생략 */ }
    }

    document.addEventListener('DOMContentLoaded', function () {
        loadCheer();
        setInterval(loadCheer, 120000);
    });
    window.lets3LoadCheer = loadCheer;
})();
