import type { GitHubDetailedSearchItem, GitHubDetailedSearchResult } from "../models/progress";
import type { SampleCacheEntry } from "../models/sample-cache";
import { hasValidatedReadyVersion } from "./first-timer";
import { HOUR_MS } from "./formatters";
import { buildMergedCandidateQueryParts } from "./labels";
import { indexSampleCache } from "./sample-cache";

/** 差分候補走査時のウォーターマーク重複バッファ（時間）。Search 遅延・ラベル後付けを吸収する */
export const DEFAULT_INCREMENTAL_OVERLAP_HOURS = 24;

/** 差分候補走査を有効にするための最低キャッシュ件数（下回る場合は初期フェーズとしてフル走査する） */
export const MIN_INCREMENTAL_CACHE_ENTRIES = 10;

export type CandidateScanMode = "full" | "incremental";

export interface CandidateScanPlan {
  mode: CandidateScanMode;
  scanSince: Date;
  watermarkMs: number | null;
  windowCacheCount: number;
}

export interface CandidateSearchClient {
  searchIssuesDetailed(
    query: string,
    sort?: string,
    order?: string,
    perPage?: number,
    page?: number,
    cursor?: string | null,
  ): Promise<GitHubDetailedSearchResult>;
}

export interface CollectMergedCandidatesParams {
  client: CandidateSearchClient;
  repository: string;
  since: Date;
  until: Date;
  targetPr?: number | null;
  requiredLabels: readonly string[];
  fetchLimit?: number;
  pageSize?: number;
  maxPagesPerWindow?: number;
}

export interface CollectMergedCandidatesResult {
  items: GitHubDetailedSearchItem[];
  /**
   * 全窓・全ページの走査が fetchLimit 打ち切りや空ページ途中終了なく完了したか。
   * 検索対象外キャッシュの安全パージ判定に用いる。
   */
  complete: boolean;
}

interface WindowSlice {
  since: Date;
  until: Date;
}

/**
 * 探索期間内のマージ済み PR を GitHub Search API により全量走査し、
 * 収集結果と「全窓・全ページを打ち切りなく走査完了したか」の状態を返す。
 *
 * Search API の 1,000 件上限（100件/page × 10ページ）を回避するため、
 * 1 走査窓で 1,000 件を超過する過密期間については、未走査範囲を捨てずに
 * 時間範囲を二分（bisect）して再帰的に漏れなく走査する「動的二分窓走査方式」を採用する。
 *
 * @param params 探索パラメータ
 * @returns 収集されたマージ済み PR アイテム一覧（降順）と走査完了フラグ
 */
export async function collectMergedCandidatesWithStatus(
  params: CollectMergedCandidatesParams,
): Promise<CollectMergedCandidatesResult> {
  const {
    client,
    repository,
    since,
    until,
    targetPr,
    requiredLabels,
    fetchLimit = 5000,
    pageSize = 100,
    maxPagesPerWindow = 10,
  } = params;

  if (since.getTime() >= until.getTime() || fetchLimit <= 0) {
    return { items: [], complete: false };
  }

  const candidates: GitHubDetailedSearchItem[] = [];
  const seenPrNumbers = new Set<number>();
  let incomplete = false;

  // LIFO スタック: 新しい期間から先に処理するため、二分時は古い方を先に push し新しい方を後に push する
  const stack: WindowSlice[] = [{ since, until }];

  while (stack.length > 0 && candidates.length < fetchLimit) {
    const currentSlice = stack.pop();
    if (!currentSlice) break;

    const sliceSince = currentSlice.since;
    const sliceUntil = currentSlice.until;
    if (sliceSince.getTime() >= sliceUntil.getTime()) {
      continue;
    }

    const query = buildMergedCandidateQueryParts(
      repository,
      sliceSince.toISOString(),
      sliceUntil.toISOString(),
      requiredLabels,
    ).join(" ");

    // 窓の 1 ページ目をまず取得
    const firstPage = await client.searchIssuesDetailed(
      query,
      "updated",
      "desc",
      pageSize,
      1,
      null,
    );

    // 候補が 0 件ならこの窓は完了
    if (firstPage.totalCount === 0) {
      continue;
    }

    // 1 窓の収容上限（既定 1,000 件）を超過している場合は、この窓を二分する
    const windowCapacity = maxPagesPerWindow * pageSize;
    if (firstPage.totalCount > windowCapacity) {
      const durationMs = sliceUntil.getTime() - sliceSince.getTime();
      if (durationMs <= 1000) {
        throw new Error(
          `期間 (${sliceSince.toISOString()} .. ${sliceUntil.toISOString()}) のマージ済み PR 件数が Search API の上限 1,000 件を超過しており、これ以上分割できないため安全に全件走査できません。`,
        );
      }
      const midMs = Math.floor((sliceSince.getTime() + sliceUntil.getTime()) / 2);
      const mid = new Date(midMs);
      // 古い方を先に push、新しい方を後に push（新しい方から pop される）
      stack.push({ since: sliceSince, until: mid });
      stack.push({ since: mid, until: sliceUntil });
      continue;
    }

    if (!firstPage.items || firstPage.items.length === 0) {
      incomplete = true;
      continue;
    }

    // 1,000 件以内に収まっている窓: 1 ページ目のアイテムを追加し、残りをページネーション取得
    const addItems = (items: GitHubDetailedSearchItem[]): boolean => {
      for (const item of items) {
        if (candidates.length >= fetchLimit) {
          incomplete = true;
          return false;
        }
        if ((targetPr == null || item.number !== targetPr) && item.pull_request?.merged_at) {
          if (!seenPrNumbers.has(item.number)) {
            seenPrNumbers.add(item.number);
            candidates.push(item);
            if (candidates.length >= fetchLimit) {
              incomplete = true;
              return false;
            }
          }
        }
      }
      return true;
    };

    if (!addItems(firstPage.items)) {
      break;
    }

    let hasNextPage = Boolean(
      firstPage.pageInfo ? firstPage.pageInfo.hasNextPage : firstPage.items.length >= pageSize,
    );
    let cursor = firstPage.pageInfo?.endCursor ?? null;
    let page = 2;

    while (hasNextPage && page <= maxPagesPerWindow && candidates.length < fetchLimit) {
      const res = await client.searchIssuesDetailed(
        query,
        "updated",
        "desc",
        pageSize,
        page,
        cursor,
      );

      if (!res.items || res.items.length === 0) {
        incomplete = true;
        break;
      }

      if (!addItems(res.items)) {
        break;
      }

      hasNextPage = Boolean(res.pageInfo ? res.pageInfo.hasNextPage : res.items.length >= pageSize);
      cursor = res.pageInfo?.endCursor ?? null;
      page++;
    }

    // 万が一 totalCount の過小報告等で maxPagesPerWindow に達してなお未取得データが残っている場合
    if (hasNextPage && page > maxPagesPerWindow) {
      const durationMs = sliceUntil.getTime() - sliceSince.getTime();
      if (durationMs <= 1000) {
        throw new Error(
          `期間 (${sliceSince.toISOString()} .. ${sliceUntil.toISOString()}) のマージ済み PR 件数が Search API の上限 1,000 件を超過しており、これ以上分割できないため安全に全件走査できません。`,
        );
      }
      const midMs = Math.floor((sliceSince.getTime() + sliceUntil.getTime()) / 2);
      const mid = new Date(midMs);
      stack.push({ since: sliceSince, until: mid });
      stack.push({ since: mid, until: sliceUntil });
    } else if (hasNextPage) {
      incomplete = true;
    }
  }

  if (stack.length > 0) {
    incomplete = true;
  }

  // 降順ソートを保証
  candidates.sort(
    (a, b) =>
      new Date(b.pull_request?.merged_at ?? b.updated_at).getTime() -
      new Date(a.pull_request?.merged_at ?? a.updated_at).getTime(),
  );

  return {
    items: candidates,
    complete: !incomplete,
  };
}

/**
 * 探索期間内のマージ済み PR を GitHub Search API により全量走査する。
 *
 * @param params 探索パラメータ
 * @returns 収集されたマージ済み PR アイテム一覧（降順）
 */
export async function collectMergedCandidates(
  params: CollectMergedCandidatesParams,
): Promise<GitHubDetailedSearchItem[]> {
  const result = await collectMergedCandidatesWithStatus(params);
  return result.items;
}

/**
 * キャッシュ蓄積量と fullSync 指定から、マージ済み候補検索を「フル走査」にするか
 * 「ウォーターマーク（最新 MergedAt − 重複バッファ）からの差分走査」にするかを判定する。
 */
export function resolveCandidateScanPlan(params: {
  cacheEntries: readonly SampleCacheEntry[];
  sinceDate: Date;
  untilDate: Date;
  fullSync?: boolean;
  overlapHours?: number;
  minEntries?: number;
}): CandidateScanPlan {
  const {
    cacheEntries,
    sinceDate,
    untilDate,
    fullSync = false,
    overlapHours = DEFAULT_INCREMENTAL_OVERLAP_HOURS,
    minEntries = MIN_INCREMENTAL_CACHE_ENTRIES,
  } = params;
  const sinceMs = sinceDate.getTime();
  const untilMs = untilDate.getTime();

  let windowCacheCount = 0;
  let maxMergedMs = Number.NEGATIVE_INFINITY;
  for (const entry of indexSampleCache(cacheEntries).values()) {
    // 差分走査で実際に再利用できる検証済み sample のみを蓄積量・ウォーターマークの基準にする
    if (entry.Type !== "sample" || !hasValidatedReadyVersion(entry.FirstTimerVersion)) continue;
    const mergedMs = Date.parse(entry.MergedAt);
    if (!Number.isFinite(mergedMs) || mergedMs < sinceMs || mergedMs > untilMs) continue;
    windowCacheCount++;
    if (mergedMs > maxMergedMs) {
      maxMergedMs = mergedMs;
    }
  }

  const watermarkMs = Number.isFinite(maxMergedMs) ? maxMergedMs : null;

  if (fullSync || watermarkMs === null || windowCacheCount < minEntries) {
    return {
      mode: "full",
      scanSince: sinceDate,
      watermarkMs,
      windowCacheCount,
    };
  }

  const incrementalSinceMs = Math.min(watermarkMs, untilMs) - overlapHours * HOUR_MS;
  if (incrementalSinceMs <= sinceMs) {
    return {
      mode: "full",
      scanSince: sinceDate,
      watermarkMs,
      windowCacheCount,
    };
  }

  return {
    mode: "incremental",
    scanSince: new Date(incrementalSinceMs),
    watermarkMs,
    windowCacheCount,
  };
}

/**
 * 差分走査で取得した新規候補と、キャッシュ内に保持済みの [sinceDate, untilDate] 候補を
 * PR 番号で重複排除（新規走査結果を優先）しつつマージ日時降順で統合する。
 */
export function mergeIncrementalCandidatesWithCache(params: {
  scannedCandidates: readonly GitHubDetailedSearchItem[];
  cacheEntries: readonly SampleCacheEntry[];
  sinceDate: Date;
  untilDate: Date;
  targetPr?: number | null;
}): GitHubDetailedSearchItem[] {
  const { scannedCandidates, cacheEntries, sinceDate, untilDate, targetPr } = params;
  const sinceMs = sinceDate.getTime();
  const untilMs = untilDate.getTime();
  const byNumber = new Map<number, GitHubDetailedSearchItem>();

  // 差分 Search の最新結果を優先して登録
  for (const item of scannedCandidates) {
    if (targetPr != null && item.number === targetPr) continue;
    byNumber.set(item.number, item);
  }

  // キャッシュ内の期間内エントリを後勝ち（indexSampleCache）で最新化してから仮想候補として補完する
  for (const entry of indexSampleCache(cacheEntries).values()) {
    if ((targetPr != null && entry.Number === targetPr) || byNumber.has(entry.Number)) continue;
    const mergedMs = Date.parse(entry.MergedAt);
    if (!Number.isFinite(mergedMs) || mergedMs < sinceMs || mergedMs > untilMs) continue;

    if (entry.Type === "sample") {
      // 未検証の旧世代キャッシュは検索候補外のゾンビである可能性があるため差分走査の仮想候補には混ぜず、
      // キャッシュ本体に温存して週次フル走査時に再計測または自動パージへ委ねる。
      if (!hasValidatedReadyVersion(entry.FirstTimerVersion)) continue;
      byNumber.set(entry.Number, {
        number: entry.Number,
        title: entry.Title,
        html_url: "",
        created_at: entry.CreatedAt,
        updated_at: entry.MergedAt,
        pull_request: { merged_at: entry.MergedAt },
        ...(entry.Author ? { author: entry.Author } : {}),
      });
    } else if (entry.Reason !== "not-first-timer-candidate") {
      // 旧世代の no-ready を空タイトル仮想候補として展開すると再評価で空タイトル sample が永続化されるため除外する
      if (entry.Reason === "no-ready" && !hasValidatedReadyVersion(entry.FirstTimerVersion)) {
        continue;
      }
      // not-first-timer-candidate は author 情報を保持しないため、仮想候補へ展開すると
      // isCandidateEligible が誤って true になり不要な詳細再取得が発火する。
      // キャッシュ本体には残しつつ、仮想候補への補完は行わない。
      byNumber.set(entry.Number, {
        number: entry.Number,
        title: "",
        html_url: "",
        created_at: entry.MergedAt,
        updated_at: entry.MergedAt,
        pull_request: { merged_at: entry.MergedAt },
      });
    }
  }

  return Array.from(byNumber.values()).sort(
    (a, b) =>
      new Date(b.pull_request?.merged_at ?? b.updated_at).getTime() -
      new Date(a.pull_request?.merged_at ?? a.updated_at).getTime(),
  );
}
