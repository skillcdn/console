import type { PluginDescription, PluginFirstStep, PluginManifest } from "@skillcdn/console/plugin";
import { withinConsent } from "@skillcdn/console/plugin";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { mayUse } from "./roles.js";

// The first steps of the plugins (ADR-0337, docs/specs/plugins/first-steps.md): whom one is for,
// decided in one place for the front page and for the asking, and the pass that asks. A plugin
// says that a step is there to be done and who did it; the console finds everyone else, whoever
// joined or was given a role since among them, and asks each of them once. Runs in the role that
// carries the plugins' hooks and jobs; any number of processes may run it, since the asking is
// written before it is told, and is written once.

/** How often the console looks for whom a step is there for and was not asked of. */
export const FIRST_STEPS_INTERVAL_MS = 30_000;
/**
 * How long after its start a process asks for the first time. While a version replaces the one
 * before, a process of that one may read the event first, which knows nothing of first steps and
 * tells nobody, and nobody is asked twice.
 */
export const FIRST_STEPS_AFTER_START_MS = 180_000;
/** How many members one event asks: the rest are the next pass's. Whoever tells them does it within one transaction. */
export const FIRST_STEP_ASKED_AT_ONCE = 100;

/** A member as a step looks at one. */
export interface StepMember {
  readonly kind: "person" | "agent";
  /** The roles they hold by a grant, the default or the reporting line, and none by administering: whom the step is for. */
  readonly held: readonly string[];
  /** The roles they use the plugin with, an administrator every one: what they may open. */
  readonly uses: readonly string[];
}

/** A plugin as whom a step is for is read of it. */
export interface StepPlugin {
  readonly manifest: Pick<PluginManifest, "roles" | "pages">;
  readonly commands: PluginDescription["commands"];
  readonly consent: readonly string[];
}

/** The ways of a step that a member may use: its page and its command, each `null` where they may not or it has none. */
export function waysOf(
  step: PluginFirstStep,
  member: Pick<StepMember, "uses">,
  { manifest, commands, consent }: StepPlugin,
): { readonly page: string | null; readonly command: string | null } {
  const declared = Object.keys(manifest.roles);
  const page = manifest.pages.find((one) => one.key === step.page);
  const command = step.command === undefined ? undefined : commands[step.command];
  return {
    page:
      page !== undefined &&
      withinConsent(page, consent) &&
      mayUse(page.roles ?? null, member.uses, declared)
        ? page.key
        : null,
    command:
      step.command !== undefined &&
      command !== undefined &&
      mayUse(command.roles, member.uses, declared)
        ? step.command
        : null,
  };
}

/**
 * Whether a step is for a member: in a role it names, or any of the plugin's where it names
 * none, held as a member and not by administering, since an administrator who has nothing to do
 * with the plugin has nothing to do in it first; with a way to do it, for a person its page and
 * for an agent account its command, that they may use; and with the capabilities both need.
 */
export function isForMember(
  step: PluginFirstStep,
  member: StepMember,
  plugin: StepPlugin,
): boolean {
  const declared = Object.keys(plugin.manifest.roles);
  return (
    withinConsent(step, plugin.consent) &&
    mayUse(step.roles ?? null, member.held, declared) &&
    waysOf(step, member, plugin)[member.kind === "agent" ? "command" : "page"] !== null
  );
}

/** What the pass asks of the registry: how many members it asked. */
export interface Asking {
  askForFirstSteps(now: Date): Promise<number>;
}

export class PluginFirstSteps {
  private readonly plugins: Asking;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private timer: ReturnType<typeof setInterval> | undefined;
  private first: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly plugins: Asking;
    readonly clock: Clock;
    readonly logger: Logger;
  }) {
    this.plugins = options.plugins;
    this.clock = options.clock;
    this.logger = options.logger;
  }

  /** One pass. Resolves when it is done, or given up on: a failed pass is the next one's work. */
  sweep(): Promise<void> {
    this.running = this.running.then(async () => {
      try {
        const asked = await this.plugins.askForFirstSteps(this.clock.now());
        if (asked > 0) {
          this.logger.info({ asked }, "members were asked for a plugin's first step");
        }
      } catch (error) {
        this.logger.warn({ err: error }, "members were not asked for the plugins' first steps");
      }
    });
    return this.running;
  }

  /** Asks at every interval, from `afterMs` on. */
  start(intervalMs: number, afterMs: number): void {
    if (this.first === undefined) {
      this.first = setTimeout(() => {
        void this.sweep();
        this.timer = setInterval(() => void this.sweep(), intervalMs);
        this.timer.unref();
      }, afterMs);
      this.first.unref();
    }
  }

  async close(): Promise<void> {
    clearTimeout(this.first);
    clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }
}
