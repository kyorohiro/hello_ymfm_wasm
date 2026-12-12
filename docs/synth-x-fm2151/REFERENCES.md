# X FM2151 Synth の参照資料

## MDX・PDX の読み込みと再生

| 著者・資料 | 参照した内容 |
|---|---|
| [YURAYSAN『MXDRV v2.06+16/02EX 内部資料 修正/追加』](https://w.atwiki.jp/mxdrv/pages/23.html) | 対象版の MDX ヘッダー、音色のオペレータ順、演奏命令と引数、音量の表現。 |
| [vampirefrog / mdxtools『MDX binary format』](https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md) | PDX 名、相対オフセット、27 バイトの FM 音色、トラックと命令の読み方を照合。上記資料をもとにした英語の解説。 |
| [MXDRV 用 MML](https://w.atwiki.jp/mxdrv/pages/19.html) | 曲側から見た命令の意味。特に PCM の F0〜F4、初期値 F4、PDX ファイルの指定。 |
| [acidcat『PDX anatomy』](https://hed0rah.github.io/audio_files_anatomy/pdx-anatomy.html) | 標準 PDX の96スロット、各サンプルの絶対オフセットとバイト長、空きスロットの扱い。 |

## PCM8 の調査

| 著者・資料 | 参照した内容 |
|---|---|
| [GORRY『MXDRVg』](https://gorry.haun.org/mx/) | YM2151 の FM 8ch と MSM6258 の ADPCM 1ch という本体構成、および PCM8 の登場による ADPCM 多重演奏の経緯。 |
| [よっしん『デモシーン発生以前の日本の状況』](https://yosshin4004.github.io/demoscene/japanese_scene/index.html) | PCM8 作者・江藤啓氏への言及と、10 MHz 機で周波数・音量を固定して8音をミックスしたという当時の利用者の記述。 |
| [Battle of the Bits『MDX』](https://battleofthebits.com/lyceum/View/MDX%2B%28MXDRV%2BMML%2Bfor%2BSharp%2BX68000%29) | EX-PDX のバンクを作り、MML の P〜W にサンプルを割り当てる作例。 |
| [Rennsou1 / mml2mdx マニュアル](https://github.com/Rennsou1/mml2mdx/blob/master/docs/Manual_EN.md) | 拡張環境の F 値とサンプル形式の対応。8bit・16bit リニア PCM と標準 ADPCM の区別。 |

PCM8 の互換実装に向けては、対象とするドライバーの版、同時発音時に各パートで変更できる音量・レート・パン、合成時の丸めを引き続き確認する。上記の多重演奏に関する記述と、拡張環境のマニュアルで説明されている機能は、それぞれ出典の対象範囲で扱う。

### Tetorica の互換性の基準

PCM8 対応の目標は、MXDRV で同じ MDX・PDX を演奏したときの挙動を再現すること。上記の MXDRV v2.06+16/02EX 資料を命令解釈の出発点とし、P〜W の各パートで、指定したサンプルがいつ鳴り、いつ止まり、重なった区間でどう聞こえるかを比較する。

比較結果には、使用した MXDRV と PCM8 ドライバーの名前・版、対象の MDX・PDX、確認した演奏区間を記録する。音量・レート・パンについては、曲が指定した値と、その組み合わせで実際に得られた出力を記録する。

### PCM8 の P/Q 重ね合わせ比較（2026-12-12）

参照環境は GOROman の WASM MDXPlayer v0.12。作者表示は MXDRV 2.06+17 Rel.X5-S、MXDRVg V2.00a（GORRY）、X68Sound_src020615（m_puusan）、64bit 移植（Yosshin）。PCM8 部分の単独の版番号は未確認。比較には配布済みワークレットを外部から読み込んだ。[プレイヤーと作者表記](https://goroman.github.io/mdx/)・[参照ワークレット](https://goroman.github.io/mdx/mdx.wasm.js)

[比較スクリプト](../../scripts/check_x_pcm8_overlap.mjs) が同じ KIT.PDX と3通りの MDX（P のみ、Q のみ、P＋Q）を生成する。P は減衰する高音2成分、Q は短い低音。タイマー B は216、P は tick 0〜80、Q は tick 20〜40、両方とも F4・v15・中央出力。出力は 44,100 Hz、比較値は左チャンネルの線形 RMS。Tetorica は Synth のマスター／ミキサーフェーダーを通す前、参照側は公開ワークレットの出力を測定した。

| 区間（再生開始からの秒） | 内容 | Tetorica P＋Q | 参照 P＋Q |
|---|---|---:|---:|
| 0.08〜0.16 | P のみ | 0.015635 | 0.074781 |
| 0.28〜0.37 | P と Q が発音 | 0.022835 | 0.063739 |
| 0.52〜0.73 | Q 停止後も P が持続 | 0.008542 | 0.040891 |

- 最初に振幅の絶対値が 0.002 を超えたフレームで比較すると、P と Q の発音間隔は Tetorica が 9,037、参照が 9,034 フレーム。起動から初音までの遅延はこの差に含まれない。
- Q 停止後の P 単独と P＋Q の RMS は、Tetorica が 0.008528 と 0.008542、参照がいずれも 0.040891。Tetorica では合成後の ADPCM 再符号化による波形差が残る。
- 各パートの v0〜v15 は P 単独で参照の出力振幅比を測って設定した。同時発音時の絶対音量、低音と高音の相対レベル、フィルター、飽和と丸めの再現は未検証または未一致。
- 検証済みの入力は標準 PDX の4bit ADPCM、中央出力、F4。実装には F0〜F4 の再生位置の進め方があるが、ほかのレートの参照比較は未実施。複数パートでの左右個別出力、細かい音量指定、EX-PDX の追加バンク、リニア PCM は今後の対象。

再現手順（リポジトリ直下で実行）。参照ファイルの SHA-256 は `49faadf4db1e2434603ad6328f6d0abc18d39497700ff419cc456f65ec523efe`。

```sh
curl -fsSL https://goroman.github.io/mdx/mdx.wasm.js -o /tmp/mxdrvg-worklet.js
node scripts/check_x_pcm8_overlap.mjs /tmp/mxdrvg-worklet.js
```

### FM の音程 LFO とポルタメント（2026-12-12）

対象は MDX の $EC（ソフトウェア音程 LFO）、$E9（LFO ディレイ）、$F2（ポルタメント）。バイナリの並びは [MXDRV データ資料](https://w.atwiki.jp/mxdrv/pages/23.html) と [mdxtools の命令表](https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md) を参照した。$EC の短縮形の ON/OFF は資料間で表記が異なるため、上記 MXDRVg ワークレットの出力を採用した。$80 で変調が止まり、$81 で設定済みの波形が先頭から再開した。

FM A で同じ音符を繰り返し、別トラックで毎 tick マーカーを書き、YM2151 の KC/KF（$28/$30）を観測した。タイマー B は216。周期4、変位 $0100 の三角波の最初の8 tick は、無変調時からの相対値が 1, 2, 3, 2, 1, 0, −1, 0（単位は半音の1/64）になった。$F2 $01 $80 は 0, 1, 3, 4, 6, 7 と上昇し、次の通常音符で変位がゼロに戻った。比較は音程の相対変化を対象とした。波形番号3・7の挙動は未確定。

[回帰テスト](./mdx-playback.test.mjs) には波形、ディレイ、停止／再開、正負の滑音を収録。実曲では TAMA.MDX と SOLM0A.MDX をブラウザーで開き、発音・一時停止後の試奏・シーク・再開を確認した。

### FM の音量 LFO（MDX $EB）

上記と同じ MXDRVg ワークレットで、FM A の TL レジスター $60、$68、$70、$78 を tick ごとに読んだ。アルゴリズム4、元の TL が 5 / 10 / 15 / 20、音量 v8 のとき、静止値は 5 / 10 / 36 / 41。周期4・深さ $0100 では最初の2スロットは固定で、後ろの2スロットに次の値が加算された。

| 波形番号 | 最初の8 tick の TL 加算値 |
| --- | --- |
| 0（のこぎり波） | 0, 1, 2, 3, 0, 1, 2, 3 |
| 1（矩形波） | 0, 0, 0, 0, 1, 1, 1, 1 |
| 2（三角波） | 0, 1, 2, 3, 4, 3, 2, 1 |

三角波で深さ $FF80 のときは 2, 1, 1, 0, 0, 0, 1, 1。$80 で通常の TL に戻り、$81 で設定した波形が先頭から再開した。$E9 で3を指定すると、新しい音符の最初の2 tick は変調なし、3 tick 目から波形の先頭が現れた。波形3（ランダム）の乱数列と拡張番号は未対応。

[MXDRVg の参照プレイヤー](https://goroman.github.io/mdx/)と[回帰テスト](./mdx-playback.test.mjs)。実曲 ZELA_.MDX と ZELDA.MDX はブラウザーで出音、一時停止中の鍵盤試奏、シーク、再開を確認した。

### FM 曲のフェードアウト（MDX $E7 $01）

[MXDRV データ資料](https://w.atwiki.jp/mxdrv/pages/23.html) の $FO 命令に該当する。手元の ILOVEYO.MDX はトラック1で速度60、LAGP01S.MDX はトラック4で速度10を指定している。

前節と同じ MXDRVg で、タイマー B=216、FM A に持続音、FM B に毎 tick のマーカーを置き、キャリア TL とマーカーの停止時刻を観測した。速度 0、1、2、3、10、11、60、255 で TL が1増える間隔は順に 2、2、3、3、7、7、32、129 tick。速度10の場合、434 tick で基準 TL 21 が83になり、441 tick でマーカーが止まった。速度0で開始し7 tick 後に速度10を再指定すると、減衰量3を保ち、次の増加は14 tick 目だった。

[回帰テスト](./mdx-playback.test.mjs) は別トラックからの開始、キャリアとモジュレーターの区別、再指定、曲の終了時刻を検査する。対象は FM 曲で、PDX サンプルを発音する曲のフェードは未検証・未対応。

Chromium で両曲の出音を確認し、フェード開始の約1秒前にシークして自然終了まで再生した。変換結果上のフェード開始と曲末は、ILOVEYO.MDX が166.18秒と189.92秒、LAGP01S.MDX が84.34秒と88.75秒。

### YM2151 ハードウェア LFO のキー同期（MDX $EA）

TOKIA07S.MDX は FM トラック5でモード $43 を指定する。[MDX 命令表](https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md) の sync/wave バイトの bit 6 をトラックごとに保持する。

上記 MXDRVg に、レジスター $01 に目印の $40 を書いてから発音する短い曲を入力した。通常音符ではキーオンの tick に $00 が読めた。キーオンを2 tick 遅らせると変化も2 tick 遅れた。レガートの後続音では目印が残った。MHOF はトラック感度を切るが同期指定は保持する。同期ビットのない $EA 設定を書き直すと目印が残った。

2トラックの対照実験では、A を三角波のピッチ変調で鳴らし続け、B の感度を0、音量を最小にして13 tick 後にキーオンした。44.1 kHz の左出力19,200サンプル中、B の同期指定の有無で12,647サンプルに差が出た。B に明示的な $01=$02 → $00 の書き込みを加えると同期ありとの最大絶対差は0.161から0.021に縮んだ。参照との波形の完全一致や、リセットパルスの実機クロック幅は未検証。

[ymfm の OPM 実装](https://github.com/aaronsgiles/ymfm/blob/main/src/ymfm_opm.cpp) が描画中に共有 LFO のリセットを評価するため、変換先ではキーオン時に bit 1 を立て、次の VGM サンプルで解除する。曲の tick と長さは維持する。[回帰テスト](./mdx-playback.test.mjs)

実曲 TOKIA07S.MDX の変換結果には同期パルスが105回含まれた。Chromium で出音を確認し、曲頭から約18.87秒の曲末まで再生した。今回対象にしたローカルの MDX 20曲は全曲変換を通過した。

### PCM8 のパート別パン

手元の MDX と同じフォルダーにある PDX を組み合わせ、パートのパンとサンプル残長を追った。ORIGINAL/TOKAI.MDX ＋ TOKAI.PDX では tick 4584 で pan 1 と pan 2 のサンプルが同時に進む。現行のアプリはこの曲を変換すると PCM8 のパート別左右出力が未対応というエラーになる。

上記の P/Q 合成フィクスチャを中央、P 左・Q 右、その逆で実行した。参照は同じ [MXDRVg ワークレット](https://goroman.github.io/mdx/)。P 左・Q 右の重なり区間（44.1 kHz、フレーム12500以上16200未満）の RMS は左0.058872、右0.024903。左は P 単独、右は Q 単独の出力と69,120サンプルすべてが一致した。パンを交換すると左右も完全に入れ替わった。単独の無音側は全サンプルがゼロだった。

Tetorica でも P 単独の pan 1 は左、pan 2 は右で、同じ区間の無音側の RMS はゼロ。複数パートを先にモノラルに足し合わせる現在の経路では、合成後に MSM6258 のパンを切り替えても同時刻の二つの信号は分離できない。左右を保持するには PCM8 のミックス段階から別々の出力が必要。音量の絶対値と実機での出力は比較対象外。[再現スクリプト](../../scripts/check_x_pcm8_overlap.mjs) は上記と同じコマンドで実行できる。
