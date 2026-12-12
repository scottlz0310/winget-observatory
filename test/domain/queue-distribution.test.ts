import { describe, expect, test } from "bun:test";
import { buildQueueDistribution, buildQueueHistogram } from "../../src/domain/queue-distribution";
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

describe("buildQueueHistogram", () => {
  const days = [
    day("2026-07-12", 0, 2),
    day("2026-10-06", 0, 7),
    day("2026-10-07", 0, 4),
    day("2026-10-10", 8, 7),
    day("2026-10-12", 48, 1),
    day("2026-10-29", 31),
  ];

  test("大底の 3 日前から基準 PR の日までを 0 件の日も含めて並べ、それより古い日はまとめる", () => {
    const result = buildQueueHistogram(distribution("2026-10-10", days), null);

    expect(result.older).toEqual({ endDate: "2026-10-06", healthy: 0, unhealthy: 9 });
    expect(result.days).toHaveLength(23);
    expect(result.days.slice(0, 5)).toEqual([
      day("2026-10-07", 0, 4),
      day("2026-10-08", 0),
      day("2026-10-09", 0),
      day("2026-10-10", 8, 7),
      day("2026-10-11", 0),
    ]);
    expect(result.days.at(-1)).toEqual(day("2026-10-29", 31));
    expect(result.front).toEqual({ bucket: "day", date: "2026-10-10" });
  });

  test("まとめた行と日別の行の合計が、母集団の件数と内訳に一致する", () => {
    const result = buildQueueHistogram(
      distribution("2026-10-10", days, { UnhealthyOlderThanFront: 18 }),
      null,
    );

    const rows = [...result.days.map((d) => d.Healthy + d.Unhealthy)];
    const older = result.older ? result.older.healthy + result.older.unhealthy : 0;
    const { total, healthy, unhealthySinceFront, unhealthyOlderThanFront } = result.totals;
    expect(rows.reduce((a, b) => a + b, older)).toBe(total);
    expect(total).toBe(108);
    expect([healthy, unhealthySinceFront, unhealthyOlderThanFront]).toEqual([87, 3, 18]);
    expect(healthy + unhealthySinceFront + unhealthyOlderThanFront).toBe(total);
  });

  test.each<[string, string, string | null, string, unknown]>([
    ["履歴が無い", "2026-10-10", null, "2026-10-07", { bucket: "day", date: "2026-10-10" }],
    [
      "平滑値が生の大底より新しい",
      "2026-10-10",
      "2026-10-14",
      "2026-10-07",
      { bucket: "day", date: "2026-10-10" },
    ],
    [
      "平滑値が生の大底より古い",
      "2026-10-10",
      "2026-10-08",
      "2026-10-05",
      { bucket: "day", date: "2026-10-10" },
    ],
    ["生の大底が大きく逆戻りした", "2026-07-12", "2026-10-10", "2026-09-26", { bucket: "older" }],
  ])("%s場合の表示下限と大底の行", (_label, front, smoothed, start, marker) => {
    const result = buildQueueHistogram(
      distribution(front, days),
      smoothed === null ? null : Date.parse(jst(smoothed)),
    );

    expect(result.days[0].Date).toBe(start);
    expect(result.front).toEqual(marker as typeof result.front);
  });

  test("大底が基準 PR の起票日時を通過した場合はマーカーを置かず、基準日の 3 日前から表示し density は null にする", () => {
    const result = buildQueueHistogram(distribution("2026-11-05", days), null);

    expect(result.front).toBeNull();
    expect(result.density).toBeNull();
    expect(result.days.map((d) => d.Date)).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
    ]);
  });

  test("大底〜基準 PR 区間の平均壁の厚み（健康件数 ÷ 日数）を算出する", () => {
    // 2026-10-10 〜 2026-10-29（19.0 日）、健康合計 87 件 -> 87 / 19 = 4.6 件/日
    const result = buildQueueHistogram(distribution("2026-10-10", days), null);
    expect(result.density).toEqual({ spanMs: 19 * 86_400_000, spanDays: 19, healthyPerDay: 4.6 });

    // 健康 0 件のときは 0 件/日
    const zeroHealthy = buildQueueHistogram(
      distribution("2026-10-10", [day("2026-10-10", 0, 5)]),
      null,
    );
    expect(zeroHealthy.density).toEqual({
      spanMs: 19 * 86_400_000,
      spanDays: 19,
      healthyPerDay: 0,
    });

    // 同日中の 30 分差でも spanMs を保持し、丸め前の時間差で件/日を算出する
    const halfHour = buildQueueHistogram(
      distribution("2026-10-29", [day("2026-10-29", 1, 0)], {
        FrontCreatedAt: "2026-10-29T02:30:00Z",
        BaseCreatedAt: "2026-10-29T03:00:00Z",
      }),
      null,
    );
    expect(halfHour.density).toEqual({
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
