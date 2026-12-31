import type { RestPerson } from "../schemas.js";

/**
 * Whether the member `above` stands over `person` in the reporting line: their manager, or the
 * manager of one above them, among the `people` a page holds. The console decides either way.
 */
export function standsAbove(
  above: string,
  person: Pick<RestPerson, "managerId">,
  people: readonly RestPerson[],
): boolean {
  const byId = new Map(people.map((one) => [one.id, one]));
  let next = person.managerId;
  // The line never loops, and a page's copy of it is not trusted to: the climb is bounded.
  for (let steps = 0; next !== null && steps < people.length + 1; steps += 1) {
    if (next === above) {
      return true;
    }
    next = byId.get(next)?.managerId ?? null;
  }
  return false;
}
