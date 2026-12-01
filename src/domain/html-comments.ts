/**
 * コメント本文の正規化用に HTML コメント（`<!-- ... -->`）をすべて除去する。
 * 入れ子状のコメント断片が残らないよう、開始・終了マーカーを反復的に探索して取り除く。
 */
export function stripHtmlComments(text: string): string {
  let result = text;
  while (true) {
    const start = result.indexOf("<!--");
    if (start === -1) {
      break;
    }
    const end = result.indexOf("-->", start + 4);
    if (end === -1) {
      break;
    }
    result = result.slice(0, start) + result.slice(end + 3);
  }
  return result;
}
