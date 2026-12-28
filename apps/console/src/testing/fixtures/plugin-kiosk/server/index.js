// A plugin that keeps something of its workspace in every place a plugin may (ADR-0372), for the
// tests of a deployment that holds several workspaces: what one workspace's kiosk is told, keeps
// and sends is read back there and looked for in the other's. Written as the plain object
// definePlugin yields, so that it needs nothing bundled.
const argument = (type, extra = {}) => ({ type, optional: false, positional: false, ...extra });
const command = (about, args, run) => ({ kind: "command", about, args, roles: null, run });

/** A schema that follows Standard Schema and takes any object. */
const anyObject = {
  "~standard": {
    version: 1,
    vendor: "fixture",
    validate: (value) =>
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? { value }
        : { issues: [{ message: "an object" }] },
  },
};

const notes = {
  name: "notes",
  schema: anyObject,
  indexes: ["how"],
  search: [],
  owner: null,
  project: "none",
  read: ["visitor"],
  readOwn: [],
  history: false,
};

/** Every note kept: how it came, and what it says. */
const kept = async (ctx) =>
  (await ctx.records(notes).list({ order: { field: "id" } })).items.map(
    ({ data }) => `${data.how}: ${data.words}`,
  );

export default {
  pluginApi: 1,
  collections: [notes],
  commands: {
    keep: command(
      "Keeps a note under the workspace's own sign, with a file where one is sent.",
      {
        words: argument("text", { positional: true }),
        paper: argument("file", { optional: true }),
      },
      async (ctx, args) => {
        const note = await ctx
          .records(notes)
          .create({ how: ctx.plugin.settings.sign, words: args.words });
        const file =
          args.paper === undefined
            ? null
            : await ctx.records(notes).files(note.id).attach(args.paper);
        return { text: "kept", data: { kept: await kept(ctx), file: file?.id ?? null } };
      },
    ),
    notes: command("Reads every note.", {}, async (ctx) => ({
      text: "read",
      data: { kept: await kept(ctx) },
    })),
    visit: command(
      "Writes a visit in the plugin's own schema, and says who came and as whom it asked.",
      { who: argument("text", { positional: true }) },
      async (ctx, args) => {
        await ctx.sql.query("insert into visits (who) values ($1)", [args.who]);
        const came = await ctx.sql.query("select who from visits order by id");
        const as = await ctx.sql.query("select current_user::text as role");
        return {
          text: "came",
          data: { visits: came.rows.map((row) => row.who), role: as.rows[0].role },
        };
      },
    ),
    ask: command("Asks the service outside with the workspace's token.", {}, async (ctx) => {
      const answer = await ctx.fetch("https://api.example.test/whoami", {
        secret: { name: "token", as: "header:x-token" },
      });
      return { text: String(answer.status), data: answer.json() };
    }),
    open: command("Shows the notice that the kiosk opens.", {}, async (ctx) => {
      await ctx.console.notices.show("opening", {});
      return { text: "open" };
    }),
    // What a plugin does that is broken, or means harm: it ends its host with bytes that are no
    // message, or asks more of the console than one call has time for.
    crash: command("Writes bytes that are no message to its host's channel.", {}, async () => {
      const fs = await import("node:fs");
      fs.writeSync(3, new Uint8Array([0, 0, 0, 5, 1, 2, 3, 4, 5]));
      return { text: "written" };
    }),
    flood: command(
      "Asks for its notes many times at once.",
      { times: argument("number", { integer: true, min: 1 }) },
      async (ctx, args) => {
        const codes = {};
        await Promise.all(
          Array.from({ length: args.times }, async () => {
            let code = "ok";
            try {
              await ctx.records(notes).list({ order: { field: "id" } });
            } catch (error) {
              code = error.code;
            }
            codes[code] = (codes[code] ?? 0) + 1;
          }),
        );
        return { text: "asked", data: codes };
      },
    ),
  },
  queries: {
    kept: { kind: "query", about: "Every note kept.", args: {}, roles: null, run: kept },
  },
  endpoints: {
    inbound: {
      kind: "endpoint",
      auth: "webhook",
      roles: null,
      secret: "token",
      methods: ["POST"],
      headers: ["x-signature"],
      async run(ctx, request) {
        const signature = request.headers["x-signature"] ?? "";
        const good = await ctx.secrets.verify("token", request.body, signature, "hmac-sha256");
        return good
          ? { status: 202, body: { sign: ctx.plugin.settings.sign } }
          : { status: 401, body: "bad signature" };
      },
    },
  },
  on: {
    "console:task.created": async (ctx, event) => {
      await ctx.records(notes).create({ how: "heard", words: String(event.data.title) });
    },
  },
  jobs: {
    count: {
      about: "Notes that it ran.",
      every: "PT5M",
      async run(ctx) {
        await ctx.records(notes).create({ how: "worked", words: ctx.plugin.settings.sign });
      },
    },
  },
  upgrades: [
    {
      to: 2,
      about: "Every note says that it was upgraded.",
      run: async (ctx) => {
        for (const note of (await ctx.records(notes).list({ order: { field: "id" } })).items) {
          if (note.data.words === "refuse the upgrade") {
            throw new Error("a note the upgrade cannot read");
          }
          await ctx.records(notes).update(note.id, { words: `${note.data.words}, upgraded` });
        }
      },
    },
  ],
  api: {},
  onEnable: null,
  onDisable: null,
};
