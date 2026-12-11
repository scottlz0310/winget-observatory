import type { OpenQueuePage } from "../../src/models/progress";
import type { QueueDistribution } from "../../src/models/queue-distribution";

/** 件数だけが意味を持つテスト向けの、全件が同じ日に起票されたオープン PR の 1 ページ */
export const openQueuePage = (count: number): OpenQueuePage => ({
  totalCount: count,
  items: Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    createdAt: "2026-10-15T00:00:00Z",
    labels: [],
  })),
});

export const emptyOpenQueuePage = async (): Promise<OpenQueuePage> => openQueuePage(0);

export const emptyQueueDistribution: QueueDistribution = {
  BaseCreatedAt: "2026-11-01T00:00:00.000Z",
  FrontNumber: 100,
  FrontCreatedAt: "2026-10-01T00:00:00Z",
  UnhealthyOlderThanFront: 0,
  Days: [],
};
