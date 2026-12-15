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

/** 起票日時の範囲指定と、呼び出しの時点でオープンな PR だけを返す検索 */
function fakeSearch(open: () => OpenQueuePr[], queries: string[] = []) {
  return {
    searchOpenQueuePage: async (query: string, first: number): Promise<OpenQueuePage> => {
      queries.push(query);
      const from =
        query.match(/created:([^<\s]+?)\.\./)?.[1] ?? query.match(/created:>=([^\s]+)/)?.[1];
      const matched = from ? open().filter((p) => p.createdAt >= from) : open();
      return { totalCount: matched.length, items: matched.slice(0, first) };
    },
  };
}

describe("collectOpenQueue", () => {
  test("createdBefore 省略時（全体観測モード）は範囲上限なしで全オープン PR を取得する", async () => {
    const queries: string[] = [];
    const result = await collectOpenQueue(
      fakeSearch(() => allPrs, queries),
      "o/r",
    );

    expect(result.map((p) => p.number)).toEqual(allPrs.map((p) => p.number));
    expect(queries).toHaveLength(13);
    expect(queries[0]).toBe(
      'repo:o/r is:pr is:open draft:false label:"New-Package" sort:created-asc',
    );
    expect(queries[1]).toContain(`created:>=${allPrs[99].createdAt} `);
  });
  test("最後の起票日時以降を検索し直して、Search の 1,000 件上限を超える全件を重複なく取得する", async () => {
    const queries: string[] = [];
    const result = await collectOpenQueue(
      fakeSearch(() => allPrs, queries),
      "o/r",
      BEFORE,
    );

    expect(result.map((p) => p.number)).toEqual(allPrs.map((p) => p.number));
    expect(queries).toHaveLength(13);
    expect(queries[0]).toBe(
      'repo:o/r is:pr is:open draft:false label:"New-Package" created:<2026-10-29T00:00:00Z sort:created-asc',
    );
    expect(queries[1]).toContain(`created:${allPrs[99].createdAt}..2026-10-28T23:59:59Z `);
  });

  test("取得の途中で取得済みの PR が閉じても、後続を取りこぼさない", async () => {
    const queries: string[] = [];
    const open = () => (queries.length > 1 ? allPrs.slice(1) : allPrs);

    const result = await collectOpenQueue(fakeSearch(open, queries), "o/r", BEFORE);

    expect(result.map((p) => p.number)).toEqual(allPrs.map((p) => p.number));
  });

  test.each([
    ["総件数 201 件に対して返却が 50 件", 201, 50],
    ["最終ページが総件数に満たない", 3, 2],
    ["総件数があるのに返却が空", 101, 0],
  ])("%s の場合は、部分集計を返さず中断する", async (_label, totalCount, returned) => {
    const client = {
      searchOpenQueuePage: async () => ({ totalCount, items: allPrs.slice(0, returned) }),
    };

    await expect(collectOpenQueue(client, "o/r", BEFORE)).rejects.toThrow("取得結果が不足");
  });

  test("同じ起票日時が 1 回の取得件数を超えて続きを取得できない場合は中断する", async () => {
    const same = allPrs.map((p) => ({ ...p, createdAt: "2026-10-01T00:00:00Z" }));

    await expect(
      collectOpenQueue(
        fakeSearch(() => same),
        "o/r",
        BEFORE,
      ),
    ).rejects.toThrow("全件取得が進みません");
  });
});

describe("GitHubApiClient.searchOpenQueuePage", () => {
  test("取得件数を渡し、起票日時とラベル名に変換する", async () => {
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

    const page = await client.searchOpenQueuePage("repo:o/r", 100);

    expect(variables).toEqual({ query: "repo:o/r", first: 100 });
    expect(page).toEqual({
      totalCount: 1,
      items: [{ number: 7, createdAt: "2026-10-01T00:00:00Z", labels: ["New-Package"] }],
    });
  });
});
