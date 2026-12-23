/**
 * タイムライン再計算不要で最新バージョンの作者メタデータが未補完なサンプルを
 * 軽量 GraphQL alias バッチで段階的に補完・昇格する純粋オーケストレーション関数。
 */

import type { PrInterventionCommentInput, PrInterventionReviewInput } from "../models/depths";
import type { MergedCandidateSample } from "../models/progress";
import type { CachedSampleEntry, SampleCacheEntry } from "../models/sample-cache";
import {
  CURRENT_FIRST_TIMER_VERSION,
  DEFAULT_AUTHOR_METADATA_BATCH_SIZE,
  isPrivilegedOrBotAuthor,
  type PullRequestAuthorMetadataQueryResponse,
  resolvePullRequestAuthorMetadata,
  shouldReevaluateCachedSample,
} from "./first-timer";
import { DAY_MS } from "./formatters";
import { CURRENT_INTERVENTION_VERSION, classifyPrIntervention } from "./intervention";
import {
  DEFAULT_METADATA_REFRESH_BUDGET,
  selectMetadataRefreshCandidates,
} from "./sample-cache-maintenance";

export interface RefreshLegacyAuthorMetadataParams {
  cacheIndex: Map<number, SampleCacheEntry>;
  samples?: MergedCandidateSample[];
  client: {
    graphql<T = unknown>(query: string): Promise<T>;
  };
  repository: string;
  now?: Date;
  windowDays?: number;
  budget?: number;
  batchSize?: number;
  /** ReadyAt 再計測不要とみなす最低バージョン（テスト等で将来バージョン切替検証用） */
  minReadyVersion?: number;
  /** 到達目標とする最新バージョン（既定: CURRENT_FIRST_TIMER_VERSION） */
  targetVersion?: number;
}

export interface RefreshLegacyAuthorMetadataResult {
  updatedCount: number;
  privilegedDemotedCount: number;
  cacheModified: boolean;
}

/**
 * タイムライン再計算不要で最新バージョンの作者メタデータが未補完なサンプルを
 * 軽量 GraphQL alias バッチで段階的に補完・昇格する。
 */
export async function refreshLegacyAuthorMetadata(
  params: RefreshLegacyAuthorMetadataParams,
): Promise<RefreshLegacyAuthorMetadataResult> {
  const {
    cacheIndex,
    samples,
    client,
    repository,
    now = new Date(),
    windowDays,
    budget = DEFAULT_METADATA_REFRESH_BUDGET,
    batchSize = DEFAULT_AUTHOR_METADATA_BATCH_SIZE,
    minReadyVersion,
    targetVersion = CURRENT_FIRST_TIMER_VERSION,
  } = params;

  const targets = selectMetadataRefreshCandidates(Array.from(cacheIndex.values()), {
    now,
    windowDays,
    budget,
    minReadyVersion,
    targetVersion,
  });
  if (targets.length === 0) {
    return { updatedCount: 0, privilegedDemotedCount: 0, cacheModified: false };
  }

  const targetNumbers = targets.map((entry) => entry.Number);
  const resolved = await resolvePullRequestAuthorMetadata(
    repository,
    targetNumbers,
    (query) => client.graphql<PullRequestAuthorMetadataQueryResponse>(query),
    { batchSize },
  );

  if (resolved.size === 0) {
    return { updatedCount: 0, privilegedDemotedCount: 0, cacheModified: false };
  }

  const sampleByNumber = new Map<number, MergedCandidateSample>();
  if (samples) {
    for (const s of samples) {
      sampleByNumber.set(s.number, s);
    }
  }

  let updatedCount = 0;
  let privilegedDemotedCount = 0;

  for (const existing of targets) {
    const meta = resolved.get(existing.Number);
    if (!meta) continue;

    const nextAuthor = meta.author ?? existing.Author;
    const nextAuthorType = meta.authorType ?? existing.AuthorType;
    const nextAuthorAssociation = meta.authorAssociation ?? existing.AuthorAssociation;
    const privilegedOrBot = isPrivilegedOrBotAuthor({
      author: nextAuthor,
      authorType: nextAuthorType,
      authorAssociation: nextAuthorAssociation,
    });
    const requiresFirstTimerReeval =
      !privilegedOrBot &&
      shouldReevaluateCachedSample({
        isFirstTimer: existing.IsFirstTimer,
        firstTimerReason: existing.FirstTimerReason,
        firstTimerVersion: existing.FirstTimerVersion,
        commitCount: existing.CommitCount,
        authorCountInCandidates: 1,
        author: existing.Author,
        minReadyVersion,
        currentVersion: targetVersion,
      });

    const updated: CachedSampleEntry = {
      ...existing,
      ...(nextAuthor !== undefined ? { Author: nextAuthor } : {}),
      ...(nextAuthorType !== undefined ? { AuthorType: nextAuthorType } : {}),
      ...(nextAuthorAssociation !== undefined ? { AuthorAssociation: nextAuthorAssociation } : {}),
      ...(requiresFirstTimerReeval ? {} : { FirstTimerVersion: targetVersion }),
    };

    if (privilegedOrBot) {
      if (existing.IsFirstTimer !== false) {
        privilegedDemotedCount++;
      }
      updated.IsFirstTimer = false;
      updated.FirstTimerReason = "privileged-or-bot";
    }

    cacheIndex.set(existing.Number, updated);
    updatedCount++;

    const sample = sampleByNumber.get(existing.Number);
    if (sample) {
      if (nextAuthor !== undefined) sample.author = nextAuthor;
      if (nextAuthorType !== undefined) sample.authorType = nextAuthorType;
      if (nextAuthorAssociation !== undefined) sample.authorAssociation = nextAuthorAssociation;
      sample.firstTimerVersion = targetVersion;
      if (privilegedOrBot) {
        sample.isFirstTimer = false;
        sample.firstTimerReason = "privileged-or-bot";
      }
    }
  }

  return {
    updatedCount,
    privilegedDemotedCount,
    cacheModified: updatedCount > 0,
  };
}

const DEFAULT_INTERVENTION_REFRESH_BATCH_SIZE = 10;

interface InterventionBatchNode {
  author?: { login?: string | null } | null;
  reviews?: { nodes?: Array<PrInterventionReviewInput | null> | null } | null;
  comments?: { nodes?: Array<PrInterventionCommentInput | null> | null } | null;
}

interface InterventionBatchGraphQLResponse {
  repository?: Record<string, InterventionBatchNode | null | undefined> | null;
}

/**
 * `FirstHumanInterventionAt` が未計測（`undefined`）の直近サンプルを
 * 軽量 GraphQL alias バッチで段階補完する (#228)。
 */
export async function refreshMissingInterventionTimestamps(params: {
  cacheIndex: Map<number, SampleCacheEntry>;
  samples?: MergedCandidateSample[];
  client: {
    graphql<T = unknown>(query: string): Promise<T>;
  };
  repository: string;
  moderatorLogins: ReadonlySet<string>;
  now?: Date;
  windowDays?: number;
  budget?: number;
  batchSize?: number;
}): Promise<{ updatedCount: number; cacheModified: boolean }> {
  const {
    cacheIndex,
    samples,
    client,
    repository,
    moderatorLogins,
    now = new Date(),
    windowDays = 90,
    budget = DEFAULT_METADATA_REFRESH_BUDGET,
    batchSize = DEFAULT_INTERVENTION_REFRESH_BATCH_SIZE,
  } = params;

  if (budget <= 0) {
    return { updatedCount: 0, cacheModified: false };
  }

  const slashIdx = repository.indexOf("/");
  if (slashIdx <= 0 || slashIdx === repository.length - 1) {
    return { updatedCount: 0, cacheModified: false };
  }
  const owner = repository.slice(0, slashIdx);
  const name = repository.slice(slashIdx + 1);

  const cutoffMs = now.getTime() - windowDays * DAY_MS;
  const targets: CachedSampleEntry[] = [];
  for (const entry of cacheIndex.values()) {
    if (entry.Type !== "sample") continue;
    // null（介入なし）は除外条件が増えても変わらないため、日時を持つ旧定義の値だけを取り直す
    if (
      entry.FirstHumanInterventionAt === null ||
      (entry.FirstHumanInterventionAt !== undefined &&
        entry.InterventionVersion === CURRENT_INTERVENTION_VERSION)
    ) {
      continue;
    }
    const mergedMs = Date.parse(entry.MergedAt);
    if (Number.isFinite(mergedMs) && mergedMs < cutoffMs) continue;
    targets.push(entry);
  }

  targets.sort((a, b) => Date.parse(b.MergedAt) - Date.parse(a.MergedAt));
  const selected = targets.slice(0, budget);
  if (selected.length === 0) {
    return { updatedCount: 0, cacheModified: false };
  }

  const sampleByNumber = new Map<number, MergedCandidateSample>();
  if (samples) {
    for (const s of samples) {
      sampleByNumber.set(s.number, s);
    }
  }

  let updatedCount = 0;
  const safeOwner = JSON.stringify(owner);
  const safeName = JSON.stringify(name);

  for (let i = 0; i < selected.length; i += batchSize) {
    const chunk = selected.slice(i, i + batchSize);
    const fields = chunk
      .map(
        (entry, idx) => `
      pr_${idx}: pullRequest(number: ${entry.Number}) {
        author { login }
        reviews(first: 100) {
          nodes {
            createdAt
            authorAssociation
            author { __typename login }
          }
        }
        comments(first: 100) {
          nodes {
            createdAt
            lastEditedAt
            body
            authorAssociation
            author { __typename login }
            editor { __typename login }
          }
        }
      }`,
      )
      .join("\n");
    const query = `query RefreshInterventionBatch { repository(owner: ${safeOwner}, name: ${safeName}) { ${fields} } }`;
    const res = await client.graphql<InterventionBatchGraphQLResponse>(query);
    const repoObj = res?.repository;
    if (!repoObj) continue;

    for (let idx = 0; idx < chunk.length; idx++) {
      const existing = chunk[idx];
      const node = repoObj[`pr_${idx}`];
      if (!node) continue;

      const summary = classifyPrIntervention(
        {
          author: { login: node.author?.login ?? existing.Author ?? null },
          reviews: (node.reviews?.nodes ?? []).filter((r): r is PrInterventionReviewInput =>
            Boolean(r),
          ),
          comments: (node.comments?.nodes ?? []).filter((c): c is PrInterventionCommentInput =>
            Boolean(c),
          ),
        },
        moderatorLogins,
      );
      const firstHumanInterventionAt = summary.FirstHumanInterventionAt ?? null;

      cacheIndex.set(existing.Number, {
        ...existing,
        FirstHumanInterventionAt: firstHumanInterventionAt,
        InterventionVersion: CURRENT_INTERVENTION_VERSION,
      });
      const sample = sampleByNumber.get(existing.Number);
      if (sample) {
        sample.firstHumanInterventionAt = firstHumanInterventionAt;
        sample.interventionVersion = CURRENT_INTERVENTION_VERSION;
      }
      updatedCount++;
    }
  }

  return { updatedCount, cacheModified: updatedCount > 0 };
}
