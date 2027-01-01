# `microsoft/winget-pkgs` 初回パッケージ提出 実践ガイド＆チェックリスト

> **根拠コーパス**: `winget-observatory`（`collect-review-feedback` `schemaVersion = 2`）で収集した、`microsoft/winget-pkgs` の初回提出（`New package:`）PR **全 7,191 件**（`MERGED` 3,477 件 + `CLOSED` 3,714 件、うち差し戻し・却下 **2,128 件**［ブロッキング 2,068 / 非ブロッキング助言のみ 60］、指摘コメント **4,310 件**）。期間は 2026-10-03〜2026-12-31 の 90 日で、`MERGED` はマージ日、`CLOSED` は最終更新日で絞った。
>
> **件数の数え方**: 分類は、指摘と投稿者の返信に含まれる語句による。`Policy-Test-*` などのラベルは、過去に付いて外されたものも含む。1 件の PR を複数の項目に数えることがある。審査中の PR は含まず、[§1.4](#14-2026-12-13-以降の詳細レビューの傾向) で扱う。
>
> **併用テンプレート**: PR 作成時は [先回り PR 本文テンプレート](templates/winget-pkgs-pr-template.md) を併用し、メンテナの質問往復を初回から潰してください。

---

## 1. 実データから見る全体傾向と差し戻し・却下の実態

### 1.1 マージ済み PR の観測上の中央値差（`MERGED` 3,477 件実測）

| 区分                                             |     件数 | 起票→マージ中央値 | 差し戻しなしとの差 |
| ------------------------------------------------ | -------: | ----------------: | -----------------: |
| 差し戻しなし（無傷 PR / 定型運用ノイズのみ含む） | 2,521 件 |       **33.5 日** |               基準 |
| 差し戻しあり全体（`feedback` 全体）              |   956 件 |       **53.3 日** |       **+19.8 日** |
| うちブロッキング差し戻しあり                     |   896 件 |       **53.4 日** |       **+19.9 日** |
| うち非ブロッキング助言のみ                       |    60 件 |       **53.2 日** |       **+19.7 日** |

差し戻しのあった PR は、なかった PR より、起票からマージまでの中央値が **19.8 日** 長い。ただし、差し戻しの時刻やキュー順位の前後は比べていないため、差し戻しが待ち時間を延ばしたのか、長く待った PR ほど指摘を受けやすいのかは、この表だけでは分からない。未マージで終了（`CLOSED`）した差し戻し・却下 PR も **1,172 件** あり、よくある論点を提出前に潰しておく価値は大きい。

### 1.2 カテゴリ別発生頻度（統合 2,128 件・マルチタグ集計）

| 順位 | カテゴリ                                                          |    統合 (2,128件) | `MERGED` (956件) | `CLOSED` (1,172件) | 主な論点                                                                          |
| ---: | ----------------------------------------------------------------- | ----------------: | ---------------: | -----------------: | --------------------------------------------------------------------------------- |
|    1 | プライバシーポリシー・データ開示 (`privacy-policy`)               | **1,164** (54.7%) |      622 (65.1%) |        542 (46.2%) | 外部通信・ローカル保存・認証・AI API 利用時の `PrivacyUrl` 欠落                   |
|    2 | マニフェスト構造・インストーラー・ARP 整合 (`manifest-installer`) |   **818** (38.4%) |      415 (43.4%) |        403 (34.4%) | 古い `ManifestVersion`、ARP 値不一致、`UpgradeBehavior`、`Scope`、サイレント失敗  |
|    3 | メタデータ・URL・ライセンス不備 (`metadata-url`)                  |   **628** (29.5%) |      299 (31.3%) |        329 (28.1%) | 404/ハッシュ不一致、`LicenseUrl`/`PackageUrl` 欠落、不変 URL 違反                 |
|    4 | セキュリティ / 署名 / ポリシー制約 (`security-signing`)           |   **305** (14.3%) |      188 (19.7%) |        117 (10.0%) | `Policy-Test-*` 検知、未署名/Defender 誤検知、`Scripted-Application`              |
|    5 | DLL / ランタイム欠損 (`dll-runtime`)                              |   **289** (13.6%) |      136 (14.2%) |        153 (13.1%) | クリーン VM での `VCRUNTIME140.dll` 欠損（`0xC0000135` / `STATUS_DLL_NOT_FOUND`） |
|    6 | 起動・コマンド・VM 動作不良 (`launch-command`)                    |   **258** (12.1%) |      155 (16.2%) |         103 (8.8%) | CLI 引数なし終了コード、OpenGL 1.1 制約、画面外描画、起動直後終了                 |
|    7 | UI 言語・Locale 不一致 (`locale-language`)                        |     **32** (1.5%) |        22 (2.3%) |          10 (0.9%) | 実アプリ UI 言語と `PackageLocale: en-US` の不一致                                |
|    — | 未分類（事務的クローズ含む）(`uncategorized`)                     |       373 (17.5%) |        81 (8.5%) |        292 (24.9%) | `CLOSED` 292 件中 211 件は `Needs-CLA` か `Resolution-Duplicate` の事務却下       |

前回の期間（2026-08-30〜11-26、差し戻し 942 件）を同じ規則で数え直して比べると、`privacy-policy` が 28.1% から 54.7% へほぼ倍増し、1 位になった。`metadata-url` は 21.2% から 29.5%、`manifest-installer` は 34.0% から 38.4% に増えた。12/13 に始まった詳細レビュー（§1.4）の影響とみられる。

> **訂正**: このガイドの以前の版は、`security-signing` を 25.1%、`locale-language` を 6.6% としていた。ポリシー 1.5（プライバシー）の引用と、スキーマの URL に含まれる `defaultLocale` を誤って数えていたためで、正しくは 17.3% と 1.3% だった。

### 1.3 配布形式別の未マージ脱落率（`feedback` 2,128 件内訳）

| 配布形式          | `MERGED` | `CLOSED` | 未マージ脱落率 | 最頻出リスク                                                                  |
| ----------------- | -------: | -------: | -------------: | ----------------------------------------------------------------------------- |
| `portable`        |       81 |  **177** |      **68.6%** | DLL 欠損、Defender/未署名、CLI 挙動、`Scripted-Application`                   |
| `zip`             |      195 |  **273** |      **58.3%** | `NestedInstallerType`/`RelativeFilePath`、DLL 欠損、ビルド来歴                |
| `inno`            |      245 |  **266** |      **52.1%** | ARP 値不一致、`UpgradeBehavior: install`、VCRedist 依存                       |
| `exe`             |       77 |   **80** |      **51.0%** | `InstallerSwitches` 不備（`Validation-Unattended-Failed`）、`UpgradeBehavior` |
| `wix`             |       84 |   **81** |      **49.1%** | `Scope`・`ProductCode`/`UpgradeCode`・`UpgradeBehavior`                       |
| `nullsoft` (NSIS) |      271 |  **259** |      **48.9%** | `Publisher`/`DisplayVersion`/`ProductCode` 不一致、`UpgradeBehavior`          |

> **最重要示唆**: 差し戻しを受けた **`portable` PR の 68.6%**・**`zip` の 58.3%** がマージに至らず `CLOSED` になっている。ほかの形式は 49〜52% で大きな差がない。Portable / ZIP 系は「開発機では動くがクリーン VM で落ちる」罠を提出前に潰しておくことが特に重要になる。

### 1.4 2026-12-13 以降の詳細レビューの傾向

2026-12-13 から、モデレーターが Copilot で下書きした詳細レビューを、審査中の PR へ一斉に付け始めた。§1.1〜1.3 は 10 月からの期間全体の集計なので、**いま提出するなら、まずこの表の上位 2 つを確認する**。

- **対象**: 12/1 以降に更新された `New package` の PR 9,366 件のうち、12/13〜12/31 に詳細レビューを受けた 2,082 件（審査中 1,071 / マージ済み 511 / クローズ 500）。
- **数え方**: コメントの投稿日で絞り、語句で数えた粗い分類。重複を含む。§1.2 とは対象も数え方も違うため、割合を直接比べられない。

| 指摘                                             |  PR 件数 |  割合 | 対応するチェック            |
| ------------------------------------------------ | -------: | ----: | --------------------------- |
| `PrivacyUrl`・プライバシーポリシー（1.5.1 など） | 1,628 件 | 78.2% | `APP-DATA-01`, `APP-NET-01` |
| 古いスキーマ版（1.12 未満）                      |   688 件 | 33.0% | `CMN-02`                    |
| **上の 2 つのどちらか**                          | 1,860 件 | 89.3% |                             |

`PrivacyUrl` 関連のコメント 1,674 件のうち、ローカル保存に触れるものは 1,221 件（73%）、そのうち通信に触れないものは 194 件だった。通信しないアプリも対象になる。

次の指摘は少ないが、説明文の修正だけでは済まないことがある。件数は、ポリシーの条項番号を引用した PR を数えたもの。

| ポリシー                     | PR 件数 | 対応するチェック       |
| ---------------------------- | ------: | ---------------------- |
| 2.12 利用者の投稿コンテンツ  |   14 件 | `APP-NET-04`           |
| 2.2 第三者のコンテンツの権利 |    8 件 | `NG-04`                |
| 1.1.1 製品を正確に表す説明   |    5 件 | `CMN-04`, `APP-NET-02` |
| 1.8.3 課金と試用の条件の明記 |    5 件 | `APP-NET-02`           |
| 1.1.4 開発元の配布場所       |    4 件 | `CMN-03`, `NG-04`      |

---

## 2. 配布形式 × アプリ種別 適用チェックマトリクス

自分のパッケージに該当する行・列のチェック ID をすべて通過させてから PR を作成してください。各 ID の検査区分（`[機械検査可]` / `[Sandbox検証]` / `[自己確認]`）は、Step 3 のプリフライト診断スクリプトおよび AI Skill 化とそのまま対応しています。

| 対象条件                                                                                                                                                          | 適用するチェック ID                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **全パッケージ共通（必須）**                                                                                                                                      | `CMN-01` 〜 `CMN-08` ＋ 提出前ストップ条件 `NG-01` 〜 `NG-04`                             |
| **配布形式: Portable / ポータブル内包 ZIP** (`portable`、または `zip` + `NestedInstallerType: portable`)                                                          | `PKG-PORT-01` 〜 `PKG-PORT-05`                                                            |
| **配布形式: インストーラー系（ZIP 内包インストーラー含む）** (`inno` / `nullsoft` / `wix` / `msi` / `exe`、および `zip` + 非 `portable` の `NestedInstallerType`) | `PKG-INST-01` 〜 `PKG-INST-06`（`zip` 配布時は `PKG-PORT-02` の内包パス・形式整合も併用） |
| **アプリ種別: CLI ツール**                                                                                                                                        | `APP-CLI-01` 〜 `APP-CLI-03`                                                              |
| **アプリ種別: GUI / GPU / WebView2 アプリ**                                                                                                                       | `APP-GUI-01` 〜 `APP-GUI-03`                                                              |
| **アプリ種別: 外部通信・AI・認証・課金あり**                                                                                                                      | `APP-NET-01` 〜 `APP-NET-04`                                                              |
| **データの読み取り・ローカル保存（全アプリ種別）**                                                                                                                | `APP-DATA-01`                                                                             |

---

## 3. 共通必須チェック（全パッケージ共通）

### `CMN-01` `[自己確認]` CLA 同意と重複 PR の禁止

- **根拠**: `CLOSED` コーパスで **`Needs-CLA` / `Stale CLA` が 158 件**（例: [#474352](https://github.com/microsoft/winget-pkgs/pull/474352), [#474182](https://github.com/microsoft/winget-pkgs/pull/474182)）、**`Resolution-Duplicate` が 86 件**（例: [#486146](https://github.com/microsoft/winget-pkgs/pull/486146), [#474368](https://github.com/microsoft/winget-pkgs/pull/474368)）。
- **対策**:
  - 初回提出直後に CLA Bot の案内が出たら、即座に `@microsoft-github-policy-service agree` を単独コメントする。
  - バージョン更新や修正時は**別 PR を作り直さず、既存 PR のブランチへ追加コミット**する（出し直しは重複クローズされ、キュー順位も振り出しに戻る）。

### `CMN-02` `[機械検査可]` 最新 `ManifestVersion` とスキーマヘッダの一致

- **根拠**: 12/13 以降の詳細レビューで 688 件（33.0%、[§1.4](#14-2026-12-13-以降の詳細レビューの傾向)）。冒頭のコーパスでは、`ManifestVersion` に触れる指摘が 546 件（`MERGED` 284 / `CLOSED` 262）、`Manifest-Version-Deprecated` ラベルが 102 件（`MERGED` 5 / `CLOSED` 97）。旧版のまま滞留すると `Close with reason: Stale with ManifestVersion Deprecated;` で一括クローズされる（例: [#448664](https://github.com/microsoft/winget-pkgs/pull/448664), [#448445](https://github.com/microsoft/winget-pkgs/pull/448445), [#448272](https://github.com/microsoft/winget-pkgs/pull/448272)）。PR チェックボックスだけチェックして旧スキーマを出し直すと差し戻される（例: [#436234](https://github.com/microsoft/winget-pkgs/pull/436234)）。
- **対策**:
  - `ManifestVersion` と `# yaml-language-server: $schema=...` を、全 YAML で `1.28.0` にそろえる（PR テンプレートの指定。2026-11-04 に 1.28 へ変更された）。提出直前に [PR テンプレート](https://github.com/microsoft/winget-pkgs/blob/master/.github/PULL_REQUEST_TEMPLATE.md) で最新の指定を確認する。
  - `1.12` 未満は更新を求められる（[#454428](https://github.com/microsoft/winget-pkgs/pull/454428)）。verify-gate は `fail` にする。
  - `1.12` 以上 `1.28` 未満は受け付けられ、版を新しくするためだけの更新は求められない（[#449415](https://github.com/microsoft/winget-pkgs/pull/449415)、[#456290](https://github.com/microsoft/winget-pkgs/pull/456290)）。verify-gate は `warn` にする。
  - `winget validate --manifest <dir>` を提出前にローカル実行してエラー 0 件にする。

### `CMN-03` `[機械検査可]` 不変・バージョン固定 `InstallerUrl` と `InstallerSha256` 一致

- **根拠**: URL 404・ハッシュ不一致 160 件（`MERGED` 49 / `CLOSED` 111。例: [#446873](https://github.com/microsoft/winget-pkgs/pull/446873), [#414628](https://github.com/microsoft/winget-pkgs/pull/414628), [#444016](https://github.com/microsoft/winget-pkgs/pull/444016), [#447522](https://github.com/microsoft/winget-pkgs/pull/447522)）。
- **対策**:
  - `releases/latest/download/...` のような**可変 URL は禁止**。必ずタグ固定（`releases/download/v1.2.3/...`）の不変 URL を使用する。
  - PR 待機中にリリース資産を差し替えたり削除したりしない（審査到達時に 404 や `Error-Hash-Mismatch` になると即差し戻し）。
  - 版ごとに固有の URL を使う。同じ URL の中身を版ごとに差し替える配布は、ポリシー 1.1.4 で差し戻される（[#461997](https://github.com/microsoft/winget-pkgs/pull/461997)）。審査中に配布が終わって 404 になった例もある（[#456290](https://github.com/microsoft/winget-pkgs/pull/456290)、[#458247](https://github.com/microsoft/winget-pkgs/pull/458247)）。
  - `ReleaseNotesUrl` や `LicenseUrl` も HTTP 200 を返す実在 URL であることを確認する。

### `CMN-04` `[機械検査可]` `License` / `LicenseUrl` / `PackageUrl` / `Copyright` の整備

- **根拠**: `metadata-url` カテゴリ 628 件（29.5%。例: [#441771](https://github.com/microsoft/winget-pkgs/pull/441771), [#446873](https://github.com/microsoft/winget-pkgs/pull/446873)）。
- **対策**:
  - `License` を書いたら対応する `LicenseUrl`（リポジトリ内の `LICENSE` ファイルへの永続 URL）も必ず記載する。
  - `PackageUrl`・`PublisherUrl`・`Copyright`・`ShortDescription` を実態と一致させ、誇大宣伝や他社ブランド名の混入を避ける。
  - 利用者に影響する制限は `Description` に書く。UI が中国語だけであること（[#456314](https://github.com/microsoft/winget-pkgs/pull/456314)）や、Windows 版が実験的な提供であること（[#504729](https://github.com/microsoft/winget-pkgs/pull/504729)）の明記を求められた例がある（ポリシー 1.1.1）。

### `CMN-05` `[自己確認]` `PackageLocale` とアプリ実 UI 言語の一致

- **根拠**: `locale-language` カテゴリ 32 件（1.5%。例: [#446569](https://github.com/microsoft/winget-pkgs/pull/446569), [#445832](https://github.com/microsoft/winget-pkgs/pull/445832)）。
- **対策**:
  - 既定マニフェスト（`defaultLocale`）は通常 `en-US` で作成されるが、アプリ本体の UI が日本語・中国語・ポーランド語等のみの場合は、UI 言語に合わせた `PackageLocale`（例: `ja-JP`）にするか、英語 UI フォールバックを用意する。

### `CMN-06` `[機械検査可]` `Policy-Test-*` 誤検知ワードの事前回避と先回り説明

- **根拠**: `Policy-Test-*` のラベルが付いた PR 196 件（`MERGED` 45 / `CLOSED` 151。うち 81 件は `Policy-Test-1.5` で、`APP-NET-01` で扱う）、`Waived-Policy-Test-*` による誤検知解除 91 件（例: `Policy-Test-1.2` Targeted Brand [#453065](https://github.com/microsoft/winget-pkgs/pull/453065)・[#446381](https://github.com/microsoft/winget-pkgs/pull/446381)、`Policy-Test-2.7` Adult/Algo Speak [#448498](https://github.com/microsoft/winget-pkgs/pull/448498)、`Policy-Test-2.9` Profanity [#448248](https://github.com/microsoft/winget-pkgs/pull/448248)、命名却下 [#464837](https://github.com/microsoft/winget-pkgs/pull/464837)）。
- **対策**:
  - `PackageIdentifier` / `PackageName` / `ShortDescription` / `Description` / `Tags` に、無関係な大手ブランド名（例: `Microsoft`, `Adobe`, `Google`, `Apple` 等）や攻撃的・俗語的表現を含めない。
  - 技術用語（例: `PrtScr`、`agentbus`、`PDF` 等）が自動ポリシー検査に誤検知され得る場合は、PR 本文の「Policy-Test Notes」欄に無害な由来を先回り明記する。

### `CMN-07` `[自己確認]` コード署名状況・ビルド来歴・Defender 誤検知への備え

- **根拠**: 署名・Defender・VirusTotal 関連 176 件（`MERGED` 124 / `CLOSED` 52。例: [#450926](https://github.com/microsoft/winget-pkgs/pull/450926), [#460148](https://github.com/microsoft/winget-pkgs/pull/460148), [#442694](https://github.com/microsoft/winget-pkgs/pull/442694)）。
- **対策**:
  - 個人開発で未署名バイナリを出す場合でも、**公開リポジトリ + CI（GitHub Actions 等）でビルドされた公式リリース資産**であることを PR 本文に明記する（手元ビルドのブラックボックスバイナリより信頼性評価が明確に高い）。
  - 提出前に VirusTotal およびローカル Windows Defender でスキャンし、`Validation-Defender-Error` が出た場合は Microsoft Security Intelligence へ誤検知報告（Submit a file for malware analysis）を行う。

### `CMN-08` `[機械検査可]` `License`・`ReleaseDate`・プレリリースの記載と公開元の一致

- **根拠**: 2026-12-13 以降、公開元の事実との食い違いを具体的に指摘するレビューが増えた。例は、`License` の種類違い（[#467157](https://github.com/microsoft/winget-pkgs/pull/467157)）、リポジトリに `LICENSE` がない（[#479604](https://github.com/microsoft/winget-pkgs/pull/479604)）、`ReleaseDate` の誤り（[#463705](https://github.com/microsoft/winget-pkgs/pull/463705)）、ベータ版であることの明記なし（[#492503](https://github.com/microsoft/winget-pkgs/pull/492503)）。
- **対策**:
  - `License` は、提出する版のタグにある `LICENSE` と合わせる。`LICENSE` がなければ先に置く。後からライセンスを変えた場合、審査で main 側との違いを指摘されることがある（[#461032](https://github.com/microsoft/winget-pkgs/pull/461032)）ので、PR 本文で説明する。
  - `ReleaseDate` は、GitHub Release の公開日（UTC）にする。
  - GitHub でプレリリースにしている版は、`ShortDescription` か `Description` に beta / preview などと明記する。
  - verify-gate は、`InstallerUrl` が GitHub Releases のときに GitHub の公開情報と照合し、食い違えば `warn` を出す（提出は止めない）。GitHub 以外の配布元、`--offline`、取得に失敗したとき、GitHub がライセンスの種類を判定できないときは `skip`（未確認）になるので、自分で確かめる。

---

## 4. 配布形式別チェックリスト

### 4.1 Portable / ポータブル内包 ZIP 系（`portable` / `zip` + `NestedInstallerType: portable`）

> 差し戻し 726 件（`MERGED` 276 / `CLOSED` 450、`zip` 内包インストーラー含む集計）。`portable` 単独の未マージ脱落率は **68.6%** と全配布形式中で最悪。なお、ZIP 内に MSI / Inno 等のインストーラーを含む場合は `PKG-PORT-02` で `NestedInstallerType` を一致させた上で §4.2 のインストーラー系チェックを適用してください。

#### `PKG-PORT-01` `[機械検査可]` VC++ ランタイム（`VCRUNTIME140.dll` 等）の静的リンクまたは依存宣言

- **根拠**: DLL / ランタイム欠損カテゴリ 289 件（うち `portable`/`zip` 116 件）、`VCRUNTIME140` / `STATUS_DLL_NOT_FOUND`（`0xC0000135` / `-1073741515`）明示 21 件（例: 静的リンクで解消 [#434000](https://github.com/microsoft/winget-pkgs/pull/434000)、`Microsoft.VCRedist.2015+.x64` 追加で通過 [#442135](https://github.com/microsoft/winget-pkgs/pull/442135)、クリーン VM 起動失敗 [#442875](https://github.com/microsoft/winget-pkgs/pull/442875)・[#428137](https://github.com/microsoft/winget-pkgs/pull/428137)）。
- **対策（優先順）**:
  1. **最優先（推奨）**: C/C++・Rust（`+crt-static`）・Go（CGO なし）等で CRT を**静的リンク**し、外部 DLL 依存をゼロにする。
  2. 動的リンクが避けられない場合、`.installer.yaml` に以下を必ず宣言する:

     ```yaml
     Dependencies:
       PackageDependencies:
         - PackageIdentifier: Microsoft.VCRedist.2015+.x64
     ```
  3. ビルド成果物の PE Import Table を検査し、`VCRUNTIME140.dll` / `VCRUNTIME140_1.dll` / `MSVCP140.dll` / `libgcc_*.dll` / `libstdc++-6.dll` への未同梱依存がないことを確認する。

#### `PKG-PORT-02` `[機械検査可]` `NestedInstallerType`・`RelativeFilePath`・コマンド名（`Commands` / `PortableCommandAlias`）の整合

- **根拠**: ポータブル展開・コマンドエイリアス指摘（例: [#460148](https://github.com/microsoft/winget-pkgs/pull/460148), [#445063](https://github.com/microsoft/winget-pkgs/pull/445063), [#464837](https://github.com/microsoft/winget-pkgs/pull/464837)）、[WinGet 公式インストーラースキーマ（`NestedInstallerType`）](https://github.com/microsoft/winget-pkgs/blob/master/doc/manifest/schema/1.28.0/installer.md#nestedinstallertype---nestedinstallertype-is-required-when-installertype-is-an-archive-type-such-as-zip)、[インストーラー JSON スキーマ](https://github.com/microsoft/winget-cli/blob/master/schemas/JSON/manifests/v1.28.0/manifest.installer.1.28.0.json#L89-L108)、および [WinGet 実装（`PortableFlow.cpp`）](https://github.com/microsoft/winget-cli/blob/master/src/AppInstallerCLICore/Workflows/PortableFlow.cpp#L236-L250)。
- **対策**:
  - **`InstallerType: portable`（単体 EXE）の場合**: コマンド名を指定したい場合は `Commands:`（WinGet は先頭要素をエイリアスとして参照）を使用し、`PortableCommandAlias` は使用しない。
  - **`InstallerType: zip` の場合**: `NestedInstallerType` に**ZIP 内の実際の内包形式**を指定し、`NestedInstallerFiles[].RelativeFilePath` を ZIP 内の実パスと完全一致させる:
    - **ZIP 内がポータブル実行ファイルの場合**: `NestedInstallerType: portable` とし、`NestedInstallerFiles[].PortableCommandAlias` を指定する。
    - **ZIP 内がインストーラー（MSI / Inno / NSIS / WiX / EXE 等）の場合**: `NestedInstallerType` に実際の形式（`msi` / `inno` / `nullsoft` / `wix` / `exe` 等）を指定する。**この場合 `PortableCommandAlias` は使わず、§4.2（`PKG-INST-01` 〜 `PKG-INST-06`）のインストーラー系チェックを併せて適用する**（誤って `portable` を指定すると WinGet がインストーラーとして実行できない）。
  - ポータブル ZIP 内に複数の `.exe` が含まれる場合、エンドユーザーが実行すべきエントリポイントだけを登録し、複数コマンドを登録する意図があれば PR 本文で説明する。
  - コマンド名（単体 `portable` の `Commands` / ポータブル ZIP の `NestedInstallerFiles[].PortableCommandAlias`）は他ツールや Windows 標準コマンドと衝突せず、不適切な語句を含まないプロフェッショナルな名称にする。

#### `PKG-PORT-03` `[Sandbox検証]` クリーン VM での同梱ファイル解決・起動確認

- **根拠**: PyInstaller / ラッパー起動失敗（例: [#441456](https://github.com/microsoft/winget-pkgs/pull/441456)）、展開先パス依存の失敗（例: [#442337](https://github.com/microsoft/winget-pkgs/pull/442337)）。
- **対策**:
  - [§7.1 Windows Sandbox クリーン環境での検証手順](#71-windows-sandbox-クリーン環境での検証手順)（公式 `Tools/SandboxTest.ps1`、または管理者権限で `LocalManifestFiles` を有効化した上での `winget install -m`）でインストールを実行し、WinGet が作成したシンボリックリンク（`%LOCALAPPDATA%\Microsoft\WinGet\Links\`）経由で**カレントディレクトリが別の場所（例: `C:\Users\WDAGUtilityAccount\Desktop`）からでも正常起動する**ことを確認する。

#### `PKG-PORT-04` `[自己確認]` ビルド来歴の透明性確保

- **根拠**: ビルド来歴・ミラー・非公式配布に関する確認 56 件（`MERGED` 22 / `CLOSED` 34。例: [#460148](https://github.com/microsoft/winget-pkgs/pull/460148), [#442694](https://github.com/microsoft/winget-pkgs/pull/442694)）。
- **対策**:
  - ソースコード公開先、ビルドワークフロー（GitHub Actions 等）、およびリリース同梱の `SHA256SUMS` / `checksums.txt` URL を PR 本文へ記載する。

#### `PKG-PORT-05` `[機械検査可]` 単一アーキテクチャ誤記防止（`x64` / `arm64` / `x86`）

- **対策**:
  - PE ヘッダの Machine フィールドと `.installer.yaml` の `Architecture` が完全一致していることを確認する。

---

### 4.2 インストーラー系（Inno / NSIS / WiX / MSI / EXE・ZIP 内包インストーラー含む）

> 差し戻し 1,385 件（NSIS 530 / Inno 511 / WiX・MSI・Burn 224 / カスタム EXE 157。重複あり）。`InstallerType: zip` で `NestedInstallerType` が `inno` / `nullsoft` / `wix` / `msi` / `exe` 等のアーカイブ内包インストーラーも本節の対象です。最大の地雷は **ARP レジストリ不一致**・**`UpgradeBehavior` 欠落/誤設定**・**サイレント実行失敗**。

#### `PKG-INST-01` `[Sandbox検証]` ARP（アプリと機能 / レジストリ）値の完全一致

- **根拠**: ARP / レジストリ整合指摘 231 件（`MERGED` 137 / `CLOSED` 94。例: `Publisher` 不一致 [#450891](https://github.com/microsoft/winget-pkgs/pull/450891)、`DisplayVersion` 表記揺れ [#445940](https://github.com/microsoft/winget-pkgs/pull/445940)、`ProductCode` に表示名を誤記 [#438961](https://github.com/microsoft/winget-pkgs/pull/438961)、Inno `ProductCode` 欠落 [#446565](https://github.com/microsoft/winget-pkgs/pull/446565)）。
- **対策**:
  - [§7.1 Windows Sandbox クリーン環境での検証手順](#71-windows-sandbox-クリーン環境での検証手順)で実際にインストールした直後、レジストリの以下 3 パスから実測値を取得し、マニフェストと **1 文字単位で一致**させる:
    - `HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*`
    - `HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*`
    - `HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*`
  - 照合必須項目:
    - `AppsAndFeaturesEntries[].DisplayName`（または `PackageName`）
    - `AppsAndFeaturesEntries[].Publisher`（または `Publisher`）
    - `AppsAndFeaturesEntries[].DisplayVersion`（`PackageVersion` と表記が異なる場合は `DisplayVersion` を明示）
    - `ProductCode`（**表示名ではなくレジストリのキー名そのもの**。Inno なら `{GUID}_is1`、MSI/WiX なら `{GUID}`）
    - `AppsAndFeaturesEntries[].UpgradeCode`（MSI / WiX の場合）

#### `PKG-INST-02` `[機械検査可]` `UpgradeBehavior: uninstallPrevious` の適切な設定

- **根拠**: `UpgradeBehavior` 指摘（例: Inno [#445691](https://github.com/microsoft/winget-pkgs/pull/445691)、NSIS [#441771](https://github.com/microsoft/winget-pkgs/pull/441771)・[#438961](https://github.com/microsoft/winget-pkgs/pull/438961)、カスタム EXE [#442228](https://github.com/microsoft/winget-pkgs/pull/442228)、WiX/MSI の議論 [#466128](https://github.com/microsoft/winget-pkgs/pull/466128)）。
- **対策**:
  - **Inno / NSIS / カスタム EXE**: 上書きインストールで旧バージョンが ARP に二重残存しないよう、原則 `UpgradeBehavior: uninstallPrevious` を明示する（インストーラー自身が旧版を自動アンインストールする設計で動作確認済みの場合のみ `install` を選択し、PR 本文にその旨を記載）。
  - **WiX / MSI**: `<MajorUpgrade>` により同一 `UpgradeCode` の旧版をクリーンに置換する標準 MSI なら `install` で問題ない（`UpgradeCode` を `AppsAndFeaturesEntries` へ正確に記載する）。旧版が残存する構成の場合は `uninstallPrevious` を設定する。

#### `PKG-INST-03` `[Sandbox検証]` `Scope`（`user` / `machine`）と実際の書込先の一致

- **根拠**: `Scope` 不一致修正（例: WiX `scope: machine` 修正 [#445305](https://github.com/microsoft/winget-pkgs/pull/445305)）。
- **対策**:
  - 管理者権限を要求し `Program Files` / `HKLM` へ書き込む場合は `Scope: machine`、`%LOCALAPPDATA%` / `HKCU` へ書き込む場合は `Scope: user` を設定する。両方対応する場合はインストーラーエントリを 2 つに分けて `InstallerSwitches` を明示する。

#### `PKG-INST-04` `[Sandbox検証]` 完全サイレント（非対話）インストール・アンインストール

- **根拠**: `Validation-Unattended-Failed` 15 件、`Validation-Shell-Execute` 5 件（例: [#463296](https://github.com/microsoft/winget-pkgs/pull/463296), [#456090](https://github.com/microsoft/winget-pkgs/pull/456090)）。
- **対策**:
  - インストール完了後にアプリやブラウザを自動起動しない（検証 VM でプロセスが残ると検証がタイムアウトまたは失敗する）。
  - UAC・確認ダイアログ・ライセンス同意画面を出さず終了コード `0` で完結することを確認する。
  - カスタム `exe` の場合は `InstallerSwitches.Silent` と `InstallerSwitches.SilentWithProgress` を必ず指定し、`Interactive-Only-Installer` 扱いを回避する。

#### `PKG-INST-05` `[機械検査可]` ランタイム依存の同梱または `PackageDependencies` 宣言

- **根拠**: Inno/MSI でも VC++ ランタイム未同梱で起動失敗するケースが多数（例: [#446565](https://github.com/microsoft/winget-pkgs/pull/446565), [#442875](https://github.com/microsoft/winget-pkgs/pull/442875), [#434000](https://github.com/microsoft/winget-pkgs/pull/434000)）。
- **対策**:
  - インストーラーがランタイムを同梱・自動導入しない場合は、`PackageDependencies`（`Microsoft.VCRedist.2015+.x64`, `Microsoft.DotNet.DesktopRuntime.*`, `Microsoft.EdgeWebView2Runtime` 等）を明示する。

#### `PKG-INST-06` `[自己確認]` インストーラー形式別の固有ポイント早見表

| 形式         | `InstallerType` | 既定サイレント引数                         | 典型的な落とし穴                                                                                                                                                                         |
| ------------ | --------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inno Setup   | `inno`          | `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART` | `ProductCode` の末尾 `_is1` 抜け、`UpgradeBehavior: install` で旧版残存、終了時自動起動                                                                                                  |
| NSIS         | `nullsoft`      | `/S`                                       | `ProductCode` に表示名を誤記（[#438961](https://github.com/microsoft/winget-pkgs/pull/438961)）、`Publisher` 表記揺れ（[#450891](https://github.com/microsoft/winget-pkgs/pull/450891)） |
| WiX / MSI    | `wix` / `msi`   | `/quiet /norestart`                        | `Scope` と `ALLUSERS` 不一致、`ProductCode`/`UpgradeCode` 欠落                                                                                                                           |
| カスタム EXE | `exe`           | **自動付与されない（必須指定）**           | `InstallerSwitches.Silent` 欠落による `Validation-Unattended-Failed`                                                                                                                     |

---

## 5. アプリ種別別チェックリスト

### 5.1 CLI ツール

#### `APP-CLI-01` `[Sandbox検証]` 引数なし実行時の終了コードと検証コマンド明示

- **根拠**: 起動・コマンド・終了コード関連指摘 258 件（`MERGED` 155 / `CLOSED` 103。例: [#446386](https://github.com/microsoft/winget-pkgs/pull/446386), [#439314](https://github.com/microsoft/winget-pkgs/pull/439314), [#445063](https://github.com/microsoft/winget-pkgs/pull/445063)）。
- **背景**: `winget-pkgs` の手動検証・自動検証では、インストール直後に**引数なしで実行ファイル（または `Commands` / `NestedInstallerFiles[].PortableCommandAlias` で登録されたコマンド）を 1 回起動**して生存確認を行う。`clap` / `cobra` / `argparse` 等の一般的な CLI フレームワークは引数不足時に `exit code 2`（または `1`）を返すため、事前説明がないと「起動エラー（クラッシュ）」と誤認されやすい。
- **対策**:
  1. 可能な場合は、引数なし実行時に Usage / ヘルプを表示して `exit code 0` を返す設計にする。
  2. 仕様上 `exit code 1` または `2` を返す場合は、**PR 本文に「引数なし実行時は Usage を出力して終了コード 2 を返す正常仕様である」こと、および推奨検証コマンド（例: `<cmd> --version` / `<cmd> --help`）を先回り明記**する。

#### `APP-CLI-02` `[Sandbox検証]` 非対話環境でのハング回避

- **根拠**: 引数なし起動で対話メニュー入力待ちに入り自動検証が停止する事例（例: [#445196](https://github.com/microsoft/winget-pkgs/pull/445196)）。
- **対策**:
  - 標準入力が TTY でない・引数なしの場合に無限入力待ちにならないか確認し、対話型メニューが開く仕様なら PR 本文に検証コマンド（非対話の `--version` 等）を明記する。

#### `APP-CLI-03` `[機械検査可]` `Commands` / `NestedInstallerFiles[].PortableCommandAlias` の正確性

- **対策**:
  - インストーラーが PATH へコマンドを追加する場合および単体 EXE（`InstallerType: portable`）でエイリアスを指定する場合は `.installer.yaml` に **`Commands:`**（単体 `portable` EXE では先頭要素がコマンド名として参照される）を記載する。
  - ポータブル ZIP（`InstallerType: zip` + `NestedInstallerType: portable`）の場合は **`NestedInstallerFiles[].PortableCommandAlias`** を記載する。

---

### 5.2 GUI・GPU・WebView2 アプリ

#### `APP-GUI-01` `[Sandbox検証]` クリーン VM の OpenGL 1.1 / ハードウェア GPU 非搭載制約への対応

- **根拠**: OpenGL / 基本ディスプレイアダプターに触れる指摘 12 件（`MERGED` 7 / `CLOSED` 5。例: OpenGL 2.0+ 要求で検証 VM の OpenGL 1.1 環境にて exit code 1 → Direct3D 12 フォールバックで通過 [#444709](https://github.com/microsoft/winget-pkgs/pull/444709)・[#444703](https://github.com/microsoft/winget-pkgs/pull/444703)）。
- **対策**:
  - `winget-pkgs` の検証 VM は **Microsoft Basic Display Adapter（GPU なし・OpenGL 1.1 のみ）** で動作する。
  - OpenGL 2.0+ / Vulkan 専用アプリはそのままでは即終了するため、**Direct3D (WARP) / ANGLE / ソフトウェアレンダリングへのフォールバック**を実装するか、GPU 必須で起動できない場合はエラーメッセージを表示して終了する仕様と必要要件を PR 本文に明記する。

#### `APP-GUI-02` `[Sandbox検証]` 検証 VM 標準解像度でのウィンドウ表示・画面外描画防止

- **根拠**: ウィンドウが VM 画面より縦長・画面外にスポーンして操作不能になった事例（例: [#444631](https://github.com/microsoft/winget-pkgs/pull/444631), [#448294](https://github.com/microsoft/winget-pkgs/pull/448294)）。
- **対策**:
  - 初回起動時のウィンドウサイズを **1024×768 以下に収まるよう制限**し、起動位置もプライマリモニタのワークエリア内にクランプする。

#### `APP-GUI-03` `[Sandbox検証]` GUI フレームワークランタイム（WebView2 / .NET / VC++）確認

- **対策**:
  - Tauri / Electron / WinUI / WPF / Qt 等のアプリは、Windows Sandbox（追加ランタイム未導入状態）で初回起動まで完走することを確認し、不足ランタイムがあれば同梱するか `PackageDependencies` に宣言する。

---

### 5.3 外部通信・AI・クラウド・認証機能あり

#### `APP-NET-01` `[自己確認]` 外部データ送信・テレメトリ・認証・AI API 利用時の `PrivacyUrl` 必須化

- **根拠**: **`privacy-policy` カテゴリ 1,164 件（54.7% で 1 位）**。`Policy-Test-1.5` ラベルは、個人情報やプライバシーポリシーの手動確認が必要という印で、81 件に付いた。`CLOSED` が 77 件と多いが、`PrivacyUrl` を記載した PR がマージされた例もある（[#446584](https://github.com/microsoft/winget-pkgs/pull/446584)）。デバイス外へデータ送信・クラウド同期・OAuth 認証・AI/LLM API 通信を行うのに `PrivacyUrl` がない PR は極めて高確率で差し戻される（例: [#450926](https://github.com/microsoft/winget-pkgs/pull/450926), [#440393](https://github.com/microsoft/winget-pkgs/pull/440393)）。
- **対策**:
  - 以下のいずれかに 1 つでも該当する場合は、**必ず公式のプライバシーポリシーページを公開し、`defaultLocale.yaml` に `PrivacyUrl` を記載**する:
    - アカウント作成・ログイン・OAuth 連携（GitHub / Google / Microsoft 等）
    - ユーザーデータのクラウド同期・バックアップ・リモート API 送信
    - AI / LLM プロバイダ（OpenAI / Anthropic / Gemini 等）へのプロンプト・ファイル送信
    - テレメトリ・クラッシュレポート・利用統計の自動送信
  - **外部通信がない（またはユーザーが明示指定したエンドポイントのみの）場合**も、PR 本文にその旨を先回り明記するとメンテナの質問往復を防げる。ただし、外部通信がないことは `PrivacyUrl` が不要な理由にはならない。ローカル保存の有無を [`APP-DATA-01`](#app-data-01-sandbox検証-自己確認-ローカル保存個人情報の読み取りがある場合の-privacyurl) で確認する。

#### `APP-NET-02` `[自己確認]` 有料ライセンス・サブスクリプション・インアプリ課金の明示

- **根拠**: 有料プラン・ライセンス記載不備の差し戻し（例: [#431405](https://github.com/microsoft/winget-pkgs/pull/431405)）。ポリシー 1.8.3 による、試用条件と課金の明記の要求（[#487950](https://github.com/microsoft/winget-pkgs/pull/487950)、[#491093](https://github.com/microsoft/winget-pkgs/pull/491093)、[#455588](https://github.com/microsoft/winget-pkgs/pull/455588)）。
- **対策**:
  - フリーミアム・試用版・有料ライセンスを伴う場合は `License` を `Proprietary` 等実態に合わせて設定し、課金体系が誤解されないよう `Description`・`PurchaseUrl`（該当時）を整備する。
  - `Description` には、試用期間、無料で使える範囲と有料の機能、支払い方式（買い切り・月額など）と価格帯を書く。公式サイトの料金や規約の記載とも矛盾しないようにする（[#447470](https://github.com/microsoft/winget-pkgs/pull/447470)）。

#### `APP-NET-03` `[自己確認]` 高リスク領域（金融・広範 OAuth）の事前確認

- **根拠**: バンキング系（`Policy-Test-1.8` [#467675](https://github.com/microsoft/winget-pkgs/pull/467675)）、Gmail/Drive 等の広範 OAuth アクセス（[#440393](https://github.com/microsoft/winget-pkgs/pull/440393)）。
- **対策**:
  - 金融取引・認証情報管理・広範な個人データアクセスを行うアプリは審査が特に厳格なため、最小権限設計と詳細なプライバシーポリシー・来歴説明を提出前に揃える。

#### `APP-NET-04` `[自己確認]` 利用者の投稿がほかの利用者に見える機能の管理

- **根拠**: ポリシー 2.12（User Generated Content）を引いた指摘 14 件（例: 暗号化メッセンジャー [#453011](https://github.com/microsoft/winget-pkgs/pull/453011)、画面とファイルの共有 [#450762](https://github.com/microsoft/winget-pkgs/pull/450762)、メモの共有 [#452614](https://github.com/microsoft/winget-pkgs/pull/452614)）。
- **該当するもの**: チャット、ファイルや画面の共有、公開プロフィール、プラグインやクイズの投稿など、ほかの利用者の投稿をアプリ内で表示する機能。
- **対策**: 次の 3 つを用意し、公開文書の URL を PR 本文に書く。
  1. 利用規約またはコンテンツのガイドライン
  2. 不適切な投稿を報告する手段、または事前に審査する仕組み
  3. 違反した投稿を削除または非表示にする手段

### 5.4 データの読み取り・ローカル保存（全アプリ種別）

#### `APP-DATA-01` `[Sandbox検証]` `[自己確認]` ローカル保存・個人情報の読み取りがある場合の `PrivacyUrl`

- **根拠**: [ポリシー 1.5.1](https://learn.microsoft.com/windows/package-manager/package/windows-package-manager-policies#151) は、個人情報に「アクセス、収集、送信」する製品にプライバシーポリシーと `PrivacyUrl` を求めている。送信だけが対象ではない。
  - 外部通信がなく、最後に使ったフォルダ・ウィンドウの状態・表示設定を `%APPDATA%` に保存するだけのアプリも、差し戻された（[#495143](https://github.com/microsoft/winget-pkgs/pull/495143)）。ウィンドウのタイトルとプロセスのパスをローカルに保存するアプリの例もある（[#494778](https://github.com/microsoft/winget-pkgs/pull/494778)）。
  - 冒頭の根拠コーパスとは別の標本調査（2026-12-31 実施。2026-10-01〜12-31 起票の PR から検索で得た 400 件）では、1.5.1 を引く定型の指摘 289 件がすべて 12/13 以降の投稿だった。語句で理由を分類できた 152 件のうち、127 件がローカル保存に触れ、26 件はローカル保存だけが理由だった（語句による粗い分類）。
- **該当するもの**: 次のどれかを端末に保存する、または読み取るアプリ。
  - 最近使ったファイルやフォルダのパス、操作や閲覧の履歴、検索の索引
  - 設定、ウィンドウの状態、ログ、キャッシュ、データベース
  - クリップボード、マイク、カメラ、画面、入力内容、ほかのアプリの情報
- **対策**:
  - プライバシーポリシーを固定の URL で公開し、`defaultLocale.yaml` に `PrivacyUrl` を記載する。リポジトリの Markdown をモデレーターが適切なポリシーと認めた例がある（[#480449](https://github.com/microsoft/winget-pkgs/pull/480449)）。README に「入力内容は端末内で処理する」とあるだけでは、差し戻された例がある（[#489571](https://github.com/microsoft/winget-pkgs/pull/489571)）。
  - ポリシーには、実際のコードと保存されたファイルを確かめて、次の項目を書く。
    1. ファイルやパスなどを、どこでどう処理するか
    2. 保存する設定と履歴の項目（件数の上限も）
    3. 保存先（例: `%APPDATA%\<アプリ名>`）
    4. 保持期間と削除の方法
    5. アンインストールで消えるもの、残るもの
    6. 通信とテレメトリの有無（更新の確認、リンクを開く動作も含む）
    7. 利用者ができる操作（確認、削除、保存の停止）
  - README やヘルプの記述と矛盾しないようにする（「設定ファイルを使わない」など、古い説明が残っていないか）。
  - 個人情報になり得るデータを読み取りも保存もしない場合は、その旨を PR 本文に書く。verify-gate のマニフェスト検査は保存の有無を判定できないため、この場合も `warn` を出す（提出は止めない）。
  - verify-gate の Sandbox 検証は、導入前・実行後・アンインストール後のファイル一覧を比べ、増えたファイルと残ったファイルのパスを `sandbox-result.json` の `fileChanges` に記録する（内容は読まない）。残ったファイルは、アンインストールが成功したときだけ記録する。ポリシーの保存先とアンインストール時の動作を、実測で確かめるのに使う。操作して初めて保存する項目は検出できないので、「未検出」は保存しない証明にはならない。

---

## 6. 構造的 NG 事例（`CLOSED` コーパスから抽出した提出前ストップ条件）

以下に該当する場合、マニフェストをいくら直しても **`microsoft/winget-pkgs` のポリシー上マージされない（即却下・`CLOSED`）** ため、提出前にアーキテクチャ・配布方針を見直す必要があります。

### `NG-01` `[自己確認]` `Scripted-Application`（スクリプト主体のアプリは受入不可）

- **根拠**: `CLOSED` 10 件・**`MERGED` 0 件（却下率 100%）**（例: [#441274](https://github.com/microsoft/winget-pkgs/pull/441274), [#436234](https://github.com/microsoft/winget-pkgs/pull/436234), [#434699](https://github.com/microsoft/winget-pkgs/pull/434699), [#434282](https://github.com/microsoft/winget-pkgs/pull/434282)）。
- **メンテナ見解（[#436234](https://github.com/microsoft/winget-pkgs/pull/436234) 実引用）**: _"Unfortunately, we're not currently accepting scripted applications. Were it ported to another language and compiled, it would pass this check."_
- **対策**: PowerShell (`.ps1`) / バッチ (`.bat` / `.cmd`) / シェルスクリプト主体のツール（MSI や Inno で包んだだけのものを含む）は提出せず、Go / Rust / C# (NativeAOT / コンパイル済み) / C++ 等のコンパイル言語へ移植してから提出する。

### `NG-02` `[自己確認]` `Blocking-Issue`・有害/不適切名称

- **根拠**: `Blocking-Issue` (`CLOSED` 11 件・`MERGED` 0 件。例: 名称に `Criminal` を含み Policy 2.3 / 2.8 抵触 [#444942](https://github.com/microsoft/winget-pkgs/pull/444942)、不適切語を含む識別子 [#464837](https://github.com/microsoft/winget-pkgs/pull/464837))。
- **対策**: [Windows Package Manager Policies](https://learn.microsoft.com/en-us/windows/package-manager/package/windows-package-manager-policies) に抵触する機能・名称・配布形態でないことを事前に確認する。一度ポリシー却下されたパッケージの単純再提出は繰り返さない。

### `NG-03` `[Sandbox検証]` 特定ハードウェア必須・検証 VM でインストール不能なパッケージ

- **根拠**: `Hardware` + `Blocking-Issue`（例: [#436487](https://github.com/microsoft/winget-pkgs/pull/436487)）、`Validation-Installation-Error`（5 件）。
- **対策**: 特定ベンダーの物理デバイスやドライバが無いとインストーラー自体がエラー終了するパッケージは、自動・手動検証を通過できない。

### `NG-04` `[自己確認]` 来歴不明バイナリ・非公式リパック・別ドメインホスト

- **根拠**: `Validation-Domain`（`CLOSED` 18 件、`MERGED` でも要理由説明 [#412167](https://github.com/microsoft/winget-pkgs/pull/412167)）。第三者が置き直した ZIP に、開発元の許諾の根拠を求めた例（ポリシー 1.1.4、[#471928](https://github.com/microsoft/winget-pkgs/pull/471928)）、同梱物の権利の根拠を求めた例（ポリシー 2.2、[#456514](https://github.com/microsoft/winget-pkgs/pull/456514)、[#450369](https://github.com/microsoft/winget-pkgs/pull/450369)）。
- **対策**: `PublisherUrl` と異なるドメイン（CDN / Object Storage / 個人ストレージ等）から `InstallerUrl` を配信する場合は、公式サイトからその URL へリンクされている根拠を PR 本文に明記する。公式リリース外の非公式リパックは原則不可。音声・画像・スクリプトなど、同梱する第三者の素材は、ライセンスと出典を公開文書で示せるようにしておく。

---

## 7. 提出前ワークフローと自動化マップ（Step 3 連携仕様）

以下の順で事前チェックを通すことで、実データ上の差し戻し要因の大半を提出前に機械的・再現可能に潰せます。

| フェーズ                                                | 対象チェック ID                                                                                                                                          | 実施方法（Step 3 プリフライト診断スクリプト対応）                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. 静的マニフェスト・URL 検査** `[機械検査可]`        | `CMN-02`, `CMN-03`, `CMN-04`, `CMN-06`, `CMN-08`, `PKG-PORT-02`, `PKG-PORT-05`, `PKG-INST-02`, `APP-CLI-03`                                              | `winget validate`、現行 `ManifestVersion` 検査、HTTP HEAD/GET 到達性・SHA-256 照合、不変 URL パターン検査、単体 `portable` の `Commands` 検査、`zip` 内実体に応じた `NestedInstallerType` / `RelativeFilePath` 分岐検証（`NestedInstallerType: portable` 時のみ `NestedInstallerFiles[].PortableCommandAlias` 検査、非 `portable` 時はインストーラー系ルール適用）、`LicenseUrl`/`PrivacyUrl`/`UpgradeBehavior` 検査、`Policy-Test` 誤検知語句スキャン |
| **2. PE バイナリ静的検査** `[機械検査可]`               | `PKG-PORT-01`, `PKG-PORT-05`, `PKG-INST-05`, `CMN-07`                                                                                                    | PE ヘッダの Machine（`x64`/`arm64`/`x86`）照合、Import Table の `VCRUNTIME140.dll` / `MSVCP140.dll` 等未同梱 DLL 依存検出、Authenticode 署名有無確認                                                                                                                                                                                                                                                                                                   |
| **3. Windows Sandbox クリーン VM 検証** `[Sandbox検証]` | `PKG-PORT-03`, `PKG-INST-01`, `PKG-INST-03`, `PKG-INST-04`, `APP-CLI-01`, `APP-CLI-02`, `APP-GUI-01`, `APP-GUI-02`, `APP-GUI-03`, `APP-DATA-01`, `NG-03` | [§7.1 の手順](#71-windows-sandbox-クリーン環境での検証手順)（`Tools/SandboxTest.ps1` または `LocalManifestFiles` 有効化後の `winget install -m`）で導入 → レジストリ ARP 値抽出・マニフェスト突き合わせ → CLI 引数なし終了コード & `--version` 検証 → GUI 起動・解像度確認 → `winget uninstall` 残骸確認                                                                                                                                               |
| **4. 先回り PR 本文作成 & CLA** `[自己確認]`            | `CMN-01`, `CMN-05`, `CMN-07`, `PKG-PORT-04`, `APP-NET-01`〜`04`, `APP-DATA-01`, `NG-01`, `NG-02`, `NG-04`                                                | [先回り PR 本文テンプレート](templates/winget-pkgs-pr-template.md) を記入して提出し、直後に `@microsoft-github-policy-service agree` をコメント                                                                                                                                                                                                                                                                                                        |

### 7.1 Windows Sandbox クリーン環境での検証手順

クリーンな Windows Sandbox では既定で `LocalManifestFiles` が無効になっており、そのまま `winget install -m <manifest-dir>` を実行すると拒否されます。[WinGet 公式検証手順（`Validation.md`）](https://github.com/microsoft/winget-pkgs/blob/master/doc/Validation.md)に従い、以下のいずれかで検証してください。

1. **公式スクリプトを使う方法（推奨）**: `microsoft/winget-pkgs` リポジトリ同梱の `Tools/SandboxTest.ps1` を使い、WinGet 導入とローカルマニフェスト有効化を自動セットアップした Sandbox 上で検証する。

   ```powershell
   .\Tools\SandboxTest.ps1 <manifest-dir>
   ```

2. **手動で Windows Sandbox を使う方法**: Sandbox 内で WinGet を利用可能にした上で、**管理者権限の PowerShell で `LocalManifestFiles` を有効化してから**ローカルマニフェストをインストールする。

   ```powershell
   # 管理者権限の PowerShell でローカルマニフェストを許可
   winget settings --enable LocalManifestFiles
   winget install --manifest <manifest-dir>
   ```
