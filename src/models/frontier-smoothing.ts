/**
 * 健康的大底（最古健康 PR）の観測列から求める平滑値・前進ペースの型定義。
 * 外部依存を持たない純粋な TypeScript 型定義のみを提供する。
 */

/** 健康的大底の観測 1 件（progress-history.csv の 1 行分） */
export interface FrontObservation {
  timestampMs: number;
  pr: number;
  createdMs: number;
}

/** 窓内の遅れ日数（観測時刻 − 大底の起票日時）の中央値から復元した大底 */
export interface SmoothedFront {
  createdMs: number;
  ageDays: number;
  sampleCount: number;
  spanDays: number;
}

/** 約 24 時間前の観測と比べた大底の前進（平滑化しない実績値） */
export interface FrontAdvanceToday {
  /** 1 日あたりに進んだ起票日数。負は後退 */
  daysPerDay: number;
  from: FrontObservation;
  to: FrontObservation;
}

export interface FrontAdvance {
  today: FrontAdvanceToday | null;
  /** 直近 24h と 168h 前の起票日時中央値から求めた 1 日あたりの前進日数 */
  weeklyDaysPerDay: number | null;
}
