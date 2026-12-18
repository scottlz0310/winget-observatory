// 統合処理バンドヒーローカード・KPI グリッド・トリアージフロー図の描画セクション

import { formatJstDate, formatMonthDay } from "../../../src/domain/formatters";
import type { QueueFrontiers } from "../../../src/domain/queue-frontiers";
import type { DashboardCalculatedMetrics } from "../../../src/models/dashboard";
import type { ExitBreakdownResult } from "../../../src/models/exit-breakdown";
import type { FirstReviewForecast } from "../../../src/models/forecast";
import type { ForecastBandSnapshot } from "../../../src/models/forecast-band";
import type { ForecastComparison, HypothesisId } from "../../../src/models/forecast-comparison";
import type { FrontAdvance } from "../../../src/models/frontier-smoothing";
import { escapeHtml, formatEtaDays, formatNumber, renderBadgeHtml } from "../formatters";
import type { DeltaBadge, LatestProgress } from "../types";
import { renderFrontAdvance, renderQueueFrontierPace, renderQueuePace } from "./pace";

const HYPOTHESIS_STYLE: Record<HypothesisId, { mark: string; color: string }> = {
  "rank-velocity": { mark: "①", color: "var(--primary)" },
  "creation-order": { mark: "②", color: "var(--success)" },
};

function formatTargetInterventionLabel(forecast: FirstReviewForecast): string {
  if (forecast.targetIntervention?.PrimaryBadge?.Label) {
    return forecast.targetIntervention.PrimaryBadge.Label;
  }
  return "介入あり";
}

function formatDateRange(startMs: number, endMs: number): string {
  return startMs === endMs
    ? escapeHtml(formatJstDate(startMs))
    : `${escapeHtml(formatJstDate(startMs))} 〜 ${escapeHtml(formatJstDate(endMs))}`;
}

function formatEtaRange(minDays: number, maxDays: number): string {
  return minDays === maxDays ? formatEtaDays(minDays) : `残り約 ${minDays} 〜 ${maxDays} 日`;
}

/** 統合処理バンドタイムライン SVG 用のマーカーデータを抽出する */
export function buildBandTimelineMarkers(
  band: ForecastBandSnapshot,
): Array<{ label: string; dateMs: number; color: string }> {
  const markers: Array<{ label: string; dateMs: number; color: string }> = [];
  if (band.front) {
    markers.push({
      label: `▼前線 ${formatMonthDay(band.front.dateMs)}`,
      dateMs: band.front.dateMs,
      color: "var(--success)",
    });
  }
  if (band.mainstream) {
    markers.push({
      label: `★本命 ${formatMonthDay(band.mainstream.medianDateMs)}`,
      dateMs: band.mainstream.medianDateMs,
      color: "var(--primary)",
    });
  }
  if (band.bottom) {
    markers.push({
      label: `▼正常底 ${formatMonthDay(band.bottom.dateMs)}`,
      dateMs: band.bottom.dateMs,
      color: "var(--warning)",
    });
  }
  return markers;
}

function renderTwoHypothesesTable(comparison: ForecastComparison): string {
  const rows = comparison.hypotheses
    .map((h) => {
      const bar =
        h.progressRatio === null
          ? ""
          : `<div class="progress-bar" role="img" aria-label="進捗 ${Math.round(h.progressRatio * 100)}%"><div style="width: ${Math.round(h.progressRatio * 100)}%;"></div></div>`;
      const estimates =
        h.estimates.length === 0
          ? `<span style="color: var(--text-muted);">予想できません</span>`
          : h.estimates
              .map(
                (e) =>
                  `<div style="margin-bottom: 0.4rem;"><span style="white-space: nowrap;"><strong>${escapeHtml(formatJstDate(e.dateMs))}</strong> <span style="color: var(--text-muted);">（${formatEtaDays(e.etaDays)}）</span></span><div class="card-subtext" style="margin-top: 0;">${escapeHtml(e.label)}</div></div>`,
              )
              .join("");
      return `
        <tr>
          <td><strong style="color: ${HYPOTHESIS_STYLE[h.id].color};">${escapeHtml(h.title)}</strong><div class="card-subtext">${escapeHtml(h.premise)}</div></td>
          <td>${escapeHtml(h.progressText)}${bar}${h.note ? `<div class="card-subtext">${escapeHtml(h.note)}</div>` : ""}</td>
          <td>${estimates}</td>
        </tr>`;
    })
    .join("");

  return `
    <div style="overflow-x: auto; margin-top: 0.75rem;">
      <table style="margin-bottom: 0;">
        <thead>
          <tr><th style="width: 30%;">仮説と前提</th><th>現在の進捗</th><th style="width: 30%;">予想日</th></tr>
        </thead>
        <tbody>${rows}
        </tbody>
      </table>
    </div>`;
}

function renderHeroStatusGrid(params: {
  progress: LatestProgress | null;
  band: ForecastBandSnapshot;
  repo: string;
  isGlobalMode?: boolean;
}): string {
  const { progress, band, repo, isGlobalMode = false } = params;
  const { firstReview } = band.snapshot;

  // 1. メンテナー作業前線（7日初回介入中央値）
  let mainstreamHeadHtml = `<span style="color: var(--text-muted);">データ不足</span>`;
  let mainstreamSubHtml = "直近 7 日間の初回介入コホート 0 件または未観測";
  if (firstReview.frontier) {
    mainstreamHeadHtml = `${escapeHtml(formatJstDate(firstReview.frontier.createdMs))} <span style="font-size: 0.85rem; font-weight: normal; color: var(--text-muted);">（経過 ${firstReview.lagDays ?? "-"} 日）</span>`;
    const cohortSummary = `7日初回介入 ${firstReview.frontier.cohortCount}件 [Open ${firstReview.frontier.openCount} / Merged ${firstReview.frontier.mergedCount}]`;
    if (isGlobalMode) {
      mainstreamSubHtml = `直近 7 日間の初回人間介入から算出 / ${cohortSummary}`;
    } else if (firstReview.status === "target-intervened") {
      mainstreamSubHtml = `到達済み（${escapeHtml(formatTargetInterventionLabel(firstReview))}） / ${cohortSummary}`;
    } else if (firstReview.status === "reached") {
      mainstreamSubHtml = `基準 PR の起票日ラインに到達済み / ${cohortSummary}`;
    } else if (firstReview.status === "steady" && firstReview.steadyDateMs !== null) {
      mainstreamSubHtml = `自PRと差 ${firstReview.gapDays} 日（定常 1.0 日/日換算: ${escapeHtml(formatJstDate(firstReview.steadyDateMs))}） / ${cohortSummary}`;
    } else {
      mainstreamSubHtml = `基準 PR の起票日時が不明 / ${cohortSummary}`;
    }
  } else if (!isGlobalMode && firstReview.status === "target-intervened") {
    mainstreamHeadHtml = `<span style="color: var(--success);">介入済み</span>`;
    mainstreamSubHtml = `${escapeHtml(formatTargetInterventionLabel(firstReview))}（主戦場ラインは未観測）`;
  }

  // 2. マージ前線（直近マージ実績・全体）
  const lookbackDays = progress?.LookbackDays ?? 30;
  const totalSampleCount = progress?.SampleCount ?? 0;
  const totalMedian = progress?.TotalMedianDays;
  const latestMerged = progress?.Samples?.[0];
  let mergeFrontHtml = `<span style="color: var(--text-muted);">-</span>`;
  let mergeFrontSubHtml = "直近マージ実績未観測";
  if (totalMedian !== undefined && totalMedian !== null) {
    mergeFrontHtml = `P50: ${escapeHtml(totalMedian)} <span style="font-size: 0.85rem; font-weight: normal;">日</span>`;
    if (latestMerged) {
      const createdMd = Number.isFinite(Date.parse(latestMerged.CreatedAt))
        ? formatMonthDay(Date.parse(latestMerged.CreatedAt))
        : "-";
      const mergedMd = Number.isFinite(Date.parse(latestMerged.MergedAt))
        ? formatMonthDay(Date.parse(latestMerged.MergedAt))
        : "-";
      mergeFrontSubHtml = `最新マージ: <a href="https://github.com/${escapeHtml(repo)}/pull/${escapeHtml(latestMerged.Number)}" target="_blank" rel="noopener noreferrer">#${escapeHtml(latestMerged.Number)}</a>（起票 ${escapeHtml(createdMd)} → ${escapeHtml(mergedMd)}・${latestMerged.TotalDays.toFixed(1)} 日） / 採用 ${escapeHtml(totalSampleCount)} 件`;
    } else {
      mergeFrontSubHtml = `過去 ${escapeHtml(lookbackDays)} 日間の採用 ${escapeHtml(totalSampleCount)} 件（全体・常連込み）`;
    }
  } else if (latestMerged) {
    const createdMd = Number.isFinite(Date.parse(latestMerged.CreatedAt))
      ? formatMonthDay(Date.parse(latestMerged.CreatedAt))
      : "-";
    mergeFrontHtml = `<a href="https://github.com/${escapeHtml(repo)}/pull/${escapeHtml(latestMerged.Number)}" target="_blank" rel="noopener noreferrer">#${escapeHtml(latestMerged.Number)}</a> ${escapeHtml(createdMd)}`;
    mergeFrontSubHtml = `最新マージ（所要 ${latestMerged.TotalDays.toFixed(1)} 日 / 採用 ${escapeHtml(totalSampleCount)} 件）`;
  }

  // 3. 作成順の待ち件数 / マージ正常底（健康的大底・全体）
  const healthyPr = band.snapshot.healthyBottomPr ?? progress?.FrontNumber ?? null;
  const healthyGap = band.snapshot.healthyBottomGapDays;
  const queueTitleHtml = isGlobalMode
    ? "⚓ 全オープン待ち件数 / マージ正常底（健康的大底・全体）"
    : "⚓ 作成順の待ち件数 / マージ正常底（健康的大底・全体）差";
  const queueSubHtml = isGlobalMode
    ? healthyPr
      ? `健康的大底: #${escapeHtml(healthyPr)}${progress?.FrontCreatedAt ? `（起票 ${escapeHtml(progress.FrontCreatedAt)}）` : ""}`
      : "健康的大底は未観測"
    : healthyGap !== null
      ? `マージ正常底（${healthyPr ? `#${escapeHtml(healthyPr)}` : "-"}）と差 ${healthyGap} 日`
      : "マージ正常底との日差は未算出";

  // 4. 初回提出者コホート実績サマリ
  const rawLifetime = progress?.TotalLifetimeDays ?? progress?.WaitDays ?? 0;
  const parsedLifetime = Number(rawLifetime);
  const currentLifetime = Number.isFinite(parsedLifetime) ? parsedLifetime : 0;
  const firstTimerDays = progress?.FirstTimerLookbackDays ?? progress?.LookbackDays ?? 90;
  const ftSampleCount = progress?.FirstTimerSampleCount ?? 0;
  const p50 = progress?.FirstTimerMedianDays;
  const p75 = progress?.FirstTimerP75Days;
  const ftCohortSubHtml = isGlobalMode
    ? "生涯マージ 1 件の初回提出者（手直し込み）"
    : `基準 PR 現在: ${escapeHtml(currentLifetime)} 日（生涯マージ1件・手直し込み）`;
  const turnLine =
    progress?.FirstTimerTurnMedianDays !== undefined && progress?.FirstTimerTurnMedianDays !== null
      ? `<div class="card-subtext">最終コミット後 (Turn): <strong>${progress.FirstTimerTurnMedianDays}</strong> 日${progress.FirstTimerTurnP75Days !== undefined && progress.FirstTimerTurnP75Days !== null ? ` / P75: <strong>${progress.FirstTimerTurnP75Days}</strong> 日` : ""}</div>`
      : "";

  return `
    <div class="hero-status-grid" aria-label="現在の処理帯ステータス">
      <div class="hero-status-item">
        <div style="font-size: 0.75rem; color: var(--text-muted);">👀 初動前線（主戦場ライン・初回提出者 7日介入中央値）</div>
        <div style="font-size: 1.05rem; font-weight: 700; margin-top: 0.15rem;">${mainstreamHeadHtml}</div>
        <div class="card-subtext">${mainstreamSubHtml}</div>
      </div>
      <div class="hero-status-item">
        <div style="font-size: 0.75rem; color: var(--text-muted);">${isGlobalMode ? "🚀 マージ実績（通算所要日数 P50・全体" : "🚀 マージ前線（直近マージ実績・全体"} ${escapeHtml(lookbackDays)} 日）</div>
        <div style="font-size: 1.05rem; font-weight: 700; margin-top: 0.15rem;">${mergeFrontHtml}</div>
        <div class="card-subtext">${mergeFrontSubHtml}</div>
      </div>
      <div class="hero-status-item">
        <div style="font-size: 0.75rem; color: var(--text-muted);">${queueTitleHtml}</div>
        <div style="font-size: 1.05rem; font-weight: 700; margin-top: 0.15rem;">${formatNumber(progress?.TotalAhead)} <span style="font-size: 0.85rem; font-weight: normal;">件</span></div>
        <div class="card-subtext">${escapeHtml(queueSubHtml)}</div>
      </div>
      <div class="hero-status-item">
        <div style="font-size: 0.75rem; color: var(--text-muted);">🌱 初回提出者コホート実績（過去 ${escapeHtml(firstTimerDays)} 日・${escapeHtml(ftSampleCount)} 件）</div>
        <div style="font-size: 1.05rem; font-weight: 700; margin-top: 0.15rem;">P50: ${p50 ?? "-"} 日 / P75: ${p75 ?? "-"} 日</div>
        <div class="card-subtext">${ftCohortSubHtml}</div>
        ${turnLine}
      </div>
    </div>`;
}

function renderAsymmetryComparison(params: {
  band: ForecastBandSnapshot;
  metrics?: DashboardCalculatedMetrics;
  currentTotalAhead: number;
}): string {
  const { band, metrics, currentTotalAhead } = params;
  if (!metrics && !band.bottom) return "";

  let timeDistanceHtml = "時間距離ベース（1.0 日分/日換算）: —";
  if (band.bottom) {
    const bottomMd = escapeHtml(formatMonthDay(band.bottom.dateMs));
    const isReached =
      Number.isFinite(band.nowMs) && Number.isFinite(band.bottom.dateMs)
        ? band.bottom.dateMs <= band.nowMs
        : band.bottom.etaDays <= 0;
    const etaPart = isReached
      ? `到達済み → ${bottomMd}`
      : band.bottom.etaDays <= 0
        ? `1 日未満 → ${bottomMd}`
        : `約 ${band.bottom.etaDays} 日 → ${bottomMd}`;
    timeDistanceHtml = `時間距離ベース（1.0 日分/日換算）: <strong>${etaPart}</strong>`;
  } else if (metrics?.calendarGap.gapDays !== null && metrics?.calendarGap.gapDays !== undefined) {
    timeDistanceHtml = `時間距離ベース（1.0 日分/日換算）: <strong>差 ${metrics.calendarGap.gapDays} 日</strong>`;
  }

  let paceHtml = "件数消化ベース: —";
  const velocity = metrics?.velocity;
  if (velocity && velocity.velocityPerDay !== null) {
    if (velocity.velocityPerDay <= 0) {
      paceHtml = "件数消化ベース: —（停滞・後退中）";
    } else if (velocity.etaDays !== null) {
      const etaDateMd = velocity.etaDateJst
        ? escapeHtml(formatMonthDay(Date.parse(`${velocity.etaDateJst}T00:00:00+09:00`)))
        : null;
      paceHtml = `件数消化ベース（${formatNumber(currentTotalAhead)} 件 ÷ ${velocity.velocityPerDay} 件/日）: <strong>約 ${velocity.etaDays} 日${etaDateMd ? ` → ${etaDateMd}` : ""}</strong>`;
    }
  }

  return `<div class="hero-asymmetry" aria-label="時間距離と件数消化の非対称性">
            <div class="hero-asymmetry-row">${timeDistanceHtml}</div>
            <div class="hero-asymmetry-row">${paceHtml}</div>
          </div>`;
}

/**
 * ページ最上部に置く「統合処理バンド」ヒーローカード
 * 本命中央値予想・全体レンジ（前線〜大底）・タイムライン SVG・現在の処理帯スナップショットを 1 枚に統合表示する
 */
export function renderIntegratedForecastHero(params: {
  targetPrNum: number | string;
  repo: string;
  progress: LatestProgress | null;
  band: ForecastBandSnapshot;
  timelineSvg: string | null;
  frontAdvance: FrontAdvance;
  metrics?: DashboardCalculatedMetrics;
}): string {
  const { targetPrNum, repo, progress, band, timelineSvg, frontAdvance, metrics } = params;
  const { front, mainstream, bottom, overallRange, comparison } = band;
  const { firstReview } = band.snapshot;

  let statusBadgeLabel = "算出待ち / データ不足";
  let statusBadgeStyle = "background: var(--code-bg); color: var(--text-muted);";
  if (firstReview.status === "target-intervened") {
    statusBadgeLabel = `基準PR介入済み（${formatTargetInterventionLabel(firstReview)}）`;
    statusBadgeStyle = "background: #dcfce7; color: #15803d;";
  } else if (firstReview.status === "reached") {
    statusBadgeLabel = "主戦場ライン到達済み";
    statusBadgeStyle = "background: #dcfce7; color: #15803d;";
  } else if (mainstream) {
    statusBadgeLabel = "統合処理バンド（定常＋実績）";
    statusBadgeStyle = "background: var(--primary-light); color: var(--primary);";
  }

  const mainstreamHeadline = mainstream
    ? formatDateRange(mainstream.range.startMs, mainstream.range.endMs)
    : `<span style="color: var(--text-muted);">予想できません</span>`;
  const mainstreamEta = mainstream
    ? formatEtaRange(mainstream.range.minDays, mainstream.range.maxDays)
    : "本命バンド算出に必要な観測データが不足しています";
  const mainstreamSub = mainstream
    ? `代表中央値: <strong>${escapeHtml(formatJstDate(mainstream.medianDateMs))}</strong>（${formatEtaDays(mainstream.medianEtaDays)}） / 採用指標 ${mainstream.estimates.length} 件`
    : "通常は全体P50・初回P75・順位消化・主戦場定常換算から算出します";

  const overallHeadline = overallRange
    ? `${escapeHtml(formatMonthDay(overallRange.startMs))}（最短） 〜 ${escapeHtml(formatMonthDay(overallRange.endMs))}（最長）`
    : `<span style="color: var(--text-muted);">-</span>`;
  const overallEta = overallRange
    ? formatEtaRange(overallRange.minDays, overallRange.maxDays)
    : "観測データ不足";
  const frontSummaryText = front
    ? `前線: ${escapeHtml(formatMonthDay(front.dateMs))}（${formatEtaDays(front.etaDays)}）`
    : "前線: -";
  const bottomSummaryText = bottom
    ? `正常底: ${escapeHtml(formatMonthDay(bottom.dateMs))}（${formatEtaDays(bottom.etaDays)}）`
    : "正常底: -";

  const bandBreakdownRows = [
    ...(front ? [{ group: "前線（最短）", items: front.estimates }] : []),
    ...(mainstream ? [{ group: "本命（中央値）", items: mainstream.estimates }] : []),
    ...(bottom ? [{ group: "正常底（最長）", items: [bottom.estimate] }] : []),
  ]
    .flatMap((g) =>
      g.items.map(
        (item) =>
          `<li><strong>${escapeHtml(g.group)}</strong> — ${escapeHtml(item.label)}: <strong>${escapeHtml(formatJstDate(item.dateMs))}</strong>（${formatEtaDays(item.etaDays)}）</li>`,
      ),
    )
    .join("");

  return `
    <section class="card hero-band-card" aria-label="基準 PR 着地予測（統合処理バンド）">
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
        <div class="card-title" style="color: var(--primary); font-weight: 700; font-size: 1.05rem; margin-bottom: 0;">
          🎯 基準 PR #${escapeHtml(targetPrNum)} 着地予測（統合処理バンド）
        </div>
        <span class="badge" style="${statusBadgeStyle}">${escapeHtml(statusBadgeLabel)}</span>
      </div>

      <div class="hero-band-summary">
        <div class="hero-band-box is-mainstream">
          <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">本命予想（中央値バンド）</div>
          <div style="font-size: 1.4rem; font-weight: 700;">${mainstreamHeadline}</div>
          <div style="font-size: 0.9rem; color: var(--text-muted); margin-top: 0.15rem;">${escapeHtml(mainstreamEta)}</div>
          <div class="card-subtext">${mainstreamSub}</div>
        </div>
        <div class="hero-band-box">
          <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">全体レンジ（前線 〜 正常底）</div>
          <div style="font-size: 1.25rem; font-weight: 700;">${overallHeadline}</div>
          <div style="font-size: 0.9rem; color: var(--text-muted); margin-top: 0.15rem;">${escapeHtml(overallEta)}</div>
          <div class="card-subtext">${frontSummaryText} / ${bottomSummaryText}</div>
          ${renderAsymmetryComparison({
            band,
            metrics,
            currentTotalAhead: Number(progress?.TotalAhead) || 0,
          })}
          ${renderFrontAdvance(frontAdvance, repo)}
        </div>
      </div>

      ${timelineSvg ? `<div class="hero-timeline">${timelineSvg}</div>` : ""}

      ${renderHeroStatusGrid({ progress, band, repo })}

      <details class="hero-details">
        <summary>🔍 統合処理バンドの内訳と 2 仮説比較（検証用詳細）</summary>
        ${
          bandBreakdownRows
            ? `<ul style="margin: 0.75rem 0 0 1.25rem; font-size: 0.8125rem; color: var(--text-color);">${bandBreakdownRows}</ul>`
            : `<p class="card-subtext" style="margin-top: 0.5rem;">処理バンドの内訳データはまだありません。</p>`
        }
        ${renderTwoHypothesesTable(comparison)}
      </details>

      <div class="card-subtext" style="margin-top: 0.75rem;">
        ※ 主戦場ラインの短期実測速度による割り算外挿を廃止し、現在の処理帯位置（定常 1.0 日/日換算）と実績コホート・168h 順位消化を統合した処理バンドで表示しています。
      </div>
    </section>`;
}

/** 主要 KPI 4 カードグリッドを描画する */
export function renderKpiGridSection(params: {
  progress: LatestProgress | null;
  repo: string;
  metrics: DashboardCalculatedMetrics;
  totalAheadDeltaBadge: DeltaBadge;
  frontDeltaBadge: DeltaBadge;
  exitBreakdown: ExitBreakdownResult;
}): string {
  const { progress, repo, metrics, totalAheadDeltaBadge, frontDeltaBadge } = params;
  return `<div class="grid kpi-grid">
      <div class="card">
        <div class="card-title">作成順の待ち件数 (累積)</div>
        <div class="card-value">${formatNumber(progress?.TotalAhead)} <span style="font-size: 1rem; font-weight: normal;">件</span></div>
        <div class="card-subtext">
          <span>前回比: ${renderBadgeHtml(totalAheadDeltaBadge)}</span>
          <span>/ 更新順の順位: ${formatNumber(progress?.ActiveAhead)} 件</span>
        </div>
        ${renderQueuePace(metrics.velocity, Number(progress?.TotalAhead) || 0, params.exitBreakdown)}
      </div>

      <div class="card">
        <div class="card-title">カレンダー距離 (日付ギャップ)</div>
        <div class="card-value">${
          metrics.calendarGap.gapDays !== null
            ? `差 ${metrics.calendarGap.gapDays} <span style="font-size: 1rem; font-weight: normal;">日</span>`
            : `<span style="font-size: 1.25rem; color: var(--text-muted);">-</span>`
        }</div>
        <div class="card-subtext">
          <span>健康的大底: ${escapeHtml(metrics.calendarGap.frontCreatedAt)}</span>
          ${metrics.calendarGap.targetCreatedAt ? `<span>/ 自PR: ${escapeHtml(metrics.calendarGap.targetCreatedAt)}</span>` : ""}
        </div>
      </div>

      <div class="card">
        <div class="card-title">健康的大底（最古健康PR）</div>
        <div class="card-value">${progress?.FrontNumber ? `<a href="https://github.com/${escapeHtml(repo)}/pull/${progress.FrontNumber}" target="_blank">#${progress.FrontNumber}</a>` : "-"}</div>
        <div class="card-subtext">
          <span>起票: ${escapeHtml(progress?.FrontCreatedAt)}</span>
          <span>(前回比: ${renderBadgeHtml(frontDeltaBadge)})</span>
        </div>
      </div>

      <div class="card">
        <div class="card-title">準備完了後の待機 (Ready / 通算 / 手番)</div>
        <div class="card-value">${escapeHtml(progress?.WaitDays)} <span style="font-size: 1rem; font-weight: normal;">日</span></div>
        <div class="card-subtext">通算待機: ${escapeHtml(progress?.TotalLifetimeDays)} 日 / 修正手番: ${escapeHtml(progress?.TurnLatencyDays)} 日</div>
      </div>
    </div>`;
}

/** トリアージキュー構造フロー図セクションを描画する */
export function renderTriageFlowSection(params: {
  progress: LatestProgress | null;
  repo: string;
  targetUrl: string;
  targetPrNum: number | string;
  metrics: DashboardCalculatedMetrics;
  behindDeltaBadge?: DeltaBadge;
}): string {
  const { progress, repo, targetUrl, targetPrNum, metrics, behindDeltaBadge } = params;
  return `<h2 class="section-title">📊 トリアージキュー構造</h2>
    <div class="flow-container">
      <div class="flow-node">
        <div style="font-size: 0.75rem; color: var(--text-muted);">健康的大底（最古健康PR）</div>
        <strong>${progress?.FrontNumber ? `<a href="https://github.com/${escapeHtml(repo)}/pull/${progress.FrontNumber}" target="_blank">#${progress.FrontNumber}</a>` : "-"}</strong>
        <div style="font-size: 0.7rem; color: var(--text-muted);">${escapeHtml(progress?.FrontCreatedAt)}</div>
      </div>
      <div class="flow-arrow">… 作成順で ${formatNumber(progress?.TotalAhead)} 件 … →${metrics.calendarGap.gapDays !== null ? `<div class="flow-arrow-note">起票日の差 ${metrics.calendarGap.gapDays} 日</div>` : ""}</div>
      <div class="flow-node target">
        <div style="font-size: 0.75rem; color: var(--primary);">基準 PR</div>
        <strong><a href="${escapeHtml(targetUrl)}" target="_blank">#${escapeHtml(targetPrNum)}</a></strong>
        <div style="font-size: 0.7rem; color: var(--primary);">待機 ${escapeHtml(progress?.WaitDays)} 日</div>
        <div style="font-size: 0.7rem; color: var(--primary);">更新順の順位 ${formatNumber(progress?.ActiveAhead)}</div>
      </div>
      <div class="flow-arrow">→ … ${formatNumber(progress?.Behind)} 件 … →</div>
      <div class="flow-node">
        <div style="font-size: 0.75rem; color: var(--text-muted);">最新起票</div>
        <strong>後続の準備完了 PR</strong>
        <div style="font-size: 0.95rem; font-weight: 700; margin-top: 0.15rem;">${formatNumber(progress?.Behind)} <span style="font-size: 0.75rem; font-weight: normal;">件</span></div>
        ${behindDeltaBadge ? `<div style="font-size: 0.7rem; color: var(--text-muted); margin-top: 0.15rem;">前回比: ${renderBadgeHtml(behindDeltaBadge)}</div>` : ""}
        <div style="font-size: 0.7rem; color: var(--text-muted);">CI・検証通過済みの健康体</div>
      </div>
    </div>`;
}

/** 全キュー観測モード時のデフォルトヒーローカード（脈拍計・地形ビュー） */
export function renderGlobalQueueHero(params: {
  repo: string;
  progress: LatestProgress | null;
  band: ForecastBandSnapshot;
  queueFrontiers?: QueueFrontiers;
  totalAheadDeltaBadge: DeltaBadge;
}): string {
  const { repo, progress, band, queueFrontiers, totalAheadDeltaBadge } = params;
  const totalOpen = Number(progress?.TotalAhead);
  const hasTotalOpen = Number.isFinite(totalOpen);
  const distDays = progress?.QueueDistribution?.Days ?? [];
  const healthyFromDist = distDays.reduce((acc, d) => acc + d.Healthy, 0);
  const healthyCount =
    progress?.HealthyOpenCount ?? (distDays.length > 0 ? healthyFromDist : undefined);
  const unhealthyCount =
    hasTotalOpen && healthyCount !== undefined ? Math.max(0, totalOpen - healthyCount) : undefined;

  const frontNum = progress?.FrontNumber;
  const frontCreatedAt = progress?.FrontCreatedAt;
  const frontLink = frontNum
    ? `<a href="https://github.com/${escapeHtml(repo)}/pull/${escapeHtml(frontNum)}" target="_blank" rel="noopener noreferrer">#${escapeHtml(frontNum)}</a>`
    : "-";

  return `
    <section class="card hero-band-card" aria-label="全キュー観測サマリ">
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem;">
        <div class="card-title" style="color: var(--primary); font-weight: 700; font-size: 1.05rem; margin-bottom: 0;">
          🌐 ${escapeHtml(repo)} 全キュー脈拍計（地形ビュー）
        </div>
        <span class="badge" style="background: var(--primary-light); color: var(--primary);">全キュー常時観測</span>
      </div>

      <div class="hero-band-summary">
        <div class="hero-band-box is-mainstream">
          <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">現在の全オープン待ち PR（New-Package）</div>
          <div style="font-size: 1.5rem; font-weight: 700;">${formatNumber(progress?.TotalAhead)} <span style="font-size: 0.9rem; font-weight: normal;">件</span></div>
          <div style="font-size: 0.875rem; color: var(--text-muted); margin-top: 0.15rem;">
            前回比: ${renderBadgeHtml(totalAheadDeltaBadge)}
          </div>
          <div class="card-subtext">
            ${
              healthyCount !== undefined && unhealthyCount !== undefined
                ? `健康（待機中）: <strong>${formatNumber(healthyCount)}</strong> 件 / 非健康（要対応・検証中）: <strong>${formatNumber(unhealthyCount)}</strong> 件`
                : "阻害ラベル・CI 状態にかかわらない全オープン PR 総数"
            }
          </div>
        </div>
        <div class="hero-band-box">
          <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">⚓ 健康的大底（FIFO の正当な先頭）</div>
          <div style="font-size: 1.35rem; font-weight: 700;">${frontLink}</div>
          <div style="font-size: 0.875rem; color: var(--text-muted); margin-top: 0.15rem;">
            起票: ${escapeHtml(frontCreatedAt ?? "-")}
          </div>
        </div>
      </div>

      ${queueFrontiers ? renderQueueFrontierPace(queueFrontiers) : ""}
      ${renderHeroStatusGrid({ progress, band, repo, isGlobalMode: true })}

      <div class="card-subtext" style="margin-top: 0.75rem;">
        ※ 上部の照会フォームに自分の PR 番号または URL を貼り付けると、健康状態チェックと現在の統計に基づく着地目安を確認できます。
      </div>
    </section>`;
}

/** 全キュー観測モード時の主要 KPI 4 カードグリッド */
export function renderGlobalKpiGridSection(params: {
  progress: LatestProgress | null;
  repo: string;
  frontDeltaBadge: DeltaBadge;
  totalAheadDeltaBadge: DeltaBadge;
}): string {
  const { progress, repo, frontDeltaBadge, totalAheadDeltaBadge } = params;
  const distDays = progress?.QueueDistribution?.Days ?? [];
  const healthyCount =
    progress?.HealthyOpenCount ??
    (distDays.length > 0 ? distDays.reduce((acc, d) => acc + d.Healthy, 0) : undefined);
  const firstTimerDays = progress?.FirstTimerLookbackDays ?? progress?.LookbackDays ?? 90;
  const lookbackDays = progress?.LookbackDays ?? 30;

  return `<div class="grid kpi-grid">
      <div class="card">
        <div class="card-title">全オープン待ち PR (New-Package)</div>
        <div class="card-value">${formatNumber(progress?.TotalAhead)} <span style="font-size: 1rem; font-weight: normal;">件</span></div>
        <div class="card-subtext">前回比: ${renderBadgeHtml(totalAheadDeltaBadge)}</div>
      </div>

      <div class="card">
        <div class="card-title">健康な待機 PR（CI通過・阻害なし）</div>
        <div class="card-value">${formatNumber(healthyCount)} <span style="font-size: 1rem; font-weight: normal;">件</span></div>
        <div class="card-subtext">レビュー順番待ちの健康体 PR 総数</div>
      </div>

      <div class="card">
        <div class="card-title">健康的大底（最古健康 PR）</div>
        <div class="card-value">${progress?.FrontNumber ? `<a href="https://github.com/${escapeHtml(repo)}/pull/${progress.FrontNumber}" target="_blank" rel="noopener noreferrer">#${progress.FrontNumber}</a>` : "-"}</div>
        <div class="card-subtext">
          <span>起票: ${escapeHtml(progress?.FrontCreatedAt)}</span>
          <span>(前回比: ${renderBadgeHtml(frontDeltaBadge)})</span>
        </div>
      </div>

      <div class="card">
        <div class="card-title">初回提出者コホート実績 (過去 ${escapeHtml(firstTimerDays)} 日)</div>
        <div class="card-value">${progress?.FirstTimerMedianDays ?? "-"} <span style="font-size: 1rem; font-weight: normal;">日 (P50)</span></div>
        <div class="card-subtext">P75: ${progress?.FirstTimerP75Days ?? "-"} 日 / 全体(${escapeHtml(lookbackDays)}日) P50: ${progress?.TotalMedianDays ?? "-"} 日</div>
      </div>
    </div>`;
}
