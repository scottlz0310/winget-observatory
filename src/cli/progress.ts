import { resolve } from "node:path";
import { GitHubApiClient } from "../api/github";
import { DAY_MS, formatDateTimeWithDay, formatDelta, round2 } from "../domain/formatters";
import { buildInterventionSpeedSummary } from "../domain/intervention-speed";
import { REQUIRED_LABELS } from "../domain/labels";
import { resolveModeratorRoster } from "../domain/moderators";
import {
  calculateProgressStats,
  createProgressSnapshot,
  partitionSamplesByWindow,
} from "../domain/progress";
import { QUEUE_BASIS, QUEUE_BASIS_GLOBAL } from "../domain/progress-csv";
import {
  formatFrontDeltaText,
  logBenchmark,
  logRivals,
  reportSkippedObservation,
} from "../domain/progress-format";
import { mergeFrontierHistoryFields } from "../domain/queue-frontiers";
import {
  DEFAULT_METADATA_REFRESH_BUDGET,
  DEFAULT_SAMPLE_CACHE_RETENTION_DAYS,
  indexSampleCache,
  pruneSampleCache,
  summarizeSampleCacheVersions,
} from "../domain/sample-cache";
import {
  orchestrateSampleCollection,
  refreshLegacyAuthorMetadata,
  refreshMissingInterventionTimestamps,
} from "../domain/sample-collector";
import {
  collectMergedCandidatesWithStatus,
  DEFAULT_INCREMENTAL_OVERLAP_HOURS,
  mergeIncrementalCandidatesWithCache,
  resolveCandidateScanPlan,
} from "../domain/search-window";
import type { ProgressHistoryRow, ProgressQueueInfo, ProgressSnapshot } from "../models/progress";
import {
  DEFAULT_REPOSITORY,
  parseBoundedInt,
  parseTargetPrArg,
  readOptionValue,
  resolveDefaultDataDir,
  resolveDefaultTargetPr,
} from "./args";
import { loadModeratorRoster } from "./depths-moderator-roster";
import { collectPipelineFrontMetrics } from "./progress-front";
import {
  collectOpenQueueInfo,
  fetchAndValidateTargetPr,
  fetchExitCounts,
  loadTargetHistory,
  type ProgressCliOptions,
  readSampleCache,
  saveProgressOutputs,
  saveSampleCache,
} from "./progress-io";

export type { ProgressCliOptions };
export { resolveDefaultDataDir };

export function parseArgs(argv: string[]): ProgressCliOptions {
  let targetPr = resolveDefaultTargetPr();
  let repository = process.env.WINGET_REPOSITORY ?? DEFAULT_REPOSITORY;
  let lookbackDays = 30;
  let firstTimerLookbackDays = 90;
  let fetchBudget = 300;
  let fetchLimit = 5000;
  let metadataRefreshBudget = DEFAULT_METADATA_REFRESH_BUDGET;
  let cacheRetentionDays = DEFAULT_SAMPLE_CACHE_RETENTION_DAYS;
  let logPath: string | undefined = process.env.WINGET_LOG_PATH;
  let snapshotPath: string | undefined = process.env.WINGET_SNAPSHOT_PATH;
  let cachePath: string | undefined = process.env.WINGET_CACHE_PATH;
  let fullSync = false;
  let noTargetPr = false;
  let noLog = false;
  let asJson = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target-pr") {
      targetPr = parseTargetPrArg(readOptionValue(argv, i++, "正の整数の値"));
    } else if (arg === "--no-target-pr") {
      noTargetPr = true;
    } else if (arg === "--repository" || arg === "--repo") {
      repository = readOptionValue(argv, i++, "リポジトリ名 (owner/repo) の値");
    } else if (arg === "--lookback-days") {
      lookbackDays = parseBoundedInt(readOptionValue(argv, i++), "lookback-days", 1, 365);
    } else if (arg === "--first-timer-lookback-days") {
      firstTimerLookbackDays = parseBoundedInt(
        readOptionValue(argv, i++),
        "first-timer-lookback-days",
        1,
        365,
      );
    } else if (arg === "--fetch-budget") {
      fetchBudget = parseBoundedInt(readOptionValue(argv, i++), "fetch-budget", 1, 1000);
    } else if (arg === "--fetch-limit") {
      fetchLimit = parseBoundedInt(readOptionValue(argv, i++), "fetch-limit", 1, 10000);
    } else if (arg === "--metadata-refresh-budget") {
      metadataRefreshBudget = parseBoundedInt(
        readOptionValue(argv, i++),
        "metadata-refresh-budget",
        0,
        1000,
      );
    } else if (arg === "--cache-retention-days") {
      cacheRetentionDays = parseBoundedInt(
        readOptionValue(argv, i++),
        "cache-retention-days",
        0,
        3650,
      );
    } else if (arg === "--log-path") {
      logPath = readOptionValue(argv, i++, "ファイルパス");
    } else if (arg === "--snapshot-path") {
      snapshotPath = readOptionValue(argv, i++, "ファイルパス");
    } else if (arg === "--cache-path") {
      cachePath = readOptionValue(argv, i++, "ファイルパス");
    } else if (arg === "--full-sync") {
      fullSync = true;
    } else if (arg === "--no-log") {
      noLog = true;
    } else if (arg === "--as-json") {
      asJson = true;
    } else {
      throw new Error(`未知のオプションです: ${arg}`);
    }
  }

  return {
    targetPr,
    noTargetPr,
    repository,
    lookbackDays,
    firstTimerLookbackDays,
    fetchBudget,
    fetchLimit,
    metadataRefreshBudget,
    cacheRetentionDays,
    logPath,
    snapshotPath,
    cachePath,
    fullSync,
    noLog,
    asJson,
  };
}

/**
 * 現在のレビュー待ち行列のサマリーを前回比デルタ付きでログ出力する。
 */
function logQueueSummary(
  queueInfo: ProgressQueueInfo,
  prevRecord: ProgressHistoryRow | null,
  hasTarget: boolean,
  log: (msg: string) => void,
): void {
  log("");
  log("----------------------------------------");
  log(
    hasTarget
      ? "【現在のレビュー待ち行列（実質的な待ち人数）】"
      : "【現在のレビュー待ち行列（全キュー観測モード）】",
  );

  // 算出基準が異なる履歴との前回比は出さない。
  const expectedBasis = hasTarget ? QUEUE_BASIS : QUEUE_BASIS_GLOBAL;
  const prev = prevRecord && prevRecord.QueueBasis === expectedBasis ? prevRecord : null;
  const front = queueInfo.front;
  const prevFrontNum = prev && prev.FrontNumber !== "" ? Number(prev.FrontNumber) : undefined;
  const frontDeltaText = formatFrontDeltaText(front.number, prevFrontNum);
  const deltaOf = (current: number, previous: number | string | undefined): string =>
    prev && previous !== undefined && previous !== ""
      ? ` ${formatDelta(current, Number(previous))}`
      : "";

  log(
    `健康的大底（最古の健康なPR）: #${front.number} (作成: ${formatDateTimeWithDay(front.createdAt)})${frontDeltaText}`,
  );
  const healthyInQueue = queueInfo.distribution.Days.reduce((sum, d) => sum + d.Healthy, 0);
  if (hasTarget) {
    log(
      `作成順の待ちPR（全オープン）: 約 ${queueInfo.aheadCount} 件${deltaOf(queueInfo.aheadCount, prev?.TotalAhead)} （作成順であなたより前の全オープンPR。阻害ラベル・CI状態無関係）`,
    );
    log(
      `  内訳                      : 健康 ${healthyInQueue} 件・非健康 ${queueInfo.aheadCount - healthyInQueue} 件`,
    );
    if (queueInfo.activeAheadCount !== null) {
      log(
        `更新順の順位（参考・健康PR）: 約 ${queueInfo.activeAheadCount} 件${deltaOf(queueInfo.activeAheadCount, prev?.ActiveAhead)} （あなたのPRより更新が古い健康なPR）`,
      );
    }
    if (queueInfo.behindCount !== null) {
      log(
        `あなたの後ろに並ぶ準備完了PR: 約 ${queueInfo.behindCount} 件${deltaOf(queueInfo.behindCount, prev?.Behind)}`,
      );
    }
  } else {
    log(
      `全オープン New-Package PR   : ${queueInfo.aheadCount} 件${deltaOf(queueInfo.aheadCount, prev?.TotalAhead)} （阻害ラベル・CI状態無関係）`,
    );
    log(
      `  内訳                      : 健康 ${healthyInQueue} 件・非健康 ${queueInfo.aheadCount - healthyInQueue} 件`,
    );
  }
  log("----------------------------------------");
}

export async function runProgressCli(
  options: ProgressCliOptions,
  client: GitHubApiClient = new GitHubApiClient(),
  log: (msg: string) => void = console.log,
): Promise<{ snapshot: ProgressSnapshot | null }> {
  const now = options.now ?? new Date();
  const hasTarget = options.targetPr > 0 && !options.noTargetPr;
  const activeTargetPr = hasTarget ? options.targetPr : null;

  log(
    hasTarget
      ? `=== ${options.repository} PR #${options.targetPr} ===`
      : `=== ${options.repository} 全キュー観測モード ===`,
  );

  const targetContext = hasTarget
    ? await fetchAndValidateTargetPr(options, client, now, log)
    : null;
  if (hasTarget && !targetContext) {
    return { snapshot: null };
  }

  const defaultDataDir = resolveDefaultDataDir();
  const historyCsvPath = options.logPath
    ? resolve(process.cwd(), options.logPath)
    : resolve(defaultDataDir, "progress-history.csv");
  const prevRecord = loadTargetHistory(historyCsvPath, activeTargetPr);

  const queueInfo = await collectOpenQueueInfo(
    client,
    options.repository,
    activeTargetPr,
    targetContext ? targetContext.created : null,
    targetContext ? targetContext.pr.updatedAt : null,
    now,
  );

  // 過去マージ済み PR のサンプリング（全体用と初回提出者用で探索窓が異なるため、大きい方を基準に広めに取得する）
  const firstTimerLookbackDays = options.firstTimerLookbackDays ?? 90;
  const maxLookbackDays = Math.max(options.lookbackDays, firstTimerLookbackDays);
  const sinceDate = new Date(now.getTime() - maxLookbackDays * DAY_MS);
  const overallSinceDate = new Date(now.getTime() - options.lookbackDays * DAY_MS);

  const rawCache = options.cachePath ? readSampleCache(options.cachePath) : [];
  const scanPlan = resolveCandidateScanPlan({
    cacheEntries: rawCache,
    sinceDate,
    untilDate: now,
    fullSync: options.fullSync,
  });

  const candidateScan = await collectMergedCandidatesWithStatus({
    client,
    repository: options.repository,
    since: scanPlan.scanSince,
    until: now,
    targetPr: activeTargetPr,
    requiredLabels: REQUIRED_LABELS,
    fetchLimit: options.fetchLimit,
  });
  const candidates =
    scanPlan.mode === "incremental"
      ? mergeIncrementalCandidatesWithCache({
          scannedCandidates: candidateScan.items,
          cacheEntries: rawCache,
          sinceDate,
          untilDate: now,
          targetPr: activeTargetPr,
        })
      : candidateScan.items;

  const moderatorRoster =
    client instanceof GitHubApiClient
      ? await loadModeratorRoster(client, options.repository)
      : resolveModeratorRoster(new Error("mock client"), options.repository);

  const {
    samples,
    skippedCandidates,
    skippedCount: skipped,
    fetchedCount: fetched,
    deferredCount: deferred,
    finalCache,
  } = await orchestrateSampleCollection({
    client,
    repository: options.repository,
    candidates,
    overallSinceDate,
    fetchBudget: options.fetchBudget,
    initialCache: rawCache,
    moderatorLogins: moderatorRoster.logins,
    onCacheUpdated: (entries) => {
      if (options.cachePath) {
        saveSampleCache(options.cachePath, entries);
      }
    },
  });

  if (options.cachePath) {
    const scannedCandidateNumbers = new Set(candidates.map((c) => c.number));
    // 検索対象外キャッシュの自動パージはフル走査完了時のみ実行し、差分走査時は TTL パージのみ行う
    const scanComplete =
      scanPlan.mode === "full" && candidateScan.complete && candidates.length > 0;
    const retentionDays = options.cacheRetentionDays ?? DEFAULT_SAMPLE_CACHE_RETENTION_DAYS;
    const pruned = pruneSampleCache(finalCache, {
      now,
      retentionDays,
      scannedCandidateNumbers,
      scanComplete,
      scanSinceDate: sinceDate,
    });
    const cacheIndex = indexSampleCache(pruned.entries);
    const refreshBudget = options.metadataRefreshBudget ?? DEFAULT_METADATA_REFRESH_BUDGET;
    const refreshResult = await refreshLegacyAuthorMetadata({
      cacheIndex,
      samples,
      client,
      repository: options.repository,
      now,
      windowDays: maxLookbackDays,
      budget: refreshBudget,
    });
    const interventionRefresh =
      client instanceof GitHubApiClient
        ? await refreshMissingInterventionTimestamps({
            cacheIndex,
            samples,
            client,
            repository: options.repository,
            moderatorLogins: moderatorRoster.logins,
            now,
            windowDays: maxLookbackDays,
            budget: refreshBudget,
          })
        : { updatedCount: 0, cacheModified: false };

    const latestEntries = Array.from(cacheIndex.values());
    if (
      pruned.ttlRemovedCount > 0 ||
      pruned.staleRemovedCount > 0 ||
      refreshResult.cacheModified ||
      interventionRefresh.cacheModified
    ) {
      saveSampleCache(options.cachePath, latestEntries);
    }
    const cacheSummary = summarizeSampleCacheVersions(latestEntries, {
      now,
      windowDays: maxLookbackDays,
    });
    if (
      pruned.ttlRemovedCount > 0 ||
      pruned.staleRemovedCount > 0 ||
      refreshResult.updatedCount > 0 ||
      interventionRefresh.updatedCount > 0
    ) {
      log(
        `キャッシュ自己修復 : TTL削除 ${pruned.ttlRemovedCount} 件・検索外旧版削除 ${pruned.staleRemovedCount} 件・軽量メタデータ補完 ${refreshResult.updatedCount} 件（うち特権/Bot降格 ${refreshResult.privilegedDemotedCount} 件）・介入日時補完 ${interventionRefresh.updatedCount} 件`,
      );
    }
    log(
      `キャッシュ世代     : 全 ${cacheSummary.totalUnique} 件（最新: ${cacheSummary.currentCount} / 中間版: ${cacheSummary.intermediateCount} / 要再計測旧版: ${cacheSummary.legacyBeforeReadyCount} / skipped: ${cacheSummary.skippedCount} / 直近${maxLookbackDays}日 補完待ち: ${cacheSummary.windowRefreshRemainingCount} 件）`,
    );
  }

  log(
    scanPlan.mode === "incremental"
      ? `候補走査モード     : 差分走査（バッファ ${DEFAULT_INCREMENTAL_OVERLAP_HOURS}h・新規検索 ${candidateScan.items.length} 件 ＋ キャッシュ統合 計 ${candidates.length} 件）`
      : `候補走査モード     : フル走査（過去 ${maxLookbackDays} 日間・検索 ${candidates.length} 件）`,
  );
  log(
    `サンプル         : 採用 ${samples.length} 件・除外 ${skipped} 件（キャッシュ ${samples.length + skipped - fetched} 件を再利用、今回の新規取得 ${fetched} 件／予算 ${options.fetchBudget} 件）`,
  );
  if (deferred > 0) {
    log(
      `  取得予算に達したため、未取得の候補 ${deferred} 件は次回以降に取得します（統計は取得済みの分で計算）`,
    );
  }

  logQueueSummary(queueInfo, prevRecord, hasTarget, log);

  const exitCounts = targetContext
    ? await fetchExitCounts(client, options.repository, targetContext.created, log)
    : null;
  const pipelineFront = await collectPipelineFrontMetrics(client, options.repository, now, log);

  // 全体実績（既定 30 日窓）と初回提出者コホート（既定 90 日窓）でサンプルを分離して統計計算
  const { overallSamples, overallSkippedCount, firstTimerSamples } = partitionSamplesByWindow({
    samples,
    skippedCandidates,
    now,
    lookbackDays: options.lookbackDays,
    firstTimerLookbackDays,
  });

  const stats = calculateProgressStats(overallSamples, overallSkippedCount);
  const firstTimerStats =
    firstTimerSamples.length > 0 ? calculateProgressStats(firstTimerSamples) : null;
  const interventionSpeed = buildInterventionSpeedSummary({
    overallSamples,
    firstTimerSamples,
  });
  const frontCreatedVal = formatDateTimeWithDay(queueInfo.front.createdAt);

  const snapshot = createProgressSnapshot({
    now,
    repository: options.repository,
    targetPr: activeTargetPr,
    prTitle: targetContext ? targetContext.pr.title : null,
    prUrl: targetContext ? targetContext.pr.url : null,
    prState: targetContext ? targetContext.pr.state : null,
    frontNumber: queueInfo.front.number,
    frontCreatedAt: frontCreatedVal,
    activeAhead: queueInfo.activeAheadCount,
    totalAhead: queueInfo.aheadCount,
    healthyOpenCount: queueInfo.totalCount,
    behind: queueInfo.behindCount,
    queueDistribution: queueInfo.distribution,
    totalLifetimeDays: targetContext ? targetContext.totalLifetimeDays : null,
    turnLatencyDays: targetContext ? targetContext.turnLatencyDays : null,
    waitDays: targetContext ? targetContext.waitDays : null,
    commitCount: targetContext ? targetContext.commitCount : null,
    stats,
    lookbackDays: options.lookbackDays,
    skippedCount: overallSkippedCount,
    rivals: queueInfo.rivals,
    samples: overallSamples,
    targetCreatedAt: targetContext ? targetContext.created : null,
    targetReadyAt: targetContext ? targetContext.targetReady : null,
    firstTimerStats,
    firstTimerSampleCount: firstTimerSamples.length,
    firstTimerSamples,
    firstTimerLookbackDays,
    pipelineFront,
    interventionSpeed,
  });

  logRivals(queueInfo.rivals, log);
  logBenchmark(
    snapshot,
    {
      lookbackDays: options.lookbackDays,
      firstTimerLookbackDays: options.firstTimerLookbackDays,
      targetPr: activeTargetPr,
    },
    targetContext
      ? {
          totalLifetimeDays: targetContext.totalLifetimeDays,
          turnLatencyDays: targetContext.turnLatencyDays,
          waitDays: targetContext.waitDays,
        }
      : null,
    log,
  );

  if (options.asJson) {
    log(JSON.stringify(snapshot, null, 2));
  }

  if (!options.noLog) {
    saveProgressOutputs({
      historyCsvPath,
      defaultDataDir,
      snapshotPath: options.snapshotPath,
      logRow: {
        Timestamp: formatDateTimeWithDay(now),
        TargetPr: activeTargetPr ?? "",
        FrontNumber: queueInfo.front.number,
        FrontCreatedAt: frontCreatedVal,
        ActiveAhead: queueInfo.activeAheadCount ?? "",
        TotalAhead: queueInfo.aheadCount,
        QueueBasis: hasTarget ? QUEUE_BASIS : QUEUE_BASIS_GLOBAL,
        Behind: queueInfo.behindCount ?? "",
        TotalLifetimeDays: targetContext ? round2(targetContext.totalLifetimeDays) : "",
        TurnLatencyDays: targetContext ? round2(targetContext.turnLatencyDays) : "",
        WaitDays: targetContext ? round2(targetContext.waitDays) : "",
        CommitCount: targetContext ? targetContext.commitCount : "",
        MergedOlder: exitCounts ? exitCounts.mergedOlder : "",
        ClosedOlder: exitCounts ? exitCounts.closedOlder : "",
        ...mergeFrontierHistoryFields(snapshot),
      },
      snapshot,
    });
  }

  return { snapshot };
}

/**
 * レート制限の残量を診断ログとして出す。
 * 診断のための補助なので、取得に失敗しても計測の成否には影響させず、警告として見える形で残す。
 */
export async function logRateLimit(
  client: Pick<GitHubApiClient, "getRateLimit">,
  log: (msg: string) => void = console.log,
): Promise<void> {
  try {
    const rate = await client.getRateLimit();
    const fmt = (name: string, b: { limit: number; remaining: number; resetAt: string | null }) =>
      `${name}: 残り ${b.remaining} / ${b.limit}（使用 ${b.limit - b.remaining}）${b.resetAt ? ` リセット ${b.resetAt}` : ""}`;
    log(`[RateLimit] ${fmt("GraphQL", rate.graphql)}`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log(`::warning::レート制限の残量を取得できませんでした: ${message}`);
  }
}

// 直接実行時のエントリポイント
if (import.meta.main) {
  const client = new GitHubApiClient();
  try {
    const options = parseArgs(process.argv.slice(2));
    const { snapshot } = await runProgressCli(options, client);
    reportSkippedObservation(snapshot, process.env);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`エラー: ${message}`);
    process.exitCode = 1;
  } finally {
    // 失敗（レート制限超過を含む）したときこそ残量が診断に役立つため、成否にかかわらず出す
    await logRateLimit(client);
  }
  if (process.exitCode) process.exit(process.exitCode);
}
