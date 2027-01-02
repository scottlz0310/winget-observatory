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

/** ラベル付与の目安の標本にする PR の、起票日の範囲（日） */
export const LANE_LABEL_CREATED_LOOKBACK_DAYS = 7;
/** ラベル付与の目安の標本として、更新の新しい順に調べる PR の上限（件） */
export const LANE_LABEL_CANDIDATE_LIMIT = 100;
/** ラベル付与の目安に使う、付与時刻の範囲（時間） */
export const LANE_LABEL_WINDOW_HOURS = 12;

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
 * レーンのラベル（New-Package / New-Manifest）が付いた PR の検索クエリを構築する。
 * 付与までの時間は状態や阻害ラベルに関係しないため、オープン以外や阻害中の PR も含める。
 */
export function buildLaneLabeledQuery(repository: string, sinceMs: number): string {
  return [
    `repo:${repository}`,
    "is:pr",
    "draft:false",
    `label:"${NEW_PACKAGE_LABEL}","${NEW_MANIFEST_LABEL}"`,
    `created:>=${formatSearchIso(sinceMs)}`,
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
 * タイムラインから、起票後に対象ラベルのいずれかが最初に付いた時刻を返す。
 */
function findFirstLabeledMs(
  createdMs: number,
  timeline: readonly ProgressTimelineEvent[],
  labelNames: readonly string[],
): number | null {
  if (!Number.isFinite(createdMs)) return null;
  let earliestMs: number | null = null;
  for (const ev of timeline) {
    if (ev.event !== "labeled" || !ev.label || !labelNames.includes(ev.label.name)) continue;
    const evMs = Date.parse(ev.created_at);
    if (!Number.isFinite(evMs) || evMs < createdMs) continue;
    if (earliestMs === null || evMs < earliestMs) {
      earliestMs = evMs;
    }
  }
  return earliestMs;
}

/**
 * タイムラインイベントから Validation-Completed ラベル付与までの所要時間（時間）を抽出する。
 */
export function extractValidationCompletedDurationHours(
  createdAtIso: string,
  timeline: readonly ProgressTimelineEvent[],
): number | null {
  const createdMs = Date.parse(createdAtIso);
  const labeledMs = findFirstLabeledMs(createdMs, timeline, [VALIDATION_COMPLETED_LABEL]);
  return labeledMs === null ? null : round1((labeledMs - createdMs) / HOUR_MS);
}

/**
 * 直近 `LANE_LABEL_WINDOW_HOURS` 時間にレーンのラベルが付いた PR について、起票から付与までの時間（時間）を集める。
 * 起票日時ではなく付与の時刻で選ぶ。起票の新しい順に選ぶと、早く付いた PR だけが入り、短く見えるため。
 */
export function collectLaneLabelHours(
  items: readonly { createdAt: string; timeline: readonly ProgressTimelineEvent[] }[],
  nowMs: number,
): number[] {
  const labeledSinceMs = nowMs - LANE_LABEL_WINDOW_HOURS * HOUR_MS;
  const hours: number[] = [];
  for (const item of items) {
    const createdMs = Date.parse(item.createdAt);
    const labeledMs = findFirstLabeledMs(createdMs, item.timeline, [
      NEW_PACKAGE_LABEL,
      NEW_MANIFEST_LABEL,
    ]);
    if (labeledMs !== null && labeledMs >= labeledSinceMs) {
      hours.push((labeledMs - createdMs) / HOUR_MS);
    }
  }
  return hours;
}

/**
 * 観測した前線データ一式から PipelineFrontMetrics を集計する。
 */
export function summarizePipelineFrontMetrics(input: {
  laneLabelHoursList: readonly number[];
  validationPassHoursList: readonly number[];
  mergedNewVersionItems: readonly {
    created_at: string;
    pull_request?: GitHubDetailedSearchItem["pull_request"];
  }[];
}): PipelineFrontMetrics {
  const laneLabelSorted = [...input.laneLabelHoursList].sort((a, b) => a - b);
  const laneLabelMedian = calcPercentile(laneLabelSorted, 0.5);
  const laneLabelP75 = calcPercentile(laneLabelSorted, 0.75);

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
    LaneLabelMedianHours: laneLabelMedian !== null ? round1(laneLabelMedian) : null,
    LaneLabelP75Hours: laneLabelP75 !== null ? round1(laneLabelP75) : null,
    LaneLabelSampleCount: laneLabelSorted.length,
    ValidationPassHours: validationMedian !== null ? round1(validationMedian) : null,
    ValidationSampleCount: validPassSorted.length,
    NewVersionMergeMedianHours: mergeMedian !== null ? round1(mergeMedian) : null,
    NewVersionMergeP75Hours: mergeP75 !== null ? round1(mergeP75) : null,
    NewVersionSampleCount: mergeDurations.length,
  };
}
