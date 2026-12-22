`winget-verify-gate` が根拠にしているレビュー指摘コーパスは、直近 90 日窓の実測です。メンテナの指摘傾向とマニフェスト仕様は変わるため、四半期ごとに再取得し、ガイドと検査ルールを再構成します。

## 1. 再取得

- [ ] 収集ワークフローを実行する

  ```bash
  gh workflow run collect-feedback.yml -f states=merged,closed -f lookback_days=90 -f fetch_budget=2000
  ```

- [ ] 実行ログの `新規取得対象` が 0 件になるまで繰り返す（1 回の上限は 2,000 件、1 窓は約 3,600 件です）
  - `予算超過スキップ` は未取得が残っていても 0 件になるため、完了の判定に使えません
  - `ページング上限到達により未完了` の PR は毎回再取得されます。その件数だけが残る場合は完了です
- [ ] コーパスを取得する（`bun run sync:dropbox --direction download --scope feedback`）

## 2. 集計

> [!WARNING]
> `review-feedback-report.md` は対象窓ではなく**蓄積コーパス全体**を集計します。件数をガイドへ転記する前に、収集クエリと同じ日付（`MERGED` は `mergedAt`、`CLOSED` は `updatedAt`）で対象窓に絞ってください。`createdAt` で絞ると値が歪みます。

- [ ] 対象窓の件数（全件・`MERGED`・`CLOSED`・差し戻し・ブロッキング・指摘コメント）を集計する
- [ ] カテゴリ別の発生頻度と、配布形式別の未マージ脱落率を集計する
- [ ] 差し戻しの有無別の起票→マージ中央値を集計する（レポートには出力されません。`no-feedback` 行も使います）
- [ ] 前回の値と比べ、増減の大きいカテゴリと `uncategorized` の新しい論点を確認する

## 3. 再構成

- [ ] `docs/winget-pkgs-submission-guide.md`: 根拠コーパスの期間と件数、§1 の表、チェック項目、構造的 NG 事例
- [ ] `docs/templates/winget-pkgs-pr-template.md`: 根拠の件数と記入項目
- [ ] `packages/verify-gate/src/`: 追加・変更・廃止する検査ルールとテスト（`ManifestVersion` の最新値を含む）
- [ ] `packages/verify-gate/skills/winget-verify-gate/SKILL.md`: 手順と `version`
- [ ] `README.md` / `packages/verify-gate/README.md`: 件数の記述
- [ ] `CHANGELOG.md` を更新し、リリースする

変更が不要な場合も、確認した期間と件数をコメントに残してから close してください。
