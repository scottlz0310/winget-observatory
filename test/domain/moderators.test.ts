import { describe, expect, test } from "bun:test";
import {
  FALLBACK_MODERATOR_LOGINS,
  isMaintainerActor,
  MIN_MODERATOR_COUNT,
  parseModeratorLogins,
  resolveModeratorRoster,
} from "../../src/domain/moderators";

// microsoft/winget-pkgs doc/Moderation.md（2026-12-05 取得）の見出し・表構造を抜粋したもの
const MODERATION_DOC = `# Moderation Overview

Intro paragraph mentioning [@someone-in-prose](https://github.com/someone-in-prose).

## Moderators

In addition to Microsoft employees, several community members ... [code of conduct](../CODE_OF_CONDUCT.md).

| Windows Package Manager Administrators |
| ------------------------------------- |
| **[@AmelBawa-msft](https://github.com/AmelBawa-msft)** |
| **[@denelon](https://github.com/denelon)** |
| **[@dkbennett](https://github.com/dkbennett)** |
| **[@florelis](https://github.com/florelis)** |
| **[@hackean-msft](https://github.com/hackean-msft)** |
| **[@JohnMcPMS](https://github.com/JohnMcPMS)** |
| **[@Madhusudhan-MSFT](https://github.com/Madhusudhan-MSFT)** |
| **[@msftrubengu](https://github.com/msftrubengu)** |
| **[@ranm-msft](https://github.com/ranm-msft)** |
| **[@stephengillie](https://github.com/stephengillie)** |
| **[@yao-msft](https://github.com/yao-msft)** |

| Community Moderators |
| -------------------- |
| **[@ImJoakim](https://github.com/ImJoakim)** |
| **[@ItzLevvie](https://github.com/ItzLevvie)** |
| **[@jedieaston](https://github.com/jedieaston)** |
| **[@mdanish-kh](https://github.com/mdanish-kh)** |
| **[@russellbanks](https://github.com/russellbanks)** |
| **[@taras-janea](https://github.com/taras-janea)** |
| **[@Trenly](https://github.com/Trenly)** |

## Emeritus Moderators

| Emeritus Moderators |
| ------------------- |
| **[@KaranKad](https://github.com/KaranKad)** |
| **[@OfficialEsco](https://github.com/OfficialEsco)** |
| **[@quhxl](https://github.com/quhxl)** |

# Information for Contributors

| Table outside moderators |
| ------------------------ |
| **[@outside-table](https://github.com/outside-table)** |
`;

const EXPECTED_ACTIVE_MODERATORS = [
  "amelbawa-msft",
  "denelon",
  "dkbennett",
  "florelis",
  "hackean-msft",
  "johnmcpms",
  "madhusudhan-msft",
  "msftrubengu",
  "ranm-msft",
  "stephengillie",
  "yao-msft",
  "imjoakim",
  "itzlevvie",
  "jedieaston",
  "mdanish-kh",
  "russellbanks",
  "taras-janea",
  "trenly",
];

describe("Domain: moderators", () => {
  test("parseModeratorLogins は Administrators と Community Moderators を小文字正規化して出現順に抽出する", () => {
    expect(parseModeratorLogins(MODERATION_DOC)).toEqual(EXPECTED_ACTIVE_MODERATORS);
  });

  test.each(["karankad", "officialesco", "quhxl", "outside-table", "someone-in-prose"])(
    "parseModeratorLogins は Moderators 節外（Emeritus・後続節・本文）の %s を含めない",
    (login) => {
      expect(parseModeratorLogins(MODERATION_DOC)).not.toContain(login);
    },
  );

  test.each<{ name: string; markdown: string; expected: string[] }>([
    {
      name: "## Moderators 見出しが無い",
      markdown: "# Doc\n\n| **[@denelon](https://github.com/denelon)** |\n",
      expected: [],
    },
    {
      name: "h1 見出しで節が終わる（Emeritus 節なし）",
      markdown: "## Moderators\n| **[@Denelon](x)** |\n# Next\n| **[@after-h1](x)** |\n",
      expected: ["denelon"],
    },
    {
      name: "### 小見出しでは節を終えず、重複を排除する",
      markdown:
        "## Moderators\n### Admins\n| **[@denelon](x)** |\n| **[@DENELON](x)** |\n### Community\n| **[@Trenly](x)** |\n",
      expected: ["denelon", "trenly"],
    },
    {
      name: "CRLF 改行",
      markdown:
        "## Moderators\r\n| **[@denelon](x)** |\r\n## Emeritus Moderators\r\n| **[@quhxl](x)** |\r\n",
      expected: ["denelon"],
    },
  ])("parseModeratorLogins: $name", ({ markdown, expected }) => {
    expect(parseModeratorLogins(markdown)).toEqual(expected);
  });

  test("内蔵フォールバック名簿は取得時点の Moderation.md 現役一覧と一致する", () => {
    expect([...FALLBACK_MODERATOR_LOGINS]).toEqual(EXPECTED_ACTIVE_MODERATORS);
  });

  test("resolveModeratorRoster は正常な Moderation.md から動的名簿を返す", () => {
    const roster = resolveModeratorRoster(MODERATION_DOC, "microsoft/winget-pkgs");
    expect(roster.source).toBe("moderation-doc");
    expect([...roster.logins]).toEqual(EXPECTED_ACTIVE_MODERATORS);
    expect(roster.fallbackReason).toBeUndefined();
  });

  test.each([
    {
      name: "取得失敗（Error）",
      input: new Error("network down"),
      reason: "取得に失敗しました: network down",
    },
    {
      name: `抽出人数が下限 ${MIN_MODERATOR_COUNT} 名未満`,
      input: "## Moderators\n| **[@denelon](x)** |\n| **[@trenly](x)** |\n",
      reason: `抽出人数 2 名が下限 ${MIN_MODERATOR_COUNT} 名未満です`,
    },
    {
      name: "フォーマット変更で 0 件",
      input: "# Totally different document\n",
      reason: "抽出人数 0 名",
    },
  ])("resolveModeratorRoster は $name の場合に内蔵フォールバックを返す", ({ input, reason }) => {
    const roster = resolveModeratorRoster(input, "microsoft/winget-pkgs");
    expect(roster.source).toBe("builtin-fallback");
    expect([...roster.logins]).toEqual([...FALLBACK_MODERATOR_LOGINS]);
    expect(roster.fallbackReason).toContain(reason);
  });

  test.each([
    {
      name: "出典リポジトリ（大小文字無視）",
      repository: "Microsoft/WinGet-Pkgs",
      source: "builtin-fallback",
    },
    { name: "別リポジトリ", repository: "example/other-pkgs", source: "association-only" },
  ])(
    "resolveModeratorRoster の内蔵名簿は出典リポジトリにだけ適用する: $name",
    ({ repository, source }) => {
      const roster = resolveModeratorRoster(new Error("not found"), repository);
      expect(roster.source).toBe(source);
      expect(roster.logins.size).toBe(
        source === "builtin-fallback" ? FALLBACK_MODERATOR_LOGINS.length : 0,
      );
      expect(roster.fallbackReason).toContain("not found");
    },
  );

  test("別リポジトリでは名簿掲載者でも対象リポジトリの authorAssociation だけで判定される", () => {
    const roster = resolveModeratorRoster(new Error("not found"), "example/other-pkgs");
    expect(isMaintainerActor("stephengillie", "NONE", roster.logins)).toBe(false);
    expect(isMaintainerActor("stephengillie", "COLLABORATOR", roster.logins)).toBe(true);
  });

  const moderators = new Set(["denelon", "trenly"]);
  test.each([
    {
      name: "名簿掲載（大小文字無視）・NONE",
      login: "Trenly",
      association: "NONE",
      expected: true,
    },
    {
      name: "名簿掲載・association 欠落",
      login: "denelon",
      association: undefined,
      expected: true,
    },
    { name: "名簿外・MEMBER", login: "new-hire", association: "MEMBER", expected: true },
    { name: "名簿外・COLLABORATOR", login: "new-mod", association: "COLLABORATOR", expected: true },
    { name: "名簿外・OWNER（小文字）", login: "owner", association: "owner", expected: true },
    {
      name: "名簿外・CONTRIBUTOR",
      login: "mamoreau-devolutions",
      association: "CONTRIBUTOR",
      expected: false,
    },
    { name: "名簿外・NONE", login: "xiaodilj-dev", association: "NONE", expected: false },
    {
      name: "login・association とも欠落",
      login: undefined,
      association: undefined,
      expected: false,
    },
  ])("isMaintainerActor: $name -> $expected", ({ login, association, expected }) => {
    expect(isMaintainerActor(login, association, moderators)).toBe(expected);
  });
});
