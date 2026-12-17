import { describe, expect, test } from "bun:test";
import {
  type GitHubRestPullResponse,
  renderLookupResultHtml,
} from "../../scripts/pages/client/pr-lookup-client";
import {
  buildLookupClientScriptBody,
  renderPrLookupSection,
} from "../../scripts/pages/sections/pr-lookup";
import { generateDashboardHtml } from "../../scripts/pages/template";
import { CURRENT_DEPTHS_VERSION } from "../../src/domain/depths";
import type { ObservatoryLookupContext } from "../../src/domain/pr-lookup";
import { QUEUE_BASIS_GLOBAL } from "../../src/domain/progress-csv";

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

    // 埋め込みクライアントスクリプトが構文エラーなくパースできることを直接検証（HTML 正規表現は使わない）
    expect(() => new Function(buildLookupClientScriptBody())).not.toThrow();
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

  test("全キュー観測モードでは旧基準 PR 残存テキスト・特急レーン・空の履歴列を出さない", () => {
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
      },
      depths: {
        DepthsVersion: CURRENT_DEPTHS_VERSION,
        Timestamp: "2026-12-15T00:00:00Z",
        TimestampJst: "2026-12-15(火) 09:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        FirstReviewFrontier: {
          Mode: "cohort-median-7d",
          WindowDays: 7,
          CohortCount: 40,
          OpenCount: 25,
          MergedCount: 15,
          MedianCreatedAt: "2026-11-10T00:00:00Z",
          LagDays: 35,
        },
        AbsoluteBottom: [
          {
            PR: "#400000",
            Number: 400000,
            作成日時: "2026-06-01 09:00",
            更新日時: "2026-06-02 09:00",
            CreatedAt: "2026-06-01T00:00:00Z",
            UpdatedAt: "2026-06-02T00:00:00Z",
            タイトル: "Oldest PR",
            Title: "Oldest PR",
            Url: "https://github.com/microsoft/winget-pkgs/pull/400000",
          },
        ],
        ExpressLane: [
          {
            PR: "#490000",
            Number: 490000,
            作成日時: "2026-12-01 09:00",
            更新日時: "2026-12-02 09:00",
            CreatedAt: "2026-12-01T00:00:00Z",
            UpdatedAt: "2026-12-02T00:00:00Z",
            タイトル: "Stale Express PR",
            Title: "Stale Express PR",
            Url: "https://github.com/microsoft/winget-pkgs/pull/490000",
          },
        ],
      },
      csvRows: [
        {
          Timestamp: "2026-12-15(火) 09:00",
          TargetPr: "",
          FrontNumber: "450000",
          FrontCreatedAt: "2026-11-01(日) 09:00",
          ActiveAhead: "",
          TotalAhead: "1200",
          QueueBasis: QUEUE_BASIS_GLOBAL,
          Behind: "",
          TotalLifetimeDays: "",
          TurnLatencyDays: "",
          WaitDays: "",
          CommitCount: "",
        },
      ],
      forecastHistory: [],
    });

    // 全キュー脈拍計内の残存テキスト解消
    expect(html).toContain("直近 7 日間の初回人間介入から算出");
    expect(html).not.toContain("基準 PR の起票日時が不明");
    expect(html).not.toContain("基準 PR 現在:");
    expect(html).not.toContain("マージ正常底との日差は未算出");
    expect(html).toContain("健康的大底: #450000");

    // 所要日数統計内の基準 PR 現在行を非表示
    expect(html).not.toContain("基準 PR の現在:");

    // 例外・特殊境界（特急レーン除外・説明文整理）
    expect(html).toContain("🚧 例外・特殊境界（真の大底）");
    expect(html).not.toContain("⚡ 特急レーン");
    expect(html).not.toContain("Stale Express PR");

    // 直近の観測推移ログ（5 列化）
    expect(html).toContain("<th>全オープン待ち件数</th>");
    expect(html).not.toContain("<th>更新順の順位</th>");
    expect(html).not.toContain("<th>後続件数</th>");
    expect(html).not.toContain("<th>待機日数</th>");

    // 統合時系列チャートの左軸説明
    expect(html).toContain("左軸は全オープン New-Package PR 総数");
    expect(html).not.toContain("左軸は基準 PR より前の待ち件数");
  });
});

describe("renderLookupResultHtml: レーン別表示・補足バッジ (#225)", () => {
  const NOW = Date.parse("2026-12-15T06:00:00Z");

  test("New version レーン（Validation-Completed あり・Azure-Pipeline-Passed なし）は健康かつ 3時間/12〜24時間目安を表示し 56 日予想を出さない", () => {
    const pr: GitHubRestPullResponse = {
      number: 508913,
      title: "New version: scottlz0310.clp2cfg version 0.4.2",
      html_url: "https://github.com/microsoft/winget-pkgs/pull/508913",
      state: "open",
      draft: false,
      created_at: "2026-12-15T00:00:00Z",
      labels: [{ name: "New-Manifest" }, { name: "Validation-Completed" }],
    };

    const res = renderLookupResultHtml(pr, baseContext, NOW);
    expect(res.highlightJstDate).toBeNull();
    expect(res.html).toContain("正常待機中（健康体）");
    expect(res.html).toContain("既存更新（New version）");
    expect(res.html).toContain("手動検証等で通過の可能性（Azure-Pipeline-Passed なし）");
    expect(res.html).toContain("3時間確認 / 12〜24時間マージ目安");
    expect(res.html).not.toContain("着地目安（本命予想バンド）");
    expect(res.html).not.toContain("要対応");
  });

  test("New-Package レーン（Validation-Completed + Azure-Pipeline-Passed あり）は自動検証通過バッジと 56 日予想を表示する", () => {
    const pr: GitHubRestPullResponse = {
      number: 461674,
      title: "New version: Example.App version 1.0.0",
      html_url: "https://github.com/microsoft/winget-pkgs/pull/461674",
      state: "open",
      draft: false,
      created_at: "2026-11-20T00:00:00Z",
      labels: [
        { name: "New-Package" },
        { name: "Validation-Completed" },
        { name: "Azure-Pipeline-Passed" },
      ],
    };

    const res = renderLookupResultHtml(pr, baseContext, NOW);
    expect(res.highlightJstDate).toBe("2026-11-20");
    expect(res.html).toContain("初回提出（New-Package）");
    expect(res.html).toContain("自動検証通過（Azure-Pipeline-Passed）");
    expect(res.html).toContain("着地目安（本命予想バンド）");
  });

  test("ラベル未付与 PR は検証パイプライン待機中（非健康・予想バンド除外）として表示する", () => {
    const pr: GitHubRestPullResponse = {
      number: 509000,
      title: "New version: Example.App version 2.0.0",
      state: "open",
      draft: false,
      created_at: "2026-12-15T05:30:00Z",
      labels: [],
    };

    const res = renderLookupResultHtml(pr, baseContext, NOW);
    expect(res.highlightJstDate).toBeNull();
    expect(res.html).toContain("検証パイプライン待機中（ラベル未付与）");
    expect(res.html).not.toContain("着地目安（本命予想バンド）");
    expect(res.html).not.toContain("要対応");
  });
});
