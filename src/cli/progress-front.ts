import type { GitHubApiClient } from "../api/github";
import { DAY_MS } from "../domain/formatters";
import {
  buildLaneLabeledQuery,
  buildNewVersionMergedQuery,
  buildValidationPassedRecentQuery,
  collectLaneLabelHours,
  extractValidationCompletedDurationHours,
  summarizePipelineFrontMetrics,
} from "../domain/pipeline-front";
import type { PipelineFrontMetrics } from "../models/progress";

const LANE_LABEL_CREATED_LOOKBACK_DAYS = 7;
const VALIDATION_LOOKBACK_DAYS = 7;
const NEW_VERSION_MERGE_LOOKBACK_DAYS = 3;

export type PipelineFrontClient = Partial<Pick<GitHubApiClient, "searchPipelineFront">>;

/**
 * 現在の前線（ラベル付与までの時間・Validation-Completed 通過時間・New version マージ時間）を
 * 認証済み GitHub API から収集して動的目安を算出する (#225)。
 */
export async function collectPipelineFrontMetrics(
  client: PipelineFrontClient,
  repository: string,
  now: Date,
  log: (msg: string) => void = () => {},
): Promise<PipelineFrontMetrics | undefined> {
  if (typeof client.searchPipelineFront !== "function") {
    return undefined;
  }

  const nowMs = now.getTime();
  const frontData = await client.searchPipelineFront({
    laneLabeledQuery: buildLaneLabeledQuery(
      repository,
      nowMs - LANE_LABEL_CREATED_LOOKBACK_DAYS * DAY_MS,
    ),
    validationQuery: buildValidationPassedRecentQuery(
      repository,
      nowMs - VALIDATION_LOOKBACK_DAYS * DAY_MS,
    ),
    newVersionQuery: buildNewVersionMergedQuery(
      repository,
      nowMs - NEW_VERSION_MERGE_LOOKBACK_DAYS * DAY_MS,
    ),
  });

  const validationPassHoursList: number[] = [];
  for (const item of frontData.validationItems) {
    const hours = extractValidationCompletedDurationHours(item.createdAt, item.timeline);
    if (hours !== null) {
      validationPassHoursList.push(hours);
    }
  }

  const metrics = summarizePipelineFrontMetrics({
    laneLabelHoursList: collectLaneLabelHours(frontData.laneLabeledItems, nowMs),
    validationPassHoursList,
    mergedNewVersionItems: frontData.mergedNewVersionItems,
  });

  log(
    `前線目安 (動的)    : ラベル付与=${metrics.LaneLabelMedianHours !== null ? `中央値${metrics.LaneLabelMedianHours}h〜P75 ${metrics.LaneLabelP75Hours}h (n=${metrics.LaneLabelSampleCount})` : "算出中"} / ` +
      `検証通過=${metrics.ValidationPassHours !== null ? `${metrics.ValidationPassHours}h (n=${metrics.ValidationSampleCount})` : "算出中"} / ` +
      `New versionマージ=${metrics.NewVersionMergeMedianHours !== null ? `中央値${metrics.NewVersionMergeMedianHours}h〜P75 ${metrics.NewVersionMergeP75Hours}h (n=${metrics.NewVersionSampleCount})` : "算出中"}`,
  );

  return metrics;
}
