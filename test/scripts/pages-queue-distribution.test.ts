import { describe, expect, test } from "bun:test";
import { renderQueueFrontierPositions } from "../../scripts/pages/sections/pace";
import { renderQueueDistributionSection } from "../../scripts/pages/sections/queue-distribution";
import { HOUR_MS } from "../../src/domain/formatters";
import type { QueueFrontiers } from "../../src/domain/queue-frontiers";
import type { VelocityMetrics } from "../../src/models/dashboard";
import type { ExitBreakdownResult } from "../../src/models/exit-breakdown";
import type { QueueDistribution } from "../../src/models/queue-distribution";

const distribution: QueueDistribution = {
  BaseCreatedAt: "2026-10-12T03:00:00Z",
  FrontNumber: 450132,
  FrontCreatedAt: "2026-10-10T12:51:00Z",
  UnhealthyOlderThanFront: 9,
  Days: [
    { Date: "2026-07-12", Healthy: 0, Unhealthy: 2 },
    { Date: "2026-10-10", Healthy: 8, Unhealthy: 7 },
    { Date: "2026-10-12", Healthy: 31, Unhealthy: 0 },
  ],
};

const NOW = Date.parse("2026-12-12T00:00:00Z");

const velocity = (overrides: Partial<VelocityMetrics> = {}): VelocityMetrics => ({
  velocityPerDay: 18.9,
  velocityPerHour: 0.79,
  etaDays: 72.1,
  etaDateJst: "2027-02-21",
  sampleHours: 168,
  consumedCount: 132,
  ...overrides,
});

const exit = (hours = 168, created = 132): ExitBreakdownResult => ({
  available: true,
  hours,
  baseMs: NOW - hours * HOUR_MS,
  latestMs: NOW,
  counts: { created, merged: 111, closed: 15, other: 6 },
  perDay: { created: 18.9, merged: 15.8, closed: 2.1, other: 0.9 },
  mergeShare: 0.84,
});

const render = (
  overrides: Partial<QueueDistribution> = {},
  extra: {
    velocity?: VelocityMetrics;
    exitBreakdown?: ExitBreakdownResult;
    queueFrontiers?: QueueFrontiers;
  } = {},
): string =>
  renderQueueDistributionSection({
    distribution: { ...distribution, ...overrides },
    smoothedFrontMs: null,
    repo: "o/r",
    targetPrNum: 464302,
    ...extra,
  });

describe("renderQueueDistributionSection", () => {
  const frontier = (iso: string) => ({
    createdMs: Date.parse(iso),
    scope: "全提出者",
    sampleCount: 30,
  });
  const frontiers: QueueFrontiers = {
    initial: frontier("2026-10-11T15:30:00Z"),
    merge: frontier("2026-10-10T15:30:00Z"),
    gapDays: 1,
    gapWeeklyChange: null,
  };

  test("起票日を JST で揃え、中央値の行と現在幅を表示する", () => {
    const html = render({}, { queueFrontiers: frontiers });
    expect(html).toContain("前線間 <strong>1.0 日</strong>・7日前比 —");
    expect(html).toMatch(
      /data-queue-date="2026-10-11"[^>]*>\s*<span class="queue-dist-frontier queue-dist-frontier--merge">🚀 マージ前線/,
    );
    expect(html).toMatch(
      /data-queue-date="2026-10-12"[^>]*>\s*<span class="queue-dist-frontier queue-dist-frontier--initial">👀 初動前線/,
    );
    expect(html).toContain('queue-dist-row--frontier-band" data-queue-date="2026-10-11"');
  });

  test.each([
    ["同日", frontier("2026-10-10T16:30:00Z"), "0.0 日", false],
    ["逆順", frontier("2026-10-09T15:30:00Z"), "マージ前線の起票日時が新しい", true],
    ["表示より前", frontier("2026-10-01T00:00:00Z"), "表示範囲より前", false],
    ["表示より後", frontier("2026-10-13T00:00:00Z"), "表示範囲より後", false],
    ["未観測", null, "前線間 <strong>—</strong>", false],
  ] as const)("%s の場合も前線を誤配置しない", (_name, initial, note, shaded) => {
    const gapDays =
      initial && frontiers.merge
        ? Math.abs(initial.createdMs - frontiers.merge.createdMs) / (24 * HOUR_MS)
        : null;
    const html = render({}, { queueFrontiers: { ...frontiers, initial, gapDays } });
    expect(html).toContain(note);
    expect(html.includes("queue-dist-row--frontier-band")).toBe(shaded);
  });

  test("前線の現在位置は起票日時と母集団を表示し、未観測は未観測と示す", () => {
    const html = renderQueueFrontierPositions({ ...frontiers, merge: null });
    expect(html).toContain("2026-10-12 00:30");
    expect(html).toContain("全提出者・30 件");
    expect(html).toContain("未観測");
  });

  test("内訳サマリ・まとめの行・0 件の日・両マーカーを表示する", () => {
    const html = render();

    expect(html).toContain(
      "非健康（大底より古い） <strong>9</strong> 件 ＝ 合計 <strong>48</strong>",
    );
    expect(html).toContain("〜10/06 以前");
    expect(html).toContain('title="2026-10-11: 合計 0 件（健康 0 件・非健康 0 件）"');
    expect(html).toContain("10/10(土)");
    expect(html).toContain('href="https://github.com/o/r/pull/450132"');
    expect(html).toContain("2026-10-10 21:51 起票");
    expect(html).toContain('href="https://github.com/o/r/pull/464302"');
    expect(html).not.toContain("通過しています");
  });

  test("棒の幅は最大の行を 100% にする", () => {
    expect(render()).toContain('class="queue-dist-healthy" style="width: 100.00%"');
  });

  test("大底が基準 PR を通過した場合は注記する", () => {
    const html = render({ FrontCreatedAt: "2026-10-20T00:00:00Z" });

    expect(html).toContain("健康的大底は基準 PR の起票日時を通過しています。");
    expect(html).not.toContain("⚓");
  });

  test("常時展開カードで、サマリヘッダーに壁の厚み vs 消化ペースと内訳を常時表示する", () => {
    const html = render({}, { velocity: velocity(), exitBreakdown: exit() });

    expect(html).toContain('<div class="card queue-dist-card">');
    expect(html).not.toContain("<details");
    const summaryHtml = html
      .split('<div class="queue-dist-summary-header">')[1]
      .split('<div class="queue-dist-body">')[0];
    // 2026-10-10T12:51:00Z -> 2026-10-12T03:00:00Z = 約 1.6 日、健康 39 件 -> 約 24.5 件/日
    expect(summaryHtml).toContain("大底〜基準 PR の平均壁の厚み: <strong>約 24.5 件/日</strong>");
    expect(summaryHtml).toContain("現在の消化ペース: <strong>18.9 件/日</strong>");
    expect(summaryHtml).toContain("（うちマージ 15.8 件/日）");
    expect(summaryHtml).toContain("健康 <strong>39</strong> 件");
    expect(summaryHtml).toContain("合計 <strong>48</strong> 件");
  });

  test.each<
    [
      string,
      { velocity?: VelocityMetrics; exitBreakdown?: ExitBreakdownResult },
      string,
      string | null,
    ]
  >([
    [
      "消化ペース未算出",
      { velocity: velocity({ velocityPerDay: null, etaDays: null }), exitBreakdown: exit() },
      "現在の消化ペース: —",
      "うちマージ",
    ],
    [
      "内訳の比較期間が不一致",
      { velocity: velocity(), exitBreakdown: exit(100, 132) },
      "現在の消化ペース: <strong>18.9 件/日</strong>",
      "うちマージ",
    ],
    [
      "内訳が利用不可",
      { velocity: velocity(), exitBreakdown: { available: false, reason: "short-window" } },
      "現在の消化ペース: <strong>18.9 件/日</strong>",
      "うちマージ",
    ],
  ])("サマリヘッダーのフォールバック（%s）", (_label, extra, expected, notExpected) => {
    const html = render({}, extra);
    const summaryHtml = html
      .split('<div class="queue-dist-summary-header">')[1]
      .split('<div class="queue-dist-body">')[0];
    expect(summaryHtml).toContain(expected);
    if (notExpected) {
      expect(summaryHtml).not.toContain(notExpected);
    }
  });

  test.each<[string, string, string, string, string]>([
    [
      "同日中 30 分差",
      "2026-10-12T02:30:00Z",
      "2026-10-12T03:00:00Z",
      "約 48.0 件/日",
      "健康 1 件 ÷ 30 分",
    ],
    [
      "同日中 2.5 時間差",
      "2026-10-12T00:30:00Z",
      "2026-10-12T03:00:00Z",
      "約 9.6 件/日",
      "健康 1 件 ÷ 2.5 時間",
    ],
    [
      "同日中 89 秒差",
      "2026-10-12T02:58:31Z",
      "2026-10-12T03:00:00Z",
      "約 970.8 件/日",
      "健康 1 件 ÷ 1 分 29 秒",
    ],
    [
      "同日中 90 秒差",
      "2026-10-12T02:58:30Z",
      "2026-10-12T03:00:00Z",
      "約 960.0 件/日",
      "健康 1 件 ÷ 1 分 30 秒",
    ],
    [
      "同日中 30 秒差",
      "2026-10-12T02:59:30Z",
      "2026-10-12T03:00:00Z",
      "約 2880.0 件/日",
      "健康 1 件 ÷ 30 秒",
    ],
  ])(
    "短い正の区間（%s）は 0 日に丸めず正の分母で表示する",
    (_label, frontAt, baseAt, expectedRate, expectedDenom) => {
      const html = render({
        FrontCreatedAt: frontAt,
        BaseCreatedAt: baseAt,
        UnhealthyOlderThanFront: 0,
        Days: [{ Date: "2026-10-12", Healthy: 1, Unhealthy: 0 }],
      });
      const summaryHtml = html
        .split('<div class="queue-dist-summary-header">')[1]
        .split('<div class="queue-dist-body">')[0];
      expect(summaryHtml).toContain(expectedRate);
      expect(summaryHtml).toContain(expectedDenom);
      expect(summaryHtml).not.toContain("÷ 0 日");
    },
  );

  test("分布の無い旧スナップショットでは次回の観測から表示すると示す", () => {
    const html = renderQueueDistributionSection({
      distribution: undefined,
      smoothedFrontMs: null,
      repo: "o/r",
      targetPrNum: 1,
    });

    expect(html).toContain("次回の観測から表示します");
    expect(html).not.toContain('class="queue-dist"');
  });
});
