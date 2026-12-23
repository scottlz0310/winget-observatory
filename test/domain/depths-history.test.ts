import { describe, expect, test } from "bun:test";
import { resolveMonthlyHistoryTargets } from "../../scripts/sync-dropbox";
import {
  expectedMonthlyHistoryNames,
  monthlyHistoryName,
  selectDepthsHistoryNames,
} from "../../src/domain/depths-history";

describe("キュー境界履歴の月次分割", () => {
  test.each([
    ["depths-history.jsonl", "2026-12-31T23:59:59Z", "depths-history-2026-12.jsonl"],
    ["depths-history.jsonl", "2027-01-01T00:00:00Z", "depths-history-2027-01.jsonl"],
    ["hist", "2027-01-01T00:00:00Z", "hist-2027-01"],
  ])("%s を %s に追記する先は %s", (base, timestamp, expected) => {
    expect(monthlyHistoryName(base, timestamp)).toBe(expected);
  });

  test("分割前のファイル、月次ファイルの古い順に読み、無関係なファイルは除く", () => {
    expect(
      selectDepthsHistoryNames([
        "depths-history-2027-01.jsonl",
        "forecast-history.jsonl",
        "depths-history.jsonl",
        "depths-history-2027-13.jsonl",
        "depths-history-2026-12.jsonl",
      ]),
    ).toEqual([
      "depths-history.jsonl",
      "depths-history-2026-12.jsonl",
      "depths-history-2027-01.jsonl",
    ]);
  });

  test("分割開始月から今月までを年をまたいで列挙する", () => {
    expect(expectedMonthlyHistoryNames(new Date("2027-02-01T00:00:00Z"))).toEqual([
      "depths-history-2026-12.jsonl",
      "depths-history-2027-01.jsonl",
      "depths-history-2027-02.jsonl",
    ]);
  });

  const localFiles = ["depths-history-2027-01.jsonl", "depths-history-2026-12.jsonl"];
  const now = new Date("2027-01-15T00:00:00Z");

  test.each<["observe" | "all" | "feedback", "upload" | "download", string[]]>([
    ["observe", "upload", ["depths-history-2027-01.jsonl"]],
    ["all", "download", ["depths-history-2026-12.jsonl", "depths-history-2027-01.jsonl"]],
    ["feedback", "download", []],
  ])("同期対象: scope=%s direction=%s", (scope, direction, expected) => {
    expect(resolveMonthlyHistoryTargets({ scope, direction, localFiles, now })).toEqual(expected);
  });
});
