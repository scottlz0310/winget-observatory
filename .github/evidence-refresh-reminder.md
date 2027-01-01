`winget-verify-gate` が根拠にしているレビュー指摘コーパスは、直近 90 日窓の実測です。メンテナの指摘傾向とマニフェスト仕様は変わるため、四半期ごとに再取得し、ガイドと検査ルールを再構成します。

## 1. 再取得

- [ ] 収集ワークフローを実行する

  ```bash
  gh workflow run collect-feedback.yml -f states=merged,open,closed -f lookback_days=90 -f fetch_budget=2000
  ```

- [ ] 実行ログの `新規取得対象` が 0 件になるまで繰り返す（1 回の上限は 2,000 件、マージ済みとクローズは 1 窓で約 3,600 件、審査中は 2026-12-31 時点で約 4,600 件です）
  - `予算超過スキップ` は未取得が残っていても 0 件になるため、完了の判定に使えません
  - `ページング上限到達により未完了` の PR は毎回再取得されます。その件数だけが残る場合は完了です
  - 審査中の PR は、コメントが付くたびに再取得されます。新しく更新された分だけが残る状態なら完了です
- [ ] コーパスを取得する（`bun run sync:dropbox --direction download --scope feedback`）

## 2. 集計

- [ ] 対象窓を指定して集計し直す（日付は UTC で、両端を含みます）

  ```bash
  bun run collect:feedback --fetch-budget 0 --states merged,closed \
    --report-since YYYY-MM-DD --report-until YYYY-MM-DD
  ```

- [ ] 審査中の PR も含め、指摘コメントの投稿日で集計する（審査方針が変わる前の指摘が混ざらないようにするためです）

  ```bash
  bun run collect:feedback --fetch-budget 0 --states merged,open,closed --report-by comment \
    --report-since YYYY-MM-DD --report-until YYYY-MM-DD \
    --report-path data/review-feedback-report-by-comment.md
  ```

- [ ] `data/review-feedback-report.md` から、件数、カテゴリ別の発生頻度、差し戻しの有無別の起票→マージ中央値を転記する
- [ ] 全件数と `CLOSED` の総件数（指摘なしを含む）はレポートに出力されないため、`data/review-feedback.jsonl` を対象窓で絞って数える
- [ ] 配布形式別の未マージ脱落率と、状態別のカテゴリ件数を集計する（`--states merged` と `--states closed` を分けて実行します）
- [ ] 前回の値と比べ、増減の大きいカテゴリと `uncategorized` の新しい論点を確認する
- [ ] 急に増えたカテゴリは、`categoryMatches[].matchedKeywords` と本文を見て、定型文による誤分類でないか確かめる。分類規則を直したら、前回の期間も同じ規則で数え直して比べる（`--reclassify`）

## 3. 再構成

- [ ] `docs/winget-pkgs-submission-guide.md`: 根拠コーパスの期間と件数、§1 の表（審査中を含む傾向は §1.4）、チェック項目、構造的 NG 事例
- [ ] `docs/templates/winget-pkgs-pr-template.md`: 根拠の件数と記入項目
- [ ] `packages/verify-gate/src/`: 追加・変更・廃止する検査ルールとテスト
- [ ] `packages/verify-gate/src/manifest-rules.ts` の `RECOMMENDED_MANIFEST_VERSION` を [winget-pkgs の PR テンプレート](https://github.com/microsoft/winget-pkgs/blob/master/.github/PULL_REQUEST_TEMPLATE.md) と、`DEFAULT_MIN_MANIFEST_VERSION` を審査コメントで示される下限と照合する（ガイドの `CMN-02` も合わせる）
- [ ] `packages/verify-gate/skills/winget-verify-gate/SKILL.md`: 手順と `version`
- [ ] `README.md` / `packages/verify-gate/README.md`: 件数の記述
- [ ] `CHANGELOG.md` を更新し、リリースする

変更が不要な場合も、確認した期間と件数をコメントに残してから close してください。
