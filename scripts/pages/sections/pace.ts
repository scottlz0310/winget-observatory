// 消化ペース（作成順の待ち件数）と大底の前進ペースの描画部品

import { DEFAULT_VELOCITY_WINDOW_HOURS } from "../../../src/domain/dashboard";
import { formatJstDateTime } from "../../../src/domain/formatters";
import { QUEUE_FRONTIER_WINDOWS, type QueueFrontiers } from "../../../src/domain/queue-frontiers";
import type { VelocityMetrics } from "../../../src/models/dashboard";
import type { ExitBreakdownResult } from "../../../src/models/exit-breakdown";
import type { FrontAdvance, FrontObservation } from "../../../src/models/frontier-smoothing";
import { escapeHtml, formatNumber } from "../formatters";

const subtext = (html: string): string => `<div class="card-subtext"><span>${html}</span></div>`;

function formatFrontierMovement(days: number | null): string {
  if (days === null) return "—";
  const magnitude = Math.abs(days).toFixed(1);
  if (magnitude === "0.0") return "変化なし";
  return `${magnitude} 日分${days > 0 ? "前進" : "後退"}`;
}

export function renderQueueFrontierPace(frontiers: QueueFrontiers): string {
  const series = [
    { label: "👀 初動前線", frontier: frontiers.initial, moves: frontiers.initialMoves },
    { label: "🚀 マージ前線", frontier: frontiers.merge, moves: frontiers.mergeMoves },
  ];
  return `<table class="queue-frontier-pace">
    <caption>前線の前進ペース（全提出者・起票日時 P50）</caption>
    <thead><tr><th scope="col">前線</th>${QUEUE_FRONTIER_WINDOWS.map(({ label }) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
    <tbody>${series
      .map(
        ({ label, frontier, moves }) => `<tr>
      <th scope="row">${label}${frontier ? `<small>${escapeHtml(formatJstDateTime(frontier.createdMs))} JST・${formatNumber(frontier.sampleCount)} 件<br>${escapeHtml(frontier.scope)}</small>` : "<small>未観測</small>"}</th>
      ${moves.map((days) => `<td>${formatFrontierMovement(days)}</td>`).join("")}
    </tr>`,
      )
      .join("")}</tbody>
  </table>`;
}

/** 内訳がペースと同じ 2 観測を比較しているかを判定する（合計が食い違う内訳を出さないための SSoT） */
export function isMatchingExitBreakdown(
  velocity: VelocityMetrics,
  exit: ExitBreakdownResult | undefined,
): exit is Extract<ExitBreakdownResult, { available: true }> {
  return (
    !!exit &&
    exit.available &&
    exit.hours === velocity.sampleHours &&
    exit.counts.created === velocity.consumedCount
  );
}

/** 内訳は、ペースと同じ 2 観測を比較している場合に限って表示する（合計が食い違う内訳を出さない） */
function formatPaceBreakdown(velocity: VelocityMetrics, exit: ExitBreakdownResult): string {
  if (!isMatchingExitBreakdown(velocity, exit)) {
    return "内訳: —";
  }
  const { merged, closed, other } = exit.perDay;
  return `うちマージ ${merged.toFixed(1)} ／ クローズ ${closed.toFixed(1)} ／ その他 ${other.toFixed(1)} 件/日`;
}

/** 作成順の待ち件数 KPI に添える、168h 移動平均の消化ペースと割返し目安 */
export function renderQueuePace(
  velocity: VelocityMetrics,
  currentAhead: number,
  exit: ExitBreakdownResult,
): string {
  const { velocityPerDay, etaDays, sampleHours } = velocity;
  if (velocityPerDay === null) {
    return subtext(`${DEFAULT_VELOCITY_WINDOW_HOURS}h 平均ペース: —`);
  }

  const window =
    sampleHours >= DEFAULT_VELOCITY_WINDOW_HOURS
      ? `${DEFAULT_VELOCITY_WINDOW_HOURS}h 平均`
      : `直近 ${(sampleHours / 24).toFixed(1)} 日の平均（${DEFAULT_VELOCITY_WINDOW_HOURS}h まで蓄積中）`;
  let eta = "割返し目安 —";
  if (velocityPerDay <= 0) {
    eta = "割返し目安 —（停滞・後退中）";
  } else if (etaDays !== null) {
    eta = `割返し目安 約 ${etaDays} 日（${formatNumber(currentAhead)} 件 ÷ ${velocityPerDay}。基準 PR より前の全オープン PR が今の速度で抜ける場合）`;
  }

  return [
    subtext(`${window} <strong>${velocityPerDay} 件/日</strong>`),
    subtext(formatPaceBreakdown(velocity, exit)),
    subtext(eta),
  ].join("");
}

function formatFrontPoint(point: FrontObservation, repo: string): string {
  const created = formatJstDateTime(point.createdMs).slice(5).replace("-", "/");
  return `<a href="https://github.com/${escapeHtml(repo)}/pull/${point.pr}" target="_blank" rel="noopener noreferrer">#${point.pr}</a> ${escapeHtml(created)}`;
}

/** 予想の前提（大底は 1 日に起票 1 日分進む）と比べるための、大底の前進実績 */
export function renderFrontAdvance(advance: FrontAdvance, repo: string): string {
  const { today, weeklyDaysPerDay } = advance;
  let todayText = "今日（直近 24h）の大底の前進: —";
  if (today) {
    const days = Number(today.daysPerDay.toFixed(2));
    const movement =
      days > 0
        ? `は起票 <strong>${days.toFixed(2)} 日分</strong>前進`
        : days < 0
          ? `は起票 <strong>${Math.abs(days).toFixed(2)} 日分</strong>後退`
          : "は起票日が進んでいない";
    todayText = `今日（直近 24h）${movement}（${formatFrontPoint(today.from, repo)} → ${formatFrontPoint(today.to, repo)}）`;
  }
  const weekly = weeklyDaysPerDay === null ? "—" : `${weeklyDaysPerDay.toFixed(2)} 日分/日`;
  return subtext(`${todayText} ／ 7 日平均 ${weekly}（予想の前提 1.0）`);
}
