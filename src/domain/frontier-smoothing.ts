/**
 * 健康的大底の観測列をローリング窓で平滑化し、前進ペースを求める純粋関数群。
 *
 * 健康的大底の定義は基準 PR や QueueBasis に依存しないため、履歴をそれらで絞らない。
 */

import type {
  FrontAdvance,
  FrontAdvanceToday,
  FrontObservation,
  SmoothedFront,
} from "../models/frontier-smoothing";
import type { ProgressHistoryRow } from "../models/progress";
import {
  DEFAULT_VELOCITY_WINDOW_HOURS,
  findRollingBase,
  parseTimestampToMs,
  ROLLING_PACE_WINDOW_HOURS,
} from "./dashboard";
import { calculateNumericMedian, DAY_MS, HOUR_MS } from "./formatters";

/** 履歴行から大底の観測列を時刻昇順で取り出す。番号や日時が不正な行は除く */
export function extractFrontObservations(rows: readonly ProgressHistoryRow[]): FrontObservation[] {
  const observations: FrontObservation[] = [];
  for (const row of rows) {
    const timestampMs = parseTimestampToMs(String(row.Timestamp));
    const createdMs = parseTimestampToMs(String(row.FrontCreatedAt));
    const pr = row.FrontNumber === "" ? Number.NaN : Number(row.FrontNumber);
    if (![timestampMs, createdMs, pr].every(Number.isFinite)) continue;
    observations.push({ timestampMs, pr, createdMs });
  }
  return observations.sort((a, b) => a.timestampMs - b.timestampMs);
}

/** (endMs − hours, endMs] の観測 */
function observationsWithin(
  observations: readonly FrontObservation[],
  endMs: number,
  hours: number,
): FrontObservation[] {
  const startMs = endMs - hours * HOUR_MS;
  return observations.filter((o) => o.timestampMs > startMs && o.timestampMs <= endMs);
}

function median(values: number[]): number | null {
  return calculateNumericMedian(values.sort((a, b) => a - b));
}

/**
 * 直近 168h の遅れ日数の中央値から、平滑化した大底の起票日時を求める。
 * 起票日時そのものを集計すると、前進する系列で窓の半分だけ遅れるため、遅れ日数を集計する。
 * 平均は単発の逆戻りに引きずられるため中央値を使う。
 * 結果は窓の中央（約 3.5 日前）の大底を 1.0 日/日で外挿した値に相当する。前進がそれより遅い間は
 * 生値より新しい起票日（待ちを短く見積もる側）、速い間は古い起票日になる。停滞時の差は約 3.4 日。
 */
export function smoothHealthyFront(
  observations: readonly FrontObservation[],
  nowMs: number,
): SmoothedFront | null {
  const samples = observationsWithin(observations, nowMs, DEFAULT_VELOCITY_WINDOW_HOURS);
  const ageMs = median(samples.map((o) => o.timestampMs - o.createdMs));
  if (ageMs === null) return null;
  return {
    createdMs: nowMs - ageMs,
    ageDays: ageMs / DAY_MS,
    sampleCount: samples.length,
    spanDays: (nowMs - samples[0].timestampMs) / DAY_MS,
  };
}

function calculateTodayAdvance(
  observations: readonly FrontObservation[],
): FrontAdvanceToday | null {
  const from = findRollingBase(observations, observations.length - 1);
  if (!from) return null;
  const to = observations[observations.length - 1];
  const elapsedMs = to.timestampMs - from.timestampMs;
  return { daysPerDay: (to.createdMs - from.createdMs) / elapsedMs, from, to };
}

function calculateWeeklyAdvance(observations: readonly FrontObservation[]): number | null {
  const latest = observations[observations.length - 1];
  if (!latest) return null;
  const medianCreatedAt = (endMs: number): number | null =>
    median(
      observationsWithin(observations, endMs, ROLLING_PACE_WINDOW_HOURS).map((o) => o.createdMs),
    );
  const current = medianCreatedAt(latest.timestampMs);
  const previous = medianCreatedAt(latest.timestampMs - DEFAULT_VELOCITY_WINDOW_HOURS * HOUR_MS);
  if (current === null || previous === null) return null;
  return (current - previous) / (DEFAULT_VELOCITY_WINDOW_HOURS * HOUR_MS);
}

/** 観測時刻以前の履歴から、今日（直近 24h）と 7 日平均の前進ペースを求める */
export function calculateFrontAdvance(
  observations: readonly FrontObservation[],
  nowMs: number,
): FrontAdvance {
  const past = observations.filter((o) => o.timestampMs <= nowMs);
  return {
    today: calculateTodayAdvance(past),
    weeklyDaysPerDay: calculateWeeklyAdvance(past),
  };
}
