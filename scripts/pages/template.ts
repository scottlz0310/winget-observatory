// チャート SVG 生成と各セクションを統合してダッシュボード HTML 全文を生成する純粋関数モジュール

import { DEFAULT_TARGET_PR } from "../../src/cli/args";
import { renderTimelineSvg } from "../../src/domain/chart";
import {
  calculateDashboardMetrics,
  formatDeltaBadge,
  parseTimestampToMs,
  selectComparableHistory,
} from "../../src/domain/dashboard";
import { calculateExitBreakdown } from "../../src/domain/exit-breakdown";
import { buildForecastBandSource, calculateForecastBand } from "../../src/domain/forecast-band";
import { DAY_MS, formatHumanDays } from "../../src/domain/formatters";
import {
  calculateFrontAdvance,
  extractFrontObservations,
  smoothHealthyFront,
} from "../../src/domain/frontier-smoothing";
import { calculateFrontierSpeed } from "../../src/domain/frontier-speed";
import {
  isFirstTimerFrontierSkewed,
  selectMainstreamFrontier,
} from "../../src/domain/intervention";
import { FIRST_REVIEW_MAINSTREAM_MODE } from "../../src/domain/mainstream-cohort";
import { resolveQueueAnchor } from "../../src/domain/queue-distribution";
import {
  calculateQueueFrontiers,
  initialFrontierObservation,
} from "../../src/domain/queue-frontiers";
import { resolveDashboardRepository } from "./dashboard-repository";
import { escapeHtml } from "./formatters";
import { PROJECT_INFO } from "./project-info";
import {
  renderBoundaryTableSection,
  renderExitBreakdownSection,
  renderRecentHistorySection,
} from "./sections/depths-and-history";
import { renderFooterSection } from "./sections/footer";
import {
  buildBandTimelineMarkers,
  renderGlobalQueueHero,
  renderIntegratedForecastHero,
  renderKpiGridSection,
  renderTriageFlowSection,
} from "./sections/hero-and-kpi";
import { renderPrLookupSection } from "./sections/pr-lookup";
import { renderQueueChartSection } from "./sections/queue-chart";
import { renderQueueDistributionSection } from "./sections/queue-distribution";
import {
  renderFirstTimerFastestRankingSection,
  renderSamplesSection,
} from "./sections/samples-and-ranking";
import {
  renderDurationStatsSection,
  renderOvertakeSection,
  renderRivalsSection,
} from "./sections/stats-and-samples";
import { renderWaitlineMatrixSection } from "./sections/waitline-matrix";
import { DASHBOARD_CSS } from "./styles";
import type { DashboardRenderInput } from "./types";

/** 観測データと履歴からダッシュボード HTML 全文を生成する純粋関数 */
export function generateDashboardHtml(input: DashboardRenderInput): string {
  const {
    progress,
    depths,
    csvRows,
    healthyFrontierSamples = [],
    firstTimerFrontierSamples = [],
    mainstreamFrontierSamples = [],
    initialFrontierHistory = [],
    frontierBackfill,
    firstTimerFastestRanking,
  } = input;

  const updatedJst = progress?.TimestampJst || depths?.TimestampJst || "未観測";
  const repo = resolveDashboardRepository(progress, depths);
  const isGlobalMode = progress?.TargetPr === null;
  const targetPrNum: number | null = isGlobalMode
    ? null
    : (progress?.TargetPr ?? depths?.TargetPr?.Number ?? DEFAULT_TARGET_PR);
  const targetTitle = isGlobalMode ? "" : progress?.PrTitle || depths?.TargetPr?.Title || "";
  const targetUrl =
    targetPrNum !== null
      ? progress?.PrUrl || depths?.TargetPr?.Url || `https://github.com/${repo}/pull/${targetPrNum}`
      : `https://github.com/${repo}/pulls`;

  const targetCreatedAt = isGlobalMode
    ? undefined
    : depths?.TargetPr?.CreatedAtJst || depths?.TargetPr?.CreatedAt || undefined;
  const frontCreatedAt = progress?.FrontCreatedAt || undefined;
  const currentTotalAhead = Number(progress?.TotalAhead) || 0;

  const historyRecords = selectComparableHistory(csvRows, targetPrNum);
  const metrics = calculateDashboardMetrics(
    historyRecords,
    currentTotalAhead,
    frontCreatedAt,
    targetCreatedAt,
  );

  const totalAheadDeltaBadge = formatDeltaBadge(metrics.latestDelta.totalAheadDelta);
  const frontDeltaBadge = formatDeltaBadge(metrics.latestDelta.frontNumberDelta, {
    higherIsBetter: true,
    unit: "",
  });
  const behindDeltaBadge = formatDeltaBadge(metrics.latestDelta.behindDelta);

  const queueChartSectionHtml = renderQueueChartSection({
    historyRecords,
    healthyFrontierSamples,
    firstTimerFrontierSamples,
    mainstreamFrontierSamples,
    backfill: frontierBackfill,
    isGlobalMode,
  });

  const parsedTargetCreatedMs = isGlobalMode
    ? Number.NaN
    : depths?.TargetPr?.CreatedAt
      ? Date.parse(depths.TargetPr.CreatedAt)
      : depths?.TargetPr?.CreatedAtJst
        ? parseTimestampToMs(depths.TargetPr.CreatedAtJst)
        : Number.NaN;
  const targetCreatedMsForSamples = isGlobalMode
    ? null
    : !Number.isNaN(parsedTargetCreatedMs)
      ? parsedTargetCreatedMs
      : progress?.Timestamp && typeof progress.TotalLifetimeDays === "number"
        ? Date.parse(progress.Timestamp) - progress.TotalLifetimeDays * DAY_MS
        : null;
  const isLatestCohortEmpty =
    depths?.FirstReviewFrontier?.Mode === "cohort-median-7d" &&
    depths.FirstReviewFrontier.CohortCount === 0;
  const depthsForBand = isGlobalMode && depths ? { ...depths, TargetPr: null } : depths;
  const bandSnapshot = calculateForecastBand(
    buildForecastBandSource({
      progress,
      depths: depthsForBand,
      history: historyRecords,
      mainstreamFrontierSamples: isLatestCohortEmpty ? [] : mainstreamFrontierSamples,
      progressHistory: csvRows,
    }),
  );
  const timelineSvg = renderTimelineSvg({
    title: "統合処理バンドによる着地予想タイムライン",
    nowMs: bandSnapshot.nowMs,
    markers: buildBandTimelineMarkers(bandSnapshot),
    band: bandSnapshot.mainstream?.range,
    overallBand: bandSnapshot.overallRange ?? undefined,
  });

  const exitBreakdown = calculateExitBreakdown(historyRecords);
  const frontObservations = extractFrontObservations(csvRows);
  const frontAdvance = calculateFrontAdvance(frontObservations, bandSnapshot.nowMs);
  const smoothedFront = smoothHealthyFront(frontObservations, bandSnapshot.nowMs);
  const queueFrontiers = isGlobalMode
    ? calculateQueueFrontiers(progress, depths, initialFrontierHistory, csvRows)
    : undefined;
  const sameRepoDepths =
    depths && (!progress?.Repository || progress.Repository === depths.Repository) ? depths : null;
  const allAuthorsInitialObs =
    queueFrontiers?.initial ?? initialFrontierObservation(sameRepoDepths);
  const distributionInitialFrontierMs = allAuthorsInitialObs?.createdMs ?? null;
  const distributionInitialFrontierSampleCount = allAuthorsInitialObs?.sampleCount ?? null;
  const legacyFirstTimerFrontier =
    sameRepoDepths?.FirstReviewFrontier?.Mode === FIRST_REVIEW_MAINSTREAM_MODE &&
    !isFirstTimerFrontierSkewed(sameRepoDepths)
      ? sameRepoDepths.FirstReviewFrontier
      : null;
  const legacyFirstTimerFrontierMs = legacyFirstTimerFrontier?.MedianCreatedAt
    ? Date.parse(legacyFirstTimerFrontier.MedianCreatedAt)
    : Number.NaN;
  const distributionFirstTimerInitialFrontierMs = Number.isFinite(legacyFirstTimerFrontierMs)
    ? legacyFirstTimerFrontierMs
    : null;
  const distributionFirstTimerInitialFrontierSampleCount =
    legacyFirstTimerFrontier?.CohortCount ?? null;
  const frontierSpeed = calculateFrontierSpeed(progress, depths, initialFrontierHistory, csvRows);

  // 直近 10 件の推移（差分付き、新しい順）
  const recentHistoryWithDeltas = metrics.historyWithDeltas.slice(-10).reverse();

  const rawLookupFrontCreatedAt =
    progress?.QueueDistribution?.FrontCreatedAt ??
    sameRepoDepths?.HealthyBottom?.[0]?.CreatedAt ??
    null;
  const lookupFrontierAnchor = resolveQueueAnchor({
    initialFrontierMs: distributionInitialFrontierMs,
    initialFrontierSampleCount: distributionInitialFrontierSampleCount,
    firstTimerInitialFrontierMs: distributionFirstTimerInitialFrontierMs,
    firstTimerInitialFrontierSampleCount: distributionFirstTimerInitialFrontierSampleCount,
    days: progress?.QueueDistribution?.Days,
    smoothedFrontMs: smoothedFront?.createdMs ?? null,
    rawFrontCreatedAt: rawLookupFrontCreatedAt,
    preferFirstTimerFrontier: true,
  });

  const lookupMainstream = depths ? selectMainstreamFrontier(depths) : undefined;

  const lookupContext = {
    repo,
    observedAtIso: progress?.Timestamp ?? depths?.Timestamp ?? null,
    frontNumber: progress?.FrontNumber ?? depths?.HealthyBottom?.[0]?.Number ?? null,
    frontCreatedAtIso:
      progress?.QueueDistribution?.FrontCreatedAt ?? depths?.HealthyBottom?.[0]?.CreatedAt ?? null,
    smoothedFrontMs: smoothedFront?.createdMs ?? null,
    frontierAnchorIso: lookupFrontierAnchor
      ? new Date(lookupFrontierAnchor.createdMs).toISOString()
      : null,
    frontierAnchorKind: lookupFrontierAnchor?.kind ?? null,
    mainstreamMedianCreatedAtIso: lookupMainstream?.MedianCreatedAt ?? null,
    mainstreamLagDays: lookupMainstream?.LagDays ?? null,
    mainstreamCohortCount: lookupMainstream?.CohortCount ?? null,
    totalMedianDays: progress?.TotalMedianDays ?? null,
    totalP75Days: progress?.TotalP75Days ?? null,
    firstTimerMedianDays: progress?.FirstTimerMedianDays ?? null,
    firstTimerP75Days: progress?.FirstTimerP75Days ?? null,
    queueDistribution: progress?.QueueDistribution ?? null,
    pipelineFront: progress?.PipelineFront ?? null,
  };

  const heroSectionHtml = isGlobalMode
    ? renderGlobalQueueHero({
        repo,
        progress,
        band: bandSnapshot,
        queueFrontiers,
        frontierSpeed,
        totalAheadDeltaBadge,
      })
    : `<div class="dashboard-hero-split">
      ${renderIntegratedForecastHero({
        targetPrNum: targetPrNum ?? "全キュー",
        repo,
        progress,
        band: bandSnapshot,
        timelineSvg,
        frontAdvance,
        metrics,
      })}

      ${renderKpiGridSection({
        progress,
        repo,
        metrics,
        totalAheadDeltaBadge,
        frontDeltaBadge,
        exitBreakdown,
      })}
    </div>`;

  const chartAndExitHtml = isGlobalMode
    ? queueChartSectionHtml
    : `<div class="dashboard-split dashboard-split--chart-exit">
      ${queueChartSectionHtml}

      <section>${renderExitBreakdownSection(exitBreakdown)}</section>
    </div>`;

  const statsAndContextHtml = isGlobalMode
    ? `<section>${renderDurationStatsSection(progress, formatHumanDays)}</section>`
    : `<div class="dashboard-split dashboard-split--stats-context">
      <section>${renderDurationStatsSection(progress, formatHumanDays)}</section>

      <div class="dashboard-stack">
        ${renderOvertakeSection(progress)}

        ${renderTriageFlowSection({
          progress,
          repo,
          targetUrl,
          targetPrNum: targetPrNum ?? "全体",
          metrics,
          behindDeltaBadge,
        })}

        ${renderRivalsSection(progress)}
      </div>
    </div>`;

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Winget Observatory Dashboard</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%94%AD%3C/text%3E%3C/svg%3E">
  <style>
${DASHBOARD_CSS}
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>🔭 Winget Observatory Dashboard</h1>
      <div class="meta-bar">
        <span>観測対象: <a href="https://github.com/${escapeHtml(repo)}" target="_blank" class="badge">${escapeHtml(repo)}</a></span>
        ${
          targetPrNum !== null
            ? `<span>基準PR: <a href="${escapeHtml(targetUrl)}" target="_blank" class="badge">#${escapeHtml(targetPrNum)}</a> ${escapeHtml(targetTitle)}</span>`
            : `<span>観測モード: <span class="badge">全キュー観測</span></span>`
        }
        <span>最終観測 (JST): <strong>${escapeHtml(updatedJst)}</strong></span>
      </div>
    </header>

    ${renderPrLookupSection(lookupContext)}

    ${heroSectionHtml}

    ${renderQueueDistributionSection({
      distribution: progress?.QueueDistribution,
      smoothedFrontMs: smoothedFront?.createdMs ?? null,
      repo,
      targetPrNum,
      velocity: metrics.velocity,
      exitBreakdown,
      queueFrontiers,
      initialFrontierMs: distributionInitialFrontierMs,
      initialFrontierSampleCount: distributionInitialFrontierSampleCount,
      firstTimerInitialFrontierMs: distributionFirstTimerInitialFrontierMs,
      firstTimerInitialFrontierSampleCount: distributionFirstTimerInitialFrontierSampleCount,
    })}

    ${chartAndExitHtml}

    ${statsAndContextHtml}

    ${renderWaitlineMatrixSection(depths, progress, repo)}

    ${renderBoundaryTableSection(depths, { isGlobalMode })}

    ${renderRecentHistorySection(recentHistoryWithDeltas, repo, { isGlobalMode })}

    ${renderFirstTimerFastestRankingSection(firstTimerFastestRanking, repo)}

    ${renderSamplesSection(progress, repo, targetCreatedMsForSamples)}

    ${renderFooterSection(PROJECT_INFO)}
  </div>
</body>
</html>
`;
}
