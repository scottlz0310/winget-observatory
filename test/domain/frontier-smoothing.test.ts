import { describe, expect, test } from "bun:test";
import { findRollingBase } from "../../src/domain/dashboard";
import { buildForecastBandSource, calculateForecastBand } from "../../src/domain/forecast-band";
import { DAY_MS, formatDateTimeWithDay, HOUR_MS } from "../../src/domain/formatters";
import {
  calculateFrontAdvance,
  extractFrontObservations,
  smoothHealthyFront,
} from "../../src/domain/frontier-smoothing";
import type { FrontObservation } from "../../src/models/frontier-smoothing";
import type { ProgressHistoryRow } from "../../src/models/progress";

const NOW = Date.parse("2026-11-30T00:00:00Z");

/** 4 時間間隔の観測列。ageDays(i) は i 回前の観測の遅れ日数 */
function series(count: number, ageDays: (stepsAgo: number) => number): FrontObservation[] {
  return Array.from({ length: count }, (_, index) => {
    const stepsAgo = count - 1 - index;
    const timestampMs = NOW - stepsAgo * 4 * HOUR_MS;
    return { timestampMs, pr: 1000 + index, createdMs: timestampMs - ageDays(stepsAgo) * DAY_MS };
  });
}

function row(overrides: Partial<ProgressHistoryRow>): ProgressHistoryRow {
  return {
    Timestamp: formatDateTimeWithDay(new Date(NOW)),
    TargetPr: "1",
    FrontNumber: "10",
    FrontCreatedAt: "2026-10-01(木) 09:00",
    ActiveAhead: "",
    TotalAhead: "",
    QueueBasis: "",
    Behind: "",
    TotalLifetimeDays: "",
    TurnLatencyDays: "",
    WaitDays: "",
    CommitCount: "",
    MergedOlder: "",
    ClosedOlder: "",
    ...overrides,
  };
}

describe("Domain: extractFrontObservations", () => {
  test.each([
    ["観測日時が不正", { Timestamp: "x" }],
    ["起票日時が空", { FrontCreatedAt: "" }],
    ["PR 番号が空", { FrontNumber: "" }],
  ])("%sの行は除く", (_label, overrides) => {
    expect(extractFrontObservations([row(overrides)])).toEqual([]);
  });

  test("QueueBasis や基準 PR で絞らず、時刻昇順で返す", () => {
    const observations = extractFrontObservations([
      row({ TargetPr: "2", QueueBasis: "updated", FrontNumber: "11" }),
      row({ Timestamp: formatDateTimeWithDay(new Date(NOW - DAY_MS)), QueueBasis: "" }),
    ]);
    expect(observations.map((o) => o.pr)).toEqual([10, 11]);
  });
});

describe("Domain: smoothHealthyFront", () => {
  test("1 日に 1 日分前進する系列では、平滑後の遅れ日数に偏りが出ない", () => {
    const smoothed = smoothHealthyFront(
      series(42, () => 60),
      NOW,
    );
    expect(smoothed?.ageDays).toBeCloseTo(60, 6);
    expect(smoothed?.createdMs).toBe(NOW - 60 * DAY_MS);
  });

  // 4h 間隔の 42 件では、中央値は 20.5 観測前（82h 前）の大底を 1.0 日/日で外挿した値になる
  test.each([
    ["停滞", 0],
    ["1.0 日/日より遅い前進", 0.74],
    ["1.0 日/日より速い前進", 2],
  ])("%sでは、平滑値が生値から前進ペースの差ぶんずれる", (_label, daysPerDay) => {
    const smoothed = smoothHealthyFront(
      series(42, (stepsAgo) => 60 - ((1 - daysPerDay) * stepsAgo * 4) / 24),
      NOW,
    );
    const latestRawCreatedMs = NOW - 60 * DAY_MS;
    expect(((smoothed?.createdMs ?? Number.NaN) - latestRawCreatedMs) / HOUR_MS).toBeCloseTo(
      (1 - daysPerDay) * 82,
      6,
    );
  });

  test.each([0, 5, 30])("%i 回前の単発の逆戻りで平滑値は動かない", (spikeAt) => {
    const smoothed = smoothHealthyFront(
      series(42, (stepsAgo) => (stepsAgo === spikeAt ? 150 : 60)),
      NOW,
    );
    expect(smoothed?.ageDays).toBeCloseTo(60, 6);
  });

  test("窓は 168h で、件数と実窓長を返す", () => {
    const smoothed = smoothHealthyFront(
      series(60, () => 60),
      NOW,
    );
    expect(smoothed?.sampleCount).toBe(42);
    expect(smoothed?.spanDays).toBeCloseTo(164 / 24, 6);
  });

  test.each([
    ["観測なし", []],
    ["窓より古い観測のみ", [{ timestampMs: NOW - 8 * DAY_MS, pr: 1, createdMs: NOW }]],
  ] as const)("%sは null", (_label, observations) => {
    expect(smoothHealthyFront(observations, NOW)).toBeNull();
  });
});

describe("Domain: findRollingBase（24h ± 4h）", () => {
  const at = (hoursAgo: number) => ({ timestampMs: NOW - hoursAgo * HOUR_MS });

  test.each([
    [24, true],
    [28, true],
    [20, true],
    [28.1, false],
    [19.9, false],
  ])("%f 時間前の観測を比較対象にする: %p", (hoursAgo, expected) => {
    const items = [at(hoursAgo), at(0)];
    expect(findRollingBase(items, 1) !== null).toBe(expected);
  });

  test("目標時刻に最も近い観測を選ぶ", () => {
    const items = [at(27), at(23), at(20), at(0)];
    expect(findRollingBase(items, 3)).toBe(items[1]);
  });

  test("先頭の要素と範囲外は null", () => {
    expect(findRollingBase([at(0)], 0)).toBeNull();
    expect(findRollingBase([], -1)).toBeNull();
  });
});

describe("Domain: calculateFrontAdvance", () => {
  test.each([
    ["前進", 60, 59.5, 1.5],
    ["停滞", 60, 61, 0],
    ["後退", 60, 63, -2],
  ])("今日の%sを 1 日あたりの起票日数で返す", (_label, previousAge, latestAge, expected) => {
    const advance = calculateFrontAdvance(
      series(7, (stepsAgo) => (stepsAgo === 0 ? latestAge : previousAge)),
      NOW,
    );
    expect(advance.today?.daysPerDay).toBeCloseTo(expected, 6);
  });

  test("比較対象が無ければ今日も 7 日平均も null", () => {
    expect(
      calculateFrontAdvance(
        series(2, () => 60),
        NOW,
      ),
    ).toEqual({ today: null, weeklyDaysPerDay: null });
  });

  test("観測時刻が不明なら null", () => {
    expect(
      calculateFrontAdvance(
        series(60, () => 60),
        Number.NaN,
      ),
    ).toEqual({ today: null, weeklyDaysPerDay: null });
  });

  test.each([null, 0, 42])(
    "7 日平均は単発の逆戻り（%p 回前）で振れない",
    (spikeAt: number | null) => {
      const advance = calculateFrontAdvance(
        series(60, (stepsAgo) => (stepsAgo === spikeAt ? 150 : 60)),
        NOW,
      );
      // 24h 窓の中央値は半観測ぶん（2 時間）まで動き得る。生値の差なら 10 日/日を超えて振れる
      expect(advance.weeklyDaysPerDay).toBeCloseTo(1, 1);
    },
  );
});

describe("Domain: 処理バンドの正常底", () => {
  const targetCreated = NOW - 40 * DAY_MS;
  const bandOf = (progressHistory: ProgressHistoryRow[]) =>
    calculateForecastBand(
      buildForecastBandSource({
        progress: {
          Timestamp: new Date(NOW).toISOString(),
          FrontNumber: 10,
          FrontCreatedAt: formatDateTimeWithDay(new Date(NOW - 150 * DAY_MS)),
        },
        depths: {
          TargetPr: {
            Number: 1,
            Title: "t",
            Url: "u",
            CreatedAt: new Date(targetCreated).toISOString(),
            CreatedAtJst: "",
            UpdatedAt: new Date(NOW).toISOString(),
          },
        },
        history: [],
        progressHistory,
      }),
    );
  const historyRows = [48, 24].map((hoursAgo) =>
    row({
      Timestamp: formatDateTimeWithDay(new Date(NOW - hoursAgo * HOUR_MS)),
      FrontCreatedAt: formatDateTimeWithDay(new Date(NOW - hoursAgo * HOUR_MS - 60 * DAY_MS)),
      QueueBasis: "updated-validation-completed",
    }),
  );

  test("QueueBasis が旧基準の行も含めた中央値で算出し、大底の表示値は生値のまま", () => {
    const band = bandOf(historyRows);
    expect(band.bottom?.etaDays).toBeCloseTo(20, 6);
    expect(band.bottom?.estimate.label).toContain("168h 中央値: 2 件 / 2.0 日分");
    expect(band.snapshot.healthyBottomGapDays).toBe(110);
  });

  test("履歴が無ければ生値で算出する", () => {
    const band = bandOf([]);
    expect(band.bottom?.etaDays).toBeCloseTo(110, 6);
    expect(band.bottom?.estimate.label).not.toContain("中央値");
  });
});
