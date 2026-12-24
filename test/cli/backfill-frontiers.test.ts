import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveSyncTargets } from "../../scripts/sync-dropbox";
import type { GitHubApiClient } from "../../src/api/github";
import { GitHubGraphQLError, type GraphQLErrorDetail } from "../../src/api/retry";
import { createRateGuard, parseArgs, runBackfill } from "../../src/cli/backfill-frontiers";

const label = (name: string) => ({
  event: "labeled",
  created_at: "2026-11-01T00:00:00Z",
  label: { name },
});

function pr(number: number, createdAt: string, author: string) {
  return {
    id: `PR_${number}`,
    number,
    title: `PR ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    createdAt,
    mergedAt: null,
    isDraft: false,
    author: { __typename: "User", login: author },
    authorAssociation: "NONE",
    timelineItems: { pageInfo: { hasNextPage: false }, nodes: [] as object[] },
  };
}

function mockClient(
  extra: ReturnType<typeof pr>[] = [],
  totals: Readonly<Record<number, number>> = {},
) {
  const prs = [
    pr(1, "2026-10-01T00:00:00Z", "blocked"),
    pr(2, "2026-10-02T00:00:00Z", "newbie"),
    ...extra,
  ];
  return {
    getRateLimit: async () => ({ graphql: { limit: 5000, remaining: 5000, resetAt: null } }),
    getIssueTimeline: async (_repository: string, number: number) => [
      label("New-Package"),
      label("Validation-Completed"),
      ...(number === 1 ? [label("Needs-CLA")] : []),
    ],
    graphql: async (
      query: string,
      variables?: { query?: string; ids?: string[]; number?: number },
    ) => {
      if (query.includes("BackfillTimelineTotal")) {
        const totalCount = totals[variables?.number ?? 0] ?? 10;
        return { repository: { pullRequest: { timelineItems: { totalCount } } } };
      }
      if (query.includes("BackfillStateEvents")) {
        return { nodes: variables?.ids?.map((id) => prs.find((p) => p.id === id)) };
      }
      if (query.includes("SearchBackfillPrs")) {
        const nodes = variables?.query?.includes("is:open") ? prs : [];
        return {
          search: {
            issueCount: nodes.length,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes,
          },
        };
      }
      if (query.includes("GetPullRequestInterventionBatch")) {
        const review = {
          author: { __typename: "User", login: "moderator" },
          authorAssociation: "MEMBER",
          state: "APPROVED",
          submittedAt: "2026-11-05T00:00:00Z",
          createdAt: "2026-11-05T00:00:00Z",
        };
        return {
          repository: Object.fromEntries(
            prs.map((p, i) => [
              `pr${i}`,
              { ...p, reviews: { nodes: [review] }, comments: { nodes: [] } },
            ]),
          ),
        };
      }
      const none = { issueCount: 0, nodes: [] };
      return { a0: none, a1: none, a2: none };
    },
  } as unknown as GitHubApiClient;
}

describe("backfill-frontiers", () => {
  test("履歴の観測時刻ごとに現行定義で再構成し、履歴は書き換えずに別ファイルへ保存する", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "backfill-"));
    const history = `${JSON.stringify({
      DepthsVersion: 5,
      Timestamp: "2026-11-06T00:00:00Z",
      Repository: "o/r",
    })}\n`;
    writeFileSync(join(dataDir, "depths-history.jsonl"), history, "utf-8");
    try {
      const [rebuilt] = await runBackfill(
        { repository: "o/r", dataDir },
        mockClient(),
        () => {},
        async () => ({ logins: new Set(["moderator"]), source: "moderation-doc" }),
      );
      expect(rebuilt.HealthyBottom[0]?.Number).toBe(2);
      expect(rebuilt.FirstTimerBottom?.[0]?.Number).toBe(2);
      expect(rebuilt.FirstReviewFrontier?.CohortCount).toBe(2);
      expect(readFileSync(join(dataDir, "depths-history.jsonl"), "utf-8")).toBe(history);
      expect(
        readFileSync(join(dataDir, "depths-backfill.jsonl"), "utf-8").trim().split("\n"),
      ).toHaveLength(1);
      expect(readFileSync(join(dataDir, "depths-backfill-report.md"), "utf-8")).toContain(
        "初動前線",
      );
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  test("観測時刻にクローズ中だった PR は、後で reopen されていても底にしない", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "backfill-reopen-"));
    writeFileSync(
      join(dataDir, "depths-history.jsonl"),
      `${JSON.stringify({ DepthsVersion: 5, Timestamp: "2026-11-06T00:00:00Z", Repository: "o/r" })}\n`,
      "utf-8",
    );
    const reopened = pr(3, "2026-09-01T00:00:00Z", "returner");
    reopened.timelineItems.nodes = [
      { __typename: "ClosedEvent", createdAt: "2026-10-01T00:00:00Z" },
      { __typename: "ReopenedEvent", createdAt: "2026-12-01T00:00:00Z" },
    ];
    try {
      const [rebuilt] = await runBackfill(
        { repository: "o/r", dataDir },
        mockClient([reopened]),
        () => {},
        async () => ({ logins: new Set(["moderator"]), source: "moderation-doc" }),
      );
      expect(rebuilt.HealthyBottom[0]?.Number).toBe(2);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  test.each([
    [2000, 3, false],
    [2001, 3, true],
    [10000, 3, true],
    [10001, 2, true],
  ])(
    "timeline が %i 件の最古 PR があると、健康的大底は #%i になる（レポート掲載: %p）",
    async (total, head, reported) => {
      const dataDir = mkdtempSync(join(tmpdir(), "backfill-large-"));
      writeFileSync(
        join(dataDir, "depths-history.jsonl"),
        `${JSON.stringify({ DepthsVersion: 5, Timestamp: "2026-11-06T00:00:00Z", Repository: "o/r" })}\n`,
        "utf-8",
      );
      const large = pr(3, "2026-09-01T00:00:00Z", "churner");
      try {
        const [rebuilt] = await runBackfill(
          { repository: "o/r", dataDir },
          mockClient([large], { 3: total }),
          () => {},
          async () => ({ logins: new Set(["moderator"]), source: "moderation-doc" }),
        );
        expect(rebuilt.HealthyBottom[0]?.Number).toBe(head);
        const report = readFileSync(join(dataDir, "depths-backfill-report.md"), "utf-8");
        expect(report.includes(`| #3 | ${total} |`)).toBe(reported);
      } finally {
        rmSync(dataDir, { recursive: true, force: true });
      }
    },
  );

  test("close / reopen の履歴を取り切れない PR があれば中断する", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "backfill-overflow-"));
    writeFileSync(
      join(dataDir, "depths-history.jsonl"),
      `${JSON.stringify({ DepthsVersion: 5, Timestamp: "2026-11-06T00:00:00Z", Repository: "o/r" })}\n`,
      "utf-8",
    );
    const noisy = pr(3, "2026-09-01T00:00:00Z", "noisy");
    noisy.timelineItems.pageInfo.hasNextPage = true;
    try {
      await expect(
        runBackfill(
          { repository: "o/r", dataDir },
          mockClient([noisy]),
          () => {},
          async () => ({ logins: new Set(["moderator"]), source: "moderation-doc" }),
        ),
      ).rejects.toThrow("PR #3");
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  const notFound = (index: number) => ({ type: "NOT_FOUND", path: ["nodes", index] });

  /** ID が PR_3 の PR だけ、状態履歴の取得で指定のエラーを返す */
  function failingClient(errorsAt: (index: number) => GraphQLErrorDetail[]) {
    const client = mockClient([pr(3, "2026-09-01T00:00:00Z", "ghost")]);
    const graphql = client.graphql.bind(client);
    client.graphql = (async (query: string, variables?: Record<string, unknown>) => {
      const index = (variables?.ids as string[] | undefined)?.indexOf("PR_3") ?? -1;
      if (index >= 0) throw new GitHubGraphQLError("failed", 200, errorsAt(index));
      return graphql(query, variables);
    }) as GitHubApiClient["graphql"];
    return client;
  }

  async function runWith(client: GitHubApiClient, saved?: string) {
    const dataDir = mkdtempSync(join(tmpdir(), "backfill-unresolved-"));
    writeFileSync(
      join(dataDir, "depths-history.jsonl"),
      `${JSON.stringify({ DepthsVersion: 5, Timestamp: "2026-11-06T00:00:00Z", Repository: "o/r" })}\n`,
      "utf-8",
    );
    const backfillPath = join(dataDir, "depths-backfill.jsonl");
    if (saved) writeFileSync(backfillPath, saved, "utf-8");
    try {
      const [rebuilt] = await runBackfill(
        { repository: "o/r", dataDir },
        client,
        () => {},
        async () => ({ logins: new Set(["moderator"]), source: "moderation-doc" }),
      ).catch((err: unknown) => {
        if (saved) expect(readFileSync(backfillPath, "utf-8")).toBe(saved);
        throw err;
      });
      return { rebuilt, report: readFileSync(join(dataDir, "depths-backfill-report.md"), "utf-8") };
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }

  test("ID で取得できない PR は除いて再構成し、番号をレポートに残す", async () => {
    const { rebuilt, report } = await runWith(failingClient((index) => [notFound(index)]));
    expect(rebuilt.HealthyBottom[0]?.Number).toBe(2);
    expect(report).toContain("## ID で取得できず除外した PR");
    expect(report).toContain("- #3");
  });

  test.each<[string, (index: number) => GraphQLErrorDetail[]]>([
    ["権限エラー", (index) => [{ type: "FORBIDDEN", path: ["nodes", index] }]],
    ["別の種類との混在", (index) => [notFound(index), { type: "INTERNAL" }]],
    ["位置のない NOT_FOUND", () => [{ type: "NOT_FOUND" }]],
    ["入れ子の位置", (index) => [{ type: "NOT_FOUND", path: ["nodes", index, "timelineItems"] }]],
    ["範囲外の位置", () => [notFound(100)]],
    ["負の位置", () => [notFound(-1)]],
    ["整数でない位置", () => [notFound(0.5)]],
  ])("ID の解決失敗以外（%s）は保存済みの結果を残して中断する", async (_name, errorsAt) => {
    const saved = `${JSON.stringify({ Timestamp: "2026-11-06T00:00:00.000Z", Repository: "o/r" })}\n`;
    await expect(runWith(failingClient(errorsAt), saved)).rejects.toThrow("failed");
  });

  test("すべての PR が ID で取得できなければ、保存済みの結果を残して中断する", async () => {
    const client = mockClient();
    const graphql = client.graphql.bind(client);
    client.graphql = (async (query: string, variables?: Record<string, unknown>) => {
      const ids = variables?.ids as string[] | undefined;
      if (ids) {
        throw new GitHubGraphQLError(
          "failed",
          200,
          ids.map((_, i) => notFound(i)),
        );
      }
      return graphql(query, variables);
    }) as GitHubApiClient["graphql"];
    const saved = `${JSON.stringify({ Timestamp: "2026-11-06T00:00:00.000Z", Repository: "o/r" })}\n`;
    await expect(runWith(client, saved)).rejects.toThrow("すべて ID で取得できません");
  });

  test("期間を分けて実行しても前の区間を残し、同じ区間の再実行では重複しない", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "backfill-split-"));
    const history = ["2026-11-06T00:00:00Z", "2026-11-07T00:00:00Z"]
      .map((Timestamp) => `${JSON.stringify({ DepthsVersion: 5, Timestamp, Repository: "o/r" })}\n`)
      .join("");
    writeFileSync(join(dataDir, "depths-history.jsonl"), history, "utf-8");
    const run = (day: string) =>
      runBackfill(
        parseArgs(["--repository", "o/r", "--data-dir", dataDir, "--from", day, "--to", day]),
        mockClient(),
        () => {},
        async () => ({ logins: new Set(["moderator"]), source: "moderation-doc" }),
      );
    try {
      for (const day of ["2026-11-06", "2026-11-07", "2026-11-07"]) await run(day);
      const saved = readFileSync(join(dataDir, "depths-backfill.jsonl"), "utf-8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line).Timestamp);
      expect(saved).toEqual(["2026-11-06T00:00:00.000Z", "2026-11-07T00:00:00.000Z"]);
      expect(readFileSync(join(dataDir, "depths-backfill-report.md"), "utf-8")).toContain(
        "今回の処理範囲: 2026-11-07",
      );
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  test.each([
    [5000, 0],
    [100, 1],
  ])("レート残量 %d なら %d 回待機する", async (remaining, waits) => {
    const slept: number[] = [];
    const guard = createRateGuard(
      { getRateLimit: async () => ({ graphql: { limit: 5000, remaining, resetAt: null } }) },
      () => {},
      async (ms) => {
        slept.push(ms);
      },
    );
    await guard();
    expect(slept).toHaveLength(waits);
  });

  test.each([["2026/11/06"], ["2026-13-01"]])("不正な日付 %s は拒否する", (value) => {
    expect(() => parseArgs(["--from", value])).toThrow("--from");
  });

  test.each<["observe" | "backfill", "upload" | "download", boolean]>([
    ["observe", "download", true],
    ["observe", "upload", false],
    ["backfill", "upload", true],
    ["backfill", "download", true],
  ])("再構成ファイルの同期: scope=%s direction=%s → %p", (scope, direction, included) => {
    const targets = resolveSyncTargets({
      scope,
      direction,
      localFiles: [],
      now: new Date("2026-12-23T00:00:00Z"),
    });
    expect(targets.includes("depths-backfill.jsonl")).toBe(included);
  });
});
