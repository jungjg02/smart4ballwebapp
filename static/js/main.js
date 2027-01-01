// static/js/main.js
// 클라이언트 메인 부트스트랩, 탭 네비게이션 전환(시스템 관리자 · 동호회 전용 운영자 · 일반 당구대 권한 분기), 키보드 단축키 이벤트 매핑, 전역 모달 인터랙션 바인딩

// =========================================================================
// 1. 탭 네비게이션 전환 제어
// =========================================================================

function switchTab(tabId) {
    const tabContainer = document.querySelector('.tab-container');
    const isSysAdmin = (typeof currentUserRole !== 'undefined' && currentUserRole === 'admin');
    const isClubMgr = (typeof currentUserRole !== 'undefined' && currentUserRole === 'club_admin');

    // 일반 사용자 모드(당구대 태블릿)일 때 대진표/설정 탭 전환 차단 및 상단 탭 버튼 숨김 유지
    if (!isSysAdmin && !isClubMgr) {
        if (tabContainer) tabContainer.style.display = 'none';
        if (tabId === 'bracket' || tabId === 'settings') {
            return;
        }
    } else {
        if (tabContainer) tabContainer.style.display = '';
    }

    // 동호회 전용 운영자(club_admin)일 때 타 동호회 탭 전환 원천 차단 (본인 동호회로 고정)
    if (isClubMgr && assignedClubName) {
        const allowedClubTabId = 'club-' + assignedClubName.replace(/\s/g, '');
        if (tabId.startsWith('club-') && tabId !== allowedClubTabId) {
            tabId = allowedClubTabId;
        }
    }

    // 설정에서 '대진표 & 전체 전적' 탭이 숨김 처리된 경우 전환 차단 및 기본 탭으로 유도
    if (tabId === 'bracket' && typeof currentBracketTabVisible !== 'undefined' && !currentBracketTabVisible) {
        if (typeof applyBracketTabVisibility === 'function') {
            applyBracketTabVisibility();
        }
        if (isClubMgr && assignedClubName) {
            tabId = 'club-' + assignedClubName.replace(/\s/g, '');
        } else {
            tabId = 'settings';
        }
    }

    // 복귀 대상 탭이 없으면(동호회 탭 재생성·이름 변경 등) 활성 탭을
    // 먼저 지우지 않는다. 지운 뒤 대상이 없으면 검정화면이 된다 (2027-01-02).
    if (!document.getElementById(`tab-${tabId}`)) {
        const fallbackId = (isClubMgr && assignedClubName)
            ? 'club-' + assignedClubName.replace(/\s/g, '')
            : (document.getElementById('tab-settings') ? 'settings' : null);
        if (fallbackId && fallbackId !== tabId && document.getElementById(`tab-${fallbackId}`)) {
            tabId = fallbackId;
        } else {
            return; // 현재 활성 화면 유지
        }
    }

    // 모든 탭 버튼 및 콘텐츠 비활성화
    const allButtons = document.querySelectorAll('.tab-btn');
    const allContents = document.querySelectorAll('.tab-content');

    allButtons.forEach(btn => btn.classList.remove('active'));
    allContents.forEach(content => content.classList.remove('active'));

    // 활성화할 탭 콘텐츠 탐색
    const targetContent = document.getElementById(`tab-${tabId}`);
    if (targetContent) {
        targetContent.classList.add('active');
    }

    // 활성화할 탭 버튼 스타일 동기화
    allButtons.forEach(btn => {
        const onclickAttr = btn.getAttribute('onclick') || '';
        const dataTabId = btn.getAttribute('data-tab-id') || '';
        if (onclickAttr.includes(`'${tabId}'`) || dataTabId === tabId) {
            btn.classList.add('active');
        }
    });

    // 상단 대진표 탭 표시 여부 상태 동기화
    if (typeof applyBracketTabVisibility === 'function') {
        applyBracketTabVisibility();
    }

    // 탭별 진입 시 추가 데이터 갱신 작업
    if (tabId === 'bracket') {
        fetchData();
    } else if (tabId === 'settings') {
        if (isSysAdmin) {
            loadClubsAndPlayers();
            loadTableUsers();
            loadSpecialUsers();
            loadSystemConfig();
            if (typeof loadAutoBackupList === 'function') {
                loadAutoBackupList();
            }
        } else if (isClubMgr) {
            loadClubsAndPlayers();
            loadTableUsers();
            loadSystemConfig();
        }
    } else if (tabId.startsWith('club-')) {
        const clubSlug = tabId.replace('club-', '');
        const targetClub = cachedClubs.find(c => c.name.replace(/\s/g, '') === clubSlug);
        const realClubName = targetClub
            ? targetClub.name
            : (isClubMgr && assignedClubName ? assignedClubName : clubSlug);

        if (isSysAdmin || (isClubMgr && realClubName === assignedClubName)) {
            loadAdminLiveTables(realClubName);
        }
        loadClubHistory(realClubName);
    }
}

// =========================================================================
// 2. 키보드 단축키 (심판 키패드 및 컨트롤러 연동)
// =========================================================================


const KEYBOARD_SHORTCUTS = [
    ['↑ 또는 +', '득점 (+1점)'],
    ['↓ 또는 -', '파울 (-1점)'],
    ['→ 또는 스페이스', '다음 턴'],
    ['←', '이전 이닝 취소'],
    ['Z', '점수 취소 (Undo)'],
    ['P', '일시정지 / 계속'],
    ['? 또는 H', '단축키 도움말'],
    ['Esc', '닫기 / 도움말 닫기']
];

function toggleKeyboardHelp(forceOpen) {
    let overlay = document.getElementById('keyboardHelpOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'keyboardHelpOverlay';
        overlay.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(0,0,0,0.72);z-index:4900;align-items:center;justify-content:center;';
        overlay.innerHTML = '<div style="background:#141a22;color:#fff;border:1px solid #334155;border-radius:14px;padding:22px 26px;max-width:min(92vw,460px);box-shadow:0 18px 50px rgba(0,0,0,.55);">'
            + '<h3 style="margin:0 0 14px;">⌨️ 키보드 단축키</h3>'
            + '<table style="border-collapse:collapse;width:100%;font-size:1.02em;">'
            + KEYBOARD_SHORTCUTS.map(([k, d]) =>
                `<tr><td style="padding:6px 14px 6px 0;font-weight:900;color:#00e676;white-space:nowrap;">${k}</td><td style="padding:6px 0;">${d}</td></tr>`).join('')
            + '</table>'
            + '<button type="button" onclick="toggleKeyboardHelp(false)" style="margin-top:16px;width:100%;padding:11px;border:none;border-radius:8px;background:#00e676;color:#000;font-weight:900;cursor:pointer;">닫기 (Esc)</button>'
            + '</div>';
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) toggleKeyboardHelp(false);
        });
        document.body.appendChild(overlay);
    }
    const open = forceOpen !== undefined ? !!forceOpen : overlay.style.display !== 'flex';
    overlay.style.display = open ? 'flex' : 'none';
    return open;
}
window.toggleKeyboardHelp = toggleKeyboardHelp;
window.KEYBOARD_SHORTCUTS = KEYBOARD_SHORTCUTS;

function setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
        // 모달창 또는 폼 입력 중일 때는 기본 키보드 입력 유지
        const activeElem = document.activeElement;
        const isInputField = activeElem && (
            activeElem.tagName === 'INPUT' ||
            activeElem.tagName === 'TEXTAREA' ||
            activeElem.tagName === 'SELECT' ||
            activeElem.isContentEditable
        );

        if (isInputField || e.isComposing) return;
        // Ctrl+Z(점수 취소)만 허용하고 나머지 수정자 조합은 브라우저 기본 동작 유지
        if ((e.ctrlKey || e.metaKey) && !(e.key === 'z' || e.key === 'Z')) return;
        if (e.altKey) return;

        const scoreModal = document.getElementById('scoreModal');
        const isScoreModalOpen = scoreModal && scoreModal.style.display === 'flex';

        if (isScoreModalOpen) {
            const helpOpen = document.getElementById('keyboardHelpOverlay')?.style.display === 'flex';
            const drawerOpen = document.getElementById('sbDrawerOverlay')?.style.display === 'flex'
                || document.getElementById('sbCloseConfirmOverlay')?.style.display === 'flex';
            // 선수 선택·일시정지·미조작/자동 로그아웃 오버레이가 떠 있는 동안에는
            // 득점·턴 단축키가 뒤의 점수판에 닿지 않게 막는다 (2027-01-01).
            const playerSelectOpen = document.getElementById('sbPlayerSelectOverlay')?.style.display === 'flex';
            const pauseOpen = document.getElementById('pauseModalOverlay')?.style.display === 'flex';
            const inactivityOpen = document.getElementById('inactivityWarningOverlay')?.style.display === 'flex'
                || document.getElementById('autoLogoutModalOverlay')?.style.display === 'flex';
            const blockingOverlayOpen = helpOpen || drawerOpen || playerSelectOpen || pauseOpen || inactivityOpen;
            if (blockingOverlayOpen && !['Escape', '?', 'h', 'H'].includes(e.key)) {
                // 일시정지 중 P 재개만 허용한다. 그 외 키는 오버레이 뒤 점수판으로 새지 않게 삼킨다.
                if (pauseOpen && !playerSelectOpen && !inactivityOpen && !helpOpen && !drawerOpen
                    && (e.key === 'p' || e.key === 'P')) {
                    e.preventDefault();
                    if (!e.repeat) togglePauseGame();
                } else if (['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', ' ', '+', '=', '-', '_'].includes(e.key)) {
                    e.preventDefault();
                }
                return;
            }
            // 키를 누르고 있어도 득점·파울·취소·일시정지가 연속 실행되지 않게 반복 입력을 막는다.
            if (e.repeat && ['ArrowUp', 'ArrowDown', '+', '=', '-', '_', 'z', 'Z', 'p', 'P', '?', 'h', 'H'].includes(e.key)) {
                e.preventDefault();
                return;
            }
            // 점수판 열림 상태 단축키
            switch (e.key) {
                case '?':
                case 'h':
                case 'H': // ?/H: 단축키 도움말
                    e.preventDefault();
                    toggleKeyboardHelp();
                    break;
                case 'ArrowUp': // ↑: 득점 (+1점)
                    e.preventDefault();
                    addScore(1);
                    break;
                case 'ArrowDown': // ↓: 파울 (-1점)
                    e.preventDefault();
                    addScore(-1);
                    break;
                case 'ArrowRight': // →: 다음 턴
                    e.preventDefault();
                    if (!e.repeat) nextTurn();
                    break;
                case 'ArrowLeft': // ←: 이전 이닝 취소
                    e.preventDefault();
                    if (!e.repeat && typeof cancelInning === 'function') cancelInning();
                    break;
                case ' ': // 스페이스바: 다음 턴/이닝 전환
                    e.preventDefault();
                    if (!e.repeat) nextTurn();
                    break;
                case '+':
                case '=': // + 키: 득점 (+1점)
                    e.preventDefault();
                    addScore(1);
                    break;
                case '-':
                case '_': // - 키: 파울 (-1점)
                    e.preventDefault();
                    addScore(-1);
                    break;
                case 'z':
                case 'Z': // Z 키 또는 Ctrl+Z: 점수 취소 (Undo)
                    e.preventDefault();
                    undoScore();
                    break;
                case 'p':
                case 'P': // P 키: 경기 일시 정지 (식사/휴식 토글)
                    e.preventDefault();
                    togglePauseGame();
                    break;
                case 'Escape': // ESC: 도움말/전체화면 유지형 닫기 확인 팝업 연동
                    e.preventDefault();
                    if (document.getElementById('keyboardHelpOverlay')?.style.display === 'flex') {
                        toggleKeyboardHelp(false);
                    } else if (document.getElementById('sbPlayerSelectOverlay')?.style.display === 'flex') {
                        if (typeof closeSbPlayerSelectModal === 'function') closeSbPlayerSelectModal();
                    } else if (document.getElementById('pauseModalOverlay')?.style.display === 'flex'
                        || document.getElementById('inactivityWarningOverlay')?.style.display === 'flex'
                        || document.getElementById('autoLogoutModalOverlay')?.style.display === 'flex') {
                        // 일시정지·미조작 경고 중 Esc로 뒤의 점수판을 닫지 않는다.
                    } else if (document.getElementById('sbCloseConfirmOverlay')?.style.display === 'flex') {
                        if (typeof cancelCloseScoreboardConfirm === 'function') cancelCloseScoreboardConfirm();
                    } else if (document.getElementById('sbDrawerOverlay')?.style.display === 'flex') {
                        if (typeof closeSbDrawers === 'function') closeSbDrawers();
                    } else if (typeof confirmCloseScoreboard === 'function') {
                        confirmCloseScoreboard();
                    } else {
                        closeScoreboard();
                    }
                    break;
            }
        } else {
            // 일반 화면 단축키
            if (e.key === 'Escape') {
                // 열려 있는 서브 모달 순차 닫기
                if (document.getElementById('analyticsModalOverlay')?.style.display === 'flex') {
                    closeAnalyticsModal();
                } else if (document.getElementById('handicapHistoryModalOverlay')?.style.display === 'flex') {
                    closeHandicapHistoryModal();
                } else if (document.getElementById('h2hModalOverlay')?.style.display === 'flex') {
                    closeHeadToHeadModal();
                } else if (document.getElementById('qrModalOverlay')?.style.display === 'flex') {
                    closeLiveQR();
                } else if (document.getElementById('scorecardModalOverlay')?.style.display === 'flex') {
                    closeScorecardModal();
                } else if (document.getElementById('editPlayerModal')?.style.display === 'flex') {
                    closeEditModal();
                } else if (document.getElementById('editClubModal')?.style.display === 'flex') {
                    closeEditClubModal();
                } else if (document.getElementById('editTableUserModal')?.style.display === 'flex') {
                    closeEditTableUserModal();
                } else if (document.getElementById('editSpecialUserModal')?.style.display === 'flex') {
                    closeEditSpecialUserModal();
                } else if (document.getElementById('clubLoginModal')?.style.display === 'flex') {
                    closeClubLoginModal();
                }
            }
        }
    });
}

// =========================================================================
// 3. 앱 초기 구동 및 이벤트 리스너 등록
// =========================================================================

document.addEventListener('DOMContentLoaded', () => {
    // 키보드 단축키 등록
    setupKeyboardShortcuts();

    // 버튼 포커스 정책: 점수판 버튼을 마우스·터치로 누른 뒤 포커스가 남으면
    // 스페이스/엔터가 그 버튼을 다시 실행해 단축키와 겹친다. 클릭 후에는
    // 포커스를 풀어 스페이스는 다음 턴 단축키로만 동작하게 한다.
    // (키보드 Tab으로 이동한 버튼의 Enter 실행은 그대로 둔다.)
    document.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('#scoreModal button') : null;
        if (btn && document.activeElement === btn && typeof btn.blur === 'function') {
            btn.blur();
        }
    });

    // 화면 터치/클릭 시 오디오 및 음성 합성(Web Speech API) 권한 획득 사전 준비
    const unlockAudio = () => {
        if (typeof primeVoice === 'function') {
            primeVoice();
        } else if ('speechSynthesis' in window) {
            window.speechSynthesis.getVoices();
        }
        document.removeEventListener('click', unlockAudio);
        document.removeEventListener('touchstart', unlockAudio);
        document.removeEventListener('pointerdown', unlockAudio);
        document.removeEventListener('keydown', unlockAudio);
    };
    document.addEventListener('click', unlockAudio, { once: true });
    document.addEventListener('touchstart', unlockAudio, { once: true });
    document.addEventListener('pointerdown', unlockAudio, { once: true });
    document.addEventListener('keydown', unlockAudio, { once: true });

    // 화면 리사이즈 시 점수판 DOM 전체 재빌드 대신 선택된 비율 및 초대형 득점 숫자 크기만 동기화
    window.addEventListener('resize', () => {
        const scoreModal = document.getElementById('scoreModal');
        if (scoreModal && scoreModal.style.display === 'flex') {
            if (typeof applyScoreboardAspectRatio === 'function' && typeof getScoreboardAspectRatio === 'function') {
                applyScoreboardAspectRatio(getScoreboardAspectRatio());
            } else if (typeof fitAllGiantScoreNumbers === 'function') {
                fitAllGiantScoreNumbers();
            } else if (typeof updateScoreboardUI === 'function') {
                updateScoreboardUI();
            }
        }
    });
});

// 전역 노출
window.switchTab = switchTab;