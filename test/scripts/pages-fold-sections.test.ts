import { describe, expect, test } from "bun:test";
import {
  renderRecentHistorySection,
  renderWaitlineMatrixSection,
} from "../../scripts/pages/sections/depths-and-history";
import { renderFoldSection } from "../../scripts/pages/sections/fold";
import {
  renderFirstTimerFastestRankingSection,
  renderSamplesSection,
} from "../../scripts/pages/sections/samples-and-ranking";
import { WAITLINE_ITEM_LIMIT } from "../../src/domain/waitline";
import type { DepthsRow } from "../../src/models/depths";
import type { ProgressSnapshotSample } from "../../src/models/progress";
import type { CachedSampleEntry } from "../../src/models/sample-cache";

function sample(number: number): ProgressSnapshotSample {
  return {
    Number: number,
    Title: `Pkg.Name version ${number}`,
    CommitCount: 1,
    CreatedAt: "2026-12-01T00:00:00Z",
    LatestCommittedDate: "2026-12-01T00:00:00Z",
    ReadyAt: "2026-12-02T00:00:00Z",
    MergedAt: "2026-12-10T00:00:00Z",
    TotalDays: 9,
    TurnDays: 2,
    ReadyDays: 8,
    IsFirstTimer: true,
  };
}

function bottomRow(number: number): DepthsRow {
  return {
    PR: `#${number}`,
    Number: number,
    作成日時: "2026-11-01(日) 09:00",
    更新日時: "2026-11-02(月) 09:00",
    CreatedAt: "2026-11-01T00:00:00Z",
    UpdatedAt: "2026-11-02T00:00:00Z",
    タイトル: `Pkg.Name version ${number}`,
    Title: `Pkg.Name version ${number}`,
    Url: `https://github.com/microsoft/winget-pkgs/pull/${number}`,
  };
}

const fastest = (n: number): CachedSampleEntry =>
  ({ ...sample(n), Type: "sample" }) as unknown as CachedSampleEntry;

describe("renderFoldSection", () => {
  test("既定で閉じた details に、見出し・要約・本文を収める", () => {
    const html = renderFoldSection({ title: "見出し", summary: "要約", body: "<p>本文</p>" });
    expect(html).toContain('<details class="fold-section">');
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain('<h2 class="section-title fold-title">見出し</h2>');
    expect(html).toContain('<span class="fold-hint">要約</span>');
    expect(html).toContain("<p>本文</p>");
  });
});

describe("項目 4 の 4 セクションは既定で閉じた details に統一される", () => {
  const sections: Array<{ name: string; html: string; title: string; hint: string }> = [
    {
      name: "直近の観測推移ログ（データあり）",
      html: renderRecentHistorySection(
        [
          {
            timestamp: "2026-12-15 09:00",
            targetPr: null,
            frontNumber: 450000,
            activeAhead: Number.NaN,
            activeAheadDelta: null,
            totalAhead: 1200,
            totalAheadDelta: -10,
            rollingPacePerDay: 5,
            behind: Number.NaN,
            waitDays: Number.NaN,
          },
        ],
        "microsoft/winget-pkgs",
        { isGlobalMode: true },
      ),
      title: "📈 直近の観測推移ログ (最新 10 件)",
      hint: "最新 2026-12-15 09:00 JST・待ち件数 1,200 件",
    },
    {
      name: "直近の観測推移ログ（データなし）",
      html: renderRecentHistorySection([], "microsoft/winget-pkgs", { isGlobalMode: true }),
      title: "📈 直近の観測推移ログ (最新 10 件)",
      hint: "推移データは蓄積中",
    },
    {
      name: "最速マージランキング（0 件）",
      html: renderFirstTimerFastestRankingSection(undefined, "microsoft/winget-pkgs"),
      title: "🏆 初回提出者 最速マージランキング",
      hint: "対象の初回提出者サンプルなし",
    },
    {
      name: "最速マージランキング（あり）",
      html: renderFirstTimerFastestRankingSection(
        { totalCount: 12, items: [fastest(1), fastest(2)], windowDays: 90 },
        "microsoft/winget-pkgs",
      ),
      title: "🏆 初回提出者 最速マージランキング",
      hint: "全 12 件中の上位 2 件・最速 9.0 日（#1）",
    },
    {
      name: "比較に使ったサンプル",
      html: renderSamplesSection(
        {
          SampleCount: 2,
          Samples: [sample(1), sample(2)],
        } as Parameters<typeof renderSamplesSection>[0],
        "microsoft/winget-pkgs",
      ),
      title: "🧪 比較に使ったサンプル（2 件）",
      hint: "直近 2 件",
    },
    {
      name: "待機ライン 2×2 マトリクス",
      html: renderWaitlineMatrixSection(
        { HealthyBottom: [bottomRow(1), bottomRow(2)] } as Parameters<
          typeof renderWaitlineMatrixSection
        >[0],
        { Samples: [sample(1)] } as Parameters<typeof renderWaitlineMatrixSection>[1],
        "microsoft/winget-pkgs",
      ),
      title: "🧭 待機ライン 2×2 マトリクス（フェーズ × レンジ）",
      hint: `各象限 最大 ${WAITLINE_ITEM_LIMIT} 件（初動前線 0 / 初動正常底 0 / マージ前線 1 / マージ正常底 2）`,
    },
  ];

  test.each(sections)("$name", ({ html, title, hint }) => {
    expect(html).toContain('<details class="fold-section">');
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain(title);
    expect(html).toContain(hint);
    expect(html).not.toMatch(/NaN|undefined/);
  });

  test("折りたたみの外に見出しが残らない（見出しは summary 内の 1 つだけ）", () => {
    for (const { html, title } of sections) {
      expect(html.split(title).length - 1).toBe(1);
    }
  });
});

describe("待機ライン 2×2 マトリクスの件数", () => {
  test("マージ前線は WAITLINE_ITEM_LIMIT 件まで表示し、文言も同じ件数を示す", () => {
    const count = WAITLINE_ITEM_LIMIT + 5;
    const html = renderWaitlineMatrixSection(
      null,
      {
        SampleCount: count,
        Samples: Array.from({ length: count }, (_, i) => sample(1000 + i)),
      } as Parameters<typeof renderWaitlineMatrixSection>[1],
      "microsoft/winget-pkgs",
    );
    expect(html).toContain(`直近 ${WAITLINE_ITEM_LIMIT} 件表示`);
    expect(html).toContain(`TOP ${WAITLINE_ITEM_LIMIT}`);
    expect(html).not.toContain("TOP 10");
  });
});
