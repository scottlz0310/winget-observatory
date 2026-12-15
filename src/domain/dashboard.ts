// ダッシュボード向けの各種メトリクス（前回比差分、消化速度、到着予測、カレンダーギャップ）を計算する純粋関数群

import type {
  CalendarGapMetrics,
  DashboardCalculatedMetrics,
  DeltaMetrics,
  HistoryRecord,
  HistoryRowWithDelta,
  VelocityMetrics,
} from "../models/dashboard";
import type { ProgressHistoryRow } from "../models/progress";
import { DAY_MS, formatJstDate, HOUR_MS, round1 } from "./formatters";
import { QUEUE_BASIS, QUEUE_BASIS_GLOBAL } from "./progress-csv";

export { formatJstDate };

/**
 * タイムスタンプ文字列（JST "YYYY-MM-DD HH:mm:ss", "YYYY-MM-DD(曜日) HH:mm" または ISO 文字列）を UTC ミリ秒にパースする。
 * 日本語曜日付き形式および "YYYY-MM-DD HH:mm:ss" 形式は JST (UTC+9) として厳格に解釈し、実行環境のローカルタイムゾーンに依存しない。
 */
export function parseTimestampToMs(timestampStr: string): number {
  if (!timestampStr) return Number.NaN;
  const trimmed = timestampStr.trim();

  // "YYYY-MM-DD HH:mm:ss", "YYYY-MM-DD HH:mm", "YYYY-MM-DD(曜日) HH:mm:ss", "YYYY-MM-DD(曜日) HH:mm" (JST)
  const jstMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:\([^)]+\))?[ T](\d{2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (jstMatch) {
    const [, year, month, day, hour, min, sec] = jstMatch;
    const isoString = `${year}-${month}-${day}T${hour}:${min}:${sec ?? "00"}+09:00`;
    return Date.parse(isoString);
  }

  return Date.parse(trimmed);
}

/** 空欄や非数を 0 にせず NaN として扱う（0 件と誤認させない） */
function toNumber(value: number | string): number {
  return value === "" ? Number.NaN : Number(value);
}

/** 空欄・省略・非数は、0 件と誤認させないよう null にする（任意の列用） */
function toNullableNumber(value: number | string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * 履歴 CSV の行から、速度・前回比の計算に使える履歴を選別する。
 * - targetPr が数値のとき: 該当基準 PR かつ queueBasis（既定 QUEUE_BASIS）の行のみ
 * - targetPr が null のとき: 全体観測モード（TargetPr === ""）かつ queueBasis（既定 QUEUE_BASIS_GLOBAL）の行のみ
 * - 必須の数値が欠けた行・時刻が不正な行は除く
 */
export function selectComparableHistory(
  rows: ProgressHistoryRow[],
  targetPr: number | null,
  queueBasis?: string,
): HistoryRecord[] {
  const expectedBasis = queueBasis ?? (targetPr === null ? QUEUE_BASIS_GLOBAL : QUEUE_BASIS);
  const records: HistoryRecord[] = [];
  for (const row of rows) {
    if (row.QueueBasis !== expectedBasis) continue;
    if (targetPr === null) {
      if (String(row.TargetPr).trim() !== "") continue;
    } else {
      if (String(row.TargetPr).trim() === "" || Number(row.TargetPr) !== targetPr) continue;
    }

    const timestampMs = parseTimestampToMs(row.Timestamp);
    const frontNumber = toNumber(row.FrontNumber);
    const activeAhead = toNumber(row.ActiveAhead);
    const totalAhead = toNumber(row.TotalAhead);
    const behind = toNumber(row.Behind);
    const waitDays = toNumber(row.WaitDays);
    if (targetPr === null) {
      if ([timestampMs, frontNumber, totalAhead].some(Number.isNaN)) continue;
    } else {
      if ([timestampMs, frontNumber, activeAhead, totalAhead, behind].some(Number.isNaN)) continue;
    }

    records.push({
      timestamp: row.Timestamp,
      timestampMs,
      targetPr,
      frontNumber,
      frontCreatedAt: row.FrontCreatedAt || undefined,
      activeAhead,
      totalAhead,
      behind,
      waitDays,
      mergedOlder: toNullableNumber(row.MergedOlder),
      closedOlder: toNullableNumber(row.ClosedOlder),
    });
  }
  return records;
}

/**
 * 直近レコードと直前レコードの増減差分（Δ）を計算する
 */
export function calculateDeltaMetrics(records: HistoryRecord[]): DeltaMetrics {
  if (records.length < 2) {
    return {
      activeAheadDelta: null,
      totalAheadDelta: null,
      frontNumberDelta: null,
      behindDelta: null,
      waitDaysDelta: null,
    };
  }

  const latest = records[records.length - 1];
  const previous = records[records.length - 2];
  const safeDiff = (a: number, b: number): number | null =>
    Number.isNaN(a) || Number.isNaN(b) ? null : a - b;

  return {
    activeAheadDelta: safeDiff(latest.activeAhead, previous.activeAhead),
    totalAheadDelta: safeDiff(latest.totalAhead, previous.totalAhead),
    frontNumberDelta: safeDiff(latest.frontNumber, previous.frontNumber),
    behindDelta: safeDiff(latest.behind, previous.behind),
    waitDaysDelta:
      Number.isNaN(latest.waitDays) || Number.isNaN(previous.waitDays)
        ? null
        : Math.round((latest.waitDays - previous.waitDays) * 100) / 100,
  };
}

/**
 * 履歴レコード一覧に、直前の行との差分（totalAheadDelta / activeAheadDelta）を付与した行リストを生成する
 */
export function calculateHistoryWithDeltas(records: HistoryRecord[]): HistoryRowWithDelta[] {
  return records.map((record, index) => {
    let activeAheadDelta: number | null = null;
    let totalAheadDelta: number | null = null;
    if (index > 0) {
      const prev = records[index - 1];
      activeAheadDelta =
        Number.isNaN(record.activeAhead) || Number.isNaN(prev.activeAhead)
          ? null
          : record.activeAhead - prev.activeAhead;
      totalAheadDelta =
        Number.isNaN(record.totalAhead) || Number.isNaN(prev.totalAhead)
          ? null
          : record.totalAhead - prev.totalAhead;
    }
    const base = findRollingBase(records, index);
    const rollingPacePerDay = base
      ? round1(
          (base.totalAhead - record.totalAhead) /
            ((record.timestampMs - base.timestampMs) / DAY_MS),
        )
      : null;

    return {
      timestamp: record.timestamp,
      targetPr: record.targetPr,
      frontNumber: record.frontNumber,
      frontCreatedAt: record.frontCreatedAt,
      activeAhead: record.activeAhead,
      activeAheadDelta,
      totalAhead: record.totalAhead,
      totalAheadDelta,
      rollingPacePerDay,
      behind: record.behind,
      waitDays: record.waitDays,
    };
  });
}

/** 消化速度の算出基準となる標準ルックバック期間（1 週間 = 168 時間） */
export const DEFAULT_VELOCITY_WINDOW_HOURS = 168;

/** 直近の実績ペースを測る窓（24 時間）と、比較対象にできる観測時刻のずれ（定期観測 1 回分） */
export const ROLLING_PACE_WINDOW_HOURS = 24;
export const ROLLING_PACE_TOLERANCE_HOURS = 4;

/**
 * items[index] の約 24 時間前にあたる観測を、それより前の要素から選ぶ。
 * 目標時刻に最も近いものが許容誤差を超える場合は null。items は時刻昇順であること。
 */
export function findRollingBase<T extends { timestampMs: number }>(
  items: readonly T[],
  index: number,
): T | null {
  const current = items[index];
  if (!current) return null;
  const targetMs = current.timestampMs - ROLLING_PACE_WINDOW_HOURS * HOUR_MS;
  let best: T | null = null;
  let bestDiff = ROLLING_PACE_TOLERANCE_HOURS * HOUR_MS;
  for (let i = index - 1; i >= 0; i--) {
    const diff = Math.abs(items[i].timestampMs - targetMs);
    if (diff <= bestDiff) {
      best = items[i];
      bestDiff = diff;
    }
  }
  return best;
}

/** 消化速度の算出対象（既定: 作成順 totalAhead。参考比較用に更新順 activeAhead も選択可） */
export type VelocityBasis = "created" | "updated";

/**
 * 直近の時系列推移から消化速度（Velocity: 件/日）と到着予測（ETA）を算出する
 *
 * @param records 時系列レコード一覧（昇順）
 * @param currentAhead 現在の待ち件数（basis="created" なら作成順 totalAhead、"updated" なら更新順 activeAhead）
 * @param targetHours 算出基準期間（既定: 168 時間 / 1 週間）
 * @param basis 算出基準（既定: "created"）
 */
export function calculateVelocityMetrics(
  records: HistoryRecord[],
  currentAhead: number,
  targetHours = DEFAULT_VELOCITY_WINDOW_HOURS,
  basis: VelocityBasis = "created",
): VelocityMetrics {
  const fallback: VelocityMetrics = {
    velocityPerDay: null,
    velocityPerHour: null,
    etaDays: null,
    etaDateJst: null,
    sampleHours: 0,
    consumedCount: 0,
  };

  if (records.length < 2) {
    return fallback;
  }

  const latest = records[records.length - 1];
  const latestMs = latest.timestampMs;
  if (Number.isNaN(latestMs)) return fallback;

  // targetHours 以前（または最古）の基準レコードを探す
  const targetDiffMs = targetHours * 60 * 60 * 1000;
  let baseRecord = records[0];

  for (let i = records.length - 2; i >= 0; i--) {
    const r = records[i];
    if (Number.isNaN(r.timestampMs)) continue;
    const diff = latestMs - r.timestampMs;
    baseRecord = r;
    if (diff >= targetDiffMs) {
      break;
    }
  }

  const timeDiffHours = (latestMs - baseRecord.timestampMs) / HOUR_MS;

  // 観測間隔が 30 分未満の場合は信頼できる速度が算出不能とする
  if (timeDiffHours < 0.5) {
    return fallback;
  }

  // キューが消化されると待ち件数は減少するため、消化件数 = base - latest
  const baseAhead = basis === "created" ? baseRecord.totalAhead : baseRecord.activeAhead;
  const latestAhead = basis === "created" ? latest.totalAhead : latest.activeAhead;
  const consumed = baseAhead - latestAhead;
  const velocityPerHour = consumed / timeDiffHours;
  const velocityPerDay = velocityPerHour * 24;

  const roundedVelocityPerDay = round1(velocityPerDay);
  const roundedVelocityPerHour = Math.round(velocityPerHour * 100) / 100;
  const roundedHours = round1(timeDiffHours);

  // 消化が進んでいる（速度がプラス）かつ 待ちが残っている場合のみ ETA を算出
  let etaDays: number | null = null;
  let etaDateJst: string | null = null;

  if (roundedVelocityPerDay > 0 && currentAhead > 0) {
    etaDays = round1(currentAhead / roundedVelocityPerDay);
    const etaMs = latestMs + etaDays * DAY_MS;
    etaDateJst = formatJstDate(etaMs);
  }

  return {
    velocityPerDay: roundedVelocityPerDay,
    velocityPerHour: roundedVelocityPerHour,
    etaDays,
    etaDateJst,
    sampleHours: roundedHours,
    consumedCount: consumed,
  };
}

/**
 * 健康的大底（最古健康 PR）の起票日と基準 PR の起票日とのカレンダー日数差を計算する
 */
export function calculateCalendarGap(
  frontCreatedAtStr?: string | null,
  targetCreatedAtStr?: string | null,
): CalendarGapMetrics {
  if (!frontCreatedAtStr || !targetCreatedAtStr) {
    return {
      gapDays: null,
      frontCreatedAt: frontCreatedAtStr ?? null,
      targetCreatedAt: targetCreatedAtStr ?? null,
    };
  }

  const frontMs = parseTimestampToMs(frontCreatedAtStr);
  const targetMs = parseTimestampToMs(targetCreatedAtStr);

  if (Number.isNaN(frontMs) || Number.isNaN(targetMs)) {
    return {
      gapDays: null,
      frontCreatedAt: frontCreatedAtStr,
      targetCreatedAt: targetCreatedAtStr,
    };
  }

  const gapDays = round1((targetMs - frontMs) / DAY_MS);

  return {
    gapDays,
    frontCreatedAt: frontCreatedAtStr,
    targetCreatedAt: targetCreatedAtStr,
  };
}

export interface DeltaBadgeOptions {
  /**
   * 数値の増加が改善（進行）を意味するかどうか。
   * - false (既定): キュー待ち件数用（減少が改善・進行、増加が悪化・後退）
   * - true: PR番号用（増加が進捗・進行、減少が巻き戻り・後退）
   */
  higherIsBetter?: boolean;
  /** 表示単位（既定: "件"） */
  unit?: string;
}

/**
 * 差分（Δ）を表示用の文字列と属性にフォーマットする
 */
export function formatDeltaBadge(
  delta: number | null,
  options: DeltaBadgeOptions = {},
): {
  text: string;
  className: string;
  label: string;
} {
  if (delta === null || delta === undefined) {
    return { text: "-", className: "delta-neutral", label: "差分なし" };
  }

  const { higherIsBetter = false, unit = "件" } = options;
  const unitSuffix = unit ? ` ${unit}` : "";

  if (delta === 0) {
    return { text: "±0", className: "delta-neutral", label: "増減なし" };
  }

  if (higherIsBetter) {
    if (delta > 0) {
      return {
        text: `+${delta}`,
        className: "delta-progress",
        label: `+${delta}${unitSuffix}進行`,
      };
    }
    return {
      text: `${delta}`,
      className: "delta-rewind",
      label: `${delta}${unitSuffix}後退`,
    };
  }

  // 待ち件数用 (higherIsBetter = false: 減少が改善)
  if (delta < 0) {
    return {
      text: `${delta}`,
      className: "delta-progress",
      label: `${Math.abs(delta)}${unitSuffix}進行`,
    };
  }

  return {
    text: `+${delta}`,
    className: "delta-rewind",
    label: `+${delta}${unitSuffix}増加`,
  };
}

/**
 * すべてのダッシュボード追加指標を一括集計する
 */
export function calculateDashboardMetrics(
  records: HistoryRecord[],
  currentTotalAhead: number,
  frontCreatedAt?: string | null,
  targetCreatedAt?: string | null,
  targetHours = DEFAULT_VELOCITY_WINDOW_HOURS,
): DashboardCalculatedMetrics {
  const latestDelta = calculateDeltaMetrics(records);
  const velocity = calculateVelocityMetrics(records, currentTotalAhead, targetHours, "created");
  const calendarGap = calculateCalendarGap(frontCreatedAt, targetCreatedAt);
  const historyWithDeltas = calculateHistoryWithDeltas(records);

  return {
    latestDelta,
    velocity,
    calendarGap,
    historyWithDeltas,
  };
}
