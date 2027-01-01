// static/js/voice.js
// 사투리 텍스트 변환, TTS(음성 합성) 출력(안드로이드 cancel 직후 발화 누락 방지 · GC 끊김 방어 · 18점 대체용어 지원) 및 Web Audio API 효과음(비프음) 합성 전담 모듈

let __voiceSpeakTimer = null;
let __activeUtterance = null;
let __sfxAudioCtx = null;
// 음성 자동재생 정책 대응 (2027-01-01): 첫 사용자 제스처에서 무음 발화로
// speechSynthesis를 깨우고(prime), 그 전 발화는 최신 1건만 보관했다가
// prime 직후 읽는다.
let __voicePrimed = false;
let __queuedPreActivationUtterance = null;
let __cachedVoices = [];
let __primeUtterance = null;

// =========================================================================
// 1. Web Audio API 효과음(비프음) 합성 엔진 (외부 음원 불필요 · TTS와 독립 제어)
// =========================================================================

function isSfxEnabled() {
    if (window.isSimulationMode) return false;
    // 2026-12-25: 효과음 기본 꺼짐. 설정에서 다시 '사용'을 눌러 명시적으로 켠 기기에서만 낸다.
    try {
        if (localStorage.getItem('billiards_sfx_opt_in_20261225') !== '1') return false;
    } catch (e) {
        return false;
    }
    const activeCfg = (typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null;
    if (activeCfg && activeCfg.sfx_enabled !== undefined) {
        return activeCfg.sfx_enabled === true;
    }
    const chk = document.getElementById('sfxEnabled');
    if (chk) return chk.checked;
    return false;
}

function _getSfxAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!__sfxAudioCtx) {
        try {
            __sfxAudioCtx = new AudioCtx();
        } catch (e) {
            return null;
        }
    }
    if (__sfxAudioCtx.state === 'suspended') {
        __sfxAudioCtx.resume().catch(() => {});
    }
    return __sfxAudioCtx;
}

function _playToneSteps(steps) {
    const ctx = _getSfxAudioContext();
    if (!ctx) return;

    const baseTime = ctx.currentTime + 0.01;
    steps.forEach((step) => {
        const startAt = baseTime + (step.delay || 0);
        const dur = step.dur || 0.09;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = step.wave || 'sine';
        osc.frequency.setValueAtTime(step.freq || 880, startAt);
        if (step.freqEnd) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(40, step.freqEnd), startAt + dur);
        }

        const vol = step.vol !== undefined ? step.vol : 0.16;
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(vol, startAt + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(startAt + dur + 0.02);
    });
}

function playSfx(type, forcePreview = false) {
    if (window.isSimulationMode) return;
    if (!forcePreview && !isSfxEnabled()) return;

    try {
        switch (type) {
            case 'score':
                _playToneSteps([
                    { freq: 880, dur: 0.065, delay: 0, wave: 'triangle', vol: 0.16 },
                    { freq: 1318.5, dur: 0.11, delay: 0.06, wave: 'triangle', vol: 0.16 }
                ]);
                break;
            case 'foul':
                _playToneSteps([
                    { freq: 230, freqEnd: 140, dur: 0.22, delay: 0, wave: 'sawtooth', vol: 0.14 }
                ]);
                break;
            case 'turn':
                _playToneSteps([
                    { freq: 520, freqEnd: 660, dur: 0.08, delay: 0, wave: 'sine', vol: 0.13 }
                ]);
                break;
            case 'undo':
                _playToneSteps([
                    { freq: 640, freqEnd: 420, dur: 0.09, delay: 0, wave: 'sine', vol: 0.13 }
                ]);
                break;
            case 'cushion':
                _playToneSteps([
                    { freq: 784, dur: 0.07, delay: 0, wave: 'triangle', vol: 0.16 },
                    { freq: 1046.5, dur: 0.08, delay: 0.07, wave: 'triangle', vol: 0.16 },
                    { freq: 1318.5, dur: 0.14, delay: 0.14, wave: 'triangle', vol: 0.17 }
                ]);
                break;
            case 'warn10':
                _playToneSteps([
                    { freq: 960, dur: 0.07, delay: 0, wave: 'square', vol: 0.09 },
                    { freq: 960, dur: 0.07, delay: 0.12, wave: 'square', vol: 0.09 }
                ]);
                break;
            case 'warn5':
                _playToneSteps([
                    { freq: 1180, dur: 0.06, delay: 0, wave: 'square', vol: 0.1 },
                    { freq: 1180, dur: 0.06, delay: 0.1, wave: 'square', vol: 0.1 },
                    { freq: 1180, dur: 0.08, delay: 0.2, wave: 'square', vol: 0.11 }
                ]);
                break;
            case 'expired':
                _playToneSteps([
                    { freq: 440, freqEnd: 290, dur: 0.42, delay: 0, wave: 'sawtooth', vol: 0.16 }
                ]);
                break;
            case 'win':
                _playToneSteps([
                    { freq: 523.25, dur: 0.09, delay: 0, wave: 'triangle', vol: 0.16 },
                    { freq: 659.25, dur: 0.09, delay: 0.09, wave: 'triangle', vol: 0.16 },
                    { freq: 783.99, dur: 0.1, delay: 0.18, wave: 'triangle', vol: 0.17 },
                    { freq: 1046.5, dur: 0.28, delay: 0.28, wave: 'triangle', vol: 0.18 }
                ]);
                break;
            case 'start':
                _playToneSteps([
                    { freq: 587.33, dur: 0.08, delay: 0, wave: 'triangle', vol: 0.14 },
                    { freq: 880, dur: 0.14, delay: 0.08, wave: 'triangle', vol: 0.15 }
                ]);
                break;
            default:
                break;
        }
    } catch (e) {}
}

function _inferSfxTypeFromText(rawText) {
    const t = String(rawText || '').trim();
    if (!t) return null;

    if (t.includes('제한 시간이 초과') || t.includes('시간이 모두 종료')) return 'expired';
    if (t.includes('5초 남았습니다')) return 'warn5';
    if (t.includes('10초 남았습니다')) return 'warn10';
    if (t.includes('승리하였습니다') || t.includes('등 확정') || t.includes('축하합니다')) return 'win';
    if (t.includes('목표 점수 달성') || t.includes('쓰리쿠션 성공') || t.includes('빈쿠션 성공') || t.includes('마무리 쿠션 성공')) return 'cushion';
    if (
        t.includes('파울') ||
        t.includes('순서가 아닙니다') ||
        t.includes('부터 터치해야 합니다') ||
        t.includes('먼저 시작 버튼을') ||
        t.includes('변경할 수 없습니다') ||
        t.includes('횟수가 없습니다')
    ) return 'foul';
    if (t.includes('점수 취소') || t.includes('턴 취소') || t.includes('취소할')) return 'undo';
    if (t.includes('득점하셨습니다') || t.includes('남았습니다') || /^\d+$/.test(t) || t === '열여덟') return 'score';
    if (t.includes('선수 순서') || t.includes('이닝 시작') || t.includes('선수 턴') || t.includes('선공') || t.includes('초구')) return 'turn';
    if (t.includes('시작합니다') || t.includes('재개합니다') || t.includes('시간 연장')) return 'start';
    return null;
}

// =========================================================================
// 2. 사투리 변환 및 TTS 음성 출력 (18점 대체용어 옵션 지원)
// =========================================================================

function applyDialect(text, dialect) {
    if (!dialect || dialect === 'standard') return text;

    let t = text;
    if (dialect === 'gyeongsang') {
        t = t.replace(/설정이 변경되었습니다/g, '설정이 바꼈심더');
        t = t.replace(/경기를 시작합니다/g, '경기 시작합니데이');
        t = t.replace(/시작합니다/g, '시작합니데이');
        t = t.replace(/승리하였습니다/g, '이겼십니더');
        t = t.replace(/축하합니다/g, '추카합니데이');
        t = t.replace(/선택하세요/g, '선택하소');
        t = t.replace(/차례입니다/g, '차례입니더');
        t = t.replace(/성공하고 터치하세요/g, '성공하고 팍 터치하소');
        t = t.replace(/취소했습니다/g, '취소했심더');
    } else if (dialect === 'jeolla') {
        t = t.replace(/설정이 변경되었습니다/g, '설정이 바껴부렀어라');
        t = t.replace(/경기를 시작합니다/g, '경기 시작해부러요');
        t = t.replace(/시작합니다/g, '시작한당께요');
        t = t.replace(/승리하였습니다/g, '이겨부렀어라');
        t = t.replace(/축하합니다/g, '아따 축하해부러요');
        t = t.replace(/선택하세요/g, '선택하쇼잉');
        t = t.replace(/차례입니다/g, '차례구마잉');
        t = t.replace(/성공하고 터치하세요/g, '성공하고 터치하쇼잉');
        t = t.replace(/취소했습니다/g, '취소해부렀당께');
    } else if (dialect === 'chungcheong') {
        t = t.replace(/설정이 변경되었습니다/g, '설정이 변경됐슈');
        t = t.replace(/경기를 시작합니다/g, '경기 시작해유');
        t = t.replace(/시작합니다/g, '시작해유');
        t = t.replace(/승리하였습니다/g, '이겼슈');
        t = t.replace(/축하합니다/g, '축하해유');
        t = t.replace(/선택하세요/g, '선택해봐유');
        t = t.replace(/차례입니다/g, '차례구만유');
        t = t.replace(/성공하고 터치하세요/g, '성공허고 터치해봐유');
        t = t.replace(/취소했습니다/g, '취소했슈');
    }
    return t;
}


// 음성 문구 틀 번역 (2026-12-21): 한국어 발화 문장을 종류별 틀로 바꿔 음성 언어로 읽는다.
// 직접 쓴 한국어 문장(커스텀 템플릿·18점 대체 용어)은 한국어 전용이라 다른 언어에서는 틀 문장으로 읽는다.
function _voiceLangCode() {
    return (window.I18N && I18N.voiceLang()) || 'ko';
}
function translateVoiceText(text, lang) {
    if (!window.I18N || !lang || lang === 'ko') return text;
    const V = (key, params) => I18N.voiceText(key, params, lang);
    const cushion = label => V(label === '쓰리쿠션' ? 'cushion3' : label === '빈쿠션' ? 'cushion_free' : 'cushion_final');
    const remainMode = localStorage.getItem('sb_remain_phrase') || 'default';
    const remainKey = { points_left: 'remain_points_left', to_go: 'remain_to_go', hurry: 'remain_hurry' }[remainMode] || 'remain_default';
    let t = String(text || '').trim();
    const rules = [
        [/^(\d+)점 득점하셨습니다\. 남은 점수 (\d+)점!$/, m => V('scored_remain', { n: m[1], m: m[2] })],
        [/^(\d+)점 득점하셨습니다\. 마지막 10점 남았습니다!$/, m => V('scored_last10', { n: m[1] })],
        [/^(\d+)점 득점하셨습니다\. (\d+) ?점,? 남았습니다$/, m => V('scored_remain_custom', { n: m[1], m: m[2] })],
        [/^(\d+)점 득점하셨습니다\. 목표 점수 달성! 마무리 (.+?) 차례입니다\.$/, m => V('scored_target_cushion', { n: m[1], label: cushion(m[2].replace(/ \d+회$/, '')) })],
        [/^(\d+)점 득점하셨습니다\. (?:축하합니다! )?(.+?) 선수가 승리하였습니다!$/, m => V('scored_win_player', { n: m[1], name: m[2] })],
        [/^(\d+)점 득점하셨습니다\. (?:축하합니다! )?(.+?)이 승리하였습니다!$/, m => V('scored_win_team', { n: m[1], name: m[2] })],
        [/^(\d+)점 득점하셨습니다\.?$/, m => V('scored', { n: m[1] })],
        [/^(?:축하합니다! )?(.+?) 선수 (\d+)등 확정! 모든 순위가 결정되어 경기를 종료합니다\.$/, m => V('rank_end', { name: m[1], n: m[2] })],
        [/^(.+?) 선수 (\d+)등 확정! 제한 이닝 도달로 나머지 순위를 백분율로 판정합니다\.$/, m => V('rank_percent', { name: m[1], n: m[2] })],
        [/^(?:축하합니다! )?(.+?) 선수 (\d+)등 확정! 다음 순위 결정을 계속합니다\. (.+?) 선수 차례입니다\.$/, m => V('rank_continue', { name: m[1], n: m[2], m: m[3] })],
        [/^(?:축하합니다! )?(.+?) 선수가 승리하였습니다!$/, m => V('win_player', { name: m[1] })],
        [/^(?:축하합니다! )?(.+?)이 승리하였습니다!$/, m => V('win_team', { name: m[1] })],
        [/^(.+?) 선수는 이미 (\d+)등으로 경기를 마쳤습니다\.$/, m => V('already_done', { name: m[1], n: m[2] })],
        [/^(.+?) 선수는 이미 (\d+)등 확정된 선수입니다\.$/, m => V('already_confirmed', { name: m[1], n: m[2] })],
        [/^마지막 (\d+)이닝 시작\. (.+?) 선수 순서\.$/, m => V('last_inning_start', { n: m[1], name: m[2] })],
        [/^(\d+)이닝 시작\. (.+?) 선수 순서\.$/, m => V('inning_start', { n: m[1], name: m[2] })],
        [/^지정된 순서가 아닙니다\. (.+?) 선수 차례입니다\.$/, m => V('wrong_order', { name: m[1] })],
        [/^(.+?) 선수 시간 연장\. (\d+)초 추가되었습니다\.$/, m => V('extension', { name: m[1], n: m[2] })],
        [/^(.+?) 성공! 남은 .+? (\d+)회!$/, m => V('cushion_success_remain', { label: cushion(m[1]), n: m[2] })],
        [/^파울! 남은 (.+?) (\d+)회$/, m => V('foul_remain', { label: cushion(m[1]), n: m[2] })],
        [/^파울! 남은 점수 (\d+)점$/, m => V('foul') + '! ' + V('remain_score', { n: m[1] })],
        [/^경기 시작은 (흰색|노란색) ?(.*?)부터 터치해야 합니다\.$/, m => V('start_touch', { label: V(m[1] === '흰색' ? 'ball_white' : 'ball_yellow'), name: m[2] ? ' ' + m[2] : '', next: m[2] ? '、' + m[2] : '' })],
        [/^(.+?) 선수 초구 흰공 지정$/, m => V('first_white', { name: m[1] })],
        [/^(.+?) 선수 선공 지정$/, m => V('break_designated', { name: m[1] })],
        [/^(.+?) 선수 흰공 선공$/, m => V('white_break', { name: m[1] })],
        [/^(.+?) 선수 차례입니다\.?$/, m => V('turn', { name: m[1] })],
        [/^(.+?) 선수 순서\.?$/, m => V('turn_order', { name: m[1] })],
        [/^(.+?) 선수 턴$/, m => V('player_turn', { name: m[1] })],
        [/^(.+?), (.+?) 자리 교대$/, m => V('seat_swap_names', { name: m[1], m: m[2] })],
        [/^(.+?) 선수 선택$/, m => V('player_selected', { name: m[1] })],
        [/^이닝 제한이 (.+?)으로 변경되었습니다\.$/, m => V('inning_limit_changed', { name: m[1] })],
        [/^테이블 (\d+)번 점수판이 준비되었습니다\. 시작 버튼을 눌러 경기를 시작하세요\.$/, m => V('table_ready', { n: m[1] })],
        [/^(\d+)분 제한 경기를 시작합니다\.$/, m => V('game_start_limit', { n: m[1] })],
        [/^(\d+)분 경기 시간이 모두 종료되었습니다\. 점수로 승자를 판정합니다\.$/, m => V('time_end_judge', { n: m[1] })],
        [/^제한 이닝 (\d+)이닝이 모두 종료되었습니다\. 백분율로 승자를 판정합니다\.$/, m => V('limit_inning_end', { n: m[1] })],
        [/^휴식 시간이 (\d+)분으로 설정되었습니다\.$/, m => V('break_set', { n: m[1] })],
        [/^(.+?) 설정을 초기화했습니다\.$/, m => V('settings_reset', { name: m[1] })],
        [/^(\d+)\s*점\s*남았습니다\.?$/, m => V(remainKey, { n: m[1] })],
        [/^남은 점수 (\d+)점$/, m => V('remain_score', { n: m[1] })]
    ];
    for (const [re, fn] of rules) {
        const m = t.match(re);
        if (m) return fn(m);
    }
    const exact = {
        '10초 남았습니다.': 'warn10', '5초 남았습니다.': 'warn5',
        '제한 시간이 초과되었습니다.': 'time_expired',
        '남은 시간 연장 횟수가 없습니다.': 'no_extension',
        '파울': 'foul', '축하합니다!': 'congrats',
        '경기를 시작합니다.': 'game_start', '경기를 재개합니다.': 'game_resume',
        '경기 시간을 일시 정지했습니다.': 'game_pause_time',
        '경기 시간을 재개합니다.': 'game_resume_time',
        '경기를 정지하고 시작 제어판으로 돌아갑니다.': 'game_stop_return',
        '먼저 시작 버튼을 눌러 경기를 시작하세요.': 'press_start',
        '점수판이 준비되었습니다. 시작 버튼을 눌러 경기를 시작하세요.': 'board_ready',
        '관리자 원격 보정으로 점수와 이닝이 동기화되었습니다.': 'remote_sync',
        '장시간 조작이 감지되지 않아 잠시 후 경기를 종료하고 자동 로그아웃합니다.': 'inactivity_logout',
        '경기가 일시 정지되었습니다.': 'game_paused',
        '설정된 휴식 가능 시간이 초과되어 경기를 자동으로 저장하고 로그아웃합니다.': 'break_exceeded',
        '취소할 이전 턴 기록이 없습니다.': 'no_prev_turn', '턴 취소': 'turn_cancel',
        '현재 턴에서 취소할 득점 기록이 없습니다. 턴 취소 버튼을 이용하세요.': 'no_score_cancel',
        '점수 취소': 'score_cancel', '설정이 변경되었습니다.': 'settings_changed',
        '음성 안내가 켜졌습니다.': 'voice_on',
        '경기 시작 후에는 자리를 변경할 수 없습니다.': 'seat_change_no',
        '선수 자리를 교대했습니다.': 'seat_swapped',
        '경기 시작 후에는 공 색상을 변경할 수 없습니다.': 'ball_color_no',
        '홀수 인원 경기는 매 이닝마다 본인 공 색상이 흰공과 노란공으로 교대됩니다.': 'odd_ball_rotate',
        '4인 경기는 초구 흰공, 다음 노랑 순서가 고정되어 있습니다.': 'four_ball_fixed',
        '후구 연장 이닝을 시작합니다.': 'extra_inning_start'
    };
    if (exact[t]) return V(exact[t]);
    // 틀에 없는 직접 쓴 문장은 그대로 읽는다(한국어 전용 안내 참고)
    return t;
}


// 상황별 음성 안내 토글: 기본 전부 사용. 끈 상황은 TTS만 막고 비프음은 기존 설정을 따른다.
const VOICE_CATEGORIES = ['score', 'foul', 'cushion', 'win', 'turn', 'clock', 'start_pause', 'undo', 'notice'];
function getVoiceCategories() {
    try {
        const raw = JSON.parse(localStorage.getItem('sb_voice_categories') || '{}');
        const out = {};
        VOICE_CATEGORIES.forEach(c => { out[c] = raw[c] !== false; });
        return out;
    } catch (e) {
        const out = {};
        VOICE_CATEGORIES.forEach(c => { out[c] = true; });
        return out;
    }
}
function setVoiceCategory(category, enabled) {
    if (!VOICE_CATEGORIES.includes(category)) return;
    const cats = getVoiceCategories();
    cats[category] = !!enabled;
    try { localStorage.setItem('sb_voice_categories', JSON.stringify(cats)); } catch (e) {}
    syncVoiceCategoryControls();
}
function syncVoiceCategoryControls() {
    const cats = getVoiceCategories();
    document.querySelectorAll('[data-voice-category]').forEach(el => {
        el.checked = cats[el.getAttribute('data-voice-category')] !== false;
    });
}
function inferVoiceCategory(text, inferredSfx) {
    const t = String(text || '');
    if (inferredSfx === 'expired' || inferredSfx === 'warn5' || inferredSfx === 'warn10') return 'clock';
    if (inferredSfx === 'win') return 'win';
    if (inferredSfx === 'cushion') return 'cushion';
    if (inferredSfx === 'foul') return 'foul';
    if (inferredSfx === 'undo') return 'undo';
    if (inferredSfx === 'score') return 'score';
    if (inferredSfx === 'turn') return 'turn';
    if (inferredSfx === 'start') return 'start_pause';
    if (t.includes('일시정지') || t.includes('휴식') || t.includes('재개') || t.includes('후구')
        || t.includes('제한 이닝') || t.includes('제한 시간') || t.includes('경기를 시작')
        || t.includes('이닝 제한')) return 'start_pause';
    if (t.includes('취소')) return 'undo';
    if (t.includes('쿠션') || t.includes('목표 점수 달성')) return 'cushion';
    if (t.includes('차례') || t.includes('순서') || t.includes('이닝')) return 'turn';
    if (t.includes('초 남') || t.includes('시간 연장') || t.includes('연장 횟수')) return 'clock';
    if (t.includes('득점') || t.includes('점 남') || t.includes('남은 점수')) return 'score';
    if (t.includes('파울')) return 'foul';
    if (t.includes('승리') || t.includes('확정') || t.includes('무승부')) return 'win';
    return 'notice';
}
window.getVoiceCategories = getVoiceCategories;
window.setVoiceCategory = setVoiceCategory;
window.syncVoiceCategoryControls = syncVoiceCategoryControls;
window.inferVoiceCategory = inferVoiceCategory;

function _refreshCachedVoices() {
    try {
        if ('speechSynthesis' in window) {
            const voices = window.speechSynthesis.getVoices() || [];
            if (voices.length) __cachedVoices = voices;
        }
    } catch (e) {}
    return __cachedVoices;
}

function _pickVoiceForLang(lang) {
    const voices = _refreshCachedVoices();
    if (!voices.length) return null;
    const wanted = String(lang || 'ko-KR').toLowerCase();
    const prefix = wanted.split('-')[0];
    const exact = voices.filter(v => String(v.lang || '').toLowerCase().replace('_', '-') === wanted);
    const byPrefix = voices.filter(v => String(v.lang || '').toLowerCase().startsWith(prefix));
    const pool = exact.length ? exact : byPrefix;
    if (!pool.length) return null;
    // 한국어면 로컬(기기 내장) 음성과 한국어 표기 음성을 우선한다.
    const scored = pool.map(v => {
        let score = 0;
        if (v.localService) score += 2;
        if (prefix === 'ko' && /한국|korean/i.test(v.name || '')) score += 3;
        if (v.default) score += 1;
        return { v, score };
    }).sort((a, b) => b.score - a.score);
    return scored[0].v;
}

if ('speechSynthesis' in window && typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', () => { _refreshCachedVoices(); });
} else if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => { _refreshCachedVoices(); };
}

function _speakUtteranceNow(dialectText) {
    const synth = window.speechSynthesis;
    // prime 무음 발화만 큐에 있으면 취소하지 않고 그 뒤에 이어 읽는다.
    const onlyPrimeBusy = Boolean(__primeUtterance) && !__activeUtterance;
    const wasBusy = Boolean(synth.speaking || synth.pending) && !onlyPrimeBusy;
    try {
        if (wasBusy) synth.cancel();
        if (synth.paused) synth.resume();
    } catch (e) {}
    if (__voiceSpeakTimer) {
        clearTimeout(__voiceSpeakTimer);
        __voiceSpeakTimer = null;
    }
    const runSpeak = () => {
        __voiceSpeakTimer = null;
        try {
            const utterance = new SpeechSynthesisUtterance(dialectText);
            utterance.lang = (window.I18N && I18N.ttsLang()) || 'ko-KR';
            const voice = _pickVoiceForLang(utterance.lang);
            if (voice) utterance.voice = voice;
            const num = (key, def, min, max) => {
                const v = parseFloat(localStorage.getItem(key));
                return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
            };
            utterance.rate = num('sb_voice_rate', 1.1, 0.5, 2.0);
            utterance.pitch = num('sb_voice_pitch', 1.0, 0.5, 2.0);
            utterance.volume = num('sb_voice_volume', 1.0, 0.0, 1.0);
            utterance.onend = () => {
                if (__activeUtterance === utterance) __activeUtterance = null;
            };
            utterance.onerror = (event) => {
                if (__activeUtterance === utterance) __activeUtterance = null;
                const err = (event && event.error) || 'unknown';
                if (err === 'canceled' || err === 'interrupted') {
                    console.debug('[voice] utterance ' + err);
                } else {
                    console.warn('[voice] utterance error:', err, String(dialectText).slice(0, 60));
                }
            };
            __activeUtterance = utterance;
            synth.speak(utterance);
        } catch (e) {
            console.warn('[voice] speak failed:', e && e.message ? e.message : e);
        }
    };
    // 안드로이드 크롬·삼성 인터넷에서 cancel() 직후 speak() 호출 시 음성이 씹히는 현상 방지
    if (wasBusy) {
        __voiceSpeakTimer = setTimeout(runSpeak, 40);
    } else {
        runSpeak();
    }
}

// 첫 제스처에서 호출: 볼륨 0 발화 + AudioContext resume으로 음성 경로를 연다.
// 보관 중이던 최신 발화 1건이 있으면 prime 직후 읽는다.
function primeVoice() {
    if (__voicePrimed) return true;
    __voicePrimed = true;
    try { _getSfxAudioContext(); } catch (e) {}
    _refreshCachedVoices();
    if ('speechSynthesis' in window) {
        try {
            const prime = new SpeechSynthesisUtterance(' ');
            prime.volume = 0;
            prime.rate = 2.0;
            prime.lang = (window.I18N && I18N.ttsLang()) || 'ko-KR';
            const voice = _pickVoiceForLang(prime.lang);
            if (voice) prime.voice = voice;
            prime.onend = () => { if (__primeUtterance === prime) __primeUtterance = null; };
            prime.onerror = (event) => {
                if (__primeUtterance === prime) __primeUtterance = null;
                console.debug('[voice] prime utterance ' + ((event && event.error) || 'error'));
            };
            __primeUtterance = prime;
            window.speechSynthesis.speak(prime);
        } catch (e) {
            console.warn('[voice] prime failed:', e && e.message ? e.message : e);
        }
    }
    if (__queuedPreActivationUtterance) {
        const queued = __queuedPreActivationUtterance;
        __queuedPreActivationUtterance = null;
        // prime 무음 발화 뒤에 이어 읽히도록 cancel 없이 큐에 넣는다.
        setTimeout(() => {
            try {
                const utterance = new SpeechSynthesisUtterance(queued);
                utterance.lang = (window.I18N && I18N.ttsLang()) || 'ko-KR';
                const voice = _pickVoiceForLang(utterance.lang);
                if (voice) utterance.voice = voice;
                const num = (key, def, min, max) => {
                    const v = parseFloat(localStorage.getItem(key));
                    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
                };
                utterance.rate = num('sb_voice_rate', 1.1, 0.5, 2.0);
                utterance.pitch = num('sb_voice_pitch', 1.0, 0.5, 2.0);
                utterance.volume = num('sb_voice_volume', 1.0, 0.0, 1.0);
                utterance.onerror = (event) => {
                    const err = (event && event.error) || 'unknown';
                    if (err !== 'canceled' && err !== 'interrupted') {
                        console.warn('[voice] queued utterance error:', err);
                    }
                };
                __activeUtterance = utterance;
                window.speechSynthesis.speak(utterance);
            } catch (e) {
                console.warn('[voice] queued speak failed:', e && e.message ? e.message : e);
            }
        }, 60);
    }
    return true;
}
window.primeVoice = primeVoice;

// 첫 제스처(어디든)에서 음성 경로를 연다.
['pointerdown', 'touchstart', 'click', 'keydown'].forEach(evt => {
    document.addEventListener(evt, () => { primeVoice(); }, { passive: true, once: true });
});

function speak(text, category) {
    if (window.isSimulationMode) return;

    let processedText = String(text || '').trim();
    if (!processedText) return;

    const voiceLang = _voiceLangCode();
    // 선수 호명 옵션 (2026-12-25): 기본 끄기. 끄면 차례 알림에서 선수 이름을 부르지 않는다.
    // 득점·승리·순위 확정 같은 결과 안내는 그대로 읽는다.
    try {
        if (localStorage.getItem('sb_turn_name_voice') !== '1') {
            processedText = processedText
                .replace(/^((?:마지막 )?\d+이닝 시작\.) .+? 선수 순서\.$/, '$1 다음 선수 순서.')
                .replace(/^.+? 선수 순서$/, '다음 선수 순서')
                .replace(/^.+? 선수 턴$/, '다음 선수 턴')
                .replace(/^지정된 순서가 아닙니다\. .+? 선수 차례입니다\.$/, '지정된 순서가 아닙니다. 차례를 확인하세요.')
                .replace(/^((?:축하합니다! )?.+? 선수 \d+등 확정! 다음 순위 결정을 계속합니다\.) .+? 선수 차례입니다\.$/, '$1 다음 선수 차례입니다.');
        }
    } catch (e) { /* 설정 오류 시 원문 안내 */ }
    // Lets 기능: 음성 문구 템플릿 + 턴 알림 이름 읽기 선택 (2026-12-21)
    // 직접 쓴 한국어 문구는 한국어 전용이라 다른 언어에서는 틀 문장으로 읽는다.
    if (voiceLang === 'ko') try {
        const turnPlayer = (typeof sbState !== 'undefined' && sbState.players)
            ? sbState.players[(sbState.turn || 1) - 1] : null;
        const turnName = turnPlayer ? turnPlayer.name : '';
        const tplRaw = localStorage.getItem('sb_voice_templates') || '';
        tplRaw.split('\n').forEach(line => {
            const idx = line.indexOf('=');
            if (idx <= 0) return;
            const from = line.slice(0, idx).trim();
            const to = line.slice(idx + 1).trim()
                .replaceAll('{name}', turnName)
                .replaceAll('{score}', turnPlayer ? String(turnPlayer.score || 0) : '0');
            if (from && to && processedText.includes(from)) {
                processedText = processedText.split(from).join(to);
            }
        });
        if (processedText.includes('차례')) {
            if (localStorage.getItem('sb_turn_name_voice') === '1' && turnName &&
                !processedText.includes(turnName)) {
                processedText = turnName + ' 선수 ' + processedText;
            } else if (localStorage.getItem('sb_turn_name_voice') !== '1' && turnName) {
                processedText = processedText.split(turnName + ' 선수 ').join('')
                    .split(turnName + ' ').join('');
            }
        }
    } catch (e) { /* 템플릿 오류 시 원문 안내 */ }

    // Lets 기능: 남은 점수 문구 선택 + 18점 대체 용어 (2026-12-21)
    if (voiceLang === 'ko') try {
        const remainMode = localStorage.getItem('sb_remain_phrase') || 'default';
        if (remainMode !== 'default') {
            const remainTpl = {
                points_left: '{n}점 남았습니다',
                to_go: '목표까지 {n}점',
                hurry: '{n}점만 더 치면 됩니다'
            }[remainMode] || remainMode;
            processedText = processedText.replace(/(\d+)\s*점\s*남았습니다/g,
                (m, n) => remainTpl.replaceAll('{n}', n));
        }
        const term18 = localStorage.getItem('sb_term18');
        if (term18) {
            processedText = processedText
                .replace(/18\s*점/g, term18 + ' 점')
                .replace(/(^|[^0-9])18([^0-9]|$)/g, '$1' + term18 + '$2');
        }
    } catch (e) { /* 설정 오류 시 원문 안내 */ }

    // 효과음(비프음)은 음성(TTS) 음소거 여부와 독립적으로 동작
    const inferredSfx = _inferSfxTypeFromText(processedText);
    if (inferredSfx) {
        playSfx(inferredSfx);
    }

    const isEnabled = document.getElementById('voiceEnabled')?.checked;
    if (!isEnabled || !('speechSynthesis' in window)) return;
    const voiceCategory = (category && VOICE_CATEGORIES.includes(category))
        ? category : inferVoiceCategory(processedText, inferredSfx);
    if (getVoiceCategories()[voiceCategory] === false) return;

    const activeCustomCfg = (typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null;
    if (voiceLang === 'ko' && activeCustomCfg && activeCustomCfg.replace_18_term) {
        processedText = processedText
            .replace(/18\s*점/g, '열여덟 점')
            .replace(/(^|[^0-9])18([^0-9]|$)/g, '$1열여덟$2');
    }

    const dialect = (typeof currentVoiceDialect !== 'undefined' && currentVoiceDialect)
        ? currentVoiceDialect
        : 'standard';
    const dialectText = voiceLang === 'ko'
        ? applyDialect(processedText, dialect)
        : translateVoiceText(processedText, voiceLang);

    if (!__voicePrimed) {
        const activation = navigator.userActivation;
        if (activation && (activation.isActive || activation.hasBeenActive)) {
            // 제스처 안에서 불린 발화: 먼저 prime하고 바로 읽는다.
            // 보관본이 있으면 이 발화가 최신이므로 보관본은 버린다.
            __queuedPreActivationUtterance = null;
            primeVoice();
        } else if (!activation) {
            // userActivation을 모르는 브라우저는 기존처럼 바로 시도한다.
            __voicePrimed = true;
        } else {
            // 아직 사용자 제스처가 없음: 최신 1건만 보관하고 prime 때 읽는다.
            __queuedPreActivationUtterance = dialectText;
            return;
        }
    }
    _speakUtteranceNow(dialectText);
}

window.isSfxEnabled = isSfxEnabled;
window.playSfx = playSfx;
window.applyDialect = applyDialect;
window.speak = speak;
window.translateVoiceText = translateVoiceText;