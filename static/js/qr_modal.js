// static/js/qr_modal.js
// 모바일 라이브 점수판 QR 코드 팝업 제어 및 동호회별 구분 링크 생성 스크립트

function buildLiveViewerUrl(matchId, clubName = '') {
    const cleanId = parseInt(matchId, 10) || 1;
    const cleanClub = String(clubName || '').trim();
    const baseUrl = `${window.location.protocol}//${window.location.host}/viewer/${encodeURIComponent(cleanId)}`;
    if (cleanClub && cleanId < 100) {
        return `${baseUrl}?club=${encodeURIComponent(cleanClub)}`;
    }
    return baseUrl;
}

// 1. 점수판 모달 및 테이블 연동 전역 함수
function openLiveQR() {
    let matchId = 1;
    let clubNameParam = '';

    if (typeof activeClubContext !== 'undefined' && activeClubContext && typeof activeTableNoContext !== 'undefined' && activeTableNoContext) {
        matchId = activeTableNoContext;
        clubNameParam = String(activeClubContext).trim();
    } else if (typeof currentRIdx !== 'undefined' && currentRIdx !== null && typeof currentMIdx !== 'undefined' && currentMIdx !== null) {
        matchId = (currentRIdx + 1) * 100 + (currentMIdx + 1);
    } else if (typeof assignedClubName !== 'undefined' && assignedClubName && typeof assignedTableNo !== 'undefined' && assignedTableNo) {
        matchId = assignedTableNo;
        clubNameParam = String(assignedClubName).trim();
    }

    const viewerUrl = buildLiveViewerUrl(matchId, clubNameParam);

    const imgEl = document.getElementById('qrModalImg');
    if (imgEl && typeof window.renderLocalQr === 'function') {
        try {
            window.renderLocalQr(imgEl, viewerUrl, 180);
        } catch (e) {
            console.error('QR 생성 실패:', e);
        }
    }

    const linkEl = document.getElementById('qrViewerLink');
    if (linkEl) {
        linkEl.href = viewerUrl;
        linkEl.innerText = viewerUrl;
    }

    const overlay = document.getElementById('qrModalOverlay');
    if (overlay) {
        overlay.style.zIndex = '4750';
        overlay.style.display = 'flex';
    }
}

function closeLiveQR() {
    const overlay = document.getElementById('qrModalOverlay');
    if (overlay) overlay.style.display = 'none';

    const scoreModal = document.getElementById('scoreModal');
    if (scoreModal && scoreModal.style.display === 'flex' && typeof enableScreenWakeLock === 'function') {
        enableScreenWakeLock();
    }
}

// 배경 오버레이 클릭 시 닫기 이벤트 리스너 등록
document.addEventListener('DOMContentLoaded', function() {
    const overlay = document.getElementById('qrModalOverlay');
    if (overlay) {
        overlay.addEventListener('click', function(e) {
            if (e.target.id === 'qrModalOverlay') {
                closeLiveQR();
            }
        });
    }
});

// 2. 외부 또는 단독 호출용 QRViewerModal 객체
const QRViewerModal = {
    init() {
        if (document.getElementById('qr-modal')) return;

        const modalHtml = `
            <div id="qr-modal" style="
                display: none;
                position: fixed;
                top: 0; left: 0; width: 100%; height: 100%;
                background: rgba(0, 0, 0, 0.85);
                z-index: 99999;
                justify-content: center;
                align-items: center;
            ">
                <div style="
                    background: #1e1e1e;
                    border: 2px solid var(--accent, #00e676);
                    border-radius: 12px;
                    padding: 24px;
                    width: 90%;
                    max-width: 320px;
                    text-align: center;
                    box-shadow: 0 4px 20px rgba(0,0,0,0.8);
                ">
                    <h3 style="color: var(--accent, #00e676); margin-top: 0; margin-bottom: 8px; font-size: 18px;">📱 모바일 라이브 점수판</h3>
                    <p style="color: #aaa; font-size: 13px; margin-bottom: 16px; line-height: 1.4;">
                        스마트폰 카메라로 스캔하면<br>내 폰에서 실시간 점수를 볼 수 있습니다.
                    </p>
                    <div style="
                        background: #ffffff;
                        padding: 10px;
                        border-radius: 8px;
                        display: inline-block;
                        margin-bottom: 12px;
                    ">
                        <canvas id="qr-modal-img" role="img" aria-label="QR Code" style="display: block; width: 180px; height: 180px;"></canvas>
                    </div>
                    <div style="margin-bottom: 14px;">
                        <a id="qr-modal-link" href="#" target="_blank" style="color: #38bdf8; font-size: 12px; word-break: break-all; text-decoration: none;"></a>
                    </div>
                    <div>
                        <button type="button" onclick="QRViewerModal.close()" style="
                            background: #ff5252;
                            color: #ffffff;
                            border: none;
                            padding: 8px 24px;
                            border-radius: 6px;
                            cursor: pointer;
                            font-size: 14px;
                            font-weight: bold;
                        ">닫기</button>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);

        document.getElementById('qr-modal').addEventListener('click', (e) => {
            if (e.target.id === 'qr-modal') {
                this.close();
            }
        });
    },

    open(matchId, clubName = '') {
        this.init();
        const viewerUrl = buildLiveViewerUrl(matchId, clubName);

        const imgEl = document.getElementById('qr-modal-img');
        if (imgEl && typeof window.renderLocalQr === 'function') {
            try {
                window.renderLocalQr(imgEl, viewerUrl, 180);
            } catch (e) {
                console.error('QR 생성 실패:', e);
            }
        }
        const linkEl = document.getElementById('qr-modal-link');
        if (linkEl) {
            linkEl.href = viewerUrl;
            linkEl.innerText = viewerUrl;
        }
        const modal = document.getElementById('qr-modal');
        if (modal) modal.style.display = 'flex';
    },

    close() {
        const modal = document.getElementById('qr-modal');
        if (modal) {
            modal.style.display = 'none';
        }
    }
};

window.buildLiveViewerUrl = buildLiveViewerUrl;
window.QRViewerModal = QRViewerModal;
window.openLiveQR = openLiveQR;
window.closeLiveQR = closeLiveQR;