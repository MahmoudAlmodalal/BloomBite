import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_OVERVIEW_READ_KEY,
  DASHBOARD_SESSION_READ_KEY,
  QUEUE_BUDGETS,
  QUEUE_DEFAULT_PAGE_SIZE,
  QUEUE_MAX_PAGE,
  QUEUE_MAX_PAGE_SIZE,
  buildIdentityScopeKey,
  buildRestaurantDetailReadKey,
  buildRestaurantsReadKey,
  createInFlightReadCoordinator,
  evaluateRequestBudget,
} from "../src/components/dashboard/reads.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("pagination constants match server contract and OpenAPI bounds", () => {
  assert.equal(QUEUE_DEFAULT_PAGE_SIZE, 30);
  assert.equal(QUEUE_MAX_PAGE_SIZE, 50);
  assert.equal(QUEUE_MAX_PAGE, 10_000);
  assert.equal(QUEUE_BUDGETS.defaultQueuePageSize, 30);
  assert.equal(QUEUE_BUDGETS.maxQueuePageSize, 50);
  assert.equal(QUEUE_BUDGETS.maxDuplicateInFlightRequests, 0);
  assert.equal(ADMIN_OVERVIEW_READ_KEY, "overview");
  assert.equal(DASHBOARD_SESSION_READ_KEY, "session");
});

test("canonical read keys merge equivalent default queries and keep distinct or invalid values separate", () => {
  assert.equal(buildIdentityScopeKey(7, 12), "7:12");
  assert.equal(buildIdentityScopeKey(7, null), "7:none");
  assert.equal(buildIdentityScopeKey(7, undefined), "7:none");

  const defaultKey = buildRestaurantsReadKey({});
  assert.equal(defaultKey, buildRestaurantsReadKey({ state: "", page: "1", page_size: "30" }));
  assert.equal(defaultKey, buildRestaurantsReadKey({ state: undefined, page: "", page_size: "" }));
  assert.notEqual(defaultKey, buildRestaurantsReadKey({ state: "draft" }));
  assert.notEqual(defaultKey, buildRestaurantsReadKey({ page: "2" }));
  assert.notEqual(defaultKey, buildRestaurantsReadKey({ page_size: "10" }));
  assert.notEqual(defaultKey, buildRestaurantsReadKey({ page_size: "51" }));
  assert.notEqual(defaultKey, buildRestaurantsReadKey({ state: "bogus" }));
  assert.notEqual(defaultKey, buildRestaurantsReadKey({ page: "01" }));

  assert.equal(
    buildRestaurantDetailReadKey("11111111-1111-1111-1111-111111111111"),
    "restaurant:11111111-1111-1111-1111-111111111111",
  );
});

test("coalesces identical in-flight reads within one identity and never caches resolved results", async () => {
  const coordinator = createInFlightReadCoordinator();
  const scope = buildIdentityScopeKey(1, 10);
  const key = buildRestaurantsReadKey({ state: "draft", page: "1", page_size: "10" });

  let calls = 0;
  const gate = deferred();
  const fetcher = () => {
    calls += 1;
    return gate.promise;
  };

  const first = coordinator.read(scope, key, fetcher);
  const second = coordinator.read(scope, key, fetcher);
  assert.equal(calls, 1);
  assert.equal(coordinator.getStats().inFlightCount, 1);
  assert.equal(coordinator.getStats().coalesced, 1);

  gate.resolve({ items: [{ id: "r-1" }] });
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, { items: [{ id: "r-1" }] });
  assert.deepEqual(b, { items: [{ id: "r-1" }] });
  assert.equal(coordinator.getStats().inFlightCount, 0);

  // Settled result must NOT be cached globally or in the coordinator.
  const third = await coordinator.read(scope, key, async () => {
    calls += 1;
    return { items: [{ id: "r-2" }] };
  });
  assert.equal(calls, 2);
  assert.deepEqual(third, { items: [{ id: "r-2" }] });
});

test("never shares in-flight reads across different identities, grants, or shell coordinators", async () => {
  const shellA = createInFlightReadCoordinator();
  const shellB = createInFlightReadCoordinator();
  const key = buildRestaurantsReadKey({ page: "1", page_size: "30" });

  const gateUser1Grant1 = deferred();
  const gateUser2Grant2 = deferred();
  const gateUser1Grant3 = deferred();
  const gateShellB = deferred();
  let calls = 0;

  const p1 = shellA.read(buildIdentityScopeKey(1, 1), key, () => {
    calls += 1;
    return gateUser1Grant1.promise;
  });
  const p2 = shellA.read(buildIdentityScopeKey(2, 2), key, () => {
    calls += 1;
    return gateUser2Grant2.promise;
  });
  const p3 = shellA.read(buildIdentityScopeKey(1, 3), key, () => {
    calls += 1;
    return gateUser1Grant3.promise;
  });
  const p4 = shellB.read(buildIdentityScopeKey(1, 1), key, () => {
    calls += 1;
    return gateShellB.promise;
  });

  assert.equal(calls, 4);
  gateUser1Grant1.resolve("u1-g1");
  gateUser2Grant2.resolve("u2-g2");
  gateUser1Grant3.resolve("u1-g3");
  gateShellB.resolve("shell-b");

  assert.deepEqual(await Promise.all([p1, p2, p3, p4]), ["u1-g1", "u2-g2", "u1-g3", "shell-b"]);
});

test("aborting one subscriber preserves shared request; aborting the last subscriber cancels upstream", async () => {
  const coordinator = createInFlightReadCoordinator();
  const scope = buildIdentityScopeKey(1, 10);
  const key = buildRestaurantsReadKey({ state: "submitted" });

  const gate = deferred();
  let upstreamSignal;
  const fetcher = signal => {
    upstreamSignal = signal;
    return gate.promise;
  };

  const controllerA = new AbortController();
  const controllerB = new AbortController();
  const pA = coordinator.read(scope, key, fetcher, controllerA.signal);
  const pB = coordinator.read(scope, key, fetcher, controllerB.signal);

  controllerA.abort();
  await assert.rejects(pA, err => err.name === "AbortError");
  assert.equal(upstreamSignal.aborted, false);
  assert.equal(coordinator.getStats().inFlightCount, 1);

  gate.resolve("fresh");
  assert.equal(await pB, "fresh");

  // Second request where the sole subscriber aborts -> upstream signal aborts immediately.
  const gate2 = deferred();
  let cancelledSignal;
  const controllerC = new AbortController();
  const pC = coordinator.read(
    scope,
    key,
    signal => {
      cancelledSignal = signal;
      return gate2.promise;
    },
    controllerC.signal,
  );
  controllerC.abort();
  await assert.rejects(pC, err => err.name === "AbortError");
  assert.equal(cancelledSignal.aborted, true);
  assert.equal(coordinator.getStats().inFlightCount, 0);
  gate2.resolve("stale-after-abort");
});

test("invalidate and clear abort active reads, drop late stale responses, and isolate scopes", async () => {
  const coordinator = createInFlightReadCoordinator();
  const scope1 = buildIdentityScopeKey(1, 10);
  const scope2 = buildIdentityScopeKey(2, 20);
  const queueKey = buildRestaurantsReadKey({ state: "draft" });
  const detailKey = buildRestaurantDetailReadKey("abc");

  const staleQueue = deferred();
  const otherScopeQueue = deferred();
  const detailGate = deferred();
  let staleSignal;
  let otherSignal;

  const pStale = coordinator.read(scope1, queueKey, sig => {
    staleSignal = sig;
    return staleQueue.promise;
  });
  const pOther = coordinator.read(scope2, queueKey, sig => {
    otherSignal = sig;
    return otherScopeQueue.promise;
  });
  const pDetail = coordinator.read(scope1, detailKey, () => detailGate.promise);

  // Prefix invalidation affects only scope1 queue reads.
  coordinator.invalidate(scope1, "restaurants?");
  assert.equal(staleSignal.aborted, true);
  assert.equal(otherSignal.aborted, false);

  // Even if the stale upstream promise ignores abort and resolves later, caller must NOT see it.
  staleQueue.resolve("STALE_DRAFT");
  await assert.rejects(pStale, err => err.name === "AbortError");

  // Other scope continues unaffected.
  otherScopeQueue.resolve("OTHER_SCOPE_OK");
  assert.equal(await pOther, "OTHER_SCOPE_OK");

  // clear() aborts remaining active reads across all scopes.
  coordinator.clear();
  detailGate.resolve("STALE_DETAIL");
  await assert.rejects(pDetail, err => err.name === "AbortError");
  assert.equal(coordinator.getStats().inFlightCount, 0);
});

test("evaluateRequestBudget passes a bounded journey and fails on overfetching or duplicates", () => {
  const healthy = evaluateRequestBudget({
    sessionRequests: 1,
    overviewRequests: 1,
    queueRequests: 4,
    detailRequests: 1,
    totalReadRequests: 7,
    duplicateInFlightRequests: 0,
    maxQueueItemsReturned: 30,
    maxQueueResponseBytes: 12_400,
    maxDetailResponseBytes: 1_200,
    maxOverviewResponseBytes: 3_400,
    totalResponseBytes: 24_800,
  });
  assert.equal(healthy.ok, true);
  assert.deepEqual(healthy.violations, []);

  const violated = evaluateRequestBudget({
    sessionRequests: 2,
    overviewRequests: 2,
    queueRequests: 6,
    detailRequests: 2,
    totalReadRequests: 12,
    duplicateInFlightRequests: 1,
    maxQueueItemsReturned: 51,
    maxQueueResponseBytes: 40_000,
    maxDetailResponseBytes: 9_000,
    maxOverviewResponseBytes: 20_000,
    totalResponseBytes: 90_000,
  });
  assert.equal(violated.ok, false);
  assert.ok(violated.violations.some(v => /duplicate/i.test(v)));
  assert.ok(violated.violations.some(v => /items/i.test(v)));
  assert.ok(violated.violations.some(v => /queue.*bytes/i.test(v)));
  assert.ok(violated.violations.some(v => /queue.*requests/i.test(v)));
  assert.ok(violated.violations.some(v => /overview.*requests/i.test(v)));
  assert.ok(violated.violations.some(v => /session.*requests/i.test(v)));
  assert.ok(violated.violations.some(v => /detail.*requests/i.test(v)));
  assert.ok(violated.violations.some(v => /total.*requests/i.test(v)));
});
