import type { GitHubApiClient } from "../api/github";
import { buildOpenQueueQueryParts } from "../domain/labels";
import type { OpenQueuePr } from "../models/queue-distribution";

/** GitHub Search が 1 つのクエリで返せる結果の上限 */
const SEARCH_RESULT_LIMIT = 1000;

const toSearchTimestamp = (ms: number): string => new Date(ms).toISOString().replace(".000Z", "Z");

/**
 * 基準 PR より前に起票された全オープン PR（作成順の待ち行列の母集団）を取得する。
 * Search の上限を超える分は、取得できた最後の起票日時から続きを検索する。
 */
export async function collectOpenQueue(
  client: Pick<GitHubApiClient, "searchOpenQueuePage">,
  repository: string,
  createdBefore: Date,
  warn: (msg: string) => void = console.warn,
): Promise<OpenQueuePr[]> {
  const baseQuery = buildOpenQueueQueryParts(repository).join(" ");
  const before = toSearchTimestamp(createdBefore.getTime());
  // 範囲指定は両端を含むため、基準 PR 自身の起票時刻の 1 秒前を終端にする
  const until = toSearchTimestamp(createdBefore.getTime() - 1000);
  const prs = new Map<number, OpenQueuePr>();
  let from: string | null = null;
  let expected: number | null = null;

  for (;;) {
    const range: string = from ? `created:${from}..${until}` : `created:<${before}`;
    const query = `${baseQuery} ${range} sort:created-asc`;
    let cursor: string | null = null;
    let windowTotal = 0;
    let last: string | null = from;
    do {
      const page = await client.searchOpenQueuePage(query, cursor);
      windowTotal = page.totalCount;
      for (const pr of page.items) {
        prs.set(pr.number, pr);
        last = pr.createdAt;
      }
      cursor = page.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null;
    } while (cursor);

    expected ??= windowTotal;
    if (windowTotal <= SEARCH_RESULT_LIMIT) break;
    if (last === null || last === from) {
      throw new Error(
        `オープン PR の全件取得が進みません（${range} が ${windowTotal} 件で、Search の上限 ${SEARCH_RESULT_LIMIT} 件を超えています）。`,
      );
    }
    from = last;
  }

  // ページ送りの途中で PR が閉じると結果がずれるため、差があれば残す
  if (prs.size !== expected) {
    warn(
      `::warning::オープン PR の取得件数が検索の総件数と一致しません（取得 ${prs.size} 件 / 総件数 ${expected} 件）`,
    );
  }
  return [...prs.values()];
}
