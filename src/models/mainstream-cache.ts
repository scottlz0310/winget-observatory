/**
 * 主戦場ライン（直近 7 日間の初回人間介入コホート）の差分取得キャッシュに関する型定義。
 * 外部依存を持たない純粋な型定義のみを提供する。
 */

import type { PrInterventionSummary } from "./depths";

/** mainstream-interventions.jsonl 1 行分のキャッシュエントリ */
export interface MainstreamInterventionCacheEntry {
  /** キャッシュスキーマ世代 */
  SchemaVersion: number;
  /** 介入判定ロジック世代（CURRENT_DEPTHS_VERSION と連動） */
  DepthsVersion: number;
  Number: number;
  State: "OPEN" | "MERGED";
  Title: string;
  Url: string;
  Author?: string;
  AuthorAssociation?: string;
  CommitCount?: number;
  CreatedAt: string;
  UpdatedAt: string;
  MergedAt?: string | null;
  Intervention: PrInterventionSummary;
  /** このキャッシュエントリを保存した時刻（ISO 8601, UTC） */
  CachedAt: string;
}

/** 主戦場ライン収集時のキャッシュ利用実績サマリ */
export interface MainstreamCacheStats {
  fullSync: boolean;
  openReused: number;
  openFetched: number;
  mergedReused: number;
  mergedFetched: number;
  prunedCount: number;
}
