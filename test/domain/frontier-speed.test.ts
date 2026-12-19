import { describe, expect, test } from "bun:test";
import { DAY_MS, HOUR_MS } from "../../src/domain/formatters";
import {
  calculateFrontierSpeed,
  classifyFrontierSpeed,
  FRONTIER_SPEED_BASELINE,
  type FrontierSpeedSeries,
  frontierSpeedAxisLimit,
  latestFrontierSpeedPoint,
} from "../../src/domain/frontier-speed";
import { FIRST_REVIEW_MAINSTREAM_MODE } from "../../src/domain/mainstream-cohort";
import {
  parseCsvRows,
  QUEUE_BASIS_GLOBAL,
  serializeCsvRows,
  toHistoryRow,
} from "../../src/domain/progress-csv";
import {
  type FrontierObservation,
  initialFrontierObservation,
  mergeFrontierHistoryFields,
} from "../../src/domain/queue-frontiers";
import type { DepthsSnapshot } from "../../src/models/depths";
import type { ProgressSnapshot, ProgressSnapshotSample } from "../../src/models/progress";

const repository = "microsoft/winget-pkgs";
// JST 2026-12-19 18:00。JST の暦日境界に対して余裕のある時刻にそろえる
const latestMs = Date.parse("2026-12-19T09:00:00Z");
const createdBase = Date.parse("2026-10-01T00:00:00Z");

const at = (hoursAgo: number): number => latestMs - hoursAgo * HOUR_MS;
const initialPoint = (
  hoursAgo: number,
  createdMs: number | null,
  overrides: Partial<FrontierObservation> = {},
): FrontierObservation => ({
  observedMs: at(hoursAgo),
  createdMs,
  definition,
  sampleCount: 100,
  ...overrides,
});

const depthsAt = (createdMs: number): Partial<DepthsSnapshot> => ({
  Repository: repository,
  Timestamp: new Date(latestMs).toISOString(),
  DepthsVersion: 9,
  AllAuthorsFirstReviewFrontier: {
    Mode: FIRST_REVIEW_MAINSTREAM_MODE,
    WindowDays: 7,
    CohortCount: 100,
    OpenCount: 100,
    MergedCount: 0,
    MedianCreatedAt: new Date(createdMs).toISOString(),
    LagDays: 50,
  },
});

// 履歴の定義は現在値と同じ生成元から取り、定義変更ガードだけが null の理由になるようにする
const definition = initialFrontierObservation(depthsAt(createdBase))?.definition ?? "";

const progressAt = (createdMs: number, observedMs = latestMs): ProgressSnapshot => {
  const sample: ProgressSnapshotSample = {
    Number: 1,
    Title: "New package: Example.Package",
    CreatedAt: new Date(createdMs).toISOString(),
    MergedAt: new Date(observedMs).toISOString(),
    LatestCommittedDate: new Date(observedMs).toISOString(),
    ReadyAt: new Date(observedMs).toISOString(),
    CommitCount: 1,
    TotalDays: 1,
    TurnDays: 0,
    ReadyDays: 0,
  };
  return {
    Repository: repository,
    Timestamp: new Date(observedMs).toISOString(),
    TargetPr: null,
    LookbackDays: 30,
    Samples: [sample],
  } as ProgressSnapshot;
};

const mergedRow = (progress: ProgressSnapshot, overrides: Record<string, string> = {}) =>
  toHistoryRow({
    Timestamp: progress.Timestamp,
    QueueBasis: QUEUE_BASIS_GLOBAL,
    ...mergeFrontierHistoryFields(progress),
    ...overrides,
  });

// 初動の現在値は、progress と depths が同じリポジトリのときだけ使う（calculateQueueFrontiers と同じガード）
const sameRepo = progressAt(createdBase);

const latest = (series: FrontierSpeedSeries) => latestFrontierSpeedPoint(series);

describe("calculateFrontierSpeed", () => {
  test("起票日が実時間と同じだけ進めば 24h・7d ともに 1.0 日/日（等速 FIFO）になる", () => {
    const history = [168, 24].map((hoursAgo) =>
      initialPoint(hoursAgo, createdBase + (168 - hoursAgo) * HOUR_MS),
    );
    const result = calculateFrontierSpeed(
      sameRepo,
      depthsAt(createdBase + 168 * HOUR_MS),
      history,
      [],
    );
    const point = latest(result.initial);
    expect(point?.pace24h).toBeCloseTo(FRONTIER_SPEED_BASELINE, 6);
    expect(point?.movingAverage7d).toBeCloseTo(FRONTIER_SPEED_BASELINE, 6);
    expect(classifyFrontierSpeed(point?.pace24h ?? Number.NaN)).toBe("steady");
  });

  test.each([
    ["22h 離れた基準", 22],
    ["26h 離れた基準", 26],
  ])("%s でも実経過日数で割った日/日にする", (_name, gapHours) => {
    const history = [initialPoint(gapHours, createdBase)];
    const current = createdBase + gapHours * HOUR_MS;
    const result = calculateFrontierSpeed(sameRepo, depthsAt(current), history, []);
    expect(latest(result.initial)?.pace24h).toBeCloseTo(1, 6);
  });

  test("加速・減速・後退を符号つきで表す", () => {
    const base = initialPoint(24, createdBase);
    const cases = [
      { advanceDays: 3, expected: 3, kind: "accelerating" },
      { advanceDays: 0.25, expected: 0.25, kind: "decelerating" },
      { advanceDays: -2, expected: -2, kind: "decelerating" },
    ] as const;
    for (const { advanceDays, expected, kind } of cases) {
      const result = calculateFrontierSpeed(
        sameRepo,
        depthsAt(createdBase + advanceDays * DAY_MS),
        [base],
        [],
      );
      const pace = latest(result.initial)?.pace24h;
      expect(pace).toBeCloseTo(expected, 6);
      expect(classifyFrontierSpeed(pace ?? Number.NaN)).toBe(kind);
    }
  });

  test.each([
    ["比較基準が無い", [], null],
    ["基準が欠測", [initialPoint(24, null)], null],
    ["許容範囲外", [initialPoint(30, createdBase)], null],
    ["定義変更をまたぐ", [initialPoint(24, createdBase, { definition: "old" })], null],
  ] as const)("%s ときは 0 ではなく null（断線）にする", (_name, history, expected) => {
    const result = calculateFrontierSpeed(sameRepo, depthsAt(createdBase + DAY_MS), history, []);
    expect(latest(result.initial)?.pace24h).toBe(expected);
    expect(latest(result.initial)?.movingAverage7d).toBeNull();
  });

  test("現在の前線が欠測のときは断線にする", () => {
    const depths = depthsAt(createdBase);
    if (depths.AllAuthorsFirstReviewFrontier) depths.AllAuthorsFirstReviewFrontier.CohortCount = 0;
    const result = calculateFrontierSpeed(sameRepo, depths, [initialPoint(24, createdBase)], []);
    expect(latest(result.initial)?.pace24h).toBeNull();
  });

  test("暦日は新しい日が末尾の JST 30 日で、1 日に複数観測があれば最後の観測を使う", () => {
    const history = [
      initialPoint(30, createdBase),
      initialPoint(24, createdBase + 1 * DAY_MS),
      initialPoint(23, createdBase + 100 * DAY_MS),
    ];
    const result = calculateFrontierSpeed(
      sameRepo,
      depthsAt(createdBase + 2 * DAY_MS),
      history,
      [],
    );
    expect(result.dates).toHaveLength(30);
    expect(result.dates.at(-1)).toBe("2026-12-19");
    expect(result.dates.at(-2)).toBe("2026-12-18");
    expect(result.initial.points).toHaveLength(30);
    // 12/18 は 24h 前（12/17 18:00）の観測が最終ではなく 23h 前の値が使われる
    expect(result.initial.points.at(-2)?.observedMs).toBe(at(23));
    // 観測の無い日は断線のため全項目が null
    expect(result.initial.points[0]).toMatchObject({
      observedMs: null,
      pace24h: null,
      movingAverage7d: null,
    });
  });

  test("不正な時刻の CSV 行が混ざっても、正常な観測の日付と速度を保つ", () => {
    const week = (hoursAgo: number, daysAdvanced: number) =>
      progressAt(createdBase + daysAdvanced * DAY_MS, at(hoursAgo));
    const history = [168, 24].map((hoursAgo) =>
      initialPoint(hoursAgo, createdBase + (168 - hoursAgo) * HOUR_MS),
    );
    const rows = parseCsvRows(
      serializeCsvRows([
        mergedRow(week(168, 1)),
        mergedRow(week(24, 7)),
        mergedRow(week(12, 7), { Timestamp: "" }),
        mergedRow(week(11, 7), { Timestamp: "invalid" }),
      ]),
    );
    const result = calculateFrontierSpeed(
      week(0, 8),
      depthsAt(createdBase + 168 * HOUR_MS),
      history,
      rows,
    );
    expect(result.dates).toHaveLength(30);
    expect(result.dates.at(-1)).toBe("2026-12-19");
    expect(latest(result.initial)?.pace24h).toBeCloseTo(1, 6);
    expect(latest(result.merge)?.pace24h).toBeCloseTo(1, 6);
    // 不正な時刻の 2 行は除かれ、正常な 2 行と現在値の 3 観測だけが残る
    expect(result.merge.points.filter((point) => point.observedMs !== null)).toHaveLength(3);
  });

  test("観測が全く無ければ暦日も空にする", () => {
    const result = calculateFrontierSpeed(null, null, [], []);
    expect(result.dates).toEqual([]);
    expect(latest(result.initial)).toBeNull();
  });

  test("マージ前線は CSV の保存履歴から求め、旧スキーマ・定義変更・基準 PR の行は使わない", () => {
    const week = (hoursAgo: number, daysAdvanced: number) =>
      progressAt(createdBase + daysAdvanced * DAY_MS, at(hoursAgo));
    const current = week(0, 8);
    const rows = parseCsvRows(
      serializeCsvRows([
        mergedRow(week(168, 1)),
        mergedRow(week(24, 7)),
        mergedRow(week(23, 7), { TargetPr: "1" }),
      ]),
    );
    const point = latest(calculateFrontierSpeed(current, null, [], rows).merge);
    expect(point?.pace24h).toBeCloseTo(1, 6);
    expect(point?.movingAverage7d).toBeCloseTo(1, 6);

    const legacy = parseCsvRows(
      serializeCsvRows([
        mergedRow(week(24, 7), { MergeFrontierDefinition: "", MergeFrontierCreatedAt: "" }),
      ]),
    );
    expect(latest(calculateFrontierSpeed(current, null, [], legacy).merge)?.pace24h).toBeNull();
    const changed = parseCsvRows(
      serializeCsvRows([mergedRow(week(24, 7), { MergeFrontierDefinition: "old" })]),
    );
    expect(latest(calculateFrontierSpeed(current, null, [], changed).merge)?.pace24h).toBeNull();
  });

  test("初動の履歴に最新観測が含まれていなくても現在値から最新日を描く", () => {
    const initial = initialFrontierObservation(depthsAt(createdBase + DAY_MS));
    expect(initial?.observedMs).toBe(latestMs);
    const result = calculateFrontierSpeed(
      sameRepo,
      depthsAt(createdBase + DAY_MS),
      [initialPoint(24, createdBase)],
      [],
    );
    expect(latest(result.initial)?.observedMs).toBe(latestMs);
  });
});

describe("classifyFrontierSpeed", () => {
  test.each([
    [1.004, "steady"],
    [0.996, "steady"],
    [1.02, "accelerating"],
    [0.98, "decelerating"],
    [-3, "decelerating"],
  ] as const)("%f は表示桁で丸めて %s", (value, expected) => {
    expect(classifyFrontierSpeed(value)).toBe(expected);
  });
});

describe("frontierSpeedAxisLimit", () => {
  test.each([
    ["値が無い", [], 3],
    ["平常値のみ", [0.2, 1, 1.5, -0.5], 3],
    ["単発の極端値は平常の目盛りを潰さない", [0.3, 0.5, 0.6, 0.7, 0.2, 27, -25], 3],
    ["平常値が大きければ目盛りも広げる", [4, 5, 6, 4.5, 12, 14, 15, 16], 20],
    ["最大値を超える目盛りにはしない", [4, 5, 6, 4.5], 10],
    ["上限を超えても最大の目盛りに収める", [1000, 2000, 3000], 100],
  ] as const)("%s", (_name, values, expected) => {
    expect(frontierSpeedAxisLimit(values)).toBe(expected);
  });
});
