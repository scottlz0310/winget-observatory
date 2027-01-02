import { describe, expect, test } from "bun:test";
import {
  initPrLookupClient,
  type PrLookupClientDeps,
} from "../../scripts/pages/client/pr-lookup-client";
import {
  buildLookupClientScriptBody,
  renderPrLookupSection,
} from "../../scripts/pages/sections/pr-lookup";
import { generateDashboardHtml } from "../../scripts/pages/template";
import { CURRENT_DEPTHS_VERSION } from "../../src/domain/depths";
import { DAY_MS } from "../../src/domain/formatters";
import type { ObservatoryLookupContext } from "../../src/domain/pr-lookup";
import {
  type GitHubRestPullResponse,
  renderLookupResultHtml,
} from "../../src/domain/pr-lookup-presenter";
import { QUEUE_BASIS_GLOBAL } from "../../src/domain/progress-csv";
import { initialFrontierObservation } from "../../src/domain/queue-frontiers";
import type { PipelineFrontMetrics } from "../../src/models/progress";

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
    });

    expect(html).toContain("全キュー脈拍計（地形ビュー）");
    expect(html).toContain('id="pr-lookup-form"');
    expect(html).toContain('<div class="card queue-dist-card">');
    expect(html).toContain('data-queue-date="2026-11-01"');
    expect(html).not.toContain("予想の答え合わせ");
    expect(html).not.toContain("トリアージキュー構造");
    expect(html).not.toContain("待ち行列からの離脱の内訳");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  test("脈拍計の主役は速度チャートで、4 枚カード・統計・⚓ は初期表示から外して折りたたむ", () => {
    const frontier = {
      Mode: "cohort-median-7d" as const,
      WindowDays: 7,
      CohortCount: 40,
      OpenCount: 25,
      MergedCount: 15,
      MedianCreatedAt: "2026-11-11T00:00:00Z",
      LagDays: 34,
    };
    const base = {
      Repository: "microsoft/winget-pkgs",
      DepthsVersion: CURRENT_DEPTHS_VERSION,
      Timestamp: "2026-12-15T00:00:00Z",
      AllAuthorsFirstReviewFrontier: frontier,
    };
    const current = initialFrontierObservation(base);
    const previous = current?.createdMs
      ? {
          ...current,
          observedMs: current.observedMs - DAY_MS,
          createdMs: current.createdMs - DAY_MS,
        }
      : null;
    const html = generateDashboardHtml({
      progress: {
        Timestamp: "2026-12-15T00:00:00Z",
        TimestampJst: "2026-12-15(火) 09:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        PrTitle: null,
        PrUrl: null,
        PrState: null,
        FrontNumber: 450755,
        FrontCreatedAt: "2026-10-12(月) 03:31",
        ActiveAhead: null,
        TotalAhead: 1200,
        HealthyOpenCount: 1050,
        Behind: null,
        TotalLifetimeDays: null,
        TurnLatencyDays: null,
        WaitDays: null,
        CommitCount: null,
        TotalMedianDays: 38,
        FirstTimerMedianDays: 32,
        FirstTimerP75Days: 42,
      },
      depths: {
        Timestamp: "2026-12-15T00:00:00Z",
        TimestampJst: "2026-12-15(火) 09:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        DepthsVersion: CURRENT_DEPTHS_VERSION,
        AllAuthorsFirstReviewFrontier: frontier,
      },
      initialFrontierHistory: previous ? [previous] : [],
      csvRows: [],
    });

    const hero = html.slice(
      html.indexOf('aria-label="全キュー観測サマリ"'),
      html.indexOf("</section>", html.indexOf('aria-label="全キュー観測サマリ"')),
    );
    const [initialView, collapsed] = hero.split('<details class="hero-details">');
    expect(initialView).toContain('class="speed-chart"');
    expect(initialView).toContain("data-speed-baseline");
    expect(initialView).toContain("1,200");
    expect(initialView).not.toContain("hero-status-grid");
    expect(initialView).not.toContain("⚓");
    expect(collapsed).toContain("hero-status-grid");
    expect(collapsed).toContain("初回提出者コホート実績");
    expect(html).not.toContain('class="grid kpi-grid"');

    // 健康的大底は、生の観測値だけを番号・起票日時の両方に使う
    expect(collapsed).toContain("健康的大底: #450755（起票 2026-10-12(月) 03:31）");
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

  test("observatory-lookup-context へビルド時解決済みの前線アンカー（初回提出者優先・フォールバック付き）を埋め込む", () => {
    const extractLookupContext = (html: string): ObservatoryLookupContext => {
      const match = html.match(
        /<script type="application\/json" id="observatory-lookup-context">([\s\S]*?)<\/script>/,
      );
      expect(match).not.toBeNull();
      return JSON.parse(match?.[1] ?? "{}") as ObservatoryLookupContext;
    };

    const baseProgress = {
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
      QueueDistribution: {
        BaseCreatedAt: "2026-12-15T00:00:00Z",
        FrontNumber: 450000,
        FrontCreatedAt: "2026-11-01T00:00:00Z",
        UnhealthyOlderThanFront: 5,
        Days: [
          { Date: "2026-11-01", Healthy: 10, Unhealthy: 2 },
          { Date: "2026-11-05", Healthy: 30, Unhealthy: 1 },
        ],
      },
    };

    // 1. 初回提出者・全提出者ともに 5 件以上 → 初回提出者の初動前線 P50 を優先
    const firstTimerCtx = extractLookupContext(
      generateDashboardHtml({
        progress: baseProgress,
        depths: {
          DepthsVersion: CURRENT_DEPTHS_VERSION,
          Timestamp: "2026-12-15T00:00:00Z",
          TimestampJst: "2026-12-15(火) 09:00",
          Repository: "microsoft/winget-pkgs",
          TargetPr: null,
          FirstReviewFrontier: {
            Mode: "cohort-median-7d",
            WindowDays: 7,
            CohortCount: 18,
            OpenCount: 10,
            MergedCount: 8,
            MedianCreatedAt: "2026-11-12T00:00:00Z",
            LagDays: 33,
          },
          AllAuthorsFirstReviewFrontier: {
            Mode: "cohort-median-7d",
            WindowDays: 7,
            CohortCount: 45,
            OpenCount: 25,
            MergedCount: 20,
            MedianCreatedAt: "2026-11-09T00:00:00Z",
            LagDays: 36,
          },
        },
        csvRows: [],
      }),
    );
    expect(firstTimerCtx.frontierAnchorKind).toBe("initial-frontier-first-timer");
    expect(firstTimerCtx.frontierAnchorIso).toBe("2026-11-12T00:00:00.000Z");

    // 初回提出者だけが 7 日を超えて新日側へ振れた場合は、距離も本命バンドも全提出者の値を使う
    const frontier = (medianCreatedAt: string) => ({
      Mode: "cohort-median-7d" as const,
      WindowDays: 7,
      CohortCount: 100,
      OpenCount: 80,
      MergedCount: 20,
      MedianCreatedAt: medianCreatedAt,
      LagDays: 30,
    });
    const skewedCtx = extractLookupContext(
      generateDashboardHtml({
        progress: baseProgress,
        depths: {
          DepthsVersion: CURRENT_DEPTHS_VERSION,
          Timestamp: "2026-12-15T00:00:00Z",
          TimestampJst: "2026-12-15(火) 09:00",
          Repository: "microsoft/winget-pkgs",
          TargetPr: null,
          FirstReviewFrontier: frontier("2026-12-05T00:00:00Z"),
          AllAuthorsFirstReviewFrontier: frontier("2026-11-02T00:00:00Z"),
        },
        csvRows: [],
      }),
    );
    expect(skewedCtx.frontierAnchorKind).toBe("initial-frontier");
    expect(skewedCtx.frontierAnchorIso).toBe("2026-11-02T00:00:00.000Z");
    expect(skewedCtx.mainstreamMedianCreatedAtIso).toBe("2026-11-02T00:00:00Z");

    // 2. 初回提出者が 5 件未満 → 全提出者の初動前線 P50 へフォールバック
    const allAuthorsCtx = extractLookupContext(
      generateDashboardHtml({
        progress: baseProgress,
        depths: {
          DepthsVersion: CURRENT_DEPTHS_VERSION,
          Timestamp: "2026-12-15T00:00:00Z",
          TimestampJst: "2026-12-15(火) 09:00",
          Repository: "microsoft/winget-pkgs",
          TargetPr: null,
          FirstReviewFrontier: {
            Mode: "cohort-median-7d",
            WindowDays: 7,
            CohortCount: 3,
            OpenCount: 2,
            MergedCount: 1,
            MedianCreatedAt: "2026-11-12T00:00:00Z",
            LagDays: 33,
          },
          AllAuthorsFirstReviewFrontier: {
            Mode: "cohort-median-7d",
            WindowDays: 7,
            CohortCount: 45,
            OpenCount: 25,
            MergedCount: 20,
            MedianCreatedAt: "2026-11-09T00:00:00Z",
            LagDays: 36,
          },
        },
        csvRows: [],
      }),
    );
    expect(allAuthorsCtx.frontierAnchorKind).toBe("initial-frontier");
    expect(allAuthorsCtx.frontierAnchorIso).toBe("2026-11-09T00:00:00.000Z");

    // 3. 初動前線なし・健康 PR 20 件以上 → 健康 PR P95 へフォールバック
    const p95Ctx = extractLookupContext(
      generateDashboardHtml({
        progress: baseProgress,
        depths: {
          DepthsVersion: CURRENT_DEPTHS_VERSION,
          Timestamp: "2026-12-15T00:00:00Z",
          TimestampJst: "2026-12-15(火) 09:00",
          Repository: "microsoft/winget-pkgs",
          TargetPr: null,
        },
        csvRows: [],
      }),
    );
    expect(p95Ctx.frontierAnchorKind).toBe("healthy-p95");
    expect(p95Ctx.frontierAnchorIso).not.toBeNull();

    // 4. 初動前線なし・健康 PR 20 件未満・履歴なし → 生の健康的大底へフォールバック
    const rawBottomCtx = extractLookupContext(
      generateDashboardHtml({
        progress: {
          ...baseProgress,
          QueueDistribution: {
            ...baseProgress.QueueDistribution,
            Days: [{ Date: "2026-11-01", Healthy: 5, Unhealthy: 1 }],
          },
        },
        depths: null,
        csvRows: [],
      }),
    );
    expect(rawBottomCtx.frontierAnchorKind).toBe("healthy-bottom");
    expect(rawBottomCtx.frontierAnchorIso).toBe("2026-11-01T00:00:00.000Z");
  });
});

describe("renderLookupResultHtml: レーン別表示・補足バッジ (#225)", () => {
  const NOW = Date.parse("2026-12-15T06:00:00Z");

  test("New version レーン（Validation-Completed あり・Azure-Pipeline-Passed なし）は健康かつ動的目安を表示し 56 日予想を出さない", () => {
    const pr: GitHubRestPullResponse = {
      number: 508913,
      title: "New version: scottlz0310.clp2cfg version 0.4.2",
      html_url: "https://github.com/microsoft/winget-pkgs/pull/508913",
      state: "open",
      draft: false,
      created_at: "2026-12-15T00:00:00Z",
      labels: [{ name: "New-Manifest" }, { name: "Validation-Completed" }],
    };

    const ctxWithFront: ObservatoryLookupContext = {
      ...baseContext,
      pipelineFront: {
        LaneLabelMedianHours: 0.5,
        LaneLabelP75Hours: 0.8,
        LaneLabelSampleCount: 40,
        ValidationPassHours: 3.2,
        ValidationSampleCount: 5,
        NewVersionMergeMedianHours: 12.5,
        NewVersionMergeP75Hours: 22.0,
        NewVersionSampleCount: 20,
      },
    };

    const res = renderLookupResultHtml(pr, ctxWithFront, NOW);
    expect(res.highlightJstDate).toBeNull();
    expect(res.html).toContain("正常待機中（健康体）");
    expect(res.html).toContain("既存更新（New version）");
    expect(res.html).toContain("手動検証等で通過の可能性（Azure-Pipeline-Passed なし）");
    expect(res.html).toContain("検証通過 約 3.2 時間 / 自動マージ 約 12.5〜22 時間");
    expect(res.html).not.toContain("着地目安（本命予想バンド）");
    expect(res.html).not.toContain("要対応");

    const fallbackRes = renderLookupResultHtml(pr, baseContext, NOW);
    expect(fallbackRes.html).toContain("検証通過 算出中 / 自動マージ 算出中");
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
    expect(res.html).toContain("起票からラベル付与までの目安: 算出中");
    expect(res.html).not.toContain("着地目安（本命予想バンド）");
    expect(res.html).not.toContain("要対応");

    const pipelineFront = {
      LaneLabelMedianHours: 12.9,
      LaneLabelP75Hours: 18.1,
      LaneLabelSampleCount: 62,
      ValidationPassHours: 16.4,
      ValidationSampleCount: 5,
      NewVersionMergeMedianHours: 22,
      NewVersionMergeP75Hours: 24.6,
      NewVersionSampleCount: 30,
    };
    const withFront = renderLookupResultHtml(pr, { ...baseContext, pipelineFront }, NOW);
    expect(withFront.html).toContain("起票からラベル付与までの目安: 約 12.9〜18.1 時間");
    expect(withFront.html).toContain("標本 62 件では、起票から約 12.9〜18.1 時間で付きました");
    expect(withFront.html).toContain(
      "起票 7 日以内のラベル付き PR を更新の新しい順に最大 100 件調べ、直近 12 時間に付いたものです（全件の集計ではありません）",
    );

    // 更新前に保存された観測データには、ラベル付与の項目がない
    const { LaneLabelMedianHours: _m, LaneLabelP75Hours: _p, ...legacyFront } = pipelineFront;
    const legacy = renderLookupResultHtml(
      pr,
      { ...baseContext, pipelineFront: legacyFront as PipelineFrontMetrics },
      NOW,
    );
    expect(legacy.html).toContain("起票からラベル付与までの目安: 算出中");
    expect(legacy.html).not.toContain("標本");
    expect(legacy.html).not.toContain("undefined");
  });

  test("Merged / Closed / Draft+阻害 / Validation-Completed 待ちの各状態を描画できる", () => {
    const mergedRes = renderLookupResultHtml(
      {
        number: 100,
        title: "New package: Merged.App",
        state: "closed",
        created_at: "2026-12-01T00:00:00Z",
        merged_at: "2026-12-10T00:00:00Z",
        labels: [{ name: "New-Package" }, { name: "Validation-Completed" }],
      },
      baseContext,
      NOW,
    );
    expect(mergedRes.html).toContain("MERGED（マージ完了）");
    expect(mergedRes.html).toContain("最終所要日数: 9 日");

    const closedRes = renderLookupResultHtml(
      {
        number: 101,
        title: "New package: Closed.App",
        state: "closed",
        created_at: "2026-12-01T00:00:00Z",
        closed_at: "2026-12-05T00:00:00Z",
        labels: [{ name: "New-Package" }],
      },
      baseContext,
      NOW,
    );
    expect(closedRes.html).toContain("CLOSED（未マージでクローズ済み）");
    expect(closedRes.html).toContain("起票から 4 日");

    const actionRes = renderLookupResultHtml(
      {
        number: 102,
        title: "New package: Blocked.App",
        state: "open",
        draft: true,
        created_at: "2026-12-14T00:00:00Z",
        labels: [{ name: "New-Package" }, { name: "Needs-Author-Feedback" }],
      },
      baseContext,
      NOW,
    );
    expect(actionRes.html).toContain("OPEN — 要対応（非健康）");
    expect(actionRes.html).toContain("Draft 状態");
    expect(actionRes.html).toContain("阻害ラベル: Needs-Author-Feedback");

    const pendingPipelineRes = renderLookupResultHtml(
      {
        number: 103,
        title: "New package: Running.App",
        state: "open",
        draft: false,
        created_at: "2026-12-15T04:00:00Z",
        labels: [{ name: "New-Package" }, { name: "Azure-Pipeline-Passed" }],
      },
      baseContext,
      NOW,
    );
    expect(pendingPipelineRes.html).toContain(
      "検証パイプライン実行中（Validation-Completed 待ち）",
    );
    expect(pendingPipelineRes.html).toContain("パイプライン通過済み・完了ラベル付与待ち");
    expect(pendingPipelineRes.html).toContain("約 2 時間");
  });

  test("分布データがある New-Package 健康 PR で前の待ち件数と同日件数を描画する", () => {
    const ctxWithDist: ObservatoryLookupContext = {
      ...baseContext,
      queueDistribution: {
        BaseCreatedAt: "2026-12-15T00:00:00Z",
        FrontNumber: 450000,
        FrontCreatedAt: "2026-11-01T00:00:00Z",
        UnhealthyOlderThanFront: 0,
        Days: [
          { Date: "2026-11-10", Healthy: 10, Unhealthy: 2 },
          { Date: "2026-11-20", Healthy: 5, Unhealthy: 1 },
        ],
      },
    };
    const res = renderLookupResultHtml(
      {
        number: 461674,
        title: "New package: Dist.App",
        state: "open",
        created_at: "2026-11-20T00:00:00Z",
        labels: [{ name: "New-Package" }, { name: "Validation-Completed" }],
      },
      ctxWithDist,
      NOW,
    );
    expect(res.html).toContain("約 12 件");
    expect(res.html).toContain("同日（2026-11-20）起票: 6 件");
  });
});

describe("initPrLookupClient: DOM / fetch DI 統合テスト (#225)", () => {
  type Listener = (ev: { preventDefault: () => void }) => void;

  function createMockDom(ctxObj: unknown) {
    const listeners = new Map<string, Listener[]>();
    const makeEl = (id: string, extra: Record<string, unknown> = {}) => {
      const classes = new Set<string>();
      const children: unknown[] = [];
      return {
        id,
        value: "",
        hidden: true,
        innerHTML: "",
        textContent: id === "observatory-lookup-context" ? JSON.stringify(ctxObj) : "",
        className: "",
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
          has: (c: string) => classes.has(c),
        },
        children,
        appendChild: (c: unknown) => children.push(c),
        remove: () => {},
        addEventListener: (type: string, fn: Listener) => {
          const list = listeners.get(`${id}:${type}`) ?? [];
          list.push(fn);
          listeners.set(`${id}:${type}`, list);
        },
        querySelector: (sel: string) => {
          if (sel === "[data-lookup-reset]") {
            return makeEl("inline-reset");
          }
          return null;
        },
        ...extra,
      };
    };

    const distRow = makeEl("dist-row-2026-11-20");
    const els = new Map<string, ReturnType<typeof makeEl>>([
      ["observatory-lookup-context", makeEl("observatory-lookup-context")],
      ["pr-lookup-form", makeEl("pr-lookup-form")],
      ["pr-lookup-input", makeEl("pr-lookup-input")],
      ["pr-lookup-clear", makeEl("pr-lookup-clear")],
      ["pr-lookup-feedback", makeEl("pr-lookup-feedback")],
      ["pr-lookup-panel", makeEl("pr-lookup-panel")],
    ]);

    const doc: NonNullable<PrLookupClientDeps["doc"]> = {
      getElementById: (id: string) => (els.get(id) ?? null) as never,
      querySelector: (sel: string) => (sel.includes("2026-11-20") ? distRow : null) as never,
      querySelectorAll: () => [] as never,
      createElement: () => makeEl("created-span") as never,
    };

    const trigger = (id: string, type: string) => {
      for (const fn of listeners.get(`${id}:${type}`) ?? []) {
        fn({ preventDefault: () => {} });
      }
    };

    return { doc, els, distRow, trigger };
  }

  test("?pr= 初期ロードで正常照会・ハイライト・リセットが動作する", async () => {
    const { doc, els, distRow, trigger } = createMockDom(baseContext);
    let replacedUrl = "";
    const win: NonNullable<PrLookupClientDeps["win"]> = {
      location: { href: "https://example.test/?pr=461674", search: "?pr=461674" },
      history: {
        replaceState: (_d, _u, url) => {
          replacedUrl = String(url);
        },
      },
    };
    const fetchFn: typeof fetch = (async () =>
      new Response(
        JSON.stringify({
          number: 461674,
          title: "New package: Sample.App",
          state: "open",
          draft: false,
          created_at: "2026-11-20T00:00:00Z",
          labels: [{ name: "New-Package" }, { name: "Validation-Completed" }],
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    const client = initPrLookupClient({
      doc,
      win,
      fetchFn,
      nowFn: () => Date.parse("2026-12-15T00:00:00Z"),
    });
    expect(client).not.toBeNull();
    await new Promise((r) => setTimeout(r, 10));

    expect(els.get("pr-lookup-panel")?.hidden).toBe(false);
    expect(els.get("pr-lookup-panel")?.innerHTML).toContain("Sample.App");
    expect(distRow.classList.has("is-lookup-match")).toBe(true);
    expect(replacedUrl).toContain("pr=461674");

    trigger("pr-lookup-clear", "click");
    expect(els.get("pr-lookup-panel")?.hidden).toBe(true);
    expect(replacedUrl).not.toContain("pr=461674");
  });

  test("フォーム不正入力・404・403レート制限・500・ネットワークエラーを適切にハンドリングする", async () => {
    const { doc, els, trigger } = createMockDom(baseContext);
    const win: NonNullable<PrLookupClientDeps["win"]> = {
      location: { href: "https://example.test/", search: "" },
      history: { replaceState: () => {} },
    };

    let mode: "404" | "403" | "500" | "throw" = "404";
    const fetchFn: typeof fetch = (async () => {
      if (mode === "throw") throw new Error("network down");
      if (mode === "404") return new Response("Not Found", { status: 404 });
      if (mode === "403") {
        return new Response("Rate Limit", {
          status: 403,
          headers: { "x-ratelimit-reset": "1765760000" },
        });
      }
      return new Response("Server Error", { status: 500 });
    }) as unknown as typeof fetch;

    const client = initPrLookupClient({ doc, win, fetchFn });
    expect(client).not.toBeNull();
    if (!client) return;

    const inputEl = els.get("pr-lookup-input");
    const feedbackEl = els.get("pr-lookup-feedback");
    if (!inputEl || !feedbackEl) return;

    // 不正入力
    inputEl.value = "invalid-input";
    trigger("pr-lookup-form", "submit");
    expect(feedbackEl.className).toContain("is-error");

    // 404
    mode = "404";
    await client.lookupPr(999999);
    expect(feedbackEl.textContent).toContain("見つかりませんでした");

    // 403
    mode = "403";
    await client.lookupPr(999999);
    expect(feedbackEl.textContent).toContain("未認証レート制限");

    // 500
    mode = "500";
    await client.lookupPr(999999);
    expect(feedbackEl.textContent).toContain("HTTP 500");

    // network error
    mode = "throw";
    await client.lookupPr(999999);
    expect(feedbackEl.textContent).toContain("ネットワークエラー");
  });
});
