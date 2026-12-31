import type { WorkspacesConfig } from "../config/config.js";
import { recordOperatorAct } from "../db/control/audit.js";
import { type ControlDatabase, controlAs } from "../db/control/client.js";
import type { Logger } from "../logger.js";
import type { OperatorPorts } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";
import { runAdmin } from "../roles/admin.js";
import type { Stop } from "../stop.js";
import { APP_NAME } from "../version.js";
import type { Makings } from "./makings.js";
import { stillnessTaker } from "./opening.js";
import { workspaceConfigOf } from "./unit-config.js";

// What the operator's pages do inside a workspace, or to the server it is kept at (ADR-0367),
// each by the code the image's words run.

export function operatorPorts(options: {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly figures: OperatorPorts["figures"];
  readonly makings: Makings;
  /** When the time of the process is over: what is asked of a workspace then is cut off. */
  readonly over: Stop["over"];
}): OperatorPorts {
  const { config, control, logger, clock, figures, makings, over } = options;
  return {
    figures,
    make: (operatorId, asked) => makings.begin(operatorId, asked),
    takeStillnessOut: stillnessTaker({
      config,
      logger,
      applicationName: `${APP_NAME}-operator`,
      over,
    }),
    nameAdministrator: async (operatorId, workspace, login) => {
      const unit = workspaceConfigOf(config, workspace);
      const answered =
        unit === undefined
          ? undefined
          : await runAdmin(unit, ["grant", login], { over }).catch(() => undefined);
      const done = answered !== undefined && !("usage" in answered) && !answered.refused;
      // As the image's words write it: the act and the workspace, and never the login.
      await recordOperatorAct(controlAs(control, operatorId), {
        act: "admin grant",
        workspaceId: workspace.id,
        outcome: done ? "done" : "refused",
        detail: { slug: workspace.slug },
        now: clock.now(),
      });
      return done;
    },
  };
}
