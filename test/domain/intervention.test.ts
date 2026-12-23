import { describe, expect, test } from "bun:test";
import {
  calculateFirstReviewMainstreamFrontier,
  classifyPrIntervention,
  DELETED_ACTOR_LABEL,
  FIRST_REVIEW_COHORT_ITEM_LIMIT,
  FIRST_REVIEW_COHORT_WINDOW_DAYS,
  FIRST_REVIEW_MAINSTREAM_MODE,
  type FirstReviewCohortCandidate,
  hasDeterministicAutomationManualEdit,
  isAdministrativePolicyCommandComment,
  isAutomationComment,
  isBotActor,
  isCiRerunCommandComment,
  isDeterministicAutomationComment,
  isSameActorLogin,
  summarizeInterventionFrontier,
} from "../../src/domain/intervention";
import {
  FIRST_REVIEW_COHORT_ITEM_LIMIT as DIRECT_FIRST_REVIEW_COHORT_ITEM_LIMIT,
  FIRST_REVIEW_COHORT_WINDOW_DAYS as DIRECT_FIRST_REVIEW_COHORT_WINDOW_DAYS,
  FIRST_REVIEW_MAINSTREAM_MODE as DIRECT_FIRST_REVIEW_MAINSTREAM_MODE,
  calculateFirstReviewMainstreamFrontier as directCalculateFirstReviewMainstreamFrontier,
} from "../../src/domain/mainstream-cohort";
import type {
  DepthsRow,
  PrInterventionActor,
  PrInterventionCommentInput,
} from "../../src/models/depths";

// 既存フィクスチャの人間アクターはすべて公式モデレーター扱いとし、従来の介入判定シナリオを維持する
const TEST_MODERATORS: ReadonlySet<string> = new Set([
  "fylorn",
  "kachakaran6",
  "maintainer",
  "matteozanettii",
  "reviewera",
  "reviewerb",
  "rodolphobrock",
  "scottlz0310-user",
  "stephengillie",
  "submitter",
  "trenly",
  "winget-automation",
]);

describe("Domain: intervention helpers", () => {
  test.each<{
    name: string;
    actor: PrInterventionActor | null | undefined;
    expected: boolean;
  }>([
    {
      name: "GraphQL Bot 型（[bot] なし login: copilot-pull-request-reviewer）",
      actor: { __typename: "Bot", login: "copilot-pull-request-reviewer" },
      expected: true,
    },
    {
      name: "GraphQL Bot 型（microsoft-github-policy-service）",
      actor: { __typename: "Bot", login: "microsoft-github-policy-service" },
      expected: true,
    },
    {
      name: "login 末尾が [bot]（__typename 省略時）",
      actor: { login: "github-actions[bot]" },
      expected: true,
    },
    {
      name: "User 型だが純粋ボット名（wingetbot）",
      actor: { __typename: "User", login: "wingetbot" },
      expected: true,
    },
    {
      name: "User 型の純粋ボット名（大文字混在）",
      actor: { __typename: "User", login: "WingetBot" },
      expected: true,
    },
    {
      name: "通常の人間ユーザー（stephengillie）",
      actor: { __typename: "User", login: "stephengillie" },
      expected: false,
    },
    {
      name: "削除済みアカウント（author === null）はボット扱いしない",
      actor: null,
      expected: false,
    },
    {
      name: "undefined はボット扱いしない",
      actor: undefined,
      expected: false,
    },
  ])("isBotActor: $name -> $expected", ({ actor, expected }) => {
    expect(isBotActor(actor)).toBe(expected);
  });

  test.each<{
    name: string;
    body: string | null | undefined;
    expected: boolean;
  }>([
    {
      name: "Deterministic automation ログを含む",
      body: "This manifest version has been depreciated. (Deterministic automation - build 1830.)",
      expected: true,
    },
    {
      name: "Manual Validation + Deterministic automation を含む",
      body: "Manual Validation ended with:\n> error\n(Deterministic automation - build 1831.)",
      expected: true,
    },
    {
      name: "人間の通常質問コメント",
      body: "Hi @user, Does this app have a privacy policy?",
      expected: false,
    },
    {
      name: "Waiver コマンドコメント",
      body: "@wingetbot waivers Add Policy-Test-1.2",
      expected: false,
    },
    {
      name: "null / undefined",
      body: null,
      expected: false,
    },
  ])("isDeterministicAutomationComment: $name -> $expected", ({ body, expected }) => {
    expect(isDeterministicAutomationComment(body)).toBe(expected);
  });

  test.each<{
    name: string;
    body: string | null | undefined;
    expected: boolean;
  }>([
    {
      name: "Deterministic automation ログを含む",
      body: "Defender race condition detected.\n\n(Deterministic automation - build 1838.)",
      expected: true,
    },
    {
      name: "Automated message ログを含む（#487178 実例相当）",
      body: "URL: [https:]//example.com/app.zip \nStatus Code: 200\n\n(Automated message - build 1838)",
      expected: true,
    },
    {
      name: "Markdown 引用行内のみに Automated message がある手動返信は自動コメント扱いしない",
      body: "Please replace the URL; the prior check was stale.\n\n> (Automated message - build 1838)",
      expected: false,
    },
    {
      name: "Markdown 引用行内のみに Deterministic automation がある手動返信は自動コメント扱いしない",
      body: "> Automatic Validation ended with:\n> (Deterministic automation - build 1838.)\n\nPlease fix the installer.",
      expected: false,
    },
    {
      name: "人間の通常質問コメント",
      body: "Hi @user, Does this app have a privacy policy?",
      expected: false,
    },
    {
      name: "null / undefined",
      body: undefined,
      expected: false,
    },
  ])("isAutomationComment: $name -> $expected", ({ body, expected }) => {
    expect(isAutomationComment(body)).toBe(expected);
  });

  test.each<[string, string | null | undefined, boolean]>([
    ["CLA Signed", "[Policy] CLA Signed", true],
    ["Reset Feedback", "[Policy] Reset Feedback", true],
    ["2 行の組", "[Policy] CLA Signed\r\n[Policy] Reset Feedback", true],
    ["大文字小文字と前後空白", "  [policy]   cla   signed \n\n", true],
    ["HTML コメント併記", "<!-- x -->\n[Policy] CLA Signed", true],
    ["差し戻し判断", "[Policy] Needs-Author-Feedback", false],
    ["差し戻し判断との併記", "[Policy] CLA Signed\n[Policy] Needs-Author-Feedback", false],
    ["説明文の併記", "[Policy] CLA Signed\nPlease fix the URL.", false],
    ["同じ行の追記", "[Policy] CLA Signed, but the hash is wrong", false],
    ["引用行", "> [Policy] CLA Signed", false],
    ["空文字", "", false],
    ["undefined", undefined, false],
  ])("isAdministrativePolicyCommandComment: %s", (_name, body, expected) => {
    expect(isAdministrativePolicyCommandComment(body)).toBe(expected);
  });

  test.each([
    ["事務コマンドだけなら未介入", [], undefined],
    [
      "後続のレビューは介入になる",
      [
        {
          submittedAt: "2026-12-20T00:00:00Z",
          authorAssociation: "MEMBER",
          author: { login: "maintainer" },
        },
      ],
      "2026-12-20T00:00:00.000Z",
    ],
  ])("classifyPrIntervention: %s", (_name, reviews, expectedAt) => {
    const summary = classifyPrIntervention(
      {
        author: { login: "submitter" },
        reviews,
        comments: [
          {
            createdAt: "2026-12-18T00:00:00Z",
            body: "[Policy] CLA Signed",
            author: { login: "maintainer" },
          },
        ],
      },
      TEST_MODERATORS,
    );
    expect(summary.ManualCommentCount).toBe(0);
    expect(summary.Intervened).toBe(expectedAt !== undefined);
    expect(summary.FirstHumanInterventionAt).toBe(expectedAt);
  });

  test.each<{
    name: string;
    body: string | null | undefined;
    expected: boolean;
  }>([
    { name: "@wingetbot run 単体", body: "@wingetbot run", expected: true },
    { name: "前後空白・改行・大文字混在", body: "  @WinGetBot   RUN \r\n", expected: true },
    {
      name: "HTML コメント付き @wingetbot run 単体",
      body: "@wingetbot run <!-- retry -->",
      expected: true,
    },
    {
      name: "Waiver コマンドは除外しない",
      body: "@wingetbot waivers Add Policy-Test-1.2",
      expected: false,
    },
    {
      name: "説明文併記の @wingetbot run は人間コメント扱い",
      body: "@wingetbot run\nThanks for fixing the URL!",
      expected: false,
    },
    {
      name: "通常コメント内の言及は除外しない",
      body: "Please trigger @wingetbot run",
      expected: false,
    },
    { name: "null / undefined", body: null, expected: false },
  ])("isCiRerunCommandComment: $name -> $expected", ({ body, expected }) => {
    expect(isCiRerunCommandComment(body)).toBe(expected);
  });

  test.each<{
    name: string;
    comment: PrInterventionCommentInput;
    prAuthor?: string | null;
    expected: boolean;
  }>([
    {
      name: "末尾に Edit: 追記＋lastEditedAt＋人間 editor がある（#439241 実例相当）",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:23:59Z",
        editor: { __typename: "User", login: "stephengillie" },
        body: "Manual Validation ended with:\n> error\n\n(Deterministic automation - build 1831.)\n\nEdit: My approval VMs have been having difficulty connecting to this host recently.",
      },
      prAuthor: "kachakaran6",
      expected: true,
    },
    {
      name: "末尾に *Edit: ...*（斜体）があり lastEditedAt 省略時も手動追記として検知",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        body: "Manual Validation ended with:\n(Deterministic automation - build 1831.)\n\n*Edit: My approval VMs have been having difficulty connecting to this host recently.*",
      },
      prAuthor: "kachakaran6",
      expected: true,
    },
    {
      name: "先頭（マーカー前）の非引用行に *Edit: が追記されている場合も検知",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        body: "*Edit: Please check installer URL.*\n\n(Deterministic automation - build 1831.)",
      },
      prAuthor: "kachakaran6",
      expected: true,
    },
    {
      name: "lastEditedAt が投稿後に更新され、editor が第三者人間なら本文途中編集でも検知",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:25:00Z",
        editor: { __typename: "User", login: "stephengillie" },
        body: "Manual note inserted above.\n(Deterministic automation - build 1831.)",
      },
      prAuthor: "kachakaran6",
      expected: true,
    },
    {
      name: "純粋な自動検証ログ（未編集・末尾改行と HTML コメントのみ）は除外",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: null,
        editor: null,
        body: "Automatic Validation ended with:\n(Deterministic automation - build 1831.)\n<!-- auto -->\n",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "引用ログ内に Edit: が含まれるだけの未編集コメントは誤検知しない",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: null,
        editor: null,
        body: "Automatic Validation ended with:\n> Edit: something in installer output\n(Deterministic automation - build 1831.)",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "lastEditedAt が createdAt と同一時刻かつ追記なしは未編集として除外",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:23:43Z",
        editor: { __typename: "User", login: "stephengillie" },
        body: "Automatic Validation ended with: (Deterministic automation - build 1831.)",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "ボット（__typename: Bot）による自動編集は人間介入と誤検知しない",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:24:00Z",
        editor: { __typename: "Bot", login: "winget-automation" },
        body: "Automatic Validation ended with:\n(Deterministic automation - build 1831.)\nEdit: Automated retry note",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "純粋ボット名（wingetbot / [bot]）による自動編集も人間介入と誤検知しない",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:24:00Z",
        editor: { __typename: "User", login: "wingetbot" },
        body: "(Deterministic automation - build 1831.)\nUpdated by bot",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "PR 作成者本人による編集は第三者介入とみなさない",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:24:00Z",
        editor: { __typename: "User", login: "Kachakaran6" },
        body: "(Deterministic automation - build 1831.)\nEdit: Fixed by author",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "元投稿者がボット（wingetbot）でも第三者人間 editor が投稿後に編集した場合は検知",
      comment: {
        author: { __typename: "User", login: "wingetbot" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: "2026-10-30T20:24:10Z",
        editor: { __typename: "User", login: "stephengillie" },
        body: "(Deterministic automation - build 1831.)\n\nEdit: Needs manual host check.",
      },
      prAuthor: "kachakaran6",
      expected: true,
    },
    {
      name: "元投稿者がボットで未編集のまま末尾テキストを含む場合は誤検知しない",
      comment: {
        author: { __typename: "User", login: "wingetbot" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: null,
        editor: null,
        body: "(Deterministic automation - build 1831.)\n\nGenerated automatically.",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "元投稿者が PR 作成者本人で未編集の引用追記を含む場合は誤検知しない",
      comment: {
        author: { __typename: "User", login: "kachakaran6" },
        createdAt: "2026-10-30T20:23:43Z",
        lastEditedAt: null,
        editor: null,
        body: "> (Deterministic automation - build 1831.)\n\nI fixed the URL.",
      },
      prAuthor: "kachakaran6",
      expected: false,
    },
    {
      name: "Automated message の未編集コメントは除外（#487178 実例相当）",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-11-23T14:17:10Z",
        lastEditedAt: null,
        editor: null,
        body: "URL: [https:]//example.com/app.zip \nStatus Code: 200\n\n(Automated message - build 1838)",
      },
      prAuthor: "submitter",
      expected: false,
    },
    {
      name: "Automated message に人間が Edit: を手動追記した場合は人間介入として検知",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        createdAt: "2026-11-23T14:17:10Z",
        lastEditedAt: "2026-11-23T14:25:00Z",
        editor: { __typename: "User", login: "stephengillie" },
        body: "URL: [https:]//example.com/app.zip \nStatus Code: 200\n\n(Automated message - build 1838)\n\nEdit: Verified upstream release.",
      },
      prAuthor: "submitter",
      expected: true,
    },
  ])(
    "hasDeterministicAutomationManualEdit: $name -> $expected",
    ({ comment, prAuthor, expected }) => {
      expect(hasDeterministicAutomationManualEdit(comment, prAuthor)).toBe(expected);
    },
  );

  test("isSameActorLogin は大小文字無視で比較し、作成者不明時は false を返す", () => {
    expect(isSameActorLogin("Alice", "alice")).toBe(true);
    expect(isSameActorLogin("bob", "alice")).toBe(false);
    expect(isSameActorLogin("alice", null)).toBe(false);
    expect(isSameActorLogin(null, "alice")).toBe(false);
  });
});

describe("Domain: classifyPrIntervention", () => {
  test("ボットレビュー・本人コメント・自動検証ログ・セルフアサインのみの場合は完全未着手（Intervened=false）", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        assignees: { nodes: [{ __typename: "User", login: "SubMitter" }] },
        reviews: {
          nodes: [
            {
              author: { __typename: "Bot", login: "copilot-pull-request-reviewer" },
              state: "COMMENTED",
            },
            { author: { __typename: "User", login: "submitter" }, state: "COMMENTED" },
          ],
        },
        comments: {
          nodes: [
            {
              author: { __typename: "Bot", login: "microsoft-github-policy-service" },
              body: "CLA check",
            },
            { author: { __typename: "User", login: "wingetbot" }, body: "@wingetbot run" },
            {
              author: { __typename: "User", login: "submitter" },
              body: "@microsoft-github-policy-service agree",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "Automatic Validation ended with: (Deterministic automation - build 1830.)",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary).toEqual({
      Intervened: false,
      ThirdPartyAssignees: [],
      HumanReviewCount: 0,
      ManualCommentCount: 0,
    });
  });

  test("stephengillie の自動ログと人間コメントが混在する場合は、人間コメントのみをカウントして介入済みとする", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "fylorn" },
        assignees: { nodes: [] },
        reviews: { nodes: [] },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "This manifest version has been depreciated. (Deterministic automation - build 1830.)",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "Hi @fylorn, Does it have a privacy policy?",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary).toEqual({
      Intervened: true,
      ThirdPartyAssignees: [],
      HumanReviewCount: 0,
      ManualCommentCount: 1,
      PrimaryBadge: {
        Kind: "comment",
        Actor: "stephengillie",
        Label: "コメント済: stephengillie",
      },
    });
  });

  test("自動検証ログにメンテナの手動追記（Edit:＋lastEditedAt）がある場合は人間介入と判定し、編集日時を FirstHumanInterventionAt とする", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "kachakaran6" },
        assignees: { nodes: [] },
        reviews: { nodes: [] },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-10-30T05:01:16Z",
              lastEditedAt: null,
              editor: null,
              body: "This manifest version has been depreciated. (Deterministic automation - build 1830.)",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-10-30T20:23:43Z",
              lastEditedAt: "2026-10-31T01:00:00Z",
              editor: { __typename: "User", login: "stephengillie" },
              body: "Manual Validation ended with:\n> error\n\n(Deterministic automation - build 1831.)\n\n*Edit: My approval VMs have been having difficulty connecting to this host recently.*",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary).toEqual({
      Intervened: true,
      ThirdPartyAssignees: [],
      HumanReviewCount: 0,
      ManualCommentCount: 1,
      PrimaryBadge: {
        Kind: "comment",
        Actor: "stephengillie",
        Label: "コメント済: stephengillie",
      },
      FirstHumanInterventionAt: "2026-10-31T01:00:00.000Z",
      FirstInterventionKind: "comment",
      FirstInterventionActor: "stephengillie",
    });
  });

  test("自動検証ログがボットアカウントにより自動編集された場合は人間介入として誤検知しない", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "kachakaran6" },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-10-30T20:23:43Z",
              lastEditedAt: "2026-10-30T20:24:10Z",
              editor: { __typename: "Bot", login: "github-actions[bot]" },
              body: "Manual Validation ended with:\n(Deterministic automation - build 1831.)\nEdit: Automated sync",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary).toEqual({
      Intervened: false,
      ThirdPartyAssignees: [],
      HumanReviewCount: 0,
      ManualCommentCount: 0,
    });
  });

  test("元投稿者がボット（wingetbot）または PR 作成者本人の自動検証ログでも、第三者人間 editor による投稿後編集は人間介入として検知する", () => {
    const summaryFromBot = classifyPrIntervention(
      {
        author: { __typename: "User", login: "kachakaran6" },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "wingetbot" },
              createdAt: "2026-10-30T20:23:43Z",
              lastEditedAt: "2026-10-30T20:25:00Z",
              editor: { __typename: "User", login: "maintainer" },
              body: "Validation output:\n(Deterministic automation - build 1831.)\n\nEdit: Retrying after host maintenance.",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summaryFromBot).toEqual({
      Intervened: true,
      ThirdPartyAssignees: [],
      HumanReviewCount: 0,
      ManualCommentCount: 1,
      PrimaryBadge: {
        Kind: "comment",
        Actor: "maintainer",
        Label: "コメント済: maintainer",
      },
      FirstHumanInterventionAt: "2026-10-30T20:25:00.000Z",
      FirstInterventionKind: "comment",
      FirstInterventionActor: "maintainer",
    });

    const summaryFromAuthor = classifyPrIntervention(
      {
        author: { __typename: "User", login: "kachakaran6" },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "kachakaran6" },
              createdAt: "2026-10-30T20:23:43Z",
              lastEditedAt: "2026-10-30T21:00:00Z",
              editor: { __typename: "User", login: "stephengillie" },
              body: "> (Deterministic automation - build 1831.)\n\nEdit: Confirmed by maintainer.",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summaryFromAuthor.Intervened).toBe(true);
    expect(summaryFromAuthor.ManualCommentCount).toBe(1);
    expect(summaryFromAuthor.PrimaryBadge?.Actor).toBe("stephengillie");
    expect(summaryFromAuthor.FirstHumanInterventionAt).toBe("2026-10-30T21:00:00.000Z");
  });

  test.each<{
    name: string;
    state: string;
  }>([
    { name: "APPROVED", state: "APPROVED" },
    { name: "CHANGES_REQUESTED", state: "CHANGES_REQUESTED" },
    { name: "COMMENTED", state: "COMMENTED" },
    { name: "DISMISSED", state: "DISMISSED" },
  ])("人間レビュー（state=$state）は介入済みと判定する", ({ state }) => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        reviews: {
          nodes: [{ author: { __typename: "User", login: "stephengillie" }, state }],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary.Intervened).toBe(true);
    expect(summary.HumanReviewCount).toBe(1);
    expect(summary.PrimaryBadge).toEqual({
      Kind: "review",
      Actor: "stephengillie",
      Label: `レビュー済: stephengillie (${state})`,
      ReviewState: state,
    });
  });

  test("CI 自動復旧コメント（Defender race condition）・Automated message・@wingetbot run 単体・第三者アサインのみの場合は未着手（Intervened=false, #464302/#487178/#483527 相当）", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "scottlz0310-user" },
        assignees: {
          nodes: [
            { __typename: "User", login: "scottlz0310-user" },
            { __typename: "User", login: "stephengillie" },
          ],
        },
        reviews: { nodes: [] },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-11-20T05:38:51Z",
              lastEditedAt: null,
              editor: null,
              body: "Automatic Validation ended with: \n> Start: MpScan(MP_FEATURE_SUPPORTED)\n> ERROR: Another scan already in progress\n> \nDefender race condition detected.\n\n(Deterministic automation - build 1838.)",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-11-23T14:17:10Z",
              lastEditedAt: null,
              editor: null,
              body: "URL: [https:]//example.com/app.zip \nStatus Code: 200\n\n(Automated message - build 1838)",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-11-23T17:20:36Z",
              lastEditedAt: null,
              editor: null,
              body: "@wingetbot run",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary).toEqual({
      Intervened: false,
      ThirdPartyAssignees: ["stephengillie"],
      HumanReviewCount: 0,
      ManualCommentCount: 0,
    });
  });

  test.each<{
    name: string;
    body: string;
  }>([
    {
      name: "末尾で Automated message を引用した手動返信",
      body: "Please replace the URL; the prior check was stale.\n\n> (Automated message - build 1838)",
    },
    {
      name: "先頭で Deterministic automation を引用した手動返信",
      body: "> Automatic Validation ended with:\n> (Deterministic automation - build 1838.)\n\nPlease update the download link.",
    },
  ])(
    "メンテナが自動ログを Markdown 引用した手動コメントは介入済みとして扱う: $name",
    ({ body }) => {
      const summary = classifyPrIntervention(
        {
          author: { __typename: "User", login: "submitter" },
          assignees: { nodes: [] },
          reviews: { nodes: [] },
          comments: {
            nodes: [
              {
                author: { __typename: "User", login: "stephengillie" },
                createdAt: "2026-11-24T01:00:00Z",
                lastEditedAt: null,
                editor: null,
                body,
              },
            ],
          },
        },
        TEST_MODERATORS,
      );

      expect(summary).toEqual({
        Intervened: true,
        ThirdPartyAssignees: [],
        HumanReviewCount: 0,
        ManualCommentCount: 1,
        PrimaryBadge: {
          Kind: "comment",
          Actor: "stephengillie",
          Label: "コメント済: stephengillie",
        },
        FirstHumanInterventionAt: "2026-11-24T01:00:00.000Z",
        FirstInterventionKind: "comment",
        FirstInterventionActor: "stephengillie",
      });
    },
  );

  test("代表バッジの優先順は レビュー > コメント で、レビュー複数時は最新を優先する", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        assignees: { nodes: [{ login: "trenly" }] },
        reviews: {
          nodes: [
            { author: { __typename: "User", login: "reviewerA" }, state: "COMMENTED" },
            { author: { __typename: "User", login: "reviewerB" }, state: "APPROVED" },
          ],
        },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "@wingetbot waivers Add Policy-Test-1.2",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary.Intervened).toBe(true);
    expect(summary.HumanReviewCount).toBe(2);
    expect(summary.ManualCommentCount).toBe(1);
    expect(summary.ThirdPartyAssignees).toEqual(["trenly"]);
    expect(summary.PrimaryBadge).toEqual({
      Kind: "review",
      Actor: "reviewerB",
      Label: "レビュー済: reviewerB (APPROVED)",
      ReviewState: "APPROVED",
    });
  });

  test("削除済みアカウント（author === null）でも特権 authorAssociation のコメントは介入済みとする", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        comments: {
          nodes: [{ author: null, authorAssociation: "MEMBER", body: "Legacy review comment" }],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary.Intervened).toBe(true);
    expect(summary.ManualCommentCount).toBe(1);
    expect(summary.PrimaryBadge).toEqual({
      Kind: "comment",
      Actor: DELETED_ACTOR_LABEL,
      Label: `コメント済: ${DELETED_ACTOR_LABEL}`,
    });
  });

  test.each([
    { name: "authorAssociation 欠落", authorAssociation: undefined },
    { name: "authorAssociation = NONE", authorAssociation: "NONE" },
  ])(
    "削除済みアカウント（author === null）の非特権コメント・レビューはメンテナ確認不能のため未介入とする: $name",
    ({ authorAssociation }) => {
      const summary = classifyPrIntervention(
        {
          author: { __typename: "User", login: "submitter" },
          reviews: { nodes: [{ author: null, authorAssociation, state: "COMMENTED" }] },
          comments: { nodes: [{ author: null, authorAssociation, body: "Legacy review comment" }] },
        },
        TEST_MODERATORS,
      );

      expect(summary.Intervened).toBe(false);
      expect(summary.HumanReviewCount).toBe(0);
      expect(summary.ManualCommentCount).toBe(0);
    },
  );
});

describe("Domain: classifyPrIntervention（公式メンテナ／モデレーター限定）", () => {
  const moderators: ReadonlySet<string> = new Set(["stephengillie", "trenly"]);
  const prAuthor = { __typename: "User", login: "submitter" };

  test.each([
    {
      name: "#495135: 一般ユーザー（NONE）のコメント",
      reviews: [],
      comments: [
        {
          author: { __typename: "User", login: "xiaodilj-dev" },
          authorAssociation: "NONE",
          body: "Any update?",
          createdAt: "2026-12-04T02:10:30Z",
        },
      ],
    },
    {
      name: "#496275: 一般ユーザー（NONE）の APPROVED レビュー",
      reviews: [
        {
          author: { __typename: "User", login: "limonmohammad964-netizen" },
          authorAssociation: "NONE",
          state: "APPROVED",
          submittedAt: "2026-12-03T17:44:57Z",
        },
      ],
      comments: [],
    },
    {
      name: "#472454: 名簿外 CONTRIBUTOR のコメント",
      reviews: [],
      comments: [
        {
          author: { __typename: "User", login: "mamoreau-devolutions" },
          authorAssociation: "CONTRIBUTOR",
          body: "Friendly ping",
          createdAt: "2026-12-02T20:46:33Z",
        },
      ],
    },
  ])("非メンテナの介入は除外して未介入とする: $name", ({ reviews, comments }) => {
    const summary = classifyPrIntervention(
      { author: prAuthor, reviews: { nodes: reviews }, comments: { nodes: comments } },
      moderators,
    );

    expect(summary.Intervened).toBe(false);
    expect(summary.HumanReviewCount).toBe(0);
    expect(summary.ManualCommentCount).toBe(0);
    expect(summary.PrimaryBadge).toBeUndefined();
    expect(summary.FirstHumanInterventionAt).toBeUndefined();
  });

  test.each([
    { name: "名簿掲載（大小文字無視）・NONE", login: "Trenly", authorAssociation: "NONE" },
    {
      name: "名簿外・MEMBER（名簿更新ラグ吸収）",
      login: "new-member",
      authorAssociation: "MEMBER",
    },
    { name: "名簿外・COLLABORATOR", login: "new-mod", authorAssociation: "COLLABORATOR" },
    { name: "名簿外・OWNER", login: "repo-owner", authorAssociation: "OWNER" },
  ])("メンテナのレビュー・コメントは介入として扱う: $name", ({ login, authorAssociation }) => {
    const summary = classifyPrIntervention(
      {
        author: prAuthor,
        reviews: {
          nodes: [
            {
              author: { __typename: "User", login },
              authorAssociation,
              state: "CHANGES_REQUESTED",
              submittedAt: "2026-12-02T00:00:00Z",
            },
          ],
        },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login },
              authorAssociation,
              body: "Please fix the manifest",
              createdAt: "2026-12-01T00:00:00Z",
            },
          ],
        },
      },
      moderators,
    );

    expect(summary.Intervened).toBe(true);
    expect(summary.HumanReviewCount).toBe(1);
    expect(summary.ManualCommentCount).toBe(1);
    expect(summary.FirstHumanInterventionAt).toBe("2026-12-01T00:00:00.000Z");
    expect(summary.FirstInterventionActor).toBe(login);
  });

  test("一般ユーザーの先行コメントより後のメンテナコメントを初回介入日時・代表バッジとする", () => {
    const summary = classifyPrIntervention(
      {
        author: prAuthor,
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "random-user" },
              authorAssociation: "NONE",
              body: "+1",
              createdAt: "2026-12-01T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              authorAssociation: "COLLABORATOR",
              body: "Validation failed, please check the installer.",
              createdAt: "2026-12-03T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "another-user" },
              authorAssociation: "CONTRIBUTOR",
              body: "Same here",
              createdAt: "2026-12-04T00:00:00Z",
            },
          ],
        },
      },
      moderators,
    );

    expect(summary.ManualCommentCount).toBe(1);
    expect(summary.FirstHumanInterventionAt).toBe("2026-12-03T00:00:00.000Z");
    expect(summary.FirstInterventionActor).toBe("stephengillie");
    expect(summary.PrimaryBadge?.Actor).toBe("stephengillie");
  });

  test.each<{ name: string; comment: PrInterventionCommentInput; actor: string | null }>([
    {
      name: "ボット投稿を名簿掲載の編集者が編集",
      comment: {
        author: { __typename: "Bot", login: "github-actions" },
        authorAssociation: "NONE",
        body: "Bot message",
        createdAt: "2026-12-01T00:00:00Z",
        lastEditedAt: "2026-12-02T00:00:00Z",
        editor: { __typename: "User", login: "trenly" },
      },
      actor: "trenly",
    },
    {
      name: "ボット投稿を名簿掲載前の権限者が編集（他人のコメント編集には書き込み権限が必要）",
      comment: {
        author: { __typename: "Bot", login: "github-actions" },
        authorAssociation: "NONE",
        body: "Bot message",
        createdAt: "2026-12-01T00:00:00Z",
        lastEditedAt: "2026-12-02T00:00:00Z",
        editor: { __typename: "User", login: "new-collaborator" },
      },
      actor: "new-collaborator",
    },
    {
      name: "名簿掲載者の自動コメントを別の権限者が編集",
      comment: {
        author: { __typename: "User", login: "stephengillie" },
        authorAssociation: "COLLABORATOR",
        body: "(Automated message - this PR has a broken URL)",
        createdAt: "2026-12-01T00:00:00Z",
        lastEditedAt: "2026-12-02T00:00:00Z",
        editor: { __typename: "User", login: "new-collaborator" },
      },
      actor: "new-collaborator",
    },
    {
      name: "一般ユーザーが自動ログ風コメントに手動追記（投稿者本人が実効アクター）",
      comment: {
        author: { __typename: "User", login: "random-user" },
        authorAssociation: "NONE",
        body: "(Deterministic automation) Validation failed. Edit: please look at this",
        createdAt: "2026-12-01T00:00:00Z",
      },
      actor: null,
    },
  ])("編集・追記されたコメントは実効アクターで判定する: $name", ({ comment, actor }) => {
    const summary = classifyPrIntervention(
      { author: prAuthor, comments: { nodes: [comment] } },
      moderators,
    );

    expect(summary.Intervened).toBe(actor !== null);
    expect(summary.FirstInterventionActor).toBe(actor ?? undefined);
  });
});

describe("Domain: summarizeInterventionFrontier", () => {
  test("種別内訳・アクター内訳・経過日数を正しく集計する", () => {
    const makeRow = (
      num: number,
      createdAt: string,
      badge?: DepthsRow["Intervention"],
    ): DepthsRow => ({
      PR: `#${num}`,
      Number: num,
      作成日時: createdAt,
      更新日時: createdAt,
      CreatedAt: createdAt,
      UpdatedAt: createdAt,
      タイトル: `PR ${num}`,
      Title: `PR ${num}`,
      Url: `https://example.com/${num}`,
      Intervention: badge,
    });

    const rows: DepthsRow[] = [
      makeRow(101, "2026-10-01T00:00:00Z", {
        Intervened: true,
        ThirdPartyAssignees: [],
        HumanReviewCount: 1,
        ManualCommentCount: 0,
        PrimaryBadge: {
          Kind: "review",
          Actor: "matteozanettii",
          Label: "レビュー済: matteozanettii (APPROVED)",
          ReviewState: "APPROVED",
        },
      }),
      makeRow(102, "2026-10-02T00:00:00Z", {
        Intervened: true,
        ThirdPartyAssignees: [],
        HumanReviewCount: 0,
        ManualCommentCount: 2,
        PrimaryBadge: {
          Kind: "comment",
          Actor: "stephengillie",
          Label: "コメント済: stephengillie",
        },
      }),
      makeRow(103, "2026-10-03T00:00:00Z", {
        Intervened: true,
        ThirdPartyAssignees: ["stephengillie"],
        HumanReviewCount: 0,
        ManualCommentCount: 0,
        PrimaryBadge: {
          Kind: "assignee",
          Actor: "stephengillie",
          Label: "アサイン済: stephengillie",
        },
      }),
    ];

    const summary = summarizeInterventionFrontier(rows, "2026-10-11T00:00:00Z");
    expect(summary.count).toBe(3);
    expect(summary.head?.Number).toBe(101);
    expect(summary.headElapsedDays).toBe(10);
    expect(summary.kindCounts).toEqual({ review: 1, comment: 1, assignee: 1 });
    expect(summary.actorCounts).toEqual([
      { login: "stephengillie", count: 2 },
      { login: "matteozanettii", count: 1 },
    ]);
  });
});

describe("Domain: FirstHumanInterventionAt & calculateFirstReviewMainstreamFrontier", () => {
  const NOW = "2026-11-17T00:00:00Z";

  test("ボット・本人コメント・自動コメント・CI再実行コマンド・第三者アサインを除外し、レビューと手動コメントの中から最古の介入日時を特定する", () => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        assignees: {
          nodes: [
            { __typename: "User", login: "submitter" },
            { __typename: "User", login: "reviewerA" },
          ],
        },
        reviews: {
          nodes: [
            {
              author: { __typename: "Bot", login: "microsoft-github-policy-service" },
              state: "APPROVED",
              submittedAt: "2026-11-01T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "reviewerB" },
              state: "APPROVED",
              submittedAt: "2026-11-14T12:00:00Z",
            },
          ],
        },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "submitter" },
              body: "@microsoft-github-policy-service agree",
              createdAt: "2026-11-02T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "Bad manifest (Deterministic automation - build 123.)",
              createdAt: "2026-11-05T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "URL: https://example.com/a.zip\nStatus Code: 200\n\n(Automated message - build 1838)",
              createdAt: "2026-11-08T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "@wingetbot run",
              createdAt: "2026-11-10T00:00:00Z",
            },
            {
              author: { __typename: "User", login: "stephengillie" },
              body: "Hi, please fix installer URL.",
              createdAt: "2026-11-12T06:00:00Z",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary.Intervened).toBe(true);
    expect(summary.ThirdPartyAssignees).toEqual(["reviewerA"]);
    expect(summary.FirstHumanInterventionAt).toBe("2026-11-12T06:00:00.000Z");
    expect(summary.FirstInterventionKind).toBe("comment");
    expect(summary.FirstInterventionActor).toBe("stephengillie");
  });

  const makeCandidate = (
    number: number,
    createdAt: string,
    firstInterventionAt: string,
    state: "OPEN" | "MERGED" = "OPEN",
  ): FirstReviewCohortCandidate => ({
    number,
    title: `New package #${number}`,
    url: `https://github.com/microsoft/winget-pkgs/pull/${number}`,
    state,
    author: `author-${number}`,
    commitCount: 1,
    createdAt,
    mergedAt: state === "MERGED" ? firstInterventionAt : null,
    intervention: {
      Intervened: true,
      ThirdPartyAssignees: [],
      HumanReviewCount: 1,
      ManualCommentCount: 0,
      FirstHumanInterventionAt: firstInterventionAt,
      FirstInterventionKind: "review",
      FirstInterventionActor: "stephengillie",
    },
  });

  test("0 件時は NaN や例外を出さず安全に null/0 を返す", () => {
    const frontier = calculateFirstReviewMainstreamFrontier([], NOW);
    expect(frontier).toEqual({
      Mode: FIRST_REVIEW_MAINSTREAM_MODE,
      WindowDays: 7,
      CohortCount: 0,
      OpenCount: 0,
      MergedCount: 0,
      MedianCreatedAt: null,
      LagDays: null,
      OldestCreatedAt: null,
      NewestCreatedAt: null,
      Items: [],
    });
  });

  test("1 件時はその起票日時を中央値とする", () => {
    const frontier = calculateFirstReviewMainstreamFrontier(
      [makeCandidate(1, "2026-10-10T00:00:00Z", "2026-11-16T00:00:00Z", "MERGED")],
      NOW,
    );
    expect(frontier.CohortCount).toBe(1);
    expect(frontier.OpenCount).toBe(0);
    expect(frontier.MergedCount).toBe(1);
    expect(frontier.MedianCreatedAt).toBe("2026-10-10T00:00:00.000Z");
    expect(frontier.LagDays).toBe(38);
  });

  test("奇数件（3件）・オープン＋マージ済み合算で起票日時中央値を算出し、7日窓外を除外する", () => {
    const frontier = calculateFirstReviewMainstreamFrontier(
      [
        // 窓外（8日前に初回介入済み）→ 除外される
        makeCandidate(10, "2026-09-01T00:00:00Z", "2026-11-09T00:00:00Z", "OPEN"),
        // 窓内の 3 件（10/01 MERGED, 10/10 OPEN, 10/20 MERGED → 中央値は 10/10）
        makeCandidate(11, "2026-10-20T00:00:00Z", "2026-11-12T00:00:00Z", "MERGED"),
        makeCandidate(12, "2026-10-01T00:00:00Z", "2026-11-15T00:00:00Z", "MERGED"),
        makeCandidate(13, "2026-10-10T00:00:00Z", "2026-11-16T00:00:00Z", "OPEN"),
      ],
      NOW,
    );
    expect(frontier.CohortCount).toBe(3);
    expect(frontier.OpenCount).toBe(1);
    expect(frontier.MergedCount).toBe(2);
    expect(frontier.MedianCreatedAt).toBe("2026-10-10T00:00:00.000Z");
    expect(frontier.LagDays).toBe(38);
    expect(frontier.Items?.map((i) => i.Number)).toEqual([13, 12, 11]);
  });

  test("偶数件（4件）は中央2件の平均起票日時を算出し、同一PRのOPEN/MERGED重複はMERGEDを優先する", () => {
    const frontier = calculateFirstReviewMainstreamFrontier(
      [
        makeCandidate(21, "2026-10-02T00:00:00Z", "2026-11-12T00:00:00Z", "OPEN"),
        makeCandidate(22, "2026-10-10T00:00:00Z", "2026-11-13T00:00:00Z", "OPEN"),
        makeCandidate(23, "2026-10-12T00:00:00Z", "2026-11-14T00:00:00Z", "OPEN"),
        makeCandidate(23, "2026-10-12T00:00:00Z", "2026-11-14T00:00:00Z", "MERGED"),
        makeCandidate(24, "2026-10-20T00:00:00Z", "2026-11-15T00:00:00Z", "MERGED"),
      ],
      NOW,
    );
    expect(frontier.CohortCount).toBe(4);
    expect(frontier.OpenCount).toBe(2);
    expect(frontier.MergedCount).toBe(2);
    // 10/10 00:00 と 10/12 00:00 の中点 → 10/11 00:00
    expect(frontier.MedianCreatedAt).toBe("2026-10-11T00:00:00.000Z");
    expect(frontier.LagDays).toBe(37);
  });

  test("第三者 Assignees が付与されているだけでレビューも手動コメントも無い PR は未介入かつ主戦場コホート対象外となる", () => {
    const intervention = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        assignees: { nodes: [{ __typename: "User", login: "stephengillie" }] },
        reviews: { nodes: [] },
        comments: { nodes: [] },
      },
      TEST_MODERATORS,
    );
    expect(intervention.Intervened).toBe(false);
    expect(intervention.ThirdPartyAssignees).toEqual(["stephengillie"]);
    expect(intervention.PrimaryBadge).toBeUndefined();
    expect(intervention.FirstHumanInterventionAt).toBeUndefined();

    const frontier = calculateFirstReviewMainstreamFrontier(
      [
        {
          number: 31,
          title: "Assignee only PR",
          url: "https://github.com/microsoft/winget-pkgs/pull/31",
          state: "OPEN",
          author: "submitter",
          commitCount: 1,
          createdAt: "2026-10-08T00:00:00Z",
          intervention,
        },
      ],
      NOW,
    );
    expect(frontier.CohortCount).toBe(0);
    expect(frontier.MedianCreatedAt).toBeNull();
  });

  test.each<{
    name: string;
    author: { __typename?: string | null; login?: string | null };
    body: string;
  }>([
    {
      name: "メンテナ (stephengillie) の未編集 Deterministic automation（非推奨マニフェスト指摘）",
      author: { __typename: "User", login: "stephengillie" },
      body: "This manifest version has been depreciated. Please use version `1.28.0`. (Deterministic automation - build 1830.)",
    },
    {
      name: "メンテナ (stephengillie) の未編集 Deterministic automation（Defender race condition）",
      author: { __typename: "User", login: "stephengillie" },
      body: "Automatic Validation ended with:\n> ERROR: Another scan already in progress\nDefender race condition detected.\n\n(Deterministic automation - build 1838.)",
    },
    {
      name: "メンテナ (stephengillie) の未編集 Automated message（URL チェック）",
      author: { __typename: "User", login: "stephengillie" },
      body: "URL: [https:]//example.com/a.zip\nStatus Code: 200\n\n(Automated message - build 1838)",
    },
    {
      name: "メンテナによる @wingetbot run 単体コメント",
      author: { __typename: "User", login: "stephengillie" },
      body: "@wingetbot run",
    },
    {
      name: "純粋 Bot (wingetbot) の自動コメント",
      author: { __typename: "User", login: "wingetbot" },
      body: "This manifest version has been depreciated. (Deterministic automation - build 1830.)",
    },
  ])("自動コメント・CI再実行ノイズの統一除外: $name", ({ author, body }) => {
    const summary = classifyPrIntervention(
      {
        author: { __typename: "User", login: "submitter" },
        assignees: { nodes: [] },
        reviews: { nodes: [] },
        comments: {
          nodes: [
            {
              author,
              createdAt: "2026-10-30T06:18:49Z",
              body,
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(summary.Intervened).toBe(false);
    expect(summary.ManualCommentCount).toBe(0);
    expect(summary.HumanReviewCount).toBe(0);
    expect(summary.FirstHumanInterventionAt).toBeUndefined();
    expect(summary.PrimaryBadge).toBeUndefined();
  });

  test("10/30 に自動指摘があっても、11/18 にレビュー承認された PR の主戦場ライン初回人間介入日時は 11/18 のまま維持される（#440856 相当）", () => {
    const intervention = classifyPrIntervention(
      {
        author: { __typename: "User", login: "rodolphobrock" },
        assignees: { nodes: [] },
        reviews: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              state: "APPROVED",
              submittedAt: "2026-11-18T17:50:15Z",
            },
          ],
        },
        comments: {
          nodes: [
            {
              author: { __typename: "User", login: "stephengillie" },
              createdAt: "2026-10-30T06:42:36Z",
              body: "This manifest version has been depreciated. (Deterministic automation - build 1830.)",
            },
          ],
        },
      },
      TEST_MODERATORS,
    );

    expect(intervention.Intervened).toBe(true);
    expect(intervention.HumanReviewCount).toBe(1);
    expect(intervention.ManualCommentCount).toBe(0);
    expect(intervention.FirstHumanInterventionAt).toBe("2026-11-18T17:50:15.000Z");
    expect(intervention.FirstInterventionKind).toBe("review");

    const frontier = calculateFirstReviewMainstreamFrontier(
      [
        {
          number: 440856,
          title: "New package",
          url: "https://github.com/microsoft/winget-pkgs/pull/440856",
          state: "MERGED",
          author: "rodolphobrock",
          commitCount: 2,
          createdAt: "2026-09-24T23:48:53Z",
          mergedAt: "2026-11-18T17:50:19Z",
          intervention,
        },
      ],
      "2026-11-19T05:00:00Z",
    );
    expect(frontier.CohortCount).toBe(1);
    expect(frontier.MergedCount).toBe(1);
    expect(frontier.MedianCreatedAt).toBe("2026-09-24T23:48:53.000Z");
  });

  test("mainstream-cohort.ts のエクスポートと intervention.ts の互換 re-export が完全一致する", () => {
    expect(FIRST_REVIEW_MAINSTREAM_MODE).toBe(DIRECT_FIRST_REVIEW_MAINSTREAM_MODE);
    expect(FIRST_REVIEW_COHORT_WINDOW_DAYS).toBe(DIRECT_FIRST_REVIEW_COHORT_WINDOW_DAYS);
    expect(FIRST_REVIEW_COHORT_ITEM_LIMIT).toBe(DIRECT_FIRST_REVIEW_COHORT_ITEM_LIMIT);
    expect(calculateFirstReviewMainstreamFrontier).toBe(
      directCalculateFirstReviewMainstreamFrontier,
    );
  });
});
