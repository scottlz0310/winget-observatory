import { describe, expect, test } from "bun:test";
import {
  aggregateInterventionSpeedDistribution,
  buildInterventionSpeedSummary,
  evaluateInterventionToMergeDays,
} from "../../src/domain/intervention-speed";
import { fromCachedSample, parseSampleCache, toCachedSample } from "../../src/domain/sample-cache";
import { refreshMissingInterventionTimestamps } from "../../src/domain/sample-metadata-refresh";
import type { MergedCandidateSample } from "../../src/models/progress";
import type { CachedSampleEntry, SampleCacheEntry } from "../../src/models/sample-cache";

function makeSample(overrides: Partial<MergedCandidateSample> = {}): MergedCandidateSample {
  return {
    number: 1,
    title: "New package: Test.App",
    createdAt: "2026-12-01T00:00:00Z",
    latestCommittedDate: "2026-12-01T00:00:00Z",
    commitCount: 1,
    readyAt: "2026-12-01T03:00:00Z",
    mergedAt: "2026-12-10T00:00:00Z",
    totalDays: 9,
    turnDays: 9,
    days: 8.88,
    ...overrides,
  };
}

describe("Domain: intervention-speed (#228)", () => {
  describe("evaluateInterventionToMergeDays 境界値", () => {
    test.each([
      {
        name: "介入なし即マージ (null) は 0.0 日 (noIntervention: true)",
        firstHumanInterventionAt: null,
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "ok", days: 0, noIntervention: true },
      },
      {
        name: "マージと同時刻 (0日) は 0.0 日",
        firstHumanInterventionAt: "2026-12-10T00:00:00Z",
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "ok", days: 0, noIntervention: false },
      },
      {
        name: "ちょうど 1.0 日",
        firstHumanInterventionAt: "2026-12-09T00:00:00Z",
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "ok", days: 1, noIntervention: false },
      },
      {
        name: "ちょうど 3.0 日",
        firstHumanInterventionAt: "2026-12-07T00:00:00Z",
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "ok", days: 3, noIntervention: false },
      },
      {
        name: "ちょうど 14.0 日",
        firstHumanInterventionAt: "2026-11-26T00:00:00Z",
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "ok", days: 14, noIntervention: false },
      },
      {
        name: "未計測旧キャッシュ (undefined) は unmeasured",
        firstHumanInterventionAt: undefined,
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "unmeasured" },
      },
      {
        name: "負値 (mergedAt < firstHumanInterventionAt) は excluded",
        firstHumanInterventionAt: "2026-12-11T00:00:00Z",
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "excluded" },
      },
      {
        name: "不正日時文字列は excluded",
        firstHumanInterventionAt: "invalid-date",
        mergedAt: "2026-12-10T00:00:00Z",
        expected: { kind: "excluded" },
      },
    ])("$name", ({ firstHumanInterventionAt, mergedAt, expected }) => {
      expect(evaluateInterventionToMergeDays({ firstHumanInterventionAt, mergedAt })).toEqual(
        expected as never,
      );
    });
  });

  describe("aggregateInterventionSpeedDistribution 4区分バケット", () => {
    test("境界値（0日 / 1.0日 / 3.0日 / 14.0日 / 14.1日）と負値・未計測除外を正確に分類する", () => {
      const samples: MergedCandidateSample[] = [
        // within24h: 3件 (介入なし即マージ 1件, 0日 1件, 1.0日 1件)
        makeSample({ number: 1, firstHumanInterventionAt: null }),
        makeSample({ number: 2, firstHumanInterventionAt: "2026-12-10T00:00:00Z" }),
        makeSample({ number: 3, firstHumanInterventionAt: "2026-12-09T00:00:00Z" }),
        // days1to3: 2件 (1.1日, 3.0日)
        makeSample({ number: 4, firstHumanInterventionAt: "2026-12-08T21:36:00Z" }),
        makeSample({ number: 5, firstHumanInterventionAt: "2026-12-07T00:00:00Z" }),
        // days4to14: 2件 (3.1日, 14.0日)
        makeSample({ number: 6, firstHumanInterventionAt: "2026-12-06T21:36:00Z" }),
        makeSample({ number: 7, firstHumanInterventionAt: "2026-11-26T00:00:00Z" }),
        // over15d: 1件 (14.1日)
        makeSample({ number: 8, firstHumanInterventionAt: "2026-11-25T21:36:00Z" }),
        // 負値除外 1件
        makeSample({ number: 9, firstHumanInterventionAt: "2026-12-12T00:00:00Z" }),
        // 未計測除外 1件
        makeSample({ number: 10, firstHumanInterventionAt: undefined }),
      ];

      const dist = aggregateInterventionSpeedDistribution(samples);
      expect(dist.sampleCount).toBe(8);
      expect(dist.noInterventionCount).toBe(1);
      expect(dist.excludedCount).toBe(1);
      expect(dist.unmeasuredCount).toBe(1);
      expect(dist.buckets).toEqual({
        within24h: { count: 3, pct: 37.5 },
        days1to3: { count: 2, pct: 25 },
        days4to14: { count: 2, pct: 25 },
        over15d: { count: 1, pct: 12.5 },
      });
      expect(dist.medianDays).toBe(2.1); // (1.1 + 3.0) / 2 = 2.05 -> 2.1
      expect(dist.p75Days).toBe(5.8);
    });

    test("母集団 0 件時は安全にゼロ・null を返す", () => {
      const dist = aggregateInterventionSpeedDistribution([]);
      expect(dist).toEqual({
        sampleCount: 0,
        noInterventionCount: 0,
        excludedCount: 0,
        unmeasuredCount: 0,
        medianDays: null,
        p75Days: null,
        buckets: {
          within24h: { count: 0, pct: 0 },
          days1to3: { count: 0, pct: 0 },
          days4to14: { count: 0, pct: 0 },
          over15d: { count: 0, pct: 0 },
        },
      });
    });
  });

  test("buildInterventionSpeedSummary が母集団 2 × コミット数 3 の 6 パターンを分離集計する", () => {
    const overallSamples = [
      makeSample({ number: 1, commitCount: 1, firstHumanInterventionAt: null }),
      makeSample({ number: 2, commitCount: 3, firstHumanInterventionAt: "2026-12-05T00:00:00Z" }),
    ];
    const firstTimerSamples = [
      makeSample({
        number: 3,
        commitCount: 1,
        isFirstTimer: true,
        firstHumanInterventionAt: "2026-12-09T00:00:00Z",
      }),
    ];

    const summary = buildInterventionSpeedSummary({ overallSamples, firstTimerSamples });
    expect(summary.overall.all.sampleCount).toBe(2);
    expect(summary.overall.singleCommit.sampleCount).toBe(1);
    expect(summary.overall.multiCommit.sampleCount).toBe(1);
    expect(summary.firstTimer.all.sampleCount).toBe(1);
    expect(summary.firstTimer.singleCommit.sampleCount).toBe(1);
    expect(summary.firstTimer.multiCommit.sampleCount).toBe(0);
  });

  test("sample-cache が FirstHumanInterventionAt の string / null / undefined を往復・検証する", () => {
    const s1 = makeSample({ number: 10, firstHumanInterventionAt: "2026-12-08T00:00:00Z" });
    const s2 = makeSample({ number: 11, firstHumanInterventionAt: null });
    const c1 = toCachedSample(s1);
    const c2 = toCachedSample(s2);
    expect(c1.FirstHumanInterventionAt).toBe("2026-12-08T00:00:00Z");
    expect(c2.FirstHumanInterventionAt).toBeNull();
    expect(fromCachedSample(c1).firstHumanInterventionAt).toBe("2026-12-08T00:00:00Z");
    expect(fromCachedSample(c2).firstHumanInterventionAt).toBeNull();

    const parsed = parseSampleCache(`${JSON.stringify(c1)}\n${JSON.stringify(c2)}\n`);
    expect(parsed).toHaveLength(2);
    expect(() =>
      parseSampleCache(JSON.stringify({ ...c1, FirstHumanInterventionAt: 12345 })),
    ).toThrow("FirstHumanInterventionAt が文字列または null ではありません");
  });

  test("sample-cache が InterventionVersion を往復し、整数以外を拒否する", () => {
    const cached = toCachedSample(makeSample({ number: 12, interventionVersion: 2 }));
    expect(cached.InterventionVersion).toBe(2);
    expect(fromCachedSample(cached).interventionVersion).toBe(2);
    for (const invalid of ["2", 1.5, null]) {
      expect(() =>
        parseSampleCache(JSON.stringify({ ...cached, InterventionVersion: invalid })),
      ).toThrow("InterventionVersion が整数ではありません");
    }
  });

  test("refreshMissingInterventionTimestamps が未計測キャッシュのみを段階補完する", async () => {
    const cachedUnmeasured: CachedSampleEntry = {
      Type: "sample",
      Number: 201,
      Title: "PR 201",
      CreatedAt: "2026-12-01T00:00:00Z",
      LatestCommittedDate: "2026-12-01T00:00:00Z",
      CommitCount: 1,
      ReadyAt: "2026-12-01T03:00:00Z",
      MergedAt: "2026-12-10T00:00:00Z",
      TotalDays: 9,
      TurnDays: 9,
      ReadyDays: 8.88,
      Author: "user1",
    };
    const cachedMeasured: CachedSampleEntry = {
      ...cachedUnmeasured,
      Number: 202,
      FirstHumanInterventionAt: null,
    };
    const cacheIndex = new Map<number, SampleCacheEntry>([
      [201, cachedUnmeasured],
      [202, cachedMeasured],
    ]);
    const samples = [makeSample({ number: 201 })];

    const result = await refreshMissingInterventionTimestamps({
      cacheIndex,
      samples,
      repository: "microsoft/winget-pkgs",
      moderatorLogins: new Set(["mod-user"]),
      now: new Date("2026-12-15T00:00:00Z"),
      client: {
        graphql: async () =>
          ({
            repository: {
              pr_0: {
                author: { login: "user1" },
                reviews: {
                  nodes: [
                    {
                      createdAt: "2026-12-08T12:00:00Z",
                      authorAssociation: "MEMBER",
                      author: { __typename: "User", login: "mod-user" },
                    },
                  ],
                },
                comments: { nodes: [] },
              },
            },
          }) as never,
      },
    });

    expect(result.updatedCount).toBe(1);
    expect(result.cacheModified).toBe(true);
    const updated = cacheIndex.get(201) as CachedSampleEntry;
    expect(updated.FirstHumanInterventionAt).toBe("2026-12-08T12:00:00.000Z");
    expect(samples[0].firstHumanInterventionAt).toBe("2026-12-08T12:00:00.000Z");
  });

  test.each<[string, Partial<CachedSampleEntry>, boolean]>([
    ["旧定義の日時", { FirstHumanInterventionAt: "2026-12-02T00:00:00Z" }, true],
    [
      "現行定義の日時",
      { FirstHumanInterventionAt: "2026-12-02T00:00:00Z", InterventionVersion: 2 },
      false,
    ],
    ["介入なし", { FirstHumanInterventionAt: null }, false],
  ])("保存済みの介入日時の再計算対象: %s", async (_name, fields, refreshed) => {
    const entry: CachedSampleEntry = {
      ...toCachedSample(makeSample({ number: 301 })),
      MergedAt: "2026-12-10T00:00:00Z",
      ...fields,
    };
    const cacheIndex = new Map<number, SampleCacheEntry>([[301, entry]]);

    const result = await refreshMissingInterventionTimestamps({
      cacheIndex,
      repository: "microsoft/winget-pkgs",
      moderatorLogins: new Set(["mod-user"]),
      now: new Date("2026-12-15T00:00:00Z"),
      client: {
        graphql: async () =>
          ({
            repository: {
              pr_0: { author: { login: "user1" }, reviews: { nodes: [] }, comments: { nodes: [] } },
            },
          }) as never,
      },
    });

    expect(result.updatedCount).toBe(refreshed ? 1 : 0);
    const stored = fromCachedSample(cacheIndex.get(301) as CachedSampleEntry);
    expect(stored.interventionVersion).toBe(
      refreshed ? 2 : (entry.InterventionVersion ?? undefined),
    );
  });
});
