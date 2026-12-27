import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

const revision = "e".repeat(40);
const run = (input, ...args) => spawnSync(process.execPath, ["scripts/release-gate.mjs", ...args], {
  encoding: "utf8", input: JSON.stringify(input),
});

test("release gate records missing evidence and rejects skipped or stale results", () => {
  const draft = run(null, "--new", revision);
  assert.equal(draft.status, 0, draft.stderr);
  const record = JSON.parse(draft.stdout);
  assert.equal(run(record, revision).status, 1);
  record.owner = "Release manager";
  for (const check of Object.values(record.checks)) {
    Object.assign(check, {
      status: "passed", owner: "QA", revision, platform: "web",
      build: "rc1", environment: "staging", steps: "Repeat order",
      expected: "One receipt", observed: "One receipt", evidence: "artifacts/report.json",
    });
  }
  assert.equal(run(record, revision).status, 0);
  for (const status of ["failed", "skipped", "pending"]) {
    record.checks.ci.status = status;
    const rejected = run(record, revision);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stdout, /ci/);
  }
  record.checks.ci.status = "passed";
  record.checks.android.revision = "a".repeat(40);
  assert.equal(run(record, revision).status, 1);
  record.checks.android.revision = revision;
  assert.equal(run(record, "a".repeat(40)).status, 1);
  delete record.checks["#18"];
  assert.equal(run(record, revision).status, 1);
});
