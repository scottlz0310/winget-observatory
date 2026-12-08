/**
 * 待ち行列からの離脱の内訳（作成順の全オープン PR 待ち件数の減少が、何によるものか）の型定義。
 *
 * 作成順の待ち件数（阻害ラベル・CI 状態無関係の全オープン PR）の減少を、
 * マージ完了と未マージクローズに分解し、速度から出す予想（仮説①）がどれだけ実際のマージを反映しているかを見る。
 */

/** 件数。いずれも「減少」を正とする（増えた場合は負） */
export interface ExitCounts {
  /** 作成順の待ち件数（全オープン PR）の減少 */
  created: number;
  /** マージされた PR（起票が基準 PR より前で、New-Package ラベル付き） */
  merged: number;
  /** 未マージのままクローズされた PR（同条件） */
  closed: number;
  /** 作成順の減少のうち、マージ・クローズで説明できない微小差（draft 変更・ラベル変更・検索インデックス遅延等。通常は 0 近傍） */
  other: number;
}

export interface ExitBreakdown {
  available: true;
  /** 比較した 2 回の観測の間隔（時間） */
  hours: number;
  /** 比較した 2 回の観測時刻（UTC ミリ秒） */
  baseMs: number;
  latestMs: number;
  counts: ExitCounts;
  /** 1 日あたりに換算した値（小数 1 桁） */
  perDay: ExitCounts;
  /** 作成順の待ち件数の減少のうち、実際のマージが占める割合（0〜1 を超えうる）。待ち件数が減っていなければ null */
  mergeShare: number | null;
}

export type ExitBreakdownUnavailableReason =
  /** 内訳の記録がある観測が 2 回に満たない（記録は次回の観測から貯まる） */
  | "no-records"
  /** 観測の間隔が短すぎて、速度が不安定になる */
  | "short-window"
  /** 累積件数が減っているなど、記録が矛盾している */
  | "inconsistent";

export interface ExitBreakdownUnavailable {
  available: false;
  reason: ExitBreakdownUnavailableReason;
}

export type ExitBreakdownResult = ExitBreakdown | ExitBreakdownUnavailable;
