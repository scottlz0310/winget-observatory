/**
 * 作成順の待ち行列（基準 PR より前の全オープン PR）の起票日別分布の型定義。
 * 外部依存を持たない純粋な TypeScript 型定義のみを提供する。
 */

/** 分布の集計に必要な PR の最小情報 */
export interface OpenQueuePr {
  number: number;
  createdAt: string;
  labels: string[];
}

export interface QueueDayCount {
  /** 起票日（JST, YYYY-MM-DD） */
  Date: string;
  Healthy: number;
  Unhealthy: number;
}

/** latest-progress.json に保存する分布。表示範囲の集約は描画側で行う */
export interface QueueDistribution {
  BaseCreatedAt: string;
  FrontNumber: number;
  FrontCreatedAt: string;
  UnhealthyOlderThanFront: number;
  /** PR がある日だけを起票日の古い順に持つ */
  Days: QueueDayCount[];
}

/** 表示範囲より古い PR をまとめた行 */
export interface QueueOlderBucket {
  /** まとめた範囲の最終日（JST, YYYY-MM-DD） */
  endDate: string;
  healthy: number;
  unhealthy: number;
}

/** 平均壁の厚み・分布内訳境界・表示下限の基準となるアンカーの種別（優先順） */
export type QueueAnchorKind =
  | "initial-frontier"
  | "initial-frontier-first-timer"
  | "healthy-p95"
  | "smoothed-bottom"
  | "healthy-bottom";

/** 解決済みの分布アンカー情報 */
export interface QueueDistributionAnchor {
  kind: QueueAnchorKind;
  /** アンカー元の起票日時（UTC ミリ秒。healthy-p95 は該当 JST 暦日の 00:00 JST） */
  createdMs: number;
  /** アンカー起票日（JST, YYYY-MM-DD） */
  date: string;
  /** アンカー起票日の JST 00:00 に対応する UTC ミリ秒（壁の厚み分母の起点） */
  dayStartMs: number;
}

/** アンカー起票日の JST 00:00〜観測時点（または基準 PR）区間の 1 日あたりの平均壁の厚み */
export interface QueueWallDensity {
  /** 使用したアンカーの種別 */
  anchorKind: QueueAnchorKind;
  /** アンカー起票日の JST 00:00（UTC ミリ秒） */
  anchorStartMs: number;
  /** アンカー起票日（JST, YYYY-MM-DD） */
  anchorDate: string;
  /** 区間内（anchorDate 以降）の健康 PR 件数 */
  healthyCount: number;
  /** アンカー起票日の JST 00:00 から観測時点（または基準 PR）までの時刻差（ミリ秒、常に正） */
  spanMs: number;
  /** 上記の日数（小数第 1 位丸め） */
  spanDays: number;
  /** 1 日あたりの平均壁の厚み（healthyCount ÷ 日数） */
  healthyPerDay: number;
}

export interface QueueHistogram {
  older: QueueOlderBucket | null;
  /** 表示下限から基準 PR の起票日までの連続した日付（0 件の日を含む） */
  days: QueueDayCount[];
  /** 平均壁の厚み・内訳境界・表示下限の基準となる解決済みアンカー */
  anchor: QueueDistributionAnchor;
  /** 健康的大底を置く行（参考マーカー）。大底が基準 PR より新しい場合は null */
  front: { bucket: "older" } | { bucket: "day"; date: string } | null;
  /** アンカー起票日の JST 00:00〜基準 PR（または観測時点）区間の平均壁の厚み。通過済みの場合は null */
  density: QueueWallDensity | null;
  totals: {
    total: number;
    healthy: number;
    /** アンカー起票日（JST）以降の健康 PR 件数 */
    healthySinceAnchor: number;
    /** アンカー起票日（JST）より古い健康 PR 件数（滞留・手直し復帰組） */
    healthyOlderThanAnchor: number;
    /** アンカー起票日（JST）以降の非健康 PR 件数 */
    unhealthySinceAnchor: number;
    /** アンカー起票日（JST）より古い非健康 PR 件数 */
    unhealthyOlderThanAnchor: number;
    /** 後方互換: 健康的大底以降の非健康 PR 件数 */
    unhealthySinceFront: number;
    /** 後方互換: 健康的大底より古い非健康 PR 件数 */
    unhealthyOlderThanFront: number;
  };
}
