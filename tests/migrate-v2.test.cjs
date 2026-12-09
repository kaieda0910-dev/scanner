// v2本番で保存したデータ（リスト・チェック・マスター・履歴・設定）を、今の版がそのまま読めるか。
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
  ok(A.state.mode === 'list', 'モード（リスト照合）を引き継ぐ: ' + A.state.mode);
  ok(A.state.master === 'MST-9', 'マスターを引き継ぐ');
  ok(A.state.list.length === 3 && A.state.list[0].code === 'J111' && A.state.list[1].label === 'クリップ白', 'リストを引き継ぐ');
  ok(!!A.state.checked.J222 && !A.state.checked.J111, '済チェックを引き継ぐ');
  ok(A.history.length === JSON.parse(saved.cs_history_v2).length && A.history[0].value === 'J222', '履歴を引き継ぐ: ' + A.history.length);
  $('btnSettings').click();
  ok($('sCompare').value === 'contains', '照合ルール（含む）を引き継ぐ');
  ok(parseFloat($('sNextDelay').value) === 1.5, '次へ進むまでの秒数を引き継ぐ');
  d.querySelector('#sheetSettings [data-close]').click();
  const manual = (v) => { $('manualInput').value = v; $('manual').dispatchEvent(new w.Event('submit', { cancelable: true })); };
  manual('J111'); ok(/^ok/.test($('result').className), '引き継いだリストで照合できる');
  ok(!!A.state.checked.J111 && !!A.state.checked.J222, '照合後も前の済チェックが残る');
  await sleep(1200);
  const st = JSON.parse(w.localStorage.getItem('cs_state_v2'));
  ok(st.list.length === 3 && st.master === 'MST-9', '保存し直しても消えない');
  console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
})();
