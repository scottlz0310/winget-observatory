import { describe, expect, test } from "bun:test";
import type { ObservatoryLookupContext } from "../../src/domain/pr-lookup";
import {
  buildStatusBadgesHtml,
  escapeLookupHtml,
  formatLookupApiError,
  formatLookupElapsedText,
  formatLookupJstDate,
  formatLookupJstDateTime,
  renderLookupResultHtml,
  toLookupPrData,
} from "../../src/domain/pr-lookup-presenter";

const baseContext: ObservatoryLookupContext = {
  repo: "microsoft/winget-pkgs",
  observedAtIso: "2026-12-15T00:00:00Z",
  frontNumber: 450000,
  frontCreatedAtIso: "2026-11-01T00:00:00Z",
  smoothedFrontMs: Date.parse("2026-11-05T00:00:00Z"),
  mainstreamMedianCreatedAtIso: "2026-11-10T00:00:00Z",
  mainstreamLagDays: 35,
  mainstreamCohortCount: 50,
  totalMedianDays: 38,
  totalP75Days: 45,
  firstTimerMedianDays: 32,
  firstTimerP75Days: 42,
  queueDistribution: null,
};

describe("Domain: pr-lookup-presenter", () => {
  test("escapeLookupHtml と日時フォーマットが安全に動作する", () => {
    expect(escapeLookupHtml("<script>\"a'&</script>")).toBe(
      "&lt;script&gt;&quot;a&#39;&amp;&lt;/script&gt;",
    );
    expect(escapeLookupHtml(null)).toBe("");
    const ms = Date.parse("2026-12-15T00:30:00Z");
    expect(formatLookupJstDate(ms)).toBe("2026-12-15");
    expect(formatLookupJstDateTime(ms)).toBe("2026-12-15 09:30");
  });

  test("formatLookupElapsedText が 24時間未満・以上・null を正しく整形する", () => {
    const baseEval = {
      lane: "new-version" as const,
      status: "open-healthy" as const,
      missingLabels: [],
      blockingLabels: [],
      isDraft: false,
      hasValidationCompleted: true,
      hasAzurePipelinePassed: false,
      finalDurationDays: null,
    };
    expect(formatLookupElapsedText({ ...baseEval, elapsedHours: 3.5, elapsedDays: 0.1 })).toBe(
      "約 3.5 時間",
    );
    expect(formatLookupElapsedText({ ...baseEval, elapsedHours: 30, elapsedDays: 1.3 })).toBe(
      "1.3 日",
    );
    expect(formatLookupElapsedText({ ...baseEval, elapsedHours: null, elapsedDays: null })).toBe(
      "-",
    );
  });

  test("formatLookupApiError が 404 / 403 / 429 / その他 HTTP エラーを整形する", () => {
    expect(formatLookupApiError(123, "microsoft/winget-pkgs", 404, null)).toContain(
      "#123 は microsoft/winget-pkgs に見つかりませんでした",
    );
    const rateMsg = formatLookupApiError(123, "microsoft/winget-pkgs", 403, "1765760000");
    expect(rateMsg).toContain("未認証レート制限");
    expect(rateMsg).toContain("リセット予定:");
    expect(formatLookupApiError(123, "microsoft/winget-pkgs", 429, null)).toContain(
      "未認証レート制限（60回/時）に達しました。",
    );
    expect(formatLookupApiError(123, "microsoft/winget-pkgs", 502, null)).toContain("HTTP 502");
  });

  test("toLookupPrData と buildStatusBadgesHtml が欠損フィールドを安全に補完する", () => {
    const data = toLookupPrData({
      number: 500,
      state: "open",
      created_at: "2026-12-15T00:00:00Z",
      labels: [null, { name: null }, { name: "New-Manifest" }],
    });
    expect(data.title).toBe("(無題)");
    expect(data.labels).toEqual(["New-Manifest"]);

    const badgeHtml = buildStatusBadgesHtml({
      lane: "new-version",
      status: "open-healthy",
      missingLabels: [],
      blockingLabels: [],
      isDraft: false,
      hasValidationCompleted: true,
      hasAzurePipelinePassed: false,
      elapsedDays: 0.2,
      elapsedHours: 4.8,
      finalDurationDays: null,
    });
    expect(badgeHtml).toContain("既存更新（New version）");
    expect(badgeHtml).toContain("手動検証等で通過の可能性");
  });

  test("renderLookupResultHtml がラベルなしや阻害ラベル付きチップを適切に分類する", () => {
    const res = renderLookupResultHtml(
      {
        number: 501,
        title: "Blocked PR",
        state: "open",
        created_at: "2026-12-15T00:00:00Z",
        labels: [{ name: "New-Package" }, { name: "Needs-CLA" }, { name: "Custom-Tag" }],
      },
      baseContext,
      Date.parse("2026-12-15T05:00:00Z"),
    );
    expect(res.html).toContain('class="pr-label-chip is-required">New-Package</span>');
    expect(res.html).toContain('class="pr-label-chip is-blocked">Needs-CLA</span>');
    expect(res.html).toContain('class="pr-label-chip ">Custom-Tag</span>');
  });

  test("New-Package メトリクスは初動前線との距離を表示し、着地目安の正常底参考レンジを維持する", () => {
    const now = Date.parse("2026-12-15T00:00:00Z");
    const aheadPr = {
      number: 461674,
      title: "New package: Ahead.App",
      state: "open" as const,
      created_at: "2026-11-20T00:00:00Z",
      labels: [{ name: "New-Package" }, { name: "Validation-Completed" }],
    };

    const res = renderLookupResultHtml(
      aheadPr,
      {
        ...baseContext,
        frontierAnchorIso: "2026-11-10T00:00:00Z",
        frontierAnchorKind: "initial-frontier-first-timer",
      },
      now,
    );
    expect(res.html).toContain("⏱️ 経過時間 / 初動前線との距離");
    expect(res.html).toContain("初動前線と差 10 日");
    expect(res.html).not.toContain("大底との距離");
    expect(res.html).toContain("前線: 12/22 〜 正常底: 12/30");

    const reachedRes = renderLookupResultHtml(
      { ...aheadPr, created_at: "2026-11-05T00:00:00Z" },
      {
        ...baseContext,
        frontierAnchorIso: "2026-11-10T00:00:00Z",
        frontierAnchorKind: "initial-frontier-first-timer",
      },
      now,
    );
    expect(reachedRes.html).toContain("初動前線に到達済み（-5 日）");
  });

  test("フォールバックアンカー種別ごとに距離見出しとサブテキストを切り替える", () => {
    const now = Date.parse("2026-12-15T00:00:00Z");
    const pr = {
      number: 461675,
      title: "New package: Fallback.App",
      state: "open" as const,
      created_at: "2026-11-20T00:00:00Z",
      labels: [{ name: "New-Package" }, { name: "Validation-Completed" }],
    };

    const allAuthors = renderLookupResultHtml(
      pr,
      {
        ...baseContext,
        frontierAnchorIso: "2026-11-12T00:00:00Z",
        frontierAnchorKind: "initial-frontier",
      },
      now,
    );
    expect(allAuthors.html).toContain("⏱️ 経過時間 / 初動前線（全提出者）との距離");
    expect(allAuthors.html).toContain("初動前線（全提出者）と差 8 日");

    const p95 = renderLookupResultHtml(
      pr,
      {
        ...baseContext,
        frontierAnchorIso: "2026-11-08T00:00:00Z",
        frontierAnchorKind: "healthy-p95",
      },
      now,
    );
    expect(p95.html).toContain("⏱️ 経過時間 / 健康PR下端(P95)との距離");
    expect(p95.html).toContain("健康PR下端(P95)と差 12 日");

    const smoothed = renderLookupResultHtml(
      pr,
      {
        ...baseContext,
        frontierAnchorIso: "2026-11-05T00:00:00Z",
        frontierAnchorKind: "smoothed-bottom",
      },
      now,
    );
    expect(smoothed.html).toContain("⏱️ 経過時間 / 平滑正常底との距離");
    expect(smoothed.html).toContain("平滑正常底と差 15 日");

    const rawBottom = renderLookupResultHtml(
      pr,
      {
        ...baseContext,
        frontierAnchorIso: "2026-11-01T00:00:00Z",
        frontierAnchorKind: "healthy-bottom",
      },
      now,
    );
    expect(rawBottom.html).toContain("⏱️ 経過時間 / 大底との距離");
    expect(rawBottom.html).toContain("大底と差 19 日");

    const missing = renderLookupResultHtml(
      pr,
      {
        ...baseContext,
        mainstreamMedianCreatedAtIso: null,
        mainstreamCohortCount: null,
        smoothedFrontMs: null,
        frontCreatedAtIso: null,
      },
      now,
    );
    expect(missing.html).toContain("⏱️ 経過時間 / 初動前線との距離");
    expect(missing.html).toContain("未算出（起票:");
  });
});
