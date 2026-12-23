import { describe, expect, test } from "bun:test";
import { extractMainstreamFrontierSamples } from "../../src/domain/forecast";
import { DAY_MS } from "../../src/domain/formatters";
import {
  FIRST_REVIEW_MAINSTREAM_MODE,
  isFirstTimerFrontierSkewed,
  selectMainstreamFrontier,
} from "../../src/domain/mainstream-cohort";
import type { DepthsSnapshot, FirstReviewFrontier } from "../../src/models/depths";

const base = Date.parse("2026-11-02T00:00:00Z");

const frontier = (offsetMs: number | null, cohortCount = 40): FirstReviewFrontier => ({
  Mode: FIRST_REVIEW_MAINSTREAM_MODE,
  WindowDays: 7,
  CohortCount: cohortCount,
  OpenCount: cohortCount,
  MergedCount: 0,
  MedianCreatedAt: offsetMs === null ? null : new Date(base + offsetMs).toISOString(),
  LagDays: null,
});

describe("初回提出者の前線が偏った場合の代替", () => {
  test.each<[string, FirstReviewFrontier, FirstReviewFrontier | undefined, boolean]>([
    ["差がちょうど 7 日", frontier(7 * DAY_MS), frontier(0), false],
    ["7 日を超える", frontier(7 * DAY_MS + 1), frontier(0), true],
    ["初回提出者の方が古い", frontier(-30 * DAY_MS), frontier(0), false],
    ["全提出者が欠損", frontier(30 * DAY_MS), undefined, false],
    ["全提出者の中央値が欠損", frontier(30 * DAY_MS), frontier(null), false],
    ["全提出者の母数が 4 件", frontier(30 * DAY_MS), frontier(0, 4), false],
    ["全提出者の母数が 5 件", frontier(30 * DAY_MS), frontier(0, 5), true],
  ])("%s", (_name, firstTimer, all, skewed) => {
    const snapshot = { FirstReviewFrontier: firstTimer, AllAuthorsFirstReviewFrontier: all };
    expect(isFirstTimerFrontierSkewed(snapshot)).toBe(skewed);
    expect(selectMainstreamFrontier(snapshot)).toBe(skewed ? all : firstTimer);
  });

  test("履歴サンプルにも代替値を使う", () => {
    const samples = extractMainstreamFrontierSamples([
      {
        Timestamp: "2026-12-22T20:00:00Z",
        DepthsVersion: 10,
        FirstReviewFrontier: frontier(34 * DAY_MS, 109),
        AllAuthorsFirstReviewFrontier: frontier(0, 160),
      } as DepthsSnapshot,
    ]);
    expect(samples[0]).toMatchObject({ createdMs: base, cohortCount: 160 });
  });
});
