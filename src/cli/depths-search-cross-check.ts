import { type GitHubApiClient, parseRepository } from "../api/github";
import { OPEN_PRS_BY_LABEL_QUERY } from "../api/graphql-queries";
import { VALIDATION_COMPLETED_LABEL } from "../domain/labels";
import {
  classifySearchOmissions,
  formatSearchCrossCheckWarning,
  isHealthyListedPr,
  type ListedOpenPr,
} from "../domain/search-cross-check";
import type { DepthsRow, SearchCrossCheck } from "../models/depths";

/** 一覧の走査上限（100 件 × 20 ページ）。2026-12 時点では 4 ページで健康な 30 件に届く */
export const CROSS_CHECK_MAX_PAGES = 20;

interface OpenPrsByLabelResponse {
  repository?: {
    pullRequests?: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: Array<{
        number: number;
        url: string;
        createdAt: string;
        updatedAt: string;
        isDraft: boolean;
        labels: { nodes: Array<{ name: string }> };
      }>;
    } | null;
  } | null;
}

/** 検索を使わない一覧から、健康な PR を起票の古い順に limit 件まで集める */
async function listOldestHealthyPrs(
  client: GitHubApiClient,
  repository: string,
  limit: number,
  maxPages: number,
): Promise<{ prs: ListedOpenPr[]; truncated: boolean }> {
  const { owner, name } = parseRepository(repository);
  const prs: ListedOpenPr[] = [];
  let after: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    const res: OpenPrsByLabelResponse = await client.graphql<OpenPrsByLabelResponse>(
      OPEN_PRS_BY_LABEL_QUERY,
      // labels は OR 条件のため 1 つだけ指定し、残りの条件は手元で判定する
      { owner, name, labels: [VALIDATION_COMPLETED_LABEL], after },
    );
    const connection = res.repository?.pullRequests;
    if (!connection) {
      throw new Error(`${repository} のオープン PR 一覧が応答に含まれていません`);
    }
    for (const node of connection.nodes) {
      const pr: ListedOpenPr = { ...node, labels: node.labels.nodes.map((label) => label.name) };
      if (isHealthyListedPr(pr)) prs.push(pr);
    }
    if (prs.length >= limit || !connection.pageInfo.hasNextPage) {
      return { prs: prs.slice(0, limit), truncated: false };
    }
    after = connection.pageInfo.endCursor;
  }
  return { prs, truncated: true };
}

/**
 * 検索で得た健康的大底を、検索を使わない一覧と突き合わせる。
 * 補助的な確認なので、失敗しても観測は続け、「欠落なし」と区別できるよう failed を記録する。
 */
export async function crossCheckHealthyBottom(params: {
  client: GitHubApiClient;
  repository: string;
  healthyBottom: readonly DepthsRow[];
  limit: number;
  searchedAt: Date;
  maxPages?: number;
  warn?: (message: string) => void;
}): Promise<SearchCrossCheck> {
  const {
    client,
    repository,
    healthyBottom,
    limit,
    searchedAt,
    maxPages = CROSS_CHECK_MAX_PAGES,
    warn = console.warn,
  } = params;

  let listed: { prs: ListedOpenPr[]; truncated: boolean };
  try {
    listed = await listOldestHealthyPrs(client, repository, limit, maxPages);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    warn(`::warning::検索の欠落確認に失敗しました: ${message}`);
    return { Status: "failed", CheckedCount: 0, Missing: [], RecentlyUpdated: [] };
  }

  const result = classifySearchOmissions({
    listedHealthy: listed.prs,
    searched: healthyBottom,
    limit,
    searchedAt,
    truncated: listed.truncated,
  });
  const warning = formatSearchCrossCheckWarning(result);
  if (warning) warn(`::warning::${warning}`);
  return result;
}
