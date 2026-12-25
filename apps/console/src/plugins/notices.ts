import type { PluginDescription, PluginManifest, PluginNotice } from "@skillcdn/console/plugin";
import { withinConsent } from "@skillcdn/console/plugin";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { mayUse } from "./roles.js";

// The notices of the plugins (ADR-0337, docs/specs/plugins/notices.md): whom one is for, decided
// in one place for the front page and for the telling, and the pass that tells. A plugin says
// that a notice stands and when it is over; the console finds whom it is for, whoever joined or
// was given a role since among them, and tells each of them once. Runs in the role that carries
// the plugins' hooks and jobs; any number of processes may run it, since who is told is written
// before they are, and is written once.

/** How often the console looks for whom a notice stands for and who was not told of it. */
export const NOTICES_INTERVAL_MS = 30_000;
/**
 * How long after its start a process tells for the first time. While a version replaces the one
 * before, a process of that one may read the event first, which knows nothing of notices and
 * tells nobody, and nobody is told twice.
 */
export const NOTICES_AFTER_START_MS = 180_000;
/** How many members one event tells. Whoever makes their notifications comes to what else happened between two events. */
export const NOTICE_TOLD_AT_ONCE = 100;
/** How many events one pass tells a notice by, one after the other: the rest of a crowd is the next pass's, so that its notifications keep nobody else's waiting for long. */
export const NOTICE_EVENTS_A_PASS = 5;

/** A member as a notice looks at one. */
export interface NoticeMember {
  readonly kind: "person" | "agent";
  readonly administers: boolean;
  /** The roles they hold by a grant, the default or the reporting line, and none by administering. */
  readonly held: readonly string[];
  /** The roles they use the plugin with, an administrator every one: what they may open. */
  readonly uses: readonly string[];
}

/** A plugin as whom a notice is for is read of it. */
export interface NoticePlugin {
  readonly manifest: Pick<PluginManifest, "roles" | "pages">;
  readonly commands: PluginDescription["commands"];
  readonly consent: readonly string[];
}

/** The ways of a notice that a member may use: its page and its command, each `null` where they may not or it has none. */
export function waysOf(
  notice: PluginNotice,
  member: Pick<NoticeMember, "uses">,
  { manifest, commands, consent }: NoticePlugin,
): { readonly page: string | null; readonly command: string | null } {
  const declared = Object.keys(manifest.roles);
  const page = manifest.pages.find((one) => one.key === notice.page);
  const command = notice.command === undefined ? undefined : commands[notice.command];
  return {
    page:
      page !== undefined &&
      withinConsent(page, consent) &&
      mayUse(page.roles ?? null, member.uses, declared)
        ? page.key
        : null,
    command:
      notice.command !== undefined &&
      command !== undefined &&
      mayUse(command.roles, member.uses, declared)
        ? notice.command
        : null,
  };
}

/**
 * Whether a notice is for a member. For everyone: in a role it names, or any of the plugin's
 * where it names none, held as a member and not by administering, since an administrator who has
 * nothing to do with the plugin has nothing to see to in it. For the administrators: whoever is
 * one. For those the plugin names: any of them who may use the plugin in such a role. And with a
 * way to see to it, where it has one, that they may use: a page for a person and a command for an
 * agent account; one that has neither is read by both. And with the capability it needs.
 */
export function isForMember(
  notice: PluginNotice,
  member: NoticeMember,
  plugin: NoticePlugin,
): boolean {
  const declared = Object.keys(plugin.manifest.roles);
  const among =
    notice.to === "administrators"
      ? member.administers
      : mayUse(notice.roles ?? null, notice.to === "named" ? member.uses : member.held, declared);
  return (
    among &&
    withinConsent(notice, plugin.consent) &&
    ((notice.page === undefined && notice.command === undefined) ||
      waysOf(notice, member, plugin)[member.kind === "agent" ? "command" : "page"] !== null)
  );
}

/** What the pass asks of the registry: how many members it told. */
export interface Telling {
  tellOfNotices(now: Date): Promise<number>;
}

export class PluginNotices {
  private readonly plugins: Telling;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private timer: ReturnType<typeof setInterval> | undefined;
  private first: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly plugins: Telling;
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
        const told = await this.plugins.tellOfNotices(this.clock.now());
        if (told > 0) {
          this.logger.info({ told }, "members were told of a plugin's notice");
        }
      } catch (error) {
        this.logger.warn({ err: error }, "members were not told of the plugins' notices");
      }
    });
    return this.running;
  }

  /** Tells at every interval, from `afterMs` on. */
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
