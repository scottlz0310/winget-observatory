import { describe, expect, test } from "bun:test";
import { DAY_MS } from "../../src/domain/formatters";
import {
  calculatePrLookupEstimate,
  evaluatePrHealth,
  type LookupPrData,
  type ObservatoryLookupContext,
  parsePrInput,
} from "../../src/domain/pr-lookup";

describe("Domain: pr-lookup", () => {
  describe("parsePrInput", () => {
    test.each([
      ["464302", 464302],
      ["  464302  ", 464302],
      ["#464302", 464302],
      ["microsoft/winget-pkgs#464302", 464302],
      ["https://github.com/microsoft/winget-pkgs/pull/464302", 464302],
      ["https://github.com/Microsoft/WinGet-Pkgs/pull/464302/", 464302],
      ["https://github.com/microsoft/winget-pkgs/pull/464302/files", 464302],
      ["https://github.com/microsoft/winget-pkgs/pull/464302/commits?w=1", 464302],
      ["https://github.com/microsoft/winget-pkgs/pull/464302#issuecomment-123456", 464302],
    ])("有効な入力 %j から PR 番号 %i を抽出する", (input, expected) => {
      expect(parsePrInput(input)).toBe(expected);
    });

    test.each([
      "",
      "   ",
      "0",
      "-10",
      "abc",
      "#abc",
      "https://github.com/other/repo/pull/464302",
      "other/repo#464302",
      "https://github.com/microsoft/winget-pkgs/issues/464302",
      "https://example.com/microsoft/winget-pkgs/pull/464302",
    ])("無効または他リポジトリの入力 %j は null を返す", (input) => {
      expect(parsePrInput(input)).toBeNull();
    });
  });

  describe("evaluatePrHealth", () => {
    const NOW = Date.parse("2026-12-15T00:00:00Z");
    const basePr: LookupPrData = {
      number: 464302,
      title: "New package: Example.App version 1.0.0",
      htmlUrl: "https://github.com/microsoft/winget-pkgs/pull/464302",
      state: "open",
      draft: false,
      createdAt: "2026-11-15T00:00:00Z",
      updatedAt: "2026-11-16T00:00:00Z",
      mergedAt: null,
      closedAt: null,
      labels: ["New-Package", "Validation-Completed"],
    };

    test("必須ラベルあり・阻害ラベルなし・非 Draft の Open PR は open-healthy", () => {
      const res = evaluatePrHealth(basePr, NOW);
      expect(res).toEqual({
        lane: "new-package",
        status: "open-healthy",
        missingLabels: [],
        blockingLabels: [],
        isDraft: false,
        hasValidationCompleted: true,
        hasAzurePipelinePassed: false,
        elapsedDays: 30,
        elapsedHours: 720,
        finalDurationDays: null,
      });
    });

    test("タイトルが New version: でも New-Package ラベルが付いていれば new-package レーンと判定する", () => {
      const res = evaluatePrHealth(
        {
          ...basePr,
          title: "New version: Example.App version 1.0.0",
          labels: ["New-Package", "Validation-Completed", "Azure-Pipeline-Passed"],
        },
        NOW,
      );
      expect(res.lane).toBe("new-package");
      expect(res.status).toBe("open-healthy");
      expect(res.hasAzurePipelinePassed).toBe(true);
    });

    test("New-Package なし＋New-Manifest あり＋Validation-Completed ありは new-version レーンで open-healthy", () => {
      const res = evaluatePrHealth(
        {
          ...basePr,
          title: "New version: scottlz0310.clp2cfg version 0.4.2",
          createdAt: "2026-12-14T18:00:00Z",
          labels: ["New-Manifest", "Validation-Completed"],
        },
        NOW,
      );
      expect(res.lane).toBe("new-version");
      expect(res.status).toBe("open-healthy");
      expect(res.missingLabels).toEqual([]);
      expect(res.hasValidationCompleted).toBe(true);
      expect(res.hasAzurePipelinePassed).toBe(false);
      expect(res.elapsedHours).toBe(6);
    });

    test("ラベル未付与の起票直後 PR は pending レーンかつ open-pending（非健康扱いしない）", () => {
      const res = evaluatePrHealth(
        {
          ...basePr,
          createdAt: "2026-12-14T23:30:00Z",
          labels: [],
        },
        NOW,
      );
      expect(res.lane).toBe("pending");
      expect(res.status).toBe("open-pending");
      expect(res.missingLabels).toEqual([]);
      expect(res.elapsedHours).toBe(0.5);
    });

    test("レーンラベルあり・Validation-Completed 未付与・阻害ラベルなしの PR は open-pending", () => {
      const res = evaluatePrHealth(
        {
          ...basePr,
          createdAt: "2026-12-14T22:00:00Z",
          labels: ["New-Manifest"],
        },
        NOW,
      );
      expect(res.lane).toBe("new-version");
      expect(res.status).toBe("open-pending");
      expect(res.missingLabels).toEqual(["Validation-Completed"]);
    });

    test("Waived- ラベル付きでも阻害扱いせず open-healthy", () => {
      const res = evaluatePrHealth(
        { ...basePr, labels: ["New-Package", "Validation-Completed", "Waived-Validation-Error"] },
        NOW,
      );
      expect(res.status).toBe("open-healthy");
      expect(res.blockingLabels).toEqual([]);
    });

    test("阻害ラベル・必須ラベル不足・Draft のいずれかがあると open-needs-action", () => {
      const res = evaluatePrHealth(
        { ...basePr, draft: true, labels: ["New-Package", "Needs-Author-Feedback"] },
        NOW,
      );
      expect(res.status).toBe("open-needs-action");
      expect(res.isDraft).toBe(true);
      expect(res.missingLabels).toEqual(["Validation-Completed"]);
      expect(res.blockingLabels).toEqual(["Needs-Author-Feedback"]);
    });

    test("mergedAt がある PR は merged となり最終所要日数を返す", () => {
      const res = evaluatePrHealth(
        { ...basePr, state: "closed", mergedAt: "2026-12-10T12:00:00Z" },
        NOW,
      );
      expect(res.status).toBe("merged");
      expect(res.finalDurationDays).toBe(25.5);
      expect(res.elapsedDays).toBeNull();
    });

    test("未マージの closed PR は closed を返す", () => {
      const res = evaluatePrHealth(
        { ...basePr, state: "closed", closedAt: "2026-11-25T00:00:00Z" },
        NOW,
      );
      expect(res.status).toBe("closed");
      expect(res.finalDurationDays).toBe(10);
    });
  });

  describe("calculatePrLookupEstimate", () => {
    const NOW = Date.parse("2026-12-15T00:00:00Z");
    const context: ObservatoryLookupContext = {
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
      queueDistribution: {
        BaseCreatedAt: "2026-12-15T00:00:00Z",
        FrontNumber: 450000,
        FrontCreatedAt: "2026-11-01T00:00:00Z",
        UnhealthyOlderThanFront: 5,
        Days: [
          { Date: "2026-11-10", Healthy: 20, Unhealthy: 3 },
          { Date: "2026-11-20", Healthy: 30, Unhealthy: 5 },
          { Date: "2026-11-25", Healthy: 15, Unhealthy: 2 },
        ],
      },
    };

    test("照会 PR の起票日時から初動前線差・大底差・前待ち概算・着地予測バンドを算出する", () => {
      // 2026-11-20T00:00:00Z = JST 2026-11-20
      const est = calculatePrLookupEstimate("2026-11-20T00:00:00Z", context, NOW);
      expect(est.createdJstDate).toBe("2026-11-20");
      // 旧コンテキスト互換: mainstreamMedianCreatedAtIso (11-10, 50件) との差 = 10.0 日
      expect(est.frontierGapDays).toBe(10);
      expect(est.frontierGapBasis).toBe("initial-frontier-first-timer");
      // 後方互換: smoothedFront (11-05) との差 = 15.0 日
      expect(est.frontGapDays).toBe(15);
      // 2026-11-20 より前の日 = 2026-11-10 のみ (20 + 3 = 23)
      expect(est.aheadHealthyEstimate).toBe(20);
      expect(est.aheadUnhealthyEstimate).toBe(3);
      expect(est.aheadTotalEstimate).toBe(23);
      expect(est.sameDayTotal).toBe(35);
      // 前線: 11-20 + 32日 = 12-22
      expect(est.frontDateMs).toBe(Date.parse("2026-11-20T00:00:00Z") + 32 * DAY_MS);
      // 正常底: NOW (12-15) + (11-20 - 11-05 = 15日) = 12-30（168h 平滑正常底を最長参考レンジとして維持）
      expect(est.bottomDateMs).toBe(NOW + 15 * DAY_MS);
      // 本命候補: 11-20+38d (12-28), 11-20+42d (01-01), NOW+(11-20-11-10=10d) (12-25) → 中央値 12-28
      expect(est.mainstreamStartMs).toBe(NOW + 10 * DAY_MS);
      expect(est.mainstreamMedianMs).toBe(Date.parse("2026-11-20T00:00:00Z") + 38 * DAY_MS);
      expect(est.mainstreamEndMs).toBe(Date.parse("2026-11-20T00:00:00Z") + 42 * DAY_MS);
    });

    test("ビルド時解決済みの frontierAnchorIso / frontierAnchorKind を最優先し、古株大底スパイクの影響を受けない", () => {
      const ctxWithPreResolved: ObservatoryLookupContext = {
        ...context,
        frontierAnchorIso: "2026-11-12T00:00:00Z",
        frontierAnchorKind: "initial-frontier-first-timer",
      };
      const ctxWithAncientSpike: ObservatoryLookupContext = {
        ...ctxWithPreResolved,
        frontCreatedAtIso: "2026-09-21T00:00:00Z",
        smoothedFrontMs: Date.parse("2026-09-25T00:00:00Z"),
      };

      const base = calculatePrLookupEstimate("2026-11-20T00:00:00Z", ctxWithPreResolved, NOW);
      const spiked = calculatePrLookupEstimate("2026-11-20T00:00:00Z", ctxWithAncientSpike, NOW);

      expect(base.frontierGapDays).toBe(8);
      expect(base.frontierGapBasis).toBe("initial-frontier-first-timer");
      expect(spiked.frontierGapDays).toBe(base.frontierGapDays);
      expect(spiked.frontierGapBasis).toBe(base.frontierGapBasis);

      // 前線より古い PR は負の日数（到達済み）になる
      const reached = calculatePrLookupEstimate("2026-11-07T00:00:00Z", ctxWithPreResolved, NOW);
      expect(reached.frontierGapDays).toBe(-5);
      expect(reached.frontierGapBasis).toBe("initial-frontier-first-timer");
    });

    test("旧コンテキスト（frontierAnchorIso 未設定）時は コホート5件以上の初動前線 → 平滑正常底 → 生の大底 へフォールバックする", () => {
      // コホート 4 件はスキップして平滑正常底へフォールバック
      const lowCohort = calculatePrLookupEstimate(
        "2026-11-20T00:00:00Z",
        { ...context, mainstreamCohortCount: 4 },
        NOW,
      );
      expect(lowCohort.frontierGapBasis).toBe("smoothed-bottom");
      expect(lowCohort.frontierGapDays).toBe(15);

      // 平滑正常底もなければ生の大底へフォールバック
      const rawOnly = calculatePrLookupEstimate(
        "2026-11-20T00:00:00Z",
        {
          ...context,
          mainstreamMedianCreatedAtIso: null,
          mainstreamCohortCount: null,
          smoothedFrontMs: null,
        },
        NOW,
      );
      expect(rawOnly.frontierGapBasis).toBe("healthy-bottom");
      expect(rawOnly.frontierGapDays).toBe(19);

      // いずれも欠損なら null
      const none = calculatePrLookupEstimate(
        "2026-11-20T00:00:00Z",
        {
          ...context,
          mainstreamMedianCreatedAtIso: null,
          mainstreamCohortCount: null,
          smoothedFrontMs: null,
          frontCreatedAtIso: null,
        },
        NOW,
      );
      expect(none.frontierGapBasis).toBeNull();
      expect(none.frontierGapDays).toBeNull();
    });
  });
});
