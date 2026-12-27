# Square GB · macOS 開発用シェル

Web 版のコード、Web Audio、IndexedDB をそのまま使う。Rust 側にファイル操作や
外部コマンドを呼ぶ API は公開しない。配布パッケージの生成は無効。
独立したリポジトリに移行する前の動作確認用。

## 手順

macOS で Web 版のビルド環境、Python 3、unzip、sips、Rust、Xcode Command Line Tools を用意する。
初回に Cargo のキャッシュがない場合は、リポジトリ直下から
`cargo fetch --locked --manifest-path scripts/square-gb-tauri/src-tauri/Cargo.toml` を実行する。

```sh
node scripts/square-gb-tauri/prepare.mjs
build/square-gb-tauri/target/debug/examples/smoke
build/square-gb-tauri/target/debug/tetorica-gb-sound-driver-square-synth
```

1. [Web 版のパッケージ処理](../package_itch_square_gb_sd.mjs)がソース版のテストも実行する。
   毎回 build/square-gb-tauri/dev-* に新規作成し、Web ZIP の内容だけを dist に展開する。
   アイコンは同梱 WebP を PNG に変換する。Cargo はロックファイルを使ってオフラインでビルドする。
2. [smoke](src-tauri/examples/smoke.rs) は非表示の一時 WebView で初期 Project の index.js と
   WASM の読み込みを確認する。CH1 のパルスを 1024 フレーム生成し、非ゼロ出力で Probe OK。
   スピーカーや保存済み Project は使わない。
3. 最後のコマンドで通常の開発版が起動する。ブラウザーの保存領域は共有しない。
   Project ZIP の受け渡し、実際の出音、再起動後の復元、Monaco、GBS 解析 Worker は実機で別途確認する。

## 配布前

- [Tauri 設定](https://v2.tauri.app/reference/config/)と[権限](https://v2.tauri.app/security/capabilities/)を再確認する。
- Web 版のライセンス表に加え、デスクトップ依存ライブラリの配布条件と表示を確認する。
- Windows / Linux の WebView と保存操作は未検証。Mac 版は署名と公証を確認してから公開する。
