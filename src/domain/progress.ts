/**
 * 進捗メトリクス計測（progress）の統計集計およびスナップショット構築ロジック。
 * 外部 I/O を行わない純粋関数群であり、src/models の型定義および同一ドメインモジュールに依存する。
 */

import type {
  GitHubDetailedSearchItem,
  InterventionSpeedSummary,
  MergedCandidateSample,
  PipelineFrontMetrics,
  ProgressPercentileMetrics,
  ProgressRivalPr,
  ProgressSnapshot,
  ProgressStatsSummary,
} from "../models/progress";
import type { QueueDistribution } from "../models/queue-distribution";
import { buildGuidance, compareWithSamples, toSnapshotSamples } from "./benchmark";
import { DAY_MS, formatDateTimeWithDay } from "./formatters";

export { formatDateTimeWithDay, formatDelta, formatHumanDays } from "./formatters";
export {
  BLOCKED_LABELS,
  BLOCKED_PATTERNS,
  buildExcludedLabelQueryParts,
  buildHealthyQueryParts,
  buildMergedCandidateQueryParts,
  INVESTIGATION_LABELS,
  isBlockedLabel,
  isEligibleLabels,
  PATTERN_BLOCKED_LABELS,
  REQUIRED_LABELS,
  SPECIAL_LANE_LABELS,
  WAIVED_LABEL_PREFIX,
} from "./labels";
export {
  parseCsvRows,
  QUEUE_BASIS,
  QUEUE_BASIS_GLOBAL,
  serializeCsvRows,
  toHistoryRow,
} from "./progress-csv";
export { simulateReadySince } from "./timeline";

/**
 * パーセンタイル値を線形補間（R-7 / Excel PERCENTILE.INC 相当）で算出する。
 */
export function getPercentile(values: number[], percentile: number): number {
  if (values.length === 0) {
    throw new Error("集計対象がありません。");
  }
  if (percentile < 0 || percentile > 1) {
    throw new RangeError("パーセンタイルは 0 以上 1 以下の数値を指定してください。");
  }

  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * percentile;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const fraction = position - lower;

  return sorted[lower] + (sorted[upper] - sorted[lower]) * fraction;
}

/**
 * 収集したマージ済みサンプル群から統計値（中央値、P75、最大値）を計算する。
 */
export function calculateProgressStats(
  samples: MergedCandidateSample[],
  skippedCount = 0,
): ProgressStatsSummary | null {
  if (samples.length === 0) {
    return null;
  }

  const totalValues = samples.map((s) => s.totalDays);
  const turnValues = samples.map((s) => s.turnDays);
  const readyValues = samples.map((s) => s.days);

  const calcMetrics = (values: number[]): ProgressPercentileMetrics => {
    return {
      median: Number(getPercentile(values, 0.5).toFixed(2)),
      p75: Number(getPercentile(values, 0.75).toFixed(2)),
      max: Number(Math.max(...values).toFixed(2)),
    };
  };

  return {
    sampleCount: samples.length,
    skippedCount,
    total: calcMetrics(totalValues),
    turn: calcMetrics(turnValues),
    ready: calcMetrics(readyValues),
  };
}

/**
 * 作成順で基準 PR より前に並ぶ検索結果から、直前ライバル PR を抽出する。
 * 阻害ラベルの除外は Search クエリ（`-label:...`）側で実施済み。
 */
export function extractRivalPrs(
  items: GitHubDetailedSearchItem[],
  targetPr: number,
  limit = 5,
): ProgressRivalPr[] {
  const rivals: ProgressRivalPr[] = [];
  for (const item of items) {
    if (item.number >= targetPr) continue;

    rivals.push({
      number: item.number,
      title: item.title,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
      url: item.html_url,
    });
    if (rivals.length >= limit) break;
  }
  return rivals;
}

export interface PartitionSamplesByWindowParams {
  samples: MergedCandidateSample[];
  skippedCandidates: Array<{ mergedAt: Date }>;
  now: Date;
  lookbackDays: number;
  firstTimerLookbackDays: number;
}

export interface PartitionedSamplesByWindow {
  overallSince: Date;
  overallSamples: MergedCandidateSample[];
  overallSkippedCount: number;
  firstTimerSince: Date;
  firstTimerSamples: MergedCandidateSample[];
}

/**
 * 収集済みサンプルと除外候補を全体実績窓（既定 30 日）と初回提出者コホート窓（既定 90 日）に仕分ける。
 */
export function partitionSamplesByWindow(
  params: PartitionSamplesByWindowParams,
): PartitionedSamplesByWindow {
  const { samples, skippedCandidates, now, lookbackDays, firstTimerLookbackDays } = params;
  const overallSince = new Date(now.getTime() - lookbackDays * DAY_MS);
  const overallSinceMs = overallSince.getTime();
  const overallSamples = samples.filter((s) => new Date(s.mergedAt).getTime() >= overallSinceMs);
  const overallSkippedCount = skippedCandidates.filter(
    (s) => s.mergedAt.getTime() >= overallSinceMs,
  ).length;

  const firstTimerSince = new Date(now.getTime() - firstTimerLookbackDays * DAY_MS);
  const firstTimerSinceMs = firstTimerSince.getTime();
  const firstTimerSamples = samples.filter(
    (s) => new Date(s.mergedAt).getTime() >= firstTimerSinceMs && s.isFirstTimer === true,
  );

  return {
    overallSince,
    overallSamples,
    overallSkippedCount,
    firstTimerSince,
    firstTimerSamples,
  };
}

export interface CreateProgressSnapshotParams {
  now: Date;
  repository: string;
  targetPr: number | null;
  prTitle: string | null;
  prUrl: string | null;
  prState: string | null;
  frontNumber: number;
  frontCreatedAt: string;
  activeAhead: number | null;
  totalAhead: number;
  /** 健康なオープン PR 総数（任意） */
  healthyOpenCount?: number;
  behind: number | null;
  queueDistribution: QueueDistribution;
  totalLifetimeDays: number | null;
  turnLatencyDays: number | null;
  waitDays: number | null;
  commitCount: number | null;
  stats: ProgressStatsSummary | null;
  lookbackDays: number;
  /** 条件不成立などで比較から除いた候補数（サンプルが 0 件でも記録する） */
  skippedCount: number;
  rivals: ProgressRivalPr[];
  /** 統計に採用したサンプル（stats が null のときは空） */
  samples: MergedCandidateSample[];
  targetCreatedAt: Date | null;
  /** 基準 PR の条件成立日時（ReadyAt） */
  targetReadyAt: Date | null;
  /** 初回提出者コホートの統計サマリ（任意） */
  firstTimerStats?: ProgressStatsSummary | null;
  /** 初回提出者コホートの採用サンプル件数（任意） */
  firstTimerSampleCount?: number;
  /** 初回提出者コホートの採用サンプル配列（初回提出者窓。任意） */
  firstTimerSamples?: MergedCandidateSample[];
  /** 初回提出者コホートの集計窓（日。任意） */
  firstTimerLookbackDays?: number;
  /** パイプライン・New version の動的待機目安（任意） */
  pipelineFront?: PipelineFrontMetrics;
  /** 初動 → マージ速度分布（任意） */
  interventionSpeed?: InterventionSpeedSummary;
}

/**
 * スナップショット JSON オブジェクトを構築する。
 */
export function createProgressSnapshot(params: CreateProgressSnapshotParams): ProgressSnapshot {
  const { stats, samples, targetPr, lookbackDays, firstTimerStats } = params;
  const hasTarget =
    targetPr !== null && params.targetCreatedAt !== null && params.targetReadyAt !== null;

  return {
    Timestamp: params.now.toISOString(),
    TimestampJst: formatDateTimeWithDay(params.now),
    Repository: params.repository,
    TargetPr: targetPr,
    PrTitle: params.prTitle,
    PrUrl: params.prUrl,
    PrState: params.prState,
    FrontNumber: params.frontNumber,
    FrontCreatedAt: params.frontCreatedAt,
    ActiveAhead: params.activeAhead,
    TotalAhead: params.totalAhead,
    ...(params.healthyOpenCount !== undefined ? { HealthyOpenCount: params.healthyOpenCount } : {}),
    Behind: params.behind,
    QueueDistribution: params.queueDistribution,
    TotalLifetimeDays:
      params.totalLifetimeDays !== null ? Number(params.totalLifetimeDays.toFixed(2)) : null,
    TurnLatencyDays:
      params.turnLatencyDays !== null ? Number(params.turnLatencyDays.toFixed(2)) : null,
    WaitDays: params.waitDays !== null ? Number(params.waitDays.toFixed(2)) : null,
    CommitCount: params.commitCount,
    TotalMedianDays: stats ? stats.total.median : null,
    TotalP75Days: stats ? stats.total.p75 : null,
    TurnMedianDays: stats ? stats.turn.median : null,
    TurnP75Days: stats ? stats.turn.p75 : null,
    ReadyMedianDays: stats ? stats.ready.median : null,
    ReadyP75Days: stats ? stats.ready.p75 : null,
    TotalMaxDays: stats ? stats.total.max : null,
    TurnMaxDays: stats ? stats.turn.max : null,
    ReadyMaxDays: stats ? stats.ready.max : null,
    LookbackDays: lookbackDays,
    ...(params.pipelineFront ? { PipelineFront: params.pipelineFront } : {}),
    ...(params.interventionSpeed ? { InterventionSpeed: params.interventionSpeed } : {}),
    FirstTimerLookbackDays: params.firstTimerLookbackDays ?? lookbackDays,
    SampleCount: stats ? stats.sampleCount : 0,
    SkippedCount: params.skippedCount,
    Rivals: params.rivals.map((r) => ({
      Number: r.number,
      Title: r.title,
      Url: r.url,
      CreatedAt: r.createdAt,
      UpdatedAt: r.updatedAt,
    })),
    Samples: stats ? toSnapshotSamples(samples, targetPr) : [],
    Comparison:
      stats && hasTarget && params.targetCreatedAt && params.targetReadyAt
        ? compareWithSamples(samples, {
            number: targetPr,
            createdAt: params.targetCreatedAt,
            readyAt: params.targetReadyAt,
          })
        : null,
    Guidance:
      stats &&
      hasTarget &&
      params.totalLifetimeDays !== null &&
      params.turnLatencyDays !== null &&
      params.waitDays !== null
        ? buildGuidance(stats, samples, {
            totalDays: params.totalLifetimeDays,
            turnDays: params.turnLatencyDays,
            readyDays: params.waitDays,
          })
        : null,
    FirstTimerMedianDays: firstTimerStats ? firstTimerStats.total.median : null,
    FirstTimerP75Days: firstTimerStats ? firstTimerStats.total.p75 : null,
    FirstTimerTurnMedianDays: firstTimerStats ? firstTimerStats.turn.median : null,
    FirstTimerTurnP75Days: firstTimerStats ? firstTimerStats.turn.p75 : null,
    FirstTimerSampleCount:
      params.firstTimerSampleCount ?? (firstTimerStats ? firstTimerStats.sampleCount : 0),
    ...(params.firstTimerSamples !== undefined
      ? { FirstTimerSamples: toSnapshotSamples(params.firstTimerSamples, targetPr) }
      : {}),
  };
}
