/**
 * 作成順の待ち行列を起票日（JST）ごとに集計し、表示範囲へまとめる純粋関数群。
 */

import type {
  OpenQueuePr,
  QueueDayCount,
  QueueDistribution,
  QueueHistogram,
} from "../models/queue-distribution";
import { DAY_MS, formatJstDate, round1, toJstEpochDay } from "./formatters";
import { isEligibleLabels } from "./labels";

/** 大底の起票日より何日前までを日別に表示するか */
export const QUEUE_FRONT_MARGIN_DAYS = 3;

/**
 * 平滑化した大底より何日前までを日別表示の限度にするか。
 * 古い PR が健康に戻ると生の大底は数十日単位で逆戻りするため、そのまま下限にすると軸が伸びる。
 */
export const QUEUE_MAX_DAYS_BEFORE_SMOOTHED_FRONT = 14;

const emptyDay = (date: string): QueueDayCount => ({ Date: date, Healthy: 0, Unhealthy: 0 });

const epochDayToDate = (day: number): string => formatJstDate(day * DAY_MS);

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
 * smoothedFrontMs が無い（観測履歴が無い）場合は生の大底だけで下限を決める。
 */
export function buildQueueHistogram(
  distribution: QueueDistribution,
  smoothedFrontMs: number | null,
): QueueHistogram {
  const baseMs = Date.parse(distribution.BaseCreatedAt);
  const frontMs = Date.parse(distribution.FrontCreatedAt);
  const baseDay = toJstEpochDay(baseMs);
  const frontDay = Math.min(toJstEpochDay(frontMs), baseDay);
  const smoothedDay =
    smoothedFrontMs === null ? frontDay : Math.min(toJstEpochDay(smoothedFrontMs), baseDay);
  const startDay = Math.max(
    Math.min(frontDay, smoothedDay) - QUEUE_FRONT_MARGIN_DAYS,
    smoothedDay - QUEUE_MAX_DAYS_BEFORE_SMOOTHED_FRONT,
  );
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

  const frontDate = formatJstDate(frontMs);
  const front: QueueHistogram["front"] =
    frontMs >= baseMs
      ? null
      : frontDate < startDate
        ? { bucket: "older" }
        : { bucket: "day", date: frontDate };

  const spanMs = frontMs < baseMs ? baseMs - frontMs : null;
  const density =
    spanMs !== null && spanMs > 0
      ? {
          spanMs,
          spanDays: round1(spanMs / DAY_MS),
          healthyPerDay: round1(healthy / (spanMs / DAY_MS)),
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
    front,
    density,
    totals: {
      total: healthy + unhealthy,
      healthy,
      unhealthySinceFront: unhealthy - distribution.UnhealthyOlderThanFront,
      unhealthyOlderThanFront: distribution.UnhealthyOlderThanFront,
    },
  };
}
