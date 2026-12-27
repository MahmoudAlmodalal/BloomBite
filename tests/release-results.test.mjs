import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("required job and test results fail closed", () => {
  const check = result => spawnSync(process.execPath, ["scripts/release-results.mjs"], {
    input: JSON.stringify(result), encoding: "utf8",
  }).status;
  assert.equal(check({ web: { result: "success" }, mobile: { result: "success" } }), 0);
  assert.equal(check({}), 1);
  for (const result of ["skipped", "failure", "cancelled"]) {
    assert.equal(check({ web: { result: "success" }, mobile: { result } }), 1);
  }
  assert.equal(check({ stats: { expected: 1, skipped: 0, unexpected: 0, flaky: 0 } }), 0);
  assert.equal(check({ stats: { expected: 1, skipped: 1, unexpected: 0, flaky: 0 } }), 1);
  assert.equal(check({ stats: { expected: 0, skipped: 0, unexpected: 0, flaky: 0 } }), 1);
});

test("mobile test report requires completed, non-skipped tests", () => {
  const check = events => spawnSync(process.execPath, ["scripts/release-results.mjs", "--flutter"], {
    input: events.map(event => JSON.stringify(event)).join("\n\n"), encoding: "utf8",
  }).status;
  const passed = { type: "testDone", result: "success", skipped: false };
  const done = { type: "done", success: true };
  assert.equal(check([passed, done]), 0);
  assert.equal(check([[{ event: "test.startedProcess" }], { ...passed, hidden: true }, passed, done]), 0);
  assert.equal(check([{ ...passed, hidden: true }, done]), 1);
  assert.equal(check([done]), 1);
  assert.equal(check([passed]), 1);
  assert.equal(check([passed, { ...passed, skipped: true }, done]), 1);
});
