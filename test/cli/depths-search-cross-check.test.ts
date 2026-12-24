import { describe, expect, test } from "bun:test";
import type { GitHubApiClient } from "../../src/api/github";
import { crossCheckHealthyBottom } from "../../src/cli/depths-search-cross-check";
import type { DepthsRow } from "../../src/models/depths";

const node = (number: number, day: string, extraLabels: string[] = []) => ({
  number,
  url: `https://example.test/pull/${number}`,
  createdAt: `2026-10-${day}T00:00:00Z`,
  updatedAt: "2026-11-01T00:00:00Z",
  isDraft: false,
  labels: {
    nodes: ["New-Package", "Validation-Completed", ...extraLabels].map((name) => ({ name })),
  },
});
const row = (number: number, day: string) =>
  ({ Number: number, CreatedAt: `2026-10-${day}T00:00:00Z` }) as DepthsRow;

type Page = ReturnType<typeof node>[];

async function run(pages: Page[] | (() => never) | null, options: { maxPages?: number } = {}) {
  const warnings: string[] = [];
  const variables: Array<Record<string, unknown>> = [];
  const client = {
    graphql: async (_query: string, vars: Record<string, unknown>) => {
      variables.push(vars);
      if (typeof pages === "function") return pages();
      if (pages === null) return { repository: null };
      const index = vars.after ? Number(vars.after) : 0;
      return {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: index + 1 < pages.length, endCursor: String(index + 1) },
            nodes: pages[index],
          },
        },
      };
    },
  } as unknown as GitHubApiClient;
  const result = await crossCheckHealthyBottom({
    client,
    repository: "test/repo",
    healthyBottom: [row(2, "02"), row(4, "04")],
    limit: 2,
    searchedAt: new Date("2026-12-25T00:00:00Z"),
    warn: (message) => warnings.push(message),
    ...options,
  });
  return { result, warnings, variables };
}

describe("crossCheckHealthyBottom", () => {
  test("検索に出ない PR を警告し、番号を残す", async () => {
    const { result, warnings } = await run([[node(1, "01"), node(2, "02"), node(4, "04")]]);
    expect(result).toMatchObject({ Status: "complete", CheckedCount: 2, RecentlyUpdated: [] });
    expect(result.Missing.map((item) => item.Number)).toEqual([1]);
    expect(warnings).toEqual(["::warning::検索に出ない健康な PR が 1 件あります: #1"]);
  });

  test("limit 件そろうまでページをたどり、そろったら止める", async () => {
    const { result, warnings, variables } = await run([
      [node(1, "01", ["Needs-CLA"]), node(2, "02")],
      [node(4, "04")],
      [node(5, "05")],
    ]);
    expect(result).toEqual({
      Status: "complete",
      CheckedCount: 2,
      Missing: [],
      RecentlyUpdated: [],
    });
    expect(warnings).toEqual([]);
    expect(variables).toEqual([
      { owner: "test", name: "repo", labels: ["Validation-Completed"], after: null },
      { owner: "test", name: "repo", labels: ["Validation-Completed"], after: "1" },
    ]);
  });

  test("走査上限に達したら truncated を記録して警告する", async () => {
    const { result, warnings } = await run([[node(2, "02")], [node(4, "04")]], { maxPages: 1 });
    expect(result).toMatchObject({ Status: "truncated", CheckedCount: 1, Missing: [] });
    expect(warnings).toHaveLength(1);
  });

  test.each([
    [
      "通信エラー",
      () => {
        throw new Error("status 502");
      },
      "status 502",
    ],
    ["一覧の欠けた応答", null, "test/repo のオープン PR 一覧が応答に含まれていません"],
  ])("%s は failed として欠落なしと区別する", async (_name, pages, message) => {
    const { result, warnings } = await run(pages);
    expect(result.Status).toBe("failed");
    expect(warnings).toEqual([`::warning::検索の欠落確認に失敗しました: ${message}`]);
  });
});
