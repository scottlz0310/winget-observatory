/**
 * 任意 PR 照会結果のプレゼンテーション・表示分岐・HTML 組み立てを担う純粋関数群。
 * DOM や fetch などのブラウザ I/O には一切依存しない。
 */

import type { QueueAnchorKind } from "../models/queue-distribution";
import { DAY_MS, round1 } from "./formatters";
import {
  AZURE_PIPELINE_PASSED_LABEL,
  isBlockedLabel,
  NEW_MANIFEST_LABEL,
  NEW_PACKAGE_LABEL,
  VALIDATION_COMPLETED_LABEL,
} from "./labels";
import {
  LANE_LABEL_CANDIDATE_LIMIT,
  LANE_LABEL_CREATED_LOOKBACK_DAYS,
  LANE_LABEL_WINDOW_HOURS,
} from "./pipeline-front";
import {
  calculatePrLookupEstimate,
  DEFAULT_LOOKUP_REPO,
  evaluatePrHealth,
  type LookupPrData,
  type ObservatoryLookupContext,
  type PrHealthEvaluation,
} from "./pr-lookup";

export interface GitHubRestPullResponse {
  number: number;
  title?: string | null;
  html_url?: string | null;
  state: "open" | "closed";
  draft?: boolean;
  created_at: string;
  updated_at?: string | null;
  merged_at?: string | null;
  closed_at?: string | null;
  labels?: Array<{ name?: string | null } | null> | null;
}

export interface RenderedLookupResult {
  html: string;
  highlightJstDate: string | null;
}

const JST_OFFSET_MS = 9 * 3_600_000;
const PRIMARY_LABEL_SET = new Set<string>([
  NEW_PACKAGE_LABEL,
  NEW_MANIFEST_LABEL,
  VALIDATION_COMPLETED_LABEL,
]);

export function escapeLookupHtml(value: unknown): string {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatLookupJstDate(ms: number): string {
  const d = new Date(ms + JST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatLookupJstDateTime(ms: number): string {
  const d = new Date(ms + JST_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${formatLookupJstDate(ms)} ${hh}:${mm}`;
}

function formatMonthDay(ms: number): string {
  const d = new Date(ms + JST_OFFSET_MS);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** 中央値〜P75 の目安。未観測や、項目がない旧形式の観測データでは null */
function formatHoursRange(
  median: number | null | undefined,
  p75: number | null | undefined,
): string | null {
  if (typeof median !== "number") return null;
  return typeof p75 === "number" && p75 > median
    ? `約 ${median}〜${p75} 時間`
    : `約 ${median} 時間`;
}

function formatEtaDays(days: number): string {
  if (days <= 0) return "到達見込み";
  return `残り約 ${days} 日`;
}

export function formatLookupElapsedText(evaluation: PrHealthEvaluation): string {
  if (evaluation.elapsedHours !== null && evaluation.elapsedHours < 24) {
    return `約 ${evaluation.elapsedHours} 時間`;
  }
  if (evaluation.elapsedDays !== null) {
    return `${evaluation.elapsedDays} 日`;
  }
  return "-";
}

export function toLookupPrData(pr: GitHubRestPullResponse): LookupPrData {
  const labels = Array.isArray(pr.labels)
    ? pr.labels.map((l) => l?.name).filter((name): name is string => Boolean(name))
    : [];
  return {
    number: pr.number,
    title: pr.title || "(無題)",
    htmlUrl: pr.html_url || "",
    state: pr.state,
    draft: Boolean(pr.draft),
    createdAt: pr.created_at,
    updatedAt: pr.updated_at || pr.created_at,
    mergedAt: pr.merged_at ?? null,
    closedAt: pr.closed_at ?? null,
    labels,
  };
}

/**
 * GitHub REST API 照会エラー時のユーザー向けメッセージを純粋に生成する。
 */
export function formatLookupApiError(
  prNum: number,
  expectedRepo: string,
  status: number,
  rateLimitResetHeader: string | null,
): string {
  if (status === 404) {
    return `#${prNum} は ${expectedRepo} に見つかりませんでした。PR 番号をご確認ください。`;
  }
  if (status === 403 || status === 429) {
    const resetSeconds = rateLimitResetHeader ? Number(rateLimitResetHeader) : null;
    const resetText =
      resetSeconds !== null && Number.isFinite(resetSeconds) && resetSeconds > 0
        ? `（リセット予定: ${formatLookupJstDateTime(resetSeconds * 1000)} JST）`
        : "";
    return `GitHub API の未認証レート制限（60回/時）に達しました${resetText}。しばらく待ってから再試行してください。`;
  }
  return `GitHub API 照会に失敗しました（HTTP ${status}）。`;
}

export function buildStatusBadgesHtml(evaluation: PrHealthEvaluation): string {
  const badges: string[] = [];

  if (evaluation.lane === "new-package") {
    badges.push('<span class="pr-meta-badge is-lane-package">📦 初回提出（New-Package）</span>');
  } else if (evaluation.lane === "new-version") {
    badges.push('<span class="pr-meta-badge is-lane-version">🔄 既存更新（New version）</span>');
  } else {
    badges.push(
      '<span class="pr-meta-badge is-lane-pending">⏳ トリアージ待機中（ラベル未付与）</span>',
    );
  }

  if (evaluation.status !== "merged" && evaluation.status !== "closed") {
    if (evaluation.hasValidationCompleted && evaluation.hasAzurePipelinePassed) {
      badges.push(
        `<span class="pr-meta-badge is-pipeline-auto">✅ 自動検証通過（${AZURE_PIPELINE_PASSED_LABEL}）</span>`,
      );
    } else if (evaluation.hasValidationCompleted && !evaluation.hasAzurePipelinePassed) {
      badges.push(
        `<span class="pr-meta-badge is-pipeline-manual">🛡️ 手動検証等で通過の可能性（${AZURE_PIPELINE_PASSED_LABEL} なし）</span>`,
      );
    } else if (!evaluation.hasValidationCompleted && evaluation.hasAzurePipelinePassed) {
      badges.push(
        `<span class="pr-meta-badge is-pipeline-pending">🔄 パイプライン通過済み・完了ラベル付与待ち</span>`,
      );
    }
  }

  return `<div class="pr-lookup-badges">${badges.join("")}</div>`;
}

const LOOKUP_DISTANCE_LABELS: Record<
  QueueAnchorKind,
  { metricSuffix: string; gapPrefix: string; reachedText: string }
> = {
  "initial-frontier-first-timer": {
    metricSuffix: "初動前線（初回提出者）との距離",
    gapPrefix: "初動前線（初回提出者）",
    reachedText: "初動前線（初回提出者）に到達済み",
  },
  "initial-frontier": {
    metricSuffix: "初動前線（全提出者）との距離",
    gapPrefix: "初動前線（全提出者）",
    reachedText: "初動前線（全提出者）に到達済み",
  },
  "healthy-p95": {
    metricSuffix: "健康PR下端(P95)との距離",
    gapPrefix: "健康PR下端(P95)",
    reachedText: "健康PR下端(P95)ライン到達済み",
  },
  "smoothed-bottom": {
    metricSuffix: "平滑正常底との距離",
    gapPrefix: "平滑正常底",
    reachedText: "平滑正常底ライン到達済み",
  },
  "healthy-bottom": {
    metricSuffix: "大底との距離",
    gapPrefix: "大底",
    reachedText: "大底ライン到達済み",
  },
};

function buildNewPackageMetricsHtml(
  prData: LookupPrData,
  evaluation: PrHealthEvaluation,
  ctx: ObservatoryLookupContext,
  nowMs: number,
  createdMs: number,
): string {
  const est = calculatePrLookupEstimate(prData.createdAt, ctx, nowMs);

  let aheadHtml = "分布データ未観測";
  if (est.aheadTotalEstimate !== null) {
    aheadHtml =
      `<strong>約 ${est.aheadTotalEstimate.toLocaleString()} 件</strong>` +
      `（健康 ${(est.aheadHealthyEstimate ?? 0).toLocaleString()} / 非健康 ${(est.aheadUnhealthyEstimate ?? 0).toLocaleString()}）` +
      (est.sameDayTotal && est.sameDayTotal > 0 && est.createdJstDate
        ? `<div class="card-subtext">同日（${escapeLookupHtml(est.createdJstDate)}）起票: ${est.sameDayTotal.toLocaleString()} 件</div>`
        : "");
  }

  let forecastHtml = '<span style="color: var(--text-muted);">統計データ不足</span>';
  if (
    est.mainstreamStartMs !== null &&
    est.mainstreamEndMs !== null &&
    est.mainstreamMedianMs !== null
  ) {
    const startStr = formatLookupJstDate(est.mainstreamStartMs);
    const endStr = formatLookupJstDate(est.mainstreamEndMs);
    const rangeText = startStr === endStr ? startStr : `${startStr} 〜 ${endStr}`;
    const medEta = Math.max(0, round1((est.mainstreamMedianMs - nowMs) / DAY_MS));
    const subParts: string[] = [];
    if (est.frontDateMs !== null) subParts.push(`前線: ${formatMonthDay(est.frontDateMs)}`);
    if (est.bottomDateMs !== null) subParts.push(`正常底: ${formatMonthDay(est.bottomDateMs)}`);
    forecastHtml =
      `<strong>${escapeLookupHtml(rangeText)}</strong>` +
      `<div class="card-subtext">本命中央値: ${escapeLookupHtml(formatLookupJstDate(est.mainstreamMedianMs))}（${escapeLookupHtml(formatEtaDays(medEta))}）` +
      (subParts.length > 0 ? ` / ${escapeLookupHtml(subParts.join(" 〜 "))}` : "") +
      "</div>";
  }

  const distanceLabel =
    (est.frontierGapBasis ? LOOKUP_DISTANCE_LABELS[est.frontierGapBasis] : undefined) ??
    LOOKUP_DISTANCE_LABELS["initial-frontier-first-timer"];
  const gapText =
    est.frontierGapDays === null
      ? "未算出"
      : est.frontierGapDays <= 0
        ? `${distanceLabel.reachedText}（${est.frontierGapDays} 日）`
        : `${distanceLabel.gapPrefix}と差 ${est.frontierGapDays} 日`;

  return (
    '<div class="pr-lookup-metrics">' +
    `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🎯 着地目安（本命予想バンド）</div><div class="pr-lookup-metric-value">${forecastHtml}</div></div>` +
    `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🧱 前の起票日の待ち件数（概算）</div><div class="pr-lookup-metric-value">${aheadHtml}</div></div>` +
    `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過時間 / ${escapeLookupHtml(distanceLabel.metricSuffix)}</div><div class="pr-lookup-metric-value"><strong>${escapeLookupHtml(formatLookupElapsedText(evaluation))}</strong><div class="card-subtext">${escapeLookupHtml(gapText)}（起票: ${escapeLookupHtml(formatLookupJstDateTime(createdMs))} JST）</div></div></div>` +
    "</div>"
  );
}

/**
 * 照会レスポンスと観測コンテキストから PR ステータス表示 HTML を純粋に生成する。
 */
export function renderLookupResultHtml(
  pr: GitHubRestPullResponse,
  ctx: ObservatoryLookupContext,
  nowMs: number,
): RenderedLookupResult {
  const expectedRepo = String(ctx.repo || DEFAULT_LOOKUP_REPO);
  const prData = toLookupPrData(pr);
  const evaluation = evaluatePrHealth(prData, nowMs);
  const createdMs = Date.parse(prData.createdAt);
  const hasCreated = Number.isFinite(createdMs);

  let bannerClass = "is-healthy";
  let bannerTitle = "";
  let bannerSub = "";
  let detailHtml = "";
  let highlightJstDate: string | null = null;

  if (evaluation.status === "merged") {
    const mergedMs = prData.mergedAt ? Date.parse(prData.mergedAt) : null;
    bannerClass = "is-merged";
    bannerTitle = "🎉 MERGED（マージ完了）";
    bannerSub =
      `マージ日時: ${mergedMs !== null && Number.isFinite(mergedMs) ? `${formatLookupJstDateTime(mergedMs)} JST` : "-"}` +
      (evaluation.finalDurationDays !== null
        ? ` / 最終所要日数: ${evaluation.finalDurationDays} 日`
        : "");
  } else if (evaluation.status === "closed") {
    const closedMs = prData.closedAt ? Date.parse(prData.closedAt) : null;
    bannerClass = "is-closed";
    bannerTitle = "🚫 CLOSED（未マージでクローズ済み）";
    bannerSub =
      `クローズ日時: ${closedMs !== null && Number.isFinite(closedMs) ? `${formatLookupJstDateTime(closedMs)} JST` : "-"}` +
      (evaluation.finalDurationDays !== null
        ? ` / 起票から ${evaluation.finalDurationDays} 日`
        : "");
  } else if (evaluation.status === "open-healthy") {
    bannerClass = "is-healthy";
    bannerTitle = "✅ OPEN — 正常待機中（健康体）";
    bannerSub =
      evaluation.lane === "new-version"
        ? "阻害ラベルなし・検証完了（Validation-Completed）通過済みです。既存パッケージ更新（New version）のため順次自動マージ対象となります。"
        : "阻害ラベルなし・検証完了（Validation-Completed）通過済みです。追加コミットや催促は不要で、順番待ちのままお待ちください。";
  } else if (evaluation.status === "open-pending") {
    bannerClass = "is-pending";
    if (evaluation.lane === "pending") {
      const pf = ctx.pipelineFront ?? null;
      const labelRange = formatHoursRange(pf?.LaneLabelMedianHours, pf?.LaneLabelP75Hours);
      const lagHint = `起票からラベル付与までの目安: ${labelRange ?? "算出中"}`;
      bannerTitle = "⏳ OPEN — 検証パイプライン待機中（ラベル未付与）";
      bannerSub = `起票直後の受付チェック待ち、またはトリアージラベル付与待機中です（${lagHint}）。自動処理待ちの中間状態であり、提出者側の修正は不要です。`;
    } else {
      const pf = ctx.pipelineFront ?? null;
      const passHint =
        pf && pf.ValidationPassHours !== null
          ? `現在の通過目安: 約 ${pf.ValidationPassHours} 時間`
          : "通過目安: 算出中";
      bannerTitle = "🔄 OPEN — 検証パイプライン実行中（Validation-Completed 待ち）";
      bannerSub = `阻害ラベルはありません。自動検証パイプラインの完了（${passHint}）をお待ちください。`;
    }
  } else {
    bannerClass = "is-warning";
    bannerTitle = "⚠️ OPEN — 要対応（非健康）";
    const reasons: string[] = [];
    if (evaluation.isDraft) reasons.push("Draft 状態（Ready for review への切替が必要）");
    if (evaluation.blockingLabels.length > 0) {
      reasons.push(`阻害ラベル: ${evaluation.blockingLabels.join(", ")}`);
    }
    bannerSub = reasons.join(" / ");
  }

  if (evaluation.status !== "merged" && evaluation.status !== "closed" && hasCreated) {
    if (evaluation.lane === "new-package" && evaluation.status !== "open-pending") {
      highlightJstDate = formatLookupJstDate(createdMs);
      detailHtml = buildNewPackageMetricsHtml(prData, evaluation, ctx, nowMs, createdMs);
    } else if (evaluation.lane === "new-version") {
      const pf = ctx.pipelineFront ?? null;
      const passText =
        pf && pf.ValidationPassHours !== null ? `約 ${pf.ValidationPassHours} 時間` : "算出中";
      const mergeText =
        formatHoursRange(pf?.NewVersionMergeMedianHours, pf?.NewVersionMergeP75Hours) ?? "算出中";
      const subNote =
        pf && (pf.ValidationPassHours !== null || pf.NewVersionMergeMedianHours !== null)
          ? `直近の前線観測に基づく動的目安です（検証サンプル ${pf.ValidationSampleCount} 件 / マージサンプル ${pf.NewVersionSampleCount} 件）。`
          : "前線観測データが不足しているため算出中です（New-Package の長期待機列対象外）。";
      detailHtml =
        '<div class="pr-lookup-metrics">' +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🔄 New version 待機目安（前線観測）</div><div class="pr-lookup-metric-value"><strong>検証通過 ${escapeLookupHtml(passText)} / 自動マージ ${escapeLookupHtml(mergeText)}</strong><div class="card-subtext">${escapeLookupHtml(subNote)}</div></div></div>` +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過時間</div><div class="pr-lookup-metric-value"><strong>${escapeLookupHtml(formatLookupElapsedText(evaluation))}</strong><div class="card-subtext">起票: ${escapeLookupHtml(formatLookupJstDateTime(createdMs))} JST</div></div></div>` +
        "</div>";
    } else {
      const pf = ctx.pipelineFront ?? null;
      const labelRange = formatHoursRange(pf?.LaneLabelMedianHours, pf?.LaneLabelP75Hours);
      const pendingDesc =
        evaluation.lane === "pending"
          ? pf && labelRange !== null
            ? `標本 ${pf.LaneLabelSampleCount} 件では、起票から${labelRange}で付きました（中央値〜P75）。標本は、起票 ${LANE_LABEL_CREATED_LOOKBACK_DAYS} 日以内のラベル付き PR を更新の新しい順に最大 ${LANE_LABEL_CANDIDATE_LIMIT} 件調べ、直近 ${LANE_LABEL_WINDOW_HOURS} 時間に付いたものです（全件の集計ではありません）。付与後に自動でレーン分類されます。`
            : "ラベル未付与のためレーン判定保留中です。パイプライン投入後に自動でレーン分類されます。"
          : pf && pf.ValidationPassHours !== null
            ? `現在の検証通過目安は約 ${pf.ValidationPassHours} 時間です。検証完了後に待機列へ合流します（予想バンド対象外）。`
            : "検証完了後に New-Package の待機列へ合流します（予想バンド対象外）。";
      detailHtml =
        '<div class="pr-lookup-metrics">' +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏳ パイプライン状態</div><div class="pr-lookup-metric-value"><strong>検証パイプライン待機／実行中</strong><div class="card-subtext">${escapeLookupHtml(pendingDesc)}</div></div></div>` +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過時間</div><div class="pr-lookup-metric-value"><strong>${escapeLookupHtml(formatLookupElapsedText(evaluation))}</strong><div class="card-subtext">起票: ${escapeLookupHtml(formatLookupJstDateTime(createdMs))} JST</div></div></div>` +
        "</div>";
    }
  }

  const labelChipsHtml =
    prData.labels.length > 0
      ? '<div class="pr-lookup-labels">' +
        prData.labels
          .map((name) => {
            const cls = isBlockedLabel(name)
              ? "is-blocked"
              : PRIMARY_LABEL_SET.has(name) || name === AZURE_PIPELINE_PASSED_LABEL
                ? "is-required"
                : "";
            return `<span class="pr-label-chip ${cls}">${escapeLookupHtml(name)}</span>`;
          })
          .join("") +
        "</div>"
      : "";

  const prUrl = prData.htmlUrl || `https://github.com/${expectedRepo}/pull/${prData.number}`;
  const html =
    `<div class="pr-status-banner ${bannerClass}">` +
    `<div class="pr-status-banner-title">${escapeLookupHtml(bannerTitle)}</div>` +
    `<div class="pr-status-banner-sub">${escapeLookupHtml(bannerSub)}</div>` +
    "</div>" +
    buildStatusBadgesHtml(evaluation) +
    '<div class="pr-lookup-header">' +
    `<div><a class="pr-lookup-link" href="${escapeLookupHtml(prUrl)}" target="_blank" rel="noopener noreferrer">#${escapeLookupHtml(prData.number)}</a> <strong>${escapeLookupHtml(prData.title)}</strong></div>` +
    '<button type="button" class="pr-lookup-reset-link" data-lookup-reset>× 全体表示へ戻る</button>' +
    "</div>" +
    detailHtml +
    labelChipsHtml;

  return { html, highlightJstDate };
}
