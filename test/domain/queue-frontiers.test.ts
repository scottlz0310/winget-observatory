import { expect, test } from "bun:test";
import { DAY_MS } from "../../src/domain/formatters";
import { FIRST_REVIEW_MAINSTREAM_MODE } from "../../src/domain/mainstream-cohort";
import {
  parseCsvRows,
  QUEUE_BASIS_GLOBAL,
  serializeCsvRows,
  toHistoryRow,
} from "../../src/domain/progress-csv";
import {
  calculateQueueFrontiers,
  initialFrontierObservation,
  mergeFrontierHistoryFields,
  mergeFrontierMedian,
} from "../../src/domain/queue-frontiers";
import type { DepthsSnapshot } from "../../src/models/depths";
import type { ProgressSnapshot, ProgressSnapshotSample } from "../../src/models/progress";

const repository = "microsoft/winget-pkgs";
const now = "2026-12-18T04:01:00Z";
const mergeSample: ProgressSnapshotSample = {
  Number: 1,
  Title: "New package: Example.Package",
  CreatedAt: "2026-10-15T04:00:00Z",
  MergedAt: now,
  LatestCommittedDate: now,
  ReadyAt: now,
  CommitCount: 1,
  TotalDays: 64,
  TurnDays: 0,
  ReadyDays: 0,
};
const progress = {
  Repository: repository,
  Timestamp: now,
  TargetPr: null,
  LookbackDays: 30,
  Samples: [mergeSample],
} as ProgressSnapshot;
const depths: Partial<DepthsSnapshot> = {
  Repository: repository,
  Timestamp: now,
  DepthsVersion: 9,
  AllAuthorsFirstReviewFrontier: {
    Mode: FIRST_REVIEW_MAINSTREAM_MODE,
    WindowDays: 7,
    CohortCount: 1,
    OpenCount: 1,
    MergedCount: 0,
    MedianCreatedAt: "2026-10-24T04:00:00Z",
    LagDays: 55,
  },
};
const initial = initialFrontierObservation(depths);

const mergedRow = (offset: number, overrides: Record<string, string> = {}) =>
  toHistoryRow({
    Timestamp: new Date(Date.parse(now) - offset * DAY_MS).toISOString(),
    QueueBasis: QUEUE_BASIS_GLOBAL,
    ...mergeFrontierHistoryFields(progress),
    ...overrides,
  });

test("保存済みのマージ前線を CSV 経由で読み、起票日差と帯の広がりを算出する", () => {
  if (initial?.createdMs == null) throw new Error("初動のテスト観測を取得できません");
  const initialWeek = {
    ...initial,
    observedMs: initial.observedMs - 7 * DAY_MS,
    createdMs: initial.createdMs - 2 * DAY_MS,
  };
  const rows = [
    mergedRow(1, { MergeFrontierCreatedAt: "2026-10-16T04:00:00Z" }),
    mergedRow(7, { MergeFrontierCreatedAt: "2026-10-14T04:00:00Z" }),
  ];
  const result = calculateQueueFrontiers(
    progress,
    depths,
    [initialWeek],
    parseCsvRows(serializeCsvRows(rows)),
  );
  expect(result.gapDays).toBe(9);
  expect(result.gapWeeklyChange).toBe(1);
});

test.each([
  ["旧スキーマ", 1, { MergeFrontierDefinition: "", MergeFrontierCreatedAt: "" }],
  ["定義変更", 1, { MergeFrontierDefinition: "old" }],
  ["欠測", 1, { MergeFrontierCreatedAt: "" }],
  ["許容範囲外", 2, {}],
  ["基準 PR の履歴", 1, { TargetPr: "1" }],
] as const)("%s のマージ履歴から差分を作らない", (_name, offset, overrides) => {
  const result = calculateQueueFrontiers(progress, depths, [], [mergedRow(offset, overrides)]);
  expect(result.gapDays).toBe(9);
  expect(result.gapWeeklyChange).toBeNull();
});

test("旧設定に戻った後も定義変更をまたいだ 7 日前比を表示しない", () => {
  const result = calculateQueueFrontiers(
    progress,
    depths,
    [],
    [mergedRow(7), mergedRow(0.5, { MergeFrontierDefinition: "old" })],
  );
  expect(result.gapWeeklyChange).toBeNull();
});

test("DepthsVersion 9 から 10 への定義変更をまたぐ初動前線履歴では 7 日前比を算出しない", () => {
  const v9Obs = initialFrontierObservation({ ...depths, DepthsVersion: 9 });
  const v10Depths = { ...depths, DepthsVersion: 10 };
  const v10Obs = initialFrontierObservation(v10Depths);

  expect(v9Obs?.definition).not.toBe(v10Obs?.definition);
  if (v9Obs?.createdMs == null) throw new Error("v9 テスト観測を取得できません");

  const result = calculateQueueFrontiers(
    progress,
    v10Depths,
    [{ ...v9Obs, observedMs: v9Obs.observedMs - 7 * DAY_MS }],
    [mergedRow(7, { MergeFrontierCreatedAt: "2026-10-14T04:00:00Z" })],
  );
  expect(result.gapDays).toBe(9);
  expect(result.gapWeeklyChange).toBeNull();
});

test("DepthsVersion 11 の初動前線は 10 と同じ定義として比較する", () => {
  const v10 = initialFrontierObservation({ ...depths, DepthsVersion: 10 });
  const v11 = initialFrontierObservation({ ...depths, DepthsVersion: 11 });
  expect(v11?.definition).toBe(v10?.definition);
});

test("mergeFrontierMedian は wingetbot・[bot]・AuthorType: Bot を除外し、定義キーに :nobot を付与する", () => {
  const humanA: ProgressSnapshotSample = {
    ...mergeSample,
    Number: 10,
    Author: "alice",
    AuthorType: "User",
    CreatedAt: "2026-10-10T00:00:00Z",
  };
  const humanB: ProgressSnapshotSample = {
    ...mergeSample,
    Number: 11,
    Author: "bob",
    AuthorType: "User",
    CreatedAt: "2026-10-14T00:00:00Z",
  };
  const wingetbotSample: ProgressSnapshotSample = {
    ...mergeSample,
    Number: 12,
    Author: "wingetbot",
    AuthorType: "User",
    CreatedAt: "2026-12-18T00:00:00Z",
  };
  const suffixBotSample: ProgressSnapshotSample = {
    ...mergeSample,
    Number: 13,
    Author: "dependabot[bot]",
    CreatedAt: "2026-12-18T01:00:00Z",
  };
  const graphqlBotSample: ProgressSnapshotSample = {
    ...mergeSample,
    Number: 14,
    Author: "renovate",
    AuthorType: "Bot",
    CreatedAt: "2026-12-18T02:00:00Z",
  };

  const median = mergeFrontierMedian([
    humanA,
    humanB,
    wingetbotSample,
    suffixBotSample,
    graphqlBotSample,
  ]);
  expect(median.sampleCount).toBe(2);
  expect(median.createdMs).toBe(Date.parse("2026-10-12T00:00:00Z"));

  const fields = mergeFrontierHistoryFields({
    ...progress,
    Samples: [humanA, wingetbotSample],
  });
  expect(fields.MergeFrontierDefinition).toMatch(/:nobot$/);
  expect(fields.MergeFrontierCreatedAt).toBe("2026-10-10T00:00:00.000Z");
});
