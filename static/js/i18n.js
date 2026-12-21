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

    window.I18N = { LANGS, ORDER, uiLang, voiceLang, t, apply, langOptions,
                    ttsLang: () => LANGS[voiceLang()].tts };
    document.addEventListener('DOMContentLoaded', () => apply());
})();
