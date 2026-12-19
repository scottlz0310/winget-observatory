/**
 * 初動・マージ両前線の「前進速度」（起票日が 1 日あたり何日分進んだか）を、JST の日ごとの系列にする純粋ドメインロジック。
 * 1.0 は、待ち行列が等速 FIFO で消化されている基準速度（実時間 1 日で起票日が 1 日分進む）。
 */

import type { DepthsSnapshot } from "../models/depths";
import type { ProgressHistoryRow, ProgressSnapshot } from "../models/progress";
import { DEFAULT_VELOCITY_WINDOW_HOURS, ROLLING_PACE_WINDOW_HOURS } from "./dashboard";
import { calculateNumericMedian, DAY_MS, formatJstDate } from "./formatters";
import {
  compareFrontierAt,
  currentMergePoint,
  type FrontierObservation,
  type HistoricalFrontier,
  initialFrontierObservation,
  mergeHistoryPoints,
} from "./queue-frontiers";

type Progress = Partial<ProgressSnapshot>;
type Depths = Partial<DepthsSnapshot>;

/** 等速 FIFO を表す基準速度（日/日） */
export const FRONTIER_SPEED_BASELINE = 1;
/** チャートに並べる日数（JST の暦日） */
export const FRONTIER_SPEED_DAYS = 30;

export type FrontierSpeedKind = "initial" | "merge";

export interface FrontierSpeedPoint {
  /** JST の暦日（YYYY-MM-DD） */
  date: string;
  /** その日の最終観測時刻。当日に観測が無ければ null */
  observedMs: number | null;
  /** 24h 前進ペース（日/日）。観測・比較基準・定義の欠損時は null（0 と区別して断線させる） */
  pace24h: number | null;
  /** 7d 移動平均（日/日）。欠損時は null */
  movingAverage7d: number | null;
}

export interface FrontierSpeedSeries {
  kind: FrontierSpeedKind;
  points: FrontierSpeedPoint[];
}

export interface FrontierSpeed {
  /** 新しい日が末尾。両系列で同じ暦日が同じ添字に並ぶ */
  dates: string[];
  initial: FrontierSpeedSeries;
  merge: FrontierSpeedSeries;
}

/** 比較基準との実経過日数あたりの前進量。観測間隔が 24h ちょうどでなくても日/日になる */
function speedOver(
  current: HistoricalFrontier,
  history: readonly HistoricalFrontier[],
  hours: number,
): number | null {
  const comparison = compareFrontierAt(current, history, hours);
  if (!comparison) return null;
  const elapsedDays = (current.observedMs - comparison.base.observedMs) / DAY_MS;
  return elapsedDays > 0 ? comparison.days / elapsedDays : null;
}

function buildDates(latestMs: number, days: number): string[] {
  return Array.from({ length: days }, (_, index) =>
    formatJstDate(latestMs - (days - 1 - index) * DAY_MS),
  );
}

function buildSeries(
  kind: FrontierSpeedKind,
  history: readonly HistoricalFrontier[],
  dates: readonly string[],
): FrontierSpeedSeries {
  const lastOfDay = new Map<string, HistoricalFrontier>();
  for (const point of [...history].sort((a, b) => a.observedMs - b.observedMs)) {
    if (Number.isFinite(point.observedMs)) lastOfDay.set(formatJstDate(point.observedMs), point);
  }
  return {
    kind,
    points: dates.map((date) => {
      const current = lastOfDay.get(date);
      return {
        date,
        observedMs: current?.observedMs ?? null,
        pace24h: current ? speedOver(current, history, ROLLING_PACE_WINDOW_HOURS) : null,
        movingAverage7d: current
          ? speedOver(current, history, DEFAULT_VELOCITY_WINDOW_HOURS)
          : null,
      };
    }),
  };
}

/** 現在の観測を履歴の末尾に補う（保存前の最新観測が履歴に無くても最新日を描けるようにする） */
function withCurrent(
  history: readonly HistoricalFrontier[],
  current: HistoricalFrontier | null,
): HistoricalFrontier[] {
  if (!current || !Number.isFinite(current.observedMs)) return [...history];
  return history.some((point) => point.observedMs === current.observedMs)
    ? [...history]
    : [...history, current];
}

export function calculateFrontierSpeed(
  progress: Progress | null,
  depths: Depths | null,
  initialHistory: readonly FrontierObservation[],
  csvRows: readonly ProgressHistoryRow[],
  days = FRONTIER_SPEED_DAYS,
): FrontierSpeed {
  const initialCurrent =
    progress?.Repository === depths?.Repository ? initialFrontierObservation(depths) : null;
  // 空欄・不正な時刻の行は日付範囲の算出から除く（NaN が混ざると正常な観測まで描けなくなる）
  const observed = (points: readonly HistoricalFrontier[]) =>
    points.filter((point) => Number.isFinite(point.observedMs));
  const initialPoints = observed(withCurrent(initialHistory, initialCurrent));
  const mergePoints = observed(
    withCurrent(mergeHistoryPoints(csvRows), currentMergePoint(progress)),
  );
  const latestMs = Math.max(
    ...[...initialPoints, ...mergePoints].map((point) => point.observedMs),
    Number.NEGATIVE_INFINITY,
  );
  const dates = Number.isFinite(latestMs) ? buildDates(latestMs, days) : [];
  return {
    dates,
    initial: buildSeries("initial", initialPoints, dates),
    merge: buildSeries("merge", mergePoints, dates),
  };
}

/** 加速（> 1.0）・減速（< 1.0）・等速の別。比較は表示桁（小数 2 桁）で丸めてから行う */
export function classifyFrontierSpeed(speed: number): "accelerating" | "decelerating" | "steady" {
  const rounded = Number(speed.toFixed(2));
  if (rounded > FRONTIER_SPEED_BASELINE) return "accelerating";
  if (rounded < FRONTIER_SPEED_BASELINE) return "decelerating";
  return "steady";
}

/** 系列の最新の観測がある点（現在値の表示用）。観測が無ければ null */
export function latestFrontierSpeedPoint(series: FrontierSpeedSeries): FrontierSpeedPoint | null {
  return series.points.findLast((point) => point.observedMs !== null) ?? null;
}

const AXIS_LIMIT_STEPS = [3, 5, 10, 20, 50, 100] as const;
const AXIS_LIMIT_MEDIAN_MULTIPLIER = 4;

/**
 * 速度軸の上下限（±）。平常値の中央値を基準に決め、自動削除 PR の一括マージなどによる単発の極端値で
 * 平常の振れ幅が潰れないようにする。上限を超える値は描画側で端に寄せ、実測値はツールチップで示す。
 */
export function frontierSpeedAxisLimit(values: readonly number[]): number {
  const magnitudes = values
    .filter(Number.isFinite)
    .map(Math.abs)
    .sort((a, b) => a - b);
  const typical = (calculateNumericMedian(magnitudes) ?? 0) * AXIS_LIMIT_MEDIAN_MULTIPLIER;
  const largest = magnitudes.at(-1) ?? 0;
  const wanted = Math.min(
    Math.max(typical, AXIS_LIMIT_STEPS[0]),
    Math.max(largest, AXIS_LIMIT_STEPS[0]),
  );
  return AXIS_LIMIT_STEPS.find((step) => step >= wanted) ?? AXIS_LIMIT_STEPS.at(-1) ?? wanted;
}
