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

/** A stream as a browser has one, driven by the test: opened, sent something, lost, closed for good. */
class FakeSource {
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  readonly url: string;
  readonly #listeners = new Map<string, (message: { readonly data: unknown }) => void>();
  constructor(url: string) {
    this.url = url;
  }
  addEventListener(name: string, listener: (message: { readonly data: unknown }) => void): void {
    this.#listeners.set(name, listener);
  }
  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
  opens(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  /** The browser lost the stream and is opening it again by itself. */
  drops(): void {
    this.readyState = 0;
    this.onerror?.();
  }
  /** The browser gave the stream up: an answer that is no stream, a refusal, a gateway's page while the console restarts. */
  givesUp(): void {
    this.readyState = 2;
    this.onerror?.();
  }
  sends(name: string, data: unknown): void {
    this.#listeners.get(name)?.({ data: JSON.stringify(data) });
  }
}

/** A browser's `EventSource` for one test, and every stream it opened, the first first. */
export function fakeStreams() {
  const opened: FakeSource[] = [];
  return {
    opened,
    EventSource: class extends FakeSource {
      constructor(url: string) {
        super(url);
        opened.push(this);
      }
    },
  };
}
