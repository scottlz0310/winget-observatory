import { describe, expect, test } from "bun:test";
import {
  type BackfillPr,
  isCohortCandidateAt,
  isFirstTimerAt,
  isHealthyAt,
  isOpenAt,
  measureBackfillError,
  truncateInterventionInput,
} from "../../src/domain/frontier-backfill";
import type { DepthsSnapshot } from "../../src/models/depths";

const at = Date.parse("2026-11-10T00:00:00Z");
const pr: BackfillPr = {
  number: 10,
  title: "t",
  url: "u",
  createdAt: "2026-11-01T00:00:00Z",
  mergedAt: null,
  isDraft: false,
  author: "alice",
  authorAssociation: "NONE",
  timelineTotal: 10,
  stateEvents: [],
};
const closed = (createdAt: string) => ({ __typename: "ClosedEvent" as const, createdAt });
const reopened = (createdAt: string) => ({ __typename: "ReopenedEvent" as const, createdAt });
const labeled = (name: string, date: string) => ({
  event: "labeled",
  created_at: date,
  label: { name },
});
const ready = [
  labeled("New-Package", "2026-11-01T00:00:00Z"),
  labeled("Validation-Completed", "2026-11-02T00:00:00Z"),
];

describe("過去時点の復元", () => {
  test.each([
    ["オープン中", {}, true],
    ["T より後に起票", { createdAt: "2026-11-11T00:00:00Z" }, false],
    ["T より前に未マージでクローズ", { stateEvents: [closed("2026-11-09T00:00:00Z")] }, false],
    [
      "窓内にマージ",
      { stateEvents: [closed("2026-11-09T00:00:00Z")], mergedAt: "2026-11-09T00:00:00Z" },
      true,
    ],
    ["T より後にクローズ", { stateEvents: [closed("2026-11-11T00:00:00Z")] }, true],
    [
      "T の時点ではクローズ中で、後から reopen",
      { stateEvents: [closed("2026-11-05T00:00:00Z"), reopened("2026-11-20T00:00:00Z")] },
      false,
    ],
    [
      "T より前に reopen 済み",
      { stateEvents: [closed("2026-11-03T00:00:00Z"), reopened("2026-11-05T00:00:00Z")] },
      true,
    ],
  ])("主戦場ラインの対象: %s", (_name, patch, expected) => {
    expect(isCohortCandidateAt({ ...pr, ...patch }, at)).toBe(expected);
  });

  // マージの 1 秒後に ClosedEvent が記録される実データがある
  test.each([
    ["マージの直前", "2026-11-09T11:59:59Z", true, true],
    ["マージと同時刻（ClosedEvent の前）", "2026-11-09T12:00:00Z", false, true],
    ["主戦場ラインの窓の外", "2026-11-20T00:00:00Z", false, false],
  ])("ClosedEvent が遅れるマージ: %s", (_name, time, open, candidate) => {
    const merged = {
      ...pr,
      mergedAt: "2026-11-09T12:00:00Z",
      stateEvents: [closed("2026-11-09T12:00:01Z")],
    };
    expect(isOpenAt(merged, Date.parse(time))).toBe(open);
    expect(isCohortCandidateAt(merged, Date.parse(time))).toBe(candidate);
  });

  test.each([
    ["必須ラベルが揃っている", ready, true],
    [
      "T より後に付いた阻害ラベルは無視",
      [...ready, labeled("Needs-CLA", "2026-11-11T00:00:00Z")],
      true,
    ],
    ["T 以前の阻害ラベル", [...ready, labeled("Needs-CLA", "2026-11-05T00:00:00Z")], false],
    [
      "検証完了が T より後",
      [ready[0], labeled("Validation-Completed", "2026-11-11T00:00:00Z")],
      false,
    ],
  ])("健康判定: %s", (_name, events, expected) => {
    expect(isHealthyAt(pr, events, at)).toBe(expected);
  });

  const readyAt = (created_at: string) => [
    { event: "labeled", created_at, label: { name: "New-Package" } },
    { event: "labeled", created_at, label: { name: "Validation-Completed" } },
  ];
  const later = { event: "labeled", created_at: "2026-11-11T00:00:00Z", label: { name: "x" } };

  test.each([
    ["上限以内は最後のイベントより後も判定する", 10000, readyAt("2026-11-02T00:00:00Z"), true],
    ["上限超は最後のイベントより後を判定しない", 10001, readyAt("2026-11-02T00:00:00Z"), false],
    [
      "上限超でも後にイベントがあれば判定する",
      10001,
      [...readyAt("2026-11-02T00:00:00Z"), later],
      true,
    ],
    ["上限超でも最後のイベントの時刻は判定する", 10001, readyAt("2026-11-10T00:00:00Z"), true],
    ["上限超でイベントが読めなければ判定しない", 10001, [], false],
    [
      "上限超では後の Draft 変更があっても判定しない",
      10001,
      [
        ...readyAt("2026-11-02T00:00:00Z"),
        { event: "converted_to_draft", created_at: "2026-11-11T00:00:00Z" },
      ],
      false,
    ],
  ])("巨大な timeline の健康判定: %s", (_name, timelineTotal, events, expected) => {
    expect(isHealthyAt({ ...pr, timelineTotal }, events, at)).toBe(expected);
  });

  test.each([
    ["実績なし", { total: 0, merges: [] }, true],
    [
      "T より後のマージだけ",
      { total: 1, merges: [{ number: 11, mergedAt: "2026-11-20T00:00:00Z" }] },
      true,
    ],
    [
      "T より前に別の PR をマージ",
      { total: 1, merges: [{ number: 9, mergedAt: "2026-11-01T00:00:00Z" }] },
      false,
    ],
    ["取得しきれない多数のマージ", { total: 101, merges: [] }, false],
  ])("初回提出者判定: %s", (_name, history, expected) => {
    expect(isFirstTimerAt(pr, history, at)).toBe(expected);
  });

  test("T より後のレビュー・コメント・編集は無かったことにする", () => {
    const result = truncateInterventionInput(
      {
        reviews: [{ submittedAt: "2026-11-11T00:00:00Z" }],
        comments: [
          { createdAt: "2026-11-05T00:00:00Z", lastEditedAt: "2026-11-12T00:00:00Z" },
          { createdAt: "2026-11-11T00:00:00Z" },
        ],
      },
      at,
    );
    expect(result.reviews).toEqual([]);
    expect(result.comments).toEqual([
      { createdAt: "2026-11-05T00:00:00Z", lastEditedAt: null, editor: null },
    ] as never);
  });

  test("実測がある時刻だけで誤差を集計する", () => {
    const snapshot = (timestamp: string, createdAt: string) =>
      ({
        DepthsVersion: 11,
        Timestamp: timestamp,
        HealthyBottom: [{ Number: 1, CreatedAt: createdAt }],
      }) as unknown as DepthsSnapshot;
    const healthy = measureBackfillError(
      [snapshot("2026-11-10T00:00:00Z", "2026-11-01T00:00:00Z")],
      [
        snapshot("2026-11-10T00:00:00Z", "2026-11-03T00:00:00Z"),
        snapshot("2026-11-11T00:00:00Z", "2026-11-03T00:00:00Z"),
      ],
    ).find((e) => e.series === "健康的大底");
    expect(healthy).toEqual({ series: "健康的大底", count: 1, medianDays: 2, maxDays: 2 });
  });
});
