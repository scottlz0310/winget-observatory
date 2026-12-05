import { describe, expect, test } from "bun:test";
import type { GitHubApiClient } from "../../src/api/github";
import { GET_REPOSITORY_TEXT_FILE_QUERY } from "../../src/api/graphql-queries";
import { loadModeratorRoster } from "../../src/cli/depths-moderator-roster";
import { FALLBACK_MODERATOR_LOGINS } from "../../src/domain/moderators";

const VALID_DOC = `## Moderators
| Windows Package Manager Administrators |
| --- |
| **[@denelon](x)** |
| **[@florelis](x)** |
| **[@stephengillie](x)** |
| Community Moderators |
| --- |
| **[@Trenly](x)** |
| **[@mdanish-kh](x)** |
## Emeritus Moderators
| **[@quhxl](x)** |
`;

function createClient(
  respond: () => Promise<unknown>,
  calls: Array<{ query: string; variables?: Record<string, unknown> }> = [],
): Pick<GitHubApiClient, "graphql"> {
  return {
    graphql: (async (query: string, variables?: Record<string, unknown>) => {
      calls.push({ query, variables });
      return respond();
    }) as GitHubApiClient["graphql"],
  };
}

describe("CLI: depths-moderator-roster", () => {
  test("既定ブランチの doc/Moderation.md を取得して動的名簿を返し、警告を出さない", async () => {
    const calls: Array<{ query: string; variables?: Record<string, unknown> }> = [];
    const warnings: string[] = [];
    const client = createClient(
      async () => ({ repository: { object: { text: VALID_DOC, isTruncated: false } } }),
      calls,
    );

    const roster = await loadModeratorRoster(client, "microsoft/winget-pkgs", (m) =>
      warnings.push(m),
    );

    expect(roster.source).toBe("moderation-doc");
    expect([...roster.logins]).toEqual([
      "denelon",
      "florelis",
      "stephengillie",
      "trenly",
      "mdanish-kh",
    ]);
    expect(warnings).toEqual([]);
    expect(calls).toEqual([
      {
        query: GET_REPOSITORY_TEXT_FILE_QUERY,
        variables: {
          owner: "microsoft",
          name: "winget-pkgs",
          expression: "HEAD:doc/Moderation.md",
        },
      },
    ]);
  });

  test.each([
    {
      name: "GraphQL 呼び出しの失敗",
      respond: async () => {
        throw new Error("GitHub GraphQL API エラー (HTTP 502)");
      },
      reason: "GitHub GraphQL API エラー (HTTP 502)",
    },
    {
      name: "ファイル不在（object = null）",
      respond: async () => ({ repository: { object: null } }),
      reason: "doc/Moderation.md をテキストとして取得できません",
    },
    {
      name: "切り詰められた Blob",
      respond: async () => ({ repository: { object: { text: VALID_DOC, isTruncated: true } } }),
      reason: "途中で切り詰められています",
    },
    {
      name: "抽出人数が下限未満",
      respond: async () => ({
        repository: { object: { text: "## Moderators\n| **[@denelon](x)** |\n" } },
      }),
      reason: "抽出人数 1 名",
    },
  ])(
    "$name の場合は内蔵フォールバック名簿を返し、理由付きで警告する",
    async ({ respond, reason }) => {
      const warnings: string[] = [];

      const roster = await loadModeratorRoster(
        createClient(respond),
        "microsoft/winget-pkgs",
        (m) => warnings.push(m),
      );

      expect(roster.source).toBe("builtin-fallback");
      expect([...roster.logins]).toEqual([...FALLBACK_MODERATOR_LOGINS]);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("内蔵フォールバック名簿");
      expect(warnings[0]).toContain(reason);
    },
  );

  test("内蔵名簿の無い別リポジトリでは名簿なし（authorAssociation のみ）へ切り替え、理由付きで警告する", async () => {
    const warnings: string[] = [];

    const roster = await loadModeratorRoster(
      createClient(async () => ({ repository: { object: null } })),
      "example/other-pkgs",
      (m) => warnings.push(m),
    );

    expect(roster.source).toBe("association-only");
    expect(roster.logins.size).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("example/other-pkgs 用の内蔵名簿も無いため");
    expect(warnings[0]).toContain("authorAssociation のみ");
    expect(warnings[0]).toContain("doc/Moderation.md をテキストとして取得できません");
  });
});
