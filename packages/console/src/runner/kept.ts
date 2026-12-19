import type { KeeperLook, RunnerKept, Service } from "./types.js";

// What keeps a runner running, as the runner finds it of itself (ADR-0292): each service of the
// platform is asked whether it keeps the process that asks, by what that process sees of
// itself, and the first that does says whether a runner kept so ends with a login session of
// its OS account. The runner says it with its heartbeat, so that a runner a logout would end is
// read on the account's page and in `console agent <handle>` before the logout comes.

/**
 * What keeps the process that asks, among the services of `platform`. A service written only
 * where it is named is asked first: it is the one the account moved to. Where none keeps it and
 * every service of the platform can tell, no service of the command's does: `by` is `null`.
 * Where one cannot tell, nothing is said.
 */
export async function keptBy(
  services: readonly Service[],
  platform: string,
  seen: KeeperLook,
): Promise<RunnerKept | undefined> {
  const here = services.filter((one) => one.platforms.includes(platform));
  const asked = [
    ...here.filter((one) => one.named === true),
    ...here.filter((one) => one.named !== true),
  ];
  for (const one of asked) {
    // A look that fails says nothing: a runner starts whatever a service made of the question.
    const kept = await one.keeping?.(seen).catch(() => undefined);
    if (kept !== undefined) {
      return { by: one.name, login: kept.login };
    }
  }
  return here.every((one) => one.keeping !== undefined) ? { by: null, login: null } : undefined;
}
