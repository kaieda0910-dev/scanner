# scanner

iPhoneのSafariで使う、QRコードとバーコード（JANなど）の照合アプリです。版には番号を付けています（v2、v3…）。番号は画面上の名前の横とメニューの下に出ます。版ごとにブランチ（scanner-v2 が v2、v3 が v3、v4 が v4、v5 が v5、v6 が v6）を残しています。

Safariで開いて、共有ボタン→「ホーム画面に追加」で、アプリのように使えます。一度開いたあとは、電波がなくても使えます。

公開ページ: https://kaieda0910-dev.github.io/scanner/

## できること

- **1:1照合**: 2つのコードを続けて読み、同じかどうかを見ます。
- **1:n照合**: 基準のコードを1つ決め、読むたびに同じかどうかを見ます。
- **リスト照合**: 登録したリストにあるかを見て、チェックしていきます。リストは貼り付け・1件ずつスキャン・写真1枚のバーコードまとめて追加で作れます。紙の一覧は、iPhoneの写真の文字を長押ししてコピーし、貼り付けます。
- **記録のみ**: 照合はせず、読んだコードを記録し、CSVで共有できます。URLのQRは、行き先を見せて「開きますか？」と聞いてから開きます。

各モードを初めて開いたときに使い方が出ます。メニューの「使い方」でいつでも見られます。

開くとすぐカメラが始まります。カメラ・手入力・写真から読み取れます。

## 画面

- カメラが画面いっぱいに出て、下の半透明の板に結果とモードが並びます（v5）。
- 文字はiPhoneに入っているヒラギノ丸ゴシックです。英数字はSF Pro Rounded、読んだコードは見分けやすい等幅の書体のままです（v6）。
- 右上の「≡」（メニュー）: 履歴（OK・NGの記録とCSV保存）、写真から読む、手入力、照合リストの編集、使い方、設定、ホーム画面に追加・人に送る。
- 下の板を横にスワイプしてもモードを切り替えられます。読み取りの枠はどのモードでも同じ大きさです。
- カメラ右下の「…」: 一時停止・ズーム・ライト・カメラ切替。
- 1:1照合は、読む順を「1」「2」で表示します。

毎回カメラの許可を聞かれるときは、iPhoneの「設定」→「アプリ」→「Safari」→「カメラ」を「許可」にします（古いiOSは「設定」→「Safari」→「カメラ」）。ホーム画面から開いたときは、iOSの仕組みで起動のたびに1回聞かれることがあります。v5では、起動中にほかのアプリへ行って戻ってもカメラを開き直さないので、聞かれにくくなっています。読み取りはすべてiPhoneの中で行い、データは外に送りません。

## 公開のしかた（iPhoneだけでできます）

GitHubのページで「Add file」→「Upload files」から、次のファイルを上書きでアップロードします。

- `index.html`（これだけでも動きます）
- `sw.js`、`manifest.webmanifest`、`icon-180.png`、`icon-192.png`、`icon-512.png`、`icon-maskable-512.png`（ホーム画面に追加・電波がないときに使うため）

## 作り直すとき（パソコン）

`src/` を直してから、次で `index.html` などを作ります。

```
npm install zxing-wasm@3.1.8 pngjs jsdom
node tools/build.mjs node_modules/zxing-wasm
node tests/core.test.cjs
DEPS=. node tests/decode.test.mjs
DEPS=. node tests/ui.test.cjs
DEPS=. node tests/install.test.cjs
DEPS=. node tests/ui-v4.test.cjs
DEPS=. node tests/ui-v5-bugs.test.cjs
DEPS=. node tests/ui-v5-r2.test.cjs
DEPS=. node tests/migrate-v2.test.cjs   # v2で保存したデータを読めるか
DEPS=. node tests/ui-kanagata-style.test.cjs   # 見出し・横スワイプ・枠の大きさ
```

読み取りには [zxing-wasm](https://github.com/Sec-ant/zxing-wasm)（MIT / Apache-2.0）を使っています。

## スマホに入れる・人に送る
- 右上の「≡」→「スマホに入れる・人に送る」から、ホーム画面への追加と、リンクの送信ができます。
- 「リンクと案内をコピー」を押して、LINEのトークに貼り付けて送れます。リンクの末尾の `?openExternalBrowser=1` は、LINEの中ではなくSafari・Chromeで開くためのLINE公式の印です（[LINE Developers](https://developers.line.biz/ja/docs/line-login/using-line-url-scheme/)）。
- Android：Chromeで開き、上に出る「追加する」か、右上の︙→「ホーム画面に追加」（または「アプリをインストール」）。
- iPhone：Safariで開き、共有ボタン→「ホーム画面に追加」。
