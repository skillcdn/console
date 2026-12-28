import { defineConfig } from "vitest/config";

// What one workspace costs another in one process (`*.load.int.test.ts`): figures for whoever reads
// them, on a machine left alone meanwhile, and so apart from `pnpm check`. `pnpm test:load`.
export default defineConfig({
  test: {
    include: ["src/**/*.load.int.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 180_000,
    fileParallelism: false,
    // The figures are what it is run for.
    disableConsoleIntercept: true,
  },
});
