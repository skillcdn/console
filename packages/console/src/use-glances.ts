import { useCallback, useEffect, useRef, useState } from "react";
import { type ConsoleClient, projectPath, type RestProject } from "./api.js";
import type { ProjectGlance } from "./components/home.js";
import type { ConsoleActions } from "./data.js";
import type { Kept } from "./kept.js";
import { goneFor } from "./use-read.js";

/**
 * The boards of the projects the front page shows at a glance (ADR-0105), each in one request
 * (ADR-0107) and kept while its tile is shown at such a size (ADR-0304): read again no more
 * often than every half a minute, however much happens in the project. One the console refuses
 * leaves the tile with the project's own figure.
 */
export function useGlances(
  keep: ConsoleActions["keep"],
  client: ConsoleClient,
): {
  readonly read: Readonly<Record<string, ProjectGlance>>;
  readonly want: (projects: readonly RestProject[]) => void;
} {
  const [read, setRead] = useState<Readonly<Record<string, ProjectGlance>>>({});
  const wanted = useRef<readonly RestProject[]>([]);
  const held = useRef(new Map<string, Kept>());
  const want = useCallback(
    (projects: readonly RestProject[]) => {
      wanted.current = projects;
      const shown = new Set(projects.map((project) => project.id));
      for (const [id, kept] of held.current) {
        if (!shown.has(id)) {
          kept.stop();
          held.current.delete(id);
        }
      }
      for (const { id, key } of projects) {
        if (held.current.has(id)) {
          continue;
        }
        const kept = keep<ProjectGlance>({
          read: (signal) => client.project(key).glance(signal),
          take: (glance) => setRead((before) => ({ ...before, [id]: glance })),
          failed: (failure) => {
            if (goneFor(failure)) {
              setRead(({ [id]: _, ...rest }) => rest);
            }
          },
          again: "told",
          shownOn: [`project:${key}`],
          after: (write) => write.path.startsWith(`${projectPath(key)}/`),
        });
        held.current.set(id, kept);
        kept.again().catch(() => undefined);
        kept.shown();
      }
    },
    [keep, client],
  );
  useEffect(() => {
    // The grid said what it shows before this ran: a child's effect comes first.
    want(wanted.current);
    const mine = held.current;
    return () => {
      for (const kept of mine.values()) {
        kept.stop();
      }
      mine.clear();
    };
  }, [want]);
  return { read, want };
}
