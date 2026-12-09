# scanner

iPhoneのSafariで使う、QRコードとバーコード（JANなど）の照合アプリです。今の版は **V2** です（GitHubのタグ v2）。

Safariで開いて、共有ボタン→「ホーム画面に追加」で、アプリのように使えます。一度開いたあとは、電波がなくても使えます。

公開ページ: https://kaieda0910-dev.github.io/scanner/

## できること

- **2点照合**: 2つのコードを続けて読み、同じかどうかを見ます。
- **マスター照合**: 基準のコードを1つ決め、読むたびに同じかどうかを見ます。
- **リスト照合**: 登録したリストにあるかを見て、チェックしていきます。
- **読取のみ**: 読んだコードを記録し、CSVで共有できます。

カメラ・手入力・写真から読み取れます。読み取りはすべてiPhoneの中で行い、データは外に送りません。

## 公開のしかた（iPhoneだけでできます）

GitHubのページで「Add file」→「Upload files」から、次のファイルを上書きでアップロードします。

- `index.html`（これだけでも動きます）
- `sw.js`、`manifest.webmanifest`、`icon-180.png`、`icon-512.png`（ホーム画面に追加・電波がないときに使うため）

## 作り直すとき（パソコン）

`src/` を直してから、次で `index.html` などを作ります。

```
npm install zxing-wasm@3.1.8 pngjs jsdom
node tools/build.mjs node_modules/zxing-wasm
node tests/core.test.cjs
DEPS=. node tests/decode.test.mjs
DEPS=. node tests/ui.test.cjs
```

読み取りには [zxing-wasm](https://github.com/Sec-ant/zxing-wasm)（MIT / Apache-2.0）を使っています。
