import process from "node:process";
import type { Role } from "./roles.js";
import { endSoon, shutdownSignal } from "./stop.js";

// The roles that run until they are stopped are listened for here, before anything else of the
// console is loaded, and are handed what was heard (stop.ts): the first process of a container
// ignores a signal nobody listens for. So this module imports nothing but that, and loads the
// rest itself, below: what a module imports is loaded before its first line runs, and the
// configuration alone took seconds of a busy machine, in which a stop was lost. The other roles
// end by themselves, and a signal ends them as it ends any process.
const word = process.argv[2];
const stopped =
  word === "api" || word === "worker" || word === "runner" ? shutdownSignal() : undefined;

const { ConfigError, holdsWorkspaces, loadDeployment } = await import("./config/config.js");
const { createLogger } = await import("./logger.js");
const { IMAGE_EXIT, migrateStep, ROLE_USAGE, ROLES, selectRole } = await import("./roles.js");

// The one entry point of the image: the first argument selects the role (ADR-0002). Exit
// codes, which the image keeps: 64 for a usage error, 78 for invalid configuration, 70 for an
// internal failure, and 1 where `verify` found a transcript that does not hold, `migrate
// reseal` left a value under the secret before, `migrate` left a workspace of a deployment that
// holds several behind (ADR-0369), or `admin` refused what it was asked.
const EXIT_BROKEN = IMAGE_EXIT.refused;
const EXIT_USAGE = IMAGE_EXIT.usage;
const EXIT_CONFIG = IMAGE_EXIT.configuration;
const EXIT_FAILURE = IMAGE_EXIT.failure;

async function run(role: Role, args: readonly string[]): Promise<void> {
  let config: ReturnType<typeof loadDeployment>;
  try {
    config = loadDeployment();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = EXIT_CONFIG;
      return;
    }
    throw error;
  }
  const logger = createLogger({ level: config.logLevel, role });
  try {
    if (holdsWorkspaces(config)) {
      // A control database in place of the one database (ADR-0363): the roles' own steps over it.
      const { runWorkspacesRole } = await import("./tenancy/roles.js");
      const answered = await runWorkspacesRole(config, logger, role, args, stopped);
      if ("usage" in answered) {
        process.stderr.write(`usage: ${answered.usage}\n`);
        process.exitCode = EXIT_USAGE;
      } else if ("left" in answered) {
        if (answered.left > 0) {
          process.exitCode = EXIT_BROKEN;
        }
      } else if (answered.refused) {
        process.stderr.write(`${answered.said}\n`);
        process.exitCode = EXIT_BROKEN;
      } else {
        process.stdout.write(`${answered.said}\n`);
      }
      return;
    }
    // Each role loads its own dependency graph, so `migrate` does not pay for the HTTP stack.
    if (role === "api") {
      const { runApi } = await import("./roles/api.js");
      await runApi(config, logger, stopped);
    } else if (role === "worker") {
      const { runWorker } = await import("./roles/worker.js");
      await runWorker(config, logger, stopped);
    } else if (role === "runner") {
      const { runRunner } = await import("./roles/runner.js");
      await runRunner(config, logger, stopped);
    } else if (role === "admin") {
      const { runAdmin } = await import("./roles/admin.js");
      const answered = await runAdmin(config, args);
      if ("usage" in answered) {
        process.stderr.write(`usage: ${answered.usage}\n`);
        process.exitCode = EXIT_USAGE;
      } else if (answered.refused) {
        process.stderr.write(`${answered.said}\n`);
        process.exitCode = EXIT_BROKEN;
      } else {
        process.stdout.write(`${answered.said}\n`);
      }
    } else if (role === "verify") {
      const { runVerify } = await import("./roles/verify.js");
      const verified = await runVerify(config, logger, args);
      if ("usage" in verified) {
        process.stderr.write(`usage: console ${ROLE_USAGE.verify}: ${verified.usage}\n`);
        process.exitCode = EXIT_USAGE;
      } else if (verified.unheld > 0) {
        process.exitCode = EXIT_BROKEN;
      }
    } else {
      const step = migrateStep(args);
      if (step === undefined) {
        process.stderr.write(`usage: console ${ROLE_USAGE.migrate}\n`);
        process.exitCode = EXIT_USAGE;
      } else if (step === "reseal") {
        const { runReseal } = await import("./roles/reseal.js");
        if ((await runReseal(config, logger)).left > 0) {
          process.exitCode = EXIT_BROKEN;
        }
      } else {
        const { runMigrate } = await import("./roles/migrate.js");
        await runMigrate(config, logger);
      }
    }
  } catch (error) {
    // Settings that only a role can check, such as a directory it is pointed at.
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}
`);
      process.exitCode = EXIT_CONFIG;
      return;
    }
    logger.fatal({ err: error }, "fatal error");
    process.exitCode = EXIT_FAILURE;
  }
}

const selection = selectRole(process.argv.slice(2));
if (selection.ok) {
  await run(selection.role, selection.args);
  if (selection.role === "api" || selection.role === "worker" || selection.role === "runner") {
    // Their end is held to the grace (stop.ts), and the process's with it.
    endSoon();
  }
} else {
  process.stderr.write(`usage: console <${ROLES.join("|")}>\n`);
  process.exitCode = EXIT_USAGE;
}
