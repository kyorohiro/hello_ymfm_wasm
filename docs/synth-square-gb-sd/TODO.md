# Square GB SD Synth

## Sa・Ga1・3 の表編集

- [x] [名前からマクロ番号・波形番号・番地を解決](project/legend_tables.js)。数値指定と同じ APU 書き込みを [テスト](legend.test.mjs)
- [x] Files の種類別フォルダー、作成・複製時の空き領域確保、Keyboard の選択肢、Monaco 補完と定義移動
- [ ] Files の改名時に Sequence 内の参照も更新できるようにする

## SFX → Code

- [x] CH1 と CH4 の設定、LOOP、ENDLOOP、END を編集可能な gb.playSfx の JS に変換
- [x] 4版の自作データで変換前後の書き込みとフレーム数を比較。聖剣伝説の無限ループは Stop も確認

## Sequence → Code

- [x] 4版の Project Sequence を全 CH 分の編集可能な JS に変換。元ファイルと既存 JS を保護
- [x] 自作テンプレートで全 tick の開始時刻と APU 書き込み列を比較。ループ停止とブラウザーからの再変換も確認

## [Opcode の追試](PROBES.md#opcode-audit)

- [x] 4版86曲の命令取得と未定義値の検査を自動化
- [x] 聖剣伝説 CH2 の EC / FC の書き込み、Sa・Ga1 の音長15と 0F の例外を反映
- [x] [聖剣伝説の $C1C8 の読み出しと Sa・Ga3 CH2 の FC の処理](PROBES.md#control-followup)を確認。原作者の意図は未確定
- [x] 聖剣伝説と Sa・Ga2 の E / F を分岐・後続音符・表更新まで比較し、元のバイトを保って編集・再生
- [x] Sa・Ga2 の全 CH 終了直後の書き込みを Project とストリームに反映

## 0.1.9 公開後の改善

- [x] Keyboard → Use in Code で保存パスと編集中の音色オブジェクトを選択してコピー

- [x] Keyboard 試奏時に Volume と Vibrato の現在区間を音声の再生時刻に合わせて表示

- [x] Keyboard で CH3 Wave RAM の描画、Volume / Vibrato の区間追加・削除と別名保存

- [x] Keyboard で Volume / Vibrato 表の値と長さを試奏用に編集し、確認後に共有表へ反映

- [x] [Keyboard で音色を編集・試奏](PROBES.md#keyboard-の音色候補と長押しの試算)、レジスターの推移を確認して別名保存

- [x] Keyboard の保存音色から CH と音程つきの JS 例を作成し、4版で実行
- [x] Reference の音域を版ごとに表示
- [x] Keyboard と Sequence の行試奏で直近の解析結果を共有。編集・Project 切り替え時に破棄
- [x] macOS 用 Tauri 開発版のビルド、初期 Project と WASM 出力の自動確認（リポジトリ内 scripts/square-gb-tauri/README.md）
- [ ] Tauri での実出音、ZIP 保存と復元、Monaco、GBS 解析 Worker、Windows と Linux の検証

## Code · 楽器演奏

- [x] CH 指定の発音・離鍵、音色と効果音のファイル・オブジェクト指定、複数 liveLoop と WASM の出力検証

- [x] 4版で曲を使わずに鳴らせる初期音と保存音の liveLoop、聖剣伝説・II の表指定
- [x] [DMG 直接操作と両 API のテスト](PROBES.md#direct-code)

## M7 · 効果音ドライバー

- [x] [M7.1](PROBES.md#sfx) 4版の要求欄と CH1 / CH4 表、再要求、BGM との競合を計測
- [x] [M7.2](PROBES.md#sfx-loop) 単独 CH の割り込みと復帰、I の NR12 / NR14 と対照の対応、ループの版差を自作入力で照合
- [x] [M7.3](PROBES.md#sfx-runtime) 確認済みの命令から独自実装し、同一入力で書き込み列を比較
- [x] [M7.4](PROBES.md#sfx-handoff) 終端時の CH1・CH4 復元値を BGM 状態と照合し、片側だけ先に終了する場合を検証
- [x] [M7.5](PROBES.md#sfx-independent) 独自の音楽処理で復帰用の値を作り、GBS の RAM を渡さずに割り込みから復帰までを比較
- [x] [M7.6](PROBES.md#sfx-replacement) 再生中に別の効果音を要求したときの置き換えと、片側だけを指定した場合の処理を検証
- [x] [M7.7](SPEC.md#project-effects) 自作効果音を Project で指定し、BGM 再生中に試す操作を追加する
- [x] [M7.8](PROBES.md#effect-monitor) 効果音の実行行と BGM への復帰を再生位置に合わせて表示する
- [x] [M7.9](PROBES.md#sfx-keys) 保存した効果音を Project の Keyboard と JavaScript で鳴らす
- [x] [M7.10](PROBES.md#sfx-import) 4版の GBS から sfx/ を作り、ZIP 往復後に各 ID を原本と照合
- [x] [M7.11](SPEC.md#sfx-inspector) SFX のレジスターと設定の双方向編集、単独の繰り返し試聴

## M6 · Sound Driver を楽器として使う

[追試と実装の境界](PROBES.md#held-note) · [調査資料](SOURCES.md)

- [x] M6.1 4作品の発音処理を内部の noteOn / tick / noteOff にまとめる。自作の CH1 で Sequence と発音後の書き込みを比較する。
- [x] M6.2 Project と Analyzer の Keyboard で保持中の変調を継続する。離鍵や別キーで予約した音も止める。NOTE パネルの短い試奏は残す。
- [x] [M6.3](PROBES.md#held-channels) CH2、Wave、III の Noise でも曲中の書き込み順を比較。特に I の定位マクロの途中、テンポ変更、III の同時更新を切り分ける。
- [x] [M6.4](PROBES.md#named-instrument) Project で発音箇所から名前付き Instrument を保存。版、CH、表の参照、必要な初期値を明記し、ZIP 再読込後も同じ変調を確認。表は Project 内で共有する。
- [x] [M6.5](PROBES.md#project-code) 同じ発音処理を JavaScript に公開。音声クロックで更新し、Keyboard と同じ設定・同じ長さで書き込みを比較。型宣言と Monaco 補完を用意する。
- [x] [M6.6](PROBES.md#retrigger) 単音の再打鍵と発音ごとの離鍵、実行中の編集、Stop を検証。Tetorica 独自の演奏規則として明記。

## 0.1.0 公開後の順序（当初案）

1. Sa・Ga I / III の独自ドライバーと Project 編集。下記の順に進める。
2. JavaScript API。ドライバー別の表を参照し、instrument.noteOn(60) と noteOff() で制御する。
3. 効果音の起動、BGM との競合、終了時の復帰を調査。
4. 楽器用の Keyboard、Preset、発音中の編集。独自拡張を区別する。
5. Tauri 版の作成と各 OS での動作確認。

## Sa・Ga I / III

- [x] 特定 GBS 版の命令追跡、CH4、全曲の命令境界テスト（[記録](SPEC.md)）
- [x] 37曲で独自シーケンサーの PC・CH・PLAY 順を照合。Driver check に表示。
- [x] [APU 制御](SPEC.md#legend-apu) の独自実装、合成入力と全37曲の先頭120秒の照合
- [x] I の [$F5 の保存先と $F6 の読み出し境界](PROBES.md)を合成入力で確認
- [ ] I の $F5 の用途 / $F6、未観測分岐、120秒を超える区間を調査
- [x] I / III 専用の補完、表の可視化と単音試奏、原本不要の新規テンプレート（[検証](SPEC.md#legend-edit)）
- [x] 比較できた版から Project 取込と編集に対応。ZIP 再読込後も同一の APU 書き込みを確認
- [x] 初回公開用の Web / source パッケージ、ライセンス、素材の確認

## M5 時点の整理

| 段階 | 到達点 |
| --- | --- |
| M1 | 確認済み GBS 2版の原本解析と独自ドライバーの比較 |
| M2 | Monaco で命令を編集し、複製を再生 |
| M3 | 発音中の表参照を可視化し、発音回ごとの設定を取得 |
| M4 | 取り込んだ曲と共有表を原本なしで再生。新規作成にも対応 |
| M5 | Project で共有表をグラフ編集し、NOTE から鍵盤試奏 |

[操作と保存範囲](README.md) · [原本との比較](PROBES.md#m4-project) · [鍵盤試奏の制限](PROBES.md#m5-audition)

**M6 へ移行**　原作で独立した Instrument ファイルを確認したわけではない。Tetorica 独自の [Instrument JSON](SPEC.md#named-instrument) が Project の表を参照する。

## 最初の到達点 M1（[検証完了](PROBES.md)）

対象は [確認済みの2版](PROBES.md) の選曲番号 1、それぞれ冒頭30秒（0秒以上30秒未満）。曲表の番号とは区別する。

- [x] GBS を開き、実行された CH1〜3 の命令を表示し、行から元の演奏を頭出しする。
- [x] 起動画面を Analyzer に絞り、同じ CH の次の実行番地を表示する。従来の実験画面は lab.html に分離。
- [x] 曲表から独自に命令を進める。両作品49曲の冒頭30秒で取得順、PLAY、CH、PC を照合した。
- [x] 各作品の選曲1番で E0、E4、E8 の参照先から音量、変調、波形のデータを読み、更新時刻と値を照合する。
- [x] 独自側は SM83 の実行履歴や記録済みの APU 書き込みに頼らず、各 CH の PC、待ち、分岐、変調を進め、同じ APU で再生する。
- [x] 自動比較で最初の差を曲、INIT / PLAY 番号、CH、PC、期待値と実測値で報告する。両曲の音楽用 APU 書き込みの時刻、順序、番地、値が一致したら完了。同値再送も数える。ホストの初期化は別集計し、除外範囲を記録する。

全曲の終端までの検証、別版、効果音、作曲 UI の拡張、Code タブ復帰は M1 の対象外。VGM は任意の照合用。以下の Code 項目は休止前の履歴。

## M2 · Sequence の編集と再生

- [x] Sequence と Trace を分離し、CH 別の命令列と再生位置を表示する。
- [x] 分岐をたどり、ラベル付きテキストに変換して抽出範囲のバイト一致を検証する。[結果と範囲](PROBES.md)
- [x] FFA 選曲7番の反復出口を[原本と対照2条件で確認](PROBES.md#ffa-repeat)。コピーの末尾を越える場合は行番号を表示して停止する。境界をまたぐ編集は保留。
- [x] Monaco で複製を編集し、行ごとのエラーを表示する。
- [x] 元の GBS を変更せず独自ドライバーで試奏する。分岐先と共有表の参照を維持する。
- [x] Monaco で CH 別の Opcode・引数補完、入力位置に応じた引数ヒント、命令説明を表示する。
- [x] 分岐先ラベルの補完とホバーに移動先の命令を表示し、F12 で定義行に移動する。
- [x] CH 内のラベルの参照一覧（Shift+F12）と一括名前変更（F2）を追加する。
- [x] 参照一覧を同一 CH の分岐元リストに変更。プレビューの即時終了時に発生した Canceled を防ぎ、待ち時間なしでの連続開閉をテストする。
- [x] .seq の保存と再読み込みを追加する。

## M3 · Sequence と発音中のテーブル制御

- [x] E0 / E4 / E8 と参照先を並べ、CH3 の E0 は直接指定として区別する。
- [x] 音量・変調の読み取りと Wave RAM 転送を可視化し、直近の読み取りを示す。
- [x] 複製でレベル・周期変位・持続時間・波形の値を変更し、Play / Step に反映する。
- [x] 同じ番地を共有する CH に変更を反映し、.seq v2 に差分を保存・復元する。
- [x] 選択した音符の時点で有効な設定を使い、鍵盤で単音を試奏する。E0 の CH 差と E4 の初期参照先に注意。

## M4 · GBS から Files へ、自作曲へ

- [x] 確認済み2版で全曲を sequences/ に、共有データを tables/{volume,vibrato,wave}/ に展開する。途中参照と未読範囲を区別する。
- [x] Files の3CHソースと共有表だけを入力に再生する。未取得の番地を原本で補わない。
- [x] 49曲の各冒頭30秒で命令位置、テーブル参照、APU書き込みを照合する。
- [x] 原本なしで保存・再読込し、同じ再生結果を確認する。
- [x] New Project から自作の表を名前で参照し、3CHを編集、演奏する。

検証範囲は [M4 の追試](PROBES.md#m4-project) を参照。未読領域の解析、Project 内のグラフ編集、別版への対応は対象外。

## M5 の前に · Project 管理

- [x] Tetorica を初期 Project にして、＋ から名前と固定ドライバー（FFA / FFL2）を指定する。
- [x] 対応 GBS を自動展開して切り替える。未対応版は解析のみ。Files は Project ごとに独立させる。
- [x] 自作曲や取り込んだ曲の編集内容を切り替え時に保持し、1件ずつ保存・再読込する。

- [x] 左上のメニューに新規作成、GBS 取り込み、Project ZIP / JSON の入出力をまとめる。
- [x] Project 一覧と Files、曲、CH の選択を IndexedDB に保存し、原本なしで再開する。
- [ ] Analyzer と Project の統合・分離を検討する。テーブルの番地管理も保留。

## M5 · Project で共有表を編集して演奏する

- [x] Volume / Vibrato の値と持続時間、Wave の32点を16進欄と同期して編集する。直前の操作を取り消せる。
- [x] 自作曲の保存・復元後の APU 出力と、[取り込み済みの表の形式](PROBES.md#m5-project)を確認する。
- [x] Sequence の命令から参照している表を開き、元の CH と行に戻れるようにする。
- [x] 選択した NOTE の発音回を選び、鍵盤試奏しながら共有表を編集する。[検証と制限](PROBES.md#m5-audition)

## 開発記録と後続候補

- [x] 資料・ライセンス台帳、独立したファイル構造案、英語版の曲表比較
- [x] GBS による発音区間の観測、2作品比較
- [x] 英語版トラック断片の読み取り、CH 別オペランド長のテスト
- [x] 独立 UI と自作 Pulse の試奏
- [ ] JP / US / EU 別にユーザー提供データのテーブル位置、番地変換、範囲と曲数を検証。ROM 自動判定はそれまで保留
- [x] [CH2 の固定テンポと音長、発音中の E0 / E4 の比較](PROBES.md)、表の書き込みプレビュー
- [x] [CH2 の休符・継続・連続音の書き込みと表の再開位置](PROBES.md)、端数と更新の同時処理
- [x] CH2 の休符・終端と CH1 終端の遅延を確認。既存 WASM APU の出力を [実験 D](PROBES.md) で測定
- [x] [実験 E](PROBES.md) で CH1 / CH2 の出力、表更新の位相、CH3 休符を含む終了順を検証
- [x] [実験 F](PROBES.md) で CH1 / CH3 の E7 の読み取り、CH2 のテンポ途中変更とゼロ指定を比較。Sequence の作品別表示を追加
- [x] [実験 G](PROBES.md) で E1 / E2 / E3 / EB の分岐と反復を比較し、Loop trace を追加
- [x] [実験 H](PROBES.md) で CH2 の分岐と変調表を比較。Loop trace の有限断片を既存 APU で試奏
- [x] [実験 I](PROBES.md) で CH2 の音程とオクターブを照合。Loop trace で試奏
- [x] [実験 J](PROBES.md) で CH2 の周期折り返し、全音長の消音書き込み、E0 と APU 減衰を比較
- [ ] 独立した Gate 指定の有無は未確定。未分類の命令を調べる際に再確認
- [x] [実験 R](PROBES.md) で E4 の周期・深さ・開始時刻と音長を比較。CH2 tables に表示
- [x] [実験 S](PROBES.md) で発音中の E7 変更と継続 E を組み合わせ、ビブラート更新の位相を確認
- [ ] 音量・波形・変調テーブルと SFX 競合を調査。互換 instrument と拡張 API の名前空間を分離
- [x] 共通 Virtual Files と JS Runtime を Code に接続。CH1〜3 の試奏、保存済みの表と曲の読み取り、手動保存と停止を確認
- [x] Code の Monaco 補完、ダウンロード用型定義、保存した有限 Sequence の playSequence API
- [x] ユーザー提供 VGM ・ VGZ と試奏のレジスター書き込み比較（合成データで検証）
- [ ] パッケージのライセンスと非同梱検査。Sa・Ga1/3 は別調査
- [x] [実験 K](PROBES.md) で CH1 と CH2 の同時発音、E5、更新位相、NR10 書き込みを比較
- [x] [実験 L](PROBES.md) で CH3 の E8 と E0、発音順、3トラック同時試奏を確認
- [x] [実験 M](PROBES.md) で E6 00〜03 の全遷移と他 CH の出力保持を確認
- [x] [実験 N](PROBES.md) で E4 の途中変更、残り時間とトラックごとの独立性を比較
- [x] [実験 O](PROBES.md) で CH1・CH2 の E0 を発音中に変更した際の音量表の再開位置と再トリガーを比較
- [x] [実験 P](PROBES.md) で CH1 の NR10 書き込みを調査。対象の音楽命令では専用命令を検出せず
- [x] EA / E9 の第2カウンターと入れ子を3トラックで確認し、Loop trace に表示
- [x] EA を省略した場合の初期値を両 GBS で比較（実験 P）
- [x] [実験 Q](PROBES.md) で自然終了と再 INIT のカウンターを比較。Loop trace に反映
- [x] CH2 tables の E0 / E4 で tablePulse を試奏。PC キー・画面鍵盤、85音の書き込み比較、APU 消音を確認
- [x] CH1 の試奏を追加し、CH2 と異なる表更新位相を切り替えて確認する
- [x] CH3 Wave の鍵盤試奏、32点の波形編集、Loop trace とのバンク共有、4音量と85音の比較
- [x] 試奏用の独立 Virtual Files で Wave / Volume / Vibrato をセット保存。ブラウザーでの再読み込み、JSON 入出力を確認
- [x] Pulse E0 と全 CH の E4 をグラフ編集。持続時間、値、Undo、複数の表、16進欄と Files の同期を確認
- [x] 固定テンポの Loop trace に CH 別の命令入力、ラベル、コメント、Hex 相互変換を追加
- [x] Sequence のソース、開始番地、利用トラック、profile を Files に保存・復元する
- [x] Loop trace の Pause / Resume / Step PLAY、各 CH の PC とソース行・Hex オフセット表示、命令行と書き込みの追跡
- [x] Piano Roll で3CHの基準音程・NOTE / HOLD / REST・再生位置を表示し、各ブロックから命令位置を確認
- [x] 自作 Sequence の VGM 出力、DMG Synth での読み戻しと左右 PCM の一致確認

- [x] [実験 T](SURVEY.md) で49件の曲対応と先頭最大30秒のレジスター統計を照合
- [x] [実験 U](SURVEY.md) で実験 T の CH2 全228区間を E4 の表読み取りと照合
- [x] Sequence と Code の playSequence に CH1〜3、レジスター再送・変更、Wave RAM、トリガーの表示を追加
- [x] Sequence と Code の Table reads で CH 別の Volume / Vibrato の参照番地、値、期間、読み取り PLAY を確認
- [x] GBS 解析窓の再生と4CHモニター、Pause / Resume / Step、両作品49曲の冒頭5秒を照合（PROBES.md）
