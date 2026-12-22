// 作成順の待ち件数を起票日（JST）ごとの健康・非健康の積み上げ横棒で描画するセクション

import {
  formatJstDate,
  formatJstDateTime,
  formatMonthDay,
  HOUR_MS,
  round1,
} from "../../../src/domain/formatters";
import { buildQueueHistogram } from "../../../src/domain/queue-distribution";
import type { QueueFrontier, QueueFrontiers } from "../../../src/domain/queue-frontiers";
import type { VelocityMetrics } from "../../../src/models/dashboard";
import type { ExitBreakdownResult } from "../../../src/models/exit-breakdown";
import type {
  QueueAnchorKind,
  QueueDistribution,
  QueueHistogram,
  QueueWallDensity,
} from "../../../src/models/queue-distribution";
import { escapeHtml, formatNumber } from "../formatters";
import { isMatchingExitBreakdown } from "./pace";

const HEADING = '<h2 class="section-title">🧱 起票日ごとの待ち件数分布</h2>';
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

const ANCHOR_LABELS: Record<
  QueueAnchorKind,
  { short: string; rangePrefix: string; subject: string }
> = {
  "initial-frontier": {
    short: "初動前線",
    rangePrefix: "初動前線",
    subject: "初動前線",
  },
  "initial-frontier-first-timer": {
    short: "初動前線（初回提出者）",
    rangePrefix: "初動前線（初回提出者）",
    subject: "初動前線（初回提出者）",
  },
  "healthy-p95": {
    short: "健康PR下端(P95)",
    rangePrefix: "健康PR下端(P95)",
    subject: "健康PR下端(P95)",
  },
  "smoothed-bottom": {
    short: "平滑正常底",
    rangePrefix: "平滑正常底",
    subject: "平滑正常底",
  },
  "healthy-bottom": {
    short: "大底",
    rangePrefix: "大底",
    subject: "健康的大底",
  },
};

function frontierMarker(kind: "initial" | "merge", frontier: QueueFrontier | null) {
  if (!frontier) return null;
  const name = kind === "initial" ? "👀 初動前線" : "🚀 マージ前線";
  return {
    date: formatJstDate(frontier.createdMs),
    html: `<span class="queue-dist-frontier queue-dist-frontier--${kind}">${name}
      ${escapeHtml(formatJstDateTime(frontier.createdMs))} JST
      <small>（${escapeHtml(frontier.scope)}・${formatNumber(frontier.sampleCount)} 件）</small></span>`,
  };
}

function renderFrontierGap(frontiers: QueueFrontiers): string {
  const { gapDays, gapWeeklyChange, initial, merge } = frontiers;
  const change =
    gapWeeklyChange === null
      ? "—"
      : Math.abs(gapWeeklyChange).toFixed(1) === "0.0"
        ? "変化なし"
        : `${Math.abs(gapWeeklyChange).toFixed(1)} 日${gapWeeklyChange > 0 ? "拡大" : "縮小"}`;
  const order =
    initial && merge && initial.createdMs < merge.createdMs
      ? "（マージ前線の起票日時が新しい）"
      : "";
  return `<p class="queue-dist-frontier-gap">前線間 <strong>${gapDays === null ? "—" : `${gapDays.toFixed(1)} 日`}</strong>${order}・7日前比 ${change}</p>
    <p class="section-note queue-dist-note">帯の幅は、別々の PR 集団の起票日時中央値の間隔です。</p>`;
}

/** "YYYY-MM-DD"（JST の日付）を "MM/DD(曜)" にする */
function formatDayLabel(date: string): string {
  const [, month, day] = date.split("-");
  return `${month}/${day}(${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]})`;
}

function renderBarRow(params: {
  label: string;
  tooltipLabel: string;
  dateAttr?: string;
  healthy: number;
  unhealthy: number;
  max: number;
  markers: string[];
  frontiers?: string[];
  inBand?: boolean;
}): string {
  const {
    label,
    tooltipLabel,
    dateAttr,
    healthy,
    unhealthy,
    max,
    markers,
    frontiers = [],
    inBand,
  } = params;
  const total = healthy + unhealthy;
  const width = (count: number): string => `${((count / max) * 100).toFixed(2)}%`;
  const tooltip = `${tooltipLabel}: 合計 ${total} 件（健康 ${healthy} 件・非健康 ${unhealthy} 件）`;
  const dateDataAttr = dateAttr ? ` data-queue-date="${escapeHtml(dateAttr)}"` : "";

  return `<li class="queue-dist-row${inBand ? " queue-dist-row--frontier-band" : ""}"${dateDataAttr} title="${escapeHtml(tooltip)}">
        ${frontiers.join("")}
        <span class="queue-dist-label">${escapeHtml(label)}</span>
        <span class="queue-dist-track" aria-hidden="true"><span class="queue-dist-healthy" style="width: ${width(healthy)}"></span><span class="queue-dist-unhealthy" style="width: ${width(unhealthy)}"></span></span>
        <span class="queue-dist-count"><strong>${formatNumber(total)}</strong> <small>${formatNumber(healthy)} / ${formatNumber(unhealthy)}</small></span>
        ${markers.map((m) => `<span class="queue-dist-marker">${m}</span>`).join("")}
      </li>`;
}

function renderRows(
  histogram: QueueHistogram,
  distribution: QueueDistribution,
  repo: string,
  targetPrNum: number | string | null,
  queueFrontiers?: QueueFrontiers,
): string {
  const { older, days, front } = histogram;
  const max = Math.max(
    1,
    older ? older.healthy + older.unhealthy : 0,
    ...days.map((d) => d.Healthy + d.Unhealthy),
  );
  const prLink = (num: number | string): string =>
    `<a href="https://github.com/${escapeHtml(repo)}/pull/${escapeHtml(num)}" target="_blank" rel="noopener noreferrer">#${escapeHtml(num)}</a>`;
  const frontMarker = `⚓ 健康的大底 ${prLink(distribution.FrontNumber)}（${escapeHtml(formatJstDateTime(distribution.FrontCreatedAt))} 起票）`;

  const rows: string[] = [];
  const firstDay = days[0]?.Date ?? "";
  const lastDay = days.at(-1)?.Date ?? "";
  const frontiers = queueFrontiers
    ? [
        frontierMarker("initial", queueFrontiers.initial),
        frontierMarker("merge", queueFrontiers.merge),
      ].filter((marker) => marker !== null)
    : [];
  const visible = frontiers.filter(({ date }) => date >= firstDay && date <= lastDay);
  const band =
    queueFrontiers?.gapDays != null && visible.length === 2
      ? visible.map(({ date }) => date).sort()
      : [];
  for (const marker of frontiers.filter(({ date }) => date < firstDay)) {
    rows.push(`<li>${marker.html} <small>（表示範囲より前）</small></li>`);
  }
  if (older) {
    const label = `〜${formatMonthDay(Date.parse(`${older.endDate}T00:00:00+09:00`))} 以前`;
    rows.push(
      renderBarRow({
        label,
        tooltipLabel: label,
        healthy: older.healthy,
        unhealthy: older.unhealthy,
        max,
        markers: front?.bucket === "older" ? [frontMarker] : [],
      }),
    );
  }

  days.forEach((day, index) => {
    const markers: string[] = [];
    if (front?.bucket === "day" && front.date === day.Date) markers.push(frontMarker);
    if (index === days.length - 1) {
      markers.push(
        targetPrNum !== null
          ? `🎯 基準 PR ${prLink(targetPrNum)}（${escapeHtml(formatJstDateTime(distribution.BaseCreatedAt))} 起票・この時刻より前まで）`
          : `📍 観測時点（${escapeHtml(formatJstDateTime(distribution.BaseCreatedAt))} までの全オープン PR）`,
      );
    }
    rows.push(
      renderBarRow({
        label: formatDayLabel(day.Date),
        tooltipLabel: day.Date,
        dateAttr: day.Date,
        healthy: day.Healthy,
        unhealthy: day.Unhealthy,
        max,
        markers,
        frontiers: visible.filter(({ date }) => date === day.Date).map(({ html }) => html),
        inBand: band.length === 2 && day.Date >= band[0] && day.Date < band[1],
      }),
    );
  });
  for (const marker of frontiers.filter(({ date }) => date > lastDay)) {
    rows.push(`<li>${marker.html} <small>（表示範囲より後）</small></li>`);
  }
  return rows.join("\n      ");
}

/** 短い正の区間が丸めで実測ペースと大きく食い違わないよう、正の分母を整形する */
function formatDensitySpan(density: QueueWallDensity): string {
  if (density.spanDays >= 1) {
    return `${density.spanDays} 日`;
  }
  if (density.spanMs >= HOUR_MS) {
    return `${round1(density.spanMs / HOUR_MS)} 時間`;
  }
  const totalSeconds = Math.max(1, Math.round(density.spanMs / 1000));
  if (totalSeconds >= 3600) {
    return "1 時間";
  }
  if (totalSeconds >= 60) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return seconds === 0 ? `${minutes} 分` : `${minutes} 分 ${seconds} 秒`;
  }
  return `${totalSeconds} 秒`;
}

function renderWallVsPaceSummary(
  histogram: QueueHistogram,
  isGlobalMode: boolean,
  velocity?: VelocityMetrics,
  exitBreakdown?: ExitBreakdownResult,
): string {
  const { density, anchor } = histogram;
  const label = ANCHOR_LABELS[anchor.kind];
  const spanTitle = isGlobalMode
    ? `${label.rangePrefix}〜観測時点の平均壁の厚み`
    : `${label.rangePrefix}〜基準 PR の平均壁の厚み`;
  let wallText: string;
  if (density) {
    const spanText = formatDensitySpan(density);
    const tooltip = `${label.short}起票日（${density.anchorDate} 00:00 JST）以降に起票された健康 PR ${formatNumber(density.healthyCount)} 件 ÷ 同日 00:00 JST からの経過期間（${spanText}）`;
    wallText = `<span title="${escapeHtml(tooltip)}">${escapeHtml(spanTitle)}: <strong>約 ${density.healthyPerDay.toFixed(1)} 件/日</strong>（${escapeHtml(label.short)}以降の健康 ${formatNumber(density.healthyCount)} 件 ÷ ${escapeHtml(spanText)}）</span>`;
  } else {
    wallText = isGlobalMode
      ? `${escapeHtml(label.subject)}は観測時点以降のため平均壁の厚みは未算出`
      : `${escapeHtml(label.subject)}は基準 PR の起票日時を通過済み`;
  }

  let paceText = "現在の消化ペース: —";
  if (velocity && velocity.velocityPerDay !== null) {
    const mergedText = isMatchingExitBreakdown(velocity, exitBreakdown)
      ? `（うちマージ ${exitBreakdown.perDay.merged.toFixed(1)} 件/日）`
      : "";
    paceText = `現在の消化ペース: <strong>${velocity.velocityPerDay} 件/日</strong>${mergedText}`;
  }

  return `${wallText} <span class="queue-dist-vs">vs</span> ${paceText}`;
}

/** 分布が未収集の旧スナップショットでは、その旨だけを表示する */
export function renderQueueDistributionSection(params: {
  distribution: QueueDistribution | undefined;
  smoothedFrontMs: number | null;
  repo: string;
  targetPrNum: number | string | null;
  velocity?: VelocityMetrics;
  exitBreakdown?: ExitBreakdownResult;
  queueFrontiers?: QueueFrontiers;
  initialFrontierMs?: number | null;
  initialFrontierSampleCount?: number | null;
  firstTimerInitialFrontierMs?: number | null;
  firstTimerInitialFrontierSampleCount?: number | null;
}): string {
  const {
    distribution,
    smoothedFrontMs,
    repo,
    targetPrNum,
    velocity,
    exitBreakdown,
    queueFrontiers,
    initialFrontierMs,
    initialFrontierSampleCount,
    firstTimerInitialFrontierMs,
    firstTimerInitialFrontierSampleCount,
  } = params;
  if (!distribution) {
    return `<section>${HEADING}
    <p class="section-note">起票日別の分布は、次回の観測から表示します。</p></section>`;
  }

  const isGlobalMode = targetPrNum === null;
  const resolvedInitialFrontierMs = initialFrontierMs ?? queueFrontiers?.initial?.createdMs ?? null;
  const resolvedInitialFrontierSampleCount =
    initialFrontierSampleCount !== undefined
      ? initialFrontierSampleCount
      : queueFrontiers?.initial?.sampleCount;
  const histogram = buildQueueHistogram(distribution, {
    initialFrontierMs: resolvedInitialFrontierMs,
    initialFrontierSampleCount: resolvedInitialFrontierSampleCount,
    firstTimerInitialFrontierMs,
    firstTimerInitialFrontierSampleCount,
    mergeFrontierMs: queueFrontiers?.merge?.createdMs ?? null,
    smoothedFrontMs,
  });
  const {
    total,
    healthy,
    healthySinceAnchor,
    healthyOlderThanAnchor,
    unhealthySinceAnchor,
    unhealthyOlderThanAnchor,
  } = histogram.totals;
  const anchorShort = ANCHOR_LABELS[histogram.anchor.kind].short;
  const frontNote = histogram.front
    ? ""
    : '<p class="section-note queue-dist-note">健康的大底は基準 PR の起票日時を通過しています。</p>';
  const wallVsPace = renderWallVsPaceSummary(histogram, isGlobalMode, velocity, exitBreakdown);
  const scopeNote = isGlobalMode
    ? "現在の全オープン New-Package PR を起票日（JST）ごとに積み上げています（常時展開）。非健康は阻害ラベル付き・検証未完了の PR で、解消すると待ち行列に戻ります。"
    : "作成順の待ち件数（基準 PR より前の全オープン PR）を起票日（JST）ごとに積み上げています。非健康は阻害ラベル付き・検証未完了の PR で、解消すると待ち行列に戻ります。";

  return `<section class="queue-dist-section">${HEADING}
    <div class="card queue-dist-card">
      <div class="queue-dist-summary-header">
        <div class="queue-dist-summary-main">
          <div class="queue-dist-asymmetry">${wallVsPace}</div>
          ${queueFrontiers ? renderFrontierGap(queueFrontiers) : ""}
          <div class="queue-dist-summary">${escapeHtml(anchorShort)}以降（${escapeHtml(histogram.anchor.date)}〜）: <span class="queue-dist-key queue-dist-healthy"></span>健康 <strong>${formatNumber(healthySinceAnchor)}</strong> 件 ＋ <span class="queue-dist-key queue-dist-unhealthy"></span>非健康 <strong>${formatNumber(unhealthySinceAnchor)}</strong> 件 ／ ${escapeHtml(anchorShort)}より古い: 健康 <strong>${formatNumber(healthyOlderThanAnchor)}</strong> 件 ＋ 非健康 <strong>${formatNumber(unhealthyOlderThanAnchor)}</strong> 件 ＝ 合計 <strong>${formatNumber(total)}</strong> 件（健康 ${formatNumber(healthy)} / 非健康 ${formatNumber(total - healthy)}）</div>
        </div>
      </div>
      <div class="queue-dist-body">
        <p class="section-note queue-dist-note">${scopeNote}</p>
        ${frontNote}<ol class="queue-dist">
        ${renderRows(histogram, distribution, repo, targetPrNum, queueFrontiers)}
        </ol>
        <p class="queue-dist-legend">右の数値は「合計　健康 / 非健康」です。</p>
      </div>
    </div></section>`;
}
