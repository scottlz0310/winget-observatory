import { getLocaleHostFile } from "./manifest-rules";
import type { GateFinding, ManifestBundle, SandboxFileChanges, SandboxFileList } from "./types";

/** 1 区分あたりに記録するパスの上限。超えた分は件数だけを残す */
export const MAX_RECORDED_PATHS = 200;

/** 所見に表示するパスの上限 */
const MAX_DISPLAYED_PATHS = 5;

/**
 * アプリ以外（Windows・WinGet）が書く場所。クリーンな Sandbox で実測したものだけを入れる。
 * 広く除外すると、アプリが残したファイルを見落とす。
 */
export const EXCLUDED_PATH_PREFIXES: readonly string[] = [
  "%LOCALAPPDATA%\\D3DSCache\\",
  "%LOCALAPPDATA%\\Microsoft\\input\\",
  "%LOCALAPPDATA%\\Microsoft\\Windows\\WebCache\\",
  "%LOCALAPPDATA%\\Packages\\Microsoft.DesktopAppInstaller_8wekyb3d8bbwe\\",
  "%LOCALAPPDATA%\\Packages\\MicrosoftWindows.Client.",
  "%PROGRAMDATA%\\Microsoft\\Network\\Downloader\\",
  "%USERPROFILE%\\AppData\\LocalLow\\Microsoft\\CryptnetFlushCache\\",
  "%USERPROFILE%\\AppData\\LocalLow\\Microsoft\\CryptnetUrlCache\\",
];

/**
 * Sandbox 内で動く PowerShell 5.1 の関数群。パスの一覧だけを取り、ファイルの内容は読まない。
 * 利用者名を含めないよう、パスは環境変数の形（`%APPDATA%\...`）で記録する。
 */
export function buildFileSnapshotFunctions(): string {
  const excluded = EXCLUDED_PATH_PREFIXES.map((p) => `'${p.replaceAll("'", "''")}'`).join(", ");
  return [
    `$ExcludedPathPrefixes = @(${excluded})`,
    `$MaxRecordedPaths = ${MAX_RECORDED_PATHS}`,
    String.raw`
function Get-FileSnapshot {
  $files = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  $roots = @(
    @{ Token = '%APPDATA%'; Path = $env:APPDATA },
    @{ Token = '%LOCALAPPDATA%'; Path = $env:LOCALAPPDATA },
    @{ Token = '%USERPROFILE%\AppData\LocalLow'; Path = (Join-Path $env:USERPROFILE 'AppData\LocalLow') },
    @{ Token = '%PROGRAMDATA%'; Path = $env:ProgramData },
    @{ Token = '%USERPROFILE%'; Path = $env:USERPROFILE }
  )
  foreach ($root in $roots) {
    $pending = New-Object 'System.Collections.Generic.Stack[object]'
    $pending.Push(@($root.Path, $root.Token))
    while ($pending.Count -gt 0) {
      $dirPath, $dirToken = $pending.Pop()
      try { $items = @(([IO.DirectoryInfo]$dirPath).GetFileSystemInfos()) } catch { continue }
      foreach ($item in $items) {
        $token = $dirToken + '\' + $item.Name
        if ($token -eq '%USERPROFILE%\AppData') { continue }
        $skip = $false
        foreach ($prefix in $ExcludedPathPrefixes) {
          if ($token.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { $skip = $true; break }
        }
        if ($skip) { continue }
        if ($item -is [IO.DirectoryInfo]) {
          # ジャンクションをたどると、同じ場所を繰り返し数える
          if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $pending.Push(@($item.FullName, $token)) }
        } else {
          [void]$files.Add($token)
        }
      }
    }
  }
  return ,$files
}

function Get-NewFileList($Before, $After) {
  $added = @($After | Where-Object { -not $Before.Contains($_) } | Sort-Object)
  return [ordered]@{
    total = $added.Count
    paths = @($added | Select-Object -First $MaxRecordedPaths)
  }
}`.trim(),
  ].join("\n");
}

function parseFileList(raw: unknown, label: string): SandboxFileList {
  const rec = raw as { total?: unknown; paths?: unknown } | null | undefined;
  if (
    !rec ||
    !Number.isInteger(rec.total) ||
    !Array.isArray(rec.paths) ||
    !rec.paths.every((p) => typeof p === "string") ||
    (rec.total as number) < rec.paths.length
  ) {
    throw new Error(`${label} は total（整数）と paths（文字列の配列）を持つ必要があります`);
  }
  return { total: rec.total as number, paths: rec.paths };
}

/** 旧版の sandbox-result.json には項目がないため、ないときは undefined を返す */
export function parseFileChanges(raw: unknown): SandboxFileChanges | undefined {
  if (raw === undefined || raw === null) return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    createdDuringRun: parseFileList(rec.createdDuringRun, "fileChanges.createdDuringRun"),
    remainingAfterUninstall:
      rec.remainingAfterUninstall === undefined || rec.remainingAfterUninstall === null
        ? undefined
        : parseFileList(rec.remainingAfterUninstall, "fileChanges.remainingAfterUninstall"),
  };
}

function describeFileList(label: string, list: SandboxFileList): string {
  if (list.total === 0) return `${label}: 0 件`;
  const shown = list.paths.slice(0, MAX_DISPLAYED_PATHS);
  const rest = list.total - shown.length;
  return `${label}: ${list.total} 件（${shown.join("、")}${rest > 0 ? `、ほか ${rest} 件` : ""}）`;
}

/** Sandbox で増えたファイルから、ローカル保存の開示（APP-DATA-01）が要るかを評価する */
export function evaluateFileChanges(
  bundle: ManifestBundle,
  fileChanges: SandboxFileChanges | undefined,
  sourceFile: string | undefined,
): GateFinding {
  const base = { id: "APP-DATA-01", file: sourceFile, guideRef: "APP-DATA-01" };
  if (!fileChanges) {
    return {
      ...base,
      status: "skip",
      title: "ファイルの差分が記録されていない",
      detail: "旧版の検証スクリプトの結果です。sandbox prepare をやり直すと記録されます。",
    };
  }

  const { createdDuringRun, remainingAfterUninstall } = fileChanges;
  const summary = [
    describeFileList("実行中に増えたファイル", createdDuringRun),
    remainingAfterUninstall
      ? describeFileList("アンインストール後に残ったファイル", remainingAfterUninstall)
      : "アンインストール後: 未計測",
  ].join(" / ");

  if (createdDuringRun.total === 0 && !remainingAfterUninstall?.total) {
    return {
      ...base,
      status: "skip",
      title: "ローカル保存は未検出（保存しない証明ではない）",
      detail: `${summary}。操作して初めて保存するアプリは、この検証では検出できません。`,
    };
  }

  const privacyUrl = getLocaleHostFile(bundle)?.data.PrivacyUrl;
  if (typeof privacyUrl === "string" && privacyUrl.trim().length > 0) {
    return {
      ...base,
      status: "pass",
      title: "ローカル保存を検出（PrivacyUrl は設定済み）",
      detail: `${summary}。保存先とアンインストール後の扱いが、ポリシーの記載と一致するか確認してください。`,
    };
  }
  return {
    ...base,
    status: "warn",
    title: "ローカル保存を検出したが PrivacyUrl が未設定",
    detail: `${summary}。Windows や依存パッケージのファイルを含むことがあります。`,
    remediation:
      "アプリが保存したファイルであれば、保存する項目・保存先・削除方法・アンインストール後の扱いを書いたプライバシーポリシーを公開し、PrivacyUrl を設定してください。",
  };
}
