// 読み取りを速くした版（2026-12-21, D11-019）のテスト:  node tests/ui-speed.test.cjs
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function boot(saved) {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) {
      w.WebAssembly = WebAssembly; w.confirm = () => true; w.prompt = () => null; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      w.localStorage.setItem('cs_state_v2', JSON.stringify({ helpSeen: { pair: true, master: true, list: true, read: true }, autoPicked: true, mode: 'master', master: 'MST-1' }));
      if (saved) w.localStorage.setItem('cs_settings_v2', JSON.stringify(saved));
    } });
  return dom.window;
}
(async () => {
  // 1) 前の最初の値のまま保存されていた設定は、新しい最初の値にする。自分で変えた値はそのまま
  let w = boot({ nextDelay: 1, gap: 0.8, sound: false });
  ok(w.__app.settings.nextDelay === 0.3 && w.__app.settings.gap === 0.4 && w.__app.settings.sound === false, '前の最初の値（1秒・0.8秒）は新しい値（0.3秒・0.4秒）に。ほかの設定はそのまま');
  ok(w.__app.tracker.gapMs === 400, '同じコードの間隔が読み取りに効いている');
  ok(JSON.parse(w.localStorage.getItem('cs_settings_v2')).gap === 0.4, '新しい値を保存した');
  w.close();
  w = boot({ nextDelay: 2, gap: 1.5 });
  ok(w.__app.settings.nextDelay === 2 && w.__app.settings.gap === 1.5, '自分で変えた値は変えない');
  w.close();
  w = boot(null);
  ok(w.__app.settings.nextDelay === 0.3 && w.__app.settings.gap === 0.4, '初めての人は新しい最初の値');
  w.localStorage.setItem('cs_settings_v2', JSON.stringify({ nextDelay: 1, gap: 0.8 })); w.close();
  // 2) 1:n照合: QRは1フレームで確定してOK。同じコードの品物を0.5秒あけて続けて読める
  w = boot(null); const A = w.__app; await sleep(500);
  const frame = async (codes, n, gap = 33) => { for (let i = 0; i < n; i++) { A.onFrame(codes.map(t => ({ text: t[0], format: t[1] }))); await sleep(gap); } };
  let n0 = A.history.length; const t0 = Date.now();
  await frame([['MST-1', 'QRCode']], 1);
  ok(A.history.length === n0 + 1 && A.history[0].result === 'OK', 'QRは1フレーム読めたら判定');
  await frame([['MST-1', 'QRCode']], 6); await frame([], 15); await frame([['MST-1', 'QRCode']], 2);
  ok(A.history.length === n0 + 2 && A.history[0].result === 'OK', '同じコードの品物を約0.5秒あけて続けて読める（' + (Date.now() - t0) + 'ms）');
  await frame([['MST-1', 'QRCode']], 3, 100);
  ok(A.history.length === n0 + 2, '写り続けている品物は二度読みしない');
  // 3) NW-7は今までどおり2回続けて読めてから
  await frame([], 15); n0 = A.history.length;
  await frame([['MST-1', 'Codabar']], 1);
  ok(A.history.length === n0, 'NW-7は1フレームだけでは判定しない');
  await frame([['MST-1', 'Codabar']], 2);
  ok(A.history.length === n0 + 1, 'NW-7は続けて2回で判定');
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
