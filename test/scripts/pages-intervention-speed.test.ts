import { describe, expect, test } from "bun:test";
import { renderInterventionSpeedSection } from "../../scripts/pages/sections/intervention-speed";
import { generateDashboardHtml } from "../../scripts/pages/template";
import type {
  InterventionSpeedDistribution,
  InterventionSpeedSummary,
} from "../../src/models/progress";

function makeDist(
  overrides: Partial<InterventionSpeedDistribution> = {},
): InterventionSpeedDistribution {
  return {
    sampleCount: 20,
    noInterventionCount: 4,
    excludedCount: 0,
    unmeasuredCount: 0,
    medianDays: 1.5,
    p75Days: 4.2,
    buckets: {
      within24h: { count: 8, pct: 40 },
      days1to3: { count: 6, pct: 30 },
      days4to14: { count: 4, pct: 20 },
      over15d: { count: 2, pct: 10 },
    },
    ...overrides,
  };
}

const sampleSpeed: InterventionSpeedSummary = {
  overall: {
    all: makeDist(),
    singleCommit: makeDist({
      sampleCount: 12,
      buckets: {
        within24h: { count: 9, pct: 75 },
        days1to3: { count: 2, pct: 16.7 },
        days4to14: { count: 1, pct: 8.3 },
        over15d: { count: 0, pct: 0 },
      },
    }),
    multiCommit: makeDist({
      sampleCount: 8,
      noInterventionCount: 0,
      medianDays: 5.2,
      p75Days: 12.1,
    }),
  },
  firstTimer: {
    all: makeDist({ sampleCount: 10, unmeasuredCount: 3 }),
    singleCommit: makeDist({ sampleCount: 6 }),
    multiCommit: makeDist({ sampleCount: 0, unmeasuredCount: 2, medianDays: null, p75Days: null }),
  },
};

describe("Pages: intervention-speed (#228)", () => {
  test("InterventionSpeed がある場合に 100% 積み上げ横棒グラフ・凡例・2軸フィルタを描画する", () => {
    const html = renderInterventionSpeedSection({
      LookbackDays: 30,
      FirstTimerLookbackDays: 90,
      InterventionSpeed: sampleSpeed,
    });

    expect(html).toContain("「初動 → マージ」完了スピード分布（割合バー）");
    expect(html).toContain("verify-gate");
    expect(html).toContain("24時間以内");
    expect(html).toContain("1〜3日");
    expect(html).toContain("4〜14日");
    expect(html).toContain("15日以上");
    expect(html).toContain('data-speed-pop="overall"');
    expect(html).toContain('data-speed-pop="firstTimer"');
    expect(html).toContain('data-speed-commits="all"');
    expect(html).toContain('data-speed-commits="singleCommit"');
    expect(html).toContain('data-speed-commits="multiCommit"');
    expect(html).toContain('data-speed-view="overall:all"');
    expect(html).toContain('data-speed-view="firstTimer:multiCommit"');
    expect(html).toContain("うち介入なし即マージ: <strong>4</strong> 件");
    expect(html).toContain(
      "該当条件の計測済みサンプルがありません（未計測の旧キャッシュ 2 件は段階補完中です）",
    );
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  test("InterventionSpeed 未設定時は空文字を返す", () => {
    expect(renderInterventionSpeedSection(null)).toBe("");
    expect(renderInterventionSpeedSection({ LookbackDays: 30 })).toBe("");
  });

  test("generateDashboardHtml の所要日数統計セクションに統合描画される", () => {
    const html = generateDashboardHtml({
      progress: {
        Timestamp: "2026-12-17T00:00:00Z",
        TimestampJst: "2026-12-17(木) 09:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        FrontNumber: 450000,
        FrontCreatedAt: "2026-11-01(日) 09:00",
        TotalAhead: 1200,
        LookbackDays: 30,
        FirstTimerLookbackDays: 90,
        InterventionSpeed: sampleSpeed,
      },
      depths: null,
      csvRows: [],
      forecastHistory: [],
    });

    expect(html).toContain("「初動 → マージ」完了スピード分布（割合バー）");
    expect(html).toContain(".speed-bar-track");
    expect(html).not.toMatch(/NaN|Infinity/);
  });
});
