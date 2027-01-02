/**
 * 進捗メトリクス計測（progress）に関するデータモデル・型定義。
 * 外部依存を持たない純粋な TypeScript 型定義のみを提供する。
 */

import type { PrInterventionCommentInput, PrInterventionReviewInput } from "./depths";
import type { OpenQueuePr, QueueDistribution } from "./queue-distribution";
import type { FirstTimerDisqualificationReason } from "./sample-cache";

export interface ProgressCommitSummary {
  oid?: string;
  messageHeadline?: string;
  committedDate: string;
}

export interface ProgressPrDetail {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  labels: string[];
  commits: ProgressCommitSummary[];
  /** PR の総コミット数（commits(last: 1) 取得時の totalCount。省略時は commits.length） */
  commitCount?: number;
}

export interface ProgressPrState {
  state: "OPEN" | "CLOSED" | "MERGED";
  mergedAt: string | null;
}

export interface ProgressPrSampleData {
  createdAt: string;
  commitCount: number;
  latestCommittedDate: string;
  author?: string;
  authorType?: string;
  authorAssociation?: string;
  timeline: ProgressTimelineEvent[];
  reviews?: PrInterventionReviewInput[];
  comments?: PrInterventionCommentInput[];
}

export interface ProgressTimelineEvent {
  event: string;
  created_at: string;
  label?: {
    name: string;
  };
}

export interface ProgressRivalPr {
  number: number;
  title: string;
  createdAt: string;
  /** 更新が止まっているほど順番待ちに徹している PR と読める */
  updatedAt: string;
  url: string;
}

export interface ProgressQueueInfo {
  /** 前線: 条件を満たす未マージ PR のうち最も古いもの */
  front: { number: number; createdAt: string };
  /**
   * 実質待ち: 更新順で自 PR より前に並ぶ健康な PR の数。
   * 指摘なく健康になり順番を待つだけの PR の待ち順位で、更新があった PR は順位が後ろへ動く。
   * 全体観測モード（基準 PR なし）では null。
   */
  activeAheadCount: number | null;
  /** 作成順で自 PR より前の全オープン PR の総数（全体観測モードでは全オープン PR 総数） */
  aheadCount: number;
  /** aheadCount の母集団を起票日（JST）別に集計した分布 */
  distribution: QueueDistribution;
  totalCount: number;
  /** 基準 PR より後に起票された健康な PR 数（全体観測モードでは null） */
  behindCount: number | null;
  rivals: ProgressRivalPr[];
}

export interface MergedCandidateSample {
  number: number;
  title: string;
  createdAt: string;
  latestCommittedDate: string;
  commitCount: number;
  readyAt: string;
  mergedAt: string;
  totalDays: number;
  turnDays: number;
  days: number;
  author?: string;
  authorType?: string;
  authorAssociation?: string;
  isFirstTimer?: boolean;
  firstTimerReason?: FirstTimerDisqualificationReason;
  firstTimerVersion?: number;
  /** 初回人間介入日時（ISO 8601）。null は介入なし即マージ、undefined は未計測 */
  firstHumanInterventionAt?: string | null;
  interventionVersion?: number;
}

export interface ProgressPercentileMetrics {
  median: number;
  p75: number;
  max: number;
}

export interface ProgressStatsSummary {
  sampleCount: number;
  skippedCount: number;
  total: ProgressPercentileMetrics;
  turn: ProgressPercentileMetrics;
  ready: ProgressPercentileMetrics;
}

export interface ProgressHistoryRow {
  Timestamp: string;
  TargetPr: number | string;
  FrontNumber: number | string;
  FrontCreatedAt: string;
  ActiveAhead: number | string;
  TotalAhead: number | string;
  /** ActiveAhead の算出基準。"updated"（更新順）。旧スキーマの行では空文字 */
  QueueBasis: string;
  Behind: number | string;
  TotalLifetimeDays: number | string;
  TurnLatencyDays: number | string;
  WaitDays: number | string;
  CommitCount: number | string;
  /**
   * 基準 PR の起票以降にマージされた、起票が基準 PR より前の PR（必須ラベル付き）の累積件数。
   * 待ち行列からの離脱の内訳に使う。旧スキーマの行では空文字（省略可）
   */
  MergedOlder?: number | string;
  /** 同じ条件で、未マージのままクローズされた PR の累積件数。旧スキーマの行では空文字（省略可） */
  ClosedOlder?: number | string;
  MergeFrontierCreatedAt?: string;
  MergeFrontierDefinition?: string;
}

/** 基準 PR との作成順の関係（番号は作成順に単調増加する） */
export type SampleRelation = "older" | "newer";

/** スナップショットに保存するマージ済み比較サンプル 1 件 */
export interface ProgressSnapshotSample {
  Number: number;
  Title: string;
  /** 基準 PR との作成順の関係（全体観測モードでは省略） */
  Relation?: SampleRelation;
  CommitCount: number;
  CreatedAt: string;
  LatestCommittedDate: string;
  ReadyAt: string;
  MergedAt: string;
  TotalDays: number;
  TurnDays: number;
  ReadyDays: number;
  Author?: string;
  AuthorType?: string;
  IsFirstTimer?: boolean;
}

/** スナップショットに保存する直前ライバル PR 1 件 */
export interface ProgressSnapshotRival {
  Number: number;
  Title: string;
  Url: string;
  CreatedAt: string;
  UpdatedAt: string;
}

/**
 * 追い越しの判定。
 * - all-older: マージ済みサンプルがすべて基準 PR より前に作成された（バックログの順次消化）
 * - mostly-older: 基準 PR より後に作成されたマージ済みサンプルが 2 件以下
 * - overtaken: それ以外（後から作成された PR が複数マージ済み）
 */
export type OvertakeVerdict = "all-older" | "mostly-older" | "overtaken";

/** 採用サンプル内で、基準 PR と比べたマージ済み PR の件数 */
export interface SampleComparison {
  /** 基準 PR より後に条件が整い、マージ済み */
  LaterReady: number;
  /** 基準 PR より後に作成され、マージ済み（追い越し） */
  LaterCreated: number;
  /** 基準 PR 以前に作成され、マージ済み */
  EarlierCreated: number;
  /** 基準 PR より新しい PR 番号でマージ済み */
  NewerNumber: number;
  /** 基準 PR より古い PR 番号でマージ済み */
  OlderNumber: number;
  Verdict: OvertakeVerdict;
  /** 初回提出者による追い越し（基準 PR より後に作成された初回提出者マージ） */
  FirstTimerLaterCreated?: number;
  /** 常連・特急レーンによる追い越し（基準 PR より後に作成された常連・手戻りマージ） */
  RepeatOrExpressLaterCreated?: number;
  /** 未判定（旧キャッシュ等で判定情報がない追い越し） */
  UnknownLaterCreated?: number;
}

/**
 * 基準 PR の現在値の位置づけ。
 * - within-median: 中央値以内
 * - within-p75: 中央値超〜75%点以内
 * - over-p75: 75%点超
 */
export type GuidanceLevel = "within-median" | "within-p75" | "over-p75";

export interface ReferenceGuidance {
  Level: GuidanceLevel;
  /** 中央値到達までの残り日数。すでに超えていれば null */
  ToMedianDays: number | null;
  /** 75%点到達までの残り日数。すでに超えていれば null */
  ToP75Days: number | null;
  /** サンプルのうち、基準 PR の現在値より短い期間でマージされた割合（%） */
  ShorterSharePct: number;
}

export interface ProgressGuidance {
  Total: ReferenceGuidance;
  Turn: ReferenceGuidance;
  Ready: ReferenceGuidance;
}

export interface InterventionSpeedBucket {
  count: number;
  pct: number;
}

export interface InterventionSpeedDistribution {
  /** 対象サンプル数（負値・不正日時・未計測を除く） */
  sampleCount: number;
  /** 事前介入なしで即マージされた件数（within24h に含まれる内訳） */
  noInterventionCount: number;
  /** 負値・不正日時により除外された件数 */
  excludedCount: number;
  /** FirstHumanInterventionAt が未計測（旧版キャッシュ）のため除外された件数 */
  unmeasuredCount: number;
  /** 中央値（日数）。sampleCount === 0 のときは null */
  medianDays: number | null;
  /** 75%点（日数）。sampleCount === 0 のときは null */
  p75Days: number | null;
  /** 4 区分バケット（<=1.0d / 1〜3d / 4〜14d / >14.0d） */
  buckets: {
    within24h: InterventionSpeedBucket;
    days1to3: InterventionSpeedBucket;
    days4to14: InterventionSpeedBucket;
    over15d: InterventionSpeedBucket;
  };
}

export interface InterventionSpeedCohortSet {
  all: InterventionSpeedDistribution;
  singleCommit: InterventionSpeedDistribution;
  multiCommit: InterventionSpeedDistribution;
}

export interface InterventionSpeedSummary {
  overall: InterventionSpeedCohortSet;
  firstTimer: InterventionSpeedCohortSet;
}

/**
 * 固定値に頼らず「現在の前線」から動的算出するパイプライン・New version の待機目安メトリクス (#225)。
 */
export interface PipelineFrontMetrics {
  /** ラベル付与の目安（時間）: 直近にレーンのラベルが付いた PR の、起票から付与までの中央値 */
  LaneLabelMedianHours: number | null;
  /** ラベル付与の目安 P75（時間） */
  LaneLabelP75Hours: number | null;
  /** ラベル付与の目安のサンプル数 */
  LaneLabelSampleCount: number;
  /** パイプライン通過目安（時間）: 直近で Validation-Completed が付与された最新起票 PR 群の所要時間中央値 */
  ValidationPassHours: number | null;
  /** パイプライン通過目安のサンプル数 */
  ValidationSampleCount: number;
  /** New version 自動マージ目安（時間）: 直近マージ済み New-Manifest（非 New-Package）の所要時間中央値 */
  NewVersionMergeMedianHours: number | null;
  /** New version 自動マージ目安 P75（時間） */
  NewVersionMergeP75Hours: number | null;
  /** New version マージ目安のサンプル数 */
  NewVersionSampleCount: number;
}

export interface ProgressSnapshot {
  Timestamp: string;
  TimestampJst: string;
  Repository: string;
  /** 基準 PR 番号（全体観測モードでは null） */
  TargetPr: number | null;
  PrTitle: string | null;
  PrUrl: string | null;
  PrState: string | null;
  FrontNumber: number;
  FrontCreatedAt: string;
  ActiveAhead: number | null;
  TotalAhead: number;
  /** 健康なオープン PR の総数（必須ラベルあり・阻害ラベルなし・非 Draft） */
  HealthyOpenCount?: number;
  Behind: number | null;
  /** TotalAhead の母集団の起票日（JST）別分布 */
  QueueDistribution: QueueDistribution;
  TotalLifetimeDays: number | null;
  TurnLatencyDays: number | null;
  WaitDays: number | null;
  CommitCount: number | null;
  TotalMedianDays: number | null;
  TotalP75Days: number | null;
  TurnMedianDays: number | null;
  TurnP75Days: number | null;
  ReadyMedianDays: number | null;
  ReadyP75Days: number | null;
  TotalMaxDays: number | null;
  TurnMaxDays: number | null;
  ReadyMaxDays: number | null;
  /** 比較に使った期間（日） */
  LookbackDays: number;
  /** パイプライン・New version の動的待機目安（前線観察） */
  PipelineFront?: PipelineFrontMetrics;
  /** 初動（初回人間介入）→ マージの速度分布（#228） */
  InterventionSpeed?: InterventionSpeedSummary;
  /** 初回提出者コホートの集計に使った期間（日）。省略時は LookbackDays または 30 */
  FirstTimerLookbackDays?: number;
  /** 統計に採用したサンプル数 */
  SampleCount: number;
  /** 条件不成立などで除外した候補数 */
  SkippedCount: number;
  /** 直前に並ぶ健康な PR（作成順で基準 PR の直前、最大 5 件） */
  Rivals: ProgressSnapshotRival[];
  /** 採用サンプル（マージ日時の新しい順）。空なら比較できていない */
  Samples: ProgressSnapshotSample[];
  /** サンプルがないときは null */
  Comparison: SampleComparison | null;
  /** サンプルがないときは null */
  Guidance: ProgressGuidance | null;
  /** 初回提出者コホートの通算所要日数中央値（サンプル不足時は null） */
  FirstTimerMedianDays?: number | null;
  /** 初回提出者コホートの通算所要日数75%点（サンプル不足時は null） */
  FirstTimerP75Days?: number | null;
  /** 初回提出者コホートの最終コミット後所要日数（Turn Latency）中央値（サンプル不足時は null） */
  FirstTimerTurnMedianDays?: number | null;
  /** 初回提出者コホートの最終コミット後所要日数（Turn Latency）75%点（サンプル不足時は null） */
  FirstTimerTurnP75Days?: number | null;
  /** 初回提出者サンプルの採用件数 */
  FirstTimerSampleCount?: number;
  /** 初回提出者コホートの採用サンプル（マージ日時の新しい順、最大 30 件。初回提出者窓と整合） */
  FirstTimerSamples?: ProgressSnapshotSample[];
}

export interface SearchPageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

export interface GitHubDetailedSearchItem {
  number: number;
  title: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  author?: string;
  pull_request?: {
    merged_at?: string | null;
  };
}

export interface GitHubDetailedSearchResult {
  totalCount: number;
  items: GitHubDetailedSearchItem[];
  pageInfo?: SearchPageInfo;
}

export interface OpenQueuePage {
  totalCount: number;
  items: OpenQueuePr[];
}
