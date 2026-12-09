// v5 のカメラ再利用（wakeCamera）の不具合を示すテスト
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function boot() {
  let vis = 'visible'; const gum = []; const plays = []; let playMode = 'auto';
  const mkStream = () => {
    const track = { readyState: 'live', enabled: true, stop() { this.readyState = 'ended'; }, addEventListener() {}, getCapabilities: () => ({}),
      getSettings: () => ({ deviceId: 'cam1' }), applyConstraints: () => Promise.resolve() };
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  };
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) {
      w.WebAssembly = WebAssembly; w.confirm = () => true; w.prompt = () => null;
      w.HTMLMediaElement.prototype.play = () => playMode === 'auto' ? Promise.resolve() : playMode === 'reject'
        ? Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) : new Promise((res, rej) => plays.push({ res, rej }));
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      w.localStorage.setItem('cs_state_v2', JSON.stringify({ helpSeen: { pair: true, master: true, list: true, read: true }, autoPicked: true }));
      Object.defineProperty(w.document, 'visibilityState', { get: () => vis, configurable: true });
      Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: () => new Promise((res, rej) => gum.push({ res, rej })),
        enumerateDevices: () => Promise.resolve([{ kind: 'videoinput', deviceId: 'cam1', label: 'Back Camera' }]) } });
    } });
  const w = dom.window;
  return { w, d: w.document, gum, plays, mkStream, setPlay: (m) => { playMode = m; },
    setVis: (v) => { vis = v; w.document.dispatchEvent(new w.Event('visibilitychange')); } };
}
(async () => {
  // A) カメラの許可は出た（getUserMedia 済み）が、映像の再生が終わる前にアプリを離れた
  {
    const t = boot(), $ = (id) => t.d.getElementById(id);
    t.setPlay('manual'); await sleep(300);
    t.gum[0].res(t.mkStream()); await sleep(20);     // stream はセット済み、play() 待ち
    t.setVis('hidden'); t.plays[0].res(); await sleep(20);
    t.setPlay('auto'); t.setVis('visible'); await sleep(50);
    if (t.gum[1]) t.gum[1].res(t.mkStream()); await sleep(150);
    const stuck = !$('camMsg').classList.contains('hidden');
    ok(!stuck, 'A: 起動途中で離れて戻ったら、カメラが動いて「起動しています」が消える: camMsg="' + $('camMsgText').textContent + '" gUM calls=' + t.gum.length);
    t.w.close();
  }
  // B) play() が失敗してエラー表示中（stream は残ったまま）。離れて戻ると表示が残ったまま裏で読み取りが動く
  {
    const t = boot(), $ = (id) => t.d.getElementById(id);
    t.setPlay('reject'); await sleep(300);
    t.gum[0].res(t.mkStream()); await sleep(50);
    const msg1 = $('camMsgText').textContent;
    t.setPlay('auto'); t.setVis('hidden'); t.setVis('visible'); await sleep(50);
    if (t.gum[1]) t.gum[1].res(t.mkStream()); await sleep(150);
    ok($('camMsg').classList.contains('hidden') && t.gum.length > 1, 'B: エラー表示のあと戻ったら開き直す（表示だけ残して裏で動かさない）: before="' + msg1 + '" after="' + $('camMsgText').textContent + '" gUM calls=' + t.gum.length);
    t.w.close();
  }
  // C) 記録のみ＋外付けリーダー（手入力欄）でURLを読んでも、シートで入力欄のフォーカスを奪わない
  {
    const t = boot(), $ = (id) => t.d.getElementById(id); await sleep(300);
    t.w.__app.setMode('read'); t.d.querySelectorAll('.sheet.open').forEach(x => x.classList.remove('open'));
    $('btnMenu').click(); $('btnManual').click();
    $('manualInput').value = 'https://example.com/a'; $('manual').dispatchEvent(new t.w.Event('submit', { cancelable: true }));
    ok(!$('sheetLink').classList.contains('open') && t.d.activeElement === $('manualInput') && !$('btnResLink').classList.contains('hidden'),
      'C: 手入力のURLはシートを出さず入力を続けられる（「リンクを開く」ボタンは出す）: sheet=' + $('sheetLink').classList.contains('open'));
    t.w.close();
  }
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
