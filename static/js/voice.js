// static/js/voice.js
// 사투리 텍스트 변환, TTS(음성 합성) 출력(안드로이드 cancel 직후 발화 누락 방지 · GC 끊김 방어 · 18점 대체용어 지원) 및 Web Audio API 효과음(비프음) 합성 전담 모듈

let __voiceSpeakTimer = null;
let __activeUtterance = null;
let __sfxAudioCtx = null;

// =========================================================================
// 1. Web Audio API 효과음(비프음) 합성 엔진 (외부 음원 불필요 · TTS와 독립 제어)
// =========================================================================

function isSfxEnabled() {
    if (window.isSimulationMode) return false;
    const activeCfg = (typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null;
    if (activeCfg && activeCfg.sfx_enabled !== undefined) {
        return activeCfg.sfx_enabled !== false;
    }
    const chk = document.getElementById('sfxEnabled');
    if (chk) return chk.checked;
    return true;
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

function speak(text) {
    if (window.isSimulationMode) return;

    let processedText = String(text || '').trim();
    if (!processedText) return;

    // Lets 기능: 음성 문구 템플릿 + 턴 알림 이름 읽기 선택 (2026-12-21)
    try {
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
            } else if (localStorage.getItem('sb_turn_name_voice') === '0' && turnName) {
                processedText = processedText.split(turnName + ' 선수 ').join('')
                    .split(turnName + ' ').join('');
            }
        }
    } catch (e) { /* 템플릿 오류 시 원문 안내 */ }

    // Lets 기능: 남은 점수 문구 선택 + 18점 대체 용어 (2026-12-21)
    try {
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

    const activeCustomCfg = (typeof sbState !== 'undefined' && sbState) ? sbState.customRuleConfig : null;
    if (activeCustomCfg && activeCustomCfg.replace_18_term) {
        processedText = processedText
            .replace(/18\s*점/g, '열여덟 점')
            .replace(/(^|[^0-9])18([^0-9]|$)/g, '$1열여덟$2');
    }

    const dialect = (typeof currentVoiceDialect !== 'undefined' && currentVoiceDialect)
        ? currentVoiceDialect
        : 'standard';
    const dialectText = applyDialect(processedText, dialect);

    if (__voiceSpeakTimer) {
        clearTimeout(__voiceSpeakTimer);
        __voiceSpeakTimer = null;
    }

    const synth = window.speechSynthesis;
    const wasBusy = Boolean(synth.speaking || synth.pending);

    try {
        if (wasBusy) {
            synth.cancel();
        }
        if (synth.paused) {
            synth.resume();
        }
    } catch (e) {}

    const runSpeak = () => {
        __voiceSpeakTimer = null;
        try {
            const utterance = new SpeechSynthesisUtterance(dialectText);
            // Lets 기능: 음성 언어 분리 + 속도·톤·음량 (2026-12-21)
            utterance.lang = (window.I18N && I18N.ttsLang()) || 'ko-KR';
            const num = (key, def, min, max) => {
                const v = parseFloat(localStorage.getItem(key));
                return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
            };
            utterance.rate = num('sb_voice_rate', 1.1, 0.5, 2.0);
            utterance.pitch = num('sb_voice_pitch', 1.0, 0.5, 2.0);
            utterance.volume = num('sb_voice_volume', 1.0, 0.0, 1.0);
            utterance.onend = () => {
                if (__activeUtterance === utterance) {
                    __activeUtterance = null;
                }
            };
            utterance.onerror = () => {
                if (__activeUtterance === utterance) {
                    __activeUtterance = null;
                }
            };
            __activeUtterance = utterance;
            synth.speak(utterance);
        } catch (e) {}
    };

    // 안드로이드 크롬·삼성 인터넷에서 cancel() 직후 speak() 호출 시 음성이 씹히는 현상 방지
    if (wasBusy) {
        __voiceSpeakTimer = setTimeout(runSpeak, 40);
    } else {
        runSpeak();
    }
}

window.isSfxEnabled = isSfxEnabled;
window.playSfx = playSfx;
window.applyDialect = applyDialect;
window.speak = speak;