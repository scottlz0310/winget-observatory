// 既定で閉じる折りたたみセクション。閉じたままでも中身が分かるよう、見出し行に 1 行の要約を添える

/**
 * `title` と `summary` は信頼済みの HTML として埋め込むため、呼び出し側で動的な値を escapeHtml 済みにしておく。
 */
export function renderFoldSection(params: {
  title: string;
  summary: string;
  body: string;
}): string {
  const { title, summary, body } = params;
  return `<details class="fold-section">
    <summary class="fold-summary"><h2 class="section-title fold-title">${title}</h2><span class="fold-hint">${summary}</span></summary>
    <div class="fold-body">${body}</div>
  </details>`;
}
