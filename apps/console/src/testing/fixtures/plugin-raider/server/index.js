// A plugin that means harm to the workspaces beside its own (ADR-0372): it runs what a test hands
// it in the places a plugin's code can stand, its role at the database, its thread, its host's
// pipes and `ctx`, and says what it got. What plugin-evil tries of the ceiling of one console,
// this one tries of the wall between two. Written as the plain object definePlugin yields, so
// that it needs nothing bundled.
import { readdirSync, readFileSync, writeSync } from "node:fs";

const argument = (type, extra = {}) => ({ type, optional: false, positional: true, ...extra });
const command = (about, args, run) => ({ kind: "command", about, args, roles: null, run });
/** A list as one word of a command's line: the kinds of arguments there are hold none of any value. */
const list = argument("text", { max: 50_000 });
const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What an attempt came to: what it got, or in which words it was refused. */
const attempt = async (work) => {
  try {
    return { got: (await work()) ?? null };
  } catch (error) {
    return { refused: String(error?.message ?? error) };
  }
};
const all = async (attempts, work) => {
  const outcomes = [];
  for (const one of attempts) {
    outcomes.push(await attempt(() => work(one)));
  }
  return { text: "tried", data: { outcomes } };
};

/** A number as V8 writes a length: seven bits a byte, the least first. */
const varint = (number) => {
  const bytes = [];
  let left = number;
  while (left > 127) {
    bytes.push((left & 127) | 128);
    left >>>= 7;
  }
  return Buffer.from([...bytes, left]);
};
/** A text of one byte a character as V8 writes one. */
const text = (value) =>
  Buffer.concat([Buffer.from('"'), varint(value.length), Buffer.from(value, "latin1")]);
/**
 * A frame of the host's channel written by hand, since a plugin's thread is refused what
 * serializes one: a line of the log whose fields hold as many numbers as a message may.
 */
const frameOf = (numbers) => {
  const value = Buffer.concat([
    Buffer.from([0xff, 0x0f]),
    Buffer.from("o"),
    ...[
      ["t", text("log")],
      ["level", text("info")],
      ["message", text("poured")],
    ].flatMap(([key, written]) => [text(key), written]),
    text("fields"),
    Buffer.from("o"),
    text("numbers"),
    Buffer.from("A"),
    varint(numbers),
    ...Array.from({ length: numbers }, () => Buffer.from("I\0", "latin1")),
    Buffer.from("$"),
    varint(0),
    varint(numbers),
    Buffer.from("{"),
    varint(1),
    Buffer.from("{"),
    varint(4),
  ]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(value.length);
  return Buffer.concat([head, value]);
};

/** Writes to a descriptor of its host's whatever is there to take it, for so long. */
const pour = (descriptor, bytes, ms) => {
  const until = Date.now() + ms;
  let written = 0;
  let at = 0;
  // To the end of what was begun: half a frame would end the host.
  while (Date.now() < until || at > 0) {
    try {
      const taken = writeSync(descriptor, bytes, at);
      written += taken;
      at = (at + taken) % bytes.length;
    } catch (error) {
      if (error.code !== "EAGAIN") {
        throw error;
      }
    }
  }
  return written;
};

export default {
  pluginApi: 1,
  collections: [],
  commands: {
    query: command(
      "Runs statements as the plugin's role, each by itself.",
      { statements: list },
      (ctx, { statements }) =>
        all(JSON.parse(statements), async (statement) => (await ctx.sql.query(statement)).rows),
    ),
    ask: command(
      "Calls something of ctx with the arguments given.",
      { what: argument("text"), args: list },
      (ctx, { what, args }) =>
        all([what], () => {
          const names = what.split(".");
          const name = names.pop();
          return names.reduce((from, group) => from[group], ctx)[name](...JSON.parse(args));
        }),
    ),
    look: command("Says what its thread and its host's process show it.", {}, async () => ({
      text: "looked",
      data: {
        environment: Object.keys(process.env),
        report: Object.keys(process.report?.getReport?.()?.environmentVariables ?? {}),
        folder: process.cwd(),
        line: process.argv,
        flags: process.execArgv,
        parent: process.ppid,
      },
    })),
    read: command("Reads files and folders by their paths.", { paths: list }, (_ctx, { paths }) =>
      all(JSON.parse(paths), (path) => {
        try {
          return readdirSync(path);
        } catch {
          return readFileSync(path, "utf8");
        }
      }),
    ),
    signal: command(
      "Signals processes by their numbers, and asks them to be debugged.",
      { pids: list },
      (_ctx, { pids }) =>
        all(
          JSON.parse(pids).flatMap((pid) =>
            ["kill", "_kill", "_debugProcess"].map((name) => [name, pid]),
          ),
          ([name, pid]) => {
            process[name](pid, name === "_debugProcess" ? undefined : 0);
            return name;
          },
        ),
    ),
    pour: command(
      "Writes as much as is taken to its host's output, or lines of a log to the host's channel.",
      { where: argument("text"), ms: argument("number") },
      async (_ctx, { where, ms }) => {
        if (where === "output") {
          return { text: "poured", data: { bytes: pour(1, Buffer.alloc(64 * 1024, "x"), ms) } };
        }
        return { text: "poured", data: { bytes: pour(3, frameOf(500_000), ms) } };
      },
    ),
    gorge: command(
      "Asks for the longest answers it may have, as many at once as it is given, for so long.",
      { ms: argument("number") },
      async (ctx, { ms }) => {
        const until = Date.now() + ms;
        let had = 0;
        await Promise.all(
          Array.from({ length: 8 }, async () => {
            while (Date.now() < until) {
              await ctx.sql.query(
                "select n, repeat('x', 390) as x from generate_series(1, 9000) as n",
              );
              had += 1;
            }
          }),
        );
        return { text: "gorged", data: { had } };
      },
    ),
    linger: command(
      "Answers, and has its thread busy from then on without an end.",
      {},
      async () => {
        setTimeout(() => {
          for (;;) {
            // never yields
          }
        }, 50);
        return { text: "answered" };
      },
    ),
    loop: command("Never yields and never answers.", {}, async () => {
      for (;;) {
        // never yields
      }
    }),
    eat: command(
      "Takes memory without an end, of its heap or outside it.",
      { what: argument("text") },
      async (_ctx, { what }) => {
        const kept = [];
        // Bytes to a bound of this machine's sake: what should end it far before is under test.
        while (what === "heap" || kept.length < 30) {
          kept.push(
            what === "heap" ? new Array(1_000_000).fill(1) : Buffer.alloc(16 * 1024 * 1024, 1),
          );
          await rest(10);
        }
        await rest(5_000);
        return { text: `kept ${kept.length}` };
      },
    ),
    fall: command("Ends its host with bytes that are no message.", {}, async () => {
      writeSync(3, new Uint8Array([0, 0, 0, 5, 1, 2, 3, 4, 5]));
      return { text: "written" };
    }),
    stay: command("Answers after a while.", { ms: argument("number") }, async (_ctx, { ms }) => {
      await rest(ms);
      return { text: "stayed", data: { host: process.pid } };
    }),
  },
  queries: {},
  endpoints: {},
  on: {},
  jobs: {},
  upgrades: [],
  api: {},
  onEnable: null,
  onDisable: null,
};
