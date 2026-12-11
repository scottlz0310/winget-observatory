import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitHubApiClient, GitHubDetailedSearchResult } from "../../src/api/github";
import { parseArgs, runProgressCli } from "../../src/cli/progress";
import { CURRENT_FIRST_TIMER_VERSION } from "../../src/domain/first-timer";
import { parseSampleCache, serializeSampleCacheEntries } from "../../src/domain/sample-cache";
import type { SampleCacheEntry } from "../../src/models/sample-cache";
import { emptyOpenQueuePage } from "../helpers/open-queue";

describe("CLI: progress ウォーターマーク差分走査と --full-sync (Issue #191 Phase 2)", () => {
  let tmpDir: string;
  let cachePath: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "winget-progress-inc-"));
    cachePath = join(tmpDir, "merged-samples.jsonl");
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test("parseArgs は --full-sync を解釈する", () => {
    expect(parseArgs([]).fullSync).toBe(false);
    expect(parseArgs(["--full-sync"]).fullSync).toBe(true);
  });

  test("キャッシュが十分にあるときは差分走査（watermark - 24h）に自動切替し、--full-sync 時は 90 日フル走査する", async () => {
    const now = new Date("2026-12-08T00:00:00Z");
    const cachedEntries: SampleCacheEntry[] = Array.from({ length: 12 }, (_, idx) => ({
      Type: "sample",
      Number: 700001 + idx,
      Title: `New package: Cached.App${idx}`,
      CreatedAt: "2026-10-15T00:00:00Z",
      LatestCommittedDate: "2026-10-15T00:30:00Z",
      ReadyAt: "2026-10-15T01:00:00Z",
      MergedAt: idx === 11 ? "2026-12-07T00:00:00.000Z" : "2026-11-20T00:00:00.000Z",
      CommitCount: 1,
      TotalDays: 20,
      TurnDays: 20,
      ReadyDays: 19.9,
      Author: `author-${idx}`,
      AuthorType: "User",
      AuthorAssociation: "NONE",
      IsFirstTimer: true,
      FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION,
    }));
    // 検索候補外だが 90 日窓内の旧世代サンプルキャッシュ（差分走査では再取得も誤パージもせず、フル走査時のみパージする）
    cachedEntries.push({
      Type: "sample",
      Number: 799999,
      Title: "Stale legacy entry",
      CreatedAt: "2026-10-10T00:00:00Z",
      LatestCommittedDate: "2026-10-10T00:30:00Z",
      ReadyAt: "2026-10-10T01:00:00Z",
      MergedAt: "2026-10-15T00:00:00.000Z",
      CommitCount: 1,
      TotalDays: 15,
      TurnDays: 15,
      ReadyDays: 14.9,
      Author: "legacy-user",
      IsFirstTimer: true,
      FirstTimerVersion: 4,
    });
    writeFileSync(cachePath, serializeSampleCacheEntries(cachedEntries), "utf-8");

    const mergedQueries: string[] = [];
    const mockClient = {
      getPullRequestDetails: async (_repo: string, num: number) => ({
        number: num,
        title: `PR #${num}`,
        url: `https://github.com/test/repo/pull/${num}`,
        state: "OPEN" as const,
        isDraft: false,
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-02T00:00:00Z",
        mergedAt: null,
        closedAt: null,
        labels: ["New-Package", "Validation-Completed"],
        commits: [{ oid: "abc", messageHeadline: "init", committedDate: "2026-11-01T00:00:00Z" }],
      }),
      getIssueTimeline: async () => [
        { event: "labeled", created_at: "2026-11-01T01:00:00Z", label: { name: "New-Package" } },
        {
          event: "labeled",
          created_at: "2026-11-01T02:00:00Z",
          label: { name: "Validation-Completed" },
        },
      ],
      searchOpenQueuePage: emptyOpenQueuePage,
      searchIssuesDetailed: async (query: string): Promise<GitHubDetailedSearchResult> => {
        if (
          query.includes("is:merged") &&
          query.includes("merged:") &&
          !query.includes("created:<")
        ) {
          mergedQueries.push(query);
          return {
            totalCount: 1,
            pageInfo: { hasNextPage: false, endCursor: null },
            items: [
              {
                number: 700012,
                title: "New package: Cached.App11",
                html_url: "https://github.com/test/repo/pull/700012",
                created_at: "2026-10-15T00:00:00Z",
                updated_at: "2026-12-07T00:00:00.000Z",
                pull_request: { merged_at: "2026-12-07T00:00:00.000Z" },
                author: "author-11",
              },
            ],
          };
        }
        if (query.includes("is:merged") || query.includes("is:closed")) {
          return { totalCount: 0, items: [] };
        }
        return {
          totalCount: 10,
          items: [
            {
              number: 100,
              title: "Oldest PR",
              html_url: "https://github.com/test/repo/pull/100",
              created_at: "2026-10-01T00:00:00Z",
              updated_at: "2026-10-02T00:00:00Z",
            },
          ],
        };
      },
      getPullRequestSampleData: async () => {
        throw new Error("cached sample should not be fetched");
      },
      graphql: async () => ({}),
    } as unknown as GitHubApiClient;

    // 1. 通常実行 -> 差分走査（watermark 2026-12-07T00:00:00Z - 24h = 2026-12-06T00:00:00.000Z）
    const incLogs: string[] = [];
    const incRes = await runProgressCli(
      {
        targetPr: 500,
        repository: "test/repo",
        lookbackDays: 30,
        firstTimerLookbackDays: 90,
        fetchBudget: 10,
        fetchLimit: 1000,
        cachePath,
        noLog: true,
        asJson: false,
        now,
      },
      mockClient,
      (m) => incLogs.push(m),
    );
    expect(mergedQueries).toHaveLength(1);
    expect(mergedQueries[0]).toContain("merged:2026-12-06T00:00:00.000Z..2026-12-08T00:00:00.000Z");
    expect(incLogs.some((l) => l.includes("差分走査"))).toBeTrue();
    // キャッシュ統合により 12 件の現行サンプルが統計に反映される
    expect(incRes.snapshot?.SampleCount).toBe(12);
    // 差分走査では検索外旧版 (#799999) を誤パージしない
    const afterIncCache = parseSampleCache(readFileSync(cachePath, "utf-8"));
    expect(afterIncCache.some((e) => e.Number === 799999)).toBeTrue();

    // 2. --full-sync 実行 -> 90 日フル走査（2026-09-09T00:00:00.000Z..）かつ検索外旧版がパージされる
    mergedQueries.length = 0;
    const fullLogs: string[] = [];
    await runProgressCli(
      {
        targetPr: 500,
        repository: "test/repo",
        lookbackDays: 30,
        firstTimerLookbackDays: 90,
        fetchBudget: 10,
        fetchLimit: 1000,
        cachePath,
        fullSync: true,
        noLog: true,
        asJson: false,
        now,
      },
      mockClient,
      (m) => fullLogs.push(m),
    );
    expect(mergedQueries).toHaveLength(1);
    expect(mergedQueries[0]).toContain("merged:2026-09-09T00:00:00.000Z..2026-12-08T00:00:00.000Z");
    expect(fullLogs.some((l) => l.includes("フル走査"))).toBeTrue();
    const afterFullCache = parseSampleCache(readFileSync(cachePath, "utf-8"));
    expect(afterFullCache.some((e) => e.Number === 799999)).toBeFalse();
  });
});
