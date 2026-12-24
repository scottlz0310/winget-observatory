import { describe, expect, test } from "bun:test";
import {
  classifySearchOmissions,
  formatSearchCrossCheckWarning,
  isHealthyListedPr,
  type ListedOpenPr,
} from "../../src/domain/search-cross-check";

const HEALTHY_LABELS = ["New-Package", "Validation-Completed"];
const SEARCHED_AT = new Date("2026-12-25T12:00:00Z");

function listed(number: number, createdAt: string, overrides: Partial<ListedOpenPr> = {}) {
  return {
    number,
    url: `https://example.test/pull/${number}`,
    createdAt,
    updatedAt: "2026-12-01T00:00:00Z",
    isDraft: false,
    labels: HEALTHY_LABELS,
    ...overrides,
  };
}

describe("isHealthyListedPr", () => {
  test.each([
    ["健康", {}, true],
    ["Draft", { isDraft: true }, false],
    ["New-Package なし", { labels: ["Validation-Completed"] }, false],
    ["阻害ラベルあり", { labels: [...HEALTHY_LABELS, "Needs-CLA"] }, false],
  ])("%s", (_name, overrides, expected) => {
    expect(isHealthyListedPr(listed(1, "2026-12-01T00:00:00Z", overrides))).toBe(expected);
  });
});

describe("classifySearchOmissions", () => {
  const searched = [
    { Number: 2, CreatedAt: "2026-10-02T00:00:00Z" },
    { Number: 4, CreatedAt: "2026-10-04T00:00:00Z" },
  ];

  test.each([
    ["先頭の欠落", listed(1, "2026-10-01T00:00:00Z"), 2, [1], []],
    ["途中の欠落", listed(3, "2026-10-03T00:00:00Z"), 2, [3], []],
    ["検索に出ている PR", listed(2, "2026-10-02T00:00:00Z"), 2, [], []],
    ["末尾より新しい PR は対象外", listed(5, "2026-10-05T00:00:00Z"), 2, [], []],
    ["末尾と同時刻の PR は対象外", listed(5, "2026-10-04T00:00:00Z"), 2, [], []],
    ["底が limit 未満なら末尾より新しくても欠落", listed(5, "2026-10-05T00:00:00Z"), 3, [5], []],
    [
      "30 分ちょうど前の更新は欠落",
      listed(1, "2026-10-01T00:00:00Z", { updatedAt: "2026-12-25T11:30:00Z" }),
      2,
      [1],
      [],
    ],
    [
      "30 分以内の更新は反映待ち",
      listed(1, "2026-10-01T00:00:00Z", { updatedAt: "2026-12-25T11:30:01Z" }),
      2,
      [],
      [1],
    ],
  ])("%s", (_name, pr, limit, missing, recent) => {
    const result = classifySearchOmissions({
      listedHealthy: [pr],
      searched,
      limit,
      searchedAt: SEARCHED_AT,
      truncated: false,
    });
    expect(result.Status).toBe("complete");
    expect(result.CheckedCount).toBe(1);
    expect(result.Missing.map((item) => item.Number)).toEqual(missing);
    expect(result.RecentlyUpdated.map((item) => item.Number)).toEqual(recent);
  });
});

test.each([
  ["欠落なし", "complete", [], null],
  ["欠落あり", "complete", [1, 3], "検索に出ない健康な PR が 2 件あります: #1, #3"],
  [
    "打ち切り",
    "truncated",
    [],
    "検索の欠落確認は走査上限で打ち切りました（健康な PR 5 件まで確認）",
  ],
] as const)("formatSearchCrossCheckWarning: %s", (_name, status, numbers, expected) => {
  const missing = numbers.map((n) => ({
    Number: n,
    Url: "",
    CreatedAt: "2026-10-01T00:00:00Z",
    UpdatedAt: "2026-10-01T00:00:00Z",
  }));
  expect(
    formatSearchCrossCheckWarning({
      Status: status,
      CheckedCount: 5,
      Missing: missing,
      RecentlyUpdated: [],
    }),
  ).toBe(expected);
});
