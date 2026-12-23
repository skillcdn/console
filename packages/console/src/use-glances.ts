import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type ConsoleClient, projectPath, type RestProject } from "./api.js";
import type { ProjectGlance } from "./components/home.js";
import type { ConsoleActions } from "./data.js";
import type { Kept } from "./kept.js";
import { goneFor } from "./use-read.js";

/**
 * Keeps the boards of the projects the front page shows at a glance (ADR-0105), each in one
 * request (ADR-0107) and kept while its tile is shown at such a size (ADR-0304): read again no more
 * often than every half a minute, however much happens in the project. One the console refuses is
 * shown no more, and leaves the tile with the project's own figure. No React here: `show` says
 * where an answer goes.
 */
export function keepGlances(
  keep: ConsoleActions["keep"],
  client: ConsoleClient,
  show: (id: string, glance: ProjectGlance | undefined) => void,
): { want(projects: readonly Pick<RestProject, "id" | "key">[]): void; stop(): void } {
  const held = new Map<string, Kept>();
  return {
    want(projects) {
      const shown = new Set(projects.map((project) => project.id));
      for (const [id, kept] of held) {
        if (!shown.has(id)) {
          kept.stop();
          held.delete(id);
        }
      }
      for (const { id, key } of projects) {
        if (held.has(id)) {
          continue;
        }
        const kept = keep<ProjectGlance>({
          read: (signal) => client.project(key).glance(signal),
          take: (glance) => show(id, glance),
          failed: (failure) => {
            if (goneFor(failure)) {
              show(id, undefined);
            }
          },
          again: "told",
          shownOn: [`project:${key}`],
          after: (write) => write.path.startsWith(`${projectPath(key)}/`),
        });
        held.set(id, kept);
        kept.again().catch(() => undefined);
        kept.shown();
      }
    },
    stop() {
      for (const kept of held.values()) {
        kept.stop();
      }
      held.clear();
    },
  };
}

/** The boards the front page shows at a glance, by the project's id, and the way to say which it shows. */
export function useGlances(
  keep: ConsoleActions["keep"],
  client: ConsoleClient,
): {
  readonly read: Readonly<Record<string, ProjectGlance>>;
  readonly want: (projects: readonly RestProject[]) => void;
} {
  const [read, setRead] = useState<Readonly<Record<string, ProjectGlance>>>({});
  const wanted = useRef<readonly RestProject[]>([]);
  const kept = useMemo(
    () =>
      keepGlances(keep, client, (id, glance) =>
        setRead(({ [id]: _, ...rest }) =>
          glance === undefined ? rest : { ...rest, [id]: glance },
        ),
      ),
    [keep, client],
  );
  const want = useCallback(
    (projects: readonly RestProject[]) => {
      wanted.current = projects;
      kept.want(projects);
    },
    [kept],
  );
  useEffect(() => {
    // The grid said what it shows before this ran: a child's effect comes first.
    kept.want(wanted.current);
    return () => kept.stop();
  }, [kept]);
  return { read, want };
}
