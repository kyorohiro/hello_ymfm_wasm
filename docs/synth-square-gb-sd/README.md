# Tetorica GB Sound Driver Synth — Square Edition (Experimental)

Game Boy のサウンドドライバーを調べ、自作音色の演奏に生かすための独立した実験アプリ。SD は Sound Driver。非公式。新規コードは BSD-3-Clause（[LICENSE](LICENSE)）。

[資料とライセンス](SOURCES.md) · [仕様と観測](SPEC.md) · [CH2 追試手順](PROBES.md) · [効果音の追試](PROBES.md#sfx) · [作業一覧](TODO.md)

リポジトリのルートで `python3 -m http.server 8000 --directory docs` を実行し、[ローカル版](http://localhost:8000/synth-square-gb-sd/) を開く。docs 以下の相対パスで共有モジュールを使用する。配布用にはルートで `node scripts/package_itch_square_gb_sd.mjs 0.1.0` を実行。展開後の手順は ZIP 内の START.txt に記載。

聖剣伝説と Sa・Ga2 の Sequence では、通常は `VOLUME` や `JUMP` を使う。
`F_VOLUME` や `F_JUMP` は同じ動作で、元の命令バイトを F 系のまま残すための表記。
対象 CH は Reference で確認できる。[比較と制限](PROBES.md#control-followup)

## Sequence から JavaScript を作る

Project の Files で自作の `.seq` を開き、Sequence の **Convert to JS** を押す。
同じフォルダーに全 CH を含む `.js` ができ、Code で開く。すでに同名のファイルがあれば
`-2.js`、`-3.js` と続く。変換時には実行しない。**Run** で再生し、**Stop** で止める。
変更後は Stop → Run。元の Sequence と JS は別々に編集できる。音色テーブルは同じ Project のものを使う。

- `gb.createSequence(profile, track)` でドライバーと曲番号を指定する。
- `seq.track(CH1, 0x5000)` は CH1 の先頭アドレスを指定する。元の番地や bounded 指定は維持する。
- 命令は Reference → Sequence と同じ名前・単位。聖剣伝説と Sa・Ga2 の `NOTE C, 24` は
  `ch1.NOTE("C", 24);`。Sa・Ga1 と 3 は音高・音長ともに数値コードを使う。
  `$80` は `0x80`、ラベル定義は `ch1.label("loop");`、参照は `ch1.JUMP("loop");` になる。
- JS で命令を組み立てたあと、`seq.play();` が全 CH をまとめて開始する。
  テンポ、HOLD、分岐の処理は Sequence と同じ。無限反復にはドライバーの JUMP を使う。
  JS の無限ループでは再生開始まで進まない。コメントと再生確認用の Window は引き継がない。

## Files

ファイルやフォルダーの右クリック、または Shift+F10 でメニューを開く。Escape で閉じる。

- **Duplicate / Rename… / Delete** で整理する。名前を変えても Code のパスや Sequence のテーブル名は書き換えない。操作を戻すには **Undo file operation** を使う。履歴は Project ごとに直近20操作まで。操作後に対象ファイルを編集した場合は上書きしない。
- **New instrument…** は Keyboard の音色、Sequence で試奏中の NOTE、または現在の CH の最初の NOTE から作成する。共有表の編集中は Keyboard で先に保存または反映する。
- **New folder…** や各ファイルの作成先は右クリックしたフォルダー。ファイル上なら同じ階層、Files 見出しならルートになる。例えば「自作/曲 A」の下に演奏.js、lead.json、hit.sfx、main.seq をまとめられる。**Rename…** に /別の場所/演奏.js と入力すれば移動できる。空フォルダーは ZIP 内の空の .keep で保持する。
- テーブルも任意のフォルダーに置ける。同じ種類・同じ名前の表が複数ある場合は Sequence から番地で指定する。複製時は空き番地を割り当て、Volume と Vibrato の表内ループ先を移す。driver の生データ内の番地は変えない。project.json と index.js は削除・改名できず、Sequence は1件以上必要。

## Keyboard と Reference

Project と GBS Analyzer で **Keyboard** を開き、停止中または Pause 中に試奏する。DMG Synth と同じ Guitar / Bass / Ukulele の配列で、画面のキーまたは対応する PC キーを使う。弦・フレット・オクターブ（−2〜+2）を切り替えられる。Sequence の試奏パネルと Sound Chip でも、同じ配列の PC キー（1〜0、Q〜P、A〜L、Z〜M）を使える。試奏は単音で、離鍵すると止まる。曲の再生位置やファイルは変わらない。

- **Sound Driver** では CH と発音箇所（命令アドレスと PLAY 回）を選ぶ。Sequence で試奏対象を指定していればその発音を優先する。キーを押している間、発音時の設定で変調表を進める。音量表やハードウェアの設定によって途中で無音になることがある。取り込んだ表に不足があれば停止して表示する。[4作品の比較と追試](PROBES.md#held-note)。Unlimited の Project でも候補の抽出は先頭 120 秒まで。Sa・Ga 3 の CH4 はどのキーでも選択した NOISE を鳴らす。
- **Project → Keyboard → Sound Driver → Instrument** で選んだ発音をもとに、Duty、音量表、ビブラート表、波形などを変更して次の打鍵で試せる。作品と CH によって項目が異なる。Sa・Ga 1・3 の表は現在の曲と保存音色で用途が分かる参照先から選ぶ。**Reset** で選択時に戻る。音や CH を切り替える前に **Save as…** で別名保存する。元の Sequence と表は書き換えず、保存音色も同じ Project の表を参照する。
- **Volume / Vibrato** のファイル名を開いて、グラフの棒を上下にドラッグする。左右キーで区間を選び、上下で値、Shift + 上下で長さを変えられる。Volume は上位4ビットだけ、Vibrato は符号付きの周期差を変更する。次の打鍵で試奏し、**Undo** で直前の変更を、**Reset** で音色を含む試行を取り消せる。
- 試奏中は **水色が再生中の区間、オレンジが編集対象**。Volume と Vibrato は別々に進み、折りたたんでも見出しに `Step 1` からの番号が出る。表示範囲外へのジャンプは `Outside`。離鍵時に表示が消える。押したまま表を変更した場合も、そのまま鳴っている音と編集後の表が異なるため、次の打鍵から表示を再開する。
- **Apply shared tables…** を確認すると、表示された Project 内の表を更新する。その表を参照する全曲・全音色に次回の再生から反映される。元の GBS ファイルは変わらない。長さを変えずに共有表を編集している間は **Save as…** は無効。別の音やタブに移る前に必要な変更を適用すること。
- **CH3 → Wave RAM** で32点の波形をドラッグして描ける。左右キーで位置、上下キーで値（0〜15）を変更。編集中の波形は次の打鍵で反映する。
- **Volume / Vibrato → + Step** は選択区間を直後に複製する。**Delete step** は選択区間を削除する。最後の1区間は削除できない。ループ先を削除すると次の区間（末尾なら直前）へ移す。区間数や戻り先が変わったときは **Save as…** で編集した表と音色を新規保存する。未編集の表は引き続き共有する。元の Sequence の参照先は変わらない。
- 同じセクション内でループする表が対象。ジャンプのない断片は確認後、コピーの先頭に戻るループを付ける。外部へジャンプする表、空き領域が足りない場合、Sa・Ga 1 のマクロ番号に空きがない場合は区間数を変えて保存できない。
- **Driver writes** は MIDI 60 を単音で保持した最初の96回の PLAY を試算する。Period（Noise は NR43）、初期音量または Wave 出力レベル、CH3 の発音時の Wave RAM を表示する。APU 内部の自動減衰や聴感上の音量は含まない。発音時に必要な表が欠ける候補には unavailable と表示する。途中で表が途切れると確認できた区間だけを描き、警告する。
- Project の Files で保存音色を開き、Keyboard で試奏して **Use in Code → Copy JS** を押す。Code に貼り付けると同じ CH・音色・最後に押した音程を1拍鳴らせる。選択直後は MIDI 60。File は保存音色へのパスを使う。Object は発音開始時の設定と編集中のテーブルを含み、保存前の試奏にも使える。どちらも未変更のテーブルは同じ Project の番地を参照する。Reference → JS で音域を確認できる。
- **Sound Chip** から Keyboard を開くと、その CH のレジスター設定を使って APU を直接鳴らす。音が出ない場合は出力先、音量、Wave のレベルを確認する。未対応の GBS ではこのモードのみ使える。
- **Reference** は対応作品ごとに CH を選び、命令名・構文・説明・表示中の Opcode 表記を検索できる。例えば聖剣伝説の CH2 では TEMPO、CH3 では WAVE が見つかる。Reference の CH 選択は編集中の CH を変えない。

Project の **Reference → Sequencer** で命令を、**Reference → JS** で JavaScript API を検索できる。例えば `noteOn` でドライバー経由と APU 直接操作の違いを確認できる。JS の使用例は Code に貼り付けて Run で試せる。**Download .d.ts** は Monaco と同じ[型定義](project-driver.d.ts)。

## Project で音を保存する

1. Sequence の NOTE（Sa・Ga III の CH4 は NOISE）を右クリックして **Audition Instrument** を選ぶ。繰り返しの中では PLAY を選んで試奏する。
2. **Save instrument…** で名前を付ける。Files の `instruments/` に JSON が増える。同名ファイルは上書きしない。
3. ファイルを押すと **Keyboard → Sound Driver** で保存した CH と音が選ばれる。各 CH の発音候補からも選べる。演奏中は Pause または Stop してから弾く。

元の NOTE を削除しても発音時の設定は残る。波形や変調表は Project 内で共有し、表を編集すると次の打鍵に反映される。他の環境に移すときは Project ZIP 全体を使う。[保存形式](SPEC.md#named-instrument) · [再現テスト](PROBES.md#named-instrument)

## Project → SFX

**Convert to JS** は編集中の効果音を同じフォルダーの JS に書き出し、Code で開く。
未保存の下書きなら `/sfx/effect.js`、同名のファイルがあれば `-2.js` 以降を使う。
元のファイルやコメントは変更しない。生成した JS は数値を直接編集して **Run** で試せる。
試聴用の Repeat は変換しない。未完のデータや構文エラーがある間は変換できない。

**New Project → GBS / ZIP** で[確認した4版](PROBES.md#sfx-import)を開くと、Files → **sfx/** に要求番号順で `001.sfx` から並ぶ。各ファイルをクリックすると CH1 / CH4 の内容を表示する。旧 Project に自動追加はしないので、元の GBS から新規作成する。Project ZIP に取り込んだ効果音も含まれるため、共有時に注意。

聖剣伝説の停止のみの要求は音が出ない。023 と 027 は繰り返すため Stop preview で止める。Sa・Ga2 の 057 はデータが途中で切れており、そのままでは試聴できない。

1. **SFX** を開き、**Preview** で効果音だけを試す。上の **Play** で曲を開始すると **Preview** が **Trigger** に変わる。**Trigger** で CH1 と CH4 の短い自作効果音を重ねる。もう一度押すと途中で差し替わる。Pause 中は Resume してから試す。
2. Unsaved draft の行を編集し、次の Trigger で試す。例えば `CH4 8 91 32` は8回の PLAY にわたるノイズ。長さのみ10進、レジスター値は16進。CH1 と CH4 は同時に始まり、各 CH の行が独立に進む。
3. **Save as…** で現在の内容を `/sfx/名前.sfx` にコピーする。保存後は編集がそのファイルに反映され、Project ZIP に含まれる。Unsaved draft は Project を切り替えると消える。

CH1・CH4 の表示が緑になると、効果音がその CH を制御している。Line はファイルの行番号、PLAY はその行を開始した回。BGM に戻ると、復帰した PLAY と最後の行が残る。Pause と Step で追える。編集途中も表示は Trigger 時点の内容。Stop でクリアする。

**行を選んで音を変える**　CH1 または CH4 の数字をクリックすると、下に該当レジスターが強調表示される。数値は左右ドラッグまたは − / ＋ で調整する。テキストと設定は連動し、保存済みファイルではそのまま編集が反映される。元の設定を残す場合は先に Save as… で複製する。

**Repeat → Preview** で効果音全体を繰り返す。変更すると約100 ms 後に先頭から試聴し直す。Stop preview または Repeat の解除で止める。曲中の Trigger は一度だけ要求を送り、次回の要求から編集内容を使う。

[入力形式と制限](SPEC.md#project-effects) · [表示の読み方](SPEC.md#effect-monitor) · [再要求の比較](PROBES.md#sfx-replacement)

### 保存した効果音を鳴らす

**Keyboard → SFX** でファイル名の付いたボタンを押すか、表示された PC キーを押す。先頭は A。離しても最後まで鳴る。停止中と Pause 中は単独試奏で、Stop SFX または別の打鍵で止まる。曲の再生中は SFX タブの Trigger と同じ割り込みになる。

**Code** から `/sfx/hit.sfx` を単独試奏する例。playSfx の引数で引用符を入力すると Project の効果音パスを補完できる。

```js
const gb = await useSoundChip("square-gb");
await gb.playSfx("/sfx/hit.sfx");
```

`await` は再生終了または別の発音への交代まで待つ。Code の効果音は使用する CH1 / CH4 の音を置き換える。CH2 / CH3 は鳴り続ける。[検証内容](PROBES.md#sfx-keys)

## Project → Code

**Sequence** の Play と **Code** の Run は、もう一方の演奏を止めて開始する。どちらの Stop でも停止できる。タブを移動しても演奏は続く。Pause、Resume、Step は Sequence 専用。

**Sound Chip** で Code のレジスター書き込みを確認できる。音声生成時の値なので先読み分だけ音より先に表示されることがある。square-gb と gameboy を同時に使う場合、画面には直近に更新された側の APU を表示する。

最初に **Code → Run** でドライバーの音を繰り返し弾ける。曲の再生は不要。Template または GBS から作成すると、`/index.js` と `/examples/square-gb.js` に同じ BPM 240 のサンプル、`/examples/sfx-noise.js` に効果音の例が入る。**Code** のファイル選択 または Files で JS を開き、Code の **Run** で実行する。編集は選択中のファイルだけに保存される。

```js
const gb = await useSoundChip("square-gb");
gb.setInstrument(CH1, { duty: 2, releaseMs: 18, volume: { initial: 9, direction: "down", pace: 6 }, vibrato: [3, 0, 3, 3, 3, 0, 3, 253] });
setBpm(240);
liveLoop("lead", async () => {
  const note = choose(scale("E3", "minorPentatonic", 2));
  gb.noteOn(CH1, note);
  await beat(0.35);
  gb.noteOff(CH1);
  await beat(0.15);
});
```

同じ CH で再度発音すると前の音を置き換える。CH1/2 は Pulse、CH3 は Wave。Sa・Ga3 は CH4 で Noise も鳴らせる。設定は次の発音から有効。未設定の CH は自作テンプレートの音を使う。

- `gb.setInstrument(CH1, "/instruments/Lead.json")` は保存した設定を読み込む。`await file("/instruments/Lead.json", {type:"json"})` の結果も渡せる。Pulse は CH1 と CH2 の間で使える。異なる音源種別への割り当てはエラーになる。
- 聖剣伝説・II の例は `gb.setInstrument(CH1,{duty:2, volume:"lead", vibrato:"steady"})`。各表はファイル名の拡張子を除いた名前、フルパス、配列で指定できる。I・III は /tables/ 以下の各版固有のデータを使う。取り込んだデータを使うときは関連するポインターやマクロも含む保存音から始めるのがおすすめ。
- `gb.setDuty(CH1, 2)` は Duty コード 0〜3。`gb.setVolume(CH1,[12,0x92])` と `gb.setVibrato(CH1,[3,0,3,253])` の配列は「期間、値」の組。音量は既定で一巡、ビブラートは繰り返す。期間はドライバーの各表の更新単位。253 は符号付きの変化量 −3。I は音量マクロの倍率を level で指定できる。
- `gb.setWave(CH3, bytes)` は 4 bit × 32 サンプルを上位から詰めた16バイト。`gb.setVolume(CH3,32)` は NR32 の値（0 / 32 / 64 / 96）。I の CH3 は 0〜15 の level を使う。III の CH4 は `gb.setInstrument(CH4,{key:3})` で Noise 表の番号（0〜11）を選ぶ。

### Pulse の音量と離鍵

固定設定は `gb.setVolume(CH1,{initial:9,direction:"down",pace:0})`。initial は0〜15、direction は up / down、pace は0〜7。0 は自動変化なし。2 にすれば Game Boy APU が発音中に減衰させる。Sa・Ga1 はドライバーの level による倍率も適用する。

```js
gb.setVolume(CH1, [
  {duration:12, initial:9, direction:"down", pace:2},
  {duration:24, initial:6, direction:"down", pace:0}
]);
gb.noteOn(CH1, 60, {loop:false});
await beat(4);
gb.noteOff(CH1);
```

duration は1〜255。Code で指定した音量配列は最後の設定を再送せず、APU の自動変化はそのまま進む。以前の自動反復を使う場合は `gb.noteOn(CH1,60,{loop:true})`。固定設定・ビブラート・保存した表のジャンプはこのオプションの対象外。III のインライン配列だけは 255 も期間として扱い、原本の表では保持を意味する。

`releaseMs` は音色ごとに指定できる離鍵時の減衰時間（既定8 ms、0でフェードなし）。発音開始時の設定を使う。予約済みの出力の後、次のブロックからその CH だけを線形にフェードし、各作品の REST 処理で止める。APU の自動減衰は引き続き進む。

```js
gb.setInstrument(CH1, { duty:2, releaseMs:100 });
gb.setInstrument(CH2, "/instruments/Lead.json", { releaseMs:40 });
// 発音後
gb.noteOff(CH1);                   // 100 ms
gb.noteOff(CH2, { releaseMs:0 });  // 今回だけフェードなし
```

このフェードは Tetorica の Code 用。Stop、同じ CH の即時再発音、効果音の割り込みには適用しない。

**Code → /examples/sfx-noise.js** ではファイルを作らず効果音を試せる。次の例は2つの CH を同時に開始する。

```js
await gb.playSfx({
  ch1: [{ ticks: 12, sweep: 0x27, duty: 0x80, envelope: 0xf2, frequency: 0x600 }],
  ch4: [{ ticks: 12, volume: 10, direction: "down", pace: 2, divisor: 3, shift: 4, width: 15 }]
});
```

SFX の duty は NR11 の1バイト全体、frequency は11ビットの周期コード。CH4 は envelope と polynomial の生バイトでも指定できる。NR14 の未使用ビット 3–5 が非ゼロのときだけ、変換時に nr14Unused（0–7）も出力する。

各 CH の配列で、繰り返す行を `{loop: 3}` と `"ENDLOOP"` で囲む。回数は初回を含めて 1–15 または 256。
聖剣伝説だけは `{loop: "FOREVER"}` も指定できる。停止には Code の Stop を使う。
`"END"` はその CH の終了命令。Sa・Ga3 のデータでは省略された CH と明示的な END を区別する。
Code で効果音に置き換えられた音は自動復帰しない。効果音中の同じ CH への打鍵は終了まで保留し、その前に離鍵すると取り消す。

引数を `useSoundChip("gameboy")` にすると DMG Synth の Pulse、Wave、Noise を直接操作できる。

両 API で `scale()` の音名と MIDI 番号を使える。`(await gb.getState()).editorSource` は Sound Chip タブで選んだ CH1/2、CH3、CH4 に応じて pulse、wave、noise を返す。音源の種類だけを参照し、レジスターの設定はコピーしない。

直接操作は別の APU を必要時に起動する TETORICA の機能。両方を併用しても同じ CH 番号の発音は互いに独立し、Mixer の CH ミュートと Master は共通。直接操作は短いブロックを先読みするので、サンプル単位の同期や Playground の schedule は対象外。

**Run** で実行。**Stop** で予約済みの音も止める。再生中に Sound Chip タブで状態を確認できる。gb.setInstrument の第2引数、gb.instrument と gb.playSfx の第1引数で引用符を入力すると、対応する Project ファイルが候補に出る。補完と [型宣言のダウンロード](project-driver.d.ts) が使える。III の CH4 はキーによらず保存した Noise を鳴らす。

コードの編集は Project に保存される。ZIP を読み込んでも自動実行しない。Run はブラウザー上で JavaScript を実行するので、信頼できる内容だけを実行すること。[実装と試験](PROBES.md#project-code)

### 既存コード向けの単音試奏

以前の `const instrument = gb.instrument()` も使用可能。この単音試奏は CH 指定の演奏と排他。ここで同じ音を続けて弾くときは、`noteOn` が返す発音ごとの `noteOff()` を使うと、遅れて届いた離鍵が次の音を止めない。

```js
const first = instrument.noteOn(60);
const second = instrument.noteOn(60);
first.noteOff();  // second は鳴り続ける
await sleep(1);
second.noteOff();
```

- `instrument.noteOff()` も引き続き使える。その楽器が現在鳴らしている音を止める。
- Keyboard は最後に押したキーを優先する。前のキーを離しても新しい音は止まらず、新しいキーを離しても前の音は復活しない。
- 実行中にコードを変更すると **Unapplied edits** が表示される。**Apply** で同じ名前の liveLoop を演奏中に更新できる。最初からやり直すときは Stop → Run を使う。

これらは Tetorica の演奏操作。[検証方法と制限](PROBES.md#retrigger)

## Mixer と Master

Project と GBS Analyzer の **Mixer** はGB APU 全体の音量と CH1〜CH4 個別の Mute を共有する。ヘッダーの **Master** はその後段で出力全体を調整する。どちらも 0〜380% で、初期値は GB 28%、Master 70%。再生と単音試奏の両方に反映される。**Setting → GB rendering** の初期値は **Live CH mute**。保存済みの Stereo 設定は維持する。どちらのモードも APU は1台。Stereo は生成時に左右2本に合成し、停止中に設定した Mute を次の再生・試奏に反映する。**Live CH mute** は同じ APU から合算前の4組のステレオ出力を取り出す。保持する音声バッファは同じ長さの Stereo の4倍（44.1 kHz、Float32、10秒で約13.5 MiB、Stereo は約3.4 MiB）。再生中も CH ごとに消音でき、解除するとその時点の音に戻る。モードは停止中に切り替え、ブラウザーに選択を保存する。音量はブラウザータブ内で共有し、Project やレジスター記録には保存しない。

生成時間の比較（arm64、Node.js v26.12.0、WASM）。4CH 同時発音、左右両方へ出力、44,100 Hz で 735 フレーム × 600 回を Float32 バッファにコピー。初回を除く5回の中央値は、変更前（24d11ac2）の Stereo 300 ms、APU 4台の Live 1,044 ms、変更後の Stereo 283 ms、APU 1台の Live 290 ms。両モードとも変更前後で全出力のバイト列が一致。10秒分の生成時間であり、ブラウザーの再生中の CPU 使用率や操作遅延は含まない。

## Sound Chip

Project と GBS Analyzer の再生バー下にある **Sound Chip** で、音源に書き込んだ値と実際の出力波形・スペクトルを確認する。Show all は4CHを並べる。橙の点はトリガー書き込み、数値の強調は変化した設定を示す。表示する音量は初期値、周波数は設定値からの計算で、APU 内のエンベロープやスイープの瞬時値は取得していない。

1. Play → Pause または Stop。CH を選び、PC キーまたは Keyboard タブで試奏する。Step でも試せる。− と ＋ の間の数値を左右にドラッグすると、試奏中にも値を調整できる。
2. 消音されていたら Last trigger でその CH の直近の有効なトリガー設定を呼び戻す。必要なら音量と左右の出力を調整する。CH3 は波形を直接描ける。
3. 試奏は専用 APU で選択 CH だけを鳴らす。音程は鍵盤で指定し、長さカウンターは使わず CH3 の DAC はオンにする。CH4 はどの鍵でも同じノイズ設定を使う。設定変更中は再トリガーする。
4. Reset all edits でレジスター表示に戻す。試奏の変更は保存されず、再生再開や Step で元のドライバーに戻る。ドライバーの変調を聴くには Sequence の NOTE を右クリックして Audition Instrument を選ぶ。

## GBS Analyzer 対応範囲

Open GBS / ZIP… で手元のファイルを開く。[確認した版](SPEC.md) だけを識別する。

| 作品 | Trace（再生位置・命令・分岐） | 独自再生・Project 取込 |
| --- | --- | --- |
| 魔界塔士 Sa・Ga / The Final Fantasy Legend | CH1–3 | 対応 |
| Sa・Ga2 / Final Fantasy Legend II | CH1–3 | 対応 |
| Sa・Ga3 / Final Fantasy Legend III | CH1–4（Noise 含む） | 対応 |
| 聖剣伝説 / Final Fantasy Adventure | CH1–3 | 対応 |

I と III は原本のドライバーを実行して Trace を開く。Driver check では、独自に計算した命令の番地・CH・実行タイミングを原本と比較できる。APU 書き込みも一致した区間は Playback で Tetorica driver を選べる。異なる版では汎用 GBS 再生・レジスター観測のみになる場合がある。

### Sa・Ga1 と 3 を編集する

**自分の表を使う**　Files → tables/ → volume/ の ＋ で `bright` を作ると、`volume_bright.dat` が開く。グラフを編集して Sequence に戻り、CH1 の音量指定を I なら `MACRO volume_bright`、III なら `ENVELOPE volume_bright` に変更する。Ctrl+Space で候補を選べる。Keyboard の Instrument でも使える。

| 種類 | Sa・Ga1 | Sa・Ga3 |
| --- | --- | --- |
| 音量 | `MACRO volume_lead` | `ENVELOPE volume_lead` |
| 音程変化 | `MACRO vibrato_lead` | `MODULATION vibrato_lead` |
| CH3 波形 | `WAVE wave_triangle` | `WAVE wave_triangle` |

- 名前は Project の編集用記法。拡張子を省き、英数字とアンダースコアを使う。大文字小文字を区別せず Project 内で一意にする。改名したら参照元の名前も更新する。
- III の `SETUP vibrato_lead, volume_lead, $80, 3` は CH1 の例。片方だけを下位・上位バイトで書いてもよい。I では `MACRO duty_square` なども使える。
- 新規表と複製には空き番地を割り当てる。I では音量とビブラートの参照用ポインターも driver/ に作る。作成直後の Undo で両方戻る。波形は16バイト単位。既存 Project のフォルダーや数値指定は維持される。GBS 取込時も命令の数値を保持する。

**Window → Unlimited** は Project と GBS Analyzer の両方で選択できる。初期値は30秒。再生中は少し先の音声だけを生成し、カウンターや変調を継続する。Project は全 CH の END で終了し、ループや終了通知のない GBS は Stop で止める。Analyzer の統計・命令一覧・比較は先頭120秒まで。以降は位置追従を解除し、再生時刻とレジスター表示を更新する。

Sa・Ga1・3 で120秒時点に未到達の経路がある曲は、新規取り込み時に最長10分まで実行して命令と参照表を補う。これは取り込み時の調査範囲。再生時間に上限はない。旧 Project の LIMIT で止まる場合は元の GBS を新しい Project に取り込み直す。編集済みの Project は上書きしない。

GBS を開くと別 Project に全曲の冒頭120秒で実行された命令と共有表が入る。Files → sequences/ で曲と CH を選択し、Monaco で変更して Play。Project ZIP を開き直せば GBS なしで再生できる。取り込んだデータの扱いには注意する。

- `NOTE 2, 6` の先頭は半音番号 0–11、末尾は長さコード（I / III は 0–15。I の 15 は $4412 の値に依存し、半音 0 との組だけは新たに発音しない `WAIT_0F`。[追試](PROBES.md#opcode-audit)）。III の CH4 は `NOISE 2, 6` の先頭でノイズ表を引く。数値は10進、$付きは16進。複数バイトの表アドレスは下位、上位の順。分岐はラベル名。
- `LIMIT` は観測範囲の境界。テンポ変更などでここに達すると、未取得の命令を再生せずエラーで停止する。共有表は tables/ 内の番地と16進バイトを編集できる。[音長とレジスター制御](SPEC.md#legend-apu)
- **☰ → New Project… → Template** から原本なしでも始められる。I と III の例は合成したテスト音。音程表は平均律から算出し、波形や変調も独自に作成している。
- Monaco で命令にマウスを重ねると、CH・版に対応した引数と命令の説明が出る。Ctrl+Space で補完。音長コードの候補には tick 数も表示する。Analyzer の Edit copy は II と Adventure 専用。
- **NOTE / NOISE → 右クリック → Audition Instrument** で単音試奏。Volume、Vibrato、Wave を開き、グラフを編集して鍵を押し直す。CH4 はどの鍵でも選んだ Noise が鳴る。表の一部しかない音は取得範囲で止まり、試奏欄に理由が出る。
- I の MACRO（音量・音程）や WAVE、III の ENVELOPE、MODULATION、WAVE、SETUP 内のポインターを Cmd/Ctrl＋クリックすると該当する表へ移動する。新規取込では tables/ 内の volume_、vibrato_、wave_ で始まるファイルがグラフ編集に対応。旧版の番地のみのファイルは16進編集のまま。

## M5 までにできること

| 目的 | 入口 | 保存されるもの |
| --- | --- | --- |
| 原本の命令と発音を追う | GBS Analyzer → Open GBS / ZIP… | 原本はセッション内のみ。4作品の比較成功時は別途 Project を作成する |
| 原本と変更後の挙動を比較する | GBS Analyzer → Edit copy | 一時編集。残すときは Save .seq を使う |
| 自作・取り込み済みの曲を編集する | Project → Files → sequences/ | 曲と共有表をブラウザーに自動保存。Project ZIP で持ち出せる |
| 発音時点の設定で鍵盤を弾く | Project → NOTE を右クリック → Audition Instrument | 変更した共有表。試奏した音を単独の楽器ファイルとしては保存しない |

GBS がなくても初期 Project の `main.seq` で始められる。CH1 の NOTE を試奏し、Volume を開いて値を変え、同じ鍵を押し直すと違いを確認できる。

**検証範囲**　[確認済みの2版](analyzer/gbs_sequence.js) に限り、聖剣伝説（FFA）30曲と Sa・Ga2（FFL2）19曲の[各冒頭30秒](PROBES.md#m4-project)で命令位置、表参照、APU 書き込みを照合した。全曲の終端や他の版は未検証。[鍵盤試奏](PROBES.md#m5-audition) は762条件中705条件で180 PLAY 分、残る57条件は取り込めた範囲で Analyzer の単音モデルと一致した。

## Project で作曲・保存する

上の **Project** 一覧で切り替える。最初は自作用の Tetorica（FFA）。各 Project は独立した Files と作成時に決めた1種類のドライバーを持つ。切り替えると再生が止まり、前回選択したファイル、曲、CH、フォルダーの開閉状態が戻る。左上の **☰** に New、Import、Export がある。

**＋** または **☰ → New Project…** で作成方法を選ぶ。

- **Template** で名前を付け、聖剣伝説（FFA、初期値）または Sa・Ga1〜3 を選ぶ。いずれも GBS なしで自作用の単音の例から始められる。
- **GBS / ZIP…** でファイルを選ぶ。作品は自動判定する。GBS Analyzer の **Open GBS / ZIP…** や **☰ → Import → GBS / ZIP…** からも同じ操作ができる。4作品の[確認済みの GBS](SPEC.md) を開くと、解析に成功した時点で全曲と共有表を取り込んだ新しい Project に切り替わる。名前は GBS ファイル名。同名の場合は連番で区別する。ZIP に複数の GBS があるときは最初の1本を処理し、GBS Analyzer で別の GBS の曲を選ぶとそのファイルも処理する。同じ取り込み内で曲や解析時間を変えても Project は重複しない。
- **GBS Analyzer** で原本を解析する。未対応の版は解析可能な範囲で APU を表示し、Project は維持する。Analyzer の Edit copy は別の一時編集で、Project の保存対象外。
- 左の **Files** は右側と独立してスクロールできる。ファイルを選ぶと右側で編集できる。狭い画面では一覧が上に移動する。ヘッダーの **Files** で表示を切り替える。
- Files で曲と CH を選び、Monaco で編集する。**Play** は選択曲の全 CHを同時に試奏する。表を開いた状態でも直前の曲を試せる。編集後はもう一度 Play を押す。Window で5、30、60、120秒と Unlimited を選べる。読み込み中も Stop で中断できる。
- **Pause** で一時停止し、**Resume** で続きから再生する。**Step +1 tick** は停止中なら INIT を実行し、以降は PLAY を1回ずつ進める。一時停止中は経過秒数とその回の APU 書き込み件数を表示する。
- フォルダーの **+** で曲や表を追加する。例えば volume に lead を作ると CH1 / CH2 で `VOLUME lead` と書ける。初期例には lead がある。表の先頭行は番地、続きは16進バイト。[形式と制限](SPEC.md#m4-project)
- Project の Sequence で `VOLUME lead` の `lead` を右クリックし、**Open Volume Table** を選ぶ。`VIBRATO` と `WAVE` にも対応する。**Go to Definition**、Cmd＋クリック（Windows / Linux は Ctrl＋クリック）でも開ける。**← Back to Sequence** で元の CH・カーソル位置に戻る。
- `$4200` などの番地指定では、同じ種類の表の中から該当バイトを選択する。CH3 の `VOLUME` は直接指定なので表を開かない。未解決の名前・未取得の番地には移動先がない。
- Files の `tables/volume/` と `tables/vibrato/` はグラフを上下にドラッグして値を調整する。左右キーで項目を選び、上下キーで値、Shift＋上下で持続時間を変更できる。`tables/wave/` は32点をドラッグして描く。矢印キーで1点ずつの変更もできる。
- グラフと16進欄は同じファイルを編集する。Undo は直前のグラフ操作1回分。ファイルを切り替えるか16進欄を編集すると履歴は消える。共有表の変更は次の Play から参照する全曲に効く。初期曲で試す場合は CH1 の `lead.vol` と `steady.vib` を選ぶ。初期曲の CH3 は休止している。
- **☰ → Export → Project ZIP** で選択中の Project の Files 全体を書き出す。ZIP の直下に `project.json`、`sequences/`、`tables/` と、保存した音があれば `instruments/` がある。`index.js` と `examples/` も含む。旧形式の **Project JSON** も選べる。
- **☰ → Import → Project ZIP / JSON…** で一覧に追加する。同名の Project は上書きしない。原本 GBS は含めずに再生できる。取り込んだ演奏データと音色を含むため取り扱いに注意する。原本の解析には再度 GBS が必要。

### Project の NOTE を試奏する

1. `main.seq` の CH1 で `NOTE C, 24` を右クリックし、**Audition Instrument** を選ぶ。曲の再生は停止する。同じ行を何度も通る場合は **PLAY** で発音した回を選べる。指定 Window 中に発音していない行は試奏できない。
2. PC キーで試奏する。エディターにフォーカスがあるときは文字入力を優先する。画面で弾くには Keyboard タブを開く。
3. パネルの Volume、Vibrato、Wave を押すと、その回に使った表を開ける。グラフを変更して同じ鍵を弾き直す。共有表の編集はほかの曲にも反映される。**← Back to Sequence** で戻り、× で試奏パネルを閉じる。

試奏は Tetorica の単音機能。発音時の設定と表の更新位相を使い、以降の曲の命令は進めない。NOTE パネル内ではキーを離すか最大180 PLAY（約3秒）で止まる。取り込んだ表の末尾を越える場合は直前で止め、試奏できた長さと不足した番地を表示する。[検証結果](PROBES.md#m5-audition)

### ブラウザー内の自動保存

Project 一覧、各 Files、選択中の Project・ファイル・曲・CH を同じブラウザーの同じサイトに保存する。**Saved locally** を確認してから閉じる。名前の `*` は編集後にまだエクスポートしていない印。原本 GBS、解析履歴、Analyzer の一時編集は保存しない。サイトデータの消去やプライベートブラウズ終了で失われる場合がある。別端末への移動やバックアップには Project ZIP を使う。複数タブでの同時編集は避ける。

## GBS から始める

[アプリ](index.html) の GBS Analyzer → Open GBS / ZIP… で手元のファイルを開き、GBS Analyzer で曲を選ぶ。[確認済みの2版](PROBES.md) では Sequence が開く。CH1〜3 を選ぶと命令を番地順に表示し、再生中はその CH が最後に読んだ命令を強調する。ループでは同じ行に戻る。

**Tables** で命令と参照先を並べる。原本の下線付き命令をクリックするか、複製では Monaco のカーソルをその行に移動する。CH3 の VOLUME は NR32 の直接指定。Volume と Vibrato は解析時間内に独自ドライバーが読んだ項目を初出順に表示する。Wave は16バイトを32点で表示する。グラフ下端の水色は選んだ表の直近の読み取り、橙色は編集対象。発音が終わっても最後の読み取りは残る。

**Edit copy** でグラフ上の点または Step を選び、Level、Period Δ、Sample、Duration を数値で変更する。Reset step で選択した項目を元に戻す。同じ曲の別 CH が同じ番地を参照していれば変更を共有する。編集直後の表示範囲は直前の解析に基づく。Play / Step で再計算する。参照がまだ実行されない場合は解析時間を延ばす。

**Edit copy** で3チャンネルの複製を Monaco で編集する。例えば CH2 の TEMPO を変更して Play を押すと、指定した秒数分を Tetorica driver で試奏できる。構文エラーは該当行に表示する。編集すると試奏は停止し、次の Play / Step で全 CH を組み直す。Trace と Registers も複製に切り替わる。Channels と Driver check は原本で確認する。

**NOTE の試奏**。停止中か Pause 中に、原本では水色の NOTE 行をクリックする。Edit copy では Monaco の NOTE 行にカーソルを置き、**Audition NOTE** を押す。PC キーまたは Keyboard タブで単音を鳴らせる。離すと停止する。NOTE パネルでの長押しは約3秒まで。Keyboard タブでは保持を続けられる。CH3 は Pulse より1オクターブ低く鳴る。

同じ行が繰り返される場合は PLAY 番号で発音した回を選ぶ。解析時間内に実行されなかった行は試奏できない。発音時点の設定で音量と変調の表を進める。以降の曲の命令は追わない。試奏だけなら Pause 位置を保てる。テーブルや命令を編集すると曲の再生も停止する。

**Original** で原本に戻る。もう一度 Edit copy を押すと同じ曲の編集を続けられる。元の GBS は書き換えない。

**命令補完** は命令の先頭を入力するか Ctrl+Space で開く。引数の位置では音名、音長、分岐ラベルなどを選べる。セミコロン以降のコメントでは補完しない。命令名にマウスを重ねると Opcode、書式、動作を英語で表示する。NOTE などは引数が揃うとその行の Opcode 値を表示する。

**分岐先の確認** は JUMP、JUMPIF、REPEAT、REPEAT2 のラベルにマウスを重ねる。補完候補と同じく、ラベルの行番号とその先の命令を表示する。ラベルにカーソルを置いて F12 を押すと定義行に移動できる。再生位置は変わらない。再生しながら移動先を読みたいときは Follow を外す。数値番地、同名の定義が複数あるラベル、末尾に命令がないラベルは移動対象外。

**参照一覧と名前変更** はラベルの定義か分岐先の名前にカーソルを置き、Shift+F12 で参照先を確認、F2 で名前変更。右クリックの Find label references からも参照を調べられる。参照が1件なら直接移動し、複数なら分岐元の行番号と命令を一覧表示する。↑↓ で選んで Enter、またはクリックで移動する。Esc で移動せずに閉じる。定義にマウスを重ねると、同じ CH の命令から何か所で参照されているかが分かる。実行回数は Trace で確認する。

名前変更では大文字と小文字を区別せず、同じ CH の定義と分岐先を一括で変更する。命令名、コメント、数値番地、他の CH は変更しない。英字またはアンダースコアで始め、以降は英数字とアンダースコアを使用できる。別の定義や未解決の分岐で使用中の名前には変更できない。

**引数ヒント** は命令名に続けてスペースを入力すると開く。たとえば `JUMPIF ` では比較するカウンター値の範囲、`JUMPIF 1,` では分岐先の指定方法を表示する。NOTE の場合は音名から音長の候補に説明が切り替わる。Esc で閉じる。

CH2 では TEMPO、CH1・2 では DUTY、CH3 では WAVE が候補に出る。VOLUME は CH1・2 では音量表の番地、CH3 では NR32 のレベル。番地の候補は同じ CH の同じ命令に書かれた値を再利用する。参照先の内容は試奏時に確認する。

**Save .seq** で CH1〜3 の命令、ラベル、コメントをテキストファイルにまとめて保存する。構文エラーが出たら該当 CH と行を修正して再度保存する。ページ更新や別の GBS を開く前に保存しておく。

**Open .seq** で再開するには、先に同じ GBS を開き、保存時と同じ曲番号を選ぶ。Sequence タブで .seq を開くと編集画面に戻る。Play で試奏できる。共有表は元の GBS から読み、保存した変更分を複製に反映する。ファイルには曲の命令列が含まれるため、取り扱いに注意する。

**Play** で選択した区間の音声を準備し、準備が済むと再生する。準備中は Stop で中止できる。Pause で一時停止、Resume で続きから再生する。先頭に戻るには Stop → Play。

**Step +1 tick** は無音でドライバー呼び出しを1回ずつ確認する操作。停止中の最初の1回は初期化（INIT）、次からは PLAY 1、PLAY 2 と進む。時刻の横にその回の APU 書き込み件数を表示する。1回に複数の命令が実行されることも、待ち時間で命令行が動かないこともある。Registers で変更箇所を確認し、Resume でその位置から聴ける。

Trace では実行順に CH、命令番地、バイト、命令名、引数を表示する。Channel で CH を絞り、時刻ボタンでその INIT / PLAY の先頭から全チャンネルを聴ける。Follow は再生位置への自動追従。最大50,000件を連続表示する。手動で前後を見たいときは Follow を外す。未実行の分岐は含まない。

再生操作の下で Sequence（命令列）、Trace（命令履歴）、Channels（統計と発音後の変化）、Registers（現在の APU 状態と窓末尾の書き込み）、Driver check（独自実装の照合）を切り替える。タブの移動で再生は止まらない。未確認版では Channels と Registers を表示する。

Playback で GBS driver（初期値）と Tetorica driver（独自実装）を切り替える。切り替えると停止する。選択した窓で命令進行と APU 書き込みが一致した場合のみ選択できる。Driver check を開くと、命令数と書き込み数、または最初の差を確認できる。どちらも同じ APU で再生する。

未確認版や SHA-256 が使えない環境では命令表示を省く。JavaScript の入力や VGM は不要。VGM 比較は Sequence lab の任意の検証機能。

## 境界とデータ設計

- 互換層は作品・地域・版ごとに識別する。新規作成時はドライバーを選ぶ。GBS の取り込み時はファイルの SHA-256 で確認済みの版を識別する。英語版の資料に基づく静的解析と、実行した GBS の観測を別ビューにする。
- 原本 GBS は読み取り専用、セッション限定。展開した曲と共有表は Project に保存する。GBS は [ファイル展開](../synth-dmg/gbs.js) と [SM83 簡易実行器](../vgm_analyzer/gbs/driver.js) を再利用。レジスターの書き込みをサンプル時刻付きで観測する。DMG の音色、Voice 割当、Cassette、設定を読み書きしない。
- 音源は [GameboyApuAudioEngine](../js/gameboyapuaudioengine.js) と既存 WASM。DMG の audio.js と code_host.js はプリセット依存のため直接採用しない。自作音色の試奏は TETORICA 独自機能。Project の Code は Run または Apply で実行する。
- [Virtual Files](../js/tetorica_virtual_files/filesystem.js) の構成は [M4 Project](SPEC.md#m4-project) を参照。
- [独自ドライバー](driver/apu.js) はトラック別 PC、待ち、音長、表カーソル、ループ状態から時刻付き書き込みを出す。比較は同じ APU に入力する前のアドレス・値・順序・時刻で行う。鍵盤試奏用の MIDI 番号は Tetorica の入力方式。

Next PC は同じ CH が次に読んだ命令番地。JUMP / REPEAT / REPEAT 2 / JUMPIF の指定先と一致した行に ↪ を付ける。窓の最後など、次の読み取りがないときは — を表示する。Step は命令単位ではなくドライバー呼び出し単位で進む。

## 画面とコードの構成

- [Analyzer](index.html) は [app.js](app.js) から起動する。[analyzer/](analyzer/) に GBS 観測・再生・一覧・Worker を置く。
- 既存の実験はフッターの [Experimental tools](lab.html) にまとめた。[lab.js](lab.js) は実験画面でのみ読み込む。下記の Sequence lab、Pulse lab、Instrument tables はこちらで試せる。
- [命令の読み取り](sequence.js)、[再生制御](flow_player.js)、[レジスター表示](sequence_monitor.js) は共通。

## Analyzer と実験画面を試す

1. [Analyzer](index.html) で手元の GBS / ZIP を選択。5–120 秒は集計窓の設定。各 CH の直近128トリガーについて、最初の128更新時刻を確認できる。同時刻の上下バイトは最終値を表示。集計は窓全体。解析後に Play で選択した長さを再生できる。自動再生はしない。対応版の Project への取り込みと自動保存は上記のとおり。
2. ここからは [Experimental tools](lab.html) を開く。Sequence にトラック断片を16進数で入力する。例として `E0 01 D3 FF` を CH1 と CH3 で比較するとオペランド長の違いが分かる。GBS profile と CH を切り替え、`E7 8F FF` を比較すると [作品による解釈の違い](PROBES.md) が分かる。プロファイルが変えるのは現時点では E7 のみ。自動で ROM 全体を解釈する機能はまだない。
3. Pulse lab で CH2 の Duty、初期音量、減衰速度を決めて1秒試奏する。音量変化は実際に APU に任せる。独自 API は `pulse(write, settings)` で作成し、`instrument.noteOn(60)`、必要なフレームを生成、`instrument.noteOff()` の順。write は FF10 基準のレジスターオフセットと値を受け取る。原作側の音符番号とは無関係。
4. Instrument tables で CH2 bytes に `90 9E 9F 80` と入力し、継続と休符を比較する。9E を 90 に変更すると同じ音の再発音と表の先頭への復帰を確認できる。[比較実験](PROBES.md) の条件に限定した表示。

5. Sequence 内の Loop trace を開く。初期例はカウンターを3に設定し、CH2 を発音してから残り1なら終了する。比較値を 01 から 02 にすると2周目で終了する。テキストのラベルは開始番地に追従する。以下の16進例は各 CH の Show Hex を押して入力し、開始番地を変更した場合は分岐先も合わせる。E7 は十進128固定、表示は先頭1024行まで。Play で同じ高さのパルスを3回試奏できる。Instrument tables で E0 と E4 を変更すると次の Play から反映される。試奏は先頭の時間を消費する命令が下位 0〜D、FF まで600 PLAY 間隔以内の断片に限る。

6. 同じ画面で `D2 90 D8 90 9C FF` を入力し、Play を押す。D2 でオクターブを設定し、D8 で1段上げ、9C でさらに1オクターブ上を鳴らす。Period code 列は順に $60B、$706、$783。Instrument tables のビブラート初期値は広い音域で試せるよう −1、+1 に変更した。

## 再検証

ルートから `node --test docs/synth-square-gb-sd/*.test.mjs docs/vgm_analyzer/gbs_driver.test.mjs` と `node scripts/check_square_gb_sd_browser.cjs` を実行。後者は Playwright の Chromium / WebKit が必要。自作のカウンターで既存の captureGbs → VGM パーサーと末尾64書き込みの時刻・値・順序を比較。共通 CPU を使用しており、独立エミュレーターとの照合は未実施。手元の GBS に自作入力を与える比較は [別途実施](PROBES.md)。

## Experimental tools の実験例

### 2つの Pulse を試す

Sequence → Loop trace で Add CH1 をオンにして Play を押す。初期例では CH1 が1オクターブ下で同時に鳴る。CH1 の開始は $5300 固定。CH2 の開始は Start address で指定する。Instrument tables の E0 と E4 は共通だが各トラックが独立して読み進める。CH1 に `E5 40 D2 80 80 FF` を入力すると Duty 25% で試せる。CH1 が先に FF に到達すると CH2 の周期が変わる点に注意。[実験 E と K](PROBES.md) に観測結果を記載した。

### CH3 の波形を切り替える

Sequence → Loop trace で Add CH1 と Add CH3 Wave をオンにして Play を押す。CH3 だけを追加して CH2 と組み合わせることもできる。CH3 の開始番地は $5400。Wave bank には自作の三角波と矩形波が16バイトずつ入っている。

- 初期例の E8 00 55 は $5500 から三角波を読み込む。次の E8 10 55 は $5510 の矩形波に切り替える。後者も E8 00 55 に変えると同じ波形の再転送を試せる。
- E0 40 を E0 20 に変えると半分から全音量になる。CH3 の E0 は1バイトの値を取る。Pulse の音量表は参照しない。
- E4 の表は Instrument tables の入力を使う。CH3 は別の位置から読み進める。初回の音符までに E8 と E0 を指定するのは試奏画面の制約。

### 演奏中に左右を切り替える

Loop trace で CH2 に `E6 01 90 E6 02 9E FF` と入力して Play を押す。右で発音し、PLAY 9 で左に移る。9E は音を伸ばす命令。出力先の変更だけを見るには Instrument tables の E0 を FF F0、E4 を FF 00 にして表の反復による再発音を避ける。各 E6 の行に、指定した方向と書き込み後の NR51 が表示される。

### 発音中にビブラートを変える

Sequence → Loop trace の CH2 bytes に `90 E4 07 52 8E FF` を入れて Play。Instrument tables の E4 欄には、初期状態で $5200 に小さな変調、$5207 に深い変調を置いてある。E4 07 52 が2つ目の表を選び、8E が音を伸ばす。先頭の表は7バイト。長さを変える場合は2つ目の番地と表末尾のジャンプ先も合わせる。

初期値では PLAY 9 に切り替えを指定し、PLAY 12 で新しい表の最初の値を使う。8E を 80 に変えると再発音になり、PLAY 9 から新しい値を使う。音量表による再トリガーを減らして比較するには E0 欄を FF F0 にする。

### 同じ音量表を CH1 と CH2 で切り替える

Sequence → Loop trace で CH1 を追加し、CH1 と CH2 の両方に `90 E0 07 51 9E 90 FF` を入力。E0 欄は初期値のまま Play する。

PLAY 9 で CH2 は新しい表の 50 を NR22 に書く。CH1 は PLAY 10 でも元の表の 92 を NR12 に書き、PLAY 17 の再発音で 50 に切り替わる。値は16進数。[実験 O](PROBES.md) に待ち時間を延ばした例も記載した。

### 反復を入れ子にする

Sequence → Loop trace の CH2 bytes に `EA 02 E3 03 90 E2 04 50 E9 02 50 FF` を入力（開始番地 $5000）。Counter 1 が3回の内側の反復、Counter 2 が2回の外側の反復を担当する。PLAY 1、9、17、25、33、41 に同じ音を発音し、49 で終了する。

### 終了時のカウンターを比べる

Sequence → Loop trace で CH2 だけに `E3 03 EA 06 9F FF` を入力し、GBS profile を切り替える。どちらも PLAY 9 の END 行は 3 / 6。Final Fantasy Legend II は PLAY 10 に 0 / 10 に戻る。Final Fantasy Adventure は終了値を保持し、再 INIT で 0 / 0 に戻る。[実験 Q](PROBES.md) に追試手順を記載した。

### テンポを変えてビブラートの途中を観察する

Instrument tables で D3 に `90`、E0 に `FF 82`、E4 に `01 00 01 08 01 F8 00 02 52` を入力。Tempo を 64 → 128 → 255 と変える。64 では PLAY 6 に初めて音程が動き、6 PLAY（約100.46 ms）で表が一周する。128 では +8 まで、255 では変位0のまま音符が終わる。[実験 R](PROBES.md) に全チャンネルの比較条件を記載した。

### 音を伸ばしたままテンポを変更する

Instrument tables で Tempo を十進 128、E0 を `FF 82`、E4 を `01 01 02 FE 03 03 00 00 52` に設定。CH2 bytes に `90 E7 40 9E E7 80 8E` を入れる。E7 の引数は16進なので、テンポは 128 → 64 → 128 と変わる。表は18 PLAYで一周する。

`90 E7 00 9E` と `C0 E7 00 9E` を比べると、前者だけ変調が続く。後者は次の tick を待つ。プレビューは E7 00 から512 PLAY までを計算し、書き込み一覧は先頭256行まで表示する。[実験 S](PROBES.md) 参照。

### E0 と E4 を鍵盤で試す

Instrument tables の下の鍵盤を長押しする。白鍵は A S D F G H J K（C4〜C5）、黒鍵は W E T Y U。入力欄の編集中はキーを奪わない。選んだ CH の単音で、最後に押したキーが優先される。表の編集は次の押鍵から反映される。

E0 を `FF F0 00 00 51`、E4 を `02 F8 02 08 00 00 52` にすると、音量の再設定を減らして上下の音程変化を試せる。試奏は 50% Duty で、下の Tempo と CH2 bytes は書き込み予測用。キーを離すと DAC を切る。これは TETORICA の試奏操作。

CH1 / CH2 を選んで同じキーを押す。鍵盤下に最初の表更新の書き込みを表示する。CH1 は PLAY 1、CH2 は PLAY 3 から始まる。切り替えると試奏は止まる。下の Sequence prediction は CH2 専用。

JavaScript モジュールの利用例。write は APU のレジスターオフセットと値を受け取る。ホストは APU の電源・左右出力を有効にし、発音中は各 PLAY の音声を生成する直前に step() を1回呼ぶ。画面ではこの処理を自動実行する。

```js
import {tablePulse} from './instrument.js';
const instrument = tablePulse(write, {
  channel: 1, // CH1 or CH2 (default 2)
  volume: {address: 0x5100, bytes: Uint8Array.of(255, 240, 0, 0, 81)},
  vibrato: {address: 0x5200, bytes: Uint8Array.of(2, 248, 2, 8, 0, 0, 82)}
});
instrument.noteOn(60);
// On each PLAY while held, call instrument.step() before rendering.
// On release, call instrument.noteOff().
```

### CH3 の波形を描いて試す

Instrument tables → CH3 Wave で、− / ＋ から波形の先頭番地を選ぶ。初期状態は $5500 と $5510 の2つ。グラフをドラッグするか、グラフにフォーカスして左右キーで位置、上下キーで値を変える。Undo stroke で直前の描画を取り消せる。32点の値は 0〜15。下の16バイト表示は左の点が上位4ビット。

E0 で出力を選び、A キーを押す。初期値は 40（半分）。00 は消音、20 は最大、60 は 1/4。波形と音量を変えても押鍵中の音は続き、次の押鍵から変更が反映される。同じキーでは Pulse と同じ周期コードを使うため、波形が32点で1周期なら1オクターブ低く聞こえる。

Sequence → Loop trace → Add CH3 Wave で同じ波形を使える。初期例では E8 00 55 が $5500、E8 10 55 が $5510 を読み込む。鍵盤で選んだ番地と音量は試奏用。再生時は CH3 bytes 内の E8 と E0 が決める。再読み込みの前に Files で表を保存できる。

### 自作の表を保存・共有する

Instrument tables → Files を開き、名前を入力して Save set を押す。Wave バンク全体、Pulse の音量表、ビブラート表をまとめて保存する。再読み込み後は初期例から始まるので、一覧から名前を選んで Load set で復元する。CH3 の表示中も CH1 / CH2 の音量表を含む。読み込み時は3つの入力欄が置き換わるため、必要なら先に別名で保存する。

保存先は同じブラウザーの同じオリジン。別の環境へ渡すには Export JSON で現在の入力内容をダウンロードする。Import JSON は編集欄に読み込むだけで、一覧に残すには Save set を押す。Delete は保存したセットだけを削除する。

鍵盤の選択、CH3 の出力レベル、Tempo、Sequence、GBS とその解析結果は対象外。試奏用の表を保存する TETORICA 独自の機能であり、ゲームの ROM から表を抽出する機能は含まない。

### 音量とビブラートをグラフで編集する

Instrument tables の E0 と E4 は、各区間の横幅が持続時間、縦位置が設定値を表す。オレンジの区間が選択中。区間を上下にドラッグするか、クリックしてから下の − / ＋ で値と Duration を変更する。グラフにフォーカスしているときは ← → で区間移動、↑ ↓ で値、Shift ＋ ↑ ↓ で長さを変更。Undo は直前の1操作を戻す。

- CH1 / CH2 の E0 は初期音量 0〜15。たとえば F2 を音量9にすると 92 になる。下位4ビットの向きと速さはそのまま。CH3 の音量は Wave の NR32 で選ぶ。
- E4 は元の周期コードからの変位 −128〜+127。中心の線が0。縦軸は表示中の値に合わせて拡大縮小する。変更した値はグラフ下に十進と16進で表示する。
- ‹ › で表の端を越えると別の表に移動する。初期例では E4 の $5207 以降も編集できる。表示している表を切り替えても鍵盤は $5200 から読む。別の表を鳴らすには Loop trace で E4 の参照先を指定する。

編集中の値は16進欄と CH2 の予測に反映される。押鍵中の音はそのまま続き、次の押鍵から新しい値を使う。保存するには Files → Save set を押す。

### Sequence editor で命令を書く

Sequence → Sequence editor · Loop trace の CH2 欄に入力して Play を押す。上の Track fragment は独立した逆アセンブル欄。次は同じ音の反復を検査する例。

```text
COUNTER 3
again:
    NOTE C, 12  ; length in driver units
    JUMPIF 1, done
    REPEAT again
done:
    END
```

Show Hex で実際のバイトを確認し、Show text で戻る。表示だけの往復ではコメントやラベルを保持する。Hex を変更すると再変換時に元のコメントが消え、ラベルは番地から生成される。誤記は CH と行番号で表示する。Add CH1 と Add CH3 Wave で別のトラックを追加できる。画面の Command reference に書式一覧がある。

### Sequence を保存する

Sequence → Sequence editor · Loop trace → Files · Sequences で名前を入力して Save sequence を押す。同じブラウザーの同じオリジンに保存される。再読み込み後は一覧で名前を選んで Load sequence を押す。読み込むと試奏は止まり、Play を押すまで音は出ない。

CH1〜3 のソース、コメント、ラベル、Hex 表示中の入力、使用する CH、CH2 の開始番地、GBS profile をまとめて保存する。無効にした CH やまだ再生できない下書きも残せる。別の環境へ移すときは Export JSON で現在の入力を書き出し、移動先で Import JSON を使う。取り込んだ内容を一覧に残すには Save sequence を押す。

波形・音量・ビブラートのバンクは Instrument tables → Files の Save set で別に保存する。同じ名前を使っても自動では結び付かない。同じ音を再現するには両方を読み込む。上部の Track fragment は独立した解析用の入力欄で、保存対象外。

### 再生位置と APU 書き込みを追う

Sequence editor の初期例で Step PLAY を押す。最初の1回で COUNTER と NOTE が同時にオレンジ色になる。2回目は音符の途中で、直近の命令を淡い緑で残す。3回目は新しい音符がなくても、初期の表による音程・音量の書き込みを確認できる。

- Play は先頭から再生する。Pause で止めると Resume に変わり、同じ位置から続けられる。
- Step PLAY は停止中または一時停止中に使う。1回の操作でドライバーの呼び出し1回分だけ無音で進む。最後は END を表示して止まる。
- CH ごとの $ は直近の命令番地。L はソースの行番号、+ は Hex の先頭からのバイト位置。下の行にその PLAY の APU アドレスと書き込み値を順に表示する。長い行は横スクロールできる。
- Stop やトラックの編集で再生位置をクリアする。現在の再生位置は保存されない。

### Piano Roll で各 CH を見比べる

Sequence editor の Add CH1 と Add CH3 Wave をオンにすると、再生ボタンの下に3段の Piano Roll が並ぶ。横は PLAY、縦は3段で共通の音程スケール。実行した順に並ぶため、同じ命令を3回繰り返すと3つのブロックになる。

- 塗りつぶしは NOTE、破線は HOLD、下端の灰色は REST。休符後の HOLD は下端に置く。
- ブロックを選ぶと CH、音名または命令、PLAY 範囲、PC、ソース行または Hex 先頭からの位置を確認できる。左右キーでも移動できる。選択は試奏の位置を変えない。
- 赤線は再生中の PLAY。Pause で止まり、Step PLAY で1回ずつ進む。長い断片は横スクロールし、Piano Roll の見出しから折りたためる。

表示するのは命令上の区間と基準音程。減衰による消音、出力先のミュート、ビブラートなどで実際の出音と異なる場合がある。

## 自作 Sequence を VGM に書き出す

Sequence でトラックと音色表を編集し、Step PLAY の隣の **Export VGM** を押す。保存前の編集も含め、現在有効な CH1〜3 の試奏全体が「Sequence 名.vgm」になる。Pause 中も先頭から書き出し、再生位置は動かさない。DMG Synth の VGM インポートで再生できる。

試奏と同じく、600 PLAY 区間以内に終了する断片が対象。無限ループは書き出せない。GBS 読み込み欄の曲は対象外。再編集には Sequence と音色表をそれぞれ保存する。

## 自作 Sequence と VGM の比較

Sequence の Piano Roll の下にある **Compare with VGM / VGZ** を開き、手元の DMG 録音を選ぶ。ファイルはブラウザー内で処理する。全体のほか、CH1〜4、Wave RAM、Mixer / Power に絞れる。CH3 の制御レジスターと Wave RAM は別項目。Sequence や表を直したら Compare で再実行する。

- 最初に Export VGM の出力を選ぶと同じ設定での一致を確認できる。
- 差がある場合は先頭6件について、左に試奏の PLAY・番地・値・サンプル位置、右に録音の番地・値・サンプル位置を表示する。末列が正なら録音側が遅い。INIT は試奏用の初期設定。
- 両方とも先頭を時刻ゼロとし、書き込み順に照合する。初期化や無音区間の違いは自動補正しない。1件の追加や欠落で後続もずれるため、最初の差から確認する。

[実験 T　手元の VGM / VGZ と GBS の一括照合手順と49件の結果](SURVEY.md)

### Sequence の演奏を追う

Sequence で **Play** または **Step PLAY** を押すと CH1〜3 のモニターが開く。**Pause** で表示を固定し、**Step PLAY** で 1 回ずつ進める。自然終了では最後の状態が残り、**Stop** で閉じる。

- Event はトラックの音名、Hold、Rest、End。Trig はその PLAY にトリガー書き込みがあったことを示す。音符と再トリガーを区別できる。
- Period は 11 bit の周期コード。Env/Lvl は Pulse のエンベロープ設定または Wave のレベル設定を 16 進数で表示する。実際の出力音量は表さない。
- **Register writes** を開くと各レジスターと Wave RAM の最終書き込み値を確認できる。橙は値の変化または初回書き込み、青は同じ値の再送。色がなければその PLAY では書き込みなし。

### 音量とビブラートの読み取り位置

Sequence の **Step PLAY** を押し、モニターの **Table reads · Volume / Vibrato** を開く。

- `$5200 -1 ×3 @3` は PLAY 3 に $5200 のペアを読み、周期の補正値が −1、保持期間が表の更新 3 回分という意味。緑は今の PLAY で読んだセル。次の読み取りまで表示を保持する。
- Volume の値は NR12 / NR22 に書くバイト全体を 16 進数で示す。Attack は発音開始時の初期値。CH3 は E0 で NR32 を直接指定するので Volume の番地はない。
- 休符と END でも最後の参照位置を残す。表の表示だけでは発音中かどうかは分からない。

### GBS の再生と 4CH モニター

[Analyzer](index.html) で手元の GBS または ZIP を開き、曲と Window を選ぶ。解析が終わると Play / Pause / Stop / Step が表示される。最初に Step を押すと INIT を無音で表示し、以降はドライバーの PLAY 呼び出しを 1 回ずつ進める。Resume でその位置から音を出せる。窓の終端で停止し、曲・窓・画面の変更でも停止する。再生前に窓全体の音声を準備するので、長い窓では準備時間がかかる。

CH1〜3 の Pitch は周期コード、CH4 は Noise 設定 NR43 の 16 進数。DAC On は発音可能な設定を示す。Trig はその呼び出しでトリガーを書いた場合の印。Register writes を開くと Wave RAM を含む各レジスターを確認できる。実際の出力音量、ドライバー内の音名や表の番地はこの表示からは確定できない。

## Sa・Ga2 · Field / Battle / Town

New Project → Template の初期選択。GBS は不要。Files → sequences/ で曲を選び Play。Window を Unlimited にすると停止するまで繰り返す。従来の単音は Sa・Ga2 · FFL2 · Single note で開ける。

- 01-field.seq は4拍子。CH2 の主旋律が休む間に CH1 が答える。
- 02-battle.seq は4拍子。CH3 の短い休符と CH1 の分散和音でリズムを作る。
- 03-town.seq は3拍子。CH2 の Duty を50%にして主旋律を丸くする。

まず tables/volume/melody.vol の A4 を 84 に変えて再生すると、3曲とも主旋律の初期音量だけが下がる。CH1 は echo.vol、CH3 は round.wave を共有する。効果音 confirm / cancel / strike / recover は sfx/ から個別に試せる。strike だけが CH4 を使う。[制作と測定記録](PROBES.md#journey)

### Journey を Code から弾く

Code → Run で /index.js（Field）を演奏する。/examples/02-battle.js と /examples/03-town.js も選べる。3曲とも `useSoundChip("square-gb")` と1つの `liveLoop` を使い、3CH に直接 `noteOn` / `noteOff` を送る。

`bars` の各小節は上から CH2 主旋律、CH1 対旋律、CH3 ベース。空白区切りの1マスが16分音符。音名で発音、`-` はそのまま、`.` は離鍵。例えば `F#5 - - A5` を `F#5 - . A5` に変えて Apply すると、次の小節境界で更新後の先頭小節に戻り、A5 の手前に休みが入る。CH3 は指定音の1オクターブ下で鳴る。

音色表は Sequence と共有。音符は新規作成時に別々のファイルへ展開するため、片方を書き換えても他方の譜面は変わらない。以前の Project には自動追加しない。
