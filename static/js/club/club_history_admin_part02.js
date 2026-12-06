// static/js/club/club_history_admin_part02.js — club_history_admin.js 분할본 (2/4, 원본 L362-L931)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function runAiGameScenarioSuite (원본 L362-L931)


function runAiGameScenarioSuite(stressMatchCount = 30) {
    const results = [];
    const addRes = (item, status, detail) => {
        results.push({
            category: '8. AI 실전·현장실수 게임 테스트',
            item: item,
            status: status,
            detail: detail
        });
    };

    if (typeof addScore !== 'function' || typeof undoScore !== 'function' || typeof nextTurn !== 'function' || typeof cancelInning !== 'function') {
        addRes('점수판 엔진 함수 로드 확인', 'FAIL', 'scoreboard_engine_action.js 핵심 함수(addScore/undoScore/nextTurn/cancelInning)를 찾을 수 없습니다.');
        return results;
    }

    const backupState = (typeof sbState !== 'undefined' && sbState) ? JSON.parse(JSON.stringify(sbState)) : null;
    const backupFoulFloor = (typeof currentFoulFloorZero !== 'undefined') ? currentFoulFloorZero : false;
    const backupElapsed = (typeof proMatchElapsedSeconds !== 'undefined') ? proMatchElapsedSeconds : 0;
    const prevSimMode = Boolean(window.isSimulationMode);
    const prevSpeakFn = window.speak;
    const voiceChkEl = document.getElementById('voiceEnabled');
    const prevVoiceChecked = voiceChkEl ? voiceChkEl.checked : null;

    // 테스트 도중 음성 합성(TTS) 폭주 원천 차단
    window.isSimulationMode = true;
    window.speak = function() {};
    if (voiceChkEl) voiceChkEl.checked = false;
    try {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch (e) {}

    try {
        // ---------------------------------------------------------------------
        // 시나리오 1: 2인 4구 득점 오입력 후 점수 취소(undoScore) 및 하이런·이닝 정합성
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([
                _createTestPlayer(0, 'AI_선수1', 100),
                _createTestPlayer(1, 'AI_선수2', 150)
            ]);
            addScore(1); addScore(1); addScore(1); addScore(1); // 4연속 득점 (HR=4)
            undoScore(); // 실수 1점 취소 -> 3점, HR=3
            undoScore(); // 추가 1점 취소 -> 2점, HR=2
            const p1 = sbState.players[0];
            const ok = (p1.score === 2 && p1.currentInningRun === 2 && p1.highRun === 2);
            addRes(
                '득점 오입력 후 점수 취소(undoScore) 및 하이런 재계산',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '4점 연속 입력 후 2회 취소 시 점수(2점)·연속득점(2)·하이런(2) 정확히 원복됨'
                    : `원복 불일치 (score=${p1.score}, run=${p1.currentInningRun}, hr=${p1.highRun})`
            );
        } catch (e) {
            addRes('득점 오입력 후 점수 취소(undoScore) 및 하이런 재계산', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 2: 실수 턴 전환 후 턴 취소(cancelInning) 복구 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([
                _createTestPlayer(0, 'AI_선수1', 100),
                _createTestPlayer(1, 'AI_선수2', 150)
            ]);
            addScore(1); addScore(1); // P1 2점
            nextTurn(); // P2 차례 (1이닝)
            addScore(1); // P2 1점
            nextTurn(); // 2이닝 P1 차례 (실수로 넘김)
            cancelInning(); // 1이닝 P2 차례로 복구
            const ok1 = (sbState.inning === 1 && sbState.turn === 2 && sbState.players[1].score === 1);
            cancelInning(); // 1이닝 P1 차례(2점 상태)로 복구
            const ok2 = (sbState.inning === 1 && sbState.turn === 1 && sbState.players[0].score === 2);
            addRes(
                '턴 오조작 후 이전 턴 취소(cancelInning) 연속 복구',
                (ok1 && ok2) ? 'PASS' : 'FAIL',
                (ok1 && ok2)
                    ? '2이닝 전환 후 2단계 연속 턴 취소 시 이닝(2➔1)·차례(1➔2➔1)·점수 스냅샷 완벽 복구'
                    : `턴 취소 불일치 (ok1=${ok1}, ok2=${ok2}, inn=${sbState.inning}, turn=${sbState.turn})`
            );
        } catch (e) {
            addRes('턴 오조작 후 이전 턴 취소(cancelInning) 연속 복구', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 3: 파울(-1점) 0점 하한선 OFF(마이너스 허용) vs ON(0점 방어) 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([_createTestPlayer(0, 'AI_선수1', 100), _createTestPlayer(1, 'AI_선수2', 100)]);
            addScore(-1);
            const minusAllowed = (sbState.players[0].score === -1);

            currentFoulFloorZero = true;
            _initTestSbState([_createTestPlayer(0, 'AI_선수1', 100), _createTestPlayer(1, 'AI_선수2', 100)]);
            addScore(-1);
            const floorBlocked = (sbState.players[0].score === 0);

            addRes(
                '파울(-1점) 하한선 옵션 양방향 검증 (마이너스 허용 vs 0점 방어)',
                (minusAllowed && floorBlocked) ? 'PASS' : 'FAIL',
                (minusAllowed && floorBlocked)
                    ? '하한선 OFF 시 -1점 허용, 하한선 ON 시 0점 방어 모두 정상 동작'
                    : `파울 하한선 오류 (minusAllowed=${minusAllowed}, floorBlocked=${floorBlocked})`
            );
        } catch (e) {
            addRes('파울(-1점) 하한선 옵션 양방향 검증', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 4: 마무리 쿠션(3C) 진입 후 실수 파울(쿠션 해제) -> 재진입 -> 성공 -> Undo
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [_createTestPlayer(0, 'AI_선수1', 30), _createTestPlayer(1, 'AI_선수2', 100)],
                { cushionConfig: { c3: 2, free: 0 } }
            );
            addScore(1); addScore(1); addScore(1); // 목표 3점 달성 -> 마무리 쿠션(2회) 진입
            const entered = (sbState.players[0].score === 3 && sbState.players[0].finishing === true);

            addScore(-1); // 마무리 쿠션 진입 직후 실수 파울 -> 쿠션 해제 & 2점으로 하락
            const droppedOut = (sbState.players[0].score === 2 && sbState.players[0].finishing === false);

            addScore(1); // 다시 1점 득점해 쿠션 재진입
            addScore(1); // cushionsMade = 1
            undoScore(); // cushionsMade = 0
            const undoneCushion = (sbState.players[0].finishing === true && sbState.players[0].cushionsMade === 0);

            addScore(1); addScore(1); // 2회 쿠션 완료 -> 승리
            const wonMatch = (sbState.matchFinished === true && sbState.players[0].score === 3);

            const ok = (entered && droppedOut && undoneCushion && wonMatch);
            addRes(
                '마무리 쿠션(3C) 진입·파울 해제·재진입·쿠션 취소(Undo)·승리 확정',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '목표 달성 후 쿠션 파울 해제(3➔2점), 재진입, 쿠션 Undo, 2쿠션 완료 시 알다마 점수(3점) 유지 및 승리 정상'
                    : `쿠션 처리 오류 (entered=${entered}, dropped=${droppedOut}, undone=${undoneCushion}, won=${wonMatch}, score=${sbState.players[0].score})`
            );
        } catch (e) {
            addRes('마무리 쿠션(3C) 진입·파울 해제·재진입·쿠션 취소·승리', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 5: 3인 개인전 매 이닝 공 색상 교대 + 1등 확정 직후 Undo 원복 + 잔여 2인 공 고정
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_3P_1', 20), // 목표 2점
                    _createTestPlayer(1, 'AI_3P_2', 20), // 목표 2점
                    _createTestPlayer(2, 'AI_3P_3', 20)  // 목표 2점
                ],
                { gameRule: '3p_4ball_1cushion', cushionConfig: { c3: 0, free: 0 } }
            );
            const inn1Ball0 = sbState.players[0].ball; // 'white'
            nextTurn(); nextTurn(); nextTurn(); // 2이닝 진입
            const inn2Ball0 = sbState.players[0].ball; // 'yellow' (홀수 인원 교대)
            const colorAlternated = (inn1Ball0 === 'white' && inn2Ball0 === 'yellow');

            addScore(1); addScore(1); // 1번 선수 2점 달성 -> 1등 확정 & 자동으로 2번 선수 차례 이동
            const rank1Confirmed = (sbState.players[0].rank === 1 && sbState.turn === 2 && !sbState.matchFinished);

            undoScore(); // 1등 확정 직후 실수 Undo -> 1등 취소 & 1번 선수 1점 상태로 원복
            const rank1Undone = (sbState.players[0].rank === 0 && sbState.turn === 1 && sbState.players[0].score === 1);

            addScore(1); // 다시 1등 확정 후 잔여 2인(2번·3번) 공 색상이 이닝 변경에도 고정되는지 확인
            const remBall2Before = sbState.players[1].ball;
            const remBall3Before = sbState.players[2].ball;
            nextTurn(); nextTurn(); // 잔여 2인 1바퀴 -> 다음 이닝
            const remBallFixed = (sbState.players[1].ball === remBall2Before && sbState.players[2].ball === remBall3Before && remBall2Before !== remBall3Before);

            addScore(1); addScore(1); // 2번 선수 2점 달성 -> 2등 확정 & 3번 자동 3등 & 경기 종료
            const allFinished = (sbState.matchFinished === true && sbState.players[1].rank === 2 && sbState.players[2].rank === 3);

            const ok = (colorAlternated && rank1Confirmed && rank1Undone && remBallFixed && allFinished);
            addRes(
                '3인 개인전 공 교대 · 1등 확정 후 Undo 원복 · 잔여 2인 공 고정 · 순위 종료',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '3인 매 이닝 백/황 교대, 1등 확정 직후 Undo 원복, 잔여 2인 공 색상 고정 및 1·2·3등 순차 종료 정상'
                    : `3인전 오류 (alt=${colorAlternated}, r1=${rank1Confirmed}, undo=${rank1Undone}, fixed=${remBallFixed}, end=${allFinished})`
            );
        } catch (e) {
            addRes('3인 개인전 공 교대·순위 확정·Undo 원복', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 6: 4인 개인전 1→2→3→4등 순차 순위 확정 · 2등 확정 직후 Undo 원복 · 잔여 2인 공 고정
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_4P_1', 20), // 목표 2점
                    _createTestPlayer(1, 'AI_4P_2', 20),
                    _createTestPlayer(2, 'AI_4P_3', 20),
                    _createTestPlayer(3, 'AI_4P_4', 20)
                ],
                { gameRule: '4p_3ball_1cushion', cushionConfig: { c3: 0, free: 0 } }
            );
            const initBallsOk = (
                sbState.players[0].ball === 'white' &&
                sbState.players[1].ball === 'yellow' &&
                sbState.players[2].ball === 'white' &&
                sbState.players[3].ball === 'yellow'
            );

            addScore(1); addScore(1); // P1 -> 1등 확정, 턴 2번 이동
            const r1Ok = (sbState.players[0].rank === 1 && sbState.turn === 2 && !sbState.matchFinished);

            addScore(1); addScore(1); // P2 -> 2등 확정, 턴 3번 이동
            const r2Ok = (sbState.players[1].rank === 2 && sbState.turn === 3 && !sbState.matchFinished);

            undoScore(); // 2등 확정 직후 즉시 Undo -> P2 1점, rank=0 복원
            const r2Undone = (sbState.players[1].rank === 0 && sbState.turn === 2 && sbState.players[1].score === 1);

            addScore(1); // 다시 2등 확정 -> 잔여 2인(P3, P4) 공 색상 고정 확인
            const p3BallBefore = sbState.players[2].ball;
            const p4BallBefore = sbState.players[3].ball;
            nextTurn(); nextTurn(); // 잔여 2인 1바퀴 경과
            const rem2Fixed = (sbState.players[2].ball === p3BallBefore && sbState.players[3].ball === p4BallBefore && p3BallBefore !== p4BallBefore);

            addScore(1); addScore(1); // P3 -> 3등 확정, P4 자동 4등 & 종료
            const res4p = determineMatchResult(sbState, false, 0);
            const r34EndOk = (
                sbState.matchFinished === true &&
                sbState.players[2].rank === 3 &&
                sbState.players[3].rank === 4 &&
                res4p.participants.length === 4 &&
                res4p.participants[0].name === 'AI_4P_1' &&
                res4p.participants[3].name === 'AI_4P_4'
            );

            const ok = (initBallsOk && r1Ok && r2Ok && r2Undone && rem2Fixed && r34EndOk);
            addRes(
                '4인 개인전 1→2→3→4등 순차 확정 · 2등 Undo 원복 · 잔여 2인 공 고정',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '4인 초기 백/황 교차, 1·2등 순차 확정 및 2등 직후 Undo 원복, 잔여 2인 공 고정, 최종 1~4등 순위 집계 정상'
                    : `4인전 오류 (init=${initBallsOk}, r1=${r1Ok}, r2=${r2Ok}, undo=${r2Undone}, rem2=${rem2Fixed}, end=${r34EndOk})`
            );
        } catch (e) {
            addRes('4인 개인전 1→2→3→4등 순차 확정 · 2등 Undo 원복', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 7: 경기 시작 최초 노란공 선터치 차단(흰공 선공 강제) 및 3인전 턴 순서 오류 방어
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState([
                _createTestPlayer(0, 'AI_백구', 100),
                _createTestPlayer(1, 'AI_황구', 100)
            ]);
            handleZoneClick(2, 1); // 최초 노란공 선터치 -> 차단되어야 함
            handlePlayerBoxClick(2); // 최초 노란공 턴 교대 터치 -> 차단되어야 함
            const yellowBlocked = (sbState.turn === 1 && sbState.players[0].score === 0 && sbState.players[1].score === 0);

            handleZoneClick(1, 1); // 흰공 선공 득점 -> 정상 반영
            const whiteScored = (sbState.players[0].score === 1 && sbState.turn === 1);

            // 3인전 진행 중 다다음 순번(3번) 오터치 차단 및 다음 순번(2번) 터치 턴 전환 검증
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_순서1', 100),
                    _createTestPlayer(1, 'AI_순서2', 100),
                    _createTestPlayer(2, 'AI_순서3', 100)
                ],
                { gameRule: '3p_4ball_1cushion', cushionConfig: { c3: 0, free: 0 } }
            );
            handleZoneClick(1, 1); // 1번 득점 (이제 opening unplayed 아님)
            handleZoneClick(3, 1); // 순서 아닌 3번 터치 -> 차단 유지
            const wrongOrderBlocked = (sbState.turn === 1 && sbState.players[2].score === 0);
            handleZoneClick(2, 1); // 다음 순번 2번 터치 -> 턴 교체 (득점 가산 없이 2번 차례)
            const nextOrderTurned = (sbState.turn === 2 && sbState.players[1].score === 0);

            const ok = (yellowBlocked && whiteScored && wrongOrderBlocked && nextOrderTurned);
            addRes(
                '최초 노란공 선터치 차단(흰공 선공 강제) 및 3인전 턴 순서 오류 방어',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '1이닝 최초 노란공 선터치 차단, 흰공 정상 개시, 3인전 비순서(3번) 오터치 방어 및 다음 순번 턴 전환 정상'
                    : `터치 순서 제어 오류 (yellowBlk=${yellowBlocked}, whiteOk=${whiteScored}, wrongBlk=${wrongOrderBlocked}, nextTurn=${nextOrderTurned})`
            );
        } catch (e) {
            addRes('최초 노란공 선터치 차단 및 3인전 턴 순서 오류 방어', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 8: 2:2 팀전 합산 점수·팀 마무리 쿠션 및 승자 판정 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'A1', 20), // 목표 2
                    _createTestPlayer(1, 'B1', 20), // 목표 2
                    _createTestPlayer(2, 'A2', 20), // 목표 2 (A팀 합계 4점)
                    _createTestPlayer(3, 'B2', 20)  // 목표 2 (B팀 합계 4점)
                ],
                { gameRule: 'team_2v2_special', cushionConfig: { c3: 1, free: 0 } }
            );
            addScore(1); addScore(1); // A1 2점
            nextTurn(); // B1
            nextTurn(); // A2
            addScore(1); addScore(1); // A2 2점 -> A팀 합산 4점 달성 & 팀 마무리 쿠션 진입
            const teamFinishing = (sbState.players[0].finishing === true && sbState.players[2].finishing === true);
            addScore(1); // 팀 마무리 1쿠션 성공 -> A팀 승리
            const resTeam = determineMatchResult(sbState, false, 1);
            const teamOk = (teamFinishing && sbState.matchFinished && resTeam.matchWinner.startsWith('A팀'));

            addRes(
                '2:2 팀전 합산 목표 달성 · 팀 마무리 쿠션 · 승자 판정',
                teamOk ? 'PASS' : 'FAIL',
                teamOk
                    ? `A팀 합산 4점 달성 후 팀 마무리 쿠션 완료 및 승자(${resTeam.matchWinner}) 정상 판정`
                    : `팀전 판정 오류 (finishing=${teamFinishing}, finished=${sbState.matchFinished}, winner=${resTeam.matchWinner})`
            );
        } catch (e) {
            addRes('2:2 팀전 합산·마무리 쿠션·승자 판정', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 9: 제한 이닝 백분율 판정 및 사용자정의 무제한 핸디캡 모드 검증
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [_createTestPlayer(0, 'AI_저점', 100), _createTestPlayer(1, 'AI_고점', 200)], // 목표 10 vs 20
                { inningLimit: 2, cushionConfig: { c3: 1, free: 0 } }
            );
            addScore(1); addScore(1); addScore(1); // P1 3점 (달성률 30%)
            nextTurn();
            addScore(1); addScore(1); addScore(1); addScore(1); // P2 4점 (달성률 20%)
            nextTurn(); // 2이닝 P1
            nextTurn(); // 2이닝 P2
            nextTurn(); // 제한 2이닝 종료 도달
            const limitRes = determineMatchResult(sbState, true, 1);
            const limitOk = (sbState.limitReached === true && limitRes.matchWinner === 'AI_저점');

            _initTestSbState(
                [_createTestPlayer(0, 'AI_무제한1', 100, 999999), _createTestPlayer(1, 'AI_무제한2', 100, 999999)],
                {
                    gameRule: 'custom_test_unlim',
                    cushionConfig: { c3: 0, free: 0 },
                    customRuleConfig: { handicap_mode: 'unlimited', c3_count: 0, bank_count: 0 }
                }
            );
            for (let k = 0; k < 15; k++) addScore(1);
            const unlimOk = (!sbState.matchFinished && sbState.players[0].score === 15);

            addRes(
                '제한 이닝 백분율 승자 판정 및 사용자정의 무제한 핸디캡 모드',
                (limitOk && unlimOk) ? 'PASS' : 'FAIL',
                (limitOk && unlimOk)
                    ? '제한 2이닝 도달 시 달성률 우위(30% vs 20%) 판정 및 무제한 모드 15점 연속 누적 정상'
                    : `제한/무제한 모드 오류 (limitOk=${limitOk}, unlimOk=${unlimOk})`
            );
        } catch (e) {
            addRes('제한 이닝 백분율 판정 및 무제한 핸디캡 모드', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 10: 100알치기(2p_4ball_100) · N-알 제한시간 산출 및 시간 만료 자동 판정
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            _initTestSbState(
                [
                    _createTestPlayer(0, 'AI_100_A', 100, 100),
                    _createTestPlayer(1, 'AI_100_B', 200, 100)
                ],
                { gameRule: '2p_4ball_100', cushionConfig: { c3: 1, free: 0 } }
            );
            const limit100Sec = (typeof getActiveMatchTimeLimitSec === 'function') ? getActiveMatchTimeLimitSec() : 0;
            for (let k = 0; k < 4; k++) addScore(1); // A: 4점
            nextTurn();
            for (let k = 0; k < 6; k++) addScore(1); // B: 6점

            if (typeof handleMatchTimeLimitReached === 'function') {
                handleMatchTimeLimitReached();
                if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
            }
            const res100 = determineMatchResult(sbState, true, 1);
            const timeLimit100Ok = (
                limit100Sec === 2400 &&
                sbState.matchFinished === true &&
                sbState.limitReached === true &&
                res100.matchWinner === 'AI_100_B'
            );

            // 사용자 정의 N-알(30분) 제한시간 계산 검증
            _initTestSbState(
                [_createTestPlayer(0, 'AI_N_1', 100, 50), _createTestPlayer(1, 'AI_N_2', 150, 50)],
                {
                    gameRule: 'custom_test_nball_30m',
                    customRuleConfig: {
                        handicap_mode: 'n_ball',
                        n_ball_target: 50,
                        match_time_limit_enabled: true,
                        match_time_minutes: 30
                    }
                }
            );
            const customLimitSec = (typeof getActiveMatchTimeLimitSec === 'function') ? getActiveMatchTimeLimitSec() : 0;
            const customLimitOk = (customLimitSec === 1800);

            addRes(
                '100알치기(40분) · N-알 제한시간 산출 및 시간 만료 자동 판정',
                (timeLimit100Ok && customLimitOk) ? 'PASS' : 'FAIL',
                (timeLimit100Ok && customLimitOk)
                    ? '100알치기 40분(2400초) 만료 시 절대득점(6:4) 자동 판정 및 사용자정의 N-알 30분(1800초) 산출 정상'
                    : `100알/시간제한 오류 (100sec=${limit100Sec}, winner=${res100.matchWinner}, customSec=${customLimitSec})`
            );
        } catch (e) {
            if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
            addRes('100알치기 · N-알 제한시간 및 만료 판정', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 11: 대회 경기 자리·공 교대 후 대진표 원래 슬롯(bracketSlot) 점수 매핑 및 교체 잠금
        // ---------------------------------------------------------------------
        try {
            currentFoulFloorZero = false;
            if (typeof proMatchElapsedSeconds !== 'undefined') proMatchElapsedSeconds = 0;

            const pSlot0 = _createTestPlayer(0, 'AI_대회A', 100);
            pSlot0.bracketSlot = 0;
            const pSlot1 = _createTestPlayer(1, 'AI_대회B', 150);
            pSlot1.bracketSlot = 1;

            _initTestSbState([pSlot0, pSlot1], {
                gameRule: '2p_4ball_1cushion',
                cushionConfig: { c3: 1, free: 0 },
                isMatchStarted: false,
                bankingCompleted: false,
                matchType: 'tournament',
                isTournamentTableMatch: true,
                tournamentBracketP1: 'AI_대회A(100)',
                tournamentBracketP2: 'AI_대회B(150)'
            });

            // 대회전에서는 임의 선수 교체 차단 확인
            const nickBlocked = (typeof isSbNicknameSelectionAllowed === 'function') ? !isSbNicknameSelectionAllowed() : true;

            // 시작 전 좌·우 자리 교대 및 공 색상 교대
            if (typeof swapProPlayerSeats === 'function') swapProPlayerSeats();
            if (typeof swapProPlayerBalls === 'function') swapProPlayerBalls();
            const swappedSeatOk = (sbState.players[0].name === 'AI_대회B' && sbState.players[0].bracketSlot === 1 && sbState.players[0].ball === 'white' && sbState.turn === 1);

            // 경기 시작 후 자리 교대 잠금 확인
            sbState.isMatchStarted = true;
            sbState.bankingCompleted = true;
            if (typeof swapProPlayerSeats === 'function') swapProPlayerSeats();
            const lockedAfterStartOk = (sbState.players[0].name === 'AI_대회B');

            // 자리 바뀐 상태에서 득점 진행: AI_대회B(현재 좌석 0, 원래 대진 슬롯 1) = 7점 / AI_대회A(현재 좌석 1, 원래 대진 슬롯 0) = 4점
            for (let k = 0; k < 7; k++) addScore(1);
            nextTurn();
            for (let k = 0; k < 4; k++) addScore(1);

            const resTourney = determineMatchResult(sbState, false, 1);
            const aligned = (typeof resolveBracketAlignedScores === 'function')
                ? resolveBracketAlignedScores(sbState, resTourney)
                : { bracketScore1: resTourney.score1, bracketScore2: resTourney.score2 };

            const alignedOk = (aligned.bracketScore1 === 4 && aligned.bracketScore2 === 7);
            const ok = (nickBlocked && swappedSeatOk && lockedAfterStartOk && alignedOk);
            addRes(
                '대회 경기 자리·공 교대 후 원래 대진 슬롯(bracketSlot) 점수 매핑 및 교체 잠금',
                ok ? 'PASS' : 'FAIL',
                ok
                    ? '대회전 임의 선수교체 차단, 시작 전 자리·공 교대 및 시작 후 잠금, 원래 대진 슬롯 기준 점수(4:7) 매핑 정상'
                    : `대회 슬롯 매핑 오류 (nickBlk=${nickBlocked}, swap=${swappedSeatOk}, lock=${lockedAfterStartOk}, aligned=${aligned.bracketScore1}:${aligned.bracketScore2})`
            );
        } catch (e) {
            addRes('대회 경기 자리·공 교대 후 대진 슬롯 점수 매핑', 'FAIL', `예외 발생: ${e.message}`);
        }

        // ---------------------------------------------------------------------
        // 시나리오 12: AI 복합 실전·실수(득점+파울+Undo+턴취소) N경기 스트레스 검증
        // ---------------------------------------------------------------------
        try {
            const totalStress = Math.max(10, Math.min(200, parseInt(stressMatchCount, 10) || 30));
            let errorCases = [];
            let totalUndoActions = 0;
            let totalCancelTurnActions = 0;
            let totalFoulActions = 0;

            for (let mNo = 1; mNo <= totalStress; mNo++) {
                const floorOpt = (mNo % 2 === 0);
                currentFoulFloorZero = floorOpt;
                const hc1 = [80, 100, 120, 150, 200][mNo % 5];
                const hc2 = [100, 120, 150, 180, 250][(mNo + 2) % 5];
                const c3Req = (mNo % 3 === 0) ? 0 : 1;

                _initTestSbState(
                    [_createTestPlayer(0, `AI_A${mNo}`, hc1), _createTestPlayer(1, `AI_B${mNo}`, hc2)],
                    { cushionConfig: { c3: c3Req, free: 0 }, inningLimit: 25 }
                );

                let loops = 0;
                while (!sbState.matchFinished && sbState.inning <= 30 && loops < 1500) {
                    loops++;
                    const r = Math.random();
                    if (r < 0.42) {
                        addScore(1);
                    } else if (r < 0.50) {
                        addScore(-1);
                        totalFoulActions++;
                        if (!sbState.matchFinished) nextTurn();
                    } else if (r < 0.58) {
                        addScore(1);
                        if (!sbState.matchFinished) {
                            undoScore();
                            totalUndoActions++;
                        }
                    } else if (r < 0.64 && sbState.inningHistoryStack.length > 0) {
                        cancelInning();
                        totalCancelTurnActions++;
                    } else {
                        nextTurn();
                    }
                }

                const res = determineMatchResult(sbState, sbState.limitReached, c3Req);
                const sum1 = res.p1InningsArr.reduce((a, b) => a + b, 0);
                const sum2 = res.p2InningsArr.reduce((a, b) => a + b, 0);

                if (floorOpt && (res.score1 < 0 || res.score2 < 0)) {
                    errorCases.push(`#${mNo} 0점 하한선 위반(${res.score1}:${res.score2})`);
                }
                if (res.score1 > res.p1Target || res.score2 > res.p2Target) {
                    errorCases.push(`#${mNo} 목표점수 초과`);
                }
                if (sum1 !== res.score1 || sum2 !== res.score2) {
                    errorCases.push(`#${mNo} 이닝합(${sum1}/${sum2}) != 최종점수(${res.score1}/${res.score2})`);
                }
                if (res.p1InningsArr.length !== res.innings || res.p2InningsArr.length !== res.innings) {
                    errorCases.push(`#${mNo} 이닝배열 길이 불일치`);
                }
            }

            addRes(
                `AI 실전·실수 복합 스트레스 테스트 (${totalStress}경기)`,
                errorCases.length === 0 ? 'PASS' : 'FAIL',
                errorCases.length === 0
                    ? `${totalStress}경기 완료 (파울 ${totalFoulActions}회 · 점수취소 ${totalUndoActions}회 · 턴취소 ${totalCancelTurnActions}회 포함, 논리오류 0건)`
                    : `오류 ${errorCases.length}건 감지: ${errorCases.slice(0, 3).join(' / ')}`
            );
        } catch (e) {
            addRes('AI 실전·실수 복합 스트레스 테스트', 'FAIL', `예외 발생: ${e.message}`);
        }
    } finally {
        if (typeof clearFinishSaveTimer === 'function') clearFinishSaveTimer();
        window.speak = prevSpeakFn;
        if (voiceChkEl && prevVoiceChecked !== null) voiceChkEl.checked = prevVoiceChecked;
        window.isSimulationMode = prevSimMode;
        currentFoulFloorZero = backupFoulFloor;
        if (typeof proMatchElapsedSeconds !== 'undefined') proMatchElapsedSeconds = backupElapsed;
        sbState = backupState;
    }

    return results;
}