# Tetorica DMG Synth

2026-11-04 初版実装・ローカル検証完了。FM2612／SPU Synthをベースに、Game Boyの音作りを触って理解し、プリセットとJavaScriptとして持ち帰れる独立したブラウザーSynthを作る。

現在の製品名は **Tetorica DMG Synth**（`tetorica-dmg-synth`）、正本は`docs/synth-dmg/`。以下の初版・旧ZIP名は当時の検証記録として残す。

## 鍵盤演奏中の Envelope と Sweep（開発版で実装）

- [x] CH1・CH2 Pulse と CH4 Noise の初期音量、Envelope の方向・周期を、鍵盤の押下・離鍵にかかわらず編集時に NR12・NR22・NR42 へ書く。初期音量のロードは APU のトリガー処理に任せる。
- [x] CH1 Pitch Sweep の方向・周期・Shift を編集時に NR10 へ書く。Auto の発音枠選択とハードウェア Sweep の設定を切り分け、パラメーター編集による自動再トリガーを避ける。
- [x] Auto と個別 CH の鍵盤演奏で、レジスタ書き込みと実際の出力を検証する。Code 演奏中の同じ編集と比較し、余分な Key On の有無、DAC を切った際の消音、離鍵後の次の発音を確認する。確認した挙動に合わせて README の「次の音で反映」を更新する。

WASM テストで、押鍵中の編集で書かれたレジスタ、DAC を切った後の左右の無音、次の発音を確認した。CH1 Sweep は同じ APU 状態に NR10 を直接書いた場合と、その後の 4096 フレームを比較した。

対象の実装は `_applyBank`、比較先は `_applyCodeFields`。CH3 Wave RAM の更新には発音中のアクセス制限があるため、別扱いとする。[実装](../synth-dmg/instrument.js)・[Pan Docs の音源レジスタ](https://github.com/gbdev/pandocs/blob/master/src/Audio_Registers.md)・[発音中の書き込みの挙動](https://github.com/gbdev/pandocs/blob/master/src/Audio_details.md)

## CH3 Wave の波形編集と押鍵中の試聴（開発版で実装）

0.100.2 では、波形を選ぶか描画を確定すると CH3 を停止して Wave RAM を更新し、押下中の鍵盤と CH3 の対応も解除する。このため新しい波形を聴くには鍵盤を押し直す必要がある。

- [x] Auto と CH3 のエディタで、波形の更新後も同じ鍵盤を押し続けていれば、その音程で新しい波形を試聴できるようにする。更新中に離鍵した場合や CH3 が別の音に割り当てられた場合は、古い音を再発音させない。
- [x] 波形の選択・手描きの両方で、再生再開時の位相とクリック音、離鍵での停止、無音時に編集しても発音しないこと、他の CH と Code 所有の発音への影響を確認する。低レベル API の明示的な `wave.stopAndSetWaveform()` とエディタの試聴動作は区別する。
- [x] Wave エディタで音への反映タイミングを選べるようにする。どの方式でも描画中の波形は画面に即時表示する。
  - **On drag release（デフォルト）**：波形を描き終えてマウスボタンを離すか、タッチ操作で指を離した時点で、完成した波形を一度だけ反映する。鍵盤を押したままでもこの時点で反映する。波形ボタンは選択時に反映する。
  - **Live**：描画中も音に反映する。入力イベントはまとめて最新の波形だけを送り、同じ内容の再転送を省く。指を離した際は最終値まで反映する。更新頻度は音切れ・クリック・操作遅延を測って決める。
  - **Manual / Apply**：手描きと波形ボタンの変更を下書きに保ち、Apply で一度だけ反映する。変更があるときだけ Apply を有効にする。

Chromium と WebKit で、ドラッグ終了と Manual の Apply が各1回だけ反映すること、Live ではドラッグ中に反映し、途中で離鍵すると最後の更新後も無音になることを確認した。Code が CH3 を引き継いだ後に描画を確定するとその音を止めていたため、Code の発音中は編集結果を復帰用の状態に保存するよう修正。CH2 と CH3 を Code で同時発音した対照と、編集後の4096フレームが左右とも一致した。

実 APU コアを 44.1 / 48 kHz で動かし、C3・C4・G4 を保持しながら正弦波の末尾1点を50 ms間隔で各20回変更した。更新後128フレームの左出力に値が厳密にゼロのサンプルはなかった。更新直前を含む隣接サンプルの最大段差は両レートで0.100。同じ状態から波形を更新せずに進めた対照は0.0166だった。開発版では Live を50 msに据え置き、既定はドラッグ終了時の1回反映とする。実聴でのクリックの目立ち方と低性能端末での処理負荷は未測定。[PCM比較](../synth-dmg/instrument.test.mjs)・[Code所有時の検証](../synth-dmg/channel_instrument.test.mjs)

CH3 の C4 を保持して同じ波形を描き替えた比較音源（2秒、48 kHz、ステレオ）。[ドラッグ終了時](dmg-ch3-wave-comparison/drag-release.wav)は1.25秒で1回反映し、[Live 50 ms](dmg-ch3-wave-comparison/live-50ms.wav)は0.80秒から1.25秒までに10回反映する。

## itch.io 初回リリース（2026-11-04）

- [x] ユーザーが **v0.0.1** をitch.ioへ公開したと報告。
- 製品ページ：[Tetorica DMG Synth](https://kyorohiro.itch.io/tetorica-dmg-synth)。
- 公開devlog：[v0.0.1 First release — Game Boy 4-channel sound synth](https://kyorohiro.itch.io/tetorica-dmg-synth/devlog/1751766/v001-first-release-game-boy-4-channel-sound-synth)。
- 初版の公開は完了。下記の「未公開」「公開は未実行」は各検証時点の履歴で、現在の公開状態を示さない。後続候補は「後続」を参照する。

## 初版の方針

- ユーザー指定でラウンドロビン方式を採用する。鍵盤を音域で分割せず、選択したPulse／Wave／Noiseの音色を全鍵盤から演奏する。
- 初版は1台のAPUを使用する。PulseはCH1／CH2の2音、WaveはCH3の1音、NoiseはCH4の1音。同種の空きチャンネルを優先し、満杯なら最も古い発音を置き換える。置き換え前のキーの離鍵は、新しい発音を止めない。
- ハードウェアSweepはCH1専用。Sweepを有効にしたPulseは1音に限定し、UIにも容量を表示する。Noiseの鍵盤は発音／停止用で、音階には追従しない。クロックとLFSR幅で質感を変える。
- Game Boy本来のDuty／Envelope／Sweep／Wave RAM／Noiseを扱う。鍵盤割り当て、Pitch wheel、プリセット、波形描画はソフト側の操作支援として説明する。APUの複数台化による多声音化は後続候補。
- 元の共有runtimeとWASMは再利用し、FM2612／SPUの音声処理や配布物を変更しない。

## 作業

- [x] TODOと発音方式、共有runtimeとの境界を記録する。
- [x] 検証可能なプリセット形式、音源別allocator、発音所有権、Pitch、停止処理を実装する。
- [x] AudioWorkletと遅延初期化、失敗時の再接続、Master 0–380%を接続する。
- [x] 共通の外観、Pulse／Wave／Noise編集、単一波形canvas、コンパクトな鍵盤、Octave、Pitch、実出力モニターを実装する。
- [x] プリセット保存／読込、波形の即反映、JavaScriptコピー、Playground／APIへの導線を追加する。
- [x] 実WASMによる所有権・発音・プリセット検証と、Chromium／WebKitでUI／音声／focus／狭い画面を確認する。
- [x] 独立したitch.io ZIP生成と配布物の検証を用意する。
- [x] 日英ホームとREADMEに、確認済みのGame Boy Synthへの入口を追加する。

## 検証結果

- 入口は`docs/synth-gameboy/index.html`。既存の共有Game Boy API／WASM、鍵盤レイアウト、受動的な出力モニターを再利用した。共有runtime・DSP・WASMは変更していない。
- `npm run test:gameboy-synth`は**22件成功、失敗0**。実WASMで44.1／48 kHz、Pulseの割当と盗用後の離鍵、Wave／Noiseの所有権、Noiseの音階非追従、ライブPitch、プリセットの原子性、初期Sweepを有効にした場合の実PCMの音程下降を確認した。Worklet環境からURL／Node globalsを除いた検証も成功した。
- ソース版と独立ZIPの両方で、**Chromium／WebKitが成功**。初期化中の音源変更／Master 0、初期化前に離したキー、2音／1音の割当、波形のrelease時反映、ノイズのライブ変更、保存・読込、不正プリセット、Focus、ウィンドウblur、音声エラーからの再接続を検証した。物理スピーカー出力はテスト中muteしている。
- 390 px幅で横方向のoverflowは0。スクリーンショットを確認し、モニターとWave canvasのbacking sizeを実表示に合わせ、軸ラベルの縮小を防いだ。表示中のコピー用コードも現在の音色へ追従する。
- 初期化中の編集、Master変更、旧キーの発音予約、非同期ファイル選択、BFCache復帰を監査し、古い処理が新しい状態を上書きしないようにした。
- `sh scripts/package_itch_gameboy_synth.sh preview-20261104`で、29 filesの`release/tetorica_gameboy_synth_preview-20261104_itch.zip`を作成した。公開JS／CSSはbundle、元のWASMペア、BSD通知、固定SDKの認証済み対応ソース12 inputs、browserの入力アーカイブとhash receiptを同梱する。生成済みZIPの上書きは拒否する。
- `.github/workflows/gameboy-synth.yml`に、同じunit／ZIP／実ブラウザー検証を追加した。リモートActions、commit／push、公開は未実行。
- 記録：[ソース版](gameboy_synth_browser_01.json)、[ZIP版](gameboy_synth_zip_browser_01.json)。一時ログは`/private/tmp/gameboy-synth-tests-20261104.log`、`/private/tmp/gameboy-synth-final-browser-20261104.log`、`/private/tmp/gameboy-synth-final-zip-browser-20261104.log`。

## 後続

- [ ] VGM Analyzerから抽出したPulse／Noise設定・Wave JSONを直接読み込む導線。
- [ ] Audioから32サンプルWaveへの変換UI。既存Sample Editorの実装を再利用する。
- [ ] 原曲の音色と演奏中の変化を比較する検証。SaGa2「Save the world」をユーザーの手元の資料で試す。
- [ ] GBS曲再生は独立した検討事項とし、今回のAPU Synthに含めない。

## VGM／VGZからの音色読込（2026-11-04 完了）

- [x] 既存VGM parserとGame Boy音色抽出処理を再利用し、Pulse／Wave／NoiseをDMG Synthのプリセットへ変換する。
- [x] VGM／VGZの読込、音色の一覧・選択・即反映を追加し、選択後もキーボードで試奏できるようにする。
- [x] 読込中・エラー・未対応データを表示し、失敗やキャンセルで現在の音色を保持する。
- [x] 初期設定の抽出であること、曲中の自動変化や曲再生を再現する機能ではないことを説明する。
- [x] 自作VGM fixtureで変換・境界条件・実WASM発音、Chromium／WebKit、独立ZIPを検証する。

`vgm_import.js`は既存parserとAnalyzerのGame Boy collectorsを再利用する。発音開始時のPulse／Noise設定と、CH3 trigger時の完全なWave RAM・levelをプリセットへ変換し、panも反映する。同じ音色はまとめ、使用回数と最初の時刻を表示する。CH1 Sweepは有効／無効を復元し、CH2では無効にする。曲中の変化、元のnote pitch、length counter、Master volumeは持ち込まない。

`vgm_library.js`は読込と選択を分ける。読込だけでは発音・現在の楽器を変えず、明示的な音色選択で適用する。音源別filter、24件ごとのpage、cancel、closeに対応。非同期の古い読込結果は破棄し、失敗・cancel・closeで現在の楽器を保つ。入力／展開後64 MiB、4百万commands、4,096音色の上限を設定し、dual-chipは未対応と表示する。共有parser未対応のcommand（例：0x64 wait override）も明示的にエラーにする。

`npm run test:dmg-synth`は**31件成功、失敗0**（抽出9件を含む）。自作fixtureの4チャンネル変換、pan・Sweep・Wave nibbles、dedup、不完全設定、他chip/data blockの境界、VGZ展開上限、abort、実WASMによる全音源発音を確認した。ソース版・ZIP版とも**Chromium／WebKitで成功**し、4音色の選択と試奏、30音色のpage、filter、失敗時の発音維持、遅れたfile readのcancel、390 pxのoverflow 0を確認した。画面も確認済み。

記録：[ソース版](dmg_synth_vgm_import_browser_01.json)、[ZIP版](dmg_synth_vgm_import_zip_browser_01.json)。新ZIPは`release/tetorica_dmg_synth_vgm-import-20261104_itch.zip`（30 files）。browser対応ソース30 inputsのreceiptも作業ファイルと一致。共有runtime／WASM／プリセット形式は変更していない。今回のcommit／push／itch.io公開は未実行。実ゲーム由来のVGMを使う試聴は手元のファイルでの確認として残す。

## Pitchの配置をFM2612／SPUへ統一（2026-11-04 完了）

- [x] モニター右側と鍵盤左側の2箇所へPitch wheelを配置する。
- [x] 両方の値・表示・中央復帰を同期し、Noise選択時は両方を無効にする。
- [x] 実ブラウザーで双方向の同期・発音中の変更・Focus・狭い画面を確認し、独立ZIPも検証する。

22件のunit／配布テストが成功し、ソース版・ZIP版ともChromium／WebKitで成功した。実WASMで発音中の双方向のPitch同期、再triggerなしの所有権維持、離した時とpointer cancel時の中央復帰、両wheelのFocus中の演奏、Noiseで両方が無効になることを確認した。390 px幅でもモニター右・鍵盤左の配置を保ち、overflowは0。スクリーンショットも確認した。

記録：[ソース版](dmg_synth_pitch_wheels_browser_01.json)、[ZIP版](dmg_synth_pitch_wheels_zip_browser_01.json)。新ZIPは`release/tetorica_dmg_synth_pitch-wheels-20261104_itch.zip`。音源処理とプリセット形式は変更していない。

## 選択UIと演奏キーの干渉解消（2026-11-04 完了）

- [x] Source、Duty、Envelope方向、Sweep方向、Wave level、Noise幅のselectを選択ボタンへ変更する。
- [x] マウスで選んだ直後も演奏キーを使え、Tab／矢印からの選択も維持する。
- [x] 保持したPulseのDuty変更、選択後の発音・離鍵、Sweep無効時、狭い画面を実ブラウザーで確認する。

エディター内の7個のnative selectを、選択状態が見えるradioボタンのグループへ変更した。クリックで文字入力のFocusを残さず、Tabは選択中の項目へ入り、矢印・Home／Endで選べる。ボタンにFocusがあっても通常の演奏キーは発音に使える。

22件のunit／配布テストが成功し、ソース版・ZIP版ともChromium／WebKitで成功した。実WASMで、2音保持中のDuty変更が所有権を保持して再triggerを送らないこと、選択直後とradioボタンFocus中の発音・離鍵、Sweep無効時、390 pxでoverflow 0を確認した。viewport変更後の画面取得はcanvasのResizeObserver反映を待ち、グラフの軸も読める状態で検証した。

記録：[ソース版](dmg_synth_choice_buttons_browser_01.json)、[ZIP版](dmg_synth_choice_buttons_zip_browser_01.json)。新ZIPは`release/tetorica_dmg_synth_choices-20261104_itch.zip`。音源処理とプリセット形式は変更していない。作業開始時のステージ済み変更は維持し、今回の変更は追加でstage／commit／pushしていない。

## DMG Synthへの命名・アイコン反映（2026-11-04 完了）

- ユーザー指定の製品名：`Tetorica DMG Synth`、識別名：`tetorica-dmg-synth`。
- ユーザー指定のアイコン：`docs/tetorica_dmg_synth.webp`。
- [x] 正本を`docs/synth-dmg/`へ配置し、旧`/synth-gameboy/`の入口も新URLへ案内する。
- [x] 表示名、favicon／タッチアイコン、日英ホーム、英日AI README、配布ZIPとコマンドをDMGへ統一する。Game Boyを表す音源API名と既存プリセット形式は互換性を保つ。
- [x] 認証済みの対応ソース・アイコンをZIPに同梱し、unit／Chromium／WebKitでソースとZIPを検証する。

`npm run test:dmg-synth`は22件成功。ソース版と独立ZIPの双方がChromium／WebKitで成功し、製品名、指定WebPの表示、ローカルfavicon／タッチアイコン、旧URLのquery／fragmentを保持した移動、発音・数値ステッパーを確認した。指定画像の原本とZIP内のbytes一致も配布テストで確認した。

正規コマンドは`sh scripts/package_itch_dmg_synth.sh VERSION`、`npm run test:dmg-synth`、`npm run test:dmg-synth:browser`。旧コマンドは転送aliasとして維持する。新ZIPは`release/tetorica_dmg_synth_preview-20261104_itch.zip`（30 files）、CIは`.github/workflows/dmg-synth.yml`。記録：[ソース版](dmg_synth_branding_browser_01.json)、[ZIP版](dmg_synth_branding_zip_browser_01.json)。commit／push／公開は未実行。

## 数値UIの演奏向け変更（2026-11-04 完了）

- [x] Pulse／Noise音量、Envelope pace、Sweep pace／shift、Noise divisor／shiftをYM2612風の「− 値 ＋」へ変更する。
- [x] マウス操作で演奏用のFocusを奪わず、Tab・矢印・Home／Endからも調整できるようにする。範囲端とSweep無効時は操作を無効にする。
- [x] 実ブラウザーで、ノートを保持したまま値を変更し、離鍵・次の発音が正しく動くことを確認する。

中央の値の横ドラッグにも対応した。プリセットの形式と音声処理は変更していない。22件のunit／配布テストが成功し、ソース版・ZIP版ともChromium／WebKitで成功した。実WASMで、保持中のNoiseを再triggerせずにclockを変更できること、クリック／ドラッグ後の離鍵と次の発音、範囲端、Sweepの無効化、キーボードからの矢印操作、390 px幅のoverflow 0を確認した。

記録：[ソース版](gameboy_synth_steppers_browser_01.json)、[ZIP版](gameboy_synth_steppers_zip_browser_01.json)。更新ZIPは`release/tetorica_gameboy_synth_steppers-20261104_itch.zip`。以前のZIPは保持した。commit／push／公開は未実行。

## 実装の接続仕様

### Tauri版（2026-11-04）

`w/tetorica-dmg-synth-tauri`に初版0.0.1を作成した。Menu／Pin／native保存／Web Audio・Rust CPAL切替、VGM／VGZを含むWeb配布物の同梱とhash lock、macOS／Windows／Linux向けActionsを用意した。親の`synth.js`にはローカルTauri画面専用の音声bridgeと出力切替中の発音予約ガードを追加し、`audio.test.mjs`でMaster出力の経路切替を検証した。共有runtime／WASMは変更していない。

親32件、desktop Python 8件・Node 42件、Rust 24件が成功。Chromium／WebKitのDesktop接続検証と、macOS ARM64 appのビルド・起動・Pin・Web／Native切替を確認した。実CPAL30秒無音試験は単独実行でunderrun 0。並列負荷のある試験では各1回のunderrunを検出したため、実聴・長時間・背景動作は継続確認事項。詳細と再開TODOは`w/tetorica-dmg-synth-tauri/docs/todo_20261104.md`と`verification_20261104.md`。今回は両repoともcommit／push／公開していない。

- 配置：`docs/synth-dmg/`。`preset.js`／`instrument.js`はDOMなし、`processor.js`で実APUを所有、`audio.js`はWeb Audioの寿命、`editor.js`は編集画面、`synth.js`は鍵盤・保存・全体の接続を担当する。
- プリセット：`{format:'tetorica-gameboy-voice',version:1,name,source,pulse:{duty,volume,envelope:{direction,period},sweep:{enabled,direction,period,shift}},wave:{samples:[32個の0..15整数],level},noise:{volume,envelope:{direction,period},divisor,shift,width},pan:{left,right}}`。余分な項目・不正な数値は、現在の音を変更する前に拒否する。
- `preset.js`：`createDefaultPreset()`、`readPreset(value)`、`waveShape(name)`、`presetToCode(value)`。
- `instrument.js`：`GameboyInstrument(core)`、`read()`→`{preset,voices:[{id,midi,channel}],capacity,pitch}`、`setPreset(value)`、`loadPreset(value)`、`noteOn(id,midi)`→`{channel,stolenId}`、`noteOff(id)`、`setPitch(semitones)`、`stop()`、`generateStereo(frames)`、`dispose()`。
- `audio.js`：`createAudio({volume,onError})`→`{context,outputNode,command(method,args),read(),setVolume(value),resume(),dispose()}`。`outputNode`はMaster適用後、モニターは受動分岐にする。
- `editor.js`：`createEditor({root,onChange,onError})`→`{update(preset),dispose()}`。編集時は妥当な完全プリセットを`onChange`へ渡し、canvasの描画はpointer releaseで反映する。
- UI共通ID：`startAudio,stopAudio,audioStatus,masterVolume,masterVolumeValue,voiceCapacity,voiceEditor,outputCanvas,keyboard,octaveDown,octaveUp,octaveValue,pitchBend,pitchValue,instrumentName,savePreset,loadPreset,presetFileInput,resetPreset,copyCode,codeOutput`。音源の選択はeditor内の`source`、canvasは`waveCanvas`。
