// The routes of how who is in is read (docs/specs/rest/workspace.md, `GET
// /api/v1/workspace/directory`; ADR-0242, ADR-0243): an administrator reads how the organization at
// the git host and the Workspace's directory at Google were last read, reads them again now,
// connects the Workspace's directory through Google's page and lets it go. Connecting is a
// navigation of a person's browser, begun on the console's own pages, and comes back to the address
// registered for signing in, which this module answers before the sign-in does when the answer is
// its own.

import { AUTH_ROUTES, REST_ROUTES, type RestMemberDirectories } from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import type { LoginStep } from "../auth/login.js";
import { configuresWorkspace } from "../auth/policy.js";
import type { DirectoryConnect } from "../auth/workspace-directory.js";
import type { Database } from "../db/client.js";
import { listMemberDirectories } from "../db/queries/member-directories.js";
import type { WorkspaceRecord } from "../db/queries/workspaces.js";
import type { OrganizationDirectory } from "../ports/organization.js";
import {
  type Access,
  administratorRequired,
  foreignOrigin,
  sessionRequired,
  signInRequired,
} from "./auth.js";
import type { AppEnv } from "./request-context.js";

/**
 * How the workspace reads who is in, where the deployment names a directory for it: the
 * organization at the git host (ADR-0022) and the Workspace's directory at Google (ADR-0242),
 * each a pass the worker runs on its timer and an administrator runs at once; and the
 * connecting of the Workspace's directory through Google's page.
 */
export interface MemberReadings {
  readonly organization: { sync(): Promise<void> } | undefined;
  readonly directory: { sync(): Promise<void> } | undefined;
  /** Where people can sign in with Google, and a Workspace domain is named. */
  readonly connect: DirectoryConnect | undefined;
}

export interface DirectoryRestDependencies {
  readonly database: Database;
  readonly access: Access;
  readonly workspace: () => Promise<WorkspaceRecord>;
  readonly readings: MemberReadings;
  /** The organization at the git host whose members are in, when one is named: its name. */
  readonly organization: OrganizationDirectory | undefined;
}

const SETTINGS_PATH = "/settings";

export function registerDirectoryRest(app: Hono<AppEnv>, dependencies: DirectoryRestDependencies) {
  const { database, access, workspace, readings, organization } = dependencies;
  const { connect } = readings;
  if (organization === undefined && connect === undefined) {
    return;
  }

  const iso = (date: Date | null | undefined): string | null => date?.toISOString() ?? null;

  const directoriesOf = async (): Promise<RestMemberDirectories> => {
    const rows = await listMemberDirectories(database, (await workspace()).id);
    const reading = (host: string) => {
      const row = rows.find((one) => one.host === host);
      return {
        row,
        read: {
          readAt: iso(row?.readAt),
          members: row?.members ?? null,
          failingSince: iso(row?.failingSince),
          failure: row?.failure ?? null,
        },
      };
    };
    const gh = organization === undefined ? undefined : reading(organization.host);
    const google = connect === undefined ? undefined : reading("google");
    const connected = google?.row?.token !== null && google?.row?.token !== undefined;
    return {
      organization:
        organization === undefined || gh === undefined
          ? null
          : { name: organization.name, ...gh.read },
      google:
        connect === undefined || google === undefined
          ? null
          : {
              domain: connect.domain,
              connected,
              account: connected ? (google.row?.account ?? null) : null,
              connectedAt: connected ? iso(google.row?.connectedAt) : null,
              connectedById: connected ? (google.row?.connectedById ?? null) : null,
              ...google.read,
            },
    };
  };

  /** An administrator who asks, or the answer that says why not. */
  const administrator = async (c: Context<AppEnv>): Promise<Response | undefined> => {
    const caller = await access.caller(c);
    if (caller === undefined) {
      return signInRequired(c);
    }
    return configuresWorkspace(caller.person) ? undefined : administratorRequired(c);
  };

  // How each directory was last read: an administrator's, through their agent's token too.
  app.get(REST_ROUTES.workspaceDirectory, async (c) => {
    c.header("cache-control", "no-store");
    const refused = await administrator(c);
    if (refused !== undefined) {
      return refused;
    }
    return c.json(await directoriesOf());
  });

  // Read again now: what a reading changes is the board's as a pass of the worker's is.
  app.post(`${REST_ROUTES.workspaceDirectory}/read`, async (c) => {
    c.header("cache-control", "no-store");
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const refused = await administrator(c);
    if (refused !== undefined) {
      return refused;
    }
    await Promise.all([readings.organization?.sync(), readings.directory?.sync()]);
    return c.json(await directoriesOf());
  });

  if (connect === undefined) {
    return;
  }

  // Letting the Workspace's directory go: a person's, on the console's own pages, as connecting it is.
  app.delete(REST_ROUTES.workspaceDirectory, async (c) => {
    c.header("cache-control", "no-store");
    if (access.presentsToken(c)) {
      return sessionRequired(c);
    }
    if (!access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await access.caller(c);
    if (caller === undefined) {
      return signInRequired(c);
    }
    if (!configuresWorkspace(caller.person)) {
      return administratorRequired(c);
    }
    await connect.disconnect({ id: caller.person.id });
    return c.json(await directoriesOf());
  });

  const follow = (c: Context<AppEnv>, step: LoginStep): Response => {
    for (const cookie of step.cookies) {
      c.header("set-cookie", cookie, { append: true });
    }
    c.header("cache-control", "no-store");
    return c.redirect(step.redirect, 302);
  };

  // Connecting it: a navigation an administrator's browser makes from the settings. One from
  // anywhere else, a link on another site or an address typed, goes back to the settings,
  // which offer it; a token connects nothing.
  app.get(AUTH_ROUTES.directory, async (c) => {
    c.header("cache-control", "no-store");
    const site = c.req.header("sec-fetch-site");
    if ((site !== undefined && site !== "same-origin") || access.presentsToken(c)) {
      return c.redirect(SETTINGS_PATH, 302);
    }
    const caller = await access.caller(c);
    if (caller === undefined || !configuresWorkspace(caller.person)) {
      return c.redirect(SETTINGS_PATH, 302);
    }
    return follow(c, connect.begin(caller.person));
  });

  // Google sends the browser back to the address registered for signing in: the answer is this
  // flow's where the browser carries its cookie and the state it left with, and a sign-in's
  // otherwise, which the route registered after this one finishes.
  app.use(AUTH_ROUTES.callback("google"), async (c, next) => {
    if (c.req.method !== "GET") {
      return next();
    }
    const cookie = c.req.header("cookie");
    const { code, state, error } = c.req.query();
    if (!connect.claims(cookie, state)) {
      return next();
    }
    const caller = access.presentsToken(c) ? undefined : await access.caller(c);
    return follow(
      c,
      await connect.complete(
        {
          ...(code === undefined ? {} : { code }),
          ...(state === undefined ? {} : { state }),
          ...(error === undefined ? {} : { error }),
        },
        cookie,
        caller?.person,
      ),
    );
  });
}
