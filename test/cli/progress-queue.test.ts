import { describe, expect, test } from "bun:test";
import { GitHubApiClient } from "../../src/api/github";
import { collectOpenQueue } from "../../src/cli/progress-queue";
import type { OpenQueuePage } from "../../src/models/progress";
import type { OpenQueuePr } from "../../src/models/queue-distribution";

const BEFORE = new Date("2026-10-29T00:00:00.000Z");
const START = Date.parse("2026-10-01T00:00:00Z");
const allPrs: OpenQueuePr[] = Array.from({ length: 1250 }, (_, i) => ({
  number: i + 1,
  createdAt: new Date(START + i * 60_000).toISOString().replace(".000Z", "Z"),
  labels: ["New-Package"],
}));

/** 起票日時の範囲・100 件ページ送り・1 クエリ 1,000 件の上限を再現する検索 */
function fakeSearch(prs: OpenQueuePr[], queries: string[]) {
  return {
    searchOpenQueuePage: async (query: string, cursor: string | null): Promise<OpenQueuePage> => {
      queries.push(query);
      const from = query.match(/created:([^<\s]+?)\.\./)?.[1];
      const matched = from ? prs.filter((p) => p.createdAt >= from) : prs;
      const offset = Number(cursor ?? 0);
      const reachable = Math.min(matched.length, 1000);
      return {
        totalCount: matched.length,
        items: matched.slice(offset, Math.min(offset + 100, reachable)),
        pageInfo: { hasNextPage: offset + 100 < reachable, endCursor: String(offset + 100) },
      };
    },
  };
}

describe("collectOpenQueue", () => {
  test("Search の 1,000 件上限を超える分は、最後の起票日時から続きを取得して重複を除く", async () => {
    const queries: string[] = [];
    const warnings: string[] = [];
    const result = await collectOpenQueue(fakeSearch(allPrs, queries), "o/r", BEFORE, (m) =>
      warnings.push(m),
    );

    expect(result.map((p) => p.number)).toEqual(allPrs.map((p) => p.number));
    expect(warnings).toEqual([]);
    expect(queries[0]).toBe(
      'repo:o/r is:pr is:open draft:false label:"New-Package" created:<2026-10-29T00:00:00Z sort:created-asc',
    );
    expect(queries.at(-1)).toContain(`created:${allPrs[999].createdAt}..2026-10-28T23:59:59Z `);
  });

  test("同じ起票日時が上限を超えて続きを取得できない場合は中断する", async () => {
    const same = allPrs.map((p) => ({ ...p, createdAt: "2026-10-01T00:00:00Z" }));

    await expect(collectOpenQueue(fakeSearch(same, []), "o/r", BEFORE)).rejects.toThrow(
      "全件取得が進みません",
    );
  });

  test("取得件数が総件数に満たない場合は警告を残す", async () => {
    const warnings: string[] = [];
    const client = {
      searchOpenQueuePage: async () => ({ totalCount: 3, items: allPrs.slice(0, 2) }),
    };

    await collectOpenQueue(client, "o/r", BEFORE, (m) => warnings.push(m));

    expect(warnings).toEqual([expect.stringContaining("取得 2 件 / 総件数 3 件")]);
  });
});

describe("GitHubApiClient.searchOpenQueuePage", () => {
  test("カーソルを渡し、起票日時とラベル名に変換する", async () => {
    let variables: unknown;
    const client = new GitHubApiClient({
      token: "test-token",
      fetch: async (_url, init) => {
        variables = JSON.parse(String(init?.body)).variables;
        return new Response(
          JSON.stringify({
            data: {
              search: {
                issueCount: 1,
                pageInfo: { hasNextPage: false, endCursor: "c2" },
                nodes: [
                  {
                    number: 7,
                    createdAt: "2026-10-01T00:00:00Z",
                    labels: { nodes: [{ name: "New-Package" }] },
                  },
                ],
              },
            },
          }),
          { status: 200 },
        );
      },
    });

    const page = await client.searchOpenQueuePage("repo:o/r", "c1");

    expect(variables).toEqual({ query: "repo:o/r", after: "c1" });
    expect(page).toEqual({
      totalCount: 1,
      items: [{ number: 7, createdAt: "2026-10-01T00:00:00Z", labels: ["New-Package"] }],
      pageInfo: { hasNextPage: false, endCursor: "c2" },
    });
  });
});
