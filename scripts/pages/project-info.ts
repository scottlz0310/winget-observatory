// ダッシュボードのクレジット表示に使う本プロジェクトのメタデータ（root package.json が単一情報源）

import packageJson from "../../package.json" with { type: "json" };

export interface ProjectInfo {
  /** package.json の version（例: 0.8.0） */
  version: string;
  /** GitHub リポジトリの Web URL（例: https://github.com/owner/repo） */
  repositoryUrl: string;
}

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const GITHUB_REPOSITORY_URL_PATTERN =
  /^(?:git\+)?https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/;

/** package.json の内容から version と GitHub リポジトリの Web URL を取り出す */
export function parseProjectInfo(manifest: unknown): ProjectInfo {
  if (typeof manifest !== "object" || manifest === null) {
    throw new Error("package.json の内容がオブジェクトではありません");
  }
  const { version, repository } = manifest as { version?: unknown; repository?: unknown };

  if (typeof version !== "string" || !SEMVER_PATTERN.test(version)) {
    throw new Error(`package.json の version が SemVer ではありません: ${String(version)}`);
  }

  const rawUrl =
    typeof repository === "string"
      ? repository
      : typeof repository === "object" && repository !== null
        ? (repository as { url?: unknown }).url
        : undefined;
  const match = typeof rawUrl === "string" ? GITHUB_REPOSITORY_URL_PATTERN.exec(rawUrl) : null;
  if (!match) {
    throw new Error(
      `package.json の repository から GitHub リポジトリ URL を解決できません: ${String(rawUrl)}`,
    );
  }

  return { version, repositoryUrl: `https://github.com/${match[1]}/${match[2]}` };
}

export const PROJECT_INFO: ProjectInfo = parseProjectInfo(packageJson);
