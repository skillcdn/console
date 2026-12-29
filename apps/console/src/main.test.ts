import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

// The entry point as a process of its own, as the image starts it: a role that runs until it is
// stopped is listened for before the console is loaded, stays until then, and has ended within its
// grace. Nothing answers at the address of its database, so that no test here needs one.

const ENTRY = fileURLToPath(new URL("./main.ts", import.meta.url));
const TOLD = new URL("./testing/fixtures/entry-told.ts", import.meta.url).href;
/** An address of this machine that nothing listens on: refused at once. */
const NOWHERE = "postgres://console:not-a-real-password@127.0.0.1:9/console";
const ONE_CONSOLE = { DATABASE_URL: NOWHERE };
/** What signing in needs, which the runner role needs as the api has it. */
const SIGNED_IN = {
  PUBLIC_URL: "https://console.example.com",
  AUTH_SECRET: "an-auth-secret-of-at-least-32-characters",
  GITHUB_CLIENT_ID: "client-id-of-the-app",
  GITHUB_CLIENT_SECRET: "client-secret-of-the-app",
};
const WORKSPACES = { CONTROL_DATABASE_URL: NOWHERE, ...SIGNED_IN };

// What the system itself needs of a program, and nothing of whoever runs the tests.
// biome-ignore lint/style/noProcessEnv: handed to a process of its own, and read by no code here
const { PATH, SYSTEMROOT, TEMP } = process.env;

const running = new Set<ChildProcess>();
afterEach(() => {
  for (const child of running) {
    child.kill("SIGKILL");
  }
  running.clear();
});

/** A port of this machine that nothing listens on. */
async function freePort(): Promise<string> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  await once(probe, "close");
  return String(typeof address === "object" ? address?.port : address);
}

/** A role started as the image starts it, everything it said so far, and its exit code. */
async function start(role: string, environment: Record<string, string>) {
  const port = await freePort();
  const child = spawn(process.execPath, ["--import", "tsx", "--import", TOLD, ENTRY, role], {
    env: {
      PATH,
      SYSTEMROOT,
      TEMP,
      HOST: "127.0.0.1",
      PORT: port,
      ...environment,
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  running.add(child);
  let said = "";
  child.stdout?.on("data", (chunk) => {
    said += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    said += String(chunk);
  });
  const ended = once(child, "close").then(([code]) => code as number | null);
  return { child, said: () => said, ended };
}

/** Loading the console from its sources takes a minute of a machine that has other work. */
const LOADING = { timeout: 240_000 };

describe("a role that is stopped", LOADING, () => {
  const ENDS = { code: 0, last: "shutdown complete" };
  it.each([
    { name: "the worker", role: "worker", environment: ONE_CONSOLE, ...ENDS },
    { name: "the api", role: "api", environment: ONE_CONSOLE, ...ENDS },
    { name: "the runner", role: "runner", environment: { ...ONE_CONSOLE, ...SIGNED_IN }, ...ENDS },
    { name: "the api over several workspaces", role: "api", environment: WORKSPACES, ...ENDS },
    // One that cannot read which workspaces there are ends whatever it is told, and says why.
    {
      name: "the worker over several workspaces",
      role: "worker",
      environment: WORKSPACES,
      code: 70,
      last: "the control database is not reachable",
    },
  ])("while the console still loads is heard, and ends by itself: $name", async (one) => {
    const { said, ended } = await start(one.role, {
      ...one.environment,
      STOP_WHILE_LOADING: "true",
      // It counts from the signal, and no loading here uses it up.
      SHUTDOWN_GRACE_SECONDS: "600",
    });
    expect(await ended, said()).toBe(one.code);
    expect(said()).not.toContain("nobody listened");
    expect(said()).toContain(one.last);
  });

  it.each([
    { name: "the worker", role: "worker", workspaces: false },
    { name: "the api over several workspaces", role: "api", workspaces: true },
    { name: "the runner over several workspaces", role: "runner", workspaces: true },
  ])("is ended by its grace, whatever it still waits for: $name", async ({ role, workspaces }) => {
    // A server that takes a connection and says nothing. How long the end takes is held where the
    // roles run in the test's own process: here a busy machine's start and end are in it too.
    const sockets = new Set<Socket>();
    const silent = createServer((socket) => {
      sockets.add(socket);
      socket.on("error", () => undefined);
    }).listen(0, "127.0.0.1");
    try {
      await once(silent, "listening");
      const asked = once(silent, "connection");
      const address = silent.address();
      const url = `postgres://console:not-a-real-password@127.0.0.1:${typeof address === "object" ? address?.port : address}/console`;
      const { child, said, ended } = await start(role, {
        ...(workspaces ? { ...WORKSPACES, CONTROL_DATABASE_URL: url } : { DATABASE_URL: url }),
        SHUTDOWN_GRACE_SECONDS: "1",
      });
      await asked;
      child.send("SIGTERM");
      expect(await ended, said()).toBe(0);
      expect(said()).toContain("grace period over: what is still under way is cut off");
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }
      silent.close();
    }
  });

  it("stays until then: a worker whose database is away holds its process, and ends when it is told", async () => {
    const { child, said, ended } = await start("worker", ONE_CONSOLE);
    let over = false;
    void ended.then(() => {
      over = true;
    });
    /** What holds the process when it is asked, or that nothing did, and it ended. */
    const holds = async (): Promise<readonly string[] | "ended"> => {
      if (over) {
        return "ended";
      }
      child.send("holds?", () => undefined);
      return await Promise.race([
        once(child, "message").then(([info]) => info as string[]),
        ended.then(() => "ended" as const),
      ]);
    };
    await expect
      .poll(said, { timeout: 120_000 })
      .toContain("the workspace could not be found at start");
    // Once its first passes are over nothing is open, and one timer is what it stays by.
    await expect
      .poll(async () => {
        const held = await holds();
        return held === "ended" ? held : held.filter((one) => !/^Pipe|^TTY/.test(one));
      })
      .toEqual(["Timeout"]);
    child.send("SIGTERM");
    expect(await ended, said()).toBe(0);
    expect(said()).toContain("shutdown complete");
  });
});
