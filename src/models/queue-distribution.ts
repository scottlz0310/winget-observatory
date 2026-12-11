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

export interface QueueHistogram {
  older: QueueOlderBucket | null;
  /** 表示下限から基準 PR の起票日までの連続した日付（0 件の日を含む） */
  days: QueueDayCount[];
  /** 健康的大底を置く行。大底が基準 PR より新しい場合は null */
  front: { bucket: "older" } | { bucket: "day"; date: string } | null;
  totals: {
    total: number;
    healthy: number;
    unhealthySinceFront: number;
    unhealthyOlderThanFront: number;
  };
}
