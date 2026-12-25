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

[GBS driver](../vgm_analyzer/gbs/driver.js)・[CPU](../vgm_analyzer/gbs/cpu.js)・[GBS 入力](../synth-dmg/gbs.js) は BSD-3-Clause。[fflate](../playground/vendor/fflate-LICENSE) は MIT。[DMG コアの出典](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/README.md) と [ライセンス](../../third_party/tetorica-soundchip-native/vendor/mame-gameboy/LICENSE) を保持。MAME gb.cpp 0e6df89e98f10a05af5fd4df32572982e1709c81、gb.h fca00cace9e40ca70d82bbcc6dbd82167325e12b。配布時は [既存の著作権表示](../attribution.md) と個別ライセンスを含める。ベースのリポジトリは 53cc0baf。
