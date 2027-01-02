import { describe, expect, test } from "bun:test";
import {
  buildLaneLabeledQuery,
  buildNewVersionMergedQuery,
  buildValidationPassedRecentQuery,
  collectLaneLabelHours,
  extractValidationCompletedDurationHours,
  summarizePipelineFrontMetrics,
} from "../../src/domain/pipeline-front";

describe("Domain: pipeline-front", () => {
  const NOW = Date.parse("2026-12-17T06:00:00Z");

  test("検索クエリビルダーが適切な除外ラベル・レーン条件を含む", () => {
    expect(buildLaneLabeledQuery("microsoft/winget-pkgs", NOW - 86_400_000)).toBe(
      'repo:microsoft/winget-pkgs is:pr draft:false label:"New-Package","New-Manifest" created:>=2026-12-16T06:00:00Z',
    );

    const validation = buildValidationPassedRecentQuery("microsoft/winget-pkgs", NOW - 86_400_000);
    expect(validation).toContain('label:"Validation-Completed"');

    const newVer = buildNewVersionMergedQuery("microsoft/winget-pkgs", NOW - 86_400_000);
    expect(newVer).toContain('label:"New-Manifest"');
    expect(newVer).toContain('-label:"New-Package"');
    expect(newVer).toContain("is:merged");
  });

  test.each([
    {
      name: "直近に付いたものは、起票が古くても含める",
      createdAt: "2026-12-16T12:00:00Z",
      labels: [["New-Manifest", "2026-12-17T05:00:00Z"]],
      expected: [17],
    },
    {
      name: "範囲の境界（12 時間前ちょうど）を含める",
      createdAt: "2026-12-16T17:00:00Z",
      labels: [["New-Package", "2026-12-16T18:00:00Z"]],
      expected: [1],
    },
    {
      name: "範囲より前に付いたものは除く",
      createdAt: "2026-12-16T17:00:00Z",
      labels: [["New-Package", "2026-12-16T17:59:59Z"]],
      expected: [],
    },
    {
      name: "付け直しは最初の付与で判定する",
      createdAt: "2026-12-16T00:00:00Z",
      labels: [
        ["New-Package", "2026-12-17T05:00:00Z"],
        ["New-Manifest", "2026-12-16T01:00:00Z"],
      ],
      expected: [],
    },
    {
      name: "レーン以外のラベルは数えない",
      createdAt: "2026-12-17T00:00:00Z",
      labels: [["Needs-CLA", "2026-12-17T01:00:00Z"]],
      expected: [],
    },
    {
      name: "不正な起票日時は除く",
      createdAt: "invalid-date",
      labels: [["New-Package", "2026-12-17T01:00:00Z"]],
      expected: [],
    },
  ])("collectLaneLabelHours: $name", ({ createdAt, labels, expected }) => {
    const timeline = labels.map(([name, created_at]) => ({
      event: "labeled",
      created_at,
      label: { name },
    }));
    expect(collectLaneLabelHours([{ createdAt, timeline }], NOW)).toEqual([...expected]);
  });

  test("extractValidationCompletedDurationHours が最も早い Validation-Completed 付与までの時間を抽出する", () => {
    const hours = extractValidationCompletedDurationHours("2026-12-17T00:00:00Z", [
      {
        event: "labeled",
        created_at: "2026-12-17T00:30:00Z",
        label: { name: "New-Manifest" },
      },
      {
        event: "labeled",
        created_at: "2026-12-17T03:00:00Z",
        label: { name: "Validation-Completed" },
      },
      {
        event: "labeled",
        created_at: "2026-12-17T04:00:00Z",
        label: { name: "Validation-Completed" },
      },
    ]);
    expect(hours).toBe(3);

    expect(
      extractValidationCompletedDurationHours("2026-12-17T00:00:00Z", [
        { event: "commented", created_at: "2026-12-17T01:00:00Z" },
      ]),
    ).toBeNull();
  });

  test("summarizePipelineFrontMetrics が各前線指標の中央値・P75・サンプル数を算出する", () => {
    const metrics = summarizePipelineFrontMetrics({
      laneLabelHoursList: [18, 0.25, 6],
      validationPassHoursList: [2.5, 3.0, 4.5],
      mergedNewVersionItems: [
        {
          created_at: "2026-12-16T00:00:00Z",
          pull_request: { merged_at: "2026-12-16T10:00:00Z" }, // 10h
        },
        {
          created_at: "2026-12-16T00:00:00Z",
          pull_request: { merged_at: "2026-12-16T14:00:00Z" }, // 14h
        },
        {
          created_at: "2026-12-16T00:00:00Z",
          pull_request: { merged_at: "invalid-date" }, // invalid ISO -> skip
        },
        {
          created_at: "2026-12-15T00:00:00Z",
          pull_request: { merged_at: "2026-12-15T20:00:00Z" }, // 20h
        },
      ],
    });

    expect(metrics.LaneLabelMedianHours).toBe(6);
    expect(metrics.LaneLabelP75Hours).toBe(12);
    expect(metrics.LaneLabelSampleCount).toBe(3);
    expect(metrics.ValidationPassHours).toBe(3);
    expect(metrics.ValidationSampleCount).toBe(3);
    expect(metrics.NewVersionMergeMedianHours).toBe(14);
    expect(metrics.NewVersionMergeP75Hours).toBe(17);
    expect(metrics.NewVersionSampleCount).toBe(3);
  });

  test("対象 PR が 0 件のときは null フォールバックを返す", () => {
    const empty = summarizePipelineFrontMetrics({
      laneLabelHoursList: [],
      validationPassHoursList: [],
      mergedNewVersionItems: [],
    });
    expect(empty).toEqual({
      LaneLabelMedianHours: null,
      LaneLabelP75Hours: null,
      LaneLabelSampleCount: 0,
      ValidationPassHours: null,
      ValidationSampleCount: 0,
      NewVersionMergeMedianHours: null,
      NewVersionMergeP75Hours: null,
      NewVersionSampleCount: 0,
    });
  });
});
