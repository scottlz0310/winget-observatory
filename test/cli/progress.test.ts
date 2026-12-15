import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDashboard } from "../../scripts/build-pages";
import type { GitHubApiClient, GitHubDetailedSearchResult } from "../../src/api/github";
import { parseArgs, resolveDefaultDataDir, runProgressCli } from "../../src/cli/progress";
import { QUEUE_BASIS, QUEUE_BASIS_GLOBAL } from "../../src/domain/progress-csv";
import { reportSkippedObservation } from "../../src/domain/progress-format";
import { emptyOpenQueuePage, openQueuePage } from "../helpers/open-queue";

const daysAgoIso = (days: number, offsetHours = 0): string =>
  new Date(Date.now() - days * 86_400_000 + offsetHours * 3_600_000).toISOString();

describe("CLI: progress parseArgs", () => {
  test("デフォルト値が正しく設定される", () => {
    const envKeys = [
      "WINGET_TARGET_PR",
      "WINGET_REPOSITORY",
      "WINGET_LOG_PATH",
      "WINGET_SNAPSHOT_PATH",
    ];
    const saved = envKeys.map((key) => [key, process.env[key]] as const);
    delete process.env.WINGET_TARGET_PR;
    delete process.env.WINGET_REPOSITORY;
    delete process.env.WINGET_LOG_PATH;
    delete process.env.WINGET_SNAPSHOT_PATH;

    try {
      const opts = parseArgs([]);
      expect(opts.targetPr).toBe(464302);
      expect(opts.repository).toBe("microsoft/winget-pkgs");
      expect(opts.lookbackDays).toBe(30);
      expect(opts.firstTimerLookbackDays).toBe(90);
      expect(opts.fetchBudget).toBe(300);
      expect(opts.fetchLimit).toBe(5000);
      expect(opts.metadataRefreshBudget).toBe(100);
      expect(opts.cacheRetentionDays).toBe(120);
      expect(opts.noLog).toBeFalse();
      expect(opts.asJson).toBeFalse();
    } finally {
      // process.env オブジェクト自体は置換せず、変更したキーだけを復元する
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test("コマンドライン引数を正しくパースする", () => {
    const opts = parseArgs([
      "--target-pr",
      "99999",
      "--repo",
      "custom/repo",
      "--lookback-days",
      "14",
      "--first-timer-lookback-days",
      "60",
      "--fetch-budget",
      "20",
      "--fetch-limit",
      "200",
      "--metadata-refresh-budget",
      "50",
      "--cache-retention-days",
      "180",
      "--log-path",
      "custom.csv",
      "--snapshot-path",
      "custom.json",
      "--no-log",
      "--as-json",
    ]);

    expect(opts.targetPr).toBe(99999);
    expect(opts.repository).toBe("custom/repo");
    expect(opts.lookbackDays).toBe(14);
    expect(opts.firstTimerLookbackDays).toBe(60);
    expect(opts.fetchBudget).toBe(20);
    expect(opts.fetchLimit).toBe(200);
    expect(opts.metadataRefreshBudget).toBe(50);
    expect(opts.cacheRetentionDays).toBe(180);
    expect(opts.logPath).toBe("custom.csv");
    expect(opts.snapshotPath).toBe("custom.json");
    expect(opts.noLog).toBeTrue();
    expect(opts.asJson).toBeTrue();
  });

  test("--no-target-pr を解釈する", () => {
    const opts = parseArgs(["--no-target-pr"]);
    expect(opts.noTargetPr).toBeTrue();
  });

  test.each([
    [["--target-pr", "abc"], "無効な値"],
    [["--target-pr", "-5"], undefined],
    [["--lookback-days", "0"], "無効な値"],
    [["--lookback-days", "400"], "無効な値"],
    [["--first-timer-lookback-days", "0"], "無効な値"],
    [["--first-timer-lookback-days", "400"], "無効な値"],
    [["--first-timer-lookback-days"], "必要です"],
    [["--fetch-budget", "1001"], "無効な値"],
    [["--fetch-budget", "0"], "無効な値"],
    [["--sample-size", "30"], "未知のオプション"],
    [["--cache-path"], "必要です"],
    [["--fetch-limit", "0"], "無効な値"],
    [["--fetch-limit", "10001"], "無効な値"],
    [["--metadata-refresh-budget", "abc"], "無効な値"],
    [["--metadata-refresh-budget", "-1"], undefined],
    [["--metadata-refresh-budget", "1001"], "無効な値"],
    [["--cache-retention-days", "abc"], "無効な値"],
    [["--cache-retention-days", "-1"], undefined],
    [["--cache-retention-days", "3651"], "無効な値"],
    [["--target-pr"], "必要です"],
    [["--target-pr", "--no-log"], "必要です"],
    [["--log-path", "--no-log"], "必要です"],
    [["--unknown-option"], "未知のオプション"],
  ])("不正な引数 %j を拒否する", (args, message) => {
    expect(() => parseArgs(args)).toThrow(message);
  });
});

describe("CLI: resolveDefaultDataDir", () => {
  test("既定の保存先は実行時の cwd ではなくリポジトリルートの data/ を起点に解決する", () => {
    const tempWorkingDir = mkdtempSync(join(tmpdir(), "winget-progress-external-cwd-"));
    const originalCwd = process.cwd();
    const expectedRepoDataDir = join(__dirname, "../../data");

    try {
      const defaultDir1 = resolveDefaultDataDir();
      expect(defaultDir1).toBe(expectedRepoDataDir);

      process.chdir(tempWorkingDir);
      const defaultDir2 = resolveDefaultDataDir();
      expect(defaultDir2).toBe(expectedRepoDataDir);
      expect(defaultDir2).not.toBe(join(tempWorkingDir, "data"));
    } finally {
      process.chdir(originalCwd);
      rmSync(tempWorkingDir, { recursive: true, force: true });
    }
  });
});

describe("CLI: runProgressCli with mock client", () => {
  test("PR が CLOSED の場合はログ出力して snapshot: null を返す", async () => {
    const createdIso = daysAgoIso(3);
    const closedIso = daysAgoIso(2);
    const mockClient = {
      getPullRequestDetails: async () => ({
        number: 100,
        title: "Closed PR",
        url: "https://github.com/test/repo/pull/100",
        state: "CLOSED" as const,
        isDraft: false,
        createdAt: createdIso,
        updatedAt: createdIso,
        mergedAt: null,
        closedAt: closedIso,
        labels: [],
        commits: [],
      }),
    } as unknown as GitHubApiClient;

    const logs: string[] = [];
    const res = await runProgressCli(
      {
        targetPr: 100,
        repository: "test/repo",
        lookbackDays: 30,
        fetchBudget: 30,
        fetchLimit: 1000,
        noLog: true,
        asJson: false,
      },
      mockClient,
      (msg) => logs.push(msg),
    );

    expect(res.snapshot).toBeNull();
    expect(logs.some((l) => l.includes("ステータス                 : CLOSED"))).toBeTrue();
    expect(logs.some((l) => l.includes("通算所要日数"))).toBeTrue();
  });

  test("必須ラベルが不足している場合は snapshot: null を返す", async () => {
    const createdIso = daysAgoIso(3);
    const mockClient = {
      getPullRequestDetails: async () => ({
        number: 101,
        title: "Incomplete PR",
        url: "https://github.com/test/repo/pull/101",
        state: "OPEN" as const,
        isDraft: false,
        createdAt: createdIso,
        updatedAt: createdIso,
        mergedAt: null,
        closedAt: null,
        labels: ["New-Package"], // 2つ不足
        commits: [],
      }),
    } as unknown as GitHubApiClient;

    const logs: string[] = [];
    const res = await runProgressCli(
      {
        targetPr: 101,
        repository: "test/repo",
        lookbackDays: 30,
        fetchBudget: 30,
        fetchLimit: 1000,
        noLog: true,
        asJson: false,
      },
      mockClient,
      (msg) => logs.push(msg),
    );

    expect(res.snapshot).toBeNull();
    expect(logs.some((l) => l.includes("不足ラベル"))).toBeTrue();
  });

  test("正常系でスナップショット生成と CSV/JSON 出力が行われる", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-progress-test-"));
    const logPath = join(tmpDir, "progress-history.csv");
    const snapshotPath = join(tmpDir, "latest-progress.json");
    const createdIso = daysAgoIso(3);
    const labeledIso = daysAgoIso(3, 1);

    try {
      const mockClient = {
        getPullRequestDetails: async () => ({
          number: 200,
          title: "Valid PR",
          url: "https://github.com/test/repo/pull/200",
          state: "OPEN" as const,
          isDraft: false,
          createdAt: createdIso,
          updatedAt: createdIso,
          mergedAt: null,
          closedAt: null,
          labels: ["New-Package", "Azure-Pipeline-Passed", "Validation-Completed"],
          commits: [
            {
              oid: "1234567890",
              messageHeadline: "feat: add package",
              committedDate: createdIso,
            },
          ],
        }),
        getIssueTimeline: async () => [
          {
            event: "labeled",
            created_at: labeledIso,
            label: { name: "New-Package" },
          },
          {
            event: "labeled",
            created_at: labeledIso,
            label: { name: "Azure-Pipeline-Passed" },
          },
          {
            event: "labeled",
            created_at: labeledIso,
            label: { name: "Validation-Completed" },
          },
        ],
        searchOpenQueuePage: emptyOpenQueuePage,
        searchIssuesDetailed: async () => ({
          totalCount: 5,
          items: [
            {
              number: 100,
              title: "Oldest healthy PR",
              html_url: "https://github.com/test/repo/pull/100",
              created_at: daysAgoIso(33),
              updated_at: daysAgoIso(32),
            },
          ],
        }),
      } as unknown as GitHubApiClient;

      const logs: string[] = [];
      const res = await runProgressCli(
        {
          targetPr: 200,
          repository: "test/repo",
          lookbackDays: 30,
          fetchBudget: 30,
          fetchLimit: 1000,
          logPath,
          snapshotPath,
          noLog: false,
          asJson: false,
        },
        mockClient,
        (msg) => logs.push(msg),
      );

      expect(res.snapshot).not.toBeNull();
      expect(res.snapshot?.TargetPr).toBe(200);
      expect(existsSync(logPath)).toBeTrue();
      expect(existsSync(snapshotPath)).toBeTrue();

      const csvContent = readFileSync(logPath, "utf-8");
      expect(csvContent).toContain('"200"');
      expect(csvContent).toContain('"TotalLifetimeDays"');

      const jsonContent = JSON.parse(readFileSync(snapshotPath, "utf-8"));
      expect(jsonContent.TargetPr).toBe(200);
      expect(jsonContent.PrTitle).toBe("Valid PR");

      // CLI 出力スナップショットを buildDashboard に渡して HTML 生成を検証
      const siteDir = join(tmpDir, "site");
      const { htmlPath } = buildDashboard({
        dataDir: tmpDir,
        outputDir: siteDir,
      });
      expect(existsSync(htmlPath)).toBeTrue();
      const htmlContent = readFileSync(htmlPath, "utf-8");
      expect(htmlContent).toContain("Valid PR");
      expect(htmlContent).toContain("200");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("マージ済み候補が複数ページ（101件以上）に渡る場合もページネーションして取得する", async () => {
    const searchPageCalls: number[] = [];
    const createdIso = daysAgoIso(3);
    const labeledIso = daysAgoIso(3, 1);
    const page1UpdatedIso = daysAgoIso(2);
    const page1MergedIso = daysAgoIso(2, 10);
    const page2UpdatedIso = daysAgoIso(1);
    const page2MergedIso = daysAgoIso(1, 12);

    const mockClient = {
      getPullRequestDetails: async (_repo: string, num: number) => ({
        number: num,
        title: `PR ${num}`,
        url: `https://github.com/test/repo/pull/${num}`,
        state: "OPEN" as const,
        isDraft: false,
        createdAt: createdIso,
        updatedAt: createdIso,
        mergedAt: null,
        closedAt: null,
        labels: ["New-Package", "Azure-Pipeline-Passed", "Validation-Completed"],
        commits: [
          {
            oid: "abc",
            messageHeadline: "fix",
            committedDate: createdIso,
          },
        ],
      }),
      getIssueTimeline: async () => [
        {
          event: "labeled",
          created_at: labeledIso,
          label: { name: "New-Package" },
        },
        {
          event: "labeled",
          created_at: labeledIso,
          label: { name: "Azure-Pipeline-Passed" },
        },
        {
          event: "labeled",
          created_at: labeledIso,
          label: { name: "Validation-Completed" },
        },
      ],
      getPullRequestSampleData: async () => ({
        createdAt: createdIso,
        commitCount: 1,
        latestCommittedDate: createdIso,
        timeline: [
          {
            event: "labeled",
            created_at: labeledIso,
            label: { name: "New-Package" },
          },
          {
            event: "labeled",
            created_at: labeledIso,
            label: { name: "Azure-Pipeline-Passed" },
          },
          {
            event: "labeled",
            created_at: labeledIso,
            label: { name: "Validation-Completed" },
          },
        ],
      }),
      searchOpenQueuePage: emptyOpenQueuePage,
      searchIssuesDetailed: async (
        query: string,
        _sort?: string,
        _order?: string,
        _perPage?: number,
        page = 1,
      ): Promise<GitHubDetailedSearchResult> => {
        if (query.includes("is:merged")) {
          searchPageCalls.push(page);
          if (page === 1) {
            const items = Array.from({ length: 100 }, (_, i) => ({
              number: 1000 + i,
              title: `Candidate ${i}`,
              html_url: `https://github.com/test/repo/pull/${1000 + i}`,
              created_at: createdIso,
              updated_at: page1UpdatedIso,
              pull_request: { merged_at: page1MergedIso },
            }));
            return { totalCount: 150, items };
          }
          if (page === 2) {
            // 2ページ目: 1件の有効な候補
            return {
              totalCount: 150,
              items: [
                {
                  number: 2000,
                  title: "Valid Merged Candidate",
                  html_url: "https://github.com/test/repo/pull/2000",
                  created_at: createdIso,
                  updated_at: page2UpdatedIso,
                  pull_request: { merged_at: page2MergedIso },
                },
              ],
            };
          }
          return { totalCount: 150, items: [] };
        }
        return {
          totalCount: 3,
          items: [
            {
              number: 100,
              title: "Oldest healthy PR",
              html_url: "https://github.com/test/repo/pull/100",
              created_at: daysAgoIso(33),
              updated_at: daysAgoIso(32),
            },
          ],
        };
      },
    } as unknown as GitHubApiClient;

    const res = await runProgressCli(
      {
        targetPr: 500,
        repository: "test/repo",
        lookbackDays: 30,
        fetchBudget: 10,
        fetchLimit: 200,
        noLog: true,
        asJson: false,
      },
      mockClient,
      () => {},
    );

    // 2ページ目まで検索APIが呼ばれたこと
    expect(searchPageCalls).toContain(1);
    expect(searchPageCalls).toContain(2);
    // 2ページ目の有効候補が統計サンプルとして集計されたこと（前線はマージ実績ではなく最古の健康な未マージ PR）
    expect(res.snapshot).not.toBeNull();
    expect(res.snapshot?.FrontNumber).toBe(100);
    expect(res.snapshot?.TotalMedianDays).not.toBeNull();
  });
});

describe("CLI: 前線・実質待ち（更新順）の算出", () => {
  const labels = ["New-Package", "Azure-Pipeline-Passed", "Validation-Completed"];
  const targetUpdatedAt = daysAgoIso(3);
  const targetLabeledAt = daysAgoIso(3, 1);
  const frontItem = {
    number: 100,
    title: "Oldest healthy PR",
    html_url: "https://github.com/test/repo/pull/100",
    created_at: daysAgoIso(60),
    updated_at: daysAgoIso(59),
  };

  const createMockClient = (queries: string[]) =>
    ({
      getPullRequestDetails: async () => ({
        number: 200,
        title: "Valid PR",
        url: "https://github.com/test/repo/pull/200",
        state: "OPEN" as const,
        isDraft: false,
        createdAt: targetUpdatedAt,
        updatedAt: targetUpdatedAt,
        mergedAt: null,
        closedAt: null,
        labels,
        commits: [{ oid: "abc", messageHeadline: "fix", committedDate: targetUpdatedAt }],
      }),
      getIssueTimeline: async () =>
        labels.map((name) => ({
          event: "labeled",
          created_at: targetLabeledAt,
          label: { name },
        })),
      searchOpenQueuePage: async (query: string) => {
        // 阻害ラベル・Validation-Completed 無関係の全オープン PR（TotalAhead）
        queries.push(query);
        return openQueuePage(250);
      },
      searchIssuesDetailed: async (query: string): Promise<GitHubDetailedSearchResult> => {
        queries.push(query);
        if (query.includes("is:merged")) return { totalCount: 0, items: [] };
        if (query.includes("updated:<")) return { totalCount: 60, items: [] };
        if (query.includes("created:<") && query.includes("-label:")) {
          return { totalCount: 100, items: [] };
        }
        return { totalCount: 150, items: [frontItem] };
      },
    }) as unknown as GitHubApiClient;

  const baseOptions = {
    targetPr: 200,
    repository: "test/repo",
    lookbackDays: 30,
    fetchBudget: 30,
    fetchLimit: 1000,
    asJson: false,
  };

  test("前線・後続は健康条件を維持し、TotalAhead は阻害ラベル・CI 無関係の全オープン PR 数とする", async () => {
    const queries: string[] = [];
    const res = await runProgressCli(
      { ...baseOptions, noLog: true },
      createMockClient(queries),
      () => {},
    );

    expect(res.snapshot).toMatchObject({
      FrontNumber: 100,
      TotalAhead: 250,
      ActiveAhead: 60,
      // 後続 PR 数は健康な全体 (150) - 健康な ahead (100) - 1 = 49（全オープン ahead 250 に引っ張られない）
      Behind: 49,
    });
    // 全オープン PR クエリは New-Package のみで、Validation-Completed や阻害ラベル除外を含まない
    const openAheadQuery =
      queries.find(
        (q) => q.includes("is:open") && q.includes("created:<") && !q.includes("-label:"),
      ) ?? "";
    expect(openAheadQuery).toContain('label:"New-Package"');
    expect(openAheadQuery).not.toContain('label:"Validation-Completed"');
    expect(openAheadQuery).not.toContain("-label:");
    // 参考の更新順順位は基準 PR の更新時刻より前に更新された健康な PR を数える
    const updatedQuery = queries.find((q) => q.includes("updated:<")) ?? "";
    expect(updatedQuery).toContain(`updated:<${targetUpdatedAt}`);
    expect(updatedQuery).not.toContain("created:<");
  });

  test("前回行が旧定義（QueueBasis 列なし）の場合は定義が異なるため前回比を出さない", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-progress-legacy-"));
    try {
      const logPath = join(tmpDir, "progress-history.csv");
      writeFileSync(
        logPath,
        [
          '"Timestamp","TargetPr","FrontNumber","FrontCreatedAt","ActiveAhead","TotalAhead","Behind","TotalLifetimeDays","TurnLatencyDays","WaitDays","CommitCount"',
          '"2026-11-06 23:22:44","200","447466","2026-10-06 10:13","1618","2133","756","9.07","9.07","9","1"',
          "",
        ].join("\n"),
        "utf-8",
      );

      const logs: string[] = [];
      await runProgressCli(
        { ...baseOptions, logPath, snapshotPath: join(tmpDir, "latest.json"), noLog: false },
        createMockClient([]),
        (msg) => logs.push(msg),
      );

      expect(logs.some((l) => l.includes("前回比"))).toBeFalse();
      // 新しい行は QueueBasis 列を含み、旧行は空欄のまま温存される
      const csv = readFileSync(logPath, "utf-8");
      expect(csv.split("\n")[0]).toContain('"QueueBasis"');
      expect(csv).toContain('"447466"');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("前回行が新定義なら前回比を出す", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-progress-newdef-"));
    try {
      const logPath = join(tmpDir, "progress-history.csv");
      writeFileSync(
        logPath,
        [
          '"Timestamp","TargetPr","FrontNumber","FrontCreatedAt","ActiveAhead","TotalAhead","Behind","TotalLifetimeDays","TurnLatencyDays","WaitDays","CommitCount","QueueBasis"',
          `"2026-11-06 23:22:44","200","90","2026-08-01 10:00","70","265","50","9","9","9","1","${QUEUE_BASIS}"`,
          "",
        ].join("\n"),
        "utf-8",
      );

      const logs: string[] = [];
      await runProgressCli(
        { ...baseOptions, logPath, snapshotPath: join(tmpDir, "latest.json"), noLog: false },
        createMockClient([]),
        (msg) => logs.push(msg),
      );

      expect(logs.find((l) => l.startsWith("作成順の待ちPR"))).toContain("[前回比 -15 件]");
      expect(logs.find((l) => l.startsWith("更新順の順位"))).toContain("[前回比 -10 件]");
      expect(logs.find((l) => l.startsWith("健康的大底"))).toContain("[前回 #90 から +10 件前進]");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("検索結果に健康的大底が存在しない場合は黙って続行せず中断する", async () => {
    const mockClient = {
      ...createMockClient([]),
      searchOpenQueuePage: emptyOpenQueuePage,
      searchIssuesDetailed: async () => ({ totalCount: 0, items: [] }),
    } as unknown as GitHubApiClient;

    await expect(
      runProgressCli({ ...baseOptions, noLog: true }, mockClient, () => {}),
    ).rejects.toThrow("健康的大底");
  });
});

describe("CLI: progress のコミット表示", () => {
  test("複数コミットの最新コミット表示は区切り文字を重複させない", async () => {
    const labels = ["New-Package", "Azure-Pipeline-Passed", "Validation-Completed"];
    const createdIso = daysAgoIso(3);
    const labeledIso = daysAgoIso(3, 1);
    const secondCommitIso = daysAgoIso(2);
    const mockClient = {
      getPullRequestDetails: async () => ({
        number: 200,
        title: "Valid PR",
        url: "https://github.com/test/repo/pull/200",
        state: "OPEN" as const,
        isDraft: false,
        createdAt: createdIso,
        updatedAt: createdIso,
        mergedAt: null,
        closedAt: null,
        labels,
        commits: [
          {
            oid: "1111111aaaa",
            messageHeadline: "feat: add",
            committedDate: createdIso,
          },
          {
            oid: "abcdef1234",
            messageHeadline: "fix: typo",
            committedDate: secondCommitIso,
          },
        ],
      }),
      getIssueTimeline: async () =>
        labels.map((name) => ({
          event: "labeled",
          created_at: labeledIso,
          label: { name },
        })),
      searchOpenQueuePage: emptyOpenQueuePage,
      searchIssuesDetailed: async () => ({
        totalCount: 1,
        items: [
          {
            number: 100,
            title: "Oldest healthy PR",
            html_url: "https://github.com/test/repo/pull/100",
            created_at: daysAgoIso(60),
            updated_at: daysAgoIso(59),
          },
        ],
      }),
    } as unknown as GitHubApiClient;

    const logs: string[] = [];
    await runProgressCli(
      {
        targetPr: 200,
        repository: "test/repo",
        lookbackDays: 30,
        fetchBudget: 30,
        fetchLimit: 1000,
        noLog: true,
        asJson: false,
      },
      mockClient,
      (msg) => logs.push(msg),
    );

    const turnLine = logs.find((l) => l.includes("2 コミット目")) ?? "";
    expect(turnLine).toContain("2 コミット目: abcdef1 - fix: typo)");
    expect(turnLine).not.toContain(" -  - ");
  });
});

describe("CLI: runProgressCli のエラー伝播", () => {
  test("マージ済みサンプルの計測に失敗した場合は握りつぶさず PR 番号付きで中断する", async () => {
    const readyLabels = ["New-Package", "Azure-Pipeline-Passed", "Validation-Completed"];
    const createdIso = daysAgoIso(3);
    const labeledIso = daysAgoIso(3, 1);
    const mergedIso = daysAgoIso(2);
    const mockClient = {
      getPullRequestDetails: async () => ({
        number: 200,
        title: "Valid PR",
        url: "https://github.com/test/repo/pull/200",
        state: "OPEN" as const,
        isDraft: false,
        createdAt: createdIso,
        updatedAt: createdIso,
        mergedAt: null,
        closedAt: null,
        labels: readyLabels,
        commits: [{ oid: "abc", messageHeadline: "fix", committedDate: createdIso }],
      }),
      getIssueTimeline: async () =>
        readyLabels.map((name) => ({
          event: "labeled",
          created_at: labeledIso,
          label: { name },
        })),
      getPullRequestSampleData: async () => {
        throw new Error("rate limited");
      },
      searchOpenQueuePage: emptyOpenQueuePage,
      searchIssuesDetailed: async () => ({
        totalCount: 1,
        items: [
          {
            number: 100,
            title: "Merged PR",
            html_url: "https://github.com/test/repo/pull/100",
            created_at: daysAgoIso(33),
            updated_at: mergedIso,
            pull_request: { merged_at: mergedIso },
          },
        ],
      }),
    } as unknown as GitHubApiClient;

    await expect(
      runProgressCli(
        {
          targetPr: 200,
          repository: "test/repo",
          lookbackDays: 30,
          fetchBudget: 30,
          fetchLimit: 1000,
          noLog: true,
          asJson: false,
        },
        mockClient,
        () => {},
      ),
    ).rejects.toThrow(/#100 のサンプル計測に失敗しました: rate limited/);
  });
});

describe("CLI: progress の保全とスキップ通知", () => {
  test("履歴 CSV を読めない場合は検索へ進まず、パス付きで中断する", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-progress-badlog-"));
    try {
      // ディレクトリを履歴パスに置き、存在するが読めない状態を作る
      const logPath = join(tmpDir, "progress-history.csv");
      mkdirSync(logPath);
      const labels = ["New-Package", "Azure-Pipeline-Passed", "Validation-Completed"];
      const createdIso = daysAgoIso(3);
      const labeledIso = daysAgoIso(3, 1);
      let searched = false;
      const mockClient = {
        getPullRequestDetails: async () => ({
          number: 200,
          title: "Valid PR",
          url: "https://github.com/test/repo/pull/200",
          state: "OPEN" as const,
          isDraft: false,
          createdAt: createdIso,
          updatedAt: createdIso,
          mergedAt: null,
          closedAt: null,
          labels,
          commits: [],
        }),
        getIssueTimeline: async () =>
          labels.map((name) => ({
            event: "labeled",
            created_at: labeledIso,
            label: { name },
          })),
        searchOpenQueuePage: emptyOpenQueuePage,
        searchIssuesDetailed: async () => {
          searched = true;
          return { totalCount: 0, items: [] };
        },
      } as unknown as GitHubApiClient;

      await expect(
        runProgressCli(
          {
            targetPr: 200,
            repository: "test/repo",
            lookbackDays: 30,
            fetchBudget: 30,
            fetchLimit: 1000,
            logPath,
            noLog: false,
            asJson: false,
          },
          mockClient,
          () => {},
        ),
      ).rejects.toThrow(/履歴ファイルの読み込みに失敗しました/);
      expect(searched).toBeFalse();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("全体観測モード（noTargetPr: true）は基準 PR API を呼ばず全オープンキューと統計を保存し、buildDashboard も成功する", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "winget-obs-global-"));
    try {
      const logPath = join(tmpDir, "progress-history.csv");
      const snapshotPath = join(tmpDir, "latest-progress.json");
      const siteDir = join(tmpDir, "site");
      let targetFetched = false;
      const now = new Date("2026-12-15T00:00:00Z");

      const mockClient = {
        getPullRequestDetails: async () => {
          targetFetched = true;
          throw new Error("should not be called in global mode");
        },
        getIssueTimeline: async () => {
          targetFetched = true;
          throw new Error("should not be called in global mode");
        },
        searchOpenQueuePage: async () => ({
          totalCount: 2,
          items: [
            {
              number: 460000,
              createdAt: "2026-11-20T00:00:00Z",
              labels: ["New-Package", "Validation-Completed"],
            },
            {
              number: 460001,
              createdAt: "2026-12-10T00:00:00Z",
              labels: ["New-Package", "Needs-Author-Feedback"],
            },
          ],
        }),
        searchIssuesDetailed: async (query: string): Promise<GitHubDetailedSearchResult> => {
          if (query.includes("is:open")) {
            return {
              totalCount: 1,
              items: [
                {
                  number: 460000,
                  title: "Oldest Healthy PR",
                  html_url: "https://github.com/test/repo/pull/460000",
                  created_at: "2026-11-20T00:00:00Z",
                  updated_at: "2026-11-21T00:00:00Z",
                },
              ],
            };
          }
          return { totalCount: 0, items: [] };
        },
      } as unknown as GitHubApiClient;

      const { snapshot } = await runProgressCli(
        {
          targetPr: 464302,
          noTargetPr: true,
          repository: "test/repo",
          lookbackDays: 30,
          fetchBudget: 30,
          fetchLimit: 1000,
          logPath,
          snapshotPath,
          noLog: false,
          asJson: false,
          now,
        },
        mockClient,
        () => {},
      );

      expect(targetFetched).toBeFalse();
      expect(snapshot).not.toBeNull();
      expect(snapshot?.TargetPr).toBeNull();
      expect(snapshot?.PrTitle).toBeNull();
      expect(snapshot?.ActiveAhead).toBeNull();
      expect(snapshot?.Behind).toBeNull();
      expect(snapshot?.TotalAhead).toBe(2);
      expect(snapshot?.HealthyOpenCount).toBe(1);
      expect(snapshot?.FrontNumber).toBe(460000);
      expect(snapshot?.Comparison).toBeNull();
      expect(snapshot?.Guidance).toBeNull();
      expect(snapshot?.QueueDistribution.Days).toHaveLength(2);

      expect(existsSync(logPath)).toBeTrue();
      expect(existsSync(snapshotPath)).toBeTrue();
      const csvText = readFileSync(logPath, "utf-8");
      expect(csvText).toContain(`"","460000"`);
      expect(csvText).toContain(`"${QUEUE_BASIS_GLOBAL}"`);

      // 全体観測スナップショット + 旧基準 PR が残った latest-depths.json + 2 行以上の全体観測履歴でも
      // 架空の着地予測を生成せず Pages ビルドが成功することを確認
      writeFileSync(
        join(tmpDir, "latest-depths.json"),
        JSON.stringify({
          DepthsVersion: 8,
          Timestamp: now.toISOString(),
          TargetPr: {
            Number: 464302,
            Title: "Old Merged Target",
            Url: "https://github.com/test/repo/pull/464302",
            CreatedAt: "2026-10-29T00:00:00Z",
            CreatedAtJst: "2026-10-29(木) 09:00",
            UpdatedAt: "2026-12-14T00:00:00Z",
          },
        }),
        "utf-8",
      );
      const prevGlobalCsvLine = `"2026-12-14(月) 09:00","","459990","2026-11-19(木) 09:00","","10","","","","","","${QUEUE_BASIS_GLOBAL}","",""\n`;
      const [headerLine, ...dataLines] = csvText.split("\n");
      writeFileSync(logPath, `${headerLine}\n${prevGlobalCsvLine}${dataLines.join("\n")}`, "utf-8");

      const { htmlPath } = buildDashboard({ dataDir: tmpDir, outputDir: siteDir });
      const html = readFileSync(htmlPath, "utf-8");
      expect(html).toContain("全キュー観測");
      expect(html).toContain("全キュー脈拍計");
      expect(html).toContain("#460000");
      expect(html).not.toContain("基準 PR #全キュー");
      expect(html).not.toContain("Old Merged Target");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test.each([
    [null, { GITHUB_ACTIONS: "true" }, true],
    [null, {}, false],
    [{ TargetPr: 1 } as never, { GITHUB_ACTIONS: "true" }, false],
  ])(
    "reportSkippedObservation(snapshot=%j, env=%j) の warning 出力は %p",
    (snapshot, env, warned) => {
      const logs: string[] = [];
      reportSkippedObservation(snapshot, env, (m) => logs.push(m));
      expect(logs.length > 0).toBe(warned);
      if (warned) expect(logs[0]).toStartWith("::warning::");
    },
  );
});
