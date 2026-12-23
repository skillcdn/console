import type { PluginCaller } from "@skillcdn/console/plugin";

// Test support: who calls a plugin, as the plugins' host hands it on, for a test that calls the
// board as the host does, with no plugin behind it. Not compiled.

/** The console itself: what a hook and a job are called as. */
export const CONSOLE: PluginCaller = { kind: "console", roles: ["member", "hr"], project: null };

/** The callers there are of each person, by login; `idOf` says whose id it is. Alice administers. */
export const callersOf = (idOf: (login: string) => string) => ({
  /** A person's own call: from a page, or through their agent where one is named. */
  person: (login: string, agent: string | null = null): PluginCaller & { kind: "person" } => ({
    kind: "person",
    person: { id: idOf(login), login, name: null, language: "en", admin: login === "alice" },
    agent,
    roles: ["member"],
    run: null,
    project: null,
  }),
  /** A call another plugin makes: as itself, or for a person who did something elsewhere. */
  plugin: (login: string | null): PluginCaller => ({
    kind: "plugin",
    plugin: "audit",
    roles: ["member"],
    for:
      login === null ? null : { id: idOf(login), login, name: null, language: "en", admin: false },
    project: null,
  }),
});
