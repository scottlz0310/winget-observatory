import type { SearchCrossCheck, SearchCrossCheckItem } from "../models/depths";
import { isEligibleLabels } from "./labels";

/**
 * 検索索引への反映遅れとみなす猶予。
 * ラベル付与やコメントの直後は検索に出ないことがあるため、この時間内に更新された PR は欠落と数えない
 */
export const SEARCH_INDEX_LAG_MS = 30 * 60 * 1000;

/** 検索を使わずに取得したオープン PR */
export interface ListedOpenPr {
  number: number;
  url: string;
  createdAt: string;
  updatedAt: string;
  isDraft: boolean;
  labels: string[];
}

export function isHealthyListedPr(pr: ListedOpenPr): boolean {
  return !pr.isDraft && isEligibleLabels(pr.labels);
}

/**
 * 検索を使わない一覧の健康な PR（起票の古い順）のうち、検索で得た底に無いものを分類する。
 * 底が limit 件で埋まっているときは、末尾より新しい PR が無いのは正常なので対象にしない。
 */
export function classifySearchOmissions(params: {
  listedHealthy: readonly ListedOpenPr[];
  searched: ReadonlyArray<{ Number: number; CreatedAt: string }>;
  limit: number;
  /** 検索を始めた時刻 */
  searchedAt: Date;
  /** 一覧の走査が上限で打ち切られた場合 true */
  truncated: boolean;
}): SearchCrossCheck {
  const { listedHealthy, searched, limit, searchedAt, truncated } = params;
  const searchedNumbers = new Set(searched.map((row) => row.Number));
  const last = searched.length >= limit ? searched.at(-1) : undefined;
  const horizonMs = last ? Date.parse(last.CreatedAt) : Number.POSITIVE_INFINITY;
  const settledBeforeMs = searchedAt.getTime() - SEARCH_INDEX_LAG_MS;

  const missing: SearchCrossCheckItem[] = [];
  const recentlyUpdated: SearchCrossCheckItem[] = [];
  for (const pr of listedHealthy) {
    if (searchedNumbers.has(pr.number) || Date.parse(pr.createdAt) >= horizonMs) {
      continue;
    }
    const target = Date.parse(pr.updatedAt) > settledBeforeMs ? recentlyUpdated : missing;
    target.push({
      Number: pr.number,
      Url: pr.url,
      CreatedAt: pr.createdAt,
      UpdatedAt: pr.updatedAt,
    });
  }

  return {
    Status: truncated ? "truncated" : "complete",
    CheckedCount: listedHealthy.length,
    Missing: missing,
    RecentlyUpdated: recentlyUpdated,
  };
}

/** 観測ログへ出す警告文。知らせることが無ければ null */
export function formatSearchCrossCheckWarning(result: SearchCrossCheck): string | null {
  const parts: string[] = [];
  if (result.Missing.length > 0) {
    const numbers = result.Missing.map((item) => `#${item.Number}`).join(", ");
    parts.push(`検索に出ない健康な PR が ${result.Missing.length} 件あります: ${numbers}`);
  }
  if (result.Status === "truncated") {
    parts.push(
      `検索の欠落確認は走査上限で打ち切りました（健康な PR ${result.CheckedCount} 件まで確認）`,
    );
  }
  return parts.length > 0 ? parts.join(" / ") : null;
}
