// 統合時系列チャート（待ち件数の推移＋待機ラインの推移）セクションの描画モジュール

import {
  CHART_WINDOW_OPTIONS,
  type ChartWindowKey,
  DEFAULT_CHART_WINDOW,
  type DualAxisSeries,
  filterSeriesByWindow,
  renderDualAxisLineChartSvg,
} from "../../../src/domain/chart";
import { DAY_MS, formatJstDateTime } from "../../../src/domain/formatters";
import type { HistoryRecord } from "../../../src/models/dashboard";
import type {
  FirstTimerFrontierSample,
  FrontierBackfillSamples,
  HealthyFrontierSample,
  MainstreamFrontierSample,
} from "../../../src/models/forecast";
import { formatNumber } from "../formatters";

export interface QueueChartSectionInput {
  historyRecords: HistoryRecord[];
  healthyFrontierSamples: HealthyFrontierSample[];
  firstTimerFrontierSamples: FirstTimerFrontierSample[];
  mainstreamFrontierSamples: MainstreamFrontierSample[];
  /** 定義の版で欠けている区間を後から再構成した値 */
  backfill?: FrontierBackfillSamples;
  isGlobalMode?: boolean;
}

const CHART_FILTER_INLINE_SCRIPT = `<script>
(() => {
  for (const section of document.querySelectorAll("[data-chart-section]")) {
    const popButtons = section.querySelectorAll("[data-chart-filter]");
    const popViews = section.querySelectorAll("[data-chart-view]");
    for (const btn of popButtons) {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-chart-filter") || "all";
        for (const b of popButtons) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", active ? "true" : "false");
        }
        for (const v of popViews) {
          v.style.display = v.getAttribute("data-chart-view") === mode ? "" : "none";
        }
      });
    }

    const winButtons = section.querySelectorAll("[data-chart-window]");
    const winViews = section.querySelectorAll("[data-chart-window-view]");
    for (const btn of winButtons) {
      btn.addEventListener("click", () => {
        const win = btn.getAttribute("data-chart-window") || "${DEFAULT_CHART_WINDOW}";
        for (const b of winButtons) {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", active ? "true" : "false");
        }
        for (const v of winViews) {
          v.style.display = v.getAttribute("data-chart-window-view") === win ? "" : "none";
        }
      });
    }
  }
})();
</script>`;

function renderChartCard(svg: string | null, emptyText: string): string {
  return `<div class="card chart-card" style="margin-bottom: 1.5rem;">${
    svg ?? `<div class="card-subtext">${emptyText}</div>`
  }</div>`;
}

function buildQueueChartSeries(input: QueueChartSectionInput) {
  const baseLeftSeries: DualAxisSeries[] = [
    {
      label: "作成順の待ち件数",
      axis: "left",
      color: "var(--primary)",
      strokeWidth: 2.5,
      points: input.historyRecords.map((r) => ({
        x: r.timestampMs,
        y: r.totalAhead,
        tooltip: `${formatJstDateTime(r.timestampMs)} JST / 作成順の待ち件数: ${formatNumber(r.totalAhead)} 件`,
      })),
    },
    {
      label: "更新順の順位（参考）",
      axis: "left",
      color: "var(--text-muted)",
      strokeWidth: 1.5,
      strokeDasharray: "4 2",
      points: input.historyRecords.map((r) => ({
        x: r.timestampMs,
        y: r.activeAhead,
        tooltip: `${formatJstDateTime(r.timestampMs)} JST / 更新順の順位（参考）: ${formatNumber(r.activeAhead)} 件`,
      })),
    },
  ];

  const healthySeries: DualAxisSeries | null =
    input.healthyFrontierSamples.length > 0
      ? {
          label: "⚓ マージ正常底（健康的大底）起票経過",
          axis: "right",
          color: "var(--warning)",
          strokeWidth: 2.5,
          points: input.healthyFrontierSamples.map((s) => {
            const ageDays = (s.timestampMs - s.createdMs) / DAY_MS;
            return {
              x: s.timestampMs,
              y: ageDays,
              tooltip: `${formatJstDateTime(s.timestampMs)} JST / ⚓ マージ正常底（健康的大底）: ${ageDays.toFixed(1)} 日 (PR #${s.pr})`,
            };
          }),
        }
      : null;

  const firstTimerSeries: DualAxisSeries | null =
    input.firstTimerFrontierSamples.length > 0
      ? {
          label: "🌱 マージ正常底（初回提出者のみ）起票経過",
          axis: "right",
          color: "var(--success)",
          strokeWidth: 2.5,
          points: input.firstTimerFrontierSamples.map((s) => {
            const ageDays = (s.timestampMs - s.createdMs) / DAY_MS;
            return {
              x: s.timestampMs,
              y: ageDays,
              tooltip: `${formatJstDateTime(s.timestampMs)} JST / 🌱 マージ正常底（初回提出者のみ）: ${ageDays.toFixed(1)} 日 (PR #${s.pr})`,
            };
          }),
        }
      : null;

  const mainstreamSeries: DualAxisSeries | null =
    input.mainstreamFrontierSamples.length > 0
      ? {
          label: "👀 初動前線（主戦場ライン・初回提出者 7日介入中央値）",
          axis: "right",
          color: "#0ea5e9",
          strokeWidth: 2.5,
          points: input.mainstreamFrontierSamples.map((s) => {
            const ageDays = (s.timestampMs - s.createdMs) / DAY_MS;
            return {
              x: s.timestampMs,
              y: ageDays,
              tooltip: `${formatJstDateTime(s.timestampMs)} JST / 👀 初動前線（7日介入中央値）: ${ageDays.toFixed(1)} 日`,
            };
          }),
        }
      : null;

  // 再構成値は実測が始まる前の区間だけを、同じ色の破線で描く
  const rebuilt = (
    base: DualAxisSeries | null,
    samples: ReadonlyArray<{ timestampMs: number; createdMs: number }>,
  ): DualAxisSeries[] => {
    if (!base) return [];
    const firstRecorded = Math.min(...base.points.map((p) => p.x));
    const points = samples
      .filter((s) => s.timestampMs < firstRecorded)
      .map((s) => {
        const ageDays = (s.timestampMs - s.createdMs) / DAY_MS;
        return {
          x: s.timestampMs,
          y: ageDays,
          tooltip: `${formatJstDateTime(s.timestampMs)} JST / ${base.label}（再構成）: ${ageDays.toFixed(1)} 日`,
        };
      });
    return points.length > 0
      ? [{ ...base, points, strokeDasharray: "3 3", hideFromLegend: true }]
      : [];
  };
  const healthyRebuilt = rebuilt(healthySeries, input.backfill?.healthy ?? []);
  const firstTimerRebuilt = rebuilt(firstTimerSeries, input.backfill?.firstTimer ?? []);
  const mainstreamRebuilt = rebuilt(mainstreamSeries, input.backfill?.mainstream ?? []);

  const allSeries: DualAxisSeries[] = [
    ...baseLeftSeries,
    ...(healthySeries ? [healthySeries] : firstTimerSeries ? [firstTimerSeries] : []),
    ...(healthySeries ? healthyRebuilt : firstTimerRebuilt),
    ...(mainstreamSeries ? [mainstreamSeries] : []),
    ...mainstreamRebuilt,
  ];
  const firstTimerOnlySeries: DualAxisSeries[] = [
    ...baseLeftSeries,
    ...(firstTimerSeries ? [firstTimerSeries] : []),
    ...firstTimerRebuilt,
    ...(mainstreamSeries ? [mainstreamSeries] : []),
    ...mainstreamRebuilt,
  ];
  const combinedFallbackSeries: DualAxisSeries[] = [
    ...baseLeftSeries,
    ...(healthySeries ? [healthySeries] : []),
    ...healthyRebuilt,
    ...(firstTimerSeries ? [firstTimerSeries] : []),
    ...firstTimerRebuilt,
    ...(mainstreamSeries ? [mainstreamSeries] : []),
    ...mainstreamRebuilt,
  ];

  return {
    healthySeries,
    firstTimerSeries,
    allSeries,
    firstTimerOnlySeries,
    combinedFallbackSeries,
  };
}

function renderDualQueueChart(
  series: DualAxisSeries[],
  title: string,
  durationMs: number | null,
): string | null {
  return renderDualAxisLineChartSvg({
    title,
    leftAxisLabel: "待ち件数",
    rightAxisLabel: "待機ラインの起票経過（日）",
    series: filterSeriesByWindow(series, durationMs),
    rightDecimals: 1,
    protectRightAxisSpikes: true,
  });
}

function renderWindowedViews(
  chartsByWindow: ReadonlyMap<ChartWindowKey, string | null>,
  defaultWindow: ChartWindowKey,
): string {
  return CHART_WINDOW_OPTIONS.map((opt) => {
    const svg = chartsByWindow.get(opt.key) ?? null;
    const hiddenAttr = opt.key === defaultWindow ? "" : ' style="display: none;"';
    const emptyText =
      opt.key === "all"
        ? "観測が 2 件以上たまると推移を表示します"
        : `${opt.label} の範囲内に観測が 2 件以上ありません（「全期間」へ切り替えてご確認ください）`;
    return `<div data-chart-window-view="${opt.key}"${hiddenAttr}>${renderChartCard(svg, emptyText)}</div>`;
  }).join("\n        ");
}

/** 統合時系列チャート（待ち件数の推移）セクションを描画する */
export function renderQueueChartSection(input: QueueChartSectionInput): string {
  const {
    healthySeries,
    firstTimerSeries,
    allSeries,
    firstTimerOnlySeries,
    combinedFallbackSeries,
  } = buildQueueChartSeries(input);

  const allByWindow = new Map<ChartWindowKey, string | null>();
  const firstTimerByWindow = new Map<ChartWindowKey, string | null>();
  const fallbackByWindow = new Map<ChartWindowKey, string | null>();

  for (const opt of CHART_WINDOW_OPTIONS) {
    const allSvg = renderDualQueueChart(
      allSeries,
      `待ち件数と待機ラインの推移（統合時系列チャート・${opt.label}）`,
      opt.durationMs,
    );
    const ftSvg =
      healthySeries !== null && firstTimerSeries !== null
        ? renderDualQueueChart(
            firstTimerOnlySeries,
            `待ち件数と待機ラインの推移（統合時系列チャート・初回提出者のみ・${opt.label}）`,
            opt.durationMs,
          )
        : null;
    const fbSvg =
      allSvg ??
      ftSvg ??
      (healthySeries !== null && firstTimerSeries !== null
        ? renderDualQueueChart(
            combinedFallbackSeries,
            `待ち件数と待機ラインの推移（統合時系列チャート・${opt.label}）`,
            opt.durationMs,
          )
        : null);

    allByWindow.set(opt.key, allSvg);
    firstTimerByWindow.set(opt.key, ftSvg);
    fallbackByWindow.set(opt.key, fbSvg);
  }

  // 全期間で全体・初回提出者の両方が描画可能な場合のみ母集団トグルを表示する
  const hasChartPopulationToggle =
    allByWindow.get("all") !== null && firstTimerByWindow.get("all") !== null;
  const hasAnyRenderableChart =
    hasChartPopulationToggle ||
    CHART_WINDOW_OPTIONS.some((opt) => fallbackByWindow.get(opt.key) !== null);

  // デフォルト期間（7d）で描画できない疎な履歴の場合は、描画可能な最短期間へフォールバックする
  const isRenderableInWindow = (key: ChartWindowKey): boolean =>
    hasChartPopulationToggle ? allByWindow.get(key) !== null : fallbackByWindow.get(key) !== null;
  const defaultWindow: ChartWindowKey = isRenderableInWindow(DEFAULT_CHART_WINDOW)
    ? DEFAULT_CHART_WINDOW
    : (CHART_WINDOW_OPTIONS.find((opt) => isRenderableInWindow(opt.key))?.key ??
      DEFAULT_CHART_WINDOW);

  const populationToggleHtml = hasChartPopulationToggle
    ? `<div class="sample-filter-bar" role="group" aria-label="統合時系列チャートのマージ正常底母集団フィルタ">
          <button type="button" class="sample-filter-btn is-active" data-chart-filter="all" aria-pressed="true">
            マージ正常底: 全体（常連込み）
          </button>
          <button type="button" class="sample-filter-btn" data-chart-filter="first-timer" aria-pressed="false">
            🌱 マージ正常底: 初回提出者のみ
          </button>
        </div>`
    : "";

  const windowToggleHtml = hasAnyRenderableChart
    ? `<div class="sample-filter-bar" role="group" aria-label="統合時系列チャートの表示期間フィルタ">
          ${CHART_WINDOW_OPTIONS.map((opt) => {
            const active = opt.key === defaultWindow;
            return `<button type="button" class="sample-filter-btn${active ? " is-active" : ""}" data-chart-window="${opt.key}" aria-pressed="${active ? "true" : "false"}">${opt.label}</button>`;
          }).join("\n          ")}
        </div>`
    : "";

  const controlsHtml =
    populationToggleHtml || windowToggleHtml
      ? `<div class="chart-controls">
        ${populationToggleHtml}
        ${windowToggleHtml}
        </div>`
      : "";

  const chartBodyHtml = hasChartPopulationToggle
    ? `<div data-chart-view="all">
        ${renderWindowedViews(allByWindow, defaultWindow)}
        </div>
        <div data-chart-view="first-timer" style="display: none;">
        ${renderWindowedViews(firstTimerByWindow, defaultWindow)}
        </div>`
    : hasAnyRenderableChart
      ? renderWindowedViews(fallbackByWindow, defaultWindow)
      : renderChartCard(null, "観測が 2 件以上たまると推移を表示します");

  const leftAxisDesc = input.isGlobalMode
    ? "左軸は全オープン New-Package PR 総数"
    : "左軸は基準 PR より前の待ち件数（作成順の待ち件数・更新順の順位）";

  return `<section data-chart-section>
        <h2 class="section-title">📉 待ち件数の推移（キュー推移と待機ラインの統合時系列）</h2>
        <p class="section-note">
          ${leftAxisDesc}、右軸は各待機ラインの起票経過日数（👀 初動前線・初回提出者 7日介入中央値、参考: ⚓ マージ正常底・全体 ／ 🌱 マージ正常底・初回提出者のみ）です。横軸は観測時刻の実時間比例で、右軸の単発スパイクは上端クリップ（▲）で保護しています（点のホバーで実測値・PR 番号を確認可能）。${input.backfill ? "右軸の破線は、観測定義が異なる過去区間を後から再構成した値です。" : ""}
        </p>
        ${controlsHtml}
        ${chartBodyHtml}
        ${hasAnyRenderableChart ? CHART_FILTER_INLINE_SCRIPT : ""}
      </section>`;
}
