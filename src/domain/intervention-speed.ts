/**
 * 「メンテナ初動（初回人間介入）→ 最終マージ」区間の速度分布（4 区分バケット・P50/P75・母集団×手直し有無フィルタ）を
 * 集計する純粋ドメインロジック (#228)。
 * 外部 I/O を行わない純粋関数群。
 */

import type {
  InterventionSpeedCohortSet,
  InterventionSpeedDistribution,
  InterventionSpeedSummary,
  MergedCandidateSample,
} from "../models/progress";
import { DAY_MS, round1 } from "./formatters";

export type InterventionSpeedSampleOutcome =
  | { kind: "ok"; days: number; noIntervention: boolean }
  | { kind: "unmeasured" }
  | { kind: "excluded" };

function calcPercentile(sortedAsc: readonly number[], ratio: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = (sortedAsc.length - 1) * ratio;
  const low = Math.floor(idx);
  const high = Math.ceil(idx);
  if (low === high) return sortedAsc[low];
  return sortedAsc[low] + (sortedAsc[high] - sortedAsc[low]) * (idx - low);
}

/**
 * 1 件のマージ済みサンプルから「初動 → マージ」所要日数（日数）を算出する。
 * - `firstHumanInterventionAt === undefined`: 未計測（旧版キャッシュ）
 * - `firstHumanInterventionAt === null`: 計測済み・事前介入なし即マージ（0.0日）
 * - `mergedAt < firstHumanInterventionAt` または日時不正: 異常データとして除外
 */
export function evaluateInterventionToMergeDays(
  sample: Pick<MergedCandidateSample, "mergedAt" | "firstHumanInterventionAt">,
): InterventionSpeedSampleOutcome {
  if (sample.firstHumanInterventionAt === undefined) {
    return { kind: "unmeasured" };
  }
  if (sample.firstHumanInterventionAt === null) {
    const mergedMs = Date.parse(sample.mergedAt);
    if (!Number.isFinite(mergedMs)) {
      return { kind: "excluded" };
    }
    return { kind: "ok", days: 0, noIntervention: true };
  }

  const mergedMs = Date.parse(sample.mergedAt);
  const intervMs = Date.parse(sample.firstHumanInterventionAt);
  if (!Number.isFinite(mergedMs) || !Number.isFinite(intervMs) || mergedMs < intervMs) {
    return { kind: "excluded" };
  }

  return {
    kind: "ok",
    days: (mergedMs - intervMs) / DAY_MS,
    noIntervention: false,
  };
}

/**
 * 指定されたサンプル配列から「初動 → マージ」の 4 区分バケット・パーセンタイルを集計する。
 */
export function aggregateInterventionSpeedDistribution(
  samples: readonly MergedCandidateSample[],
): InterventionSpeedDistribution {
  const durations: number[] = [];
  let noInterventionCount = 0;
  let excludedCount = 0;
  let unmeasuredCount = 0;

  let within24h = 0;
  let days1to3 = 0;
  let days4to14 = 0;
  let over15d = 0;

  for (const sample of samples) {
    const outcome = evaluateInterventionToMergeDays(sample);
    if (outcome.kind === "unmeasured") {
      unmeasuredCount++;
      continue;
    }
    if (outcome.kind === "excluded") {
      excludedCount++;
      continue;
    }

    durations.push(outcome.days);
    if (outcome.noIntervention) {
      noInterventionCount++;
    }

    if (outcome.days <= 1.0) {
      within24h++;
    } else if (outcome.days <= 3.0) {
      days1to3++;
    } else if (outcome.days <= 14.0) {
      days4to14++;
    } else {
      over15d++;
    }
  }

  const sampleCount = durations.length;
  durations.sort((a, b) => a - b);
  const median = calcPercentile(durations, 0.5);
  const p75 = calcPercentile(durations, 0.75);

  const toBucket = (count: number) => ({
    count,
    pct: sampleCount > 0 ? round1((count / sampleCount) * 100) : 0,
  });

  return {
    sampleCount,
    noInterventionCount,
    excludedCount,
    unmeasuredCount,
    medianDays: median !== null ? round1(median) : null,
    p75Days: p75 !== null ? round1(p75) : null,
    buckets: {
      within24h: toBucket(within24h),
      days1to3: toBucket(days1to3),
      days4to14: toBucket(days4to14),
      over15d: toBucket(over15d),
    },
  };
}

function buildCohortSet(samples: readonly MergedCandidateSample[]): InterventionSpeedCohortSet {
  return {
    all: aggregateInterventionSpeedDistribution(samples),
    singleCommit: aggregateInterventionSpeedDistribution(
      samples.filter((s) => s.commitCount === 1),
    ),
    multiCommit: aggregateInterventionSpeedDistribution(samples.filter((s) => s.commitCount > 1)),
  };
}

/**
 * 全体（30日）と初回提出者（90日）それぞれのコミット数別（すべて / 1コミット / 複数コミット）速度分布を構築する。
 */
export function buildInterventionSpeedSummary(params: {
  overallSamples: readonly MergedCandidateSample[];
  firstTimerSamples: readonly MergedCandidateSample[];
}): InterventionSpeedSummary {
  return {
    overall: buildCohortSet(params.overallSamples),
    firstTimer: buildCohortSet(params.firstTimerSamples),
  };
}
