/**
 * 定義の版で欠けている過去区間の前線系列を、現行定義で再構成する純粋ロジック。
 * 「時点 T で見えていた状態」を、現在の PR データから T 以降の出来事を除いて復元する。
 */

import type { DepthsRow, DepthsSnapshot, PrInterventionInput } from "../models/depths";
import type { ProgressTimelineEvent } from "../models/progress";
import { CURRENT_DEPTHS_VERSION } from "./depths";
import { isPrivilegedOrBotAuthor } from "./first-timer";
import {
  extractFirstTimerFrontierSamples,
  extractHealthyFrontierSamples,
  extractMainstreamFrontierSamples,
} from "./forecast";
import { calculateNumericMedian, DAY_MS, formatJstDateTime, round1 } from "./formatters";
import {
  calculateFirstReviewMainstreamFrontier,
  classifyPrIntervention,
  FIRST_REVIEW_COHORT_WINDOW_DAYS,
  type FirstReviewCohortCandidate,
  isBotActor,
} from "./intervention";
import { simulateReadySince } from "./timeline";

export const DEPTHS_BACKFILL_FILE = "depths-backfill.jsonl";
export const DEPTHS_BACKFILL_REPORT_FILE = "depths-backfill-report.md";

/** これを超える timeline は異常として報告する（観測した通常の PR の最大は 651 件） */
export const TIMELINE_WARN_EVENTS = 2000;
/**
 * これを超える timeline は、GitHub がトークンによって新しいイベントを欠いて返すことがある (#270)。
 * 欠けは件数の表示にも現れないため、読めた最後のラベル変更より後の時刻は判定に使わない。
 */
export const TIMELINE_LIMIT_EVENTS = 10000;

export interface BackfillPr {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  mergedAt: string | null;
  isDraft: boolean;
  author: string | null;
  authorType?: string;
  authorAssociation?: string;
  /** close / reopen の履歴（古い順） */
  stateEvents: ReadonlyArray<{ __typename: "ClosedEvent" | "ReopenedEvent"; createdAt: string }>;
}

/** 健康判定に使う timeline。total は全種類のイベント数、events はラベルと Draft の変更 */
export interface BackfillTimeline {
  total: number;
  events: ProgressTimelineEvent[];
}

/** 作者ごとのマージ済み PR（起票が古い順に取得できた分）と総数 */
export interface AuthorMergeHistory {
  total: number;
  merges: ReadonlyArray<{ number: number; mergedAt: string }>;
}

const atOrBefore = (iso: string | null | undefined, atMs: number): boolean =>
  Boolean(iso) && Date.parse(iso as string) <= atMs;

export function isOpenAt(pr: BackfillPr, atMs: number): boolean {
  // ClosedEvent はマージ時刻より遅れて記録されることがあるため、マージは mergedAt で判定する
  if (!atOrBefore(pr.createdAt, atMs) || atOrBefore(pr.mergedAt, atMs)) return false;
  // reopen すると現在の closedAt は消えるため、履歴から T 時点の状態を復元する
  const last = pr.stateEvents.findLast((e) => atOrBefore(e.createdAt, atMs));
  return last?.__typename !== "ClosedEvent";
}

function isMergedWithin(pr: BackfillPr, fromMs: number, atMs: number): boolean {
  return atOrBefore(pr.mergedAt, atMs) && Date.parse(pr.mergedAt as string) >= fromMs;
}

/** 時点 T より後のレビュー・コメントを除き、T より後の編集は無かったものとして扱う */
export function truncateInterventionInput(
  input: PrInterventionInput,
  atMs: number,
): PrInterventionInput {
  const nodes = <T>(value: unknown): T[] => {
    const list = Array.isArray(value) ? value : (value as { nodes?: unknown[] })?.nodes;
    return (list ?? []).filter(Boolean) as T[];
  };
  type Review = { submittedAt?: string | null; createdAt?: string | null };
  type Comment = { createdAt?: string | null; lastEditedAt?: string | null; editor?: unknown };
  return {
    ...input,
    reviews: nodes<Review>(input.reviews).filter((r) =>
      atOrBefore(r.submittedAt ?? r.createdAt, atMs),
    ),
    comments: nodes<Comment>(input.comments)
      .filter((c) => atOrBefore(c.createdAt, atMs))
      .map((c) =>
        c.lastEditedAt && !atOrBefore(c.lastEditedAt, atMs)
          ? { ...c, lastEditedAt: null, editor: null }
          : c,
      ),
  } as PrInterventionInput;
}

/** T より前にマージされた PR を持たず、特権・Bot でもない作者なら初回提出者とみなす */
export function isFirstTimerAt(
  pr: BackfillPr,
  history: AuthorMergeHistory | undefined,
  atMs: number,
): boolean {
  if (
    !pr.author ||
    isBotActor({ __typename: pr.authorType, login: pr.author }) ||
    isPrivilegedOrBotAuthor({
      author: pr.author,
      authorType: pr.authorType,
      authorAssociation: pr.authorAssociation,
    })
  ) {
    return false;
  }
  if (!history || history.total > history.merges.length) return false;
  return !history.merges.some((m) => m.number !== pr.number && Date.parse(m.mergedAt) < atMs);
}

/** T 時点で「健康な待機 PR」だったか（必須ラベルあり・阻害ラベルなし・Draft でない） */
export function isHealthyAt(
  pr: BackfillPr,
  { total, events }: BackfillTimeline,
  atMs: number,
): boolean {
  // 欠けている区間は判定不能とし、健康とは扱わない。Draft の変更はラベルが読めている根拠にしない
  const labelTimes = events
    .filter((e) => e.event === "labeled" || e.event === "unlabeled")
    .map((e) => Date.parse(e.created_at));
  if (total > TIMELINE_LIMIT_EVENTS && atMs > Math.max(...labelTimes)) return false;
  return isOpenAt(pr, atMs) && simulateReadySince(events, pr.isDraft, new Date(atMs)) !== null;
}

/** T 時点の主戦場ラインの対象（オープン中、または直近の窓内にマージ）か */
export function isCohortCandidateAt(pr: BackfillPr, atMs: number): boolean {
  if (!pr.author || isBotActor({ __typename: pr.authorType, login: pr.author })) return false;
  const windowStart = atMs - FIRST_REVIEW_COHORT_WINDOW_DAYS * DAY_MS;
  return isOpenAt(pr, atMs) || isMergedWithin(pr, windowStart, atMs);
}

export function reconstructFrontiers(params: {
  at: Date;
  prs: readonly BackfillPr[];
  interventions: ReadonlyMap<number, PrInterventionInput>;
  histories: ReadonlyMap<string, AuthorMergeHistory>;
  moderators: ReadonlySet<string>;
}) {
  const atMs = params.at.getTime();
  const all: FirstReviewCohortCandidate[] = [];
  const firstTimers: FirstReviewCohortCandidate[] = [];
  for (const pr of params.prs) {
    const input = params.interventions.get(pr.number);
    if (!input || !isCohortCandidateAt(pr, atMs)) continue;
    const candidate: FirstReviewCohortCandidate = {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: isOpenAt(pr, atMs) ? "OPEN" : "MERGED",
      author: pr.author ?? undefined,
      createdAt: pr.createdAt,
      intervention: classifyPrIntervention(
        truncateInterventionInput(input, atMs),
        params.moderators,
      ),
    };
    all.push(candidate);
    if (isFirstTimerAt(pr, params.histories.get(pr.author as string), atMs)) {
      firstTimers.push(candidate);
    }
  }
  const frontier = (candidates: FirstReviewCohortCandidate[]) =>
    calculateFirstReviewMainstreamFrontier(candidates, params.at, { itemLimit: 0 });
  return { firstTimer: frontier(firstTimers), allAuthors: frontier(all) };
}

/** 再構成結果を、履歴と同じ形のスナップショットにする（チャート用の抽出関数をそのまま使うため） */
export function createBackfillSnapshot(params: {
  at: Date;
  repository: string;
  healthyHead: BackfillPr | null;
  firstTimerHead: BackfillPr | null;
  frontiers: ReturnType<typeof reconstructFrontiers>;
}): DepthsSnapshot {
  const row = (pr: BackfillPr | null): DepthsRow[] =>
    pr ? [{ Number: pr.number, CreatedAt: pr.createdAt } as DepthsRow] : [];
  return {
    DepthsVersion: CURRENT_DEPTHS_VERSION,
    Timestamp: params.at.toISOString(),
    TimestampJst: formatJstDateTime(params.at, true),
    Repository: params.repository,
    TargetPr: null,
    HealthyBottom: row(params.healthyHead),
    AbsoluteBottom: [],
    FirstTimerBottom: row(params.firstTimerHead),
    FirstReviewFrontier: params.frontiers.firstTimer,
    AllAuthorsFirstReviewFrontier: params.frontiers.allAuthors,
    ExpressLane: [],
  };
}

/** 同じリポジトリ・観測時刻の行を今回の結果で置き換え、ほかの行は残して時刻順に返す */
export function mergeBackfillSnapshots(
  existing: readonly DepthsSnapshot[],
  rebuilt: readonly DepthsSnapshot[],
): DepthsSnapshot[] {
  const byKey = new Map(
    [...existing, ...rebuilt].map((s) => [`${s.Repository} ${Date.parse(s.Timestamp)}`, s]),
  );
  return [...byKey.values()].sort((a, b) => Date.parse(a.Timestamp) - Date.parse(b.Timestamp));
}

const SERIES = [
  ["初動前線", extractMainstreamFrontierSamples],
  ["健康的大底", extractHealthyFrontierSamples],
  ["初回提出者の底", extractFirstTimerFrontierSamples],
] as const;

export interface SeriesError {
  series: string;
  count: number;
  medianDays: number | null;
  maxDays: number | null;
}

/** 実測がある時刻について、再構成値との起票日時の差（日）を系列ごとに集計する */
export function measureBackfillError(
  recorded: DepthsSnapshot[],
  rebuilt: DepthsSnapshot[],
): SeriesError[] {
  return SERIES.map(([series, extract]) => {
    const actual = new Map(extract(recorded).map((s) => [s.timestampMs, s.createdMs]));
    const diffs = extract(rebuilt).flatMap((s) => {
      const value = actual.get(s.timestampMs);
      return value === undefined ? [] : [Math.abs(s.createdMs - value) / DAY_MS];
    });
    const median = calculateNumericMedian([...diffs].sort((a, b) => a - b));
    return {
      series,
      count: diffs.length,
      medianDays: median === null ? null : round1(median),
      maxDays: diffs.length ? round1(Math.max(...diffs)) : null,
    };
  });
}

export function formatBackfillReport(params: {
  from: string;
  to: string;
  rows: number;
  totalRows: number;
  errors: SeriesError[];
  largeTimelines: ReadonlyArray<{ number: number; total: number }>;
  unresolved: readonly number[];
}): string {
  const warnings = params.largeTimelines.map((pr) => {
    const excluded = pr.total > TIMELINE_LIMIT_EVENTS;
    return `| #${pr.number} | ${pr.total} | ${excluded ? "読めた最後のラベル変更より後は判定不能" : "警告のみ"} |`;
  });
  return [
    "# 前線系列の再構成レポート",
    "",
    `- 今回の処理範囲: ${params.from} 〜 ${params.to}`,
    `- 今回再構成した観測: ${params.rows} 件（保存ファイル全体: ${params.totalRows} 件）`,
    "- 下の誤差は今回の処理範囲だけを集計したものです。",
    "",
    "| 系列 | 比較できた観測 | 誤差の中央値（日） | 誤差の最大（日） |",
    "| --- | ---: | ---: | ---: |",
    ...params.errors.map(
      (e) => `| ${e.series} | ${e.count} | ${e.medianDays ?? "-"} | ${e.maxDays ?? "-"} |`,
    ),
    "",
    ...(warnings.length > 0
      ? [
          `## 底の候補として調べた PR のうち、timeline が ${TIMELINE_WARN_EVENTS} 件を超えるもの`,
          "",
          "| PR | timeline 件数 | 扱い |",
          "| --- | ---: | --- |",
          ...warnings,
          "",
        ]
      : []),
    ...(params.unresolved.length > 0
      ? [
          "## ID で取得できず除外した PR",
          "",
          "検索結果にはありましたが、今回の再構成には含めていません。",
          "",
          ...params.unresolved.map((number) => `- #${number}`),
          "",
        ]
      : []),
  ].join("\n");
}
