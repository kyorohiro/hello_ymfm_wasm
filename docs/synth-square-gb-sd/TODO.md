# Square GB SD Synth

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
- [ ] FFA 選曲7番の反復を抜けた先の扱いを確認する。境界をまたぐ編集は保留する。
- [x] Monaco で複製を編集し、行ごとのエラーを表示する。
- [x] 元の GBS を変更せず独自ドライバーで試奏する。分岐先と共有表の参照を維持する。
- [x] Monaco で CH 別の Opcode・引数補完、入力位置に応じた引数ヒント、命令説明を表示する。
- [x] .seq の保存と再読み込みを追加する。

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
