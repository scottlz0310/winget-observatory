import { describe, expect, test } from "bun:test";
import {
  CHART_WINDOW_OPTIONS,
  DUAL_CHART_HEIGHT,
  DUAL_CHART_WIDTH,
  filterSeriesByWindow,
  renderDualAxisLineChartSvg,
  renderTimelineSvg,
  TIMELINE_HEIGHT,
  TIMELINE_MARGIN,
  TIMELINE_WIDTH,
} from "../../src/domain/chart";

const HOUR = 60 * 60 * 1000;
const T0 = Date.parse("2026-11-07T00:00:00Z");

const point = (hours: number, y: number) => ({ x: T0 + hours * HOUR, y });

describe("Domain: renderTimelineSvg", () => {
  const DAY = 24 * HOUR;
  const marker = (label: string, days: number) => ({
    label,
    dateMs: T0 + days * DAY,
    color: "var(--primary)",
  });
  /** 印（circle）の cx を左から右の順に取り出す */
  const circleXs = (svg: string): number[] =>
    [...svg.matchAll(/<circle cx="([\d.]+)"/g)].map((m) => Number(m[1]));

  test.each([
    ["印が無い", { nowMs: T0, markers: [] }],
    ["起点の時刻が不正", { nowMs: Number.NaN, markers: [marker("a", 5)] }],
    ["印の時刻がすべて不正", { nowMs: T0, markers: [{ ...marker("a", 5), dateMs: Number.NaN }] }],
  ])("描画できないときは null を返す: %s", (_name, options) => {
    expect(renderTimelineSvg({ title: "t", ...options })).toBeNull();
  });

  test("予想日の順に左から右へ印を置き、今日と日付の目盛りを出す", () => {
    const svg = renderTimelineSvg({
      title: "予想日",
      nowMs: T0,
      // 渡す順は日付順でなくてもよい
      markers: [marker("③ 11/30", 30), marker("① 11/21", 21), marker("② 11/24", 24)],
    }) as string;
    const xs = circleXs(svg);
    expect(xs).toHaveLength(3);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(svg).toContain("今日");
    // 印のラベルは日付順に並ぶ
    expect(svg.indexOf("① 11/21")).toBeLessThan(svg.indexOf("② 11/24"));
    expect(svg.indexOf("② 11/24")).toBeLessThan(svg.indexOf("③ 11/30"));
  });

  test("近い日付の印はラベルの段をずらして重ならないようにする", () => {
    const svg = renderTimelineSvg({
      title: "t",
      nowMs: T0,
      markers: [marker("a", 20), marker("b", 22), marker("c", 24)],
    }) as string;
    const ys = [
      ...svg.matchAll(/<text x="[\d.]+" y="(\d+)" text-anchor="middle"[^>]*font-weight="600"/g),
    ].map((m) => m[1]);
    expect(ys).toHaveLength(3);
    expect(ys[0]).not.toBe(ys[1]);
    expect(ys[1]).not.toBe(ys[2]);
  });

  test("今日以前の印は今日の位置（軸の左端）に寄せ、本命範囲帯と全体レンジ帯を描ける", () => {
    const svg = renderTimelineSvg({
      title: "t",
      nowMs: T0,
      markers: [marker("超過", -3), marker("先", 10)],
      band: { startMs: T0 + 2 * DAY, endMs: T0 + 8 * DAY },
      overallBand: { startMs: T0 + 1 * DAY, endMs: T0 + 12 * DAY },
    }) as string;
    const xs = circleXs(svg);
    expect(xs[0]).toBe(TIMELINE_MARGIN.left);
    expect(xs[1]).toBeGreaterThan(xs[0]);
    expect(svg.match(/<rect /g)?.length).toBe(2);
  });

  test("band や overallBand の終端が全マーカーより遅い場合でも横軸と帯の終端が切り詰められない", () => {
    // マーカー最大は 55 日後だが、本命バンド・全体レンジの終端は 100 日後
    const svg = renderTimelineSvg({
      title: "バンド拡張",
      nowMs: T0,
      markers: [marker("▼前線", 5), marker("▼大底", 20), marker("★本命", 55)],
      band: { startMs: T0 + 10 * DAY, endMs: T0 + 100 * DAY },
      overallBand: { startMs: T0 + 5 * DAY, endMs: T0 + 100 * DAY },
    }) as string;

    const xs = circleXs(svg);
    const maxMarkerX = Math.max(...xs);
    const rects = [...svg.matchAll(/<rect x="([\d.]+)" y="\d+" width="([\d.]+)"/g)].map((m) => ({
      x: Number(m[1]),
      endX: Number(m[1]) + Number(m[2]),
    }));
    expect(rects).toHaveLength(2);
    // 100 日後の終端は 55 日後のマーカー位置より大幅に右側にあること
    for (const rect of rects) {
      expect(rect.endX).toBeGreaterThan(maxMarkerX + 100);
      expect(rect.endX).toBeLessThanOrEqual(TIMELINE_WIDTH - TIMELINE_MARGIN.right);
    }
    expect(svg).toContain(`viewBox="0 0 ${TIMELINE_WIDTH} ${TIMELINE_HEIGHT}"`);
    // 右端の軸目盛りは 100 日後（2027-02-15）+ 5%余白付近（02/20）まで伸びていること（55日後の 01/01 付近で切れない）
    expect(svg).toContain("02/20");
    expect(svg).not.toContain("01/03");
  });

  test("ラベルは XML エスケープする", () => {
    const svg = renderTimelineSvg({
      title: "a<b",
      nowMs: T0,
      markers: [marker("<script>", 5)],
    }) as string;
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("a&lt;b");
  });
});

describe("Domain: renderDualAxisLineChartSvg", () => {
  test.each([
    ["系列が空", []],
    ["点が 1 つだけ", [{ label: "a", axis: "left" as const, color: "red", points: [point(0, 1)] }]],
    [
      "すべて同じ時刻",
      [
        {
          label: "a",
          axis: "left" as const,
          color: "red",
          points: [point(0, 1), point(0, 2)],
        },
      ],
    ],
  ])("描画できないときは null を返す: %s", (_name, series) => {
    expect(renderDualAxisLineChartSvg({ title: "t", series })).toBeNull();
  });

  test("左右 2 軸それぞれの系列と見出し・目盛り・凡例を正しく描く", () => {
    const svg = renderDualAxisLineChartSvg({
      title: "統合チャート",
      leftAxisLabel: "待ち件数",
      rightAxisLabel: "先頭の遅れ（日）",
      series: [
        {
          label: "実質待ち",
          axis: "left",
          color: "var(--primary)",
          strokeWidth: 2.5,
          points: [point(0, 100), point(1, 80), point(2, 50)],
        },
        {
          label: "累積待ち",
          axis: "left",
          color: "var(--text-muted)",
          strokeDasharray: "4 2",
          points: [point(0, 150), point(1, 130), point(2, 110)],
        },
        {
          label: "優等生の底 先頭の遅れ",
          axis: "right",
          color: "var(--warning)",
          points: [point(0, 30), point(1, 31), point(2, 32)],
        },
        {
          label: "🌱 初回提出者の底 先頭の遅れ",
          axis: "right",
          color: "var(--success)",
          strokeWidth: 3,
          points: [point(1, 35), point(2, 36)],
        },
      ],
    });

    expect(svg).not.toBeNull();
    const str = svg as string;
    expect(str).toContain(`viewBox="0 0 ${DUAL_CHART_WIDTH} ${DUAL_CHART_HEIGHT}"`);
    expect(str).toContain('aria-label="統合チャート"');
    expect(str).toContain("待ち件数");
    expect(str).toContain("先頭の遅れ（日）");
    expect(str).toContain("実質待ち");
    expect(str).toContain("累積待ち");
    expect(str).toContain("優等生の底 先頭の遅れ");
    expect(str).toContain("🌱 初回提出者の底 先頭の遅れ");
    expect(str).toContain('stroke-dasharray="4 2"');
    expect(str).toContain('stroke-width="3"');
    expect(str.match(/<polyline /g)?.length).toBe(4);
  });

  test("タイトルやラベルを XML エスケープする", () => {
    const svg = renderDualAxisLineChartSvg({
      title: "Chart <1>",
      leftAxisLabel: "Left & Right",
      series: [
        {
          label: "A < B",
          axis: "left",
          color: "blue",
          points: [point(0, 1), point(1, 2)],
        },
      ],
    }) as string;
    expect(svg).toContain("Chart &lt;1&gt;");
    expect(svg).toContain("Left &amp; Right");
    expect(svg).toContain("A &lt; B");
  });

  test("右軸系列が 3 本以上でもコンパクト配置で凡例を描画できる", () => {
    const svg = renderDualAxisLineChartSvg({
      title: "3系列チャート",
      series: [
        { label: "実質待ち", axis: "left", color: "blue", points: [point(0, 10), point(1, 9)] },
        {
          label: "優等生の底 更新からの遅れ",
          axis: "right",
          color: "orange",
          points: [point(0, 20), point(1, 21)],
        },
        {
          label: "🌱 初回提出者の底 起票からの経過",
          axis: "right",
          color: "green",
          points: [point(0, 25), point(1, 26)],
        },
        {
          label: "👀 未アサイン前線 起票経過",
          axis: "right",
          color: "#0ea5e9",
          points: [point(0, 18), point(1, 19)],
        },
      ],
    }) as string;

    expect(svg).toContain("優等生の底 更新からの遅れ");
    expect(svg).toContain("🌱 初回提出者の底 起票からの経過");
    expect(svg).toContain("👀 未アサイン前線 起票経過");
    expect(svg.match(/<polyline /g)?.length).toBe(4);
  });

  test("protectRightAxisSpikes 有効時、単発スパイクを上端クランプしつつ実測値・PR 番号をツールチップに保持する", () => {
    const normalDays = [55, 57, 58, 59, 60, 61, 62, 63, 64, 65];
    const rightPoints = [
      ...normalDays.map((d, i) => ({
        x: T0 + i * 24 * HOUR,
        y: d,
        tooltip: `正常底: ${d.toFixed(1)} 日 (PR #${430000 + i})`,
      })),
      {
        x: T0 + 10 * 24 * HOUR,
        y: 149.8,
        tooltip: "正常底: 149.8 日 (PR #401162)",
      },
    ];
    const series = [
      {
        label: "待ち件数",
        axis: "left" as const,
        color: "var(--primary)",
        points: [point(0, 1500), point(240, 1450)],
      },
      {
        label: "マージ正常底",
        axis: "right" as const,
        color: "var(--warning)",
        points: rightPoints,
      },
    ];

    const unprotected = renderDualAxisLineChartSvg({
      title: "スパイク無保護",
      series,
      rightDecimals: 1,
      protectRightAxisSpikes: false,
    }) as string;
    expect(unprotected).not.toContain('data-clamped="true"');
    expect(unprotected).toContain("200.0");

    const protectedSvg = renderDualAxisLineChartSvg({
      title: "スパイク保護あり",
      series,
      rightDecimals: 1,
      protectRightAxisSpikes: true,
    }) as string;
    expect(protectedSvg).toContain('data-has-clamped-points="true"');
    expect(protectedSvg).toContain('data-clamped="true"');
    expect(protectedSvg).toContain("▲ 上端クリップ 1 件（ホバーで実測値）");
    expect(protectedSvg).toContain("149.8 日 (PR #401162) [上限超過]");
    expect(protectedSvg).not.toContain(">200.0<");
  });

  test("protectRightAxisSpikes 有効でも通常レンジや緩やかな高水準推移では誤クランプしない", () => {
    const steadyHighPoints = [110, 112, 114, 116, 118, 120, 122, 124].map((d, i) => ({
      x: T0 + i * 24 * HOUR,
      y: d,
    }));
    const svg = renderDualAxisLineChartSvg({
      title: "高水準推移",
      series: [
        {
          label: "マージ正常底",
          axis: "right",
          color: "var(--warning)",
          points: steadyHighPoints,
        },
      ],
      rightDecimals: 1,
      protectRightAxisSpikes: true,
    }) as string;

    expect(svg).not.toContain('data-has-clamped-points="true"');
    expect(svg).not.toContain('data-clamped="true"');
  });

  test("60 点を超える系列でも透過ヒットエリアのツールチップとクランプ三角マーカーを描画する", () => {
    const manyPoints = Array.from({ length: 70 }, (_, i) => ({
      x: T0 + i * 4 * HOUR,
      y: i === 65 ? 150 : 60 + (i % 5),
      tooltip: i === 65 ? "PR #401162: 150.0 日" : `点 ${i}`,
    }));
    const svg = renderDualAxisLineChartSvg({
      title: "多点数チャート",
      series: [{ label: "正常底", axis: "right", color: "orange", points: manyPoints }],
      rightDecimals: 1,
      protectRightAxisSpikes: true,
    }) as string;

    expect(svg).toContain('fill="transparent"');
    expect(svg).toContain('data-clamped="true"');
    expect(svg).toContain("PR #401162: 150.0 日 [上限超過]");
  });

  test("カスタム tooltip の特殊文字も XML エスケープする", () => {
    const svg = renderDualAxisLineChartSvg({
      title: "エスケープ確認",
      series: [
        {
          label: "系列",
          axis: "left",
          color: "blue",
          points: [
            { x: T0, y: 10, tooltip: 'A < B & "C"' },
            { x: T0 + HOUR, y: 20 },
          ],
        },
      ],
    }) as string;

    expect(svg).toContain("A &lt; B &amp; &quot;C&quot;");
  });
});

describe("Domain: filterSeriesByWindow", () => {
  const DAY = 24 * HOUR;
  const baseSeries = [
    {
      label: "s1",
      axis: "left" as const,
      color: "blue",
      points: [
        { x: T0, y: 100 },
        { x: T0 + 6 * DAY, y: 90 },
        { x: T0 + 13 * DAY, y: 80 },
        { x: T0 + 20 * DAY, y: 70 },
      ],
    },
  ];

  test.each([
    ["7d", 7 * DAY, [80, 70]],
    ["14d", 14 * DAY, [90, 80, 70]],
    ["all", null, [100, 90, 80, 70]],
    ["0ms（無効）", 0, []],
    ["NaN（無効）", Number.NaN, []],
  ])("時間窓 %s で最新時刻基準に正しくフィルタする", (_label, durationMs, expectedYs) => {
    const filtered = filterSeriesByWindow(baseSeries, durationMs);
    expect(filtered[0].points.map((p) => p.y)).toEqual(expectedYs);
  });

  test("CHART_WINDOW_OPTIONS が 7d / 14d / all の 3 期間を定義している", () => {
    expect(CHART_WINDOW_OPTIONS.map((o) => o.key)).toEqual(["7d", "14d", "all"]);
  });
});
