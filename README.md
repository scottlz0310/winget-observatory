# winget-observatory

[![CI](https://github.com/scottlz0310/winget-observatory/actions/workflows/ci.yml/badge.svg)](https://github.com/scottlz0310/winget-observatory/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/scottlz0310/winget-observatory/graph/badge.svg)](https://codecov.io/gh/scottlz0310/winget-observatory)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

巨大 OSS [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs) のレビュートリアージ・キュー境界・消化速度を定点観測（Observatory）し、メトリクスを自動蓄積・分析するためのツールキットです。

---

## 概要

`microsoft/winget-pkgs` は毎日膨大なパッケージ登録・更新 PR が寄せられる超巨大リポジトリです。CI 正常通過後のレビュートリアージは FIFO（先入れ先出し）を基本としていますが、以下の要因により見かけの待機日数と実際の消化順序には大きな乖離が生じます。

- **健康的大底の停滞**: 過去の古い PR で要対応ラベルが付いたまま、あるいは再確認待ちで残存しているバックログ
- **キューの健全性境界**: CI 通過・エラーなしの「健康的な PR」と、保留中・調査中 PR の混在
- **特急レーン・追い越し**: 新規 PR が先にレビュー・マージされる現象

`winget-observatory` は、自分の PR やキュー全体の消化状況を定量的に観測・記録し、推移ログを自動蓄積します。

---

## 主なツール (TypeScript / Bun)

### 1. `src/cli/progress.ts`（進捗メトリクス計測）

指定した PR またはキュー全体の待機時間、健康的大底（最古健康 PR）、待ち件数、過去 30 日間のマージ実績サンプル（中央値・P75）を算出・記録します。

```bash
# デフォルト（環境変数または既定PR）で実行
bun run progress

# PR番号を指定して実行
bun run progress --target-pr 464302

# 出力先を指定
bun run progress --target-pr 464302 --log-path "data/progress-history.csv" --snapshot-path "data/latest-progress.json"
```

**主なオプション:** `--target-pr` / `--repository`（別名 `--repo`）/ `--lookback-days`（全体実績の集計窓、既定 30 日）/ `--first-timer-lookback-days`（初回提出者コホートの集計窓、既定 90 日）/ `--fetch-budget`（既定 300、1 回の実行で新規に取得するマージ済み PR の上限）/ `--fetch-limit`（既定 5000）/ `--metadata-refresh-budget`（既定 100、軽量 GraphQL alias バッチで中間世代キャッシュを段階補完する上限、`0` で無効）/ `--cache-retention-days`（既定 120、サンプルキャッシュの保持日数 TTL、`0` で無効）/ `--log-path` / `--snapshot-path` / `--cache-path`（マージ済みサンプルのキャッシュ。省略時はキャッシュを使わず、取得予算の件数だけで統計を計算）/ `--as-json`（スナップショットを標準出力へ）/ `--no-log`（履歴 CSV **と** スナップショットの保存を行わない）

**マージ済みサンプルのキャッシュと自己修復パイプライン:** マージ済み PR の履歴（起票・コミット・条件成立・マージの時刻）は後から変わらないため、`--cache-path`（定期実行では `data/merged-samples.jsonl`）に計測結果を保存して再利用します。全体実績は直近のキュー消化速度を反映する 30 日窓（`--lookback-days`）、サンプル数が希少な初回提出者コホートは統計の安定性を高める 90 日窓（`--first-timer-lookback-days`）で独立してフィルタ・集計するハイブリッド構成を採用しています。キャッシュは実行のたびに TTL 超過（既定 120 日超）と走査完了時の検索候補外旧版を自動整理し、タイムライン再計算不要な中間世代（`v5` 等）も 50 件/クエリの軽量 GraphQL alias バッチで `--metadata-refresh-budget` 件ずつ最新バージョンへ自動ロールアウトします。初回提出者コホート（生涯マージ 1 件の単発提出者全体、特権ロール/Bot 除く）はコミット数制限を撤廃しており、手直しを経た PR も含めて通算所要日数（Total）と最終コミット後所要日数（Turn Latency）の両指標を集計・表示します。探索・キャッシュ蓄積は大きい方の窓（90 日）を基準に行われるため、API 消費を最小限に抑えつつ十分なサンプル数を確保できます。1 回の実行で新たに取得するのは、新しくマージされた PR と、未取得の古い PR を新しい順に `--fetch-budget` 件までです。条件不成立で除外した PR も記録し、再取得しません。キャッシュが壊れているときは、統計を歪めないよう中断します。実行の最後に、GraphQL レート制限の残量（通常 1 時間あたり 5,000 pt、Actions の `GITHUB_TOKEN` は 1,000 pt）を `[RateLimit]` として出力します。

基準 PR が観測対象外（クローズ済み・Draft・必須ラベル不足・阻害ラベルあり）の場合は、履歴もスナップショットも記録せずに終了します（GitHub Actions 上では warning を出力）。

**計測項目:**

- **健康的大底**: 健康的な未マージ PR の中で最も古い PR 番号と起票日
- **実質待ち件数**: 更新順で対象 PR より前に並ぶ健康的な未マージ PR の件数（指摘なく順番待ちを続ける PR の待ち順位。更新があった PR は順位が後ろへ動く）
- **累積待ち件数**: 作成順で対象 PR より前に起票された、`New-Package` ラベル付きで Draft ではない全オープン PR の総数（阻害ラベル・CI 状態は問わず、過去の滞留分を含む全期間。全件を取得して数える）。winget-pkgs のトリアージは作成順（oldest first）で処理されるため、ダッシュボードの待ち件数 KPI カードと上部サマリーはこの値（前回比つき）を主表示し、実質待ち件数（更新順の順位）はサブ表示とする
- **通算待機日数 (Total)** / **レビュー待ち時間 (Turn)** / **条件成立後待機 (Ready)**
- **初回提出者コホート実績**: 過去 90 日間の純粋な初回提出者（生涯マージ 1 件）における通算所要日数および Turn Latency（最終コミット後所要日数）の中央値・75%点
- **マージ実績との比較**: 過去サンプルの中央値（Median）・75%点（P75）・最大との比較。基準 PR の待機が実績の中でどこに位置するか（中央値までの残り、サンプルの何 % より待っているか）も出力
- **追い越しの比較**: 採用サンプルのうち、基準 PR より後に作成・成立してマージされた件数と、古い PR から順に消化されているかの判定（初回提出者による追い越しの分離集計を含む）
- **直前のライバル PR**: 作成順で基準 PR の直前に並ぶ健康的な未マージ PR（最大 5 件、起票・更新日時付き）
- **比較に使ったサンプル**: 採用数・除外数と、サンプル一覧（コミット数・各待機日数・マージ日時）

### 2. `src/cli/explore-depths.ts`（キュー境界探索）

現在のキューの各「底（境界）」を立体的にスキャンします。

```bash
# キュー境界を探索
bun run explore:depths

# JSON 出力でスナップショット保存
bun run explore:depths --output-path "data/latest-depths.json"
```

**主なオプション:** `--target-pr` / `--repository` / `--output-path` / `--history-path` / `--as-json` / `--no-history`（JSONL 追記なし）/ `--no-target-pr`（基準 PR なしの全体観測）

基準 PR の取得に失敗した場合は、基準 PR 無しのデータを履歴へ残さないよう中断します。基準 PR なしで実行したいときは `--no-target-pr` を明示してください。

**スキャン境界（2×2 待機ライン体系・起票日時古い順統一）:**

- **① メンテナ初動（初回人間アクション）**
  - **初動前線（主戦場ライン / First-Review Frontier）**: 直近 7 日間に初めて人間介入が入った PR コホート（Open + Merged）の起票日時中央値（全体・初回提出者のみ一括切替）
  - **偏りのガード**: 初回提出者の P50 が全提出者より 7 日を超えて新しい場合、任意 PR 照会と予測には全提出者の値を使う
  - **人間介入の判定対象**: [`doc/Moderation.md`](https://github.com/microsoft/winget-pkgs/blob/master/doc/Moderation.md) の現役モデレーター（Administrators + Community Moderators、観測ごとに動的取得）または `MEMBER` / `OWNER` / `COLLABORATOR` によるレビュー・手動コメントのみ。一般ユーザーのコメント・レビューは介入とみなさない。`[Policy] CLA Signed` / `[Policy] Reset Feedback` だけの事務コマンドコメントも数えない（取得失敗・抽出異常時は、`microsoft/winget-pkgs` なら内蔵名簿へ、それ以外のリポジトリでは名簿なし＝`authorAssociation` のみの判定へ切り替え、警告ログを出力。他人のコメントを編集した第三者は編集に書き込み権限が必要なため権限者として扱う）
  - **初動正常底（未レビュー最古 / Unreviewed Frontier）**: メンテナ／モデレーターによるレビュー・手動コメントがいずれも無い完全未着手キューの先頭（複数コミット込み・起票日時順 TOP 30。未編集の自動コメント・CI 再実行コマンド単体・アサインのみは未着手扱い）
- **② 最終マージ（FIFO 完了）**
  - **マージ前線（直近マージ実績 / Recent Merged）**: `progress.Samples` に基づく直近マージ採用サンプルの通算所要日数中央値・起票日時中央値および最新マージ一覧（全体・初回提出者のみ一括切替）
  - **マージ正常底（健康的大底 / Healthy Bottom）**: 手直しコミット込みで CI・検証通過済みの最古健康 PR（起票日時順 TOP 30。初回提出者限定 `FirstTimerBottom` とトグル切替可能）
  - **検索の欠落確認**: 健康的大底を、検索を使わない PR 一覧の古い側 30 件と突き合わせる。検索に出ない健康な PR は警告し、`SearchCrossCheck` に記録する（更新から 30 分以内の PR は検索への反映待ちとして分ける。確認できなかった場合は `Status` が `failed` / `truncated` になる）
- **例外・特殊境界**
  - **真の大底 (Absolute Bottom)**: 状態やエラーを問わず、未クローズの New-Package で最も古い PR
  - **特急レーン・追い越し (Express Lane)**: 基準 PR 起票日以降に起票され、すでにマージされた PR

### 3. `src/cli/collect-review-feedback.ts`（初回提出 PR 差し戻し指摘クローラー）

`New package:` で始まる初回提出 PR から、差し戻し履歴（`Needs-Author-Feedback` / `Changes-Requested` ラベル履歴、または人間による `CHANGES_REQUESTED` レビュー）を持つ PR の指摘コメント・インラインレビューコメント・作成者修正返信・`.installer.yaml` 種別を GraphQL のみで収集・自動分類し、LLM 読込・ナレッジ化向けの JSONL コーパスと Markdown レポートを生成します（GitHub Pages ダッシュボードには掲載せず、独立ワークフロー [.github/workflows/collect-feedback.yml](.github/workflows/collect-feedback.yml) および `scripts/sync-dropbox.ts --scope feedback` で Dropbox `/data/` へ蓄積します）。

```bash
# 直近 90 日のマージ済み初回提出 PR から差し戻し指摘を収集（増分キャッシュ対応）
bun run collect:feedback

# ポータブル配布形式のみを既存キャッシュから再集計（API 呼び出し 0 回）
bun run collect:feedback --fetch-budget 0 --portable-only

# 未マージ（OPEN）および放棄クローズ（CLOSED）も含めて収集
bun run collect:feedback --states merged,open,closed --lookback-days 60
```

**主なオプション:** `--repo` / `--repository` / `--lookback-days`（既定 90）/ `--states`（`merged` / `open` / `closed` のカンマ区切り、既定 `merged`）/ `--fetch-budget`（既定 200、`0` でキャッシュ再集計のみ）/ `--fetch-limit`（既定 2000）/ `--reclassify`（API ゼロで既存コーパスを最新ルールへ再分類）/ `--report-since` / `--report-until`（レポートの集計期間。UTC の `YYYY-MM-DD`、両端を含み、`MERGED` は `mergedAt`、それ以外は `updatedAt` で絞る。コーパスは全件保持）/ `--report-by`（既定 `pr`。`comment` は指摘コメントの投稿日で絞り、期間外の指摘を分類と件数から除く。集計期間の指定が必要）/ `--blocking-only`（非ブロッキング助言のみの PR を除外）/ `--installer-type` / `--nested-installer-type` / `--portable-only` / `--privileged-only`（`MEMBER`・`COLLABORATOR`・`OWNER` のみ限定）/ `--first-timer-only` / `--output-path`（既定 `data/review-feedback.jsonl`）/ `--report-path`（既定 `data/review-feedback-report.md`）/ `--no-report` / `--no-write` / `--as-json`

**収集コーパスに基づく初回提出ガイド・テンプレート:**

- [docs/winget-pkgs-submission-guide.md](docs/winget-pkgs-submission-guide.md) — 90 日窓 3,603 件（`MERGED` 1,462 + `CLOSED` 2,141）の分析に基づく配布形式 × アプリ種別チェックリスト・実 PR 事例付き実践ガイド
- [docs/templates/winget-pkgs-pr-template.md](docs/templates/winget-pkgs-pr-template.md) — メンテナとの質問往復ゼロを狙う「先回り PR 本文テンプレート」（CLI 引数なし終了コード、通信・プライバシー開示、ビルド来歴・署名、Policy-Test 誤検知事前説明）

### 4. `@scottlz0310/winget-verify-gate`（`microsoft/winget-pkgs` 提出前関門 CLI & MCP サーバー）

`packages/verify-gate/` で提供するローカル `stdio` CLI 核 ＋ `io.modelcontextprotocol/skills`（SEP-2640）対応 STDIO MCP サーバーです。マニフェスト静的検証・URL/SHA-256 検証・PE バイナリ（`VCRUNTIME140.dll` 等）診断・Windows Sandbox 検証テンプレート生成＆ARP/CLI 実測突き合わせを単体パッケージで実行できます（詳細は [packages/verify-gate/README.md](packages/verify-gate/README.md) 参照）。

#### 導入方法（Bun / pnpm / Node.js / 単体バイナリ）

| 環境           | 即時実行                                         | MCP 設定（`command` / `args`）                                  |
| -------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| Bun            | `bunx --bun @scottlz0310/winget-verify-gate ...` | `"bunx"`, `["--bun", "@scottlz0310/winget-verify-gate", "mcp"]` |
| pnpm           | `pnpm dlx @scottlz0310/winget-verify-gate ...`   | `"pnpm"`, `["dlx", "@scottlz0310/winget-verify-gate", "mcp"]`   |
| Node.js (npx)  | `npx -y @scottlz0310/winget-verify-gate ...`     | `"npx"`, `["-y", "@scottlz0310/winget-verify-gate", "mcp"]`     |
| ランタイム不要 | `winget-verify-gate-windows-x64.exe ...`         | `"C:\\Tools\\winget-verify-gate-windows-x64.exe"`, `["mcp"]`    |

- 配布バンドルの shebang は Node.js / Bun 両対応のため `#!/usr/bin/env node` です。Node.js 未導入の Bun 環境では `--bun` をパッケージ名より前に指定してください。
- 単体バイナリは [Releases](https://github.com/scottlz0310/winget-observatory/releases) から `windows-x64.exe` / `windows-arm64.exe` / `linux-x64` / `darwin-arm64` と `SHA256SUMS.txt` を取得できます。本リポジトリ内からは `bun run verify:gate ...` でも実行できます。

#### MCP サーバー登録例（STDIO + Skills over MCP）

```json
{
  "mcpServers": {
    "winget-verify-gate": {
      "command": "bunx",
      "args": ["--bun", "@scottlz0310/winget-verify-gate", "mcp"]
    }
  }
}
```

- 環境に応じて上表の `command` / `args` へ差し替えてください。
- `io.modelcontextprotocol/skills` 非対応の AI クライアント向けには、同梱スキル・ガイド・PR テンプレートを書き出すフォールバックコマンドを用意しています:

  ```bash
  winget-verify-gate skill export --out ./.agent/skills
  ```

#### 主な CLI コマンド

以下ではコマンド名を `winget-verify-gate` と表記します（未インストールの場合は上表の `bunx --bun` / `pnpm dlx` / `npx -y` / 単体バイナリへ読み替えてください）。

```bash
# マニフェスト診断（--verify-sha256 で実ダウンロード照合、--binary で PE 解析併用）
winget-verify-gate check <manifest-dir> [--binary <path>] [--sandbox-result <path>] [--verify-sha256] [--json]

# PE バイナリ単体検査（アーキテクチャ / 未同梱 CRT DLL / Authenticode 署名）
winget-verify-gate binary <pe-path> [--arch x64|x86|arm64] [--json]

# Windows Sandbox 検証一式（.wsb / WinGet 自動導入 / 4ハイブ ARP ダンプ / CLI 実測）生成と評価
winget-verify-gate sandbox prepare <manifest-dir> --out <dir>
winget-verify-gate sandbox eval <manifest-dir> --result <sandbox-result.json> [--json]
```

---

## データ蓄積と自動化（GitHub Actions / Dropbox / GitHub Pages / Cloudflare Workers）

GitHub Actions ワークフロー（[.github/workflows/observe.yml](.github/workflows/observe.yml)）により、4時間おきに自動でメトリクスを収集・公開します。

- **Cloudflare Workers による定時トリガー (`workers/observe-trigger`)**:
  - GitHub Actions 標準の cron トリガーに生じる遅延やスキップを排除するため、Cloudflare Workers の Scheduled Event（4 時間おき）から GitHub App の Installation Token を動的生成し、`observe.yml` を `workflow_dispatch` で定刻起動します。
- **GitHub Pages によるダッシュボード公開**:
  - `scripts/build-pages.ts` により生成された HTML ダッシュボードが GitHub Pages へ直接デプロイされます。
  - `actions/deploy-pages` を使用するため、Git コミットや `gh-pages` ブランチの作成を行わずクリーンに公開されます。
  - 最新のダッシュボードと推移データは <https://scottlz0310.github.io/winget-observatory/> で公開されます（人間が読む場所は Pages に一本化しており、リポジトリ内に生成物のドキュメントは置きません）。
  - キュー境界の履歴は観測月（UTC）ごとの `data/depths-history-YYYY-MM.jsonl` に追記します（分割前の `depths-history.jsonl` も読み込みます）。正本は Dropbox にあり、容量が大きいため Pages では公開しません。
  - 観測定義の版が異なるため推移チャートに出せない過去区間は、手動ワークフロー `backfill-frontiers.yml`（`src/cli/backfill-frontiers.ts`）で現行定義に合わせて再構成できます。結果は観測履歴とは別の `data/depths-backfill.jsonl` に保存し、チャートには初動前線だけを、実測より前の区間に破線で描きます（健康的大底・初回提出者の底は、実測と再構成の定義の差が大きいため描きません）。実測がある期間との誤差は `data/depths-backfill-report.md` で確認してください。再構成は現在の PR データ（コメント本文、作者の関係、モデレーター名簿）に基づくため、当時の値と一致しないことがあります。底の候補として調べた PR のうち timeline が 2,000 件を超えるものはレポートに出し、10,000 件を超える PR は、読めた最後のラベル変更より後の時刻を判定不能として底の候補から外します。
  - ダッシュボード最下部のフッターに、本リポジトリ・生成時のバージョン（リリースページ）・`CHANGELOG.md`（未リリース分を含む変更履歴）へのリンクと RAW データへのリンクを表示します。バージョンとリポジトリ URL は root `package.json` の `version` / `repository` から読み込みます。
  - ダッシュボードには、過去のマージ実績との比較（中央値・75%点・最大、基準 PR の位置づけ）、初回提出者コホート実績（通算・Turn Latency）、追い越しの比較、直前のライバル PR、比較に使ったサンプル一覧、2×2 待機ライン比較マトリクス（全体／初回提出者一括トグル付き）、例外・特殊境界（真の大底・特急レーン）も表示します。
  - ダッシュボードの最上部には、統合処理バンド（前線・本命中央値バンド・正常底）による着地予測ヒーローカードとタイムラインを配置し、折りたたみ詳細で 2 仮説比較（① 順位消化、② 作成順）も確認できます。
  - 全キューの脈拍計は、全提出者の初動・マージ前線について、起票日時の中央値（P50）が実時間 1 日あたり何日分進んだかを「前進速度（日/日）」として、JST の日ごとに 24 時間ペース（棒）と 7 日移動平均（線）で表示します。基準線 1.0 日/日 は等速 FIFO で、基準線より上が加速、下が減速です。初動は直近 7 日間の初回人間介入コホート、マージは統計に採用された最新最大 30 件のマージ実績です。比較できない区間（観測不足・欠測・定義変更をまたぐ区間）は 0 にせず断線し、「サンプル蓄積中」と示します。マージ前線は P50 の記録を始めた 2026-12-18 以降の履歴だけで描くため、24 時間ペースは翌日以降、7 日移動平均は 1 週間後から現れます。軸に収まらない極端値は端に寄せて ▲▼ で示します（ホバーで実測値）。前線の現在位置・コホート統計・健康的大底は、脈拍計の折りたたみ「詳細」にあります。基準 PR のヒーローでは健康的大底の前進実績を表示します。
  - 処理バンドの正常底は、直近 168h の「観測時刻 − 健康的大底の起票日時」の中央値で平滑化した大底から、定常 1.0 日/日で換算します。大底の前進が 1.0 日/日を下回る間は、平滑値が生値より新しい起票日になり、正常底の目安は短めに出ます（停滞が続く場合で約 3.4 日）。作成順の待ち件数 KPI には 168h 平均の消化ペース・内訳・割返し目安を、直近の観測推移ログには 24h ローリング消化ペースを表示します。
  - 「起票日ごとの待ち件数分布」は、`draft:false`・`New-Package` のオープン PR を起票日（JST）ごとに健康・非健康で積み上げます。基準 PR を指定した観測は、その PR より起票が前のものを対象とします。平均壁の厚み・内訳境界（健康・非健康それぞれのアンカー以降／より古い 4 区分）・表示下限の基準アンカーは「初動前線 P50（全提出者・コホート 5 件以上）→ 初動前線 P50（初回提出者・旧スナップショット互換・コホート 5 件以上）→ 健康オープン PR の古い側 P95（5% 点、20 件以上）→ 168h 平滑正常底 → 生の健康的大底」の優先順で解決します（基準 PR モード等で起票日時がすでに基準時点以降の候補は次順位へフォールバックし、全候補が通過済みの場合のみ大底通過済みと表示）。平均壁の厚みはアンカー起票日（JST 00:00）以降に起票された健康 PR 件数を同日 00:00 JST からの経過日数で除算します。前線基準時の表示下限はアンカーの 14 日前（マージ前線を含める場合は最大 21 日前まで）で、それより古い日は 1 行にまとめます（`⚓ 健康的大底` は参考マーカーとして維持）。全キューでは初動前線とマージ前線を重ね、別々の PR 集団の起票中央値の間隔と、その 7 日前比を表示します。
  - 予想日は観測のたびに `data/forecast-history.jsonl`（Dropbox 同期対象）へ記録します（`src/cli/record-forecast.ts`）。基準 PR がマージされると、実際のマージ日を 1 回だけ記録します。記録はダッシュボードには表示しません。
  - ダッシュボードの「待ち行列からの離脱の内訳」は、実質待ち（更新順の順位）の減少を、マージ・未マージのクローズ・健康条件の変化など・更新による順位の入れ替わりに分解します。観測のたびに、基準 PR の起票以降にマージ・クローズされた、起票が基準 PR より前で必須ラベルが付いた PR の累積件数（検索の集計。`MergedOlder` / `ClosedOlder` 列）を履歴 CSV に残し、その差と、実質待ち・累積待ちの減少から求めます。仮説①（順位消化）の速度が、実際のマージをどれだけ反映しているかの目安です。「健康条件の変化など」と「更新による順位の入れ替わり」は差し引きによる推定です。
- **Dropbox App Folder による生データ永続化**:
  - 収集された CSV / JSONL / JSON は、`scripts/sync-dropbox.ts` を通じて Dropbox の専用 App Folder（`/data/`）へ自動同期・蓄積されます。
  - Git リポジトリ（`main` ブランチ）への直接 push を全廃し、厳格なブランチ保護ルールを維持します。
  - 観測データの正は Dropbox（`/data/`）で、リポジトリでは追跡しません（`.gitignore` 対象）。`data/` はローカルの作業領域で、定期実行はワークフロー開始時に Dropbox から最新の履歴を取得して `data/` に展開します。ローカルで実行する場合も、先に `bun run scripts/sync-dropbox.ts --direction download` で取得してください（資格情報が無い環境では `--allow-skip` を付けるとスキップでき、その場合は空の状態から計測が始まります）。

### 自動化・連携スクリプト

- **`scripts/build-pages.ts`**: 観測データからレスポンシブな Web ダッシュボード（`site/index.html`）を生成
- **`scripts/sync-dropbox.ts`**: `data/` 配下のメトリクスと Dropbox App Folder の安全なアップロード／ダウンロード同期
- **`scripts/sync-worker-secrets.ts`**: Cloudflare Workers（`observe-trigger`）に必要な GitHub App 認証 Secrets を Wrangler 経由で一括登録

---

## 環境変数による柔軟な設定

スクリプトはパラメータ引数のほか、環境変数による既定値の上書きに対応しています。

| 環境変数                     | 説明                                                                          | デフォルト値                |
| ---------------------------- | ----------------------------------------------------------------------------- | --------------------------- |
| `GITHUB_TOKEN` / `GH_TOKEN`  | GitHub API アクセストークン（**必須**）                                       | なし                        |
| `WINGET_TARGET_PR`           | 観測対象の PR 番号                                                            | `464302`                    |
| `WINGET_REPOSITORY`          | 対象リポジトリ                                                                | `microsoft/winget-pkgs`     |
| `WINGET_LOG_PATH`            | 履歴 CSV 保存先パス                                                           | `data/progress-history.csv` |
| `WINGET_DEPTHS_HISTORY_PATH` | キュー境界 JSONL 保存先パス（実際の追記先は `-YYYY-MM` を付けた月次ファイル） | `data/depths-history.jsonl` |
| `WINGET_SNAPSHOT_PATH`       | 最新進捗 JSON 保存先パス                                                      | `data/latest-progress.json` |
| `WINGET_DEPTHS_OUTPUT_PATH`  | 最新境界 JSON 保存先パス                                                      | `data/latest-depths.json`   |

### GitHub API 認証について

本プロジェクトの GitHub API 通信はすべて **GraphQL API に一本化**されています。そのため、ローカル実行および CI のいずれにおいても有効なトークン（`GITHUB_TOKEN` または `GH_TOKEN`）の設定が**必須**です。未設定時は 401 の `GitHubApiError`（「GitHub GraphQL API の呼び出しにはトークンが必要」）が発生して実行が中断されます。

- **必要な権限:** 公開リポジトリの読み取り権限（`public_repo` または fine-grained token の `read:pull_requests`、`read:issues`、`read:discussion` 等）。
- **CI 環境:** GitHub Actions 上では自動付与される `secrets.GITHUB_TOKEN` がワークフロー（`observe.yml` 等）に設定されています。

---

## 今後の展望 (Roadmap)

- [x] **データ可視化 (Visualization)**: 蓄積された CSV/JSON を用いた GitHub Pages ダッシュボード自動生成（ETA・消化速度・差分・パーセンタイル統計）
- [ ] **複数 PR 同時観測**: 複数の PR を一括監視・比較するモードの追加
- [ ] **トリアージ速度推移の分析**: 曜日別・時間帯別のレビュー消化ペース推定

---

## 開発・コントリビューション

### 前提ツール

- [mise](https://mise.jdx.dev/)（Bun と Node.js の版を `mise.toml` で管理する。`mise install` で入れ、`mise activate` で有効化するか、コマンドに `mise exec --` を付ける）
- [Bun](https://bun.sh/)（スクリプト実行・テスト・Biome / Lefthook 実行用。版は `mise.toml` に従う）
- [GitHub CLI (gh)](https://cli.github.com/)（必要に応じて PR / Issue 操作用）

```bash
# 依存ツールのセットアップ
mise install
bun install

# 型チェック
bun run typecheck

# Lint / Format の確認
bun run check
bun run format

# テスト実行（カバレッジ計測含む）
bun run test
bun run test:coverage
```

---

## ライセンス

[MIT License](LICENSE) &copy; 2026 scottlz0310
