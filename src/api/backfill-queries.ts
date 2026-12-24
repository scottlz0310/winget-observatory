/** 過去区間の再構成で使う GraphQL クエリ */

export const SEARCH_BACKFILL_PRS_QUERY = `
query SearchBackfillPrs($query: String!, $after: String) {
  search(query: $query, type: ISSUE, first: 100, after: $after) {
    issueCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      ... on PullRequest {
        id
        number
        title
        url
        createdAt
        mergedAt
        isDraft
        author {
          __typename
          login
        }
        authorAssociation
      }
    }
  }
}
`;

/** 検索に入れ子にすると応答が遅く 502 になるため、close / reopen の履歴は ID で別に取得する */
export const BACKFILL_STATE_EVENTS_QUERY = `
query BackfillStateEvents($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      number
      timelineItems(first: 100, itemTypes: [CLOSED_EVENT, REOPENED_EVENT]) {
        pageInfo {
          hasNextPage
        }
        nodes {
          __typename
          ... on ClosedEvent {
            createdAt
          }
          ... on ReopenedEvent {
            createdAt
          }
        }
      }
    }
  }
}
`;

/**
 * timeline の全件数。まとめて取得すると GITHUB_TOKEN では GitHub の資源上限を超えるため、
 * 底の候補として調べる PR だけ 1 件ずつ取得する
 */
export const BACKFILL_TIMELINE_TOTAL_QUERY = `
query BackfillTimelineTotal($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      timelineItems(first: 1) {
        totalCount
      }
    }
  }
}
`;

/** 作者ごとのマージ済み PR を alias でまとめて取得する */
export function buildAuthorMergesQuery(repository: string, authors: readonly string[]): string {
  const fields = authors.map((author, index) => {
    const query = `repo:${repository} is:pr is:merged author:${author} sort:created-asc`;
    return `  a${index}: search(query: ${JSON.stringify(query)}, type: ISSUE, first: 100) {
    issueCount
    nodes {
      ... on PullRequest {
        number
        mergedAt
      }
    }
  }`;
  });
  return `query AuthorMerges {\n${fields.join("\n")}\n}`;
}
