// ダッシュボードの表示対象リポジトリの決定（テンプレートとビルド時の絞り込みで共有する）

import { DEFAULT_REPOSITORY } from "../../src/cli/args";

export function resolveDashboardRepository(
  progress: { Repository?: string } | null | undefined,
  depths: { Repository?: string } | null | undefined,
): string {
  return progress?.Repository || depths?.Repository || DEFAULT_REPOSITORY;
}
