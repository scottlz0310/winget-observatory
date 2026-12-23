import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitHubApiClient } from "../../src/api/github";
import { fetchFirstReviewFrontiers, parseArgs } from "../../src/cli/explore-depths";
import { CURRENT_DEPTHS_VERSION } from "../../src/domain/depths";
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

  test("全提出者初動前線から wingetbot・[bot]・GraphQL Bot を除外し、人間の常連提出者は保持する", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-mainstream-bot-"));
    const cachePath = join(tmpDir, "mainstream-interventions.jsonl");
    const now = new Date("2026-12-22T00:00:00Z");
    const batchCalls: number[][] = [];

    const mockClient = {
      graphql: async (query: string, vars?: Record<string, unknown>) => {
        if (query.includes("SearchInterventionLightCandidates")) {
          const q = String(vars?.query ?? "");
          if (q.includes("is:open")) {
            return {
              search: {
                issueCount: 5,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    number: 700001,
                    updatedAt: "2026-12-20T10:00:00Z",
                    author: { __typename: "User", login: "wingetbot" },
                    authorAssociation: "COLLABORATOR",
                  },
                  {
                    number: 700002,
                    updatedAt: "2026-12-20T10:00:00Z",
                    author: { __typename: "Bot", login: "renovate" },
                    authorAssociation: "NONE",
                  },
                  {
                    number: 700003,
                    updatedAt: "2026-12-20T10:00:00Z",
                    author: { __typename: "User", login: "dependabot[bot]" },
                    authorAssociation: "NONE",
                  },
                  {
                    // 軽量検索で __typename が欠けていても詳細ノードの __typename === "Bot" で除外されること
                    number: 700004,
                    updatedAt: "2026-12-20T10:00:00Z",
                    author: { login: "late-open-bot" },
                    authorAssociation: "NONE",
                  },
                  {
                    number: 700005,
                    updatedAt: "2026-12-20T10:00:00Z",
                    author: { __typename: "User", login: "regular-dev" },
                    authorAssociation: "CONTRIBUTOR",
                  },
                ],
              },
            };
          }
          if (q.includes("is:merged")) {
            return {
              search: {
                issueCount: 3,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    number: 700011,
                    updatedAt: "2026-12-21T10:00:00Z",
                    author: { __typename: "User", login: "WinGetBot" },
                    authorAssociation: "COLLABORATOR",
                  },
                  {
                    number: 700012,
                    updatedAt: "2026-12-21T10:00:00Z",
                    author: { login: "late-merged-bot" },
                    authorAssociation: "NONE",
                  },
                  {
                    number: 700013,
                    updatedAt: "2026-12-21T10:00:00Z",
                    author: { __typename: "User", login: "first-timer" },
                    authorAssociation: "NONE",
                  },
                ],
              },
            };
          }
        }

        const matchedNumbers = [...query.matchAll(/pr\d+:\s*pullRequest\(number:\s*(\d+)\)/g)].map(
          (m) => Number(m[1]),
        );
        if (matchedNumbers.length > 0) {
          batchCalls.push(matchedNumbers);
          const repo: Record<string, unknown> = {};
          for (const [idx, num] of matchedNumbers.entries()) {
            const isBotDetail = num === 700004 || num === 700012;
            const isMerged = num >= 700010;
            const login =
              num === 700004
                ? "late-open-bot"
                : num === 700012
                  ? "late-merged-bot"
                  : num === 700005
                    ? "regular-dev"
                    : "first-timer";
            repo[`pr${idx}`] = {
              number: num,
              title: `New package: App.${num}`,
              url: `https://github.com/microsoft/winget-pkgs/pull/${num}`,
              createdAt: isBotDetail
                ? "2026-12-19T00:00:00Z"
                : isMerged
                  ? "2026-11-04T00:00:00Z"
                  : "2026-11-02T00:00:00Z",
              updatedAt: "2026-12-20T10:00:00Z",
              mergedAt: isMerged ? "2026-12-21T10:00:00Z" : null,
              author: { __typename: isBotDetail ? "Bot" : "User", login },
              authorAssociation: num === 700005 ? "CONTRIBUTOR" : "NONE",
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
                    submittedAt: "2026-12-20T10:00:00Z",
                    createdAt: "2026-12-20T10:00:00Z",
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

        if (query.includes("a0:")) {
          return { a0: { issueCount: 1 } };
        }

        return {};
      },
    } as unknown as GitHubApiClient;

    try {
      const result = await fetchFirstReviewFrontiers({
        client: mockClient,
        repository: "microsoft/winget-pkgs",
        now,
        moderators: MODERATORS,
        mainstreamCachePath: cachePath,
      });

      // wingetbot / __typename:"Bot" / [bot] は軽量検索段階で弾かれ詳細取得バッチへ渡されない
      expect(batchCalls).toEqual([
        [700004, 700005],
        [700012, 700013],
      ]);

      // 全提出者初動前線には人間の 2 件のみ（ボット 5 件はすべて除外）
      expect(result.allAuthorsFirstReviewFrontier.CohortCount).toBe(2);
      expect(result.allAuthorsFirstReviewFrontier.OpenCount).toBe(1);
      expect(result.allAuthorsFirstReviewFrontier.MergedCount).toBe(1);
      expect(result.allAuthorsFirstReviewFrontier.MedianCreatedAt).toBe("2026-11-03T00:00:00.000Z");

      // 初回提出者初動前線には初回提出者の 1 件のみ
      expect(result.firstReviewFrontier.CohortCount).toBe(1);
      expect(result.firstReviewFrontier.MedianCreatedAt).toBe("2026-11-04T00:00:00.000Z");

      // キャッシュにもボット PR は保存されない
      const cached = parseMainstreamCache(readFileSync(cachePath, "utf-8"));
      expect(cached.map((e) => e.Number).sort((a, b) => a - b)).toEqual([700005, 700013]);
      expect(cached.every((e) => e.DepthsVersion === CURRENT_DEPTHS_VERSION)).toBeTrue();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
