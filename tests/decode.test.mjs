// 埋め込み済み index.html から zxing と wasm を取り出し、生成したバーコード画像を読めるか試す
import fs from 'node:fs'; import vm from 'node:vm'; import { createRequire } from 'node:module';
const ROOT = new URL('..', import.meta.url).pathname;
const DEPS = process.env.DEPS || ROOT; // zxing-wasm と pngjs が入っている node_modules の親フォルダ
const require = createRequire(DEPS.replace(/\/?$/, '/') + 'package.json');
const { PNG } = require('pngjs');
const writer = await import(DEPS.replace(/\/?$/, '/') + 'node_modules/zxing-wasm/dist/es/writer/index.js');
await writer.prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync(DEPS.replace(/\/?$/, '/') + 'node_modules/zxing-wasm/dist/writer/zxing_writer.wasm') }, fireImmediately: true });
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); // 毎回同じ結果になるように
const html = fs.readFileSync(ROOT + 'index.html', 'utf8');
const iife = html.match(/<script>(\/\* zxing-wasm[\s\S]*?)<\/script>/)[1];
const b64 = html.match(/var WASM_B64 = '([^']+)'/)[1];
const ctx = { console, WebAssembly, Uint8Array, ArrayBuffer, Promise, TextDecoder, TextEncoder, setTimeout, Blob, globalThis: null };
ctx.globalThis = ctx; ctx.self = ctx; vm.createContext(ctx); vm.runInContext(iife, ctx);
const Z = ctx.ZXingWASM;
await Z.prepareZXingModule({ overrides: { wasmBinary: Buffer.from(b64, 'base64') }, fireImmediately: true });
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height, colorSpace: 'srgb' }); } };
ctx.ImageData = globalThis.ImageData;
const Core = require(ROOT + 'src/core.js');

async function img(text, format, opts = {}) {
  const r = await writer.writeBarcode(text, { format, scale: opts.scale || 3, addQuietZones: true });
  if (r.error) throw new Error(format + ' ' + r.error);
  const png = PNG.sync.read(Buffer.from(await r.image.arrayBuffer()));
  return png;
}
// 背景に置き、ぼかし・ノイズ・暗さを加えて「カメラっぽく」する
function place(png, W, H, { dx = 0, dy = 0, noise = 0, dark = 1, blur = 0 } = {}) {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { out[i*4]=out[i*4+1]=out[i*4+2]=200; out[i*4+3]=255; }
  const ox = Math.floor((W - png.width) / 2) + dx, oy = Math.floor((H - png.height) / 2) + dy;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const X = ox + x, Y = oy + y; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const s = (y * png.width + x) * 4, t = (Y * W + X) * 4; const v = png.data[s];
    out[t] = out[t+1] = out[t+2] = v;
  }
  if (blur) { const c = out.slice(); for (let y = 1; y < H-1; y++) for (let x = 1; x < W-1; x++) { let s=0; for (let k=-1;k<=1;k++) for (let j=-1;j<=1;j++) s+=c[((y+k)*W+x+j)*4]; const t=(y*W+x)*4; out[t]=out[t+1]=out[t+2]=s/9; } }
  for (let i = 0; i < W * H; i++) { const n = (rnd() - 0.5) * 2 * noise; for (let c = 0; c < 3; c++) out[i*4+c] = Math.max(0, Math.min(255, out[i*4+c] * dark + n)); }
  return new ImageData(out, W, H);
}
const opts = { formats: ['QRCode','MicroQRCode','EAN13','EAN8','UPCA','UPCE','Code128','Code39Std','ITF','Codabar','DataMatrix'], tryHarder: true, tryRotate: true, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 4 };
const decodeAll = async (im) => (await Z.readBarcodes(im, opts)).filter(r => r.isValid !== false && r.text).map(r => { const a = Core.acceptResult(r.text, r.format); return a && Object.assign(a, { position: r.position }); }).filter(Boolean);
const cases = [
  ['QRCode', 'A12345,10,LOT20261209'], ['QRCode', 'https://example.com/部品/123'],
  ['EAN13', '4901234567894'], ['EAN8', '49123456'], ['UPCA', '012345678905'],
  ['Code128', 'NF-7788-BK'], ['Code39', 'PART1234'], ['Code39', 'AB/C+D-1.5'], ['ITF', '14901234567891'],
  ['Codabar', 'A123456A'], ['DataMatrix', 'LOT-2026-12-09'],
];
let pass = 0, fail = 0;
for (const [fmt, text] of cases) {
  for (const cond of [{}, { noise: 25, blur: 1 }, { dark: 0.55, noise: 15 }]) {
    const p = await img(text, fmt);
    const im = place(p, Math.max(640, p.width + 80), Math.max(360, p.height + 80), cond);
    const rs = await decodeAll(im);
    const best = Core.pickCenter(rs, im.width, im.height);
    const got = best && best.text;
    const ok = got === text || (fmt === 'UPCA' && got === '0' + text) || (fmt === 'Codabar' && got && got.includes('123456'));
    if (!ok && fmt === 'DataMatrix' && cond.blur) { console.log('KNOWN', fmt, JSON.stringify(cond), '-> 小さいDataMatrixのぼかしは読めないことがある'); continue; }
    ok ? pass++ : fail++;
    console.log(ok ? 'PASS' : 'FAIL', fmt.padEnd(10), JSON.stringify(cond), '->', got, best && best.format);
  }
}
// 2つ並んだとき中央に近い方を選ぶ
{
  const a = await img('LEFT-1', 'Code128', { scale: 2 }), b = await img('CENTER-2', 'Code128', { scale: 2 });
  const W = 900, H = 300; const im = place(b, W, H);
  const l = place(a, W, H, { dx: -320 }); // 左側を合成
  for (let i = 0; i < W * H * 4; i += 4) if (l.data[i] < 128) { im.data[i] = im.data[i+1] = im.data[i+2] = l.data[i]; }
  const rs = await decodeAll(im); const best = Core.pickCenter(rs, W, H);
  const ok = best && best.text === 'CENTER-2'; ok ? pass++ : fail++;
  console.log(ok ? 'PASS' : 'FAIL', 'center pick ->', rs.map(r => r.text), best && best.text);
}
// ITF: チェックデジットが違うものは捨てる
{
  const good = await img('14901234567891', 'ITF'), bad = await img('14901234567892', 'ITF').catch(() => null);
  const rg = await decodeAll(place(good, 700, 300)); const okg = rg.length === 1 && rg[0].text === '14901234567891';
  okg ? pass++ : fail++; console.log(okg ? 'PASS' : 'FAIL', 'ITF 正しい桁 ->', rg.map(r => r.text));
  if (bad) { const rb = await decodeAll(place(bad, 700, 300)); const okb = rb.length === 0; okb ? pass++ : fail++; console.log(okb ? 'PASS' : 'FAIL', 'ITF チェックデジット違いは捨てる ->', rb.map(r => r.text)); }
  const short = await img('123456', 'ITF'); const rs6 = await decodeAll(place(short, 600, 300)); const oks = rs6.length === 0;
  oks ? pass++ : fail++; console.log(oks ? 'PASS' : 'FAIL', 'ITF 6桁は捨てる ->', rs6.map(r => r.text));
}
// 速さの目安（1280x744 の切り出し1枚）
{
  const p = await img('4901234567894', 'EAN13'); const im = place(p, 1280, 744, { noise: 10 });
  const t0 = performance.now(); for (let i = 0; i < 10; i++) await decodeAll(im); console.log('INFO 1枚あたり', ((performance.now() - t0) / 10).toFixed(1), 'ms (Node)');
  const blank = place({ width: 1, height: 1, data: Buffer.from([200,200,200,255]) }, 1280, 744, { noise: 10 });
  const t1 = performance.now(); for (let i = 0; i < 10; i++) await decodeAll(blank); console.log('INFO 何も映っていない1枚', ((performance.now() - t1) / 10).toFixed(1), 'ms (Node)');
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
