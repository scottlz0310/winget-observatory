import { describe, expect, test } from "bun:test";
import packageJson from "../../package.json" with { type: "json" };
import { PROJECT_INFO, parseProjectInfo } from "../../scripts/pages/project-info";
import { RAW_DATA_FILES } from "../../scripts/pages/raw-data-files";
import { renderFooterSection } from "../../scripts/pages/sections/footer";
import { generateDashboardHtml } from "../../scripts/pages/template";

describe("Pages: project-info", () => {
  test.each([
    {
      name: "npm 形式の git+https URL（.git 付き）",
      repository: { type: "git", url: "git+https://github.com/owner/repo-name.git" },
    },
    { name: "https URL を文字列で指定", repository: "https://github.com/owner/repo-name" },
    { name: "末尾スラッシュ付き", repository: { url: "https://github.com/owner/repo-name/" } },
  ])("parseProjectInfo は $name から Web URL を解決する", ({ repository }) => {
    expect(parseProjectInfo({ version: "1.2.3", repository })).toEqual({
      version: "1.2.3",
      repositoryUrl: "https://github.com/owner/repo-name",
    });
  });

  test.each(["0.0.0", "1.2.3-alpha.1", "1.2.3-0.3.7", "1.2.3-x-y.7z", "1.2.3-rc.1+build.5"])(
    "parseProjectInfo は SemVer の %s を受理する",
    (version) => {
      expect(parseProjectInfo({ version, repository: "https://github.com/o/r" }).version).toBe(
        version,
      );
    },
  );

  test.each(["01.2.3", "1.02.3", "1.2.03", "1.2.3-alpha..1", "1.2.3-01", "1.2.3+", "1.2"])(
    "parseProjectInfo は SemVer でない %s を拒否する",
    (version) => {
      expect(() => parseProjectInfo({ version, repository: "https://github.com/o/r" })).toThrow(
        `version が SemVer ではありません: ${version}`,
      );
    },
  );

  test.each([
    { name: "オブジェクト以外", manifest: null, message: "オブジェクトではありません" },
    {
      name: "version 欠落",
      manifest: { repository: "https://github.com/o/r" },
      message: "version が SemVer ではありません",
    },
    {
      name: "version が SemVer でない",
      manifest: { version: "v1.2", repository: "https://github.com/o/r" },
      message: "version が SemVer ではありません: v1.2",
    },
    {
      name: "repository 欠落",
      manifest: { version: "1.2.3" },
      message: "GitHub リポジトリ URL を解決できません: undefined",
    },
    {
      name: "GitHub 以外のホスト",
      manifest: { version: "1.2.3", repository: { url: "https://gitlab.com/o/r.git" } },
      message: "GitHub リポジトリ URL を解決できません: https://gitlab.com/o/r.git",
    },
  ])("parseProjectInfo は $name の場合に理由付きで失敗する", ({ manifest, message }) => {
    expect(() => parseProjectInfo(manifest)).toThrow(message);
  });

  test("PROJECT_INFO は root package.json の version と repository を反映する", () => {
    expect(PROJECT_INFO.version).toBe(packageJson.version);
    expect(packageJson.repository.url).toContain(PROJECT_INFO.repositoryUrl);
  });
});

describe("Pages: renderFooterSection", () => {
  const html = renderFooterSection({
    version: "1.2.3",
    repositoryUrl: "https://github.com/owner/repo",
  });

  test.each([
    { label: "Winget Observatory", href: "https://github.com/owner/repo" },
    { label: "v1.2.3", href: "https://github.com/owner/repo/releases/tag/v1.2.3" },
    { label: "GitHub", href: "https://github.com/owner/repo" },
    { label: "変更履歴", href: "https://github.com/owner/repo/blob/main/CHANGELOG.md" },
  ])("クレジット行の $label は $href へリンクする", ({ label, href }) => {
    expect(html).toContain(`<a href="${href}">${label}</a>`);
  });

  test("RAW データファイルへのリンクを公開対象と同じ一覧から並べる", () => {
    for (const file of RAW_DATA_FILES) {
      expect(html).toContain(`<a href="data/${file}">${file}</a>`);
    }
  });

  test("ダッシュボード全体のフッターに package.json の版とリポジトリを表示する", () => {
    const page = generateDashboardHtml({ progress: null, depths: null, csvRows: [] });
    const footer = page.slice(page.indexOf("<footer>"), page.indexOf("</footer>"));

    expect(footer).toContain(
      `<a href="${PROJECT_INFO.repositoryUrl}/releases/tag/v${PROJECT_INFO.version}">v${PROJECT_INFO.version}</a>`,
    );
    expect(footer).not.toContain("Automated with GitHub Actions");
  });
});
