# DMG Synth 改善計画

既存の DMG APU と音量特性を維持する。外部資料を参照した場合は URL、対象バージョン、確認した挙動を README に残す。

- [x] 起動・音声準備・Code・VGM の待機表示、コンパクトな Code と Console、検索できる API Reference と型定義のコピー・保存
- [x] Files での JSON 編集と音色適用を分離
- [x] Auto / CH1–4 の専用プリセットと保存先保護。Pulse・Wave・Noise の互換性チェック、Save / Discard と再読込
- [x] Setting で発音表示と変更箇所の強調を個別に切り替え
- [x] Show all で4CHの Pulse、Sweep、Envelope、Wave RAM、Noise、周波数を表示。GSF は取得できる値に限定
- [x] VGM の Pause 中に個別 CH を編集・試奏し、Stop・自然終了後も保持。元の CH へ戻す操作と直接保存
- [x] Keyboard・Code・VGM の CH ミュート共通化、VGM シークキャッシュ
- [x] GBS v1 / ZIP 読み込み、曲番号選択、時間制限なしの逐次再生・シークとレジスター表示

## 保留（今回の対象外）

Event Rec・Looper は方針未決定。
