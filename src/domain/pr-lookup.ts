/**
 * 任意 PR 照会（#141）の入力パース・健康状態判定・着地目安算出を担う純粋ドメインロジック。
 * 外部 I/O を行わず、ブラウザ側クライアントスクリプトと Node/Bun 側テストの双方で同じ仕様を共有する。
 */

import type { PipelineFrontMetrics } from "../models/progress";
import type { QueueAnchorKind, QueueDistribution } from "../models/queue-distribution";
import { DAY_MS, formatJstDate, round1 } from "./formatters";
import {
  AZURE_PIPELINE_PASSED_LABEL,
  classifyPrLane,
  isBlockedLabel,
  type PrLane,
  VALIDATION_COMPLETED_LABEL,
} from "./labels";

export const DEFAULT_LOOKUP_REPO = "microsoft/winget-pkgs";

/**
 * ユーザー入力（数字のみ / `#123` / `owner/repo#123` / GitHub PR フル URL・サブパス・アンカー付き）から
 * 正の整数 PR 番号を抽出する。想定リポジトリと一致しない URL や不正入力は null を返す。
 */
export function parsePrInput(
  raw: string,
  expectedRepo: string = DEFAULT_LOOKUP_REPO,
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const plainMatch = trimmed.match(/^#?(\d+)$/);
  if (plainMatch) {
    const num = Number.parseInt(plainMatch[1], 10);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }

  const normalizedExpected = expectedRepo.toLowerCase();

  const repoHashMatch = trimmed.match(/^([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)#(\d+)$/);
  if (repoHashMatch) {
    if (repoHashMatch[1].toLowerCase() !== normalizedExpected) return null;
    const num = Number.parseInt(repoHashMatch[2], 10);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }

  const urlMatch = trimmed.match(
    /^https?:\/\/github\.com\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i,
  );
  if (urlMatch) {
    if (urlMatch[1].toLowerCase() !== normalizedExpected) return null;
    const num = Number.parseInt(urlMatch[2], 10);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }

  return null;
}

export interface LookupPrData {
  number: number;
  title: string;
  htmlUrl: string;
  state: "open" | "closed";
  draft: boolean;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  labels: string[];
}

export type PrHealthStatus =
  "open-healthy" | "open-pending" | "open-needs-action" | "merged" | "closed";

export interface PrHealthEvaluation {
  lane: PrLane;
  status: PrHealthStatus;
  missingLabels: string[];
  blockingLabels: string[];
  isDraft: boolean;
  hasValidationCompleted: boolean;
  hasAzurePipelinePassed: boolean;
  elapsedDays: number | null;
  elapsedHours: number | null;
  finalDurationDays: number | null;
}

const HOUR_MS = 3_600_000;

/**
 * 照会した PR のレーンと状態（Open 健康 / Open 検証待機中 / Open 要対応 / Merged / Closed）を判定する。
 * タイトル文字列には依存せず、ラベル（`Validation-Completed` を SSoT とし `Azure-Pipeline-Passed` は補足扱い）で判定する。
 */
export function evaluatePrHealth(pr: LookupPrData, nowMs: number): PrHealthEvaluation {
  const createdMs = Date.parse(pr.createdAt);
  const hasCreated = Number.isFinite(createdMs);
  const labelSet = new Set(pr.labels);
  const lane = classifyPrLane(labelSet);
  const hasValidationCompleted = labelSet.has(VALIDATION_COMPLETED_LABEL);
  const hasAzurePipelinePassed = labelSet.has(AZURE_PIPELINE_PASSED_LABEL);

  if (pr.mergedAt) {
    const mergedMs = Date.parse(pr.mergedAt);
    const finalDurationDays =
      hasCreated && Number.isFinite(mergedMs)
        ? Math.max(0, round1((mergedMs - createdMs) / DAY_MS))
        : null;
    return {
      lane,
      status: "merged",
      missingLabels: [],
      blockingLabels: [],
      isDraft: pr.draft,
      hasValidationCompleted,
      hasAzurePipelinePassed,
      elapsedDays: null,
      elapsedHours: null,
      finalDurationDays,
    };
  }

  if (pr.state === "closed") {
    const closedMs = pr.closedAt ? Date.parse(pr.closedAt) : null;
    const finalDurationDays =
      hasCreated && closedMs !== null && Number.isFinite(closedMs)
        ? Math.max(0, round1((closedMs - createdMs) / DAY_MS))
        : null;
    return {
      lane,
      status: "closed",
      missingLabels: [],
      blockingLabels: [],
      isDraft: pr.draft,
      hasValidationCompleted,
      hasAzurePipelinePassed,
      elapsedDays: null,
      elapsedHours: null,
      finalDurationDays,
    };
  }

  const blockingLabels = pr.labels.filter((l) => isBlockedLabel(l));
  const missingLabels =
    lane !== "pending" && !hasValidationCompleted ? [VALIDATION_COMPLETED_LABEL] : [];
  const elapsedMs = hasCreated ? Math.max(0, nowMs - createdMs) : null;
  const elapsedDays = elapsedMs !== null ? round1(elapsedMs / DAY_MS) : null;
  const elapsedHours = elapsedMs !== null ? round1(elapsedMs / HOUR_MS) : null;

  let status: PrHealthStatus;
  if (pr.draft || blockingLabels.length > 0) {
    status = "open-needs-action";
  } else if (lane === "pending" || !hasValidationCompleted) {
    status = "open-pending";
  } else {
    status = "open-healthy";
  }

  return {
    lane,
    status,
    missingLabels,
    blockingLabels,
    isDraft: pr.draft,
    hasValidationCompleted,
    hasAzurePipelinePassed,
    elapsedDays,
    elapsedHours,
    finalDurationDays: null,
  };
}

/** HTML に埋め込む配信済み統計コンテキスト（クライアント側着地目安算出の入力） */
export interface ObservatoryLookupContext {
  repo: string;
  observedAtIso: string | null;
  frontNumber: number | null;
  frontCreatedAtIso: string | null;
  smoothedFrontMs: number | null;
  mainstreamMedianCreatedAtIso: string | null;
  mainstreamLagDays: number | null;
  mainstreamCohortCount: number | null;
  /**
   * ビルド時に解決済みの距離基準アンカー起票日時（ISO 8601）。
   * 優先順: 初回提出者・初動前線 P50（5 件以上）→ 全提出者・初動前線 P50（5 件以上）→
   * 健康オープン PR P95（20 件以上）→ 168h 平滑正常底 → 生の健康的大底。
   * 省略時（旧コンテキスト）は mainstreamMedianCreatedAtIso → smoothedFrontMs → frontCreatedAtIso へフォールバック。
   */
  frontierAnchorIso?: string | null;
  /** frontierAnchorIso の算出元アンカー種別 */
  frontierAnchorKind?: QueueAnchorKind | null;
  totalMedianDays: number | null;
  totalP75Days: number | null;
  firstTimerMedianDays: number | null;
  firstTimerP75Days: number | null;
  queueDistribution: QueueDistribution | null;
  pipelineFront?: PipelineFrontMetrics | null;
}

export interface PrLookupEstimate {
  createdJstDate: string | null;
  /** 距離基準アンカー（初回提出者・初動前線 P50 優先、フォールバック付き）との起票日差（日）。0 以下は到達済み */
  frontierGapDays: number | null;
  /** frontierGapDays の算出元アンカー種別（未算出時は null） */
  frontierGapBasis: QueueAnchorKind | null;
  /** 後方互換: 健康的大底（168h 平滑優先）との起票日差（日） */
  frontGapDays: number | null;
  aheadHealthyEstimate: number | null;
  aheadUnhealthyEstimate: number | null;
  aheadTotalEstimate: number | null;
  sameDayTotal: number | null;
  frontDateMs: number | null;
  mainstreamStartMs: number | null;
  mainstreamEndMs: number | null;
  mainstreamMedianMs: number | null;
  bottomDateMs: number | null;
}

/** 旧コンテキスト（frontierAnchorIso 未設定）時に初動前線 P50 を採用する最小コホート件数 */
const MIN_LEGACY_FRONTIER_COHORT_COUNT = 5;

function calcMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function resolveLookupFrontierAnchor(
  context: ObservatoryLookupContext,
  rawFrontMs: number | null,
): { anchorMs: number; basis: QueueAnchorKind } | null {
  // 1. ビルド時に解決済みのフォールバック済みアンカーを最優先で使う（クライアント側の計算を軽量に保つ）
  if (context.frontierAnchorIso && context.frontierAnchorKind) {
    const preResolvedMs = Date.parse(context.frontierAnchorIso);
    if (Number.isFinite(preResolvedMs)) {
      return { anchorMs: preResolvedMs, basis: context.frontierAnchorKind };
    }
  }

  // 2. 旧コンテキスト互換: 初回提出者・初動前線 P50（コホート件数が未記録または 5 件以上）
  if (context.mainstreamMedianCreatedAtIso) {
    const mainstreamMs = Date.parse(context.mainstreamMedianCreatedAtIso);
    const cohortOk =
      context.mainstreamCohortCount === null ||
      context.mainstreamCohortCount === undefined ||
      (Number.isFinite(context.mainstreamCohortCount) &&
        context.mainstreamCohortCount >= MIN_LEGACY_FRONTIER_COHORT_COUNT);
    if (Number.isFinite(mainstreamMs) && cohortOk) {
      return { anchorMs: mainstreamMs, basis: "initial-frontier-first-timer" };
    }
  }

  // 3. 168h 平滑正常底 → 生の健康的大底
  if (context.smoothedFrontMs !== null && Number.isFinite(context.smoothedFrontMs)) {
    return { anchorMs: context.smoothedFrontMs, basis: "smoothed-bottom" };
  }
  if (rawFrontMs !== null && Number.isFinite(rawFrontMs)) {
    return { anchorMs: rawFrontMs, basis: "healthy-bottom" };
  }
  return null;
}

/**
 * 配信済みキュー統計コンテキストと照会 PR の起票日時から、
 * 分布上の位置（前の概算待ち件数・初動前線との距離）および着地予測バンドを算出する。
 */
export function calculatePrLookupEstimate(
  prCreatedAtIso: string,
  context: ObservatoryLookupContext,
  nowMs: number,
): PrLookupEstimate {
  const createdMs = Date.parse(prCreatedAtIso);
  if (!Number.isFinite(createdMs)) {
    return {
      createdJstDate: null,
      frontierGapDays: null,
      frontierGapBasis: null,
      frontGapDays: null,
      aheadHealthyEstimate: null,
      aheadUnhealthyEstimate: null,
      aheadTotalEstimate: null,
      sameDayTotal: null,
      frontDateMs: null,
      mainstreamStartMs: null,
      mainstreamEndMs: null,
      mainstreamMedianMs: null,
      bottomDateMs: null,
    };
  }

  const createdJstDate = formatJstDate(createdMs);

  // 健康的大底（168h 平滑値があれば優先、なければ生値。着地目安の正常底と後方互換用）
  const rawFrontMs = context.frontCreatedAtIso ? Date.parse(context.frontCreatedAtIso) : null;
  const effectiveFrontMs =
    context.smoothedFrontMs !== null && Number.isFinite(context.smoothedFrontMs)
      ? context.smoothedFrontMs
      : rawFrontMs !== null && Number.isFinite(rawFrontMs)
        ? rawFrontMs
        : null;
  const frontGapDays =
    effectiveFrontMs !== null && Number.isFinite(effectiveFrontMs)
      ? round1((createdMs - effectiveFrontMs) / DAY_MS)
      : null;

  // 距離基準アンカー（初動前線 P50 優先・フォールバック付き）との起票日差
  const frontierAnchor = resolveLookupFrontierAnchor(context, rawFrontMs);
  const frontierGapDays =
    frontierAnchor !== null ? round1((createdMs - frontierAnchor.anchorMs) / DAY_MS) : null;
  const frontierGapBasis = frontierAnchor?.basis ?? null;

  // 日別待ち件数分布から、照会 PR の起票日（JST）より前に並んでいる概算件数を集計
  let aheadHealthyEstimate: number | null = null;
  let aheadUnhealthyEstimate: number | null = null;
  let aheadTotalEstimate: number | null = null;
  let sameDayTotal: number | null = null;
  if (context.queueDistribution && context.queueDistribution.Days.length > 0) {
    let healthy = 0;
    let unhealthy = 0;
    let sameDay = 0;
    for (const day of context.queueDistribution.Days) {
      if (day.Date < createdJstDate) {
        healthy += day.Healthy;
        unhealthy += day.Unhealthy;
      } else if (day.Date === createdJstDate) {
        sameDay = day.Healthy + day.Unhealthy;
      }
    }
    aheadHealthyEstimate = healthy;
    aheadUnhealthyEstimate = unhealthy;
    aheadTotalEstimate = healthy + unhealthy;
    sameDayTotal = sameDay;
  }

  // 着地予測バンド（前線・本命・正常底）
  const clampFuture = (ms: number): number => Math.max(nowMs, ms);

  const frontDateMs =
    context.firstTimerMedianDays !== null && context.firstTimerMedianDays > 0
      ? clampFuture(createdMs + context.firstTimerMedianDays * DAY_MS)
      : null;

  const mainstreamCandidates: number[] = [];
  if (context.totalMedianDays !== null && context.totalMedianDays > 0) {
    mainstreamCandidates.push(clampFuture(createdMs + context.totalMedianDays * DAY_MS));
  }
  if (context.firstTimerP75Days !== null && context.firstTimerP75Days > 0) {
    mainstreamCandidates.push(clampFuture(createdMs + context.firstTimerP75Days * DAY_MS));
  }
  if (context.mainstreamMedianCreatedAtIso) {
    const mainstreamMs = Date.parse(context.mainstreamMedianCreatedAtIso);
    if (Number.isFinite(mainstreamMs)) {
      mainstreamCandidates.push(clampFuture(nowMs + Math.max(0, createdMs - mainstreamMs)));
    }
  }

  const mainstreamMedianMs = calcMedian(mainstreamCandidates);
  const mainstreamStartMs =
    mainstreamCandidates.length > 0 ? Math.min(...mainstreamCandidates) : null;
  const mainstreamEndMs =
    mainstreamCandidates.length > 0 ? Math.max(...mainstreamCandidates) : null;

  const bottomDateMs =
    effectiveFrontMs !== null && Number.isFinite(effectiveFrontMs)
      ? clampFuture(nowMs + Math.max(0, createdMs - effectiveFrontMs))
      : null;

  return {
    createdJstDate,
    frontierGapDays,
    frontierGapBasis,
    frontGapDays,
    aheadHealthyEstimate,
    aheadUnhealthyEstimate,
    aheadTotalEstimate,
    sameDayTotal,
    frontDateMs,
    mainstreamStartMs,
    mainstreamEndMs,
    mainstreamMedianMs,
    bottomDateMs,
  };
}
