#!/usr/bin/env bun
// data/ 配下のメトリクスから GitHub Pages 向けの静的ダッシュボード HTML をビルドする薄い CLI エントリポイント

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { listDepthsHistoryPaths } from "../src/cli/depths-history-io";
import {
  extractFirstTimerFrontierSamples,
  extractHealthyFrontierSamples,
  extractMainstreamFrontierSamples,
  parseDepthsHistory,
} from "../src/domain/forecast";
import { DEPTHS_BACKFILL_FILE } from "../src/domain/frontier-backfill";
import { parseCsvRows } from "../src/domain/progress-csv";
import { initialFrontierObservation } from "../src/domain/queue-frontiers";
import {
  extractFirstTimerFastestRanking,
  indexSampleCache,
  parseSampleCache,
} from "../src/domain/sample-cache";
import type { ProgressHistoryRow } from "../src/models/progress";
import type { SampleCacheEntry } from "../src/models/sample-cache";
import { resolveDashboardRepository } from "./pages/dashboard-repository";
import { RAW_DATA_FILES } from "./pages/raw-data-files";
import { generateDashboardHtml } from "./pages/template";
import type { BuildOptions, LatestDepths, LatestProgress } from "./pages/types";

export type { BuildOptions };

function buildError(label: string, path: string, cause: unknown): Error {
  // 破損データのまま空のダッシュボードを公開しないよう、読み込み失敗は中断する
  const msg = cause instanceof Error ? cause.message : String(cause);
  return new Error(`${label} (${path}) の読み込み・パースに失敗しました: ${msg}`, { cause });
}

function parseArgs(): BuildOptions {
  const args = process.argv.slice(2);
  let dataDir = resolve(process.cwd(), "data");
  let outputDir = resolve(process.cwd(), "site");

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--data-dir" && i + 1 < args.length) {
      dataDir = resolve(process.cwd(), args[++i]);
    } else if (arg === "--output-dir" && i + 1 < args.length) {
      outputDir = resolve(process.cwd(), args[++i]);
    }
  }

  return { dataDir, outputDir };
}

function readOptionalParsed<T>(
  filePath: string,
  label: string,
  parser: (raw: string) => T,
  defaultValue: T,
): T {
  if (!existsSync(filePath)) {
    return defaultValue;
  }
  try {
    return parser(readFileSync(filePath, "utf-8"));
  } catch (e) {
    throw buildError(label, filePath, e);
  }
}

/**
 * スナップショットの比較サンプル配列について、Title / CreatedAt が欠落している要素を
 * merged-samples.jsonl 側のレコードから補完する（非破壊的コピーを返す）。
 */
export function enrichProgressSamplesWithCache(
  progress: LatestProgress | null,
  cacheEntries: readonly SampleCacheEntry[],
): LatestProgress | null {
  if (!progress?.Samples || progress.Samples.length === 0 || cacheEntries.length === 0) {
    return progress;
  }

  const cacheIndex = indexSampleCache(cacheEntries);
  let changed = false;
  const enrichedSamples = progress.Samples.map((sample) => {
    const cached = cacheIndex.get(sample.Number);
    if (cached?.Type !== "sample") return sample;

    const needsTitle = !sample.Title;
    const needsCreatedAt = !sample.CreatedAt;
    if (!needsTitle && !needsCreatedAt) return sample;

    changed = true;
    return {
      ...sample,
      ...(needsTitle ? { Title: cached.Title } : {}),
      ...(needsCreatedAt ? { CreatedAt: cached.CreatedAt } : {}),
    };
  });

  return changed ? { ...progress, Samples: enrichedSamples } : progress;
}

/** 観測データ一式を読み込み、静的 HTML ダッシュボードと RAW データを出力先ディレクトリへ書き出す */
export function buildDashboard(options: BuildOptions): { htmlPath: string } {
  const { dataDir, outputDir } = options;

  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  const rawProgress = readOptionalParsed<LatestProgress | null>(
    join(dataDir, "latest-progress.json"),
    "進捗スナップショット",
    (raw) => JSON.parse(raw) as LatestProgress,
    null,
  );

  const depths = readOptionalParsed<LatestDepths | null>(
    join(dataDir, "latest-depths.json"),
    "キュー境界スナップショット",
    (raw) => JSON.parse(raw) as LatestDepths,
    null,
  );

  const csvRows = readOptionalParsed<ProgressHistoryRow[]>(
    join(dataDir, "progress-history.csv"),
    "履歴 CSV",
    parseCsvRows,
    [],
  );

  const depthsHistory = listDepthsHistoryPaths(dataDir).flatMap((path) =>
    readOptionalParsed(path, "キュー境界履歴", parseDepthsHistory, []),
  );
  const healthyFrontierSamples = extractHealthyFrontierSamples(depthsHistory);
  const firstTimerFrontierSamples = extractFirstTimerFrontierSamples(depthsHistory);
  const mainstreamFrontierSamples = extractMainstreamFrontierSamples(depthsHistory);
  const initialFrontierHistory = depthsHistory
    .filter((entry) => entry.Repository === depths?.Repository)
    .map(initialFrontierObservation)
    .filter((entry) => entry !== null);

  // 別リポジトリを指定して再構成した行は、表示中の系列につなげない
  const dashboardRepository = resolveDashboardRepository(rawProgress, depths);
  const backfillSnapshots = readOptionalParsed(
    join(dataDir, DEPTHS_BACKFILL_FILE),
    "再構成した前線系列",
    parseDepthsHistory,
    [],
  ).filter((entry) => entry.Repository === dashboardRepository);
  const frontierBackfill =
    backfillSnapshots.length > 0
      ? {
          healthy: extractHealthyFrontierSamples(backfillSnapshots),
          firstTimer: extractFirstTimerFrontierSamples(backfillSnapshots),
          mainstream: extractMainstreamFrontierSamples(backfillSnapshots),
        }
      : undefined;

  const sampleCacheEntries = readOptionalParsed<SampleCacheEntry[]>(
    join(dataDir, "merged-samples.jsonl"),
    "マージ済みサンプルキャッシュ",
    parseSampleCache,
    [],
  );
  const progress = enrichProgressSamplesWithCache(rawProgress, sampleCacheEntries);
  const progressTimestampMs = progress?.Timestamp ? Date.parse(progress.Timestamp) : Number.NaN;
  const rankingNow = Number.isFinite(progressTimestampMs)
    ? new Date(progressTimestampMs)
    : new Date();
  const firstTimerFastestRanking = extractFirstTimerFastestRanking(sampleCacheEntries, {
    now: rankingNow,
  });

  const html = generateDashboardHtml({
    progress,
    depths,
    csvRows,
    healthyFrontierSamples,
    firstTimerFrontierSamples,
    mainstreamFrontierSamples,
    initialFrontierHistory,
    frontierBackfill,
    firstTimerFastestRanking,
  });
  const htmlPath = join(outputDir, "index.html");
  writeFileSync(htmlPath, html, "utf-8");
  console.log(`[Build Pages] HTML 生成完了: ${htmlPath}`);

  // RAW データファイルを site/data にコピー
  const siteDataDir = join(outputDir, "data");
  if (!existsSync(siteDataDir)) {
    mkdirSync(siteDataDir, { recursive: true });
  }

  for (const file of RAW_DATA_FILES) {
    const src = join(dataDir, file);
    const dest = join(siteDataDir, file);
    if (existsSync(src)) {
      copyFileSync(src, dest);
    }
  }
  console.log(`[Build Pages] データファイルを ${siteDataDir} へコピー完了`);

  return { htmlPath };
}

if (import.meta.main) {
  try {
    buildDashboard(parseArgs());
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[Build Pages] エラー: ${message}`);
    process.exit(1);
  }
}
