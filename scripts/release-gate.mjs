// Validate an evidence register. No network, deployment or pilot permissions.
import { readFileSync } from "node:fs";

const required = [
  ...Array.from({ length: 13 }, (_, i) => "#" + (i + 6)),
  "deliveryModes", "terms", "commissions", "currency", "geography", "supportCoverage",
  "providers", "infrastructure", "mediaRights", "privacy", "retention", "accessibility",
  "signing", "storeMetadata", "stagingIsolation", "ci", "customerJourneys", "operations",
  "rolloutControls", "alerts", "settlementRehearsal", "android", "ios", "restore",
];
const fields = ["owner", "platform", "build", "environment", "steps", "expected", "observed", "evidence"];
const create = process.argv[2] === "--new";
const revision = process.argv[create ? 3 : 2];
const filled = value => typeof value === "string" && value.trim().length > 0;
if (!/^[a-f0-9]{40}$/.test(revision)) {
  console.error("Usage: node scripts/release-gate.mjs [--new] <commit SHA> [< evidence.json]");
  process.exit(2);
}
if (create) {
  const empty = Object.fromEntries(fields.map(key => [key, ""]));
  const checks = Object.fromEntries(required.map(key => [key, { status: "pending", revision, ...empty }]));
  console.log(JSON.stringify({ revision, owner: "", checks }, null, 2));
} else {
  const record = JSON.parse(readFileSync(0, "utf8"));
  const outstanding = [];
  if (record?.revision !== revision) outstanding.push("candidate revision");
  if (!filled(record?.owner)) outstanding.push("release owner");
  for (const name of required) {
    const check = record?.checks?.[name];
    if (check?.status !== "passed" || check.revision !== revision ||
        fields.some(field => !filled(check[field]))) outstanding.push(name);
  }
  console.log(JSON.stringify({
    revision, decision: outstanding.length ? "blocked" : "ready-for-owner-review", outstanding,
  }, null, 2));
  if (outstanding.length) process.exitCode = 1;
}
