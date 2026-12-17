// 「初動（初回人間介入）→ マージ」速度分布（100% 積み上げ横棒グラフ + 2軸フィルタ）セクション (#228)

import type {
  InterventionSpeedCohortSet,
  InterventionSpeedDistribution,
  InterventionSpeedSummary,
} from "../../../src/models/progress";
import { escapeHtml, formatDaysStat } from "../formatters";
import type { LatestProgress } from "../types";

type InterventionSpeedPopulation = keyof InterventionSpeedSummary;
type InterventionSpeedCommitFilter = keyof InterventionSpeedCohortSet;

const SPEED_FILTER_INLINE_SCRIPT = `<script>
(() => {
  for (const section of document.querySelectorAll("[data-speed-section]")) {
    let pop = "overall";
    let commits = "all";
    const popBtns = section.querySelectorAll("[data-speed-pop]");
    const commitBtns = section.querySelectorAll("[data-speed-commits]");
    const views = section.querySelectorAll("[data-speed-view]");

    const sync = () => {
      const targetKey = pop + ":" + commits;
      for (const b of popBtns) {
        const active = b.getAttribute("data-speed-pop") === pop;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      }
      for (const b of commitBtns) {
        const active = b.getAttribute("data-speed-commits") === commits;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      }
      for (const v of views) {
        v.style.display = v.getAttribute("data-speed-view") === targetKey ? "" : "none";
      }
    };

    for (const btn of popBtns) {
      btn.addEventListener("click", () => {
        pop = btn.getAttribute("data-speed-pop") || "overall";
        sync();
      });
    }
    for (const btn of commitBtns) {
      btn.addEventListener("click", () => {
        commits = btn.getAttribute("data-speed-commits") || "all";
        sync();
      });
    }
  }
})();
</script>`;

interface BucketMeta {
  key: keyof InterventionSpeedDistribution["buckets"];
  label: string;
  desc: string;
  color: string;
}

const BUCKET_METAS: readonly BucketMeta[] = [
  { key: "within24h", label: "24時間以内", desc: "即決 / 1発承認 (<=1日)", color: "#16a34a" },
  { key: "days1to3", label: "1〜3日", desc: "軽微修正・即再確認", color: "#2563eb" },
  { key: "days4to14", label: "4〜14日", desc: "通常ラリー", color: "#d97706" },
  { key: "over15d", label: "15日以上", desc: "再放置・長期化 (>14日)", color: "#dc2626" },
] as const;

function renderSpeedView(
  key: `${InterventionSpeedPopulation}:${InterventionSpeedCommitFilter}`,
  dist: InterventionSpeedDistribution,
  visible: boolean,
): string {
  const displayStyle = visible ? "" : ' style="display: none;"';

  if (dist.sampleCount === 0) {
    const extraNote =
      dist.unmeasuredCount > 0
        ? `（未計測の旧キャッシュ ${dist.unmeasuredCount} 件は段階補完中です）`
        : "";
    return `
      <div data-speed-view="${key}"${displayStyle}>
        <p class="section-note" style="margin-bottom: 0;">該当条件の計測済みサンプルがありません${escapeHtml(extraNote)}。</p>
      </div>`;
  }

  const barSegments = BUCKET_METAS.map((meta) => {
    const bucket = dist.buckets[meta.key];
    if (bucket.count === 0) return "";
    const text = bucket.pct >= 10 ? `${bucket.pct}%` : "";
    return `<div class="speed-bar-seg" style="width: ${bucket.pct}%; background-color: ${meta.color};" title="${escapeHtml(meta.label)}: ${bucket.pct}% (${bucket.count} 件)">${escapeHtml(text)}</div>`;
  }).join("");

  const legendItems = BUCKET_METAS.map((meta) => {
    const bucket = dist.buckets[meta.key];
    return `
      <div class="speed-legend-item">
        <div class="speed-legend-head">
          <span class="speed-legend-dot" style="background-color: ${meta.color};"></span>
          <strong>${escapeHtml(meta.label)}</strong>
        </div>
        <div class="speed-legend-val">${bucket.pct}% <span class="card-subtext">(${bucket.count} 件)</span></div>
        <div class="card-subtext">${escapeHtml(meta.desc)}</div>
      </div>`;
  }).join("");

  const notes: string[] = [
    `母集団: <strong>${dist.sampleCount}</strong> 件`,
    `P50: <strong>${formatDaysStat(dist.medianDays)}</strong>`,
    `P75: <strong>${formatDaysStat(dist.p75Days)}</strong>`,
    `うち介入なし即マージ: <strong>${dist.noInterventionCount}</strong> 件`,
  ];
  if (dist.unmeasuredCount > 0) {
    notes.push(`未計測除外: ${dist.unmeasuredCount} 件`);
  }
  if (dist.excludedCount > 0) {
    notes.push(`異常値除外: ${dist.excludedCount} 件`);
  }

  return `
    <div data-speed-view="${key}"${displayStyle}>
      <div class="speed-bar-track" role="img" aria-label="初動からマージまでの完了スピード割合バー">
        ${barSegments}
      </div>
      <div class="speed-legend-grid">
        ${legendItems}
      </div>
      <div class="speed-meta-row card-subtext">
        ${notes.join(' <span aria-hidden="true">|</span> ')}
      </div>
    </div>`;
}

/** 「初動 → マージ」速度分布カードを描画する */
export function renderInterventionSpeedSection(progress: LatestProgress | null): string {
  const speed: InterventionSpeedSummary | undefined = progress?.InterventionSpeed;
  if (!speed) {
    return "";
  }

  const populations: readonly { key: InterventionSpeedPopulation; label: string }[] = [
    { key: "overall", label: `全体（直近 ${progress?.LookbackDays ?? 30} 日）` },
    {
      key: "firstTimer",
      label: `🌱 初回提出者のみ（過去 ${progress?.FirstTimerLookbackDays ?? 90} 日）`,
    },
  ];
  const commitFilters: readonly { key: InterventionSpeedCommitFilter; label: string }[] = [
    { key: "all", label: "すべて" },
    { key: "singleCommit", label: "1コミット完走" },
    { key: "multiCommit", label: "複数コミット（手直しあり）" },
  ];

  const viewsHtml = populations
    .flatMap((pop) =>
      commitFilters.map((cf) =>
        renderSpeedView(
          `${pop.key}:${cf.key}`,
          speed[pop.key][cf.key],
          pop.key === "overall" && cf.key === "all",
        ),
      ),
    )
    .join("");

  return `
    <div class="card speed-card" data-speed-section>
      <div class="speed-card-header">
        <div class="card-title" style="font-size: 1rem; font-weight: 700; margin-bottom: 0;">⚡ 「初動 → マージ」完了スピード分布（割合バー）</div>
      </div>
      <p class="section-note" style="margin-bottom: 0.75rem;">
        提出者が事前対策（<code>verify-gate</code> 等）で短縮できる「メンテナ初動（初回人間介入）→ 最終マージ」区間の完了スピード分布です。
      </p>
      <div class="speed-filter-row">
        <div class="sample-filter-bar" role="group" aria-label="完了スピード母集団フィルタ" style="margin-bottom: 0;">
          ${populations
            .map(
              (p, idx) =>
                `<button type="button" class="sample-filter-btn${idx === 0 ? " is-active" : ""}" data-speed-pop="${p.key}" aria-pressed="${idx === 0 ? "true" : "false"}">${escapeHtml(p.label)}</button>`,
            )
            .join("")}
        </div>
        <div class="sample-filter-bar" role="group" aria-label="完了スピード手直し有無フィルタ" style="margin-bottom: 0;">
          ${commitFilters
            .map(
              (c, idx) =>
                `<button type="button" class="sample-filter-btn${idx === 0 ? " is-active" : ""}" data-speed-commits="${c.key}" aria-pressed="${idx === 0 ? "true" : "false"}">${escapeHtml(c.label)}</button>`,
            )
            .join("")}
        </div>
      </div>
      ${viewsHtml}
    </div>
    ${SPEED_FILTER_INLINE_SCRIPT}`;
}
