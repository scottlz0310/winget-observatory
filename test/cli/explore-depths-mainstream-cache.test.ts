import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitHubApiClient } from "../../src/api/github";
import { fetchFirstReviewFrontiers, parseArgs } from "../../src/cli/explore-depths";
import { parseMainstreamCache } from "../../src/domain/mainstream-cache";

const MODERATORS: ReadonlySet<string> = new Set(["stephengillie"]);

describe("CLI: explore-depths 主戦場ライン差分キャッシュ（Issue #191 Phase 1）", () => {
  test("parseArgs は --mainstream-cache-path と --full-sync を解釈する", () => {
    const parsed = parseArgs([
      "--mainstream-cache-path",
      "data/custom-mainstream.jsonl",
      "--full-sync",
    ]);
    expect(parsed.mainstreamCachePath).toBe("data/custom-mainstream.jsonl");
    expect(parsed.fullSync).toBe(true);
  });

  test("2 回目以降は updatedAt 未変更の Open / Merged PR で GraphQL バッチ取得をスキップし、updatedAt 更新や fullSync 時は再取得する", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-mainstream-cache-"));
    const cachePath = join(tmpDir, "mainstream-interventions.jsonl");
    const now = new Date("2026-12-08T00:00:00Z");

    let openUpdatedAt = "2026-12-05T10:00:00Z";
    const mergedUpdatedAt = "2026-12-06T12:00:00Z";
    const batchCalls: number[][] = [];

    const mockClient = {
      graphql: async (query: string, vars?: Record<string, unknown>) => {
        // 軽量 Search（Open / Merged）
        if (query.includes("SearchInterventionLightCandidates")) {
          const q = String(vars?.query ?? "");
          if (q.includes("is:open")) {
            return {
              search: {
                issueCount: 1,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    number: 600001,
                    updatedAt: openUpdatedAt,
                    author: { login: "alice" },
                    authorAssociation: "NONE",
                  },
                ],
              },
            };
          }
          if (q.includes("is:merged")) {
            return {
              search: {
                issueCount: 1,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    number: 600002,
                    updatedAt: mergedUpdatedAt,
                    author: { login: "bob" },
                    authorAssociation: "NONE",
                  },
                ],
              },
            };
          }
        }

        // 重い alias バッチ（介入詳細取得）
        const matchedNumbers = [...query.matchAll(/pr\d+:\s*pullRequest\(number:\s*(\d+)\)/g)].map(
          (m) => Number(m[1]),
        );
        if (matchedNumbers.length > 0) {
          batchCalls.push(matchedNumbers);
          const repo: Record<string, unknown> = {};
          for (const [idx, num] of matchedNumbers.entries()) {
            const isOpen = num === 600001;
            repo[`pr${idx}`] = {
              number: num,
              title: isOpen ? "New package: Alice.App" : "New package: Bob.App",
              url: `https://github.com/microsoft/winget-pkgs/pull/${num}`,
              createdAt: isOpen ? "2026-11-01T00:00:00Z" : "2026-11-02T00:00:00Z",
              updatedAt: isOpen ? openUpdatedAt : mergedUpdatedAt,
              mergedAt: isOpen ? null : mergedUpdatedAt,
              author: { __typename: "User", login: isOpen ? "alice" : "bob" },
              authorAssociation: "NONE",
              commits: { totalCount: 1 },
              assignees: { nodes: [] },
              reviews: {
                totalCount: 1,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    author: { __typename: "User", login: "stephengillie" },
                    authorAssociation: "COLLABORATOR",
                    state: "COMMENTED",
                    submittedAt: isOpen ? "2026-12-05T10:00:00Z" : "2026-12-06T12:00:00Z",
                    createdAt: isOpen ? "2026-12-05T10:00:00Z" : "2026-12-06T12:00:00Z",
                  },
                ],
              },
              comments: {
                totalCount: 0,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [],
              },
            };
          }
          return { repository: repo };
        }

        // 作者の生涯マージ件数クエリ
        if (query.includes("a0:")) {
          return {
            a0: { issueCount: 0 },
          };
        }

        return {};
      },
    } as unknown as GitHubApiClient;

    try {
      // 1 回目（キャッシュ不在 -> フル取得）
      const first = await fetchFirstReviewFrontiers({
        client: mockClient,
        repository: "microsoft/winget-pkgs",
        now,
        moderators: MODERATORS,
        mainstreamCachePath: cachePath,
      });
      expect(first.cacheStats).toEqual({
        fullSync: false,
        openReused: 0,
        openFetched: 1,
        mergedReused: 0,
        mergedFetched: 1,
        prunedCount: 0,
      });
      expect(batchCalls).toEqual([[600001], [600002]]);
      expect(existsSync(cachePath)).toBeTrue();
      expect(parseMainstreamCache(readFileSync(cachePath, "utf-8")).map((e) => e.Number)).toEqual([
        600001, 600002,
      ]);

      // 2 回目（updatedAt 未変更 -> Open/Merged ともにキャッシュ再利用、バッチ呼び出し 0 回）
      batchCalls.length = 0;
      const second = await fetchFirstReviewFrontiers({
        client: mockClient,
        repository: "microsoft/winget-pkgs",
        now,
        moderators: MODERATORS,
        mainstreamCachePath: cachePath,
      });
      expect(second.cacheStats).toEqual({
        fullSync: false,
        openReused: 1,
        openFetched: 0,
        mergedReused: 1,
        mergedFetched: 0,
        prunedCount: 0,
      });
      expect(batchCalls).toEqual([]);
      expect(second.firstReviewFrontier.CohortCount).toBe(first.firstReviewFrontier.CohortCount);

      // 3 回目（Open PR の updatedAt が進行 -> Open のみ再取得、Merged は再利用）
      batchCalls.length = 0;
      openUpdatedAt = "2026-12-07T08:00:00Z";
      const third = await fetchFirstReviewFrontiers({
        client: mockClient,
        repository: "microsoft/winget-pkgs",
        now,
        moderators: MODERATORS,
        mainstreamCachePath: cachePath,
      });
      expect(third.cacheStats).toEqual({
        fullSync: false,
        openReused: 0,
        openFetched: 1,
        mergedReused: 1,
        mergedFetched: 0,
        prunedCount: 0,
      });
      expect(batchCalls).toEqual([[600001]]);

      // 4 回目（fullSync: true -> キャッシュを無視して両方再取得）
      batchCalls.length = 0;
      const fourth = await fetchFirstReviewFrontiers({
        client: mockClient,
        repository: "microsoft/winget-pkgs",
        now,
        moderators: MODERATORS,
        mainstreamCachePath: cachePath,
        fullSync: true,
      });
      expect(fourth.cacheStats).toEqual({
        fullSync: true,
        openReused: 0,
        openFetched: 1,
        mergedReused: 0,
        mergedFetched: 1,
        prunedCount: 0,
      });
      expect(batchCalls).toEqual([[600001], [600002]]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
