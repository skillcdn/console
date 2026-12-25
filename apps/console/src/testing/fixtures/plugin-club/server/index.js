// A plugin that has something to say to its members on the console's front page (ADR-0337), for
// the tests of the notices: it shows one, clears it, and reads which stand.
// Written as the plain object definePlugin yields.
const argument = (type, extra = {}) => ({ type, optional: false, positional: false, ...extra });

const command = (about, args, run) => ({ kind: "command", about, args, roles: null, run });

const notice = argument("text", { positional: true, about: "the notice's key" });
const option = (about, type = "text") => argument(type, { optional: true, about });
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
    notices: {
      kind: "query",
      about: "Lists the notices as they stand here.",
      args: {},
      roles: null,
      run: async (ctx) => await ctx.console.notices.list(),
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
      await ctx.console.notices.clear("link", { people: [ctx.caller.person.id] });
      return { text: "linked" };
    }),
    show: command(
      "Shows a notice.",
      {
        notice,
        who,
        item: option("which of several things it is about"),
        occasion: option("what it is about this time"),
        until: option("until when it stands"),
        host: option("who asked them"),
        count: option("how many come", "number"),
      },
      async (ctx, { notice: key, who: people, item, occasion, until, host, count }) => {
        const values = Object.entries({ host, count }).filter(([, value]) => value !== undefined);
        const data = await ctx.console.notices.show(key, {
          item,
          people,
          occasion,
          until,
          values: values.length === 0 ? undefined : Object.fromEntries(values),
        });
        return { text: "shown", data };
      },
    ),
    clear: command(
      "Clears a notice.",
      {
        notice,
        who,
        item: option("which of several things it was about"),
        occasion: option("what it was about"),
      },
      async (ctx, { notice: key, who: people, item, occasion }) => {
        await ctx.console.notices.clear(key, { item, people, occasion });
        return { text: "cleared" };
      },
    ),
  },
};
