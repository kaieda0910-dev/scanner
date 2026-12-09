// jsdom で画面ロジックを試す（カメラなし）。手入力と、カメラの1フレーム分の結果を流し込む。
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT; // jsdom が入っている node_modules の親フォルダ
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  let confirmAns = true;
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) { w.WebAssembly = WebAssembly; w.confirm = () => confirmAns; w.prompt = () => null; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder; } });
  const w = dom.window, d = w.document, $ = (id) => d.getElementById(id);
  const errs = []; w.addEventListener('error', (e) => errs.push(e.message));
  for (let i = 0; i < 100 && !/ください|照合|記録/.test($('resHead').textContent); i++) await sleep(100);
  ok(errs.length === 0, 'スクリプトエラーなし ' + errs.join(' | '));
  ok(/1つ目を読み取って/.test($('resHead').textContent), '起動後: ' + $('resHead').textContent);
  ok(!$('camMsg').classList.contains('hidden'), 'カメラが使えない環境でメッセージ: ' + $('camMsgText').textContent);
  const A = w.__app;
  const manual = (v) => { $('manualInput').value = v; $('manual').dispatchEvent(new w.Event('submit', { cancelable: true })); };
  const cls = () => $('result').className;
  // 手入力ボタン
  ok($('manual').classList.contains('hidden'), '手入力欄は最初は閉じている'); $('btnManual').click();
  ok(!$('manual').classList.contains('hidden'), '手入力ボタンで開く');
  // 2点照合
  manual('A-123'); ok(/2つ目/.test($('resHead').textContent), '2点: 1つ目のあと');
  manual('a123'); ok(cls().startsWith('ok') && /^○/.test($('resHead').textContent), '2点: 空白/大小無視でOK（○表示）');
  manual('A-123'); manual('A-124'); ok(cls().includes('ng') && cls().includes('hold'), '2点: NGで停止');
  manual('X'); ok(A.history[0].value === 'A-124', 'NG停止中は手入力も受け付けない');
  d.querySelector('[data-mode=master]').click(); ok(A.state.mode === 'pair', 'NG停止中はモードを変えられない');
  $('result').click(); ok(!cls().includes('hold'), 'タップで再開');
  // 1つ目があるときのモード切替は確認する
  manual('P1'); confirmAns = false; d.querySelector('[data-mode=master]').click(); ok(A.state.mode === 'pair' && A.pairA, '確認でいいえ→切り替えない');
  confirmAns = true; d.querySelector('[data-mode=pair]').click(); ok(A.pairA, '今のモードを押しても何も消えない');
  // マスター照合
  d.querySelector('[data-mode=master]').click(); A.state.master = null;
  manual('MST-1'); ok(A.state.master === 'MST-1', 'マスター登録');
  manual('MST-1'); ok(cls().startsWith('ok'), 'マスター一致OK');
  manual('MST-2'); ok(cls().includes('ng'), 'マスター不一致NG'); $('result').click();
  // 含む: 短い値では一致にしない、向きは「読み取りがマスターを含む」
  $('btnSettings').click(); $('sCompare').value = 'contains'; $('sheetSettings').dispatchEvent(new w.Event('change'));
  ok(/含めば一致/.test($('ruleBadge').textContent), 'ルールの表示: ' + $('ruleBadge').textContent);
  manual('X-MST-1-LOT9'); ok(cls().startsWith('ok'), '含む: 読み取りがマスターを含めばOK');
  A.state.master = 'MST-1-LOT9-XYZ'; manual('MST1'); ok(cls().includes('ng'), '含む: 逆向きは一致にしない'); $('result').click();
  A.state.master = 'MST-1';
  $('sCompare').value = 'exact'; $('sExtract').value = 'split'; $('sSplitChar').value = ','; $('sSplitIndex').value = '1';
  $('sheetSettings').dispatchEvent(new w.Event('change'));
  $('sTest').value = 'mst-1,10,LOT5'; $('sTest').dispatchEvent(new w.Event('input', { bubbles: true }));
  ok(/MST1/.test($('sTestOut').textContent), '設定の試し表示: ' + $('sTestOut').textContent);
  d.querySelector('#sheetSettings [data-close]').click();
  manual('MST-1,10,LOT5'); ok(cls().startsWith('ok'), 'QR中身の1番目でOK');
  $('btnSettings').click(); $('sExtract').value = 'none'; $('sheetSettings').dispatchEvent(new w.Event('change')); d.querySelector('#sheetSettings [data-close]').click();
  // カメラ: 1枚のラベルにQR（一致）とJAN（不一致）が両方映る → OKだけになる
  const frame = async (codes, n = 3, gap = 80) => { for (let i = 0; i < n; i++) { A.onFrame(codes.map(t => ({ text: t[0], format: t[1] }))); await sleep(gap); } };
  await sleep(500);
  const before = A.history.length;
  await frame([['MST-1', 'QRCode'], ['4901234567894', 'EAN13']], 6);
  const added = A.history.slice(0, A.history.length - before);
  ok(added.length === 1 && added[0].result === 'OK', 'マスター: 2コードのラベルで一致の方だけ採用 ' + JSON.stringify(added.map(h => h.result)));
  // 一致しないものだけ → 少し待ってからNG
  await frame([], 8); await frame([['ZZZ-9', 'Code128']], 1, 10);
  ok(!cls().includes('ng'), '1フレームだけではNGにしない');
  await frame([], 12, 80); await frame([['ZZZ-8', 'Code128']], 2, 80);
  ok(!cls().includes('ng'), '確定してすぐにはNGにしない（同じラベルの別コードを待つ）');

  await frame([['ZZZ-9', 'Code128']], 8, 80);
  ok(cls().includes('ng'), '安定して映った不一致はNG ' + cls() + ' ' + $('resHead').textContent + JSON.stringify(A.history.slice(0,2))); 
  const ngCount = A.history.filter(h => h.result === 'NG').length;
  await frame([['ZZZ-9', 'Code128']], 3); ok(A.history.filter(h => h.result === 'NG').length === ngCount, 'NG停止中は記録しない');
  $('result').click();
  // 2点照合: 2コードあるラベルは1つ目にしない
  d.querySelector('[data-mode=pair]').click(); await sleep(500);
  const pos = (cx, cy) => ({ topLeft: { x: cx - 10, y: cy - 10 }, topRight: { x: cx + 10, y: cy - 10 }, bottomLeft: { x: cx - 10, y: cy + 10 }, bottomRight: { x: cx + 10, y: cy + 10 } });
  const framePos = async (codes, n = 3, gap = 80) => { for (let i = 0; i < n; i++) { A.onFrame(codes.map(t => ({ text: t[0], format: t[1], position: t[2] })), 400, 200); await sleep(gap); } };
  await framePos([['4901234567894', 'EAN13', pos(30, 100)], ['QR-AAA', 'QRCode', pos(200, 100)]], 4);
  ok(A.pairA && A.pairA.value === 'QR-AAA', '2点: 枠に2コード→中央に近い方を1つ目に');
  await frame([['QR-AAA', 'QRCode']], 10, 80); ok(A.pairA && /2つ目/.test($('resHead').textContent), '2点: 映り続けた1つ目は2つ目にしない');
  await frame([], 5, 80);
  await frame([['4901234567894', 'EAN13'], ['QR-AAA', 'QRCode']], 4); ok(cls().startsWith('ok'), '2点: 同じ値の2つ目（別のコードと一緒）→一致の方でOK');
  await sleep(1100); await frame([], 12, 80);
  await frame([['SAME', 'QRCode']], 3); ok(A.pairA && A.pairA.value === 'SAME', '2点: 1つ目');
  await frame([['SAME', 'QRCode']], 15, 100); ok(A.pairA && /2つ目/.test($('resHead').textContent), '2点: 映り続けた同じコードは2つ目にしない');
  await frame([], 5, 80);
  await frame([['SAME', 'QRCode']], 3); ok(cls().startsWith('ok'), '2点: いったん外してから同じコード→OK（短い間でも）');
  await sleep(1100);
  // NG解除後、写り続けているコードは読み直さない
  await frame([], 12, 80);
  await frame([['P-A', 'QRCode']], 3); await frame([], 5, 80); await frame([['P-B', 'QRCode']], 8, 80);
  ok(cls().includes('ng'), '2点: 違うコード→NG');
  const nh = A.history.length; $('result').click(); await frame([['P-B', 'QRCode']], 8, 80);
  ok(A.history.length === nh && !A.pairA, 'NG解除後、写り続けたコードは読み直さない');
  // 比べる部分（読み取った値だけから取り出す）
  d.querySelector('[data-mode=master]').click(); await sleep(450);
  $('btnSettings').click(); $('sExtract').value = 'range'; $('sRangeStart').value = '3'; $('sRangeLength').value = '4';
  $('sheetSettings').dispatchEvent(new w.Event('change')); d.querySelector('#sheetSettings [data-close]').click();
  A.state.master = ''; manual('XXABCDYY'); ok(A.state.master === 'ABCD', 'マスターは取り出した部分で登録: ' + A.state.master);
  manual('ZZABCDQQ'); ok(cls().startsWith('ok'), '取り出した部分同士でOK');
  manual('ZZABCEQQ'); ok(cls().includes('ng'), '違えばNG');
  $('btnSettings').click(); ok(!$('sheetSettings').classList.contains('open'), 'NG停止中は設定を開かない');
  $('btnMasterType') && $('btnMasterType').click(); ok(A.state.master === 'ABCD', 'NG停止中はマスターを変えない');
  $('cam').click(); ok(cls().includes('ng'), 'カメラ部分のタップではNGを解除しない');
  $('result').click();
  $('btnSettings').click(); $('sExtract').value = 'none'; $('sheetSettings').dispatchEvent(new w.Event('change')); d.querySelector('#sheetSettings [data-close]').click();
  // リスト照合
  $('btnList').click(); $('listText').value = '品番,名前\nP-1,"クリップ,黒"\nP-2\tクリップ白\nP-3\n\nP-1\nP-10';
  $('lSkipHeader').checked = true; $('lSkipHeader').dispatchEvent(new w.Event('change'));
  $('btnListSave').click(); ok(A.state.list.length === 4 && A.state.mode === 'list', 'リスト4件（見出し・重複除く）');
  manual('p1'); ok(cls().startsWith('ok') && /クリップ,黒/.test($('resSub').textContent), 'リストOK+名前表示');
  manual('P-1'); ok(cls().startsWith('warn'), 'チェック済み警告');
  manual('P-9'); ok(cls().includes('ng'), 'リスト外NG'); $('result').click();
  manual('P-10'); ok(A.state.checked['P-10'] && !A.state.checked['P-1-'], 'P-10 は P-1 と混同しない');
  manual('P-2'); manual('P-3'); ok(/全部そろいました/.test($('resSub').textContent), '全件そろった表示');
  ok(/済,P-1,/.test(w.ScanCore.listToCSV(A.state.list, A.state.checked)), 'リスト状況CSV');
  // リストの貼り付けは閉じても失われない
  $('btnList').click(); $('listText').value = 'Q-1\nQ-2'; d.querySelector('#sheetList [data-close]').click();
  ok(A.state.list.length === 2 && A.state.list[0].code === 'Q-1', '閉じるでもリストを保存');
  // 読取のみ
  d.querySelector('[data-mode=read]').click(); manual('R1'); manual('R2'); manual('R1');
  ok(A.history[0].result === 'DUP', '重複検出');
  // CSV
  const csv = w.ScanCore.toCSV(A.history);
  ok(csv.startsWith('﻿日時,モード,結果') && csv.includes('リスト照合'), 'CSV作成');
  ok(w.ScanCore.toCSV([{ t: 0, mode: 'read', result: 'READ', value: '=CMD()' }]).includes("'=CMD()"), 'CSVの式対策');
  // 保存と、壊れたデータからの起動
  const st = JSON.parse(w.localStorage.getItem('cs_state_v2'));
  ok(st.list.length === 2 && st.mode === 'read', '状態がブラウザに保存');
  await sleep(500); ok(JSON.parse(w.localStorage.getItem('cs_history_v2')).length === A.history.length, '履歴は少し後にまとめて保存');
  manual('<img src=x onerror=alert(1)>'); ok(!$('hist').querySelector('img'), '読み取り値はHTMLとして扱わない');
  // 壊れた保存データで起動しても動く
  const dom2 = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w2) { w2.WebAssembly = WebAssembly; w2.TextDecoder = TextDecoder; w2.TextEncoder = TextEncoder;
      w2.localStorage.setItem('cs_settings_v2', JSON.stringify({ formats: 'QRCode', rules: 5, gap: 'x' }));
      w2.localStorage.setItem('cs_state_v2', '{bad json'); w2.localStorage.setItem('cs_history_v2', JSON.stringify({ a: 1 })); } });
  const errs2 = []; dom2.window.addEventListener('error', (e) => errs2.push(e.message));
  await sleep(1500);
  ok(errs2.length === 0 && Array.isArray(dom2.window.__app.settings.formats) && dom2.window.__app.settings.formats.length > 3, '壊れた保存データでも起動 ' + errs2.join('|'));
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
