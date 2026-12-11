// 使い方: node tools/build.mjs <zxing-wasm のフォルダ>
// 試作版: PREVIEW=1 node tools/build.mjs ... → preview/ に作る（本番とデータ・保存分を分ける）
// src/ から公開用の index.html などを作る。読み取り部品（zxing-wasm）は index.html に埋め込むので、
// index.html 1つだけをアップロードしても動く。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW = !!process.env.PREVIEW;
const out = PREVIEW ? path.join(root, 'preview') : root;
fs.mkdirSync(out, { recursive: true });
// 試作版は、同じサイトの本番と保存データ（localStorage）・オフライン保存（Cache）が混ざらないよう名前を変える
const pv = (s) => !PREVIEW ? s : s
  .split("'cs_settings_v2'").join("'csp_settings_v2'").split("'cs_state_v2'").join("'csp_state_v2'").split("'cs_history_v2'").join("'csp_history_v2'")
  .split("const PREFIX = 'code-scanner-';").join("const PREFIX = 'cs-preview-';")
  .split('"name": "コード照合スキャナー"').join('"name": "コード照合スキャナー（試作）"').split('"short_name": "照合スキャナー"').join('"short_name": "照合試作"')
  .split('content="照合スキャナー"').join('content="照合試作"').split('<title>コード照合スキャナー</title>').join('<title>コード照合スキャナー（試作）</title>')
  .replace(/var APP_LABEL = '([^']*)';/, "var APP_LABEL = '$1試作';");
const zx = process.argv[2] || path.join(root, 'node_modules', 'zxing-wasm');
const pkg = JSON.parse(fs.readFileSync(path.join(zx, 'package.json'), 'utf8'));
const iife = fs.readFileSync(path.join(zx, 'dist/iife/reader/index.js'), 'utf8');
const wasm = fs.readFileSync(path.join(zx, 'dist/reader/zxing_reader.wasm'));
const core = fs.readFileSync(path.join(root, 'src/core.js'), 'utf8');
const app = pv(fs.readFileSync(path.join(root, 'src/app.js'), 'utf8'));
import crypto from 'node:crypto';
const d = new Date();
const hash = crypto.createHash('sha256').update(core + app + fs.readFileSync(path.join(root, 'src/app.html')) + fs.readFileSync(path.join(root, 'src/sw.js')) + pkg.version).digest('hex').slice(0, 6);
const version = process.env.APP_VERSION || `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}-${hash}`;

let html = pv(fs.readFileSync(path.join(root, 'src/app.html'), 'utf8'));
const put = (s, key, val) => { if (!s.includes(key)) throw new Error('missing ' + key); return s.split(key).join(val); };
html = put(html, '/*__ZXING_IIFE__*/', `/* zxing-wasm ${pkg.version} (MIT / Apache-2.0) https://github.com/Sec-ant/zxing-wasm */\n` + iife.replace(/<\/script/gi, '<\\/script'));
html = put(html, '/*__CORE__*/', core);
html = put(html, '/*__APP__*/', app);
html = put(html, '__WASM_B64__', wasm.toString('base64'));
html = html.split('__VERSION__').join(version);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, 'sw.js'), pv(fs.readFileSync(path.join(root, 'src/sw.js'), 'utf8')).replace('__VERSION__', version));
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), pv(fs.readFileSync(path.join(root, 'src/manifest.webmanifest'), 'utf8')));

const ICON_C = [[0xf4, 0xac, 0x00], [0xff, 0xff, 0xff], [0xff, 0xff, 0xff]]; // 地（オレンジ #F4AC00）・左・右（白）
// アイコン: 錦工業のロゴのNマーク（ロゴの元データ .ai の形をそのまま使う）。照合スキャナーはオレンジ地に白（ロゴN9と同じ）
const NM = [[[0, 0], [0.501, 0.2248], [0.501, 0.4993], [0.25, 0.3865], [0.25, 0.8878], [0, 1]], [[1, 1], [0.499, 0.7752], [0.499, 0.5007], [0.75, 0.6135], [0.75, 0.1122], [1, 0]]];
const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
function png(size, scale = 1) {
  // scale<1: マークを小さくして中央に寄せる（maskable用の安全域に収める）
  const mark = 0.6 * scale, off = (1 - mark) / 2, SS = 4;
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = ((x + (sx + 0.5) / SS) / size - off) / mark, v = ((y + (sy + 0.5) / SS) / size - off) / mark;
      const c = inPoly([u, v], NM[0]) ? ICON_C[1] : inPoly([u, v], NM[1]) ? ICON_C[2] : ICON_C[0];
      r += c[0]; g += c[1]; b += c[2];
    }
    const n = SS * SS, i = (y * size + x) * 4; px[i] = Math.round(r / n); px[i + 1] = Math.round(g / n); px[i + 2] = Math.round(b / n); px[i + 3] = 255;
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(t), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.writeFileSync(path.join(out, 'icon-180.png'), png(180));
fs.writeFileSync(path.join(out, 'icon-192.png'), png(192));
fs.writeFileSync(path.join(out, 'icon-512.png'), png(512));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), png(512, 0.78));
console.log('built', version, (PREVIEW ? 'preview ' : '') + (fs.statSync(path.join(out, 'index.html')).size / 1024).toFixed(0) + 'KB');
