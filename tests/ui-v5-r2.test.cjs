// v5 第2回レビュー: 一時停止・休止・シートの閉じる動き の不具合を示すテスト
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
  let vis = 'visible'; let off = 0; const tracks = []; let wakeReq = 0, wakeHeld = 0;
  const mkStream = () => {
    const track = { readyState: 'live', enabled: true, stop() { this.readyState = 'ended'; }, addEventListener() {}, getCapabilities: () => ({}),
      getSettings: () => ({ deviceId: 'cam1' }), applyConstraints: () => Promise.resolve() };
    tracks.push(track);
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  };
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) {
      w.WebAssembly = WebAssembly; w.confirm = () => true; w.prompt = () => null; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      const real = w.Date.now.bind(w.Date); w.Date.now = () => real() + off;
      if (opts.ua) Object.defineProperty(w.navigator, 'userAgent', { get: () => opts.ua, configurable: true });
      w.localStorage.setItem('cs_state_v2', JSON.stringify({ helpSeen: { pair: true, master: true, list: true, read: true }, autoPicked: true }));
      Object.defineProperty(w.document, 'visibilityState', { get: () => vis, configurable: true });
      Object.defineProperty(w.navigator, 'wakeLock', { configurable: true, value: { request: () => { wakeReq++; wakeHeld++;
        return Promise.resolve({ release() { wakeHeld--; }, addEventListener() {} }); } } });
      Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: () => Promise.resolve(mkStream()),
        enumerateDevices: () => Promise.resolve([{ kind: 'videoinput', deviceId: 'cam1', label: 'Back Camera' }, { kind: 'videoinput', deviceId: 'cam2', label: 'Back Ultra Wide Camera' }]) } });
    } });
  const w = dom.window;
  return { w, d: w.document, tracks, skip: (ms) => { off += ms; }, wake: () => ({ req: wakeReq, held: wakeHeld }),
    setVis: (v) => { vis = v; w.document.dispatchEvent(new w.Event('visibilitychange')); } };
}
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
(async () => {
  // 1) Android: 6分ほかのアプリを使って戻ると、カメラを開き直した直後に「使っていないので休止中」になる
  {
    const t = boot({ ua: ANDROID }), $ = (id) => t.d.getElementById(id); await sleep(400);
    t.setVis('hidden'); t.skip(6 * 60 * 1000); t.setVis('visible'); await sleep(400);
    ok(!$('cam').classList.contains('paused'), '1: 長く離れて戻ったら、開き直したカメラはすぐ動く（休止にしない）: paused=' + $('cam').classList.contains('paused'));
    t.w.close();
  }
  // 1b) iPhone: 6分離れて戻る（KEEP_MS を過ぎたので開き直す）→ 同じくすぐ休止
  {
    const t = boot(), $ = (id) => t.d.getElementById(id); await sleep(400);
    t.setVis('hidden'); t.skip(6 * 60 * 1000); t.setVis('visible'); await sleep(400);
    ok(!$('cam').classList.contains('paused'), '1b: iPhoneでも長く離れて戻ったら休止にしない: paused=' + $('cam').classList.contains('paused'));
    t.w.close();
  }
  // 2) 一時停止中に離れて戻ると、画面を消さない（wake lock）を取り直してしまう
  {
    const t = boot(), $ = (id) => t.d.getElementById(id); await sleep(400);
    $('btnPause').click(); await sleep(20);
    const before = t.wake().held;
    t.setVis('hidden'); t.setVis('visible'); await sleep(50);
    ok(before === 0 && t.wake().held === 0, '2: 一時停止のまま戻ったら画面を消さない設定は取らない: held before=' + before + ' after=' + t.wake().held);
    t.w.close();
  }
  // 3) 一時停止中にカメラを開き直す（切替・Androidで戻る・長く離れて戻る）と、映像は止めたつもりでもカメラが動き wake lock も取る
  {
    const t = boot(), $ = (id) => t.d.getElementById(id); await sleep(400);
    $('btnPause').click(); await sleep(20);
    $('btnSwitch').click(); await sleep(200);
    const tr = t.tracks[t.tracks.length - 1];
    ok(!(tr.enabled && $('cam').classList.contains('paused')) && !(t.wake().held && $('cam').classList.contains('paused')),
      '3: 一時停止中に開き直したら、新しいカメラも休ませる: track.enabled=' + tr.enabled + ' paused=' + $('cam').classList.contains('paused') + ' wake=' + t.wake().held);
    t.w.close();
  }
  // 4) 閉じてすぐ同じシートを開くと open と leaving が両方付き、操作できない・閉じる動きのまま
  {
    const t = boot(), $ = (id) => t.d.getElementById(id); await sleep(400);
    $('btnMenu').click(); t.d.querySelector('#sheetMenu [data-close]').click(); $('btnMenu').click();
    ok(!$('sheetMenu').classList.contains('leaving'), '4: 閉じてすぐ開き直したメニューは閉じる動きにしない: class=' + $('sheetMenu').className);
    t.w.close();
  }
  // 4b) コピーできなかったときの代わり（送るシートの中から同じシートを開き直す）
  {
    const t = boot(), $ = (id) => t.d.getElementById(id); await sleep(400);
    $('btnSend').click(); // シートを開く
    Object.defineProperty(t.w.navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('x')) } });
    $('btnCopyLink').click(); await sleep(30);
    ok(!$('sheetSend').classList.contains('leaving'), '4b: コピー失敗の案内で開き直した送るシートが閉じる動きにならない: class=' + $('sheetSend').className);
    t.w.close();
  }
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
