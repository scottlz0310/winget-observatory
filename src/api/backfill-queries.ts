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
        number
        title
        url
        createdAt
        closedAt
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
