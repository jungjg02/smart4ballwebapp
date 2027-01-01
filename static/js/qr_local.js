// static/js/qr_local.js
// 외부 서버 없이 브라우저 안에서 QR 코드를 직접 생성한다.
// 바이트 모드(UTF-8), 오류 정정 레벨 M, 버전 1~10 자동 선택.
// QR 명세(ISO/IEC 18004)의 일반적인 구성 요소(GF(256), Reed-Solomon,
// 블록 인터리빙, 포맷/버전 정보, 마스크 페널티 평가)를 자체 구현했다.
(function (global) {
    'use strict';

    // 버전별 오류 정정 표 (레벨 M)
    // [블록당 EC 코드워드 수, 그룹1 블록 수, 그룹1 블록당 데이터 코드워드,
    //  그룹2 블록 수, 그룹2 블록당 데이터 코드워드]
    var EC_TABLE_M = [
        null,
        [10, 1, 16, 0, 0],   // V1  데이터 16
        [16, 1, 28, 0, 0],   // V2  데이터 28
        [26, 1, 44, 0, 0],   // V3  데이터 44
        [18, 2, 32, 0, 0],   // V4  데이터 64
        [24, 2, 43, 0, 0],   // V5  데이터 86
        [16, 4, 27, 0, 0],   // V6  데이터 108
        [18, 4, 31, 0, 0],   // V7  데이터 124
        [22, 2, 38, 2, 39],  // V8  데이터 154
        [22, 3, 36, 2, 37],  // V9  데이터 182
        [26, 4, 43, 1, 44]   // V10 데이터 216
    ];
    var MAX_VERSION = 10;

    // 정렬 패턴 중심 좌표 (버전별)
    var ALIGNMENT_CENTERS = [
        null,
        [],
        [6, 18],
        [6, 22],
        [6, 26],
        [6, 30],
        [6, 34],
        [6, 22, 38],
        [6, 24, 42],
        [6, 26, 46],
        [6, 28, 50]
    ];

    // 나머지 비트 수 (버전별)
    var REMAINDER_BITS = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];

    function dataCapacityCodewords(version) {
        var t = EC_TABLE_M[version];
        return t[1] * t[2] + t[3] * t[4];
    }

    function charCountBits(version) {
        // 바이트 모드: 버전 1~9는 8비트, 10 이상은 16비트
        return version <= 9 ? 8 : 16;
    }

    function utf8Bytes(text) {
        if (typeof TextEncoder !== 'undefined') {
            return Array.prototype.slice.call(new TextEncoder().encode(text));
        }
        var encoded = unescape(encodeURIComponent(text));
        var bytes = [];
        for (var i = 0; i < encoded.length; i++) bytes.push(encoded.charCodeAt(i) & 0xFF);
        return bytes;
    }

    // ---- GF(256) 연산 (원시 다항식 x^8+x^4+x^3+x^2+1, 생성원 2) ----
    var GF_EXP = new Array(512);
    var GF_LOG = new Array(256);
    (function initGf() {
        var x = 1;
        for (var i = 0; i < 255; i++) {
            GF_EXP[i] = x;
            GF_LOG[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11D;
        }
        for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
    })();

    function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    // Reed-Solomon 생성 다항식: prod_{i=0}^{degree-1} (x - alpha^i)
    function rsGeneratorPoly(degree) {
        var poly = [1];
        for (var i = 0; i < degree; i++) {
            var next = new Array(poly.length + 1).fill(0);
            for (var j = 0; j < poly.length; j++) {
                next[j] ^= gfMul(poly[j], GF_EXP[i]); // 상수항 쪽
                next[j + 1] ^= poly[j];               // x 쪽
            }
            poly = next;
        }
        return poly; // 낮은 차수부터 (poly[degree] = 1)
    }

    function rsComputeEcc(data, ecLength) {
        var gen = rsGeneratorPoly(ecLength);
        var rem = new Array(ecLength).fill(0);
        for (var i = 0; i < data.length; i++) {
            var factor = data[i] ^ rem[ecLength - 1];
            // 나머지를 한 자리 밀고 생성 다항식을 빼기(XOR)
            for (var j = ecLength - 1; j > 0; j--) rem[j] = rem[j - 1];
            rem[0] = 0;
            if (factor !== 0) {
                for (var k = 0; k < ecLength; k++) {
                    rem[k] ^= gfMul(gen[k], factor);
                }
            }
        }
        // 높은 차수부터 반환
        return rem.reverse();
    }

    // ---- 데이터 비트열 구성 ----
    function buildDataCodewords(bytes, version) {
        var capacityBits = dataCapacityCodewords(version) * 8;
        var bits = [];
        function push(value, length) {
            for (var i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
        }
        push(0x4, 4); // 바이트 모드 0100
        push(bytes.length, charCountBits(version));
        bytes.forEach(function (b) { push(b, 8); });
        // 종단자 + 바이트 정렬
        var terminator = Math.min(4, capacityBits - bits.length);
        for (var i = 0; i < terminator; i++) bits.push(0);
        while (bits.length % 8 !== 0) bits.push(0);
        // 패드 바이트 0xEC, 0x11 교대
        var padBytes = [0xEC, 0x11];
        var padIndex = 0;
        while (bits.length < capacityBits) {
            push(padBytes[padIndex % 2], 8);
            padIndex++;
        }
        var codewords = [];
        for (var k = 0; k < bits.length; k += 8) {
            var byte = 0;
            for (var m = 0; m < 8; m++) byte = (byte << 1) | bits[k + m];
            codewords.push(byte);
        }
        return codewords;
    }

    function chooseVersion(byteLength) {
        for (var v = 1; v <= MAX_VERSION; v++) {
            var neededBits = 4 + charCountBits(v) + byteLength * 8;
            if (neededBits <= dataCapacityCodewords(v) * 8) return v;
        }
        return 0;
    }

    // 블록 분할 + EC 계산 + 인터리빙한 최종 비트열
    function buildFinalBits(dataCodewords, version) {
        var t = EC_TABLE_M[version];
        var ecPerBlock = t[0];
        var blocks = [];
        var offset = 0;
        var groups = [[t[1], t[2]], [t[3], t[4]]];
        groups.forEach(function (group) {
            for (var i = 0; i < group[0]; i++) {
                var data = dataCodewords.slice(offset, offset + group[1]);
                offset += group[1];
                blocks.push({ data: data, ecc: rsComputeEcc(data, ecPerBlock) });
            }
        });
        var result = [];
        var maxDataLen = Math.max.apply(null, blocks.map(function (b) { return b.data.length; }));
        var i, j;
        for (i = 0; i < maxDataLen; i++) {
            for (j = 0; j < blocks.length; j++) {
                if (i < blocks[j].data.length) result.push(blocks[j].data[i]);
            }
        }
        for (i = 0; i < ecPerBlock; i++) {
            for (j = 0; j < blocks.length; j++) result.push(blocks[j].ecc[i]);
        }
        var bits = [];
        result.forEach(function (byte) {
            for (var k = 7; k >= 0; k--) bits.push((byte >>> k) & 1);
        });
        for (var r = 0; r < REMAINDER_BITS[version]; r++) bits.push(0);
        return bits;
    }

    // ---- 포맷 / 버전 정보 (BCH) ----
    function formatBits(mask) {
        // EC 레벨 M 지시자 = 00, 데이터 5비트 = (00 << 3) | mask
        var data = mask;
        var rem = data;
        for (var i = 0; i < 10; i++) {
            rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
        }
        return ((data << 10) | (rem & 0x3FF)) ^ 0x5412;
    }

    function versionBits(version) {
        var rem = version;
        for (var i = 0; i < 12; i++) {
            rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1F25);
        }
        return (version << 12) | (rem & 0xFFF);
    }

    function getBit(value, index) {
        return ((value >>> index) & 1) !== 0;
    }

    // ---- 마스크 ----
    function maskCondition(mask, row, col) {
        switch (mask) {
            case 0: return (row + col) % 2 === 0;
            case 1: return row % 2 === 0;
            case 2: return col % 3 === 0;
            case 3: return (row + col) % 3 === 0;
            case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
            case 5: return (row * col) % 2 + (row * col) % 3 === 0;
            case 6: return ((row * col) % 2 + (row * col) % 3) % 2 === 0;
            case 7: return ((row + col) % 2 + (row * col) % 3) % 2 === 0;
            default: throw new Error('invalid mask ' + mask);
        }
    }

    // ---- 매트릭스 구성 ----
    function buildMatrix(version, dataBits, mask) {
        var size = version * 4 + 17;
        var modules = [];
        var isFunction = [];
        var r, c;
        for (r = 0; r < size; r++) {
            modules.push(new Array(size).fill(false));
            isFunction.push(new Array(size).fill(false));
        }
        function setFunction(x, y, dark) {
            if (x >= 0 && x < size && y >= 0 && y < size) {
                modules[y][x] = !!dark;
                isFunction[y][x] = true;
            }
        }

        // 타이밍 패턴
        for (var i = 0; i < size; i++) {
            setFunction(6, i, i % 2 === 0);
            setFunction(i, 6, i % 2 === 0);
        }

        // 파인더 패턴 (분리자 포함)
        function drawFinder(cx, cy) {
            for (var dy = -4; dy <= 4; dy++) {
                for (var dx = -4; dx <= 4; dx++) {
                    var dist = Math.max(Math.abs(dx), Math.abs(dy));
                    setFunction(cx + dx, cy + dy, dist !== 2 && dist !== 4);
                }
            }
        }
        drawFinder(3, 3);
        drawFinder(size - 4, 3);
        drawFinder(3, size - 4);

        // 정렬 패턴 (파인더와 겹치는 세 모서리 제외)
        var centers = ALIGNMENT_CENTERS[version];
        centers.forEach(function (cy) {
            centers.forEach(function (cx) {
                var overlapsFinder =
                    (cx === centers[0] && cy === centers[0]) ||
                    (cx === centers[0] && cy === centers[centers.length - 1]) ||
                    (cx === centers[centers.length - 1] && cy === centers[0]);
                if (overlapsFinder) return;
                for (var dy = -2; dy <= 2; dy++) {
                    for (var dx = -2; dx <= 2; dx++) {
                        var dist = Math.max(Math.abs(dx), Math.abs(dy));
                        setFunction(cx + dx, cy + dy, dist !== 1);
                    }
                }
            });
        });

        // 포맷 정보 자리 예약 (실제 값은 마스크 확정 후 drawFormatBits)
        drawFormatBits(0);
        // 버전 정보 (버전 7 이상)
        if (version >= 7) {
            var vBits = versionBits(version);
            for (var vi = 0; vi < 18; vi++) {
                var bit = getBit(vBits, vi);
                setFunction(size - 11 + (vi % 3), Math.floor(vi / 3), bit);
                setFunction(Math.floor(vi / 3), size - 11 + (vi % 3), bit);
            }
        }

        function drawFormatBits(maskValue) {
            var bits = formatBits(maskValue);
            var i;
            for (i = 0; i <= 5; i++) setFunction(8, i, getBit(bits, i));
            setFunction(8, 7, getBit(bits, 6));
            setFunction(8, 8, getBit(bits, 7));
            setFunction(7, 8, getBit(bits, 8));
            for (i = 9; i < 15; i++) setFunction(14 - i, 8, getBit(bits, i));
            for (i = 0; i < 8; i++) setFunction(size - 1 - i, 8, getBit(bits, i));
            for (i = 8; i < 15; i++) setFunction(8, size - 15 + i, getBit(bits, i));
            setFunction(8, size - 8, true); // 다크 모듈
        }

        // 데이터 비트 배치 (오른쪽 아래부터 지그재그, 세로 타이밍 열 건너뜀)
        var bitIndex = 0;
        for (var right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (var vert = 0; vert < size; vert++) {
                for (var j = 0; j < 2; j++) {
                    var x = right - j;
                    var upward = ((right + 1) & 2) === 0;
                    var y = upward ? size - 1 - vert : vert;
                    if (!isFunction[y][x]) {
                        var dark = bitIndex < dataBits.length && dataBits[bitIndex] === 1;
                        if (maskCondition(mask, y, x)) dark = !dark;
                        modules[y][x] = dark;
                        bitIndex++;
                    }
                }
            }
        }
        if (bitIndex !== dataBits.length) {
            throw new Error('QR data bits mismatch: placed ' + bitIndex +
                ' of ' + dataBits.length + ' (version ' + version + ')');
        }

        drawFormatBits(mask);
        return modules;
    }

    // ---- 마스크 페널티 평가 (명세 4개 규칙) ----
    function penaltyScore(modules) {
        var size = modules.length;
        var score = 0;
        var r, c;

        function runPenalty(line) {
            var s = 0;
            var runColor = line[0];
            var runLength = 1;
            for (var i = 1; i < line.length; i++) {
                if (line[i] === runColor) {
                    runLength++;
                } else {
                    if (runLength >= 5) s += 3 + (runLength - 5);
                    runColor = line[i];
                    runLength = 1;
                }
            }
            if (runLength >= 5) s += 3 + (runLength - 5);
            return s;
        }

        function patternPenalty(line) {
            // 1:1:3:1:1 패턴 앞뒤로 4모듈 여백이 있는 경우
            var s = 0;
            var str = line.map(function (v) { return v ? '1' : '0'; }).join('');
            var patterns = ['10111010000', '00001011101'];
            patterns.forEach(function (p) {
                var idx = str.indexOf(p);
                while (idx !== -1) {
                    s += 40;
                    idx = str.indexOf(p, idx + 1);
                }
            });
            return s;
        }

        var darkCount = 0;
        for (r = 0; r < size; r++) {
            score += runPenalty(modules[r]);
            score += patternPenalty(modules[r]);
            var column = [];
            for (c = 0; c < size; c++) {
                column.push(modules[c][r]);
                if (modules[r][c]) darkCount++;
            }
            score += runPenalty(column);
            score += patternPenalty(column);
        }
        // 2x2 동색 블록
        for (r = 0; r < size - 1; r++) {
            for (c = 0; c < size - 1; c++) {
                var v = modules[r][c];
                if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
                    score += 3;
                }
            }
        }
        // 어두운 모듈 비율이 50%에서 벗어난 정도 (5% 단위마다 10점)
        var total = size * size;
        var k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
        if (k > 0) score += k * 10;
        return score;
    }

    // 텍스트를 QR 모듈 매트릭스로 인코딩한다.
    // 반환: { version, size, mask, modules } (modules[row][col] = true면 검정)
    function encodeQrMatrix(text) {
        var bytes = utf8Bytes(String(text));
        var version = chooseVersion(bytes.length);
        if (version === 0) {
            throw new Error('QR로 만들기에 너무 긴 내용입니다 (' + bytes.length + '바이트)');
        }
        var dataCodewords = buildDataCodewords(bytes, version);
        var finalBits = buildFinalBits(dataCodewords, version);
        var best = null;
        for (var mask = 0; mask < 8; mask++) {
            var modules = buildMatrix(version, finalBits, mask);
            var score = penaltyScore(modules);
            if (best === null || score < best.score) {
                best = { version: version, size: modules.length, mask: mask, modules: modules, score: score };
            }
        }
        return best;
    }

    // ---- 캔버스 렌더링 ----
    function drawToCanvas(canvas, text, sizePx) {
        var qr = encodeQrMatrix(text);
        var quiet = 4; // 명세상 여백(콰이어트 존) 4모듈
        var totalModules = qr.size + quiet * 2;
        var display = sizePx || 180;
        // 모듈 경계가 흐려지지 않도록 정수 배율의 백킹 스토어를 쓴다.
        var scale = Math.max(1, Math.ceil(display / totalModules));
        canvas.width = totalModules * scale;
        canvas.height = totalModules * scale;
        canvas.style.width = display + 'px';
        canvas.style.height = display + 'px';
        canvas.style.imageRendering = 'pixelated';
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#000000';
        for (var r = 0; r < qr.size; r++) {
            for (var c = 0; c < qr.size; c++) {
                if (qr.modules[r][c]) {
                    ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
                }
            }
        }
        return canvas;
    }

    // elementOrCanvas: <canvas>면 그 위에 그리고, <img>면 같은 id/클래스/스타일의
    // <canvas>로 교체하며, 그 외 요소면 안에 캔버스를 넣어 그린다.
    function renderLocalQr(elementOrCanvas, text, sizePx) {
        if (!elementOrCanvas) throw new Error('QR을 그릴 요소가 없습니다');
        var tag = (elementOrCanvas.tagName || '').toUpperCase();
        if (tag === 'CANVAS') {
            return drawToCanvas(elementOrCanvas, text, sizePx);
        }
        var canvas = document.createElement('canvas');
        if (tag === 'IMG') {
            if (elementOrCanvas.id) canvas.id = elementOrCanvas.id;
            if (elementOrCanvas.className) canvas.className = elementOrCanvas.className;
            if (elementOrCanvas.getAttribute('style')) {
                canvas.setAttribute('style', elementOrCanvas.getAttribute('style'));
            }
            var alt = elementOrCanvas.getAttribute('alt');
            if (alt) {
                canvas.setAttribute('role', 'img');
                canvas.setAttribute('aria-label', alt);
            }
            drawToCanvas(canvas, text, sizePx);
            if (elementOrCanvas.parentNode) {
                elementOrCanvas.parentNode.replaceChild(canvas, elementOrCanvas);
            }
            return canvas;
        }
        elementOrCanvas.innerHTML = '';
        elementOrCanvas.appendChild(canvas);
        return drawToCanvas(canvas, text, sizePx);
    }

    var api = {
        encodeQrMatrix: encodeQrMatrix,
        renderLocalQr: renderLocalQr,
        _internals: {
            formatBits: formatBits,
            versionBits: versionBits,
            ecTableM: EC_TABLE_M,
            remainderBits: REMAINDER_BITS,
            alignmentCenters: ALIGNMENT_CENTERS,
            maskCondition: maskCondition
        }
    };

    global.renderLocalQr = renderLocalQr;
    global.QrLocal = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
