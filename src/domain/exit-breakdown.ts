/**
 * 待ち行列からの離脱の内訳を求める純粋関数。外部 I/O を行わず、src/models の型定義だけに依存する。
 */

import type { HistoryRecord } from "../models/dashboard";
import type { ExitBreakdownResult, ExitCounts } from "../models/exit-breakdown";
import { HOUR_MS, round1 } from "./formatters";

/** 内訳を出すために必要な、観測の最小間隔（これ未満は件数が少なく、1 日あたりの換算が不安定） */
export const MIN_EXIT_WINDOW_HOURS = 6;

/** 離脱内訳の算出基準となる標準ルックバック期間（1 週間 = 168 時間） */
export const DEFAULT_EXIT_WINDOW_HOURS = 168;

/** 検索クエリ用の条件（基準 PR の起票以降の離脱を数える） */
export function buildExitCountQueries(
  repository: string,
  targetCreatedIso: string,
  requiredLabels: readonly string[],
): { merged: string; closed: string } {
  const labels = requiredLabels.map((l) => `label:"${l}"`);
  const common = [
    `repo:${repository}`,
    "is:pr",
    "draft:false",
    `created:<${targetCreatedIso}`,
    ...labels,
  ];
  return {
    merged: [...common, "is:merged", `merged:>=${targetCreatedIso}`].join(" "),
    closed: [...common, "is:closed", "is:unmerged", `closed:>=${targetCreatedIso}`].join(" "),
  };
}

/**
 * 作成順の待ち件数（全オープン PR）の減少を、マージ・クローズ・その他に分解する。
 *
 * 比較する 2 回の観測は、最新の観測と、その targetHours 時間以上前の観測のうち最も新しいもの
 * （無ければ最古のもの）。どちらも内訳の記録（マージ・クローズの累積件数）がある観測に限る。
 *
 * - merged / closed: 累積件数の差（起票が基準 PR より前で、New-Package ラベルが付いた PR）
 * - other: 作成順の待ち件数の減少 − merged − closed（draft 変更・ラベル変更等による微小差。通常は 0 近傍）
 */
export function calculateExitBreakdown(
  records: HistoryRecord[],
  targetHours = DEFAULT_EXIT_WINDOW_HOURS,
): ExitBreakdownResult {
  const withCounts = records.filter(
    (r) => Number.isFinite(r.timestampMs) && r.mergedOlder != null && r.closedOlder != null,
  );
  if (withCounts.length < 2) return { available: false, reason: "no-records" };

  const latest = withCounts[withCounts.length - 1];
  let base = withCounts[0];
  for (let i = withCounts.length - 2; i >= 0; i--) {
    base = withCounts[i];
    if (latest.timestampMs - base.timestampMs >= targetHours * HOUR_MS) break;
  }

  const hours = (latest.timestampMs - base.timestampMs) / HOUR_MS;
  if (hours < MIN_EXIT_WINDOW_HOURS) return { available: false, reason: "short-window" };

  const merged = (latest.mergedOlder as number) - (base.mergedOlder as number);
  const closed = (latest.closedOlder as number) - (base.closedOlder as number);
  if (merged < 0 || closed < 0) return { available: false, reason: "inconsistent" };

  const created = base.totalAhead - latest.totalAhead;
  const counts: ExitCounts = {
    created,
    merged,
    closed,
    other: created - merged - closed,
  };
  const perDay = Object.fromEntries(
    Object.entries(counts).map(([key, value]) => [key, round1((value / hours) * 24)]),
  ) as unknown as ExitCounts;

  return {
    available: true,
    hours: round1(hours),
    baseMs: base.timestampMs,
    latestMs: latest.timestampMs,
    counts,
    perDay,
    mergeShare: created > 0 ? merged / created : null,
  };
}
