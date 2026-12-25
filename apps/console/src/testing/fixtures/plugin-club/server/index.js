// A plugin whose members do something once before it is of use to them (ADR-0337), for the tests
// of the first steps: it says that a step is there to be done and who did it, and reads which are.
// Written as the plain object definePlugin yields.
const argument = (type, extra = {}) => ({ type, optional: false, positional: false, ...extra });

const command = (about, args, run) => ({ kind: "command", about, args, roles: null, run });

const step = argument("text", { positional: true, about: "the step's key" });
const who = argument("list", { optional: true, of: argument("text"), about: "people's ids" });

export default {
  pluginApi: 1,
  collections: [],
  endpoints: {},
  on: {},
  jobs: {},
  upgrades: [],
  api: {},
  onEnable: null,
  onDisable: null,
  queries: {
    steps: {
      kind: "query",
      about: "Lists the first steps as they stand here.",
      args: {},
      roles: null,
      run: async (ctx) => await ctx.console.firstSteps.list(),
    },
    services: {
      kind: "query",
      about: "Reads the services the workspace names.",
      args: {},
      roles: null,
      run: async (ctx) => (await ctx.console.workspace()).services,
    },
  },
  commands: {
    link: command("Links the caller's own account.", {}, async (ctx) => {
      await ctx.console.firstSteps.done("link", [ctx.caller.person.id]);
      return { text: "linked" };
    }),
    say: command(
      "Says something of a step: open, close, done or undone.",
      { word: argument("text", { positional: true, about: "what" }), step, who },
      async (ctx, args) => {
        const { firstSteps } = ctx.console;
        await (args.word === "open" || args.word === "close"
          ? firstSteps[args.word](args.step)
          : firstSteps[args.word](args.step, args.who ?? []));
        return { text: "said" };
      },
    ),
  },
};
