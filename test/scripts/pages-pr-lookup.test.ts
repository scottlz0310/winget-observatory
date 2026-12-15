import { describe, expect, test } from "bun:test";
import { renderPrLookupSection } from "../../scripts/pages/sections/pr-lookup";
import { generateDashboardHtml } from "../../scripts/pages/template";
import type { ObservatoryLookupContext } from "../../src/domain/pr-lookup";

const baseContext: ObservatoryLookupContext = {
  repo: "microsoft/winget-pkgs",
  observedAtIso: "2026-12-15T00:00:00Z",
  frontNumber: 450000,
  frontCreatedAtIso: "2026-11-01T00:00:00Z",
  smoothedFrontMs: Date.parse("2026-11-05T00:00:00Z"),
  mainstreamMedianCreatedAtIso: "2026-11-10T00:00:00Z",
  mainstreamLagDays: 35,
  mainstreamCohortCount: 50,
  totalMedianDays: 38,
  totalP75Days: 45,
  firstTimerMedianDays: 32,
  firstTimerP75Days: 42,
  queueDistribution: null,
};

describe("renderPrLookupSection", () => {
  test("任意 PR 照会フォーム・クリアボタン・埋め込みコンテキスト・クライアントスクリプトを描画する", () => {
    const html = renderPrLookupSection(baseContext);
    expect(html).toContain('id="pr-lookup-form"');
    expect(html).toContain('id="pr-lookup-input"');
    expect(html).toContain('id="pr-lookup-clear"');
    expect(html).toContain('id="pr-lookup-panel"');
    expect(html).toContain('id="observatory-lookup-context"');
    expect(html).toContain("history.replaceState");
    expect(html).toContain("Validation-Completed");
    expect(html).not.toMatch(/NaN|Infinity/);

    // 埋め込みクライアントスクリプトが構文エラーなくパースできることを検証
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(1);
    expect(() => new Function(scripts[0][1])).not.toThrow();
  });

  test("埋め込み JSON 内の </script> 相当文字を安全にエスケープする", () => {
    const html = renderPrLookupSection({
      ...baseContext,
      repo: "evil/</script><script>alert(1)</script>",
    });
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html).toContain("\\u003c/script\\u003e");
  });
});

describe("generateDashboardHtml: 全キュー観測モード (#141)", () => {
  test("TargetPr: null のとき全キュー脈拍計ヒーロー・常時展開の待ち件数分布・任意 PR 照会フォームを描画し、基準 PR 固有セクションを省く", () => {
    const html = generateDashboardHtml({
      progress: {
        Timestamp: "2026-12-15T00:00:00Z",
        TimestampJst: "2026-12-15(火) 09:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        PrTitle: null,
        PrUrl: null,
        PrState: null,
        FrontNumber: 450000,
        FrontCreatedAt: "2026-11-01(日) 09:00",
        ActiveAhead: null,
        TotalAhead: 1200,
        HealthyOpenCount: 1050,
        Behind: null,
        TotalLifetimeDays: null,
        TurnLatencyDays: null,
        WaitDays: null,
        CommitCount: null,
        TotalMedianDays: 38,
        TotalP75Days: 45,
        FirstTimerMedianDays: 32,
        FirstTimerP75Days: 42,
        QueueDistribution: {
          BaseCreatedAt: "2026-12-15T00:00:00Z",
          FrontNumber: 450000,
          FrontCreatedAt: "2026-11-01T00:00:00Z",
          UnhealthyOlderThanFront: 10,
          Days: [{ Date: "2026-11-01", Healthy: 1050, Unhealthy: 150 }],
        },
      },
      depths: {
        Timestamp: "2026-12-15T00:00:00Z",
        TimestampJst: "2026-12-15(火) 09:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
      },
      csvRows: [],
      forecastHistory: [],
    });

    expect(html).toContain("全キュー脈拍計（地形ビュー）");
    expect(html).toContain('id="pr-lookup-form"');
    expect(html).toContain('<div class="card queue-dist-card">');
    expect(html).toContain('data-queue-date="2026-11-01"');
    expect(html).toContain("予想の答え合わせ（検証アーカイブ）");
    expect(html).not.toContain("トリアージキュー構造");
    expect(html).not.toContain("待ち行列からの離脱の内訳");
    expect(html).not.toMatch(/NaN|Infinity/);
  });
});
