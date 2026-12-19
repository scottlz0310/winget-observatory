// 初動・マージ前線の前進速度を「等速 FIFO = 1.0 日/日」基準で描く、24h ペース（棒）＋ 7d 移動平均（線）のチャート

import { formatJstDateTime, round1 } from "../../../src/domain/formatters";
import {
  classifyFrontierSpeed,
  FRONTIER_SPEED_BASELINE,
  type FrontierSpeed,
  type FrontierSpeedKind,
  type FrontierSpeedPoint,
  type FrontierSpeedSeries,
  frontierSpeedAxisLimit,
  latestFrontierSpeedPoint,
} from "../../../src/domain/frontier-speed";
import { escapeHtml } from "../formatters";

const WIDTH = 640;
const HEIGHT = 250;
const MARGIN = { left: 44, right: 14, top: 22, bottom: 28 };
const BAR_SLOT_RATIO = 0.34;
const ACCUMULATING = "サンプル蓄積中";
/** ラベルが棒・線と重なっても読めるよう、背景色の縁取りを付ける */
const LABEL_HALO =
  "paint-order: stroke; stroke: var(--card-bg); stroke-width: 3px; stroke-linejoin: round;";

const SERIES_STYLE: Record<FrontierSpeedKind, { name: string; color: string }> = {
  initial: { name: "👀 初動前線", color: "var(--primary)" },
  merge: { name: "🚀 マージ前線", color: "var(--warning)" },
};

const DIRECTION_LABEL = {
  accelerating: "▲ 加速",
  decelerating: "▼ 減速",
  steady: "＝ 等速",
} as const;

function formatSpeed(value: number): string {
  const text = Math.abs(value).toFixed(2);
  if (Number(text) === 0) return "0.00";
  return `${value > 0 ? "+" : "−"}${text}`;
}

function describeSpeed(value: number | null): string {
  if (value === null) return `—（${ACCUMULATING}）`;
  return `${formatSpeed(value)} 日/日（${DIRECTION_LABEL[classifyFrontierSpeed(value)]}）`;
}

function formatMonthDayLabel(date: string): string {
  return `${date.slice(5, 7)}/${date.slice(8, 10)}`;
}

function renderReadout(series: FrontierSpeedSeries): string {
  const { name, color } = SERIES_STYLE[series.kind];
  const latest = latestFrontierSpeedPoint(series);
  return `<li class="speed-readout-item" style="--speed-color: ${color}">
        <span class="speed-readout-name">${name}</span>
        <span>24h <strong>${describeSpeed(latest?.pace24h ?? null)}</strong></span>
        <span>7d 平均 <strong>${describeSpeed(latest?.movingAverage7d ?? null)}</strong></span>
      </li>`;
}

function slotTooltip(speed: FrontierSpeed, index: number): string {
  const lines = [speed.dates[index]];
  for (const series of [speed.initial, speed.merge]) {
    const point = series.points[index];
    const observed =
      point.observedMs === null ? "観測なし" : `${formatJstDateTime(point.observedMs)} JST`;
    lines.push(
      `${SERIES_STYLE[series.kind].name}（${observed}）: 24h ${describeSpeed(point.pace24h)} ／ 7d 平均 ${describeSpeed(point.movingAverage7d)}`,
    );
  }
  return lines.join("\n");
}

/** 欠損（null）で線を切り、連続した区間ごとの点列にする */
function splitSegments(
  points: readonly FrontierSpeedPoint[],
  pick: (point: FrontierSpeedPoint) => number | null,
): { index: number; value: number }[][] {
  const segments: { index: number; value: number }[][] = [];
  let current: { index: number; value: number }[] = [];
  points.forEach((point, index) => {
    const value = pick(point);
    if (value === null) {
      if (current.length > 0) segments.push(current);
      current = [];
    } else {
      current.push({ index, value });
    }
  });
  if (current.length > 0) segments.push(current);
  return segments;
}

function renderChartSvg(speed: FrontierSpeed): string {
  const count = speed.dates.length;
  const all = [speed.initial, speed.merge].flatMap((series) =>
    series.points.flatMap((point) => [point.pace24h, point.movingAverage7d]),
  );
  const limit = frontierSpeedAxisLimit(all.filter((value) => value !== null));
  const plotW = WIDTH - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const slotW = plotW / count;
  const num = (value: number): string => String(round1(value));
  const clamp = (value: number): number => Math.min(limit, Math.max(-limit, value));
  const px = (index: number): number => MARGIN.left + (index + 0.5) * slotW;
  const py = (value: number): number =>
    MARGIN.top + (1 - (clamp(value) + limit) / (2 * limit)) * plotH;
  const baselineY = py(FRONTIER_SPEED_BASELINE);

  const ticks = [-limit, -limit / 2, 0, limit / 2, limit]
    .map(
      (tick) =>
        `<line x1="${MARGIN.left}" y1="${num(py(tick))}" x2="${WIDTH - MARGIN.right}" y2="${num(py(tick))}" style="stroke: var(--border-color)" />` +
        `<text x="${MARGIN.left - 6}" y="${num(py(tick) + 4)}" text-anchor="end" font-size="11" style="fill: var(--text-muted)">${tick.toFixed(Number.isInteger(tick) ? 0 : 1)}</text>`,
    )
    .join("");

  const xLabels = [0, Math.floor((count - 1) / 2), count - 1]
    .map((index, order) => {
      const anchor = order === 0 ? "start" : order === 2 ? "end" : "middle";
      return `<text x="${num(px(index))}" y="${HEIGHT - 8}" text-anchor="${anchor}" font-size="11" style="fill: var(--text-muted)">${formatMonthDayLabel(speed.dates[index])}</text>`;
    })
    .join("");

  const zoneLabels =
    `<text x="${MARGIN.left + 4}" y="${MARGIN.top + 11}" font-size="11" font-weight="600" style="fill: var(--text-muted); ${LABEL_HALO}">${DIRECTION_LABEL.accelerating}（基準線より上）</text>` +
    `<text x="${MARGIN.left + 4}" y="${HEIGHT - MARGIN.bottom - 5}" font-size="11" font-weight="600" style="fill: var(--text-muted); ${LABEL_HALO}">${DIRECTION_LABEL.decelerating}（基準線より下）</text>`;

  const baselineLine = `<line x1="${MARGIN.left}" y1="${num(baselineY)}" x2="${WIDTH - MARGIN.right}" y2="${num(baselineY)}" stroke-width="1.5" stroke-dasharray="5 4" data-speed-baseline="${FRONTIER_SPEED_BASELINE}" style="stroke: var(--text-color)" />`;

  const baselineLabel = `<text x="${WIDTH - MARGIN.right - 2}" y="${num(baselineY - 4)}" text-anchor="end" font-size="11" font-weight="600" style="fill: var(--text-color); ${LABEL_HALO}">${FRONTIER_SPEED_BASELINE.toFixed(1)} 日/日（等速 FIFO）</text>`;

  const barW = slotW * BAR_SLOT_RATIO;
  const seriesDrawings = [speed.initial, speed.merge].map((series, order) => {
    const { color, name } = SERIES_STYLE[series.kind];
    const offset = order === 0 ? -barW : 0;
    const bars = series.points
      .map((point, index) => {
        if (point.pace24h === null) return "";
        const clipped = Math.abs(point.pace24h) > limit;
        const y = py(point.pace24h);
        const top = Math.min(y, baselineY);
        const height = Math.max(Math.abs(y - baselineY), 1);
        const mark = clipped
          ? `<text x="${num(px(index) + offset + barW / 2)}" y="${num(point.pace24h > 0 ? y - 2 : y + 10)}" text-anchor="middle" font-size="10" style="fill: var(--danger)">${point.pace24h > 0 ? "▲" : "▼"}</text>`
          : "";
        return `<rect x="${num(px(index) + offset)}" y="${num(top)}" width="${num(barW)}" height="${num(height)}" data-speed-bar="${series.kind}" data-clipped="${clipped}" style="fill: ${color}; opacity: 0.7" />${mark}`;
      })
      .join("");
    const lines = splitSegments(series.points, (point) => point.movingAverage7d)
      .map((segment) => {
        const first = segment[0];
        if (segment.length === 1) {
          return `<circle cx="${num(px(first.index))}" cy="${num(py(first.value))}" r="3" data-speed-average="${series.kind}" style="fill: ${color}" />`;
        }
        const coords = segment
          .map(({ index, value }) => `${num(px(index))},${num(py(value))}`)
          .join(" ");
        return `<polyline points="${coords}" fill="none" stroke-width="2.5" stroke-linejoin="round" data-speed-average="${series.kind}" style="stroke: ${color}" />`;
      })
      .join("");
    const clippedAverages = series.points
      .flatMap((point, index) => {
        const value = point.movingAverage7d;
        if (value === null || Math.abs(value) <= limit) return [];
        const above = value > 0;
        return `<text x="${num(px(index))}" y="${num(py(value) + (above ? -4 : 12))}" text-anchor="middle" font-size="10" data-clipped-average="${series.kind}" style="fill: var(--danger)">${above ? "▲" : "▼"}</text>`;
      })
      .join("");
    return `<g aria-label="${escapeHtml(name)}">${bars}${lines}${clippedAverages}</g>`;
  });

  const hits = speed.dates
    .map(
      (_, index) =>
        `<rect x="${num(MARGIN.left + index * slotW)}" y="${MARGIN.top}" width="${num(slotW)}" height="${num(plotH)}" fill="transparent"><title>${escapeHtml(slotTooltip(speed, index))}</title></rect>`,
    )
    .join("");

  const summary = [speed.initial, speed.merge]
    .map((series) => {
      const latest = latestFrontierSpeedPoint(series);
      return `${SERIES_STYLE[series.kind].name} 24h ${describeSpeed(latest?.pace24h ?? null)}`;
    })
    .join("、");
  const title = escapeHtml(`前線の前進速度（1.0 日/日が等速 FIFO）。最新: ${summary}`);
  return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${title}" style="width: 100%; height: auto; display: block;"><title>${title}</title>${ticks}${baselineLine}${seriesDrawings.join("")}${zoneLabels}${baselineLabel}${xLabels}${hits}</svg>`;
}

/** 前線の前進速度チャート。観測が 1 日も無ければ、その旨だけを示す */
export function renderFrontierSpeedChart(speed: FrontierSpeed): string {
  const heading = '<div class="speed-chart-title">前線の前進速度（起票日 P50 ・全提出者）</div>';
  if (speed.dates.length === 0) {
    return `<div class="speed-chart">${heading}<p class="section-note">観測が蓄積されると表示します。</p></div>`;
  }
  return `<div class="speed-chart">
      ${heading}
      <ul class="speed-readout">
        ${renderReadout(speed.initial)}
        ${renderReadout(speed.merge)}
      </ul>
      ${renderChartSvg(speed)}
      <p class="section-note speed-chart-note">棒は 24h の前進ペース、線は 7d 移動平均（日/日）。1.0 日/日 は実時間 1 日で起票日が 1 日分進む等速 FIFO で、点線より上が加速、下が減速です。比較できない区間（${ACCUMULATING}・欠測・定義変更をまたぐ区間）は 0 にせず空白・断線で示し、軸に収まらない値は端に寄せて ▲▼ で示します（ホバーで実測値）。</p>
    </div>`;
}
