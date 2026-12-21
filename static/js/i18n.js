// static/js/i18n.js
// 6개 언어 화면 문구 (2026-12-21): 한국어·영어·일본어·중국어·베트남어·스페인어.
// 화면 언어(sb_ui_lang)와 음성 언어(sb_voice_lang)는 따로 설정한다.
// 번역이 없는 문구는 한국어로 표시된다(폴백).

(function () {
    'use strict';
    const LANGS = {
        ko: { label: '한국어', tts: 'ko-KR' },
        en: { label: 'English', tts: 'en-US' },
        ja: { label: '日本語', tts: 'ja-JP' },
        zh: { label: '中文', tts: 'zh-CN' },
        vi: { label: 'Tiếng Việt', tts: 'vi-VN' },
        es: { label: 'Español', tts: 'es-ES' }
    };
    // key: [ko, en, ja, zh, vi, es]
    const DICT = {
        extras: ['부가기능', 'Extras', '追加機能', '附加功能', 'Tính năng thêm', 'Extras'],
        hall: ['명예의 전당', 'Hall of Fame', '殿堂', '名人堂', 'Bảng danh dự', 'Salón de la fama'],
        versus: ['상대 전적', 'Head-to-head', '対戦成績', '对阵记录', 'Thành tích đối đầu', 'Enfrentamientos'],
        overlay: ['방송 오버레이', 'Broadcast overlay', '放送オーバーレイ', '直播叠加层', 'Lớp phủ phát sóng', 'Superposición'],
        practice: ['연습 카운터', 'Practice counter', '練習カウンター', '练习计数器', 'Đếm luyện tập', 'Contador de práctica'],
        settings: ['선수·경기 설정', 'Player / match settings', '選手・試合設定', '球员/比赛设置', 'Cài đặt cầu thủ/trận', 'Ajustes'],
        club: ['동호회', 'Club', 'クラブ', '俱乐部', 'Câu lạc bộ', 'Club'],
        export: ['엑셀 저장', 'Export Excel', 'Excel保存', '导出Excel', 'Xuất Excel', 'Exportar Excel'],
        matches: ['경기 기록', 'Match records', '試合記録', '比赛记录', 'Hồ sơ trận đấu', 'Registros'],
        stats: ['선수 통계', 'Player stats', '選手統計', '球员统计', 'Thống kê cầu thủ', 'Estadísticas'],
        ledger: ['회비 장부', 'Fee ledger', '会費帳簿', '会费账本', 'Sổ hội phí', 'Libro de cuotas'],
        attendance: ['출석', 'Attendance', '出席', '出勤', 'Điểm danh', 'Asistencia'],
        all: ['전체', 'All', '全体', '全部', 'Tất cả', 'Todo'],
        voice: ['음성 설정', 'Voice settings', '音声設定', '语音设置', 'Cài đặt giọng nói', 'Voz'],
        voice_rate: ['속도', 'Speed', '速度', '语速', 'Tốc độ', 'Velocidad'],
        voice_pitch: ['톤', 'Pitch', 'トーン', '音调', 'Cao độ', 'Tono'],
        voice_volume: ['음량', 'Volume', '音量', '音量', 'Âm lượng', 'Volumen'],
        remain_phrase: ['남은 점수 문구', 'Remaining-points phrase', '残り点数フレーズ', '剩余分数用语', 'Câu điểm còn lại', 'Frase de puntos restantes'],
        term18: ['18점 대체 용어', 'Term for 18 points', '18点の代替用語', '18分替代词', 'Từ thay cho 18 điểm', 'Término para 18'],
        score_display: ['득점 표시 방식', 'Score display', '得点表示', '得分显示', 'Hiển thị điểm', 'Visualización'],
        stage: ['단계별', 'By stage', '段階別', '分阶段', 'Theo giai đoạn', 'Por etapas'],
        full: ['전체 표시', 'Full', '全体表示', '全部显示', 'Đầy đủ', 'Completa'],
        language: ['언어', 'Language', '言語', '语言', 'Ngôn ngữ', 'Idioma'],
        ui_language: ['화면 언어', 'Screen language', '画面言語', '界面语言', 'Ngôn ngữ màn hình', 'Idioma de pantalla'],
        voice_language: ['음성 언어', 'Voice language', '音声言語', '语音语言', 'Ngôn ngữ giọng nói', 'Idioma de voz'],
        ultrawide: ['4인 28:9 초광폭 배치', '4-player 28:9 ultrawide', '4人 28:9 超ワイド', '4人28:9超宽', '4 người 28:9 siêu rộng', '4 jugadores 28:9'],
        crop: ['방송 화면 자르기', 'Broadcast crop', '放送クロップ', '直播裁剪', 'Cắt khung phát sóng', 'Recorte'],
        cheer: ['응원 문구', 'Cheer message', '応援メッセージ', '加油语', 'Câu cổ vũ', 'Mensaje de ánimo'],
        cleanup: ['데이터 정리', 'Data cleanup', 'データ整理', '数据清理', 'Dọn dữ liệu', 'Limpieza de datos'],
        recalc: ['통계 재계산', 'Recalculate stats', '統計再計算', '重新计算统计', 'Tính lại thống kê', 'Recalcular'],
        save: ['저장', 'Save', '保存', '保存', 'Lưu', 'Guardar'],
        close: ['닫기', 'Close', '閉じる', '关闭', 'Đóng', 'Cerrar'],
        login: ['로그인', 'Log in', 'ログイン', '登录', 'Đăng nhập', 'Iniciar sesión'],
        inning: ['이닝', 'Inning', 'イニング', '局', 'Lượt', 'Entrada'],
        target: ['목표', 'Target', '目標', '目标', 'Mục tiêu', 'Objetivo'],
        remaining: ['잔여', 'Remaining', '残り', '剩余', 'Còn lại', 'Restante'],
        no_match: ['진행 중인 경기가 없습니다', 'No match in progress', '進行中の試合はありません', '没有进行中的比赛', 'Không có trận đang diễn ra', 'No hay partido en curso'],
        table: ['번대', 'Table', '台', '号台', 'Bàn', 'Mesa'],
        test_voice: ['음성 테스트', 'Test voice', '音声テスト', '语音测试', 'Thử giọng nói', 'Probar voz'],
        admin_only: ['관리자 전용', 'Admin only', '管理者専用', '仅管理员', 'Chỉ quản trị', 'Solo admin'],
        before_date: ['기준일 이전 기록 삭제', 'Delete records before date', '基準日以前を削除', '删除该日期前记录', 'Xóa trước ngày', 'Borrar antes de fecha']
    };
    const ORDER = ['ko', 'en', 'ja', 'zh', 'vi', 'es'];
    // 음성 문구 틀 (2026-12-21): 종류별 6개 언어 문장. {name}=선수 이름, {n}/{m}=숫자, {label}=쿠션 종류.
    const VOICE = {
        remain_default: ['{n}점 남았습니다', '{n} points remaining', 'あと{n}点です', '还剩{n}分', 'Còn {n} điểm', 'Quedan {n} puntos'],
        remain_points_left: ['{n}점 남았습니다', '{n} points left', '残り{n}点です', '还剩{n}分', 'Còn lại {n} điểm', 'Faltan {n} puntos'],
        remain_to_go: ['목표까지 {n}점', '{n} points to the target', '目標まであと{n}点', '距离目标还差{n}分', 'Còn {n} điểm nữa là đạt mục tiêu', '{n} puntos para la meta'],
        remain_hurry: ['{n}점만 더 치면 됩니다', 'Just {n} more points to go', 'あと{n}点でゴールです', '再得{n}分就够了', 'Chỉ cần {n} điểm nữa thôi', 'Solo faltan {n} puntos'],
        remain_score: ['남은 점수 {n}점', '{n} points remaining', '残り{n}点', '剩余{n}分', 'Còn {n} điểm', 'Quedan {n} puntos'],
        scored: ['{n}점 득점하셨습니다', 'You scored {n} points', '{n}点獲得しました', '得了{n}分', 'Đã ghi {n} điểm', 'Ha anotado {n} puntos'],
        scored_remain: ['{n}점 득점하셨습니다. 남은 점수 {m}점!', 'You scored {n} points. {m} points remaining!', '{n}点獲得しました。残り{m}点です！', '得了{n}分，还剩{m}分！', 'Đã ghi {n} điểm. Còn {m} điểm!', 'Ha anotado {n} puntos. ¡Quedan {m} puntos!'],
        scored_last10: ['{n}점 득점하셨습니다. 마지막 10점 남았습니다!', 'You scored {n} points. Last 10 points remaining!', '{n}点獲得しました。あと10点です！', '得了{n}分，最后还剩10分！', 'Đã ghi {n} điểm. Còn 10 điểm cuối!', 'Ha anotado {n} puntos. ¡Últimos 10 puntos!'],
        scored_remain_custom: ['{n}점 득점하셨습니다. {m} 점, 남았습니다', 'You scored {n} points. {m} points remaining', '{n}点獲得しました。あと{m}点です', '得了{n}分，还剩{m}分', 'Đã ghi {n} điểm. Còn {m} điểm', 'Ha anotado {n} puntos. Quedan {m} puntos'],
        turn: ['{name} 선수 차례입니다', "It is {name}'s turn", '{name}選手の番です', '轮到{name}选手', 'Đến lượt {name}', 'Es el turno de {name}'],
        turn_order: ['{name} 선수 순서', "{name}'s turn", '{name}選手の順番です', '轮到{name}选手', 'Đến lượt {name}', 'Turno de {name}'],
        player_turn: ['{name} 선수 턴', "{name}'s turn", '{name}選手のターンです', '{name}选手的回合', 'Lượt của {name}', 'Turno de {name}'],
        inning_start: ['{n}이닝 시작. {name} 선수 순서.', 'Inning {n} begins. {name} to play.', '{n}イニング開始。{name}選手の順番です。', '第{n}局开始，轮到{name}选手。', 'Bắt đầu lượt {n}. Đến lượt {name}.', 'Comienza la entrada {n}. Turno de {name}.'],
        last_inning_start: ['마지막 {n}이닝 시작. {name} 선수 순서.', 'Final inning {n} begins. {name} to play.', '最終{n}イニング開始。{name}選手の順番です。', '最后一局第{n}局开始，轮到{name}选手。', 'Bắt đầu lượt cuối {n}. Đến lượt {name}.', 'Comienza la última entrada {n}. Turno de {name}.'],
        warn10: ['10초 남았습니다', '10 seconds remaining', '残り10秒です', '还剩10秒', 'Còn 10 giây', 'Quedan 10 segundos'],
        warn5: ['5초 남았습니다', '5 seconds remaining', '残り5秒です', '还剩5秒', 'Còn 5 giây', 'Quedan 5 segundos'],
        time_expired: ['제한 시간이 초과되었습니다', 'Time is up', '制限時間を過ぎました', '时间已到', 'Đã hết thời gian', 'Se acabó el tiempo'],
        no_extension: ['남은 시간 연장 횟수가 없습니다', 'No time extensions left', '延長の回数が残っていません', '没有剩余延长时间次数', 'Không còn lượt gia hạn thời gian', 'No quedan prórrogas'],
        extension: ['{name} 선수 시간 연장. {n}초 추가되었습니다.', 'Time extension for {name}. {n} seconds added.', '{name}選手、時間延長。{n}秒追加されました。', '{name}选手延长时间，增加了{n}秒。', 'Gia hạn thời gian cho {name}. Thêm {n} giây.', 'Prórroga para {name}. Se añadieron {n} segundos.'],
        foul: ['파울', 'Foul', 'ファウル', '犯规', 'Phạm lỗi', 'Falta'],
        foul_remain: ['파울! 남은 {label} {n}회', 'Foul! {n} {label} remaining', 'ファウル！残りの{label}は{n}回です', '犯规！剩余{label}{n}次', 'Phạm lỗi! Còn {n} lần {label}', '¡Falta! Quedan {n} de {label}'],
        cushion_success_remain: ['{label} 성공! 남은 {label} {n}회!', '{label} successful! {n} remaining!', '{label}成功！残り{n}回です！', '{label}成功！还剩{n}次！', '{label} thành công! Còn {n} lần!', '¡{label} logrado! ¡Quedan {n}!'],
        cushion3: ['쓰리쿠션', 'three cushion', 'スリークッション', '三库', 'ba băng', 'tres bandas'],
        cushion_free: ['빈쿠션', 'free cushion', 'フリークッション', '空库', 'băng trống', 'banda libre'],
        cushion_final: ['마무리 쿠션', 'finishing cushion', '仕上げクッション', '收尾库', 'băng kết thúc', 'banda final'],
        congrats: ['축하합니다!', 'Congratulations!', 'おめでとうございます！', '恭喜！', 'Chúc mừng!', '¡Felicidades!'],
        win_player: ['{name} 선수가 승리하였습니다!', '{name} wins!', '{name}選手の勝利です！', '{name}选手获胜！', '{name} đã thắng!', '¡{name} gana!'],
        win_team: ['{name}이 승리하였습니다!', '{name} wins!', '{name}の勝利です！', '{name}获胜！', '{name} đã thắng!', '¡{name} gana!'],
        scored_win_player: ['{n}점 득점하셨습니다. {name} 선수가 승리하였습니다!', 'You scored {n} points. {name} wins!', '{n}点獲得しました。{name}選手の勝利です！', '得了{n}分，{name}选手获胜！', 'Đã ghi {n} điểm. {name} đã thắng!', 'Ha anotado {n} puntos. ¡{name} gana!'],
        scored_win_team: ['{n}점 득점하셨습니다. {name}이 승리하였습니다!', 'You scored {n} points. {name} wins!', '{n}点獲得しました。{name}の勝利です！', '得了{n}分，{name}获胜！', 'Đã ghi {n} điểm. {name} đã thắng!', 'Ha anotado {n} puntos. ¡{name} gana!'],
        scored_target_cushion: ['{n}점 득점하셨습니다. 목표 점수 달성! 마무리 {label} 차례입니다.', 'You scored {n} points. Target reached! Time for the finishing {label}.', '{n}点獲得しました。目標達成！仕上げの{label}の番です。', '得了{n}分，达到目标！轮到收尾{label}了。', 'Đã ghi {n} điểm. Đạt mục tiêu! Đến lượt {label} kết thúc.', 'Ha anotado {n} puntos. ¡Meta alcanzada! Turno de {label} final.'],
        rank_end: ['{name} 선수 {n}등 확정! 모든 순위가 결정되어 경기를 종료합니다.', '{name} confirmed in place {n}! All rankings decided. The match ends.', '{name}選手{n}位確定！全順位が決まり試合を終了します。', '{name}选手确定第{n}名！所有名次已定，比赛结束。', '{name} xếp hạng {n}! Mọi thứ hạng đã định, kết thúc trận đấu.', '¡{name} confirmado en el puesto {n}! Clasificación completa. Fin del partido.'],
        rank_percent: ['{name} 선수 {n}등 확정! 제한 이닝 도달로 나머지 순위를 백분율로 판정합니다.', '{name} confirmed in place {n}! Inning limit reached; remaining ranks decided by percentage.', '{name}選手{n}位確定！イニング制限により残りの順位は割合で判定します。', '{name}选手确定第{n}名！已达局数限制，其余名次按百分比判定。', '{name} xếp hạng {n}! Đã đạt giới hạn lượt, các hạng còn lại xét theo phần trăm.', '¡{name} confirmado en el puesto {n}! Límite de entradas alcanzado; el resto se decide por porcentaje.'],
        rank_continue: ['{name} 선수 {n}등 확정! 다음 순위 결정을 계속합니다. {m} 선수 차례입니다.', '{name} confirmed in place {n}! Continuing for the next rank. {m} to play.', '{name}選手{n}位確定！次の順位決定を続けます。{m}選手の番です。', '{name}选手确定第{n}名！继续决定下一名次，轮到{m}选手。', '{name} xếp hạng {n}! Tiếp tục tranh hạng tiếp theo. Đến lượt {m}.', '¡{name} confirmado en el puesto {n}! Seguimos por el siguiente puesto. Turno de {m}.'],
        already_done: ['{name} 선수는 이미 {n}등으로 경기를 마쳤습니다.', '{name} has already finished in place {n}.', '{name}選手はすでに{n}位で試合を終えています。', '{name}选手已经以第{n}名结束比赛。', '{name} đã kết thúc ở hạng {n}.', '{name} ya terminó en el puesto {n}.'],
        already_confirmed: ['{name} 선수는 이미 {n}등 확정된 선수입니다.', '{name} is already confirmed in place {n}.', '{name}選手はすでに{n}位確定です。', '{name}选手已确定第{n}名。', '{name} đã được xác định hạng {n}.', '{name} ya está confirmado en el puesto {n}.'],
        first_white: ['{name} 선수 초구 흰공 지정', '{name} designated for the opening shot with the white ball', '{name}選手、初球は白球に指定', '{name}选手指定为白球开球', '{name} được chỉ định đánh đầu bằng bi trắng', '{name} designado para la salida con bola blanca'],
        break_designated: ['{name} 선수 선공 지정', '{name} designated to break', '{name}選手、先攻に指定', '{name}选手指定为先手', '{name} được chỉ định đánh trước', '{name} designado para salir'],
        white_break: ['{name} 선수 흰공 선공', '{name} breaks with the white ball', '{name}選手、白球で先攻', '{name}选手白球先手', '{name} đánh trước bằng bi trắng', '{name} sale con la bola blanca'],
        start_touch: ['경기 시작은 {label} {name}부터 터치해야 합니다.', 'The match must start by touching the {label} ball, {name}.', '試合開始は{label}の球{next}からタッチしてください。', '比赛开始必须先碰{label}球{name}。', 'Trận đấu phải bắt đầu bằng cách chạm bi {label}{name}.', 'El partido debe empezar tocando la bola {label}{name}.'],
        ball_white: ['흰색', 'white', '白', '白色', 'trắng', 'blanca'],
        ball_yellow: ['노란색', 'yellow', '黄色', '黄色', 'vàng', 'amarilla'],
        game_start: ['경기를 시작합니다.', 'The match begins.', '試合を開始します。', '比赛开始。', 'Trận đấu bắt đầu.', 'Comienza el partido.'],
        game_start_limit: ['{n}분 제한 경기를 시작합니다.', 'A {n}-minute match begins.', '{n}分制限の試合を開始します。', '开始{n}分钟限时比赛。', 'Bắt đầu trận đấu giới hạn {n} phút.', 'Comienza un partido de {n} minutos.'],
        game_resume: ['경기를 재개합니다.', 'The match resumes.', '試合を再開します。', '比赛继续。', 'Trận đấu tiếp tục.', 'Se reanuda el partido.'],
        game_pause_time: ['경기 시간을 일시 정지했습니다.', 'Match clock paused.', '試合時間を一時停止しました。', '比赛计时已暂停。', 'Đã tạm dừng thời gian trận đấu.', 'Reloj del partido en pausa.'],
        game_resume_time: ['경기 시간을 재개합니다.', 'Match clock resumed.', '試合時間を再開します。', '比赛计时继续。', 'Tiếp tục thời gian trận đấu.', 'Reloj del partido reanudado.'],
        game_stop_return: ['경기를 정지하고 시작 제어판으로 돌아갑니다.', 'Stopping the match and returning to the start panel.', '試合を停止して開始パネルに戻ります。', '停止比赛并返回开始面板。', 'Dừng trận đấu và quay lại bảng điều khiển.', 'Deteniendo el partido y volviendo al panel de inicio.'],
        press_start: ['먼저 시작 버튼을 눌러 경기를 시작하세요.', 'Press the start button to begin the match.', 'まず開始ボタンを押して試合を始めてください。', '请先按开始按钮开始比赛。', 'Hãy nhấn nút bắt đầu để bắt đầu trận đấu.', 'Pulse el botón de inicio para comenzar.'],
        wrong_order: ['지정된 순서가 아닙니다. {name} 선수 차례입니다.', "It is not your turn. It is {name}'s turn.", '指定の順番ではありません。{name}選手の番です。', '不是指定的顺序，轮到{name}选手。', 'Không phải lượt của bạn. Đến lượt {name}.', 'No es su turno. Es el turno de {name}.'],
        inning_limit_changed: ['이닝 제한이 {name}으로 변경되었습니다.', 'Inning limit changed to {name}.', 'イニング制限が{name}に変更されました。', '局数限制已改为{name}。', 'Giới hạn lượt đã đổi thành {name}.', 'Límite de entradas cambiado a {name}.'],
        table_ready: ['테이블 {n}번 점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.', 'Scoreboard for table {n} is ready. Press start to begin.', '{n}番台のスコアボードが準備できました。開始ボタンを押してください。', '{n}号台记分牌已准备好，请按开始按钮。', 'Bảng điểm bàn {n} đã sẵn sàng. Nhấn bắt đầu.', 'Marcador de la mesa {n} listo. Pulse inicio.'],
        board_ready: ['점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.', 'Scoreboard is ready. Press start to begin.', 'スコアボードが準備できました。開始ボタンを押してください。', '记分牌已准备好，请按开始按钮。', 'Bảng điểm đã sẵn sàng. Nhấn bắt đầu.', 'Marcador listo. Pulse inicio.'],
        remote_sync: ['관리자 원격 보정으로 점수와 이닝이 동기화되었습니다.', 'Score and inning synchronized by admin remote adjustment.', '管理者の遠隔調整でスコアとイニングが同期されました。', '管理员远程调整已同步分数和局数。', 'Điểm và lượt đã được đồng bộ bởi quản trị viên.', 'Puntuación y entrada sincronizadas por el administrador.'],
        inactivity_logout: ['장시간 조작이 감지되지 않아 잠시 후 경기를 종료하고 자동 로그아웃합니다.', 'No activity detected for a while. The match will end and you will be logged out shortly.', '長時間操作がないため、まもなく試合を終了して自動ログアウトします。', '长时间未检测到操作，稍后将结束比赛并自动退出。', 'Không có thao tác trong thời gian dài. Trận đấu sẽ kết thúc và tự đăng xuất.', 'Sin actividad durante un tiempo. El partido terminará y se cerrará la sesión.'],
        break_set: ['휴식 시간이 {n}분으로 설정되었습니다.', 'Break time set to {n} minutes.', '休憩時間が{n}分に設定されました。', '休息时间已设为{n}分钟。', 'Thời gian nghỉ đã đặt {n} phút.', 'Descanso ajustado a {n} minutos.'],
        game_paused: ['경기가 일시 정지되었습니다.', 'The match is paused.', '試合が一時停止されました。', '比赛已暂停。', 'Trận đấu đã tạm dừng.', 'El partido está en pausa.'],
        break_exceeded: ['설정된 휴식 가능 시간이 초과되어 경기를 자동으로 저장하고 로그아웃합니다.', 'Break time exceeded. Saving the match and logging out.', '休憩可能時間を過ぎたため、試合を自動保存してログアウトします。', '超过休息时间，自动保存比赛并退出。', 'Đã quá thời gian nghỉ. Tự động lưu trận đấu và đăng xuất.', 'Descanso superado. Guardando el partido y cerrando sesión.'],
        limit_inning_end: ['제한 이닝 {n}이닝이 모두 종료되었습니다. 백분율로 승자를 판정합니다.', 'All {n} limited innings are finished. Winner decided by percentage.', '制限{n}イニングがすべて終了しました。割合で勝者を判定します。', '限制的{n}局已全部结束，按百分比判定胜者。', 'Đã kết thúc {n} lượt giới hạn. Phân định thắng thua theo phần trăm.', 'Terminaron las {n} entradas límite. Ganador por porcentaje.'],
        time_end_judge: ['{n}분 경기 시간이 모두 종료되었습니다. 점수로 승자를 판정합니다.', 'The {n}-minute match time is over. Winner decided by score.', '{n}分の試合時間が終了しました。スコアで勝者を判定します。', '{n}分钟比赛时间已结束，按分数判定胜者。', 'Hết {n} phút thi đấu. Phân định thắng thua theo điểm.', 'Terminó el tiempo de {n} minutos. Ganador por puntuación.'],
        no_prev_turn: ['취소할 이전 턴 기록이 없습니다.', 'No previous turn to undo.', '取り消す前のターン記録がありません。', '没有可撤销的上一回合记录。', 'Không có lượt trước để hoàn tác.', 'No hay turno anterior para deshacer.'],
        turn_cancel: ['턴 취소', 'Turn undone', 'ターン取り消し', '撤销回合', 'Hoàn tác lượt', 'Turno deshecho'],
        no_score_cancel: ['현재 턴에서 취소할 득점 기록이 없습니다. 턴 취소 버튼을 이용하세요.', 'No score to undo in this turn. Use the turn undo button.', 'このターンで取り消す得点がありません。ターン取り消しボタンを使ってください。', '本回合没有可撤销的得分，请使用撤销回合按钮。', 'Không có điểm để hoàn tác trong lượt này. Hãy dùng nút hoàn tác lượt.', 'No hay puntos para deshacer en este turno. Use el botón de deshacer turno.'],
        score_cancel: ['점수 취소', 'Score undone', '得点取り消し', '撤销得分', 'Hoàn tác điểm', 'Puntos deshechos'],
        settings_changed: ['설정이 변경되었습니다.', 'Settings changed.', '設定が変更されました。', '设置已更改。', 'Đã thay đổi cài đặt.', 'Ajustes cambiados.'],
        voice_on: ['음성 안내가 켜졌습니다.', 'Voice guidance is on.', '音声案内がオンになりました。', '语音提示已开启。', 'Đã bật hướng dẫn giọng nói.', 'Guía de voz activada.'],
        settings_reset: ['{name} 설정을 초기화했습니다.', '{name} settings reset.', '{name}設定を初期化しました。', '已重置{name}设置。', 'Đã đặt lại cài đặt {name}.', 'Ajustes de {name} restablecidos.'],
        seat_swap_names: ['{name}, {m} 자리 교대', '{name} and {m} swap seats', '{name}選手と{m}選手、席を交代', '{name}与{m}交换座位', '{name} và {m} đổi chỗ', '{name} y {m} cambian de asiento'],
        player_selected: ['{name} 선수 선택', '{name} selected', '{name}選手を選択', '已选择{name}选手', 'Đã chọn {name}', '{name} seleccionado'],
        seat_change_no: ['경기 시작 후에는 자리를 변경할 수 없습니다.', 'Seats cannot be changed after the match starts.', '試合開始後は席を変更できません。', '比赛开始后不能更换座位。', 'Không thể đổi chỗ sau khi trận đấu bắt đầu.', 'No se pueden cambiar los asientos tras el inicio.'],
        seat_swapped: ['선수 자리를 교대했습니다.', 'Player seats swapped.', '選手の席を交代しました。', '已交换选手座位。', 'Đã đổi chỗ người chơi.', 'Asientos cambiados.'],
        ball_color_no: ['경기 시작 후에는 공 색상을 변경할 수 없습니다.', 'Ball color cannot be changed after the match starts.', '試合開始後は球の色を変更できません。', '比赛开始后不能更改球的颜色。', 'Không thể đổi màu bi sau khi trận đấu bắt đầu.', 'No se puede cambiar el color de la bola tras el inicio.'],
        odd_ball_rotate: ['홀수 인원 경기는 매 이닝마다 본인 공 색상이 흰공과 노란공으로 교대됩니다.', 'In odd-player matches, your ball color alternates between white and yellow each inning.', '奇数人数の試合では、毎イニング自分の球の色が白と黄色で交代します。', '奇数人数比赛每局自己的球色在白球和黄球之间交替。', 'Trận số người lẻ, màu bi của bạn luân phiên trắng và vàng mỗi lượt.', 'En partidos impares, el color de su bola alterna blanco y amarillo cada entrada.'],
        four_ball_fixed: ['4인 경기는 초구 흰공, 다음 노랑 순서가 고정되어 있습니다.', 'In 4-player matches, the order is fixed: white first, then yellow.', '4人試合は初球白、次に黄色の順序が固定されています。', '4人比赛顺序固定：先白球，后黄球。', 'Trận 4 người thứ tự cố định: trắng trước, vàng sau.', 'En partidos de 4, el orden es fijo: blanca primero, luego amarilla.'],
        extra_inning_start: ['후구 연장 이닝을 시작합니다.', 'Starting the extra inning.', '延長イニングを開始します。', '开始加局。', 'Bắt đầu lượt phụ.', 'Comienza la entrada extra.']
    };
    function voiceText(key, params, lang) {
        const row = VOICE[key];
        if (!row) return key;
        const code = LANGS[lang] ? lang : voiceLang();
        let out = row[ORDER.indexOf(code)] || row[0];
        const p = params || {};
        Object.keys(p).forEach(k => { out = out.split('{' + k + '}').join(String(p[k])); });
        return out.replace(/\{(name|n|m|label|next)\}/g, '');
    }


    function uiLang() {
        const v = localStorage.getItem('sb_ui_lang') || 'ko';
        return LANGS[v] ? v : 'ko';
    }
    function voiceLang() {
        const v = localStorage.getItem('sb_voice_lang') || uiLang();
        return LANGS[v] ? v : 'ko';
    }
    function t(key) {
        const row = DICT[key];
        if (!row) return key;
        return row[ORDER.indexOf(uiLang())] || row[0];
    }
    function apply(root) {
        const scope = root || document;
        scope.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = t(el.getAttribute('data-i18n'));
        });
        scope.querySelectorAll('[data-i18n-ph]').forEach(el => {
            el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
        });
        document.documentElement.lang = uiLang();
    }
    function langOptions(selected) {
        return ORDER.map(code =>
            `<option value="${code}" ${code === selected ? 'selected' : ''}>${LANGS[code].label}</option>`
        ).join('');
    }

    window.I18N = { LANGS, ORDER, VOICE, uiLang, voiceLang, t, voiceText, apply, langOptions,
                    ttsLang: () => LANGS[voiceLang()].tts };
    document.addEventListener('DOMContentLoaded', () => apply());
})();
