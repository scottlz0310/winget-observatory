import { describe, expect, test } from "bun:test";
import { CURRENT_DEPTHS_VERSION } from "../../src/domain/depths";
import {
  CURRENT_MAINSTREAM_CACHE_SCHEMA_VERSION,
  canReuseMainstreamCacheEntry,
  indexMainstreamCache,
  parseMainstreamCache,
  pruneMainstreamCache,
  serializeMainstreamCache,
} from "../../src/domain/mainstream-cache";
import type { MainstreamInterventionCacheEntry } from "../../src/models/mainstream-cache";

const makeEntry = (
  overrides: Partial<MainstreamInterventionCacheEntry> = {},
): MainstreamInterventionCacheEntry => ({
  SchemaVersion: CURRENT_MAINSTREAM_CACHE_SCHEMA_VERSION,
  DepthsVersion: CURRENT_DEPTHS_VERSION,
  Number: 500001,
  State: "OPEN",
  Title: "New package: Example.App",
  Url: "https://github.com/microsoft/winget-pkgs/pull/500001",
  Author: "alice",
  AuthorAssociation: "NONE",
  CommitCount: 1,
  CreatedAt: "2026-11-01T00:00:00Z",
  UpdatedAt: "2026-12-05T10:00:00Z",
  Intervention: {
    Intervened: true,
    ThirdPartyAssignees: [],
    HumanReviewCount: 1,
    ManualCommentCount: 0,
    FirstHumanInterventionAt: "2026-12-05T10:00:00Z",
  },
  CachedAt: "2026-12-06T00:00:00Z",
  ...overrides,
});

describe("Domain: mainstream-cache", () => {
  test("parseMainstreamCache と serializeMainstreamCache はラウンドトリップし、PR 番号昇順に整列する", () => {
    const e1 = makeEntry({ Number: 500010 });
    const e2 = makeEntry({ Number: 500002, State: "MERGED", MergedAt: "2026-12-05T12:00:00Z" });
    const serialized = serializeMainstreamCache([e1, e2]);
    const parsed = parseMainstreamCache(`\uFEFF${serialized}\n{broken-json}\n{"Number": -1}\n`);

    expect(parsed).toHaveLength(2);
    expect(parsed.map((e) => e.Number)).toEqual([500002, 500010]);
    expect(parsed[0]).toEqual(e2);
    expect(parsed[1]).toEqual(e1);
    expect(serializeMainstreamCache([])).toBe("");
  });

  test("indexMainstreamCache は重複 PR 番号を後勝ちでインデックス化する", () => {
    const oldEntry = makeEntry({ Number: 100, UpdatedAt: "2026-12-01T00:00:00Z" });
    const newEntry = makeEntry({ Number: 100, UpdatedAt: "2026-12-06T00:00:00Z" });
    const map = indexMainstreamCache([oldEntry, newEntry]);
    expect(map.size).toBe(1);
    expect(map.get(100)?.UpdatedAt).toBe("2026-12-06T00:00:00Z");
  });

  test.each([
    [
      "完全一致（OPEN）",
      makeEntry(),
      {
        expectedState: "OPEN" as const,
        currentUpdatedAt: "2026-12-05T10:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      true,
    ],
    [
      "完全一致（MERGED）",
      makeEntry({ State: "MERGED" }),
      {
        expectedState: "MERGED" as const,
        currentUpdatedAt: "2026-12-05T10:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      true,
    ],
    [
      "キャッシュ不在",
      undefined,
      {
        expectedState: "OPEN" as const,
        currentUpdatedAt: "2026-12-05T10:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      false,
    ],
    [
      "SchemaVersion 不一致",
      makeEntry({ SchemaVersion: 0 }),
      {
        expectedState: "OPEN" as const,
        currentUpdatedAt: "2026-12-05T10:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      false,
    ],
    [
      "DepthsVersion 不一致",
      makeEntry({ DepthsVersion: CURRENT_DEPTHS_VERSION - 1 }),
      {
        expectedState: "OPEN" as const,
        currentUpdatedAt: "2026-12-05T10:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      false,
    ],
    [
      "State 不一致（OPEN -> MERGED）",
      makeEntry({ State: "OPEN" }),
      {
        expectedState: "MERGED" as const,
        currentUpdatedAt: "2026-12-05T10:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      false,
    ],
    [
      "UpdatedAt 進行",
      makeEntry(),
      {
        expectedState: "OPEN" as const,
        currentUpdatedAt: "2026-12-06T00:00:00Z",
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      false,
    ],
    [
      "currentUpdatedAt 欠損",
      makeEntry(),
      {
        expectedState: "OPEN" as const,
        currentUpdatedAt: null,
        depthsVersion: CURRENT_DEPTHS_VERSION,
      },
      false,
    ],
  ])("canReuseMainstreamCacheEntry: %s", (_name, entry, params, expected) => {
    expect(canReuseMainstreamCacheEntry(entry, params)).toBe(expected);
  });

  test("pruneMainstreamCache は保持期間を超過した非アクティブエントリのみ削除する", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const fresh = makeEntry({ Number: 1, UpdatedAt: "2026-12-15T00:00:00Z" });
    const oldInactive = makeEntry({ Number: 2, UpdatedAt: "2026-12-01T00:00:00Z" });
    const oldButActive = makeEntry({ Number: 3, UpdatedAt: "2026-12-01T00:00:00Z" });

    const result = pruneMainstreamCache([fresh, oldInactive, oldButActive], {
      now,
      retentionDays: 14,
      activeNumbers: new Set([3]),
    });

    expect(result.removedCount).toBe(1);
    expect(result.entries.map((e) => e.Number)).toEqual([1, 3]);
  });
});
