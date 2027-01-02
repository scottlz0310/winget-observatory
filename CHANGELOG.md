# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- ラベル未付与の PR を照会したときの待ち時間の目安が、約 1 週間（検索範囲の上限）に張り付くのを直した。未処理で残った最古の PR の経過時間ではなく、直近 12 時間にラベルが付いた PR の、起票から付与までの時間（中央値〜P75）を表示する。全件の集計ではなく、起票 7 日以内のラベル付き PR を更新の新しい順に最大 100 件調べた標本で、画面にも標本の条件と件数を示す (#309)

## [0.20.0] - 2027-01-01

### Added

- `collect-review-feedback` に `--report-by comment` を追加した。指摘コメントの投稿日で集計し、期間外の指摘を除く。更新日で絞ると、審査方針が変わる前の指摘が混ざるため (#294)
- 提出ガイドに、2026-12-13 以降の詳細レビュー 2,082 件の傾向（§1.4）と、利用者の投稿を扱うアプリの確認項目 `APP-NET-04` を追加した (#294)
- verify-gate に `CMN-08` を追加した。`InstallerUrl` が GitHub Releases のとき、`License`・`ReleaseDate`・プレリリースの明記を GitHub の公開情報と照合し、食い違えば `warn` を出す。照合できないときは `skip`（未確認）にする (#299)
- verify-gate の Sandbox 検証で、実行中に増えたファイルと、アンインストール後に残ったファイルのパスを `sandbox-result.json` の `fileChanges` に記録し、`APP-DATA-01` で評価するようにした。内容は読まない (#292)
- verify-gate に `APP-DATA-01` を追加した。`PrivacyUrl` がなければ、説明文に通信の語がなくても `warn` を出す。外部通信のないアプリでも、設定や履歴を端末に保存するとポリシー 1.5.1 で差し戻されるため。提出ガイドに該当条件とポリシーに書く項目を、PR 本文テンプレートに保存データの欄を追加した (#291)

### Changed

- 提出ガイドの統計と各チェックの根拠件数を、2026-10-03〜12-31 の 7,191 件（差し戻し 2,128 件）で更新した (#294)
- 四半期ごとの再取得の手順に、審査中の PR と、コメントの投稿日による集計を加えた (#294)
- 提出ガイドの課金・配布元・第三者の素材・説明文の項目に、12 月以降の指摘の実例を加えた (#294)
- verify-gate の Sandbox 検証で、時間切れになった GUI アプリを強制終了する前に、通常の終了を試すようにした。終了時に保存する設定も記録するため (#292)
- verify-gate の `APP-NET-01` で、`PrivacyUrl` も通信の語もないときの表示を「要件チェックを通過」から、語句だけを見た結果であることが分かる文に変えた (#291)

### Fixed

- `runGh` のテストが本物の `gh` を起動し、応答が遅いと CI が失敗していたのを直した (#306)
- 提出ガイドの `NG-02` が `Policy-Test-1.5` を即却下の条件としていたのを直した。プライバシーの手動確認の印で、マージされた例もあるため、`APP-NET-01` へ移した (#294)
- `collect-review-feedback` の分類で、ポリシー 1.5 の引用を `security-signing` に、スキーマの URL の `defaultLocale` を `locale-language` に数えていたのを直した (#294)
- verify-gate の Sandbox 検証で、Windows の日本語入力が作るファイル（`%LOCALAPPDATA%\Microsoft\input\`）を、アプリが保存したファイルに数えていたのを直した (#293)
- verify-gate の Sandbox 検証で、WinGet の表示が英語以外のとき `selectedInstallerUrl` を記録できなかったのを直した。見出しの語ではなくマニフェストの URL との一致で選び、複数の URL が一致したときは推測せず記録しない (#293)
- verify-gate の `CMN-02` が、審査で更新を求められる 1.10 の `ManifestVersion` を合格にしていたのを直した。1.12 未満は `fail`、1.12 以上 1.28 未満は `warn` にし、1.28.0 を案内する (#298)

## [0.19.0] - 2026-12-24

### Added

- 定期観測で、検索に出ない健康な PR を検知するようにした。健康的大底を検索を使わない PR 一覧と突き合わせ、欠けている番号を警告と観測データ（`SearchCrossCheck`）に残す (#276)

## [0.18.0] - 2026-12-24

### Added

- 定義の版で欠けている過去区間の前線系列を GitHub から再構成する CLI と手動ワークフローを追加し、初動前線を推移チャートに破線で表示するようにした (#266)
- verify-gate の根拠コーパスの再取得と再構成を促す Issue を、四半期ごと（3・6・9・12 月の 1 日）に起票するワークフローを追加した
- `collect-review-feedback` に集計期間の指定（`--report-since` / `--report-until`）と、差し戻しの有無別の起票→マージ中央値の出力を追加した (#259)

### Changed

- キュー境界の履歴を観測月ごとの `depths-history-YYYY-MM.jsonl` に追記するようにし、Pages での履歴ファイルの公開をやめた。過去の行は削除せず、Dropbox に保持する (#242)

### Fixed

- 前線系列の再構成で、close していた期間のある reopen 済み PR を、その期間も open とみなしていた。close / reopen の履歴から各時点の状態を復元する (#266)
- 前線系列の再構成で、timeline が 10,000 件を超える PR は新しいラベル変更を取得できないことがあるため、読めた最後のラベル変更より後の時刻は判定不能として底の候補から外す。底の候補として調べた PR のうち 2,000 件を超えるものはレポートとログに出す (#270)
- モデレーターの事務コマンド（`[Policy] CLA Signed` / `[Policy] Reset Feedback` だけのコメント）を人間介入に数えないようにした。起票直後の PR が初回レビュー扱いになり、初回提出者の初動前線 P50 が急跳ねしていた。`DepthsVersion` は 11。保存済みの初回介入日時は段階的に再計算する (#262)
- 前線系列の再構成で、検索結果の PR が 1 件でも ID で取得できないと全体が中断していた。該当の PR だけを除いて続行し、番号をレポートとログに出す。すべて取得できない場合は、保存済みの結果を残して中断する (#272)
- 初回提出者の初動前線 P50 が全提出者より 7 日を超えて新しい場合は、任意 PR 照会と予測に全提出者の値を使うようにした (#262)

## [0.17.0] - 2026-12-22

### Changed

- 「起票日ごとの待ち件数分布」の平均壁の厚み・内訳境界・表示下限の基準アンカーを、生の健康的大底から「初動前線 P50（全提出者・5 件以上）→ 初動前線 P50（初回提出者・旧スナップショット互換・5 件以上）→ 健康オープン PR の古い側 P95（5% 点・20 件以上）→ 168h 平滑正常底 → 生の健康的大底」のフォールバック付き前線基準（基準時点を通過済みの候補は次順位へフォールバック）へ引き上げた。平均壁の厚みはアンカー起票日の 00:00 JST を起点として区間内の健康 PR 密度を算出し、内訳サマリも健康・非健康それぞれを「アンカー以降 / より古い」の 4 区分で表示するようにした（`⚓ 健康的大底` は参考マーカーとして維持） (#252)
- 任意 PR 照会カードの「経過時間 / 距離」基準を、健康的大底からビルド時事前解決の「初動前線 P50（初回提出者・5 件以上）→ 初動前線 P50（全提出者・5 件以上）→ 健康オープン PR P95（20 件以上）→ 168h 平滑正常底 → 生の健康的大底」へ引き上げた。クライアントバンドルへ P95 算出ロジックを持ち込まずに `observatory-lookup-context` 経由で解決済みアンカーを配信し、到達済み表示・フォールバック別ラベルに対応した（着地目安の「正常底: MM/DD」最長参考レンジと `frontGapDays` は後方互換として維持） (#253)
- 統合時系列チャート（`queue-chart.ts`）の見出し・SVG タイトル・右軸ラベル・母集団トグル・注記の表記を「正常底」主導から「待機ライン（初動前線主役＋参考としてのマージ正常底）」へ整合させた（トグル表記を `マージ正常底: 全体（常連込み）` / `🌱 マージ正常底: 初回提出者のみ`、右軸ラベルを `待機ラインの起票経過（日）` に統一） (#254)
- 全提出者・初動前線（`AllAuthorsFirstReviewFrontier`）の収集（`depths-mainstream-collector.ts`）において、軽量 Search クエリへ `author.__typename` を追加し、既存の純粋ボット判定 `isBotActor` を用いて `wingetbot`（`Automatic deletion` 等）・`[bot]`・GraphQL `Bot` を除外するようにした。あわせてマージ前線（`mergeFrontierMedian`）でも同じ `isBotActor` でボットを除外し（`ProgressSnapshotSample.AuthorType` を任意保持）、`MergeFrontierDefinition` に `:nobot` を付けて母集団と定義切替タイミングを揃えた。これに伴い `CURRENT_DEPTHS_VERSION` を `9 → 10` に更新し、前進速度チャートで v9→v10 切替点をまたぐ比較を安全に断線する一方、初回提出者限定コホート（`FirstReviewFrontier`）については v10 の `isBotActor` 除外が適用され得る `authorAssociation === "NONE"` かつ初回条件の Bot/wingetbot が実態上極めて稀で影響軽微なため、履歴連続性を優先して `MIN_MAINSTREAM_DEPTHS_VERSION` を `9` に据え置き、未レビュー正常底の最小互換版も `MIN_UNREVIEWED_DEPTHS_VERSION = 9` に固定した

## [0.16.0] - 2026-12-19

### Added

- 全キューに初動・マージ前線の起票日時 P50 の前進ペース（24 時間・7 日間）を表示し、起票日別の待ち件数分布に前線と間隔を重ねる (#235)
- 全キュー脈拍計に、前線の前進速度チャート（1.0 日/日 の等速 FIFO 基準線、JST 日ごとの 24 時間ペースの棒と 7 日移動平均の線、欠損の断線、軸外の極端値の ▲▼ 表示）を追加した (#239)
- 待機ライン 2×2 マトリクスの 4 象限（初動前線・初動正常底・マージ前線・マージ正常底）を、すべて 30 件の収集・保存・表示に揃えた。件数は `WAITLINE_ITEM_LIMIT` に集約した (#239)

### Changed

- 全キュー脈拍計の「前線の前進ペース」表を速度チャートに置き換え、初期表示の 4 枚カードと KPI グリッドを廃止した。前線の現在位置・コホート統計・健康的大底は折りたたみの「詳細」へ移し、⚓ 健康的大底を脈拍計の上部から外して、番号と起票日時を同じ観測値に揃えた (#239)
- 「待機ライン 2×2 マトリクス」「直近の観測推移ログ」「初回提出者 最速マージランキング」「比較に使ったサンプル」を、既定で閉じた折りたたみ（見出し行に 1 行の要約）に統一した (#239)

### Removed

- ダッシュボードの「🎯 予想の答え合わせ（検証アーカイブ）」と、その採点（`scoreForecasts`・`ForecastScore` 型・`formatErrorDays`）を削除した。予想の記録（`record-forecast` と `forecast-history.jsonl`）は残す (#239)

## [0.15.0] - 2026-12-17

### Added

- ダッシュボードの所要日数統計セクションに「初動 → マージ」完了スピード分布（4 区分 100% 積み上げ横棒グラフ・母集団×コミット数 2 軸切替 UI）を追加した (#228)
- マージ済みサンプル（`merged-samples.jsonl`）への初回人間介入日時（`FirstHumanInterventionAt`）の保存・段階補完、および「初動（初回人間介入）→ マージ」の 4 区分速度分布集計（`InterventionSpeed`：母集団×コミット数フィルタ対応）をスナップショットへ追加した (Refs #228)
- 定期観測（`progress`）へ前線観察による動的待機目安（`PipelineFrontMetrics`：未着手ラベル未付与 PR の投入ラグ、`Validation-Completed` 通過所要時間、`New version` 自動マージ中央値/P75）の収集を追加し、任意 PR 照会 UI へ固定値ではなく現在の前線に基づく動的目安を連携した（データ不足時は「算出中」フォールバック） (#225)
- 共有 lint（`scottlz0310/.github` の `workflow-lint`）を、commit 時（lefthook）と CI に導入した。ワークフローの構文と意味を検査する。

### Changed

- 任意 PR 照会の判定ロジックを `src/domain/pr-lookup.ts` へ統合（`Bun.build` によるブラウザ向け SSoT バンドル化）し、タイトル非依存のラベルベース・レーン判別（`New-Package` / `New version` / 判定保留）および `Validation-Completed` を SSoT とする健康判定（`Azure-Pipeline-Passed` は補足バッジ扱い、パイプライン待機中の中間ステータス追加、`New version` 専用目安表示）へ統一した (#225)
- Bun と Node.js の版を `.bun-version` と、ワークフローへの直書きから `mise.toml` にまとめ、CI は `oven-sh/setup-bun` と `actions/setup-node` の代わりに `jdx/mise-action` で入れるようにしました。開発では `mise install` が必要です。
- `.gitignore` に `.env` / `.env.*`（`.env.example` は除く）、Cloudflare Workers のローカル用 Secret（`.dev.vars`）、GitHub App の秘密鍵（`*.pem`）を追加し、秘密情報を誤ってコミットしないようにしました。

### Fixed

- `verify-gate` の配布検証スクリプト（`packages/verify-gate/scripts/verify-published-package.ts`）およびテスト（`distribution.test.ts`）で、`tar` コマンドに Windows 絶対パス（`C:\...`）を渡さず `cwd`＋相対パスおよび `stdin`（`-xzf -`）経由で圧縮・展開するよう修正し、Git for Windows（GNU tar）環境でも失敗しないようにした (#222)

## [0.14.0] - 2026-12-15

### Added

- `progress` / `record-forecast` CLI に `--no-target-pr`（全キュー観測モード）を追加し、特定の基準 PR に依存せずリポジトリ全体のオープン `New-Package` PR 分布・健康的大底・マージ済み統計を常時収集・保存できるようにした。全体観測行は `progress-history.csv` 上で `TargetPr` 空欄・`QueueBasis = "created-new-package-open-all"` として既存の基準 PR 履歴と分離して記録する (#141)
- ダッシュボードに任意 PR 照会モード（柔軟コピペ入力フォーム：数字 / `#番号` / フル URL・サブパス・アンカー付き URL 対応、`?pr=` URL クエリ同期、ワンクリック全体表示復帰）を追加。GitHub REST API と配信済み統計コンテキストからヒーロー最上部のステータスバナー（Open 健康 / Open 要対応 / Merged / Closed）、着地目安バンド、起票日分布上の位置ハイライトをクライアント側で動的描画する (#141)

### Changed

- `observe.yml` から `target_pr` 入力および `record-forecast` ステップを削除し、常に全キュー観測モード（`--no-target-pr`）で定期観測・Dropbox 保存・Pages ビルドを実行するシンプルな構成へ整理した (#141)
- 全キュー観測モード時のデフォルト表示を「全キュー脈拍計（地形ビュー）」へ刷新し、「🧱 起票日ごとの待ち件数分布」をアコーディオン格納から常時展開へ変更、「🎯 予想の答え合わせ」を検証アーカイブとして位置づけた。あわせて全キュー脈拍計・所要日数統計・例外境界・直近推移ログ・時系列チャートから基準 PR 前提の残存テキストおよび常に空となる列を整理した (#141)

## [0.13.0] - 2026-12-12

### Changed

- ダッシュボードのヒーローカード全体レンジ内に「時間距離ベース（1.0 日分/日換算）」と「件数消化ベース」の非対称性対比を追加し、主要 KPI カードを非対称性に関わる 4 枚へ整理（「後続の準備完了 PR」の件数・前回比は「トリアージキュー構造」へ統合） (#206)
- 「起票日ごとの待ち件数分布」を主要 4 KPI カードの直下へ移動し、初期状態は閉じた `<details>` アコーディオン化。閉じた状態のサマリヘッダーで大底〜基準 PR 区間の 1 日あたり平均壁の厚み（健康件数 ÷ 日数）vs 現在の消化ペース（うちマージ）と健康・非健康の内訳を常時表示する (#206)

## [0.12.0] - 2026-12-11

### Added

- 作成順の待ち件数 KPI カードに、168h 移動平均の消化ペース（件/日）・内訳（マージ／クローズ／その他）・割返し目安日数を表示 (#199)
- ヒーローの全体レンジに、大底の前進実績（今日は起票何日分進んだか・7 日平均）を表示 (#199)
- 直近の観測推移ログに 24h ローリング消化ペース列を追加 (#199)
- ダッシュボードに、作成順の待ち件数を起票日（JST）ごとの健康・非健康の積み上げ横棒で示す「起票日ごとの待ち件数分布」を追加。健康的大底と基準 PR の位置を重ね、大底より十分に古い日は 1 行にまとめる。分布は `latest-progress.json` の `QueueDistribution` に保存する (#203)

### Changed

- 処理バンドの正常底（健康的大底の定常換算）を、直近 168h の遅れ日数の中央値で平滑化した大底から算出するよう変更。\`forecast-history.jsonl\` の \`BottomDate\` も同じ値になる（大底の PR 番号・起票日時の表示は生値のまま） (#199)
- `progress` CLI の作成順の待ち件数（`TotalAhead`）を、件数のみの検索から、対象 PR の起票日時とラベルを 100 件ずつ取得する全件走査の件数へ変更。分布と合計が一致する代わりに、観測 1 回あたりの GraphQL リクエストが待ち件数 100 件につき約 1 回増える (#203)

## [0.11.0] - 2026-12-09

### Added

- `src/domain/chart.ts`, `scripts/pages/sections/queue-chart.ts`, `scripts/pages/template.ts`, `scripts/pages/styles.ts`: 統合時系列チャート（待ち件数の推移）に時間窓ベースの表示期間フィルタ（`直近7日 (168h)`［既定］ / `直近14日` / `全期間`）および右軸の単発スパイク保護（パーセンタイル上限キャップ＋上端クランプ `▲` マーカー＋ホバー時ツールチップでの実測値・PR 番号表示）を追加し、チャート描画セクションを `queue-chart.ts` へ分離（#196）

### Changed

- `src/api/retry.ts`, `src/api/github.ts`, `src/cli/depths-bottom-collector.ts`, `src/cli/depths-intervention-collector.ts`: ピーク帯（16:00 UTC 前後）の GitHub GraphQL 10 秒タイムアウト（502 Bad Gateway）対策として、既定のリトライ回数を `6 → 8`（`DEFAULT_MAX_RETRIES` として集約）、クライアント側バックオフ上限 `DEFAULT_MAX_RETRY_DELAY_MS` を `180_000ms → 60_000ms` へ調整し、ネストの重い GraphQL 取得サイズ（`FIRST_TIMER_PAGE_SIZE: 100 → 50`、`INTERVENTION_BATCH_SIZE: 15 → 10`）を軽量化

## [0.10.0] - 2026-12-08

### Added

- `src/domain/search-window.ts`, `src/cli/progress-io.ts`, `src/cli/progress.ts`, `.github/workflows/observe.yml`: `progress` CLI のマージ済み候補検索（90 日窓）に、蓄積量に応じたフル走査 / ウォーターマーク差分走査（最新 `MergedAt` − 24 時間バッファ）の自動切り替えと `--full-sync` オプションを追加。差分走査時はキャッシュ内の検証済みサンプルと統合して 90 日統計の精度を維持しつつ Search API 消費を削減し、検索対象外の旧版自動パージは週次 `--full-sync` によるフル走査時のみ実行するよう安全に分離（#191）
- `src/models/mainstream-cache.ts`, `src/domain/mainstream-cache.ts`, `src/api/graphql-queries.ts`, `src/cli/depths-mainstream-collector.ts`, `src/cli/explore-depths.ts`, `scripts/sync-dropbox.ts`, `.github/workflows/observe.yml`, `workers/observe-trigger/src/index.ts`: 主戦場ライン（直近 7 日間の初回人間介入コホート）収集に差分キャッシュ（`data/mainstream-interventions.jsonl`）を導入し、`updatedAt` が変化していない Open / Merged PR の重い GraphQL 詳細取得をスキップして `explore-depths` の実行時間を短縮。`--mainstream-cache-path` / `--full-sync` オプション、`observe.yml` の `full_sync` input、Dropbox 同期対象への追加、および Cloudflare Workers（`observe-trigger`）側で毎週日曜 00:00 UTC に自動で `full_sync: "true"` を渡す週次フル再同期トリガーを追加（Ref #191）

### Changed

- `src/domain/labels.ts`, `src/domain/progress-csv.ts`, `src/cli/progress-io.ts`, `src/cli/progress.ts`, `src/models/exit-breakdown.ts`, `src/domain/exit-breakdown.ts`, `src/domain/forecast-comparison.ts`, `scripts/pages/template.ts`, `scripts/pages/sections/depths-and-history.ts`: 作成順の待ち件数（`TotalAhead`）および累積離脱件数（`MergedOlder` / `ClosedOlder`）の母集団を、健康条件（阻害ラベル除外・`Validation-Completed`）から `New-Package` 付き全オープン PR（`QUEUE_POPULATION_LABELS`）へ統一し、阻害ラベル解除や CI 通過による過去 PR の逆流ノイズを排除。健康的大底・直前ライバル PR・後続 PR 数（`Behind`）・参考の更新順順位（`ActiveAhead`）は引き続き健康条件を維持。母集団変更に伴う不連続ジャンプを防ぐため `QUEUE_BASIS` を `created-new-package-open` へ更新し、「待ち行列からの離脱の内訳」を全オープン PR の減少基準（マージ・未マージクローズ・その他）へ整理
- `src/models/dashboard.ts`, `src/models/exit-breakdown.ts`, `src/models/forecast-band.ts`, `src/domain/dashboard.ts`, `src/domain/exit-breakdown.ts`, `src/domain/forecast-comparison.ts`, `src/domain/forecast-band.ts`, `src/domain/forecast-history.ts`, `scripts/pages/template.ts`, `scripts/pages/sections/depths-and-history.ts`: 集計ダッシュボードの消化速度・ETA・仮説①（順位消化）・統合処理バンド本命・待ち行列からの離脱の内訳・統合時系列チャート主線・直近観測推移ログの主列および前回比 (Δ) を、更新順（`ActiveAhead`）から作成順（`TotalAhead`）ベースへ統一。CSV / JSON の `ActiveAhead` 記録および UI 上の参考表示は互換維持しつつ、予想の答え合わせでは作成順（`created-velocity`）と更新順（`rank-velocity`・補助 `Primary: false`）の双方を記録・採点対象に残し、外れ指標との比較検証を継続できるようにした

## [0.9.0] - 2026-12-05

### Added

- `scripts/pages/sections/footer.ts`, `scripts/pages/project-info.ts`, `scripts/pages/raw-data-files.ts`, `package.json`: ダッシュボード最下部のフッター 1 行目を、本リポジトリ・生成時のバージョン（リリースページ）・`CHANGELOG.md`（変更履歴）へのリンクを並べたクレジット行へ置き換え。バージョンとリポジトリ URL は root `package.json` の `version` / 新設した `repository` を単一情報源として読み込み、公開する RAW データファイルの一覧はコピー処理とフッターで共有する

### Changed

- `src/domain/moderators.ts`, `src/cli/depths-moderator-roster.ts`, `src/domain/intervention.ts`, `src/api/graphql-queries.ts`, `src/cli/explore-depths.ts`: 初動前線・未レビュー前線・基準 PR の人間介入判定を、`microsoft/winget-pkgs` の `doc/Moderation.md` から観測ごとに動的取得する現役モデレーター名簿（Administrators + Community Moderators、Emeritus 除外）または `MEMBER` / `OWNER` / `COLLABORATOR` の `authorAssociation` による OR 条件に限定し、一般ユーザーのコメント・レビュー（例: `NONE` / `CONTRIBUTOR`）による誤検知を除外。名簿の取得失敗・抽出人数 5 名未満時は、`microsoft/winget-pkgs` なら内蔵フォールバック名簿へ、それ以外のリポジトリでは `authorAssociation` のみの判定へ切り替えて警告ログを出力し観測を継続する。自動コメント等を投稿者以外が編集した場合は、他人のコメント編集に書き込み権限が必要なため編集者を権限者として扱う。判定定義の変更に伴い `DepthsVersion` を `9` へ更新（#179）
- `src/models/dashboard.ts`, `src/domain/dashboard.ts`, `scripts/pages/template.ts`, `scripts/pages/sections/hero-and-kpi.ts`: ダッシュボードの待ち件数 KPI カードと上部サマリーカードの主表示を、更新順の順位（`ActiveAhead`）から、winget-pkgs の実際のトリアージ順序に合わせた作成順の累積（`TotalAhead`）へ変更。`DeltaMetrics` に作成順の前回比 `totalAheadDelta` を追加して KPI カードの前回比バッジに使い、更新順の順位はサブ表示として残す（#180）

## [0.8.0] - 2026-12-03

### Changed

- `scripts/pages/styles.ts`, `scripts/pages/template.ts`, `scripts/pages/sections/hero-and-kpi.ts`, `scripts/pages/sections/waitline-matrix.ts`, `src/domain/chart.ts`: GitHub Pages ダッシュボードの大画面ブレークポイント（`>= 1600px`）でコンテナ最大幅を `2400px` へ拡張し、最上部（統合処理バンド＋KPI 5 カード 2+2+1）・中段（統合時系列チャート＋離脱の内訳、所要日数統計＋追い越し比較・キュー構造・ライバル PR）の 2 カラム化および 2×2 待機ラインの本来の 4 象限配置（左列＝①メンテナ初動、右列＝②最終マージ、`align-items: start`）を実装。標準幅以下（`<= 1599px`）は従来どおり `1100px` 上限と SVG `viewBox`（`640×280` / `640×120`）を維持しつつ、SVG への `max-width` / `max-height` 上限設定と凡例間隔の自動配分でモバイル視認性とワイド画面のバランスを両立
- `src/domain/html-comments.ts`, `src/domain/intervention.ts`, `src/domain/review-feedback-rules.ts`, `src/domain/review-feedback-report.ts`: コメント正規化の HTML コメント除去を共通ヘルパー `stripHtmlComments`（反復スキャン方式）へ集約し、`escapeMarkdownCell` でバックスラッシュのエスケープを追加（#172）
- `.github/workflows/release.yml`, `.github/workflows/verify-npm-release.yml`, `packages/verify-gate/scripts/verify-published-package.ts`: npm 公開（`publish-npm` / GitHub Release `finalize`）と npm レジストリ反映後の事後照合・実インストール検証を別ワークフロー（`Verify npm Release`）へ責務分離し、npm 側の非同期反映ラグでリリース公開が止まらない構成へ変更。`verify-published-package.ts` に `--wait-seconds` / `--poll-interval-seconds` 待機オプションを追加し、未反映タイムアウト（終了コード `4`）と改ざん・SLSA provenance 不一致等の検証失敗（終了コード `1`・即失敗）を明確に分離

### Fixed

- `packages/verify-gate/src/sandbox-plan.ts`: Windows Sandbox テンプレートの XML 要素名を `<VGpu>` から正規の `<vGPU>` へ修正し、vGPU 無効化が実機で無視される不具合を解消。あわせて `verify-inside-sandbox.ps1` の `winget uninstall` を `--manifest $ManifestDir --silent --accept-source-agreements --disable-interactivity` 第一選択（失敗時は `--id $PackageIdentifier --silent --accept-source-agreements --disable-interactivity` へフォールバック）へ修正し、カタログ未登録の新規パッケージおよび `msstore` ソース契約未同意による誤失敗を解消。ホスト側ランチャー（`run-sandbox-test.ps1`）に Windows 11 24H2+ MSIX 版 Sandbox 終了手順（`wsb list` / `wsb stop --id <id>`）の案内を追加（#168）

## [0.7.0] - 2026-11-27

### Added

- `@scottlz0310/winget-verify-gate` の npm パッケージ公開・GitHub Releases 単体実行バイナリ配布および導入導線を整備:
  - `packages/verify-gate/scripts/build.ts`, `src/bin.ts`, `src/embedded-assets.ts`, `packages/verify-gate/package.json`: `Bun.YAML.parse` を `yaml` へ置換して Node.js 26.13.1 以上 / Bun 両対応化し、`SKILL.md`・`docs/winget-pkgs-submission-guide.md`・`docs/templates/winget-pkgs-pr-template.md` およびルート `package.json` のバージョンをビルド時にインライン埋め込みする npm バンドル（`dist/cli.mjs`）と単体バイナリ（`windows-x64.exe` / `windows-arm64.exe` / `linux-x64` / `darwin-arm64`）の統合ビルドを追加、`verify-gate --version` オプションとバージョン SSoT（`resolveVerifyGateVersion`）を実装
  - `.github/workflows/ci.yml`, `.github/workflows/release.yml`: CI での配布バンドルビルド＆Node.js スモーク検証を追加し、リリース時は `draft` → 単体バイナリ 4 環境＋`SHA256SUMS.txt` アップロード → npm OIDC Trusted Publishing（`--provenance --access public`）→ レジストリ tarball バイト照合 → `finalize` で公開するパイプラインを整備
  - `README.md`, `packages/verify-gate/README.md`: `bunx` / `npx`・GitHub Releases 単体バイナリ・ローカル実行の導入方法、MCP サーバー登録 JSON 例、`io.modelcontextprotocol/skills` / `skill export`・Windows Sandbox 検証導線を整備
- `verify-gate` に Windows Sandbox 実機検証連携（.wsb / PowerShell 生成・ARP 自動ダンプ突き合わせ・CLI 終了コード実測評価）を追加（#155 PR 2/2）:
  - `packages/verify-gate/src/sandbox-plan.ts`: マニフェストから CLI 検証コマンド（`Commands` / `NestedInstallerFiles[].PortableCommandAlias`）と ARP 期待値（`AppsAndFeaturesEntries` / `ProductCode` / `UpgradeCode` / `PackageVersion`）を推論し、`verify-gate.wsb`（既定 `VGpu: Disable`・`ReadOnly` マウント・XML エスケープ済）・Sandbox 内自動検証スクリプト `verify-inside-sandbox.ps1`（`winget settings --enable LocalManifestFiles`・`winget install -m`・4 ハイブ ARP スナップショット・CLI 引数なし/`--version`/`--help` 実測・`winget uninstall` 残骸検査、UTF-8 with BOM）・ホスト側ランチャー `run-sandbox-test.ps1`（`Tools/SandboxTest.ps1` 併用対応）を生成
  - `packages/verify-gate/src/sandbox-evaluator.ts`: `sandbox-result.json`（`schemaVersion: 1`）の厳密バリデーション・ARP 差分抽出・マニフェスト突き合わせ（`CMN-SBX-01`/`02`, `NG-03`, `PKG-INST-01`, `PKG-INST-03`）および CLI 引数なし終了コード（`APP-CLI-01`）・推奨検証コマンド（`APP-CLI-02`）・`STATUS_DLL_NOT_FOUND (0xC0000135)` 検出（`PKG-PORT-01`）を実装
  - `packages/verify-gate/src/gate-runner.ts`, `cli.ts`, `mcp-server.ts`, `skills/winget-verify-gate/SKILL.md`: `verify-gate sandbox prepare|eval`・`check --sandbox-result` および MCP ツール `prepare_sandbox` / `evaluate_sandbox`（`verify_manifest` の `sandboxResultPath` 統合含む）と `SKILL.md` v0.2.0 導線を追加
- `microsoft/winget-pkgs` 提出前関門 `verify-gate`（ローカル `stdio` CLI 核＋`io.modelcontextprotocol/skills` 対応 STDIO MCP サーバー）を独立パッケージ `packages/verify-gate/` として追加（#155 PR 1/2）:
  - `packages/verify-gate/src/manifest-loader.ts`, `manifest-rules.ts`, `network-checks.ts`, `pe-inspector.ts`, `gate-runner.ts`: マニフェスト静的検査（`ManifestVersion`/`$schema` 一致、可変 URL・SHA-256 形式、`InstallerType: portable` の `Commands` vs `zip` 内包形式分岐、`UpgradeBehavior`/`InstallerSwitches.Silent`、`LicenseUrl`/`PrivacyUrl`、`Policy-Test` 誤検知語句、`Scripted-Application` 拡張子）、DI 可能な HTTP 到達性・SHA-256 照合、および依存ゼロ PE32/PE32+ パーサー（アーキテクチャ・未同梱 `VCRUNTIME140.dll` 等ランタイム依存・Authenticode 署名検出）を実装
  - `packages/verify-gate/src/skill-catalog.ts`, `mcp-server.ts`, `cli.ts`, `skills/winget-verify-gate/SKILL.md`: 極小ツール説明（`verify_manifest` / `verify_binary`）の STDIO JSON-RPC 2.0 MCP サーバーと `io.modelcontextprotocol/skills`（`capabilities.extensions["io.modelcontextprotocol/skills"]`, `skills/list`, `skills/get`, `resources/read`, `resources/directory/read`、既存 `docs/` ガイド・テンプレートの SSoT 配信）および非対応クライアント向け `verify-gate skill export` を実装
  - `package.json`, `lefthook.yml`, `test/architecture.test.ts`, `README.md`: `packages/verify-gate/tsconfig.json` の型チェック統合・循環インポート検査対象追加・`bun run verify:gate` スクリプトと導線を追加
- `microsoft/winget-pkgs` 初回パッケージ提出向けの実践ガイドおよび先回り PR 本文テンプレートを追加（#154）:
  - `docs/winget-pkgs-submission-guide.md`: 精製済み 90 日窓 3,603 件（`MERGED` 1,462 件 + `CLOSED` 2,141 件、差し戻し・却下 943 件）コーパスの定量根拠（マージ済み PR の観測上の中央値差 +16.1 日、配布形式別未マージ脱落率、7 カテゴリ発生頻度）と実 PR リンクを整理し、共通・配布形式別（Portable/ZIP vs インストーラー［ZIP 内包含む］）・アプリ種別（CLI / GUI・GPU / 外部通信・AI）・構造的 NG 条件（`Scripted-Application` 等）・クリーン環境検証手順および Step 3 自動化対応チェック ID 体系を整備
  - `docs/templates/winget-pkgs-pr-template.md`: CLI 引数なし終了コード挙動・クリーン VM 検証・ARP 実測値・外部通信/プライバシー方針・ビルド来歴/署名・`Policy-Test` 誤検知の事前説明を網羅した英語コピペ用 PR 本文テンプレートと 2 パターンの記入例を追加
  - `README.md`: 上記ガイド・テンプレートへの導線および `collect:feedback` の `--reclassify` / `--blocking-only` オプション記載を反映
- 初回提出（`New package:`）PR のメンテナ差し戻し指摘（地雷パターン）を GraphQL で収集・自動分類するクローラー CLI および独立ワークフローを追加（#150）:
  - `src/models/review-feedback.ts`, `src/domain/review-feedback.ts`, `src/domain/review-feedback-report.ts`: 差し戻しトリガー判定（`Needs-Author-Feedback` / `Changes-Requested` ラベル履歴・人間 `CHANGES_REQUESTED` レビュー）、レビュー本文・インラインレビューコメント・手動コメントの 3 系統抽出（Bot・自動検証ログ・CI 再実行コマンド・`[Policy]` 単体コマンド除外）、PR 作成者の手動返信（`authorReplies`）抽出、`.installer.yaml` メタデータ抽出・フィルタリング、5 カテゴリ＋`uncategorized` マルチタグ自動分類、JSONL コーパス読み書きおよび Markdown レポート生成を実装
  - `src/api/feedback-queries.ts`: GraphQL alias バッチ詳細取得・必要時ページング補完・`.installer.yaml` Blob バッチ取得を追加（REST 非使用・既存リトライ制御を継承）
  - `src/cli/feedback-collector.ts`, `src/cli/collect-review-feedback.ts`, `package.json`: 動的二分窓走査・増分キャッシュ・取得予算制御（`--fetch-budget 0` でキャッシュ再集計のみも対応）・初回作者メタデータ付与を備えた `bun run collect:feedback` CLI を追加
  - `scripts/sync-dropbox.ts`, `.github/workflows/collect-feedback.yml`: Dropbox 同期に `--scope observe|feedback|all`（既定 `observe`）を追加し、ダッシュボード・`observe.yml` と完全分離した独立ワークフロー `collect-feedback.yml` を追加
- 2×2 待機ライン体系（フェーズ × レンジ・起票日時順統一・全体／初回提出者一括トグル）に向けた Phase 1 データモデル・GraphQL 収集基盤を追加（#127）:
  - `src/models/depths.ts`, `src/domain/depths.ts`: `CURRENT_DEPTHS_VERSION = 5` へ更新し、`DepthsSnapshot` に `SingleCommitBottom` / `FirstTimerSingleCommitBottom`（1コミット完走組・起票日時順 TOP 10、打ち切りフラグ付き）、`FirstTimerUnreviewedBottom` / `FirstTimerUnreviewedTruncated`（未レビュー前線・初回提出者 TOP 10）、`AllAuthorsFirstReviewFrontier`（常連含む全体コホート）を追加、`FirstReviewCohortItem` に `AuthorAssociation` / `AuthorMergedCount` を追加し、初回提出者判定 SSoT ヘルパー `isFirstTimerDepthsRow` を追加
  - `src/cli/explore-depths.ts`: `HealthyBottom`（TOP 10）と `FirstTimerBottom`（TOP 10）を 1 回の GraphQL 走査で同時取得する `fetchHealthyBottoms`、1コミット完走組（全体・初回）を `sort:created-asc` で同時取得する `fetchSingleCommitBottoms`（走査上限到達時は打ち切りフラグ付きで確定済みデータを返却）、常連含む全体コホートと初回限定コホートを同時算出する `fetchFirstReviewFrontiers` を追加し、全指標で `mergedCountCache` を共有して作者メタデータを統一付与
  - `src/models/forecast.ts`, `src/domain/forecast.ts`, `src/domain/forecast-band.ts`: `extractHealthyFrontierSamples` / `extractSingleCommitFrontierSamples` を追加し、統合処理バンドの `stale-bottom:steady` が `SingleCommitBottom[0]` を優先参照（旧スナップショットでは `StaleBottom[0]` へフォールバック）するよう更新

### Changed

- 差し戻し指摘コーパス（`collect-review-feedback`）のノイズ分離精度・カテゴリ分類・`CLOSED` 直接却下捕捉・オフライン再評価を強化（`schemaVersion = 2`）:
  - `src/domain/review-feedback-rules.ts`, `src/domain/review-feedback.ts`, `src/models/review-feedback.ts`: `@wingetbot waivers/run/installationmetadata` 単体コマンド、`Verify:` スクショ・確認メモ単体、`Close with reason: Stale;` 単体、`False Positive match` メモ単体、実障害を含まない `Automatic Validation ended with:` Policy-Test 誤検知転載、および作成者側の引用付き CLA 同意・`bump` 単体を除外し、非ブロッキング助言（`No blockers have been found for this PR.`）を `severity: "non-blocking"` / `hasBlockingFeedback` で区別。カテゴリを 7 種＋`uncategorized`（`privacy-policy`・`locale-language` 新設および `STATUS_DLL_NOT_FOUND` / `OpenGL` / `ARP` / `DisplayVersion` / `Scripted-Application` 等キーワード拡充）へ拡張し、`CLOSED` PR の却下系ラベル・特権メンテナ指摘トリガー（`closed-rejection-label` / `closed-maintainer-feedback`）と既存コーパスの API ゼロ再評価（`reclassifyReviewFeedbackCorpus`）を追加
  - `src/domain/review-feedback-report.ts`, `src/cli/feedback-collector.ts`, `src/cli/collect-review-feedback.ts`, `.github/workflows/collect-feedback.yml`: `--reclassify`（オフライン再分類）と `--blocking-only` オプション、およびレポート上の深刻度内訳（ブロッキング差し戻し vs 非ブロッキング助言のみ）表示を追加

- `src/api/github.ts`, `src/api/retry.ts`: GitHub GraphQL の一時エラー（502/503/504/429 等）の既定リトライ回数を 3 回から 6 回へ引き上げ（初回含め計 7 回試行。502/503/504 で Retry-After がない場合の待機は約 2→4→8→16→32→64 秒。Retry-After 指定・429・セカンダリレート制限では待機が変わる）。`explore-depths` の GraphQL が 502 を 4 回連続で返して Observe が失敗した事象（各リクエストが約 10 秒でゲートウェイタイムアウトし、待機合計が約 15 秒と短かった）への対処。既存の `maxRetryDelayMs`（180 秒）上限と Retry-After 優先の挙動は変更なし
- `.github/workflows/observe.yml`: GitHub Pages デプロイが `No artifacts named "github-pages" were found` で稀に失敗する問題へ対処（#142）。`upload-pages-artifact` 直後はアーティファクトのメタデータが API へ反映される前に `deploy-pages` が走ることがあるため、デプロイを別ジョブ `deploy`（`needs: observe`）へ分離し、`deploy-pages` 直前に指数バックオフ（1→2→4→8→16→30→60 秒。期限切れ artifact は数えない）でアーティファクト登録を待つ手順を追加（反映済みなら 1 回目で通過。タイムアウト時は artifact 一覧をログ出力）。デプロイのみ失敗した場合は「失敗したジョブのみ再実行」で収集をやり直さず復旧できる。`actions: read` はデプロイジョブにのみ付与
- 肥大化していたテストファイル上位 5 本の関心事別分割および循環インポート検知テストの追加（#134 Step 4/4）:
  - `test/cli/progress.test.ts` を `test/cli/progress.test.ts`（CLI 引数・基本フロー・エラー伝播）、`test/cli/progress-rivals.test.ts`（ライバル PR・実績比較・初回コホート分離・日付窓スライス・1,000 件二分走査）、`test/cli/progress-samples.test.ts`（キャッシュ再評価・自己修復パイプライン）の 3 ファイルへ分割
  - `test/cli/explore-depths.test.ts` を `test/cli/explore-depths.test.ts`（CLI・主戦場ライン・互換 re-export）、`test/cli/explore-depths-bottoms.test.ts`（初回提出者の底・2×2 GraphQL 統一底走査）、`test/cli/explore-depths-intervention.test.ts`（未レビュー前線・介入済み前線 2 段階走査）の 3 ファイルへ分割
  - `test/api/github.test.ts` を `test/api/github.test.ts`（検索・PR 詳細・タイムライン取得）と `test/api/github-graphql-retry.test.ts`（GraphQL リトライ・バックオフ・レート制限・互換 re-export）の 2 ファイルへ分割
  - `test/build-pages.test.ts` を `test/build-pages.test.ts`（ダッシュボード基本生成・予想・比較・初回コホート UX）と `test/build-pages-matrix.test.ts`（2×2 マトリクス・主戦場ライン・最速ランキング）の 2 ファイルへ分割
  - `test/domain/sample-collector.test.ts` を `test/domain/sample-collector.test.ts`（サンプル収集オーケストレーション）と `test/domain/sample-metadata-refresh.test.ts`（中間世代メタデータ段階補完）の 2 ファイルへ分割
  - `test/architecture.test.ts`, `src/domain/sample-metadata-refresh.ts`, `src/cli/progress-io.ts`, `src/cli/progress.ts`: `src/` および `scripts/` 配下の全 TypeScript モジュール間の循環インポート不在および `src/` から `scripts/` への逆方向参照禁止を検証するアーキテクチャ境界テストを追加し、型インポートの相互参照 2 箇所（`sample-collector.ts` ⇄ `sample-metadata-refresh.ts`、`progress.ts` ⇄ `progress-io.ts`）を単方向へ整理
- `scripts/pages/sections/depths-and-history.ts`, `scripts/pages/sections/stats-and-samples.ts` の責務分割（#133 Step 3/4）:
  - `scripts/pages/sections/waitline-matrix.ts`: `scripts/pages/sections/depths-and-history.ts` から待機ライン 2×2 マトリクス（メンテナ初動・最終マージ 4 象限、全体／初回提出者トグル、旧スナップショット互換表示）の描画関数 `renderWaitlineMatrixSection` を分離（`depths-and-history.ts` からの re-export を維持）
  - `scripts/pages/sections/samples-and-ranking.ts`: `scripts/pages/sections/stats-and-samples.ts` から初回提出者 最速マージランキング（`renderFirstTimerFastestRankingSection`）、比較サンプル一覧・通過ペースサマリー・3種インライン切替（`renderSamplesSection`, `summarizeRecentSamplesPace`, `formatCreatedToMergedRange`, `formatSamplePackageName`）を分離（`stats-and-samples.ts` からの re-export を維持）
- `src/domain/first-timer.ts`, `src/domain/intervention.ts`, `src/domain/sample-cache.ts`, `src/domain/sample-collector.ts` の責務分割（#132 Step 2/4）:
  - `src/domain/first-timer-graphql.ts`: `src/domain/first-timer.ts` から作者別累計マージ数・PR 作者メタデータの GraphQL alias バッチクエリ生成・応答パース・チャンク実行（`resolveAuthorMergedCounts`, `resolvePullRequestAuthorMetadata` 等）を分離
  - `src/domain/mainstream-cohort.ts`: `src/domain/intervention.ts` から直近 7 日間初回人間介入コホート（主戦場ライン）の重複排除・中央値・ラグ日数算出（`calculateFirstReviewMainstreamFrontier` 等）を分離
  - `src/domain/sample-cache-maintenance.ts`: `src/domain/sample-cache.ts` から初回提出者 最速マージランキング抽出（`extractFirstTimerFastestRanking`）、TTL/検索外パージ（`pruneSampleCache`）、軽量メタデータ補完候補抽出（`selectMetadataRefreshCandidates`）、世代別サマリ集計（`summarizeSampleCacheVersions`）を分離
  - `src/domain/sample-metadata-refresh.ts`: `src/domain/sample-collector.ts` から中間世代キャッシュの軽量作者メタデータ段階補完（`refreshLegacyAuthorMetadata`）を分離
- `src/api/github.ts`, `src/cli/explore-depths.ts`, `src/cli/progress.ts` の責務分割（#131 Step 1/4）:
  - `src/api/intervention-paging.ts`: `src/api/github.ts` から reviews / comments 追加ページング走査と介入判定再計算（`DEFAULT_MAX_INTERVENTION_EXTRA_PAGES`, `resolvePrInterventionWithPaging`）を分離（`src/api/github.ts` からの re-export を維持）
  - `src/cli/depths-bottom-collector.ts`, `src/cli/depths-intervention-collector.ts`, `src/cli/depths-mainstream-collector.ts`: `src/cli/explore-depths.ts` から底候補 GraphQL ページング・生涯マージ数付与、未レビュー／介入済み前線の 2 段階バッチ走査、および 1,000 件上限回避の動的二分走査と 7 日間初回人間介入コホート収集を 3 コレクタモジュールへ分離（`src/cli/explore-depths.ts` の全公開エクスポートを維持）
  - `src/cli/progress-io.ts`: `src/cli/progress.ts` から Target PR 検証、Open 待ち行列集計、離脱件数取得、および CSV/JSON・キャッシュファイル I/O ヘルパーを分離
- 待機ライン 2×2 マトリクスと統合処理バンドの実運用点検に基づき、1コミット限定指標を廃止して直近マージ実績へ統一し、初動の役割入替・母集団明記・モバイル横溢れを修正:
  - `src/models/depths.ts`, `src/domain/depths.ts`, `src/cli/explore-depths.ts`, `src/models/forecast.ts`, `src/domain/forecast.ts`: `CURRENT_DEPTHS_VERSION = 6` へ更新し、1コミット限定取得（`fetchSingleCommitBottoms` / `fetchStaleBottom` / `isStaleCandidate` / `extractStaleFrontierSamples` / `extractSingleCommitFrontierSamples` / `calculateStaleFrontierForecast`）を廃止（旧スナップショット型は互換保持）
  - `src/models/forecast-band.ts`, `src/domain/forecast-band.ts`: 処理バンドの前線（最短目安）から `stale-bottom:steady` を廃止して `first-timer:p50`（初回提出者コホート P50）へ統一し、前線 ＞ 本命の逆転を解消
  - `scripts/pages/sections/depths-and-history.ts`, `scripts/pages/sections/hero-and-kpi.ts`, `scripts/pages/template.ts`, `README.md`: 2×2 マトリクスの「① メンテナ初動」を `初動前線（主戦場ライン・7日介入中央値）` × `初動正常底（未レビュー最古）` へ入替、「② 最終マージ」のマージ前線を `progress.Samples`（直近マージ実績・全体／初回提出者トグル対応）へ統一し、ヒーロー 4 カードおよびチャート凡例の母集団表記（初回提出者／全体）を明記
  - `scripts/pages/styles.ts`, `scripts/pages/sections/`: `.table-scroll` ラッパー、`.card { min-width: 0 }`、モバイル幅（640px 以下）の 1 カラム縦並び・トリアージフロー縦積みを追加し、狭幅（390px）での横溢れを解消
- ダッシュボード UI・指標構造を「フェーズ（メンテナ初動 vs 最終マージ）× レンジ（前線 vs 正常底）」の 2×2 体系へ再構成（#127 Phase 2）:
  - `scripts/pages/sections/depths-and-history.ts`, `scripts/pages/styles.ts`, `scripts/pages/template.ts`: 旧 3 セクション（キュー境界探索・未レビュー介入分離・待機列の底の比較）を「🧭 待機ライン 2×2 マトリクス（4 象限すべて起票日時古い順統一）」と「🚧 例外・特殊境界（真の大底・特急レーン）」へ再編し、セクション上部の共通フィルタバーで「すべて（常連込み）／🌱 初回提出者のみ」を 4 象限一括切替できるように実装（狭幅 1 カラム時の縦並び順序を固定するレスポンシブ CSS および旧スナップショットへの後方互換フォールバックを含む）
  - `scripts/pages/sections/hero-and-kpi.ts`, `src/domain/forecast-band.ts`, `scripts/build-pages.ts`, `scripts/pages/types.ts`: ヒーローエリア 4 カード・全体レンジ表記・タイムラインマーカー・処理バンド内訳ラベル・統合時系列チャート右軸（マージ正常底・全体／初回＋初動正常底）を「前線／正常底」用語体系へ統一
  - `README.md`, `src/domain/forecast.ts`, `src/models/forecast.ts`: 残存していた旧称（「遭難の底」「優等生の底」「3 つの仮説」等）を 2×2 待機ライン体系へ統一

### Fixed

- `packages/verify-gate/src/network-checks.ts`, `packages/verify-gate/src/sandbox-plan.ts`: 実機検証フィードバックを反映し、`CMN-03-NET` / `CMN-03-SHA256` / `CMN-04-NET` の表示 URL からリダイレクト先の署名クエリ文字列（`sig` / `jwt` 等）とフラグメントを除去（`sanitizeUrlForDisplay`）、および `run-sandbox-test.ps1` で Windows 11 24H2+ の `wsb.exe` / `WindowsApps` 配下検出と未有効化時の有効化コマンド案内を追加。

- メンテナ初動介入・基準 PR 介入済み判定から CI 自動復旧ノイズおよびアサインのみ誤認を除外し、判定基準を人間レビュー・手動コメントのみに統一（#147）:
  - `src/domain/intervention.ts`, `src/models/depths.ts`: Issue #121 で導入していた `PrivilegedAutomationCommentCount` による特権ロール自動コメント除外および第三者アサイン単体での介入判定を撤回し、`Intervened` / `PrimaryBadge` / `FirstHumanInterventionAt` を全指標で「実質的な人間アクション（ボット・作成者本人を除いた人間レビューまたは手動コメント）」に統一。あわせて未編集の `(Automated message` コメント（`isAutomationComment`）および `@wingetbot run` 単体コメント（`isCiRerunCommandComment`）を除外対象へ追加（`Edit:` 等による人間手動追記の検知は継続維持）
  - `src/api/graphql-queries.ts`, `src/api/graphql-types.ts`, `src/api/intervention-paging.ts`: 不要となった `timelineItems(itemTypes: [ASSIGNED_EVENT])` およびコメントの `authorAssociation` 取得を整理
  - `src/domain/depths.ts`, `src/domain/forecast.ts`, `src/domain/forecast-band.ts`, `scripts/pages/sections/`, `src/cli/explore-depths.ts`, `README.md`: `CURRENT_DEPTHS_VERSION` を `7` → `8` へ引き上げ、初動系（`extractMainstreamFrontierSamples` / `extractUnreviewedFrontierSamples` / `buildForecastBandSource` のフォールバックと旧世代 `TargetPr.Intervention`）の互換下限を v8 としつつ、定義変更のないマージ正常底 2 系列（`extractHealthyFrontierSamples` / `extractFirstTimerFrontierSamples`）の互換下限は v7 を維持。あわせて `ThirdPartyAssignees` による介入フォールバック表示・予想ロジックと UI/CLI/README の説明文を整理

- `New-Package` と `Validation-Completed` がある PR は `Azure-Pipeline-Passed` がなくてもキュー観測の対象に含める（#139）。比較条件の変更前後で差分や予測を計算せず、マージ済みサンプルの Ready 判定を段階的に再計測し、再計測待ちの旧値は当回の集計から除く。

- アーキテクチャ境界テストで静的 import・export を構文木から抽出し、コメントを挟む型専用依存の見落としを修正（#134）。

## [0.6.0] - 2026-11-19

### Added

- `merged-samples.jsonl` の汎用的な自己修復・段階ロールパイプラインを追加（#119）:
  - `src/domain/sample-cache.ts`, `src/cli/progress.ts`: 保持期間超過の自動パージ（`pruneSampleCache`, `--cache-retention-days` 既定 120 日）および走査完了時の検索候補外・旧世代ゾンビ自動削除、さらに世代別内訳・補完残件数サマリの CLI ログ出力を追加
  - `src/domain/first-timer.ts`, `src/domain/sample-collector.ts`, `src/cli/progress.ts`: `MIN_VALIDATION_GUIDE_READY_VERSION` 以上かつ `CURRENT_FIRST_TIMER_VERSION` 未満の中間世代（`v5` 等）を 50 件/クエリの軽量 GraphQL alias バッチ（`resolvePullRequestAuthorMetadata` / `refreshLegacyAuthorMetadata`, `--metadata-refresh-budget` 既定 100 件）で段階的に最新世代へ自動昇格・特権ロール/Bot 降格する仕組みを追加
- 統合処理バンドモデル（前線・本命中央値・大底）の算出および履歴記録・答え合わせバンド評価を追加（#113）:
  - `src/models/forecast-band.ts`, `src/domain/forecast-band.ts`: `buildForecastBandSource` と `calculateForecastBand` を新設し、前線（初回提出者コホート P50〜優等生の底）、本命中央値バンド（作成順全体 P50・初回提出者 P75・① 順位消化 168h・主戦場ライン定常換算の統合帯）、大底（健康的大底の定常換算）および全体レンジを統一算出（基準 PR が介入済み・到達済みの場合は `mainstream-steady` を除外し、欠損・到達済み時は安全に縮退・クランプ）
  - `src/models/forecast-history.ts`, `src/domain/forecast-history.ts`, `src/cli/record-forecast.ts`: `ForecastRecord` への `Band`（`ForecastBandRecord`）記録と、`scoreForecasts` による JST 暦日基準の本命中央値バンド的中率・全体レンジ包含率・中央値誤差採点（`ForecastBandScore`）を追加（既存 `Estimates` のみ・旧 `update-order` 履歴との後方互換を維持）

### Changed

- `microsoft/winget-pkgs` の `.github/policies/` 解析で判明した未捕捉阻害ラベルを補強し、公式高速自動マージ枠 `Publisher-Verified` を通常待機列・統計・最速ランキング対象から除外（#123）:
  - `src/domain/labels.ts`, `src/domain/progress.ts`: `BLOCKED_PATTERNS` に `/^Internal-Error-/`・`/^Validation-.*-Failed$/` を追加し、`Internal-Error-*` 全 9 種、`Validation-No-Executables` 等の非 `-Error` 検証失敗 6 種、`Needs-Attention` / `Manifest-Version-Deprecated` / `DriverInstall` / `Scripted-Application` 等の停止・非推奨・ブロッカー 19 種、および `SPECIAL_LANE_LABELS`（`Publisher-Verified`, `Validation-Metadata`）を `isBlockedLabel()` と Search 除外クエリへ統合（実 GraphQL Search クエリで上限余裕を確認済み、`Waived-*` 免除維持）
  - `src/domain/first-timer.ts`, `src/domain/sample-cache.ts`, `src/domain/sample-collector.ts`, `src/models/sample-cache.ts`: ラベル基準更新に伴い `CURRENT_FIRST_TIMER_VERSION` / `MIN_VALID_READY_VERSION` を `7` へ引き上げ、旧 v6 以前キャッシュのタイムライン再計測・検索外パージ（`pruneSampleCache`）・最速ランキング除外（`extractFirstTimerFastestRanking`）を一貫更新
- 未レビュー前線（`UnreviewedBottom`）から特権ロール（`COLLABORATOR` / `MEMBER` / `OWNER`）による `Deterministic automation` コメント付き PR を除外し、主戦場ラインの初回人間介入日時判定と定義を分離（#121）:
  - `src/api/graphql-queries.ts`, `src/api/graphql-types.ts`, `src/models/depths.ts`: `comments.nodes` 取得クエリへ `authorAssociation` を追加し、`PrInterventionSummary` へ `PrivilegedAutomationCommentCount` を追加
  - `src/domain/first-timer.ts`, `src/domain/intervention.ts`: `isPrivilegedAuthorAssociation` を共通ヘルパーとして抽出し、`Deterministic automation` を含む未編集コメントでも発言者が特権ロール（非 Bot・非作成者）の場合はトリアージ反応ありとして `UnreviewedBottom` から除外する一方、主戦場ライン用の `FirstHumanInterventionAt` には算入しないよう分離
  - `src/cli/explore-depths.ts`, `scripts/pages/sections/depths-and-history.ts`: 未レビュー前線の説明文を更新
- `src/cli/explore-depths.ts`: `fetchFirstReviewMainstreamFrontier` の `merged-samples.jsonl` キャッシュ参照時に `hasValidatedReadyVersion`（v5 以上）および非特権/非 Bot ガードを適用（#119）
- 初回提出者 最速マージランキングから不純物を除外し、特権ロール・Bot 除外判定（v6）を導入（#117）:
  - `src/api/graphql-queries.ts`, `src/api/graphql-adapters.ts`, `src/models/`, `src/domain/first-timer.ts`, `src/domain/sample-collector.ts`: `GET_PULL_REQUEST_SAMPLE_QUERY` で `author { __typename login }` と `authorAssociation` を取得・保存し、`MEMBER` / `OWNER` / `COLLABORATOR` / `Bot`（`AuthorType === "Bot"` / `[bot]`）を `privileged-or-bot` として初回判定から除外（`CURRENT_FIRST_TIMER_VERSION = 6`。既存 v5 キャッシュは `MIN_VALIDATION_GUIDE_READY_VERSION = 5` を維持して遡及再取得しない）
  - `src/domain/sample-cache.ts`, `scripts/build-pages.ts`, `scripts/pages/sections/stats-and-samples.ts`: `extractFirstTimerFastestRanking` に `ReadyDays >= 0.5`（バイパス即マージ除外）・`FirstTimerVersion >= 5`（v4 ゾンビキャッシュ除外）・`CreatedAt` 直近 90 日窓（定数・オプションで調整可能）・特権ロール/Bot 二重除外を追加し、ダッシュボード見出し・注記を最新仕様へ更新（複数コミットの通常調整ケースは許容維持）
- ダッシュボード最上部を「統合処理バンド」ヒーローカードへ再編し、「消化前線」呼称を「健康的大底」へ統一（#114）:
  - `scripts/pages/sections/hero-and-kpi.ts`, `scripts/pages/template.ts`, `scripts/pages/styles.ts`, `src/domain/chart.ts`: 縦 3 段のトップカードを `renderIntegratedForecastHero`（本命中央値バンド・全体レンジ・前線/本命/大底 統合タイムライン SVG・現在の処理帯スナップショット・折りたたみ詳細）へ統合し、`renderTimelineSvg` に全体レンジ補助帯 `overallBand` を追加
  - `scripts/pages/sections/stats-and-samples.ts`: トップカードから重複していた追い越し分離内訳を下部 `renderOvertakeSection` へ集約
  - `scripts/pages/sections/depths-and-history.ts`: `renderForecastScoreSection` に JST 暦日基準の統合処理バンド評価（本命バンド的中率・全体レンジ包含率・中央値誤差）表示を追加
  - `scripts/pages/sections/`, `src/cli/progress.ts`, `src/domain/progress-format.ts`, `src/domain/dashboard.ts`, `README.md`: 最古健康 PR（`FrontNumber`）の呼称を「消化前線」から「健康的大底」へ統一（永続化データキー名は後方互換維持）
- 主戦場ライン（`calculateFirstReviewForecast`）から短期実測速度による割り算外挿を廃止し、現在の作業位置スナップショット＋定常ペース（1.0 日/日）換算へ変更（#113）:
  - `src/models/forecast.ts`, `src/domain/forecast.ts`, `scripts/pages/sections/hero-and-kpi.ts`: `FirstReviewForecast` の `observedSpeed` / `observedEtaDays` / `observedDateMs` 外挿経路を廃止して `status: "steady"` へ統合整理し、短期進行速度のブレによる時間軸逆転を解消
  - `src/domain/formatters.ts`, `src/domain/intervention.ts`, `scripts/pages/sections/stats-and-samples.ts`: `toJstEpochDay` と `calculateNumericMedian` を共通フォーマッタへ集約

## [0.5.0] - 2026-11-18

### Added

- ダッシュボードに蓄積済み `merged-samples.jsonl` を用いた「初回提出者 最速マージランキング（蓄積全件 TOP 10）」セクションを追加:
  - `src/models/sample-cache.ts`, `src/domain/sample-cache.ts`: `Type === "sample"` を `Number` キーで後続行優先の重複排除し、`IsFirstTimer === true` の全件数と `TotalDays` 昇順上位 10 件を抽出する `extractFirstTimerFastestRanking` を追加
  - `scripts/build-pages.ts`, `scripts/pages/types.ts`, `scripts/pages/sections/stats-and-samples.ts`, `scripts/pages/template.ts`: `🧪 比較に使ったサンプル` セクション直前に `🏆 初回提出者 最速マージランキング（蓄積全件 TOP 10）`（9 列・0 件時代替メッセージ・該当全件数表示）を追加

### Changed

- 観測ロジックの純度向上とダッシュボード表示改善（`#439241` 観測点検対応）:
  - `src/domain/labels.ts`, `src/domain/first-timer.ts`, `src/domain/sample-collector.ts`: `INVESTIGATION_LABELS` に `Validation-Guide` を追加して健康 PR 検索クエリ（`buildHealthyQueryParts` / `buildMergedCandidateQueryParts`）・`isBlockedLabel`・`simulateReadySince` で阻害ラベルとして除外・非 Ready 化し、`CURRENT_FIRST_TIMER_VERSION = 5` / `MIN_VALIDATION_GUIDE_READY_VERSION = 5` へ更新して旧版キャッシュの `ReadyAt` / `ReadyDays` を自動再計測するよう移行
  - `src/domain/intervention.ts`, `src/models/depths.ts`, `src/api/graphql-types.ts`, `src/api/graphql-queries.ts`: GraphQL コメント取得に `lastEditedAt` と `editor` を追加し、`(Deterministic automation` を含むコメントでもボット・作成者本人を除く人間による手動追記（マーカー末尾以降の追記・非引用行の `Edit:` / `*Edit:` 記載・投稿後の `lastEditedAt` 更新、元投稿者がボット／本人の場合は第三者人間 `editor` による投稿後編集）を人間介入として検知（編集日時を `FirstHumanInterventionAt` に採用、ボット自動編集やログ引用内テキストの誤検知を除外）
  - `scripts/pages/formatters.ts`, `scripts/pages/sections/depths-and-history.ts`, `scripts/pages/sections/stats-and-samples.ts`: `🎯 主戦場ライン内訳` テーブルの右端 `タイトル` 列を左端 `PR / パッケージ` 列（`formatSamplePackageName` 共有）へ統合し、件数バッジ横に「直近介入順 30 件表示」の補足を明記、狭幅グリッドの折り返し安全化を実施
- 初回提出者（`IsFirstTimer`）判定から `timeline-blocking`（過去の阻害ラベル・Draft 履歴）除外を廃止し、生涯マージ実績ベースへ統一:
  - `src/domain/first-timer.ts`, `src/domain/sample-collector.ts`, `src/models/sample-cache.ts`: `hasBlockingOrDraftHistory` / `isFirstTimerSampleCandidate` による事前除外を廃止し、`CURRENT_FIRST_TIMER_VERSION = 4` へ更新（`no-ready` / `ReadyAt` 再評価の閾値は `MIN_WAIVED_READY_VERSION = 3` を維持）
  - `src/domain/sample-collector.ts`: `Author` が保存済みの既存 `timeline-blocking` レコードはタイムラインを再取得せず GraphQL 累計マージ数バッチ照会のみで昇格・更新するよう最適化し、走査窓外に残存する `timeline-blocking` レコードも対象化（昇格時に古い `FirstTimerReason` を削除）
  - `src/domain/sample-cache.ts`: `indexSampleCache` を後続行優先の重複排除へ統一し、`extractFirstTimerFastestRanking` と共有
  - `scripts/pages/sections/hero-and-kpi.ts`, `scripts/pages/sections/stats-and-samples.ts`: 見出し・注釈文言を「生涯マージ1件の初回提出者（手直し・ラベル履歴を含む）」に更新
- 「🧪 比較に使ったサンプル」セクションの視認性・分析性を改善:
  - `scripts/build-pages.ts`: `Samples` に `Title` / `CreatedAt` が欠落している場合に `merged-samples.jsonl` から補完する `enrichProgressSamplesWithCache` を追加
  - `scripts/pages/sections/stats-and-samples.ts`, `scripts/pages/styles.ts`, `scripts/pages/template.ts`:
    - テーブル上部に直近サンプルの通過ペースサマリー（初回のみ P50、同条件: 初回×1コミット P50、1コミット完走率・手直し有無の P50 比較）を追加
    - 外部依存なしの軽量インライン JS による 3 種ワンクリック切り替えフィルタ（`すべて` / `🌱 初回のみ` / `🎯 同条件: 初回×1コミット`）と 0 件時空状態表示を追加
    - 独立 `作成順` 列を廃止して `PR / パッケージ`（プレフィックス整理＋ホバー全タイトル＋`⚡後発` バッジ）、`コホート / コミット`、`起票 → マージ（起票日差）`（`MM/DD → MM/DD`＋基準 PR 起票日差）、3 日数列の 6 列へ再編し、`white-space: nowrap` および同条件行強調を適用
- 単一 PR への依存を排除するため予想モデルを 2 仮説比較（順位消化・作成順）へ簡素化し、「👀 初回レビュー到達予想」を 7 日間初回介入コホートの中央値による「主戦場ライン方式」へ移行:
  - `src/models/forecast-comparison.ts`, `src/domain/forecast-comparison.ts`, `src/domain/forecast-history.ts`, `src/cli/record-forecast.ts`, `scripts/pages/`: 仮説②（更新順／優等生の底）を予想サマリー・比較タイムライン・答え合わせから除外し、2 仮説比較（`① 順位消化`・`② 作成順`）へ整理（`🔮 仮説② の根拠` を削除、`forecast-history.jsonl` の旧 `update-order` 履歴読み込み互換および `🧗 待機列の底の比較` は維持）
  - `src/domain/intervention.ts`, `src/api/graphql-*`, `src/cli/explore-depths.ts`, `src/domain/forecast.ts`, `scripts/pages/`: レビュー・手動コメント・第三者 Assignees（ボット／本人／自動ログ除く）から `FirstHumanInterventionAt` を特定し、直近 7 日間に初回人間介入が入った初回提出 PR（オープン中 ＋ `merged-samples.jsonl` 等による直近マージ済み）の起票日時中央値（`FirstReviewFrontier`・`DepthsVersion = 4`・`Mode = "cohort-median-7d"`）で主戦場ラインと進行速度を算出（旧 v3 未着手底履歴との混在防止および 0 件時「データ不足」フォールバック対応）

### Fixed

- GitHub GraphQL API のセカンダリレート制限（HTTP `403` / `502` / `504`）による定期観測ワークフローのフレーキー失敗対策と負荷軽減:
  - `src/api/retry.ts`, `src/api/github.ts`: `403` セカンダリレート制限応答（メッセージ判定または `Retry-After` ヘッダー）をリトライ対象（`isSecondaryRateLimitResponse` / `isRetryableHttpResponse`）へ追加して `Retry-After` / 既定 60 秒最小待機＋上限キャップ付きで再試行するよう改善し、一時エラー検知後のみ後続リクエストへ短時間クールダウン（既定 `300ms` × 20 回、正常時は `0ms`）を挟む適応的ペーシングを導入
  - `src/api/graphql-queries.ts`, `src/cli/explore-depths.ts`: 主戦場ライン探索（`fetchFirstReviewMainstreamFrontier`）を軽量 Search（`SEARCH_INTERVENTION_LIGHT_CANDIDATES_QUERY`、`MAINSTREAM_SEARCH_PAGE_SIZE = 100`）と `repository.pullRequest` エイリアスバッチの 2 段階パイプラインへ変更し、Search 前に `authorAssociation === "NONE"` 絞り込みおよび `merged-samples.jsonl` 既知常連の除外を行って重いネスト Search と `502/504` 誘発を抑制
  - `src/domain/first-timer.ts`, `src/domain/sample-collector.ts`: 著者累計マージ数検索（`DEFAULT_AUTHOR_MERGED_BATCH_SIZE`）の既定チャンクサイズを `25` → `15` へ引き下げ、未統一のハードコード値（`30`）を共通定数へ集約
- `scripts/pages/sections/hero-and-kpi.ts`, `scripts/pages/sections/depths-and-history.ts`: `👀 初回レビュー到達予想` 注釈および `👀 未レビュー・介入分離` リード文の `自動検証ログ（(Deterministic automation）` の二重括弧タイポを修正

## [0.4.0] - 2026-11-17

### Changed

- 未アサイン／アサイン済み前線を「未レビュー（完全未着手）前線 vs レビュー・介入済み前線」へ差し替え:
  - `src/domain/intervention.ts`, `src/models/depths.ts`, `src/domain/depths.ts`: 純粋ボット（`__typename === "Bot"`, `[bot]` 接尾辞, `wingetbot`）・作成者本人・自動検証ログ（`(Deterministic automation` 含有）を除外した「人間レビュー」「手動コメント」「第三者 Assignees」の OR 条件による介入判定 `classifyPrIntervention`（代表バッジ優先順: レビュー ＞ コメント ＞ アサイン）およびサマリー集計 `summarizeInterventionFrontier` を新設し、`CURRENT_DEPTHS_VERSION = 3`（`UnreviewedBottom` / `IntervenedBottom` / `UnreviewedTruncated` / `IntervenedTruncated`）へ更新
  - `src/api/graphql-queries.ts`, `src/api/graphql-types.ts`, `src/api/graphql-adapters.ts`, `src/api/github.ts`: 2 段階パイプライン用の軽量検索クエリ `SEARCH_PR_NUMBERS_QUERY`・エイリアスバッチクエリ `buildPullRequestBatchInterventionQuery`・未介入時のみ追加走査する `resolvePrInterventionWithPaging` を追加し、`getPullRequest`（基準 PR 取得）でも同じ介入判定・追加ページングを適用
  - `src/cli/explore-depths.ts`: `fetchAssigneeFrontiers` を 2 段階パイプライン `fetchInterventionFrontiers`（両区分 10 件揃った時点で即打ち切り）へ差し替え、CLI 出力を `5A. 未レビュー（完全未着手）前線` / `5B. レビュー・介入済み前線` へ更新
  - `src/models/forecast.ts`, `src/domain/forecast.ts`: 初回レビュー到達予想を v3 の `UnreviewedBottom` ベース（`extractUnreviewedFrontierSamples`, `target-intervened`）へ差し替えつつ、`StaleBottom` / `FirstTimerBottom` は `MIN_STALE_DEPTHS_VERSION = 2` により v2 履歴を継続利用できるよう維持
  - `scripts/build-pages.ts`, `scripts/pages/`: ダッシュボードの初回レビュー到達予想パネル・統合時系列チャート（`👀 未レビュー前線 起票経過`）・2 テーブル比較セクション（`🟦 未レビュー前線` vs `🟧 レビュー・介入済み前線`、種別カラーバッジ表示）を新指標へ差し替え
- 除外条件の GitHub Search クエリ押し込みと GraphQL 取得フィールド削ぎ落とし・サンプル計測クエリ統合（#100）:
  - `src/domain/labels.ts`, `src/models/sample-cache.ts`, `src/domain/sample-cache.ts`, `src/domain/first-timer.ts`, `src/domain/sample-collector.ts`: `microsoft/winget-pkgs` 実在のパターン一致阻害ラベル 46 件を `PATTERN_BLOCKED_LABELS` として定義し、`buildHealthyQueryParts` および `buildMergedCandidateQueryParts`（新設）で全 77 件の `-label:"..."` をサーバー側 Search クエリに押し込み。モデレーター免除ラベル `Waived-*`（`Waived-Validation-*-Error` 4 件を含む）を `isBlockedLabel` の阻害判定および `-label:` 除外対象から外して健康体扱いに統一し、旧版の `no-ready` スキップキャッシュおよび `timeline-blocking` サンプルキャッシュを再評価・移行するよう `CURRENT_FIRST_TIMER_VERSION = 3` に更新
  - `src/domain/exit-breakdown.ts`: 離脱内訳クエリ `buildExitCountQueries` に `draft:false` を追加し、`EffectiveAhead` 母集団と条件を整合
  - `src/domain/search-window.ts`, `src/domain/first-timer.ts`: マージ済み候補探索クエリに `draft:false` と全阻害 `-label:` を押し込み、クライアント側の重複日時再フィルタおよび不要な事前ラベル・Draft 判定を削除
  - `src/domain/depths.ts`, `src/cli/explore-depths.ts`, `src/domain/progress.ts`: サーバー側 `-label:` 押し込みに伴いクライアント側の `hasBlockedLabel` / `isBlockedLabel` 再フィルタと冗長なクライアント側再ソートを削除
  - `src/api/graphql-queries.ts`, `src/api/graphql-types.ts`, `src/api/graphql-adapters.ts`, `src/api/github.ts`, `src/domain/sample-collector.ts`, `src/cli/progress.ts`, `src/cli/record-forecast.ts`:
    - 件数専用クエリ `SEARCH_COUNT_QUERY`（`issueCount` のみ）、スリム化した `SEARCH_ISSUES_DETAILED_QUERY`（`isDraft`・`authorAssociation`・`labels`・`commits`・`assignees` 削除）、最小状態確認クエリ `GET_PULL_REQUEST_STATE_QUERY`（`state`・`mergedAt` のみ）、およびサンプル計測統合クエリ `GET_PULL_REQUEST_SAMPLE_QUERY`（1 PR あたり 2 回 → 1 回に統合）を新設
    - `SEARCH_ISSUES_QUERY` を最小 5 フィールド（`number`, `title`, `url`, `createdAt`, `updatedAt`）に削減し、`FIRST_TIMER_GRAPHQL_QUERY` から不要な `labels`、`GET_RATE_LIMIT_QUERY` から `cost`、`GET_PULL_REQUEST_DETAILS_QUERY` から未使用の `author` / `authorAssociation` を削除して `commits(first: 100)` を `commits(last: 1)`（`totalCount` 併用）へ最小化
    - `progress.ts` の `updatedAhead`・`mergedOlder`・`closedOlder` を件数のみ取得（`perPage = 0`）に切り替え、`aheadRes` の取得件数を `perPage = 6` に縮小、`record-forecast.ts` のマージ確認を `getPullRequestState` に切り替え

## [0.3.0] - 2026-11-15

### Added

- 第三者 `Assignees` 分離と未アサイン前線追跡（#96）:
  - `src/models/depths.ts` / `src/api/graphql-queries.ts` / `src/api/graphql-adapters.ts` / `src/domain/depths.ts` に `author`・`assignees` 取得と `extractThirdPartyAssignees` / `getThirdPartyAssignees` / `summarizeAssigneeFrontier` を追加し、自己アサインを誤除外せず第三者アサインのみを分離
  - `src/cli/explore-depths.ts` に `sort:created-asc` 1 パス走査 `fetchAssigneeFrontiers` を追加し、未アサイン（`UnassignedBottom`）・アサイン済（`AssignedBottom`）の前線サマリーとログ出力・スナップショット保存を追加
  - `src/models/forecast.ts` / `src/domain/forecast.ts` に `extractUnassignedFrontierSamples` と `calculateFirstReviewForecast`（初回レビュー到達予想）を追加
  - ダッシュボード（`scripts/build-pages.ts`, `scripts/pages/`）に初回レビュー到達予想パネル、未アサイン vs アサイン済前線比較セクション、滞留底・初回提出者底の `アサイン済` バッジ、および推移グラフの未アサイン前線シリーズを追加

### Changed

- `src/domain/chart.ts` の 2 軸折れ線グラフ凡例レイアウトを 3 項目以上の右軸シリーズで重ならないよう調整（#96）

## [0.2.1] - 2026-11-14

### Added

- `scripts/pages/types.ts`, `scripts/pages/formatters.ts`, `scripts/pages/styles.ts`, `scripts/pages/sections/hero-and-kpi.ts`, `scripts/pages/sections/stats-and-samples.ts`, `scripts/pages/sections/depths-and-history.ts`, `scripts/pages/template.ts`, `test/scripts/pages.test.ts`: `scripts/build-pages.ts` に混在していた ViewModel 型定義（`BuildOptions`, `LatestProgress`, `LatestDepths`, `DeltaBadge`, `DashboardRenderInput`）、HTML 表示フォーマッタ（`escapeHtml`, `formatNumber`, `renderBadgeHtml`, `formatDaysStat`, `formatEtaDays`, `formatErrorDays`）、埋め込み CSS（`DASHBOARD_CSS`）、各セクション描画関数群、および統合 HTML テンプレート生成関数（`generateDashboardHtml`）を `scripts/pages/` 配下の純粋描画モジュールとして分離し、単体テストを追加（Issue #89）
- `src/api/graphql-queries.ts`, `src/api/retry.ts`: `src/api/github.ts` に混在していた GraphQL クエリ定数群（`SEARCH_ISSUES_QUERY`, `GET_RATE_LIMIT_QUERY`, `GET_PULL_REQUEST_VIEW_QUERY`, `GET_PULL_REQUEST_DETAILS_QUERY`, `GET_PULL_REQUEST_TIMELINE_QUERY`）および `src/cli/explore-depths.ts` の `FIRST_TIMER_GRAPHQL_QUERY` を `graphql-queries.ts` へ集約し、リトライ制御（`RETRYABLE_STATUS_CODES`, `isRetryableStatusCode`, `calculateBackoffDelay`, `parseRetryAfterMs`, `GraphQLRetryOptions`）とエラー型（`GitHubApiError`, `GraphQLErrorDetail`, `GitHubGraphQLError`, `isPrNotFoundGraphQLError`）を `retry.ts` へ分離（Issue #88）
- `src/domain/labels.ts`, `src/domain/timeline.ts`, `src/domain/progress-csv.ts`: `src/domain/progress.ts` に混在していたラベル定数・健全性判定（`REQUIRED_LABELS`, `BLOCKED_LABELS`, `INVESTIGATION_LABELS`, `BLOCKED_PATTERNS`, `buildHealthyQueryParts`, `isBlockedLabel`, `isEligibleLabels`）、タイムライン状態遷移（`simulateReadySince`）、CSV パース/直列化（`QUEUE_BASIS`, `parseCsvRows`, `toHistoryRow`, `serializeCsvRows`）を単一責務モジュールとして分離（Issue #87）
- `src/domain/formatters.ts`, `test/domain/formatters.test.ts`: ドメイン共通の時間定数（`HOUR_MS`, `DAY_MS`, `JST_OFFSET_MS`）、数値丸め（`round1`, `round2`）、JST 日時・月日・期間・差分フォーマッタ（`formatJstDate`, `formatJstDateTime`, `formatDateTimeWithDay`, `formatMonthDay`, `formatHumanDays`, `formatDelta`）を新設し、単体テストを追加（Issue #86）
- `src/domain/first-timer.ts`, `test/domain/first-timer.test.ts`: login 重複排除・キャッシュ確認・チャンク分割・GraphQL エイリアス照会を一括で行う共通関数 `resolveAuthorMergedCounts` を追加（Issue #86）
- `src/cli/args.ts`, `test/cli/args.test.ts`: リポジトリルート基準で既定のデータディレクトリを解決する `resolveDefaultDataDir` を共通化（Issue #86）

### Changed

- `scripts/build-pages.ts`: HTML 描画責務を `scripts/pages/` へ分離し、CLI 引数解析・JSON/CSV/JSONL 読み込み（`readOptionalParsed`）・`generateDashboardHtml` 呼び出し・静的アセット書き出しのみを担当する薄いエントリポイント（`export function buildDashboard(options: BuildOptions): { htmlPath: string }` 維持）へ整理（Issue #89）
- `src/api/github.ts`, `src/domain/progress.ts`, `src/cli/progress.ts`, `src/cli/explore-depths.ts`, `test/api/github.test.ts`, `test/domain/progress.test.ts`: `src/api/github.ts` を `GitHubApiClient` 本体に集中させて分離済みシンボルを互換 re-export しつつ、`src/cli/explore-depths.ts` の生 GraphQL クエリ直書きを `src/api/graphql-queries.ts` 参照へ置換。あわせて `src/cli/progress.ts` から直前ライバル PR 抽出（`extractRivalPrs`）とハイブリッド窓サンプル仕分け（`partitionSamplesByWindow`）を `src/domain/progress.ts` へ抽出し、`runProgressCli` をステージ別ヘルパー関数（`fetchAndValidateTargetPr`, `loadTargetHistory`, `collectOpenQueueInfo`, `logQueueSummary`, `fetchExitCounts`, `saveProgressOutputs`）へ分割して薄型化（Issue #88）
- `src/domain/progress.ts`, `src/domain/sample-collector.ts`, `src/domain/*.ts`, `src/cli/*.ts`, `scripts/build-pages.ts`, `test/domain/progress.test.ts`, `test/domain/sample-collector.test.ts`: `src/domain/progress.ts` を統計計算（`getPercentile`, `calculateProgressStats`）とスナップショット組み立て（`createProgressSnapshot`）へ整理しつつ互換 re-export を維持し、本番コード側の import を新設モジュールへ切り替え。あわせて `src/domain/sample-collector.ts` の `orchestrateSampleCollection` を段階別ヘルパー関数（`resolveCachedCandidate`, `createOutsideWindowPreSkipEntry`, `fetchUncachedCandidateSample`, `resolveBatchFirstTimerFlags`）へ分解し、キャッシュ補完・再評価・中断時保存の回帰テストを追加（Issue #87）

- `src/domain/*.ts`, `src/cli/*.ts`, `scripts/build-pages.ts`: 各モジュールに散在していた `DAY_MS`・`HOUR_MS`・`JST_OFFSET_MS`・`round1`・`round2`・各種 JST フォーマッタの重複実装とインライン計算を `src/domain/formatters.ts` に統一（`progress.ts`, `depths.ts`, `dashboard.ts` からは互換 re-export を維持）。あわせて `src/cli/explore-depths.ts` と `src/domain/sample-collector.ts` のバッチ著者マージ数解決を `resolveAuthorMergedCounts` へ統合し、`explore-depths.ts` / `progress.ts` / `record-forecast.ts` の `resolveDefaultDataDir` を `src/cli/args.ts` 参照へ一本化（Issue #86）

- `src/api/github.ts`, `src/api/graphql-adapters.ts`, `src/api/graphql-types.ts`, `test/api/graphql-adapters.test.ts`: `graphql-adapters.ts` から `./github` への循環型 import を解消し（`../models/progress` と `./graphql-types` 参照へ一本化）、未使用だった `adaptGraphQLToDetailedSearchResult` に `pageInfo` を追加して `GitHubApiClient.searchIssuesDetailed` から利用するよう統合、あわせて未使用型 `GraphQLTimelineConnection` を `GraphQLTimelineItemsResponse` へ適用（Issue #85）
- `scripts/build-pages.ts`, `src/domain/forecast-comparison.ts`, `test/build-pages.test.ts`, `test/domain/forecast-comparison.test.ts`: ダッシュボード各セクションの集計期間（`FirstTimerLookbackDays`・`LookbackDays`・7日窓）、統計母集団、待機指標ラベル、表示件数上限の説明を明確化（Issue #81）。「🎯 初回提出者サマリー」内の追い越し分離内訳に全体採用サンプル（`LookbackDays` 日間）の集計である旨を追記し、仮説③（作成順）の前提・注記へ `LookbackDays` / `FirstTimerLookbackDays` を引き渡して全体実績の母集団と初回提出者コホートとの差異を動的反映。あわせて KPI カード 4 見出しの整理、統合時系列チャート（最大 120 観測点）・仮説②根拠テーブル（最新 5 件）・離脱内訳（約 7 日間 / 168 時間窓基準）・除外件数および初期健康体条件の補足を追加し、`renderFirstTimerHeroSummary` の `TotalLifetimeDays` 参照を Nullish coalescing（`??`）へ修正

### Fixed

- `scripts/build-pages.ts`, `test/build-pages.test.ts`: 「📊 トリアージキュー構造」右端ノードの誤記「後続キュー（CI 通過待ち含む）」を実際のクエリ条件および KPI カード 5 と一致する「後続の準備完了 PR（CI・検証通過済みの健康体）」へ修正し、「🧭 キュー境界探索」見出しから旧称の「遭難」を外して各カテゴリの抽出条件・件数上限注記を追加（Issue #80）。あわせて「🔮 仮説② の根拠」のテーブル表示条件をフォールバック文言どおり観測 2 件以上（`recent.length >= 2`）に修正
- `src/models/depths.ts`, `src/cli/explore-depths.ts`, `scripts/build-pages.ts`, `test/cli/explore-depths.test.ts`, `test/build-pages.test.ts`: 「🌱 初回提出者の底」テーブルの経過日数カラムが `UpdatedAt` 基準（「更新からの経過」）になっていた不整合を修正し、起票日時順の定義・統合時系列チャートと一致する `CreatedAt` 基準（「起票からの経過」）で計算・表示するよう変更（Issue #79）。あわせて `StaleBottom`（優等生の底）で `AuthorAssociation === "NONE"` かつ生涯マージ歴が 1 件以上の隠れ常連にも「常連除外」バッジが付くよう `DepthsRow.AuthorMergedCount` を追加し、`fetchStaleBottom` と `fetchFirstTimerBottom` で生涯マージ数キャッシュを共有して GraphQL 照会重複を回避

### Removed

- `src/domain/chart.ts`, `src/domain/depths.ts`, `src/api/github.ts`, `src/cli/progress.ts`, `test/domain/chart.test.ts`, `test/domain/depths.test.ts`, `test/cli/progress.test.ts`: 本番未参照の旧単軸チャート `renderLineChartSvg`・`LineChartOptions`・専用定数、未使用フィルタ関数 `filterCandidates` / `filterStaleCandidates` / `filterFirstTimerCandidates`、廃止済み `@deprecated` プロパティ `GitHubRateLimit.core` / `search`、および不要な通過 re-export `export { reportSkippedObservation }` を削除（Issue #85）

## [0.2.0] - 2026-11-14

### Added

- `src/models/progress.ts`, `src/models/sample-cache.ts`: `ProgressSnapshot` に初回提出者コホートの最終コミット後所要日数（Turn Latency）を記録する `FirstTimerTurnMedianDays` および `FirstTimerTurnP75Days` を追加（Issue #64）。`CachedSampleEntry` に初回判定バージョン `FirstTimerVersion` および除外由来 `FirstTimerReason` を追加し、キャッシュのバージョン管理と由来追跡を可能に
- `src/domain/search-window.ts`, `test/domain/search-window.test.ts`: GitHub Search API の 1,000 件制限を回避するための日付窓（スライス）分割純粋関数 `buildDateWindowSlices` を追加（Issue #62）。探索期間（90日間）を指定幅（既定 14 日間）の隙間のない降順スライスに分割し、`merged:START..END` クエリフラグメントを生成することで、数千件規模のマージ済み PR を 1,000 件上限で打ち切られることなく安全に全件走査可能にする
- `scripts/sync-worker-secrets.ts`, `test/scripts/sync-worker-secrets.test.ts`, `package.json`, `workers/observe-trigger/README.md`: Cloudflare Workers（`workers/observe-trigger`）へ GitHub App の Client ID と秘密鍵を安全に一括登録する同期スクリプト `sync:secrets`（`scripts/sync-worker-secrets.ts`）を追加（Issue #60）。`scottlz0310/renovate-config` の `GLOBAL_AUTOMERGE_CLIENT_ID` から Client ID を自動解決（明示指定や環境変数もサポート）し、秘密鍵（PKCS#1 または PKCS#8）を Web Crypto 互換の PKCS#8 PEM へ自動変換した上で、`wrangler secret bulk` に標準入力経由で安全に流し込むことで、ディスクやコマンドラインに平文の秘密鍵を残さず安全な一発登録を実現。単体テスト（13件）および README の手順ドキュメントを配備
- `workers/observe-trigger/`: Cloudflare Workers の Cron Trigger から GitHub Actions ワークフロー（`observe.yml`）を定時起動するトリガー Worker（`winget-observatory-trigger`）を新設（Issue #58）。Web Crypto API（RS256）を用いた GitHub App の JWT 署名、短期間有効な Installation Access Token（`actions: write`）の動的取得（または固定 ID 参照）、`workflow_dispatch` 呼び出し、誤アクセス防止のための 404 レスポンス、および単体テスト・Wrangler 設定・README を配備
- `src/api/github.ts`, `test/api/github.test.ts`: GitHub GraphQL API クライアントへの指数バックオフ付き自動リトライ実装を追加（Issue #56）。一時的なサーバーエラー（HTTP 502/503/504/429）および fetch の一時的なネットワークエラー（タイムアウト・接続切断・成功応答の本文受信中のストリーム切断等）に対して、指数バックオフ＋ジッター（初回 2,000ms → 4,000ms → 8,000ms + ジッター）で最大 3 回（計 4 回）まで自動リトライするよう改修。HTTP 429 応答時の `Retry-After` ヘッダーを待機時間の下限として尊重し指定期限前の再送を防止。401/403 や GraphQL 構文エラー・JSON パースエラー等は即座にエラーとし、リトライ発生時には標準エラー出力へ警告ログ（ステータスコード・試行回数・待機時間）を出力。単体テストにおいて 502 連続後の成功、上限回数超過での失敗、非リトライ対象ステータスでの即時失敗、Retry-After 下限待機、本文ストリーム切断からのリトライを網羅
- `src/models/progress.ts`, `src/domain/progress.ts`, `src/cli/progress.ts`, `scripts/build-pages.ts`, `test/domain/progress.test.ts`, `test/cli/progress.test.ts`, `test/build-pages.test.ts`, `README.md`: マージ実績サンプル窓の拡大および初回提出者コホート向けハイブリッド集計（Phase 5）を導入（Issue #54）。全体実績は直近のキュー消化速度の変化に敏感に追従する 30 日窓（`--lookback-days`、既定 30 日）を維持しつつ、サンプル数が希少な初回提出者コホートは 90 日窓（`--first-timer-lookback-days`、既定 90 日）に拡大して独立集計するハイブリッド構成を実装。マージ済み PR 探索クエリおよびキャッシュ（`merged-samples.jsonl`）の蓄積範囲を `max(lookbackDays, firstTimerLookbackDays)` 日前に拡大し、90 日窓内で複数回登場する author を常連として高精度に除外・判定。取得予算（`fetchBudget`）で保留（deferred）された未計測候補が除外数に誤混入しないよう、実際に条件不成立と判定された候補のみを 30 日窓で厳密に集計するよう修正。`ProgressSnapshot` に `FirstTimerLookbackDays` フィールドを追加し、ダッシュボード（`build-pages.ts`）の「🎯 初回提出者（純粋FIFO）サマリー」カードおよび「🌱 初回提出者コホート実績」カードに集計期間（例:「過去 90 日間・採用 N 件」）を明記
- `src/api/github.ts`, `src/cli/progress.ts`, `scripts/rest-client.ts`, `scripts/compare-rest-graphql.ts`, `test/architecture.test.ts`, `README.md`: GitHub API の GraphQL 一本化に向けた Phase 4（REST 経路の完全削除・GraphQL一本化の完了）を実施（Issue #48）。`src/api/github.ts` から REST 呼び出し（`/search/issues`・`/repos/...`・`/rate_limit`）を完全に撤廃し、`getRateLimit` を GraphQL `rateLimit` クエリのみに一本化。未使用になった REST メソッド（`searchIssuesRest`, `searchIssuesDetailedRest`, `getPullRequestDetailsRest`, `getIssueTimelineRest`）をプロダクションコード（`src/`）から削除し、比較検証用として独立した `scripts/rest-client.ts` へ分離。`src/cli/progress.ts` の `logRateLimit` を GraphQL レート制限枠の表示に一本化。`test/architecture.test.ts` に「`src/` 配下全体で GitHub REST API エンドポイントを直接参照しないこと」を静的解析で保証するアーキテクチャ境界テストを追加。`README.md` に GraphQL 一本化に伴う GitHub API アクセストークン（`GITHUB_TOKEN` / `GH_TOKEN`）の必須要件および未設定時の 401 エラー挙動を明記
- `src/api/github.ts`, `src/cli/progress.ts`, `scripts/compare-rest-graphql.ts`: GitHub API の GraphQL 一本化に向けた Phase 3（検索の GraphQL 移行）を実施（Issue #48）。`searchIssues`（`explore-depths.ts` 等）および `searchIssuesDetailed`（`progress.ts` 等）を GraphQL `search(type: ISSUE)` クエリ（`SEARCH_ISSUES_QUERY`）に移行。`buildGraphQLSearchQuery` により REST 互換のクエリ文字列およびソート修飾子（`sort:created-asc`, `sort:updated-desc` 等）を自動合成。`searchIssuesDetailed` ではカーソルページネーション対応（`cursor` パラメータおよび `page > 1` 時の内部走査フォールバック）を配備し、`progress.ts` のマージ済み PR 探索ループにおけるカーソル伝播を最適化。比較検証スクリプト `scripts/compare-rest-graphql.ts` のために独立した REST 検索メソッド `searchIssuesRest` および `searchIssuesDetailedRest` を新設し、GraphQL 化後も正当な REST vs GraphQL の検索件数・順序・フィールド整合性検証を保証
- `src/api/github.ts`, `scripts/compare-rest-graphql.ts`: GitHub API の GraphQL 一本化に向けた Phase 2（タイムラインの GraphQL 移行）を実施（Issue #48）。`getIssueTimeline` を GraphQL `repository.pullRequest.timelineItems` クエリに移行し、ドメイン判定に必要なイベント種別（`LABELED_EVENT`, `UNLABELED_EVENT`, `CONVERT_TO_DRAFT_EVENT`, `READY_FOR_REVIEW_EVENT`）のみを最大 10 ページ（最大 1,000 件）までカーソルページネーションで取得して `ProgressTimelineEvent[]` へ変換。実 API の `NOT_FOUND` errors 応答を安全に検知して 404 `GitHubApiError` へ変換しつつ、FORBIDDEN や INTERNAL 等の認可・障害エラーは元のエラーを保持。比較検証スクリプト `scripts/compare-rest-graphql.ts` のために独立した REST タイムライン取得メソッド `getIssueTimelineRest` を新設し、GraphQL 化後も正当な REST vs GraphQL のタイムライン整合性比較（`hasBlockingOrDraftHistory` および `simulateReadySince` の完全一致判定）を保証
- `src/api/github.ts`, `src/cli/progress.ts`, `scripts/compare-rest-graphql.ts`: GitHub API の GraphQL 一本化に向けた Phase 1（レート制限・単発 PR 取得の GraphQL 移行）を実施（Issue #48）。`getRateLimit` において GraphQL `rateLimit` クエリ（1pt消費）と REST `/rate_limit`（0pt消費）を並行取得し、GraphQL 枠および REST core / search 枠の真の実値を正確に分離して返却（REST search 枠の誤表示を防止）。`getPullRequest` および `getPullRequestDetails` を GraphQL `repository.pullRequest` クエリに移行し、PR 詳細・ラベル・コミット一覧（先頭 100 件）を 1 リクエストで一括取得。実 API の `NOT_FOUND` errors 応答を安全に検知して 404 `GitHubApiError` へ変換する経路（`GitHubGraphQLError` / `isPrNotFoundGraphQLError`）を配備。リポジトリ識別文字列パース用の `parseRepository` 純粋関数を追加。比較検証ツール `scripts/compare-rest-graphql.ts` のために独立した REST PR 詳細取得メソッド `getPullRequestDetailsRest` を提供し、GraphQL 化後も正当な REST vs GraphQL の整合性差分検証を保証。`progress.ts` の診断ログ `logRateLimit` において GraphQL レート制限情報の優先表示に対応
- `src/api/graphql-types.ts`, `src/api/graphql-adapters.ts`, `src/models/api-compare.ts`, `src/domain/compare-api.ts`, `scripts/compare-rest-graphql.ts`, `package.json`: GitHub API の GraphQL 一本化に向けた Phase 0（比較検証の土台）を追加（Issue #48）。GraphQL の検索・PR詳細・タイムライン・レート制限レスポンスを既存ドメイン型・API型（`GitHubSearchItem`, `GitHubDetailedSearchResult`, `GitHubPrView`, `ProgressPrDetail`, `ProgressTimelineEvent`, `GitHubRateLimitBucket`）へ安全にマッピングする純粋関数アダプタ群を実装。同一クエリ・PR を REST と GraphQL の両方で並行取得し、件数・PR番号集合・フィールド値・ドメイン判定結果（`hasBlockingOrDraftHistory`, `simulateReadySince`）の差分を検証する読み取り専用診断ツール `scripts/compare-rest-graphql.ts`（`bun run compare:api`）を追加。実 API 検証において、検索総件数（13,626 件）の完全一致（差 0）、取得順序・主要フィールド・PR詳細の完全一致、およびタイムラインのドメイン判定結果のミリ秒一致を確認
- `src/domain/chart.ts`, `src/domain/forecast.ts`, `src/models/depths.ts`, `src/api/github.ts`, `src/domain/depths.ts`, `scripts/build-pages.ts`: ダッシュボードの時系列チャートを 2 軸（左 Y 軸＝待ち件数、右 Y 軸＝先頭の遅れ日数）4 系列（実質待ち・累積待ち・優等生の底遅れ・🌱 初回提出者の底遅れ）のインライン SVG チャート `renderDualAxisLineChartSvg` に統合し、旧単独チャートを一本化。未記録期間の安全なフォールバック描画に対応。ページ最上部にスクロールなしで結論が把握できる「🎯 初回提出者（純粋FIFO）サマリー」カードを新設（P50/P75 予想マージ日・残り目安日数・追い越し実態の分離内訳、未観測・旧形式・未判定の安全なフォールバックと観測可能範囲への表現限定）。マージ実績統計セクションにおいて「🌱 初回提出者コホート実績（純粋FIFO）」を独立ブロックとして分離し、全体実績との対比を強化。REST Search API で探索した `StaleBottom` にも作者情報（`Author` / `AuthorAssociation`）を抽出・保存し、「優等生の底」と「🌱 初回提出者の底」を PC 幅で 2 カラム横並び配置にして優等生の底側で除外された常連 PR に `常連除外` バッジを表示。サンプル一覧テーブルのコホート種別バッジを色分け（`🌱 初回` は緑系強調、`⚡ 常連` は控えめグレー、`⏳ 未判定` は薄字破線）。`depths-history.jsonl` から初回提出者の底の先頭推移を取り出す純粋関数 `extractFirstTimerFrontierSamples` を追加
- `src/domain/first-timer.ts`, `src/models/progress.ts`, `src/models/sample-cache.ts`, `src/domain/sample-cache.ts`, `src/domain/benchmark.ts`, `src/cli/progress.ts`, `scripts/build-pages.ts`: マージ済み PR の統計集計において「初回提出者コホート（1コミット・初期健康体・累計マージ1件）」の分離および「追い越し比較」におけるノイズ分離を追加。タイムライン履歴から途中で阻害要因（阻害ラベルやDraft化・公開復帰 `converted_to_draft`, `ready_for_review`）が発生したPRを手戻りありとして除外（`hasBlockingOrDraftHistory` / `isFirstTimerSampleCandidate`）。バッチ内複数回登場作者を常連として除外し、単発作者に対して GitHub GraphQL API によるエイリアスクエリで全期間累計マージ数を一括照会。真の初回提出者（累計マージ1件）の通算所要日数統計（中央値・75%点・サンプル数）を算出してスナップショットおよびサンプルキャッシュ（`merged-samples.jsonl`）に記録。「追い越しの比較」において常連・特急レーンによる追い越し、初回提出者による追い越し、未判定（旧キャッシュ等）を独立して分離集計し、ダッシュボードおよびコンソールログに内訳を表示。旧形式キャッシュの複数コミットPR（`commitCount > 1`）を自動的に非初回として確定・永続化。ダッシュボードに「初回提出者コホート実績」カードを追加し、サンプル一覧テーブルにコホート種別（初回/常連）を表示
- `src/cli/explore-depths.ts`, `src/domain/depths.ts`, `src/models/depths.ts`, `scripts/build-pages.ts`: 深度探索において「遭難の底」を「優等生の底」に改名し、新セクション「初回提出者の底（First-Timer Bottom）」を並列追加。GraphQL API を使用して更新順の健康体から常連コントリビューター（`authorAssociation !== NONE` または複数コミット）を除外し、純粋な初回提出者（1コミット・初期健康体）の順番待ち先頭を特定・表示できるように対応
- `src/api/github.ts`: GitHub GraphQL API クライアントメソッド `graphql<T>(query, variables)` を追加。トークン未設定時の 401 例外、HTTP エラー時のステータス付き例外、GraphQL errors 返却時のメッセージ付き例外、およびレスポンスの data フィールド抽出をサポート
- `bunfig.toml`: `minimumReleaseAge = 259200`（3 日）を追加。公開から 3 日未満の版を新規に解決しない。lock file maintenance は Renovate の minimumReleaseAge を迂回するため、無人の自動マージに対する防御としてパッケージマネージャ側で止める
- `src/domain/exit-breakdown.ts`, `src/models/exit-breakdown.ts`, `src/cli/progress.ts`, `src/domain/progress.ts`, `scripts/build-pages.ts`: 待ち行列からの離脱の内訳を追加（Issue #18）。実質待ち（更新順の順位）の減少を、マージ・未マージのクローズ・健康条件の変化など（推定）・更新による順位の入れ替わり（推定）に分解し、1 日あたりの件数と、減少のうち実際のマージが占める割合をダッシュボードに表示する。観測のたびに、基準 PR の起票以降にマージ・クローズされた、起票が基準 PR より前で必須ラベルが付いた PR の累積件数を検索で数え、履歴 CSV の `MergedOlder` / `ClosedOlder` 列へ記録する（旧い行は空欄のまま温存し、記録のある観測が 2 回以上たまるまで内訳は出さない）。観測の間隔が 6 時間未満、または累積件数が減っているなど記録が矛盾しているときは、内訳を出さず理由を示す。件数の取得に失敗したら、握りつぶさず中断する
- `src/cli/progress.ts`, `src/domain/sample-cache.ts`, `src/models/sample-cache.ts`, `scripts/sync-dropbox.ts`, `.github/workflows/observe.yml`: マージ済み PR のサンプルキャッシュ（`merged-samples.jsonl`）を追加（Issue #18）。マージ済み PR の履歴は不変なので、計測結果を保存して再利用し、統計を期間内（30 日）のキャッシュ全件で計算する。1 回の実行で新規に取得するのは、新しくマージされた PR と未取得の古い PR（新しい順）を `--fetch-budget` 件まで。API の消費量を一定にしたまま、数日かけて統計の件数が 30 件から数百件へ増える。除外した PR も記録して再取得を避け、計測が途中で失敗しても取得済みの分は保存する。壊れたキャッシュは行番号つきで中断する。Dropbox の同期対象に追加し、ワークフローで `--cache-path` を指定
- `src/api/github.ts`, `src/cli/progress.ts`: レート制限の残量（core と search）を取得する `getRateLimit` と、実行の最後（失敗時を含む）に残量を出す `[RateLimit]` ログを追加（Issue #18）。取得に失敗しても計測の成否には影響させず、警告として残す
- `src/cli/record-forecast.ts`, `src/domain/forecast-history.ts`, `src/models/forecast-history.ts`, `scripts/sync-dropbox.ts`, `.github/workflows/observe.yml`: 観測のたびに 3 つの仮説の予想日を `forecast-history.jsonl` へ記録し（観測時刻が同じ予想は二重に記録しない）、基準 PR がマージされたら実際のマージ日を 1 回だけ記録する CLI を追加（Issue #18）。Dropbox の同期対象に加え、ワークフローでは計測結果の保存後に記録して再保存する（予想の記録が失敗しても計測は失われない）。マージ日が記録された基準 PR は、仮説・モデルごとに予想誤差（予想日 − 実際のマージ日）の平均・平均絶対・最後の予想を採点できる
- `scripts/build-pages.ts`: ダッシュボードに「予想の答え合わせ」を追加（Issue #18）。結果が出るまでは記録件数を示し、結果が出たら基準 PR ごとに採点表を表示。予想履歴は公開データとしてコピーしフッターからリンクする。壊れた履歴は空の採点を出さず中断する
- `src/domain/forecast-comparison.ts`: 表示と記録で入力が同じになるよう、スナップショットと履歴から比較の入力を組み立てる `buildForecastSource` を追加（Issue #18）
- `src/domain/forecast-comparison.ts`, `src/models/forecast-comparison.ts`, `src/domain/chart.ts`, `scripts/build-pages.ts`: ダッシュボードの最上部に、マージ時期を 3 つの仮説（① 順位消化＝実質待ち件数が直近の速度で減る、② 更新順＝更新の古い順に処理される、③ 作成順＝通算所要日数が実績どおり）で予想して比較するパネルを追加（Issue #18）。見出しに主な予想日の範囲、今日から予想日までの時間軸（範囲の帯つき）、仮説ごとの前提・現在の進捗（③ は進捗バー）・予想日を示す。範囲の計算は純粋関数 `calculateForecastComparison`、時間軸は `renderTimelineSvg`。単一の日付は出さない（どの仮説が実態に近いかはまだ検証できていないため）
- `src/domain/chart.ts`, `scripts/build-pages.ts`: ダッシュボードに推移チャート（インライン SVG の折れ線）を追加（Issue #18）。「待ち件数の推移」（実質待ち・累積待ち）と、マージ時期の予想の節の「先頭の遅れの推移」。横軸は JST、縦軸の目盛りは 1・2・5 刻みのきりの良い値。観測が 2 件に満たないときは理由を表示。ライト/ダークは CSS 変数で追従し、外部ライブラリは使わない
- `src/domain/forecast.ts`, `src/models/forecast.ts`, `scripts/build-pages.ts`: マージ時期の予想に、通算所要日数ベース（作成順の消化）の第 3 の予想を追加（Issue #18）。基準 PR の起票日に、直近のマージ実績の通算所要日数の中央値・75%点を足して予想日を出す。更新の入れ替わりの影響を受けないため、他の 2 つ（更新の古い順に処理される前提）とのずれから、どちらの前提が実態に近いかを見る手掛かりになる。統計が無い旧スナップショットでは算出不能と表示
- `scripts/build-pages.ts`: ダッシュボードに、移植時に失われていた指標を復元（Issue #18）。日数統計カードに最大値と基準 PR の現在値・位置づけ（中央値までの残り、サンプルの何 % より待っているか）、採用数・除外数とサンプル不足の注記、追い越しの比較（判定付き）、直前のライバル PR（更新からの経過付き）、比較に使ったサンプル一覧（折りたたみ）、真の大底の行を追加。特急レーンは 5 件まで表示。旧スナップショット（新フィールドなし）でも描画できる
- `src/domain/benchmark.ts`: 基準 PR をマージ済みサンプルと見比べる純粋関数を追加（Issue #18）。追い越しの判定（自分より後に作成・成立してマージ済みの件数）、中央値・75%点までの残り日数と「サンプルの何 % より待っているか」の位置づけ、およびその説明文
- `src/cli/progress.ts`: 移植時に出力されなくなっていた旧スクリプトの項目を復元（Issue #18）。直前のライバル PR（起票・更新日時付き）、条件成立後の統計、参考目安、追い越しの比較、サンプル数と除外件数、サンプル一覧。位置づけには「サンプルの何 % より待っているか」を追加し、条件成立後にも目安を出す
- `src/models/progress.ts`: スナップショットに、最大値、取得期間、サンプル数・除外件数、ライバル PR、サンプル一覧、追い越しの比較、位置づけを追加（ダッシュボードの入力。旧スナップショットでも描画できるよう任意扱い）
- `scripts/build-pages.ts`: ダッシュボードに「マージ時期の予想」を追加（Issue #18）。遭難の底の推移（`depths-history.jsonl`）から、定常待ち時間モデルと観測速度モデルの予想日、先頭の遅れ、直近の先頭の推移を、既存の ETA と並列に表示。算出不能のときは理由を表示し、履歴が壊れている場合は中断
- `scripts/build-pages.ts`: 遭難の底（更新が古い順の健康な PR 上位 10 件と更新からの経過）を専用の表として追加し、「指摘なく順番待ちする PR の先頭」として説明（Issue #18）
- `src/domain/forecast.ts`, `src/models/forecast.ts`: 遭難の底（更新が最も古い健康な PR。指摘なく順番待ちをする基準 PR と同種の PR）の推移から基準 PR のマージ時期を予想するモデルを追加（Issue #18）。先頭の遅れが一定とする「定常待ち時間モデル」と、履歴から先頭の進み（日/日）を実測する「観測速度モデル」を並列に算出し、進みが観測できない場合は理由付きで算出不能とする。`depths-history.jsonl` のパースと観測列の抽出も純粋関数として提供
- `src/api/github.ts`, `src/domain/depths.ts`, `src/models/depths.ts`: キュー境界スナップショットの基準 PR 情報に最終更新時刻（`UpdatedAt`）を追加（予想モデルの入力）
- `tsconfig.json`, `package.json`, `.github/workflows/ci.yml`, `lefthook.yml`: strict な型チェック（`tsc --noEmit`、`bun run typecheck`）を導入し、CI と pre-commit に組み込み（Issue #18）
- `src/models/dashboard.ts`, `src/domain/dashboard.ts`: ダッシュボード算出メトリクス（直近24時間の消化速度 Velocity・到着予測 ETA、前回観測比の増減差分 Δ、前線と自 PR の起票日カレンダー距離、実績所要日数パーセンタイル集計）を算出するドメイン純粋関数および型定義を追加（Issue #12）
- `test/domain/dashboard.test.ts`: ダッシュボード算出メトリクスの単体テストを追加
- `scripts/build-pages.ts`: 到着予測 (ETA) & 消化速度カード、前線カレンダー距離カード、マージ実績所要日数（手番・Ready・通算）統計セクション、および直近ログテーブルへの Δ 差分バッジ表示を追加
- `src/cli/generate-summary.ts`, `src/domain/summary.ts`, `src/models/summary.ts`: サマリーダッシュボード生成（`generate-summary` -> `SUMMARY.md`）の TypeScript (Bun) 実装を追加（Issue #7 Phase 3）。キュー状況・Mermaid 構造図・統計比較・境界探索・推移履歴を含む Markdown 生成純粋関数および CLI を配備
- `test/domain/summary.test.ts`, `test/cli/generate-summary.test.ts`: サマリー生成のドメイン純粋関数および CLI 引数・cwd 独立性・データ読み込みの単体テストを追加
- `src/models/progress.ts`, `src/domain/progress.ts`, `src/cli/progress.ts`: 進捗メトリクス計測（`progress-winget`）の TypeScript (Bun) 実装を追加（Issue #7 Phase 2）。ラベル判定（必須・阻害・調査中・パターン除外）、線形補間パーセンタイル計算、タイムラインシミュレーションによる条件成立日時（ReadyAt）特定、および CSV 履歴・JSON スナップショット出力 CLI を配備
- `test/domain/progress.test.ts`, `test/cli/progress.test.ts`: 進捗メトリクス計測のドメイン純粋関数および CLI 引数・cwd 独立性・モック API 実行の単体テストを追加
- `src/api/github.ts`: REST API による PR 詳細取得（`getPullRequestDetails`）、タイムライン取得（`getIssueTimeline`）、および検索詳細取得（`searchIssuesDetailed`）メソッドを追加
- `src/models/depths.ts`, `src/domain/depths.ts`, `src/api/github.ts`, `src/cli/explore-depths.ts`: キュー境界探索（`explore-winget-depths`）の TypeScript (Bun) 実装を追加（Issue #7 Phase 1）。I/O 非依存の純粋関数ドメイン、Bun 標準 fetch による GitHub API クライアント、および JSONL/JSON 永続化 CLI を配備
- `test/domain/depths.test.ts`, `test/api/github.test.ts`, `test/cli/explore-depths.test.ts`: キュー境界探索のドメインロジック、API クライアント、CLI 動作の単体テストを追加
- `test/architecture.test.ts`: `src/domain` および `src/models` の境界違反（外部 I/O 依存、暗黙の環境変数依存、レイヤー逆参照）をホワイトリスト方式で機械的に検知するアーキテクチャ境界テストを追加
- `scripts/lib/dropbox.ts`, `scripts/lib/redact.ts`: 外部依存なしで動作する Dropbox App Folder 連携クライアントおよび機密情報サニタイズ処理
- `scripts/sync-dropbox.ts`: `data/` 配下の観測メトリクス（CSV, JSONL, JSON）と Dropbox App Folder の自動同期スクリプト
- `scripts/build-pages.ts`: 観測データからレスポンシブな Web ダッシュボード（`site/index.html`）を生成する HTML ビルドスクリプト
- ユニットテスト群（`test/dropbox.test.ts`, `test/redact.test.ts`, `test/build-pages.test.ts`, `test/sync-dropbox.test.ts`）

### Changed

- `src/models/depths.ts`, `src/models/forecast.ts`, `src/domain/depths.ts`, `src/domain/forecast.ts`, `src/cli/explore-depths.ts`, `scripts/build-pages.ts`, 関連テスト: 「🧗 優等生の底」と「🌱 初回提出者の底」の抽出条件・役割を分離し、データモデルおよびダッシュボード表示・チャート指標の整合を改善（Issue #74）。
  - `StaleBottom` に 1 コミット限定（`isStaleCandidate`）の GraphQL ページング抽出（`fetchStaleBottom`, `sort:updated-asc`）を導入し、「1 コミット完全放置」の純度を担保
  - `FirstTimerBottom` を起票日時昇順（`sort:created-asc`）へ移行し、`authorAssociation === "NONE"` に加えて `buildAuthorMergedCountQuery` による生涯マージ 0 回検証とページング補完を追加（複数コミット・手直し込みを許容）
  - `DepthsRow` にオプショナルな `CommitCount` を追加し、ダッシュボード「🌱 初回提出者の底」テーブルに「コミット数」列（旧データは `-`）および新説明文・バッジを表示
  - 統合時系列チャートの右軸を「先頭の経過・遅れ（日）」へ整理し、`extractFirstTimerFrontierSamples` が `CreatedAt` を抽出して「🌱 初回提出者の底 起票からの経過」を描画するよう変更
  - `DepthsSnapshot` に観測定義バージョン `DepthsVersion`（`CURRENT_DEPTHS_VERSION = 2`）を導入し、`extractStaleFrontierSamples` / `extractFirstTimerFrontierSamples` による時系列・速度算出から旧定義スナップショットを除外して条件切替による偽速度を防止
- `src/domain/dashboard.ts`, `src/domain/exit-breakdown.ts`, `src/domain/forecast-comparison.ts`, `scripts/build-pages.ts`, 関連テスト: 仮説①（順位消化）および「待ち行列からの離脱の内訳」の基準ルックバック期間（母時間）を 24 時間から 1 週間（168 時間）へ延長し、ダッシュボード UI の期間表記を日数・時間併記（`X.X 日（XXX.X 時間）` / `XXX.X 時間 / X.X 日`）へ更新（Issue #73）。
  - `calculateVelocityMetrics` / `calculateDashboardMetrics` / `calculateExitBreakdown` の既定窓を `168` 時間（`DEFAULT_VELOCITY_WINDOW_HOURS`, `DEFAULT_EXIT_WINDOW_HOURS`）へ引き上げ（168 時間未満の履歴では最古レコードへフォールバック）
  - これに伴い、`forecast-history.jsonl` に記録される `rank-velocity` の予想日も本変更以降の観測から 168 時間窓ベースへ切り替わる
- `src/domain/search-window.ts`, `src/domain/sample-collector.ts`, `src/domain/progress-format.ts`, `src/cli/progress.ts`, `src/models/progress.ts`, `src/api/github.ts`, `test/domain/search-window.test.ts`, `test/domain/sample-collector.test.ts`, `test/domain/progress-format.test.ts`, `test/cli/progress.test.ts`: マージ済み PR 走査方式を、更新日時順ソート下でのマージ日時逆転による未走査候補の欠落を原理的に排除しつつ、1,000 件以内の平常期間は単一窓で最速走査し過密窓のみ時間範囲を二分する「動的二分窓走査方式（Dynamic Bisecting Window Queue）」へ刷新し、`progress.ts` の肥大化した責務を分離・モジュール化（Issue #68 Phase 3）。
  - 更新日時順とマージ日時の逆転による未取得 PR のスキップ欠落を防ぐ動的二分探索窓走査関数 `collectMergedCandidates` を導入。1 ページ内での `fetchLimit` の厳格な遵守および 1,000 件境界の安全な全件取得を保証
  - サンプルの収集・キャッシュ管理・初回提出者判定・詳細取得・累計マージ数照会のオーケストレーションを `src/domain/sample-collector.ts` へ純粋ドメイン関数として分離
  - コンソール出力およびログ整形の責務を `src/domain/progress-format.ts` へ分離
  - `src/cli/progress.ts` のコード行数を約 980 行から 538 行へ大幅にスリム化（約 440 行削減）し、保守性と単体テスト容易性を向上
- `README.md`: マージ済み PR 詳細取得予算 `--fetch-budget` の既定値記載を 100 から 300 へ更新。初回提出者コホートの新仕様（90 日窓、生涯 1 件マージ全体、通算所要日数および Turn Latency 併記）、キュー境界の初回提出者の底、Cloudflare Workers（`observe-trigger`）による定時トリガーおよび Wrangler Secrets 同期スクリプトの記載を最新化（Issue #68）
- `src/cli/progress.ts`, `test/cli/progress.test.ts`: マージ済み PR の詳細（タイムライン・PR詳細）取得予算 `--fetch-budget` の既定値を 100 から 300 へ引き上げ（Issue #66）。90 日間の初回提出者候補および 30 日間の全体枠を合わせても実質 200 件前後であるため、初回実行やキャッシュ移行・再評価を 1 回のワークフロー実行で完了可能にし、保留（deferred）による複数回分割を解消
- `src/domain/first-timer.ts`, `src/domain/progress.ts`, `src/domain/sample-cache.ts`, `src/cli/progress.ts`, `scripts/build-pages.ts`, `test/domain/first-timer.test.ts`, `test/domain/progress.test.ts`, `test/domain/sample-cache.test.ts`, `test/cli/progress.test.ts`, `test/build-pages.test.ts`: 初回提出者コホートにおけるコミット数制限（1 コミット一発通過）を撤廃し、「生涯マージ 1 件の作者全体」をコホート母集団として採用するとともに、通算所要日数と最終コミット後所要日数（Turn Latency）の両指標を集計・表示するよう刷新（Issue #64）。
  - 実データ分析により、初回提出者は CI バリデーションやレビュー指摘による手直し（2〜7 コミット）を経てマージされるのが一般的であり、1 コミット一発通過は極めて稀（90 日間で 3〜4 件のみ）であることが判明
  - `isCandidateEligibleForFirstTimerDetail`, `isFirstTimerSampleCandidate`, `extractSingleHitCandidateLogins` からコミット数制限を撤廃し、非 Draft かつ阻害ラベル履歴のない健康体であれば複数コミットの初回提出者も詳細取得・コホート採用の対象に拡大
  - 旧版キャッシュの自動移行・再評価処理（`shouldReevaluateCachedSample`, `shouldReevaluateSkippedCandidate`）を配備。旧版でコミット数を理由に `IsFirstTimer: false` または `skipped/Reason: not-first-timer-candidate` となっていた既存データを安全に再評価して初回提出者コホートに採用しつつ、タイムライン阻害履歴や期間内重複作者による正当な除外は確実に保持
  - 手直しの有無による所要日数のばらつきを公平に評価・比較できるよう、PR 作成からマージまでの「通算所要日数」に加え、最終コミットからマージまでの「最終コミット後所要日数（Turn Latency）」を集計
  - CLI のベンチマーク出力および GitHub Pages ダッシュボード（Hero カード・実績セクション）において、通算所要日数（P50/P75）と Turn Latency（P50/P75）を併記表示するよう UI を更新
- `src/cli/progress.ts`, `src/domain/first-timer.ts`, `src/api/github.ts`, `src/api/graphql-adapters.ts`, `src/models/sample-cache.ts`, `src/domain/sample-cache.ts`, `test/domain/first-timer.test.ts`, `test/cli/progress.test.ts`, `test/domain/sample-cache.test.ts`: マージ済み PR 探索における Search API 1,000 件制限回避および「初回提出者専用フィルタリング（絞って取る）」による大幅な API 最適化を実施（Issue #62）。
  - `SEARCH_ISSUES_QUERY` の PullRequest ノードに `commits(first: 1) { totalCount }` を追加し、検索一覧取得の時点でコミット数・作者・ドラフト状態・ラベルを軽量メタデータとして一括取得
  - `progress.ts` のマージ済み PR 走査を 14 日単位の日付窓スライス分割走査へ刷新し、単一窓が 1,000 件を超える場合は時間範囲を 1 秒単位まで再帰的に追加分割（bisecting）して漏れなく走査する自己分割処理を追加。1 秒以下でも 1,000 件を超過する極端なマージ集中が発生した場合はサイレントな打ち切りを回避して明示的に例外をスローする安全設計を配備。候補走査上限 `fetchLimit` の既定値を 1,000 から 5,000（上限 10,000）へ拡大
  - 直近 30 日窓（全体実績）は従来通り全体母集団として取得・キャッシュしつつ、31〜90日前（初回提出者専用窓）については 1 コミットでない PR、Draft、阻害ラベル付き PR、同一走査期間内に複数回登場する常連 author を事前除外（`isCandidateEligibleForFirstTimerDetail` / `countCandidateAuthors`）
  - 除外された PR は `Type: "skipped"`, `Reason: "not-first-timer-candidate"` としてサンプルキャッシュに永続化し、次回以降の無駄な再走査を防止。全体集計窓（`lookbackDays`）が拡大された場合は該当 PR のスキップを解除して自動再評価し、全体実績の欠落を防止
  - 走査した全候補における作者出現頻度をキャッシュ済みサンプルの常連判定にも反映し、同作者の別 PR が発見された場合に過去の `IsFirstTimer: true` を確実に `false` へ取り消して永続化
  - フィルターを通過した真の初回候補（数十〜100件程度）のみに詳細（タイムライン・PR詳細・累計マージ数照合）取得を限定することで、リクエスト数を約 97% 削減し、API レート制限（5,000pt/時）および Actions タイムアウト（30分）を回避しながら 90 日分の初回提出者母集団を安全かつ完全に網羅可能に改善
- `.github/workflows/observe.yml`: GitHub Actions 標準の `schedule`（cron）による遅延や間引きを解消するため、定期実行トリガーを Cloudflare Workers の Cron Trigger（`workers/observe-trigger`）からの `workflow_dispatch` 呼び出しへ移行し、ワークフロー内の `schedule:` 定義を廃止（Issue #58）。多重実行防止のための `concurrency`（`cancel-in-progress: false`）は継続して維持
- `package.json`: `typecheck` スクリプトをルートおよび `workers/observe-trigger/` の両方を一括検証するよう更新（Issue #58）
- `src/cli/progress.ts`: `--sample-size`（統計に使う件数、既定 30、上限 100）を `--fetch-budget`（1 回の実行で新規に取得する件数、既定 100、上限 100）へ置き換え、`--cache-path` を追加。キャッシュを使わない場合は、従来どおり取得した件数だけで統計を計算する（Issue #18）
- `src/domain/benchmark.ts`, `scripts/build-pages.ts`: 採用サンプルが数百件になるため、スナップショットのサンプル一覧はマージが新しい順に 30 件までとし、統計・比較は全件で計算する。ダッシュボードの見出しは統計に使った総数、一覧は新しい順の一部であることを示す（Issue #18）
- `scripts/build-pages.ts`: 予想パネルに統合したため、上部の「到着予測 (ETA) & 消化速度」カードと、マージ時期の予想の節の 3 枚のカード（定常待ち時間・観測速度・通算所要日数ベース）を削除。予想の節は「仮説② の根拠」（先頭の遅れのチャートと直近の観測）に改め、予想日は最上部のパネルに一本化（Issue #18）
- `scripts/build-pages.ts`: ダッシュボードの表示を整理（Issue #18）。トリアージキュー構造の図は、前線と基準 PR の間を作成順の累積待ち（起票日の差つき）とし、更新順の順位は基準 PR のノードに示す（従来は更新順の順位が作成順の区間に書かれて食い違って見えた）。「健康的大底」のノードは消化前線と同じ PR になったため統合。追い越しの表から、起票日と実質同じ意味になる PR 番号の 2 行を削除（スナップショットと CLI ログには残す）。統計カードの P50 / P75 / 最大が途中で折り返さないよう調整。favicon を埋め込み 404 を解消
- `scripts/build-pages.ts`: マージ時期の予想の節の「先頭の遅れ」の表を、推移チャートに代わるため直近 10 件から 5 件に縮小（Issue #18）
- `scripts/build-pages.ts`: ダッシュボード上部の到着予測（ETA）に、実質待ち件数（更新順の順位）の変化から算出するため、前にいた PR の更新による順位の入れ替わりを含み、実際の消化より速く出ることがある旨の注記を追加。マージ時期の予想の節に、3 つの予想の前提の違いを説明する注記を追加（Issue #18）
- 同じ形で入力だけが異なるテストを `test.each` に集約（Issue #18）。対象は `test/domain/progress.test.ts`（ラベル判定・パーセンタイル・書式）、`test/domain/dashboard.test.ts`（タイムスタンプ解釈・カレンダー距離・差分バッジ）、`test/redact.test.ts`、`test/dropbox.test.ts`、`test/sync-dropbox.test.ts`（資格情報検証）、`test/cli/progress.test.ts`・`test/cli/explore-depths.test.ts`（引数の拒否）。ケースごとに名前が付き、失敗時に原因の入力が分かる。アサーション数は変わらない（625）。1 件のシナリオを検証するテストは対象外
- `src/cli/args.ts`: 各 CLI に複製されていた引数検証（値の取得・後続フラグの誤消費防止・整数範囲・基準 PR の環境変数解決）と、既定の基準 PR・リポジトリの定数を共通化。`progress` / `explore-depths` / `build-pages` に散在していたハードコードを置換し、`test/cli/args.test.ts` を追加（Issue #18）
- `scripts/build-pages.ts`: `models/` の型（`ProgressSnapshot` / `DepthsSnapshot` / `ProgressHistoryRow`）と `domain` の `parseCsvRows` を再利用するよう変更し、独自の型定義・CSV パーサ・数値整形の重複を削減。数値が空欄の項目を `0` ではなく `-` と表示（Issue #18）
- `src/cli/progress.ts`, `src/domain/progress.ts`, `src/models/progress.ts`, `src/api/github.ts`: 待ち行列の指標を再設計（Issue #18）。消化前線を「直近マージ PR」から「条件を満たす最古の未マージ PR」に変更して単調に進むようにし、実質待ちを「更新順で自 PR より前に並ぶ健康な PR の数」（指摘なく順番待ちをしている PR の待ち順位）に変更。履歴 CSV に算出基準を示す `QueueBasis` 列を追加し、旧定義の行（空欄）との前回比は出力しない
- `src/domain/progress.ts`, `src/domain/depths.ts`: 「健康な PR」の検索条件を `buildHealthyQueryParts` に一本化し、`progress` と `explore-depths` で除外ラベルの定義がずれていた問題を解消
- `src/cli/explore-depths.ts`: 遭難の底（更新が最も古い健康な PR）の取得件数を 3 件から 10 件に拡張
- `README.md`: 累積待ち件数の定義を実装（検索ヒット件数）に合わせて修正し、`progress` / `explore-depths` の主なオプション、基準 PR が観測対象外のときの挙動、前提 Bun のバージョン指針（`.bun-version`）、`data/` ディレクトリの位置づけを追記（Issue #18）
- `scripts/build-pages.ts`: 「手番所要日数」の説明を実装（最新コミット→マージ）に合わせて修正（Issue #18）
- `src/domain/progress.ts`, `scripts/lib/dropbox.ts`: パーセンタイル算出方式の注記（R-7）と Dropbox 保存先パスのコメントを実装に合わせて修正（Issue #18）
- `renovate.json`, `.gitattributes`: PowerShell 退役後も残っていた PowerShell 用のプリセットと `*.ps1` の改行設定を削除（Issue #18）
- `.github/workflows/observe.yml`: 定期メトリクス収集ステップを PowerShell (`pwsh`) から Bun / TypeScript スクリプト（`src/cli/progress.ts`, `src/cli/explore-depths.ts`, `src/cli/generate-summary.ts`）のネイティブ実行へ刷新し、外部プロセス依存を完全排除
- `README.md`: PowerShell スクリプトから Bun / TypeScript CLI コマンド（`bun run progress`, `bun run explore:depths`, `bun run summary`）への案内へ更新
- `scripts/lib/dropbox.ts`: Dropbox アプリフォルダー内の二重階層を解消するため、保存先プレフィックス `DROPBOX_ROOT` を `/winget-observatory/` から `/data/` へ変更。移行互換用として旧プレフィックス `LEGACY_DROPBOX_ROOT`（`/winget-observatory/`）の読み取りを許容
- `scripts/sync-dropbox.ts`: 新パス `/data/` にファイルが存在しない場合に旧パス `/winget-observatory/` から履歴データを自動取得・引き継ぐフォールバック機能（`downloadMetricsFiles`）を追加し、手動移行作業不要のシームレスな移行を保証
- `.github/workflows/observe.yml`: `main` 直 push を全廃し、Dropbox への生データ保存および `actions/deploy-pages` による GitHub Pages 直接デプロイへ刷新（ブランチ保護ルールを完全遵守）
- `.github/workflows/ci.yml`: `bun test` による TypeScript ユニットテストステップを追加
- `package.json`: `test`, `build:pages`, `sync:dropbox` スクリプトを追加
- `README.md`: Dropbox 連携および GitHub Pages による自動化運用に関するドキュメントを更新

### Fixed

- `src/api/github.ts`, `test/api/github.test.ts`: GitHub GraphQL API において HTTP 200 応答だが空文字・空白のみ・HTML エラー画面・不完全構文等で JSON パースに失敗した場合に、一時的通信エラーとして指数バックオフ付きで自動リトライするよう耐障害性を強化（Issue #68）。ロードバランサーやプロキシの一時的な瞬断（空ボディ返却）によるワークフロー中断を解消
- `src/domain/depths.ts`, `src/models/depths.ts`, `src/cli/explore-depths.ts`, `src/domain/forecast.ts`, `test/domain/depths.test.ts`, `test/cli/explore-depths.test.ts`: `explore-depths` の「初回提出者の底（First-Timer Bottom）」判定（`isFirstTimerCandidate`）に残存していた 1 コミット制限を撤廃し、PR #65（初回提出者コホートのコミット数制限撤廃）と仕様を整合（Issue #68）。手直しコミットを経た健康な初回提出者のオープン PR も正しく順番待ち先頭として反映されるよう修正
- `.github/workflows/observe.yml`: GitHub Actions ワークフローにおいて、`progress` 実行と `explore-depths` 実行をステップ分離し、`progress` 完了直後にサンプルキャッシュ（`data/merged-samples.jsonl` 等）を Dropbox へ即座に書き戻すステップを追加（Issue #56）。さらに後続の Dropbox 保存ステップに `if: always()` を付与し、後続処理の失敗時にもバックフィル済みキャッシュの消失を防ぐよう耐障害性を強化
- `src/cli/explore-depths.ts`: 初回提出者の底（First-Timer Bottom）の GraphQL クエリ走査において、固定件数による候補取りこぼしを防ぐためページネーション（`pageInfo`）を導入し、採用件数（10件）または検索結果の終端まで走査するよう修正。走査上限に達して未走査の PR が残る場合は候補なしと誤認させず例外で中断し、GraphQL 通信・認証エラーの握りつぶしも撤廃して不完全なデータの保存を防止
- `src/domain/dashboard.ts`, `scripts/build-pages.ts`: ダッシュボードの履歴処理を `selectComparableHistory` に切り出して是正（Issue #18）。基準 PR が異なる行、待ち件数の算出基準（`QueueBasis`）が現行と異なる旧定義の行を速度・前回比・推移表から除外し、数値が空欄の行を `0` 件として扱って速度や ETA を歪めていた問題を解消。ラベル表記も「実質待ち件数（更新順の順位）」「作成順の累積」に修正
- `scripts/build-pages.ts`: 進捗・境界スナップショットおよび履歴 CSV の読み込み失敗を `console.warn` で握りつぶして空のダッシュボードを公開していた問題を修正し、ファイルパス付きで中断（exit 1）するよう変更（Issue #18）
- `src/cli/explore-depths.ts`: 基準 PR の取得失敗時に基準 PR 無しのスナップショットを履歴 JSONL へ追記して続行していた問題を修正し、中断するよう変更。エントリポイントの引数エラーも他 CLI と同じ書式で報告（Issue #18）
- `src/cli/progress.ts`, `src/domain/progress.ts`, `src/models/progress.ts`: 履歴 CSV の読み込み失敗とマージ済みサンプル計測の失敗（`failed++` で黙殺していた）を PR 番号・パス付きで中断するよう変更し、常に誤解を招いていた `failedCount` を廃止。基準 PR が観測対象外で記録がスキップされた場合は Actions の warning を出力（Issue #18）
- `scripts/sync-dropbox.ts`: `--direction` の値欠落・未指定が暗黙の upload になる問題と、未知引数が無視される問題を修正し、厳格に拒否するよう変更（Issue #18）
- `src/cli/progress.ts`: 複数コミットの PR で最新コミット表示の区切り文字のハイフンが二重になる問題を修正し、回帰テストを追加（Issue #18）
- `src/domain/progress.ts`: `formatDateTimeWithDay` が `getTimezoneOffset` とローカル時刻の getter を併用しており実行環境のタイムゾーンに依存していたため、`getUTC*` ベースに統一し、日跨ぎ・別タイムゾーンのテストを追加（Issue #18）
- `test/cli/progress.test.ts`: `process.env` オブジェクト自体を置換していた復元処理を、変更したキーのみの復元に修正（Issue #18）
- `src/api/github.ts`: `GitHubApiClientOptions.fetch` を `typeof fetch` から呼び出しシグネチャのみの `FetchLike` へ変更し、モック注入時の型エラー（`preconnect` 欠落）を解消。タイムライン取得ループの暗黙 any を明示的な型注釈で解消（Issue #18）
- `bun.lock`: `package.json` と食い違っていた `@biomejs/biome` の specifier を再生成で整合（Issue #18）
- `package.json`: `lint` スクリプトが `--write` でファイルを書き換えていたため検査のみに変更（修正は `check:fix`）（Issue #18）
- `.github/workflows/ci.yml`, `observe.yml`, `prepare-release.yml`: ジョブに `timeout-minutes` を設定し、API 待ちなどによる無制限のハングを防止（Issue #18）
- `README.md`: Dropbox 保存先パス（`/data/`）、前提ツール（PowerShell 依存削除）、ロードマップ（Pages ダッシュボード完了）、および定期観測ダッシュボードの閲覧案内を最新実装に合わせて更新し、Codecov バッジを追加（Issue #16）
- `.github/workflows/observe.yml`: 定期観測ワークフローに防御的な `bun install --frozen-lockfile` ステップを追加し、将来の依存追加時の潜在リスクを排除（Issue #16）
- `.github/workflows/ci.yml`: `id-token: write` パーミッションおよび `codecov/codecov-action` ステップを追加し、GitHub Actions の OIDC 認証（トークンレス）を用いた Codecov へのカバレッジ自動送信を有効化（Issue #14）
- `package.json`, `.gitignore`: カバレッジ計測コマンド `test:coverage`（`bun test --coverage --coverage-reporter=lcov`）を追加し、出力先 `coverage/` を git 除外対象に設定
- `src/cli/generate-summary.ts`: 観測データ（JSON / CSV）の読み込み・パース失敗時に例外を握りつぶさずファイルパス付きでエラーを伝播させて非ゼロ終了するよう修正
- `src/domain/summary.ts`: PR タイトルに含まれる二重引用符を Mermaid 用にエスケープ（`#quot;`）し、特殊文字による構文破損を防止
- `test/cli/progress.test.ts`: 保存先解決テストで Windows 絶対パスを固定していた問題を解消し、OS 非依存のパス検証に修正
- `src/domain/progress.ts`, `src/models/progress.ts`, `scripts/build-pages.ts`: 進捗スナップショット JSON のキーを既存仕様（PascalCase）に統一し、ダッシュボード側でも大文字・小文字双方に対応する正規化処理と結合テストを追加
- `src/cli/progress.ts`, `src/api/github.ts`: マージ済み候補の検索を 100 件で打ち切らず、`fetchLimit`（既定 1000 件）まで複数ページを自動走査するページネーションを追加
- `src/api/github.ts`: PR コミット一覧取得失敗時に例外を空配列へ握りつぶさず、`GitHubApiError` を正しくスローして誤った計測値の保存を防止するよう修正
- `src/cli/explore-depths.ts`: 既定のデータ保存先が実行時 cwd 依存になっていた問題を解消し、エントリポイント位置からリポジトリルートの `data/` を起点に解決するよう修正
- `src/cli/explore-depths.ts`: `--target-pr` の NaN や負数の許容、値の欠落、後続フラグの誤消費、および未知の引数を厳格に拒否するバリデーションを追加
- `scripts/build-pages.ts`: キュー境界探索の遭難・放置の底の参照キーを `StrandedCandidates` から出力契約である `StaleBottom` へ修正し、ダッシュボード HTML への表示欠落を解消
- `.github/workflows/observe.yml`: 定期観測時の Dropbox 同期ステップから `--allow-skip` を撤廃し、資格情報未設定時に永続化をスキップして Pages 公開へ進まないよう非ゼロ終了を保証

### Removed

- `scripts/compare-rest-graphql.ts`, `scripts/rest-client.ts`, `src/domain/compare-api.ts`, `src/models/api-compare.ts`, `test/scripts/compare-rest-graphql.test.ts`, `test/scripts/rest-client.test.ts`, `test/domain/compare-api.test.ts`, `package.json`: GraphQL 一本化（Phase 4 / #53）完了により役目を終えた REST vs GraphQL 比較検証用スクリプト群、REST クライアント、ドメイン比較モジュール、および関連テスト（計 7 ファイル、約 2,800 行）を全廃（Issue #68）。リポジトリを軽量化し、保守コストおよびテスト実行時間を削減
- `scripts/sync-dropbox.ts`, `scripts/lib/dropbox.ts`: 旧 Dropbox パス `/winget-observatory/` へのフォールバック取得（`downloadMetricsFiles`）、`LEGACY_DROPBOX_ROOT`、`DownloadSummary.fallback`、`assertSafePath` の旧プレフィックス許容を削除（Issue #18）。履歴は `/data/` へ統合済みで、旧フォルダー自体も削除したため、`/data/` に無いファイルは旧パスを探さずスキップする。読み書きできるのは `/data/` 配下だけになる
- `data/` 配下の旧スナップショット（`progress-history.csv`、`depths-history.jsonl`、`latest-*.json`）の git 追跡を廃止し、`.gitignore` に追加（Issue #18）。観測データの正は Dropbox に一本化済みで、旧運用（main への自動コミット）時点の値は更新されないまま誤解を招いていた。削除前に Dropbox `/data/` へ全行が含まれることを確認し、旧フォルダー（`/winget-observatory/`）にだけ存在した履歴 CSV 1 行・境界探索 JSONL 1 行を `/data/` へ統合済み。git 履歴からは削除しない
- 未使用・互換目的のコードを削除（Issue #18）: `progress` の `--queue-limit`（パース・検証のみで未使用）、`simulateReadySince` の `isFinalValidation` / `currentLabels`、`migrateCsvRecord`（内部の `toHistoryRow` へ）、`PercentileStats`、`build-pages.ts` の camelCase キー互換正規化と `StrandedCandidates` 互換
- `src/cli/generate-summary.ts`, `src/domain/summary.ts`, `src/models/summary.ts`, 対応するテスト、`SUMMARY.md`、`package.json` の `summary` スクリプト、`observe.yml` の生成ステップ、README の該当節: サマリー（`SUMMARY.md`）生成機能を廃止。cron では生成物がコミットも公開もされず捨てられており、フッターの「定期更新」も事実と異なっていたため、Issue #7 の合意どおり人間向けの閲覧先を GitHub Pages に一本化（Issue #18）
- レガシーな PowerShell 計測スクリプト群（`scripts/progress-winget.ps1`, `scripts/explore-winget-depths.ps1`, `scripts/generate-summary.ps1`, `scripts/check-syntax.ps1`）および PowerShell テスト群（`tests/*.ps1`）を TypeScript 化に伴い完全退役
- `.github/workflows/ci.yml` および `lefthook.yml` から PowerShell 構文検査と PSScriptAnalyzer 検査ステップを退役（Biome & TypeScript Tests に一本化）

## [0.1.0] - 2026-11-06

### Changed

- `package.json` の初期バージョンを `0.0.0` に設定（`release-automate` による `0.1.0` リリース準備 PR 作成時のバージョンバンプ契約に対応）

### Fixed

- `scripts/explore-winget-depths.ps1`, `scripts/progress-winget.ps1`, `scripts/generate-summary.ps1` において、`ToLocalTime()` 依存による実行環境（GitHub Actions 等の UTC ランナー）での JST 日時ズレを解消し、`ToOffset([TimeSpan]::FromHours(9))` による明示的な JST 変換に統一
- 観測データ保存（CSV, JSON, JSONL）失敗時に例外を握りつぶさずコンテキスト付きで再 throw してプロセスを非ゼロ終了するよう修正
- `CHANGELOG.md` 末尾に `[Unreleased]` 比較リンク定義を追加し、`release-automate` による版確定処理の正規表現契約を満たすよう対応

### Added

- `microsoft/winget-pkgs` のレビュートリアージ・キュー境界・消化速度を定点観測する PowerShell スクリプト群を追加
  - `scripts/progress-winget.ps1`: PR 待機時間、消化前線、待ち件数、過去 30 日間マージ実績サンプル（中央値・P90）の集計・推移記録
  - `scripts/explore-winget-depths.ps1`: 健康的な大底、真の大底、遭難・放置の底、特急レーンのキュー境界探索
  - `scripts/generate-summary.ps1`: 観測データを人が見て一目で把握できるまとめダッシュボード（`SUMMARY.md`）の自動生成
- スクリプトのパラメータ柔軟化と環境変数対応（`WINGET_TARGET_PR`, `WINGET_REPOSITORY`, `WINGET_LOG_PATH`, `WINGET_SNAPSHOT_PATH`, `WINGET_DEPTHS_HISTORY_PATH`）
- キュー境界探索の時系列 JSONL 蓄積（`data/depths-history.jsonl`）および最新スナップショット（`data/latest-progress.json`, `data/latest-depths.json`）の保存機能
- 過去の推移履歴（`data/progress-history.csv`）の初期配置
- GitHub Actions ワークフローの追加
  - 定期観測ワークフロー（`.github/workflows/observe.yml`）: cron（4時間おき）による自動計測、JSONL/CSV 追記および `SUMMARY.md` の自動コミット・push
  - CI ワークフロー（`.github/workflows/ci.yml`）: Biome による lint/format 検査および PSScriptAnalyzer / pwsh による構文検査
  - リリース自動化ワークフロー（`.github/workflows/prepare-release.yml`, `.github/workflows/release.yml`）: release-automate によるリリース PR 作成と GitHub Release 自動公開
- プロジェクト基盤の整備
  - MIT ライセンス（`LICENSE`）
  - Biome 2.x および Lefthook の pre-commit 構成
  - Renovate 設定（`renovate.json`）
  - リポジトリドキュメント（`README.md`）

[Unreleased]: https://github.com/scottlz0310/winget-observatory/compare/v0.20.0...HEAD
[0.20.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/scottlz0310/winget-observatory/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/scottlz0310/winget-observatory/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/scottlz0310/winget-observatory/releases/tag/v0.1.0
