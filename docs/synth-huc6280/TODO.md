# Tetorica HuC6280 Synth 改善 TODO

[現行仕様](README.md) · [HuC6280 Synth](index.html) · [操作の参考にする FM2612 Synth](../synth/index.html)

PC Engine の白・グレー・オレンジの配色と音源固有の操作を保ち、FM2612 Synth に操作体系を合わせる。最初の作業範囲は **1 と 2**。配布は 7 でまとめて行う。

チェックは実装と確認が両方済んだ時点で付ける。既存機能は先に動作を確認し、不足分だけ変更する。各節の完了時に、確認した環境・テスト・未解決点をその節に追記する。

全フェーズ共通で、PC Engine の音源について参考にした技術資料、先行実装、ブログや掲示板の情報を作業の都度 [REFERENCES.md](REFERENCES.md) に追記する。出典と判断、検証できた範囲を同ファイル末尾の書式で残す。

## 1. 起動・レイアウト・Files・Code

- [x] ヘッダーをメニュー、製品名、Files、Code／Synth、Master 中心にまとめる。関連リンクと長い説明はメニューや「?」へ移す。
- [x] 外枠、パネル、Files と本文の間隔を縮める。FM2612 の外側 6px、内側 12px、列間 10px を出発点にし、文字と操作ボタンの大きさは保つ。
- [x] Code モードでエディターを画面下端まで広げる。Files と Monaco を独立してスクロールできるようにし、本文の二重スクロールを防ぐ。
- [x] Files の並び、フォルダー操作、右クリックメニューを FM2612 と照合する。既存の Auto apply、Save、Save all、Discard、Cassette 復元を維持する。
- [x] VGM の選曲、再生、一時停止／再開、停止、シークを通常幅で1行に収める。曲名や時刻の更新でタブが上下しないようにする。
- [x] Waveform／Spectrum を折りたためるようにする。閉じたときはグラフの高さを残さない。
- [x] 最初のモジュール読み込み前から起動状況を表示し、プロジェクト復元後に解除する。失敗時は理由と Reload を表示する。
- [x] 初回発音、Code、VGM の遅い読み込みは操作を遮らず表示する。完了・失敗・キャンセル時に消し、並行処理中に早く消えないようにする。
- [x] 初回キー入力を確認する。準備完了まで押し続けたキーは発音し、途中で離したキーや Stop 済みの入力は後から鳴らさない。

**完了条件**　Chromium と WebKit で、Files 開閉、初回 Code 切り替え、低速読み込み、幅 1280／850／390px の表示を確認する。配布 ZIP でも起動できること。

2026-12-24　配布用構成を Chromium と WebKit で確認。起動と初回キーは `scripts/check_huc6280_synth_browser.cjs`、Monaco と代替エディターの表示は `scripts/check_huc6280_code_workspace_browser.cjs` で確認。Files は既存の操作を維持。起動待ちと初回音声の遅延はテストで再現し、ネットワーク障害の全パターンは未検証。

## 2. Setting・発音表示

- [x] Mixer の隣に Setting を追加し、Code モードからも開けるようにする。設定の保存先と初期値を README に記録する。
- [x] HuC6280／MSM5205／CD-DA タブと CH1〜CH6 の発音表示を追加する。Auto の選択状態と実際に割り当てられた CH の点灯を区別する。
- [x] Keyboard、Code、VGM ごとに点灯の根拠を確認する。選択中、パラメーター変更中、発音中を混同しない。ミュート時と LFO 変調専用 CH2 の表示ルールも記録する。
- [x] 既存の Auto update と Live highlight を Setting から操作できるようにし、タブ側にも残す操作は双方向に同期する。
- [x] 点灯を無効にしたときは表示用の余分な更新を止める。Pause、Stop、自然終了、曲変更で点灯が残らないことを確認する。

| Setting の項目 | 初期値 | 対応する節 |
| --- | --- | --- |
| Show chip and channel activity | On | 2 |
| Auto update | On | 2 |
| Live highlight | On | 2 |
| Show all channel states | Off | 3 |
| Save edits to Auto and CH1–CH6 presets only | On | 4 |
| Waveform update | Pointer release | 5 |

**完了条件**　各入力経路で発音先が分かり、設定変更やタブ移動で発音が途切れないこと。再読み込み後も設定を復元できること。

2026-12-24　上記2本で Setting の再読み込み、双方向同期、鍵盤・Code・VGM とメディアの点灯を確認。ミュートと変調専用 CH2 の単体テスト、MSM5205 の区間判定と自然終了のテストを追加。判定方法と限界は [参考資料](REFERENCES.md) を参照。

## 3. Show all・VGM の状態保持

- [x] 既存の6CH状態取得処理を再利用し、HuC6280 タブの Show all と Setting を同期する。表示は広い画面で2列、狭い画面で1列とする。
- [x] 各 CH のモード、Period、Volume、左右バランスを表示し、Wave は32サンプルの波形を描く。
- [x] CH1 と CH2 の LFO ペアはキャリアと変調元を区別し、速度・深さを表示する。CH5／CH6 の Noise は周波数設定を表示する。
- [x] DDA は取得できる出力履歴を波形にする。瞬間の DAC 値から元の PCM 素材を推定しない。履歴を取得できない場合は明示する。
- [x] Pause 中の編集・試奏と、Stop／自然終了時の最終設定保持を確認する。発音を止めた後も取得済みの音色を確認でき、元の編集内容を勝手に上書きしないようにする。
- [x] Show all の On／Off で描画負荷と音切れを比較し、非表示時には波形描画を止める。

**完了条件**　6CH の一覧と個別表示が同じ再生位置で一致し、値の更新で配置が揺れないこと。

2026-12-24　配布用構成を Chromium と WebKit で確認。両方で 1280／850／390px、Files 開閉、Pause 時の個別 CH と一覧のフレーム・Period 一致、Stop 後の Last VGM、試奏・保存を確認した。
`scripts/check_huc6280_code_workspace_browser.cjs` で Code の持続音を各600ms観測。両ブラウザーとも On／Off 各37描画フレーム、無音判定0回、一覧内部の DOM 変更0件。静止した設定での短時間測定のため、高頻度の波形更新時や長時間の音切れは未評価。Pause 試奏の確認は `scripts/check_huc6280_synth_capture_browser.cjs`。

## 4. Preset・サンプル管理

- [x] Auto と物理 CH の編集先を Files に表示する。保存先は `/presets/auto.huc6280.json` と `/presets/ch1.huc6280.json`〜`ch6.huc6280.json`。既存形式との互換性を先に確認する。
- [x] 保護設定 On では選んだプリセットを専用ファイルにコピーして編集する。Off で元ファイルを編集する場合も保存先を明示する。
- [x] 手動保存、Auto apply、破棄、再起動、旧 Cassette の読み込みと再出力で、音色や未保存の変更が失われないことをテストする。
- [x] Menu からインポートした VGM を再生対象に選択する。既存の原本保存、音色抽出、重複回避と Files からの通常追加の違いを保持する。
- [x] MSM5205 の素材を Files と音源タブの両方から選べるようにする。CD-DA のセッション限定素材は保存対象と区別する。

**完了条件**　別の CH に切り替えて戻しても編集内容が残り、保護対象のファイルが変更されないこと。

検証　`code_files.test.mjs` で保護 On／Off と CH1〜6 の Cassette 再読込を確認。
Chromium・WebKit の `check_huc6280_*_browser.cjs`（synth、working_saved、synth_manual、synth_msm5205、synth_cdda）で、CH 切替、Save／Discard、Menu の VGM 選択、素材の読み込みを確認。

## 5. Keyboard・リアルタイム編集

- [x] 数値操作はドラッグ可能な「− 数字 ＋」、切り替えは状態が分かるボタンに統一する。マウス操作で演奏キーを奪わず、Tab キーでも操作できるようにする。
- [x] Keyboard に Normal／Key On／Key On/Off を追加する。On と Off の時間は別々に指定し、Off は初期 10ms、0ms も許可する。
- [x] Tremolo を Keyboard の演奏補助として扱い、HuC6280 のハードウェア LFO と区別する。離鍵、フォーカス喪失、Stop、音源切り替えで再発音を止める。
- [x] Wave／Noise／LFO／DDA ごとに発音中に変更できる値と次の発音から効く値を確認し、README に記録する。
- [x] 波形描画の反映を Pointer release／Immediate／Apply から選べるようにする。初期値は描画操作を終えた時点。離鍵とは独立させる。
- [x] 描画による意図しない消音・再発音を防ぐ。Immediate は更新頻度を制限し、最終点の反映を保証する。

**完了条件**　鍵盤を押したまま設定や波形を変更でき、離鍵後に音やタイマーが残らないこと。

検証　`editor.test.mjs` で波形の反映時点、更新間隔、最終点、下描きと CH 切り替えを確認。
`scripts/check_huc6280_synth_browser.cjs` で保持中の発音 ID、音量、離鍵後のリリース、描画キャンセルを検証。
`scripts/check_huc6280_synth_manual_browser.cjs` でトレモロ操作と鍵盤のフォーカスを確認。

## 6. Mixer・音量測定

- [x] 現行の音源別ゲインと Master の既定値・上限を確認する。FM2612、CPS1、X FM2151 と共通の測定条件を決める。
- [x] 単音、複数 CH、MSM5205、CD-DA、混合出力のピークと RMS を測定する。入力条件、測定区間、調整前後の数値を記録する。
- [x] 測定結果を基に Mixer 側の初期値・可変範囲を決める。Master で音源間の差を補正しない。
- [x] CH ミュートの操作を統一する。CH2 をミュートしても CH1 への LFO 変調が維持されることを確認する。

**完了条件**　音量調整の根拠が追跡でき、Keyboard・Code・VGM で同じ Mixer 設定が効くこと。

[測定表](README.md#mixer-calibration)と `scripts/measure_huc6280_synth_levels.test.mjs` に記録。
最大音量の6音ユニゾンと両メディアの同時出力ではフルスケール超過あり。
ブラウザー確認は `scripts/check_huc6280_{shared_channel_mixer,synth_mixer,synth_cdrom2}_browser.cjs`。

## 7. 総合確認・一括リリース

- [x] 各節の回帰テストを追加し、`node --test docs/synth-huc6280/*.test.mjs` と関連するブラウザーテストを実行する。
- [x] Keyboard／Code／VGM の切り替え、Pause 中の試奏、シーク、Files 復元、MSM5205／CD-DA の連携を通しで確認する。
- [x] README の日本語・英語、操作ヘルプ、Code の型定義と実際の挙動を照合する。
- [x] Web 配布 ZIP とソースを検証し、同じ Web 版を `w/tetorica-huc6280-synth-tauri` に取り込む。
- [x] Windows・Linux のビルドを確認する。Mac は Intel／Apple Silicon ともに DMG とアプリの Developer ID 署名、アプリの公証を確認する。
- [x] 公開時に itch.io の対象チャンネルとバージョンを照合し、一括更新後に反映を確認する。

### 2026-12-24　0.100.2 公開記録

- Web では `node --test docs/synth-huc6280/*.test.mjs scripts/package_itch_huc6280_synth.test.mjs scripts/measure_huc6280_synth_levels.test.mjs` の749件を確認。Code の宣言は初期コード、6CH の制約、Wave／Noise／LFO／DDA、メディア API の型と定義位置を検査した。Setting の保存先保護と初期値を日英で補足した。
- Chromium／WebKit の確認は `scripts/check_huc6280_*_browser.cjs` のうち今回15本、フェーズ6の Mixer／CD-ROM² 3本。Keyboard・Code・VGM の切替、手動操作、Pause 試奏、Seek とキャッシュ、Files 復元、Live highlight、時刻指定、MSM5205／CD-DA のタイムアウト回復を確認した。
- Capture の再読込テストでは、保存メッセージのパスが直前のプロジェクトに含まれていないことを確認する。保存直後のデータが同じ Auto 枠や直前に保存した CH を誤選択せず、Auto 編集後に名前付き音色を復元できることを検査した。
- `sh scripts/package_itch_huc6280_synth.sh 0.100.2` で作成した ZIP の SHA-256 は `16364f9bd1ea2765962b0208192c6baf0d658912a44465510cb51e851071bfad`。同梱したブラウザー用ソース180件を照合し、Web ZIP の全219件と Tauri の dist がバイト単位で一致した。配布版の Monaco は Chromium で確認。
- Tauri `5d493f8`。旧版の直接起動と新版の startup.js 経由の起動に対応。ヘッダー変更後の Pin／出力先、メニューからの VGZ／WAV 読み込みを Chromium と WebKit で確認。Python 38件、Node 42件、Rust 24件が通過。デスクトップ IPC は模擬し、実出力機器を開く Rust テスト2件は除外した。
- [Actions 51592080296](https://github.com/kyorohiro/tetorica-huc6280-synth-tauri/actions/runs/51592080296) から Windows x64 の NSIS、Linux x64／ARM64 の AppImage・deb を取得。Mac は手元で作成した Intel／Apple Silicon 版の DMG とアプリの Developer ID 署名、アプリの公証チケット、識別子、版、CPU を確認。
- [itch.io](https://kyorohiro.itch.io/tetorica-huc6280-synth) で全9チャンネルが 0.100.2 として処理完了。butler status のビルド番号は html 2859401、source 2859402、win-x64 2859403、linux-x64-deb 2859410、linux-x64 2859413、linux-arm64-deb 2859416、linux-arm64 2859418、mac-arm64 2859419、mac-x64 2859422。

## 8. HES 取り込み（0.100.2 公開後）

- [x] Analyzer の CPU・バス・タイマーと Worker を共用し、単体の HES から曲番号と秒数を指定して PSG を VGM に取り込む。
- [x] 自作のテストドライバーで音色抽出と再生を確認。ヘッダーと中断は `hes_import.test.mjs`、配布版の操作は `scripts/check_huc6280_synth_browser.cjs` で Chromium・WebKit を確認。出典は [REFERENCES.md](REFERENCES.md)。
- [x] M3U の曲名・番号・秒数から取り込む曲を選択。単体ファイルの同時選択と ZIP 内の相対パスに対応。
- [x] 自作 HES でタイマー・VBlank、DDA 書き込み順序、300秒の記録量と上限超過時の復帰を検証。[測定記録](REFERENCES.md)。
- [x] MAME 0.289 で同じテストを実行し、割り込みに伴う DAC 書き込み時刻・値を比較。[結果と再現手順](REFERENCES.md)。
- [x] VBlank 初回の729フレーム差を MAME 6条件で切り分け、CR とステータス読み取りを反映。映像の起動位相は未再現。[記録](REFERENCES.md)
- [x] HES 取り込みで不等間隔の DDA を5ビット PCM として抽出し、C4 で試奏。通常の VGM の抽出条件は維持。[検証記録](REFERENCES.md)
- [x] HES の DDA を音量・パンの変更で区切り、各区間の値を保持して試奏。[検証記録](REFERENCES.md)
- [x] Auto の DDA 波形で範囲指定・切り出し・描画・直前の取り消しに対応。抽出元を保持して鍵盤試奏とプリセット保存を確認。
- [x] Auto の DDA 波形を1サンプルまで拡大し、表示範囲の移動、選択範囲への拡大、鍵盤試奏中の CH 別再生位置に対応。[検証記録](REFERENCES.md)
- [x] DDA の選択範囲を Trim 前に試奏。試奏用ループと再生中の境界変更に対応。[検証記録](REFERENCES.md)
- [x] DDA 選択範囲を samples/ に保存、または WAV として直接ダウンロード。Cassette 内のデータと MSM5205 での読み込みを確認。[検証記録](REFERENCES.md)
- [x] Auto の DDA から samples/ 以下の WAV を選択して等速で読み込み。保存した選択範囲の全サンプル、ファイル差し替え時の取り消しを確認。[検証記録](REFERENCES.md)

- [x] [itch.io](https://kyorohiro.itch.io/tetorica-huc6280-synth) 0.100.3 公開。Web 0da308f6、Tauri 46a9939。butler status で html 2866226、source 2866227、mac-arm64 2866229、mac-x64 2866235、win-x64 2866239、linux-x64-deb 2866242、linux-x64 2866244、linux-arm64-deb 2866246、linux-arm64 2866248 の処理完了を確認。

## 9. MSM5205 波形編集（0.100.4 公開済み）

- [x] 波形拡大・移動、範囲試奏、選択バイト数と64 KiB使用量、RAM の Trim と1段階 Undo、WAV 変換前後の波形比較。[検証記録](REFERENCES.md)
- [x] MSM5205 の選択範囲を samples/ に ADPCM と設定 JSON の組で保存。ADPCM と復号 WAV のダウンロード、Cassette 再取込時の有効長・Rate・Loop 復元を確認。[検証記録](REFERENCES.md)
- [x] Code の loadMemory で保存済み .adpcm と設定を同時に読み込み、明示オプションを優先。Monaco 用宣言、msm5205-selection.js、Synth と Code の復号 PCM 比較を追加。[検証記録](REFERENCES.md)
- [x] Play・Keyboard・Code 共通の再生範囲、ループ先、次の読み出し位置を波形と 64 KiB RAM に表示。拡大中の範囲外、上位・下位の切り替え、停止と自然終了を確認。[検証記録](REFERENCES.md)
- [x] Files で ADPCM と設定 JSON の移動・名前変更・複製・削除・Undo を連動。新規保存時の CRC32 で同じ長さの音声の取り違えも検出。[検証記録](REFERENCES.md)
- [x] Files から .adpcm を開くと MSM5205 の RAM と設定を読み込み、Play・鍵盤で試奏できるようにする。[検証記録](REFERENCES.md)
- [x] MSM5205 の RAM 再生中に Rate を反映。Play・鍵盤・Code で位置と復号状態を維持。[検証記録](REFERENCES.md)
- [x] MSM5205 再生中の Loop 切替と範囲編集。橙の境界はドラッグ中、新規選択は離した時点で反映。鍵盤も選択範囲を試奏。[検証記録](REFERENCES.md)

- [x] 0.100.4 公開。Web 26d52816、Tauri bb49a2d。署名・公証確認済みの Mac 版を含む全9チャンネルを確認。

## 10. CD-DA 編集と CD-ROM² の同時演奏（0.100.5 公開済み）

- [x] Files／Session に音声用 CUE と WAV をまとめて読み込む。
- [x] ステレオ波形、範囲指定、拡大、指定区間の試聴とループ。
- [x] 選択範囲を MSM5205 または Auto DDA に転送。
- [x] Code の CD-DA 区間再生と PSG・ADPCM 同時演奏例。
- [x] 再生位置、区間、相対セクター、3音源の発音表示。
- [x] CD-DA／MSM5205 の個別フェード、Cancel、残量メーター、Code API。Chromium／WebKit で音声出力を確認。実機の減衰曲線は未検証。
- [x] 0.100.5 公開。Web 246c0c66、Tauri 74baf5d。[Actions](https://github.com/kyorohiro/tetorica-huc6280-synth-tauri/actions/runs/51761335104) 全ジョブ成功。Web 配布版は Chromium・WebKit 計34項目を確認。署名・公証確認済みのローカル Mac 版を含む itch.io 全9チャンネルの処理完了を確認。
