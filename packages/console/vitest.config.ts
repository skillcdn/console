import { defineConfig } from "vitest/config";

/** The tests of the command: each runs all of it, against a console the test writes down. */
const COMMAND = ["src/cli/**/*.test.ts"];

/** The runner's: they start processes and write files, each file in a world of its own. */
const RUNNER = ["src/runner/**/*.test.ts"];

// The template of a plugin ships with the package and carries tests of its own, which run in the
// plugin `console-plugin init` writes (examples/plugin-hello in this repository), not here.
export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "template/**"],
    // The records of what a release keeps (`surface/`, docs/specs/stability.md) are written by
    // `pnpm surface:write` and by nothing else: a plain run compares, and fails where a record
    // is not there.
    update: "none",
    // Some tests here start a process, write a tree of files or draw a picture pixel by pixel.
    // `pnpm check` runs every workspace's tests at once, and on a machine busy with that each
    // has taken longer than the five seconds a test gets by default, a different one each run, and
    // longer than twenty to start and end one process. The bound ends a test that hangs: it is no
    // measure of a slow one.
    testTimeout: 60_000,
    // The same for what a test waits to see (`expect.poll`), which gets one second by default.
    expect: { poll: { timeout: 15_000 } },
    // The runner's tests wait on short timers and share nothing, so those of a file run side by
    // side: what this bounds is what waits at once, not what computes.
    maxConcurrency: 16,
    // What the tests of the command and of the pages read, they read again and again: the whole
    // command, the schemas, the words of every language, the components. A worker loads it once
    // for all of its files and not once for each (`isolate: false`), which took most of their
    // time. It asks that a file leaves nothing behind: a clock, a global or a setting of a module
    // that a test replaces is put back.
    projects: [
      { extends: true, test: { name: "command", include: COMMAND, isolate: false } },
      { extends: true, test: { name: "runner", include: RUNNER } },
      {
        extends: true,
        test: { name: "pages", exclude: [...COMMAND, ...RUNNER], isolate: false },
      },
    ],
  },
});
