/* コード照合スキャナー: 照合ロジック（画面に依存しない部分）
 * ブラウザでは window.ScanCore、Node では module.exports として使う。 */
(function (root) {
  'use strict';

  var DEFAULT_RULES = {
    compare: 'exact',      // exact | contains | prefix
    ignoreSpaces: true,    // 空白・ハイフン・アンダーバーを無視
    ignoreCase: true,      // 大文字小文字を無視
    ignoreZeros: false,    // 先頭の0を無視
    extract: 'none',       // none | split | range
    splitChar: ',',
    splitIndex: 1,         // 1始まり
    rangeStart: 1,         // 1始まり
    rangeLength: 0         // 0 = 最後まで
  };

  function withDefaults(rules) {
    var r = {};
    for (var k in DEFAULT_RULES) r[k] = DEFAULT_RULES[k];
    if (rules) for (var j in rules) if (rules[j] !== undefined) r[j] = rules[j];
    return r;
  }

  // 改行やタブ、制御文字（GS など）を取り除く
  function clean(raw) {
    // GS1・業界ラベルの区切り記号（GS/RS/FS）は | にして、区切り文字で分けられるようにする
    // 見えない文字・文字の向きを変える文字は消す（見た目と中身がずれないように）
    return String(raw == null ? '' : raw).replace(/[\u001c-\u001e]/g, '|').replace(/[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, '').trim();
  }

  function unescapeSplit(ch) {
    if (ch === '\\t' || ch === 'TAB' || ch === 'tab') return '\t';
    return ch;
  }

  // 比較する部分を取り出す。取り出せないときは全体を使う。
  function extract(value, rules) {
    var r = withDefaults(rules);
    var v = String(value);
    if (r.extract === 'split' && r.splitChar) {
      var parts = v.split(unescapeSplit(r.splitChar));
      var i = (parseInt(r.splitIndex, 10) || 1) - 1;
      if (parts.length > 1 && i >= 0 && i < parts.length) return parts[i];
      return v;
    }
    if (r.extract === 'range') {
      var s = Math.max(0, (parseInt(r.rangeStart, 10) || 1) - 1);
      var len = parseInt(r.rangeLength, 10) || 0;
      if (s >= v.length) return v;
      return len > 0 ? v.substr(s, len) : v.substr(s);
    }
    return v;
  }

  // 全角英数字・記号を半角に
  function toHalf(v) {
    return v.replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); }).replace(/　/g, ' ');
  }
  function strip(v, r) {
    v = toHalf(v);
    if (r.ignoreSpaces) v = v.replace(/[\s\-_‐-―−ー]/g, '');
    else v = v.trim();
    return v;
  }

  // noExtract = true のときは「比べる部分」の取り出しをしない（登録済みの基準値など）
  function normalize(value, rules, noExtract) {
    var r = withDefaults(rules);
    var v = toHalf(clean(value));
    // 区切り文字で分けるときは先に分ける（区切りがハイフンでも使えるように）。
    // 文字位置で取り出すときは、空白・ハイフンを除いてから数える。
    if (noExtract || r.extract === 'none') v = strip(v, r);
    else if (r.extract === 'range') v = extract(strip(v, r), r);
    else v = strip(extract(v, r), r);
    if (r.ignoreCase) v = v.toUpperCase();
    if (r.ignoreZeros) v = v.replace(/^0+(?=.)/, '');
    return v;
  }

  var MIN_PART = 4; // 「含む」「先頭一致」で、短い方がこれより短いと一致にしない

  // 登録用の値: 「比べる部分」を取り出した値（マスターやリストに読み取りで登録するとき）
  function refForm(value, rules) {
    var r = withDefaults(rules), v = clean(value);
    if (r.extract === 'none') return v;
    if (r.extract === 'range') return extract(strip(v, r), r);
    return clean(extract(v, r));
  }

  // ref = 基準（マスター・リスト・1つ目）、read = 読み取った値
  // both = true のときは向きを問わず、両方から「比べる部分」を取り出す（2点照合）。
  // false のときは、基準は登録済みの値としてそのまま使い、「読み取った値が基準を含む」向きだけを見る。
  function matches(ref, read, rules, both) {
    var r = withDefaults(rules);
    var x = normalize(ref, r, !both), y = normalize(read, r);
    if (!x || !y) return false;
    if (x === y) return true;
    if (r.compare === 'exact') return false;
    var test = r.compare === 'prefix'
      ? function (long, short) { return long.indexOf(short) === 0; }
      : function (long, short) { return long.indexOf(short) >= 0; };
    if (x.length >= MIN_PART && test(y, x)) return true;
    if (both && y.length >= MIN_PART && test(x, y)) return true;
    return false;
  }

  // リスト貼り付けの解析: 1行1件。カンマかタブで区切ると列に分ける。
  // opts.codeCol: コードの列（1始まり、既定1）。opts.skipHeader: 1行目を見出しとして飛ばす。
  // コード以外の列は「名前」としてまとめて表示する。
  function splitRow(line) {
    var sep = line.indexOf('\t') >= 0 ? '\t' : ',';
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"' && cur === '') q = true;
      else if (ch === sep) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(function (c) { return c.trim(); });
  }
  var LIST_MAX = 5000;
  function parseList(text, opts) {
    opts = opts || {};
    var col = Math.max(1, parseInt(opts.codeCol, 10) || 1) - 1;
    var out = [], seen = Object.create(null);
    var lines = String(text || '').split(/\r?\n/);
    if (opts.skipHeader) lines = lines.slice(1);
    lines.forEach(function (line) {
      if (out.length >= LIST_MAX) return; // 多すぎると保存できないので上限
      var t = String(line).replace(/[\u0000-\u0008\u000a-\u001f\u007f]/g, '').trim();
      if (!t) return;
      var cells = splitRow(t);
      var code = clean(cells[col] || '');
      var label = cells.filter(function (c, i) { return i !== col && c; }).join(' / ');
      if (!code || seen[code]) return;
      seen[code] = true;
      out.push({ code: code.slice(0, 512), label: clean(label).slice(0, 200) });
    });
    return out;
  }

  // リストから一致する項目を探す。完全一致を優先し、なければ一番長いコードの項目。
  // isDone(i) を渡すと、同じように一致する項目が複数あるときはチェックしていない方を選ぶ
  function findInList(list, value, rules, isDone) {
    var r = withDefaults(rules), y = normalize(value, r), exact = -1, best = -1, bestLen = -1;
    var done = function (i) { return isDone ? !!isDone(i) : false; };
    for (var i = 0; i < list.length; i++) {
      var x = normalize(list[i].code, r, true);
      if (x && x === y) { if (!done(i)) return i; if (exact < 0) exact = i; continue; }
      if (matches(list[i].code, value, r, false) && (x.length > bestLen || (x.length === bestLen && done(best) && !done(i)))) { best = i; bestLen = x.length; }
    }
    return exact >= 0 ? exact : best;
  }

  // GS1 のチェックデジット（JAN・ITF-14 など）
  function gs1Valid(digits) {
    if (!/^\d{8,18}$/.test(digits)) return false;
    var sum = 0, n = digits.length;
    for (var i = n - 2, w = 3; i >= 0; i--, w = 4 - w) sum += (+digits[i]) * w;
    return (10 - sum % 10) % 10 === +digits[n - 1];
  }

  // 読み取り結果のふるい分け（誤読しやすい種類を厳しく見る）。使えないときは null。
  function acceptResult(text, format) {
    var t = clean(text), f = String(format || '');
    if (!t) return null;
    if (/^ITF/.test(f)) { if (!/^\d{14}$/.test(t) || !gs1Valid(t)) return null; }
    if (f === 'UPCA' && /^0\d{12}$/.test(t)) t = t.slice(1);
    // NW-7 の前後のスタート・ストップ文字（A〜D）は、比べるときの邪魔になるので外す
    if (f === 'Codabar' && /^[A-D].+[A-D]$/i.test(t)) t = t.slice(1, -1);
    return { text: t, format: f };
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    // 先頭が = + - @ のセルは表計算で式扱いされるので ' を付ける
    if (/^[=+\-@\t\r＝＋－＠]/.test(s)) s = "'" + s;
    // 長い数字（JANなど）や先頭0の数字は、Excelで数値に変わって桁が崩れないよう文字として渡す
    else if (/^\d{12,}$|^0\d+$/.test(s)) s = '="' + s + '"';
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  var RESULT_LABEL = { OK: 'OK', NG: 'NG', READ: '読取', DUP: '重複', DONE: '済', INFO: '登録' };
  var MODE_LABEL = { pair: '1:1照合', master: '1:n照合', list: 'リスト照合', read: '記録のみ' };

  function toCSV(history) {
    var rows = [['日時', 'モード', '結果', '読み取った値', '比較した相手', 'コード種類', 'メモ']];
    history.slice().reverse().forEach(function (h) {
      rows.push([fmtTime(h.t), MODE_LABEL[h.mode] || h.mode, RESULT_LABEL[h.result] || h.result,
        h.value, h.ref || '', h.format || '', h.note || '']);
    });
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  // 読み取り結果が複数あるとき、画像の中心に一番近いものを選ぶ
  function pickCenter(results, width, height) {
    if (!results || !results.length) return null;
    var cx = width / 2, cy = height / 2, best = null, bestD = Infinity;
    results.forEach(function (r) {
      var p = r.position, x = cx, y = cy;
      if (p && p.topLeft) {
        x = (p.topLeft.x + p.topRight.x + p.bottomLeft.x + p.bottomRight.x) / 4;
        y = (p.topLeft.y + p.topRight.y + p.bottomLeft.y + p.bottomRight.y) / 4;
      }
      var d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < bestD) { bestD = d; best = r; }
    });
    return best;
  }

  // カメラの読み取りを安定させる仕組み
  // ・続けて（confirmMs 以内に）2回見えたコードだけを「映っている」とみなす（誤読を減らす）
  // ・一度受け付けた値は、いったん画面から gapMs 消えるまで受け付けない
  // ・誤り検出が強いコード（QR・データマトリックス・JAN・Code128 など）は1回読めたら確定する（速く読むため）。
  //   Code39・NW-7・ITF など誤読しやすいものは、今までどおり続けて2回
  var ONE_HIT = { QRCode: 1, MicroQRCode: 1, RMQRCode: 1, DataMatrix: 1, Aztec: 1, PDF417: 1, EAN13: 1, EAN8: 1, UPCA: 1, UPCE: 1, Code128: 1, DataBar: 1, DataBarExp: 1 };
  function hitsNeeded(format) { return ONE_HIT[String(format || '').replace(/[^A-Za-z0-9]/g, '')] ? 1 : 2; }
  function Tracker(gapMs, confirmMs) {
    this.gapMs = gapMs; this.confirmMs = confirmMs || 300; this.seen = Object.create(null); this.lastAny = 0;
  }
  // results: [{text, format, position}] 1フレーム分。戻り値: いま安定して映っているコード一覧
  Tracker.prototype.frame = function (results, now) {
    var self = this, present = [], inFrame = {};
    if (results.length) this.lastAny = now;
    results.forEach(function (r) {
      inFrame[r.text] = 1;
      var e = self.seen[r.text];
      if (!e || now - e.last > self.gapMs) e = self.seen[r.text] = { hits: 0, last: 0, accepted: false, confirmedAt: 0 };
      if (!e.confirmedAt && e.hits && now - e.last > self.confirmMs) e.hits = 0; // 間が空いた2回は数えない
      e.hits++; e.last = now; e.format = r.format; e.position = r.position;
      if (e.hits >= hitsNeeded(r.format) && !e.confirmedAt) e.confirmedAt = now;
    });
    for (var k in this.seen) {
      var e2 = this.seen[k];
      if (now - e2.last > this.gapMs) { delete this.seen[k]; continue; }
      if (!inFrame[k] && !e2.confirmedAt) e2.hits = 0; // 確定前に見えなくなったら数え直し
      if (e2.confirmedAt && now - e2.last < 400)
        present.push({ text: k, format: e2.format, position: e2.position, accepted: e2.accepted, first: e2.confirmedAt, last: e2.last });
    }
    return present;
  };
  Tracker.prototype.accept = function (text) { if (this.seen[text]) this.seen[text].accepted = true; };
  // いま見えているものを全部「処理済み」にする（画面から外すまで読み直さない）
  Tracker.prototype.acceptAll = function () { for (var k in this.seen) this.seen[k].accepted = true; };
  Tracker.prototype.forget = function (text) { delete this.seen[text]; };
  Tracker.prototype.lastSeenOf = function (text) { return this.seen[text] ? this.seen[text].last : 0; };
  Tracker.prototype.reset = function () { this.seen = Object.create(null); };
  // まだ確定していないが、いま見え始めているコードがあるか（同じラベルの別のコードを待つため）
  Tracker.prototype.pending = function (now) {
    for (var k in this.seen) { var e = this.seen[k]; if (!e.confirmedAt && e.hits && now - e.last < 300) return true; }
    return false;
  };

  // 保存データ・読み込みデータの確認
  var FORMAT_NAMES = ['QRCode','MicroQRCode','RMQRCode','EAN13','EAN8','UPCA','UPCE','Code128','Code39Std','Code39','Code93','ITF','Codabar','DataMatrix','PDF417','DataBar','DataBarExp','Aztec'];
  function sanitizeSettings(s, defaults) {
    var out = JSON.parse(JSON.stringify(defaults));
    if (!s || typeof s !== 'object') return out;
    ['holdNG', 'sound', 'vibrate', 'wake'].forEach(function (k) { if (typeof s[k] === 'boolean') out[k] = s[k]; });
    ['nextDelay', 'gap', 'pairTimeout'].forEach(function (k) { var n = parseFloat(s[k]); if (isFinite(n) && n >= 0 && n <= 600) out[k] = n; });
    if (out.gap != null) out.gap = Math.min(10, Math.max(0.2, out.gap)); // 短すぎると読み取りが確定しなくなる
    if (Array.isArray(s.formats)) {
      var f = s.formats.map(function (x) { return x === 'Code39' ? 'Code39Std' : x; }).filter(function (x) { return FORMAT_NAMES.indexOf(x) >= 0; });
      if (f.length) out.formats = f.filter(function (x, i) { return f.indexOf(x) === i; });
    }
    var r = s.rules && typeof s.rules === 'object' ? s.rules : {};
    if (['exact', 'contains', 'prefix'].indexOf(r.compare) >= 0) out.rules.compare = r.compare;
    if (['none', 'split', 'range'].indexOf(r.extract) >= 0) out.rules.extract = r.extract;
    ['ignoreSpaces', 'ignoreCase', 'ignoreZeros'].forEach(function (k) { if (typeof r[k] === 'boolean') out.rules[k] = r[k]; });
    if (typeof r.splitChar === 'string' && r.splitChar) out.rules.splitChar = r.splitChar.slice(0, 3);
    ['splitIndex', 'rangeStart', 'rangeLength'].forEach(function (k) { var n = parseInt(r[k], 10); if (isFinite(n) && n >= 0 && n < 10000) out.rules[k] = n; });
    return out;
  }
  function sanitizeList(list) {
    if (!Array.isArray(list)) return [];
    var seen = Object.create(null);
    return list.filter(function (x) { return x && (typeof x.code === 'string' || typeof x.code === 'number'); })
      .map(function (x) { return { code: clean(x.code).slice(0, 512), label: clean(x.label || '').slice(0, 200) }; })
      .filter(function (x) { if (!x.code || seen[x.code]) return false; seen[x.code] = true; return true; })
      .slice(0, LIST_MAX);
  }

  // リストの状況（済/未）を CSV に
  function listToCSV(list, checked) {
    var rows = [['状態', 'コード', '名前', '確認日時']];
    list.forEach(function (x) { var t = checked[x.code]; rows.push([t ? '済' : '未', x.code, x.label || '', t ? fmtTime(t) : '']); });
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  // 読んだ文字が http/https のリンクなら、開く前に見せる情報を作る（それ以外は null）
  function linkInfo(text) {
    var t = String(text == null ? '' : text).trim();
    if (!/^https?:\/\/[^\s]+$/i.test(t) || t.length > 2048) return null;
    var u; try { u = new URL(t); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    var host = u.hostname.toLowerCase().replace(/\.$/, ''); // 末尾の「.」で本当の行き先を隠す手口を防ぐ
    if (!host) return null;
    var warn = [];
    if (u.username || u.password) warn.push('URLに「@」が入っています。見た目と違う行き先へ誘う手口のことがあります');
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.charAt(0) === '[') warn.push('名前ではなく番号（IPアドレス）の行き先です');
    if (/(^|\.)xn--/.test(host)) warn.push('英字以外の文字を使った行き先です。よく似た見た目の偽物に気をつけてください');
    if (u.protocol === 'http:') warn.push('暗号化されていない接続です');
    if (u.port) warn.push('通常と違う番号（ポート' + u.port + '）を使います');
    if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host === 'localhost' || /\.(local|lan|internal|home\.arpa)$/.test(host) || (host.indexOf('.') < 0 && host.charAt(0) !== '[')) warn.push('社内や機器のアドレスです。心当たりがなければ開かないでください');
    // 本当の行き先（登録されたドメイン）。「nifco.co.jp.example.ru」は example.ru
    var L = host.split('.'), ip = /^[\d.]+$/.test(host) || host.charAt(0) === '[';
    var n = (L.length > 2 && L[L.length - 1].length === 2 && /^(co|or|ne|ac|go|ed|lg|gr|ad|com|net|org|gov|edu)$/.test(L[L.length - 2])) ? 3 : 2;
    var site = ip ? host : L.slice(-n).join('.');
    if (!ip && L.length - n >= 2) warn.push('本当の行き先は「' + site + '」です。前の部分は別の会社名に見せかけていることがあります');
    // 通信の中身は送らない。開くのはこの href だけ（URL が組み立て直したもの）
    return { href: u.href, host: host, site: site, secure: u.protocol === 'https:', warn: warn };
  }

  var api = {
    linkInfo: linkInfo,
    DEFAULT_RULES: DEFAULT_RULES, withDefaults: withDefaults, clean: clean, extract: extract,
    normalize: normalize, matches: matches, parseList: parseList, findInList: findInList,
    toCSV: toCSV, listToCSV: listToCSV, fmtTime: fmtTime, pickCenter: pickCenter, Tracker: Tracker,
    gs1Valid: gs1Valid, acceptResult: acceptResult, hitsNeeded: hitsNeeded, refForm: refForm, sanitizeSettings: sanitizeSettings, sanitizeList: sanitizeList,
    FORMAT_NAMES: FORMAT_NAMES, MIN_PART: MIN_PART, LIST_MAX: LIST_MAX,
    RESULT_LABEL: RESULT_LABEL, MODE_LABEL: MODE_LABEL
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ScanCore = api;
})(typeof window !== 'undefined' ? window : this);
