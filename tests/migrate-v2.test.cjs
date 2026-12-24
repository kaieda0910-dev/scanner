// v2本番で保存したデータ（リスト・チェック・マスター・履歴・設定）を、今の版がそのまま読めるか。
// 2026-12-25 からリスト照合はないので、リストと「済」は使わずに保存データの中にそのまま残す（前の版に戻せば使える）。
// fixtures/v2-storage.json は v2 の index.html を jsdom で動かして作った localStorage の中身。
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEPS = process.env.DEPS || ROOT;
const jsdom = require(path.join(DEPS, 'node_modules/jsdom'));
const { JSDOM } = jsdom;
const fs = require('fs');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/v2-storage.json'), 'utf8'));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://kaieda0910-dev.github.io/scanner/', pretendToBeVisual: true,
    virtualConsole: new jsdom.VirtualConsole(),
    beforeParse(w) { for (const k in saved) w.localStorage.setItem(k, saved[k]);
      w.WebAssembly = WebAssembly; w.confirm = () => true; w.prompt = () => null; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder; } });
  const w = dom.window, d = w.document, $ = (id) => d.getElementById(id);
  const errs = []; w.addEventListener('error', (e) => errs.push(e.message));
  for (let i = 0; i < 100 && !/ください|照合|記録|読み取/.test($('resHead').textContent); i++) await sleep(100);
  const A = w.__app;
  ok(errs.length === 0, 'スクリプトエラーなし ' + errs.join(' | '));
  ok(A.state.mode === 'pair' && d.querySelectorAll('#modes [data-mode]').length === 2, '前にリスト照合で終えていたら1:1照合で開く: ' + A.state.mode);
  ok(A.state.master === 'MST-9', 'マスターを引き継ぐ');
  ok(A.history.length === JSON.parse(saved.cs_history_v2).length && A.history[0].value === 'J222', '履歴を引き継ぐ: ' + A.history.length);
  $('btnSettings').click();
  ok($('sCompare').value === 'contains', '照合ルール（含む）を引き継ぐ');
  ok(parseFloat($('sNextDelay').value) === 1.5, '次へ進むまでの秒数を引き継ぐ');
  d.querySelector('#sheetSettings [data-close]').click();
  const manual = (v) => { $('manualInput').value = v; $('manual').dispatchEvent(new w.Event('submit', { cancelable: true })); };
  manual('J111'); manual('J111'); ok(/^ok/.test($('result').className), '1:1照合で照合できる');
  d.querySelector('[data-mode=master]').click(); await sleep(450); manual('X-MST-9'); ok(/^ok/.test($('result').className), '引き継いだマスター（含む）で1:n照合できる');
  await sleep(1200);
  const st = JSON.parse(w.localStorage.getItem('cs_state_v2')), old = JSON.parse(saved.cs_state_v2);
  ok(st.master === 'MST-9' && st.mode === 'master', '保存し直してもマスターは消えない');
  ok(JSON.stringify(st.list) === JSON.stringify(old.list) && JSON.stringify(st.checked) === JSON.stringify(old.checked), '前のリストと「済」は保存データの中にそのまま残る（前の版に戻せば使える）');
  console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
})();
