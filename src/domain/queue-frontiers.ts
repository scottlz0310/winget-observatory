import type { DepthsSnapshot } from "../models/depths";
import type {
  ProgressHistoryRow,
  ProgressSnapshot,
  ProgressSnapshotSample,
} from "../models/progress";
import { SNAPSHOT_SAMPLE_LIMIT } from "./benchmark";
import {
  DEFAULT_VELOCITY_WINDOW_HOURS,
  parseTimestampToMs,
  ROLLING_PACE_TOLERANCE_HOURS,
} from "./dashboard";
import { CURRENT_FIRST_TIMER_VERSION } from "./first-timer";
import { calculateNumericMedian, DAY_MS, HOUR_MS } from "./formatters";
import { isBotActor } from "./intervention";
import { FIRST_REVIEW_MAINSTREAM_MODE } from "./mainstream-cohort";
import { QUEUE_BASIS_GLOBAL } from "./progress-csv";

type Progress = Partial<ProgressSnapshot>;
type Depths = Partial<DepthsSnapshot>;

export interface FrontierObservation {
  observedMs: number;
  createdMs: number | null;
  definition: string;
  sampleCount: number;
}

export interface QueueFrontier {
  createdMs: number;
  sampleCount: number;
  scope: string;
}

export interface QueueFrontiers {
  initial: QueueFrontier | null;
  merge: QueueFrontier | null;
  gapDays: number | null;
  gapWeeklyChange: number | null;
}

export function mergeFrontierMedian(samples: readonly ProgressSnapshotSample[]) {
  const created = samples
    .filter((sample) => !isBotActor({ __typename: sample.AuthorType, login: sample.Author }))
    .map((sample) => Date.parse(sample.CreatedAt))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  return { createdMs: calculateNumericMedian(created), sampleCount: created.length };
}

function mergeDefinition(progress: Progress): string {
  return `${CURRENT_FIRST_TIMER_VERSION}:${progress.Repository}:${progress.LookbackDays}:${SNAPSHOT_SAMPLE_LIMIT}:nobot`;
}

export function mergeFrontierHistoryFields(
  snapshot: ProgressSnapshot,
): Pick<ProgressHistoryRow, "MergeFrontierDefinition" | "MergeFrontierCreatedAt"> {
  if (snapshot.TargetPr !== null) return {};
  const { createdMs } = mergeFrontierMedian(snapshot.Samples);
  return {
    MergeFrontierDefinition: mergeDefinition(snapshot),
    MergeFrontierCreatedAt: createdMs === null ? "" : new Date(createdMs).toISOString(),
  };
}

/**
 * 速度比較で同一定義とみなす DepthsVersion。v11 の事務コマンド除外は全提出者の P50 への影響が
 * 小さいため、v10 の履歴と比較を続ける。
 */
function comparableInitialVersion(version: number): number {
  return version === 11 ? 10 : version;
}

export function initialFrontierObservation(depths: Depths | null): FrontierObservation | null {
  const frontier = depths?.AllAuthorsFirstReviewFrontier;
  if (
    !depths?.Repository ||
    !depths.DepthsVersion ||
    !depths.Timestamp ||
    frontier?.Mode !== FIRST_REVIEW_MAINSTREAM_MODE
  )
    return null;
  const observedMs = Date.parse(depths.Timestamp);
  const createdMs = Date.parse(frontier.MedianCreatedAt ?? "");
  if (!Number.isFinite(observedMs)) return null;
  return {
    observedMs,
    createdMs: frontier.CohortCount > 0 && Number.isFinite(createdMs) ? createdMs : null,
    definition: `${depths.Repository}:${comparableInitialVersion(depths.DepthsVersion)}:${frontier.Mode}:${frontier.WindowDays}`,
    sampleCount: frontier.CohortCount,
  };
}

export interface HistoricalFrontier {
  observedMs: number;
  createdMs: number | null;
  definition: string;
}

export interface FrontierComparison {
  base: HistoricalFrontier;
  days: number;
}

/** 比較基準と現在値の定義が一致し、間に定義変更を挟まない場合だけ、`hours` 前との起票日差を返す */
export function compareFrontierAt(
  current: HistoricalFrontier | null,
  history: readonly HistoricalFrontier[],
  hours: number,
): FrontierComparison | null {
  if (current?.createdMs == null || !Number.isFinite(current.observedMs)) return null;
  const targetMs = current.observedMs - hours * HOUR_MS;
  let distance = ROLLING_PACE_TOLERANCE_HOURS * HOUR_MS;
  let base: HistoricalFrontier | null = null;
  for (const point of history) {
    const diff = Math.abs(targetMs - point.observedMs);
    if (point.observedMs >= current.observedMs || !Number.isFinite(diff) || diff > distance)
      continue;
    distance = diff;
    base = point;
  }
  if (
    base?.createdMs == null ||
    base.definition !== current.definition ||
    history.some(
      (point) =>
        point.observedMs > base.observedMs &&
        point.observedMs < current.observedMs &&
        point.definition !== current.definition,
    )
  )
    return null;
  return { base, days: (current.createdMs - base.createdMs) / DAY_MS };
}

export function currentMergePoint(progress: Progress | null): HistoricalFrontier | null {
  if (!progress?.Repository || !progress.LookbackDays) return null;
  return {
    observedMs: Date.parse(progress.Timestamp ?? ""),
    createdMs: mergeFrontierMedian(progress.Samples ?? []).createdMs,
    definition: mergeDefinition(progress),
  };
}

export function mergeHistoryPoints(csvRows: readonly ProgressHistoryRow[]): HistoricalFrontier[] {
  return csvRows
    .filter((row) => row.TargetPr === "" && row.QueueBasis === QUEUE_BASIS_GLOBAL)
    .map((row) => {
      const createdMs = Date.parse(row.MergeFrontierCreatedAt ?? "");
      return {
        observedMs: parseTimestampToMs(row.Timestamp),
        createdMs: Number.isFinite(createdMs) ? createdMs : null,
        definition: row.MergeFrontierDefinition ?? "",
      };
    });
}

export function calculateQueueFrontiers(
  progress: Progress | null,
  depths: Depths | null,
  initialHistory: readonly FrontierObservation[],
  csvRows: readonly ProgressHistoryRow[],
): QueueFrontiers {
  const initialPoint =
    progress?.Repository === depths?.Repository ? initialFrontierObservation(depths) : null;
  const initial =
    initialPoint?.createdMs == null
      ? null
      : {
          createdMs: initialPoint.createdMs,
          sampleCount: initialPoint.sampleCount,
          scope: `全提出者・直近${depths?.AllAuthorsFirstReviewFrontier?.WindowDays}日の初回人間介入`,
        };
  const mergeMedian = mergeFrontierMedian(progress?.Samples ?? []);
  const merge =
    mergeMedian.createdMs === null
      ? null
      : {
          createdMs: mergeMedian.createdMs,
          sampleCount: mergeMedian.sampleCount,
          scope: `全提出者・採用マージの最新最大${SNAPSHOT_SAMPLE_LIMIT}件`,
        };
  const mergePoint = currentMergePoint(progress);
  const mergeHistory = mergeHistoryPoints(csvRows);
  const weekHours = DEFAULT_VELOCITY_WINDOW_HOURS;
  const initialBase = compareFrontierAt(initialPoint, initialHistory, weekHours)?.base;
  const mergeBase = compareFrontierAt(mergePoint, mergeHistory, weekHours)?.base;
  const gapDays = initial && merge ? Math.abs(initial.createdMs - merge.createdMs) / DAY_MS : null;
  return {
    initial,
    merge,
    gapDays,
    gapWeeklyChange:
      gapDays !== null && initialBase?.createdMs != null && mergeBase?.createdMs != null
        ? gapDays - Math.abs(initialBase.createdMs - mergeBase.createdMs) / DAY_MS
        : null,
  };
}
