# Square GB SD Synth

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
- [ ] CH2 の独立した Gate 指定の有無と、変調で周期が範囲を外れる場合を調べる
- [ ] 周波数の周期性、深さ、発音後の開始時刻と音長の相関を測定。APU 内部の sweep とは分ける
- [ ] 音量・波形・変調テーブルと SFX 競合を調査。互換 instrument と拡張 API の名前空間を分離
- [ ] 共有 Virtual Files と JS Runtime、VGM 比較・出力、Pause / Step、PC と Hex の連動、表編集、Piano Roll
- [ ] パッケージのライセンスと非同梱検査。Sa・Ga1/3 は別調査
