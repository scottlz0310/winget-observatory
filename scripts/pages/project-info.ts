// ダッシュボードのクレジット表示に使う本プロジェクトのメタデータ（root package.json が単一情報源）

import packageJson from "../../package.json" with { type: "json" };

export interface ProjectInfo {
  /** package.json の version（例: 0.8.0） */
  version: string;
  /** GitHub リポジトリの Web URL（例: https://github.com/owner/repo） */
  repositoryUrl: string;
}

/** semver.org 公式の SemVer 2.0.0 正規表現（先頭ゼロ・空の識別子を拒否する） */
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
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
