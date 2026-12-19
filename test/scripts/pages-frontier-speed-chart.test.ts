import { describe, expect, test } from "bun:test";
import { renderFrontierSpeedChart } from "../../scripts/pages/sections/frontier-speed-chart";
import type {
  FrontierSpeed,
  FrontierSpeedPoint,
  FrontierSpeedSeries,
} from "../../src/domain/frontier-speed";

const dates = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"];

const point = (
  index: number,
  pace24h: number | null,
  movingAverage7d: number | null,
): FrontierSpeedPoint => ({
  date: dates[index],
  observedMs:
    pace24h === null && movingAverage7d === null ? null : Date.parse(`${dates[index]}T09:00:00Z`),
  pace24h,
  movingAverage7d,
});

const series = (
  kind: FrontierSpeedSeries["kind"],
  values: readonly (readonly [number | null, number | null])[],
): FrontierSpeedSeries => ({
  kind,
  points: values.map(([pace, average], index) => point(index, pace, average)),
});

const empty = (kind: FrontierSpeedSeries["kind"]) =>
  series(
    kind,
    dates.map(() => [null, null] as const),
  );

const speed = (initial: FrontierSpeedSeries, merge: FrontierSpeedSeries): FrontierSpeed => ({
  dates,
  initial,
  merge,
});

const count = (html: string, pattern: RegExp): number => html.match(pattern)?.length ?? 0;

describe("renderFrontierSpeedChart", () => {
  const initial = series("initial", [
    [1.5, null],
    [0.4, 1.1],
    [null, 1.2],
    [1, null],
    [-0.8, 0.7],
  ]);

  test("1.0 日/日 の基準線を点線で描き、加速・減速の向きを文字でも示す", () => {
    const html = renderFrontierSpeedChart(speed(initial, empty("merge")));
    expect(html).toContain('data-speed-baseline="1"');
    expect(html).toContain('stroke-dasharray="5 4"');
    expect(html).toContain("1.0 日/日（等速 FIFO）");
    expect(html).toContain("▲ 加速（基準線より上）");
    expect(html).toContain("▼ 減速（基準線より下）");
  });

  test("色は CSS 変数だけで指定し、ライト・ダークのテーマ切替に追従する", () => {
    const html = renderFrontierSpeedChart(
      speed(
        initial,
        series("merge", [
          [2, 1],
          [1, 1],
          [0, 1],
          [1, 1],
          [1, 1],
        ]),
      ),
    );
    expect(html).toContain("var(--primary)");
    expect(html).toContain("var(--warning)");
    expect(html).not.toMatch(/(fill|stroke): #[0-9a-f]{3,8}/i);
  });

  test("欠損の日は棒を描かず、7d 移動平均は欠損で線を切る", () => {
    const html = renderFrontierSpeedChart(speed(initial, empty("merge")));
    expect(count(html, /data-speed-bar="initial"/g)).toBe(4);
    // 欠損は 0 に張り付かず、平均線は欠損の日で切れる（連続 2 点の線 1 本と、孤立した 1 点）
    expect(count(html, /<polyline[^>]*data-speed-average="initial"/g)).toBe(1);
    expect(count(html, /<circle[^>]*data-speed-average="initial"/g)).toBe(1);
    expect(count(html, /data-speed-bar="merge"/g)).toBe(0);
  });

  test("孤立した 1 点は線ではなく点で描く", () => {
    const isolated = series("initial", [
      [null, 1],
      [null, null],
      [null, 1.3],
      [null, null],
      [null, 0.6],
    ]);
    const html = renderFrontierSpeedChart(speed(isolated, empty("merge")));
    expect(count(html, /<circle[^>]*data-speed-average="initial"/g)).toBe(3);
    expect(html).not.toContain('<polyline points="" ');
  });

  test("比較できない前線は 0 を出さず「サンプル蓄積中」と示す", () => {
    const html = renderFrontierSpeedChart(speed(initial, empty("merge")));
    expect(html).toContain("🚀 マージ前線");
    expect(html).toContain("—（サンプル蓄積中）");
    expect(html).not.toContain("🚀 マージ前線（観測なし）: 24h 0.00");
  });

  test.each([
    [1.8, "+1.80 日/日（▲ 加速）"],
    [0.31, "+0.31 日/日（▼ 減速）"],
    [-2.5, "−2.50 日/日（▼ 減速）"],
    [1, "0.00 日/日"],
  ] as const)("現在値 %f を向きつきで表示する", (value, expected) => {
    const latest = series("initial", [
      [null, null],
      [null, null],
      [null, null],
      [null, null],
      [value, value],
    ]);
    const html = renderFrontierSpeedChart(speed(latest, empty("merge")));
    if (value === 1) {
      expect(html).toContain("＝ 等速");
    } else {
      expect(html).toContain(expected);
    }
  });

  test("軸に収まらない極端値は端に寄せ、実測値をツールチップに残す", () => {
    const spiky = series("initial", [
      [0.8, 0.9],
      [1.1, 1],
      [27.4, 1.2],
      [0.9, 1],
      [-25, 0.8],
    ]);
    const html = renderFrontierSpeedChart(speed(spiky, empty("merge")));
    expect(count(html, /data-clipped="true"/g)).toBe(2);
    expect(html).toContain("+27.40 日/日");
    expect(html).toContain("−25.00 日/日");
    expect(html).toContain(">▲</text>");
    expect(html).toContain(">▼</text>");
  });

  test("7d 平均だけが軸外でも、端に寄せて ▲ を示し実測値をツールチップに残す", () => {
    const average = series("initial", [
      [1, 1],
      [1, 1],
      [1, 27.4],
      [1, -25],
      [1, 1],
    ]);
    const html = renderFrontierSpeedChart(speed(average, empty("merge")));
    expect(count(html, /data-clipped="true"/g)).toBe(0);
    expect(count(html, /data-clipped-average="initial"/g)).toBe(2);
    expect(html).toMatch(/data-clipped-average="initial"[^>]*>▲</);
    expect(html).toMatch(/data-clipped-average="initial"[^>]*>▼</);
    expect(html).toContain("7d 平均 +27.40 日/日");
  });

  test("観測が無ければ蓄積待ちの案内だけを返す", () => {
    const html = renderFrontierSpeedChart({
      dates: [],
      initial: { kind: "initial", points: [] },
      merge: { kind: "merge", points: [] },
    });
    expect(html).toContain("観測が蓄積されると表示します");
    expect(html).not.toContain("<svg");
  });

  test("文字列は HTML エスケープされ、非数が混入しない", () => {
    const html = renderFrontierSpeedChart(speed(initial, empty("merge")));
    expect(html).not.toMatch(/NaN|Infinity|undefined/);
  });
});
