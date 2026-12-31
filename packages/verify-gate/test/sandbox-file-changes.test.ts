import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { evaluateSandboxResult } from "../src/sandbox-evaluator";
import {
  buildFileSnapshotFunctions,
  evaluateFileChanges,
  MAX_RECORDED_PATHS,
  parseFileChanges,
} from "../src/sandbox-file-changes";
import { buildInsideSandboxScript } from "../src/sandbox-plan";
import type { ManifestBundle, SandboxFileChanges } from "../src/types";

function makeBundle(privacyUrl?: string): ManifestBundle {
  const localeFile = {
    filePath: "x.locale.en-US.yaml",
    fileName: "x.locale.en-US.yaml",
    kind: "defaultLocale" as const,
    schemaUrl: null,
    schemaVersion: null,
    data: privacyUrl === undefined ? {} : { PrivacyUrl: privacyUrl },
  };
  return {
    manifestDir: ".",
    files: [localeFile],
    versionFile: null,
    installerFile: null,
    defaultLocaleFile: localeFile,
    localeFiles: [],
    singletonFile: null,
  };
}

const NONE = { total: 0, paths: [] };
const ONE = { total: 1, paths: ["%APPDATA%\\myapp\\settings.json"] };
const MANY = { total: 300, paths: Array.from({ length: 200 }, (_, i) => `%APPDATA%\\myapp\\${i}`) };
const URL = "https://example.com/privacy";

describe("sandbox-file-changes", () => {
  test.each<{
    name: string;
    changes: SandboxFileChanges | undefined;
    privacyUrl?: string;
    status: string;
    detail: string;
  }>([
    { name: "旧版の結果", changes: undefined, status: "skip", detail: "旧版" },
    {
      name: "差分なし",
      changes: { createdDuringRun: NONE, remainingAfterUninstall: NONE },
      status: "skip",
      detail: "検出できません",
    },
    {
      name: "差分なし・アンインストール未計測",
      changes: { createdDuringRun: NONE },
      status: "skip",
      detail: "アンインストール後: 未計測",
    },
    {
      name: "実行中に増え、アンインストールで消える",
      changes: { createdDuringRun: ONE, remainingAfterUninstall: NONE },
      status: "warn",
      detail: "settings.json",
    },
    {
      name: "インストーラーが残した",
      changes: { createdDuringRun: NONE, remainingAfterUninstall: ONE },
      status: "warn",
      detail: "アンインストール後に残ったファイル: 1 件",
    },
    {
      name: "PrivacyUrl が空文字",
      changes: { createdDuringRun: ONE, remainingAfterUninstall: ONE },
      privacyUrl: " ",
      status: "warn",
      detail: "settings.json",
    },
    {
      name: "PrivacyUrl が設定済み",
      changes: { createdDuringRun: ONE, remainingAfterUninstall: ONE },
      privacyUrl: URL,
      status: "pass",
      detail: "ポリシーの記載と一致するか",
    },
    {
      name: "多数のファイル",
      changes: { createdDuringRun: MANY },
      status: "warn",
      detail: "ほか 295 件",
    },
  ])("評価: $name → $status", ({ changes, privacyUrl, status, detail }) => {
    const finding = evaluateFileChanges(makeBundle(privacyUrl), changes, "sandbox-result.json");
    expect(finding).toMatchObject({ id: "APP-DATA-01", status, file: "sandbox-result.json" });
    expect(finding.detail).toContain(detail);
  });

  test.each([
    { exitCode: 0, expected: 1 },
    { exitCode: 1, expected: 0 },
  ])("導入の終了コードが $exitCode なら、APP-DATA-01 は $expected 件", ({ exitCode, expected }) => {
    const findings = evaluateSandboxResult(makeBundle(), {
      schemaVersion: 1,
      executedAt: "2027-01-01T00:00:00.000Z",
      localManifestFilesEnabled: true,
      install: { command: "winget install", exitCode },
      arpBefore: [],
      arpAfterInstall: [],
      fileChanges: { createdDuringRun: ONE },
    });
    expect(findings.filter((f) => f.id === "APP-DATA-01")).toHaveLength(expected);
  });

  test.each([
    { name: "失敗・実行中 0 件", exitCode: 1, created: NONE, status: "skip", detail: "未計測" },
    { name: "失敗・実行中 1 件", exitCode: 1, created: ONE, status: "warn", detail: "未計測" },
    {
      name: "成功・実行中 0 件",
      exitCode: 0,
      created: NONE,
      status: "warn",
      detail: "Example.exe",
    },
    { name: "成功・実行中 1 件", exitCode: 0, created: ONE, status: "warn", detail: "Example.exe" },
  ])("残ったファイルはアンインストール成功時だけ評価する: $name", (c) => {
    const findings = evaluateSandboxResult(makeBundle(), {
      schemaVersion: 1,
      executedAt: "2027-01-01T00:00:00.000Z",
      localManifestFilesEnabled: true,
      install: { command: "winget install", exitCode: 0 },
      uninstall: { command: "winget uninstall", exitCode: c.exitCode },
      arpBefore: [],
      arpAfterInstall: [],
      fileChanges: {
        createdDuringRun: c.created,
        remainingAfterUninstall: {
          total: 1,
          paths: ["%LOCALAPPDATA%\\Programs\\Example\\Example.exe"],
        },
      },
    });
    const finding = findings.find((f) => f.id === "APP-DATA-01");
    expect(finding?.status).toBe(c.status as "skip" | "warn");
    expect(finding?.detail).toContain(c.detail);
    expect(finding?.detail.includes("Example.exe")).toBe(c.exitCode === 0);
  });

  test.skipIf(process.platform !== "win32")(
    "Sandbox 内スクリプトは、アンインストールの成功時だけ残ったファイルを記録する",
    () => {
      const script = buildInsideSandboxScript({
        packageIdentifier: "Example.MyApp",
        packageVersion: "1.2.3",
        probeCommands: [],
      });
      const line = script
        .split("\n")
        .find((l) => l.includes("$fileChanges.remainingAfterUninstall"));
      const probe = [
        "function Get-FileSnapshot { }",
        "function Get-NewFileList { 'recorded' }",
        "foreach ($o in @($null, @{ exitCode = 0 }, @{ exitCode = 1 })) {",
        "  $uninstallOutcome = $o",
        "  $fileChanges = [ordered]@{ createdDuringRun = 'kept' }",
        `  ${line}`,
        "  Write-Output ($fileChanges.Values -join ',')",
        "}",
      ].join("\n");
      const proc = Bun.spawnSync(["powershell.exe", "-NoProfile", "-Command", probe], {
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(proc.stderr.toString()).toBe("");
      expect(proc.stdout.toString().trim().split(/\r?\n/)).toEqual([
        "kept",
        "kept,recorded",
        "kept",
      ]);
    },
  );

  test("parseFileChanges は、項目のない旧版と、アンインストールを省いた結果を読める", () => {
    expect(parseFileChanges(undefined)).toBeUndefined();
    expect(parseFileChanges(null)).toBeUndefined();
    expect(parseFileChanges({ createdDuringRun: ONE })).toEqual({
      createdDuringRun: ONE,
      remainingAfterUninstall: undefined,
    });
    expect(parseFileChanges({ createdDuringRun: ONE, remainingAfterUninstall: NONE })).toEqual({
      createdDuringRun: ONE,
      remainingAfterUninstall: NONE,
    });
  });

  test.each([
    { name: "createdDuringRun がない", raw: {} },
    { name: "total が整数でない", raw: { createdDuringRun: { total: "1", paths: [] } } },
    { name: "paths が配列でない", raw: { createdDuringRun: { total: 1, paths: "a" } } },
    { name: "paths に文字列以外がある", raw: { createdDuringRun: { total: 1, paths: [1] } } },
    { name: "total が paths より少ない", raw: { createdDuringRun: { total: 0, paths: ["a"] } } },
    {
      name: "remainingAfterUninstall が不正",
      raw: { createdDuringRun: NONE, remainingAfterUninstall: [] },
    },
  ])("parseFileChanges は不正な形をエラーにする: $name", ({ raw }) => {
    expect(() => parseFileChanges(raw)).toThrow("fileChanges.");
  });

  test.skipIf(process.platform !== "win32")(
    "PowerShell 5.1 で、増えたファイルだけを環境変数の形で記録し、除外先とジャンクションをたどらない",
    () => {
      const home = mkdtempSync(join(tmpdir(), "vg-files-"));
      try {
        const put = (rel: string) => {
          const path = join(home, rel);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, "x");
        };
        put("AppData\\Roaming\\old.txt");
        put("AppData\\Local\\old.txt");
        put("AppData\\LocalLow\\old.txt");
        put("ProgramData\\old.txt");
        symlinkSync(join(home, "AppData\\Roaming"), join(home, "link"), "junction");
        const files = [
          "AppData\\Roaming\\myapp\\設定 [1].json",
          "AppData\\Local\\D3DSCache\\a\\b.dxcache",
          ".myapp\\config",
        ];
        const quoted = (rel: string) => `'${join(home, rel)}'`;
        const script = [
          "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)",
          buildFileSnapshotFunctions(),
          "$before = Get-FileSnapshot",
          "$none = Get-NewFileList $before (Get-FileSnapshot)",
          ...files.flatMap((f) => [
            `[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName(${quoted(f)}))`,
            `[IO.File]::WriteAllText(${quoted(f)}, 'x')`,
          ]),
          "$some = Get-NewFileList $before (Get-FileSnapshot)",
          `1..${MAX_RECORDED_PATHS + 5} | ForEach-Object { [IO.File]::WriteAllText((Join-Path ${quoted(".myapp")} $_), 'x') }`,
          "$many = Get-NewFileList $before (Get-FileSnapshot)",
          "[ordered]@{ none = $none; some = $some; manyTotal = $many.total; manyPaths = $many.paths.Count } | ConvertTo-Json -Depth 6",
        ].join("\n");
        const scriptPath = join(home, "ProgramData", "probe.ps1");
        writeFileSync(scriptPath, `\uFEFF${script}`);
        const proc = Bun.spawnSync(
          ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
          {
            env: {
              ...process.env,
              USERPROFILE: home,
              APPDATA: join(home, "AppData\\Roaming"),
              LOCALAPPDATA: join(home, "AppData\\Local"),
              ProgramData: join(home, "ProgramData"),
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        expect(proc.stderr.toString()).toBe("");
        const out = JSON.parse(proc.stdout.toString());
        expect(out.none).toEqual({ total: 0, paths: [] });
        expect(out.some.total).toBe(2);
        expect(out.some.paths.toSorted()).toEqual([
          "%APPDATA%\\myapp\\設定 [1].json",
          "%USERPROFILE%\\.myapp\\config",
        ]);
        expect(out.manyTotal).toBe(MAX_RECORDED_PATHS + 7);
        expect(out.manyPaths).toBe(MAX_RECORDED_PATHS);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    },
  );
});
