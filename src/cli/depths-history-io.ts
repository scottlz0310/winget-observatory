/** キュー境界履歴ファイル群の列挙（ファイル I/O） */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { selectDepthsHistoryNames } from "../domain/depths-history";

/** dataDir にある履歴ファイル（分割前と月次）のパスを古い順に返す */
export function listDepthsHistoryPaths(dataDir: string): string[] {
  if (!existsSync(dataDir)) return [];
  return selectDepthsHistoryNames(readdirSync(dataDir)).map((name) => join(dataDir, name));
}
