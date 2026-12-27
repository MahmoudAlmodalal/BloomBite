import { readFileSync } from "node:fs";

const input = readFileSync(0, "utf8");
if (process.argv.includes("--flutter")) {
  // Flutter interleaves JSON test events with blank lines and process notifications.
  const events = input.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  const tests = events.filter(event => event.type === "testDone" && !event.hidden);
  const complete = events.some(event => event.type === "done" && event.success === true);
  if (!complete || !tests.length || tests.some(test => test.skipped || test.result !== "success")) {
    console.error("Required Flutter tests incomplete");
    process.exit(1);
  }
  process.exit(0);
}
const report = JSON.parse(input);
if (report.stats) {
  const { expected, unexpected, skipped, flaky } = report.stats;
  if (!(expected > 0 && unexpected === 0 && skipped === 0 && flaky === 0)) {
    console.error("Required browser suite incomplete", report.stats);
    process.exitCode = 1;
  }
} else {
  const jobs = Object.values(report);
  if (!jobs.length || jobs.some(job => job.result !== "success")) {
    console.error("Required release jobs incomplete", report);
    process.exitCode = 1;
  }
}
