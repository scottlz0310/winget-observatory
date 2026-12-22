import { describe, expect, test } from "bun:test";
import {
  escapeHtml,
  formatDaysStat,
  formatEtaDays,
  formatNumber,
  renderBadgeHtml,
} from "../../scripts/pages/formatters";
import {
  renderBoundaryTableSection,
  renderExitBreakdownSection,
  renderRecentHistorySection,
  renderWaitlineMatrixSection as renderWaitlineMatrixSectionCompat,
} from "../../scripts/pages/sections/depths-and-history";
import {
  buildBandTimelineMarkers,
  renderIntegratedForecastHero,
} from "../../scripts/pages/sections/hero-and-kpi";
import {
  formatCreatedToMergedRange,
  formatSamplePackageName,
  renderFirstTimerFastestRankingSection,
  renderSamplesSection,
  summarizeRecentSamplesPace,
} from "../../scripts/pages/sections/samples-and-ranking";
import {
  formatCreatedToMergedRange as formatCreatedToMergedRangeCompat,
  formatSamplePackageName as formatSamplePackageNameCompat,
  renderDurationStatsSection,
  renderFirstTimerCohortBlock,
  renderFirstTimerFastestRankingSection as renderFirstTimerFastestRankingSectionCompat,
  renderOvertakeSection,
  renderRivalsSection,
  renderSamplesSection as renderSamplesSectionCompat,
  renderStatCard,
  summarizeRecentSamplesPace as summarizeRecentSamplesPaceCompat,
} from "../../scripts/pages/sections/stats-and-samples";
import { renderWaitlineMatrixSection } from "../../scripts/pages/sections/waitline-matrix";
import { generateDashboardHtml } from "../../scripts/pages/template";
import { buildForecastBandSource, calculateForecastBand } from "../../src/domain/forecast-band";
import { DAY_MS } from "../../src/domain/formatters";
import { FIRST_REVIEW_MAINSTREAM_MODE } from "../../src/domain/intervention";
import {
  calculateProgressStats,
  createProgressSnapshot,
  partitionSamplesByWindow,
} from "../../src/domain/progress";
import { QUEUE_BASIS } from "../../src/domain/progress-csv";
import { emptyQueueDistribution } from "../helpers/open-queue";

describe("scripts/pages/formatters", () => {
  test.each([
    { input: undefined, expected: "-" },
    { input: null, expected: "-" },
    { input: "", expected: "-" },
    { input: "<script>\"&'</script>", expected: "&lt;script&gt;&quot;&amp;&#039;&lt;/script&gt;" },
    { input: 42, expected: "42" },
  ])("escapeHtml($input) -> $expected", ({ input, expected }) => {
    expect(escapeHtml(input)).toBe(expected);
  });

  test.each([
    { input: undefined, expected: "-" },
    { input: null, expected: "-" },
    { input: "", expected: "-" },
    { input: "not-a-number", expected: "-" },
    { input: 0, expected: "0" },
    { input: 1234, expected: (1234).toLocaleString() },
  ])("formatNumber($input) -> $expected", ({ input, expected }) => {
    expect(formatNumber(input)).toBe(expected);
  });

  test.each([
    { input: 0, expected: "到達済み" },
    { input: 3.5, expected: "約 3.5 日後" },
  ])("formatEtaDays($input) -> $expected", ({ input, expected }) => {
    expect(formatEtaDays(input)).toBe(expected);
  });

  test("formatDaysStat は欠損を '-' 表示、数値を太字で整形する", () => {
    expect(formatDaysStat(null)).toContain(">-<");
    expect(formatDaysStat(undefined)).toContain(">-<");
    expect(formatDaysStat(Number.NaN)).toContain(">-<");
    expect(formatDaysStat(4.2)).toContain("<strong>4.2</strong>");
  });

  test("renderBadgeHtml は属性値とテキストを HTML エスケープする", () => {
    const html = renderBadgeHtml({
      text: "<-2>",
      className: "delta-progress",
      label: '前回比 "改善"',
    });
    expect(html).toBe(
      '<span class="delta-badge delta-progress" title="前回比 &quot;改善&quot;">&lt;-2&gt;</span>',
    );
  });
});

describe("generateDashboardHtml", () => {
  test("I/O なしで空スナップショットから完全な HTML 文書を生成できる", () => {
    const html = generateDashboardHtml({
      progress: null,
      depths: null,
      csvRows: [],
    });
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain("<title>Winget Observatory Dashboard</title>");
    expect(html).toContain("未観測");
    expect(html.trimEnd().endsWith("</html>")).toBe(true);
  });

  test("renderIntegratedForecastHero & buildBandTimelineMarkers: 前線・本命・大底マーカーとスナップショットを描画する", () => {
    const t0 = Date.parse("2026-11-18T20:05:00Z");
    const created = "2026-10-28T21:47:38Z";
    const band = calculateForecastBand(
      buildForecastBandSource({
        progress: {
          Timestamp: new Date(t0).toISOString(),
          TargetPr: 464302,
          FrontNumber: 436234,
          FrontCreatedAt: "2026-09-17(木) 06:01",
          ActiveAhead: 1609,
          TotalMedianDays: 38.55,
          FirstTimerMedianDays: 31.14,
          FirstTimerP75Days: 39.19,
        },
        depths: {
          DepthsVersion: 4,
          Timestamp: new Date(t0).toISOString(),
          TargetPr: {
            Number: 464302,
            Title: "t",
            Url: "u",
            CreatedAt: created,
            CreatedAtJst: "2026-10-29 06:47",
            UpdatedAt: new Date(t0).toISOString(),
          },
          HealthyBottom: [
            {
              PR: "#436234",
              Number: 436234,
              作成日時: "2026-09-17 06:01",
              更新日時: "2026-11-16 22:32",
              CreatedAt: "2026-09-16T21:01:02Z",
              UpdatedAt: "2026-11-16T13:32:58Z",
              タイトル: "h",
              Title: "h",
              Url: "u1",
            },
          ],
          StaleBottom: [
            {
              PR: "#449390",
              Number: 449390,
              作成日時: "2026-10-09 16:57",
              更新日時: "2026-10-09 17:42",
              CreatedAt: "2026-10-09T07:57:34Z",
              UpdatedAt: "2026-10-09T08:42:30Z",
              タイトル: "s",
              Title: "s",
              Url: "u2",
            },
          ],
        },
        history: [],
        mainstreamFrontierSamples: [
          {
            timestampMs: t0,
            createdMs: t0 - 45.1 * DAY_MS,
            cohortCount: 80,
            openCount: 41,
            mergedCount: 39,
            mode: FIRST_REVIEW_MAINSTREAM_MODE,
          },
        ],
      }),
    );

    const markers = buildBandTimelineMarkers(band);
    expect(markers.map((m) => m.label.slice(0, 4))).toEqual(["▼前線 ", "★本命 ", "▼正常底"]);

    const html = renderIntegratedForecastHero({
      targetPrNum: 464302,
      repo: "microsoft/winget-pkgs",
      progress: {
        ActiveAhead: 1609,
        TotalAhead: 2234,
        TotalMedianDays: 38.55,
        SampleCount: 488,
        LookbackDays: 30,
        FirstTimerMedianDays: 31.14,
        FirstTimerP75Days: 39.19,
        Samples: [
          {
            Number: 441393,
            Title: "New package: Sample.App version 1.0",
            Relation: "older",
            CommitCount: 1,
            CreatedAt: "2026-09-26T01:18:25Z",
            LatestCommittedDate: "2026-09-26T01:18:25Z",
            ReadyAt: "2026-09-26T02:00:00Z",
            MergedAt: "2026-11-18T16:15:27Z",
            TotalDays: 53.6,
            TurnDays: 53.6,
            ReadyDays: 53.5,
            Author: "ft-author",
            IsFirstTimer: true,
          },
        ],
      },
      band,
      timelineSvg: "<svg></svg>",
      frontAdvance: { today: null, weeklyDaysPerDay: null },
    });
    expect(html).toContain("🎯 基準 PR #464302 着地予測（統合処理バンド）");
    expect(html).toContain("代表中央値:");
    expect(html).toContain("👀 初動前線（主戦場ライン・初回提出者 7日介入中央値）");
    expect(html).toContain("🚀 マージ前線（直近マージ実績・全体 30 日）");
    expect(html).toContain("#441393");
    expect(html).toContain("⚓ 作成順の待ち件数 / マージ正常底（健康的大底・全体）差");
    const queueItem = html.slice(html.indexOf("⚓ 作成順の待ち件数"));
    expect(queueItem).toContain(`${formatNumber(2234)} <span`);
    expect(queueItem.slice(0, queueItem.indexOf("マージ正常底（#"))).not.toContain(
      formatNumber(1609),
    );
    expect(html).toContain("マージ正常底（#436234）と差");
    expect(html).toContain("🔍 統合処理バンドの内訳と 2 仮説比較（検証用詳細）");
  });

  test("2×2 待機ラインマトリクスは 4 象限が所定 DOM 順序で描画され、マージ前線は progress.Samples を表示し、レスポンシブ CSS と共通トグルを含む", () => {
    const html = generateDashboardHtml({
      progress: {
        LookbackDays: 30,
        FirstTimerLookbackDays: 90,
        SampleCount: 120,
        FirstTimerSampleCount: 60,
        TotalMedianDays: 38.6,
        FirstTimerMedianDays: 30.8,
        Samples: [
          {
            Number: 200,
            Title: "New package: Merged.All version 1.0",
            Relation: "older",
            CommitCount: 2,
            CreatedAt: "2026-10-05T00:00:00Z",
            LatestCommittedDate: "2026-10-05T00:00:00Z",
            ReadyAt: "2026-10-05T01:00:00Z",
            MergedAt: "2026-11-19T00:00:00Z",
            TotalDays: 45.0,
            TurnDays: 45.0,
            ReadyDays: 44.9,
            Author: "contrib-user",
            IsFirstTimer: false,
          },
          {
            Number: 201,
            Title: "New package: Merged.Ft version 1.0",
            Relation: "older",
            CommitCount: 1,
            CreatedAt: "2026-10-06T00:00:00Z",
            LatestCommittedDate: "2026-10-06T00:00:00Z",
            ReadyAt: "2026-10-06T01:00:00Z",
            MergedAt: "2026-11-18T00:00:00Z",
            TotalDays: 43.0,
            TurnDays: 43.0,
            ReadyDays: 42.9,
            Author: "ft-merged",
            IsFirstTimer: true,
          },
        ],
      },
      depths: {
        DepthsVersion: 6,
        Timestamp: "2026-11-20T00:00:00Z",
        HealthyBottom: [
          {
            PR: "#100",
            Number: 100,
            作成日時: "2026-10-01 09:00",
            更新日時: "2026-11-01 09:00",
            CreatedAt: "2026-10-01T00:00:00Z",
            UpdatedAt: "2026-11-01T00:00:00Z",
            タイトル: "Healthy FT",
            Title: "Healthy FT",
            Url: "https://example.com/100",
            Author: "ft-user",
            AuthorAssociation: "NONE",
            AuthorMergedCount: 0,
            CommitCount: 2,
          },
        ],
        UnreviewedBottom: [
          {
            PR: "#300",
            Number: 300,
            作成日時: "2026-10-10 09:00",
            更新日時: "2026-10-10 09:00",
            CreatedAt: "2026-10-10T00:00:00Z",
            UpdatedAt: "2026-10-10T00:00:00Z",
            タイトル: "Unreviewed",
            Title: "Unreviewed",
            Url: "https://example.com/300",
            Author: "ft-unrev",
            AuthorAssociation: "NONE",
            AuthorMergedCount: 0,
            CommitCount: 3,
          },
        ],
      },
      csvRows: [],
    });

    // レスポンシブ CSS（狭幅 1 カラム & モバイル横溢れ防止）
    expect(html).toContain(".matrix-phase-grid");
    expect(html).toContain("@media (max-width: 960px)");
    expect(html).toContain("@media (max-width: 640px)");
    expect(html).toContain(".table-scroll");

    // 共通フィルタバー（セクション上部）
    expect(html).toContain('data-matrix-filter="all"');
    expect(html).toContain('data-matrix-filter="first-timer"');

    // DOM 順序: 初動前線（主戦場） → 初動正常底（未レビュー最古） → マージ前線（直近マージ実績） → マージ正常底（健康的大底）
    const idx1 = html.indexOf("🎯 初動前線（主戦場ライン・早ければ）");
    const idx2 = html.indexOf("🟦 初動正常底（未レビュー最古・遅くとも）");
    const idx3 = html.indexOf("🚀 マージ前線（直近マージ実績・早ければ）");
    const idx4 = html.indexOf("⚓ マージ正常底（健康的大底・遅くとも）");
    expect(idx1).toBeGreaterThan(-1);
    expect(idx2).toBeGreaterThan(idx1);
    expect(idx3).toBeGreaterThan(idx2);
    expect(idx4).toBeGreaterThan(idx3);

    // マージ前線の全体／初回提出者ビュー
    const mergeFrontSection = html
      .split("🚀 マージ前線（直近マージ実績・早ければ）")[1]
      .split("⚓ マージ正常底（健康的大底・遅くとも）")[0];
    const mergeFrontAll = mergeFrontSection.split('data-matrix-view="first-timer"')[0];
    const mergeFrontFt = mergeFrontSection.split('data-matrix-view="first-timer"')[1];
    expect(mergeFrontAll).toContain("#200");
    expect(mergeFrontAll).toContain("#201");
    expect(mergeFrontFt).not.toContain("#200");
    expect(mergeFrontFt).toContain("#201");

    // 補助境界テーブルは例外・特殊境界に特化し、健康的大底を重複表示しない
    const boundarySection = html.slice(html.indexOf("🚧 例外・特殊境界（真の大底・特急レーン）"));
    expect(boundarySection).not.toContain(">健康的大底<");
  });

  test("旧スナップショット（HealthyBottom 3件・progress なし・AllAuthorsFirstReviewFrontier なし）でも安全にフォールバック描画する", () => {
    const html = generateDashboardHtml({
      progress: null,
      depths: {
        DepthsVersion: 4,
        Timestamp: "2026-11-18T00:00:00Z",
        HealthyBottom: [
          {
            PR: "#101",
            Number: 101,
            作成日時: "2026-09-10 09:00",
            更新日時: "2026-11-01 09:00",
            CreatedAt: "2026-09-10T00:00:00Z",
            UpdatedAt: "2026-11-01T00:00:00Z",
            タイトル: "Legacy Healthy",
            Title: "Legacy Healthy",
            Url: "https://example.com/101",
          },
        ],
        FirstReviewFrontier: {
          Mode: FIRST_REVIEW_MAINSTREAM_MODE,
          WindowDays: 7,
          CohortCount: 1,
          OpenCount: 1,
          MergedCount: 0,
          MedianCreatedAt: "2026-10-05T00:00:00Z",
          LagDays: 44,
          Items: [],
        },
      },
      csvRows: [],
    });

    expect(html).toContain("#101");
    expect(html).toContain("旧スナップショットのため初回提出者コホートを表示中");
    expect(html).toContain("直近マージ実績のデータはまだありません。");
  });

  test("初動前線の全体表示は収集時の IsFirstTimer 判定を使い、生涯マージ 1 件の MEMBER には初回バッジを付けずキャッシュ由来初回には付与する", () => {
    const html = generateDashboardHtml({
      progress: null,
      depths: {
        DepthsVersion: 5,
        Timestamp: "2026-11-20T00:00:00Z",
        AllAuthorsFirstReviewFrontier: {
          Mode: FIRST_REVIEW_MAINSTREAM_MODE,
          WindowDays: 7,
          CohortCount: 2,
          OpenCount: 0,
          MergedCount: 2,
          MedianCreatedAt: "2026-10-10T00:00:00Z",
          LagDays: 41,
          Items: [
            {
              Number: 7001,
              Title: "New package: Member.App version 1.0",
              Url: "https://example.com/7001",
              State: "MERGED",
              Author: "repo-member",
              AuthorAssociation: "MEMBER",
              AuthorMergedCount: 1,
              IsFirstTimer: false,
              CreatedAt: "2026-10-10T00:00:00Z",
              FirstHumanInterventionAt: "2026-11-18T00:00:00Z",
            },
            {
              Number: 7002,
              Title: "New package: CachedFirstTimer.App version 1.0",
              Url: "https://example.com/7002",
              State: "MERGED",
              Author: "ft-cached",
              AuthorAssociation: "CONTRIBUTOR",
              IsFirstTimer: true,
              CreatedAt: "2026-10-11T00:00:00Z",
              FirstHumanInterventionAt: "2026-11-19T00:00:00Z",
            },
          ],
        },
        FirstReviewFrontier: {
          Mode: FIRST_REVIEW_MAINSTREAM_MODE,
          WindowDays: 7,
          CohortCount: 1,
          OpenCount: 0,
          MergedCount: 1,
          MedianCreatedAt: "2026-10-11T00:00:00Z",
          LagDays: 40,
          Items: [
            {
              Number: 7002,
              Title: "New package: CachedFirstTimer.App version 1.0",
              Url: "https://example.com/7002",
              State: "MERGED",
              Author: "ft-cached",
              AuthorAssociation: "CONTRIBUTOR",
              IsFirstTimer: true,
              CreatedAt: "2026-10-11T00:00:00Z",
              FirstHumanInterventionAt: "2026-11-19T00:00:00Z",
            },
          ],
        },
      },
      csvRows: [],
    });

    const allView = html
      .split("🎯 初動前線（主戦場ライン・早ければ）")[1]
      .split('data-matrix-view="first-timer"')[0];
    const memberRow = allView.split("#7001")[1].split("</tr>")[0];
    const ftRow = allView.split("#7002")[1].split("</tr>")[0];
    expect(memberRow).not.toContain("🌱 初回");
    expect(ftRow).toContain("🌱 初回");
  });

  test("統合時系列チャートは全体・初回提出者の両履歴があるとき右軸トグルと 2 つの切替ビューを生成する", () => {
    const t1 = Date.parse("2026-11-18T00:00:00Z");
    const t2 = Date.parse("2026-11-19T00:00:00Z");
    const html = generateDashboardHtml({
      progress: { TargetPr: 464302, ActiveAhead: 1000 },
      depths: null,
      csvRows: [
        {
          Timestamp: "2026-11-18 09:00:00",
          TargetPr: 464302,
          FrontNumber: 430000,
          FrontCreatedAt: "2026-09-20 09:00",
          ActiveAhead: 1100,
          TotalAhead: 1500,
          Behind: 200,
          TotalLifetimeDays: 20,
          TurnLatencyDays: 20,
          WaitDays: 20,
          CommitCount: 1,
          QueueBasis: QUEUE_BASIS,
        },
        {
          Timestamp: "2026-11-19 09:00:00",
          TargetPr: 464302,
          FrontNumber: 431000,
          FrontCreatedAt: "2026-09-21 09:00",
          ActiveAhead: 1000,
          TotalAhead: 1400,
          Behind: 220,
          TotalLifetimeDays: 21,
          TurnLatencyDays: 21,
          WaitDays: 21,
          CommitCount: 1,
          QueueBasis: QUEUE_BASIS,
        },
      ],
      healthyFrontierSamples: [
        { timestampMs: t1, pr: 430000, createdMs: t1 - 50 * DAY_MS },
        { timestampMs: t2, pr: 431000, createdMs: t2 - 49 * DAY_MS },
      ],
      firstTimerFrontierSamples: [
        { timestampMs: t1, pr: 435000, createdMs: t1 - 40 * DAY_MS },
        { timestampMs: t2, pr: 436000, createdMs: t2 - 39 * DAY_MS },
      ],
    });

    expect(html).toContain("📉 待ち件数の推移（キュー推移と待機ラインの統合時系列）");
    expect(html).toContain("待機ラインの起票経過（日）");
    expect(html).not.toContain("正常底の起票経過（日）");
    expect(html).toContain('data-chart-filter="all"');
    expect(html).toContain("マージ正常底: 全体（常連込み）");
    expect(html).not.toContain("⚓ 全体（健康的大底）");
    expect(html).toContain('data-chart-filter="first-timer"');
    expect(html).toContain("🌱 マージ正常底: 初回提出者のみ");
    const allChart = html
      .split('data-chart-view="all"')[1]
      .split('data-chart-view="first-timer"')[0];
    const ftChart = html.split('data-chart-view="first-timer"')[1].split("</section>")[0];
    expect(allChart).toContain("⚓ マージ正常底（健康的大底）起票経過");
    expect(allChart).not.toContain("🌱 マージ正常底（初回提出者のみ）起票経過");
    expect(ftChart).toContain("🌱 マージ正常底（初回提出者のみ）起票経過");
    expect(ftChart).not.toContain("⚓ マージ正常底（健康的大底）起票経過");
  });

  test("統合時系列チャートは疎な履歴（別日 1 件ずつ／片方のみ描画可能）でも空トグルを出さず描画可能な SVG を表示する", () => {
    const t1 = Date.parse("2026-11-18T00:00:00Z");
    const t2 = Date.parse("2026-11-19T00:00:00Z");

    // ケース 1: 進捗 CSV なし＋全体と初回が別日に 1 件ずつ -> 統合すれば 2 時点で描画可能
    const combinedHtml = generateDashboardHtml({
      progress: null,
      depths: null,
      csvRows: [],
      healthyFrontierSamples: [{ timestampMs: t1, pr: 430000, createdMs: t1 - 50 * DAY_MS }],
      firstTimerFrontierSamples: [{ timestampMs: t2, pr: 435000, createdMs: t2 - 40 * DAY_MS }],
    });
    expect(combinedHtml).not.toContain('data-chart-filter="all"');
    const combinedSection = combinedHtml
      .split("<section data-chart-section>")[1]
      .split("</section>")[0];
    expect(combinedSection).toContain("<svg ");
    expect(combinedSection).toContain("⚓ マージ正常底（健康的大底）起票経過");
    expect(combinedSection).toContain("🌱 マージ正常底（初回提出者のみ）起票経過");

    // ケース 2: 進捗 CSV なし＋初回のみ 2 時点（描画可）、全体は 1 時点（描画不可）
    const singleSideHtml = generateDashboardHtml({
      progress: null,
      depths: null,
      csvRows: [],
      healthyFrontierSamples: [{ timestampMs: t1, pr: 430000, createdMs: t1 - 50 * DAY_MS }],
      firstTimerFrontierSamples: [
        { timestampMs: t1, pr: 435000, createdMs: t1 - 40 * DAY_MS },
        { timestampMs: t2, pr: 436000, createdMs: t2 - 39 * DAY_MS },
      ],
    });
    expect(singleSideHtml).not.toContain('data-chart-filter="all"');
    const singleSideSection = singleSideHtml
      .split("<section data-chart-section>")[1]
      .split("</section>")[0];
    expect(singleSideSection).toContain("<svg ");
    expect(singleSideSection).toContain("🌱 マージ正常底（初回提出者のみ）起票経過");
  });

  test("統合時系列チャートは期間ウィンドウ切替（7d/14d/all）と右軸スパイク保護（クランプ＋PR番号ツールチップ）を描画する", () => {
    const latestMs = Date.parse("2026-12-09T04:00:00Z");
    const healthyFrontierSamples = [
      // 18 日前（全期間のみに含まれる）
      { timestampMs: latestMs - 18 * DAY_MS, pr: 420001, createdMs: latestMs - 78 * DAY_MS },
      // 10 日前（14d / all に含まれる）
      { timestampMs: latestMs - 10 * DAY_MS, pr: 425001, createdMs: latestMs - 70 * DAY_MS },
      // 直近 7 日内の通常点（5 点以上）＋単発スパイク 1 点（#401162・149.8 日）
      ...[6, 5, 4, 3, 2, 1].map((daysAgo, i) => ({
        timestampMs: latestMs - daysAgo * DAY_MS,
        pr: 430000 + i,
        createdMs: latestMs - (daysAgo + 60) * DAY_MS,
      })),
      {
        timestampMs: latestMs - 0.5 * DAY_MS,
        pr: 401162,
        createdMs: latestMs - (0.5 + 149.8) * DAY_MS,
      },
      {
        timestampMs: latestMs,
        pr: 431000,
        createdMs: latestMs - 61 * DAY_MS,
      },
    ];
    const firstTimerFrontierSamples = healthyFrontierSamples.map((s) => ({
      ...s,
      pr: s.pr === 401162 ? 401162 : s.pr + 1000,
    }));

    const html = generateDashboardHtml({
      progress: null,
      depths: null,
      csvRows: [],
      healthyFrontierSamples,
      firstTimerFrontierSamples,
    });

    expect(html).toContain('data-chart-window="7d"');
    expect(html).toContain('data-chart-window="14d"');
    expect(html).toContain('data-chart-window="all"');
    // デフォルトは 7d がアクティブ
    expect(html).toContain('data-chart-window="7d" aria-pressed="true"');
    expect(html).toContain('data-chart-window="14d" aria-pressed="false"');

    const allPopSection = html
      .split('data-chart-view="all"')[1]
      .split('data-chart-view="first-timer"')[0];
    const view7d = allPopSection
      .split('data-chart-window-view="7d"')[1]
      .split('data-chart-window-view="14d"')[0];
    const viewAll = allPopSection.split('data-chart-window-view="all"')[1];

    // 7d ビューには 18 日前の PR #420001 が入らず、all ビューには含まれる
    expect(view7d).not.toContain("PR #420001");
    expect(viewAll).toContain("PR #420001");
    // スパイク点 #401162 が上端クランプされ、実測値と PR 番号がツールチップに残る
    expect(view7d).toContain('data-clamped="true"');
    expect(view7d).toContain("149.8 日 (PR #401162) [上限超過]");
  });

  test("直近 7 日内に観測が 2 点未満の疎な履歴では、描画可能な最短期間（all）へ自動で初期選択フォールバックする", () => {
    const latestMs = Date.parse("2026-12-09T04:00:00Z");
    const html = generateDashboardHtml({
      progress: null,
      depths: null,
      csvRows: [],
      healthyFrontierSamples: [
        { timestampMs: latestMs - 20 * DAY_MS, pr: 420001, createdMs: latestMs - 80 * DAY_MS },
        { timestampMs: latestMs, pr: 430001, createdMs: latestMs - 60 * DAY_MS },
      ],
      firstTimerFrontierSamples: [],
    });

    expect(html).toContain('data-chart-window="7d" aria-pressed="false"');
    expect(html).toContain('data-chart-window="all" aria-pressed="true"');
    expect(html).toContain('<div data-chart-window-view="all"><div class="card chart-card"');
  });

  test("マージ前線の初回提出者ビューは全体窓（30日）外・初回提出者窓（90日）内の採用例を FirstTimerSamples から描画し 0 件表示にならない", () => {
    const now = new Date("2026-11-20T00:00:00Z");
    const merged45DaysAgo = "2026-10-06T00:00:00Z";
    const created80DaysAgo = "2026-09-01T00:00:00Z";
    const partitioned = partitionSamplesByWindow({
      samples: [
        {
          number: 445566,
          title: "New package: OlderWindow.FirstTimer version 1.0",
          createdAt: created80DaysAgo,
          latestCommittedDate: created80DaysAgo,
          commitCount: 1,
          readyAt: created80DaysAgo,
          mergedAt: merged45DaysAgo,
          totalDays: 35,
          turnDays: 35,
          days: 35,
          author: "ft-45d",
          isFirstTimer: true,
        },
      ],
      skippedCandidates: [],
      now,
      lookbackDays: 30,
      firstTimerLookbackDays: 90,
    });
    const overallStats = calculateProgressStats(
      partitioned.overallSamples,
      partitioned.overallSkippedCount,
    );
    const ftStats = calculateProgressStats(partitioned.firstTimerSamples);
    const progress = createProgressSnapshot({
      now,
      repository: "microsoft/winget-pkgs",
      targetPr: 464302,
      prTitle: "Target",
      prUrl: "https://github.com/microsoft/winget-pkgs/pull/464302",
      prState: "OPEN",
      frontNumber: 430000,
      frontCreatedAt: "2026-09-01 09:00",
      activeAhead: 100,
      totalAhead: 120,
      behind: 10,
      queueDistribution: emptyQueueDistribution,
      totalLifetimeDays: 20,
      turnLatencyDays: 20,
      waitDays: 20,
      commitCount: 1,
      stats: overallStats,
      lookbackDays: 30,
      skippedCount: partitioned.overallSkippedCount,
      rivals: [],
      samples: partitioned.overallSamples,
      targetCreatedAt: new Date("2026-10-31T00:00:00Z"),
      targetReadyAt: new Date("2026-10-31T00:00:00Z"),
      firstTimerStats: ftStats,
      firstTimerSampleCount: partitioned.firstTimerSamples.length,
      firstTimerSamples: partitioned.firstTimerSamples,
      firstTimerLookbackDays: 90,
    });

    expect(progress.Samples).toEqual([]);
    expect(progress.FirstTimerSampleCount).toBe(1);
    expect(progress.FirstTimerSamples?.map((s) => s.Number)).toEqual([445566]);

    const html = generateDashboardHtml({ progress, depths: null, csvRows: [] });
    const mergeFrontSection = html
      .split("🚀 マージ前線（直近マージ実績・早ければ）")[1]
      .split("⚓ マージ正常底（健康的大底・遅くとも）")[0];
    const mergeFrontFt = mergeFrontSection.split('data-matrix-view="first-timer"')[1];

    expect(mergeFrontFt).toContain("#445566");
    expect(mergeFrontFt).toContain("直近 1 件表示（過去 90 日・採用 1 件）");
    expect(mergeFrontFt).toContain("通算中央値: 35 日");
    expect(mergeFrontFt).toContain("直近サンプル起票中央値: 2026-09-01 09:00");
    expect(mergeFrontFt).not.toContain("該当 0 件（過去 90 日）");

    // 旧スナップショット（FirstTimerSamples 未記録）でも採用件数 > 0 なら「該当 0 件」と矛盾表示しない
    const legacyProgress = { ...progress, FirstTimerSamples: undefined };
    const legacyHtml = generateDashboardHtml({
      progress: legacyProgress,
      depths: null,
      csvRows: [],
    });
    const legacyFt = legacyHtml
      .split("🚀 マージ前線（直近マージ実績・早ければ）")[1]
      .split("⚓ マージ正常底（健康的大底・遅くとも）")[0]
      .split('data-matrix-view="first-timer"')[1];
    expect(legacyFt).toContain("過去 90 日・採用 1 件（一覧未保存）");
    expect(legacyFt).not.toContain("該当 0 件（過去 90 日）");

    // 旧スナップショットで初回提出者窓（30日）が全体窓（90日）より短い場合、45日前の PR を期間外として除外し矛盾表示しない
    const shorterFtWindowLegacyHtml = generateDashboardHtml({
      progress: {
        Timestamp: now.toISOString(),
        LookbackDays: 90,
        FirstTimerLookbackDays: 30,
        SampleCount: 1,
        FirstTimerSampleCount: 0,
        TotalMedianDays: 35,
        FirstTimerMedianDays: null,
        Samples: [
          {
            Number: 445566,
            Title: "New package: OlderWindow.FirstTimer version 1.0",
            Relation: "older",
            CommitCount: 1,
            CreatedAt: created80DaysAgo,
            LatestCommittedDate: created80DaysAgo,
            ReadyAt: created80DaysAgo,
            MergedAt: merged45DaysAgo,
            TotalDays: 35,
            TurnDays: 35,
            ReadyDays: 35,
            Author: "ft-45d",
            IsFirstTimer: true,
          },
        ],
      },
      depths: null,
      csvRows: [],
    });
    const shorterFtView = shorterFtWindowLegacyHtml
      .split("🚀 マージ前線（直近マージ実績・早ければ）")[1]
      .split("⚓ マージ正常底（健康的大底・遅くとも）")[0]
      .split('data-matrix-view="first-timer"')[1];
    expect(shorterFtView).toContain("該当 0 件（過去 30 日）");
    expect(shorterFtView).not.toContain("#445566");
    expect(shorterFtView).not.toContain("直近サンプル起票中央値:");
  });

  test("renderIntegratedForecastHero は TotalMedianDays 未算出でも最新マージサンプルがあればフォールバック表示する", () => {
    const band = calculateForecastBand(
      buildForecastBandSource({ progress: null, depths: null, history: [] }),
    );
    const html = renderIntegratedForecastHero({
      targetPrNum: 464302,
      repo: "microsoft/winget-pkgs",
      progress: {
        LookbackDays: 30,
        SampleCount: 1,
        TotalMedianDays: null,
        Samples: [
          {
            Number: 449999,
            Title: "New package: Fallback.App version 1.0",
            Relation: "older",
            CommitCount: 1,
            CreatedAt: "2026-10-01T00:00:00Z",
            LatestCommittedDate: "2026-10-01T00:00:00Z",
            ReadyAt: "2026-10-01T01:00:00Z",
            MergedAt: "2026-11-18T00:00:00Z",
            TotalDays: 48.0,
            TurnDays: 48.0,
            ReadyDays: 47.9,
          },
        ],
      },
      band,
      timelineSvg: null,
      frontAdvance: { today: null, weeklyDaysPerDay: null },
    });
    expect(html).toContain("#449999");
    expect(html).toContain("最新マージ（所要 48.0 日 / 採用 1 件）");
  });

  test("Issue #206: ヒーローの非対称性対比・主要 4 KPI・後続 PR のトリアージ構造統合・待ち件数分布の上部アコーディオン配置を描画する", () => {
    const html = generateDashboardHtml({
      progress: {
        Timestamp: "2026-12-12T00:00:00Z",
        TimestampJst: "2026-12-12 09:00:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: 464302,
        PrTitle: "Test",
        FrontNumber: 450132,
        FrontCreatedAt: "2026-10-10 21:51",
        ActiveAhead: 900,
        TotalAhead: 1362,
        Behind: 4123,
        WaitDays: 13.04,
        TotalLifetimeDays: 44.1,
        TurnLatencyDays: 13.04,
        QueueDistribution: {
          BaseCreatedAt: "2026-10-28T21:47:38Z",
          FrontNumber: 450132,
          FrontCreatedAt: "2026-10-10T12:51:00Z",
          UnhealthyOlderThanFront: 90,
          Days: [
            { Date: "2026-10-06", Healthy: 0, Unhealthy: 90 },
            { Date: "2026-10-10", Healthy: 600, Unhealthy: 30 },
            { Date: "2026-10-29", Healthy: 618, Unhealthy: 24 },
          ],
        },
      },
      depths: {
        DepthsVersion: 9,
        Timestamp: "2026-12-12T00:00:00Z",
        TargetPr: {
          Number: 464302,
          Title: "Test",
          Url: "https://github.com/microsoft/winget-pkgs/pull/464302",
          CreatedAt: "2026-10-28T21:47:38Z",
          CreatedAtJst: "2026-10-29 06:47",
          UpdatedAt: "2026-12-12T00:00:00Z",
        },
        HealthyBottom: [
          {
            PR: "#450132",
            Number: 450132,
            作成日時: "2026-10-10 21:51",
            更新日時: "2026-10-10 22:00",
            CreatedAt: "2026-10-10T12:51:00Z",
            UpdatedAt: "2026-10-10T13:00:00Z",
            タイトル: "Front PR",
            Title: "Front PR",
            Url: "https://github.com/microsoft/winget-pkgs/pull/450132",
          },
        ],
      },
      csvRows: [
        {
          Timestamp: "2026-12-05 09:00:00",
          TargetPr: 464302,
          FrontNumber: 448000,
          FrontCreatedAt: "2026-10-06 21:51",
          ActiveAhead: 1000,
          TotalAhead: 1494,
          Behind: 4000,
          TotalLifetimeDays: 37.1,
          TurnLatencyDays: 6.04,
          WaitDays: 6.04,
          CommitCount: 1,
          QueueBasis: QUEUE_BASIS,
          MergedOlder: 100,
          ClosedOlder: 20,
        },
        {
          Timestamp: "2026-12-12 09:00:00",
          TargetPr: 464302,
          FrontNumber: 450132,
          FrontCreatedAt: "2026-10-10 21:51",
          ActiveAhead: 900,
          TotalAhead: 1362,
          Behind: 4123,
          TotalLifetimeDays: 44.1,
          TurnLatencyDays: 13.04,
          WaitDays: 13.04,
          CommitCount: 1,
          QueueBasis: QUEUE_BASIS,
          MergedOlder: 211,
          ClosedOlder: 35,
        },
      ],
    });

    // 1. ヒーロー全体レンジ内の非対称性対比
    expect(html).toContain('class="hero-asymmetry"');
    expect(html).toContain("時間距離ベース（1.0 日分/日換算）:");
    expect(html).toContain("件数消化ベース（1,362 件 ÷ 18.9 件/日）:");

    // 2. 主要 KPI グリッドは 4 枚構成で「後続の準備完了 PR」カードを含まない
    const kpiSection = html
      .split('<div class="grid kpi-grid">')[1]
      .split('<section class="queue-dist-section">')[0];
    expect(kpiSection.match(/<div class="card">/g)).toHaveLength(4);
    expect(kpiSection).not.toContain("後続の準備完了 PR");

    // 3. 「後続の準備完了 PR」と前回比バッジがトリアージキュー構造へ統合されている
    const triageSection = html.split("📊 トリアージキュー構造")[1].split("直前のライバル PR")[0];
    expect(triageSection).toContain("後続の準備完了 PR");
    expect(triageSection).toContain("4,123");
    expect(triageSection).toContain("+123");

    // 4. DOM 順序: ヒーロー・KPI → 起票日ごとの待ち件数分布（アコーディオン） → 待ち件数推移チャート
    const kpiIdx = html.indexOf('<div class="grid kpi-grid">');
    const distIdx = html.indexOf("🧱 起票日ごとの待ち件数分布");
    const chartIdx = html.indexOf('<div class="dashboard-split dashboard-split--chart-exit">');
    expect(kpiIdx).toBeGreaterThan(-1);
    expect(distIdx).toBeGreaterThan(kpiIdx);
    expect(chartIdx).toBeGreaterThan(distIdx);
  });

  test("ヒーローの非対称性対比は、30 分後の正常底を「1 日未満」とし、過去到達時は「到達済み」、停滞時は停滞表示にする", () => {
    const nowMs = Date.parse("2026-12-12T00:00:00Z");
    const shortBand = calculateForecastBand(
      buildForecastBandSource({
        progress: {
          Timestamp: new Date(nowMs).toISOString(),
          TargetPr: 464302,
          FrontNumber: 464300,
          FrontCreatedAt: "2026-10-29 06:17",
          TotalAhead: 1,
        },
        depths: {
          DepthsVersion: 9,
          Timestamp: new Date(nowMs).toISOString(),
          TargetPr: {
            Number: 464302,
            Title: "Target",
            Url: "https://github.com/o/r/pull/464302",
            CreatedAt: "2026-10-28T21:47:00Z",
            CreatedAtJst: "2026-10-29 06:47",
            UpdatedAt: new Date(nowMs).toISOString(),
          },
          HealthyBottom: [
            {
              PR: "#464300",
              Number: 464300,
              作成日時: "2026-10-29 06:17",
              更新日時: "2026-10-29 06:20",
              CreatedAt: "2026-10-28T21:17:00Z",
              UpdatedAt: "2026-10-28T21:20:00Z",
              タイトル: "Front",
              Title: "Front",
              Url: "https://github.com/o/r/pull/464300",
            },
          ],
        },
        history: [],
      }),
    );

    const shortHtml = renderIntegratedForecastHero({
      targetPrNum: 464302,
      repo: "o/r",
      progress: { TotalAhead: 1 },
      band: shortBand,
      timelineSvg: null,
      frontAdvance: { today: null, weeklyDaysPerDay: null },
      metrics: {
        latestDelta: {
          activeAheadDelta: null,
          totalAheadDelta: null,
          frontNumberDelta: null,
          behindDelta: null,
          waitDaysDelta: null,
        },
        velocity: {
          velocityPerDay: -2,
          velocityPerHour: -0.08,
          etaDays: null,
          etaDateJst: null,
          sampleHours: 24,
          consumedCount: -2,
        },
        calendarGap: { gapDays: 0, frontCreatedAt: null, targetCreatedAt: null },
        historyWithDeltas: [],
      },
    });
    expect(shortHtml).toContain(
      "時間距離ベース（1.0 日分/日換算）: <strong>1 日未満 → 12/12</strong>",
    );
    expect(shortHtml).not.toContain("時間距離ベース（1.0 日分/日換算）: <strong>到達済み");
    expect(shortHtml).toContain("件数消化ベース: —（停滞・後退中）");

    // すでに通過済み（dateMs <= nowMs）の場合は「到達済み」
    const reachedBand = {
      ...shortBand,
      bottom: shortBand.bottom ? { ...shortBand.bottom, dateMs: nowMs, etaDays: 0 } : null,
    };
    const reachedHtml = renderIntegratedForecastHero({
      targetPrNum: 464302,
      repo: "o/r",
      progress: { TotalAhead: 0 },
      band: reachedBand,
      timelineSvg: null,
      frontAdvance: { today: null, weeklyDaysPerDay: null },
      metrics: {
        latestDelta: {
          activeAheadDelta: null,
          totalAheadDelta: null,
          frontNumberDelta: null,
          behindDelta: null,
          waitDaysDelta: null,
        },
        velocity: {
          velocityPerDay: null,
          velocityPerHour: null,
          etaDays: null,
          etaDateJst: null,
          sampleHours: 0,
          consumedCount: 0,
        },
        calendarGap: { gapDays: 0, frontCreatedAt: null, targetCreatedAt: null },
        historyWithDeltas: [],
      },
    });
    expect(reachedHtml).toContain(
      "時間距離ベース（1.0 日分/日換算）: <strong>到達済み → 12/12</strong>",
    );

    // band.bottom が無い場合は calendarGap にフォールバックする
    const fallbackHtml = renderIntegratedForecastHero({
      targetPrNum: 464302,
      repo: "o/r",
      progress: { TotalAhead: 10 },
      band: { ...shortBand, bottom: null },
      timelineSvg: null,
      frontAdvance: { today: null, weeklyDaysPerDay: null },
      metrics: {
        latestDelta: {
          activeAheadDelta: null,
          totalAheadDelta: null,
          frontNumberDelta: null,
          behindDelta: null,
          waitDaysDelta: null,
        },
        velocity: {
          velocityPerDay: null,
          velocityPerHour: null,
          etaDays: null,
          etaDateJst: null,
          sampleHours: 0,
          consumedCount: 0,
        },
        calendarGap: { gapDays: 18.4, frontCreatedAt: null, targetCreatedAt: null },
        historyWithDeltas: [],
      },
    });
    expect(fallbackHtml).toContain(
      "時間距離ベース（1.0 日分/日換算）: <strong>差 18.4 日</strong>",
    );
  });

  test("scripts/pages/sections 分割モジュールの直接エクスポートと互換 re-export が同一参照・同一出力である", () => {
    expect(renderWaitlineMatrixSectionCompat).toBe(renderWaitlineMatrixSection);
    expect(formatCreatedToMergedRangeCompat).toBe(formatCreatedToMergedRange);
    expect(formatSamplePackageNameCompat).toBe(formatSamplePackageName);
    expect(summarizeRecentSamplesPaceCompat).toBe(summarizeRecentSamplesPace);
    expect(renderFirstTimerFastestRankingSectionCompat).toBe(renderFirstTimerFastestRankingSection);
    expect(renderSamplesSectionCompat).toBe(renderSamplesSection);
    expect(typeof renderBoundaryTableSection).toBe("function");
    expect(typeof renderExitBreakdownSection).toBe("function");
    expect(typeof renderRecentHistorySection).toBe("function");
    expect(typeof renderStatCard).toBe("function");
    expect(typeof renderFirstTimerCohortBlock).toBe("function");
    expect(typeof renderDurationStatsSection).toBe("function");
    expect(typeof renderOvertakeSection).toBe("function");
    expect(typeof renderRivalsSection).toBe("function");
  });

  test("generateDashboardHtml は全提出者・初動前線 P50 を分布アンカーへ連携し、欠落時は FirstReviewFrontier へフォールバックする", () => {
    const baseProgress = {
      Timestamp: "2026-12-22T00:00:00Z", // 2026-12-22 09:00 JST
      TimestampJst: "2026-12-22(火) 09:00",
      Repository: "microsoft/winget-pkgs",
      TargetPr: null,
      FrontNumber: 438131,
      FrontCreatedAt: "2026-09-21(月) 01:52",
      TotalAhead: 120,
      HealthyOpenCount: 101,
      LookbackDays: 30,
      QueueDistribution: {
        BaseCreatedAt: "2026-12-22T00:00:00Z",
        FrontNumber: 438131,
        FrontCreatedAt: "2026-09-20T16:52:00Z",
        UnhealthyOlderThanFront: 0,
        Days: [
          { Date: "2026-09-21", Healthy: 1, Unhealthy: 0 },
          { Date: "2026-11-01", Healthy: 50, Unhealthy: 10 },
          { Date: "2026-12-22", Healthy: 50, Unhealthy: 9 },
        ],
      },
    };

    const allAuthorsHtml = generateDashboardHtml({
      progress: baseProgress,
      depths: {
        DepthsVersion: 9,
        Timestamp: "2026-12-22T00:00:00Z",
        TimestampJst: "2026-12-22 09:00:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        HealthyBottom: [],
        AbsoluteBottom: [],
        ExpressLane: [],
        AllAuthorsFirstReviewFrontier: {
          Mode: "cohort-median-7d",
          WindowDays: 7,
          CohortCount: 120,
          OpenCount: 80,
          MergedCount: 40,
          MedianCreatedAt: "2026-11-01T04:30:00Z", // 2026-11-01 13:30 JST
          LagDays: 50.8,
        },
        FirstReviewFrontier: {
          Mode: "cohort-median-7d",
          WindowDays: 7,
          CohortCount: 60,
          OpenCount: 40,
          MergedCount: 20,
          MedianCreatedAt: "2026-10-30T03:00:00Z", // 2026-10-30 12:00 JST
          LagDays: 52.9,
        },
      },
      csvRows: [],
    });

    // AllAuthorsFirstReviewFrontier（2026-11-01）が優先され、09-21 古株 1 件は「より古い」に分離される
    // 2026-11-01 00:00 JST 〜 2026-12-22 09:00 JST = 51.375 日、健康 100 件 -> 1.9 件/日
    expect(allAuthorsHtml).toContain(
      "初動前線〜観測時点の平均壁の厚み: <strong>約 1.9 件/日</strong>",
    );
    expect(allAuthorsHtml).toContain("初動前線以降（2026-11-01〜）");
    expect(allAuthorsHtml).toContain("初動前線より古い: 健康 <strong>1</strong> 件");

    // AllAuthorsFirstReviewFrontier が無い旧スナップショットでは FirstReviewFrontier（2026-10-30）を
    // 「初動前線（初回提出者）」として明示区別して使う
    const legacyHtml = generateDashboardHtml({
      progress: baseProgress,
      depths: {
        DepthsVersion: 4,
        Timestamp: "2026-12-22T00:00:00Z",
        TimestampJst: "2026-12-22 09:00:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        HealthyBottom: [],
        AbsoluteBottom: [],
        ExpressLane: [],
        FirstReviewFrontier: {
          Mode: "cohort-median-7d",
          WindowDays: 7,
          CohortCount: 60,
          OpenCount: 40,
          MergedCount: 20,
          MedianCreatedAt: "2026-10-30T03:00:00Z",
          LagDays: 52.9,
        },
      },
      csvRows: [],
    });
    expect(legacyHtml).toContain("初動前線（初回提出者）〜観測時点の平均壁の厚み");
    expect(legacyHtml).toContain("初動前線（初回提出者）以降（2026-10-30〜）");

    // コホートが 5 件未満の極小初動前線はスキップし、健康 PR P95（2026-11-01）へフォールバックする
    const tinyCohortHtml = generateDashboardHtml({
      progress: baseProgress,
      depths: {
        DepthsVersion: 9,
        Timestamp: "2026-12-22T00:00:00Z",
        TimestampJst: "2026-12-22 09:00:00",
        Repository: "microsoft/winget-pkgs",
        TargetPr: null,
        HealthyBottom: [],
        AbsoluteBottom: [],
        ExpressLane: [],
        AllAuthorsFirstReviewFrontier: {
          Mode: "cohort-median-7d",
          WindowDays: 7,
          CohortCount: 2,
          OpenCount: 2,
          MergedCount: 0,
          MedianCreatedAt: "2026-09-21T03:00:00Z",
          LagDays: 91.9,
        },
      },
      csvRows: [],
    });
    expect(tinyCohortHtml).toContain("健康PR下端(P95)〜観測時点の平均壁の厚み");
    expect(tinyCohortHtml).toContain("健康PR下端(P95)以降（2026-11-01〜）");
  });
});
