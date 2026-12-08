/**
 * 主戦場ライン（初回人間介入コホート）差分取得キャッシュの純粋ドメインロジック。
 * 外部 I/O を行わず、src/models と同一ドメイン内のモジュールのみに依存する。
 */

import type { MainstreamInterventionCacheEntry } from "../models/mainstream-cache";
import { DAY_MS } from "./formatters";

/** 現行キャッシュスキーマ世代 */
export const CURRENT_MAINSTREAM_CACHE_SCHEMA_VERSION = 1;

/** 既定のキャッシュ保持日数（7 日窓の 2 倍） */
export const DEFAULT_MAINSTREAM_CACHE_RETENTION_DAYS = 14;

/**
 * JSONL 文字列からキャッシュエントリ一覧をパースする。
 * 不正行はスキップし、有効な構造の行のみ返す。
 */
export function parseMainstreamCache(content: string): MainstreamInterventionCacheEntry[] {
  const entries: MainstreamInterventionCacheEntry[] = [];
  for (const rawLine of content.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as Partial<MainstreamInterventionCacheEntry> | null;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        typeof parsed.SchemaVersion !== "number" ||
        typeof parsed.DepthsVersion !== "number" ||
        typeof parsed.Number !== "number" ||
        !Number.isInteger(parsed.Number) ||
        parsed.Number <= 0 ||
        (parsed.State !== "OPEN" && parsed.State !== "MERGED") ||
        typeof parsed.CreatedAt !== "string" ||
        typeof parsed.UpdatedAt !== "string" ||
        !parsed.Intervention ||
        typeof parsed.Intervention !== "object"
      ) {
        continue;
      }
      entries.push(parsed as MainstreamInterventionCacheEntry);
    } catch {
      // 壊れた行は無視して残りの行を読み込む（次回保存時に正規化される）
    }
  }
  return entries;
}

/**
 * キャッシュエントリ一覧を PR 番号昇順の JSONL 文字列にシリアライズする。
 */
export function serializeMainstreamCache(
  entries: readonly MainstreamInterventionCacheEntry[],
): string {
  const sorted = [...entries].sort((a, b) => a.Number - b.Number);
  if (sorted.length === 0) return "";
  return `${sorted.map((e) => JSON.stringify(e)).join("\n")}\n`;
}

/**
 * キャッシュエントリ一覧を PR 番号でインデックス化する（重複時は後勝ち）。
 */
export function indexMainstreamCache(
  entries: readonly MainstreamInterventionCacheEntry[],
): Map<number, MainstreamInterventionCacheEntry> {
  const map = new Map<number, MainstreamInterventionCacheEntry>();
  for (const entry of entries) {
    map.set(entry.Number, entry);
  }
  return map;
}

/**
 * キャッシュエントリを GraphQL 詳細再取得なしで安全に再利用できるか判定する。
 * - スキーマ世代・介入判定世代（DepthsVersion）・PR 状態（OPEN / MERGED）が完全一致
 * - Search API から得た最新の updatedAt が存在し、キャッシュ保存時の UpdatedAt と完全一致
 */
export function canReuseMainstreamCacheEntry(
  entry: MainstreamInterventionCacheEntry | undefined,
  params: {
    expectedState: "OPEN" | "MERGED";
    currentUpdatedAt: string | null | undefined;
    depthsVersion: number;
  },
): entry is MainstreamInterventionCacheEntry {
  if (!entry) return false;
  if (entry.SchemaVersion !== CURRENT_MAINSTREAM_CACHE_SCHEMA_VERSION) return false;
  if (entry.DepthsVersion !== params.depthsVersion) return false;
  if (entry.State !== params.expectedState) return false;
  if (!params.currentUpdatedAt || entry.UpdatedAt !== params.currentUpdatedAt) return false;
  return true;
}

/**
 * 保持期間を超過した古いキャッシュエントリを削除する。
 * 今回の走査対象（activeNumbers）に含まれるエントリは削除しない。
 */
export function pruneMainstreamCache(
  entries: readonly MainstreamInterventionCacheEntry[],
  params: {
    now: Date;
    retentionDays?: number;
    activeNumbers?: ReadonlySet<number>;
  },
): {
  entries: MainstreamInterventionCacheEntry[];
  removedCount: number;
} {
  const retentionDays = params.retentionDays ?? DEFAULT_MAINSTREAM_CACHE_RETENTION_DAYS;
  const cutoffMs = params.now.getTime() - retentionDays * DAY_MS;
  const kept: MainstreamInterventionCacheEntry[] = [];
  let removedCount = 0;

  for (const entry of entries) {
    if (params.activeNumbers?.has(entry.Number)) {
      kept.push(entry);
      continue;
    }
    const updatedMs = Date.parse(entry.UpdatedAt);
    const cachedMs = Date.parse(entry.CachedAt);
    const refMs = Number.isFinite(updatedMs) ? updatedMs : cachedMs;
    if (!Number.isFinite(refMs) || refMs < cutoffMs) {
      removedCount++;
      continue;
    }
    kept.push(entry);
  }

  return { entries: kept, removedCount };
}
