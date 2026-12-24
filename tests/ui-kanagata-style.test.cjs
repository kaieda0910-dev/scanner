// 2026-12-13: 金型管理のやり方にそろえた点（見出し・横スワイプ・モードを押したときのすべり・版の表示）と、
// 読み取りの枠がモードで大きさを変えないこと を確かめる
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function boot(opts = {}) {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) {
      w.WebAssembly = WebAssembly; w.confirm = () => (opts.confirm !== undefined ? opts.confirm : true); w.prompt = () => null;
      w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      w.matchMedia = (q) => ({ matches: !!(opts.lessMotion && /reduced-motion/.test(q)), addListener() {}, addEventListener() {} });
      w.localStorage.setItem('cs_state_v2', JSON.stringify({ helpSeen: { pair: true, master: true, list: true, read: true }, autoPicked: true }));
      Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotFoundError' })), enumerateDevices: () => Promise.resolve([]) } });
    } });
  return { w: dom.window, d: dom.window.document };
}
function touch(w, d, target, type, x, y) {
  const ev = new w.Event(type, { bubbles: true, cancelable: true });
  const t = { clientX: x, clientY: y, target };
  ev.touches = type === 'touchend' ? [] : [t]; ev.changedTouches = [t];
  target.dispatchEvent(ev); return ev;
}
function swipe(w, d, target, x0, x1) {
  touch(w, d, target, 'touchstart', x0, 500);
  for (let i = 1; i <= 6; i++) touch(w, d, target, 'touchmove', x0 + (x1 - x0) * i / 6, 500);
  touch(w, d, target, 'touchend', x1, 500);
}
(async () => {
  {
    const { w, d } = boot(), $ = (id) => d.getElementById(id); await sleep(300);
    const app = w.__app;
    // 見出し: ロゴ「NISHIKI 照合スキャナー」と、その下に今の画面名
    ok(d.querySelector('header .brand b').textContent === 'NISHIKI' && /照合スキャナー/.test(d.querySelector('header .brand').textContent), '見出しにロゴ「NISHIKI 照合スキャナー」');
    ok($('appTitle').textContent === '1:1照合' && $('appTitle').closest('h1'), '画面名を見出しに大きく: ' + $('appTitle').textContent);
    // 版: メニューのいちばん下に「コード照合スキャナー v6（ビルド版）」
    ok(/^コード照合スキャナー v6（\d{4}\.\d+\.\d+-[0-9a-f]{6}）$/.test($('menuVer').textContent), 'メニューの下に版とビルド: ' + $('menuVer').textContent);
    ok(/ホーム画面に追加・人に送る/.test($('btnSend').textContent), 'メニューの名前を金型管理と同じに');
    // 枠はモードの板の高さではなく --guideB で決める
    const css = [...d.querySelectorAll('style')].map(s => s.textContent).join('\n');
    ok(/#guide\{[^}]*bottom:var\(--guideB\)/.test(css) && /#guide\{[^}]*top:var\(--guideT\)/.test(css), '枠の上下はモードで変わらない値（--guideT・--guideB）');
    ok(/#flash\{[^}]*var\(--guideB\)/.test(css) && /#pauseTag\{[^}]*var\(--guideB\)/.test(css), 'OK・NGの丸と「タップで再開」も枠の真ん中に');
    // 下の板をスワイプ: 左へ → マスター、右へ → 2点照合
    const res = $('result');
    swipe(w, d, res, 300, 120); await sleep(10);
    ok(app.state.mode === 'master' && $('appTitle').textContent === '1:n照合', '左へはらうと右どなり（マスター）: ' + app.state.mode);
    ok(!$('mainGhost').querySelector('[id]'), 'すべっている間の写しに id がない（同じ id が2つにならない）');
    await sleep(400);
    ok($('mainGhost').innerHTML === '' && !d.querySelector('#deck main').style.transform, 'すべり終わったら元の形にもどる');
    swipe(w, d, res, 120, 300); await sleep(400);
    ok(app.state.mode === 'pair', '右へはらうと左どなり（2点照合）: ' + app.state.mode);
    // 少しだけ動かしたときは切り替えない
    swipe(w, d, res, 200, 170); await sleep(400);
    ok(app.state.mode === 'pair', '少しだけ動かしたら元にもどる: ' + app.state.mode);
    // はしのモードより先へは回らない
    swipe(w, d, res, 120, 300); await sleep(400);
    ok(app.state.mode === 'pair', 'いちばん左より先へは行かない');
    // カメラの上・はし・下のモードのボタンの上から始めたときは切り替えない
    swipe(w, d, $('cam'), 300, 100); await sleep(400);
    ok(app.state.mode === 'pair', 'カメラの上ではスワイプしない（読み取り中に指が当たっても切り替わらない）');
    swipe(w, d, res, 10, 250); await sleep(400);
    ok(app.state.mode === 'pair', '画面の左はしから始めたときはしない');
    swipe(w, d, d.querySelector('[data-mode=master]'), 300, 100); await sleep(400);
    ok(app.state.mode === 'pair', '下のモードのボタンの上から始めたときはしない');
    // 縦に動かしたときは切り替えない
    touch(w, d, res, 'touchstart', 200, 500); touch(w, d, res, 'touchmove', 205, 400); touch(w, d, res, 'touchmove', 190, 300); touch(w, d, res, 'touchend', 190, 300); await sleep(300);
    ok(app.state.mode === 'pair', '縦に動かしたときはしない');
    // 下のモードを押しても切り替わる（すべり）
    d.querySelector('[data-mode=master]').click(); await sleep(10);
    ok(app.state.mode === 'master' && $('appTitle').textContent === '1:n照合', '下のモードを押すと切り替わる');
    await sleep(400); swipe(w, d, res, 300, 100); await sleep(400);
    ok(app.state.mode === 'master', 'いちばん右（1:n照合）より先へは行かない（リスト照合・記録のみはない）');
    await sleep(400);
    // NGで止まっている間は切り替えない
    app.setMode('master', true); app.state.master = 'ABC123'; app.onCode('ZZZ999', 'QRCode'); await sleep(20);
    swipe(w, d, res, 300, 100); await sleep(400);
    ok(app.state.mode === 'master', 'NGで止まっている間はスワイプしても切り替えない');
    app.releaseHold(); await sleep(20);
    w.close();
  }
  {
    // 2点照合で1を読んだあと、聞かれて「やめる」を選んだら切り替えない
    const { w, d } = boot({ confirm: false }), $ = (id) => d.getElementById(id); await sleep(300);
    const app = w.__app; app.onCode('A1', 'QRCode'); await sleep(20);
    swipe(w, d, $('result'), 300, 100); await sleep(400);
    ok(app.state.mode === 'pair' && app.pairA && app.pairA.value === 'A1', '1を読んだあと、切り替えを取りやめたら そのまま: ' + app.state.mode);
    ok(!d.querySelector('#deck main').style.transform && $('mainGhost').innerHTML === '', '取りやめたら板は元の位置');
    w.close();
  }
  {
    // 動きを減らす設定では、すべらずにすぐ切り替える
    const { w, d } = boot({ lessMotion: true }); await sleep(300);
    d.querySelector('[data-mode=master]').click();
    ok(w.__app.state.mode === 'master' && $mg(d) === '', '動きを減らす設定ではすぐ切り替わる');
    w.close();
  }
  console.log(fails ? fails + ' failed' : 'all passed');
  process.exit(fails ? 1 : 0);
})();
function $mg(d) { return d.getElementById('mainGhost').innerHTML; }
