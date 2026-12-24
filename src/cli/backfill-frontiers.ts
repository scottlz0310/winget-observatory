#!/usr/bin/env bun
// 定義の版で欠けている過去区間の前線系列を GitHub から取り直して再構成する（一度だけ実行する想定）

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  BACKFILL_STATE_EVENTS_QUERY,
  BACKFILL_TIMELINE_TOTAL_QUERY,
  buildAuthorMergesQuery,
  SEARCH_BACKFILL_PRS_QUERY,
} from "../api/backfill-queries";
import { GitHubApiClient, parseRepository, resolvePrInterventionWithPaging } from "../api/github";
import { getUnresolvedNodeIndexes } from "../api/retry";
import { parseDepthsHistory } from "../domain/forecast";
import { DAY_MS } from "../domain/formatters";
import {
  type AuthorMergeHistory,
  type BackfillPr,
  type BackfillTimeline,
  createBackfillSnapshot,
  DEPTHS_BACKFILL_FILE,
  DEPTHS_BACKFILL_REPORT_FILE,
  formatBackfillReport,
  isCohortCandidateAt,
  isFirstTimerAt,
  isHealthyAt,
  isOpenAt,
  measureBackfillError,
  mergeBackfillSnapshots,
  reconstructFrontiers,
  TIMELINE_WARN_EVENTS,
} from "../domain/frontier-backfill";
import { FIRST_REVIEW_COHORT_WINDOW_DAYS } from "../domain/intervention";
import type { DepthsSnapshot, PrInterventionInput } from "../models/depths";
import { DEFAULT_REPOSITORY, readOptionValue, resolveDefaultDataDir } from "./args";
import { listDepthsHistoryPaths } from "./depths-history-io";
import {
  fetchInterventionBatchNodes,
  INTERVENTION_BATCH_SIZE,
} from "./depths-intervention-collector";
import { loadModeratorRoster } from "./depths-moderator-roster";

const SEARCH_CAPACITY = 1000;
const AUTHOR_BATCH_SIZE = 20;
const STATE_EVENTS_BATCH_SIZE = 100;
/** リポジトリ最古の PR より前の日付 */
const REPOSITORY_EPOCH = "2019-01-01T00:00:00Z";
/** 定期観測のために残しておく GraphQL レート残量 */
const RATE_LIMIT_RESERVE = 300;
const RATE_LIMIT_CHECK_INTERVAL = 20;

export interface BackfillOptions {
  repository: string;
  dataDir: string;
  from?: Date;
  to?: Date;
}

export function parseArgs(argv: string[], cwd = process.cwd()): BackfillOptions {
  const options: BackfillOptions = {
    repository: DEFAULT_REPOSITORY,
    dataDir: resolveDefaultDataDir(),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--repository") {
      options.repository = readOptionValue(argv, i++, "リポジトリ名 (owner/repo) の値");
    } else if (arg === "--data-dir") {
      options.dataDir = resolve(cwd, readOptionValue(argv, i++, "ディレクトリパス"));
    } else if (arg === "--from" || arg === "--to") {
      const value = readOptionValue(argv, i++, "日付 (YYYY-MM-DD) の値");
      const time = arg === "--from" ? "T00:00:00Z" : "T23:59:59Z";
      const date = new Date(`${value}${time}`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime())) {
        throw new Error(`${arg} は YYYY-MM-DD 形式で指定してください: ${value}`);
      }
      options[arg === "--from" ? "from" : "to"] = date;
    } else {
      throw new Error(`未知の引数が指定されました: ${arg}`);
    }
  }
  return options;
}

/** レート残量が予約分を下回ったら、枠がリセットされるまで待つ */
export function createRateGuard(
  client: Pick<GitHubApiClient, "getRateLimit">,
  log: (message: string) => void,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): () => Promise<void> {
  let calls = 0;
  return async () => {
    if (calls++ % RATE_LIMIT_CHECK_INTERVAL !== 0) return;
    const { remaining, resetAt } = (await client.getRateLimit()).graphql;
    if (remaining >= RATE_LIMIT_RESERVE) return;
    const waitMs = Math.max(0, Date.parse(resetAt ?? "") - Date.now() || 60 * 60 * 1000) + 5000;
    log(`レート残量 ${remaining} のため ${Math.ceil(waitMs / 60000)} 分待機します`);
    await sleep(waitMs);
  };
}

type FoundPr = Omit<BackfillPr, "stateEvents" | "timelineTotal"> & { id: string };

interface SearchResponse {
  search: {
    issueCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: Array<{
      id: string;
      number?: number;
      title: string;
      url: string;
      createdAt: string;
      mergedAt: string | null;
      isDraft: boolean;
      author: { __typename: string; login: string } | null;
      authorAssociation: string;
    }>;
  };
}

/** 検索の 1,000 件上限を避けるため、日付範囲を二分しながら全件を集める */
async function searchAll(
  client: GitHubApiClient,
  guard: () => Promise<void>,
  baseQuery: string,
  qualifier: "created" | "closed",
  since: number,
  until: number,
  found: Map<number, FoundPr>,
): Promise<void> {
  const range = `${new Date(since).toISOString()}..${new Date(until).toISOString()}`;
  const query = `${baseQuery} ${qualifier}:${range}`;
  let after: string | null = null;
  do {
    await guard();
    const { search }: SearchResponse = await client.graphql<SearchResponse>(
      SEARCH_BACKFILL_PRS_QUERY,
      { query, after },
    );
    if (search.issueCount > SEARCH_CAPACITY) {
      if (until - since <= 60_000) {
        throw new Error(`検索結果が ${SEARCH_CAPACITY} 件を超え、分割できません: ${query}`);
      }
      const middle = Math.floor((since + until) / 2);
      await searchAll(client, guard, baseQuery, qualifier, since, middle, found);
      await searchAll(client, guard, baseQuery, qualifier, middle, until, found);
      return;
    }
    for (const node of search.nodes) {
      if (!node.number) continue;
      found.set(node.number, {
        id: node.id,
        number: node.number,
        title: node.title,
        url: node.url,
        createdAt: node.createdAt,
        mergedAt: node.mergedAt,
        isDraft: node.isDraft,
        author: node.author?.login ?? null,
        authorType: node.author?.__typename,
        authorAssociation: node.authorAssociation,
      });
    }
    after = search.pageInfo.hasNextPage ? search.pageInfo.endCursor : null;
  } while (after);
}

interface StateEventsNode {
  timelineItems: {
    pageInfo: { hasNextPage: boolean };
    nodes: BackfillPr["stateEvents"];
  };
}

/**
 * 検索結果に含まれた PR が ID で取得できないことがある。1 件で全体を中断せず、
 * 該当分だけを除いて取り直し、除いた PR は呼び出し側でレポートに残す
 */
async function attachStateEvents(
  client: GitHubApiClient,
  guard: () => Promise<void>,
  found: readonly FoundPr[],
): Promise<{ prs: BackfillPr[]; unresolved: number[] }> {
  const prs: BackfillPr[] = [];
  const unresolved: number[] = [];
  for (let i = 0; i < found.length; i += STATE_EVENTS_BATCH_SIZE) {
    let chunk = found.slice(i, i + STATE_EVENTS_BATCH_SIZE);
    let nodes: Array<StateEventsNode | null> = [];
    while (chunk.length > 0) {
      await guard();
      try {
        ({ nodes } = await client.graphql<{ nodes: Array<StateEventsNode | null> }>(
          BACKFILL_STATE_EVENTS_QUERY,
          { ids: chunk.map((pr) => pr.id) },
        ));
        break;
      } catch (err: unknown) {
        const missing = getUnresolvedNodeIndexes(err);
        // 範囲外の位置を許すと chunk が縮まず、同じ問い合わせが続く
        if (!missing || [...missing].some((index) => index >= chunk.length)) throw err;
        unresolved.push(...chunk.filter((_, index) => missing.has(index)).map((pr) => pr.number));
        chunk = chunk.filter((_, index) => !missing.has(index));
      }
    }
    chunk.forEach(({ id, ...pr }, index) => {
      const events = nodes[index]?.timelineItems;
      if (!events) throw new Error(`PR #${pr.number} の close / reopen 履歴を取得できませんでした`);
      if (events.pageInfo.hasNextPage) {
        throw new Error(`PR #${pr.number} の close / reopen 履歴が 100 件を超えています`);
      }
      prs.push({ ...pr, stateEvents: events.nodes });
    });
  }
  // 空の系列で保存済みの再構成結果を置き換えない
  if (found.length > 0 && prs.length === 0) {
    throw new Error(`検索で見つかった PR ${found.length} 件をすべて ID で取得できませんでした`);
  }
  return { prs, unresolved };
}

async function fetchTimeline(
  client: GitHubApiClient,
  repository: string,
  number: number,
): Promise<BackfillTimeline> {
  const { owner, name } = parseRepository(repository);
  const data = await client.graphql<{
    repository: { pullRequest: { timelineItems: { totalCount: number } } | null } | null;
  }>(BACKFILL_TIMELINE_TOTAL_QUERY, { owner, name, number });
  const total = data.repository?.pullRequest?.timelineItems.totalCount;
  if (total === undefined) throw new Error(`PR #${number} の timeline 件数を取得できませんでした`);
  return { total, events: await client.getIssueTimeline(repository, number) };
}

async function fetchAuthorHistories(
  client: GitHubApiClient,
  guard: () => Promise<void>,
  repository: string,
  authors: readonly string[],
): Promise<Map<string, AuthorMergeHistory>> {
  const histories = new Map<string, AuthorMergeHistory>();
  for (let i = 0; i < authors.length; i += AUTHOR_BATCH_SIZE) {
    const chunk = authors.slice(i, i + AUTHOR_BATCH_SIZE);
    await guard();
    const data = await client.graphql<
      Record<string, { issueCount: number; nodes: AuthorMergeHistory["merges"] }>
    >(buildAuthorMergesQuery(repository, chunk), {});
    chunk.forEach((author, index) => {
      const result = data[`a${index}`];
      if (!result) throw new Error(`作者 ${author} のマージ実績を取得できませんでした`);
      histories.set(author, { total: result.issueCount, merges: result.nodes });
    });
  }
  return histories;
}

export async function runBackfill(
  options: BackfillOptions,
  client = new GitHubApiClient(),
  log: (message: string) => void = console.log,
  loadModerators: typeof loadModeratorRoster = loadModeratorRoster,
): Promise<DepthsSnapshot[]> {
  const { repository, dataDir } = options;
  const history = listDepthsHistoryPaths(dataDir)
    .flatMap((path) => parseDepthsHistory(readFileSync(path, "utf-8")))
    .filter((s) => s.Repository === repository);
  const targets = history.filter((s) => {
    const time = Date.parse(s.Timestamp);
    return (
      time >= (options.from?.getTime() ?? -Infinity) && time <= (options.to?.getTime() ?? Infinity)
    );
  });
  if (targets.length === 0) {
    throw new Error(`対象期間の履歴がありません: ${dataDir}`);
  }
  const times = targets.map((s) => Date.parse(s.Timestamp)).sort((a, b) => a - b);
  const [start, end] = [times[0], times[times.length - 1]];
  const guard = createRateGuard(client, log);
  const moderators = (await loadModerators(client, repository)).logins;

  // 1. 対象期間にオープンだった可能性がある New-Package PR
  const found = new Map<number, FoundPr>();
  const base = `repo:${repository} is:pr label:New-Package`;
  const windowStart = start - FIRST_REVIEW_COHORT_WINDOW_DAYS * DAY_MS;
  await searchAll(
    client,
    guard,
    `${base} is:open`,
    "created",
    Date.parse(REPOSITORY_EPOCH),
    end,
    found,
  );
  await searchAll(
    client,
    guard,
    `${base} is:closed created:<=${new Date(end).toISOString()}`,
    "closed",
    windowStart,
    Date.now(),
    found,
  );
  const sorted = [...found.values()].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number,
  );
  log(`対象 PR: ${sorted.length} 件 / 観測: ${targets.length} 件`);
  const { prs, unresolved } = await attachStateEvents(client, guard, sorted);
  log(`close / reopen 履歴の取得: ${prs.length} 件`);
  if (unresolved.length > 0) {
    log(`警告: ID で取得できず除外した PR: ${unresolved.map((n) => `#${n}`).join(", ")}`);
  }

  // 2. レビュー・コメント
  const cohortPrs = prs.filter((pr) => times.some((at) => isCohortCandidateAt(pr, at)));
  const { owner, name } = parseRepository(repository);
  const invoker = <T = unknown>(query: string, variables?: Record<string, unknown>) =>
    client.graphql<T>(query, variables);
  const interventions = new Map<number, PrInterventionInput>();
  for (let i = 0; i < cohortPrs.length; i += INTERVENTION_BATCH_SIZE) {
    const chunk = cohortPrs.slice(i, i + INTERVENTION_BATCH_SIZE).map((pr) => pr.number);
    await guard();
    for (const prNode of await fetchInterventionBatchNodes({ client, owner, name, chunk })) {
      const { node } = await resolvePrInterventionWithPaging(
        invoker,
        owner,
        name,
        prNode,
        moderators,
      );
      interventions.set(node.number, node as PrInterventionInput);
    }
  }
  log(`介入情報の取得: ${interventions.size} 件`);

  // 3. 作者のマージ実績（初回提出者の判定用）
  const authors = [...new Set(cohortPrs.flatMap((pr) => (pr.author ? [pr.author] : [])))].filter(
    // [bot] 形式の作者は検索クエリにできず、初回提出者にもならない
    (author) => !author.includes("["),
  );
  const histories = await fetchAuthorHistories(client, guard, repository, authors);
  log(`作者の実績取得: ${histories.size} 人`);

  // 4. 観測時刻ごとに再構成
  const timelines = new Map<number, BackfillTimeline>();
  const rebuilt: DepthsSnapshot[] = [];
  for (const atMs of times) {
    let healthyHead: BackfillPr | null = null;
    let firstTimerHead: BackfillPr | null = null;
    // 起票が古い順に調べ、両方の先頭が決まったら打ち切る
    for (const pr of prs) {
      if (healthyHead && firstTimerHead) break;
      if (!isOpenAt(pr, atMs)) continue;
      const firstTimer = isFirstTimerAt(pr, histories.get(pr.author ?? ""), atMs);
      if (healthyHead && !firstTimer) continue;
      let timeline = timelines.get(pr.number);
      if (!timeline) {
        await guard();
        timeline = await fetchTimeline(client, repository, pr.number);
        timelines.set(pr.number, timeline);
        if (timeline.total > TIMELINE_WARN_EVENTS) {
          log(`警告: PR #${pr.number} の timeline が ${timeline.total} 件あります`);
        }
      }
      if (!isHealthyAt(pr, timeline, atMs)) continue;
      healthyHead ??= pr;
      if (firstTimer) firstTimerHead ??= pr;
    }
    const at = new Date(atMs);
    rebuilt.push(
      createBackfillSnapshot({
        at,
        repository,
        healthyHead,
        firstTimerHead,
        frontiers: reconstructFrontiers({ at, prs, interventions, histories, moderators }),
      }),
    );
  }

  // 期間を分けて実行しても前の区間が消えないよう、今回分だけを置き換える
  const backfillPath = join(dataDir, DEPTHS_BACKFILL_FILE);
  const merged = mergeBackfillSnapshots(
    existsSync(backfillPath) ? parseDepthsHistory(readFileSync(backfillPath, "utf-8")) : [],
    rebuilt,
  );
  const report = formatBackfillReport({
    from: new Date(start).toISOString(),
    to: new Date(end).toISOString(),
    rows: rebuilt.length,
    totalRows: merged.length,
    errors: measureBackfillError(targets, rebuilt),
    largeTimelines: [...timelines]
      .filter(([, t]) => t.total > TIMELINE_WARN_EVENTS)
      .map(([number, t]) => ({ number, total: t.total })),
    unresolved,
  });
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(backfillPath, merged.map((s) => `${JSON.stringify(s)}\n`).join(""), "utf-8");
  writeFileSync(join(dataDir, DEPTHS_BACKFILL_REPORT_FILE), report, "utf-8");
  log(report);
  return rebuilt;
}

if (import.meta.main) {
  try {
    await runBackfill(parseArgs(process.argv.slice(2)));
  } catch (err: unknown) {
    console.error(`エラー: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
