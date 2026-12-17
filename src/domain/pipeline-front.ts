/**
 * ラベルトリアージ＋前線観察によるパイプライン・New version の動的待機目安を算出する純粋ドメインロジック (#225)。
 * 外部 I/O を行わない純粋関数群。
 */

import type {
  GitHubDetailedSearchItem,
  PipelineFrontMetrics,
  ProgressTimelineEvent,
} from "../models/progress";
import { round1 } from "./formatters";
import {
  buildExcludedLabelQueryParts,
  NEW_MANIFEST_LABEL,
  NEW_PACKAGE_LABEL,
  VALIDATION_COMPLETED_LABEL,
} from "./labels";

const HOUR_MS = 3_600_000;

function formatSearchIso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function calcPercentile(sortedAsc: readonly number[], ratio: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = (sortedAsc.length - 1) * ratio;
  const low = Math.floor(idx);
  const high = Math.ceil(idx);
  if (low === high) return sortedAsc[low];
  return sortedAsc[low] + (sortedAsc[high] - sortedAsc[low]) * (idx - low);
}

/**
 * 未着手前線（主要トリアージラベル未付与のオープン PR）検索クエリを構築する。
 */
export function buildUnlabeledQueueQuery(repository: string, sinceMs: number): string {
  return [
    `repo:${repository}`,
    "is:pr",
    "is:open",
    "draft:false",
    `-label:"${NEW_PACKAGE_LABEL}"`,
    `-label:"${NEW_MANIFEST_LABEL}"`,
    `-label:"${VALIDATION_COMPLETED_LABEL}"`,
    `created:>=${formatSearchIso(sinceMs)}`,
    ...buildExcludedLabelQueryParts(),
  ].join(" ");
}

/**
 * 直近で Validation-Completed が付与されたオープン PR 検索クエリを構築する。
 */
export function buildValidationPassedRecentQuery(repository: string, sinceMs: number): string {
  return [
    `repo:${repository}`,
    "is:pr",
    "is:open",
    "draft:false",
    `label:"${VALIDATION_COMPLETED_LABEL}"`,
    `created:>=${formatSearchIso(sinceMs)}`,
    ...buildExcludedLabelQueryParts(),
  ].join(" ");
}

/**
 * 直近でマージされた New version（New-Manifest あり・New-Package なし）検索クエリを構築する。
 */
export function buildNewVersionMergedQuery(repository: string, sinceMs: number): string {
  return [
    `repo:${repository}`,
    "is:pr",
    "is:merged",
    "draft:false",
    `label:"${NEW_MANIFEST_LABEL}"`,
    `-label:"${NEW_PACKAGE_LABEL}"`,
    `merged:>=${formatSearchIso(sinceMs)}`,
    ...buildExcludedLabelQueryParts(),
  ].join(" ");
}

/**
 * 最古のラベル未付与オープン PR の経過時間（時間）を算出する。
 */
export function calculateUnlabeledLagHours(
  oldestCreatedAtIso: string | null | undefined,
  nowMs: number,
): number | null {
  if (!oldestCreatedAtIso) return null;
  const createdMs = Date.parse(oldestCreatedAtIso);
  if (!Number.isFinite(createdMs)) return null;
  return Math.max(0, round1((nowMs - createdMs) / HOUR_MS));
}

/**
 * タイムラインイベントから Validation-Completed ラベル付与までの所要時間（時間）を抽出する。
 */
export function extractValidationCompletedDurationHours(
  createdAtIso: string,
  timeline: readonly ProgressTimelineEvent[],
): number | null {
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return null;

  let earliestLabeledMs: number | null = null;
  for (const ev of timeline) {
    if (ev.event !== "labeled" || ev.label?.name !== VALIDATION_COMPLETED_LABEL) continue;
    const evMs = Date.parse(ev.created_at);
    if (!Number.isFinite(evMs) || evMs < createdMs) continue;
    if (earliestLabeledMs === null || evMs < earliestLabeledMs) {
      earliestLabeledMs = evMs;
    }
  }

  if (earliestLabeledMs === null) return null;
  return Math.max(0, round1((earliestLabeledMs - createdMs) / HOUR_MS));
}

/**
 * 観測した前線データ一式から PipelineFrontMetrics を集計する。
 */
export function summarizePipelineFrontMetrics(input: {
  nowMs: number;
  oldestUnlabeledItem: Pick<GitHubDetailedSearchItem, "number" | "created_at"> | null;
  validationPassHoursList: readonly number[];
  mergedNewVersionItems: readonly {
    created_at: string;
    pull_request?: GitHubDetailedSearchItem["pull_request"];
  }[];
}): PipelineFrontMetrics {
  const unlabeledLagHours = calculateUnlabeledLagHours(
    input.oldestUnlabeledItem?.created_at,
    input.nowMs,
  );
  const unlabeledOldestPrNumber =
    unlabeledLagHours !== null && input.oldestUnlabeledItem
      ? input.oldestUnlabeledItem.number
      : null;

  const validPassSorted = input.validationPassHoursList
    .filter((h) => Number.isFinite(h) && h >= 0)
    .sort((a, b) => a - b);
  const validationMedian = calcPercentile(validPassSorted, 0.5);

  const mergeDurations: number[] = [];
  for (const item of input.mergedNewVersionItems) {
    const mergedAtIso = item.pull_request?.merged_at;
    if (!mergedAtIso) continue;
    const createdMs = Date.parse(item.created_at);
    const mergedMs = Date.parse(mergedAtIso);
    if (!Number.isFinite(createdMs) || !Number.isFinite(mergedMs) || mergedMs < createdMs) {
      continue;
    }
    mergeDurations.push((mergedMs - createdMs) / HOUR_MS);
  }
  mergeDurations.sort((a, b) => a - b);
  const mergeMedian = calcPercentile(mergeDurations, 0.5);
  const mergeP75 = calcPercentile(mergeDurations, 0.75);

  return {
    UnlabeledLagHours: unlabeledLagHours,
    UnlabeledOldestPrNumber: unlabeledOldestPrNumber,
    ValidationPassHours: validationMedian !== null ? round1(validationMedian) : null,
    ValidationSampleCount: validPassSorted.length,
    NewVersionMergeMedianHours: mergeMedian !== null ? round1(mergeMedian) : null,
    NewVersionMergeP75Hours: mergeP75 !== null ? round1(mergeP75) : null,
    NewVersionSampleCount: mergeDurations.length,
  };
}
