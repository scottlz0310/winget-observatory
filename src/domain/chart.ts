/**
 * 折れ線チャート（インライン SVG）を生成する純粋関数。外部 I/O を行わない。
 * 色は CSS 変数で渡し、ライト/ダークの切り替えは呼び出し側のスタイルに委ねる。
 */

import { DAY_MS, formatMonthDay, JST_OFFSET_MS, round1 } from "./formatters";

export interface ChartPoint {
  /** 時刻（UTC ミリ秒） */
  x: number;
  y: number;
  /** ホバー時のツールチップ文字列（省略時は時刻と値から自動生成） */
  tooltip?: string;
}

export type ChartWindowKey = "7d" | "14d" | "all";

export interface ChartWindowOption {
  key: ChartWindowKey;
  label: string;
  /** 対象時間幅（ミリ秒）。null は全期間 */
  durationMs: number | null;
}

export const CHART_WINDOW_OPTIONS: readonly ChartWindowOption[] = [
  { key: "7d", label: "直近7日 (168h)", durationMs: 7 * DAY_MS },
  { key: "14d", label: "直近14日", durationMs: 14 * DAY_MS },
  { key: "all", label: "全期間", durationMs: null },
];

export const DEFAULT_CHART_WINDOW: ChartWindowKey = "7d";

export interface ChartSeries {
  label: string;
  /** 線の色（例: "var(--primary)"） */
  color: string;
  points: ChartPoint[];
}

export interface DualAxisSeries extends ChartSeries {
  /** 左Y軸（例: 件数）または右Y軸（例: 日数）の指定 */
  axis: "left" | "right";
  /** 線の太さ（省略時は 2） */
  strokeWidth?: number;
  /** 線の破線パターン（例: "4 2"） */
  strokeDasharray?: string;
  /** 凡例に出さない（同じ系列の再構成区間など） */
  hideFromLegend?: boolean;
}

export interface DualAxisLineChartOptions {
  /** 読み上げ用の説明（aria-label / title） */
  title: string;
  series: DualAxisSeries[];
  /** 左Y軸の見出し（例: "待ち件数"） */
  leftAxisLabel?: string;
  /** 右Y軸の見出し（例: "先頭の遅れ（日）"） */
  rightAxisLabel?: string;
  leftDecimals?: number;
  rightDecimals?: number;
  /** 右軸の単発スパイク（極端な外れ値）をパーセンタイル基準で上端クランプするか（既定: false） */
  protectRightAxisSpikes?: boolean;
}

const Y_TICKS = 4;
const X_TICKS = 3;
/** 点（マーカー）を描くのは、系列の点数がこれ以下のときだけ（多いと線が潰れる） */
const MAX_MARKED_POINTS = 60;
/** 右軸スパイク保護（パーセンタイル上限キャップ）を適用する最小点数 */
const SPIKE_PROTECTION_MIN_POINTS = 5;
const SPIKE_P90_MULTIPLIER = 1.35;
const SPIKE_MEDIAN_MULTIPLIER = 1.5;

/**
 * 系列リストを最新時刻（または指定基準時刻）から durationMs 以内の点に絞り込む。
 * durationMs が null の場合は全期間としてそのまま返す。
 */
export function filterSeriesByWindow<T extends ChartSeries>(
  series: readonly T[],
  durationMs: number | null,
  anchorMs?: number,
): T[] {
  if (durationMs === null) {
    return [...series];
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return series.map((s) => ({ ...s, points: [] }));
  }

  let resolvedAnchor = anchorMs;
  if (resolvedAnchor === undefined || !Number.isFinite(resolvedAnchor)) {
    let maxX = Number.NEGATIVE_INFINITY;
    for (const s of series) {
      for (const p of s.points) {
        if (Number.isFinite(p.x) && p.x > maxX) {
          maxX = p.x;
        }
      }
    }
    if (!Number.isFinite(maxX)) {
      return [...series];
    }
    resolvedAnchor = maxX;
  }

  const cutoffMs = resolvedAnchor - durationMs;
  return series.map((s) => ({
    ...s,
    points: s.points.filter((p) => Number.isFinite(p.x) && p.x >= cutoffMs),
  }));
}

/** 1・2・5 × 10^n のうち、目標の刻み幅以上で最小のもの */
function niceStep(rawStep: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return factor * magnitude;
}

const xmlEscape = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const withThousands = (text: string): string => text.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

function formatYTick(value: number, decimals: number): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [integer, fraction] = fixed.split(".");
  const body =
    fraction === undefined ? withThousands(integer) : `${withThousands(integer)}.${fraction}`;
  return value < 0 && Number(fixed) !== 0 ? `-${body}` : body;
}

/** JST の "MM-DD HH:mm" */
function formatXTick(timeMs: number): string {
  const iso = new Date(timeMs + JST_OFFSET_MS).toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
}

export const DUAL_CHART_WIDTH = 640;
export const DUAL_CHART_HEIGHT = 280;
const DUAL_MARGIN = { left: 56, right: 56, top: 58, bottom: 34 };

function computePercentile(sorted: readonly number[], p: number): number {
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

function computeAxisBounds(
  points: ChartPoint[],
  requestedDecimals?: number,
  protectSpikes = false,
) {
  if (points.length === 0) {
    return { yMin: 0, yMax: 10, step: 2.5, decimals: 0 };
  }
  const ys = points.map((p) => p.y);
  const yDataMin = Math.min(...ys);
  const yDataMax = Math.max(...ys);

  let yUpper = yDataMax;
  if (protectSpikes && ys.length >= SPIKE_PROTECTION_MIN_POINTS) {
    const sorted = [...ys].sort((a, b) => a - b);
    const median = computePercentile(sorted, 0.5);
    const p90 = computePercentile(sorted, 0.9);
    const capCandidate = Math.max(p90 * SPIKE_P90_MULTIPLIER, median * SPIKE_MEDIAN_MULTIPLIER);
    if (capCandidate > 0 && yDataMax > capCandidate) {
      yUpper = Math.max(capCandidate, yDataMin);
    }
  }

  const span = yUpper - yDataMin;
  const pad = span === 0 ? Math.max(Math.abs(yUpper) * 0.05, 1) : span * 0.1;
  const step = niceStep((span + pad * 2) / Y_TICKS);
  const yMin = Math.floor((yDataMin - pad) / step) * step;
  const yMax = Math.ceil((yUpper + pad) / step) * step;
  const decimals = requestedDecimals ?? Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  return { yMin, yMax, step, decimals };
}

function buildPointTooltip(
  point: ChartPoint,
  seriesLabel: string,
  decimals: number,
  clamped: boolean,
): string {
  const suffix = clamped ? " [上限超過]" : "";
  if (point.tooltip) {
    return point.tooltip.includes("[上限超過]") ? point.tooltip : `${point.tooltip}${suffix}`;
  }
  return `${formatXTick(point.x)} JST / ${seriesLabel}: ${formatYTick(point.y, decimals)}${suffix}`;
}

/**
 * 2軸（左Y軸＝件数、右Y軸＝遅れ日数など）の時系列折れ線チャートを SVG 文字列にする。
 * 描画できるだけの点（2 点以上、かつ時刻が異なる）が無ければ null を返す。
 */
export function renderDualAxisLineChartSvg(options: DualAxisLineChartOptions): string | null {
  const series = options.series
    .map((s) => ({
      ...s,
      points: s.points
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        .sort((a, b) => a.x - b.x),
    }))
    .filter((s) => s.points.length > 0);

  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return null;

  const xMin = Math.min(...all.map((p) => p.x));
  const xMax = Math.max(...all.map((p) => p.x));
  if (xMin === xMax) return null;

  const leftPoints = series.filter((s) => s.axis === "left").flatMap((s) => s.points);
  const rightPoints = series.filter((s) => s.axis === "right").flatMap((s) => s.points);

  const leftBounds = computeAxisBounds(leftPoints, options.leftDecimals, false);
  const rightBounds = computeAxisBounds(
    rightPoints,
    options.rightDecimals,
    Boolean(options.protectRightAxisSpikes),
  );

  const plotW = DUAL_CHART_WIDTH - DUAL_MARGIN.left - DUAL_MARGIN.right;
  const plotH = DUAL_CHART_HEIGHT - DUAL_MARGIN.top - DUAL_MARGIN.bottom;
  const px = (x: number): number => DUAL_MARGIN.left + ((x - xMin) / (xMax - xMin)) * plotW;
  const pyLeft = (y: number): number =>
    DUAL_MARGIN.top +
    (1 - (y - leftBounds.yMin) / (leftBounds.yMax - leftBounds.yMin || 1)) * plotH;
  const pyRight = (y: number): number =>
    DUAL_MARGIN.top +
    (1 - (y - rightBounds.yMin) / (rightBounds.yMax - rightBounds.yMin || 1)) * plotH;
  const num = (value: number): string => String(round1(value));

  // Y 軸グリッド線および目盛り（左・右）
  const yGrid = Array.from({ length: Y_TICKS + 1 }, (_, i) => {
    const ratio = i / Y_TICKS;
    const yLeftVal = leftBounds.yMin + ratio * (leftBounds.yMax - leftBounds.yMin);
    const yRightVal = rightBounds.yMin + ratio * (rightBounds.yMax - rightBounds.yMin);
    const y = DUAL_MARGIN.top + (1 - ratio) * plotH;

    const leftText =
      leftPoints.length > 0
        ? `<text x="${DUAL_MARGIN.left - 6}" y="${num(y + 4)}" text-anchor="end" style="fill: var(--text-muted)" font-size="11">${xmlEscape(formatYTick(yLeftVal, leftBounds.decimals))}</text>`
        : "";
    const rightText =
      rightPoints.length > 0
        ? `<text x="${num(DUAL_CHART_WIDTH - DUAL_MARGIN.right + 6)}" y="${num(y + 4)}" text-anchor="start" style="fill: var(--text-muted)" font-size="11">${xmlEscape(formatYTick(yRightVal, rightBounds.decimals))}</text>`
        : "";

    return (
      `<line x1="${DUAL_MARGIN.left}" y1="${num(y)}" x2="${num(DUAL_CHART_WIDTH - DUAL_MARGIN.right)}" y2="${num(y)}" style="stroke: var(--border-color)" />` +
      leftText +
      rightText
    );
  }).join("");

  // 軸見出しラベル
  const axisHeaders =
    (options.leftAxisLabel
      ? `<text x="${DUAL_MARGIN.left}" y="${DUAL_MARGIN.top - 8}" text-anchor="start" font-size="11" font-weight="600" style="fill: var(--text-muted)">${xmlEscape(options.leftAxisLabel)}</text>`
      : "") +
    (options.rightAxisLabel
      ? `<text x="${num(DUAL_CHART_WIDTH - DUAL_MARGIN.right)}" y="${DUAL_MARGIN.top - 8}" text-anchor="end" font-size="11" font-weight="600" style="fill: var(--text-muted)">${xmlEscape(options.rightAxisLabel)}</text>`
      : "");

  const xLabels = Array.from({ length: X_TICKS }, (_, i) => {
    const ratio = i / (X_TICKS - 1);
    const anchor = i === 0 ? "start" : i === X_TICKS - 1 ? "end" : "middle";
    return `<text x="${num(DUAL_MARGIN.left + ratio * plotW)}" y="${DUAL_CHART_HEIGHT - 10}" text-anchor="${anchor}" style="fill: var(--text-muted)" font-size="11">${xmlEscape(formatXTick(xMin + (xMax - xMin) * ratio))}</text>`;
  }).join("");

  let clampedCount = 0;
  const lines = series
    .map((s) => {
      const isRight = s.axis === "right";
      const py = isRight ? pyRight : pyLeft;
      const bounds = isRight ? rightBounds : leftBounds;
      const canClamp = isRight && Boolean(options.protectRightAxisSpikes);
      const strokeW = s.strokeWidth ?? 2;
      const dash = s.strokeDasharray ? ` stroke-dasharray="${xmlEscape(s.strokeDasharray)}"` : "";
      const showVisibleCircles = s.points.length <= MAX_MARKED_POINTS;

      const coords = s.points
        .map((p) => {
          const plottedY = canClamp && p.y > bounds.yMax ? bounds.yMax : p.y;
          return `${num(px(p.x))},${num(py(plottedY))}`;
        })
        .join(" ");

      const markers = s.points
        .map((p) => {
          const isClamped = canClamp && p.y > bounds.yMax;
          const x = px(p.x);
          const y = py(isClamped ? bounds.yMax : p.y);
          const tip = xmlEscape(buildPointTooltip(p, s.label, bounds.decimals, isClamped));

          if (isClamped) {
            clampedCount += 1;
            const halfW = 4.5;
            const topY = y - 5;
            const bottomY = y + 3.5;
            const triPoints = `${num(x)},${num(topY)} ${num(x - halfW)},${num(bottomY)} ${num(x + halfW)},${num(bottomY)}`;
            return `<polygon points="${triPoints}" data-clamped="true" style="fill: var(--danger); stroke: var(--card-bg); stroke-width: 1;"><title>${tip}</title></polygon>`;
          }
          if (showVisibleCircles) {
            return `<circle cx="${num(x)}" cy="${num(y)}" r="${num(strokeW + 0.5)}" style="fill: ${xmlEscape(s.color)}"><title>${tip}</title></circle>`;
          }
          return `<circle cx="${num(x)}" cy="${num(y)}" r="5" fill="transparent"><title>${tip}</title></circle>`;
        })
        .join("");

      return `<polyline points="${coords}" fill="none" stroke-width="${strokeW}"${dash} stroke-linejoin="round" style="stroke: ${xmlEscape(s.color)}" />${markers}`;
    })
    .join("");

  // 凡例（上部に2段構成で配置して重複を避ける）
  const legendSeries = series.filter((s) => !s.hideFromLegend);
  const leftS = legendSeries.filter((s) => s.axis === "left");
  const rightS = legendSeries.filter((s) => s.axis === "right");

  const renderLegendRow = (items: typeof series, rowY: number, startX: number) => {
    const useCompact = items.length >= 3;
    const rowStartX = useCompact ? 24 : startX;
    const stepX =
      items.length >= 2 ? Math.floor((DUAL_CHART_WIDTH - rowStartX * 2) / items.length) : 0;
    return items
      .map((s, i) => {
        const x = rowStartX + i * stepX;
        const strokeW = s.strokeWidth ?? 2;
        const dash = s.strokeDasharray ? ` stroke-dasharray="${xmlEscape(s.strokeDasharray)}"` : "";
        return (
          `<line x1="${x}" y1="${rowY}" x2="${x + 16}" y2="${rowY}" stroke-width="${strokeW}"${dash} style="stroke: ${xmlEscape(s.color)}" />` +
          `<text x="${x + 22}" y="${rowY + 4}" style="fill: var(--text-color)" font-size="11">${xmlEscape(s.label)}</text>`
        );
      })
      .join("");
  };

  const legend =
    renderLegendRow(leftS, 14, DUAL_MARGIN.left) + renderLegendRow(rightS, 32, DUAL_MARGIN.left);

  const clampedAttr = clampedCount > 0 ? ' data-has-clamped-points="true"' : "";
  const clampedNote =
    clampedCount > 0
      ? `<text x="${num(DUAL_CHART_WIDTH / 2)}" y="${DUAL_MARGIN.top - 8}" text-anchor="middle" font-size="10" font-weight="600" style="fill: var(--danger)">▲ 上端クリップ ${clampedCount} 件（ホバーで実測値）</text>`
      : "";

  const title = xmlEscape(options.title);
  return `<svg viewBox="0 0 ${DUAL_CHART_WIDTH} ${DUAL_CHART_HEIGHT}" role="img" aria-label="${title}"${clampedAttr} style="width: 100%; height: auto; display: block;"><title>${title}</title>${yGrid}${axisHeaders}${xLabels}${lines}${legend}${clampedNote}</svg>`;
}

export interface TimelineMarker {
  /** 印の上に出す文字（例: "① 12/03"） */
  label: string;
  /** 時刻（UTC ミリ秒） */
  dateMs: number;
  color: string;
}

export interface TimelineOptions {
  title: string;
  /** 起点（今日）の時刻（UTC ミリ秒） */
  nowMs: number;
  markers: TimelineMarker[];
  /** 主な範囲（本命中央値バンド等）として帯で示す期間（UTC ミリ秒） */
  band?: { startMs: number; endMs: number };
  /** 全体レンジ（前線〜大底）として背景に細く示す期間（UTC ミリ秒） */
  overallBand?: { startMs: number; endMs: number };
}

export const TIMELINE_WIDTH = 640;
export const TIMELINE_HEIGHT = 120;
export const TIMELINE_MARGIN = { left: 28, right: 28 } as const;
const TL_AXIS_Y = 68;
/** 隣り合う印のラベルが重ならないよう、段をずらして並べる */
const TL_LABEL_ROWS = [50, 30];

/**
 * 今日から予想日までの時間軸に、印と範囲の帯を描く SVG を返す。
 * 描ける印が無い、または時刻が有限でないときは null。今日以前の印は今日の位置に寄せる。
 */
export function renderTimelineSvg(options: TimelineOptions): string | null {
  const markers = options.markers
    .filter((m) => Number.isFinite(m.dateMs))
    .sort((a, b) => a.dateMs - b.dateMs);
  if (!Number.isFinite(options.nowMs) || markers.length === 0) return null;

  const bandEndpoints = [
    options.band?.startMs,
    options.band?.endMs,
    options.overallBand?.startMs,
    options.overallBand?.endMs,
  ].filter((ms): ms is number => typeof ms === "number" && Number.isFinite(ms));

  const endMs = Math.max(...markers.map((m) => m.dateMs), ...bandEndpoints, options.nowMs + DAY_MS);
  const span = endMs - options.nowMs;
  const domainEnd = endMs + span * 0.05;
  const plotW = TIMELINE_WIDTH - TIMELINE_MARGIN.left - TIMELINE_MARGIN.right;
  const px = (ms: number): number =>
    TIMELINE_MARGIN.left +
    ((Math.min(Math.max(ms, options.nowMs), domainEnd) - options.nowMs) /
      (domainEnd - options.nowMs)) *
      plotW;
  const num = (value: number): string => String(round1(value));

  const renderBandRect = (
    range: { startMs: number; endMs: number } | undefined,
    y: number,
    height: number,
    style: string,
  ): string => {
    if (!range || !Number.isFinite(range.startMs) || !Number.isFinite(range.endMs)) return "";
    const startX = px(Math.min(range.startMs, range.endMs));
    const endX = px(Math.max(range.startMs, range.endMs));
    return `<rect x="${num(startX)}" y="${y}" width="${num(Math.max(endX - startX, 2))}" height="${height}" rx="3" style="${style}" />`;
  };

  const overallBand = renderBandRect(
    options.overallBand,
    TL_AXIS_Y - 3,
    6,
    "fill: var(--text-muted); opacity: 0.25",
  );
  const band = renderBandRect(
    options.band,
    TL_AXIS_Y - 7,
    14,
    "fill: var(--primary); opacity: 0.2",
  );

  const ticks = Array.from({ length: 4 }, (_, i) => {
    const ms = options.nowMs + (domainEnd - options.nowMs) * (i / 3);
    const x = px(ms);
    const anchor = i === 0 ? "start" : i === 3 ? "end" : "middle";
    const text = i === 0 ? "今日" : formatMonthDay(ms);
    return (
      `<line x1="${num(x)}" y1="${TL_AXIS_Y - 4}" x2="${num(x)}" y2="${TL_AXIS_Y + 4}" style="stroke: var(--text-muted)" />` +
      `<text x="${num(x)}" y="${TL_AXIS_Y + 22}" text-anchor="${anchor}" style="fill: var(--text-muted)" font-size="11">${xmlEscape(text)}</text>`
    );
  }).join("");

  const marks = markers
    .map((m, i) => {
      const x = num(px(m.dateMs));
      const labelY = TL_LABEL_ROWS[i % TL_LABEL_ROWS.length];
      return (
        `<line x1="${x}" y1="${labelY + 4}" x2="${x}" y2="${TL_AXIS_Y}" style="stroke: ${xmlEscape(m.color)}" stroke-width="1" />` +
        `<circle cx="${x}" cy="${TL_AXIS_Y}" r="6" style="fill: ${xmlEscape(m.color)}" />` +
        `<text x="${x}" y="${labelY}" text-anchor="middle" style="fill: var(--text-color)" font-size="12" font-weight="600">${xmlEscape(m.label)}</text>`
      );
    })
    .join("");

  const title = xmlEscape(options.title);
  return `<svg viewBox="0 0 ${TIMELINE_WIDTH} ${TIMELINE_HEIGHT}" role="img" aria-label="${title}" style="width: 100%; height: auto; display: block;"><title>${title}</title><line x1="${TIMELINE_MARGIN.left}" y1="${TL_AXIS_Y}" x2="${TIMELINE_WIDTH - TIMELINE_MARGIN.right}" y2="${TL_AXIS_Y}" stroke-width="2" style="stroke: var(--border-color)" />${overallBand}${band}${ticks}${marks}</svg>`;
}
