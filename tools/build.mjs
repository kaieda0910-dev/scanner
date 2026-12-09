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

// アイコン（PNG）を作る: 濃い背景にバーコード風の縞と緑のチェック
function png(size, scale = 1) {
  // scale<1: 中身を中央に寄せる（maskable用の安全域に収める）
  const px = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b) => { const i = (y * size + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255; };
  const bars = [1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = 0.5 + (x / size - 0.5) / scale, v = 0.5 + (y / size - 0.5) / scale;
    let c = [0x11, 0x13, 0x18];
    if (u > 0.18 && u < 0.82 && v > 0.2 && v < 0.62) {
      const k = Math.floor((u - 0.18) / 0.64 * bars.length);
      c = bars[k] ? [0xee, 0xf0, 0xf5] : [0x11, 0x13, 0x18];
    }
    // チェックマーク
    const cx = u - 0.5, cy = v - 0.78;
    const onLine = (ax, ay, bx, by) => { const t = Math.max(0, Math.min(1, ((cx - ax) * (bx - ax) + (cy - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))); const dx = cx - (ax + t * (bx - ax)), dy = cy - (ay + t * (by - ay)); return dx * dx + dy * dy < 0.045 ** 2; };
    if (onLine(-0.14, 0, -0.04, 0.09) || onLine(-0.04, 0.09, 0.16, -0.1)) c = [0x16, 0xc7, 0x84];
    set(x, y, ...c);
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
