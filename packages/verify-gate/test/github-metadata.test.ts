import { describe, expect, test } from "bun:test";
import { licenseMatches, runGitHubMetadataChecks } from "../src/github-metadata";
import type { FetchLike, ManifestBundle, ParsedManifestFile } from "../src/types";

const URL_V1 = "https://github.com/example/myapp/releases/download/v1.0.0/myapp.zip";

function makeFile(
  kind: ParsedManifestFile["kind"],
  data: Record<string, unknown>,
): ParsedManifestFile {
  const fileName = `Example.MyApp.${kind}.yaml`;
  return { filePath: fileName, fileName, kind, schemaUrl: null, schemaVersion: null, data };
}

function makeBundle(
  locale: Record<string, unknown> = {},
  installer: Record<string, unknown> = {},
): ManifestBundle {
  const installerFile = makeFile("installer", {
    ReleaseDate: "2026-12-02",
    Installers: [{ InstallerUrl: URL_V1 }],
    ...installer,
  });
  const defaultLocaleFile = makeFile("defaultLocale", {
    License: "MIT",
    LicenseUrl: "https://github.com/example/myapp/blob/v1.0.0/LICENSE",
    ShortDescription: "Local utility",
    ...locale,
  });
  return {
    manifestDir: ".",
    files: [installerFile, defaultLocaleFile],
    versionFile: null,
    installerFile,
    defaultLocaleFile,
    localeFiles: [],
    singletonFile: null,
  };
}

const RELEASE = { published_at: "2026-12-02T14:28:04Z", prerelease: false };
const MIT = { license: { spdx_id: "MIT", name: "MIT License" } };

function makeFetch(
  release: unknown = RELEASE,
  license: unknown = MIT,
): { fetchImpl: FetchLike; urls: string[] } {
  const urls: string[] = [];
  const reply = (value: unknown) => {
    if (value instanceof Error) throw value;
    return value instanceof Response ? value.clone() : Response.json(value);
  };
  return {
    urls,
    fetchImpl: async (input) => {
      urls.push(String(input));
      return reply(String(input).includes("/license?") ? license : release);
    },
  };
}

const notFound = () => new Response("{}", { status: 404 });

async function run(bundle: ManifestBundle, release?: unknown, license?: unknown) {
  const findings = await runGitHubMetadataChecks(bundle, makeFetch(release, license));
  expect(findings.every((f) => f.id === "CMN-08")).toBe(true);
  return findings.map((f) => `${f.status} ${f.title}`);
}

const LICENSE_OK = "pass License がリポジトリのライセンスと一致";
const DATE_OK = "pass ReleaseDate がリリースの公開日と一致";
const LICENSE_UNKNOWN = "skip License を照合できない（未確認）";
const UNVERIFIED = "skip 公開元との照合をしていない（未確認）";

describe("github-metadata", () => {
  test.each([
    ["MIT", ["MIT"], true],
    ["MIT License", ["MIT"], true],
    ["MIT OR Apache-2.0", ["Apache-2.0"], true],
    ["MIT/Apache-2.0", ["MIT"], true],
    ["Apache License 2.0", ["Apache-2.0"], true],
    ["Apache License, Version 2.0", ["Apache-2.0", "Apache License 2.0"], true],
    ["GPL-3.0-or-later", ["GPL-3.0"], true],
    ["GPL-3.0-only", ["GPL-3.0"], true],
    ["GNU GPL v3", ["GPL-3.0"], true],
    ["GNU General Public License v3.0", ["GPL-3.0"], true],
    ["GPL", ["GPL-2.0"], true],
    ["GPL OR MIT", ["GPL-3.0"], true],
    ["GNU General Public License, version 3", ["GPL-3.0"], true],
    ["GNU General Public License, version 3", ["GPL-2.0"], false],
    ["GNU GPL (v3)", ["GPL-3.0"], true],
    ["GNU GPL (v3)", ["GPL-2.0"], false],
    ["GNU GPL (version 3 or later)", ["GPL-3.0"], true],
    ["GNU GPL (version 3 or later)", ["GPL-2.0"], false],
    ["BSD (3-Clause)", ["BSD-3-Clause"], true],
    ["BSD (3-Clause)", ["BSD-2-Clause"], false],
    ["MIT, 0BSD", ["MIT"], true],
    ["MIT (2024)", ["MIT"], true],
    ["BSD 3-Clause", ["BSD-3-Clause"], true],
    ['BSD 3-Clause "New" or "Revised" License', ["BSD-3-Clause"], true],
    ["BSD-3-Clause", ["BSD-3-Clause", 'BSD 3-Clause "New" or "Revised" License'], true],
    ["The Unlicense", ["Unlicense"], true],
    ["MIT", ["Apache-2.0"], false],
    ["GPL-3.0", ["GPL-2.0"], false],
    ["GPL-3.0", ["AGPL-3.0"], false],
    ["LGPL-3.0", ["GPL-3.0"], false],
    ["MIT", ["MIT-0"], false],
    ["Proprietary", ["GPL-3.0"], false],
  ] as const)("licenseMatches(%p, %p) は %p", (declared, detected, expected) => {
    expect(licenseMatches(declared, detected)).toBe(expected);
  });

  test("一致していれば pass になり、リリースのタグを指定して読む", async () => {
    const { fetchImpl, urls } = makeFetch();
    const findings = await runGitHubMetadataChecks(makeBundle(), { fetchImpl });
    expect(findings.map((f) => `${f.status} ${f.title}`)).toEqual([LICENSE_OK, DATE_OK]);
    expect(urls.toSorted()).toEqual([
      "https://api.github.com/repos/example/myapp/license?ref=v1.0.0",
      "https://api.github.com/repos/example/myapp/releases/tags/v1.0.0",
    ]);
  });

  test.each([
    {
      name: "種類が違う",
      license: { license: { spdx_id: "Apache-2.0", name: "Apache License 2.0" } },
      expected: ["warn License がリポジトリのライセンスと異なる"],
    },
    {
      name: "Proprietary だがリポジトリは OSS",
      locale: { License: "Proprietary" },
      expected: ["warn License がリポジトリのライセンスと異なる"],
    },
    {
      name: "括弧書きの版が違う",
      locale: { License: "GNU GPL (v3)" },
      license: { license: { spdx_id: "GPL-2.0", name: "GNU General Public License v2.0" } },
      expected: ["warn License がリポジトリのライセンスと異なる"],
    },
    {
      name: "GitHub が判定できない",
      license: { license: { spdx_id: "NOASSERTION", name: "Other" } },
      expected: [LICENSE_UNKNOWN],
    },
    {
      name: "ライセンスファイルがない",
      license: notFound(),
      expected: ["warn License の根拠がリポジトリにない"],
    },
    {
      name: "ライセンスファイルも LicenseUrl もない",
      locale: { LicenseUrl: undefined },
      license: notFound(),
      expected: ["warn License の根拠がリポジトリにない"],
    },
    {
      name: "ファイルがなく LicenseUrl は別の場所",
      locale: { LicenseUrl: "https://example.com/license" },
      license: notFound(),
      expected: [LICENSE_UNKNOWN],
    },
    {
      name: "ファイルがなく Proprietary",
      locale: { License: "Proprietary" },
      license: notFound(),
      expected: [],
    },
    {
      name: "ライセンスの取得だけ失敗",
      license: new Response("{}", { status: 500 }),
      expected: [LICENSE_UNKNOWN],
    },
    { name: "License が未設定", locale: { License: undefined }, expected: [] },
  ])("License: $name", async ({ locale, license, expected }) => {
    expect(await run(makeBundle(locale), RELEASE, license ?? MIT)).toEqual([...expected, DATE_OK]);
  });

  test.each([
    {
      name: "1 日違い",
      installer: { ReleaseDate: "2026-12-01" },
      expected: ["warn ReleaseDate がリリースの公開日と異なる"],
    },
    { name: "未設定", installer: { ReleaseDate: undefined }, expected: [] },
    {
      name: "Installers 側の値を優先",
      installer: {
        ReleaseDate: "2020-01-01",
        Installers: [{ InstallerUrl: URL_V1, ReleaseDate: "2026-12-02" }],
      },
      expected: [DATE_OK],
    },
  ])("ReleaseDate: $name", async ({ installer, expected }) => {
    expect(await run(makeBundle({}, installer))).toEqual([LICENSE_OK, ...expected]);
  });

  test.each([
    { text: "Local utility", expected: "warn プレリリースであることが説明文にない" },
    { text: "Alphabetical list utility", expected: "warn プレリリースであることが説明文にない" },
    { text: "Local utility (beta)", expected: "pass プレリリースであることを説明文に明記" },
    { text: "Pre-release build", expected: "pass プレリリースであることを説明文に明記" },
    { text: "ベータ版です", expected: "pass プレリリースであることを説明文に明記" },
  ])("プレリリース: $text", async ({ text, expected }) => {
    const findings = await run(makeBundle({ ShortDescription: text }), {
      ...RELEASE,
      prerelease: true,
    });
    expect(findings).toEqual([LICENSE_OK, DATE_OK, expected]);
  });

  test.each([
    { name: "リリースがない", release: notFound(), detail: "リリースが見つかりません" },
    {
      name: "API の回数制限",
      release: new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
      detail: "HTTP 403、API の回数制限",
    },
    { name: "通信エラー", release: new Error("network down"), detail: "network down" },
    { name: "JSON でない", release: new Response("zip"), detail: "JSON" },
    { name: "JSON がオブジェクトでない", release: [], detail: "応答の形式が不正" },
  ])("照合できないときは pass にせず未確認とする: $name", async ({ release, detail }) => {
    // ライセンスの 404 を「ファイルがない」と断定しないことも確かめる
    const findings = await runGitHubMetadataChecks(makeBundle(), makeFetch(release, notFound()));
    expect(findings.map((f) => `${f.status} ${f.title}`)).toEqual([UNVERIFIED]);
    expect(findings[0].detail).toContain(detail);
  });

  test.each([
    { name: "--offline", offline: true, url: URL_V1 },
    { name: "GitHub 以外", offline: false, url: "https://example.com/myapp.zip" },
    {
      name: "GitHub だが Releases 以外",
      offline: false,
      url: "https://github.com/example/myapp/raw/main/myapp.zip",
    },
    {
      name: "タグのエスケープが不正",
      offline: false,
      url: "https://github.com/example/myapp/releases/download/%E0%A4%A/myapp.zip",
    },
  ])("通信せず未確認とする: $name", async ({ offline, url }) => {
    const { fetchImpl, urls } = makeFetch();
    const bundle = makeBundle({}, { Installers: [{ InstallerUrl: url }] });
    const findings = await runGitHubMetadataChecks(bundle, { offline, fetchImpl });
    expect(findings.map((f) => `${f.status} ${f.title}`)).toEqual([UNVERIFIED]);
    expect(urls).toEqual([]);
  });

  test("配布元が混在するときは、対象外の Installer を未確認として示す", async () => {
    const { fetchImpl, urls } = makeFetch();
    const bundle = makeBundle(
      {},
      {
        Installers: [
          { InstallerUrl: URL_V1 },
          { InstallerUrl: "https://example.com/arm64.zip?sig=secret", ReleaseDate: "2020-01-01" },
          { InstallerUrl: URL_V1.replace("myapp.zip", "x86.zip") },
        ],
      },
    );
    const findings = await runGitHubMetadataChecks(bundle, { fetchImpl });
    expect(findings.map((f) => `${f.status} ${f.title}`)).toEqual([
      UNVERIFIED,
      LICENSE_OK,
      DATE_OK,
    ]);
    expect(findings[0].detail).toContain("Installers[1] (https://example.com/arm64.zip)");
    expect(findings[0].detail).not.toContain("Installers[0]");
    expect(findings[0].detail).not.toContain("Installers[2]");
    expect(urls).toHaveLength(2);
  });

  test("同じリリースの複数アーキテクチャは 1 回だけ照合し、タグの / をエスケープする", async () => {
    const { fetchImpl, urls } = makeFetch();
    const base = "https://github.com/example/myapp/releases/download/cli/v1.0.0";
    const bundle = makeBundle(
      {},
      {
        Installers: [
          { InstallerUrl: `${base}/x64.zip` },
          null,
          { InstallerUrl: `${base}/arm64.zip` },
        ],
      },
    );
    const findings = await runGitHubMetadataChecks(bundle, { fetchImpl });
    expect(findings.map((f) => `${f.status} ${f.title}`)).toEqual([LICENSE_OK, DATE_OK]);
    expect(urls).toHaveLength(2);
    expect(urls.every((u) => u.includes("cli%2Fv1.0.0"))).toBe(true);
  });
});
