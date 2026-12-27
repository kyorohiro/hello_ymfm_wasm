# 解析資料と権利関係

調査日 2026-12-26。動作の調査にのみ使用。第三者の解析コード、ROM、曲、波形、パッチを取り込まない。URL やヘッダーの名称は配布許可を意味しない。

|資料|確認した範囲・対象版|条件と採用範囲|
|---|---|---|
|arathron123 ほか [Mystic Editor 0.95.14](https://github.com/arathron123/mystic-editor/tree/c794adaf2eb23b3eadeb2adb521d26c052c24826) | [FFL2 英語版抽出](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic-editor.py#L523-L573)、[音楽](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L496-L561)、[変調・波形](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/audio.py)、[効果音](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/sounds.py)、[版別設定](https://github.com/arathron123/mystic-editor/tree/c794adaf2eb23b3eadeb2adb521d26c052c24826/addr) | [GPL-3.0](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/LICENSE)。フォーマットの事実のみ。プレビュー音は比較基準外 |
|Yohnstoppable [Roadmap](https://ff5central.com/saga/yohnstoppables-chiptune-roadmap/) と [Saga 2 Jukebox](https://ff5central.com/saga/saga-2-jukebox-making-actual-progress/) | 選曲スクリプト、楽曲追加、音色の作り方。Tehtmi の Saga2Edit と逆アセンブルへの言及。配布元・版・ライセンスは未確認 | 記事と改造事例のみ。Jukebox の拡張を市販版の仕様に含めない |
|[FFL III Sound Engine](https://ff5central.com/saga/final-fantasy-legend-iii-sound-engine-backported-to-final-fantasy-legend-ii/) | III のエンジンを II へ移植し曲の変換を計画。打楽器への動機。Pulse に関する記事の説明はレジスター観測と要照合 | 記事。版と再利用許可未確認 |
|[Embers of Mana](https://www.okimpala.net/embers-of-mana) | 聖剣伝説の改造事例。Roadmap で新規音楽制作に言及 | 正確な版・許諾未確認。パッチは使用せず |
|[GBS 1.02 仕様メモ](https://gist.github.com/jprjr/5432099c70792112e1a0a79cf2c84c54) / [Pan Docs](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) | GBS ヘッダーと APU レジスターの調査先。後者はトリガー、DAC、音量と停止条件 | 前者許諾未確認。後者 CC0-1.0 |
|SuperDisk [hUGEDriver](https://github.com/SuperDisk/hUGEDriver/tree/d6863d29472e1e2fa75e75c3c826cda7e70b0c8e) | 現代のサブパターンと音符中の変化を比較する対象。アセンブラの MACRO は楽器マクロの証拠ではない | README は public domain 宣言。互換層には不使用 |

## 既存リポジトリ内の再利用

Keyboard は [DMG Synth と共用の鍵盤 UI](../synth/synth_keyboard.js) を利用する。配列と入力モードは Tetorica の試奏機能。Reference は Monaco と共通の [聖剣伝説・Sa・Ga 2 の命令定義](sequencer/language.js) と [Sa・Ga 1・3 の命令定義](project/legend.js) から生成する。解析根拠は [SPEC](SPEC.md) と [PROBES](PROBES.md) に記録している。

[GBS driver](../vgm_analyzer/gbs/driver.js)・[CPU](../vgm_analyzer/gbs/cpu.js)・[GBS 入力](../synth-dmg/gbs.js) は BSD-3-Clause。[fflate](../playground/vendor/fflate-LICENSE) は MIT。[DMG コアの出典](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/README.md) と [ライセンス](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/LICENSE) を保持。MAME gb.cpp 0e6df89e98f10a05af5fd4df32572982e1709c81、gb.h fca00cace9e40ca70d82bbcc6dbd82167325e12b。配布時は [既存の著作権表示](../attribution.md) と個別ライセンスを含める。ベースのリポジトリは 53cc0baf。

## CH2 実験を追うための索引

Mystic Editor は上記 GPL-3.0 版の同じコミットに固定。次の各項目は仮説を立てる手がかり。GBS での確認範囲は [実験記録](PROBES.md) に分けた。

- 曲の入口を探す。[英語版の番地設定](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/addr/addr_en.js) の addr_music、[FFL II の抽出処理](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic-editor.py#L561-L568)、[ポインター順](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L23-L28)。
- 命令を組む。[オペランドの読み取り](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L500-L558) と [命令名の対応](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L1357-L1398)。
- 時間を調べる。[音長コードの候補](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/sound-engine.js#L197-L199) と [ブラウザー試聴の時間換算](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/sound-engine.js#L48-L60)。後者から原作の割り込み周期や端数処理を推定しない。
- 表を作る。[ビブラート](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/audio.py#L318-L329) と [音量データの編集単位](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/audio.py#L353-L379)。エディター上の区切りをドライバーの表長や終端規則として使わない。
- 書き込みを読む。[ホストの初期化と PLAY 呼び出し](https://github.com/kyorohiro/hello_ymfm_wasm/blob/00204d10/docs/vgm_analyzer/gbs/driver.js#L16-L46)、[Pan Docs の CH2 レジスター](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md)。NR22 の書込値と実効音量を分けて観測する。

## 実験 D の APU 出力を追う

調査時のリポジトリは 32884e6c5e40a30725d5b16cf1407f3c34bb22dc。[ビルド手順](../../scripts/build_gameboy_apu_wasm.sh) が選ぶ同梱 SDK を参照。以下は同じ gameboy_apu.cpp の該当行。

- [Pulse の周期と Duty 更新](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L105-L115)、[振幅の計算](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L173-L181)
- [NR22 の DAC 無効判定、NR23 と NR24 の再トリガー条件](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L259-L297)、[NR51 の左右ビット](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L389-L398)
- [クロック区間を平均する PCM 生成](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L446-L466)、[JS からの同期レンダリング](../js/gameboyapuaudioengine.js)

## 実験 E の CH 別制御

新しい外部コードの導入なし。[曲表のポインター順](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L23-L28) を入口に、[既存の GBS 呼び出し処理](../vgm_analyzer/gbs/driver.js#L16-L46) から書き込みを取得した。CH1 終端の宛先は [実験 E](PROBES.md) の独自観測。読み方は [Pan Docs のレジスター定義](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md)、出力比較は [使用コアの CH1 の処理](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L185-L251) と [NR51 の左右ビット](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L393-L398) を参照。

## 実験 F の命令読み取りと CPU の停止判定

- [Mystic Editor の命令名](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L1357-L1398) を入口に、CH ごとの差は [手元の GBS で独自に比較](PROBES.md)。番地は GBS がロードされた後の CPU 番地。
- [ホストの ROM 読み取り](../vgm_analyzer/gbs/driver.js#L16-L44) に任意のアドレス観測を追加。[SM83 の RET / JP 処理](../vgm_analyzer/gbs/cpu.js#L86-L101) と [1呼び出しあたりの実行上限](../vgm_analyzer/gbs/cpu.js#L119-L128) を照合。外部コードの追加なし。

## 実験 G の分岐

[Mystic Editor の命令長とオペランド](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L500-L558) を列の組み立ての手がかりにした。減算順、比較条件、0からの反復、トラック間の独立性は [自作の試験列](flow_probe.mjs) と [ROM 読み取り監視](../vgm_analyzer/gbs/driver.js#L16-L46) で照合した。独自実装は [flow.js](flow.js)、測定範囲は [実験 G](PROBES.md) に記録。

## 実験 H の試奏と比較

[分岐の試験列](flow_probe.mjs) と [GBS 実行環境](../vgm_analyzer/gbs/driver.js) による独自観測。[実験 H](PROBES.md) の書き込みモデルを [GameboyApuAudioEngine](../js/gameboyapuaudioengine.js) に渡す。[ブラウザーテスト](../../scripts/check_square_gb_sd_browser.cjs) では出力先を切り離して試奏バッファを検査する。追加の外部コードや楽曲データは使用していない。

## 実験 I の音程

[命令の読み分け](sequence.js) と[実験 G の参考箇所](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/music.py#L500-L558) を手がかりに、[英語版2本の独自観測](PROBES.md) から周期式を照合した。[テスト入力と比較器](flow_probe.mjs)、[周期計算](timing.js)、[ループ内の移動テスト](flow.test.mjs)。ゲームの周波数表は同梱しない。

## 実験 J の変調・消音

[GBS 比較器](flow_probe.mjs) で周期の折り返しとレジスターの書き込み順を測定。[Pan Docs](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) と [使用コアの DAC・トリガー処理](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L259-L297) に対応する [出力の回帰テスト](output.test.mjs) を追加した。

## 実験 K の Pulse と Sweep

[Pan Docs の NR10・NR11・NR21](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) と [同梱 APU](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L185-L297) に対応する書き込みを [独自の比較器](flow_probe.mjs) で観測。[発音時刻](timing.js)、[2トラックの統合](flow.js)、[回帰テスト](flow.test.mjs) を参照。

## 実験 L の Wave RAM

[Pan Docs の Wave レジスター](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) と [同梱 APU の NR30〜34](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L298-L344)。E8 の転送順と発音タイミングは [自作試験列](flow_probe.mjs) で独自に観測。[モデル](flow.js)、[単体テスト](flow.test.mjs)、[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs)。

## 実験 M のステレオ制御

[Pan Docs の NR51](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) と [既存 APU の左右出力選択](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/gameboy_apu.cpp#L393-L398) を参照。E6 の値と書き込み順は [両 GBS の比較器](flow_probe.mjs) で独自に照合した。[モデルと試奏](flow.js)、[左右 PCM の回帰試験](output.test.mjs)。

## 実験 N の E4

[自作の比較条件](flow_probe.mjs) と [既存の GBS 実行環境](../vgm_analyzer/gbs/driver.js) から独自に観測した。[表の待ち時間](timing.js)、[各トラックの参照先](flow.js)、[回帰試験](flow.test.mjs)、[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs) を参照。外部コードやゲームの変調表は追加していない。

## 実験 O の E0

[Pan Docs の Audio Registers](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) は NR12 / NR22 とトリガービットの意味を参照。E0 の反映時点は [自作の比較条件](flow_probe.mjs) と [GBS 実行環境](../vgm_analyzer/gbs/driver.js) による観測。[命令解析](flow.js)、[表の更新](timing.js)、[回帰試験](flow.test.mjs)、[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs)。

## 実験 P の CH1 Sweep と第2カウンター

[Pan Docs の NR10](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) でハードウェアの制御対象を確認。命令の分類は [GBS 実行環境の読み書き](../vgm_analyzer/gbs/driver.js) を [checkSweep と checkNested](flow_probe.mjs) で観測した結果による。[分岐モデル](flow.js)、[デコード](sequence.js)、[単体試験](flow.test.mjs)、[画面試験](../../scripts/check_square_gb_sd_browser.cjs)。

## 実験 Q の再初期化

[GBS の保存・復元](../vgm_analyzer/gbs/driver.js)、[SM83 のレジスター保存](../vgm_analyzer/gbs/cpu.js) を利用。[曲表を置き換える試験環境](probe.mjs) と [再 INIT の比較器](restart_probe.mjs) で RAM の位置と変更時点を独自に観測した。[終了時の表示モデル](flow.js)、[単体試験](flow.test.mjs)、[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs)。

## 実験 R の変調周期

[GBS の PLAY 時間換算](../vgm_analyzer/gbs/driver.js) と [Pan Docs の周波数レジスター](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) を参照。E4 の読み取り間隔と音長の関係は [自作の合成試験](vibrato_probe.mjs) で観測した。[予測処理](timing.js)、[単体試験](timing.test.mjs)、[画面試験](../../scripts/check_square_gb_sd_browser.cjs)。

## 実験 S の E7 と継続

[既存の GBS 実行環境](../vgm_analyzer/gbs/driver.js) の ROM 読み取り監視とレジスター記録を [自作の比較器](vibrato_probe.mjs) で照合。端数と表の待ち時間の扱いは [実験 C・F・R・S](PROBES.md) の観測に基づく。[時間計算とプレビュー](timing.js)、[回帰試験](timing.test.mjs)、[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs)。

## CH2 鍵盤試奏

[実験 I・J・R・S](PROBES.md) の発音と変調の観測から [表の処理](timing.js) を再利用。[鍵盤入力](keyboard.js) と [Web Audio の予約](lab.js) は独自の試奏機能。[APU](../js/gameboyapuaudioengine.js)、[85音の書き込み比較と PCM 試験](instrument.test.mjs)、[Chromium / WebKit の操作試験](../../scripts/check_square_gb_sd_browser.cjs) を参照。今回は GBS の比較条件を追加していない。

## CH1 / CH2 の試奏比較

[実験 K・R](PROBES.md) の位相と [既存のシーケンス処理](timing.js) に基づき、[tablePulse](instrument.js) の書き込みを [各85音と WASM APU で比較](instrument.test.mjs)。[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs) は同じ鍵盤での切り替えと初回の書き込みを確認する。GBS の追加観測は行っていない。

## CH3 の鍵盤と波形編集

- [Pan Docs の Audio Registers](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) の Wave RAM の並び、NR32 の出力レベル、NR33 / NR34 の周期を参照。
- [実験 L・R](PROBES.md) → [レジスター書き込み](wave.js) → [鍵盤試奏](instrument.js) と [Loop trace](flow.js)。[編集画面](wave_editor.js) は TETORICA 独自。
- [85音 × 4音量と WASM APU の試験](wave.test.mjs) はアプリ内の比較。両経路は波形転送と周期変換を共有する。GBS では既存の Wave 491条件を各作品で再実行。鍵盤の340条件を原作で個別に照合したものではない。

## 自作テーブルの保存

[共有 Virtual Files](../js/tetorica_virtual_files/filesystem.js) の createVirtualFileSystem と writeFiles を利用。[保存形式と UI](table_files.js)、[単体試験](table_files.test.mjs)、[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs)。表の格納形式は TETORICA 独自。今回の変更にゲーム由来のデータや外部ライブラリーの追加はない。

## 音量表とビブラート表のグラフ

[実験 J・O・R・S](PROBES.md) と [表の読み取り](timing.js) に基づく [編集画面](table_editor.js)。NR12 / NR22 のビット割り当ては [Pan Docs の Audio Registers](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Audio_Registers.md) を参照。[値の往復と番地の検査](table_editor.test.mjs)、[ブラウザーの操作試験](../../scripts/check_square_gb_sd_browser.cjs)。新たな GBS 観測は行っていない。

## Sequence のテキスト入力

[実験 G・I・L〜Q](PROBES.md) と [命令表示](sequence.js)、[Loop trace](flow.js) の既存の検証範囲に基づく。[テキスト変換](sequence_text.js)、[符号化・分岐の往復試験](sequence_text.test.mjs)、[ブラウザー操作と試奏](../../scripts/check_square_gb_sd_browser.cjs)。記法は独自設計。原作の制作ツールの記法は未確認。

## Sequence の保存・復元

[Virtual Files](../js/tetorica_virtual_files/filesystem.js) を使う [Sequence 保存処理](sequence_files.js) と [表と共通のファイル操作](file_controls.js)。[保存形式の試験](table_files.test.mjs) と [ブラウザーでの復元、試奏、JSON 交換](../../scripts/check_square_gb_sd_browser.cjs)。下書きの保存形式は TETORICA 独自で、ドライバーの観測仕様に変更はない。

## Loop trace の再生位置とステップ表示

[既存の命令・書き込みタイミング](flow.js) と [観測記録](PROBES.md) に基づく [再生制御](flow_player.js)、[行番号の記録](sequence_text.js)、[画面との連動](lab.js)。[全600区間の境界と再開位置の試験](flow_player.test.mjs)、[Chromium / WebKit の操作試験](../../scripts/check_square_gb_sd_browser.cjs)。Pause と Step PLAY は TETORICA の試奏機能。追加の GBS 観測は行っていない。

## Piano Roll

[実験 C・G・H・I・L](PROBES.md) と [実行順と音長境界](flow.js) に基づく [表示モデルと画面](piano_roll.js)。[反復・奇数音長・休符後の継続・CH3の表示試験](piano_roll.test.mjs) と [Chromium / WebKit の操作試験](../../scripts/check_square_gb_sd_browser.cjs)。描画は TETORICA 独自の機能。新しい GBS 観測は行っていない。

## VGM 出力

- [VGM Specification（参照したミラー）](https://vgmrips.theclassicgamer.net/VGM_Specification) / [VGMRips Wiki](https://vgmrips.net/wiki/VGM_Specification)。ヘッダーの相対オフセット、DMG クロック、0xB3、0x61、0x66 を参照。形式の確認のみ。コード転載や外部依存の追加なし。
- [既存 DMG インポート](../synth-dmg/song_preview.js)、[VGM パーサー](../js/ym2612vgm.js)、[VGM プレイヤー](../js/vgmplayer.js) を[読み戻し試験](sequence_vgm.test.mjs)に利用。[出力処理](sequence_vgm.js) は BSD-3-Clause の独自実装。

## VGM 比較

上記 VGM 仕様のほか、[DMG の入力検査と VGZ 展開](../synth-dmg/song_preview.js)、[共有パーサー](../js/ym2612vgm.js)、[試奏の PLAY 時間換算](flow_player.js) を利用。[比較器の試験](vgm_compare.test.mjs) は合成した書き込み列で重複、順序、1サンプル差、末尾の過不足、ループ指定を検証。[ブラウザー試験](../../scripts/check_square_gb_sd_browser.cjs) では書き出したデータをそのまま比較し、続いて NR52 のみ変更して全体と CH2 の結果を確認する。外部の楽曲データは不要。

## 実験 T

[手元の入力の識別と観測結果](SURVEY.md)・[一括実行](survey.mjs)・[集計条件](survey.js)・[合成入力試験](survey.test.mjs)。[GBS の初期化と時刻](../vgm_analyzer/gbs/driver.js)、[VGM 読み込み](../synth-dmg/song_preview.js)、[共有パーサー](../js/ym2612vgm.js)、[fflate のライセンス](../playground/vendor/fflate-LICENSE) を参照。外部の新規コードや楽曲の追加なし。

## 実験 U

[実験 T と U の手順・入力識別](SURVEY.md)・[試験列の配置](probe.mjs)・[SM83 の ROM 読み取り通知](../vgm_analyzer/gbs/driver.js)・[発生順の照合](survey_e4.mjs)・[回帰試験](survey.test.mjs)。表の長さと符号付き変位の比較基準は [実験 R・S](PROBES.md) と [既存の表読み取り処理](timing.js)。番地は手元の2版の GBS に自作入力を与えて観測した。外部コード・楽曲・波形の追加なし。

### Code の再利用箇所

- [TETORICA 共通 Runtime](../js/playground_code_runtime.js) の useSoundChip、liveLoop、beat、停止時のノート管理。Square GB SD 独自の [接続部](code_host.js) から [既存 APU](../js/gameboyapuaudioengine.js) を使用。
- [Virtual Files](../js/tetorica_virtual_files/filesystem.js) と [読み取り API](../js/tetorica_virtual_files/reader.js) を利用。DMG Synth のプロジェクトとは保存先を分離。
- [表更新](timing.js) の根拠は [実験記録](PROBES.md)。[演奏 API のテスト](code_driver.test.mjs) と [ファイルのテスト](table_files.test.mjs) は自作データを使う。JavaScript API は TETORICA の設計。

- Code エディターは [TETORICA 共通エディター](../synth/synth_monaco_editor.js) と [Playground の型定義登録](../playground/playground_monaco.js) を再利用。型は [Square GB SD 専用](square-gb.d.ts)。[Microsoft Monaco Editor 0.52.2](https://github.com/microsoft/monaco-editor/tree/v0.52.2) は [DMG Synth 同梱版](../synth-dmg/vendor/monaco/README.md) を参照。[MIT ライセンス](../synth-dmg/vendor/monaco/LICENSE) と [第三者表示](../synth-dmg/vendor/monaco/ThirdPartyNotices.txt) を配布時にも保持する。

GBS の命令表示はユーザー提供の2ファイルを [既存 SM83 実行器](../vgm_analyzer/gbs/driver.js) で観測したもの。[識別番地](SPEC.md)・[追試結果](PROBES.md)・[観測器](analyzer/gbs_sequence.js)・[照合スクリプト](check_gbs_window.mjs)。原データは同梱しない。

選曲順と命令進行の根拠は提供 GBS の [照合記録](PROBES.md)、[既存の音長モデル](timing.js)、[分岐の実験](flow.js)。[独自実行](driver/sequence.js) と [合成入力テスト](driver_sequence.test.mjs) を参照。

M1 の実装根拠は [提供 GBS での初期変調と書き込み比較](PROBES.md)、[音量・変調表](timing.js)、[Wave RAM 転送](wave.js)、[既存 SM83 実行器の初期化と時刻](../vgm_analyzer/gbs/driver.js)。[独自実装](driver/apu.js) は GBS の実行コードや楽曲データを含まない。

### Sound Chip

[DMG Synth の4CH表示](../synth-dmg/channel_overview.js)と[レジスターの変換](../synth-dmg/code_live.js)、[変化の強調](../synth/synth_live_highlight.js)を共有。試奏の [APU 書き込み](chip.js) と [出力計測](chip_output.js) は本アプリ側で行う。[トリガーの追跡](analyzer/gbs_playback.js) は CPU の書き込みのみを記録する。

### M7.1 効果音の追試

一次資料は利用者が用意した [4版の識別情報](analyzer/gbs_sequence.js) に一致する GBS のローカル観測。[GBS 実行・状態復元](../vgm_analyzer/gbs/driver.js) と [CPU](../vgm_analyzer/gbs/cpu.js) を使った [実験](sfx_probe.mjs) と [観測限界](PROBES.md#sfx) を参照。関連する既存の解析資料は [Mystic Editor の sounds.py](https://github.com/arathron123/mystic-editor/blob/c794adaf2eb23b3eadeb2adb521d26c052c24826/mystic/sounds.py)。今回の数値は手元の観測から取得し、外部コードやゲームデータは同梱していない。

### SFX レジスター編集（M7.11）

[Pan Docs の Audio Registers](https://github.com/gbdev/pandocs/blob/master/src/Audio_Registers.md) の CH1 と CH4 で、ビット配置、周波数換算、Sweep と Envelope の更新周期を参照。数値操作は既存の [Sound Chip と共通](chip_field.js)。[編集テスト](effect_inspector.test.mjs) と [画面試験](../../scripts/check_square_gb_sd_browser.cjs) を参照。
