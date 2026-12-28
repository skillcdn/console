// Holds the wait of the release for the checks (scripts/await-checks.mjs) to its verdict: what
// it reads as passed, what as failed, and what it goes on waiting for.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as checks from "./await-checks.mjs";

const { optionsOf, verdictOf } = checks;

const run = (fields) => ({
  run_number: 7,
  run_attempt: 1,
  status: "completed",
  conclusion: "success",
  html_url: "https://git.example/runs/7",
  ...fields,
});

test("waits while there is no run on the commit", () => {
  assert.deepEqual(verdictOf([]), {
    state: "waiting",
    why: "no run of the checks on this commit yet",
  });
});

test("waits while the run has not ended, whatever it is doing", () => {
  for (const status of ["queued", "in_progress", "waiting", "requested", "pending"]) {
    const verdict = verdictOf([run({ status, conclusion: null })]);
    assert.equal(verdict.state, "waiting", status);
    assert.equal(verdict.why, `the checks are ${status}`);
    assert.equal(verdict.run, "https://git.example/runs/7");
  }
});

test("passes on success alone", () => {
  assert.deepEqual(verdictOf([run({})]), { state: "passed", run: "https://git.example/runs/7" });
  for (const conclusion of [
    "failure",
    "cancelled",
    "timed_out",
    "skipped",
    "neutral",
    "action_required",
    "stale",
    "startup_failure",
    null,
    undefined,
  ]) {
    const verdict = verdictOf([run({ conclusion })]);
    assert.equal(verdict.state, "failed", String(conclusion));
    assert.equal(verdict.why, `the checks ended as ${conclusion}`);
  }
});

test("goes by the newest run on the commit, in whatever order they are answered", () => {
  const failed = run({ run_number: 7, conclusion: "failure" });
  const passed = run({ run_number: 9, html_url: "https://git.example/runs/9" });
  const running = run({ run_number: 11, status: "in_progress", conclusion: null });
  assert.equal(verdictOf([failed, passed]).state, "passed");
  assert.equal(verdictOf([passed, failed]).state, "passed");
  assert.equal(verdictOf([passed, failed]).run, "https://git.example/runs/9");
  // A run that passed is no pass once a later one is under way.
  assert.equal(verdictOf([passed, running, failed]).state, "waiting");
  assert.equal(
    verdictOf([run({ run_number: 12, conclusion: "cancelled" }), passed]).state,
    "failed",
  );
});

test("goes by the newest attempt of a run started again", () => {
  const first = run({ conclusion: "cancelled" });
  const again = run({ run_attempt: 2 });
  assert.equal(verdictOf([first, again]).state, "passed");
  assert.equal(verdictOf([again, first]).state, "passed");
  assert.equal(verdictOf([run({ run_attempt: 3, conclusion: "failure" }), again]).state, "failed");
  // An answer that names no attempt is the first.
  assert.equal(
    verdictOf([run({ run_attempt: undefined, conclusion: "failure" }), again]).state,
    "passed",
  );
});

test("reads what it was asked for, within bounds", () => {
  assert.deepEqual(optionsOf([]), { workflow: "ci.yml", minutes: 45, seconds: 20 });
  assert.deepEqual(optionsOf(["--workflow", "checks.yaml", "--minutes", "5", "--seconds", "2"]), {
    workflow: "checks.yaml",
    minutes: 5,
    seconds: 2,
  });
  for (const args of [
    ["--minutes"],
    ["--minutes", "0"],
    ["--minutes", "181"],
    ["--minutes", "1.5"],
    ["--seconds", "soon"],
    ["--workflow", "../ci.yml"],
    ["--workflow", "ci"],
    ["--hours", "1"],
    ["minutes", "5"],
  ]) {
    assert.throws(() => optionsOf(args), Error, args.join(" "));
  }
});
