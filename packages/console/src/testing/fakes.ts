import type { ConsoleClient, PluginClient, ProjectClient } from "../client.js";

/** Something of a client whose every call fails the test that made it, but for those the test gives. */
function never<T extends object>(at: string, answers: Partial<T>): T {
  return new Proxy(answers, {
    get(target, name) {
      // `then` is what an `await` asks of any value, and a symbol is what a print of it does.
      if (Reflect.has(target, name) || typeof name === "symbol" || name === "then") {
        return Reflect.get(target, name);
      }
      return () => {
        throw new Error(`this test lets nothing call ${at}.${name}`);
      };
    },
  }) as T;
}

/** A client of a project that nothing may ask anything, but for what the test answers. */
export const neverProject = (answers: Partial<ProjectClient> = {}): ProjectClient =>
  never<ProjectClient>("project", answers);

/** A plugin's client that nothing may ask anything, but for what the test answers. */
export const neverPlugin = (answers: Partial<PluginClient> = {}): PluginClient =>
  never<PluginClient>("plugin", answers);

/**
 * A client that nothing may ask anything, but for what the test answers: for a page that is drawn
 * and not yet at work, and for what must be refused before anything is sent. A client added a
 * method to needs no line in any test.
 */
export const neverClient = (answers: Partial<ConsoleClient> = {}): ConsoleClient =>
  never<ConsoleClient>("client", { project: () => neverProject(), onWrite: undefined, ...answers });
