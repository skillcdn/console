// Holds the wait of the release for the checks (scripts/await-checks.mjs) to its verdict: what
// it reads as passed, what as failed, and what it goes on waiting for. Then the wait whole,
// against a git host of the test's own and by a clock that only a wait moves: what it asks
// for, and that whatever is no pass by the deadline publishes nothing.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as checks from "./await-checks.mjs";

const { main, optionsOf, verdictOf } = checks;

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

const COMMIT = "c0de".repeat(10);

/** Runs the wait against a host that answers each request by its number, to its end. */
async function waited(answer, env = {}) {
  const asked = [];
  const server = createServer((request, response) => {
    asked.push({
      url: new URL(request.url, "http://host.test"),
      authorization: request.headers.authorization,
    });
    const [status, body] = answer(asked.length);
    response.writeHead(status, { "content-type": "application/json" });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  let now = 0;
  const said = [];
  try {
    const code = await main(
      ["--minutes", "1", "--seconds", "20"],
      {
        GITHUB_REPOSITORY: "acme/console",
        GITHUB_SHA: COMMIT,
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
        ...env,
      },
      {
        now: () => now,
        wait: async (ms) => {
          now += ms;
        },
        out: (line) => said.push(line),
        err: (line) => said.push(line),
      },
    );
    return { code, asked, said: said.join("") };
  } finally {
    await new Promise((done) => server.close(done));
  }
}

const answers = (fields) => [200, { workflow_runs: [run(fields)] }];

test("asks for the runs of the checks on this commit's push, and ends with 0 where they passed", async () => {
  const { code, asked, said } = await waited(() => answers({}), { GITHUB_TOKEN: "word" });
  assert.equal(code, 0);
  assert.equal(asked.length, 1);
  const [{ url, authorization }] = asked;
  assert.equal(url.pathname, "/repos/acme/console/actions/workflows/ci.yml/runs");
  // The runs of this commit and of a push alone: a run of another commit, or one somebody
  // started on a pull request from a fork, is no verdict on what is published.
  assert.equal(url.searchParams.get("head_sha"), COMMIT);
  assert.equal(url.searchParams.get("event"), "push");
  assert.equal(authorization, "Bearer word");
  assert.match(said, /^The checks of c0de.* passed: /);
});

test("ends with 1 where the checks failed, at the first answer", async () => {
  for (const conclusion of ["failure", "cancelled"]) {
    const { code, asked, said } = await waited(() => answers({ conclusion }));
    assert.equal(code, 1, conclusion);
    assert.equal(asked.length, 1);
    assert.match(said, /^Nothing is published from c0de/);
  }
});

test("goes on asking a host that refuses, and ends with 1 at the deadline", async () => {
  const { code, asked, said } = await waited(() => [403, { message: "rate limit" }]);
  assert.equal(code, 1);
  // A minute, asked every twenty seconds: at its start and three times after.
  assert.equal(asked.length, 4);
  assert.match(said, /Waiting: the git host answered 403/);
  assert.match(said, /Nothing is published from c0de.*did not end within 1 minutes/);
});

test("ends with 1 where the run is still waiting its turn at the deadline", async () => {
  const { code, asked, said } = await waited(() => answers({ status: "queued", conclusion: null }));
  assert.equal(code, 1);
  assert.equal(asked.length, 4);
  assert.match(said, /Waiting: the checks are queued/);
  assert.match(said, /did not end within 1 minutes/);
});

test("takes the answer that comes after a host refused twice", async () => {
  const { code, asked } = await waited((n) => (n < 3 ? [429, {}] : answers({})));
  assert.equal(code, 0);
  assert.equal(asked.length, 3);
});

test("takes nothing but a list of runs for an answer", async () => {
  for (const body of ["<html>", { total_count: 0 }, { workflow_runs: "none" }]) {
    const { code, asked } = await waited(() => [200, body]);
    assert.equal(code, 1, JSON.stringify(body));
    assert.equal(asked.length, 4);
  }
});

test("ends with an error where it is not told which commit of which repository", async () => {
  await assert.rejects(main([], { GITHUB_REPOSITORY: "acme/console" }), /GITHUB_SHA/);
  await assert.rejects(main([], { GITHUB_SHA: COMMIT }), /GITHUB_REPOSITORY/);
});
