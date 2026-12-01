import { describe, expect, test } from "bun:test";
import { stripHtmlComments } from "../src/domain/html-comments";

describe("stripHtmlComments", () => {
  test.each([
    ["コメントなし", "hello world", "hello world"],
    ["単一コメント", "before<!-- hidden -->after", "beforeafter"],
    ["複数コメント", "<!-- a -->x<!-- b\nc -->y", "xy"],
    ["コメント除去後に生まれるコメント断片", "<!<!-- x -->-- nested -->ok", "ok"],
    ["閉じタグなしはそのまま残す", "text <!-- unclosed", "text <!-- unclosed"],
  ])("%s", (_name, input, expected) => {
    expect(stripHtmlComments(input)).toBe(expected);
  });
});
