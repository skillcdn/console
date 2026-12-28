import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integration tests create and migrate a database per file.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // The browser tests drive a real Chromium: `pnpm test:browser`, apart from `pnpm check`.
    exclude: [...configDefaults.exclude, "**/*.browser.test.ts"],
    // The records of what a release keeps (`surface/`, docs/specs/stability.md) are written by
    // `pnpm surface:write` and by nothing else: a plain run compares, and fails where a record
    // is not there.
    update: "none",
  },
});
