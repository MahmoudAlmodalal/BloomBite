export const QUEUE_DEFAULT_PAGE_SIZE = 30;
export const QUEUE_MAX_PAGE_SIZE = 50;
export const QUEUE_MAX_PAGE = 10_000;

export const DASHBOARD_SESSION_READ_KEY = "session";
export const ADMIN_OVERVIEW_READ_KEY = "overview";

export type QueueQuery = {
  state?: string;
  page?: string;
  page_size?: string;
};

export type QueueBudgets = {
  defaultQueuePageSize: number;
  maxQueuePageSize: number;
  maxQueueResponseBytes: number;
  maxQueueDefaultPageBytes: number;
  maxDetailResponseBytes: number;
  maxOverviewResponseBytes: number;
  maxTotalResponseBytes: number;
  maxSessionRequestsForJourney: number;
  maxOverviewRequestsForJourney: number;
  maxQueueRequestsForJourney: number;
  maxDetailRequestsForJourney: number;
  maxTotalReadRequestsForJourney: number;
  maxDuplicateInFlightRequests: number;
};

export const QUEUE_BUDGETS: QueueBudgets = {
  defaultQueuePageSize: QUEUE_DEFAULT_PAGE_SIZE,
  maxQueuePageSize: QUEUE_MAX_PAGE_SIZE,
  maxQueueResponseBytes: 32_768,
  maxQueueDefaultPageBytes: 20_480,
  maxDetailResponseBytes: 8_192,
  maxOverviewResponseBytes: 16_384,
  maxTotalResponseBytes: 96_000,
  maxSessionRequestsForJourney: 1,
  maxOverviewRequestsForJourney: 1,
  maxQueueRequestsForJourney: 4,
  maxDetailRequestsForJourney: 1,
  maxTotalReadRequestsForJourney: 7,
  maxDuplicateInFlightRequests: 0,
};

export type JourneyBudgetObservation = {
  sessionRequests: number;
  overviewRequests: number;
  queueRequests: number;
  detailRequests: number;
  totalReadRequests: number;
  duplicateInFlightRequests: number;
  maxQueueItemsReturned: number;
  maxQueueResponseBytes: number;
  maxDetailResponseBytes: number;
  maxOverviewResponseBytes: number;
  totalResponseBytes: number;
};

export type BudgetEvaluation = {
  ok: boolean;
  violations: string[];
};

export function evaluateRequestBudget(
  observation: JourneyBudgetObservation,
  budget: QueueBudgets = QUEUE_BUDGETS,
): BudgetEvaluation {
  const violations: string[] = [];

  if (observation.duplicateInFlightRequests > budget.maxDuplicateInFlightRequests) {
    violations.push(
      `Duplicate in-flight requests ${observation.duplicateInFlightRequests} exceeded max ${budget.maxDuplicateInFlightRequests}`,
    );
  }
  if (observation.maxQueueItemsReturned > budget.maxQueuePageSize) {
    violations.push(
      `Queue items returned ${observation.maxQueueItemsReturned} exceeded max ${budget.maxQueuePageSize}`,
    );
  }
  if (observation.maxQueueResponseBytes > budget.maxQueueResponseBytes) {
    violations.push(
      `Queue response bytes ${observation.maxQueueResponseBytes} exceeded max ${budget.maxQueueResponseBytes}`,
    );
  }
  if (observation.maxDetailResponseBytes > budget.maxDetailResponseBytes) {
    violations.push(
      `Detail response bytes ${observation.maxDetailResponseBytes} exceeded max ${budget.maxDetailResponseBytes}`,
    );
  }
  if (observation.maxOverviewResponseBytes > budget.maxOverviewResponseBytes) {
    violations.push(
      `Overview response bytes ${observation.maxOverviewResponseBytes} exceeded max ${budget.maxOverviewResponseBytes}`,
    );
  }
  if (observation.totalResponseBytes > budget.maxTotalResponseBytes) {
    violations.push(
      `Total response bytes ${observation.totalResponseBytes} exceeded max ${budget.maxTotalResponseBytes}`,
    );
  }
  if (observation.sessionRequests > budget.maxSessionRequestsForJourney) {
    violations.push(
      `Session requests ${observation.sessionRequests} exceeded max ${budget.maxSessionRequestsForJourney}`,
    );
  }
  if (observation.overviewRequests > budget.maxOverviewRequestsForJourney) {
    violations.push(
      `Overview requests ${observation.overviewRequests} exceeded max ${budget.maxOverviewRequestsForJourney}`,
    );
  }
  if (observation.queueRequests > budget.maxQueueRequestsForJourney) {
    violations.push(
      `Queue requests ${observation.queueRequests} exceeded max ${budget.maxQueueRequestsForJourney}`,
    );
  }
  if (observation.detailRequests > budget.maxDetailRequestsForJourney) {
    violations.push(
      `Detail requests ${observation.detailRequests} exceeded max ${budget.maxDetailRequestsForJourney}`,
    );
  }
  if (observation.totalReadRequests > budget.maxTotalReadRequestsForJourney) {
    violations.push(
      `Total read requests ${observation.totalReadRequests} exceeded max ${budget.maxTotalReadRequestsForJourney}`,
    );
  }

  return { ok: violations.length === 0, violations };
}

export function buildIdentityScopeKey(userId: number, grantId: number | null | undefined): string {
  return `${userId}:${grantId ?? "none"}`;
}

export function buildRestaurantsReadKey(query: QueueQuery): string {
  const state = query.state ?? "";
  const page = query.page || "1";
  const pageSize = query.page_size || String(QUEUE_DEFAULT_PAGE_SIZE);
  const sp = new URLSearchParams();
  sp.set("state", state);
  sp.set("page", page);
  sp.set("page_size", pageSize);
  return `restaurants?${sp.toString()}`;
}

export function buildRestaurantDetailReadKey(restaurantId: string): string {
  return `restaurant:${encodeURIComponent(restaurantId)}`;
}

function createAbortError(message = "The operation was aborted."): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

type Subscriber<T> = {
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  cleanup: () => void;
};

type InFlightEntry = {
  scopeKey: string;
  resourceKey: string;
  controller: AbortController;
  subscribers: Set<Subscriber<unknown>>;
  settled: boolean;
  invalidated: boolean;
};

export type ReadCoordinatorStats = {
  inFlightCount: number;
  started: number;
  coalesced: number;
  cancelled: number;
  invalidated: number;
};

export type InFlightReadCoordinator = {
  read: <T>(
    scopeKey: string,
    resourceKey: string,
    fetcher: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ) => Promise<T>;
  invalidate: (scopeKey: string, resourcePrefix?: string) => void;
  clear: () => void;
  getStats: () => ReadCoordinatorStats;
};

function abortEntry(entry: InFlightEntry): void {
  if (entry.settled || entry.invalidated) return;
  entry.invalidated = true;
  entry.settled = true;
  const error = createAbortError();
  for (const subscriber of entry.subscribers) {
    subscriber.cleanup();
    subscriber.reject(error);
  }
  entry.subscribers.clear();
  entry.controller.abort();
}

export function createInFlightReadCoordinator(): InFlightReadCoordinator {
  const inFlight = new Map<string, InFlightEntry>();
  let started = 0;
  let coalesced = 0;
  let cancelled = 0;
  let invalidated = 0;

  function removeIfCurrent(mapKey: string, entry: InFlightEntry): void {
    if (inFlight.get(mapKey) === entry) {
      inFlight.delete(mapKey);
    }
  }

  function read<T>(
    scopeKey: string,
    resourceKey: string,
    fetcher: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(createAbortError());
    }

    const mapKey = `${scopeKey}\0${resourceKey}`;
    let entry = inFlight.get(mapKey);
    let isCreator = false;
    let finishResolve: ((value: unknown) => void) | null = null;
    let finishReject: ((reason: unknown) => void) | null = null;

    if (entry && !entry.settled && !entry.invalidated) {
      coalesced += 1;
    } else {
      const created: InFlightEntry = {
        scopeKey,
        resourceKey,
        controller: new AbortController(),
        subscribers: new Set(),
        settled: false,
        invalidated: false,
      };
      inFlight.set(mapKey, created);
      entry = created;
      isCreator = true;
      started += 1;

      finishResolve = (value: unknown) => {
        removeIfCurrent(mapKey, created);
        if (created.settled || created.invalidated) return;
        created.settled = true;
        for (const subscriber of created.subscribers) {
          subscriber.cleanup();
          subscriber.resolve(value);
        }
        created.subscribers.clear();
      };

      finishReject = (reason: unknown) => {
        removeIfCurrent(mapKey, created);
        if (created.settled || created.invalidated) return;
        created.settled = true;
        for (const subscriber of created.subscribers) {
          subscriber.cleanup();
          subscriber.reject(reason);
        }
        created.subscribers.clear();
      };
    }

    const activeEntry = entry;
    const resultPromise = new Promise<T>((resolve, reject) => {
      let cleaned = false;
      let onAbort: (() => void) | null = null;

      const subscriber: Subscriber<unknown> = {
        resolve: value => resolve(value as T),
        reject,
        cleanup: () => {
          if (cleaned) return;
          cleaned = true;
          if (signal && onAbort) {
            signal.removeEventListener("abort", onAbort);
          }
        },
      };

      if (signal) {
        onAbort = () => {
          if (!activeEntry.subscribers.delete(subscriber)) return;
          subscriber.cleanup();
          reject(createAbortError());
          if (activeEntry.subscribers.size === 0 && !activeEntry.settled && !activeEntry.invalidated) {
            cancelled += 1;
            removeIfCurrent(mapKey, activeEntry);
            abortEntry(activeEntry);
          }
        };
        signal.addEventListener("abort", onAbort, { once: true });
      }

      activeEntry.subscribers.add(subscriber);
    });

    if (isCreator && finishResolve && finishReject) {
      try {
        Promise.resolve(fetcher(activeEntry.controller.signal)).then(finishResolve, finishReject);
      } catch (err) {
        finishReject(err);
      }
    }

    return resultPromise;
  }

  function invalidate(scopeKey: string, resourcePrefix?: string): void {
    for (const [mapKey, entry] of [...inFlight.entries()]) {
      if (entry.scopeKey !== scopeKey) continue;
      if (resourcePrefix !== undefined && !entry.resourceKey.startsWith(resourcePrefix)) continue;
      inFlight.delete(mapKey);
      invalidated += 1;
      abortEntry(entry);
    }
  }

  function clear(): void {
    for (const [mapKey, entry] of [...inFlight.entries()]) {
      inFlight.delete(mapKey);
      invalidated += 1;
      abortEntry(entry);
    }
  }

  function getStats(): ReadCoordinatorStats {
    return {
      inFlightCount: inFlight.size,
      started,
      coalesced,
      cancelled,
      invalidated,
    };
  }

  return { read, invalidate, clear, getStats };
}
