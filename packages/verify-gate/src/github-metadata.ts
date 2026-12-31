import {
  getIndexedInstallerEntries,
  getInstallerHostFile,
  getLocaleHostFile,
} from "./manifest-rules";
import { sanitizeUrlForDisplay } from "./network-checks";
import type { FetchLike, GateFinding, ManifestBundle } from "./types";

export interface GitHubMetadataCheckOptions {
  offline?: boolean;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface ReleaseRef {
  owner: string;
  repo: string;
  tag: string;
}

type ApiResult =
  | { kind: "ok"; body: Record<string, unknown> }
  | { kind: "not-found" }
  | { kind: "error"; reason: string };

const CHECK_ID = "CMN-08";

/** 版を書かずに系統名だけを書いた表記（`GPL` など） */
const LICENSE_FAMILIES = new Set(["agpl", "apache", "bsd", "gpl", "lgpl", "mpl"]);

/** リポジトリに LICENSE がなくても矛盾しない表記 */
const CLOSED_LICENSE_PATTERN =
  /proprietary|freeware|freemium|shareware|commercial|copyright|all rights|eula|closed|custom|see license/i;

const PRERELEASE_WORDS =
  /\b(alpha|beta|preview|pre-?release|release candidate|rc\d*|experimental|nightly|canary|insider|early access|unstable)\b|ベータ|アルファ|プレビュー|プレリリース|試験|実験|開発版|先行/i;

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function parseReleaseUrl(rawUrl: string | null): ReleaseRef | null {
  const match = rawUrl?.match(
    /^https:\/\/github\.com\/([^/?#]+)\/([^/?#]+)\/releases\/download\/([^?#]+)\/[^/?#]+(?:[?#]|$)/i,
  );
  if (!match) return null;
  try {
    return { owner: match[1], repo: match[2], tag: decodeURIComponent(match[3]) };
  } catch {
    return null;
  }
}

function isSameRepo(rawUrl: string | null, ref: ReleaseRef): boolean {
  const match = rawUrl?.match(/^https:\/\/github\.com\/([^/?#]+)\/([^/?#]+)/i);
  return (
    match?.[1].toLowerCase() === ref.owner.toLowerCase() &&
    match[2].toLowerCase() === ref.repo.toLowerCase()
  );
}

/** `GNU GPL v3`・`GPL-3.0-or-later`・`GPL-3.0` などの表記差をなくす */
function canonicalizeLicense(text: string): string {
  return text
    .toLowerCase()
    .replace(/affero general public licen[sc]e/g, "agpl")
    .replace(/lesser general public licen[sc]e/g, "lgpl")
    .replace(/general public licen[sc]e/g, "gpl")
    .replace(/mozilla public licen[sc]e/g, "mpl")
    .replace(/\b(gnu|the|licen[sc]e[ds]?|version|software|only|clause)\b/g, " ")
    .replace(/v(?=\d)/g, "")
    .replace(/(\d)\.0\b/g, "$1")
    .replace(/[^a-z0-9]/g, "");
}

/** 併記の `or` と区別できるよう、名称の一部としての `or` を除く */
function dropQualifiers(text: string): string {
  return text.replace(/[\s-]or[\s-]later\b|"?\bnew"? or "?revised\b"?/gi, " ");
}

/** `GPL, version 3`・`GPL (v3)` の版を名称から切り離さない（切り離すと版違いを見落とす） */
function joinVersion(text: string): string {
  return text.replace(/[\s,;(]+(?=(?:v|ver\.?|version)?\s*\d{1,2}(?:\.\d+)*\b)/gi, " ");
}

export function licenseMatches(declared: string, detectedNames: readonly string[]): boolean {
  const detected = detectedNames.map((name) => canonicalizeLicense(dropQualifiers(name)));
  return joinVersion(dropQualifiers(declared))
    .split(/\s+(?:or|and|with)\s+|[/,;&+()|]/i)
    .map(canonicalizeLicense)
    .filter((part) => part.length > 0)
    .some((part) =>
      detected.some(
        (name) => name === part || (LICENSE_FAMILIES.has(part) && name.startsWith(part)),
      ),
    );
}

async function fetchApi(path: string, fetchImpl: FetchLike, timeoutMs: number): Promise<ApiResult> {
  try {
    const response = await fetchImpl(`https://api.github.com${path}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "winget-verify-gate" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404) return { kind: "not-found" };
      const limited = response.headers.get("x-ratelimit-remaining") === "0";
      return {
        kind: "error",
        reason: `HTTP ${response.status}${limited ? "、API の回数制限" : ""}`,
      };
    }
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && !Array.isArray(body)
      ? { kind: "ok", body: body as Record<string, unknown> }
      : { kind: "error", reason: "応答の形式が不正" };
  } catch (error) {
    return { kind: "error", reason: error instanceof Error ? error.message : String(error) };
  }
}

function finding(
  status: GateFinding["status"],
  title: string,
  detail: string,
  extra: Pick<GateFinding, "file" | "remediation"> = {},
): GateFinding {
  return { id: CHECK_ID, status, title, detail, guideRef: CHECK_ID, ...extra };
}

function evaluateReleaseDate(
  bundle: ManifestBundle,
  ref: ReleaseRef,
  release: Record<string, unknown>,
): GateFinding[] {
  const host = getInstallerHostFile(bundle);
  const published = asString(release.published_at)?.slice(0, 10);
  const declared = new Set<string>();
  for (const { entry } of getIndexedInstallerEntries(bundle)) {
    const entryRef = parseReleaseUrl(asString(entry?.InstallerUrl));
    if (!entryRef || !isSameRelease(entryRef, ref)) continue;
    const date = asString(entry?.ReleaseDate) ?? asString(host?.data.ReleaseDate);
    if (date) declared.add(date);
  }
  if (!published || declared.size === 0) return [];

  return [...declared].map((date) =>
    date === published
      ? finding("pass", "ReleaseDate がリリースの公開日と一致", `${date}（${ref.tag}）`, {
          file: host?.fileName,
        })
      : finding(
          "warn",
          "ReleaseDate がリリースの公開日と異なる",
          `マニフェスト=${date} / GitHub の公開日=${published}（UTC、${ref.tag}）`,
          {
            file: host?.fileName,
            remediation: `ReleaseDate を ${published} にしてください。`,
          },
        ),
  );
}

function evaluatePrerelease(
  bundle: ManifestBundle,
  ref: ReleaseRef,
  release: Record<string, unknown>,
): GateFinding[] {
  if (release.prerelease !== true) return [];
  const host = getLocaleHostFile(bundle);
  const disclosed = ["PackageName", "ShortDescription", "Description"].some((field) =>
    PRERELEASE_WORDS.test(asString(host?.data[field]) ?? ""),
  );
  return [
    disclosed
      ? finding("pass", "プレリリースであることを説明文に明記", ref.tag, { file: host?.fileName })
      : finding(
          "warn",
          "プレリリースであることが説明文にない",
          `GitHub では ${ref.tag} がプレリリースですが、PackageName / ShortDescription / Description に beta や preview などの語がありません。`,
          {
            file: host?.fileName,
            remediation:
              "ShortDescription または Description に、ベータ版などであることを明記してください。",
          },
        ),
  ];
}

function evaluateLicense(
  bundle: ManifestBundle,
  ref: ReleaseRef,
  result: ApiResult,
): GateFinding[] {
  const host = getLocaleHostFile(bundle);
  const declared = asString(host?.data.License);
  if (!declared) return [];
  const repo = `${ref.owner}/${ref.repo}`;
  const file = host?.fileName;

  if (result.kind === "error") {
    return [
      finding("skip", "License を照合できない（未確認）", `${repo}: ${result.reason}`, { file }),
    ];
  }
  if (result.kind === "not-found") {
    if (CLOSED_LICENSE_PATTERN.test(declared)) return [];
    const licenseUrl = asString(host?.data.LicenseUrl);
    if (licenseUrl && !isSameRepo(licenseUrl, ref)) {
      return [
        finding(
          "skip",
          "License を照合できない（未確認）",
          `${repo} の ${ref.tag} にライセンスファイルがなく、LicenseUrl は別の場所を指しています。`,
          { file },
        ),
      ];
    }
    return [
      finding(
        "warn",
        "License の根拠がリポジトリにない",
        `License="${declared}" ですが、${repo} の ${ref.tag} にライセンスファイルが見つかりません。`,
        {
          file,
          remediation:
            "リポジトリに LICENSE を置くか、公開済みのライセンス文書を LicenseUrl に指定してください。",
        },
      ),
    ];
  }

  const license = result.body.license as { spdx_id?: unknown; name?: unknown } | null | undefined;
  const spdxId = asString(license?.spdx_id);
  if (!spdxId || spdxId === "NOASSERTION") {
    return [
      finding(
        "skip",
        "License を照合できない（未確認）",
        `GitHub が ${repo} のライセンスの種類を判定できません。License="${declared}" が実際の文書と一致するか確認してください。`,
        { file },
      ),
    ];
  }
  const names = [spdxId, asString(license?.name)].filter((n): n is string => n !== null);
  if (licenseMatches(declared, names)) {
    return [
      finding(
        "pass",
        "License がリポジトリのライセンスと一致",
        `${declared}（${repo}: ${spdxId}）`,
        {
          file,
        },
      ),
    ];
  }
  return [
    finding(
      "warn",
      "License がリポジトリのライセンスと異なる",
      `マニフェスト="${declared}" / GitHub の判定=${spdxId}（${repo} の ${ref.tag}）`,
      {
        file,
        remediation:
          "配布物に適用されるライセンスを確認し、License と LicenseUrl を合わせてください。",
      },
    ),
  ];
}

function isSameRelease(a: ReleaseRef, b: ReleaseRef): boolean {
  return (
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.repo.toLowerCase() === b.repo.toLowerCase() &&
    a.tag === b.tag
  );
}

/** License・ReleaseDate・プレリリースの記載を、配布元の GitHub Release と照合する */
export async function runGitHubMetadataChecks(
  bundle: ManifestBundle,
  options: GitHubMetadataCheckOptions = {},
): Promise<GateFinding[]> {
  const refs: ReleaseRef[] = [];
  const outOfScope: string[] = [];
  for (const { index, entry } of getIndexedInstallerEntries(bundle)) {
    const url = asString(entry?.InstallerUrl);
    const ref = parseReleaseUrl(url);
    if (url && !ref) outOfScope.push(`Installers[${index}] (${sanitizeUrlForDisplay(url)})`);
    if (ref && !refs.some((known) => isSameRelease(known, ref))) refs.push(ref);
  }

  const unverified = "公開元との照合をしていない（未確認）";
  const manual = {
    remediation:
      "License・ReleaseDate・ベータ版などの明記が、公開元の記載と一致するか確認してください。",
  };
  if (options.offline) {
    return [finding("skip", unverified, "オフラインモードのため照合しませんでした。", manual)];
  }
  if (refs.length === 0) {
    return [
      finding("skip", unverified, "InstallerUrl が GitHub Releases ではありません。", manual),
    ];
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const findings: GateFinding[] = [];
  if (outOfScope.length > 0) {
    findings.push(
      finding(
        "skip",
        unverified,
        `InstallerUrl が GitHub Releases ではありません: ${outOfScope.join(", ")}`,
        { ...manual, file: getInstallerHostFile(bundle)?.fileName },
      ),
    );
  }
  for (const ref of refs) {
    const base = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
    const tag = encodeURIComponent(ref.tag);
    const [release, license] = await Promise.all([
      fetchApi(`${base}/releases/tags/${tag}`, fetchImpl, timeoutMs),
      fetchApi(`${base}/license?ref=${tag}`, fetchImpl, timeoutMs),
    ]);
    if (release.kind !== "ok") {
      // リリースを読めなければ、ライセンスの 404 も「ファイルがない」とは言えない
      const reason = release.kind === "error" ? release.reason : "リリースが見つかりません";
      findings.push(
        finding("skip", unverified, `${ref.owner}/${ref.repo} の ${ref.tag}: ${reason}`, manual),
      );
      continue;
    }
    findings.push(
      ...evaluateLicense(bundle, ref, license),
      ...evaluateReleaseDate(bundle, ref, release.body),
      ...evaluatePrerelease(bundle, ref, release.body),
    );
  }
  return findings;
}
