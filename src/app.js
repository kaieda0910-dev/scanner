(function(){
'use strict';
var APP_VERSION = '__VERSION__';
var APP_LABEL = 'v6'; // 利用者に見せる版の名前
var WASM_B64 = '__WASM_B64__';
var C = window.ScanCore;
var $ = function(id){ return document.getElementById(id); };

/* ---------- 保存 ---------- */
function own(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
var UA = navigator.userAgent || '';
var IS_IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
var IS_ANDROID = /Android/i.test(UA);
var IN_LINE = /\bLine\/\d/i.test(UA);
// LINE・Facebook・Instagram・WeChat・カカオトーク・TikTokなど、アプリの中のブラウザ
var IN_APP = IN_LINE || /FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|KAKAOTALK|musical_ly|BytedanceWebview|YJApp/i.test(UA)
  || (/; wv\)/.test(UA) && !/DuckDuckGo/i.test(UA))
  || (IS_IOS && !/Safari\//.test(UA) && !/CriOS|FxiOS|EdgiOS/.test(UA) && !isStandalone()); // ホーム画面から開いたiPhoneはSafariの文字がない
// ブラウザの種類（ホーム画面に追加する手順が違う）
var BROWSER = /SamsungBrowser/.test(UA) ? 'samsung' : /Firefox|FxiOS/.test(UA) ? 'firefox' : /CriOS/.test(UA) ? 'crios' : /EdgA|EdgiOS/.test(UA) ? 'edge' : 'default';
function isStandalone(){ return !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)); }
var LS = { settings:'cs_settings_v2', state:'cs_state_v2', hist:'cs_history_v2' };
function load(k, d){ try{ var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } }
function isQuota(e){ return e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014); }
function save(k, v){
  try{ localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch(e){
    // 履歴の保存で容量いっぱいなら、古い履歴を半分消してもう一度（ほかの保存では履歴を消さない）
    if (isQuota(e) && (k === LS.hist || k === LS.state) && history.length > 50){
      history.length = Math.floor(history.length / 2);
      try{ localStorage.setItem(LS.hist, JSON.stringify(history)); }catch(e2){}
      toast('保存容量がいっぱいなので、古い履歴を消しました');
      try{ localStorage.setItem(k, JSON.stringify(k === LS.hist ? history : v)); return true; }catch(e3){}
    }
    toast(k === LS.state ? 'リストが大きすぎて保存できませんでした。件数を減らしてください' : '保存できませんでした');
    return false;
  }
}

var FORMATS = [
  ['QRCode','QRコード'],['MicroQRCode','マイクロQR'],['EAN13','JAN/EAN-13'],['EAN8','JAN/EAN-8'],
  ['UPCA','UPC-A'],['UPCE','UPC-E'],['Code128','Code128'],['Code39Std','Code39'],
  ['ITF','ITF-14（集合包装）'],['Codabar','NW-7（Codabar）'],['DataMatrix','データマトリックス'],['PDF417','PDF417'],
  ['Code93','Code93'],['DataBar','GS1 DataBar'],['Aztec','Aztec']
];
var DEFAULT_SETTINGS = {
  rules: C.withDefaults({}),
  holdNG: true, nextDelay: 0.3, gap: 0.4, pairTimeout: 30, sound: true, vibrate: true, wake: true,
  formats: ['QRCode','MicroQRCode','EAN13','EAN8','UPCA','UPCE','Code128','Code39Std','ITF','Codabar','DataMatrix']
};
var history = load(LS.hist, []);
if (!Array.isArray(history)) history = [];
history = history.filter(function(h){ return h && typeof h.value === 'string' && typeof h.t === 'number'; });
var settings = C.sanitizeSettings(load(LS.settings, {}), DEFAULT_SETTINGS);
// 読み取りを速くした版（2026-12-21）: 前の最初の値（OKのあと1秒・同じコードの間隔0.8秒）のまま保存されていたら、新しい最初の値にする。自分で変えた値はそのまま
(function(){ var key = LS.settings + '_speed1'; try{ if (localStorage.getItem(key)) return; }catch(e){ return; }
  var raw = load(LS.settings, null), changed = false;
  if (raw && typeof raw === 'object'){
    if (+raw.nextDelay === 1){ settings.nextDelay = DEFAULT_SETTINGS.nextDelay; changed = true; }
    if (+raw.gap === 0.8){ settings.gap = DEFAULT_SETTINGS.gap; changed = true; }
  }
  if (changed) save(LS.settings, settings);
  try{ localStorage.setItem(key, '1'); }catch(e){}
})();
var stLoaded = load(LS.state, {}) || {};
var state = {
  mode: ['pair','master','list','read'].indexOf(stLoaded.mode) >= 0 ? stLoaded.mode : 'pair',
  master: typeof stLoaded.master === 'string' ? stLoaded.master : null,
  list: C.sanitizeList(stLoaded.list),
  checked: (function(c){ var o = Object.create(null); if (c && typeof c === 'object') for (var k in c) if (own(c, k) && isFinite(+c[k]) && +c[k] > 0) o[k] = +c[k]; return o; })(stLoaded.checked),
  camOn: !!stLoaded.camOn, deviceId: typeof stLoaded.deviceId === 'string' ? stLoaded.deviceId : null,
  autoPicked: !!stLoaded.autoPicked, zoom: +stLoaded.zoom || 1, torch: !!stLoaded.torch,
  helpSeen: (function(h){ var o = {}; if (h && typeof h === 'object') ['pair','master','list','read'].forEach(function(k){ if (h[k] === true) o[k] = true; }); return o; })(stLoaded.helpSeen),
  showManual: !!stLoaded.showManual, homeTipShown: !!stLoaded.homeTipShown, installBarClosed: !!stLoaded.installBarClosed
};
function saveState(){ save(LS.state, state); }
function saveSettings(){ save(LS.settings, settings); }

/* 一時状態（保存しない） */
var pairA = null;          // {value, format, at, cleared}
var nextIsMaster = false;
var listAddMode = false;
var holding = false;       // NGで停止中
var busyUntil = 0;         // 結果表示中は判定しない
var scanGen = 0;           // モード変更などで増やし、古い読み取り結果を捨てる
var tracker = new C.Tracker(settings.gap*1000);

/* ---------- 画面: 結果 ---------- */
function setResult(kind, head, sub, hold){
  var r = $('result');
  r.className = kind + (hold ? ' hold' : '');
  $('btnResLink').classList.add('hidden');
  $('resHead').textContent = head;
  $('resHead').className = 'head' + (head === 'OK' || head === 'NG' ? ' big' : ''); // OK・NGだけ特大の文字
  $('resSub').textContent = sub || '';
}
var flashTimer = null;
function flash(kind, text, ms){
  var f = $('flash'), e = $('edge');
  f.className = 'show ' + kind; f.textContent = text;
  e.className = (kind==='ok'||kind==='ng'||kind==='warn') ? kind : '';
  clearTimeout(flashTimer);
  if (ms !== 0) flashTimer = setTimeout(function(){ f.className=''; e.className=''; }, ms || 700);
  if (lastTake) boxMarks[lastTake] = { kind: kind, until: ms === 0 ? Infinity : Date.now() + (ms || 700) }; // カメラで読んだコードの枠も同じ色にする
}
function clearFlash(){ clearTimeout(flashTimer); $('flash').className=''; $('edge').className=''; for (var t in boxMarks) boxMarks[t].until = 0; }
var toastTimer=null;
function toast(msg, ms){ var t=$('toast'); t.textContent=msg; t.className='show'; clearTimeout(toastTimer); toastTimer=setTimeout(function(){t.className='';}, ms||2400); }
var hintTimer=null, hintAt=0;
function hint(msg){
  var now = Date.now(); if ($('hint').textContent === msg && now - hintAt < 1500) return;
  hintAt = now; $('hint').textContent = msg; $('hint').className = 'show';
  clearTimeout(hintTimer); hintTimer = setTimeout(function(){ $('hint').className=''; }, 2000);
}
function ruleText(){
  var r = settings.rules, d = C.DEFAULT_RULES, p = [];
  if (r.compare==='contains') p.push('含めば一致'); if (r.compare==='prefix') p.push('先頭が合えば一致');
  if (r.extract==='split') p.push('「'+r.splitChar+'」で分けた'+r.splitIndex+'番目だけ');
  if (r.extract==='range') p.push(r.rangeStart+'文字目から'+(r.rangeLength?r.rangeLength+'文字':'最後まで'));
  if (r.ignoreZeros) p.push('先頭の0は無視');
  if (r.ignoreSpaces!==d.ignoreSpaces) p.push('空白・ハイフンも比べる');
  if (r.ignoreCase!==d.ignoreCase) p.push('大文字小文字を区別');
  return p.length ? '比べ方: ' + p.join('・') : '';
}
function renderRuleBadge(){ $('ruleBadge').textContent = state.mode==='read' ? '' : ruleText(); }

/* ---------- 音・振動 ---------- */
var actx = null;
function unlockAudio(){
  try{
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    if (!actx){ var AC = window.AudioContext || window.webkitAudioContext; if (AC){ actx = new AC(); actx.onstatechange = updateMute; } }
    if (actx && actx.state !== 'running') actx.resume().then(updateMute, updateMute);
    // 無音を鳴らしてiPhoneの音声を有効にする
    if (actx){ var b = actx.createBuffer(1,1,22050), s = actx.createBufferSource(); s.buffer = b; s.connect(actx.destination); s.start(0); }
  }catch(e){}
  updateMute();
}
function updateMute(){ $('muteTag').className = (settings.sound && (!actx || actx.state !== 'running')) ? 'show' : ''; }
function tone(freq, start, dur, type){
  var o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  var t = actx.currentTime + start;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t+0.01);
  g.gain.setValueAtTime(0.6, t+dur-0.03); g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
  o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t+dur+0.02);
}
function feedback(kind){
  if (settings.sound && actx){
    try{
      if (actx.state !== 'running') actx.resume();
      if (kind==='OK'){ tone(1320,0,0.09); tone(1760,0.11,0.14); }
      else if (kind==='NG'){ tone(240,0,0.25,'square'); tone(190,0.3,0.25,'square'); tone(240,0.6,0.35,'square'); }
      else if (kind==='WARN'){ tone(660,0,0.12,'triangle'); tone(660,0.17,0.12,'triangle'); }
      else { tone(1000,0,0.06); }
    }catch(e){}
  }
  if (settings.vibrate){
    var pat = kind==='NG' ? [250,100,250,100,400] : kind==='WARN' ? [80,60,80] : [50];
    if (navigator.vibrate) { try{ navigator.vibrate(pat); }catch(e){} }
    else { // iPhone（iOS 18以降）の軽い振動。対応していない機種では何も起きない
      try{ var n = kind==='NG' ? 3 : kind==='WARN' ? 2 : 1;
        for (var i=0;i<n;i++) setTimeout(function(){ $('haptic').click(); }, i*150); }catch(e){}
    }
  }
}

/* ---------- 履歴 ---------- */
var HIST_MAX = 3000;
function cut(v){ v = String(v==null?'':v); return v.length > 512 ? v.slice(0,512) : v; }
function addHist(rec){
  rec.t = Date.now(); rec.mode = state.mode; rec.value = cut(rec.value); if (rec.ref) rec.ref = cut(rec.ref);
  history.unshift(rec);
  if (history.length > HIST_MAX) history.length = HIST_MAX;
  saveHistSoon();
  renderHist();
}
// 履歴の保存は少しまとめて行う（連続で読むときに重くならないように）。画面を離れるときは必ず保存。
var histTimer = 0;
function saveHistSoon(){ if (!histTimer) histTimer = setTimeout(flushHist, 400); }
function flushHist(){ if (histTimer){ clearTimeout(histTimer); histTimer = 0; } save(LS.hist, history); }
window.addEventListener('pagehide', flushHist);
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function renderHist(){
  var box = $('hist');
  var items = history.slice(0, 60);
  var near = history.length >= HIST_MAX*0.8;
  $('histHead').classList.toggle('warnfull', near);
  $('histTitle').textContent = '履歴 ' + history.length + '件';
  $('histCount').textContent = history.length + '件' + (near ? '・保存を' : '');
  $('histCount').classList.toggle('warnfull', near);
  $('histNear').classList.toggle('hidden', !near);
  var tc = todayCounts(state.mode);
  $('histToday').innerHTML = state.mode === 'read'
    ? '<div><b>'+tc.all+'</b><span>今日の読み取り</span></div><div class="c-warn"><b>'+tc.DUP+'</b><span>今日の重複</span></div>'
    : state.mode === 'list' ? '' : '<div class="c-ok"><b>'+tc.OK+'</b><span>今日のOK</span></div><div class="c-ng"><b>'+tc.NG+'</b><span>今日のNG</span></div>';
  if (!items.length){
    var help = { pair:'例: 製品ラベルと箱のラベルを続けて読む', master:'例: 見本のラベルを読んでから、品物を順に読む', list:'例: 入荷・棚卸しで、リストの品物をチェック', read:'読んだコードを記録して、CSVで送れます' };
    box.innerHTML = '<div class="empty-h">まだ記録はありません</div><div class="modehelp"><p>'+esc(help[state.mode]||'')+'</p></div>'; return; }
  box.innerHTML = items.map(function(h){
    var d = new Date(h.t), tm = ('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)+':'+('0'+d.getSeconds()).slice(-2);
    var extra = h.ref ? ' <span class="tm">⇔ '+esc(shortv(h.ref))+'</span>' : (h.note ? ' <span class="tm">'+esc(h.note)+'</span>' : '');
    return '<div class="h"><span class="b '+esc(h.result)+'">'+esc(C.RESULT_LABEL[h.result]||h.result)+'</span><span class="v">'+esc(shortv(h.value))+extra+'</span><span class="tm">'+tm+'</span></div>';
  }).join('');
}

/* ---------- モード別パネル ---------- */
function shortv(v){ v = String(v||''); return v.length > 60 ? v.slice(0,60)+'…' : v; }
function startOfToday(){ var s = new Date(); s.setHours(0,0,0,0); return s.getTime(); }
function todayCounts(mode){
  var st = startOfToday(), c = {OK:0,NG:0,DUP:0,all:0};
  for (var i=0;i<history.length;i++){ var h=history[i]; if (h.t < st) break; if (h.mode!==mode) continue;
    c.all++; if (c[h.result] !== undefined) c[h.result]++; }
  return c;
}
function fmtLabel(f){ if (!f) return ''; for (var i=0;i<FORMATS.length;i++) if (FORMATS[i][0]===f) return FORMATS[i][1]; return f; }
/* f は、そのモードの途中の状態（2点照合の1、マスターの読み直し、リストのスキャン追加）。となりのモードの見本を出すときは空 */
function panelHtml(m, f){
  var html = '', pairA = f.pairA || null, nextIsMaster = !!f.nextIsMaster, listAddMode = !!f.listAddMode;
  if (m === 'pair'){
    html = '<div class="slots">'+
      '<div class="slot '+(pairA?'':'next')+'"><div class="lab"><span class="num">1</span><span>'+(pairA?esc(fmtLabel(pairA.format)):'')+'</span></div><div class="val '+(pairA?'':'empty')+'">'+(pairA?esc(shortv(pairA.value)):'—')+'</div></div>'+
      '<div class="slot '+(pairA?'next':'')+'"><div class="lab"><span class="num">2</span>'+(pairA?'<button class="sbtn" id="btnPairReset">取消</button>':'')+'</div><div class="val empty">'+'—'+'</div></div></div>';
  } else if (m === 'master'){
    html = '<div class="slots"><div class="slot wide '+(nextIsMaster||!state.master?'next':'')+'"><div class="lab"><span>マスター（基準）</span><span style="display:flex;gap:6px"><button class="sbtn" id="btnMasterScan">'+(nextIsMaster?'やめる':'読んで変更')+'</button><button class="sbtn" id="btnMasterType">入力</button></span></div>'+
      '<div class="val '+(state.master&&!nextIsMaster?'':'empty')+'">'+(nextIsMaster?'次に読んだコードがマスターになります':state.master?esc(shortv(state.master)):'最初に読んだコードがマスターになります')+'</div></div></div>';
  } else if (m === 'list'){
    var total = state.list.length, done = Object.keys(state.checked).length;
    if (listAddMode) html = '<div class="slot wide next"><div class="lab"><span>スキャンで追加中（'+total+'件）</span><button class="sbtn" id="btnAddEnd">追加を終わる</button></div><div class="val empty">読み取ったコードをリストに足していきます</div></div>';
    else if (!total) html = '';
    else html = '<div class="counts"><div class="c-ok"><b>'+done+' / '+total+'</b><span>チェック済み</span></div><div class="c-warn"><b>'+(total-done)+'</b><span>残り</span></div><div><button class="sbtn" id="btnShowList">残りを見る</button></div></div>';
  }
  return html;
}
function curF(){ return { pairA:pairA, nextIsMaster:nextIsMaster, listAddMode:listAddMode }; }
function renderPanel(){
  var p = $('panel');
  p.innerHTML = panelHtml(state.mode, curF());
  var b;
  if ((b=$('btnPairReset'))) b.onclick = function(){ pairA=null; renderPanel(); idleMessage(); };
  if ((b=$('btnMasterScan'))) b.onclick = function(){ if (holding){ toast('NGを確認してから変更してください'); return; } nextIsMaster=!nextIsMaster; busyUntil = Date.now()+300; renderPanel(); idleMessage(); };
  if ((b=$('btnMasterType'))) b.onclick = function(){ if (holding){ toast('NGを確認してから変更してください'); return; } var v = prompt('マスターの値を入力', state.master||''); if (v!==null && C.clean(v)){ setMaster(C.clean(v), '手入力'); } };
  if ((b=$('btnShowList'))) b.onclick = openList;
  if ((b=$('btnAddEnd'))) b.onclick = function(){ listAddMode=false; renderPanel(); idleMessage(); };
}
function idleMessage(){
  if (holding){ renderRuleBadge(); return; } // NGで止まっている間は、NGの表示と「確認して次へ」を消さない
  var t = idleText(state.mode, curF());
  setResult('info', t[0], t[1]);
  if (!stream && !$('camMsg').classList.contains('hidden') && !$('btnStart').classList.contains('hidden')) $('resSub').textContent = '上の「'+$('btnStart').textContent+'」を押してください';
  renderRuleBadge();
}
function idleText(m, f){
  var pairA = f.pairA, nextIsMaster = f.nextIsMaster, listAddMode = f.listAddMode;
  if (m==='pair') return [pairA ? '2をスキャン' : '1をスキャン', ''];
  if (m==='master') return [state.master && !nextIsMaster ? 'コードをスキャン' : 'マスターをスキャン', state.master && !nextIsMaster ? 'マスターと同じか確認します' : '基準にするコードを1つ読みます'];
  if (m==='list') return [listAddMode ? '追加するコードをスキャン' : state.list.length ? 'コードをスキャン' : 'まず一覧を登録します', listAddMode ? 'リストに足していきます' : state.list.length ? '登録した'+state.list.length+'件にあるか確認します' : '「≡」→「照合リストを編集」で品番を貼り付けます'];
  return ['スキャンして記録','照合はしません。同じ日の2回目は「重複」'];
}
var MODE_NAME = { pair:'1:1照合', master:'1:n照合', list:'リスト照合', read:'記録のみ' };
/* 使い方（各モードを初めて開いたときに1回だけ出す。メニューの「使い方」からいつでも見られる） */
var HELP = {
  pair:   { what:'2つのコードが同じかを確かめます。', how:['「1」のコードを読む','「2」のコードを読む','同じならOK、違えばNG'], ex:'例: 製品のラベルと、箱のラベル' },
  master: { what:'見本（マスター）を1つ決めて、続けて読む品物が見本と同じかを確かめます。', how:['見本のコードを読む（最初の1回）','品物のコードを次々に読む','見本と同じならOK、違えばNG'], ex:'例: 同じ品番の品物を何十個も検品するとき' },
  list:   { what:'品番の一覧を先に登録しておき、読んだ品物が一覧にあるかを確かめて「済」にしていきます。', how:['「≡」→「照合リストを編集」で一覧を登録（Excelの表を貼り付けできます）','品物のコードを次々に読む','一覧にあれば「済」、なければNG。残りの数が出ます'], ex:'例: 入荷・出荷・棚卸しで、全部そろったかを見るとき' },
  read:   { what:'照合はせず、読んだコードを記録するだけです。', how:['コードを次々に読む','同じ日に2回読むと「重複」と出ます','「≡」→「履歴」からCSVで送れます'], ex:'例: 数を数える、記録を残す' }
};
function helpHtml(m){ var h = HELP[m]; return '<div class="help"><h3>'+esc(MODE_NAME[m])+'</h3><p>'+esc(h.what)+'</p><ol>'+h.how.map(function(x){ return '<li>'+esc(x)+'</li>'; }).join('')+'</ol><div class="ex">'+esc(h.ex)+'</div></div>'; }
function showHelp(m){
  $('helpTitle').textContent = m ? 'このモードの使い方' : '使い方';
  $('helpBody').innerHTML = m ? helpHtml(m) : ['pair','master','list','read'].map(helpHtml).join('');
  $('helpOkRow').classList.toggle('hidden', !m);
  openSheet('sheetHelp');
}
function firstHelp(m){ if (state.helpSeen[m] || holding || sheetOpen()) return; state.helpSeen[m] = true; saveState(); showHelp(m); }
/* 切り替えてよいか（NGで止まっている、読みかけ・追加の途中なら聞く） */
function canSwitch(m){
  if (holding){ toast('NGを確認してから切り替えてください'); return false; }
  if (m === state.mode) return false;
  if (pairA && !confirm('1を読み取り済みです。取り消して切り替えますか？')) return false;
  if (listAddMode && !confirm('スキャン追加をやめて切り替えますか？')) return false;
  return true;
}
function setMode(m, force){
  if (!force && !canSwitch(m)) return;
  state.mode = m; saveState();
  pairA = null; nextIsMaster = false; listAddMode = false;
  scanGen++; tracker.reset(); label = null; busyUntil = Date.now() + 400;
  Array.prototype.forEach.call($('modes').children, function(b){ var on = b.dataset.mode===m; b.className = on ? 'on' : ''; b.setAttribute('aria-current', on ? 'page' : 'false'); });
  $('btnList').classList.toggle('hidden', m !== 'list'); // リスト編集はリスト照合のときだけ
  $('appTitle').textContent = MODE_NAME[m] || '照合スキャナー'; // iPhoneのアプリのように、今の画面名を大きく出す
  renderHist();
  renderPanel(); idleMessage(); clearFlash();
  firstHelp(m);
}
function setMaster(v, how){
  state.master = cut(v); nextIsMaster = false; saveState();
  addHist({result:'INFO', value:v, note:'マスター登録'+(how?'（'+how+'）':'')});
  renderPanel();
  setResult('info','マスターを登録しました', v); renderRuleBadge();
  flash('info','登録',600); feedback('INFO');
}

/* ---------- 判定（1つの値） ---------- */
function onCode(value, format, raw){
  lastActive = Date.now();
  value = C.clean(value);
  if (!value || holding) return;
  var now = Date.now(), m = state.mode, rules = settings.rules;
  if (m === 'pair'){
    if (!pairA){
      pairA = {value:value, raw:raw||value, format:format, at:now, cleared:!raw};
      renderPanel();
      setResult('info','2をスキャン','1: '+shortv(value));
      flash('info','1',500); feedback('INFO');
      busyUntil = now + 300;
      return;
    }
    var ok = C.matches(pairA.value, value, rules, true);
    addHist({result: ok?'OK':'NG', value:value, ref:pairA.value, format:format});
    judge(ok, '1: '+shortv(pairA.value)+'\n2: '+shortv(value));
    pairA = null; renderPanel();
    if (ok){
      var d = Math.max(0, +settings.nextDelay||0)*1000;
      busyUntil = now + Math.max(d, 300);
      setTimeout(function(){ if (!holding && state.mode==='pair' && !pairA) setResult('info','1をスキャン','前回: OK '+shortv(value)); }, d+50);
    }
    return;
  }
  if (m === 'master'){
    if (nextIsMaster || !state.master){ setMaster(C.refForm(value, rules) || value); busyUntil = now + 400; return; }
    var ok2 = C.matches(state.master, value, rules, false);
    addHist({result: ok2?'OK':'NG', value:value, ref:state.master, format:format});
    judge(ok2, '読み取り: '+shortv(value)+'\nマスター: '+shortv(state.master));
    renderPanel(); busyUntil = now + 300;
    return;
  }
  if (m === 'list'){
    if (listAddMode){
      if (C.findInList(state.list, value, rules) >= 0){ setResult('warn','登録済みです', value); flash('warn','登録済',600); feedback('WARN'); }
      else { state.list.push({code:cut(C.refForm(value, rules) || value),label:''}); saveState(); setResult('info','リストに追加しました', value+'（'+state.list.length+'件）'); flash('info','追加',500); feedback('INFO'); }
      renderPanel(); busyUntil = now + 400; return;
    }
    if (!state.list.length){ setResult('warn','リストが空です','右上の「≡」→「照合リストを編集」から登録してください'); feedback('WARN'); return; }
    var idx = C.findInList(state.list, value, rules, function(i){ return own(state.checked, state.list[i].code); });
    if (idx < 0){
      addHist({result:'NG', value:value, format:format, note:'リストにない'});
      judge(false, 'リストにありません: '+shortv(value));
    } else {
      var item = state.list[idx], key = item.code, label = item.label ? '（'+item.label+'）' : '';
      if (own(state.checked,key)){
        addHist({result:'DONE', value:value, ref:key, format:format, note:'チェック済み'});
        setResult('warn','チェック済みです', key+label+'\n'+C.fmtTime(state.checked[key])+' に確認');
        flash('warn','済',800); feedback('WARN');
      } else {
        state.checked[key] = Date.now(); saveState();
        addHist({result:'OK', value:value, ref:key, format:format, note:item.label||''});
        var done = Object.keys(state.checked).length;
        judge(true, key+label+'\n'+done+' / '+state.list.length+' 件'+(done===state.list.length?'  全部そろいました':''));
      }
    }
    renderPanel(); busyUntil = now + 300;
    return;
  }
  // 読取のみ（同じ日の重複を知らせる）
  var st = startOfToday(), nv = C.normalize(value, rules), dup = false;
  for (var i=0;i<history.length;i++){ var h = history[i]; if (h.t < st) break;
    if (h.mode==='read' && (h.result==='READ'||h.result==='DUP') && C.normalize(h.value, rules)===nv){ dup = true; break; } }
  addHist({result: dup?'DUP':'READ', value:value, format:format});
  if (dup){ setResult('warn','重複', value+'\n今日すでに読み取りました'); flash('warn','重複',700); feedback('WARN'); }
  else { setResult('info','読み取りました', value+(format?'  ['+fmtLabel(format)+']':'')); flash('info','読取',400); feedback('INFO'); }
  lastLink = C.linkInfo(value); $('btnResLink').classList.toggle('hidden', !lastLink);
  renderPanel(); busyUntil = now + 300;
  if (lastLink && !dup && format && !sheetOpen()) askLink(lastLink); // 手入力・外付けリーダーは入力を止めないよう、ボタンだけ出す
}
/* リンク（URLのQR）: 記録してから、行き先を見せて開くか聞く */
var lastLink = null, linkShown = null, linkArmAt = 0;
function askLink(li){
  linkShown = li;
  $('linkHost').textContent = li.site || li.host;
  $('linkSub').textContent = li.host !== li.site ? li.host : '';
  $('linkHref').textContent = li.href;
  $('linkWarn').innerHTML = li.warn.map(function(w){ return '<li>'+esc(w)+'</li>'; }).join('');
  $('linkWarn').classList.toggle('hidden', !li.warn.length);
  // 注意があるときは「開かない」を目立たせる。出てすぐの誤タップでは開かない
  $('btnLinkOpen').className = li.warn.length ? '' : 'pri';
  $('btnLinkNo').className = li.warn.length ? 'pri' : '';
  linkArmAt = Date.now() + 800;
  openSheet('sheetLink');
}
$('btnLinkOpen').onclick = function(){
  if (Date.now() < linkArmAt) return;
  var li = linkShown; closeSheets(); if (!li) return;
  // noopener: 開いた先からこのアプリを操作させない。noreferrer: どこから来たかを送らない
  var a = document.createElement('a'); a.href = li.href; a.target = '_blank'; a.rel = 'noopener noreferrer';
  document.body.appendChild(a); a.click(); a.remove();
};
$('btnLinkCopy').onclick = function(){ if (linkShown) copyText(linkShown.href, 'リンクをコピーしました'); };
$('btnResLink').onclick = function(e){ e.stopPropagation(); if (lastLink) askLink(lastLink); };
function judge(ok, sub){
  if (ok){ setResult('ok','OK', sub || '一致'); flash('ok','OK',900); feedback('OK'); }
  else {
    feedback('NG'); lastNGsound = Date.now();
    if (settings.holdNG){ holding = true; setResult('ng','NG', sub || '不一致', true); flash('ng','NG',0); }
    else { setResult('ng','NG', sub || '不一致'); flash('ng','NG',1500); }
  }
}
var lastNGsound = 0;
function releaseHold(){
  holding = false; clearFlash(); $('result').classList.remove('hold');
  // いま写っているコードは処理済みにする（枠から外すまで読み直さない）
  scanGen++; tracker.acceptAll(); busyUntil = Date.now() + 500; idleMessage();
  hint('次の品物へ');
  if (state.showManual) $('manualInput').focus(); // 外付けリーダーの入力を続けられるように
}
$('result').addEventListener('click', function(){ unlockAudio(); if (holding) releaseHold(); });

/* ---------- カメラ映像からの判定（複数コード・安定化） ---------- */
// 1枚のラベルにコードが複数あるとき（QRとJANなど）、少し待ってから決める
var PICK_SETTLE = 120;  // どれを読むか選ぶ前に待つ時間
var NG_SETTLE = 500;    // 不一致と決める前に、同じラベルの一致するコードが見えるのを待つ時間
var SETTLE_MAX = 1200;  // 待つのはここまで
var LABEL_GONE = 600;  // 2点照合で判定したラベルは、これだけ写らなくなるまで読み直さない
var label = null;       // 最後に判定したラベル {texts: そのラベルで見えたコード, last: 最後に見えた時刻}
function onFrame(results, gen, w, h){
  if (gen !== scanGen) return;
  var now = Date.now();
  var present = tracker.frame(results, now);
  var m = state.mode, rules = settings.rules;
  // 判定したラベルが写っている間に出てきたコード、少し途切れて戻ってきた同じコードは、同じラベルのものとして読まない
  var inView = false;
  if (label){
    inView = results.some(function(r){ return label.texts[r.text]; });
    if (inView) label.last = now;
    else if (now - label.last > (m === 'pair' ? LABEL_GONE : tracker.gapMs)) label = null; // マスター・リストは同じコードの次の品物をすぐ読めるように
  }
  if (label) present.forEach(function(p){
    if (!p.accepted && (inView || label.texts[p.text])){ tracker.accept(p.text); p.accepted = true; label.texts[p.text] = 1; }
  });
  var fresh = present.filter(function(p){ return !p.accepted; });
  var acceptAll = function(){ present.forEach(function(p){ tracker.accept(p.text); }); };
  if (holding){
    // NGで止まっている間に、別の品物のコードを読んだらもう一度知らせる
    if (fresh.length && now - lastNGsound > 1800){ lastNGsound = now; feedback('NG'); hint('NG・確認して次へ'); }
    return;
  }
  if (m === 'pair' && pairA && !pairA.cleared){
    // 1つ目のコードが枠から外れたら、2つ目を受け付ける
    if (now - tracker.lastSeenOf(pairA.raw) >= Math.max(tracker.gapMs, 300)){
      // 1つ目のラベルの他のコード（JANなど）はそのまま読まない。それ以外はもう一度読めるようにする
      var sib = label ? label.texts : {};
      present.forEach(function(p){ if (!sib[p.text]) tracker.forget(p.text); });
      tracker.forget(pairA.raw);
      pairA.cleared = true; pairA.clearedAt = now; label = null;
      return;
    }
    if (now - pairA.at > 2000 && fresh.length) hint('1を外して、2を写す');
  }
  if (m === 'pair' && pairA && pairA.cleared && !fresh.length && present.length && now - pairA.clearedAt > 1500)
    hint('2を枠から出して写し直す');
  if (now < busyUntil || !fresh.length) return;
  var waited = now - fresh.reduce(function(a, p){ return Math.min(a, p.first); }, now);
  var settled = function(ms){ return waited >= SETTLE_MAX || (waited >= ms && !tracker.pending(now)); };
  var center = function(list){ return list.length > 1 ? (w ? C.pickCenter(list, w, h) : list[0]) : list[0]; };
  var take = function(p){
    acceptAll(); label = { texts: Object.create(null), last: now };
    present.forEach(function(q){ label.texts[q.text] = 1; });
    lastTake = p.text; try{ onCode(p.text, p.format, p.text); } finally { lastTake = null; }
  };
  if (m === 'pair'){
    if (!pairA){ if (settled(PICK_SETTLE)) take(center(fresh)); return; } // 1つ目: 枠の中央に近いもの
    if (!pairA.cleared) return;
    var same = fresh.filter(function(p){ return C.matches(pairA.value, p.text, rules, true); });
    if (same.length) return take(same[0]);
    if (settled(NG_SETTLE)) take(center(fresh));
    return;
  }
  if (m === 'master' || m === 'list'){
    var picking = (m === 'master' && (nextIsMaster || !state.master)) || (m === 'list' && listAddMode);
    if (!picking){
      var isDone = function(i){ return own(state.checked, state.list[i].code); };
      var hit = fresh.filter(function(p){ return m==='master' ? C.matches(state.master, p.text, rules, false) : C.findInList(state.list, p.text, rules) >= 0; });
      if (m === 'list' && hit.length > 1){ // 未チェックのものを優先
        var un = hit.filter(function(p){ return !isDone(C.findInList(state.list, p.text, rules, isDone)); });
        if (un.length) hit = un;
      }
      if (hit.length) return take(hit[0]);
    }
    if (settled(picking ? PICK_SETTLE : NG_SETTLE)) take(center(fresh));
    return;
  }
  // 読取のみ: 枠の中央に近いコードを1つ記録（同じラベルの他のコードは記録しない）
  if (settled(PICK_SETTLE)) take(center(fresh));
}

/* ---------- 読めたコードを枠で囲む・ねらいの印（2026-12-24） ----------
   読み取り部品が返すコードの四隅（切り出した画像の中の位置）を、画面の位置に直して囲む。
   読めていないコード（ぼやけ・はみ出し）は読み取り部品が何も返さないので、囲めない */
var boxEls = Object.create(null), boxMarks = Object.create(null), boxTimer = 0, lastTake = null;
var BOX_KEEP = 300; // 見えなくなってから枠を消すまで（1フレーム読めないだけでちらつかないように）
function camGeom(el, sx, sy, k, scale, ox, oy){
  var c = $('cam').getBoundingClientRect();
  return { x0: el.left - c.left - ox, y0: el.top - c.top - oy, sx: sx, sy: sy, k: k, scale: scale };
}
function boxPoints(g, pos){
  var q = [pos.topLeft, pos.topRight, pos.bottomRight, pos.bottomLeft].map(function(p){ return { x: g.x0 + (g.sx + p.x / g.k) * g.scale, y: g.y0 + (g.sy + p.y / g.k) * g.scale }; });
  var cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map(function(p){ var dx = p.x - cx, dy = p.y - cy, d = Math.sqrt(dx*dx + dy*dy) || 1, e = 8 / d; // 少し外側に広げて、コードに線がかからないように
    return (p.x + dx*e).toFixed(1) + ',' + (p.y + dy*e).toFixed(1); }).join(' ');
}
var SVGNS = 'http://www.w3.org/2000/svg';
function drawBoxes(rs, g){
  var now = Date.now(), svg = $('boxes'); clearTimeout(boxTimer); boxTimer = 0;
  if (g) (rs || []).forEach(function(r){
    var p = r.position; if (!p || !p.topLeft || !p.bottomRight) return;
    var b = boxEls[r.text];
    if (!b){ var el = document.createElementNS(SVGNS, 'g'), bg = document.createElementNS(SVGNS, 'polygon'), fg = document.createElementNS(SVGNS, 'polygon');
      bg.setAttribute('class', 'bg'); fg.setAttribute('class', 'fg'); el.appendChild(bg); el.appendChild(fg); svg.appendChild(el);
      b = boxEls[r.text] = { el: el, bg: bg, fg: fg, kind: '', drawn: '' }; }
    b.pts = boxPoints(g, p); b.last = now;
  });
  var any = false;
  for (var t in boxEls){
    var b = boxEls[t], m = boxMarks[t], marked = !!(m && m.until > now);
    if (now - b.last > (marked ? 500 : BOX_KEEP)){ svg.removeChild(b.el); delete boxEls[t]; continue; }
    var e = tracker.seen[t];
    var kind = marked ? m.kind : (holding || (e && e.accepted)) ? 'done' : 'seen';
    if (b.kind !== kind){ b.el.setAttribute('class', kind); b.kind = kind; }
    if (b.drawn !== b.pts){ b.bg.setAttribute('points', b.pts); b.fg.setAttribute('points', b.pts); b.drawn = b.pts; }
    any = true;
  }
  for (var t2 in boxMarks) if (boxMarks[t2].until <= now && !boxEls[t2]) delete boxMarks[t2];
  $('cam').classList.toggle('seeing', any);
  if (any) boxTimer = setTimeout(function(){ drawBoxes(null, null); }, 120); // 止めた・画面を開いた などで読まなくなっても枠が残らないように
}
// ねらいの印: 読むコードにバーコード（横長）があれば横の線、QRなど（四角）があれば真ん中の四角
var F1D = ['EAN13','EAN8','UPCA','UPCE','Code128','Code39Std','Code39','Code93','ITF','Codabar','DataBar','DataBarExp'];
function updateAim(){
  var f = settings.formats.length ? settings.formats : C.FORMAT_NAMES, g = $('guide');
  g.classList.toggle('a1d', f.some(function(x){ return F1D.indexOf(x) >= 0; }));
  g.classList.toggle('a2d', f.some(function(x){ return F1D.indexOf(x) < 0; }));
}

/* ---------- デコーダ ---------- */
var zxReady = null;
function b64ToBytes(b64){ var bin = atob(b64), n = bin.length, u = new Uint8Array(n); for (var i=0;i<n;i++) u[i]=bin.charCodeAt(i); return u; }
function initDecoder(){
  if (!zxReady){
    zxReady = ZXingWASM.prepareZXingModule({ overrides:{ wasmBinary: b64ToBytes(WASM_B64).buffer }, fireImmediately:true })
      .then(function(){ WASM_B64 = null; return true; });
  }
  return zxReady;
}
var frameNo = 0, invertUntil = 0, lastInvertAt = 0;
// 白黒反転のコードも読むが、毎回だと遅くなるのでカメラは0.2秒に1回だけ（写真はいつも）
// quick: カメラは毎フレーム読むので、1回おきに軽い読み方（tryHarder なし）にして電池と発熱を抑える
function readerOpts(invert, many, quick){
  return { formats: settings.formats.length ? settings.formats : [], tryHarder:!quick, tryRotate:true, tryInvert:!!invert, tryDownscale:true, textMode:'Plain',
    maxNumberOfSymbols: many ? 255 : 4 };
}
function decodeAll(input, invert, many, quick){
  return initDecoder().then(function(){ return ZXingWASM.readBarcodes(input, readerOpts(invert, many, quick)); })
    .then(function(rs){
      var out = [], seen = Object.create(null);
      (rs||[]).forEach(function(r){
        if (r.isValid === false || !r.text) return;
        if (r.isInverted) invertUntil = Date.now() + 3000; // 白黒反転のコードが見えたら、しばらく毎回反転も試す
        var a = C.acceptResult(r.text, r.format); if (!a || seen[a.text]) return;
        seen[a.text] = 1; a.position = r.position; out.push(a);
      });
      return out;
    });
}

/* 下の板の高さを CSS に渡す（枠やボタンを板の上に置くため）
   読み取りの枠（--guideB）は、モードで大きさが変わらないように、いちばん背の高い「マスター」の板の高さに合わせる。
   板がそれより高くなったとき（NGで止まった、手入力を開いた など）だけ、枠を板に重ならないよう縮める */
var refDeck = { key:'', h:0 };
function masterDeckH(d){
  var key = window.innerWidth + 'x' + window.innerHeight;
  if (refDeck.key === key && refDeck.h) return refDeck.h;
  var c = d.cloneNode(true), h = 0; // 同じ見た目のまま測るため id は残す（測ったらすぐ外す）
  c.style.visibility = 'hidden'; c.style.pointerEvents = 'none'; c.setAttribute('aria-hidden', 'true');
  try{
    var r = c.querySelector('#result'), t = idleText('master', {}), x;
    r.className = 'info';
    if ((x = c.querySelector('#resHead'))) x.textContent = t[0];
    if ((x = c.querySelector('#resSub'))) x.textContent = t[1];
    if ((x = c.querySelector('#panel'))) x.innerHTML = panelHtml('master', {});
    if ((x = c.querySelector('#manual'))) x.classList.add('hidden');
    if ((x = c.querySelector('#mainGhost'))) x.innerHTML = '';
    if ((x = c.querySelector('main'))) x.style.transform = '';
    document.body.appendChild(c); h = c.offsetHeight;
  }catch(e){}
  if (c.parentNode) c.parentNode.removeChild(c);
  if (h) refDeck = { key:key, h:h };
  return h;
}
function setDeckH(){
  var d = $('deck'); if (!d) return;
  var h = d.offsetHeight, ref = masterDeckH(d) || h;
  document.documentElement.style.setProperty('--deckH', h + 'px');
  document.documentElement.style.setProperty('--guideB', (Math.max(ref, h) + 84) + 'px');
}
(function(){
  var d = $('deck'); if (!d) return;
  setDeckH(); if (window.ResizeObserver) new ResizeObserver(setDeckH).observe(d);
  window.addEventListener('resize', setDeckH);
})();

/* ---------- カメラ ---------- */
var video = $('video'), stream = null, track = null, loopId = 0, decoding = false, starting = 0, startToken = 0;
var canvas = document.createElement('canvas'), ctx2d = canvas.getContext('2d', { willReadFrequently:true });
var backCams = [], zoomLevels = [], torchOn = false, wakeLock = null, lastDecodeAt = 0, lastFoundAt = 0;
var paused = false;
var camLive = false; // 映像が出て読み取りが動いている（起動途中・エラー表示中は false）

function camMsg(text, showBtn, label){
  $('camMsg').classList.toggle('hidden', !text);
  $('camMsgText').textContent = text || '';
  $('btnStart').classList.toggle('hidden', !showBtn);
  $('btnStart').textContent = label || 'カメラを開始';
}
function sheetOpen(){ return !!document.querySelector('.sheet.open'); }
function startCamera(){
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    camMsg('このブラウザではカメラを使えません。'+(IN_APP ? '画面上の案内から、ふだんのブラウザで開き直してください。' : 'iPhoneはSafari、AndroidはChromeで開いてください。')+'「手入力」と「写真・スクショから読む」は使えます。', false); return Promise.resolve();
  }
  if (starting && Date.now() - starting < 4000) return Promise.resolve(); // 起動中の二重起動を防ぐ
  var token = ++startToken; starting = Date.now();
  stopCamera(true);
  camMsg('カメラを起動しています…', false);
  var base = { width:{ideal:1920}, height:{ideal:1080} };
  var v = Object.assign({}, base); if (state.deviceId) v.deviceId = { exact: state.deviceId }; else v.facingMode = { ideal:'environment' };
  return navigator.mediaDevices.getUserMedia({ video:v, audio:false }).catch(function(err){
    if (state.deviceId && err && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')){ state.deviceId = null; saveState(); return navigator.mediaDevices.getUserMedia({ video:Object.assign({ facingMode:{ideal:'environment'} }, base), audio:false }); }
    throw err;
  }).then(function(s){
    if (token !== startToken){ s.getTracks().forEach(function(t){ t.stop(); }); return 'stale'; }
    stream = s; track = s.getVideoTracks()[0];
    track.addEventListener('ended', function(){ if (stream === s && state.camOn && document.visibilityState==='visible') setTimeout(startCamera, 400); });
    video.srcObject = s;
    return video.play();
  }).then(function(r){
    if (r === 'stale' || token !== startToken) return;
    starting = 0; needReload = false; camLive = true;
    state.camOn = true; saveState();
    camMsg('', false); idleMessage();
    setupCamTools();
    setPaused(paused); // 一時停止中に開き直したら新しいカメラも休ませる。休止の時計もここから
    var id = ++loopId; scheduleTick(id);
  }).catch(function(err){
    if (token !== startToken) return;
    starting = 0;
    var n = err && err.name;
    var home = isStandalone();
    var msg;
    if (stream && n === 'NotAllowedError') msg = '映像を始められませんでした。「もう一度」を押してください。'; // 許可はあるが再生できなかった
    else if (n === 'NotAllowedError'){
      if (IS_ANDROID) msg = 'カメラが許可されていません。' + (home
          ? 'Chromeを開き、右上の︙→「設定」→「サイトの設定」→「カメラ」で、このサイトを「許可」にしてから、下のボタンを押してください。'
          : 'アドレスバー左のアイコン→「権限」（または「サイトの設定」）→「カメラ」を「許可」にしてから、下のボタンを押してください。');
      else msg = 'カメラが許可されていません。iPhoneの「設定」→「アプリ」→「Safari」→「カメラ」を「許可」にしてから、下のボタンを押してください（古いiOSは「設定」→「Safari」→「カメラ」）。'
        + (home ? '' : 'アドレスバー左のボタン→「Webサイトの設定」→「カメラ」でも変えられます。');
      camMsg(msg, true, 'ページを読み込み直す'); needReload = true; idleMessage(); return;
    }
    else if (n === 'NotReadableError' || n === 'AbortError') msg = 'ほかのアプリがカメラを使っています。そのアプリを閉じてから「もう一度」を押してください。';
    else if (n === 'NotFoundError' || n === 'OverconstrainedError') msg = 'カメラが見つかりません。「手入力」か「写真・スクショから読む」を使ってください。';
    else msg = 'カメラを起動できませんでした。「もう一度」を押してください。';
    camMsg(msg, true, 'もう一度');
    idleMessage();
  });
}
function stopCamera(keepFlag){
  loopId++;
  if (video.cancelVideoFrameCallback && rvfcHandle) { try{ video.cancelVideoFrameCallback(rvfcHandle); }catch(e){} }
  if (stream){ stream.getTracks().forEach(function(t){ t.stop(); }); }
  stream = null; track = null; video.srcObject = null; camLive = false;
  if (!keepFlag){ state.camOn = false; saveState(); }
  releaseWake();
}
function applyCam(c){ return track ? track.applyConstraints({ advanced:[c] }) : Promise.reject(); }
function setupCamTools(){
  var caps = track && track.getCapabilities ? track.getCapabilities() : {};
  zoomLevels = [];
  if (caps.zoom && caps.zoom.max > caps.zoom.min){
    [1,1.5,2,3].forEach(function(z){ if (z>=caps.zoom.min && z<=caps.zoom.max) zoomLevels.push(z); });
  }
  $('btnZoom').classList.toggle('hidden', zoomLevels.length < 2);
  if (zoomLevels.length >= 2 && zoomLevels.indexOf(state.zoom) >= 0 && state.zoom !== 1) applyCam({ zoom:state.zoom }).catch(function(){ state.zoom = 1; });
  else if (zoomLevels.indexOf(state.zoom) < 0) state.zoom = zoomLevels[0] || 1;
  $('btnZoom').textContent = state.zoom+'×';
  $('btnTorch').classList.toggle('hidden', !caps.torch);
  torchOn = false;
  if (caps.torch && state.torch) applyCam({ torch:true }).then(function(){ torchOn = true; $('btnTorch').classList.add('on'); }).catch(function(){});
  else $('btnTorch').classList.remove('on');
  navigator.mediaDevices.enumerateDevices().then(function(ds){
    var cams = ds.filter(function(d){ return d.kind==='videoinput'; });
    backCams = cams.filter(function(d){ return /back|rear|背面|environment/i.test(d.label); });
    if (backCams.length < 2) backCams = cams;
    $('btnSwitch').classList.toggle('hidden', backCams.length < 2);
    // 初回だけ: 近くにピントが合いやすい背面カメラ（トリプル/デュアル広角）を選ぶ
    if (!state.autoPicked && !state.deviceId){
      state.autoPicked = true; saveState();
      var pick = backCams.filter(function(d){ return /triple|トリプル/i.test(d.label); })[0] || backCams.filter(function(d){ return /dual wide|デュアル広角/i.test(d.label); })[0];
      var cur = track && track.getSettings ? track.getSettings().deviceId : null;
      if (pick && pick.deviceId !== cur){ state.deviceId = pick.deviceId; saveState(); startCamera(); }
    }
  }).catch(function(){});
}
$('btnZoom').onclick = function(e){ e.stopPropagation(); if (!track || zoomLevels.length < 2) return;
  var z = zoomLevels[(zoomLevels.indexOf(state.zoom)+1) % zoomLevels.length];
  applyCam({ zoom:z }).then(function(){ state.zoom = z; saveState(); $('btnZoom').textContent = z+'×'; }).catch(function(){ toast('ズームできませんでした'); }); };
$('btnTorch').onclick = function(e){ e.stopPropagation(); if (!track) return; var on = !torchOn;
  applyCam({ torch:on }).then(function(){ torchOn = on; state.torch = on; saveState(); $('btnTorch').classList.toggle('on', on); }).catch(function(){ toast('ライトを使えませんでした'); }); };
$('btnSwitch').onclick = function(e){ e.stopPropagation(); showTools(false); if (!backCams.length || starting) return;
  var cur = track && track.getSettings ? track.getSettings().deviceId : null;
  var i = backCams.findIndex(function(d){ return d.deviceId===cur; });
  var next = backCams[(i+1) % backCams.length];
  state.deviceId = next.deviceId; state.zoom = 1; saveState();
  startCamera().then(function(){ toast(next.label || 'カメラを切り替えました'); }); };
$('btnPause').onclick = function(e){ e.stopPropagation(); unlockAudio(); setPaused(!paused); showTools(false); };
$('pauseTag').onclick = function(e){ e.stopPropagation(); unlockAudio(); setPaused(false); };
/* 一時停止・ズーム・ライト・切替は「…」ボタン1つにまとめる */
var toolsTimer = 0;
function showTools(on){
  clearTimeout(toolsTimer);
  $('toolMenu').classList.toggle('hidden', !on); $('btnTools').setAttribute('aria-expanded', on ? 'true' : 'false'); $('btnTools').classList.toggle('on', on);
  if (on) toolsTimer = setTimeout(function(){ showTools(false); }, 6000);
}
$('btnTools').onclick = function(e){ e.stopPropagation(); unlockAudio(); showTools($('toolMenu').classList.contains('hidden')); };
$('cam').addEventListener('click', function(e){ if (!$('camTools').contains(e.target)) showTools(false); });
$('toolMenu').addEventListener('click', function(){ if (!$('toolMenu').classList.contains('hidden')) showTools(true); }, true); // ズームなどを続けて押す間は閉じない
function setPaused(p){ paused = p;
  if (track){ try{ track.enabled = !p; }catch(e){} } // 止めている間はカメラも休ませる（緑のランプも消える）
  if (p) releaseWake(); else if (stream){ requestWake(); if (camLive) watchFrames(loopId); }
  lastActive = Date.now(); $('cam').classList.toggle('paused', p); $('btnPause').textContent = p ? '再開' : '一時停止'; $('btnPause').classList.toggle('on', p); if (!p){ scanGen++; tracker.acceptAll(); } }
var needReload = false;
$('btnStart').onclick = function(e){ e.stopPropagation(); if (needReload){ location.reload(); return; } unlockAudio(); startCamera(); };
$('cam').addEventListener('click', function(){ unlockAudio(); }); // NGの解除は結果の欄だけ（うっかり解除を防ぐ）

var rvfcHandle = 0, lastFrameAt = 0;
// しばらく何も読まず触られないときはカメラを休ませる（電池・発熱・のぞき見の対策）
var lastActive = Date.now(), IDLE_MS = 5*60*1000;
document.addEventListener('pointerdown', function(){ lastActive = Date.now(); }, true);
document.addEventListener('keydown', function(){ lastActive = Date.now(); }, true);
function scheduleTick(id){
  if (id !== loopId) return;
  if (video.requestVideoFrameCallback) rvfcHandle = video.requestVideoFrameCallback(function(){ tick(id); });
  else setTimeout(function(){ tick(id); }, 30);
}
function tick(id){
  if (id !== loopId) return;
  var now = Date.now(); lastFrameAt = now;
  if (!paused && !holding && now - lastActive > IDLE_MS && document.visibilityState === 'visible'){ setPaused(true); hint('使っていないので休止中'); }
  // カメラの映像が来るたびに読む。3秒以上何も読めていない間だけ、1フレームおき（電池の節約）
  var interval = now - lastFoundAt < 3000 ? 0 : 50;
  if (decoding || paused || sheetOpen() || video.readyState < 2 || document.visibilityState!=='visible' || now - lastDecodeAt < interval){
    if (decoding || now - lastDecodeAt < interval) scheduleTick(id); else setTimeout(function(){ scheduleTick(id); }, 40);
    return;
  }
  var vw = video.videoWidth, vh = video.videoHeight; if (!vw || !vh){ setTimeout(function(){ scheduleTick(id); }, 100); return; }
  // ガイド枠の範囲だけを切り出して読む（速く、枠外のコードを拾わない）
  var el = video.getBoundingClientRect(), g = $('guide').getBoundingClientRect();
  if (g.width < 80 || g.height < 60) g = el; // 横向きなどで枠がつぶれたときは、見えている映像全体を読む
  var scale = Math.max(el.width/vw, el.height/vh); // object-fit: cover
  var ox = (vw*scale - el.width)/2, oy = (vh*scale - el.height)/2;
  var sx = Math.max(0, (g.left - el.left + ox)/scale), sy = Math.max(0, (g.top - el.top + oy)/scale);
  var sw = Math.min(vw - sx, g.width/scale), sh = Math.min(vh - sy, g.height/scale);
  var k = Math.min(1, 1280 / sw), cw = Math.round(sw*k), ch = Math.round(sh*k);
  if (!(cw > 0 && ch > 0)){ setTimeout(function(){ scheduleTick(id); }, 100); return; }
  if (canvas.width !== cw) canvas.width = cw; if (canvas.height !== ch) canvas.height = ch;
  var img;
  try{ ctx2d.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch); img = ctx2d.getImageData(0, 0, cw, ch); }
  catch(e){ setTimeout(function(){ scheduleTick(id); }, 200); return; } // 画面の切り替え中などは次で
  decoding = true; lastDecodeAt = now;
  var gen = scanGen, geom = camGeom(el, sx, sy, k, scale, ox, oy);
  var inv = Date.now() < invertUntil || tracker.pending(Date.now()) || now - lastInvertAt >= 200;
  if (inv) lastInvertAt = now;
  decodeAll(img, inv, false, (++frameNo % 2) === 1).then(function(rs){
    decoding = false;
    if (id !== loopId) return;
    if (rs.length) lastFoundAt = Date.now();
    onFrame(rs, gen, cw, ch);
    drawBoxes(rs, geom);
    scheduleTick(id);
  }).catch(function(err){ decoding = false; console.error(err); setTimeout(function(){ scheduleTick(id); }, 300); });
}

/* 画面を消さない */
function requestWake(){
  if (!settings.wake || !('wakeLock' in navigator) || wakeLock) return;
  navigator.wakeLock.request('screen').then(function(l){ wakeLock = l; l.addEventListener('release', function(){ wakeLock = null; }); }).catch(function(){});
}
function releaseWake(){ if (wakeLock){ try{ wakeLock.release(); }catch(e){} wakeLock = null; } }

/* 別のアプリから戻ったら自動でカメラを再開 */
// カメラは止めずに一時的に切るだけにする。戻ったときに同じカメラを使い続けるので、
// iPhoneで「カメラの使用を許可しますか」を何度も聞かれにくくなる（止めて開き直すと聞かれることがある）
var hiddenAt = 0, KEEP_MS = 5*60*1000;
var IS_ANDROID = /Android/i.test(UA);
var sleepTimer = 0;
function sleepCamera(){
  loopId++; releaseWake(); hiddenAt = Date.now();
  clearTimeout(sleepTimer); sleepTimer = setTimeout(function(){ if (document.visibilityState === 'hidden') stopCamera(true); }, KEEP_MS);
  if (track) { try{ track.enabled = false; }catch(e){} } // 緑のランプも消える
}
function watchFrames(id){ var since = Date.now(); setTimeout(function(){ if (id === loopId && stream && !paused && lastFrameAt < since && document.visibilityState === 'visible') startCamera(); }, 3500); }
function wakeCamera(){
  if (!camLive || !stream || !track || track.readyState !== 'live' || Date.now() - hiddenAt > KEEP_MS) return false;
  try{ track.enabled = !paused; }catch(e){ return false; }
  lastActive = Date.now();
  var since = Date.now(), id = ++loopId;
  video.play().catch(function(){});
  scheduleTick(id); if (!paused) requestWake();
  if (torchOn && !paused) applyCam({ torch:true }).catch(function(){ torchOn = false; $('btnTorch').classList.remove('on'); }); // iPhoneは離れるとライトが消える
  watchFrames(id); // 映像が戻ってこないときだけ、開き直す
  return true;
}
document.addEventListener('visibilitychange', function(){
  if (document.visibilityState === 'hidden'){ startToken++; starting = 0; if (IS_ANDROID) stopCamera(true); else sleepCamera(); flushHist(); } // Androidは開いたままだと他のカメラアプリが使えないことがある
  else { updateMute(); if (needReload) return; if (!wakeCamera()) startCamera(); } // 起動はいつも自動。初回の起動中に離れた場合も戻ったら始める
});
window.addEventListener('pageshow', function(e){ if (e.persisted && !stream && !needReload) startCamera(); });

/* 写真から読み取る（大きな写真は縮めてから） */
function photoToImageData(file, maxSide){
  return new Promise(function(res, rej){
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function(){
      try{
        var k = Math.min(1, (maxSide || 2048) / Math.max(im.naturalWidth, im.naturalHeight));
        var c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth*k); c.height = Math.round(im.naturalHeight*k);
        var x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); var d = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; res(d); // 画面の記憶を早く返す
      }catch(e){ URL.revokeObjectURL(url); rej(e); }
    };
    im.onerror = function(){ URL.revokeObjectURL(url); rej(new Error('画像を開けません')); };
    im.src = url;
  });
}
// 画像に直せなかったときは、小さいファイルだけそのまま読む（大きい写真は落ちることがある）
function smallOnly(f){ return function(){ return f.size < 3e6 ? f : Promise.reject(new Error('大きすぎます')); }; }
$('photo').addEventListener('change', function(){
  var f = this.files && this.files[0]; this.value = '';
  if ($('sheetMenu').classList.contains('open')) closeSheets();
  if (!f) return;
  unlockAudio();
  if (holding){ toast('NGを確認してから読み取ってください'); return; }
  setResult('info','写真を読み取り中…','');
  photoToImageData(f).catch(smallOnly(f)).then(function(img){
    return decodeAll(img, true).then(function(rs){ return { rs:rs, w:img.width||0, h:img.height||0 }; });
  }).then(function(o){
    var r = o.w ? C.pickCenter(o.rs, o.w, o.h) : o.rs[0];
    if (r) onCode(r.text, r.format);
    else { setResult('warn','コードが見つかりませんでした','明るい場所で、コードを大きく写してください'); feedback('WARN'); }
  }).catch(function(){ setResult('warn','写真を読み取れませんでした',''); });
});

/* 写真1枚に写ったバーコードを全部リストに足す（紙の一覧など） */
$('listPhoto').addEventListener('change', function(){
  var f = this.files && this.files[0]; this.value = ''; if (!f) return;
  if ($('listText').value !== listTextShown){ if (!listLossOk()) return; applyListText(); }
  toast('写真を読み取り中…', 8000);
  photoToImageData(f, 3072).catch(smallOnly(f)).then(function(img){ return decodeAll(img, true, true); }).then(function(rs){
    if (!rs || !rs.length){ toast('バーコードが見つかりませんでした。明るい場所で、まっすぐ撮ってください', 3500); return; }
    var rules = settings.rules, add = [], had = 0, seen = Object.create(null);
    rs.forEach(function(r){
      var v = C.clean(r.text); if (!v) return;
      var code = cut(C.refForm(v, rules) || v);
      if (seen[code] || C.findInList(state.list, v, rules) >= 0){ had++; return; }
      seen[code] = 1; add.push(code);
    });
    if (!add.length){ toast('写っていた'+had+'件は、もう登録されています', 3000); return; }
    var room = C.LIST_MAX - state.list.length, cutN = Math.max(0, add.length - room);
    if (cutN) add = add.slice(0, Math.max(0, room));
    // 写真からは確かめずに入るので、中身を見せてから足す
    if (!confirm(add.length+'件をリストに追加します'+(cutN?'（上限のため'+cutN+'件は入りません）':'')+'\n\n'+add.slice(0, 12).join('\n')+(add.length>12?'\nほか'+(add.length-12)+'件':'')+'\n\nよろしいですか？')) return;
    add.forEach(function(code){ state.list.push({ code: code, label: '' }); });
    saveState(); syncListText(); renderPanel(); idleMessage();
    toast(add.length+'件を追加しました'+(had?'（登録済み'+had+'件は除外）':''), 3500);
  }).catch(function(){ toast('写真を読み取れませんでした'); });
});

/* 手入力（Bluetoothなどの外付けリーダーも） */
function showManual(show){ state.showManual = show; saveState(); $('manual').classList.toggle('hidden', !show); $('btnManual').classList.toggle('on', show); $('btnManual').querySelector('.lbl').textContent = show ? '手入力を閉じる' : '手入力'; }
$('btnManual').onclick = function(){ closeSheets(); showManual(!state.showManual); if (state.showManual) $('manualInput').focus(); };
$('manual').addEventListener('submit', function(e){
  e.preventDefault(); unlockAudio();
  var inp = $('manualInput'), v = C.clean(inp.value);
  if (!v) return;
  if (holding){ toast('NGを確認してから入力してください'); feedback('NG'); return; }
  onCode(v, '');
  inp.value = '';
});

/* ---------- 共有・履歴 ---------- */
function stamp(){ var d = new Date(); return d.getFullYear()+('0'+(d.getMonth()+1)).slice(-2)+('0'+d.getDate()).slice(-2)+'_'+('0'+d.getHours()).slice(-2)+('0'+d.getMinutes()).slice(-2); }
function shareText(text, name, type){
  var file; try{ file = new File([text], name, { type:type }); }catch(e){}
  if (file && navigator.canShare && navigator.canShare({ files:[file] })){
    navigator.share({ files:[file], title:name }).catch(function(err){ if (err && err.name!=='AbortError') downloadBlob(text, name, type); });
  } else downloadBlob(text, name, type);
}
function downloadBlob(text, name, type){
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:type})); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
$('btnShare').onclick = function(){
  if (!history.length){ toast('履歴がありません'); return; }
  shareText(C.toCSV(history), '照合履歴_'+stamp()+'.csv', 'text/csv');
};
$('btnClearHist').onclick = function(){
  if (!history.length){ toast('履歴はありません'); return; }
  if (!confirm('履歴 '+history.length+' 件を消します。先に「CSV保存」で残しておくと安心です。消しますか？')) return;
  history = []; flushHist(); renderHist(); renderPanel(); toast('履歴を消しました');
};

/* ---------- 設定シート ---------- */
var refocusManual = false;
function openSheet(id){ if (document.activeElement === $('manualInput')) refocusManual = true; var el = $(id); clearTimeout(el._lt); el.classList.remove('leaving'); if (sheetOpen() && !el.classList.contains('open')) closeSheets(); var a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); $(id).classList.add('open'); scanGen++; showTools(false); }
function closeSheets(){
  if ($('sheetList').classList.contains('open') && $('listText').value !== listTextShown && listLossOk()){ applyListText(); toast('リストを保存しました（'+state.list.length+'件）'+dupNote()); renderPanel(); idleMessage(); }
  Array.prototype.forEach.call(document.querySelectorAll('.sheet.open'), function(s){
    s.classList.remove('open'); s.classList.add('leaving'); // 閉じる動き（操作はもう受け付けない）
    clearTimeout(s._lt); s._lt = setTimeout(function(){ s.classList.remove('leaving'); }, 260);
  });
  scanGen++; tracker.acceptAll(); busyUntil = Date.now() + 400;
  if (refocusManual && state.showManual && !holding) $('manualInput').focus(); // 入力中だったときだけ戻す（キーボードが勝手に出ないように）
  refocusManual = false;
}
Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function(b){ b.onclick = closeSheets; });
Array.prototype.forEach.call(document.querySelectorAll('.sheet'), function(s){ s.addEventListener('click', function(e){ if (e.target===s) closeSheets(); }); });

function fillSettings(){
  var r = settings.rules;
  $('sCompare').value = r.compare; $('sIgnoreSpaces').checked = r.ignoreSpaces; $('sIgnoreCase').checked = r.ignoreCase;
  $('sIgnoreZeros').checked = r.ignoreZeros; $('sExtract').value = r.extract; $('sSplitChar').value = r.splitChar;
  $('sSplitIndex').value = r.splitIndex; $('sRangeStart').value = r.rangeStart; $('sRangeLength').value = r.rangeLength;
  $('sHoldNG').checked = settings.holdNG; $('sNextDelay').value = settings.nextDelay; $('sGap').value = settings.gap; $('sPairTimeout').value = settings.pairTimeout;
  $('sSound').checked = settings.sound; $('sVibrate').checked = settings.vibrate; $('sWake').checked = settings.wake;
  $('rowSplit').classList.toggle('hidden', r.extract!=='split'); $('rowRange').classList.toggle('hidden', r.extract!=='range');
  $('fmts').innerHTML = FORMATS.map(function(f){ return '<label><input type="checkbox" value="'+f[0]+'"'+(settings.formats.indexOf(f[0])>=0?' checked':'')+'>'+f[1]+'</label>'; }).join('');
  var off = !('serviceWorker' in navigator) ? 'このブラウザは非対応' : navigator.serviceWorker.controller ? '有効（電波がなくても開けます）' : '準備中、または sw.js がありません';
  $('aboutText').textContent = 'バージョン '+APP_LABEL+'（'+APP_VERSION+'）　オフライン: '+off+'　データはこの端末の中だけに保存され、外には送りません。';
  updateTest();
}
function readSettings(){
  var r = settings.rules;
  r.compare = $('sCompare').value; r.ignoreSpaces = $('sIgnoreSpaces').checked; r.ignoreCase = $('sIgnoreCase').checked;
  r.ignoreZeros = $('sIgnoreZeros').checked; r.extract = $('sExtract').value; r.splitChar = $('sSplitChar').value || ',';
  r.splitIndex = Math.max(1, parseInt($('sSplitIndex').value,10)||1); r.rangeStart = Math.max(1, parseInt($('sRangeStart').value,10)||1);
  r.rangeLength = Math.max(0, parseInt($('sRangeLength').value,10)||0);
  settings.holdNG = $('sHoldNG').checked; settings.nextDelay = Math.max(0, parseFloat($('sNextDelay').value)||0);
  settings.gap = Math.max(0.2, parseFloat($('sGap').value)||0.8); tracker.gapMs = settings.gap*1000;
  settings.pairTimeout = Math.max(0, parseFloat($('sPairTimeout').value)||0);
  settings.sound = $('sSound').checked; settings.vibrate = $('sVibrate').checked; settings.wake = $('sWake').checked;
  settings.formats = Array.prototype.map.call(document.querySelectorAll('#fmts input:checked'), function(i){ return i.value; });
  if (!settings.formats.length) toast('コードが1つも選ばれていないので、すべて読みます');
  $('rowSplit').classList.toggle('hidden', r.extract!=='split'); $('rowRange').classList.toggle('hidden', r.extract!=='range');
  settings = C.sanitizeSettings(settings, DEFAULT_SETTINGS); tracker.gapMs = settings.gap*1000;
  saveSettings(); updateTest(); renderRuleBadge(); updateMute(); updateAim();
  if (settings.wake && stream && !paused) requestWake(); if (!settings.wake) releaseWake();
}
function updateTest(){
  var v = $('sTest').value;
  $('sTestOut').textContent = v ? '比べる部分: 「'+C.normalize(v, settings.rules)+'」' : '';
}
$('sheetSettings').addEventListener('change', function(e){ if (e.target.id !== 'importFile' && e.target.id !== 'sTest') readSettings(); });
$('sheetSettings').addEventListener('input', function(e){ if (e.target.id==='sTest') updateTest(); });
$('btnMenu').onclick = function(){ unlockAudio(); if (holding){ toast('NGを確認してから開いてください'); return; } renderHist(); openSheet('sheetMenu'); };
$('btnHist').onclick = function(){ renderHist(); openSheet('sheetHist'); };
$('btnHelp').onclick = function(){ showHelp(null); };
// 写真を選んでいる間はメニューを開いたままにして、裏でカメラが読まないようにする（選んだ・やめたで閉じる）
$('rowPhoto').addEventListener('click', function(e){ if (holding){ e.preventDefault(); toast('NGを確認してから読み取ってください'); } });
$('photo').addEventListener('cancel', function(){ if ($('sheetMenu').classList.contains('open')) closeSheets(); });
$('btnSettings').onclick = function(){ unlockAudio(); if (holding){ toast('NGを確認してから開いてください'); return; } fillSettings(); openSheet('sheetSettings'); };

$('btnExport').onclick = function(){
  var data = JSON.stringify({ app:'code-scanner', version:APP_VERSION, settings:settings, list:state.list, master:state.master }, null, 1);
  shareText(data, '照合スキャナー設定_'+stamp()+'.json', 'application/json');
};
$('btnImportLabel').onclick = function(){ $('importFile').click(); };
$('importFile').addEventListener('change', function(){
  var f = this.files && this.files[0]; this.value=''; if (!f) return;
  f.text().then(function(t){
    var d = JSON.parse(t);
    if (!d || d.app!=='code-scanner') throw new Error('このアプリの設定ファイルではありません');
    if (d.settings) { settings = C.sanitizeSettings(d.settings, DEFAULT_SETTINGS); tracker.gapMs = settings.gap*1000; saveSettings(); }
    if (Array.isArray(d.list) && d.list.length && (!state.list.length || confirm('今のリスト（'+state.list.length+'件）を、ファイルのリスト（'+d.list.length+'件）に置き換えますか？'))){ state.list = C.sanitizeList(d.list); state.checked = Object.create(null); }
    if (typeof d.master === 'string') state.master = cut(C.clean(d.master)) || null;
    saveState(); fillSettings(); renderPanel(); idleMessage(); toast('読み込みました');
  }).catch(function(e){ toast('読み込めませんでした: '+e.message); });
});

/* ---------- リストシート ---------- */
var listTextShown = '';
function syncListText(){ listTextShown = $('listText').value = state.list.map(function(x){ return x.label ? x.code+'\t'+x.label : x.code; }).join('\n'); $('lCodeCol').value = 1; $('lSkipHeader').checked = false; renderListItems(); }
function renderListItems(){
  var total = state.list.length, done = Object.keys(state.checked).length;
  $('listSummary').textContent = total ? ('登録 '+total+'件　チェック済み '+done+'件　残り '+(total-done)+'件') : '';
  var rest = state.list.filter(function(x){ return !own(state.checked, x.code); });
  var fin = state.list.filter(function(x){ return own(state.checked, x.code); });
  $('listItems').innerHTML = rest.concat(fin).slice(0, 500).map(function(x){
    var d = state.checked[x.code];
    return '<div class="li'+(d?' done':'')+'"><span class="st" style="color:'+(d?'var(--ok)':'var(--warn)')+'">'+(d?'済':'未')+'</span><span class="v">'+esc(x.code)+(x.label?' <span class="tm">'+esc(x.label)+'</span>':'')+'</span></div>';
  }).join('');
}
function openList(){ syncListText(); $('btnListScanAdd').textContent = listAddMode ? 'スキャン追加をやめる' : 'スキャンで追加'; openSheet('sheetList'); }
$('btnList').onclick = function(){ unlockAudio(); if (holding){ toast('NGを確認してから開いてください'); return; } openList(); };
var listDupLast = 0;
function dupNote(){ return listDupLast ? '。同じコード'+listDupLast+'件は1つにまとめました' : ''; }
// 閉じるだけで、リストが空になったりチェックが消えたりするときは確かめる
function listLossOk(){
  if (!state.list.length) return true;
  var raw = C.parseList($('listText').value, { codeCol: $('lCodeCol').value, skipHeader: $('lSkipHeader').checked });
  var codes = Object.create(null); raw.forEach(function(x){ codes[x.code] = 1; });
  var lost = Object.keys(state.checked).filter(function(k){ return !codes[k]; }).length;
  if (raw.length && !lost) return true;
  var ok = confirm(raw.length ? 'チェック済みの '+lost+' 件がリストから消えます。保存しますか？' : 'リストが空になります（今は'+state.list.length+'件）。保存しますか？');
  if (!ok){ $('listText').value = listTextShown || ''; toast('リストは変えていません'); }
  return ok;
}
function applyListText(){
  var raw = C.parseList($('listText').value, { codeCol: $('lCodeCol').value, skipHeader: $('lSkipHeader').checked });
  // 比べ方の設定で同じになるコードは1つにまとめる
  var seenN = Object.create(null), items = [], dupN = 0;
  raw.forEach(function(x){ var n = C.normalize(x.code, settings.rules, true); if (seenN[n]){ dupN++; return; } seenN[n] = 1; items.push(x); });
  listDupLast = dupN;
  var keep = Object.create(null); items.forEach(function(x){ if (own(state.checked, x.code)) keep[x.code] = state.checked[x.code]; });
  state.list = items; state.checked = keep; saveState();
  listTextShown = $('listText').value;
  return items.length;
}
$('btnListSave').onclick = function(){
  var n = applyListText(); listAddMode = false; closeSheets();
  if (state.mode!=='list') setMode('list', true); else { renderPanel(); idleMessage(); }
  toast('リスト '+n+'件を保存しました'+dupNote());
};
$('btnListScanAdd').onclick = function(){
  applyListText(); var on = !listAddMode; closeSheets();
  if (state.mode!=='list') setMode('list', true);
  listAddMode = on; renderPanel(); idleMessage();
};
$('lCodeCol').addEventListener('change', function(){ listTextShown = null; });
$('lSkipHeader').addEventListener('change', function(){ listTextShown = null; });
$('btnListShare').onclick = function(){ if ($('listText').value !== listTextShown) applyListText(); if (!state.list.length){ toast('リストが空です'); return; } shareText(C.listToCSV(state.list, state.checked), '照合リスト_'+stamp()+'.csv', 'text/csv'); };
$('btnListResetChecks').onclick = function(){ if (!confirm('チェックを全部外します。よろしいですか？')) return; state.checked = Object.create(null); saveState(); renderListItems(); renderPanel(); idleMessage(); };
$('btnListClear').onclick = function(){ if (!confirm('リストを空にします。よろしいですか？')) return; state.list=[]; state.checked=Object.create(null); saveState(); syncListText(); renderPanel(); idleMessage(); };

/* ---------- モード切替 ---------- */
/* ---------- 下の板を横にスワイプして、となりのモードへ（2点照合 ⇄ マスター ⇄ リスト照合 ⇄ 記録のみ） ----------
   金型管理と同じ動き: 板の中身が指についてきて、となりのモードが横から出てくる。
   指を離したとき、板の幅の1/4より動かしたか、すばやくはらったら となりへ。そうでなければ元にもどる。
   下のモードを押したときも、同じように横にすべって切り替わる。カメラは切り替えでは動かさない。
   次のときはスワイプしない（ほかの動きとぶつからないように）:
   ・カメラの上（読み取り中に指が当たっても切り替わらないように。金型管理のQRのカメラと同じ）
   ・画面の左右のはし（Safari の「戻る・進む」）、下のモードのボタン・入力欄の上から始めたとき
   ・シートが開いているとき、NGで止まっているとき、手入力の欄に打っているとき、2本指のとき、縦に動かしたとき */
var MODES = ['pair','master','list','read'], SWIPE_EDGE = 24, SWIPE_PART = 0.25, SWIPE_FLICK = 0.5;
var sw = null, slideTimer = 0;
function lessMotion(){ try{ return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){ return false; } }
function slideW(){ var d = $('deck'); return (d && d.clientWidth) || window.innerWidth || 375; }
function slidePlace(el, x, ms){
  el.style.willChange = 'transform';
  el.style.transition = ms ? 'transform ' + ms + 'ms cubic-bezier(.2,.8,.2,1)' : 'none';
  el.style.transform = 'translateX(' + x + 'px)';
}
function clearSlide(){
  clearTimeout(slideTimer); slideTimer = 0;
  var m = document.querySelector('#deck main'), g = $('mainGhost');
  m.style.transform = m.style.transition = m.style.willChange = '';
  g.style.transform = g.style.transition = g.style.willChange = ''; g.style.display = ''; g.innerHTML = '';
}
/* となりのモードの見本（何も読んでいないときの見た目）。id は付けない */
var GHOST_ID = { result:'gres', resIcon:'gresIcon', ruleBadge:'gruleBadge', btnPairReset:'gPairReset' };
function stripIds(root){
  Array.prototype.forEach.call(root.querySelectorAll('[id]'), function(n){ var c = GHOST_ID[n.id]; if (c) n.classList.add(c); n.removeAttribute('id'); });
  Array.prototype.forEach.call(root.querySelectorAll('input,button,select,textarea'), function(n){ n.tabIndex = -1; });
  return root;
}
function fillGhostPreview(m){
  var g = $('mainGhost'), t = idleText(m, {});
  g.innerHTML = '<div id="result" class="info"><div class="head"></div><div class="sub"></div><div id="ruleBadge"></div></div><div id="panel"></div>';
  g.querySelector('.head').textContent = t[0]; g.querySelector('.sub').textContent = t[1];
  g.querySelector('#panel').innerHTML = panelHtml(m, {});
  stripIds(g); g.style.display = 'flex';
}
function fillGhostSnapshot(){
  var g = $('mainGhost'), m = document.querySelector('#deck main'), c = m.cloneNode(true);
  var f = c.querySelector('#manual'); if (f && f.parentNode) f.parentNode.removeChild(f);
  stripIds(c); g.innerHTML = c.innerHTML; g.style.display = 'flex';
}
/* 切り替えは先にすませ（setMode）、見た目だけ横にすべらせる。dx は指で動かした分 */
function slideSwitch(m, dx){
  var from = state.mode, d = MODES.indexOf(m) - MODES.indexOf(from);
  if (!d || holding){ clearSlide(); setMode(m); return; } // 同じモード・NGで止まっているときは今まで通り（知らせはsetModeが出す）
  var main = document.querySelector('#deck main'), g = $('mainGhost');
  if (!canSwitch(m)){ cancelDrag(); return; }
  if (lessMotion()){ clearSlide(); setMode(m, true); return; }
  var w = slideW(); d = d > 0 ? 1 : -1; dx = dx || 0;
  fillGhostSnapshot(); // 今の中身を写しにして、外へすべらせる
  setMode(m, true);    // 本物の中身は新しいモードに（読み取りもすぐ新しいモードで）
  slidePlace(g, dx, 0); slidePlace(main, dx + d * w, 0);
  void main.offsetWidth;
  var ms = Math.round(Math.max(170, 320 * (1 - Math.min(1, Math.abs(dx) / w))));
  slidePlace(g, -d * w, ms); slidePlace(main, 0, ms);
  clearTimeout(slideTimer); slideTimer = setTimeout(clearSlide, ms + 40);
}
function swipeTo(dir){
  var i = MODES.indexOf(state.mode) + dir;
  if (i < 0 || i >= MODES.length) return false;
  slideSwitch(MODES[i], 0); return true;
}
function swipeBlocked(el){
  for (var n = el; n && n !== document.body; n = n.parentNode){
    if (n.nodeType !== 1) continue;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) || n.isContentEditable) return true;
    if (n.id === 'modes' || n.id === 'btnMenu' || n.id === 'cam') return true;
    if (n.scrollWidth > n.clientWidth + 1){ var ox = getComputedStyle(n).overflowX; if (ox === 'auto' || ox === 'scroll') return true; }
  }
  return false;
}
document.addEventListener('touchstart', function(e){
  sw = null;
  if (e.touches.length !== 1 || sheetOpen() || holding || document.activeElement === $('manualInput')) return;
  var t = e.touches[0], w = window.innerWidth || 375;
  if (t.clientX < SWIPE_EDGE || t.clientX > w - SWIPE_EDGE) return;
  if (!e.target || !e.target.closest || !e.target.closest('#deck') || swipeBlocked(e.target)) return;
  if (slideTimer) clearSlide(); // 前のすべりの途中なら、すぐ終わらせる
  sw = { x:t.clientX, y:t.clientY, lx:t.clientX, lt:Date.now(), v:0, dir:0, dx:0, dy:0, nb:'' };
}, { passive:true });
document.addEventListener('touchmove', function(e){
  if (!sw) return;
  if (e.touches.length !== 1){ cancelDrag(); return; }
  var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, now = Date.now();
  if (!sw.dir){
    if (Math.abs(dx) <= 12 && Math.abs(dy) <= 12) return;
    if (Math.abs(dx) > Math.abs(dy) * 1.8) sw.dir = 1; else { sw = null; return; } // 縦の動きならやめる
  }
  if (e.cancelable) e.preventDefault();
  var dt = now - sw.lt; if (dt > 0) sw.v = 0.6 * ((t.clientX - sw.lx) / dt) + 0.4 * sw.v;
  sw.lx = t.clientX; sw.lt = now; sw.dx = dx; sw.dy = dy;
  var i = MODES.indexOf(state.mode), n = MODES[i + (dx < 0 ? 1 : -1)] || '', w = slideW(), main = document.querySelector('#deck main'), g = $('mainGhost');
  if (n !== sw.nb){
    if (n) fillGhostPreview(n); else { g.style.display = ''; g.innerHTML = ''; }
    sw.nb = n;
  }
  var x = n ? dx : dx / 3; // はしのモードより先はないので、少しだけ動いて重くする
  slidePlace(main, x, 0);
  if (n) slidePlace(g, x + (dx < 0 ? w : -w), 0);
}, { passive:false });
function cancelDrag(){
  var s = sw; sw = null;
  if (!s || !s.dir) return;
  var main = document.querySelector('#deck main'), g = $('mainGhost'), w = slideW(), ms = 220;
  slidePlace(main, 0, ms);
  if (s.nb) slidePlace(g, s.dx < 0 ? w : -w, ms);
  clearTimeout(slideTimer); slideTimer = setTimeout(clearSlide, ms + 40);
}
document.addEventListener('touchend', function(){
  var s = sw;
  if (!s || !s.dir){ sw = null; return; }
  var w = slideW(), go = s.nb && (Math.abs(s.dx) > w * SWIPE_PART || (Math.abs(s.dx) > 30 && Math.abs(s.v) > SWIPE_FLICK && (s.v < 0) === (s.dx < 0)));
  if (go){ unlockAudio(); slideSwitch(s.nb, s.dx); sw = null; } // 左へはらうと右どなりのモード（slideSwitch で取りやめたときは元にもどす）
  else cancelDrag();
}, { passive:true });
document.addEventListener('touchcancel', function(){ cancelDrag(); }, { passive:true });
Array.prototype.forEach.call($('modes').children, function(b){ b.onclick = function(){ unlockAudio(); if (sw) cancelDrag(); slideSwitch(b.dataset.mode, 0); }; }); // 下のモードを押しても横にすべって切り替わる

/* 2点照合: 1つ目を置いたままにしない */
setInterval(function(){
  if (pairA && settings.pairTimeout > 0 && !holding && Date.now() - pairA.at > settings.pairTimeout*1000){
    var v = pairA.value; pairA = null; renderPanel();
    setResult('warn','時間切れ','1から読み直してください（取り消した1: '+shortv(v)+'）'); flash('warn','やり直し',900); feedback('WARN');
  }
}, 1000);

/* ---------- 起動 ---------- */
document.addEventListener('touchend', unlockAudio, { passive:true });
document.addEventListener('click', unlockAudio);
$('verTag').textContent = APP_LABEL; $('menuVer').textContent = 'コード照合スキャナー ' + APP_LABEL + '（' + APP_VERSION + '）';
setMode(state.mode, true);
showManual(state.showManual);
renderHist();
setResult('info','読み込み中…','');
updateMute();
initDecoder().then(function(){ idleMessage(); }).catch(function(e){ setResult('warn','読み取りの準備ができませんでした','ページを読み込み直してください'); });
// アプリを開いたら、すぐカメラを始める（音は、どこかを1回タップすると鳴るようになる）
startCamera();

// リストや履歴が消されにくくする
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function(){});
/* ---------- スマホに入れる・人に送る ---------- */
var APP_URL = location.protocol === 'https:' ? location.origin + location.pathname.replace(/index\.html$/, '') : 'https://kaieda0910-dev.github.io/scanner/';
// LINEで押すと、LINEの中ではなくSafari・Chromeで開く（LINE公式の仕組み）
var SEND_URL = APP_URL + '?openExternalBrowser=1';
var SEND_GUIDE = 'コード照合スキャナー（QR・バーコードを読んで照合するアプリ）です。\n'
  + '①下のリンクを押す（LINEからでもブラウザで開きます）\n'
  + '②ホーム画面に追加\n'
  + '　iPhone：共有ボタン（□に↑。なければ「…」→「共有」）→下の方の「ホーム画面に追加」\n'
  + '　Android：右上の︙→「ホーム画面に追加」または「アプリをインストール」\n'
  + '③ホーム画面の「照合スキャナー」から開いて、カメラを「許可」\n'
  + '無料・登録なし。データはそのスマホの中だけに保存されます。';
var SEND_ALL = SEND_GUIDE + '\n' + SEND_URL;
var deferredInstall = null;

function copyText(text, okMsg){
  function fallback(){
    renderInstall(); openSheet('sheetSend');
    var ta = $('sendText'); ta.value = text;
    var ok = false; try{ ta.focus(); ta.select(); ok = !!(document.execCommand && document.execCommand('copy')); }catch(e){}
    toast(ok ? okMsg : '自動でコピーできませんでした。下の文を長押しして「すべてを選択」→「コピー」してください', ok ? 2400 : 6000);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function(){ toast(okMsg); }, fallback);
  else fallback();
}
function installSteps(){
  if (IS_IOS){
    if (BROWSER === 'crios') return 'Chromeのアドレスバー右の共有ボタン→「ホーム画面に追加」→「追加」の順に押してください。';
    return 'Safariの共有ボタン（□に↑。見当たらないときは画面下の「…」→「共有」）→下の方の「ホーム画面に追加」→「追加」の順に押してください。';
  }
  if (IS_ANDROID){
    if (deferredInstall) return '「ホーム画面に追加」を押して、出てきた画面で「インストール」を押してください。';
    if (BROWSER === 'samsung') return '画面下の≡→「現在のページを追加」→「ホーム画面」を押してください。';
    if (BROWSER === 'firefox') return '右上（または右下）の︙→「インストール」または「ホーム画面に追加」を押してください。';
    return 'Chromeの右上の︙→「ホーム画面に追加」または「アプリをインストール」を押してください。';
  }
  return 'スマホのSafariやChromeで開くと、ホーム画面に追加できます。';
}
function renderInstall(){
  var b = $('btnInstall'), n = $('installNote');
  if (isStandalone()){ b.classList.add('hidden'); n.textContent = 'いまはホーム画面から開いています（追加済みです）。'; }
  else if (IN_APP){ b.classList.add('hidden'); n.textContent = (IN_LINE ? 'LINE' : 'このアプリ')+'の中では追加できません。画面上の案内から、ふだんのブラウザで開き直してください。'; }
  else {
    b.classList.remove('hidden'); b.textContent = (IS_IOS || !deferredInstall) ? '追加のしかたを見る' : 'ホーム画面に追加';
    n.textContent = installSteps() + ' 追加すると、ホーム画面の「照合スキャナー」からアプリのように開けます。'
      + (IS_IOS ? '※Safariで作ったリストや設定は、ホーム画面のアイコンには引き継がれません。先に追加してからリストを作るか、設定の「設定とリストを書き出す・読み込む」で移してください。' : '');
  }
  $('sendText').value = SEND_ALL;
  $('btnShareLink').classList.toggle('hidden', !navigator.share);
}
function promptInstall(){
  if (!deferredInstall){ toast(installSteps(), 7000); return; }
  var ev = deferredInstall; deferredInstall = null;
  try{
    ev.prompt();
    ev.userChoice.then(function(){ hideTopBar(); renderInstall(); }, function(){ hideTopBar(); renderInstall(); });
  }catch(e){ toast(installSteps(), 7000); }
}
function showTopBar(text, btn, onBtn, closable){
  $('topBarText').textContent = text; $('topBarBtn').textContent = btn; $('topBarBtn').onclick = onBtn;
  $('topBarClose').classList.toggle('hidden', !closable);
  $('topBar').classList.remove('hidden');
}
function hideTopBar(){ $('topBar').classList.add('hidden'); }
$('topBarClose').onclick = function(){ hideTopBar(); state.installBarClosed = true; saveState(); };
$('btnSend').onclick = function(){ unlockAudio(); renderInstall(); openSheet('sheetSend'); };
$('btnInstall').onclick = promptInstall;
$('btnCopyLink').onclick = function(){ copyText(SEND_ALL, 'コピーしました。LINEのトークに貼り付けて送れます'); };
$('btnShareLink').onclick = function(){
  if (!navigator.share) return;
  // LINEはurlだけ残して案内文を落とすことがあるので、文にまとめて渡す
  navigator.share({ text:SEND_ALL }).catch(function(err){
    if (err && err.name !== 'AbortError') copyText(SEND_ALL, '共有できなかったのでコピーしました。LINEに貼り付けて送れます');
  });
};
window.addEventListener('beforeinstallprompt', function(e){
  e.preventDefault(); deferredInstall = e; renderInstall();
  if (!IN_APP && !state.installBarClosed && !isStandalone()) showTopBar('ホーム画面に追加すると、アプリのように開けます。', '追加する', promptInstall, true);
});
window.addEventListener('appinstalled', function(){ deferredInstall = null; hideTopBar(); renderInstall(); toast('追加しました。これからはホーム画面の「照合スキャナー」から開いてください', 6000); });

function copyBar(text){
  showTopBar(text, 'リンクをコピー', function(){ copyText(APP_URL, 'リンクをコピーしました。SafariやChromeに貼り付けて開いてください'); }, false);
}
if (IN_APP){
  // LINEなどの中ではカメラや保存がうまく動かないことがあるので、ふだんのブラウザで開き直してもらう
  if (IN_LINE && !/[?&]openExternalBrowser=/.test(location.search)){
    showTopBar('LINEの中ではうまく動かないことがあります。', IS_IOS ? 'Safariで開く' : 'ブラウザで開く', function(){
      location.href = SEND_URL;
      // 開けなかったとき（同じ画面のまま）だけ、次の手を出す
      setTimeout(function(){ if (!document.hidden) copyBar('開かないときは、右上か右下のメニュー（…や︙）→「ブラウザで開く」を選ぶか、リンクをコピーしてください。'); }, 2500);
    }, false);
  }
  else copyBar('アプリの中のブラウザでは、カメラや保存がうまく動かないことがあります。メニュー（…や︙）から「ブラウザで開く」を選んでください。');
} else {
  if (/[?&]openExternalBrowser=/.test(location.search) && window.history && window.history.replaceState){
    try{ window.history.replaceState(null, '', location.pathname + location.hash); }catch(e){}
  }
  // iPhoneのSafariで開いているときは、ホーム画面に追加する案内を1回だけ出す（7日使わないと保存データが消されることがあるため）
  if (IS_IOS && !isStandalone() && !state.installBarClosed){
    showTopBar('ホーム画面に追加すると、アプリのように開けます。', 'やり方', function(){ renderInstall(); openSheet('sheetSend'); }, true);
  }
}
renderInstall();
if ('serviceWorker' in navigator && location.protocol === 'https:'){
  navigator.serviceWorker.register('sw.js').catch(function(){});
}
updateAim();
window.__app = { drawBoxes:drawBoxes, camGeom:camGeom, onCode:onCode, onFrame:function(rs, w, h){ onFrame(rs, scanGen, w, h); }, setMode:setMode, swipeTo:swipeTo, slideSwitch:slideSwitch, state:state, get settings(){ return settings; }, get history(){ return history; }, releaseHold:releaseHold, decodeAll:decodeAll, sendUrl:SEND_URL, sendText:SEND_ALL, inApp:IN_APP, inLine:IN_LINE, tracker:tracker, get pairA(){ return pairA; } };
})();
