import { defineConfig } from "drizzle-kit";

// Used by `pnpm --filter @skillcdn/console-app run generate:control --name <what-changed>` only:
// the migrations of the control database (ADR-0363), a set of its own beside the board's.
// Generating needs no database: it diffs src/db/control/schema.ts against the last snapshot.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/control/schema.ts",
  out: "./drizzle-control",
  casing: "snake_case",
});
