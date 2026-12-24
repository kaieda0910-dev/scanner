// ねらいの印と、読めたコードを囲む枠（2026-12-24, D11-019）のテスト:  node tests/ui-aim.test.cjs
// 試作版を試すとき: HTML=preview/index.html node tests/ui-aim.test.cjs
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, process.env.HTML || 'index.html'), 'utf8');
const PV = /試作/.test(html.match(/<title>[^<]*<\/title>/)[0]);
const K = (s) => PV ? s.replace('cs_', 'csp_') : s;
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function boot(st, saved) {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) {
      w.WebAssembly = WebAssembly; w.confirm = () => true; w.prompt = () => null; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      w.localStorage.setItem(K('cs_state_v2'), JSON.stringify(Object.assign({ helpSeen: { pair: true, master: true, list: true, read: true }, autoPicked: true, mode: 'master', master: 'MST-1' }, st || {})));
      if (saved) w.localStorage.setItem(K('cs_settings_v2'), JSON.stringify(saved));
    } });
  return dom.window;
}
const pos = (x, y, w, h) => ({ topLeft: { x, y }, topRight: { x: x + w, y }, bottomRight: { x: x + w, y: y + h }, bottomLeft: { x, y: y + h } });
// 切り出した画像は半分に縮めて読んだ（k=0.5）。映像は画面に 0.5 倍で写り、映像の左上は画面の (20,100)
const G = { x0: 20, y0: 100, sx: 0, sy: 0, k: 0.5, scale: 0.5 };
(async () => {
  let w = boot(); await sleep(300);
  let guide = w.document.getElementById('guide');
  // 1) ねらいの印: 最初の設定（QRとバーコードの両方）では線と四角の両方
  ok(!!(guide.querySelector('.aimLine') && guide.querySelector('.aimSq')), 'ねらいの線と四角がある');
  ok(guide.classList.contains('a1d') && guide.classList.contains('a2d'), '最初の設定では線（バーコード）と四角（QR）の両方を出す');
  w.close();
  w = boot(null, { formats: ['EAN13', 'Code128'] }); guide = w.document.getElementById('guide');
  ok(guide.classList.contains('a1d') && !guide.classList.contains('a2d'), 'バーコードだけ読む設定なら線だけ');
  w.close();
  w = boot(null, { formats: ['QRCode'] }); guide = w.document.getElementById('guide');
  ok(!guide.classList.contains('a1d') && guide.classList.contains('a2d'), 'QRだけ読む設定なら四角だけ');
  w.close();
  // 2) 読めたコードの位置を画面の位置に直して囲む（少し外側に広げる）
  w = boot(); const B = w.__app, $$ = (s) => w.document.querySelectorAll(s); await sleep(300);
  B.drawBoxes([{ text: 'X-1', format: 'QRCode', position: pos(100, 100, 100, 100) }], G);
  const g = $$('#boxes g');
  ok(g.length === 1, '読めたコード1つに枠1つ');
  const pts = g[0].querySelector('.fg').getAttribute('points').split(' ').map(p => p.split(',').map(Number));
  // 切り出し画像 (100,100) → 映像 (200,200) → 画面 (20+100, 100+100) = (120,200)。右下 (200,200) → (220,300)。外へ 8px 広げる
  const d = 8 / Math.SQRT2;
  ok(Math.abs(pts[0][0] - (120 - d)) < 0.2 && Math.abs(pts[0][1] - (200 - d)) < 0.2, '左上の角が画面の正しい位置（' + pts[0] + '）');
  ok(Math.abs(pts[2][0] - (220 + d)) < 0.2 && Math.abs(pts[2][1] - (300 + d)) < 0.2, '右下の角も正しい位置（' + pts[2] + '）');
  ok(g[0].getAttribute('class') === 'seen' && w.document.getElementById('cam').classList.contains('seeing'), 'まだ判定していないコードは白い枠。ねらいの印は薄くする');
  await sleep(500);
  ok($$('#boxes g').length === 0 && !w.document.getElementById('cam').classList.contains('seeing'), '見えなくなったら枠は消える（読み取りが止まっていても残らない）');
  // 3) 1:n照合: 一致したら緑、写り続けている同じラベルの別のコードは点線
  const frame = (codes) => { const rs = codes.map(t => ({ text: t[0], format: t[1], position: t[2] })); B.onFrame(rs); B.drawBoxes(rs, G); };
  const cls = () => Array.from($$('#boxes g')).map(e => e.getAttribute('class')).sort().join(',');
  const QR = pos(100, 100, 100, 100), JAN = pos(100, 220, 200, 60);
  frame([['MST-1', 'QRCode', QR], ['4901234567894', 'EAN13', JAN]]);
  ok(B.history[0] && B.history[0].result === 'OK', '一致してOK');
  ok(cls() === 'done,ok', '読んだQRは緑、同じラベルのJANは点線（読み済み）: ' + cls());
  await sleep(60); frame([['MST-1', 'QRCode', QR], ['4901234567894', 'EAN13', JAN]]);
  ok(cls() === 'done,ok', '写っている間は色が続く');
  await sleep(1000); frame([['MST-1', 'QRCode', QR]]);
  ok(cls() === 'done', 'OKの表示が終わったら、写り続けているコードは点線（外すまで読まない）: ' + cls());
  // 4) NGで止まったら赤のまま。止まっている間に写った別のコードは点線
  for (let i = 0; i < 4; i++) { frame([]); await sleep(150); }
  for (let i = 0; i < 8; i++) { frame([['OTHER-9', 'QRCode', QR]]); await sleep(100); }
  ok(B.history[0].result === 'NG' && cls() === 'ng', '不一致なら赤い枠: ' + cls());
  await sleep(100); frame([['OTHER-9', 'QRCode', QR], ['NEXT-2', 'QRCode', pos(300, 100, 100, 100)]]);
  ok(cls() === 'done,ng', 'NGで止まっている間に写った別のコードは点線: ' + cls());
  B.releaseHold(); frame([['OTHER-9', 'QRCode', QR]]);
  ok(!/ng/.test(cls()), '「確認して次へ」で赤い枠は消える: ' + cls());
  // 5) 写真・手入力で読んだときは枠を付けない（カメラの位置がないので）
  const before = $$('#boxes g').length; B.onCode('MST-1', 'QRCode', 'MST-1');
  ok($$('#boxes g').length === before, '手入力・写真では枠を増やさない');
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
