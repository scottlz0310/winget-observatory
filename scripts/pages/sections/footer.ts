import { escapeHtml } from "../formatters";
import type { ProjectInfo } from "../project-info";
import { RAW_DATA_FILES } from "../raw-data-files";

/** クレジット（リポジトリ・版・変更履歴へのリンク）と RAW データへのリンクを並べたフッター */
export function renderFooterSection(project: ProjectInfo): string {
  const repositoryUrl = escapeHtml(project.repositoryUrl);
  const version = escapeHtml(project.version);
  const rawDataLinks = RAW_DATA_FILES.map((file) => `<a href="data/${file}">${file}</a>`).join(
    " | ",
  );

  return `<footer>
      <p><a href="${repositoryUrl}">Winget Observatory</a> <a href="${repositoryUrl}/releases/tag/v${version}">v${version}</a> · <a href="${repositoryUrl}">GitHub</a> · <a href="${repositoryUrl}/blob/main/CHANGELOG.md">変更履歴</a></p>
      <p style="margin-top: 0.5rem; font-size: 0.75rem;">
        RAW Data: ${rawDataLinks}
      </p>
    </footer>`;
}
