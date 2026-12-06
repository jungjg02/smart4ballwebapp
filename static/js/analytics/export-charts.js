// static/js/analytics/export-charts.js
// [분할] 원본: static/js/analytics.js (L1224–L1565) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: image export + SVG chart generators

// 3. 리포트 이미지 저장 (html2canvas 활용)
// =========================================================================

function downloadH2HImage() {
    const reportArea = document.getElementById('h2hReportArea') || document.getElementById('h2hModalContent');
    if (!reportArea) {
        alert('저장할 분석 내용이 없습니다.');
        return;
    }

    const btn = document.getElementById('btnDownloadH2H');
    const originalText = btn ? btn.innerText : '💾 맞대결 리포트 이미지 저장';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 이미지 생성 중...';
    }

    const executeCapture = () => {
        html2canvas(reportArea, {
            backgroundColor: '#181c20',
            scale: 2,
            useCORS: true,
            logging: false
        }).then(canvas => {
            const now = new Date();
            const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
            const link = document.createElement('a');
            link.download = `상대전적_${currentH2HP1}_vs_${currentH2HP2}_${dateStr}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();

            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        }).catch(err => {
            console.error('이미지 생성 실패:', err);
            alert('이미지 생성 중 오류가 발생했습니다: ' + err.message);
            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        });
    };

    if (window.html2canvas) {
        executeCapture();
    } else {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
        script.onload = executeCapture;
        document.head.appendChild(script);
    }
}

function downloadAnalyticsImage() {
    const reportArea = document.getElementById('analyticsReportArea') || document.getElementById('anModalContent');
    if (!reportArea) {
        alert('저장할 분석 내용이 없습니다.');
        return;
    }

    const btn = document.getElementById('btnDownloadAnalytics');
    const originalText = btn ? btn.innerText : '💾 분석표 이미지 다운로드';
    if (btn) {
        btn.disabled = true;
        btn.innerText = '⏳ 이미지 생성 중...';
    }

    const executeCapture = () => {
        html2canvas(reportArea, {
            backgroundColor: '#181c20',
            scale: 2,
            useCORS: true,
            logging: false
        }).then(canvas => {
            const now = new Date();
            const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
            const timeStr = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
            const playerName = currentAnalyticsPlayer || '선수';
            const clubName = currentAnalyticsClub || '전체 대회';

            const link = document.createElement('a');
            link.download = `${clubName}_전적분석_${playerName}_${dateStr}_${timeStr}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();

            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        }).catch(err => {
            console.error('이미지 생성 실패:', err);
            alert('분석표 이미지 생성 중 오류가 발생했습니다: ' + err.message);
            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        });
    };

    if (window.html2canvas) {
        executeCapture();
    } else {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
        script.onload = executeCapture;
        script.onerror = () => {
            alert('html2canvas 라이브러리를 동적으로 불러오지 못했습니다. 인터넷 연결을 확인해주세요.');
            if (btn) {
                btn.disabled = false;
                btn.innerText = originalText;
            }
        };
        document.head.appendChild(script);
    }
}

// =========================================================================
// 4. SVG 기반 반응형 데이터 시각화 차트 생성기 (5G 이동평균선 + 통산평균 기준선)
// =========================================================================

function generateTrendSvg(trendData, overallAvg = 0) {
    if (!trendData || trendData.length === 0) {
        return '<p style="color:#888; text-align:center; font-size:0.85em; padding:20px;">추이 데이터 없음</p>';
    }

    const width = 720, height = 168;
    const padL = 42, padR = 32, padT = 22, padB = 26;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const avgs = trendData.map(d => Number(d.average) || 0.0);
    const ma5s = trendData.map(d => Number(d.ma5_average ?? d.average) || 0.0);
    const baseOverall = Number(overallAvg) || 0.0;
    const maxVal = Math.max(Math.max(...avgs, ...ma5s, baseOverall, 0.5), 1.0) * 1.24;
    const minVal = 0.0;

    const n = trendData.length;
    const step = n > 1 ? chartW / (n - 1) : chartW;

    const points = trendData.map((d, i) => {
        const avgNum = Number(d.average) || 0.0;
        const ma5Num = Number(d.ma5_average ?? avgNum) || 0.0;
        const x = padL + (n > 1 ? i * step : chartW / 2);
        const y = height - padB - ((avgNum - minVal) / (maxVal - minVal)) * chartH;
        const yMa5 = height - padB - ((ma5Num - minVal) / (maxVal - minVal)) * chartH;
        return {
            idx: i,
            x,
            y,
            yMa5,
            avg: avgNum,
            ma5: ma5Num,
            opp: d.opponent,
            date: d.date || '',
            durSec: Number(d.duration_seconds) || 0,
            is_win: Boolean(d.is_win)
        };
    });

    const polylinePts = points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const ma5PolylinePts = points.map(p => `${p.x.toFixed(1)},${p.yMa5.toFixed(1)}`).join(' ');
    const areaPts = n > 1
        ? `${points[0].x.toFixed(1)},${(height - padB).toFixed(1)} ${polylinePts} ${points[n - 1].x.toFixed(1)},${(height - padB).toFixed(1)}`
        : '';

    const gridLines = [0.33, 0.66, 1.0].map(ratio => {
        const val = minVal + (maxVal - minVal) * ratio;
        const yPos = height - padB - ratio * chartH;
        return `
            <line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${width - padR}" y2="${yPos.toFixed(1)}" stroke="#333" stroke-dasharray="3,3" />
            <text x="${padL - 6}" y="${(yPos + 4).toFixed(1)}" fill="#777" font-size="9" text-anchor="end">${val.toFixed(2)}</text>
        `;
    }).join('');

    let overallRefLine = '';
    if (baseOverall > 0) {
        const yOverall = height - padB - ((baseOverall - minVal) / (maxVal - minVal)) * chartH;
        overallRefLine = `
            <line x1="${padL}" y1="${yOverall.toFixed(1)}" x2="${width - padR}" y2="${yOverall.toFixed(1)}" stroke="#00e676" stroke-width="1.2" stroke-dasharray="5,4" opacity="0.7" />
            <text x="${width - padR + 4}" y="${(yOverall + 3).toFixed(1)}" fill="#00e676" font-size="8.5" font-weight="bold" text-anchor="start">통산 ${baseOverall.toFixed(2)}</text>
        `;
    }

    const maxPointAvg = Math.max(...avgs);
    const minPointAvg = Math.min(...avgs);
    const labelStride = n <= 18 ? 1 : (n <= 35 ? 2 : Math.ceil(n / 15));

    const markers = points.map((p, idx) => {
        const color = p.is_win ? '#00e676' : '#ff5252';
        const showLabel = (
            labelStride === 1 ||
            idx === 0 ||
            idx === n - 1 ||
            idx % labelStride === 0 ||
            p.avg === maxPointAvg ||
            p.avg === minPointAvg
        );
        const durTip = p.durSec > 0 ? ` · ${formatAnalyticsDuration(p.durSec)}` : '';
        const labelSvg = showLabel
            ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 7).toFixed(1)}" fill="#eee" font-size="9" font-weight="bold" text-anchor="middle">${p.avg.toFixed(2)}</text>`
            : '';

        return `
            <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${n > 40 ? 3.2 : 4.2}" fill="${color}" stroke="#181c20" stroke-width="1.8">
                <title>${p.date ? `[${p.date}] ` : ''}${p.opp}전: Avg ${p.avg.toFixed(3)} (MA5 ${p.ma5.toFixed(3)})${durTip}</title>
            </circle>
            ${labelSvg}
        `;
    }).join('');

    const ma5LineSvg = n >= 2
        ? `<polyline fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.92" points="${ma5PolylinePts}" />`
        : '';

    const areaSvg = areaPts
        ? `<polygon points="${areaPts}" fill="rgba(56, 189, 248, 0.08)" />`
        : '';

    const xAxisLabels = n >= 2
        ? `
            <text x="${points[0].x.toFixed(1)}" y="${(height - 6).toFixed(1)}" fill="#777" font-size="8.5" text-anchor="start">${points[0].date || '1G'}</text>
            <text x="${points[n - 1].x.toFixed(1)}" y="${(height - 6).toFixed(1)}" fill="#777" font-size="8.5" text-anchor="end">${points[n - 1].date || `${n}G`}</text>
        `
        : '';

    return `
        <svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto; overflow:visible;">
            <line x1="${padL}" y1="${(height - padB).toFixed(1)}" x2="${width - padR}" y2="${(height - padB).toFixed(1)}" stroke="#444" stroke-width="1" />
            ${gridLines}
            ${overallRefLine}
            ${areaSvg}
            <polyline fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${polylinePts}" />
            ${ma5LineSvg}
            ${markers}
            ${xAxisLabels}
        </svg>
    `;
}

function generateInningPatternSvg(pattern) {
    const width = 340, height = 140;
    const padL = 35, padR = 15, padT = 20, padB = 25;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const items = [
        { label: '초반(1~5)', avg: (pattern.early && pattern.early.avg) || 0.0, color: '#00e676' },
        { label: '중반(6~10)', avg: (pattern.mid && pattern.mid.avg) || 0.0, color: '#2196F3' },
        { label: '후반(11~)', avg: (pattern.late && pattern.late.avg) || 0.0, color: '#ff9800' }
    ];

    const maxVal = Math.max(...items.map(i => i.avg), 0.5) * 1.25;
    const barW = 55;
    const spacing = (chartW - (barW * items.length)) / (items.length + 1);
    const yBase = height - padB;

    let elems = [];
    elems.push(`<line x1="${padL}" y1="${yBase}" x2="${width - padR}" y2="${yBase}" stroke="#444" stroke-width="1" />`);

    items.forEach((item, idx) => {
        const x = padL + spacing + idx * (barW + spacing);
        const bH = (item.avg / maxVal) * chartH;
        const y = yBase - bH;
        elems.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bH.toFixed(1)}" rx="4" fill="${item.color}" />`);
        elems.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" fill="#fff" font-size="10" font-weight="bold" text-anchor="middle">${item.avg.toFixed(2)}</text>`);
        elems.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${(yBase + 16).toFixed(1)}" fill="#aaa" font-size="9" text-anchor="middle">${item.label}</text>`);
    });

    return `<svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto;">${elems.join('')}</svg>`;
}

function generatePointDistSvg(dist) {
    const total = dist.total || 0;
    if (total === 0) {
        return '<p style="color:#888; text-align:center; font-size:0.85em; padding:20px;">타점 데이터 없음</p>';
    }

    const slices = [
        { label: '공타 (0점)', val: dist.blank || 0, color: '#555555' },
        { label: '단타 (1점)', val: dist.single || 0, color: '#38bdf8' },
        { label: '중타 (2~3점)', val: dist.medium || 0, color: '#00e676' },
        { label: '장타 (4점+)', val: dist.high || 0, color: '#ff9800' }
    ];

    const cx = 70, cy = 70, r = 52;
    let startAngle = 0;
    let paths = [];

    slices.forEach(s => {
        if (s.val <= 0) return;
        const pct = s.val / total;
        const angle = pct * 2 * Math.PI;
        const endAngle = startAngle + angle;

        const x1 = cx + r * Math.cos(startAngle);
        const y1 = cy + r * Math.sin(startAngle);
        const x2 = cx + r * Math.cos(endAngle);
        const y2 = cy + r * Math.sin(endAngle);

        const largeArc = angle > Math.PI ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
        paths.push(`<path d="${d}" fill="${s.color}"><title>${s.label}: ${s.val}회 (${(pct * 100).toFixed(1)}%)</title></path>`);
        startAngle = endAngle;
    });

    const legend = slices.map(s => {
        const pct = total > 0 ? ((s.val / total) * 100).toFixed(1) : 0;
        return `
            <div style="display:flex; align-items:center; gap:5px; font-size:0.8em; margin-bottom:3px;">
                <span style="display:inline-block; width:10px; height:10px; background:${s.color}; border-radius:2px;"></span>
                <span style="color:#ccc;">${s.label}: <strong>${s.val}회 (${pct}%)</strong></span>
            </div>
        `;
    }).join('');

    return `
        <div style="display:flex; align-items:center; justify-content:space-around; gap:10px;">
            <svg width="140" height="140" viewBox="0 0 140 140">
                ${paths}
                <circle cx="${cx}" cy="${cy}" r="26" fill="#202428" />
            </svg>
            <div>${legend}</div>
        </div>
    `;
}

// 전역 바인딩 (원본 파일 말미에서 이동 — 순서·이름 변경 없음)
window.downloadAnalyticsImage = downloadAnalyticsImage;
window.downloadH2HImage = downloadH2HImage;
