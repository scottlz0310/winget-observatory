import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/cli";
import { formatGateReportText, runManifestGate } from "../src/gate-runner";
import { loadManifestBundle } from "../src/manifest-loader";
import { evaluateManifestRules } from "../src/manifest-rules";
import { buildSyntheticPe } from "./pe-inspector.test";

const VALID_SHA = "A".repeat(64);

function writeManifestFixture(dir: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content, "utf8");
  }
}

function makeCleanPortableZipFixture(
  overrides: {
    manifestVersion?: string;
    schemaVersion?: string;
    installerYamlExtra?: string;
    installerUrl?: string;
    installerSha?: string;
    localeYamlExtra?: string;
    description?: string;
  } = {},
): Record<string, string> {
  const mv = overrides.manifestVersion ?? "1.28.0";
  const sv = overrides.schemaVersion ?? mv;
  return {
    "Example.MyCli.yaml": [
      `# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.${sv}.schema.json`,
      "PackageIdentifier: Example.MyCli",
      "PackageVersion: 1.0.0",
      "DefaultLocale: en-US",
      "ManifestType: version",
      `ManifestVersion: ${mv}`,
      "",
    ].join("\n"),
    "Example.MyCli.installer.yaml": [
      `# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.${sv}.schema.json`,
      "PackageIdentifier: Example.MyCli",
      "PackageVersion: 1.0.0",
      "Installers:",
      "  - Architecture: x64",
      "    InstallerType: zip",
      "    NestedInstallerType: portable",
      "    NestedInstallerFiles:",
      "      - RelativeFilePath: mycli.exe",
      "        PortableCommandAlias: mycli",
      `    InstallerUrl: ${overrides.installerUrl ?? "https://github.com/example/mycli/releases/download/v1.0.0/mycli-x64.zip"}`,
      `    InstallerSha256: ${overrides.installerSha ?? VALID_SHA}`,
      overrides.installerYamlExtra ?? "",
      "ManifestType: installer",
      `ManifestVersion: ${mv}`,
      "",
    ].join("\n"),
    "Example.MyCli.locale.en-US.yaml": [
      `# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.${sv}.schema.json`,
      "PackageIdentifier: Example.MyCli",
      "PackageVersion: 1.0.0",
      "PackageLocale: en-US",
      "Publisher: Example Dev",
      "PublisherUrl: https://github.com/example",
      "PackageName: MyCli",
      "PackageUrl: https://github.com/example/mycli",
      "License: MIT",
      "LicenseUrl: https://github.com/example/mycli/blob/main/LICENSE",
      `ShortDescription: ${overrides.description ?? "Local command line utility"}`,
      overrides.localeYamlExtra ?? "",
      "ManifestType: defaultLocale",
      `ManifestVersion: ${mv}`,
      "",
    ].join("\n"),
  };
}

describe("manifest-rules and gate-runner", () => {
  test("クリーンなポータブル ZIP マニフェスト＋静的リンク PE は全 pass になる", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-manifest-ok-"));
    try {
      const payload = Buffer.from("zip-release-payload");
      const sha = createHash("sha256").update(payload).digest("hex").toUpperCase();
      writeManifestFixture(
        tmpDir,
        makeCleanPortableZipFixture({
          installerSha: sha,
          localeYamlExtra: "PrivacyUrl: https://github.com/example/mycli/blob/main/PRIVACY.md",
        }),
      );

      const exePath = join(tmpDir, "mycli.exe");
      writeFileSync(
        exePath,
        buildSyntheticPe({
          machine: 0x8664,
          pe32Plus: true,
          importedDlls: ["KERNEL32.dll"],
          hasSignature: true,
        }),
      );

      const mockFetch = async () => new Response(payload, { status: 200 });
      const report = await runManifestGate(
        { manifestDir: tmpDir, binaryPath: exePath, verifySha256: true },
        { fetchImpl: mockFetch },
      );

      expect(report.passed).toBe(true);
      expect(report.summary.fail).toBe(0);
      expect(report.summary.warn).toBe(0);
      expect(report.findings.find((f) => f.id === "CMN-03-SHA256")?.status).toBe("pass");
      expect(formatGateReportText(report)).toContain("[verify-gate] PASS");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("旧版 ManifestVersion・$schema 不一致・可変 URL・AI 説明文の PrivacyUrl 欠落・Policy-Test 語句を検出する", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-manifest-bad-"));
    try {
      writeManifestFixture(
        tmpDir,
        makeCleanPortableZipFixture({
          manifestVersion: "1.6.0",
          schemaVersion: "1.28.0",
          installerUrl: "https://github.com/example/mycli/releases/latest/download/mycli.zip",
          description: "Adobe PDF AI assistant with OpenAI API key support",
        }),
      );
      const bundle = loadManifestBundle(tmpDir);
      const findings = evaluateManifestRules(bundle);

      expect(findings.some((f) => f.id === "CMN-02" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "CMN-03" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "CMN-06" && f.status === "warn")).toBe(true);
      expect(findings.some((f) => f.id === "APP-NET-01" && f.status === "warn")).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test.each([
    { version: "1.6.0", status: "fail", target: "1.28.0", detail: "下限 (1.12.0)" },
    { version: "1.10.0", status: "fail", target: "1.28.0", detail: "下限 (1.12.0)" },
    { version: "1.12.0", status: "warn", target: "1.28.0", detail: "審査で受け付けられます" },
    { version: "1.27.9", status: "warn", target: "1.28.0", detail: "審査で受け付けられます" },
    { version: "1.28.0", status: "pass" },
    { version: "1.29.0", status: "pass" },
    { version: "1.12.0", min: "1.28.0", status: "fail", target: "1.28.0", detail: "(1.28.0)" },
    { version: "1.28.0", min: "1.29.0", status: "fail", target: "1.29.0", detail: "(1.29.0)" },
    { version: "1.29.0", min: "1.29.0", status: "pass" },
    {
      version: "1.10.0",
      min: "1.10.0",
      status: "warn",
      target: "1.28.0",
      detail: "審査では 1.12.0 未満は更新を求められます",
    },
    { version: '""', status: "fail", target: "1.28.0", detail: "記載されていません" },
    {
      version: '""',
      min: "1.29.0",
      status: "fail",
      target: "1.29.0",
      detail: "記載されていません",
    },
  ])(
    "ManifestVersion $version（下限の指定: $min）の CMN-02 は $status",
    ({ version, min, status, target, detail }) => {
      const tmpDir = mkdtempSync(join(tmpdir(), "vg-manifest-version-"));
      try {
        const evaluate = (manifestVersion: string) => {
          writeManifestFixture(tmpDir, makeCleanPortableZipFixture({ manifestVersion }));
          return evaluateManifestRules(loadManifestBundle(tmpDir), {
            minManifestVersion: min,
          }).filter((f) => f.id === "CMN-02");
        };
        const findings = evaluate(version);

        expect([...new Set<string>(findings.map((f) => f.status))]).toEqual([status]);
        if (target && detail) {
          expect(findings).toHaveLength(3);
          for (const finding of findings) {
            expect(finding.detail).toContain(detail);
            expect(finding.remediation).toContain(target);
          }
          // 案内どおりに更新すれば合格になる
          expect(evaluate(target).map((f) => f.status)).toEqual(["pass"]);
        }
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  );

  test.each([
    {
      name: "通信の語も PrivacyUrl もない",
      description: "Local command line utility",
      localeYamlExtra: "",
      net: "pass",
      data: "warn",
    },
    {
      name: "通信の語があり PrivacyUrl がない",
      description: "AI assistant with OpenAI API key support",
      localeYamlExtra: "",
      net: "warn",
      data: "warn",
    },
    {
      name: "通信の語はなく PrivacyUrl がある",
      description: "Local command line utility",
      localeYamlExtra: "PrivacyUrl: https://github.com/example/mycli/blob/main/PRIVACY.md",
      net: "pass",
      data: "pass",
    },
    {
      name: "PrivacyUrl が空文字",
      description: "Local command line utility",
      localeYamlExtra: 'PrivacyUrl: ""',
      net: "pass",
      data: "warn",
    },
  ] as const)(
    "PrivacyUrl の要否: $name → APP-NET-01=$net / APP-DATA-01=$data",
    async ({ description, localeYamlExtra, net, data }) => {
      const tmpDir = mkdtempSync(join(tmpdir(), "vg-manifest-privacy-"));
      try {
        writeManifestFixture(tmpDir, makeCleanPortableZipFixture({ description, localeYamlExtra }));
        const report = await runManifestGate({ manifestDir: tmpDir, offline: true });
        const statusOf = (id: string) =>
          report.findings.filter((f) => f.id === id).map((f) => f.status);

        expect(statusOf("APP-NET-01")).toEqual([net]);
        expect(statusOf("APP-DATA-01")).toEqual([data]);
        expect(report.passed).toBe(true);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  );

  test.each([
    {
      name: "単体 portable EXE に PortableCommandAlias を誤設定すると fail",
      installerYaml: [
        "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
        "PackageIdentifier: Example.Tool",
        "PackageVersion: 1.0.0",
        "Installers:",
        "  - Architecture: x64",
        "    InstallerType: portable",
        "    PortableCommandAlias: mytool",
        "    InstallerUrl: https://github.com/example/tool/releases/download/v1.0.0/tool.exe",
        `    InstallerSha256: ${VALID_SHA}`,
        "ManifestType: installer",
        "ManifestVersion: 1.28.0",
      ].join("\n"),
      expectedId: "APP-CLI-03",
      expectedStatus: "fail" as const,
    },
    {
      name: "ZIP 内包 inno インストーラーに PortableCommandAlias を設定すると fail、UpgradeBehavior 未設定は warn",
      installerYaml: [
        "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
        "PackageIdentifier: Example.Tool",
        "PackageVersion: 1.0.0",
        "Installers:",
        "  - Architecture: x64",
        "    InstallerType: zip",
        "    NestedInstallerType: inno",
        "    NestedInstallerFiles:",
        "      - RelativeFilePath: setup.exe",
        "        PortableCommandAlias: wrong",
        "    InstallerUrl: https://github.com/example/tool/releases/download/v1.0.0/setup.zip",
        `    InstallerSha256: ${VALID_SHA}`,
        "ManifestType: installer",
        "ManifestVersion: 1.28.0",
      ].join("\n"),
      expectedId: "PKG-PORT-02",
      expectedStatus: "fail" as const,
    },
    {
      name: "カスタム exe で InstallerSwitches.Silent 欠落は fail",
      installerYaml: [
        "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
        "PackageIdentifier: Example.Tool",
        "PackageVersion: 1.0.0",
        "Installers:",
        "  - Architecture: x64",
        "    InstallerType: exe",
        "    UpgradeBehavior: uninstallPrevious",
        "    InstallerUrl: https://github.com/example/tool/releases/download/v1.0.0/setup.exe",
        `    InstallerSha256: ${VALID_SHA}`,
        "ManifestType: installer",
        "ManifestVersion: 1.28.0",
      ].join("\n"),
      expectedId: "PKG-INST-04",
      expectedStatus: "fail" as const,
    },
    {
      name: "スクリプト拡張子 (.ps1) の直接参照は NG-01 で fail",
      installerYaml: [
        "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
        "PackageIdentifier: Example.Tool",
        "PackageVersion: 1.0.0",
        "Installers:",
        "  - Architecture: x64",
        "    InstallerType: zip",
        "    NestedInstallerType: portable",
        "    NestedInstallerFiles:",
        "      - RelativeFilePath: run.ps1",
        "        PortableCommandAlias: runtool",
        "    InstallerUrl: https://github.com/example/tool/releases/download/v1.0.0/tool.zip",
        `    InstallerSha256: ${VALID_SHA}`,
        "ManifestType: installer",
        "ManifestVersion: 1.28.0",
      ].join("\n"),
      expectedId: "NG-01",
      expectedStatus: "fail" as const,
    },
  ])("$name", ({ installerYaml, expectedId, expectedStatus }) => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-branch-"));
    try {
      const base = makeCleanPortableZipFixture();
      writeManifestFixture(tmpDir, {
        "Example.Tool.yaml": base["Example.MyCli.yaml"].replaceAll("Example.MyCli", "Example.Tool"),
        "Example.Tool.installer.yaml": installerYaml,
        "Example.Tool.locale.en-US.yaml": base["Example.MyCli.locale.en-US.yaml"].replaceAll(
          "Example.MyCli",
          "Example.Tool",
        ),
      });
      const findings = evaluateManifestRules(loadManifestBundle(tmpDir));
      expect(findings.some((f) => f.id === expectedId && f.status === expectedStatus)).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("SHA-256 不一致および HTTP 404 をネットワーク検証で fail 検知し、offline では skip する", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-net-"));
    try {
      writeManifestFixture(tmpDir, makeCleanPortableZipFixture());

      const offlineReport = await runManifestGate({ manifestDir: tmpDir, offline: true });
      expect(offlineReport.findings.find((f) => f.id === "CMN-03-NET")?.status).toBe("skip");

      const mismatchReport = await runManifestGate(
        { manifestDir: tmpDir, verifySha256: true },
        {
          fetchImpl: async (url) => {
            if (String(url).endsWith(".zip")) {
              return new Response("different-bytes", { status: 200 });
            }
            return new Response(null, { status: 404 });
          },
        },
      );
      expect(mismatchReport.passed).toBe(false);
      expect(
        mismatchReport.findings.some((f) => f.id === "CMN-03-SHA256" && f.status === "fail"),
      ).toBe(true);
      expect(
        mismatchReport.findings.some((f) => f.id === "CMN-04-NET" && f.status === "fail"),
      ).toBe(true);

      // HEAD が 405 Method Not Allowed の場合は GET へフォールバックして到達確認できること
      let headCalls = 0;
      let getCalls = 0;
      const fallbackReport = await runManifestGate(
        { manifestDir: tmpDir, verifySha256: false },
        {
          fetchImpl: async (_url, init) => {
            if (init?.method === "HEAD") {
              headCalls++;
              return new Response(null, { status: 405 });
            }
            getCalls++;
            return new Response("ok", { status: 200 });
          },
        },
      );
      expect(headCalls).toBeGreaterThan(0);
      expect(getCalls).toBeGreaterThan(0);
      expect(fallbackReport.passed).toBe(true);

      // リダイレクト先 URL のクエリ文字列（GitHub Release アセットの sig/jwt 等）が表示から除去されること
      const redirectReport = await runManifestGate(
        { manifestDir: tmpDir, verifySha256: false },
        {
          fetchImpl: async () => {
            const res = new Response(null, { status: 200 });
            Object.defineProperty(res, "url", {
              value:
                "https://release-assets.githubusercontent.com/asset/1234?sig=SECRET_SIG&jwt=SECRET_JWT#frag",
            });
            return res;
          },
        },
      );
      const netFinding = redirectReport.findings.find(
        (f) => f.id === "CMN-03-NET" && f.status === "pass",
      );
      expect(netFinding?.detail).toContain(
        "https://release-assets.githubusercontent.com/asset/1234",
      );
      expect(netFinding?.detail).not.toContain("SECRET_SIG");
      expect(netFinding?.detail).not.toContain("SECRET_JWT");
      expect(netFinding?.detail).not.toContain("#frag");

      const { sanitizeUrlForDisplay } = await import("../src/network-checks");
      expect(sanitizeUrlForDisplay("https://user:pass@example.invalid/a/b?token=1#top")).toBe(
        "https://example.invalid/a/b",
      );
      expect(sanitizeUrlForDisplay("not-a-valid-url?secret=1")).toBe("not-a-valid-url");
      expect(sanitizeUrlForDisplay("plain-text")).toBe("plain-text");

      // ネットワーク例外は fail として捕捉されること
      const errorReport = await runManifestGate(
        { manifestDir: tmpDir, verifySha256: false },
        {
          fetchImpl: async () => {
            throw new Error("ECONNREFUSED");
          },
        },
      );
      expect(errorReport.passed).toBe(false);
      expect(errorReport.findings.some((f) => f.id === "CMN-03-NET" && f.status === "fail")).toBe(
        true,
      );
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("必須ファイル不足・ファイル間識別子不一致・HTTP URL・不正 SHA・欠落メタデータを網羅検出する", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-edge-"));
    try {
      writeManifestFixture(tmpDir, {
        "Broken.installer.yaml": [
          "PackageIdentifier: Example.A",
          "PackageVersion: 1.0.0",
          "Installers:",
          "  - Architecture: x64",
          "    InstallerType: zip",
          "    InstallerUrl: http://example.com/app.ps1",
          "    InstallerSha256: short",
          "ManifestType: installer",
        ].join("\n"),
        "Broken.locale.en-US.yaml": [
          "PackageIdentifier: Example.B",
          "PackageVersion: 2.0.0",
          "PackageLocale: en-US",
          "PublisherUrl: http://example.com",
          "License: MIT",
          "ManifestType: defaultLocale",
          "ManifestVersion: 1.28.0",
        ].join("\n"),
      });
      const findings = evaluateManifestRules(loadManifestBundle(tmpDir));
      expect(findings.some((f) => f.id === "CMN-02-STRUCTURE" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "CMN-02" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "CMN-03" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "NG-01" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "PKG-PORT-02" && f.status === "fail")).toBe(true);
      expect(findings.some((f) => f.id === "CMN-04" && f.status === "warn")).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("Installers や NestedInstallerFiles に null 等の非オブジェクト要素が混在した場合は元インデックス付きで fail にする", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-nonobj-"));
    try {
      const base = makeCleanPortableZipFixture();
      writeManifestFixture(tmpDir, {
        ...base,
        "Example.MyCli.installer.yaml": [
          "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
          "PackageIdentifier: Example.MyCli",
          "PackageVersion: 1.0.0",
          "Installers:",
          "  - Architecture: x64",
          "    InstallerType: zip",
          "    NestedInstallerType: portable",
          "    NestedInstallerFiles:",
          "      - RelativeFilePath: mycli.exe",
          "        PortableCommandAlias: mycli",
          "      - null",
          "    InstallerUrl: https://github.com/example/mycli/releases/download/v1.0.0/mycli-x64.zip",
          `    InstallerSha256: ${VALID_SHA}`,
          "  - null",
          "  - Architecture: arm64",
          "    InstallerType: portable",
          "    InstallerUrl: http://insecure.example.com/mycli-arm64.exe",
          `    InstallerSha256: ${VALID_SHA}`,
          "ManifestType: installer",
          "ManifestVersion: 1.28.0",
          "",
        ].join("\n"),
      });

      const report = await runManifestGate({ manifestDir: tmpDir, offline: true });
      expect(report.passed).toBe(false);
      expect(
        report.findings.some(
          (f) => f.id === "CMN-03" && f.status === "fail" && f.title.includes("Installers[1]"),
        ),
      ).toBe(true);
      expect(
        report.findings.some(
          (f) => f.id === "CMN-03" && f.status === "fail" && f.title.includes("Installers[2]"),
        ),
      ).toBe(true);
      expect(
        report.findings.some(
          (f) =>
            f.id === "PKG-PORT-02" &&
            f.status === "fail" &&
            f.title.includes("NestedInstallerFiles[1]"),
        ),
      ).toBe(true);

      const cliOut: string[] = [];
      const cliErr: string[] = [];
      const exitCode = await runCli(["check", tmpDir, "--offline", "--json"], {
        io: { stdout: (t) => cliOut.push(t), stderr: (t) => cliErr.push(t) },
      });
      expect(exitCode).toBe(1);
      expect(JSON.parse(cliOut[0] ?? "{}").passed).toBe(false);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("PE の VC++ ランタイム依存チェックは別アーキテクチャの PackageDependencies を流用せず該当アーキテクチャで判定する", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-arch-dep-"));
    try {
      const exePath = join(tmpDir, "mycli-x64.exe");
      writeFileSync(
        exePath,
        buildSyntheticPe({
          machine: 0x8664,
          pe32Plus: true,
          importedDlls: ["KERNEL32.dll", "VCRUNTIME140.dll"],
          hasSignature: true,
        }),
      );

      const base = makeCleanPortableZipFixture();
      // arm64 エントリにだけ Microsoft.VCRedist.2015+.x64 があり、x64 エントリには無い
      writeManifestFixture(tmpDir, {
        ...base,
        "Example.MyCli.installer.yaml": [
          "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
          "PackageIdentifier: Example.MyCli",
          "PackageVersion: 1.0.0",
          "Installers:",
          "  - Architecture: x64",
          "    InstallerType: portable",
          "    InstallerUrl: https://github.com/example/mycli/releases/download/v1.0.0/mycli-x64.exe",
          `    InstallerSha256: ${VALID_SHA}`,
          "  - Architecture: arm64",
          "    InstallerType: portable",
          "    InstallerUrl: https://github.com/example/mycli/releases/download/v1.0.0/mycli-arm64.exe",
          `    InstallerSha256: ${VALID_SHA}`,
          "    Dependencies:",
          "      PackageDependencies:",
          "        - PackageIdentifier: Microsoft.VCRedist.2015+.x64",
          "ManifestType: installer",
          "ManifestVersion: 1.28.0",
          "",
        ].join("\n"),
      });

      const failReport = await runManifestGate({
        manifestDir: tmpDir,
        binaryPath: exePath,
        offline: true,
      });
      expect(failReport.passed).toBe(false);
      expect(failReport.findings.some((f) => f.id === "PKG-PORT-01" && f.status === "fail")).toBe(
        true,
      );

      // x64 エントリ自身に宣言すれば pass する
      writeManifestFixture(tmpDir, {
        ...base,
        "Example.MyCli.installer.yaml": [
          "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
          "PackageIdentifier: Example.MyCli",
          "PackageVersion: 1.0.0",
          "Installers:",
          "  - Architecture: x64",
          "    InstallerType: portable",
          "    InstallerUrl: https://github.com/example/mycli/releases/download/v1.0.0/mycli-x64.exe",
          `    InstallerSha256: ${VALID_SHA}`,
          "    Dependencies:",
          "      PackageDependencies:",
          "        - PackageIdentifier: Microsoft.VCRedist.2015+.x64",
          "  - Architecture: arm64",
          "    InstallerType: portable",
          "    InstallerUrl: https://github.com/example/mycli/releases/download/v1.0.0/mycli-arm64.exe",
          `    InstallerSha256: ${VALID_SHA}`,
          "ManifestType: installer",
          "ManifestVersion: 1.28.0",
          "",
        ].join("\n"),
      });

      const passReport = await runManifestGate({
        manifestDir: tmpDir,
        binaryPath: exePath,
        offline: true,
      });
      expect(passReport.passed).toBe(true);
      expect(passReport.findings.some((f) => f.id === "PKG-PORT-01" && f.status === "pass")).toBe(
        true,
      );
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test.each([
    {
      name: "エントリ固有の Dependencies が無い場合はルートの VC++ 依存へフォールバックして pass",
      entryDepsLines: [],
      expectedPassed: true,
      expectedStatus: "pass" as const,
    },
    {
      name: "エントリ固有の空 Dependencies ({}) の場合はルートの VC++ 依存へフォールバックして pass",
      entryDepsLines: ["    Dependencies: {}"],
      expectedPassed: true,
      expectedStatus: "pass" as const,
    },
    {
      name: "エントリ固有の別 PackageDependencies がある場合はルートの VC++ 依存を継承せず fail",
      entryDepsLines: [
        "    Dependencies:",
        "      PackageDependencies:",
        "        - PackageIdentifier: Example.OtherRuntime",
      ],
      expectedPassed: false,
      expectedStatus: "fail" as const,
    },
    {
      name: "エントリ固有の ExternalDependencies（非パッケージ依存）がある場合もルートを継承せず fail",
      entryDepsLines: [
        "    Dependencies:",
        "      ExternalDependencies:",
        "        - CustomNativeSdk",
      ],
      expectedPassed: false,
      expectedStatus: "fail" as const,
    },
    {
      name: "エントリ固有の WindowsFeatures（非パッケージ依存）がある場合もルートを継承せず fail",
      entryDepsLines: ["    Dependencies:", "      WindowsFeatures:", "        - NetFx3"],
      expectedPassed: false,
      expectedStatus: "fail" as const,
    },
    {
      name: "エントリ固有の WindowsLibraries（非パッケージ依存）がある場合もルートを継承せず fail",
      entryDepsLines: [
        "    Dependencies:",
        "      WindowsLibraries:",
        "        - Microsoft.VCLibs.140.00",
      ],
      expectedPassed: false,
      expectedStatus: "fail" as const,
    },
  ])("WinGet 依存上書き規則: $name", async ({ entryDepsLines, expectedPassed, expectedStatus }) => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vg-dep-override-"));
    try {
      const exePath = join(tmpDir, "mycli-x64.exe");
      writeFileSync(
        exePath,
        buildSyntheticPe({
          machine: 0x8664,
          pe32Plus: true,
          importedDlls: ["KERNEL32.dll", "VCRUNTIME140.dll"],
          hasSignature: true,
        }),
      );

      const base = makeCleanPortableZipFixture();
      writeManifestFixture(tmpDir, {
        ...base,
        "Example.MyCli.installer.yaml": [
          "# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json",
          "PackageIdentifier: Example.MyCli",
          "PackageVersion: 1.0.0",
          "Dependencies:",
          "  PackageDependencies:",
          "    - PackageIdentifier: Microsoft.VCRedist.2015+.x64",
          "Installers:",
          "  - Architecture: x64",
          "    InstallerType: portable",
          "    InstallerUrl: https://github.com/example/mycli/releases/download/v1.0.0/mycli-x64.exe",
          `    InstallerSha256: ${VALID_SHA}`,
          ...entryDepsLines,
          "ManifestType: installer",
          "ManifestVersion: 1.28.0",
          "",
        ].join("\n"),
      });

      const report = await runManifestGate({
        manifestDir: tmpDir,
        binaryPath: exePath,
        offline: true,
      });
      expect(report.passed).toBe(expectedPassed);
      expect(
        report.findings.some((f) => f.id === "PKG-PORT-01" && f.status === expectedStatus),
      ).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
