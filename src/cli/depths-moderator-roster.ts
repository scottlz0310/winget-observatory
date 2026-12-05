import { type GitHubApiClient, parseRepository } from "../api/github";
import { GET_REPOSITORY_TEXT_FILE_QUERY } from "../api/graphql-queries";
import {
  MODERATION_DOC_PATH,
  type ModeratorRoster,
  resolveModeratorRoster,
} from "../domain/moderators";

interface GraphQLRepositoryTextFileResponse {
  repository?: {
    object?: {
      text?: string | null;
      isTruncated?: boolean | null;
    } | null;
  } | null;
}

async function fetchModerationDoc(
  client: Pick<GitHubApiClient, "graphql">,
  repository: string,
): Promise<string> {
  const { owner, name } = parseRepository(repository);
  const data = await client.graphql<GraphQLRepositoryTextFileResponse>(
    GET_REPOSITORY_TEXT_FILE_QUERY,
    { owner, name, expression: `HEAD:${MODERATION_DOC_PATH}` },
  );
  const blob = data?.repository?.object;
  if (typeof blob?.text !== "string") {
    throw new Error(`${repository} の ${MODERATION_DOC_PATH} をテキストとして取得できません`);
  }
  if (blob.isTruncated) {
    throw new Error(`${repository} の ${MODERATION_DOC_PATH} が途中で切り詰められています`);
  }
  return blob.text;
}

/**
 * 対象リポジトリ既定ブランチの `doc/Moderation.md` から現役モデレーター名簿を取得する。
 * 取得失敗・抽出異常時は観測を止めず、内蔵名簿（出典リポジトリのみ）または名簿なしへ切り替えて理由を警告出力する。
 */
export async function loadModeratorRoster(
  client: Pick<GitHubApiClient, "graphql">,
  repository: string,
  warn: (message: string) => void = console.warn,
): Promise<ModeratorRoster> {
  let docOrError: string | Error;
  try {
    docOrError = await fetchModerationDoc(client, repository);
  } catch (err: unknown) {
    docOrError = err instanceof Error ? err : new Error(String(err));
  }

  const roster = resolveModeratorRoster(docOrError, repository);
  if (roster.source === "builtin-fallback") {
    warn(
      `[警告] モデレーター名簿 (${MODERATION_DOC_PATH}) の動的取得に失敗したため内蔵フォールバック名簿 (${roster.logins.size} 名) を使用します: ${roster.fallbackReason}`,
    );
  } else if (roster.source === "association-only") {
    warn(
      `[警告] モデレーター名簿 (${MODERATION_DOC_PATH}) の動的取得に失敗し、${repository} 用の内蔵名簿も無いため、MEMBER / OWNER / COLLABORATOR の authorAssociation のみで介入判定します: ${roster.fallbackReason}`,
    );
  }
  return roster;
}
