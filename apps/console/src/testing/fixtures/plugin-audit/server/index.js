// A second plugin on the same board (ADR-0052): it listens to what Leave decides and leaves a
// task for each, reads Leave's tasks and may not change them, and calls Leave's api as the
// caller. Written as the plain object definePlugin yields.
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

/** What it notes of people, with a history: what a member's erasure must find its way through. */
const notes = {
  name: "notes",
  schema: anyObject,
  indexes: ["personId"],
  search: ["name", "note"],
  owner: "personId",
  project: "none",
  read: [],
  readOwn: [],
  history: true,
};

export default {
  pluginApi: 1,
  collections: [notes],
  commands: {
    note: command(
      "Notes something of a member, and then something else in its place.",
      { who: argument("person"), first: argument("text"), next: argument("text") },
      async (ctx, args) => {
        const { id: personId, login, name } = args.who;
        const { id } = await ctx.records(notes).create({ personId, login, name, note: args.first });
        await ctx.records(notes).update(id, { note: args.next });
        return { text: "noted", data: { id } };
      },
    ),
    away: command("Puts a note away.", { id: argument("text") }, async (ctx, args) => {
      await ctx.records(notes).archive(args.id);
      return { text: "away" };
    }),
    drop: command("Removes a note for good.", { id: argument("text") }, async (ctx, args) => {
      await ctx.records(notes).remove(args.id);
      return { text: "gone" };
    }),
    peek: command(
      "Asks Leave for a person's balance, through its api.",
      { person: argument("text") },
      async (ctx, args) => {
        const leave = await ctx.plugins.get("leave");
        const balance = await leave.api.balance({ personId: args.person });
        return { text: String(balance.days), data: { version: leave.version, balance } };
      },
    ),
    read: command(
      "Reads a task of the shared board, whoever made it.",
      { number: argument("number", { integer: true }) },
      async (ctx, args) => {
        const task = await ctx.console.tasks.get(ctx.plugin.board.key, args.number);
        return { text: task === null ? "none" : task.title, data: task };
      },
    ),
    comment: command(
      "Reads one comment by its id, as an event names it.",
      { id: argument("text") },
      async (ctx, args) => {
        const comment = await ctx.console.comments.get(args.id);
        return { text: comment === null ? "none" : comment.author.login, data: comment };
      },
    ),
    meddle: command(
      "Tries to change a task of the shared board that is not its own.",
      { number: argument("number", { integer: true }) },
      async (ctx, args) => {
        await ctx.console.tasks.update(ctx.plugin.board.key, args.number, { title: "hijacked" });
        return { text: "changed" };
      },
    ),
    nothing: command("Asks for a plugin it has no capability for.", {}, async (ctx) => {
      await ctx.plugins.get("gate");
      return { text: "got it" };
    }),
    count: command(
      "Asks for a schema of its own, which its manifest never did.",
      {},
      async (ctx) => {
        await ctx.sql.query("select 1");
        return { text: "counted" };
      },
    ),
    peekFor: command(
      "Asks Leave for a person's balance as them, through its api (ADR-0072).",
      { person: argument("text") },
      async (ctx, args) => {
        const leave = await ctx.plugins.get("leave");
        const balance = await leave.for(args.person).api.balance({ personId: args.person });
        return { text: String(balance.days), data: balance };
      },
    ),
    answerFor: command(
      "Answers a decision for a person, as a messenger would for a button pressed elsewhere.",
      { decision: argument("text"), option: argument("text"), person: argument("text") },
      async (ctx, args) => {
        const decision = await ctx.console.decisions.answer(
          args.decision,
          { optionKey: args.option },
          { for: args.person },
        );
        return { text: "answered", data: decision };
      },
    ),
    answerOwn: command(
      "Answers a decision for a person in their own words, as a messenger would for what they typed elsewhere.",
      {
        decision: argument("text"),
        own: argument("text"),
        person: argument("text"),
        shape: argument("text", { optional: true }),
      },
      async (ctx, args) => {
        // What plugin code may hand over: the words as given, with a second line, or beside an option.
        const answer =
          args.shape === "lines"
            ? { own: `${args.own}\nand a second line` }
            : args.shape === "both"
              ? { own: args.own, optionKey: "approve" }
              : { own: args.own, note: "typed at the messenger" };
        const decision = await ctx.console.decisions.answer(args.decision, answer, {
          for: args.person,
        });
        return { text: "answered", data: decision };
      },
    ),
    decisionFile: command(
      "Reads a file put on a decision, and says what it read of it.",
      { decision: argument("text"), file: argument("text") },
      async (ctx, args) => {
        const file = await ctx.console.decisions.file(args.decision, args.file);
        return {
          text: file === null ? "none" : file.name,
          data:
            file === null
              ? null
              : {
                  id: file.id,
                  name: file.name,
                  contentType: file.contentType,
                  size: file.size,
                  sha256: file.sha256,
                  bytes: Array.from(file.bytes),
                },
        };
      },
    ),
    decisionPreview: command(
      "Reads the preview of a picture put on a decision, and says what it read of it.",
      {
        decision: argument("text"),
        file: argument("text"),
        edge: argument("number", { integer: true }),
      },
      async (ctx, args) => {
        const preview = await ctx.console.decisions.file(args.decision, args.file, {
          preview: args.edge,
        });
        return {
          text: preview === null ? "none" : preview.contentType,
          data:
            preview === null
              ? null
              : {
                  contentType: preview.contentType,
                  width: preview.width,
                  height: preview.height,
                  bytes: Array.from(preview.bytes),
                },
        };
      },
    ),
    picture: command(
      "Reads the preview of a picture in a comment or in a run's closing words, and says what it read of it.",
      {
        of: argument("text"),
        id: argument("text"),
        file: argument("text"),
        edge: argument("number", { integer: true, optional: true }),
      },
      async (ctx, args) => {
        // Without an edge the file is asked for whole, which the console answers of neither.
        const preview = await ctx.console[args.of].file(
          args.id,
          args.file,
          args.edge === undefined || args.edge === null ? undefined : { preview: args.edge },
        );
        return {
          text: preview === null ? "none" : preview.contentType,
          data:
            preview === null
              ? null
              : {
                  contentType: preview.contentType,
                  width: preview.width,
                  height: preview.height,
                  bytes: Array.from(preview.bytes),
                },
        };
      },
    ),
    held: command("The roles granted to this plugin in other plugins.", {}, async (ctx) => ({
      text: String(ctx.plugin.grants.length),
      data: ctx.plugin.grants,
    })),
    lookFor: command(
      "Asks Leave which projects a person reads, as them (ADR-0072).",
      { person: argument("text") },
      async (ctx, args) => {
        const leave = await ctx.plugins.get("leave");
        return { text: "looked", data: await leave.for(args.person).api.look({}) };
      },
    ),
    noteFor: command(
      "Has Leave leave a task on the board for a person, as them (ADR-0072).",
      { person: argument("text"), title: argument("text") },
      async (ctx, args) => {
        const leave = await ctx.plugins.get("leave");
        return {
          text: "noted",
          data: await leave.for(args.person).api.note({ title: args.title }),
        };
      },
    ),
    itself: command("Calls its own api, as if it were another plugin.", {}, async (ctx) => {
      const itself = await ctx.plugins.get("audit");
      return { text: "called itself", data: itself.version };
    }),
  },
  queries: {},
  endpoints: {},
  on: {
    "plugin:leave:decided": async (ctx, event) => {
      // Leave's api from a hook: as the plugin itself, with the roles granted to it (ADR-0072).
      const leave = await ctx.plugins.get("leave");
      const seen = await leave.api.balance({ personId: event.data.requestId });
      await ctx.console.tasks.create(ctx.plugin.board.key, {
        title: `Audit ${event.data.requestId}: ${event.data.state}`,
        body: `Decided on ${event.at}, told by ${event.plugin}; seen as ${seen.caller} ${seen.by ?? ""} with ${seen.roles.join(", ")}.`,
      });
      // Leave writes on the board for this plugin calling as itself: for nobody, through no one.
      await leave.api.note({ title: `Noted ${event.data.requestId}` });
    },
    // That a member was erased reaches every plugin, whatever it may read (ADR-0352): this one
    // reads no directory, and is told their id, by which it removes what it keeps of them, as
    // the specification shows it (docs/specs/plugins/events-hooks-and-jobs.md).
    "console:person.erased": async (ctx, event) => {
      const where = { personId: event.data.personId };
      const theirs = await ctx.records(notes).list({ where, archived: true });
      for (const { id } of theirs.items) await ctx.records(notes).remove(id);
      await ctx.events.emit("erased", {
        personId: event.data.personId ?? null,
        login: event.data.login ?? null,
      });
    },
  },
  jobs: {},
  upgrades: [],
  api: {
    // What Leave says of a person, asked by whoever calls: for a person a plugin acts for, the
    // call goes on for them.
    relay: {
      about: "The balance Leave tells of a person.",
      input: anyObject,
      run: async (ctx, input) =>
        (await ctx.plugins.get("leave")).api.balance({ personId: input.personId }),
    },
  },
  onEnable: null,
  onDisable: null,
};
