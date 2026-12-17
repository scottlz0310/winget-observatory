import { describe, expect, test } from "bun:test";
import {
  buildNewVersionMergedQuery,
  buildUnlabeledQueueQuery,
  buildValidationPassedRecentQuery,
  calculateUnlabeledLagHours,
  extractValidationCompletedDurationHours,
  summarizePipelineFrontMetrics,
} from "../../src/domain/pipeline-front";

describe("Domain: pipeline-front", () => {
  const NOW = Date.parse("2026-12-17T06:00:00Z");

  test("検索クエリビルダーが適切な除外ラベル・レーン条件を含む", () => {
    const unlabeled = buildUnlabeledQueueQuery("microsoft/winget-pkgs", NOW - 86_400_000);
    expect(unlabeled).toContain('-label:"New-Package"');
    expect(unlabeled).toContain('-label:"New-Manifest"');
    expect(unlabeled).toContain('-label:"Validation-Completed"');

    const validation = buildValidationPassedRecentQuery("microsoft/winget-pkgs", NOW - 86_400_000);
    expect(validation).toContain('label:"Validation-Completed"');

    const newVer = buildNewVersionMergedQuery("microsoft/winget-pkgs", NOW - 86_400_000);
    expect(newVer).toContain('label:"New-Manifest"');
    expect(newVer).toContain('-label:"New-Package"');
    expect(newVer).toContain("is:merged");
  });

  test("calculateUnlabeledLagHours が経過時間・不正日時・null を正しく計算する", () => {
    expect(calculateUnlabeledLagHours("2026-12-17T05:30:00Z", NOW)).toBe(0.5);
    expect(calculateUnlabeledLagHours("2026-12-17T06:30:00Z", NOW)).toBe(0);
    expect(calculateUnlabeledLagHours(null, NOW)).toBeNull();
    expect(calculateUnlabeledLagHours("invalid-date", NOW)).toBeNull();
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
      nowMs: NOW,
      oldestUnlabeledItem: { number: 509001, created_at: "2026-12-17T05:15:00Z" },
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

    expect(metrics.UnlabeledLagHours).toBe(0.8);
    expect(metrics.UnlabeledOldestPrNumber).toBe(509001);
    expect(metrics.ValidationPassHours).toBe(3);
    expect(metrics.ValidationSampleCount).toBe(3);
    expect(metrics.NewVersionMergeMedianHours).toBe(14);
    expect(metrics.NewVersionMergeP75Hours).toBe(17);
    expect(metrics.NewVersionSampleCount).toBe(3);
  });

  test("対象 PR が 0 件のときは null フォールバックを返す", () => {
    const empty = summarizePipelineFrontMetrics({
      nowMs: NOW,
      oldestUnlabeledItem: null,
      validationPassHoursList: [],
      mergedNewVersionItems: [],
    });
    expect(empty).toEqual({
      UnlabeledLagHours: null,
      UnlabeledOldestPrNumber: null,
      ValidationPassHours: null,
      ValidationSampleCount: 0,
      NewVersionMergeMedianHours: null,
      NewVersionMergeP75Hours: null,
      NewVersionSampleCount: 0,
    });
  });
});
