/**
 * 作成順の待ち行列を起票日（JST）ごとに集計し、表示範囲へまとめる純粋関数群。
 */

import type {
  OpenQueuePr,
  QueueAnchorKind,
  QueueDayCount,
  QueueDistribution,
  QueueDistributionAnchor,
  QueueHistogram,
} from "../models/queue-distribution";
import { DAY_MS, formatJstDate, round1, toJstEpochDay, toJstStartOfDayMs } from "./formatters";
import { isEligibleLabels } from "./labels";

/** 大底（またはマージ前線）の起票日より何日前までを日別に表示するか */
export const QUEUE_FRONT_MARGIN_DAYS = 3;

/**
 * 平滑化した大底より何日前までを日別表示の限度にするか（大底フォールバック時用）。
 * 古い PR が健康に戻ると生の大底は数十日単位で逆戻りするため、そのまま下限にすると軸が伸びる。
 */
export const QUEUE_MAX_DAYS_BEFORE_SMOOTHED_FRONT = 14;

/** 前線基準（初動前線 P50 / 健康 PR P95）で、アンカーより何日前までを日別表示の基本下限にするか */
export const QUEUE_ANCHOR_LOOKBACK_DAYS = 14;

/** 前線基準でマージ前線など補助ラインを含める場合の下限キャップ（アンカーより最大何日前まで） */
export const QUEUE_ANCHOR_MAX_LOOKBACK_DAYS = 21;

/** 初動前線 P50 をアンカー採用するための最小コホート件数（単発外れ値耐性を保つ下限） */
export const INITIAL_FRONTIER_MIN_SAMPLE_COUNT = 5;

/** 健康オープン PR の古い側 P95（5% 点）をフォールバック算出するための最小健康 PR 件数 */
export const HEALTHY_P95_MIN_SAMPLE_COUNT = 20;

/** 健康オープン PR の古い側下端パーセンタイル比率（5% 点 ＝ 経過日数 P95） */
export const HEALTHY_P95_OLDEST_RATIO = 0.05;

export interface ResolveQueueAnchorParams {
  /** プライマリ: 全提出者の初動前線 P50（起票日時 UTC ミリ秒） */
  initialFrontierMs?: number | null;
  /** プライマリのコホート件数（指定時は minInitialFrontierSampleCount 以上を要求） */
  initialFrontierSampleCount?: number | null;
  /** 旧スナップショット互換: 初回提出者限定の初動前線 P50（起票日時 UTC ミリ秒） */
  firstTimerInitialFrontierMs?: number | null;
  /** 初回提出者限定のコホート件数（指定時は minInitialFrontierSampleCount 以上を要求） */
  firstTimerInitialFrontierSampleCount?: number | null;
  /** セカンダリ算出用の起票日別分布 */
  days?: readonly QueueDayCount[];
  /** ターシャリ: 168h 平滑正常底（UTC ミリ秒） */
  smoothedFrontMs?: number | null;
  /** 最終フォールバック: 生の健康的大底の起票日時（UTC ミリ秒または ISO 文字列） */
  rawFrontCreatedAt?: number | string | null;
  /**
   * 観測時点または基準 PR の起票時刻（UTC ミリ秒）。
   * 指定時は `createdMs < baseMs` を満たす候補のみを採用し、すでに基準 PR を通過済みの候補は
   * 次の優先順位へフォールバックする（全候補が通過済みの場合は生の健康的大底へフォールバック）。
   */
  baseMs?: number | null;
  /**
   * true の場合は初回提出者限定の初動前線 P50 を全提出者より優先する（任意 PR 照会用）。
   * 省略時・false は全提出者の初動前線 P50 を優先する（全キュー分布・壁の厚み用）。
   */
  preferFirstTimerFrontier?: boolean;
  /** 初動前線 P50 採用の最小コホート件数（既定 5） */
  minInitialFrontierSampleCount?: number;
  /** 健康 PR P95 算出の最小健康 PR 件数（既定 20） */
  minP95SampleCount?: number;
}

export interface QueueHistogramOptions {
  /** プライマリアンカー: 全提出者の初動前線 P50（起票日時 UTC ミリ秒） */
  initialFrontierMs?: number | null;
  /** 全提出者・初動前線のコホート件数 */
  initialFrontierSampleCount?: number | null;
  /** 旧スナップショット互換アンカー: 初回提出者限定の初動前線 P50（起票日時 UTC ミリ秒） */
  firstTimerInitialFrontierMs?: number | null;
  /** 初回提出者・初動前線のコホート件数 */
  firstTimerInitialFrontierSampleCount?: number | null;
  /** 補助ライン: マージ前線 P50（起票日時 UTC ミリ秒。表示下限に収めるため参照） */
  mergeFrontierMs?: number | null;
  /** ターシャリフォールバック: 168h 平滑正常底（UTC ミリ秒） */
  smoothedFrontMs?: number | null;
}

const emptyDay = (date: string): QueueDayCount => ({ Date: date, Healthy: 0, Unhealthy: 0 });

const epochDayToDate = (day: number): string => formatJstDate(day * DAY_MS);

function buildAnchor(kind: QueueAnchorKind, createdMs: number): QueueDistributionAnchor {
  return {
    kind,
    createdMs,
    date: formatJstDate(createdMs),
    dayStartMs: toJstStartOfDayMs(createdMs),
  };
}

function parseOptionalMs(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function isBeforeBase(createdMs: number, baseMs: number | null): boolean {
  return baseMs === null || createdMs < baseMs;
}

function meetsMinSampleCount(sampleCount: number | null | undefined, minCount: number): boolean {
  if (sampleCount === undefined) return true;
  return sampleCount !== null && Number.isFinite(sampleCount) && sampleCount >= minCount;
}

/**
 * 起票日別分布から、健康オープン PR の古い側 5% 点（経過日数 P95）に該当する
 * JST 暦日の 00:00 JST（UTC ミリ秒）を算出する。
 * 健康 PR が minSampleCount 未満（既定 20 件）の場合は null を返す。
 */
export function calculateHealthyP95AnchorMs(
  days: readonly QueueDayCount[],
  minSampleCount = HEALTHY_P95_MIN_SAMPLE_COUNT,
): number | null {
  const sorted = [...days]
    .filter((d) => d.Healthy > 0)
    .sort((a, b) => a.Date.localeCompare(b.Date));
  const totalHealthy = sorted.reduce((acc, d) => acc + d.Healthy, 0);
  if (totalHealthy < minSampleCount) return null;

  const targetIndex = Math.round((totalHealthy - 1) * HEALTHY_P95_OLDEST_RATIO);
  let cumulative = 0;
  for (const day of sorted) {
    cumulative += day.Healthy;
    if (cumulative > targetIndex) {
      const ms = Date.parse(`${day.Date}T00:00:00+09:00`);
      return Number.isFinite(ms) ? ms : null;
    }
  }
  return null;
}

/**
 * 優先順（全提出者・初動前線 P50 → 初回提出者・初動前線 P50 → 健康オープン PR P95 →
 * 168h 平滑正常底 → 生の健康的大底。`preferFirstTimerFrontier: true` 時は初回提出者を先頭）で
 * 基準アンカーを解決する。
 * `baseMs` が指定された場合は `createdMs < baseMs` を満たす候補のみを採用し、
 * 通過済みの候補は次順位へフォールバックする（全候補が通過済みの場合は生の健康的大底を返す）。
 */
export function resolveQueueAnchor(
  params: ResolveQueueAnchorParams,
): QueueDistributionAnchor | null {
  const baseMs = parseOptionalMs(params.baseMs);
  const minInitialCount = params.minInitialFrontierSampleCount ?? INITIAL_FRONTIER_MIN_SAMPLE_COUNT;

  const allAuthorsCandidate = {
    kind: "initial-frontier" as const,
    ms: parseOptionalMs(params.initialFrontierMs),
    sampleCount: params.initialFrontierSampleCount,
  };
  const firstTimerCandidate = {
    kind: "initial-frontier-first-timer" as const,
    ms: parseOptionalMs(params.firstTimerInitialFrontierMs),
    sampleCount: params.firstTimerInitialFrontierSampleCount,
  };
  const frontierCandidates = params.preferFirstTimerFrontier
    ? [firstTimerCandidate, allAuthorsCandidate]
    : [allAuthorsCandidate, firstTimerCandidate];

  for (const candidate of frontierCandidates) {
    if (
      candidate.ms !== null &&
      meetsMinSampleCount(candidate.sampleCount, minInitialCount) &&
      isBeforeBase(candidate.ms, baseMs)
    ) {
      return buildAnchor(candidate.kind, candidate.ms);
    }
  }

  if (params.days && params.days.length > 0) {
    const p95Ms = calculateHealthyP95AnchorMs(params.days, params.minP95SampleCount);
    if (p95Ms !== null && isBeforeBase(p95Ms, baseMs)) {
      return buildAnchor("healthy-p95", p95Ms);
    }
  }

  const smoothedMs = parseOptionalMs(params.smoothedFrontMs);
  if (smoothedMs !== null && isBeforeBase(smoothedMs, baseMs)) {
    return buildAnchor("smoothed-bottom", smoothedMs);
  }

  const rawFrontMs = parseOptionalMs(params.rawFrontCreatedAt);
  if (rawFrontMs !== null) {
    return buildAnchor("healthy-bottom", rawFrontMs);
  }

  return null;
}

export function buildQueueDistribution(params: {
  prs: readonly OpenQueuePr[];
  baseCreatedAt: Date;
  front: { number: number; createdAt: string };
}): QueueDistribution {
  const { prs, baseCreatedAt, front } = params;
  const frontMs = Date.parse(front.createdAt);
  const days = new Map<string, QueueDayCount>();
  let unhealthyOlderThanFront = 0;

  for (const pr of prs) {
    const createdMs = Date.parse(pr.createdAt);
    const date = formatJstDate(createdMs);
    const day = days.get(date) ?? emptyDay(date);
    if (isEligibleLabels(pr.labels)) {
      day.Healthy++;
    } else {
      day.Unhealthy++;
      if (createdMs < frontMs) unhealthyOlderThanFront++;
    }
    days.set(date, day);
  }

  return {
    BaseCreatedAt: baseCreatedAt.toISOString(),
    FrontNumber: front.number,
    FrontCreatedAt: front.createdAt,
    UnhealthyOlderThanFront: unhealthyOlderThanFront,
    Days: [...days.values()].sort((a, b) => a.Date.localeCompare(b.Date)),
  };
}

/**
 * 表示範囲より古い日を 1 行にまとめ、範囲内は 0 件の日も含む連続した日付にする。
 * アンカーは「初動前線 P50（全提出者）→ 初動前線 P50（初回提出者）→ 健康 PR P95 →
 * 168h 平滑正常底 → 生の大底」の優先順（基準 PR 通過済み候補は次順位へフォールバック）で解決し、
 * 平均壁の厚みはアンカー起票日の JST 00:00〜観測時点（または基準 PR）区間の健康 PR 密度で算出する。
 */
export function buildQueueHistogram(
  distribution: QueueDistribution,
  optionsOrSmoothedFrontMs: number | null | QueueHistogramOptions = null,
): QueueHistogram {
  const options: QueueHistogramOptions =
    typeof optionsOrSmoothedFrontMs === "number" || optionsOrSmoothedFrontMs === null
      ? { smoothedFrontMs: optionsOrSmoothedFrontMs }
      : optionsOrSmoothedFrontMs;

  const baseMs = Date.parse(distribution.BaseCreatedAt);
  const frontMs = Date.parse(distribution.FrontCreatedAt);
  const baseDay = toJstEpochDay(baseMs);
  const frontDay = Number.isFinite(frontMs) ? Math.min(toJstEpochDay(frontMs), baseDay) : baseDay;
  const smoothedFrontMs = parseOptionalMs(options.smoothedFrontMs);
  const mergeFrontierMs = parseOptionalMs(options.mergeFrontierMs);

  const anchor =
    resolveQueueAnchor({
      initialFrontierMs: options.initialFrontierMs,
      initialFrontierSampleCount: options.initialFrontierSampleCount,
      firstTimerInitialFrontierMs: options.firstTimerInitialFrontierMs,
      firstTimerInitialFrontierSampleCount: options.firstTimerInitialFrontierSampleCount,
      days: distribution.Days,
      smoothedFrontMs,
      rawFrontCreatedAt: Number.isFinite(frontMs) ? frontMs : baseMs,
      baseMs,
    }) ?? buildAnchor("healthy-bottom", baseMs);

  let startDay: number;
  if (
    anchor.kind === "initial-frontier" ||
    anchor.kind === "initial-frontier-first-timer" ||
    anchor.kind === "healthy-p95"
  ) {
    const anchorDay = Math.min(toJstEpochDay(anchor.createdMs), baseDay);
    const mergeDay =
      mergeFrontierMs !== null ? Math.min(toJstEpochDay(mergeFrontierMs), baseDay) : null;
    const desiredStart =
      mergeDay !== null
        ? Math.min(anchorDay - QUEUE_ANCHOR_LOOKBACK_DAYS, mergeDay - QUEUE_FRONT_MARGIN_DAYS)
        : anchorDay - QUEUE_ANCHOR_LOOKBACK_DAYS;
    startDay = Math.max(desiredStart, anchorDay - QUEUE_ANCHOR_MAX_LOOKBACK_DAYS);
  } else {
    const smoothedDay =
      smoothedFrontMs === null ? frontDay : Math.min(toJstEpochDay(smoothedFrontMs), baseDay);
    startDay = Math.max(
      Math.min(frontDay, smoothedDay) - QUEUE_FRONT_MARGIN_DAYS,
      smoothedDay - QUEUE_MAX_DAYS_BEFORE_SMOOTHED_FRONT,
    );
  }
  const startDate = epochDayToDate(startDay);

  const byDate = new Map(distribution.Days.map((d) => [d.Date, d]));
  const days: QueueDayCount[] = [];
  for (let day = startDay; day <= baseDay; day++) {
    const date = epochDayToDate(day);
    days.push(byDate.get(date) ?? emptyDay(date));
  }

  const olderDays = distribution.Days.filter((d) => d.Date < startDate);
  const sum = (list: readonly QueueDayCount[], key: "Healthy" | "Unhealthy"): number =>
    list.reduce((acc, d) => acc + d[key], 0);
  const healthy = sum(distribution.Days, "Healthy");
  const unhealthy = sum(distribution.Days, "Unhealthy");

  const sinceAnchorDays = distribution.Days.filter((d) => d.Date >= anchor.date);
  const healthySinceAnchor = sum(sinceAnchorDays, "Healthy");
  const healthyOlderThanAnchor = healthy - healthySinceAnchor;
  const unhealthySinceAnchor = sum(sinceAnchorDays, "Unhealthy");
  const unhealthyOlderThanAnchor = unhealthy - unhealthySinceAnchor;

  const frontDate = formatJstDate(frontMs);
  const front: QueueHistogram["front"] =
    !Number.isFinite(frontMs) || frontMs >= baseMs
      ? null
      : frontDate < startDate
        ? { bucket: "older" }
        : { bucket: "day", date: frontDate };

  // 分子（anchor.date 以降の JST 日別健康 PR 件数）と区間起点を揃えるため、分母も anchor.date の 00:00 JST から測る
  const anchorNotPassed = anchor.createdMs < baseMs;
  const spanMs = anchorNotPassed ? baseMs - anchor.dayStartMs : null;
  const density =
    spanMs !== null && spanMs > 0
      ? {
          anchorKind: anchor.kind,
          anchorStartMs: anchor.dayStartMs,
          anchorDate: anchor.date,
          healthyCount: healthySinceAnchor,
          spanMs,
          spanDays: round1(spanMs / DAY_MS),
          healthyPerDay: round1(healthySinceAnchor / (spanMs / DAY_MS)),
        }
      : null;

  return {
    older:
      olderDays.length > 0
        ? {
            endDate: epochDayToDate(startDay - 1),
            healthy: sum(olderDays, "Healthy"),
            unhealthy: sum(olderDays, "Unhealthy"),
          }
        : null,
    days,
    anchor,
    front,
    density,
    totals: {
      total: healthy + unhealthy,
      healthy,
      healthySinceAnchor,
      healthyOlderThanAnchor,
      unhealthySinceAnchor,
      unhealthyOlderThanAnchor,
      unhealthySinceFront: unhealthy - distribution.UnhealthyOlderThanFront,
      unhealthyOlderThanFront: distribution.UnhealthyOlderThanFront,
    },
  };
}
