import type { Driver, DriverEvent, DriverMessage, StartOptions } from "@skillcdn/console/runner";

// Test support: a product a test speaks for, for a runner of the package's own. Not compiled.

/**
 * A product the test speaks for: it answers every message with what it was told, and says its
 * turn is done; or, `held`, leaves the turn under way until the test says it is over.
 */
export function echoingDriver(held = false) {
  const started: { options: StartOptions; sent: DriverMessage[] }[] = [];
  /** Ends the turn under way in the session started last, where the driver holds its turns. */
  let finish: () => void = () => undefined;
  const driver: Driver = {
    name: "claude",
    product: { name: "Claude Code", tried: ["2.1.0"] },
    can: { steer: true, images: true, resume: true, set: false },
    permissions: { modes: ["auto", "dontAsk"], unattended: "auto", least: "dontAsk" },
    probe: async () => ({ version: "2.1.0", models: ["opus", "sonnet"], efforts: ["low", "high"] }),
    start(options) {
      const sent: DriverMessage[] = [];
      started.push({ options, sent });
      const queue: DriverEvent[] = [
        { type: "running", model: options.model, effort: options.effort, version: "2.1.0" },
        { type: "conversation", id: `c-${started.length}` },
      ];
      let wake: (() => void) | undefined;
      const emit = (...events: DriverEvent[]) => {
        queue.push(...events);
        wake?.();
      };
      finish = () => emit({ type: "turn_completed" });
      return {
        send: async (message) => {
          sent.push(message);
          const said = message.text.split("\n").at(-1) ?? "";
          emit(
            {
              type: "event",
              kind: "tool_result",
              text: `GIT_TOKEN=${options.env.GIT_TOKEN ?? "none"}`,
            },
            { type: "event", kind: "assistant", text: `Heard: ${said}` },
            ...(held ? [{ type: "taken" } as const] : [{ type: "turn_completed" } as const]),
          );
        },
        interrupt: async () => undefined,
        set: async () => false,
        stop: async () => emit({ type: "ended", how: "exited" }),
        events: (async function* () {
          for (;;) {
            while (queue.length === 0) {
              await new Promise<void>((resolve) => {
                wake = resolve;
              });
            }
            const event = queue.shift();
            if (event === undefined) {
              continue;
            }
            yield event;
            if (event.type === "ended") {
              return;
            }
          }
        })(),
      };
    },
  };
  return { driver, started, finish: () => finish() };
}
