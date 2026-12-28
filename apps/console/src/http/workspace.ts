import type { RestWorkspace } from "@skillcdn/console/api";
import type { WorkspaceRecord, WorkspaceSettings } from "../db/queries/workspaces.js";

/**
 * The workspace as the API answers it: in `me`, and from every route that changes one of its
 * settings or its SkillCDN token, so that the pages hold the same shape wherever it comes from.
 */
export function restWorkspace(
  found: WorkspaceRecord,
  settings: WorkspaceSettings,
  skills: { readonly source: string; readonly address: string | undefined },
  tokenDaysAtMost: number | undefined,
): RestWorkspace {
  return {
    name: found.name,
    handle: settings.handle,
    domain: settings.domain,
    services: { ...settings.services },
    tokenDaysAtMost: tokenDaysAtMost ?? null,
    skills: {
      source: skills.source,
      address: skills.address ?? null,
      packToken:
        settings.packTokenSetAt === null ? null : { setAt: settings.packTokenSetAt.toISOString() },
      keeperId: settings.packKeeperId,
      roundAt: settings.packRoundAt,
    },
    peopleVisibility: settings.peopleVisibility,
    weekStart: settings.weekStart,
    timeZone: settings.timeZone,
    language: settings.language,
    signInNote: settings.signInNote,
    signInLink: settings.signInLink,
    contact: settings.contact,
    policyLink: settings.policyLink,
  };
}

/**
 * The workspace as a member who may not see whoever keeps the skills is told of it: the rest of
 * it whole, and the keeper not named, by id either (ADR-0178), as the notes name them to such a
 * member. `keeperId` is left out, and the command then says nothing of who keeps them.
 */
export function restWorkspaceWithoutKeeper(workspace: RestWorkspace): RestWorkspace {
  const { keeperId: _unseen, ...skills } = workspace.skills;
  return { ...workspace, skills };
}

/**
 * The workspace as nobody signed in is told of it: its name, the language it speaks to
 * whoever has none, and what an administrator wrote for whoever is not in, a line and an
 * address for whoever cannot sign in (ADR-0346) and whom to ask about what the console keeps
 * (ADR-0347), which are what the sign-in page and the page of what is kept show. Nothing else of
 * it: not its short name, its domain and the services its agents work with (ADR-0089), which
 * say what its accounts are named and where they are kept; not how long a token may last, where
 * its skills are read, with what or who keeps them, who sees whom, the day its weeks begin or its time zone,
 * which are its members' to read and say how the organization is set up. The two keys every
 * answer has, `tokenDaysAtMost` and `skills`, are there and say nothing; the rest are left out.
 */
export function restWorkspaceForNobody(workspace: RestWorkspace): RestWorkspace {
  return {
    name: workspace.name,
    tokenDaysAtMost: null,
    skills: { source: "", address: null },
    language: workspace.language,
    signInNote: workspace.signInNote ?? null,
    signInLink: workspace.signInLink ?? null,
    contact: workspace.contact ?? null,
    policyLink: workspace.policyLink ?? null,
  };
}
