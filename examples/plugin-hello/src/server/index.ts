// The server module: what the console runs in a thread of its own, reaching the console through
// `ctx` alone. Everything imported here is bundled into dist/server/index.js by the build.
import {
  arg,
  defineCollection,
  defineCommand,
  definePlugin,
  defineQuery,
  z,
} from "@skillcdn/console/plugin";

/**
 * A greeting: who said what to whom. The schema is checked on every write. `personId` is the
 * person whose greeting it is, by their id, and the field `owner` names: a login or a name there
 * names nobody, and the record is kept with no owner. Their name is not kept, since it changes:
 * `latest` reads it by the id. `by` is the name a greeting of an older template kept, with no id.
 */
export const greetings = defineCollection("greetings", {
  schema: z.object({
    to: z.string().min(1).max(80),
    text: z.string().min(1).max(200),
    personId: z.string().min(1).optional(),
    by: z.string().min(1).optional(),
  }),
  indexes: ["to", "personId"],
  search: ["text"],
  owner: "personId",
  read: ["greeter"],
});

export const greet = defineCommand({
  about: "Greets someone, and keeps the greeting as a record.",
  args: {
    to: arg.text({ about: "who is greeted", positional: true, max: 80 }),
    text: arg.text({
      about: "the words; the greeting setting's word and the name unless said",
      optional: true,
      max: 200,
    }),
  },
  roles: ["greeter"],
  async run(ctx, args) {
    const word =
      typeof ctx.plugin.settings.greeting === "string" ? ctx.plugin.settings.greeting : "Hello";
    const text = args.text ?? `${word}, ${args.to}!`;
    // A person's greeting is their own; what the console greets itself has no owner.
    const person = ctx.caller.kind === "person" ? ctx.caller.person : undefined;
    const record = await ctx.records(greetings).create({
      to: args.to,
      text,
      ...(person === undefined ? {} : { personId: person.id }),
    });
    // The event says which record, and no more: whoever may read the record reads the rest there.
    await ctx.events.emit("greeted", { id: record.id });
    return { text: `${text} (kept as ${record.id})`, data: record };
  },
});

export const latest = defineQuery({
  about: "The latest greetings, newest first, each with who greeted.",
  args: {
    limit: arg.number({
      about: "how many; ten unless said",
      optional: true,
      integer: true,
      min: 1,
      max: 50,
    }),
  },
  roles: ["greeter"],
  async run(ctx, args) {
    const page = await ctx.records(greetings).list({
      limit: args.limit ?? 10,
      order: { field: "id", descending: true },
    });
    // Each greeter's name as it is now, read once by their id, among the people the caller may
    // see: a person the caller may not see, or who is gone, is read as nobody.
    const ids = new Set(page.items.flatMap((item) => item.data.personId ?? []));
    const names = new Map<string, string>();
    await Promise.all(
      [...ids].map(async (id) => {
        const person = await ctx.console.people.get(id);
        if (person !== null) {
          names.set(id, person.name ?? person.login);
        }
      }),
    );
    return page.items.map((item) => ({
      ...item,
      by:
        item.data.personId === undefined
          ? (item.data.by ?? "the console")
          : (names.get(item.data.personId) ?? "someone"),
    }));
  },
});

export default definePlugin({
  collections: [greetings],
  commands: { greet },
  queries: { latest },
});
