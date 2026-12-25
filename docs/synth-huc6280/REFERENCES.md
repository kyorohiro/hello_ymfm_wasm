# PC Engine 音源の参考資料と実装の由来 / Sound references and credits

2026-12-24 初版。個人記事、レジスター資料、先行実装、実機測定を区別する。以下は資料とコードを照合した記録で、今回の実機測定はない。従来のコードに残っていた出典と、今回読み直すために追加した資料を分けた。

The paths below start at the root of the downloadable source ZIP. The reading list gives background. The implementation notes identify code origins and open questions. No new hardware measurements are claimed here.

## まず読む資料 / Background reading

- [Rodrigo Copetti — PC Engine / TurboGrafx-16 Architecture](https://www.copetti.org/writings/consoles/pc-engine/)（個人の技術解説、Audio と CD-ROM² の節）。波形メモリーを使う6声、CPU が値を書き込む DDA、ノイズと LFO の担当、CD 拡張の関係をつかむために参照。個々の更新周期や音量の根拠には使っていない。
- [MagicEngine — PC Engine Hardware: PSG](https://magicengine.com/mkit/doc_hard_psg.html)（開発者向けレジスター解説、検索結果の抜粋で確認）。32個の5ビット波形値、周波数設定、DDA、Noise と LFO のチャンネル制約を参照。メーカーの一次資料とは区別する。

資料の CH0〜5 は Synth の CH1〜6 に対応する。たとえば Noise の CH4・5 は画面の CH5・6、LFO の CH1 → CH0 は画面の CH2 → CH1。DDA は HuC6280 の機能で、CD-ROM² の MSM5205 に送る ADPCM や CD-DA のトラック再生とは経路が異なる。

## 先行実装と同梱ソース / Implementation lineage

### HuC6280 PSG

- Charles MacDonald, MAME, BSD-3-Clause — [c6280.cpp at ad84df9](https://github.com/mamedev/mame/blob/ad84df9d8a14c9f2bdd996b22d2832bcdb2e4f24/src/devices/sound/c6280.cpp)。波形、DDA、ノイズ、LFO、左右バランス、レジスター処理の移植元。**ノイズと LFO には移植元でも未検証の挙動がある**。エミュレーター間の一致と実機一致を区別する。
- [Tetorica Native SDK の参照版](https://github.com/kyorohiro/tetorica-soundchip-native/tree/95cf71a857b15d0ea932ebf97d5fde80b5e80a95/vendor/mame-huc6280)。ミュート中の内部進行、出力レート変換、状態保存は移植側の処理。配布版ごとの正確な版とハッシュは `sources/HuC6280.json`、ビルド手順は `sources/HuC6280.md`、由来と権利表記は `sources/huc6280-sdk/vendor/mame-huc6280/` の README と LICENSE を参照。

### CD-ROM² · MSM5205 / CD-DA

- [libvgm — msm5205.c at bad50c5](https://github.com/ValleyBell/libvgm/blob/bad50c571db45b872304bdcd0603dd2214f0663e/emu/cores/msm5205.c)。ADPCM のステップ、累積値、FIFO、リセット、分周器を調べるための比較用スナップショット。**当初の JavaScript 移植で参照した正確な版は不明**。[SDK の来歴](https://github.com/kyorohiro/tetorica-soundchip-native/blob/95cf71a857b15d0ea932ebf97d5fde80b5e80a95/vendor/libvgm-msm5205/README.md)も参照。
- 比較用 C ファイルのヘッダーには Aaron Giles、元の ADPCM 変換処理には Buffoni Mirko の記載がある。Tetorica の移植経路は libvgm → JavaScript → C11。配布版の移植元ライセンスに記載された権利者は Aaron Giles、eito、cam900、Valley Bell、Mao。BSD-3-Clause の対象範囲は `licenses/libvgm-msm5205/LICENSE` と同階層の README を参照。libvgm 全体に同じ条件を仮定しない。
- 配布版のデコーダーと CD-DA 再生の実装は `sources/MSM5205.md` と `sources/CDDA.md` から辿れる。それぞれのソースと権利表記は `sources/native/msm5205/` と `sources/native/cdda/` の README、NOTICE、LICENSE を参照。CD-DA はホストから受け取ったステレオ PCM を再生する実装で、CD ドライブやディスク制御のエミュレーションは含まない。

### CUE と CD-DA の区間試聴（2026-12-25）

- [Hydrogenaudio Knowledgebase — Cue sheet](https://wiki.hydrogenaudio.org/index.php?title=Cue_sheet) の FILE、TRACK、INDEX 00／01 と MM:SS:FF 表記を参照。44,100 ÷ 75 = 588 PCM フレームを1セクターとして変換。曲間の除外、範囲の編集、ループ試聴、他音源への転送は Tetorica の操作仕様。
- [PC Engine System Card の解説](https://www.zeograd.com/download/pce_bios.html) の CD_PLAY、CD_PAUSE、CD_FADE と ADPCM の再生レートを参照。BIOS の命令、物理ドライブの待ち時間、フェード回路を実装したものではない。
- [CUE 読み込み](cdda_cue.js)、[波形と選択範囲](cdda_wave.js)。開発リポジトリの `docs/synth-huc6280/cdda_range.test.mjs` は合成 PCM の繰り返しと連結した対照 PCM の左右出力を 8／44.1／48／96 kHz で比較する。約25分ごとに仮想読み取り位置を戻す際の補間位相はリセットされる。長時間の位相一致は未検証。
- `scripts/check_huc6280_synth_cdda_browser.cjs` はミュートしたブラウザーで CUE の読み込み、範囲試聴、転送、Code 実行を確認する。

### CD_FADE

- [PC Engine BIOS documentation, CD_FADE ($0F)](https://www.zeograd.com/download/pce_bios.html)（2026-12-25 確認）。A の指定は $00 が解除、CD 音声は $08 が6秒、$0C が2.5秒、ADPCM は $0A が6秒、$0E が2.5秒。
- [The Fader the Game Forgot to Cancel](https://jshsakura.github.io/game-and-watch-retro-go-sd/devlog/the-fader-the-game-forgot-to-cancel/) は検索結果の抜粋のみ確認。実機動作の根拠には使用していない。
- [Synth の実装](media_fader.js) は音源別の独立した直線フェード、解除時の即時復帰、即時 Stop でのリセットを採用。BIOS の時間指定を参考にした試聴機能で、実機の減衰曲線や同時操作時のレジスター挙動は未検証。
- 開発リポジトリの `scripts/check_huc6280_synth_cdrom2_browser.cjs` で合成音の減衰、無音時の再生位置、別音源の出力、解除後の復帰を Chromium と WebKit で確認。

## VGM の読み取り / Format references

既存の README と `synth-huc6280/vgm_dac.js` に残る出典。下記はブランチへのリンクで、実装当時のコミットは未特定。

- [VGM specification 1.71](https://github.com/vgmrips/vgmplay-legacy/blob/master/VGMPlay/vgmspec171.txt) と [libvgm dac_control.c](https://github.com/ValleyBell/libvgm/blob/master/emu/dac_control.c) — DAC ストリームの制御と対象 CH の選択。単発の DAC 値から元の波形全体は特定できない。
- [libvgm vgmplayer.cpp](https://github.com/ValleyBell/libvgm/blob/master/player/vgmplayer.cpp)、[コマンド処理](https://github.com/ValleyBell/libvgm/blob/master/player/vgmplayer_cmdhandler.cpp)、[vgmtools vgm_cnt.c](https://github.com/vgmrips/vgmtools/blob/master/vgm_cnt.c) — MSM5205 のヘッダーと ADPCM 書き込み命令を照合するための先行実装。VGM の記録形式と実機のレジスター仕様を区別する。

## 2026-12-24　発音表示の判断と検証

今回参照したのは Tetorica の [Code のレジスター解釈](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/code_state.js)、[VGM の状態復元](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/song_live.js)、[音源別ミックス](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/song_engine.js)。外部からのコード追加や新たな実機測定はない。

- [activity.js](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/activity.js) では CH ごとのレジスター 4 の bit 7 と下位 5 bit を見る。CH2 が LFO の変調だけを担当して出力が無効なら消灯する。タブ選択や波形書き換えだけでは点灯しない。ソース音量ゼロとミュートは除外し、Master は判定に含めない。無音波形や左右バランスまで解析して可聴性を判定する機能ではない。
- [song_preview.js](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/song_preview.js) は MSM5205 の非ゼロ出力を先読み区間に記録し、再生位置がその区間に達したときだけ表示に使う。[activity.test.mjs](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/activity.test.mjs) と [song_engine.test.mjs](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/song_engine.test.mjs) でゲート、ミュート、再生区間を確認する。瞬間的な発音は表示周期の間に終わることがある。

## 2026-12-24　Show all と停止時の状態

- Tetorica の [PSG 書き込み処理](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/js/huc6280synth.js) と [VGM の状態モデル](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-huc6280/song_state.js) を照合した。CH ごとのレジスター 4 の bit 6 が立っている間、レジスター 6 の下位5ビットを DDA 履歴として扱う。Wave RAM や元のサンプルとは区別する。
- 履歴32件は表示上の選択。VGM は再生位置までに確定した各フレームの最終値を使い、先読み中の値を除外する。シーク用チェックポイントからの復元時には表示履歴を空にする。レジスター値と設定波形を観察する機能で、実機の出力測定は行っていない。
- `channel_overview.test.mjs`、`instrument.test.mjs`、`song_state.test.mjs`、`song_preview.test.mjs` に、単一 CH との一致、DDA の履歴上限、先読みの除外、停止・自然終了の検証を記録した。

## 2026-12-24 · Synth の CH 別保存

- [instrument.js](instrument.js) の `applyEditorEdit` と `_restoreAuthor`、[channel_files.js](channel_files.js) を照合。DDA データを共有し、CH2〜6 の復元では共有 LFO を上書きしない。Auto／CH 別ファイルは Tetorica の保存機能。
- [code_files.test.mjs](code_files.test.mjs) と `scripts/check_huc6280_synth_manual_browser.cjs` でファイルと Worklet の反映を確認。今回の変更で新たな外部資料や実機測定は使用していない。

## 2026-12-24 · Keyboard Tremolo と発音中の変更

- [instrument.js](instrument.js) の `setPreset`、`_apply`、`_repeatBoundary` と [HuC6280Synth](../js/huc6280synth.js) の `keyOn`／`keyOff` を確認。再発音の間隔と DDA 再開は Tetorica 側の操作。実機固有のトレモロ機能としては扱わない。
- [instrument.test.mjs](instrument.test.mjs) で 48 kHz の 20 ms（960 フレーム）と 10 ms（480 フレーム）、休止ゼロのレジスター順序、LFO ペア、Noise、DDA、Code の発音枠引き継ぎを検証。Chromium／WebKit の確認は `scripts/check_huc6280_synth_manual_browser.cjs`。実機での測定なし。

## 2026-12-24 · Wave RAM の描画と反映

- [editor.js](editor.js) の `moveStroke`、`finishWave`、[instrument.js](instrument.js) の `setPreset`、[HuC6280Synth](../js/huc6280synth.js) の `setWaveform` を確認。描画中の50ms間隔と下描きはアプリ側の制御。波形転送時はゲートを復元するが、発振位相の連続性は保証しない。
- [editor.test.mjs](editor.test.mjs) で入力イベントの時刻と確定した32点の値を比較。[instrument.test.mjs](instrument.test.mjs) と `scripts/check_huc6280_synth_browser.cjs` で WASM の発音状態と送信コマンドを確認。外部資料の追加や実機計測はなし。

## Mixer calibration / 音量の検証（2026-12-24）

- [測定条件と結果 / Method and results](README.md#mixer-calibration)。
  [比較元 / Prior FM2612, CPS1 and X measurements](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/docs/synth-x-fm2151/mixer-calibration.md) は既存のブラウザー測定値を使用。
- [測定スクリプト / Offline probe](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/measure_huc6280_synth_levels.mjs)
  uses the project’s HuC6280, MSM5205 and CD-DA WASM renderers, test_pcm.js and source_mix.js.
  実機のアナログ混合比は未測定。ソフト側の試聴バランスを比較した。

## HES driver capture / HES 取り込み（2026-12-24）

- Mamiya, [HES Music Format Spec V1.00](https://www.purose.net/befis/download/nezplug/hesspec.txt) (2000-08-17).
  HESM、開始曲番号、リクエスト先、初期 MPR、DATA の物理アドレスを照合した。
  The header supplies the start ID and entry address. Capture length is a Synth option.
- Mitsutaka Okazaki, [digital-sound-antiques/hes-js at 9b9d20c](https://github.com/digital-sound-antiques/hes-js/tree/9b9d20cd1b445e3376bea7e8c6b8a052e80a2386/src), ISC.
  Analyzer で移植済みの huc6280.js、bus.js、hes-file.js を共用。
  The download includes the adapted sources, README and ISC notice in `vgm_analyzer/hes/`.
  The Tetorica machine, PSG trace and worker adapters use BSD-3-Clause.
- 自作の最小ドライバーで開始 ID の読み出し、選択 ID を使った CH 指定、VGM の長さ、音色抽出、再生・一時停止・停止を確認。
- Analyzer の [ZIP 読み込み](https://github.com/kyorohiro/hello_ymfm_wasm/blob/a3f89dbb/docs/vgm_analyzer/archive_import.js)、
  [ZIP reader](https://github.com/kyorohiro/hello_ymfm_wasm/blob/a3f89dbb/docs/vgm_analyzer/zip_reader.js)、
  [HES プレイリスト解析](https://github.com/kyorohiro/hello_ymfm_wasm/blob/a3f89dbb/docs/vgm_analyzer/hes/subtunes.js) を共用。
  手元の ZIP 8件で HES ヘッダーと M3U の198項目の曲名・番号・時間を確認。300秒超は1件。
  変換テストは自作のテストドライバーを使用。実曲や実機との音の一致は未検証。
  No commercial content is bundled. The worker records PSG writes only.

## 追記方法 / How to add evidence

ブログ、掲示板、個人の実験記録も、判断に使った時点で以下を追記する。URL だけでなく、どこを読めば何が分かるかを残す。

- 確認日、著者・ハンドル名、記事名、URL、該当節・ページ・関数。コードは可能な限りコミット固定リンク。
- 対象チップ・機種・リビジョン、参照した内容、実装に採用した点、見送った点と理由。
- 資料の記述、先行実装の挙動、実機観測、自動テストの結果を区別。食い違いや未確認事項も残す。
- 対応する実装・テスト・再現手順。コードを取り込んだ場合は対象ファイル、変更範囲、ライセンスと著作権表示の場所。

### HES timer and DDA regression / タイマーと DDA の回帰検証（2026-12-25）

Run `node --test docs/synth-huc6280/hes_timing.test.mjs` from the repository root.
The counter checks register delivery and the current emulator timing model.
It does not establish hardware accuracy.

- [自作のカウンター](hes_test_fixture.mjs) は CH3 の DDA を有効にし、割り込みごとに
  8 bit のカウンターを増やしてレジスター 6 に書く。市販の曲や ROM は不要。
- 比較基準は [machine.js](../vgm_analyzer/hes/machine.js) と
  [bus.js](../vgm_analyzer/hes/bus.js) の現行モデル。7,159,090 Hz、
  タイマー周期は (reload + 1) × 1,024 クロック、VBlank は 59.826 Hz から周期を丸める。
  [CPU](../vgm_analyzer/hes/huc6280.js) の STA 命令開始時点を 44,100 Hz に切り下げた。
  reload 0、1、127 と VBlank の各5秒で全 DAC 書き込み時刻・値を照合した。
- reload 0 の1秒間では初期値を含む6,992回の DAC 書き込みが6または7フレーム間隔で
  VGM プレイヤーのレジスター出力まで届いた。一定間隔を要求する PCM 抽出とは別の検証。

300秒を [captureHes](../vgm_analyzer/hes/capture.js) で測定。命令数には待機と終了も含む。

| 割り込み | PSG 書き込み | VGM 命令数 | バイト数 | Synth の400万命令上限 |
| --- | ---: | ---: | ---: | --- |
| Timer 0 | 2,097,394 | 4,194,785 | 12,584,609 | 超過 |
| Timer 1 | 1,048,699 | 2,097,395 | 6,292,439 | 範囲内 |
| VBlank | 17,952 | 35,901 | 107,957 | 範囲内 |

Timer 0 の全量は Synth の命令制限を指定せずに測定。Synth では Worker 内で制限を適用し、
既存の VGM を残す。実機での割り込み遅延、バス上の書き込み時刻、アナログ出力は未照合。

### MAME comparison / 外部エミュレーターとの比較（2026-12-25）

Run [check_huc6280_hes_mame.mjs](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_hes_mame.mjs)
with `node scripts/check_huc6280_hes_mame.mjs` and MAME 0.289 on PATH.
This optional test generates a temporary PC Engine cartridge from the same counter
routine as the HES fixture. No commercial ROM, audio playback or MAME code is required by the Synth.

- 参照バイナリは Homebrew の MAME 0.289 (unknown)。参照ソースは公式タグ
  `mame0289` の `f34f02505e32c1993c6a782b6814232cbfc74e36`。
  [PC Engine](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/nec/pce.cpp)
  のクロック設定と [HuC6280](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/devices/cpu/h6280/h6280.cpp)
  のタイマー、PSG アドレスを照合。テストは外部プロセスの Lua で物理アドレス $1FE806 を監視する。
- 初期 DAC 書き込みから2秒間の総数と8ビットの書き込み値を、HES から作った VGM の再生処理と比較。
  4条件で計21,205件の数・値・順序が一致。時刻の単位は44,100 Hz の1フレーム。
  初回差は Synth − MAME。定常差は2回目の割り込みを両者の原点にした最大絶対差。

| 条件 | 件数 | 初回差 | MAME の定常間隔（7,159,090 Hz 換算） | 定常差 |
| --- | ---: | ---: | ---: | ---: |
| Timer 0 | 13,983 | −1 | 1,022–1,026 | 1 |
| Timer 1 | 6,992 | −1 | 2,046–2,050 | 1 |
| Timer 127 | 110 | −1 | 131,070–131,074 | 1 |
| VBlank | 120 | +729 | 119,662–119,666 | 1 |

VBlank の初回は Synth が約16.5 ms 遅い。MAME はリセットからカートリッジの初期化と
待機ループを実行し、HES はリクエスト関数から始まり、復帰後は次のイベントまで進む。
起動時の VDC 位相を同一とみなせないため、初回の差を固定補正していない。
実機の割り込み線や音声波形の比較は未実施。

### VBlank startup / 初回割り込みの切り分け（2026-12-25）

Run the MAME comparison above. Each startup probe changes only the timing of
the VDC control write or status read. Counts include the initial DAC write.
The HES host has a periodic display event, with no modeled video power-on phase.

同じ MAME 0.289 の [PC Engine メモリーマップ](https://github.com/mamedev/mame/blob/f34f02505e32c1993c6a782b6814232cbfc74e36/src/mame/nec/pce.cpp)
に従い、Lua で CR 下位書き込み（$1FE002）、ステータス読み取り（$1FE000）と DAC を記録。
初期化中は CPU の割り込みを禁止し、遅延には NOP 1,000回を使用。
時刻は MAME の起動から 7,159,090 Hz 換算。初期 DAC は86、早い CR 書き込みは127、
遅い書き込みは2,127。件数は1秒の実行終了までの初期値を含む DAC 書き込み。

| 条件 | MAME 初回 IRQ 内の DAC 時刻 | MAME 件数 | HES 件数 |
| --- | ---: | ---: | ---: |
| 早く有効化 | 1,312 | 61 | 60 |
| 有効化直後にステータスを読む（$00） | 1,314 | 61 | 60 |
| 遅く有効化 | 237,528 | 60 | 60 |
| 有効化後、割り込み許可を遅らせる | 2,152 | 61 | 60 |
| 上記の待機後、許可前にステータスを読む（$20） | 237,526 | 60 | 60 |
| 明示的に無効化 | なし | 1 | 1 |

早い有効化では起動直後の VBlank が保留され、時刻2,133の読み取りで解除できた。
最初の729フレーム差はこの初期イベントの有無に依存する。後続の割り込みは
約237,526クロックから通常周期に入る。HES では最初から一定周期を使うため、
件数が同じ条件でも初回時刻までは一致しない。固定オフセット補正は行っていない。

Synth と Analyzer の共通バスは、CR を設定した場合は bit 3 で割り込みを制御し、
ステータス bit 5 を読み取ると解除する。CR を一度も書かない HES は従来どおり
周期割り込みとハンドラー進入時の自動解除を使う。映像回路の起動過程は再現範囲外。

### HES DDA capture / 鍵盤試奏（2026-12-25）

- [HES timing tests](hes_timing.test.mjs) と [direct PCM tests](vgm_direct_pcm.test.mjs)。
  自作 Timer 0 の1秒分を抽出し、6,992回の DAC 書き込みを保持した44,100フレームすべてを
  タイマー周期から計算した5ビット値と照合した。同時刻の最後の値、開始前の空白、
  明示的な停止、終了時の打ち切り、元の VGM が変化しないことも確認。
- [抽出処理](vgm_direct_pcm.js) は HES の取り込み時のみ記録終了を区切りとして使う。
  これは試奏用の処理で、実機の DAC レートの測定や元のサンプル境界の復元ではない。
  [ブラウザーテスト](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_synth_browser.cjs)
  は自作 HES を取り込み、PCM 選択、C4 の押下と解放による出力の変化を検査する。

### HES DDA volume and pan / 音量・パンの境界（2026-12-25）

The synthetic timer probe changes CH3 volume and pan while keeping its DAC
counter running. The three C4 clips concatenate to the original 44,100 frames.

[自作ドライバー](hes_test_fixture.mjs) の mixCounter を1秒間実行し、CH3 の音量を
31→24、左右のパンを L15/R15→L15/R8 と変更。開始フレームは 0、14,533、29,067。
[自動テスト](hes_timing.test.mjs) で3区間の5ビット値を連結し、音量・パンを変更しない
カウンターと全フレーム一致を確認した。比較対象は DAC 入力値。音量適用後の波形ではない。
[境界テスト](vgm_direct_pcm.test.mjs) では、同時刻の変更をまとめ、無音中の最終値を
復帰時に引き継ぐことを確認。試奏時は各区間のチャンネル設定を固定する。

### DDA sample editing / PCM 編集（2026-12-25）

[Range / Draw](dda_editor.js) は Tetorica のプリセット編集機能。HuC6280 のレジスター仕様に追加はない。
[エディターテスト](editor.test.mjs) で終端を含まない範囲、描画中断、5ビットの線形補間、
編集先の変更を検査。[配布版テスト](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_synth_browser.cjs)
では自作 HES から抽出した15,033サンプルの両端を1個ずつ切り出し、保存後の15,031サンプル、
描画後の値、Undo 後の一致、鍵盤試奏、一覧から再選択した元データを Chromium と WebKit で確認した。

### DDA 波形の拡大と鍵盤試奏位置

Tetorica の編集・表示機能。[音源の observeEditor](instrument.js) が返す
各 CH の PCM 読み出し位置を[既存の監視処理](code_live.js)で約50 ms 間隔で取得する。
[表示処理](synth.js) は DDA と出力が有効で終了していない CH を対象にする。
位置線は音源の観測値なので短い区間を通過する瞬間は表示できないことがある。
追加の外部資料や音源レジスターの変更はない。

[単体テスト](editor.test.mjs) で8サンプル中の2〜5番だけを描き換え、前後の値、
範囲外の位置線の非表示、1サンプル表示での左右移動、切り出しと Undo を確認。
[配布版テスト](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_synth_browser.cjs)
では自作 HES の44,100サンプルを拡大して11,025〜33,074番が表示されること、
Fit 後に鍵盤で位置線が移動して離鍵で消えることを Chromium と WebKit で確認した。

### DDA の選択範囲の試奏

Tetorica の編集機能。[既存の DDA 再生処理](instrument.js) に試奏の開始位置と
終端、反復の有無を渡す。通常の発音と6声を共有し、試奏中の境界変更は発音 ID で照合する。
追加の外部資料は使用していない。

[音源テスト](instrument.test.mjs) では 48 kHz、等速、選択範囲 [2, 5) で
レジスター6への書き込みが 3, 4, 5, 3, 4 となることを確認した。
境界変更後の読み出し位置、別の鍵盤の発音継続、終了後の更新拒否、プリセットの一致も検査する。
[配布版テスト](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_synth_browser.cjs)
では自作 HES の抽出データで反復、停止、単発の自然終了、保存 PCM の一致、
Mixer への移動と Trim 時の停止を検査する。

### DDA 選択範囲の WAV 書き出し

Tetorica のファイル変換機能。[DDA の量子化](dda_pcm.js) に合わせて
[書き出し処理](dda_wav.js) で各値を (DAC 値 − 16) × 2048 に変換し、
[共通 WAV エンコーダー](../js/wav.js) でモノラル PCM16 に保存する。
サンプル数は維持し、ルート音の読み出し速度を整数 Hz に丸めるため、端数のある場合は
再生時間に差が生じる。追加の外部資料は使用していない。

[変換テスト](dda_wav.test.mjs) では 44,100 Hz で全32段階を WAV にして再量子化し、
元の値との一致を確認。5,512.5 Hz の1サンプルを 5,513 Hz で出力するケースも検査する。
[Files テスト](code_files.test.mjs) で重複名、編集対象の維持、取り消しを検査。
[配布版テスト](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_synth_browser.cjs)
は自作 HES の15,033サンプルの両端を除き、全15,031個の値と元データの保持を確認する。
直接保存した WAV と Cassette 内の WAV をバイト比較し、Files から MSM5205 に読み込む。

### Files の WAV を DDA に読み戻す

Tetorica の編集機能。[読み込み処理](audio_import.js) では既存の
[RIFF WAV デコーダー](../js/adpcm_b_sample.js) と [5bit 量子化](dda_pcm.js) を使用。
外部ファイル用のブラウザーのデコーダーを通すと途中で 44,100 Hz に変換されるため、
Files の PCM / float WAV は元のサンプル間隔で処理する。保存時に整数 Hz に丸めた
端数は復元できない。追加の外部資料は使用していない。

[変換テスト](audio_import.test.mjs) で 5,513〜768,000 Hz の6条件について32段階の
値とルート音のレートを確認。ステレオの平均、壊れた WAV と中断も検査。
[エディターテスト](editor.test.mjs) ではサブフォルダー、同名ファイルの更新による
読み込み中断、物理 CH での操作制限を確認。
[配布版テスト](https://github.com/kyorohiro/hello_ymfm_wasm/blob/main/scripts/check_huc6280_synth_browser.cjs)
では Chromium と WebKit で自作 HES から切り出して保存した WAV を読み戻した。
Speed を変更してから Load WAV を押し、44,100 Hz、Speed 100%、15,031サンプルの
全値が切り出し結果と一致することを確認した。

### MSM5205 波形編集

今回の編集操作は Tetorica 独自。新しい外部資料の参照はなし。
[既存エンコーダー](../js/msm5205_sample.js)のモノラル化・リサンプリング後の量子化目標を橙、
[既存の復号コア](../js/msm5205_pcm.js)を 32 kHz で動かし各符号の最終フレームから得た値を青で表示する。
実機のアナログ出力との比較はしていない。

- [asset テスト](msm5205_asset.test.mjs) は奇数長 WAV の表示範囲から末尾のパディングを除外することを確認。
- [source テスト](msm5205_source.test.mjs) は 12 34 56（16進）の [1,4) を 23 40 の先頭3符号として復号し、Undo 後の元波形と Rate を確認。
- [配布版ブラウザーテスト](../../scripts/check_huc6280_synth_browser.cjs) は Chromium と WebKit で WAV 読込、重ね表示、拡大、範囲再生、Trim 後の RAM 使用量と Undo を確認。物理出力はミュート。

### MSM5205 選択範囲の保存

Tetorica 独自の付随 JSON。外部資料の追加参照はなし。形式名は `tetorica-msm5205-v1`。
`frames` は有効な4ビット符号数で、バイト数はその半分の切り上げ。`rate` は 0〜15 の整数、
`loop` は真偽値。MSM5205 タブで同名の .adpcm.json を読み取る。生データにヘッダーは追加しない。
新規保存時は末尾の詰め物を含む ADPCM 全バイトの [CRC32](../vgm_analyzer/stored_zip.js) を
JSON の `crc32` に整数で記録。[Synth と Code の共通処理](msm5205_settings.js)で照合する。
旧版の CRC32 なしの設定は従来どおり名前と長さで対応付けるため、同じ長さの差し替えは検出できない。
[Files](code_files.js) では同名の設定が上記形式の場合に限り、音声と設定をまとめて操作する。
[テスト](code_files.test.mjs)で複製先の衝突、JSON 側からの移動・削除、Undo、手動保存・破棄を確認。

- [選択範囲の切り出し](msm5205_source.js)は Trim と保存で共通。上位4ビットから詰め直す。
- [WAV 書き出し](msm5205_asset.js)は既存の [WASM 復号処理](../js/msm5205_pcm.js) と [PCM16 出力](../js/wav.js) を使用。
  [単体テスト](msm5205_asset.test.mjs) で Rate 0・9・15 の奇数開始・奇数長について元データの途中から試奏した復号値と照合。
- [ブラウザーテスト](../../scripts/check_huc6280_synth_browser.cjs) は Chromium と WebKit で物理出力をミュートし、
  生データと Cassette 内のバイト列、付随 JSON、再取込後の Rate と Loop、復号 WAV 全体の一致を検査。

### MSM5205 の Code 連携

HuC6280 Synth 独自の Files 連携。新規外部資料はなし。
[Code プロジェクト](code_project.js) は実行ファイル基準でパスを解決し、保存済みの音声と設定を同時に取得する。
[共有ソース](msm5205_source.js) では再生ごとの指定、読み込み時の指定、保存した値の順で優先する。
バイト列を直接渡した場合、表示用の path から設定を探索しない。

- [共有ソーステスト](msm5205_source.test.mjs) で3符号・Rate 9・Loop 有効の同じ素材を UI と Code から再生し、共有 WASM の左出力 1,000 フレームの完全一致と非無音を確認。付属例の実行も検査。
- [プロジェクトテスト](code_project.test.mjs) で Auto apply 無効時の未保存 JSON を除外。[型テスト](code_declarations.test.mjs) で loadMemory の loop と packedFrames を検査。
- [配布版の連携テスト](../../scripts/check_huc6280_synth_msm5205_browser.cjs) は Chromium・WebKit で保存後に画面設定を変更し、Code から Rate 10・Loop 無効・元の長さが復元されることを確認。物理出力はミュート。

### MSM5205 の再生範囲と RAM 読み出し位置

[既存の再生 API](../msm5205.md) と [WASM の状態読み出し](../js/msm5205_pcm.js) を使用。
表示対象は Synth で共有する PC Engine 方式のプレイヤー。RAM とループは再生制御側の状態で、
MSM5205 単体の内部 RAM や VGM 側のデコーダーを観測したものではない。
raw レジスター入力には RAM カーソルを表示しない。

- [単体テスト](msm5205_controls.test.mjs) では 32 kHz、Rate 15、開始 3、長さ 3 で
  1 フレームずつ復号。次の絶対位置は 3 → 4 → 5、ループ時は 3 に戻り、単発時は 6 で終了。
  3 はバイト $0001 の下位、4 は $0002 の上位。末尾 $FFFF の下位と拡大時のクリッピングも検査。
- [画面](msm5205_controls.js) は既存の状態取得を共用。表示中の約 100 ms 間隔に通信時間が加わる。
  波形を毎回描き直さず、帯と白線を重ねる。画面外の位置は波形の端に固定しない。
  出力機器までの遅延は測定していない。
- [ブラウザーテスト](../../scripts/check_huc6280_synth_msm5205_browser.cjs) では物理出力をミュート。
  Play 時の進行、鍵盤を離したときの解除、Code から開始 321・長さ 12000 のループと Stop を確認。

### Files から MSM5205 素材を開く

Tetorica の操作仕様。外部資料の追加参照なし。[Files](code_files.js) でバイナリの
`.adpcm` を明示的に開いた場合に [MSM5205 の既存の読込処理](msm5205_controls.js) を使用。
[Files テスト](code_files.test.mjs) で保存・選択状態の変更・複製・WAV・設定 JSON が
自動読込を起こさないことを確認。[配布版テスト](../../scripts/check_huc6280_synth_browser.cjs)
では Chromium と WebKit で Cassette 再取込後に WAV モードから Files の ADPCM を開き、
タブ切替、Rate・Loop・パスの復元、再生停止状態と復号 WAV のバイト一致を確認。物理出力はミュート。

### MSM5205 RAM 再生中の Rate

- 根拠は同梱の [C レンダラー](../sources/native/msm5205/msm5205_pcm.c) と
  [WASM の公開関数](../sources/native/msm5205/msm5205_wasm.c)。
  `msm5205_pcm_play` は呼び直すと復号器を初期化する。`msm5205_pcm_write_register` は
  raw モードに移るので、RAM の速度変更には使わない。外部資料の追加参照なし。
- [ブラウザー側のクロック](../js/msm5205_pcm.js)は HuC6280 Synth でのみ有効。
  WASM が1フレームで1符号進むように設定し、出力の各フレームで位相に 1,536,000 を加算。
  閾値は出力周波数 × 48 × (16 − Rate)。閾値を越えた回数だけ同じ WASM 復号器を進める。
  Rate 変更時は位相を新旧閾値の比で換算し、小数部を切り捨てる。これは Tetorica の実装判断で、
  実機の分周器が変更時にどのように位相を扱うかは未検証。
- [自動比較](msm5205_source.test.mjs)は 8,000・44,100・48,000・96,000 Hz × 全16段階 ×
  ループあり／なしの128条件で、固定 Rate の SDK と左右 PCM・状態を比較。
  途中変更は再生位置・予測値・ステップ・ループ範囲・鍵盤の発音識別子を保持し、次の符号へ進む
  フレームと離鍵停止を確認。raw モードに戻った後の状態も比較。
- [ブラウザー検査](../../scripts/check_huc6280_synth_msm5205_browser.cjs) は物理出力をミュートし、
  Rate 12 で 440 Hz、10 に切り替えた後に再生し直さず約293 Hz の成分を検出。
  Code が指定した範囲と、鍵盤を押しながらの変更・離鍵停止も確認する。

### RAM 再生中の Loop と範囲編集

Tetorica の試奏機能。実機の RAM アドレス書き換え時の動作は未検証。外部資料の追加参照なし。
[SDK の復号器](../sources/native/msm5205/msm5205_pcm.c) は Play 時に予測値とステップを初期化するため、
[ブラウザー側](../js/msm5205_pcm.js) で最大 64 KiB の元データを保持し、128 符号ずつ循環する
WASM 入力に必要な符号だけを渡す。復号は引き続き同じ SDK で行う。
範囲内なら位置と復号状態を維持し、外れたら現在の予測値から新しい開始符号を復号する。
このため途中変更後の音は範囲の先頭から Replay した音と異なることがある。

- [ソーステスト](msm5205_source.test.mjs) はループ前後の符号を順に並べた SDK 出力と PCM を照合。
  奇数位置への戻り、終了位置を含まない停止、1 符号のループ、末尾のパディング除外、停止後の再発音防止も検査。
- [鍵盤テスト](media_keyboard.test.mjs) は押すたびに現在の選択範囲が渡されることを確認。
- [配布版テスト](../../scripts/check_huc6280_synth_msm5205_browser.cjs) は範囲の描き直し、
  境界ドラッグ中の反映、Full range、Loop 解除からの自然終了、鍵盤保持と Code 再生での変更を検査。
