/**
 * GitHub API の Search Issues / PRs アイテムの型定義
 */
export interface GitHubSearchItem {
  number: number;
  title: string;
  html_url: string;
  created_at: string;
  updated_at: string;
}

/**
 * PR への人間・第三者による介入種別（強い順に review > comment > assignee）
 */
export type InterventionKind = "review" | "comment" | "assignee";

/**
 * PR への代表的な介入内容を示す表示用バッジ情報
 */
export interface PrInterventionBadge {
  Kind: InterventionKind;
  Actor: string;
  Label: string;
  ReviewState?: string;
}

/**
 * PR に対する人間レビュー・手動コメントの統合判定結果
 */
export interface PrInterventionSummary {
  /** 人間レビューまたは手動コメントのいずれかが存在すれば true */
  Intervened: boolean;
  /** PR 作成者を除いた第三者 Assignees（補助メタデータ。介入判定には使用しない） */
  ThirdPartyAssignees: string[];
  /** ボット・作成者本人を除いた人間レビュー数 */
  HumanReviewCount: number;
  /** ボット・作成者本人・未編集自動コメント・CI 再実行コマンド単体を除いた手動コメント数 */
  ManualCommentCount: number;
  /** 最も強い介入種別に基づく代表バッジ（未介入時は undefined） */
  PrimaryBadge?: PrInterventionBadge;
  /** 最初の人間介入日時（ISO 8601, UTC。タイムスタンプ付き介入が観測できた場合のみ） */
  FirstHumanInterventionAt?: string;
  /** 最初の人間介入種別 */
  FirstInterventionKind?: InterventionKind;
  /** 最初の人間介入アクター */
  FirstInterventionActor?: string;
}

/**
 * 介入判定のアクター表現（GraphQL Actor 互換）
 */
export interface PrInterventionActor {
  __typename?: string | null;
  login?: string | null;
}

/**
 * 介入判定の入力となるレビュー項目
 */
export interface PrInterventionReviewInput {
  author?: PrInterventionActor | null;
  authorAssociation?: string | null;
  state?: string | null;
  submittedAt?: string | null;
  createdAt?: string | null;
}

/**
 * 介入判定の入力となるコメント項目
 */
export interface PrInterventionCommentInput {
  author?: PrInterventionActor | null;
  authorAssociation?: string | null;
  body?: string | null;
  createdAt?: string | null;
  lastEditedAt?: string | null;
  editor?: PrInterventionActor | null;
}

/**
 * 介入判定関数への純粋入力オブジェクト
 */
export interface PrInterventionInput {
  author?: PrInterventionActor | null;
  assignees?:
    | ReadonlyArray<string | PrInterventionActor | null | undefined>
    | { nodes?: ReadonlyArray<PrInterventionActor | null> | null }
    | null;
  reviews?:
    | ReadonlyArray<PrInterventionReviewInput | null | undefined>
    | { nodes?: ReadonlyArray<PrInterventionReviewInput | null> | null }
    | null;
  comments?:
    | ReadonlyArray<PrInterventionCommentInput | null | undefined>
    | { nodes?: ReadonlyArray<PrInterventionCommentInput | null> | null }
    | null;
}

/**
 * 基準 PR の取得結果
 */
export interface GitHubPrView {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  author?: string;
  /** PR 作成者を除いた第三者 Assignees（GraphQL で assignees 取得時のみ設定） */
  thirdPartyAssignees?: string[];
  /** 人間レビュー・手動コメント・第三者アサインの介入判定結果 */
  intervention?: PrInterventionSummary;
}

/**
 * 基準 PR の観測メタデータ
 */
export interface TargetPrInfo {
  Number: number;
  Title: string;
  Url: string;
  CreatedAt: string;
  CreatedAtJst: string;
  /** 基準 PR の最終更新時刻（マージ時期の予想モデルが使う） */
  UpdatedAt: string;
  /** PR 作成者ログイン名（旧データ互換のためオプショナル） */
  Author?: string;
  /** PR 作成者を除いた第三者 Assignees（旧データ互換のためオプショナル） */
  ThirdPartyAssignees?: string[];
  /** 人間レビュー・手動コメント・第三者アサインの介入判定結果（v3 以降で保存） */
  Intervention?: PrInterventionSummary;
}

/**
 * GraphQL API の PullRequest 検索ノード
 */
export interface GraphQLPrNode {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  author?: {
    __typename?: string | null;
    login: string;
  } | null;
  authorAssociation: string;
  commits: {
    totalCount: number;
  };
  assignees?: {
    nodes?: Array<{
      __typename?: string | null;
      login?: string | null;
    } | null> | null;
  } | null;
  reviews?: {
    totalCount?: number;
    pageInfo?: {
      hasNextPage: boolean;
      endCursor: string | null;
    } | null;
    nodes?: Array<{
      author?: PrInterventionActor | null;
      state?: string | null;
      submittedAt?: string | null;
      createdAt?: string | null;
    } | null> | null;
  } | null;
  comments?: {
    totalCount?: number;
    pageInfo?: {
      hasNextPage: boolean;
      endCursor: string | null;
    } | null;
    nodes?: Array<{
      author?: PrInterventionActor | null;
      body?: string | null;
      createdAt?: string | null;
      lastEditedAt?: string | null;
      editor?: PrInterventionActor | null;
    } | null> | null;
  } | null;
}

/**
 * 初回レビュー到達予想の算出方式識別子（旧未着手底との分離・速度算出ガード用）
 */
export type FirstReviewFrontierMode = "cohort-median-7d";

/**
 * 主戦場ライン（7日間初回人間介入コホート）の内訳 1 行
 */
export interface FirstReviewCohortItem {
  Number: number;
  Title: string;
  Url: string;
  State: "OPEN" | "MERGED";
  Author?: string;
  /** PR 作成者のリポジトリ関連付け（NONE / CONTRIBUTOR 等） */
  AuthorAssociation?: string;
  /** 作者の生涯マージ済 PR 数（初回提出者判定メタデータ） */
  AuthorMergedCount?: number;
  /** 収集時の初回提出者判定結果（全体コホート表示と初回限定コホートの整合用） */
  IsFirstTimer?: boolean;
  CommitCount?: number;
  CreatedAt: string;
  FirstHumanInterventionAt: string;
  InterventionKind?: InterventionKind;
  InterventionActor?: string;
  MergedAt?: string | null;
}

/**
 * 直近 7 日間に初めて人間介入が入った初回提出 PR コホートの主戦場ライン集計（v4 以降）
 */
export interface FirstReviewFrontier {
  Mode: FirstReviewFrontierMode;
  WindowDays: number;
  CohortCount: number;
  OpenCount: number;
  MergedCount: number;
  MedianCreatedAt: string | null;
  LagDays: number | null;
  OldestCreatedAt?: string | null;
  NewestCreatedAt?: string | null;
  Items?: FirstReviewCohortItem[];
}

/**
 * 各底（Healthy, Absolute, Stale, FirstTimer, Express, Unreviewed, Intervened）の 1 行データ
 */
export interface DepthsRow {
  PR: string;
  Number: number;
  作成日時: string;
  更新日時: string;
  CreatedAt: string;
  UpdatedAt: string;
  タイトル: string;
  Title: string;
  Url: string;
  Author?: string;
  AuthorAssociation?: string;
  /** 作者の生涯マージ済 PR 数（常連除外判定用。旧データ互換のためオプショナル） */
  AuthorMergedCount?: number;
  /** コミット数（GraphQL 経由の底取得時に記録。旧データ互換のためオプショナル） */
  CommitCount?: number;
  /** PR 作成者を除いた第三者 Assignees 一覧（旧データ互換のためオプショナル） */
  ThirdPartyAssignees?: string[];
  /** 人間レビュー・手動コメント・第三者アサインの介入判定結果（v3 以降） */
  Intervention?: PrInterventionSummary;
}

export interface SearchCrossCheckItem {
  Number: number;
  Url: string;
  CreatedAt: string;
  UpdatedAt: string;
}

/**
 * 検索で得た健康的大底と、検索を使わない一覧との突き合わせ結果。
 * 欠落なしは `Status: "complete"` かつ `Missing` が空の場合だけ
 */
export interface SearchCrossCheck {
  /** complete: 確認完了 / truncated: 走査上限で打ち切り / failed: 一覧の取得に失敗 */
  Status: "complete" | "truncated" | "failed";
  /** 一覧から集めた健康な PR の件数 */
  CheckedCount: number;
  /** 検索に出なかった健康な PR */
  Missing: SearchCrossCheckItem[];
  /** 検索に無いが、更新直後で索引への反映待ちとみなした PR */
  RecentlyUpdated: SearchCrossCheckItem[];
}

/**
 * キュー境界探索のスナップショット（JSON / JSONL 永続化用）
 */
export interface DepthsSnapshot {
  /**
   * 観測定義バージョン:
   * - 未設定 / 1: 旧定義（StaleBottom=全コミット、FirstTimerBottom=updatedAt順・生涯マージ未検証）
   * - 2: 役割分離版（StaleBottom=1コミット限定、FirstTimerBottom=createdAt順・生涯マージ0回検証済み、Unassigned/Assigned）
   * - 3: 介入判定分離版（UnreviewedBottom / IntervenedBottom: 人間レビュー・手動コメント・第三者アサイン OR 分離）
   * - 4: 主戦場ライン版（FirstReviewFrontier: 直近7日間初回人間介入コホートの createdAt 中央値・オープン＋マージ済み）
   * - 5: 2×2 待機ライン統一版（HealthyBottom GraphQL TOP 10、SingleCommitBottom / FirstTimerSingleCommitBottom / FirstTimerUnreviewedBottom、全象限作者メタデータ統一）
   * - 6: 1コミット限定廃止版（SingleCommitBottom / StaleBottom の新規収集を廃止し、マージ前線は progress.Samples の直近マージ実績へ統一）
   * - 7: Validation-Completed 基準移行版（Azure-Pipeline-Passed 非依存で New-Package + Validation-Completed を観測対象化）
   * - 8: 人間介入純化版（全指標で介入判定を人間レビュー・手動コメントのみに統一し、特権自動指摘・アサインのみ・(Automated message・@wingetbot run 単体を除外）
   * - 9: モデレーター介入版（介入判定の人間アクターを doc/Moderation.md 現役モデレーター名簿または MEMBER / OWNER / COLLABORATOR に限定し、一般ユーザーのコメント・レビューを除外）
   * - 10: 全提出者初動前線ボット除外版（AllAuthorsFirstReviewFrontier 収集から __typename === "Bot"・[bot]・既知純粋ボット wingetbot を isBotActor で除外）
   */
  DepthsVersion?: number;
  Timestamp: string;
  TimestampJst: string;
  Repository: string;
  TargetPr: TargetPrInfo | null;
  HealthyBottom: DepthsRow[];
  /** HealthyBottom の検索に欠落が無いかの確認結果（旧データ互換のためオプショナル） */
  SearchCrossCheck?: SearchCrossCheck;
  AbsoluteBottom: DepthsRow[];
  /** @deprecated v6 で廃止（旧履歴互換用） */
  SingleCommitBottom?: DepthsRow[];
  /** @deprecated v6 で廃止（旧履歴互換用） */
  FirstTimerSingleCommitBottom?: DepthsRow[];
  /** @deprecated v6 で廃止（旧履歴互換用） */
  SingleCommitTruncated?: boolean;
  /** @deprecated v6 で廃止（旧履歴互換用） */
  FirstTimerSingleCommitTruncated?: boolean;
  /** @deprecated v6 で廃止（旧履歴互換用） */
  StaleBottom?: DepthsRow[];
  /** 初回提出者の底（手直しコミット込み・生涯マージ 0 回の初回提出者の中で起票日時が最も古い健康な PR） */
  FirstTimerBottom?: DepthsRow[];
  /** 初回提出者の底の探索が走査上限到達により途中で打ち切られた場合 true */
  FirstTimerBottomTruncated?: boolean;
  /** 未レビュー（完全未着手）正常底・全体（健康な待機 PR のうち人間レビュー・手動コメントがいずれも無い PR・起票日時順） */
  UnreviewedBottom?: DepthsRow[];
  /** 未レビュー（完全未着手）前線・初回提出者のみ（起票日時順 TOP 10、v5 以降） */
  FirstTimerUnreviewedBottom?: DepthsRow[];
  /** @deprecated UI 未表示（v4 以降は FirstReviewFrontier を使用。旧履歴互換用） */
  IntervenedBottom?: DepthsRow[];
  /** 未レビュー前線（全体）の探索が走査上限到達により途中で打ち切られた場合 true */
  UnreviewedTruncated?: boolean;
  /** 未レビュー前線（初回提出者のみ）の探索が走査上限到達により途中で打ち切られた場合 true */
  FirstTimerUnreviewedTruncated?: boolean;
  /** @deprecated 旧履歴互換用 */
  IntervenedTruncated?: boolean;
  /** @deprecated v2 互換用（v3 以降は UnreviewedBottom を使用） */
  UnassignedBottom?: DepthsRow[];
  /** @deprecated v2 互換用（v3 以降は IntervenedBottom を使用） */
  AssignedBottom?: DepthsRow[];
  /** @deprecated v2 互換用（v3 以降は UnreviewedTruncated を使用） */
  UnassignedTruncated?: boolean;
  /** @deprecated v2 互換用（v3 以降は IntervenedTruncated を使用） */
  AssignedTruncated?: boolean;
  /** 直近 7 日間の初回人間介入コホートによる主戦場ライン集計（初回提出者限定、v4 以降） */
  FirstReviewFrontier?: FirstReviewFrontier;
  /** 直近 7 日間の初回人間介入コホートによる主戦場ライン集計（常連含む全体、v5 以降） */
  AllAuthorsFirstReviewFrontier?: FirstReviewFrontier;
  ExpressLane: DepthsRow[];
}

/**
 * CLI 実行オプション
 */
export interface ExploreDepthsOptions {
  targetPr: number;
  repository: string;
  outputPath?: string;
  historyPath?: string;
  samplesPath?: string;
  /** 主戦場ライン（初回介入コホート）の差分取得キャッシュ JSONL パス */
  mainstreamCachePath?: string;
  /** true の場合は主戦場ラインキャッシュを無視して全件フル再同期する */
  fullSync?: boolean;
  noTargetPr: boolean;
  noHistory: boolean;
  asJson: boolean;
  now?: Date;
}
