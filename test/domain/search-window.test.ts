import { describe, expect, it } from "bun:test";
import { CURRENT_FIRST_TIMER_VERSION } from "../../src/domain/first-timer";
import {
  type CandidateSearchClient,
  collectMergedCandidates,
  collectMergedCandidatesWithStatus,
  mergeIncrementalCandidatesWithCache,
  resolveCandidateScanPlan,
} from "../../src/domain/search-window";
import type {
  GitHubDetailedSearchItem,
  GitHubDetailedSearchResult,
} from "../../src/models/progress";
import type { SampleCacheEntry } from "../../src/models/sample-cache";

describe("collectMergedCandidates（カーソルスライド方式）", () => {
  const createMockItem = (
    number: number,
    mergedAt: string,
    author: string = "user1",
  ): GitHubDetailedSearchItem => ({
    number,
    title: `PR #${number}`,
    html_url: `https://github.com/microsoft/winget-pkgs/pull/${number}`,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: mergedAt,
    author,
    pull_request: {
      merged_at: mergedAt,
    },
  });

  it("1,000件未満の場合は単一窓のページネーションのみで全件収集する", async () => {
    const since = new Date("2026-10-01T00:00:00Z");
    const until = new Date("2026-11-01T00:00:00Z");
    const queries: string[] = [];

    const mockClient: CandidateSearchClient = {
      searchIssuesDetailed: async (
        query,
        _sort,
        _order,
        _perPage,
        page,
      ): Promise<GitHubDetailedSearchResult> => {
        queries.push(query);
        if (page === 1) {
          return {
            totalCount: 3,
            pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
            items: [
              createMockItem(103, "2026-10-25T00:00:00Z"),
              createMockItem(102, "2026-10-20T00:00:00Z"),
            ],
          };
        }
        return {
          totalCount: 3,
          pageInfo: { hasNextPage: false, endCursor: null },
          items: [createMockItem(101, "2026-10-05T00:00:00Z")],
        };
      },
    };

    const results = await collectMergedCandidates({
      client: mockClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 100,
    });

    expect(results).toHaveLength(3);
    expect(results.map((r) => r.number)).toEqual([103, 102, 101]);
    expect(queries).toHaveLength(2);
    // 単一窓なのでクエリの日付範囲は不変
    expect(queries[0]).toContain(`merged:${since.toISOString()}..${until.toISOString()}`);
    expect(queries[1]).toContain(`merged:${since.toISOString()}..${until.toISOString()}`);
  });

  it("検索順（更新日時）とマージ日時が逆転していても、窓分割により未走査候補が欠落せず全件走査される（指摘1回帰テスト）", async () => {
    const since = new Date("2026-10-01T00:00:00Z");
    const until = new Date("2026-10-31T00:00:00Z");
    const mid = new Date(Math.floor((since.getTime() + until.getTime()) / 2));

    // 全期間（since..until）は 1,001 件。
    // そのうち、PR 1 は 10-02 マージ（古い）だが更新日時が最新（10-30）。
    // PR 2 は 10-25 マージ（新しい）だが更新日時が古い（10-05）。
    // 旧スライド方式だと PR 1 のマージ日時に飛んで PR 2 が欠落するが、
    // 動的二分方式なら時間範囲で分割されるため漏れなく走査される。
    const mockClient: CandidateSearchClient = {
      searchIssuesDetailed: async (
        query,
        _sort,
        _order,
        _perPage,
        _page = 1,
      ): Promise<GitHubDetailedSearchResult> => {
        if (
          query.includes(`..${until.toISOString()}`) &&
          query.includes(`${since.toISOString()}..`)
        ) {
          // 全期間は 1,001 件として二分を促す
          return {
            totalCount: 1001,
            pageInfo: { hasNextPage: true, endCursor: "c1" },
            items: [],
          };
        }

        if (
          query.includes(`..${until.toISOString()}`) &&
          query.includes(`${mid.toISOString()}..`)
        ) {
          // 後半（新しい期間 mid..until）: PR 2 (10-25 マージ)
          return {
            totalCount: 1,
            pageInfo: { hasNextPage: false, endCursor: null },
            items: [createMockItem(2, "2026-10-25T00:00:00Z")],
          };
        }

        if (
          query.includes(`..${mid.toISOString()}`) &&
          query.includes(`${since.toISOString()}..`)
        ) {
          // 前半（古い期間 since..mid）: PR 1 (10-02 マージ)
          return {
            totalCount: 1,
            pageInfo: { hasNextPage: false, endCursor: null },
            items: [createMockItem(1, "2026-10-02T00:00:00Z")],
          };
        }

        return { totalCount: 0, items: [] };
      },
    };

    const results = await collectMergedCandidates({
      client: mockClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 9999,
      requiredLabels: ["New-Package"],
      fetchLimit: 5000,
      pageSize: 100,
      maxPagesPerWindow: 10,
    });

    // PR 2 と PR 1 の両方が欠落せず収集されていること
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.number)).toEqual([2, 1]);
  });

  it("fetchLimit が 1 や 100 の倍数でない場合でも、ページ内の超過アイテムを追加せず厳格に上限を守る（指摘2回帰テスト）", async () => {
    const since = new Date("2026-10-01T00:00:00Z");
    const until = new Date("2026-11-01T00:00:00Z");

    const mockClient: CandidateSearchClient = {
      searchIssuesDetailed: async (): Promise<GitHubDetailedSearchResult> => {
        // 1 ページで 100 件のアイテムを返す
        const items = Array.from({ length: 100 }, (_, i) =>
          createMockItem(i + 1, "2026-10-15T00:00:00Z"),
        );
        return {
          totalCount: 100,
          pageInfo: { hasNextPage: false, endCursor: null },
          items,
        };
      },
    };

    // fetchLimit: 1 の場合、厳密に 1 件のみ返ること
    const results1 = await collectMergedCandidates({
      client: mockClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 1,
    });
    expect(results1).toHaveLength(1);

    // fetchLimit: 25 の場合、厳密に 25 件のみ返ること
    const results25 = await collectMergedCandidates({
      client: mockClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 25,
    });
    expect(results25).toHaveLength(25);
  });

  it("ちょうど 1,000 件で hasNextPage: false の場合、例外を投げず全 1,000 件を正常に収集して完了する（指摘3回帰テスト）", async () => {
    const since = new Date("2026-10-01T00:00:00Z");
    const until = new Date("2026-11-01T00:00:00Z");
    const fixedMergedAt = "2026-10-15T12:00:00.000Z";

    const mockClient: CandidateSearchClient = {
      searchIssuesDetailed: async (
        _query,
        _sort,
        _order,
        _perPage,
        page = 1,
      ): Promise<GitHubDetailedSearchResult> => {
        // 10 ページ各 100 件で計 1,000 件
        const items = Array.from({ length: 100 }, (_, i) =>
          createMockItem((page - 1) * 100 + i + 1, fixedMergedAt),
        );
        return {
          totalCount: 1000,
          pageInfo: {
            hasNextPage: page < 10,
            endCursor: page < 10 ? `c${page}` : null,
          },
          items,
        };
      },
    };

    const results = await collectMergedCandidates({
      client: mockClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 9999,
      requiredLabels: ["New-Package"],
      fetchLimit: 5000,
      pageSize: 100,
      maxPagesPerWindow: 10,
    });

    expect(results).toHaveLength(1000);
  });

  it("最小時間幅（1秒以下）でも 1,000 件を超過している分割不能な極限状態では安全に例外をスローする", async () => {
    const since = new Date("2026-10-10T12:00:00.000Z");
    const until = new Date("2026-10-10T12:00:00.500Z"); // 500ms 幅

    const mockClient: CandidateSearchClient = {
      searchIssuesDetailed: async (): Promise<GitHubDetailedSearchResult> => ({
        totalCount: 1200,
        pageInfo: { hasNextPage: true, endCursor: "c1" },
        items: [],
      }),
    };

    await expect(
      collectMergedCandidates({
        client: mockClient,
        repository: "microsoft/winget-pkgs",
        since,
        until,
        targetPr: 999,
        requiredLabels: ["New-Package"],
        pageSize: 100,
        maxPagesPerWindow: 10,
      }),
    ).rejects.toThrow("これ以上分割できないため安全に全件走査できません");
  });

  it("targetPr や merged_at 欠落のアイテムは除外され、クエリに draft:false と除外ラベルが含まれる", async () => {
    const since = new Date("2026-10-05T00:00:00Z");
    const until = new Date("2026-10-10T00:00:00Z");
    let capturedQuery = "";

    const mockClient: CandidateSearchClient = {
      searchIssuesDetailed: async (query): Promise<GitHubDetailedSearchResult> => {
        capturedQuery = query;
        return {
          totalCount: 3,
          pageInfo: { hasNextPage: false, endCursor: null },
          items: [
            createMockItem(401, "2026-10-08T00:00:00Z"),
            createMockItem(999, "2026-10-07T00:00:00Z"), // targetPr
            {
              ...createMockItem(402, "2026-10-06T00:00:00Z"),
              pull_request: { merged_at: null },
            }, // merged_at 欠落
          ],
        };
      },
    };

    const results = await collectMergedCandidates({
      client: mockClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
    });

    expect(results).toHaveLength(1);
    expect(results[0].number).toBe(401);
    expect(capturedQuery).toContain("draft:false");
    expect(capturedQuery).toContain('-label:"Needs-Author-Feedback"');
    expect(capturedQuery).toContain('-label:"Policy-Test-1.5"');
  });

  it("totalCount > 0 で途中ページや 1 ページ目が空のとき、また fetchLimit 到達時は complete: false を返す（レビュー指摘回帰テスト）", async () => {
    const since = new Date("2026-10-01T00:00:00Z");
    const until = new Date("2026-10-10T00:00:00Z");

    // 1) 1ページ目 1件 + hasNextPage: true だが、2ページ目が空配列（不完全ページ）
    const partialPageClient: CandidateSearchClient = {
      searchIssuesDetailed: async (
        _query,
        _sort,
        _order,
        _perPage,
        page = 1,
      ): Promise<GitHubDetailedSearchResult> => {
        if (page === 1) {
          return {
            totalCount: 2,
            pageInfo: { hasNextPage: true, endCursor: "c1" },
            items: [createMockItem(501, "2026-10-08T00:00:00Z")],
          };
        }
        return {
          totalCount: 2,
          pageInfo: { hasNextPage: false, endCursor: null },
          items: [],
        };
      },
    };
    const partialRes = await collectMergedCandidatesWithStatus({
      client: partialPageClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 100,
    });
    expect(partialRes.items.map((i) => i.number)).toEqual([501]);
    expect(partialRes.complete).toBeFalse();

    // 2) totalCount > 0 だが 1ページ目が空配列
    const emptyFirstClient: CandidateSearchClient = {
      searchIssuesDetailed: async (): Promise<GitHubDetailedSearchResult> => ({
        totalCount: 2,
        pageInfo: { hasNextPage: false, endCursor: null },
        items: [],
      }),
    };
    const emptyFirstRes = await collectMergedCandidatesWithStatus({
      client: emptyFirstClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 100,
    });
    expect(emptyFirstRes.items).toEqual([]);
    expect(emptyFirstRes.complete).toBeFalse();

    // 3) 正常に全ページ走査完了
    const fullClient: CandidateSearchClient = {
      searchIssuesDetailed: async (
        _query,
        _sort,
        _order,
        _perPage,
        page = 1,
      ): Promise<GitHubDetailedSearchResult> => {
        if (page === 1) {
          return {
            totalCount: 2,
            pageInfo: { hasNextPage: true, endCursor: "c1" },
            items: [createMockItem(502, "2026-10-09T00:00:00Z")],
          };
        }
        return {
          totalCount: 2,
          pageInfo: { hasNextPage: false, endCursor: null },
          items: [createMockItem(501, "2026-10-08T00:00:00Z")],
        };
      },
    };
    const fullRes = await collectMergedCandidatesWithStatus({
      client: fullClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 100,
    });
    expect(fullRes.items.map((i) => i.number)).toEqual([502, 501]);
    expect(fullRes.complete).toBeTrue();

    // 4) fetchLimit 到達で打ち切った場合は complete: false
    const limitRes = await collectMergedCandidatesWithStatus({
      client: fullClient,
      repository: "microsoft/winget-pkgs",
      since,
      until,
      targetPr: 999,
      requiredLabels: ["New-Package"],
      fetchLimit: 1,
    });
    expect(limitRes.items.map((i) => i.number)).toEqual([502]);
    expect(limitRes.complete).toBeFalse();
  });
});

describe("resolveCandidateScanPlan & mergeIncrementalCandidatesWithCache (Issue #191 Phase 2)", () => {
  const sinceDate = new Date("2026-09-09T00:00:00Z");
  const untilDate = new Date("2026-12-08T00:00:00Z");

  const makeSample = (number: number, mergedAt: string, author = "alice"): SampleCacheEntry => ({
    Type: "sample",
    Number: number,
    Title: `New package: App.${number}`,
    CreatedAt: "2026-10-01T00:00:00Z",
    LatestCommittedDate: "2026-10-01T00:30:00Z",
    ReadyAt: "2026-10-01T01:00:00Z",
    MergedAt: mergedAt,
    CommitCount: 1,
    TotalDays: 20,
    TurnDays: 20,
    ReadyDays: 19.9,
    Author: author,
    IsFirstTimer: true,
    FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION,
  });

  const makeCacheBatch = (count: number): SampleCacheEntry[] =>
    Array.from({ length: count }, (_, idx) =>
      makeSample(1000 + idx, `2026-12-0${Math.min(7, (idx % 7) + 1)}T00:00:00Z`),
    );

  it("キャッシュ件数が閾値未満・空・fullSync=true のときはフル走査を選ぶ", () => {
    expect(resolveCandidateScanPlan({ cacheEntries: [], sinceDate, untilDate })).toMatchObject({
      mode: "full",
      scanSince: sinceDate,
      watermarkMs: null,
      windowCacheCount: 0,
    });

    expect(
      resolveCandidateScanPlan({ cacheEntries: makeCacheBatch(9), sinceDate, untilDate }),
    ).toMatchObject({ mode: "full", scanSince: sinceDate, windowCacheCount: 9 });

    expect(
      resolveCandidateScanPlan({
        cacheEntries: makeCacheBatch(15),
        sinceDate,
        untilDate,
        fullSync: true,
      }),
    ).toMatchObject({ mode: "full", scanSince: sinceDate, windowCacheCount: 15 });
  });

  it("旧世代 sample のみや skipped エントリのみのキャッシュでは差分走査にせずフル走査を選ぶ", () => {
    const legacySamples: SampleCacheEntry[] = Array.from({ length: 15 }, (_, idx) => ({
      ...makeSample(3000 + idx, "2026-12-07T00:00:00Z"),
      FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION - 1,
    }));
    expect(
      resolveCandidateScanPlan({ cacheEntries: legacySamples, sinceDate, untilDate }),
    ).toMatchObject({ mode: "full", scanSince: sinceDate, watermarkMs: null, windowCacheCount: 0 });

    const skippedOnly: SampleCacheEntry[] = Array.from({ length: 15 }, (_, idx) => ({
      Type: "skipped",
      Number: 4000 + idx,
      MergedAt: "2026-12-07T00:00:00Z",
      Reason: "not-first-timer-candidate",
      FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION,
    }));
    expect(
      resolveCandidateScanPlan({ cacheEntries: skippedOnly, sinceDate, untilDate }),
    ).toMatchObject({ mode: "full", scanSince: sinceDate, watermarkMs: null, windowCacheCount: 0 });
  });

  it("十分なキャッシュがあるときは最新 MergedAt - 24h を起点とする差分走査を選ぶ", () => {
    const plan = resolveCandidateScanPlan({
      cacheEntries: makeCacheBatch(12),
      sinceDate,
      untilDate,
    });
    expect(plan.mode).toBe("incremental");
    expect(plan.watermarkMs).toBe(Date.parse("2026-12-07T00:00:00Z"));
    expect(plan.scanSince.toISOString()).toBe("2026-12-06T00:00:00.000Z");
  });

  it("ウォーターマークからバッファを引くと sinceDate 以下になる場合はフル走査へ倒す", () => {
    const oldEntries = Array.from({ length: 12 }, (_, idx) =>
      makeSample(2000 + idx, "2026-09-09T12:00:00Z"),
    );
    const plan = resolveCandidateScanPlan({
      cacheEntries: oldEntries,
      sinceDate,
      untilDate,
    });
    expect(plan.mode).toBe("full");
    expect(plan.scanSince).toEqual(sinceDate);
  });

  it("mergeIncrementalCandidatesWithCache は差分 Search 結果を優先しつつキャッシュ内の期間内 sample / skipped を統合する", () => {
    const scannedCandidates: GitHubDetailedSearchItem[] = [
      {
        number: 1002,
        title: "Fresh title from search",
        html_url: "https://example.com/1002",
        created_at: "2026-10-01T00:00:00Z",
        updated_at: "2026-12-07T12:00:00Z",
        pull_request: { merged_at: "2026-12-07T12:00:00Z" },
        author: "fresh-author",
      },
      {
        number: 9999, // targetPr は除外
        title: "Target",
        html_url: "https://example.com/9999",
        created_at: "2026-10-01T00:00:00Z",
        updated_at: "2026-12-07T15:00:00Z",
        pull_request: { merged_at: "2026-12-07T15:00:00Z" },
      },
    ];
    const cacheEntries: SampleCacheEntry[] = [
      makeSample(1002, "2026-12-07T12:00:00Z", "stale-author"), // 重複 -> scannedCandidates 優先
      // 同一 PR 番号の履歴行が複数ある場合は後続行を正とする（indexSampleCache の後勝ち契約）
      {
        Type: "skipped",
        Number: 1001,
        MergedAt: "2026-11-15T00:00:00Z",
        Reason: "no-ready",
        FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION - 1,
      },
      makeSample(1001, "2026-11-15T00:00:00Z", "cached-author"), // 後続の検証済み sample が勝つ
      {
        Type: "skipped",
        Number: 1000,
        MergedAt: "2026-11-10T00:00:00Z",
        Reason: "no-ready",
        FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION,
      },
      {
        Type: "skipped",
        Number: 998,
        MergedAt: "2026-11-05T00:00:00Z",
        Reason: "no-ready",
        FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION - 1, // 旧世代 no-ready -> 除外
      },
      {
        Type: "skipped",
        Number: 999,
        MergedAt: "2026-10-10T00:00:00Z",
        Reason: "not-first-timer-candidate",
        FirstTimerVersion: CURRENT_FIRST_TIMER_VERSION,
      },
      makeSample(900, "2026-08-01T00:00:00Z"), // 期間外 -> 除外
    ];

    const merged = mergeIncrementalCandidatesWithCache({
      scannedCandidates,
      cacheEntries,
      sinceDate,
      untilDate,
      targetPr: 9999,
    });

    // not-first-timer-candidate (#999) と旧世代 no-ready (#998) は除外され、#1001 は後続 sample が採用される
    expect(merged.map((m) => m.number)).toEqual([1002, 1001, 1000]);
    expect(merged[0].title).toBe("Fresh title from search");
    expect(merged[0].author).toBe("fresh-author");
    expect(merged[1].title).toBe("New package: App.1001");
    expect(merged[1].author).toBe("cached-author");
  });
});
