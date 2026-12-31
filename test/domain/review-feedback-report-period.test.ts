import { describe, expect, test } from "bun:test";
import {
  formatReviewFeedbackMarkdown,
  isWithinReportPeriod,
  restrictToCommentPeriod,
  summarizeMergeDurations,
  summarizeReviewFeedback,
} from "../../src/domain/review-feedback-report";
import type {
  ReviewFeedbackCorpusEntry,
  ReviewFeedbackRecord,
} from "../../src/models/review-feedback";

const entry = (overrides: Record<string, unknown>) =>
  ({
    entryType: "no-feedback",
    skipReason: "no-rejection-trigger",
    state: "MERGED",
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    mergedAt: "2026-09-11T00:00:00Z",
    feedbackItems: [],
    ...overrides,
  }) as unknown as ReviewFeedbackCorpusEntry;

describe("レポートの集計期間", () => {
  const period = { since: "2026-09-11", until: "2026-09-20" };

  test.each<[string, Record<string, unknown>, boolean]>([
    ["開始日の 0 時", { mergedAt: "2026-09-11T00:00:00Z" }, true],
    ["開始日の前日末", { mergedAt: "2026-09-10T23:59:59Z" }, false],
    ["終了日の末尾", { mergedAt: "2026-09-20T23:59:59Z" }, true],
    ["終了日の翌日", { mergedAt: "2026-09-21T00:00:00Z" }, false],
    ["CLOSED は updatedAt", { state: "CLOSED", updatedAt: "2026-09-15T00:00:00Z" }, true],
    ["CLOSED は起票日を使わない", { state: "CLOSED", createdAt: "2026-09-15T00:00:00Z" }, false],
    ["壊れた日時は対象外", { mergedAt: "invalid" }, false],
    ["空の日時は対象外", { state: "CLOSED", updatedAt: "" }, false],
  ])("%s", (_name, overrides, expected) => {
    expect(isWithinReportPeriod(entry(overrides), period)).toBe(expected);
  });

  test.each([
    [{ since: "2026-09-11" }, true],
    [{ until: "2026-09-10" }, false],
  ])("片側だけの指定: %j", (partial, expected) => {
    expect(isWithinReportPeriod(entry({}), partial)).toBe(expected);
  });
});

describe("コメントの投稿日による絞り込み", () => {
  const at = (createdAt: string, body = "Please add PrivacyUrl") => ({ createdAt, body });
  const record = (feedbackItems: unknown[], authorReplies: unknown[] = []) =>
    entry({
      entryType: "feedback",
      feedbackItems,
      authorReplies,
    }) as unknown as ReviewFeedbackRecord;
  const period = { since: "2026-12-13", until: "2026-12-31" };

  test.each([
    ["開始日の 0 時", "2026-12-13T00:00:00Z", true],
    ["開始日の前日末", "2026-12-12T23:59:59Z", false],
    ["終了日の末尾", "2026-12-31T23:59:59Z", true],
    ["壊れた日時は対象外", "invalid", false],
  ])("%s", (_name, createdAt, expected) => {
    expect(restrictToCommentPeriod(record([at(createdAt)]), period) !== null).toBe(expected);
  });

  test("期間外の指摘と返信を、分類と深刻度の判定に使わない", () => {
    const advisory = "No blocking issues were found. Consider adding PrivacyUrl.";
    const result = restrictToCommentPeriod(
      record(
        [
          at("2026-10-01T00:00:00Z", "VCRUNTIME140.dll fails to start"),
          at("2026-12-20T00:00:00Z", advisory),
        ],
        [at("2026-10-02T00:00:00Z", "Fixed the vcredist dependency")],
      ),
      period,
    );
    expect(result?.categories).toEqual(["privacy-policy"]);
    expect(result?.hasBlockingFeedback).toBe(false);
    expect(result?.authorReplies).toEqual([]);
  });
});

describe("差し戻しの有無別の起票→マージ中央値", () => {
  const merged = (days: number, overrides: Record<string, unknown> = {}) =>
    entry({
      mergedAt: new Date(Date.parse("2026-09-01T00:00:00Z") + days * 86_400_000).toISOString(),
      ...overrides,
    });

  test("区分ごとに集計し、対象外のエントリを除く", () => {
    const rows = summarizeMergeDurations([
      merged(10),
      merged(20, { skipReason: "noise-only-feedback" }),
      merged(99, { skipReason: "not-new-package-title" }),
      merged(99, { state: "CLOSED" }),
      merged(30, { entryType: "feedback", hasBlockingFeedback: true }),
      merged(50, { entryType: "feedback", hasBlockingFeedback: false }),
    ]);
    expect(rows).toEqual([
      { group: "no-feedback", count: 2, medianDays: 15 },
      { group: "feedback", count: 2, medianDays: 40 },
      { group: "blocking", count: 1, medianDays: 30 },
      { group: "non-blocking", count: 1, medianDays: 50 },
    ]);
  });

  test("期間と中央値の表をレポートに出力し、0 件は欠測にする", () => {
    const summary = summarizeReviewFeedback({
      repository: "microsoft/winget-pkgs",
      records: [],
      generatedAt: "2026-12-01T00:00:00Z",
      period: { since: "2026-09-01" },
      mergeDurations: summarizeMergeDurations([merged(10)]),
    });
    const markdown = formatReviewFeedbackMarkdown({ summary, records: [] });
    expect(markdown).toContain("対象期間（UTC）: 2026-09-01 〜 指定なし");
    expect(markdown).toContain("| 差し戻しなし（定型運用ノイズのみ含む） | 1 | 10.0 |");
    expect(markdown).toContain("| 差し戻しあり全体 | 0 | — |");
  });
});
