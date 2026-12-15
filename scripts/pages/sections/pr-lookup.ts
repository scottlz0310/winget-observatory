// 任意 PR 照会フォーム・ステータスバナー・クライアント側着地目安算出セクション (#141)

import {
  BLOCKED_LABELS,
  BLOCKED_PATTERNS,
  INVESTIGATION_LABELS,
  PATTERN_BLOCKED_LABELS,
  REQUIRED_LABELS,
  SPECIAL_LANE_LABELS,
  WAIVED_LABEL_PREFIX,
} from "../../../src/domain/labels";
import type { ObservatoryLookupContext } from "../../../src/domain/pr-lookup";
import { escapeHtml } from "../formatters";

/** `<script>` 内に埋め込む JSON でタグ終了誤認を防ぐエスケープ */
function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

/** クライアント側 PR 照会スクリプトの本体（テストからの構文検証用にも export） */
export function buildLookupClientScriptBody(): string {
  const labelRulesJson = safeJsonForScript({
    required: REQUIRED_LABELS,
    blocked: [
      ...BLOCKED_LABELS,
      ...INVESTIGATION_LABELS,
      ...PATTERN_BLOCKED_LABELS,
      ...SPECIAL_LANE_LABELS,
    ],
    waivedPrefix: WAIVED_LABEL_PREFIX,
    blockedPatterns: BLOCKED_PATTERNS.map((r) => r.source),
  });

  return `(() => {
  const ctxEl = document.getElementById("observatory-lookup-context");
  const form = document.getElementById("pr-lookup-form");
  const input = document.getElementById("pr-lookup-input");
  const clearBtn = document.getElementById("pr-lookup-clear");
  const feedbackEl = document.getElementById("pr-lookup-feedback");
  const panelEl = document.getElementById("pr-lookup-panel");
  if (!ctxEl || !form || !input || !clearBtn || !feedbackEl || !panelEl) return;

  let ctx;
  try {
    ctx = JSON.parse(ctxEl.textContent || "{}");
  } catch {
    return;
  }

  const RULES = ${labelRulesJson};
  const BLOCKED_SET = new Set(RULES.blocked);
  const BLOCKED_REGEXES = RULES.blockedPatterns.map((src) => new RegExp(src));
  const DAY_MS = 86400000;
  const JST_OFFSET_MS = 9 * 3600000;
  const expectedRepo = String(ctx.repo || "microsoft/winget-pkgs");

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function formatJstDate(ms) {
    const d = new Date(ms + JST_OFFSET_MS);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function formatJstDateTime(ms) {
    const d = new Date(ms + JST_OFFSET_MS);
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    return formatJstDate(ms) + " " + hh + ":" + mm;
  }

  function formatMonthDay(ms) {
    const d = new Date(ms + JST_OFFSET_MS);
    return String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + String(d.getUTCDate()).padStart(2, "0");
  }

  function formatEtaDays(days) {
    if (days <= 0) return "到達見込み";
    return "残り約 " + days + " 日";
  }

  function parsePrInput(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return null;
    const plain = trimmed.match(/^#?(\\d+)$/);
    if (plain) {
      const n = Number.parseInt(plain[1], 10);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    const lowerRepo = expectedRepo.toLowerCase();
    const repoHash = trimmed.match(/^([a-zA-Z0-9_.-]+\\/[a-zA-Z0-9_.-]+)#(\\d+)$/);
    if (repoHash) {
      if (repoHash[1].toLowerCase() !== lowerRepo) return null;
      const n = Number.parseInt(repoHash[2], 10);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    const urlMatch = trimmed.match(/^https?:\\/\\/github\\.com\\/([a-zA-Z0-9_.-]+\\/[a-zA-Z0-9_.-]+)\\/pull\\/(\\d+)(?:[/?#].*)?$/i);
    if (urlMatch) {
      if (urlMatch[1].toLowerCase() !== lowerRepo) return null;
      const n = Number.parseInt(urlMatch[2], 10);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    return null;
  }

  function isBlockedLabel(name) {
    if (name.startsWith(RULES.waivedPrefix)) return false;
    if (BLOCKED_SET.has(name)) return true;
    return BLOCKED_REGEXES.some((re) => re.test(name));
  }

  function calcMedian(arr) {
    if (arr.length === 0) return null;
    const sorted = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function syncUrlPr(prNum) {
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

  function clearDistributionHighlight() {
    for (const row of document.querySelectorAll(".queue-dist-row.is-lookup-match")) {
      row.classList.remove("is-lookup-match");
    }
    for (const marker of document.querySelectorAll(".queue-dist-lookup-marker")) {
      marker.remove();
    }
  }

  function highlightDistributionDate(jstDate, prNum) {
    clearDistributionHighlight();
    if (!jstDate) return;
    const row = document.querySelector('.queue-dist-row[data-queue-date="' + jstDate + '"]');
    if (!row) return;
    row.classList.add("is-lookup-match");
    const marker = document.createElement("span");
    marker.className = "queue-dist-marker queue-dist-lookup-marker";
    marker.textContent = "🔎 照会中 #" + prNum;
    row.appendChild(marker);
  }

  function setFeedback(text, kind) {
    if (!text) {
      feedbackEl.textContent = "";
      feedbackEl.className = "pr-lookup-feedback";
      feedbackEl.hidden = true;
      return;
    }
    feedbackEl.textContent = text;
    feedbackEl.className = "pr-lookup-feedback" + (kind ? " is-" + kind : "");
    feedbackEl.hidden = false;
  }

  let activeRequestId = 0;

  function resetLookup() {
    activeRequestId++;
    input.value = "";
    panelEl.hidden = true;
    panelEl.innerHTML = "";
    clearBtn.hidden = true;
    setFeedback("", "");
    clearDistributionHighlight();
    syncUrlPr(null);
  }

  function renderResult(pr) {
    const nowMs = Date.now();
    const createdMs = Date.parse(pr.created_at);
    const hasCreated = Number.isFinite(createdMs);
    const labels = Array.isArray(pr.labels) ? pr.labels.map((l) => l && l.name).filter(Boolean) : [];
    const labelSet = new Set(labels);
    const missingLabels = RULES.required.filter((l) => !labelSet.has(l));
    const blockingLabels = labels.filter((l) => isBlockedLabel(l));

    let bannerClass = "is-healthy";
    let bannerTitle = "";
    let bannerSub = "";
    let detailHtml = "";

    if (pr.merged_at) {
      const mergedMs = Date.parse(pr.merged_at);
      const durationDays = hasCreated && Number.isFinite(mergedMs) ? Math.max(0, round1((mergedMs - createdMs) / DAY_MS)) : null;
      bannerClass = "is-merged";
      bannerTitle = "🎉 MERGED（マージ完了）";
      bannerSub =
        "マージ日時: " +
        (Number.isFinite(mergedMs) ? formatJstDateTime(mergedMs) + " JST" : "-") +
        (durationDays !== null ? " / 最終所要日数: " + durationDays + " 日" : "");
      clearDistributionHighlight();
    } else if (pr.state === "closed") {
      const closedMs = pr.closed_at ? Date.parse(pr.closed_at) : null;
      const hasClosed = closedMs !== null && Number.isFinite(closedMs);
      const durationDays = hasCreated && hasClosed ? Math.max(0, round1((closedMs - createdMs) / DAY_MS)) : null;
      bannerClass = "is-closed";
      bannerTitle = "🚫 CLOSED（未マージでクローズ済み）";
      bannerSub =
        "クローズ日時: " +
        (hasClosed ? formatJstDateTime(closedMs) + " JST" : "-") +
        (durationDays !== null ? " / 起票から " + durationDays + " 日" : "");
      clearDistributionHighlight();
    } else {
      const isHealthy = !pr.draft && missingLabels.length === 0 && blockingLabels.length === 0;
      const elapsedDays = hasCreated ? Math.max(0, round1((nowMs - createdMs) / DAY_MS)) : null;
      const createdJstDate = hasCreated ? formatJstDate(createdMs) : null;

      if (isHealthy) {
        bannerClass = "is-healthy";
        bannerTitle = "✅ OPEN — 正常待機中（健康体）";
        bannerSub = "阻害ラベルなし・自動検証（Validation-Completed）通過済みです。追加コミットや催促は不要で、順番待ちのままお待ちください。";
      } else {
        bannerClass = "is-warning";
        bannerTitle = "⚠️ OPEN — 要対応 / 待機条件未達（非健康）";
        const reasons = [];
        if (pr.draft) reasons.push("Draft 状態（Ready for review への切替が必要）");
        if (missingLabels.length > 0) reasons.push("不足必須ラベル: " + missingLabels.join(", "));
        if (blockingLabels.length > 0) reasons.push("阻害ラベル: " + blockingLabels.join(", "));
        bannerSub = reasons.join(" / ");
      }

      if (hasCreated) {
        highlightDistributionDate(createdJstDate, pr.number);

        const rawFrontMs = ctx.frontCreatedAtIso ? Date.parse(ctx.frontCreatedAtIso) : null;
        const effectiveFrontMs =
          ctx.smoothedFrontMs !== null && Number.isFinite(ctx.smoothedFrontMs)
            ? ctx.smoothedFrontMs
            : rawFrontMs;
        const hasEffectiveFront = effectiveFrontMs !== null && Number.isFinite(effectiveFrontMs);
        const frontGapDays = hasEffectiveFront
          ? round1((createdMs - effectiveFrontMs) / DAY_MS)
          : null;

        let aheadHtml = "分布データ未観測";
        if (ctx.queueDistribution && Array.isArray(ctx.queueDistribution.Days) && ctx.queueDistribution.Days.length > 0) {
          let aheadHealthy = 0;
          let aheadUnhealthy = 0;
          let sameDay = 0;
          for (const d of ctx.queueDistribution.Days) {
            if (d.Date < createdJstDate) {
              aheadHealthy += d.Healthy;
              aheadUnhealthy += d.Unhealthy;
            } else if (d.Date === createdJstDate) {
              sameDay = d.Healthy + d.Unhealthy;
            }
          }
          const aheadTotal = aheadHealthy + aheadUnhealthy;
          aheadHtml =
            "<strong>約 " +
            aheadTotal.toLocaleString() +
            " 件</strong>（健康 " +
            aheadHealthy.toLocaleString() +
            " / 非健康 " +
            aheadUnhealthy.toLocaleString() +
            "）" +
            (sameDay > 0 ? '<div class="card-subtext">同日（' + esc(createdJstDate) + "）起票: " + sameDay.toLocaleString() + " 件</div>" : "");
        }

        const clampFuture = (ms) => Math.max(nowMs, ms);
        const frontEstMs =
          ctx.firstTimerMedianDays && ctx.firstTimerMedianDays > 0
            ? clampFuture(createdMs + ctx.firstTimerMedianDays * DAY_MS)
            : null;
        const mainstreamCands = [];
        if (ctx.totalMedianDays && ctx.totalMedianDays > 0) {
          mainstreamCands.push(clampFuture(createdMs + ctx.totalMedianDays * DAY_MS));
        }
        if (ctx.firstTimerP75Days && ctx.firstTimerP75Days > 0) {
          mainstreamCands.push(clampFuture(createdMs + ctx.firstTimerP75Days * DAY_MS));
        }
        if (ctx.mainstreamMedianCreatedAtIso) {
          const mMs = Date.parse(ctx.mainstreamMedianCreatedAtIso);
          if (Number.isFinite(mMs)) {
            mainstreamCands.push(clampFuture(nowMs + Math.max(0, createdMs - mMs)));
          }
        }
        const mMedian = calcMedian(mainstreamCands);
        const mStart = mainstreamCands.length > 0 ? Math.min(...mainstreamCands) : null;
        const mEnd = mainstreamCands.length > 0 ? Math.max(...mainstreamCands) : null;
        const bottomEstMs = hasEffectiveFront
          ? clampFuture(nowMs + Math.max(0, createdMs - effectiveFrontMs))
          : null;

        let forecastHtml = '<span style="color: var(--text-muted);">統計データ不足</span>';
        if (mStart !== null && mEnd !== null && mMedian !== null) {
          const rangeText =
            formatJstDate(mStart) === formatJstDate(mEnd)
              ? formatJstDate(mStart)
              : formatJstDate(mStart) + " 〜 " + formatJstDate(mEnd);
          const medEta = Math.max(0, round1((mMedian - nowMs) / DAY_MS));
          const subParts = [];
          if (frontEstMs !== null) subParts.push("前線: " + formatMonthDay(frontEstMs));
          if (bottomEstMs !== null) subParts.push("正常底: " + formatMonthDay(bottomEstMs));
          forecastHtml =
            "<strong>" +
            esc(rangeText) +
            '</strong><div class="card-subtext">本命中央値: ' +
            esc(formatJstDate(mMedian)) +
            "（" +
            esc(formatEtaDays(medEta)) +
            "）" +
            (subParts.length > 0 ? " / " + esc(subParts.join(" 〜 ")) : "") +
            "</div>";
        }

        const gapText =
          frontGapDays === null
            ? "未算出"
            : frontGapDays <= 0
              ? "大底ライン到達済み（" + frontGapDays + " 日）"
              : "大底と差 " + frontGapDays + " 日";

        detailHtml =
          '<div class="pr-lookup-metrics">' +
          '<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🎯 着地目安（本命予想バンド）</div><div class="pr-lookup-metric-value">' +
          forecastHtml +
          "</div></div>" +
          '<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">🧱 前の起票日の待ち件数（概算）</div><div class="pr-lookup-metric-value">' +
          aheadHtml +
          "</div></div>" +
          '<div class="pr-lookup-metric"><div class="pr-lookup-metric-label">⏱️ 経過日数 / 大底との距離</div><div class="pr-lookup-metric-value"><strong>' +
          (elapsedDays !== null ? elapsedDays + " 日" : "-") +
          '</strong><div class="card-subtext">' +
          esc(gapText) +
          "（起票: " +
          esc(formatJstDateTime(createdMs)) +
          " JST）</div></div></div>" +
          "</div>";
      }
    }

    const labelChipsHtml =
      labels.length > 0
        ? '<div class="pr-lookup-labels">' +
          labels
            .map((name) => {
              const cls = isBlockedLabel(name)
                ? "is-blocked"
                : RULES.required.includes(name)
                  ? "is-required"
                  : "";
              return '<span class="pr-label-chip ' + cls + '">' + esc(name) + "</span>";
            })
            .join("") +
          "</div>"
        : "";

    panelEl.innerHTML =
      '<div class="pr-status-banner ' +
      bannerClass +
      '">' +
      '<div class="pr-status-banner-title">' +
      esc(bannerTitle) +
      "</div>" +
      '<div class="pr-status-banner-sub">' +
      esc(bannerSub) +
      "</div>" +
      "</div>" +
      '<div class="pr-lookup-header">' +
      '<div><a class="pr-lookup-link" href="' +
      esc(pr.html_url || "https://github.com/" + expectedRepo + "/pull/" + pr.number) +
      '" target="_blank" rel="noopener noreferrer">#' +
      esc(pr.number) +
      "</a> <strong>" +
      esc(pr.title || "(無題)") +
      "</strong></div>" +
      '<button type="button" class="pr-lookup-reset-link" data-lookup-reset>× 全体表示へ戻る</button>' +
      "</div>" +
      detailHtml +
      labelChipsHtml;

    panelEl.hidden = false;
    clearBtn.hidden = false;
    const inlineReset = panelEl.querySelector("[data-lookup-reset]");
    if (inlineReset) {
      inlineReset.addEventListener("click", resetLookup);
    }
  }

  async function lookupPr(prNum) {
    const reqId = ++activeRequestId;
    input.value = String(prNum);
    clearBtn.hidden = false;
    syncUrlPr(prNum);
    setFeedback("GitHub API から #" + prNum + " を照会中...", "loading");

    try {
      const res = await fetch("https://api.github.com/repos/" + expectedRepo + "/pulls/" + prNum, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (reqId !== activeRequestId) return;

      if (res.status === 404) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        setFeedback("#" + prNum + " は " + expectedRepo + " に見つかりませんでした。PR 番号をご確認ください。", "error");
        return;
      }
      if (res.status === 403 || res.status === 429) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        const resetHeader = res.headers.get("x-ratelimit-reset");
        const resetText = resetHeader
          ? "（リセット予定: " + formatJstDateTime(Number(resetHeader) * 1000) + " JST）"
          : "";
        setFeedback("GitHub API の未認証レート制限（60回/時）に達しました" + resetText + "。しばらく待ってから再試行してください。", "error");
        return;
      }
      if (!res.ok) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        setFeedback("GitHub API 照会に失敗しました（HTTP " + res.status + "）。", "error");
        return;
      }
      const pr = await res.json();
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
    const prNum = parsePrInput(input.value);
    if (prNum === null) {
      setFeedback("PR 番号（例: 464302 / #464302）または " + expectedRepo + " の PR URL を入力してください。", "error");
      return;
    }
    lookupPr(prNum);
  });

  clearBtn.addEventListener("click", resetLookup);

  // 初期ロード時に ?pr= が指定されていれば自動照会
  try {
    const params = new URLSearchParams(window.location.search);
    const initialRaw = params.get("pr");
    if (initialRaw) {
      const prNum = parsePrInput(initialRaw);
      if (prNum !== null) {
        lookupPr(prNum);
      } else {
        input.value = initialRaw;
        clearBtn.hidden = false;
        setFeedback("URL パラメータ ?pr=" + initialRaw + " は有効な PR 番号ではありません。", "error");
      }
    }
  } catch {
    // URLSearchParams 非対応環境は無視
  }
})();`;
}

function buildLookupClientScript(): string {
  return `<script>\n${buildLookupClientScriptBody()}\n</script>`;
}

/** 任意 PR 照会バー・結果パネル・埋め込み統計コンテキスト・クライアントスクリプトを描画する */
export function renderPrLookupSection(context: ObservatoryLookupContext): string {
  const placeholder = `PR 番号 / #番号 / URL を貼り付け（例: 464302 や https://github.com/${context.repo}/pull/464302）`;
  return `
    <section class="card pr-lookup-bar" aria-label="任意の PR を照会">
      <form id="pr-lookup-form" class="pr-lookup-form" novalidate>
        <label for="pr-lookup-input" class="pr-lookup-title">🔎 自分の PR を照会（健康チェック ＆ 着地目安）</label>
        <div class="pr-lookup-controls">
          <input
            id="pr-lookup-input"
            name="pr"
            type="text"
            class="pr-lookup-input"
            inputmode="url"
            autocomplete="off"
            placeholder="${escapeHtml(placeholder)}"
            aria-label="照会する PR 番号または GitHub PR URL"
          >
          <button type="submit" class="pr-lookup-btn is-primary">照会</button>
          <button type="button" id="pr-lookup-clear" class="pr-lookup-btn" hidden>全体表示へ戻る</button>
        </div>
        <div id="pr-lookup-feedback" class="pr-lookup-feedback" role="status" aria-live="polite" hidden></div>
      </form>
      <div id="pr-lookup-panel" class="pr-lookup-panel" hidden></div>
    </section>
    <script type="application/json" id="observatory-lookup-context">${safeJsonForScript(context)}</script>
    ${buildLookupClientScript()}`;
}
