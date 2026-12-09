// ホーム画面への追加・リンク送信・LINEなどのアプリ内ブラウザの案内を jsdom で試す
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  lineIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0',
  lineAndroid: 'Mozilla/5.0 (Linux; Android 14; SH-M26 Build/xxx; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Line/14.19.1/IAB',
  insta: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/xxx; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0.0 Android',
};
async function boot(ua, url, extra) {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: url || 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) { w.WebAssembly = WebAssembly; w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      Object.defineProperty(w.navigator, 'userAgent', { get: () => ua });
      if (extra) extra(w); } });
  const w = dom.window; const errs = []; w.addEventListener('error', (e) => errs.push(e.message));
  await sleep(300);
  return { w, d: w.document, $: (id) => w.document.getElementById(id), errs };
}
(async () => {
  // マニフェスト（Androidで「インストール」できる条件）
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const has = (sz, p) => mf.icons.some(i => i.sizes === sz && (i.purpose || 'any').split(' ').includes(p) && fs.existsSync(path.join(ROOT, i.src)));
  ok(mf.short_name && mf.start_url && mf.display === 'standalone' && !mf.prefer_related_applications, 'マニフェストの基本項目');
  ok(has('192x192', 'any') && has('512x512', 'any') && has('512x512', 'maskable'), 'アイコン192・512・maskable');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  ok(mf.icons.every(i => sw.includes('./' + i.src)), 'アイコンはオフライン用に保存される');

  // iPhone Safari
  let t = await boot(UA.iphone);
  ok(t.errs.length === 0, 'iPhone: エラーなし ' + t.errs.join('|'));
  ok(t.$('topBar').classList.contains('hidden'), 'iPhone Safari: 上の案内は出ない');
  t.$('btnSend').click();
  ok(t.$('sheetSend').classList.contains('open'), '「入れる・送る」で画面が開く');
  ok(/共有ボタン/.test(t.$('installNote').textContent) && !t.$('btnInstall').classList.contains('hidden'), 'iPhone: 追加のしかた ' + t.$('installNote').textContent);
  ok(t.w.__app.sendUrl === 'https://kaieda0910-dev.github.io/scanner/?openExternalBrowser=1', '送るリンク: ' + t.w.__app.sendUrl);
  ok(t.$('sendText').value.endsWith(t.w.__app.sendUrl) && /Android/.test(t.$('sendText').value), '送る文にリンクとAndroidの手順');
  ok(t.$('btnShareLink').classList.contains('hidden'), '共有メニューがない環境では共有ボタンを隠す');

  // コピー（クリップボードあり）
  let copied = null;
  t = await boot(UA.iphone, null, (w) => { Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: (x) => { copied = x; return Promise.resolve(); } } }); });
  t.$('btnSend').click(); t.$('btnCopyLink').click(); await sleep(50);
  ok(copied && copied.includes('?openExternalBrowser=1') && /コピーしました/.test(t.$('toast').textContent), 'リンクと案内をコピー');
  // コピーできないとき
  t = await boot(UA.iphone, null, (w) => { Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('x')) } }); });
  t.$('btnCopyLink').click(); await sleep(50);
  ok(t.$('sheetSend').classList.contains('open') && /長押し|コピーしました/.test(t.$('toast').textContent), 'コピー失敗時は文を見せて長押しを案内');
  // 共有メニュー
  let shared = null;
  t = await boot(UA.iphone, null, (w) => { w.navigator.share = (o) => { shared = o; return Promise.resolve(); }; });
  t.$('btnSend').click(); ok(!t.$('btnShareLink').classList.contains('hidden'), '共有メニューがあれば共有ボタンを出す');
  t.$('btnShareLink').click(); ok(shared && shared.url.endsWith('?openExternalBrowser=1') && /ホーム画面/.test(shared.text), '共有メニューにリンクと案内');

  // Android Chrome：インストールの合図が来たら上に「追加する」
  t = await boot(UA.android);
  ok(t.$('topBar').classList.contains('hidden'), 'Android: 合図が来るまで上の案内なし');
  t.$('btnSend').click(); ok(/︙/.test(t.$('installNote').textContent), 'Android: 手順の案内 ' + t.$('installNote').textContent);
  let prompted = 0, prevented = false;
  const ev = new t.w.Event('beforeinstallprompt', { cancelable: true });
  ev.prompt = () => { prompted++; return Promise.resolve(); }; ev.userChoice = Promise.resolve({ outcome: 'accepted' });
  const pd = ev.preventDefault.bind(ev); ev.preventDefault = () => { prevented = true; pd(); };
  t.w.dispatchEvent(ev);
  ok(prevented && !t.$('topBar').classList.contains('hidden') && t.$('topBarBtn').textContent === '追加する', 'Android: 「追加する」を表示');
  t.$('topBarBtn').click(); await sleep(20);
  ok(prompted === 1 && t.$('topBar').classList.contains('hidden'), 'Android: 押すとインストール画面、追加後は案内を消す');
  // 閉じたら次から出さない
  t = await boot(UA.android, null, (w) => w.localStorage.setItem('cs_state_v2', JSON.stringify({ installBarClosed: true })));
  const ev2 = new t.w.Event('beforeinstallprompt', { cancelable: true }); ev2.prompt = () => Promise.resolve(); ev2.userChoice = Promise.resolve({ outcome: 'dismissed' });
  t.w.dispatchEvent(ev2);
  ok(t.$('topBar').classList.contains('hidden'), 'Android: ×で閉じたら次から出さない');
  t.$('btnSend').click(); t.$('btnInstall').click(); await sleep(20);
  ok(t.$('topBar').classList.contains('hidden'), '設定の「ホーム画面に追加」からは使える');

  // LINEの中
  for (const k of ['lineIos', 'lineAndroid']) {
    t = await boot(k === 'lineIos' ? UA.lineIos : UA.lineAndroid);
    ok(t.errs.length === 0 && t.w.__app.inLine, k + ': LINEと判定');
    ok(!t.$('topBar').classList.contains('hidden') && /LINEの中/.test(t.$('topBarText').textContent), k + ': 開き直す案内');
    ok(t.$('topBarBtn').textContent === (k === 'lineIos' ? 'Safariで開く' : 'Chromeで開く'), k + ': ボタン ' + t.$('topBarBtn').textContent);
    t.$('btnSend').click(); ok(t.$('btnInstall').classList.contains('hidden') && /LINE/.test(t.$('installNote').textContent), k + ': LINEの中では追加ボタンを出さない');
  }
  // Instagramなど
  t = await boot(UA.insta);
  ok(t.w.__app.inApp && !t.w.__app.inLine && t.$('topBarBtn').textContent === 'リンクをコピー', 'その他アプリ内: リンクをコピー案内');
  // 外のブラウザで開いたら、URLの印は消す
  t = await boot(UA.android, 'https://kaieda0910-dev.github.io/scanner/?openExternalBrowser=1');
  ok(t.w.location.search === '', 'Chromeで開いたらURLの印を消す: ' + t.w.location.href);
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
