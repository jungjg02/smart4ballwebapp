// static/js/extras.js
// 부가기능 연동 (2026-12-20): 스코어카드 이미지 공유, 기록 QR 열기,
// 점수판 배경색·상단 문구 적용. 설정값은 부가기능 허브(/extras)에서 저장한다.

function _scorecardHistoryId() {
    const data = (typeof currentScorecardData !== 'undefined') ? currentScorecardData : null;
    return (data && (data.historyId || data.history_id)) || null;
}

function shareScorecardImage() {
    const canvas = document.getElementById('scorecardCanvas');
    if (!canvas) return;
    const data = (typeof currentScorecardData !== 'undefined') ? currentScorecardData : null;
    const historyId = _scorecardHistoryId();
    const recordUrl = historyId ? (location.origin + '/record/' + historyId) : '';
    const filename = (typeof scorecardImageFilename === 'function')
        ? scorecardImageFilename(data) : '당구스코어.png';
    canvas.toBlob(async function (blob) {
        if (!blob) { alert('이미지를 만들지 못했습니다.'); return; }
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                const payload = { files: [file], title: '경기 스코어카드' };
                if (recordUrl) payload.text = '경기 기록: ' + recordUrl;
                await navigator.share(payload);
                return;
            } catch (e) {
                if (e && e.name === 'AbortError') return;
            }
        }
        // 공유를 지원하지 않는 브라우저에서는 다운로드로 대체
        if (typeof downloadScorecardImage === 'function') downloadScorecardImage();
    }, 'image/png');
}

function openRecordQrPage() {
    // 기록번호를 모르면 최신 경기로 추정해 열지 않는다(엉뚱한 경기 QR 방지)
    const historyId = _scorecardHistoryId();
    if (historyId) {
        window.open('/record/' + historyId, '_blank');
    } else {
        alert('이 경기의 기록번호를 아직 받지 못해 QR 페이지를 열 수 없습니다. 전적 히스토리에서 해당 경기의 카드를 다시 열어 주세요.');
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
    const bg = (localStorage.getItem('sb_bg_color') || '').trim();
    const container = modal.querySelector('.modal-container') || modal;
    // CSS의 background !important를 이기도록 인라인 배경이 아닌 --sb-bg
    // 변수로 넘긴다(06_scoreboard_layout.css가 var(--sb-bg, 기본값) 사용).
    if (/^#[0-9a-fA-F]{6}$/.test(bg)) {
        modal.style.setProperty('--sb-bg', bg);
    } else {
        modal.style.removeProperty('--sb-bg');
    }
    container.style.background = '';
    modal.style.background = '';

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
