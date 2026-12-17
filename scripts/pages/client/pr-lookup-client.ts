/// <reference lib="dom" />

import {
  DEFAULT_LOOKUP_REPO,
  type ObservatoryLookupContext,
  parsePrInput,
} from "../../../src/domain/pr-lookup";
import {
  formatLookupApiError,
  type GitHubRestPullResponse,
  renderLookupResultHtml,
} from "../../../src/domain/pr-lookup-presenter";

export interface PrLookupClientDeps {
  doc?: Pick<Document, "getElementById" | "querySelector" | "querySelectorAll" | "createElement">;
  win?: {
    location: { href: string; search: string };
    history: { replaceState: (data: unknown, unused: string, url?: string | URL | null) => void };
  };
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

/**
 * 任意 PR 照会 UI の DOM 要素取得・イベント配線・GitHub REST API 照会のみを担う薄い接着層。
 * 判定や表示文字列の組み立ては `src/domain/pr-lookup*.ts` へ委譲する。
 */
export function initPrLookupClient(deps: PrLookupClientDeps = {}): {
  lookupPr: (prNum: number) => Promise<void>;
  resetLookup: () => void;
} | null {
  const doc = deps.doc ?? (typeof document !== "undefined" ? document : undefined);
  const win = deps.win ?? (typeof window !== "undefined" ? window : undefined);
  const fetchFn = deps.fetchFn ?? (typeof fetch !== "undefined" ? fetch : undefined);
  const nowFn = deps.nowFn ?? (() => Date.now());
  if (!doc || !win || !fetchFn) return null;

  const ctxEl = doc.getElementById("observatory-lookup-context");
  const form = doc.getElementById("pr-lookup-form");
  const input = doc.getElementById("pr-lookup-input") as HTMLInputElement | null;
  const clearBtn = doc.getElementById("pr-lookup-clear") as HTMLButtonElement | null;
  const feedbackEl = doc.getElementById("pr-lookup-feedback");
  const panelEl = doc.getElementById("pr-lookup-panel");
  if (!ctxEl || !form || !input || !clearBtn || !feedbackEl || !panelEl) return null;

  let ctx: ObservatoryLookupContext;
  try {
    ctx = JSON.parse(ctxEl.textContent || "{}") as ObservatoryLookupContext;
  } catch {
    return null;
  }
  const expectedRepo = String(ctx.repo || DEFAULT_LOOKUP_REPO);

  function syncUrlPr(prNum: number | null): void {
    try {
      if (!win) return;
      const url = new URL(win.location.href);
      if (prNum === null) {
        url.searchParams.delete("pr");
      } else {
        url.searchParams.set("pr", String(prNum));
      }
      win.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch {
      // file:// 等で replaceState が制限される環境では無視
    }
  }

  function clearDistributionHighlight(): void {
    if (!doc) return;
    for (const row of doc.querySelectorAll(".queue-dist-row.is-lookup-match")) {
      row.classList.remove("is-lookup-match");
    }
    for (const marker of doc.querySelectorAll(".queue-dist-lookup-marker")) {
      marker.remove();
    }
  }

  function highlightDistributionDate(jstDate: string | null, prNum: number): void {
    clearDistributionHighlight();
    if (!doc || !jstDate) return;
    const row = doc.querySelector(`.queue-dist-row[data-queue-date="${jstDate}"]`);
    if (!row) return;
    row.classList.add("is-lookup-match");
    const marker = doc.createElement("span");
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
    const rendered = renderLookupResultHtml(pr, ctx, nowFn());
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
    if (!input || !clearBtn || !panelEl || !fetchFn) return;
    const reqId = ++activeRequestId;
    input.value = String(prNum);
    clearBtn.hidden = false;
    syncUrlPr(prNum);
    setFeedback(`GitHub API から #${prNum} を照会中...`, "loading");

    try {
      const res = await fetchFn(`https://api.github.com/repos/${expectedRepo}/pulls/${prNum}`, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (reqId !== activeRequestId) return;

      if (!res.ok) {
        panelEl.hidden = true;
        clearDistributionHighlight();
        setFeedback(
          formatLookupApiError(
            prNum,
            expectedRepo,
            res.status,
            res.headers.get("x-ratelimit-reset"),
          ),
          "error",
        );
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
    void lookupPr(prNum);
  });

  clearBtn.addEventListener("click", resetLookup);

  try {
    const params = new URLSearchParams(win.location.search);
    const initialRaw = params.get("pr");
    if (initialRaw) {
      const prNum = parsePrInput(initialRaw, expectedRepo);
      if (prNum !== null) {
        void lookupPr(prNum);
      } else {
        input.value = initialRaw;
        clearBtn.hidden = false;
        setFeedback(`URL パラメータ ?pr=${initialRaw} は有効な PR 番号ではありません。`, "error");
      }
    }
  } catch {
    // URLSearchParams 非対応環境は無視
  }

  return { lookupPr, resetLookup };
}

initPrLookupClient();
