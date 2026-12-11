import { describe, expect, test } from "bun:test";
import { renderQueueDistributionSection } from "../../scripts/pages/sections/queue-distribution";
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

const render = (overrides: Partial<QueueDistribution> = {}): string =>
  renderQueueDistributionSection({
    distribution: { ...distribution, ...overrides },
    smoothedFrontMs: null,
    repo: "o/r",
    targetPrNum: 464302,
  });

describe("renderQueueDistributionSection", () => {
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
