import { LANE_LABEL_CANDIDATE_LIMIT } from "../domain/pipeline-front";

/**
 * GitHub GraphQL API 用のクエリ文字列定数。
 * 各呼び出し用途で実際に計算・表示に使用するフィールドのみを要求する。
 */

export const SEARCH_COUNT_QUERY = `
query SearchIssueCount($query: String!) {
  search(query: $query, type: ISSUE, first: 1) {
    issueCount
  }
}
`;

export const SEARCH_ISSUES_QUERY = `
query SearchIssues($query: String!, $first: Int!) {
  search(query: $query, type: ISSUE, first: $first) {
    nodes {
      ... on PullRequest {
        number
        title
        url
        createdAt
        updatedAt
      }
    }
  }
}
`;

export const SEARCH_ISSUES_DETAILED_QUERY = `
query SearchIssuesDetailed($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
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
        updatedAt
        mergedAt
        author {
          login
        }
      }
    }
  }
}
`;

export const SEARCH_OPEN_QUEUE_QUERY = `
query SearchOpenQueue($query: String!, $first: Int!) {
  search(query: $query, type: ISSUE, first: $first) {
    issueCount
    nodes {
      ... on PullRequest {
        number
        createdAt
        labels(first: 100) {
          nodes {
            name
          }
        }
      }
    }
  }
}
`;

export const SEARCH_PIPELINE_FRONT_QUERY = `
query SearchPipelineFront($laneLabeledQuery: String!, $validationQuery: String!, $newVersionQuery: String!) {
  laneLabeled: search(query: $laneLabeledQuery, type: ISSUE, first: ${LANE_LABEL_CANDIDATE_LIMIT}) {
    nodes {
      ... on PullRequest {
        number
        createdAt
        timelineItems(first: 20, itemTypes: [LABELED_EVENT]) {
          nodes {
            ... on LabeledEvent {
              createdAt
              label {
                name
              }
            }
          }
        }
      }
    }
  }
  validation: search(query: $validationQuery, type: ISSUE, first: 5) {
    nodes {
      ... on PullRequest {
        number
        createdAt
        timelineItems(first: 20, itemTypes: [LABELED_EVENT]) {
          nodes {
            ... on LabeledEvent {
              createdAt
              label {
                name
              }
            }
          }
        }
      }
    }
  }
  newVersion: search(query: $newVersionQuery, type: ISSUE, first: 30) {
    nodes {
      ... on PullRequest {
        number
        createdAt
        mergedAt
      }
    }
  }
}
`;

export const GET_RATE_LIMIT_QUERY = `
query GetRateLimit {
  rateLimit {
    limit
    remaining
    resetAt
  }
}
`;

export const GET_PULL_REQUEST_VIEW_QUERY = `
query GetPullRequestView($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number
      title
      url
      createdAt
      updatedAt
      author {
        __typename
        login
      }
      assignees(first: 10) {
        nodes {
          __typename
          login
        }
      }
      reviews(first: 20) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          author {
            __typename
            login
          }
          authorAssociation
          state
          submittedAt
          createdAt
        }
      }
      comments(first: 20) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          author {
            __typename
            login
          }
          authorAssociation
          body
          createdAt
          lastEditedAt
          editor {
            __typename
            login
          }
        }
      }
    }
  }
}
`;

export const GET_PULL_REQUEST_STATE_QUERY = `
query GetPullRequestState($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      state
      mergedAt
    }
  }
}
`;

export const GET_PULL_REQUEST_DETAILS_QUERY = `
query GetPullRequestDetails($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number
      title
      url
      state
      isDraft
      createdAt
      updatedAt
      mergedAt
      closedAt
      labels(first: 100) {
        nodes {
          name
        }
      }
      commits(last: 1) {
        totalCount
        nodes {
          commit {
            oid
            messageHeadline
            committedDate
          }
        }
      }
    }
  }
}
`;

export const GET_PULL_REQUEST_SAMPLE_QUERY = `
query GetPullRequestSample($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      createdAt
      author {
        __typename
        login
      }
      authorAssociation
      commits(last: 1) {
        totalCount
        nodes {
          commit {
            committedDate
          }
        }
      }
      reviews(first: 100) {
        nodes {
          createdAt
          authorAssociation
          author {
            __typename
            login
          }
        }
      }
      comments(first: 100) {
        nodes {
          createdAt
          lastEditedAt
          body
          authorAssociation
          author {
            __typename
            login
          }
          editor {
            __typename
            login
          }
        }
      }
      timelineItems(
        first: 100
        after: $after
        itemTypes: [
          LABELED_EVENT
          UNLABELED_EVENT
          CONVERT_TO_DRAFT_EVENT
          READY_FOR_REVIEW_EVENT
        ]
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          __typename
          ... on LabeledEvent {
            createdAt
            label {
              name
            }
          }
          ... on UnlabeledEvent {
            createdAt
            label {
              name
            }
          }
          ... on ConvertToDraftEvent {
            createdAt
          }
          ... on ReadyForReviewEvent {
            createdAt
          }
        }
      }
    }
  }
}
`;

export const GET_PULL_REQUEST_TIMELINE_QUERY = `
query GetPullRequestTimeline($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      timelineItems(
        first: 100
        after: $after
        itemTypes: [
          LABELED_EVENT
          UNLABELED_EVENT
          CONVERT_TO_DRAFT_EVENT
          READY_FOR_REVIEW_EVENT
        ]
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          __typename
          ... on LabeledEvent {
            createdAt
            label {
              name
            }
          }
          ... on UnlabeledEvent {
            createdAt
            label {
              name
            }
          }
          ... on ConvertToDraftEvent {
            createdAt
          }
          ... on ReadyForReviewEvent {
            createdAt
          }
        }
      }
    }
  }
}
`;

export const FIRST_TIMER_GRAPHQL_QUERY = `query($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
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
        updatedAt
        author {
          login
        }
        authorAssociation
        commits {
          totalCount
        }
        assignees(first: 10) {
          nodes {
            login
          }
        }
      }
    }
  }
}`;

export const SEARCH_PR_NUMBERS_QUERY = `
query SearchPrNumbers($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      ... on PullRequest {
        number
      }
    }
  }
}
`;

export const GET_PULL_REQUEST_REVIEWS_PAGE_QUERY = `
query GetPullRequestReviewsPage($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(first: 50, after: $after) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          author {
            __typename
            login
          }
          authorAssociation
          state
          submittedAt
          createdAt
        }
      }
    }
  }
}
`;

export const GET_PULL_REQUEST_COMMENTS_PAGE_QUERY = `
query GetPullRequestCommentsPage($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(first: 50, after: $after) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          author {
            __typename
            login
          }
          authorAssociation
          body
          createdAt
          lastEditedAt
          editor {
            __typename
            login
          }
        }
      }
    }
  }
}
`;

export const GET_REPOSITORY_TEXT_FILE_QUERY = `
query GetRepositoryTextFile($owner: String!, $name: String!, $expression: String!) {
  repository(owner: $owner, name: $name) {
    object(expression: $expression) {
      ... on Blob {
        text
        isTruncated
      }
    }
  }
}
`;

export const SEARCH_INTERVENTION_LIGHT_CANDIDATES_QUERY = `
query SearchInterventionLightCandidates($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
    issueCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      ... on PullRequest {
        number
        updatedAt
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

/**
 * 複数 PR の介入判定用メタデータ・reviews・comments・assignees を 1 リクエストで取得する alias クエリを構築する。
 */
export function buildPullRequestBatchInterventionQuery(numbers: readonly number[]): string {
  const fields = numbers
    .map((num, idx) => {
      if (!Number.isInteger(num) || num <= 0) {
        throw new Error(`PR 番号が不正です: ${num}`);
      }
      return `
    pr${idx}: pullRequest(number: ${num}) {
      number
      title
      url
      state
      createdAt
      updatedAt
      mergedAt
      author {
        __typename
        login
      }
      authorAssociation
      commits {
        totalCount
      }
      assignees(first: 10) {
        nodes {
          __typename
          login
        }
      }
      reviews(first: 20) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          author {
            __typename
            login
          }
          authorAssociation
          state
          submittedAt
          createdAt
        }
      }
      comments(first: 20) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          author {
            __typename
            login
          }
          authorAssociation
          body
          createdAt
          lastEditedAt
          editor {
            __typename
            login
          }
        }
      }
    }`;
    })
    .join("\n");

  return `query GetPullRequestInterventionBatch($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {${fields}
  }
}`;
}

/** 検索索引を使わずにオープン PR を起票の古い順で取得する（検索の欠落確認用） */
export const OPEN_PRS_BY_LABEL_QUERY = `
query OpenPrsByLabel($owner: String!, $name: String!, $labels: [String!], $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(
      states: OPEN
      labels: $labels
      orderBy: { field: CREATED_AT, direction: ASC }
      first: 100
      after: $after
    ) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        number
        url
        createdAt
        updatedAt
        isDraft
        labels(first: 100) {
          nodes {
            name
          }
        }
      }
    }
  }
}
`;
