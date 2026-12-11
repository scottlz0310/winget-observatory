import type { GitHubApiClient } from "../api/github";
import { buildOpenQueueQueryParts } from "../domain/labels";
import type { OpenQueuePr } from "../models/queue-distribution";

/** 1 回の検索で取得する件数（GraphQL の上限） */
export const OPEN_QUEUE_PAGE_SIZE = 100;

const toSearchTimestamp = (ms: number): string => new Date(ms).toISOString().replace(".000Z", "Z");

/**
 * 基準 PR より前に起票された全オープン PR（作成順の待ち行列の母集団）を取得する。
 *
 * カーソル（件数オフセット）で送ると、取得中に PR が閉じた分だけ後続がずれて取りこぼすため、
 * 毎回、取得できた最後の起票日時以降を検索し直す。Search の 1,000 件上限もこれで超える。
 * 部分的な件数を観測値として残さないよう、全件を取得できない場合は中断する。
 */
export async function collectOpenQueue(
  client: Pick<GitHubApiClient, "searchOpenQueuePage">,
  repository: string,
  createdBefore: Date,
): Promise<OpenQueuePr[]> {
  const baseQuery = buildOpenQueueQueryParts(repository).join(" ");
  const before = toSearchTimestamp(createdBefore.getTime());
  // 範囲指定は両端を含むため、基準 PR 自身の起票時刻の 1 秒前を終端にする
  const until = toSearchTimestamp(createdBefore.getTime() - 1000);
  const prs = new Map<number, OpenQueuePr>();
  let from: string | null = null;

  for (;;) {
    const range: string = from ? `created:${from}..${until}` : `created:<${before}`;
    const page = await client.searchOpenQueuePage(
      `${baseQuery} ${range} sort:created-asc`,
      OPEN_QUEUE_PAGE_SIZE,
    );
    if (page.items.length < Math.min(page.totalCount, OPEN_QUEUE_PAGE_SIZE)) {
      throw new Error(
        `オープン PR の取得結果が不足しています（${range}: 総件数 ${page.totalCount} 件に対して ${page.items.length} 件）。`,
      );
    }
    for (const pr of page.items) {
      prs.set(pr.number, pr);
    }
    if (page.totalCount <= page.items.length) {
      return [...prs.values()];
    }

    const last: string = page.items[page.items.length - 1].createdAt;
    if (last === from) {
      throw new Error(
        `オープン PR の全件取得が進みません（起票日時 ${last} の PR が ${OPEN_QUEUE_PAGE_SIZE} 件以上あります）。`,
      );
    }
    from = last;
  }
}
