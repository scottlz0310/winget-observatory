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
  ROLLING_PACE_WINDOW_HOURS,
} from "./dashboard";
import { CURRENT_FIRST_TIMER_VERSION } from "./first-timer";
import { calculateNumericMedian, DAY_MS, HOUR_MS } from "./formatters";
import { FIRST_REVIEW_MAINSTREAM_MODE } from "./mainstream-cohort";
import { QUEUE_BASIS_GLOBAL } from "./progress-csv";

export const QUEUE_FRONTIER_WINDOWS = [
  { hours: ROLLING_PACE_WINDOW_HOURS, label: "直近24時間" },
  { hours: DEFAULT_VELOCITY_WINDOW_HOURS, label: "直近7日間" },
] as const;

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
  initialMoves: (number | null)[];
  mergeMoves: (number | null)[];
  gapDays: number | null;
  gapWeeklyChange: number | null;
}

export function mergeFrontierMedian(samples: readonly ProgressSnapshotSample[]) {
  const created = samples
    .map((sample) => Date.parse(sample.CreatedAt))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  return { createdMs: calculateNumericMedian(created), sampleCount: created.length };
}

function mergeDefinition(progress: Progress): string {
  return `${CURRENT_FIRST_TIMER_VERSION}:${progress.Repository}:${progress.LookbackDays}:${SNAPSHOT_SAMPLE_LIMIT}`;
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
    definition: `${depths.Repository}:${depths.DepthsVersion}:${frontier.Mode}:${frontier.WindowDays}`,
    sampleCount: frontier.CohortCount,
  };
}

interface HistoricalFrontier {
  observedMs: number;
  createdMs: number | null;
  definition: string;
}

function compareAt(
  current: HistoricalFrontier | null,
  history: readonly HistoricalFrontier[],
  hours: number,
): { base: HistoricalFrontier; days: number } | null {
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
  const mergePoint =
    progress?.Repository && progress.LookbackDays
      ? {
          observedMs: Date.parse(progress.Timestamp ?? ""),
          createdMs: mergeMedian.createdMs,
          definition: mergeDefinition(progress),
        }
      : null;
  const mergeHistory = csvRows
    .filter((row) => row.TargetPr === "" && row.QueueBasis === QUEUE_BASIS_GLOBAL)
    .map((row) => {
      const createdMs = Date.parse(row.MergeFrontierCreatedAt ?? "");
      return {
        observedMs: parseTimestampToMs(row.Timestamp),
        createdMs: Number.isFinite(createdMs) ? createdMs : null,
        definition: row.MergeFrontierDefinition ?? "",
      };
    });
  const initialMoves = QUEUE_FRONTIER_WINDOWS.map(({ hours }) =>
    compareAt(initialPoint, initialHistory, hours),
  );
  const mergeMoves = QUEUE_FRONTIER_WINDOWS.map(({ hours }) =>
    compareAt(mergePoint, mergeHistory, hours),
  );
  const gapDays = initial && merge ? Math.abs(initial.createdMs - merge.createdMs) / DAY_MS : null;
  const initialBase = initialMoves[1]?.base;
  const mergeBase = mergeMoves[1]?.base;
  return {
    initial,
    merge,
    initialMoves: initialMoves.map((move) => move?.days ?? null),
    mergeMoves: mergeMoves.map((move) => move?.days ?? null),
    gapDays,
    gapWeeklyChange:
      gapDays !== null && initialBase?.createdMs != null && mergeBase?.createdMs != null
        ? gapDays - Math.abs(initialBase.createdMs - mergeBase.createdMs) / DAY_MS
        : null,
  };
}
