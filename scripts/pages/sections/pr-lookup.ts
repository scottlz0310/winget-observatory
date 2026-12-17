// 任意 PR 照会フォーム・ステータスバナー・クライアント側着地目安算出セクション (#141, #225)

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

const CLIENT_ENTRY_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../client/pr-lookup-client.ts",
);

let cachedClientScriptBody: string | null = null;

/**
 * クライアント側 PR 照会スクリプト（TypeScript SSoT をブラウザ向け IIFE へバンドルしたもの）を返す。
 * テストからの構文検証用にも export する。
 */
export function buildLookupClientScriptBody(): string {
  if (cachedClientScriptBody !== null) {
    return cachedClientScriptBody;
  }

  const res = Bun.spawnSync(
    ["bun", "build", CLIENT_ENTRY_PATH, "--target=browser", "--format=iife"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  if (res.exitCode !== 0) {
    const stderr = res.stderr.toString().trim();
    throw new Error(
      `任意 PR 照会クライアントスクリプトのビルドに失敗しました (exit ${res.exitCode}): ${stderr}`,
    );
  }

  // インライン <script> 内でのタグ終了誤認を防ぐ
  cachedClientScriptBody = res.stdout.toString().replaceAll("</script>", "<\\/script>").trim();
  return cachedClientScriptBody;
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
