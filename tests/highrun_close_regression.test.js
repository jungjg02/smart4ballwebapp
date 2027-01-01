// 하이런 취소 경로 + 경기 닫기 복귀(검정화면) 회귀 테스트
// 실행: node tests/highrun_close_regression.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let failures = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
  if (!ok) failures++;
}
// --- scoring.js 로드 ---
const sctx = { window: {}, console };
vm.createContext(sctx);
vm.runInContext(fs.readFileSync(path.join(root, 'static/js/scoreboard/action/scoring.js'), 'utf8'), sctx);
function stats(history) {
  const p = { history: JSON.parse(JSON.stringify(history)), score: 0, currentInningRun: 0, highRun: 0 };
  p.score = p.history.reduce((s, i) => s + (typeof i === 'number' ? i : (i.type === 'cushion' || i.type === 'cushion_foul' || i.type === 'turn_end' ? 0 : (Number(i.val) || 0))), 0);
  sctx.recalculateCurrentInningRun(p);
  sctx.recalculateHighRun(p);
  return [p.score, p.currentInningRun, p.highRun];
}
const five = [1, 1, 1, 1, 1];
// 1) 점수취소 버튼(pop) x5: 5 -> 0
check('undo pop x5', stats(five.slice(0, 0)), [0, 0, 0]);
check('undo pop x2 (5->3)', stats(five.slice(0, 3)), [3, 3, 3]);
// 2) 하단 마이너스(-1) x5: 5 -> 0
check('lower -1 x5', stats([...five, -1, -1, -1, -1, -1]), [0, 0, 0]);
check('lower -1 x2 (5->3)', stats([...five, -1, -1]), [3, 3, 3]);
// 3) 보정 adjust -5 / -1x5
check('adjust -5', stats([...five, { type: 'adjust', val: -5 }]), [0, 0, 0]);
check('adjust -1 x5', stats([...five, ...Array(5).fill({ type: 'adjust', val: -1 })]), [0, 0, 0]);
check('adjust +3 (보정 가산은 득점 아님)', stats([1, 1, { type: 'adjust', val: 3 }]), [5, 2, 2]);
// 4) 턴 취소: 턴교체 스냅샷 복원 = turn_end 이전 기록
check('turn cancel restore', stats(five), [5, 5, 5]);
// 5) 턴 넘어간 뒤 취소: 스냅샷 복원 후 마지막 득점 pop
check('turn-passed undo', stats(five.slice(0, 4)), [4, 4, 4]);
// 6) 파울 -1 / -2 후 취소(pop)
check('foul -1', stats([...five, -1]), [4, 4, 4]);
check('foul -1 then undo', stats(five), [5, 5, 5]);
check('foul -2', stats([...five, -1, -1]), [3, 3, 3]);
check('foul -2 then undo x2', stats(five), [5, 5, 5]);
// 7) 시작 직후 5 -> 0 (위 lower/adjust와 동일, 명시)
check('start 5->0 adjust', stats([...five, { type: 'adjust', val: -5 }]), [0, 0, 0]);
// 8) 이전 하이런 3, 현재 5를 2로 취소 -> 이전 최고 3 유지
check('prev high kept', stats([1, 1, 1, { type: 'turn_end', val: 0 }, ...five, -1, -1, -1]), [5, 2, 3]);
check('prev high kept adjust', stats([1, 1, 1, { type: 'turn_end', val: 0 }, ...five, { type: 'adjust', val: -3 }]), [5, 2, 3]);
// 9) 이전 이닝 하이런 자체를 보정으로 취소하면 함께 내려감
check('adjust cancels prev inning', stats([1, 1, 1, 1, 1, { type: 'turn_end', val: 0 }, { type: 'adjust', val: -5 }]), [0, 0, 0]);

// --- main.js switchTab: 없는 탭으로 복귀해도 검정화면(활성 탭 없음) 금지 ---
function fakeEl(id) {
  const classes = new Set(id === 'tab-settings' ? ['tab-content', 'active'] : ['tab-content']);
  return { id, style: {}, classList: {
    add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
    getAttribute: () => '' };
}
const contents = [fakeEl('tab-settings'), fakeEl('tab-bracket')];
const mctx = { window: {}, console, currentUserRole: 'admin', assignedClubName: '', cachedClubs: [],
  document: {
    querySelector: () => ({ style: {} }),
    querySelectorAll: sel => sel === '.tab-content' ? contents : [],
    getElementById: id => contents.find(e => e.id === id) || null,
    addEventListener: () => {},
  },
  fetchData: () => {}, loadClubsAndPlayers: () => {}, loadTableUsers: () => {},
  loadSpecialUsers: () => {}, loadSystemConfig: () => {}, loadAdminLiveTables: () => {}, loadClubHistory: () => {} };
mctx.window = mctx;
vm.createContext(mctx);
vm.runInContext(fs.readFileSync(path.join(root, 'static/js/main.js'), 'utf8'), mctx);
mctx.switchTab('club-없는동호회');
check('close return missing tab keeps active', contents.filter(e => e.classList.contains('active')).map(e => e.id), ['tab-settings']);
mctx.switchTab('bracket');
check('switchTab bracket', contents.filter(e => e.classList.contains('active')).map(e => e.id), ['tab-bracket']);

console.log(failures ? `\n${failures} FAIL` : '\nALL PASS');
process.exit(failures ? 1 : 0);
