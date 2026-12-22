import { describe, expect, test } from "bun:test";
import {
  buildQueueDistribution,
  buildQueueHistogram,
  calculateHealthyP95AnchorMs,
  resolveQueueAnchor,
} from "../../src/domain/queue-distribution";
import type { QueueDayCount, QueueDistribution } from "../../src/models/queue-distribution";

const HEALTHY = ["New-Package", "Validation-Completed"];
const pr = (number: number, createdAt: string, labels: string[] = HEALTHY) => ({
  number,
  createdAt,
  labels,
});
const day = (date: string, Healthy: number, Unhealthy = 0): QueueDayCount => ({
  Date: date,
  Healthy,
  Unhealthy,
});
/** JST の指定日の正午 */
const jst = (date: string): string => `${date}T03:00:00Z`;
/** JST の指定日の 00:00:00 JST の UTC ミリ秒 */
const jstStartMs = (date: string): number => Date.parse(`${date}T00:00:00+09:00`);

const distribution = (
  front: string,
  Days: QueueDayCount[],
  overrides: Partial<QueueDistribution> = {},
): QueueDistribution => ({
  BaseCreatedAt: jst("2026-10-29"),
  FrontNumber: 100,
  FrontCreatedAt: jst(front),
  UnhealthyOlderThanFront: 0,
  Days,
  ...overrides,
});

describe("buildQueueDistribution", () => {
  test("JST の日付境界で分け、古い順に並べる", () => {
    const result = buildQueueDistribution({
      prs: [
        pr(2, "2026-10-10T15:00:00Z"),
        pr(1, "2026-10-10T14:59:59Z"),
        pr(3, "2026-10-10T15:00:01Z"),
      ],
      baseCreatedAt: new Date("2026-10-29T00:00:00Z"),
      front: { number: 1, createdAt: "2026-10-10T14:59:59Z" },
    });

    expect(result.Days).toEqual([day("2026-10-10", 1), day("2026-10-11", 2)]);
  });

  test.each<[string, string[]]>([
    ["阻害ラベル付き", [...HEALTHY, "Needs-Author-Feedback"]],
    ["検証未完了", ["New-Package"]],
    ["パターン一致の阻害ラベル付き", [...HEALTHY, "Validation-Defender-Error"]],
  ])("%sの PR は非健康に数える", (_label, labels) => {
    const result = buildQueueDistribution({
      prs: [pr(1, jst("2026-10-10"), labels)],
      baseCreatedAt: new Date("2026-10-29T00:00:00Z"),
      front: { number: 9, createdAt: jst("2026-10-12") },
    });

    expect(result.Days).toEqual([day("2026-10-10", 0, 1)]);
    expect(result.UnhealthyOlderThanFront).toBe(1);
  });

  test("大底と同じ日でも、大底より後に起票された非健康は「大底より古い」に含めない", () => {
    const result = buildQueueDistribution({
      prs: [
        pr(1, "2026-10-10T01:00:00Z", []),
        pr(2, "2026-10-10T02:00:00Z"),
        pr(3, "2026-10-10T03:00:00Z", []),
      ],
      baseCreatedAt: new Date("2026-10-29T00:00:00Z"),
      front: { number: 2, createdAt: "2026-10-10T02:00:00Z" },
    });

    expect(result.UnhealthyOlderThanFront).toBe(1);
    expect(result.Days).toEqual([day("2026-10-10", 1, 2)]);
  });
});

describe("calculateHealthyP95AnchorMs", () => {
  test("健康 PR が 20 件未満（0 件・19 件）のときは null を返す", () => {
    expect(calculateHealthyP95AnchorMs([])).toBeNull();
    expect(calculateHealthyP95AnchorMs([day("2026-10-10", 0, 30)])).toBeNull();
    expect(calculateHealthyP95AnchorMs([day("2026-10-10", 19, 5)])).toBeNull();
  });

  test("健康 PR がちょうど 20 件のとき、最古 1 件（index 0）を外した 2 件目（5% 点）の日を返す", () => {
    const p95 = calculateHealthyP95AnchorMs([day("2026-09-21", 1), day("2026-11-01", 19)]);
    expect(p95).toBe(jstStartMs("2026-11-01"));
  });

  test("全健康 PR が同日なら、その日の 00:00 JST を返す", () => {
    expect(calculateHealthyP95AnchorMs([day("2026-11-01", 25)])).toBe(jstStartMs("2026-11-01"));
  });

  test("未ソートの入力でも古い順に並べて 5% 点を求め、単発古株 1 件では動かない", () => {
    const base = [day("2026-11-02", 80), day("2026-11-01", 20), day("2026-10-25", 2)];
    const withSpike = [...base, day("2026-09-21", 1)];
    expect(calculateHealthyP95AnchorMs(base)).toBe(jstStartMs("2026-11-01"));
    expect(calculateHealthyP95AnchorMs(withSpike)).toBe(jstStartMs("2026-11-01"));
  });
});

describe("resolveQueueAnchor", () => {
  const richDays = [day("2026-10-10", 1), day("2026-11-01", 30)];
  const sparseDays = [day("2026-10-10", 5)];

  test("優先順（全提出者初動前線 → 初回提出者初動前線 → 健康 PR P95 → 168h 平滑正常底 → 生の大底）で解決する", () => {
    const initialMs = Date.parse("2026-11-01T04:34:00Z"); // 2026-11-01 13:34 JST
    const firstTimerInitialMs = Date.parse("2026-10-30T03:00:00Z"); // 2026-10-30 12:00 JST
    const smoothedMs = Date.parse("2026-10-15T11:30:00Z");
    const rawFrontIso = "2026-10-12T01:29:45Z";

    // 1. 全提出者・初動前線 P50（コホート 5 件以上）
    expect(
      resolveQueueAnchor({
        initialFrontierMs: initialMs,
        initialFrontierSampleCount: 5,
        firstTimerInitialFrontierMs: firstTimerInitialMs,
        firstTimerInitialFrontierSampleCount: 10,
        days: richDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: rawFrontIso,
      }),
    ).toEqual({
      kind: "initial-frontier",
      createdMs: initialMs,
      date: "2026-11-01",
      dayStartMs: jstStartMs("2026-11-01"),
    });

    // 2. 全提出者・初動前線なし → 初回提出者・初動前線 P50（旧スナップショット互換）
    expect(
      resolveQueueAnchor({
        initialFrontierMs: null,
        firstTimerInitialFrontierMs: firstTimerInitialMs,
        firstTimerInitialFrontierSampleCount: 5,
        days: richDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: rawFrontIso,
      }),
    ).toEqual({
      kind: "initial-frontier-first-timer",
      createdMs: firstTimerInitialMs,
      date: "2026-10-30",
      dayStartMs: jstStartMs("2026-10-30"),
    });

    // 3. 初動前線なし → 健康 PR P95
    expect(
      resolveQueueAnchor({
        initialFrontierMs: null,
        days: richDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: rawFrontIso,
      }),
    ).toEqual({
      kind: "healthy-p95",
      createdMs: jstStartMs("2026-11-01"),
      date: "2026-11-01",
      dayStartMs: jstStartMs("2026-11-01"),
    });

    // 4. 初動前線なし・健康 20 件未満 → 168h 平滑正常底
    expect(
      resolveQueueAnchor({
        initialFrontierMs: null,
        days: sparseDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: rawFrontIso,
      }),
    ).toEqual({
      kind: "smoothed-bottom",
      createdMs: smoothedMs,
      date: "2026-10-15",
      dayStartMs: jstStartMs("2026-10-15"),
    });

    // 5. 平滑正常底もなし → 生の健康的大底
    expect(
      resolveQueueAnchor({
        initialFrontierMs: null,
        days: sparseDays,
        smoothedFrontMs: null,
        rawFrontCreatedAt: rawFrontIso,
      }),
    ).toEqual({
      kind: "healthy-bottom",
      createdMs: Date.parse(rawFrontIso),
      date: "2026-10-12",
      dayStartMs: jstStartMs("2026-10-12"),
    });

    // 6. すべて欠損 → null
    expect(resolveQueueAnchor({})).toBeNull();
  });

  test("初動前線のコホート件数が 5 件未満（0〜4 件・null）のときは次順位へフォールバックする", () => {
    const initialMs = Date.parse("2026-09-21T03:00:00Z");
    const firstTimerMs = Date.parse("2026-10-30T03:00:00Z");

    // 全提出者 4 件・初回提出者 5 件 → 初回提出者へフォールバック
    expect(
      resolveQueueAnchor({
        initialFrontierMs: initialMs,
        initialFrontierSampleCount: 4,
        firstTimerInitialFrontierMs: firstTimerMs,
        firstTimerInitialFrontierSampleCount: 5,
        days: richDays,
      })?.kind,
    ).toBe("initial-frontier-first-timer");

    // 両方とも 5 件未満 → 健康 PR P95 へフォールバック
    expect(
      resolveQueueAnchor({
        initialFrontierMs: initialMs,
        initialFrontierSampleCount: 1,
        firstTimerInitialFrontierMs: firstTimerMs,
        firstTimerInitialFrontierSampleCount: 4,
        days: richDays,
      })?.kind,
    ).toBe("healthy-p95");

    // sampleCount が null / 0 でもスキップされる
    expect(
      resolveQueueAnchor({
        initialFrontierMs: initialMs,
        initialFrontierSampleCount: null,
        firstTimerInitialFrontierMs: firstTimerMs,
        firstTimerInitialFrontierSampleCount: 0,
        days: richDays,
      })?.kind,
    ).toBe("healthy-p95");
  });

  test("baseMs 指定時は基準時点以降の候補を飛ばして次順位へフォールバックし、全候補通過時のみ生の大底を返す", () => {
    const baseMs = Date.parse("2026-10-20T03:00:00Z");

    // 初動前線が baseMs 以降 → 健康 PR P95（10-15 < 10-20）へフォールバック
    expect(
      resolveQueueAnchor({
        initialFrontierMs: Date.parse("2026-11-01T03:00:00Z"),
        initialFrontierSampleCount: 50,
        days: [day("2026-10-15", 25)],
        smoothedFrontMs: Date.parse("2026-10-14T03:00:00Z"),
        rawFrontCreatedAt: "2026-10-10T03:00:00Z",
        baseMs,
      })?.kind,
    ).toBe("healthy-p95");

    // 初動前線・平滑正常底がいずれも baseMs 以降 → 生の健康的大底（10-10 < 10-20）へフォールバック
    expect(
      resolveQueueAnchor({
        initialFrontierMs: Date.parse("2026-11-01T03:00:00Z"),
        initialFrontierSampleCount: 50,
        days: sparseDays,
        smoothedFrontMs: Date.parse("2026-10-25T03:00:00Z"),
        rawFrontCreatedAt: "2026-10-10T03:00:00Z",
        baseMs,
      })?.kind,
    ).toBe("healthy-bottom");

    // 生の大底まで含めて全候補が baseMs 以降 → healthy-bottom を返す（通過済み扱い）
    expect(
      resolveQueueAnchor({
        initialFrontierMs: Date.parse("2026-11-05T03:00:00Z"),
        initialFrontierSampleCount: 50,
        days: [day("2026-10-10", 0, 5)],
        smoothedFrontMs: Date.parse("2026-11-02T03:00:00Z"),
        rawFrontCreatedAt: "2026-11-01T03:00:00Z",
        baseMs,
      }),
    ).toEqual({
      kind: "healthy-bottom",
      createdMs: Date.parse("2026-11-01T03:00:00Z"),
      date: "2026-11-01",
      dayStartMs: jstStartMs("2026-11-01"),
    });
  });

  test("preferFirstTimerFrontier: true は初回提出者・初動前線 P50 を最優先し、母数不足時は全提出者以降へフォールバックする", () => {
    const allAuthorsMs = Date.parse("2026-10-12T03:00:00Z");
    const firstTimerMs = Date.parse("2026-10-16T03:00:00Z");
    const smoothedMs = Date.parse("2026-10-14T03:00:00Z");
    const denseDays = [day("2026-10-10", 10), day("2026-10-12", 20)];
    const sparseDays = [day("2026-10-10", 5)];

    expect(
      resolveQueueAnchor({
        initialFrontierMs: allAuthorsMs,
        initialFrontierSampleCount: 50,
        firstTimerInitialFrontierMs: firstTimerMs,
        firstTimerInitialFrontierSampleCount: 12,
        days: denseDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: "2026-10-08T03:00:00Z",
        preferFirstTimerFrontier: true,
      }),
    ).toEqual({
      kind: "initial-frontier-first-timer",
      createdMs: firstTimerMs,
      date: "2026-10-16",
      dayStartMs: jstStartMs("2026-10-16"),
    });

    // 初回提出者が 5 件未満なら全提出者へフォールバック
    expect(
      resolveQueueAnchor({
        initialFrontierMs: allAuthorsMs,
        initialFrontierSampleCount: 25,
        firstTimerInitialFrontierMs: firstTimerMs,
        firstTimerInitialFrontierSampleCount: 4,
        days: denseDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: "2026-10-08T03:00:00Z",
        preferFirstTimerFrontier: true,
      })?.kind,
    ).toBe("initial-frontier");

    // 双方 5 件未満なら健康 PR P95 → 平滑正常底 → 生の大底の順でフォールバック
    expect(
      resolveQueueAnchor({
        initialFrontierMs: allAuthorsMs,
        initialFrontierSampleCount: 3,
        firstTimerInitialFrontierMs: firstTimerMs,
        firstTimerInitialFrontierSampleCount: 2,
        days: denseDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: "2026-10-08T03:00:00Z",
        preferFirstTimerFrontier: true,
      })?.kind,
    ).toBe("healthy-p95");

    expect(
      resolveQueueAnchor({
        days: sparseDays,
        smoothedFrontMs: smoothedMs,
        rawFrontCreatedAt: "2026-10-08T03:00:00Z",
        preferFirstTimerFrontier: true,
      })?.kind,
    ).toBe("smoothed-bottom");

    expect(
      resolveQueueAnchor({
        days: sparseDays,
        rawFrontCreatedAt: "2026-10-08T03:00:00Z",
        preferFirstTimerFrontier: true,
      })?.kind,
    ).toBe("healthy-bottom");
  });
});

describe("buildQueueHistogram", () => {
  const days = [
    day("2026-07-12", 0, 2),
    day("2026-10-06", 0, 7),
    day("2026-10-07", 0, 4),
    day("2026-10-10", 8, 7),
    day("2026-10-12", 48, 1),
    day("2026-10-29", 31),
  ];

  // 健康 PR が 20 件未満のケース（大底フォールバックの挙動確認用）
  const sparseDays = [
    day("2026-07-12", 0, 2),
    day("2026-10-06", 0, 7),
    day("2026-10-07", 0, 4),
    day("2026-10-10", 3, 7),
    day("2026-10-12", 5, 1),
    day("2026-10-29", 4),
  ];

  test("初動前線 P50 アンカー指定時は、単発古株 PR が復帰・卒業しても壁の厚み・前線以降件数・表示下限が変化しない", () => {
    const initialMs = Date.parse("2026-10-12T04:30:00Z"); // 2026-10-12 13:30 JST
    const base = buildQueueHistogram(distribution("2026-10-10", days), {
      initialFrontierMs: initialMs,
    });
    const withAncientSpike = buildQueueHistogram(
      distribution("2026-09-21", [day("2026-09-21", 1), ...days]),
      { initialFrontierMs: initialMs },
    );

    expect(base.anchor.kind).toBe("initial-frontier");
    expect(base.anchor.date).toBe("2026-10-12");
    expect(base.days[0].Date).toBe("2026-09-28"); // anchorDay (10-12) - 14
    expect(withAncientSpike.days[0].Date).toBe("2026-09-28");
    expect(withAncientSpike.density).toEqual(base.density);
    expect(withAncientSpike.totals.healthySinceAnchor).toBe(base.totals.healthySinceAnchor);
    expect(withAncientSpike.totals.unhealthySinceAnchor).toBe(base.totals.unhealthySinceAnchor);
    expect(withAncientSpike.totals.healthyOlderThanAnchor).toBe(
      base.totals.healthyOlderThanAnchor + 1,
    );
    expect(withAncientSpike.front).toEqual({ bucket: "older" });
  });

  test("平均壁の厚みの分母起点はアンカー当日の JST 00:00 に揃え、同日内の時刻差による過大評価を防ぐ", () => {
    const earlyInDay = buildQueueHistogram(distribution("2026-10-10", days), {
      initialFrontierMs: Date.parse("2026-10-11T15:30:00Z"), // 2026-10-12 00:30 JST
    });
    const lateInDay = buildQueueHistogram(distribution("2026-10-10", days), {
      initialFrontierMs: Date.parse("2026-10-12T14:30:00Z"), // 2026-10-12 23:30 JST
    });

    // 2026-10-12 00:00 JST 〜 2026-10-29 12:00 JST = 17.5 日、10-12 以降の健康 = 48 + 31 = 79 件 -> 79 / 17.5 = 4.5 件/日
    const expectedDensity = {
      anchorKind: "initial-frontier" as const,
      anchorStartMs: jstStartMs("2026-10-12"),
      anchorDate: "2026-10-12",
      healthyCount: 79,
      spanMs: 17.5 * 86_400_000,
      spanDays: 17.5,
      healthyPerDay: 4.5,
    };
    expect(earlyInDay.density).toEqual(expectedDensity);
    expect(lateInDay.density).toEqual(expectedDensity);
  });

  test("4 区分内訳は境界日（anchor.date）を「以降」に含め、母集団の件数と恒等式が一致する", () => {
    const result = buildQueueHistogram(
      distribution("2026-10-10", days, { UnhealthyOlderThanFront: 18 }),
      { initialFrontierMs: Date.parse("2026-10-12T03:00:00Z") },
    );

    const rows = result.days.map((d) => d.Healthy + d.Unhealthy);
    const older = result.older ? result.older.healthy + result.older.unhealthy : 0;
    const t = result.totals;

    expect(rows.reduce((a, b) => a + b, older)).toBe(t.total);
    expect(t.total).toBe(108);
    expect(t.healthy).toBe(87);
    expect(t.healthySinceAnchor).toBe(79); // 10-12 (48) + 10-29 (31)
    expect(t.healthyOlderThanAnchor).toBe(8); // 10-10 (8)
    expect(t.unhealthySinceAnchor).toBe(1); // 10-12 (1)
    expect(t.unhealthyOlderThanAnchor).toBe(20); // 07-12 (2) + 10-06 (7) + 10-07 (4) + 10-10 (7)
    expect(t.healthySinceAnchor + t.healthyOlderThanAnchor).toBe(t.healthy);
    expect(t.unhealthySinceAnchor + t.unhealthyOlderThanAnchor).toBe(t.total - t.healthy);
    expect(t.unhealthySinceFront).toBe(3);
    expect(t.unhealthyOlderThanFront).toBe(18);
  });

  test("前線基準でマージ前線が 14 日超古い場合はマージ前線の 3 日前まで広げ、最大 21 日前でキャップする", () => {
    const initialMs = Date.parse(jst("2026-10-20"));
    // マージ前線が 16 日前（10-04）→ 3 日前（10-01）は 19 日前なので収まる
    const withinCap = buildQueueHistogram(distribution("2026-10-01", days), {
      initialFrontierMs: initialMs,
      mergeFrontierMs: Date.parse(jst("2026-10-04")),
    });
    expect(withinCap.days[0].Date).toBe("2026-10-01");

    // マージ前線が 30 日前（09-20）→ 21 日前（09-29）でキャップされる
    const capped = buildQueueHistogram(distribution("2026-09-10", days), {
      initialFrontierMs: initialMs,
      mergeFrontierMs: Date.parse(jst("2026-09-20")),
    });
    expect(capped.days[0].Date).toBe("2026-09-29");
  });

  test("初動前線未指定でも健康 PR が 20 件以上あれば健康 PR P95 へフォールバックする", () => {
    const result = buildQueueHistogram(distribution("2026-10-10", days), null);

    expect(result.anchor.kind).toBe("healthy-p95");
    expect(result.anchor.date).toBe("2026-10-10");
    expect(result.days[0].Date).toBe("2026-09-26"); // 10-10 - 14
    expect(result.older).toEqual({ endDate: "2026-09-25", healthy: 0, unhealthy: 2 });
    // 10-10 00:00 JST 〜 10-29 12:00 JST = 19.5 日、健康 87 件 -> 87 / 19.5 = 4.5 件/日
    expect(result.density).toEqual({
      anchorKind: "healthy-p95",
      anchorStartMs: jstStartMs("2026-10-10"),
      anchorDate: "2026-10-10",
      healthyCount: 87,
      spanMs: 19.5 * 86_400_000,
      spanDays: 19.5,
      healthyPerDay: 4.5,
    });
  });

  test("初動前線・P95 ともに無い場合（健康 20 件未満）は従来の大底フォールバックで表示下限を決める", () => {
    const result = buildQueueHistogram(distribution("2026-10-10", sparseDays), null);

    expect(result.anchor.kind).toBe("healthy-bottom");
    expect(result.older).toEqual({ endDate: "2026-10-06", healthy: 0, unhealthy: 9 });
    expect(result.days).toHaveLength(23);
    expect(result.days.slice(0, 5)).toEqual([
      day("2026-10-07", 0, 4),
      day("2026-10-08", 0),
      day("2026-10-09", 0),
      day("2026-10-10", 3, 7),
      day("2026-10-11", 0),
    ]);
    expect(result.days.at(-1)).toEqual(day("2026-10-29", 4));
    expect(result.front).toEqual({ bucket: "day", date: "2026-10-10" });
  });

  test.each<[string, string, string | null, string, unknown, string]>([
    [
      "履歴が無い",
      "2026-10-10",
      null,
      "2026-10-07",
      { bucket: "day", date: "2026-10-10" },
      "healthy-bottom",
    ],
    [
      "平滑値が生の大底より新しい",
      "2026-10-10",
      "2026-10-14",
      "2026-10-07",
      { bucket: "day", date: "2026-10-10" },
      "smoothed-bottom",
    ],
    [
      "平滑値が生の大底より古い",
      "2026-10-10",
      "2026-10-08",
      "2026-10-05",
      { bucket: "day", date: "2026-10-10" },
      "smoothed-bottom",
    ],
    [
      "生の大底が大きく逆戻りした",
      "2026-07-12",
      "2026-10-10",
      "2026-09-26",
      { bucket: "older" },
      "smoothed-bottom",
    ],
  ])("%s場合のフォールバック表示下限と大底の行", (_label, front, smoothed, start, marker, kind) => {
    const result = buildQueueHistogram(
      distribution(front, sparseDays),
      smoothed === null ? null : Date.parse(jst(smoothed)),
    );

    expect(result.anchor.kind).toBe(kind as typeof result.anchor.kind);
    expect(result.days[0].Date).toBe(start);
    expect(result.front).toEqual(marker as typeof result.front);
  });

  test("基準 PR モードで初動前線が基準 PR を通過済みの場合は次候補（健康 PR P95／生の大底）へフォールバックし壁の厚みを維持する", () => {
    // 健康 20 件以上あるため、通過済みの初動前線（11-05）を飛ばして健康 PR P95（10-10）へフォールバックする
    const fallbackP95 = buildQueueHistogram(distribution("2026-10-10", days), {
      initialFrontierMs: Date.parse(jst("2026-11-05")),
      initialFrontierSampleCount: 50,
    });
    expect(fallbackP95.anchor.kind).toBe("healthy-p95");
    expect(fallbackP95.anchor.date).toBe("2026-10-10");
    expect(fallbackP95.density).not.toBeNull();
    expect(fallbackP95.totals.healthySinceAnchor).toBe(87);

    // 健康 20 件未満かつ平滑正常底も基準 PR 通過済み → 生の大底（10-10）へフォールバックして壁の厚みを維持する
    const fallbackRawBottom = buildQueueHistogram(distribution("2026-10-10", sparseDays), {
      initialFrontierMs: Date.parse(jst("2026-11-05")),
      initialFrontierSampleCount: 50,
      smoothedFrontMs: Date.parse(jst("2026-11-01")),
    });
    expect(fallbackRawBottom.anchor.kind).toBe("healthy-bottom");
    expect(fallbackRawBottom.density).not.toBeNull();
    expect(fallbackRawBottom.density?.healthyCount).toBe(12);
  });

  test("初動前線のコホートが 5 件未満の場合は健康 PR P95 へフォールバックし単発スパイクを防ぐ", () => {
    const result = buildQueueHistogram(distribution("2026-10-10", days), {
      initialFrontierMs: Date.parse(jst("2026-09-01")),
      initialFrontierSampleCount: 2,
    });
    expect(result.anchor.kind).toBe("healthy-p95");
    expect(result.anchor.date).toBe("2026-10-10");
  });

  test("大底まで含め全候補が基準 PR の起票日時を通過した場合（健康 0 件）はマーカーを置かず density は null にする", () => {
    const result = buildQueueHistogram(distribution("2026-11-05", [day("2026-10-20", 0, 5)]), {
      initialFrontierMs: Date.parse(jst("2026-11-10")),
      initialFrontierSampleCount: 50,
      smoothedFrontMs: Date.parse(jst("2026-11-06")),
    });

    expect(result.anchor.kind).toBe("healthy-bottom");
    expect(result.front).toBeNull();
    expect(result.density).toBeNull();
    expect(result.days.map((d) => d.Date)).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
    ]);
  });

  test("健康 0 件・同日短時間差の壁の厚みを JST 00:00 起点で算出する", () => {
    const zeroHealthy = buildQueueHistogram(
      distribution("2026-10-10", [day("2026-10-10", 0, 5)]),
      null,
    );
    expect(zeroHealthy.density).toEqual({
      anchorKind: "healthy-bottom",
      anchorStartMs: jstStartMs("2026-10-10"),
      anchorDate: "2026-10-10",
      healthyCount: 0,
      spanMs: 19.5 * 86_400_000,
      spanDays: 19.5,
      healthyPerDay: 0,
    });

    // 2026-10-29 00:00 JST 〜 2026-10-29 00:30 JST（30 分差）でも丸め前の時間差で件/日を算出する
    const halfHour = buildQueueHistogram(
      distribution("2026-10-29", [day("2026-10-29", 1, 0)], {
        FrontCreatedAt: "2026-10-28T15:10:00Z", // 2026-10-29 00:10 JST
        BaseCreatedAt: "2026-10-28T15:30:00Z", // 2026-10-29 00:30 JST
      }),
      null,
    );
    expect(halfHour.density).toEqual({
      anchorKind: "healthy-bottom",
      anchorStartMs: jstStartMs("2026-10-29"),
      anchorDate: "2026-10-29",
      healthyCount: 1,
      spanMs: 30 * 60_000,
      spanDays: 0,
      healthyPerDay: 48,
    });
  });

  test("古い PR が無ければ、まとめの行を作らない", () => {
    const result = buildQueueHistogram(distribution("2026-10-10", [day("2026-10-10", 1)]), null);

    expect(result.older).toBeNull();
  });
});
