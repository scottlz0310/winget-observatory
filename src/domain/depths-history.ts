/**
 * キュー境界履歴（depths-history.jsonl）の月次分割に関する命名規則。
 * 分割前の 1 ファイルは残し、以降の行は `depths-history-YYYY-MM.jsonl`（UTC の月）へ追記する。
 */

export const DEPTHS_HISTORY_FILE = "depths-history.jsonl";

/** 月次ファイルへの追記を始めた月。これより前の行は分割前のファイルにある */
export const FIRST_DEPTHS_HISTORY_MONTH = "2026-12";

const monthOf = (time: string | Date): string => new Date(time).toISOString().slice(0, 7);

/** 分割前のファイル名（拡張子付き）と観測時刻から、追記先の月次ファイル名を返す */
export function monthlyHistoryName(baseName: string, timestamp: string | Date): string {
  const dot = baseName.lastIndexOf(".");
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const extension = dot > 0 ? baseName.slice(dot) : "";
  return `${stem}-${monthOf(timestamp)}${extension}`;
}

const MONTHLY_PATTERN = /^depths-history-\d{4}-(0[1-9]|1[0-2])\.jsonl$/;

/** ファイル名一覧から月次ファイルだけを古い順に返す */
export function selectMonthlyHistoryNames(names: readonly string[]): string[] {
  return names.filter((name) => MONTHLY_PATTERN.test(name)).sort();
}

/** 読み込むべき履歴ファイル名を、古い順（分割前 → 月次）で返す */
export function selectDepthsHistoryNames(names: readonly string[]): string[] {
  const legacy = names.includes(DEPTHS_HISTORY_FILE) ? [DEPTHS_HISTORY_FILE] : [];
  return [...legacy, ...selectMonthlyHistoryNames(names)];
}

/** 分割開始月から `now` の月まで、存在し得る月次ファイル名を古い順に返す */
export function expectedMonthlyHistoryNames(now: Date): string[] {
  const names: string[] = [];
  const cursor = new Date(`${FIRST_DEPTHS_HISTORY_MONTH}-01T00:00:00Z`);
  while (monthOf(cursor) <= monthOf(now)) {
    names.push(monthlyHistoryName(DEPTHS_HISTORY_FILE, cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return names;
}
