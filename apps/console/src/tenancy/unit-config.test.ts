import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { holdsWorkspaces, loadDeployment, type WorkspacesConfig } from "../config/config.js";
import { drawWorkspaceKeys, drawWorkspaceSecret, openWorkspaceKeys } from "./keys.js";
import { workspaceConfigOf } from "./unit-config.js";

// One workspace as a role reads a console (ADR-0360, ADR-0369): what keeps two workspaces of a
// deployment apart in a role's hands is that each has its own database, secret, name, origin and
// place among the files, and nothing of the deployment's in their stead. A role does over this
// configuration what it does over a console's, so a value of the deployment's left here would
// be every workspace's at once.

const drawn = (bytes: number): string => randomBytes(bytes).toString("base64url");

function deploymentOf(more: Readonly<Record<string, string | undefined>> = {}): WorkspacesConfig {
  const loaded = loadDeployment(
    {
      CONTROL_DATABASE_URL: `postgres://control:${drawn(12)}@db.internal:5432/control`,
      PUBLIC_URL: "https://console.example.com:8443",
      AUTH_SECRET: drawn(32),
      GITHUB_CLIENT_ID: "client-id-of-the-app",
      GITHUB_CLIENT_SECRET: drawn(18),
      GOOGLE_CLIENT_ID: "client-id-at-google",
      GOOGLE_CLIENT_SECRET: drawn(18),
      S3_ENDPOINT: "https://files.internal",
      S3_BUCKET: "console-files",
      S3_ACCESS_KEY_ID: drawn(12),
      S3_SECRET_ACCESS_KEY: drawn(24),
      S3_KEY_PREFIX: "console",
      ...more,
    },
    () => {
      throw new Error("no file expected");
    },
  );
  if (!holdsWorkspaces(loaded)) {
    throw new Error("a deployment of several workspaces was to be read");
  }
  return loaded;
}

/** A workspace's row, as the registry keeps what a role reads of it. */
function rowOf(config: WorkspacesConfig, slug: string) {
  const keys = drawWorkspaceKeys(config);
  const id = `0198f3a0-0000-7000-8000-${randomBytes(6).toString("hex")}`;
  return {
    name: `The board of ${slug}`,
    host: `${slug}.console.example.com`,
    blobPrefix: `w/${id}/`,
    databaseName: `cw_${randomBytes(8).toString("hex")}`,
    databasePasswordSealed: keys.databasePasswordSealed,
    databaseUrlSealed: null,
    secretSealed: keys.secretSealed,
    secretPreviousSealed: null,
    limitSet: null,
    limits: null,
    limitsUntil: null,
    password: keys.databasePassword,
  };
}

describe("the configuration of one workspace", () => {
  it("has the workspace's own database, secret, name, origin and place among the files", () => {
    const config = deploymentOf();
    const acme = rowOf(config, "acme");
    const globex = rowOf(config, "globex");
    const ofAcme = workspaceConfigOf(config, acme);
    const ofGlobex = workspaceConfigOf(config, globex);
    if (ofAcme === undefined || ofGlobex === undefined) {
      throw new Error("the workspaces' keys do not open");
    }

    // Its database, signed in as its own role, at the control database's server.
    expect(ofAcme.database.url).toBe(
      `postgres://${acme.databaseName}:${acme.password}@db.internal:5432/${acme.databaseName}`,
    );
    expect(ofAcme.database).toEqual({ ...config.database, url: ofAcme.database.url });
    // No control database: a role that reads this one is a console's.
    expect(Object.keys(ofAcme)).not.toContain("control");
    // Its board's name, never the deployment's.
    expect(ofAcme.workspace).toEqual({ name: "The board of acme" });
    // Its origin: the deployment's scheme and port, at its own host.
    expect(ofAcme.auth?.publicUrl).toBe("https://acme.console.example.com:8443");
    // Its secret, which is neither the deployment's nor another workspace's.
    expect(ofAcme.auth?.secret).toBe(openWorkspaceKeys(config, acme)?.secret);
    expect(ofAcme.auth?.secret).not.toBe(config.auth.secret);
    expect(ofAcme.auth?.secret).not.toBe(ofGlobex.auth?.secret);
    expect(ofAcme.auth?.previousSecret).toBeUndefined();
    // Its files: under the deployment's prefix, in a place that begins nobody else's.
    expect(ofAcme.blobs.bucket).toEqual({
      ...config.blobs.bucket,
      keyPrefix: `console/${acme.blobPrefix}`,
    });
    expect(ofGlobex.blobs.bucket?.keyPrefix).toBe(`console/${globex.blobPrefix}`);
    expect(ofGlobex.blobs.bucket?.keyPrefix.startsWith(acme.blobPrefix)).toBe(false);

    // Nothing of one is the other's.
    expect(ofGlobex.database.url).not.toBe(ofAcme.database.url);
    expect(ofGlobex.workspace).toEqual({ name: "The board of globex" });
    expect(ofGlobex.auth?.publicUrl).toBe("https://globex.console.example.com:8443");
    // Everything else is the deployment's, as it read it.
    const { control: _control, database, workspace, auth, blobs, ...rest } = config;
    expect(ofAcme).toMatchObject(rest);
    expect(Object.keys(ofAcme).sort()).toEqual(
      [...Object.keys(rest), "database", "workspace", "auth", "blobs"].sort(),
    );
    expect(Object.keys(database)).not.toContain("url");
    // Which names no workspace: the setting that names a console's one is refused here.
    expect(workspace.name).toBe("Console");
    expect(auth.publicUrl).toBe("https://console.example.com:8443");
    expect(blobs.bucket?.keyPrefix).toBe("console/");
  });

  it("carries no provider's credential, no secret of the deployment's and nothing that opens the control database", () => {
    const config = deploymentOf({ AUTH_SECRET_PREVIOUS: drawn(32) });
    const { github, google, secret, previousSecret } = config.auth;
    const hidden = {
      "the git host's client secret": github?.clientSecret,
      "Google's client secret": google?.clientSecret,
      "the deployment's secret": secret,
      "the deployment's secret before": previousSecret,
      "the control database's address": config.control.url,
      "the control database's password": new URL(config.control.url).password,
    };
    const unit = workspaceConfigOf(config, rowOf(config, "acme"));
    // People sign in at the front door, which the process holds: a workspace signs in nobody by
    // itself, so that a provider's credential would be there for whatever reads its configuration.
    expect(unit?.auth).toMatchObject({ github: undefined, google: undefined });
    const written = JSON.stringify(unit);
    for (const [what, value] of Object.entries(hidden)) {
      expect(value, what).toBeTruthy();
      expect(written, what).not.toContain(value);
    }
  });

  it("carries the secret before while a rotation lasts, and no bucket where the deployment has none", () => {
    const config = deploymentOf({
      S3_ENDPOINT: undefined,
      S3_BUCKET: undefined,
      S3_ACCESS_KEY_ID: undefined,
      S3_SECRET_ACCESS_KEY: undefined,
      S3_KEY_PREFIX: undefined,
    });
    const acme = rowOf(config, "acme");
    const turned = {
      ...acme,
      secretSealed: drawWorkspaceSecret(config),
      secretPreviousSealed: acme.secretSealed,
    };
    const unit = workspaceConfigOf(config, turned);
    expect(unit?.auth?.previousSecret).toBe(openWorkspaceKeys(config, acme)?.secret);
    expect(unit?.auth?.secret).toBe(openWorkspaceKeys(config, turned)?.secret);
    expect(unit?.auth?.secret).not.toBe(unit?.auth?.previousSecret);
    expect(unit?.blobs.bucket).toBeUndefined();
  });

  it("is nothing where what the row keeps sealed does not open under the deployment's secret", () => {
    const config = deploymentOf();
    const acme = rowOf(config, "acme");
    const other = deploymentOf();
    expect(workspaceConfigOf(other, acme)).toBeUndefined();
    expect(
      workspaceConfigOf(config, { ...acme, secretPreviousSealed: "not sealed" }),
    ).toBeUndefined();
    expect(
      workspaceConfigOf(config, {
        ...acme,
        databasePasswordSealed: rowOf(other, "x").secretSealed,
      }),
    ).toBeUndefined();
  });
});
