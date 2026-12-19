/**
 * 予想日の履歴の組み立て・パースを行う純粋関数群。
 * 外部 I/O を行わず、src/models の型定義と同一ドメイン内のモジュールだけに依存する。
 */

import type { ForecastBandSnapshot } from "../models/forecast-band";
import type { ForecastComparison } from "../models/forecast-comparison";
import type {
  ForecastBandRecord,
  ForecastHistoryLine,
  ForecastOutcomeRecord,
  ForecastRecord,
} from "../models/forecast-history";

function toIsoOrNull(ms: number | undefined | null): string | null {
  return ms !== undefined && ms !== null && Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * 統合処理バンドスナップショットを、forecast-history.jsonl 保存用の表現へ変換する。
 * すべてのバンド区分が欠損している場合は undefined を返す。
 */
export function toForecastBandRecord(band: ForecastBandSnapshot): ForecastBandRecord | undefined {
  if (!band.front && !band.mainstream && !band.bottom) {
    return undefined;
  }
  return {
    FrontDate: toIsoOrNull(band.front?.dateMs),
    MainstreamStartDate: toIsoOrNull(band.mainstream?.range.startMs),
    MainstreamEndDate: toIsoOrNull(band.mainstream?.range.endMs),
    MainstreamMedianDate: toIsoOrNull(band.mainstream?.medianDateMs),
    BottomDate: toIsoOrNull(band.bottom?.dateMs),
    OverallStartDate: toIsoOrNull(band.overallRange?.startMs),
    OverallEndDate: toIsoOrNull(band.overallRange?.endMs),
  };
}

/**
 * 比較結果と処理バンド結果を、履歴に追記する 1 件の記録にする。
 * 予想日も処理バンドも 1 件も無い観測は記録する意味が無いため null を返す。
 */
export function toForecastRecord(
  comparison: ForecastComparison,
  meta: { repository: string; targetPr: number; timestamp: string },
  band?: ForecastBandSnapshot,
): ForecastRecord | null {
  const estimates = comparison.hypotheses.flatMap((h) =>
    h.estimates.map((e) => ({
      Key: e.key,
      Hypothesis: h.id,
      Date: new Date(e.dateMs).toISOString(),
      EtaDays: e.etaDays,
      Primary: e.primary,
    })),
  );
  const bandRecord = band ? toForecastBandRecord(band) : undefined;
  if (estimates.length === 0 && !bandRecord) return null;
  return {
    Type: "forecast",
    Timestamp: meta.timestamp,
    Repository: meta.repository,
    TargetPr: meta.targetPr,
    Estimates: estimates,
    ...(bandRecord ? { Band: bandRecord } : {}),
  };
}

/**
 * forecast-history.jsonl（1 行 1 JSON、先頭に BOM があり得る）をパースする。
 * 壊れた行や不明な種別は握りつぶさず、行番号付きで例外にする。
 */
export function parseForecastHistory(text: string): ForecastHistoryLine[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const result: ForecastHistoryLine[] = [];
  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`予想履歴 ${index + 1} 行目のパースに失敗しました: ${msg}`, { cause: err });
    }
    const type = (parsed as { Type?: unknown } | null)?.Type;
    if (type !== "forecast" && type !== "outcome") {
      throw new Error(`予想履歴 ${index + 1} 行目の種別が不正です: ${String(type)}`);
    }
    result.push(parsed as ForecastHistoryLine);
  }
  return result;
}

/** 同じ基準 PR の同じ観測時刻の予想が、すでに記録されているか */
export function hasForecastRecord(
  history: ForecastHistoryLine[],
  repository: string,
  targetPr: number,
  timestamp: string,
): boolean {
  return history.some(
    (line) =>
      line.Type === "forecast" &&
      line.Repository === repository &&
      line.TargetPr === targetPr &&
      line.Timestamp === timestamp,
  );
}

/** 基準 PR のマージ結果が、すでに記録されているか */
export function findOutcome(
  history: ForecastHistoryLine[],
  repository: string,
  targetPr: number,
): ForecastOutcomeRecord | undefined {
  return history.find(
    (line): line is ForecastOutcomeRecord =>
      line.Type === "outcome" && line.Repository === repository && line.TargetPr === targetPr,
  );
}
