// Nothing is published from a commit whose checks did not pass (ADR-0343). The release workflow
// and the checks start on the same push, so the release asks here before it packs: this reads
// the runs of the checks' workflow on the commit at hand until the newest of them has ended, and
// succeeds only where that run did.
//
//   node scripts/await-checks.mjs [--workflow ci.yml] [--minutes 45] [--seconds 20]
//
// It reads GITHUB_REPOSITORY, GITHUB_SHA and GITHUB_API_URL as a job of the git host has them,
// and GITHUB_TOKEN where one is given. It ends with 0 where the checks passed, with 1 where they
// did not or did not end in time, and with 64 where it was not told what to ask for. Its test,
// scripts/await-checks.test.mjs, reads the verdict by itself and runs the whole wait against a
// host of its own, by a clock of its own.
import process from "node:process";

const USAGE = "usage: node scripts/await-checks.mjs [--workflow FILE] [--minutes N] [--seconds N]";

/**
 * What the runs of the checks on one commit say: `passed`, `failed`, or `waiting` while the one
 * that counts has not ended. The one that counts is the newest: a run started again keeps its
 * number and is told by its attempt, and another run on the same commit has a later number. A
 * run that was cancelled, skipped or left without a conclusion is no pass: whoever wants the
 * release runs the checks again, and then this job.
 */
export function verdictOf(runs) {
  let newest;
  for (const run of runs) {
    const later =
      newest === undefined ||
      run.run_number > newest.run_number ||
      (run.run_number === newest.run_number && (run.run_attempt ?? 1) > (newest.run_attempt ?? 1));
    if (later) {
      newest = run;
    }
  }
  if (newest === undefined) {
    return { state: "waiting", why: "no run of the checks on this commit yet" };
  }
  const run = newest.html_url;
  if (newest.status !== "completed") {
    return { state: "waiting", why: `the checks are ${newest.status}`, run };
  }
  if (newest.conclusion === "success") {
    return { state: "passed", run };
  }
  return { state: "failed", why: `the checks ended as ${newest.conclusion}`, run };
}

/** What was asked for on the command line, or an error that says what is wrong with it. */
export function optionsOf(args) {
  const options = { workflow: "ci.yml", minutes: 45, seconds: 20 };
  const bounds = { minutes: [1, 180], seconds: [1, 600] };
  for (let at = 0; at < args.length; at += 2) {
    const name = args[at]?.replace(/^--/, "");
    const value = args[at + 1];
    if (!args[at].startsWith("--") || !(name in options) || value === undefined) {
      throw new Error(USAGE);
    }
    if (name === "workflow") {
      if (!/^[\w.-]+\.ya?ml$/.test(value)) {
        throw new Error("--workflow takes the file name of a workflow");
      }
      options.workflow = value;
      continue;
    }
    const [least, most] = bounds[name];
    const number = Number(value);
    if (!Number.isInteger(number) || number < least || number > most) {
      throw new Error(`--${name} takes a whole number from ${least} to ${most}`);
    }
    options[name] = number;
  }
  return options;
}

async function runsOf({ api, repository, workflow, commit, token }) {
  const url = new URL(
    `${api}/repos/${repository}/actions/workflows/${encodeURIComponent(workflow)}/runs`,
  );
  url.searchParams.set("head_sha", commit);
  url.searchParams.set("event", "push");
  url.searchParams.set("per_page", "20");
  const response = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`the git host answered ${response.status} for the runs of ${workflow}`);
  }
  const body = await response.json();
  return Array.isArray(body?.workflow_runs) ? body.workflow_runs : [];
}

/** What the wait reads the time from and says its lines to: the process's own, or a test's. */
const WORLD = {
  now: () => Date.now(),
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  out: (line) => process.stdout.write(line),
  err: (line) => process.stderr.write(line),
};

/** The wait itself: the code the job ends with. Whatever is no pass by the deadline is 1. */
export async function main(args, env, world = WORLD) {
  const { workflow, minutes, seconds } = optionsOf(args);
  const repository = env.GITHUB_REPOSITORY ?? "";
  const commit = env.GITHUB_SHA ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("GITHUB_REPOSITORY and GITHUB_SHA name the repository and the commit");
  }
  const asked = {
    api: env.GITHUB_API_URL || "https://api.github.com",
    repository,
    workflow,
    commit,
    token: env.GITHUB_TOKEN,
  };
  const deadline = world.now() + minutes * 60_000;
  let said;
  for (;;) {
    let verdict;
    try {
      verdict = verdictOf(await runsOf(asked));
    } catch (error) {
      // An answer that did not come is asked for again: the checks go on meanwhile.
      verdict = { state: "waiting", why: error instanceof Error ? error.message : String(error) };
    }
    if (verdict.state === "passed") {
      world.out(`The checks of ${commit} passed: ${verdict.run}\n`);
      return 0;
    }
    if (verdict.state === "failed") {
      world.err(
        `Nothing is published from ${commit}: ${verdict.why} (${verdict.run}). Run the checks again where they should pass, and then this job.\n`,
      );
      return 1;
    }
    if (verdict.why !== said) {
      world.out(`Waiting: ${verdict.why}${verdict.run ? ` (${verdict.run})` : ""}\n`);
      said = verdict.why;
    }
    if (world.now() + seconds * 1000 > deadline) {
      world.err(
        `Nothing is published from ${commit}: its checks did not end within ${minutes} minutes. Run this job again once they have.\n`,
      );
      return 1;
    }
    await world.wait(seconds * 1000);
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2), process.env);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 64;
  }
}
