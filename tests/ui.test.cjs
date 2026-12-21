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
  for (let i = 0; i < 100 && !/ください|照合|記録|スキャン/.test($('resHead').textContent); i++) await sleep(100);
  ok(errs.length === 0, 'スクリプトエラーなし ' + errs.join(' | '));
  ok(/^1をスキャン/.test($('resHead').textContent), '起動後: ' + $('resHead').textContent);
  ok(!$('camMsg').classList.contains('hidden'), 'カメラが使えない環境でメッセージ: ' + $('camMsgText').textContent);
  const A = w.__app;
  const manual = (v) => { $('manualInput').value = v; $('manual').dispatchEvent(new w.Event('submit', { cancelable: true })); };
  const cls = () => $('result').className;
  // 手入力ボタン
  ok($('manual').classList.contains('hidden'), '手入力欄は最初は閉じている'); $('btnManual').click();
  ok(!$('manual').classList.contains('hidden'), '手入力ボタンで開く');
  // 2点照合
  manual('A-123'); ok(/^2をスキャン/.test($('resHead').textContent), '2点: 1つ目のあと');
  manual('a123'); ok(cls().startsWith('ok') && $('resHead').textContent === 'OK' && $('resHead').classList.contains('big'), '2点: 空白/大小無視でOK（大きなOK表示）');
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
  // ---- カメラ（1フレーム約80ms） ----
  const frame = async (codes, n = 3, gap = 80) => { for (let i = 0; i < n; i++) { A.onFrame(codes.map(t => ({ text: t[0], format: t[1], position: t[2] }))); await sleep(gap); } };
  const pos = (cx, cy) => ({ topLeft: { x: cx - 10, y: cy - 10 }, topRight: { x: cx + 10, y: cy - 10 }, bottomLeft: { x: cx - 10, y: cy + 10 }, bottomRight: { x: cx + 10, y: cy + 10 } });
  const framePos = async (codes, n = 3, gap = 80) => { for (let i = 0; i < n; i++) { A.onFrame(codes.map(t => ({ text: t[0], format: t[1], position: t[2] })), 400, 200); await sleep(gap); } };
  const newHist = (n0) => A.history.slice(0, A.history.length - n0).map(h => [h.result, h.value]);
  const empty = () => frame([], 14, 80); // 何も写さない約1.1秒
  await sleep(600); await empty();
  // マスター: 1枚のラベルにQR（一致）とJAN（不一致）が同時に写る → OKだけ
  let n0 = A.history.length;
  await frame([['MST-1', 'QRCode'], ['4901234567894', 'EAN13']], 12);
  ok(JSON.stringify(newHist(n0)) === '[["OK","MST-1"]]', 'マスター: 2コードのラベルで一致の方だけ採用 ' + JSON.stringify(newHist(n0)));
  await empty();
  // マスター: QRが先、JANが少し遅れて読めた → OKのあとにNGを出さない
  n0 = A.history.length;
  await frame([['MST-1', 'QRCode']], 2); await frame([['MST-1', 'QRCode'], ['4901234567894', 'EAN13']], 14);
  ok(JSON.stringify(newHist(n0)) === '[["OK","MST-1"]]', 'マスター: 遅れて読めた同じラベルのJANでNGにしない ' + JSON.stringify(newHist(n0)));
  await empty();
  // マスター: JANが先、一致するQRが0.4秒遅れて読めた → OK
  n0 = A.history.length;
  await frame([['4901234567894', 'EAN13']], 5); await frame([['4901234567894', 'EAN13'], ['MST-1', 'QRCode']], 10);
  ok(JSON.stringify(newHist(n0)) === '[["OK","MST-1"]]', 'マスター: 一致するコードが遅れて読めてもOK ' + JSON.stringify(newHist(n0)));
  await empty();
  // マスター: 同じコードの品物を続けて読む（約1秒あけて）→ 2回ともOK
  n0 = A.history.length;
  await frame([['MST-1', 'QRCode']], 4); await empty(); await frame([['MST-1', 'QRCode']], 4);
  ok(JSON.stringify(newHist(n0)) === '[["OK","MST-1"],["OK","MST-1"]]', 'マスター: 同じコードの品物を続けて読める ' + JSON.stringify(newHist(n0)));
  await empty();
  // 一致しないものだけ → 少し待ってからNG
  await frame([['ZZZ-9', 'Code128']], 1, 10);
  ok(!cls().includes('ng'), '1フレームだけではNGにしない');
  await empty(); await frame([['ZZZ-8', 'Code128']], 3, 80);
  ok(!cls().includes('ng'), '確定してすぐにはNGにしない（同じラベルの別コードを待つ）');
  await frame([['ZZZ-8', 'Code128']], 6, 80);
  ok(cls().includes('ng'), '安定して映った不一致はNG');
  const ngCount = A.history.filter(h => h.result === 'NG').length;
  await frame([['ZZZ-8', 'Code128']], 3); ok(A.history.filter(h => h.result === 'NG').length === ngCount, 'NG停止中は記録しない');
  $('cam').click(); ok(cls().includes('ng'), 'カメラ部分のタップではNGを解除しない');
  $('tapNote').click(); ok(!cls().includes('ng'), '「確認した・次へ」で解除');
  n0 = A.history.length; await frame([['ZZZ-8', 'Code128']], 10);
  ok(A.history.length === n0, 'NG解除後、写り続けたコードは読み直さない');
  await empty();
  // 2点照合
  d.querySelector('[data-mode=pair]').click(); await sleep(500);
  await framePos([['4901234567894', 'EAN13', pos(30, 100)], ['QR-AAA', 'QRCode', pos(200, 100)]], 7);
  ok(A.pairA && A.pairA.value === 'QR-AAA', '2点: 枠に2コード→中央に近い方を1つ目に');
  await frame([['QR-AAA', 'QRCode'], ['4901234567894', 'EAN13']], 12); ok(A.pairA && /^2をスキャン/.test($('resHead').textContent), '2点: 写り続けた1つ目のラベルは2つ目にしない');
  await empty();
  await frame([['4901234567894', 'EAN13'], ['QR-AAA', 'QRCode']], 6); ok(A.history[0].result === 'OK' && A.history[0].value === 'QR-AAA', '2点: 同じ値の2つ目（別のコードと一緒）→一致の方でOK'); // OKの表示は0.35秒で次の案内に戻るので記録で確かめる
  await sleep(1100); await empty();
  // 2点: 1枚のラベルを写して外しただけでは、自分自身とNGにしない（JANが先に読めた場合）
  n0 = A.history.length;
  await frame([['4901234567894', 'EAN13']], 2); await frame([['4901234567894', 'EAN13'], ['P123,LOT-A', 'QRCode']], 6); await empty(); await empty();
  ok(newHist(n0).length === 0 && A.pairA, '2点: 1枚のラベルだけでは判定しない ' + JSON.stringify(newHist(n0)));
  d.querySelector('[data-mode=read]').click(); d.querySelector('[data-mode=pair]').click(); await sleep(500);
  // 2点: QRを1つ目にしたあと、同じラベルのJANだけが写り続けても2つ目にしない
  await framePos([['P9,LOT', 'QRCode', pos(200, 100)], ['4901234567894', 'EAN13', pos(260, 100)]], 7);
  ok(A.pairA && A.pairA.value === 'P9,LOT', '2点: QRが1つ目');
  n0 = A.history.length; await frame([['4901234567894', 'EAN13']], 25);
  ok(newHist(n0).length === 0, '2点: 1つ目のラベルのJANだけ残っても判定しない ' + JSON.stringify(newHist(n0)));
  d.querySelector('[data-mode=read]').click(); d.querySelector('[data-mode=pair]').click(); await sleep(500); await empty();
  // 2点: 読み取りが一瞬途切れても、同じラベルを2つ目にしない
  await frame([['LBL-1', 'QRCode']], 6); ok(A.pairA && A.pairA.value === 'LBL-1', '2点: 1つ目');
  await frame([], 4, 80); await frame([['LBL-1', 'QRCode']], 6);
  ok(A.pairA && !cls().startsWith('ok'), '2点: 0.3秒の途切れでは2つ目にしない');
  await empty();
  await frame([['LBL-1', 'QRCode']], 4); ok(cls().startsWith('ok'), '2点: いったん外してから同じコード→OK');
  await sleep(1100); await empty();
  // 2点: 2枚のラベルを並べたまま → 1つ目を外せば、残っている2つ目を読む
  await framePos([['SIDE-A', 'QRCode', pos(200, 100)], ['SIDE-B', 'QRCode', pos(380, 100)]], 6);
  ok(A.pairA && A.pairA.value === 'SIDE-A', '2点: 並んだラベルの中央の方が1つ目');
  await frame([['SIDE-B', 'QRCode']], 30);
  ok(!cls().includes('ng') && /枠から出して/.test($('hint').textContent), '2点: 1つ目と並んでいた2つ目は、同じラベルの別コードかもしれないので案内を出す');
  await empty(); await frame([['SIDE-B', 'QRCode']], 12);
  ok(cls().includes('ng'), '2点: 2つ目を写し直せば読む');
  $('tapNote').click(); await empty();
  // 比べる部分（読み取った値だけから取り出す）
  d.querySelector('[data-mode=master]').click(); await sleep(450);
  $('btnSettings').click(); $('sExtract').value = 'range'; $('sRangeStart').value = '3'; $('sRangeLength').value = '4';
  $('sheetSettings').dispatchEvent(new w.Event('change')); d.querySelector('#sheetSettings [data-close]').click();
  A.state.master = ''; manual('XXABCDYY'); ok(A.state.master === 'ABCD', 'マスターは取り出した部分で登録: ' + A.state.master);
  manual('ZZABCDQQ'); ok(cls().startsWith('ok'), '取り出した部分同士でOK');
  manual('ZZABCEQQ'); ok(cls().includes('ng'), '違えばNG');
  $('btnSettings').click(); ok(!$('sheetSettings').classList.contains('open'), 'NG停止中は設定を開かない');
  $('btnMasterType') && $('btnMasterType').click(); ok(A.state.master === 'ABCD', 'NG停止中はマスターを変えない');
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
  confirmAns = false; $('btnList').click(); $('listText').value = ''; d.querySelector('#sheetList [data-close]').click();
  ok(A.state.list.length === 2, '閉じるだけでリストが空になるときは確かめる（いいえ→そのまま）'); confirmAns = true;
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
  ok($('verTag').textContent === 'v6', '版の番号を表示: ' + $('verTag').textContent);
  ok(!$('btnSettings').closest('header') && $('btnMenu').closest('header'), '上は三本線メニューだけ');
  $('btnMenu').click(); ok($('sheetMenu').classList.contains('open'), 'メニューが開く');
  $('btnHist').click(); ok($('sheetHist').classList.contains('open') && !$('sheetMenu').classList.contains('open') && $('hist').querySelectorAll('.h').length > 0, '履歴はメニューから開く');
  d.querySelector('#sheetHist [data-close]').click();
  ok(!$('hist').closest('main'), '履歴は通常の画面に出さない');
  ok($('toolMenu').classList.contains('hidden') && $('btnPause').closest('#toolMenu'), '一時停止などは「…」の中');
  $('btnTools').click(); ok(!$('toolMenu').classList.contains('hidden'), '「…」で開く'); $('btnTools').click(); ok($('toolMenu').classList.contains('hidden'), 'もう一度で閉じる');
  ok($('appTitle').textContent === '記録のみ' && $('btnList').classList.contains('hidden'), '上の名前は今のモード・リスト編集はリスト照合のときだけ');
  d.querySelector('[data-mode=list]').click(); ok($('appTitle').textContent === 'リスト照合' && !$('btnList').classList.contains('hidden'), 'リスト照合ではリスト編集を出す');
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
