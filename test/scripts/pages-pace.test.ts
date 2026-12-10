import { describe, expect, test } from "bun:test";
import { renderRecentHistorySection } from "../../scripts/pages/sections/depths-and-history";
import { renderFrontAdvance, renderQueuePace } from "../../scripts/pages/sections/pace";
import { calculateHistoryWithDeltas } from "../../src/domain/dashboard";
import { HOUR_MS } from "../../src/domain/formatters";
import type { HistoryRecord, VelocityMetrics } from "../../src/models/dashboard";
import type { ExitBreakdownResult } from "../../src/models/exit-breakdown";

const NOW = Date.parse("2026-12-10T04:01:00Z");

const velocity = (overrides: Partial<VelocityMetrics> = {}): VelocityMetrics => ({
  velocityPerDay: 19.4,
  velocityPerHour: 0.81,
  etaDays: 71.4,
  etaDateJst: "2027-02-19",
  sampleHours: 168,
  consumedCount: 136,
  ...overrides,
});

const exit = (hours = 168, created = 136): ExitBreakdownResult => ({
  available: true,
  hours,
  baseMs: NOW - hours * HOUR_MS,
  latestMs: NOW,
  counts: { created, merged: 125, closed: 18, other: -7 },
  perDay: { created: 19.4, merged: 17.9, closed: 2.6, other: -1 },
  mergeShare: 0.9,
});

describe("renderQueuePace", () => {
  test("ペース・内訳・割返し目安を前提つきで表示する", () => {
    const html = renderQueuePace(velocity(), 1386, exit());
    expect(html).toContain("168h 平均 <strong>19.4 件/日</strong>");
    expect(html).toContain("うちマージ 17.9 ／ クローズ 2.6 ／ その他 -1.0 件/日");
    expect(html).toContain("割返し目安 約 71.4 日（1,386 件 ÷ 19.4。");
    expect(html).toContain("全オープン PR が今の速度で抜ける場合");
  });

  test.each([
    ["窓が不足", { sampleHours: 46.9 }, "直近 2.0 日の平均（168h まで蓄積中）"],
    ["停滞・後退", { velocityPerDay: -1, etaDays: null }, "割返し目安 —（停滞・後退中）"],
    ["算出不能", { velocityPerDay: null, etaDays: null }, "168h 平均ペース: —"],
    ["待ちなし", { etaDays: null }, "割返し目安 —"],
  ])("%sを明示する", (_label, overrides, expected) => {
    expect(renderQueuePace(velocity(overrides), 1386, exit())).toContain(expected);
  });

  test.each<[string, ExitBreakdownResult]>([
    ["内訳が出せない", { available: false, reason: "short-window" }],
    ["比較期間が違う", exit(100)],
    ["減少件数が違う", exit(168, 100)],
  ])("%s場合は内訳を — にする", (_label, breakdown) => {
    const html = renderQueuePace(velocity(), 1386, breakdown);
    expect(html).toContain("内訳: —");
    expect(html).not.toContain("うちマージ");
  });
});

describe("renderFrontAdvance", () => {
  const point = (pr: number, created: string) => ({
    timestampMs: NOW,
    pr,
    createdMs: Date.parse(created),
  });
  const render = (daysPerDay: number, weeklyDaysPerDay: number | null = 0.74) =>
    renderFrontAdvance(
      {
        today: {
          daysPerDay,
          from: point(449654, "2026-10-09T16:41:00Z"),
          to: point(449959, "2026-10-10T04:02:00Z"),
        },
        weeklyDaysPerDay,
      },
      "o/r",
    );

  test("今日の前進を両端の PR と起票日時つきで表示する", () => {
    const html = render(0.47);
    expect(html).toContain("起票 <strong>0.47 日分</strong>前進");
    expect(html).toContain(">#449654</a> 10/10 01:41 → ");
    expect(html).toContain(">#449959</a> 10/10 13:02");
    expect(html).toContain("7 日平均 0.74 日分/日（予想の前提 1.0）");
  });

  test.each([
    [0, "は起票日が進んでいない"],
    [0.001, "は起票日が進んでいない"],
    [-89.4, "起票 <strong>89.40 日分</strong>後退"],
  ])("%f 日/日は %s と表示する", (daysPerDay, expected) => {
    expect(render(daysPerDay)).toContain(expected);
  });

  test("比較対象が無ければ — を表示する", () => {
    const html = renderFrontAdvance({ today: null, weeklyDaysPerDay: null }, "o/r");
    expect(html).toContain("今日（直近 24h）の大底の前進: —");
    expect(html).toContain("7 日平均 —");
  });
});

describe("直近の観測推移ログの 24h ペース", () => {
  const record = (hoursAgo: number, totalAhead: number): HistoryRecord => ({
    timestamp: `t-${hoursAgo}`,
    timestampMs: NOW - hoursAgo * HOUR_MS,
    targetPr: 1,
    frontNumber: 2,
    activeAhead: 0,
    totalAhead,
    behind: 0,
    waitDays: 1,
  });

  test.each([
    ["消化", [record(24, 1000), record(0, 980)], 20],
    ["増加", [record(24, 1000), record(0, 1005)], -5],
    ["実経過日数で割る", [record(28, 1000), record(0, 972)], 24],
    ["比較対象なし", [record(48, 1000), record(0, 980)], null],
  ])("%s", (_label, records, expected) => {
    const rows = calculateHistoryWithDeltas(records);
    expect(rows[rows.length - 1].rollingPacePerDay).toBe(expected);
  });

  test("列と注記を描画する", () => {
    const rows = calculateHistoryWithDeltas([record(24, 1000), record(0, 999)]);
    const html = renderRecentHistorySection(rows, "o/r");
    expect(html).toContain("<th>24h ペース (件/日)</th>");
    expect(html).toContain("<td>1.0</td>");
    expect(html).toContain("<td>—</td>");
  });
});
