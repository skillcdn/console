import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integration tests create and migrate a database per file. The bounds end a test that hangs:
    // they are no measure of a slow one, which takes several times as long on a machine that does
    // other work beside the check.
    testTimeout: 90_000,
    hookTimeout: 120_000,
    // The same for what a test waits to see (`expect.poll`), which gets one second by default.
    expect: { poll: { timeout: 20_000 } },
    // The browser tests drive a real Chromium: `pnpm test:browser`, apart from `pnpm check`.
    exclude: [...configDefaults.exclude, "**/*.browser.test.ts", "**/*.load.int.test.ts"],
    // The records of what a release keeps (`surface/`, docs/specs/stability.md) are written by
    // `pnpm surface:write` and by nothing else: a plain run compares, and fails where a record
    // is not there.
    update: "none",
  },
});
