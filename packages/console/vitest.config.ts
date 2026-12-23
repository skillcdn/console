import { defineConfig } from "vitest/config";

/** The command and the runner: their tests start processes and write files, each in a world of its own. */
const COMMAND = ["src/cli/**/*.test.ts", "src/runner/**/*.test.ts"];

// The template of a plugin ships with the package and carries tests of its own, which run in the
// plugin `console-plugin init` writes (examples/plugin-hello in this repository), not here.
export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "template/**"],
    // Some tests here start a process, write a tree of files or draw a picture pixel by pixel.
    // `pnpm check` runs every workspace's tests at once, and on a machine busy with that each
    // has taken longer than the five seconds a test gets by default, a different one each run.
    testTimeout: 20_000,
    // The runner's tests wait on short timers and share nothing, so those of a file run side by
    // side: what this bounds is what waits at once, not what computes.
    maxConcurrency: 16,
    projects: [
      { extends: true, test: { name: "command", include: COMMAND } },
      {
        extends: true,
        test: {
          name: "pages",
          exclude: COMMAND,
          // What these tests read, they read again and again: the schemas, the words of every
          // language, the components. A worker loads it once for all of its files and not once
          // for each, which took most of their time. It asks that a file leaves nothing behind:
          // a clock or a global that a test replaces is put back after it.
          isolate: false,
        },
      },
    ],
  },
});
