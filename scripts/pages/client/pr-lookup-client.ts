/// <reference lib="dom" />

import { DAY_MS, round1 } from "../../../src/domain/formatters";
import {
  AZURE_PIPELINE_PASSED_LABEL,
  isBlockedLabel,
  NEW_MANIFEST_LABEL,
  NEW_PACKAGE_LABEL,
  VALIDATION_COMPLETED_LABEL,
} from "../../../src/domain/labels";
import {
  calculatePrLookupEstimate,
  DEFAULT_LOOKUP_REPO,
  evaluatePrHealth,
  type LookupPrData,
  type ObservatoryLookupContext,
  type PrHealthEvaluation,
  parsePrInput,
} from "../../../src/domain/pr-lookup";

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

const JST_OFFSET_MS = 9 * 3_600_000;
const PRIMARY_LABEL_SET = new Set<string>([
  NEW_PACKAGE_LABEL,
  NEW_MANIFEST_LABEL,
  VALIDATION_COMPLETED_LABEL,
]);

function esc(value: unknown): string {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatJstDate(ms: number): string {
  const d = new Date(ms + JST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatJstDateTime(ms: number): string {
  const d = new Date(ms + JST_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${formatJstDate(ms)} ${hh}:${mm}`;
}

function formatMonthDay(ms: number): string {
  const d = new Date(ms + JST_OFFSET_MS);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
}

function formatEtaDays(days: number): string {
  if (days <= 0) return "到達見込み";
  return `残り約 ${days} 日`;
}

function formatElapsedText(evaluation: PrHealthEvaluation): string {
  if (evaluation.elapsedHours !== null && evaluation.elapsedHours < 24) {
    return `約 ${evaluation.elapsedHours} 時間`;
  }
  if (evaluation.elapsedDays !== null) {
    return `${evaluation.elapsedDays} 日`;
  }
  return "-";
}

function toLookupPrData(pr: GitHubRestPullResponse): LookupPrData {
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

function buildStatusBadgesHtml(evaluation: PrHealthEvaluation): string {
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
        ? `<div class="card-subtext">同日（${esc(est.createdJstDate)}）起票: ${est.sameDayTotal.toLocaleString()} 件</div>`
        : "");
  }

  let forecastHtml = '<span style="color: var(--text-muted);">統計データ不足</span>';
  if (
    est.mainstreamStartMs !== null &&
    est.mainstreamEndMs !== null &&
    est.mainstreamMedianMs !== null
  ) {
    const startStr = formatJstDate(est.mainstreamStartMs);
    const endStr = formatJstDate(est.mainstreamEndMs);
    const rangeText = startStr === endStr ? startStr : `${startStr} 〜 ${endStr}`;
    const medEta = Math.max(0, round1((est.mainstreamMedianMs - nowMs) / DAY_MS));
    const subParts: string[] = [];
    if (est.frontDateMs !== null) subParts.push(`前線: ${formatMonthDay(est.frontDateMs)}`);
    if (est.bottomDateMs !== null) subParts.push(`正常底: ${formatMonthDay(est.bottomDateMs)}`);
    forecastHtml =
      `<strong>${esc(rangeText)}</strong>` +
      `<div class="card-subtext">本命中央値: ${esc(formatJstDate(est.mainstreamMedianMs))}（${esc(formatEtaDays(medEta))}）` +
      (subParts.length > 0 ? ` / ${esc(subParts.join(" 〜 "))}` : "") +
      "</div>";
  }

  const gapText =
    est.frontGapDays === null
      ? "未算出"
      : est.frontGapDays <= 0
        ? `大底ライン到達済み（${est.frontGapDays} 日）`
        : `大底と差 ${est.frontGapDays} 日`;

  return (
    '<div class="pr-lookup-metrics">' +
    `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🎯 着地目安（本命予想バンド）</div><div class="pr-lookup-metric-value">${forecastHtml}</div></div>` +
    `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🧱 前の起票日の待ち件数（概算）</div><div class="pr-lookup-metric-value">${aheadHtml}</div></div>` +
    `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過時間 / 大底との距離</div><div class="pr-lookup-metric-value"><strong>${esc(formatElapsedText(evaluation))}</strong><div class="card-subtext">${esc(gapText)}（起票: ${esc(formatJstDateTime(createdMs))} JST）</div></div></div>` +
    "</div>"
  );
}

export interface RenderedLookupResult {
  html: string;
  highlightJstDate: string | null;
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
      `マージ日時: ${mergedMs !== null && Number.isFinite(mergedMs) ? `${formatJstDateTime(mergedMs)} JST` : "-"}` +
      (evaluation.finalDurationDays !== null
        ? ` / 最終所要日数: ${evaluation.finalDurationDays} 日`
        : "");
  } else if (evaluation.status === "closed") {
    const closedMs = prData.closedAt ? Date.parse(prData.closedAt) : null;
    bannerClass = "is-closed";
    bannerTitle = "🚫 CLOSED（未マージでクローズ済み）";
    bannerSub =
      `クローズ日時: ${closedMs !== null && Number.isFinite(closedMs) ? `${formatJstDateTime(closedMs)} JST` : "-"}` +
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
      bannerTitle = "⏳ OPEN — 検証パイプライン待機中（ラベル未付与）";
      bannerSub =
        "起票直後の受付チェック待ち、またはトリアージラベル付与待機中です（目安: 約30分）。自動処理待ちの中間状態であり、提出者側の修正は不要です。";
    } else {
      bannerTitle = "🔄 OPEN — 検証パイプライン実行中（Validation-Completed 待ち）";
      bannerSub =
        "阻害ラベルはありません。自動検証パイプラインの完了（目安: 約3時間）をお待ちください。";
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
      highlightJstDate = formatJstDate(createdMs);
      detailHtml = buildNewPackageMetricsHtml(prData, evaluation, ctx, nowMs, createdMs);
    } else if (evaluation.lane === "new-version") {
      detailHtml =
        '<div class="pr-lookup-metrics">' +
        '<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🔄 New version 待機目安（2026-12 実測ベース）</div><div class="pr-lookup-metric-value"><strong>3時間確認 / 12〜24時間マージ目安</strong><div class="card-subtext">自動検証通過まで約3時間、阻害ラベルなしの場合の自動マージ目安は約12〜24時間です（New-Package の長期待機列対象外）。</div></div></div>' +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過時間</div><div class="pr-lookup-metric-value"><strong>${esc(formatElapsedText(evaluation))}</strong><div class="card-subtext">起票: ${esc(formatJstDateTime(createdMs))} JST</div></div></div>` +
        "</div>";
    } else {
      const pendingDesc =
        evaluation.lane === "pending"
          ? "ラベル未付与のためレーン判定保留中です。パイプライン投入後に自動でレーン分類されます。"
          : "検証完了後に New-Package の待機列へ合流します（予想バンド対象外）。";
      detailHtml =
        '<div class="pr-lookup-metrics">' +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏳ パイプライン状態</div><div class="pr-lookup-metric-value"><strong>検証パイプライン待機／実行中</strong><div class="card-subtext">${esc(pendingDesc)}</div></div></div>` +
        `<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過時間</div><div class="pr-lookup-metric-value"><strong>${esc(formatElapsedText(evaluation))}</strong><div class="card-subtext">起票: ${esc(formatJstDateTime(createdMs))} JST</div></div></div>` +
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
            return `<span class="pr-label-chip ${cls}">${esc(name)}</span>`;
          })
          .join("") +
        "</div>"
      : "";

  const prUrl = prData.htmlUrl || `https://github.com/${expectedRepo}/pull/${prData.number}`;
  const html =
    `<div class="pr-status-banner ${bannerClass}">` +
    `<div class="pr-status-banner-title">${esc(bannerTitle)}</div>` +
    `<div class="pr-status-banner-sub">${esc(bannerSub)}</div>` +
    "</div>" +
    buildStatusBadgesHtml(evaluation) +
    '<div class="pr-lookup-header">' +
    `<div><a class="pr-lookup-link" href="${esc(prUrl)}" target="_blank" rel="noopener noreferrer">#${esc(prData.number)}</a> <strong>${esc(prData.title)}</strong></div>` +
    '<button type="button" class="pr-lookup-reset-link" data-lookup-reset>× 全体表示へ戻る</button>' +
    "</div>" +
    detailHtml +
    labelChipsHtml;

  return { html, highlightJstDate };
}

function initPrLookupClient(): void {
  if (typeof document === "undefined") return;

  const ctxEl = document.getElementById("observatory-lookup-context");
  const form = document.getElementById("pr-lookup-form");
  const input = document.getElementById("pr-lookup-input") as HTMLInputElement | null;
  const clearBtn = document.getElementById("pr-lookup-clear") as HTMLButtonElement | null;
  const feedbackEl = document.getElementById("pr-lookup-feedback");
  const panelEl = document.getElementById("pr-lookup-panel");
  if (!ctxEl || !form || !input || !clearBtn || !feedbackEl || !panelEl) return;

  let ctx: ObservatoryLookupContext;
  try {
    ctx = JSON.parse(ctxEl.textContent || "{}") as ObservatoryLookupContext;
  } catch {
    return;
  }
  const expectedRepo = String(ctx.repo || DEFAULT_LOOKUP_REPO);

  function syncUrlPr(prNum: number | null): void {
    try {
      const url = new URL(window.location.href);
      if (prNum === null) {
        url.searchParams.delete("pr");
      } else {
        url.searchParams.set("pr", String(prNum));
      }
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch {
      // file:// 等で replaceState が制限される環境では無視
    }
  }

  function clearDistributionHighlight(): void {
    for (const row of document.querySelectorAll(".queue-dist-row.is-lookup-match")) {
      row.classList.remove("is-lookup-match");
    }
    for (const marker of document.querySelectorAll(".queue-dist-lookup-marker")) {
      marker.remove();
    }
  }

  function highlightDistributionDate(jstDate: string | null, prNum: number): void {
    clearDistributionHighlight();
    if (!jstDate) return;
    const row = document.querySelector(`.queue-dist-row[data-queue-date="${jstDate}"]`);
    if (!row) return;
    row.classList.add("is-lookup-match");
    const marker = document.createElement("span");
    marker.className = "queue-dist-marker queue-dist-lookup-marker";
    marker.textContent = `🔎 照会中 #${prNum}`;
    row.appendChild(marker);
  }

  function setFeedback(text: string, kind: string): void {
    if (!feedbackEl) return;
    if (!text) {
      feedbackEl.textContent = "";
      feedbackEl.className = "pr-lookup-feedback";
      feedbackEl.hidden = true;
      return;
    }
    feedbackEl.textContent = text;
    feedbackEl.className = `pr-lookup-feedback${kind ? ` is-${kind}` : ""}`;
    feedbackEl.hidden = false;
  }

  let activeRequestId = 0;

  function resetLookup(): void {
    activeRequestId++;
    if (input) input.value = "";
    if (panelEl) {
      panelEl.hidden = true;
      panelEl.innerHTML = "";
    }
    if (clearBtn) clearBtn.hidden = true;
    setFeedback("", "");
    clearDistributionHighlight();
    syncUrlPr(null);
  }

  function renderResult(pr: GitHubRestPullResponse): void {
    if (!panelEl || !clearBtn) return;
    const rendered = renderLookupResultHtml(pr, ctx, Date.now());
    highlightDistributionDate(rendered.highlightJstDate, pr.number);
    panelEl.innerHTML = rendered.html;
    panelEl.hidden = false;
    clearBtn.hidden = false;
    const inlineReset = panelEl.querySelector("[data-lookup-reset]");
    if (inlineReset) {
      inlineReset.addEventListener("click", resetLookup);
    }
  }

  async function lookupPr(prNum: number): Promise<void> {
    if (!input || !clearBtn || !panelEl) return;
    const reqId = ++activeRequestId;
    input.value = String(prNum);
    clearBtn.hidden = false;
    syncUrlPr(prNum);
    setFeedback(`GitHub API から #${prNum} を照会中...`, "loading");

    try {
      const res = await fetch(`https://api.github.com/repos/${expectedRepo}/pulls/${prNum}`, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (reqId !== activeRequestId) return;

      if (res.status === 404) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        setFeedback(
          `#${prNum} は ${expectedRepo} に見つかりませんでした。PR 番号をご確認ください。`,
          "error",
        );
        return;
      }
      if (res.status === 403 || res.status === 429) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        const resetHeader = res.headers.get("x-ratelimit-reset");
        const resetText = resetHeader
          ? `（リセット予定: ${formatJstDateTime(Number(resetHeader) * 1000)} JST）`
          : "";
        setFeedback(
          `GitHub API の未認証レート制限（60回/時）に達しました${resetText}。しばらく待ってから再試行してください。`,
          "error",
        );
        return;
      }
      if (!res.ok) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        setFeedback(`GitHub API 照会に失敗しました（HTTP ${res.status}）。`, "error");
        return;
      }
      const pr = (await res.json()) as GitHubRestPullResponse;
      if (reqId !== activeRequestId) return;
      setFeedback("", "");
      renderResult(pr);
    } catch {
      if (reqId !== activeRequestId) return;
      panelEl.hidden = true;
      clearDistributionHighlight();
      setFeedback("ネットワークエラーにより GitHub API へ接続できませんでした。", "error");
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const prNum = parsePrInput(input.value, expectedRepo);
    if (prNum === null) {
      setFeedback(
        `PR 番号（例: 464302 / #464302）または ${expectedRepo} の PR URL を入力してください。`,
        "error",
      );
      return;
    }
    lookupPr(prNum);
  });

  clearBtn.addEventListener("click", resetLookup);

  try {
    const params = new URLSearchParams(window.location.search);
    const initialRaw = params.get("pr");
    if (initialRaw) {
      const prNum = parsePrInput(initialRaw, expectedRepo);
      if (prNum !== null) {
        lookupPr(prNum);
      } else {
        input.value = initialRaw;
        clearBtn.hidden = false;
        setFeedback(`URL パラメータ ?pr=${initialRaw} は有効な PR 番号ではありません。`, "error");
      }
    }
  } catch {
    // URLSearchParams 非対応環境は無視
  }
}

initPrLookupClient();
