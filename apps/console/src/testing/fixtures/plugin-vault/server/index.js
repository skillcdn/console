// A plugin whose roles nobody holds by being a member (no default role), for the tests of what a
// role opens (docs/specs/plugins/security-and-limits.md, "Security model"): papers a keeper keeps
// and reads their own of and a reader reads every one of, for thirty days, a file on one where one
// is sent; an endpoint for any role and one for a reader alone; and a call for a person that
// another plugin passes on to a third. Written as the plain object definePlugin yields.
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

const papers = {
  name: "papers",
  schema: anyObject,
  indexes: ["keptBy"],
  search: [],
  owner: "keptBy",
  project: "none",
  read: ["reader"],
  readOwn: ["keeper"],
  history: false,
  retention: { days: 30, by: "createdAt" },
};

const endpoint = (roles) => ({
  kind: "endpoint",
  auth: "person",
  roles,
  secret: null,
  methods: ["GET"],
  headers: [],
  run: async (ctx) => ({ status: 200, body: { roles: ctx.caller.roles } }),
});

export default {
  pluginApi: 1,
  collections: [papers],
  commands: {
    keep: command(
      "Keeps a paper, with its file where one is sent.",
      {
        title: argument("text", { positional: true }),
        paper: argument("file", { optional: true }),
      },
      async (ctx, args) => {
        const record = await ctx.records(papers).create({
          title: args.title,
          keptBy: ctx.caller.person.id,
        });
        const file =
          args.paper === undefined
            ? null
            : await ctx.records(papers).files(record.id).attach(args.paper);
        return { text: `kept ${args.title}`, data: { id: record.id, file: file?.id ?? null } };
      },
    ),
    relayFor: command(
      "Asks Audit, for a person, what it asks Leave: a call down a chain of plugins.",
      { person: argument("text") },
      async (ctx, args) => {
        const audit = await ctx.plugins.get("audit");
        const seen = await audit.for(args.person).api.relay({ personId: args.person });
        return { text: seen.roles.join(", "), data: seen };
      },
    ),
  },
  queries: {},
  endpoints: { any: endpoint(null), readers: endpoint(["reader"]) },
  on: {},
  jobs: {},
  upgrades: [],
  api: {},
  onEnable: null,
  onDisable: null,
};
