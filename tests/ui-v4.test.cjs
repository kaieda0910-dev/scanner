// v4 の画面（≡メニュー・シート・カメラの「…」・一時停止・カメラ自動起動）を jsdom で試す。カメラは偽物を使う。
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  let vis = 'visible';
  const gum = []; let autoResolve = false; // getUserMedia の呼び出し（手で返すか、すぐ返すか）
  const mkStream = () => {
    const track = { readyState: 'live', enabled: true, stop() { this.readyState = 'ended'; }, addEventListener() {}, getCapabilities: () => ({ zoom: { min: 1, max: 3 }, torch: true }),
      getSettings: () => ({ deviceId: 'cam1' }), applyConstraints: () => Promise.resolve() };
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  };
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) {
      w.WebAssembly = WebAssembly; w.confirm = () => true; w.prompt = () => null; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
      Object.defineProperty(w.document, 'visibilityState', { get: () => vis, configurable: true });
      Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: () => autoResolve ? Promise.resolve(mkStream()) : new Promise((res, rej) => gum.push({ res, rej })),
        enumerateDevices: () => Promise.resolve([{ kind: 'videoinput', deviceId: 'cam1', label: 'Back Camera' }]) } });
    } });
  const w = dom.window, d = w.document, $ = (id) => d.getElementById(id), A = () => w.__app;
  const errs = []; w.addEventListener('error', (e) => errs.push(e.message));
  const setVis = (v) => { vis = v; d.dispatchEvent(new w.Event('visibilitychange')); };
  const camRunning = () => $('camMsg').classList.contains('hidden');
  for (let i = 0; i < 100 && !/スキャン/.test($('resHead').textContent); i++) await sleep(100);

  // 1) 初めての起動で、許可を待つ間にアプリを離れて戻っても「起動しています」のまま止まらない
  ok(gum.length === 1 && /起動しています/.test($('camMsgText').textContent), '起動するとすぐカメラを始める');
  setVis('hidden'); gum[0].res(mkStream()); await sleep(50);
  autoResolve = true; setVis('visible'); await sleep(100);
  ok(camRunning(), '初回起動の途中で離れて戻っても、カメラが動く（止まったままにならない）: ' + $('camMsgText').textContent);
  ok(errs.length === 0, 'スクリプトエラーなし ' + errs.join(' | '));

  // 2) 戻ったときの二重起動を防ぐ（pageshow と visibilitychange の両方が来る）
  let calls = 0; const orig = w.navigator.mediaDevices.getUserMedia;
  w.navigator.mediaDevices.getUserMedia = (c) => { calls++; return orig(c); };
  setVis('hidden'); setVis('visible'); w.dispatchEvent(Object.assign(new w.Event('pageshow'), { persisted: true })); await sleep(100);
  ok(calls === 0 && camRunning(), '戻ったときは同じカメラを使い続ける（開き直さない＝許可を聞かれにくい）: ' + calls);

  // 2b) 使い方: 初めて開いたモードで1回だけ出る・メニューからいつでも見られる
  d.querySelectorAll('.sheet.open').forEach(x => x.classList.remove('open'));
  d.querySelector('[data-mode=read]').click();
  ok($('sheetHelp').classList.contains('open') && /記録のみ/.test($('helpBody').textContent), '初めてのモードで使い方を出す');
  d.querySelector('#helpOkRow [data-close]').click();
  d.querySelector('[data-mode=pair]').click(); d.querySelector('[data-mode=read]').click();
  ok(!$('sheetHelp').classList.contains('open'), '2回目は出さない');
  $('btnMenu').click(); $('btnHelp').click();
  ok($('sheetHelp').classList.contains('open') && $('helpBody').querySelectorAll('.help').length === 4, 'メニューの使い方は4つのモードを全部');
  d.querySelector('#sheetHelp [data-close]').click(); d.querySelector('[data-mode=pair]').click();
  d.querySelectorAll('.sheet.open').forEach(x => x.classList.remove('open'));

  // 2c) 記録のみでURLを読んだら、記録してから行き先を見せて聞く（勝手に開かない）
  d.querySelector('[data-mode=read]').click(); d.querySelectorAll('.sheet.open').forEach(x => x.classList.remove('open'));
  const nh = w.__app.history.length;
  w.__app.onCode('https://example.com/x?id=1', 'QRCode');
  ok(w.__app.history.length === nh + 1 && $('sheetLink').classList.contains('open') && $('linkHost').textContent === 'example.com', 'URLは記録してから「開きますか？」と行き先を見せる');
  d.querySelector('#sheetLink [data-close]').click();
  ok(!$('btnResLink').classList.contains('hidden'), '閉じても「リンクを開く」で後から開ける');
  w.__app.onCode('javascript:alert(1)', 'QRCode');
  ok(!$('sheetLink').classList.contains('open') && $('btnResLink').classList.contains('hidden'), 'http/https以外は開くボタンを出さない');
  d.querySelector('[data-mode=pair]').click(); d.querySelectorAll('.sheet.open').forEach(x => x.classList.remove('open'));

  // 3) NGで止まっている間にカメラが起動し直しても、NGの表示と「確認して次へ」を消さない
  const manual = (v) => { $('manualInput').value = v; $('manual').dispatchEvent(new w.Event('submit', { cancelable: true })); };
  $('btnMenu').click(); $('btnManual').click();
  ok(!$('sheetMenu').classList.contains('open') && !$('manual').classList.contains('hidden'), 'メニューの「手入力」で入力欄を出してメニューを閉じる');
  ok(d.activeElement === $('manualInput'), '手入力を開くと入力欄にカーソル');
  manual('A-1'); manual('B-2');
  ok($('result').className.includes('hold'), 'NGで停止');
  setVis('hidden'); setVis('visible'); await sleep(100);
  ok($('result').className.includes('hold') && $('resHead').textContent === 'NG', 'カメラ再起動後もNGの表示が残る: ' + $('result').className + ' ' + $('resHead').textContent);
  $('btnMenu').click(); ok(!$('sheetMenu').classList.contains('open'), 'NG停止中は≡を開かない');
  $('tapNote').click(); ok(!$('result').className.includes('hold'), '確認して次へで再開');

  // 4) シートを開くと入力欄のフォーカスを外す（iPhoneのキーボードがシートを隠さない・外付けリーダーの入力がシートの裏で判定されない）
  $('manualInput').focus(); $('btnMenu').click();
  ok($('sheetMenu').classList.contains('open') && d.activeElement !== $('manualInput'), 'シートを開くと入力欄のフォーカスを外す');

  // 5) シートは1枚だけ
  $('btnHist').click();
  ok(d.querySelectorAll('.sheet.open').length === 1 && $('sheetHist').classList.contains('open'), '履歴を開くとメニューは閉じる（1枚だけ）');
  d.querySelector('#sheetHist [data-close]').click();
  // リストのシートから別のシートに移っても、貼り付けたリストは保存される
  A().setMode('list'); $('btnMenu').click(); $('btnList').click(); $('listText').value = 'L-1\nL-2\nL-3';
  $('btnMenu').click();
  ok(A().state.list.length === 3 && d.querySelectorAll('.sheet.open').length === 1, '別のシートに移るときもリストを保存: ' + A().state.list.length);
  $('sheetMenu').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); // 背景タップ
  ok(!d.querySelector('.sheet.open'), '背景タップで閉じる');

  // 6) 写真: 選んでいる間はメニューを開いたまま（裏でカメラが読まない）。選ぶ・やめるで閉じる
  $('btnMenu').click(); $('rowPhoto').click(); await sleep(20);
  ok($('sheetMenu').classList.contains('open'), '写真を選んでいる間はメニューを閉じない（カメラの判定を止めておく）');
  $('photo').dispatchEvent(new w.Event('cancel'));
  ok(!$('sheetMenu').classList.contains('open'), '写真をやめたらメニューを閉じる');

  // 7) カメラの「…」: ズームは続けて押せる・一時停止は閉じる・一時停止の札で再開
  await sleep(50);
  $('btnTools').click(); ok(!$('toolMenu').classList.contains('hidden') && $('btnTools').getAttribute('aria-expanded') === 'true', '「…」で開く');
  ok(!$('btnZoom').classList.contains('hidden'), 'ズームできるカメラならズームを出す');
  $('btnZoom').click(); await sleep(20);
  ok(!$('toolMenu').classList.contains('hidden') && $('btnZoom').textContent === '1.5x', 'ズームを押しても閉じない: ' + $('btnZoom').textContent);
  $('btnPause').click();
  ok($('cam').classList.contains('paused') && $('toolMenu').classList.contains('hidden'), '一時停止で「…」を閉じる');
  $('pauseTag').click(); ok(!$('cam').classList.contains('paused') && $('btnPause').textContent === '一時停止', '一時停止の札をタップで再開');
  $('btnTools').click(); $('btnMenu').click();
  ok($('toolMenu').classList.contains('hidden'), 'シートを開くと「…」を閉じる');
  d.querySelector('#sheetMenu [data-close]').click();
  $('btnTools').click(); await sleep(6200);
  ok($('toolMenu').classList.contains('hidden'), '「…」は6秒で自動で閉じる');
  ok(errs.length === 0, 'スクリプトエラーなし ' + errs.join(' | '));
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
