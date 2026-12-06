// static/js/analytics/render-player.js
// [분할] 원본: static/js/analytics.js (L324–L914) — 로직 변경 없음, 함수 단위 이동만 수행.
// 그룹: renderAnalyticsModalContent (single fn)

function renderAnalyticsModalContent(data, clubName, candidates) {
    const container = document.getElementById('anModalContent');
    const resolvedClub = (data.club && data.club !== 'undefined') ? data.club : ((clubName && clubName !== 'undefined') ? clubName : (currentAnalyticsClub || ''));
    const safeClubJs = escapeAnalyticsJs(resolvedClub);
    const canPromote = _canPromoteInClub(resolvedClub);
    const pidVal = (data && data.player_id !== undefined && data.player_id !== null) ? data.player_id : null;
    const pidArg = pidVal !== null ? pidVal : 'null';

    const formerNames = Array.isArray(data?.former_names) ? data.former_names.filter(Boolean) : [];
    const formerTagHtml = formerNames.length > 0
        ? ` <span style="color:#a5b4fc; font-size:0.9em;">(구: ${formerNames.map(escapeHtml).join(', ')})</span>`
        : '';

    const nameHistoryHtml = (Array.isArray(data?.name_history) && data.name_history.length > 0) ? `
        <div style="background:#1c212c; border:1px solid #3b4b68; border-radius:8px; padding:11px 13px; margin-bottom:15px;">
            <strong style="color:#93c5fd; font-size:0.9em; display:block; margin-bottom:6px;">🏷️ 이름 변경 이력 (고유번호 #${pidVal ?? '-'} · 개명 전/후 기록 통합 집계)</strong>
            <div style="max-height:110px; overflow-y:auto; font-size:0.83em;">
                ${data.name_history.map(nh => `
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:4px 6px; border-bottom:1px solid #283244;">
                        <span style="color:#94a3b8;">${nh.changed_at ? String(nh.changed_at).slice(0, 16) : ''}</span>
                        <span style="font-weight:bold; color:#e2e8f0;"><span style="color:#fca5a5;">${escapeHtml(nh.old_name)}</span> ➔ <span style="color:#00e676;">${escapeHtml(nh.new_name)}</span></span>
                        <span style="color:#888;">${escapeHtml(nh.reason || '이름 변경')}</span>
                    </div>
                `).join('')}
            </div>
        </div>
    ` : '';

    if (!data || data.total_matches === 0) {
        container.innerHTML = `
            ${nameHistoryHtml}
            <div style="text-align:center; padding: 35px 15px;">
                <p style="font-size:1.1em; color:#ddd; margin-bottom:8px;">기록된 상세 경기 데이터가 없습니다.</p>
                <span style="font-size:0.85em; color:#888;">점수판에서 경기를 완료하면 매 이닝별 타점과 에버리지 추이가 자동으로 누적 집계됩니다.</span>
            </div>
        `;
        return;
    }

    const up = data.upgrade_evaluation || {};
    const sf = data.scoring_factors || {};
    const ps = data.play_style_summary || {};
    const pattern = data.inning_pattern || {};
    const dist = data.point_distribution || {};
    const mp = data.multi_player_stats || {};
    const mc = data.mode_comparison || {};
    const ds = data.duration_stats || {};
    const ts = data.trend_summary || {};
    const limitLabel = data.limit_label || (currentAnalyticsLimit > 0 ? `최근 ${currentAnalyticsLimit}G` : '전체');

    const nextHc = data.next_standard_handicap || (data.current_handicap + 50);
    const ptsToNext = data.points_to_next || (nextHc - data.current_handicap);
    const recStepText = data.recommended_step_text || '+30~50점';
    const safeDomId = String(data.player_name || '').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

    let switchTabsHtml = '';
    if (Array.isArray(candidates) && candidates.length >= 2) {
        const peerCandidate = candidates.find(c => c !== data.player_name && !formerNames.includes(c)) || candidates[1];
        const h2hBtnLabel = candidates.length >= 3 ? '⚔️ 1:1 맞대결 비교' : '⚔️ 맞대결 전적 비교';
        switchTabsHtml = `
            <div style="display:flex; gap:8px; margin-bottom:12px; background:#222; padding:6px 10px; border-radius:6px; justify-content:center; align-items:center; flex-wrap:wrap;">
                <span style="font-size:0.85em; color:#aaa;">${candidates.length >= 3 ? `참가자 전환 (${candidates.length}인전):` : '선수 전환:'}</span>
                ${candidates.map((name, idx) => {
                    const isActive = (name === data.player_name || formerNames.includes(name));
                    return `
                        <button onclick="openPlayerAnalytics('${escapeAnalyticsJs(name)}', '${safeClubJs}', currentAnalyticsCandidates, ${currentAnalyticsLimit}, null)" 
                                style="padding:4px 10px; font-size:0.85em; font-weight:bold; border-radius:4px; border:none; cursor:pointer; ${isActive ? 'background:var(--accent); color:#000;' : 'background:#333; color:#fff;'}">
                            ${candidates.length >= 3 ? `${idx + 1}위 ` : ''}${name}
                        </button>
                    `;
                }).join('')}
                <button onclick="openHeadToHeadModal('${escapeAnalyticsJs(data.player_name)}', '${escapeAnalyticsJs(peerCandidate)}', '${safeClubJs}', ${pidArg}, null)" 
                        style="background:#f59e0b; color:#000; font-weight:bold; border:none; padding:4px 10px; font-size:0.85em; border-radius:4px; cursor:pointer; margin-left:6px;">
                    ${h2hBtnLabel}
                </button>
            </div>
        `;
    }

    // 경기 시간 및 이닝당 템포 통계 대시보드 카드
    const recordedDurationCnt = Number(ds.recorded_matches) || 0;
    const durationStatsCardHtml = recordedDurationCnt > 0 ? `
        <div style="background:#111720; border:1.5px solid #0284c7; border-radius:9px; padding:11px 14px; margin-bottom:15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:9px; border-bottom:1px solid #243040; padding-bottom:6px;">
                <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <strong style="color:#38bdf8; font-size:0.93em;">⏱️ 경기 시간 및 이닝당 템포 통계</strong>
                    <span style="background:rgba(56,189,248,0.16); color:#7dd3fc; border:1px solid #38bdf8; font-size:0.75em; font-weight:bold; padding:1px 7px; border-radius:10px;">
                        ${ds.tempo_label || '⚖️ 표준 템포'}
                    </span>
                </div>
                <span style="font-size:0.78em; color:#94a3b8;">
                    실측 ${recordedDurationCnt}경기 기준 · 누적 플레이 <strong style="color:#e2e8f0;">${formatAnalyticsDuration(ds.total_seconds)}</strong>
                </span>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap:8px; text-align:center;">
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">평균 경기 시간</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#38bdf8; margin-top:2px;">${formatAnalyticsDuration(ds.avg_match_seconds)}</div>
                </div>
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">이닝당 평균 템포</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#00e676; margin-top:2px;">${formatAnalyticsDuration(ds.avg_inning_seconds)} / 이닝</div>
                </div>
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">최단 승리 시간</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#ffeb3b; margin-top:2px;">${formatAnalyticsDuration(ds.fastest_win_seconds)}</div>
                </div>
                <div style="background:#18202b; border:1px solid #2c3847; border-radius:6px; padding:7px 6px;">
                    <div style="font-size:0.74em; color:#94a3b8;">최장 경기 시간</div>
                    <div style="font-size:1.12em; font-weight:bold; color:#fda4af; margin-top:2px;">${formatAnalyticsDuration(ds.longest_match_seconds)}</div>
                </div>
            </div>
        </div>
    ` : `
        <div style="background:#141920; border:1px dashed #334155; border-radius:8px; padding:8px 12px; margin-bottom:15px; font-size:0.8em; color:#94a3b8; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
            <span>⏱️ <strong style="color:#7dd3fc;">경기 시간·이닝 템포 통계</strong>: 새로 완료되는 경기부터 소요 시간과 이닝당 템포가 자동으로 누적 표시됩니다.</span>
            <span>실측 0경기</span>
        </div>
    `;

    // 에버리지 추이 대시보드 요약 스트립 (MA5 · 통산대비 증감 · 최고/최저 · 기복 · 연승)
    const avgDeltaVal = Number(ts.avg_delta_vs_overall) || 0;
    const avgDeltaColor = avgDeltaVal > 0 ? '#00e676' : (avgDeltaVal < 0 ? '#ff8a80' : '#94a3b8');
    const avgDeltaSign = avgDeltaVal > 0 ? '+' : '';
    const ma5LatestStr = Number(ts.ma5_latest ?? data.recent_avg ?? 0).toFixed(3);
    const bestAvgStr = Number(ts.best_match_avg ?? 0).toFixed(3);
    const worstAvgStr = Number(ts.worst_match_avg ?? 0).toFixed(3);
    const stdDevStr = Number(ts.avg_std_dev ?? 0).toFixed(3);
    const streakColor = (Number(ts.current_streak) || 0) > 0 ? '#00e676' : ((Number(ts.current_streak) || 0) < 0 ? '#ff8a80' : '#cbd5e1');

    const trendSummaryStripHtml = `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px; text-align:center;">
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">5G 이동평균 (MA5)</div>
                <div style="font-size:1.05em; font-weight:bold; color:#f59e0b; margin-top:2px;">${ma5LatestStr}</div>
                <div style="font-size:0.72em; color:${avgDeltaColor};">통산대비 ${avgDeltaSign}${avgDeltaVal.toFixed(3)}</div>
            </div>
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">구간 최고 / 최저 AVG</div>
                <div style="font-size:1.02em; font-weight:bold; color:#fff; margin-top:2px;">
                    <span style="color:#00e676;">${bestAvgStr}</span> / <span style="color:#fca5a5;">${worstAvgStr}</span>
                </div>
                <div style="font-size:0.72em; color:#888;">${limitLabel} 단경기 범위</div>
            </div>
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">경기력 기복 (안정성)</div>
                <div style="font-size:0.98em; font-weight:bold; color:#7dd3fc; margin-top:2px;">${ts.consistency_label || '표본 부족'}</div>
                <div style="font-size:0.72em; color:#888;">표준편차 ±${stdDevStr}</div>
            </div>
            <div style="background:#161a20; border:1px solid #2b323c; border-radius:6px; padding:6px 5px;">
                <div style="font-size:0.72em; color:#94a3b8;">현재 흐름 / 최다 연승</div>
                <div style="font-size:0.98em; font-weight:bold; color:${streakColor}; margin-top:2px;">${ts.current_streak_label || '-'}</div>
                <div style="font-size:0.72em; color:#ffeb3b;">구간 최다 ${ts.max_win_streak || 0}연승</div>
            </div>
        </div>
    `;

    let modeComparisonHtml = '';
    if (mc.official?.matches > 0 || mc.tournament?.matches > 0) {
        modeComparisonHtml = `
            <div style="background: #11151a; border: 1.5px solid #2d3748; border-radius: 9px; padding: 11px 14px; margin-bottom: 15px;">
                <div style="font-size:0.92em; font-weight:bold; color:#ffeb3b; margin-bottom:10px; border-bottom:1px solid #334155; padding-bottom:6px;">
                    📈 일반 공식전 vs 대진표 대회전 성적 비교 (전체 ${data.total_matches}전 기준)
                </div>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap:10px; text-align:center;">
                    <div style="background:#161f28; border:1px solid #38bdf8; border-radius:6px; padding:8px 6px;">
                        <div style="font-size:0.86em; color:#38bdf8; font-weight:bold; margin-bottom:6px;">🏆 일반 공식전 (${mc.official?.matches || 0}전)</div>
                        <div style="display:flex; justify-content:space-around; align-items:center;">
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">승률</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#00e676;">${mc.official?.win_rate || 0}%</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">에버리지</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#fff;">${mc.official?.avg || '0.000'}</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">최고HR</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#ff9800;">${mc.official?.max_hr || 0}</div>
                            </div>
                        </div>
                    </div>
                    <div style="background:#1e1a12; border:1px solid #f59e0b; border-radius:6px; padding:8px 6px;">
                        <div style="font-size:0.86em; color:#f59e0b; font-weight:bold; margin-bottom:6px;">🥇 대회전 (${mc.tournament?.matches || 0}전)</div>
                        <div style="display:flex; justify-content:space-around; align-items:center;">
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">대회 승률</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#00e676;">${mc.tournament?.win_rate || 0}%</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">에버리지</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#fff;">${mc.tournament?.avg || '0.000'}</div>
                            </div>
                            <div>
                                <div style="font-size:0.75em; color:#94a3b8;">우승</div>
                                <div style="font-size:1.15em; font-weight:bold; color:#ffd700;">${(mc.tournament?.championships || 0) > 0 ? `${mc.tournament.championships}회` : '-'}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    const multiCount = Number(mp.multi_matches) || 0;
    const duelCount = Number(mp.duel_matches) || 0;
    const duelSubNoteHtml = multiCount > 0
        ? `<div style="color:#7dd3fc; font-size:0.74em; margin-top:2px;">1:1전 ${mp.duel_win_rate ?? data.win_rate}% (${mp.duel_wins ?? 0}승/${duelCount}전)</div>`
        : '';

    const multiStatsCardHtml = multiCount > 0 ? `
        <div style="background: rgba(168, 85, 247, 0.12); border: 1.5px solid #a855f7; border-radius: 9px; padding: 11px 14px; margin-bottom: 15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                <strong style="color:#d8b4fe; font-size:0.93em;">🎲 3·4인 개인전 순위 분포 및 다인전 성적 (총 ${multiCount}경기)</strong>
                <span style="font-size:0.8em; color:#cbd5e1;">다인전 평균 에버: <strong style="color:#38bdf8;">${mp.multi_avg || '0.000'}</strong> · 입상(1~2위)율: <strong style="color:#00e676;">${mp.podium_rate || 0}%</strong></span>
            </div>
            <div style="display:grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap:8px; text-align:center;">
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#ffd700; font-weight:bold;">👑 1위 (우승)</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#00e676; margin-top:2px;">${mp.rank_1 || 0}회</div>
                </div>
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#38bdf8; font-weight:bold;">🥈 2위</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#fff; margin-top:2px;">${mp.rank_2 || 0}회</div>
                </div>
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#cbd5e1; font-weight:bold;">🥉 3위</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#fff; margin-top:2px;">${mp.rank_3 || 0}회</div>
                </div>
                <div style="background:#14181f; border:1px solid #2e3744; border-radius:6px; padding:6px 4px;">
                    <div style="font-size:0.76em; color:#94a3b8; font-weight:bold;">4위</div>
                    <div style="font-size:1.1em; font-weight:bold; color:#94a3b8; margin-top:2px;">${mp.rank_4 || 0}회</div>
                </div>
            </div>
        </div>
    ` : '';

    const secondaryTagsHtml = (ps.secondary_tags || []).map(tag => `
        <span style="background:rgba(56,189,248,0.14); color:#7dd3fc; border:1px solid rgba(56,189,248,0.45); font-size:0.78em; font-weight:bold; padding:3px 8px; border-radius:12px;">
            ${tag}
        </span>
    `).join('');

    const playStyleCardHtml = ps.primary_badge ? `
        <div style="background: linear-gradient(135deg, rgba(168,85,247,0.16), rgba(56,189,248,0.12)); border: 1.5px solid #a855f7; border-radius: 10px; padding: 13px 16px; margin-bottom: 15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span style="background:#a855f7; color:#fff; font-size:0.75em; font-weight:bold; padding:2px 8px; border-radius:4px;">AI 이닝 스타일 진단</span>
                    <strong style="color:#f3e8ff; font-size:1.15em;">${ps.primary_badge}</strong>
                </div>
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    ${secondaryTagsHtml}
                </div>
            </div>
            <p style="margin: 4px 0 8px 0; font-size: 0.92em; color: #f1f5f9; line-height: 1.5;">
                ${ps.one_line_summary || ''}
            </p>
            <div style="background: rgba(15, 23, 42, 0.72); border-left: 3px solid #00e676; padding: 7px 11px; border-radius: 5px; font-size: 0.85em; color: #cbd5e1; line-height: 1.45;">
                <strong style="color:#00e676;">💡 원포인트 핵심 조언:</strong> ${ps.one_point_tip || ''}
            </div>
        </div>
    ` : '';

    const promotionControlsHtml = canPromote ? `
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:8px;">
            <button onclick="requestHandicapPromotion('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', null, ${nextHc}, ${pidArg})" 
                    style="background:#00e676; color:#000; font-weight:bold; border:none; padding:6px 12px; border-radius:5px; cursor:pointer; font-size:0.85em; box-shadow:0 2px 6px rgba(0,230,118,0.3);">
                🎯 다음 표준수지 (${nextHc}점 / +${ptsToNext}점) 원클릭 승급
            </button>
            <div style="display:flex; align-items:center; gap:4px; background:#181818; padding:3px 6px; border-radius:5px; border:1px solid #444;">
                <span style="font-size:0.8em; color:#aaa;">승점단위:</span>
                <select id="anPromoStepSelect_${safeDomId}" style="background:#222; color:#fff; border:1px solid #555; font-size:0.85em; padding:3px 6px; border-radius:4px;">
                    <option value="10">+10점</option>
                    <option value="20">+20점</option>
                    <option value="30">+30점</option>
                    <option value="50" selected>+50점</option>
                    <option value="100">+100점</option>
                    <option value="200">+200점</option>
                    <option value="300">+300점</option>
                    <option value="500">+500점</option>
                </select>
                <button onclick="requestHandicapPromotion('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', parseInt(document.getElementById('anPromoStepSelect_${safeDomId}').value, 10), null, ${pidArg})" 
                        style="background:#38bdf8; color:#000; font-weight:bold; border:none; padding:4px 9px; border-radius:4px; cursor:pointer; font-size:0.82em;">
                    승급 승인
                </button>
            </div>
        </div>
    ` : '';

    const manualPromotionSectionHtml = canPromote ? `
        <div style="margin-top:6px;">
            <span style="font-size:0.8em; color:#888;">수동 승급 처리:</span>
            ${promotionControlsHtml}
        </div>
    ` : '';

    let upgradeCardHtml = up.eligible
        ? `<div style="background: rgba(0, 230, 118, 0.15); border: 1.5px solid #00e676; border-radius: 8px; padding: 12px 16px; margin-bottom: 15px;">
             <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                 <div style="display:flex; align-items:center; gap:8px;">
                   <span style="font-size:1.4em;">🎖️</span>
                   <strong style="color:#00e676; font-size:1.15em;">${up.status_label || '수지 등업 적극 추천'}</strong>
                   <span style="background:#00e676; color:#000; font-size:0.75em; font-weight:bold; padding:2px 6px; border-radius:3px;">승급 권장</span>
                 </div>
             </div>
             <ul style="margin: 8px 0 0 18px; padding:0; font-size:0.88em; color:#ddd;">
               ${(up.reasons || []).map(r => `<li>${r}</li>`).join('')}
             </ul>
             <div style="margin-top:6px; font-size:0.9em; color:#fff;">
               ➔ 현재 수지(<strong>${data.current_handicap}점</strong>) 기준 <strong>${recStepText} 등업</strong>이 적정합니다.
             </div>
             ${promotionControlsHtml}
           </div>`
        : `<div style="background: rgba(255, 255, 255, 0.05); border: 1px solid #444; border-radius: 8px; padding: 12px 16px; margin-bottom: 15px;">
             <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                 <div style="display:flex; align-items:center; gap:8px;">
                   <span style="font-size:1.3em;">🎯</span>
                   <strong style="color:#bbb; font-size:1.05em;">${up.status_label || '현 수지 유지 적정'}</strong>
                 </div>
             </div>
             <p style="margin: 4px 0 0 0; font-size:0.85em; color:#aaa;">
               ${limitLabel} 공식전 승률 ${up.recent_win_rate}% / ${limitLabel} 에버리지 ${up.recent_avg}. 현재 수지(${data.current_handicap}점)에서 안정적인 경기력을 유지하고 있습니다.
             </p>
             ${manualPromotionSectionHtml}
           </div>`;

    let handicapHistoryHtml = '';
    if (data.handicap_history && data.handicap_history.length > 0) {
        const latestEntry = data.handicap_history[0];
        const canRevert = canPromote && latestEntry && latestEntry.points_added > 0 && !latestEntry.reason.includes('취소');

        const revertBtnHtml = canRevert
            ? `<button onclick="revertHandicapPromotion('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', ${pidArg})" style="background:#ff5252; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                 ↩️ 최근 승급 취소 (원복)
               </button>`
            : '';

        const clearBtnHtml = canPromote ? `
            <button onclick="clearPlayerHandicapHistory('${escapeAnalyticsJs(data.player_name)}', '${safeClubJs}', ${pidArg})" style="background:#e11d48; color:#fff; font-weight:bold; border:none; padding:4px 10px; font-size:0.8em; border-radius:4px; cursor:pointer;">
                🚨 이력 전체 초기화
            </button>
        ` : '';

        const historyAdminActionsHtml = canPromote
            ? `<div style="display:flex; gap:6px; align-items:center;">
                   ${revertBtnHtml}
                   ${clearBtnHtml}
               </div>`
            : '';

        handicapHistoryHtml = `
            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
                    <strong style="color:var(--accent); font-size:0.92em;">📜 수지(핸디캡) 승급 및 변경 이력</strong>
                    ${historyAdminActionsHtml}
                </div>
                <div style="max-height:120px; overflow-y:auto; font-size:0.84em;">
                    ${data.handicap_history.map(h => {
                        const isReverted = h.points_added < 0 || h.reason.includes('취소');
                        const pointsColor = isReverted ? '#ff5252' : '#38bdf8';
                        const pointsText = h.points_added > 0 ? `+${h.points_added}` : `${h.points_added}`;
                        const oldNameNote = (h.player_name && h.player_name !== data.player_name)
                            ? ` <span style="color:#a5b4fc; font-size:0.82em;">[당시: ${escapeHtml(h.player_name)}]</span>`
                            : '';

                        return `
                            <div style="display:flex; justify-content:space-between; padding:4px 6px; border-bottom:1px solid #282828;">
                                <span style="color:#aaa;">${h.promoted_at ? h.promoted_at.slice(0, 16) : ''}</span>
                                <span style="font-weight:bold; color:#fff;">${h.old_handicap}점 ➔ <span style="color:${isReverted ? '#ff9800' : '#00e676'};">${h.new_handicap}점</span> (<span style="color:${pointsColor};">${pointsText}</span>)${oldNameNote}</span>
                                <span style="color:#888;">${escapeHtml(h.reason || '승급')}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    const trendlineSvg = generateTrendSvg(data.trend_data || [], data.overall_avg);
    const inningBarSvg = generateInningPatternSvg(pattern);
    const pointDonutSvg = generatePointDistSvg(dist);

    const matchRows = (data.trend_data || []).slice().reverse().map(m => {
        const isMultiRow = Boolean(
            m.is_multi ||
            (m.opponent && (m.opponent.includes('외 1명') || m.opponent.includes('외 2명') || m.opponent.includes('인 개인전')))
        );
        const resultColor = m.is_win ? '#00e676' : (isMultiRow ? '#38bdf8' : '#ff5252');
        const resultText = isMultiRow
            ? (m.is_win ? '👑 1위 (승)' : (m.rank ? `${m.rank}위` : '참여'))
            : (m.is_win ? '승리' : '패배');

        const isFriendly = m.match_type === 'friendly';
        const isTournament = m.match_type === 'tournament';
        const typeBadge = isFriendly
            ? `<span style="background:rgba(255,152,0,0.2); color:#ff9800; border:1px solid #ff9800; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">친선</span>`
            : (isTournament ? `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid #f59e0b; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">대회</span>`
                            : `<span style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid #38bdf8; font-size:0.75em; padding:1px 5px; border-radius:3px; font-weight:bold;">공식</span>`);
        const tRoundLabel = (isTournament && m.tournament_round) ? `<div style="font-size:0.72em; color:#fbbf24; margin-top:2px;">${escapeHtml(m.tournament_round)}</div>` : '';

        const multiTag = isMultiRow
            ? `<span style="background:rgba(168,85,247,0.2); color:#d8b4fe; border:1px solid #a855f7; font-size:0.72em; padding:1px 4px; border-radius:3px; font-weight:bold; margin-left:3px;">${m.player_count || 3}인</span>`
            : '';

        const oppIdArg = (m.opponent_id !== undefined && m.opponent_id !== null) ? m.opponent_id : 'null';
        const h2hBtnHtml = !isMultiRow
            ? `<button onclick="openHeadToHeadModal('${escapeAnalyticsJs(data.player_name)}', '${escapeAnalyticsJs(m.opponent)}', '${safeClubJs}', ${pidArg}, ${oppIdArg})" style="background:#f59e0b; color:#000; font-size:0.75em; border:none; padding:1px 5px; border-radius:3px; cursor:pointer; margin-left:4px;" title="맞대결 전적">⚔️</button>`
            : '';

        const recordedAliasNote = (m.my_recorded_name && m.my_recorded_name !== data.player_name)
            ? `<div style="font-size:0.74em; color:#a5b4fc; margin-top:2px;">[당시: ${escapeHtml(m.my_recorded_name)}]</div>`
            : '';

        const innsBadges = (m.innings_breakdown && m.innings_breakdown.length)
            ? m.innings_breakdown.map((p, pIdx) => {
                const isCushionInn = m.cushion_start > 0 && (pIdx + 1) >= m.cushion_start;
                return `
                <span style="display:inline-block; padding:1px 5px; margin:1px; background:${p >= 4 ? '#ff9800' : (p >= 2 ? '#2196F3' : (p === 1 ? '#333' : '#1e1e1e'))}; 
                             color:${p >= 4 ? '#000' : '#fff'}; border:${isCushionInn ? '1.5px solid #ff9800' : 'none'}; border-radius:3px; font-size:0.8em; font-weight:${p >= 2 ? 'bold' : 'normal'};"
                             title="${pIdx + 1}이닝${isCushionInn ? ' (마무리 쿠션 구간)' : ''}: ${p}점">
                    ${p}
                </span>`;
            }).join('')
            : '-';

        let cushionDetailText = '';
        if (m.cushion_start > 0) {
            let spent = Math.max(1, m.innings - m.cushion_start + 1);
            cushionDetailText = `<span style="font-size:0.75em; color:#ff9800; display:block;" title="${m.cushion_start}이닝 쿠션진입 ➔ ${spent}이닝 소요">🎯쿠션:${m.cushion_start}이닝(${spent}이닝 소요)</span>`;
        }
        const durationBadgeHtml = (Number(m.duration_seconds) || 0) > 0
            ? `<span style="font-size:0.73em; color:#7dd3fc; display:block;">⏱ ${formatAnalyticsDuration(m.duration_seconds)}</span>`
            : '';

        const highlightLineHtml = m.highlight_summary
            ? `<div style="margin-bottom:4px; color:#e2e8f0;"><strong style="color:#ffeb3b;">📝 경기 핵심 요약:</strong> ${escapeHtml(m.highlight_summary)}</div>`
            : '';

        return `
            <tr style="border-bottom: 1px solid #282828; font-size: 0.88em;">
                <td style="padding: 6px 4px;">${m.date}${recordedAliasNote}</td>
                <td style="padding: 6px 4px;">${typeBadge}${multiTag}${tRoundLabel}</td>
                <td style="padding: 6px 4px; font-weight:bold;">
                    ${escapeHtml(m.opponent)} ${!isMultiRow ? `(${m.opp_handicap || '-'})` : ''}
                    ${h2hBtnHtml}
                </td>
                <td style="padding: 6px 4px;">${m.my_score} : ${m.opp_score}</td>
                <td style="padding: 6px 4px;">
                    ${m.innings}이닝
                    ${durationBadgeHtml}
                    ${cushionDetailText}
                </td>
                <td style="padding: 6px 4px; color:var(--accent); font-weight:bold;">${m.average}</td>
                <td style="padding: 6px 4px; color:#ff9800; font-weight:bold;">${m.highrun}</td>
                <td style="padding: 6px 4px; color:${resultColor}; font-weight:bold;">${resultText}</td>
            </tr>
            <tr style="border-bottom: 1px solid #333; background: #131518;">
                <td colspan="8" style="padding: 6px 8px; font-size: 0.79em; color: #888; text-align:left; line-height:1.5;">
                    ${highlightLineHtml}
                    <div><strong style="color:#aaa;">이닝별 득점 흐름:</strong> ${innsBadges}</div>
                </td>
            </tr>
        `;
    }).join('');

    container.innerHTML = `
        <div id="analyticsReportArea" style="background:#181c20; padding:12px; border-radius:8px;">
            ${switchTabsHtml}

            <div style="display:flex; justify-content:space-between; align-items:center; background:#101214; padding:8px 14px; border-radius:6px; margin-bottom:12px; border:1px solid #2a2e33; flex-wrap:wrap; gap:6px;">
                <span style="font-weight:bold; color:var(--accent); font-size:0.95em;"><img src="/static/img/favicon.png" alt="" style="height:1.1em;vertical-align:middle;border-radius:3px;"> ${resolvedClub || '전체 대회'} 공식 전적 분석 보고서</span>
                <span style="font-size:0.8em; color:#888;">선수: ${pidVal !== null ? `<span style="color:#64748b;">#${pidVal}</span> ` : ''}<strong style="color:#fff;">${escapeHtml(data.player_name)}</strong>${formerTagHtml} (${data.current_handicap}점) | 분석 기준: <strong style="color:var(--accent);">${limitLabel}</strong></span>
            </div>

            ${playStyleCardHtml}

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 15px;">
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">총 전적 (승률)</div>
                    <div style="font-size:1.15em; font-weight:bold; margin-top:3px;">${data.total_matches}전 ${data.wins}승 ${data.losses}패</div>
                    <div style="color:var(--accent); font-size:0.85em; font-weight:bold;">${data.win_rate}%</div>
                    ${duelSubNoteHtml}
                </div>
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">통산 에버리지</div>
                    <div style="font-size:1.25em; font-weight:bold; color:var(--accent); margin-top:3px;">${data.overall_avg}</div>
                    <div style="color:#888; font-size:0.75em;">공타율 ${data.overall_blank_rate}%</div>
                </div>
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">${limitLabel} 에버</div>
                    <div style="font-size:1.25em; font-weight:bold; color:#38bdf8; margin-top:3px;">${data.recent_avg}</div>
                    <div style="color:${avgDeltaColor}; font-size:0.75em; font-weight:bold;">통산대비 ${avgDeltaSign}${avgDeltaVal.toFixed(3)}</div>
                </div>
                <div style="background:#202428; padding:10px; border-radius:8px; text-align:center; border:1px solid #333;">
                    <div style="color:#aaa; font-size:0.8em;">최고 하이런</div>
                    <div style="font-size:1.25em; font-weight:bold; color:#ff9800; margin-top:3px;">${data.max_highrun}점</div>
                    <div style="color:#888; font-size:0.75em;">한 이닝 최다 득점</div>
                </div>
            </div>

            ${durationStatsCardHtml}
            ${modeComparisonHtml}
            ${multiStatsCardHtml}
            ${upgradeCardHtml}
            ${nameHistoryHtml}
            ${handicapHistoryHtml}

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                    <strong style="color:var(--accent); font-size:0.95em;">📈 ${limitLabel} 에버리지(AVG) 추이 대시보드</strong>
                    <span style="font-size:0.76em; color:#aaa;">
                        🟢 승 / 🔴 패 · <span style="color:#38bdf8;">━ 경기AVG</span> · <span style="color:#f59e0b;">━ 5G이동평균(MA5)</span> · <span style="color:#00e676;">┄ 통산평균</span>
                    </span>
                </div>
                ${trendSummaryStripHtml}
                ${trendlineSvg}
            </div>

            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:12px; margin-bottom:15px;">
                <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <strong style="color:#38bdf8; font-size:0.92em;">📊 이닝 구간대별 평균 득점력</strong>
                        <span style="font-size:0.75em; color:#888;">초반/중반/후반</span>
                    </div>
                    ${inningBarSvg}
                </div>

                <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <strong style="color:#ff9800; font-size:0.92em;">🥧 타점 구성비 (장타/단타/공타)</strong>
                        <span style="font-size:0.75em; color:#888;">전체 ${dist.total || 0}이닝</span>
                    </div>
                    ${pointDonutSvg}
                </div>
            </div>

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px; margin-bottom:15px;">
                <strong style="color:#ff9800; font-size:0.95em; display:block; margin-bottom:10px;">🎯 다득점(장타) 발생 상황 & 대진 요인 분석</strong>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:10px; font-size:0.85em;">
                    <div style="background:#181818; padding:8px 10px; border-radius:6px; border-left:3px solid #00e676;">
                        <div style="font-weight:bold; color:#00e676;">선공 vs 후공 초반 다득점율</div>
                        <div style="margin-top:4px; color:#ddd;">선공 시 초반 3이닝 장타율: <strong>${sf.first_attack_early_hr_rate}%</strong></div>
                        <div style="color:#ddd;">후공 시 초반 3이닝 장타율: <strong>${sf.second_attack_early_hr_rate}%</strong></div>
                        <div style="font-size:0.8em; color:#888; margin-top:3px;">
                            ➔ ${sf.first_attack_early_hr_rate >= sf.second_attack_early_hr_rate ? '초구 선공을 잡았을 때 다득점 흐름이 유리합니다.' : '후공 시 침착하게 상대 배치를 공략하는 성향입니다.'}
                        </div>
                    </div>

                    <div style="background:#181818; padding:8px 10px; border-radius:6px; border-left:3px solid #2196F3;">
                        <div style="font-weight:bold; color:#2196F3;">상대 수지 대비 에버리지</div>
                        <div style="margin-top:4px; color:#ddd;">상위 수지자 상대: 에버 <strong>${sf.vs_higher_avg}</strong></div>
                        <div style="color:#ddd;">하위 수지자 상대: 에버 <strong>${sf.vs_lower_avg}</strong></div>
                        <div style="font-size:0.8em; color:#888; margin-top:3px;">
                            ➔ ${sf.vs_higher_avg >= sf.vs_lower_avg ? '고수와의 대진에서 더 높은 집중력을 발휘합니다.' : '공격적인 배치가 나오는 편안한 대진에서 다득점이 증가합니다.'}
                        </div>
                    </div>

                    <div style="background:#181818; padding:8px 10px; border-radius:6px; border-left:3px solid #ff9800;">
                        <div style="font-weight:bold; color:#ff9800;">연속 득점 모멘텀</div>
                        <div style="margin-top:4px; color:#ddd;">직전 이닝 득점 시 다음 이닝 연속 득점 확률: <strong>${sf.momentum_rate}%</strong></div>
                        <div style="font-size:0.8em; color:#888; margin-top:4px;">
                            ➔ 득점 성공 직후 흐름을 타는 연속 타격 유지력 지표입니다.
                        </div>
                    </div>
                </div>
            </div>

            <div style="background:#202428; border:1px solid #333; border-radius:8px; padding:12px;">
                <strong style="color:#fff; font-size:0.92em; display:block; margin-bottom:8px;">📜 최근 경기별 상세 이닝 및 타점 흐름</strong>
                <table style="width:100%; border-collapse:collapse; text-align:center;">
                    <thead>
                        <tr style="background:#2a2a2a; color:#aaa; font-size:0.82em;">
                            <th style="padding:5px 3px;">일자</th>
                            <th style="padding:5px 3px;">구분</th>
                            <th style="padding:5px 3px;">상대(수지)</th>
                            <th style="padding:5px 3px;">스코어</th>
                            <th style="padding:5px 3px;">이닝/시간</th>
                            <th style="padding:5px 3px;">AVG</th>
                            <th style="padding:5px 3px;">HR</th>
                            <th style="padding:5px 3px;">결과</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${matchRows}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}
