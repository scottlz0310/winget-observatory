import { describe, expect, test } from "bun:test";
import { GitHubApiClient } from "../../src/api/github";
import {
  collectPipelineFrontMetrics,
  type PipelineFrontClient,
} from "../../src/cli/progress-front";

describe("CLI: progress-front", () => {
  test("collectPipelineFrontMetrics が 1 回の GraphQL クエリ結果から動的目安を収集する", async () => {
    const now = new Date("2026-12-17T06:00:00Z");
    const logs: string[] = [];

    const mockClient: PipelineFrontClient = {
      searchPipelineFront: async () => ({
        oldestUnlabeledItem: {
          number: 509010,
          created_at: "2026-12-17T05:30:00Z",
        },
        validationItems: [
          {
            number: 509005,
            createdAt: "2026-12-17T01:00:00Z",
            timeline: [
              {
                event: "labeled",
                created_at: "2026-12-17T04:00:00Z",
                label: { name: "Validation-Completed" },
              },
            ],
          },
        ],
        mergedNewVersionItems: [
          {
            created_at: "2026-12-16T00:00:00Z",
            pull_request: { merged_at: "2026-12-16T12:00:00Z" },
          },
          {
            created_at: "2026-12-16T00:00:00Z",
            pull_request: { merged_at: "2026-12-16T18:00:00Z" },
          },
        ],
      }),
    };

    const metrics = await collectPipelineFrontMetrics(
      mockClient,
      "microsoft/winget-pkgs",
      now,
      (m) => logs.push(m),
    );

    expect(metrics).toBeDefined();
    expect(metrics?.UnlabeledLagHours).toBe(0.5);
    expect(metrics?.UnlabeledOldestPrNumber).toBe(509010);
    expect(metrics?.ValidationPassHours).toBe(3);
    expect(metrics?.ValidationSampleCount).toBe(1);
    expect(metrics?.NewVersionMergeMedianHours).toBe(15);
    expect(metrics?.NewVersionMergeP75Hours).toBe(16.5);
    expect(metrics?.NewVersionSampleCount).toBe(2);
    expect(logs[0]).toContain("投入ラグ=0.5h");
  });

  test("searchPipelineFront 未実装のモッククライアント時は undefined を返す", async () => {
    const metrics = await collectPipelineFrontMetrics(
      {},
      "microsoft/winget-pkgs",
      new Date("2026-12-17T06:00:00Z"),
    );
    expect(metrics).toBeUndefined();
  });

  test("GitHubApiClient.searchPipelineFront が GraphQL レスポンスを正規化する", async () => {
    const client = new GitHubApiClient({ token: "test-token" });
    (
      client as unknown as {
        graphql: () => Promise<unknown>;
      }
    ).graphql = async () => ({
      unlabeled: {
        nodes: [{ number: 509100, createdAt: "2026-12-17T05:00:00Z" }],
      },
      validation: {
        nodes: [
          {
            number: 509090,
            createdAt: "2026-12-17T01:00:00Z",
            timelineItems: {
              nodes: [
                {
                  createdAt: "2026-12-17T04:00:00Z",
                  label: { name: "Validation-Completed" },
                },
              ],
            },
          },
        ],
      },
      newVersion: {
        nodes: [
          {
            number: 508950,
            createdAt: "2026-12-16T00:00:00Z",
            mergedAt: "2026-12-16T10:00:00Z",
          },
        ],
      },
    });

    const result = await client.searchPipelineFront({
      unlabeledQuery: "repo:microsoft/winget-pkgs is:pr",
      validationQuery: "repo:microsoft/winget-pkgs is:pr",
      newVersionQuery: "repo:microsoft/winget-pkgs is:pr",
    });

    expect(result.oldestUnlabeledItem).toEqual({
      number: 509100,
      created_at: "2026-12-17T05:00:00Z",
    });
    expect(result.validationItems).toHaveLength(1);
    expect(result.mergedNewVersionItems).toHaveLength(1);
  });
});
