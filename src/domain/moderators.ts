import { isPrivilegedAuthorAssociation } from "./first-timer";

/** winget-pkgs の公式モデレーター一覧ドキュメント（リポジトリ既定ブランチ上のパス） */
export const MODERATION_DOC_PATH = "doc/Moderation.md";

/**
 * パース結果をこの人数未満なら Markdown フォーマット変更等による抽出異常とみなす。
 * 2026-12 時点の実データは Administrators 11 名 + Community Moderators 7 名 = 18 名。
 */
export const MIN_MODERATOR_COUNT = 5;

/** 内蔵フォールバック名簿を適用してよい唯一のリポジトリ（名簿の出典） */
export const FALLBACK_MODERATOR_REPOSITORY = "microsoft/winget-pkgs";

/**
 * {@link FALLBACK_MODERATOR_REPOSITORY} で取得・パース異常時に使用する内蔵フォールバック
 * （2026-12-05 時点の doc/Moderation.md `## Moderators` 節、小文字正規化済み）。
 * 正常時は常に動的取得結果を使用するため、ここは観測継続のための安全弁に限る。
 */
export const FALLBACK_MODERATOR_LOGINS: readonly string[] = [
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

const MODERATORS_HEADING_PATTERN = /^##\s+Moderators\s*$/i;
const SECTION_END_HEADING_PATTERN = /^#{1,2}\s/;
const TABLE_MENTION_PATTERN = /\[@([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\]/g;

/**
 * `doc/Moderation.md` の `## Moderators` 節（次の `#` / `##` 見出しの手前まで）にあるテーブル行から
 * `[@username]` を抽出し、小文字正規化・重複排除した一覧を出現順で返す。
 * `## Emeritus Moderators` 等の後続節は範囲外のため含まれない。
 */
export function parseModeratorLogins(markdown: string): string[] {
  const logins: string[] = [];
  const seen = new Set<string>();
  let inSection = false;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (MODERATORS_HEADING_PATTERN.test(line)) {
      inSection = true;
      continue;
    }
    if (!inSection) continue;
    if (SECTION_END_HEADING_PATTERN.test(line)) break;
    if (!line.startsWith("|")) continue;

    for (const match of line.matchAll(TABLE_MENTION_PATTERN)) {
      const login = match[1].toLowerCase();
      if (!seen.has(login)) {
        seen.add(login);
        logins.push(login);
      }
    }
  }

  return logins;
}

/**
 * - moderation-doc: 対象リポジトリの doc/Moderation.md から動的取得した名簿
 * - builtin-fallback: 動的取得に失敗し、{@link FALLBACK_MODERATOR_REPOSITORY} 用の内蔵名簿を使用
 * - association-only: 動的取得に失敗し、内蔵名簿の無いリポジトリのため名簿なし（authorAssociation のみで判定）
 */
export type ModeratorRosterSource = "moderation-doc" | "builtin-fallback" | "association-only";

export interface ModeratorRoster {
  logins: ReadonlySet<string>;
  source: ModeratorRosterSource;
  /** 動的取得を採用しなかった理由（source が moderation-doc 以外の場合のみ） */
  fallbackReason?: string;
}

/**
 * 取得した `doc/Moderation.md` 本文（取得失敗時は Error）から、対象リポジトリのモデレーター名簿を確定する。
 * 取得失敗または抽出人数が {@link MIN_MODERATOR_COUNT} 未満の場合、内蔵名簿は出典リポジトリにだけ適用し、
 * 他のリポジトリでは名簿を空にして対象リポジトリの authorAssociation だけで判定させる。
 */
export function resolveModeratorRoster(
  markdownOrError: string | Error,
  repository: string,
): ModeratorRoster {
  if (markdownOrError instanceof Error) {
    return createFallbackRoster(repository, `取得に失敗しました: ${markdownOrError.message}`);
  }
  const logins = parseModeratorLogins(markdownOrError);
  if (logins.length < MIN_MODERATOR_COUNT) {
    return createFallbackRoster(
      repository,
      `抽出人数 ${logins.length} 名が下限 ${MIN_MODERATOR_COUNT} 名未満です（フォーマット変更の可能性）`,
    );
  }
  return { logins: new Set(logins), source: "moderation-doc" };
}

function createFallbackRoster(repository: string, reason: string): ModeratorRoster {
  if (repository.trim().toLowerCase() === FALLBACK_MODERATOR_REPOSITORY) {
    return {
      logins: new Set(FALLBACK_MODERATOR_LOGINS),
      source: "builtin-fallback",
      fallbackReason: reason,
    };
  }
  return { logins: new Set(), source: "association-only", fallbackReason: reason };
}

/**
 * アクターが公式メンテナ／モデレーターか判定する。
 * `Moderation.md` 更新と権限付与のタイムラグを吸収するため、名簿掲載と特権 `authorAssociation` の OR で判定する。
 */
export function isMaintainerActor(
  login: string | null | undefined,
  authorAssociation: string | null | undefined,
  moderators: ReadonlySet<string>,
): boolean {
  const normalizedLogin = login?.trim().toLowerCase();
  if (normalizedLogin && moderators.has(normalizedLogin)) {
    return true;
  }
  return isPrivilegedAuthorAssociation(authorAssociation);
}
