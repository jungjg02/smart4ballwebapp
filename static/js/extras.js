// static/js/extras.js
// 부가기능 연동 (2026-12-20): 스코어카드 이미지 공유, 기록 QR 열기,
// 점수판 배경색·상단 문구 적용. 설정값은 부가기능 허브(/extras)에서 저장한다.

function shareScorecardImage() {
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas) return;
    canvas.toBlob(async function (blob) {
        if (!blob) { alert('이미지를 만들지 못했습니다.'); return; }
        const file = new File([blob], '당구스코어.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({ files: [file], title: '경기 스코어카드' });
                return;
            } catch (e) {
                if (e && e.name === 'AbortError') return;
            }
        }
        // 공유를 지원하지 않는 브라우저에서는 다운로드로 대체
        if (typeof downloadScorecardImage === 'function') downloadScorecardImage();
    }, 'image/png');
}

async function openRecordQrPage() {
    const data = (typeof currentScorecardData !== 'undefined') ? currentScorecardData : null;
    let historyId = data && data.historyId ? data.historyId : null;
    if (!historyId && data && data.clubName) {
        try {
            const r = await fetch('/api/clubs/history/' + encodeURIComponent(data.clubName) + '?t=' + Date.now(), { cache: 'no-store' });
            const rows = await r.json();
            if (Array.isArray(rows) && rows.length) historyId = rows[0].id;
        } catch (e) { /* 아래에서 안내 */ }
    }
    if (historyId) {
        window.open('/record/' + historyId, '_blank');
    } else {
        alert('공유할 경기 기록을 찾지 못했습니다. 부가기능(/extras)에서 기록 주소를 확인하세요.');
    }
}

let sbServerBanner = null;  // 서버 선택 문구 (null=미조회, ''=꺼짐)
let sbBannerFetchAt = 0;
function sbBannerClub() {
    return (typeof activeClubContext !== 'undefined' && activeClubContext) ||
           (typeof assignedClubName !== 'undefined' && assignedClubName) ||
           localStorage.getItem('extras_club') || '';
}
function refreshServerBanner() {
    const club = sbBannerClub();
    if (!club) return;
    if (window.sbBannerForce) { window.sbBannerForce = false; sbBannerFetchAt = 0; }
    if (Date.now() - sbBannerFetchAt < 5000) return;
    sbBannerFetchAt = Date.now();
    fetch('/api/extras/banner/' + encodeURIComponent(club) + '?t=' + Date.now(),
          { cache: 'no-store' })
        .then(r => r.json())
        .then(d => {
            if (d && d.status === 'ok') {
                sbServerBanner = (d.current || '').trim();
                applyScoreboardCustomStyle();
            }
        })
        .catch(() => { /* 조회 실패 시 localStorage 폴백 유지 */ });
}
window.refreshServerBanner = refreshServerBanner;

function applyScoreboardCustomStyle() {
    const modal = document.getElementById('scoreModal');
    if (!modal) return;
    const bg = localStorage.getItem('sb_bg_color') || '';
    const container = modal.querySelector('.modal-container') || modal;
    container.style.background = bg || '';
    modal.style.background = bg || '';

    refreshServerBanner();
    const bannerText = (sbServerBanner !== null)
        ? sbServerBanner
        : (localStorage.getItem('sb_banner_text') || '').trim();
    let banner = document.getElementById('sbCustomBanner');
    if (bannerText) {
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'sbCustomBanner';
            banner.style.cssText = 'text-align:center;font-weight:bold;color:#ffdf33;' +
                'font-size:clamp(16px,2.4vw,30px);padding:6px 10px;letter-spacing:.02em;';
            container.insertBefore(banner, container.firstChild);
        }
        banner.textContent = bannerText;
        banner.style.display = 'block';
    } else if (banner) {
        banner.style.display = 'none';
    }
}

document.addEventListener('DOMContentLoaded', function () {
    applyScoreboardCustomStyle();
    // 점수판이 열릴 때마다 다시 적용 (설정을 바꾼 뒤 새로고침 없이 반영)
    const modal = document.getElementById('scoreModal');
    if (modal && window.MutationObserver) {
        new MutationObserver(function () {
            if (modal.style.display && modal.style.display !== 'none') {
                applyScoreboardCustomStyle();
            }
        }).observe(modal, { attributes: true, attributeFilter: ['style', 'class'] });
    }
});

window.shareScorecardImage = shareScorecardImage;
window.openRecordQrPage = openRecordQrPage;
window.applyScoreboardCustomStyle = applyScoreboardCustomStyle;
