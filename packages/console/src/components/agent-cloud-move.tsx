import { useState } from "react";
import type { HostedDriver } from "../agent-hosting.js";
import { moveChange, staysBehind } from "../agent-move.js";
import type { AgentSettings } from "../agent-settings.js";
import { useWords } from "../i18n/index.js";
import { agentHref } from "../router.js";
import { hasLogin } from "../schemas.js";
import type { AgentCloudProps } from "./agent-cloud.js";
import { Button } from "./ui.js";

// What of an account's page in the cloud is about moving (ADR-0392), apart from the steps every
// account goes through: before the first of them, for one at work on a machine, and at the page's
// end, the way back to one.

/** What stays where the account leaves, in words. */
function Stays(props: {
  readonly settings: AgentSettings;
  readonly to: "cloud" | "machine";
  readonly driver?: HostedDriver | undefined;
}) {
  const words = useWords().agents.page.cloud;
  const { settings, to, driver } = props;
  const said = words.left[to === "cloud" ? "machine" : "cloud"];
  const settled = moveChange(settings, to, to === "cloud" ? { driver } : {});
  return settled === undefined ? null : (
    <ul className="sc-agent-cloud-left">
      {staysBehind(settings, settled).map((what) => (
        <li key={what}>{said[what]}</li>
      ))}
    </ul>
  );
}

/** In the first step, for an account at work on a machine: what stays there, and the way on. */
export function CloudMove(props: {
  readonly handle: string;
  readonly settings: AgentSettings;
  readonly origin: string;
  /** The product it is to work with there. */
  readonly driver: HostedDriver;
  readonly busy: boolean;
  readonly wentOn: boolean;
  readonly onGoOn: () => void;
  readonly onAsk: AgentCloudProps["onAsk"];
}) {
  const words = useWords().agents.page.cloud;
  const [asked, setAsked] = useState(false);
  return (
    <>
      <p>{words.where.stays}:</p>
      <Stays settings={props.settings} to="cloud" driver={props.driver} />
      <p>{words.where.look}</p>
      <div className="sc-agent-invitation-actions">
        <Button variant="primary" disabled={props.wentOn} onClick={props.onGoOn}>
          {words.where.goOn}
        </Button>
        <Button
          disabled={props.busy || asked}
          onClick={() => void props.onAsk(words.where.text(props.origin)).then(setAsked)}
        >
          {words.where.ask}
        </Button>
      </div>
      {asked && (
        <p role="status">
          {words.where.asked} <a href={agentHref(props.handle)}>{words.toItsPage}</a>
        </p>
      )}
    </>
  );
}

/** At the page's end, for an account that is in the cloud: the way to a machine. */
export function CloudMoveBack(props: {
  readonly login: string;
  readonly settings: AgentSettings;
  readonly busy: boolean;
  readonly giveLogin?: AgentCloudProps["giveLogin"];
  readonly onMove: () => void;
}) {
  const words = useWords().agents.page.cloud;
  return (
    <details>
      <summary className="sc-agent-hand-over-fold sc-note">{words.back.title}</summary>
      <div className="sc-agent-invitation">
        <p>{words.back.stays}:</p>
        <Stays settings={props.settings} to="machine" />
        {hasLogin(props.login) ? (
          <div className="sc-agent-invitation-actions">
            <Button disabled={props.busy} onClick={props.onMove}>
              {words.back.press}
            </Button>
          </div>
        ) : (
          (props.giveLogin ?? <p>{words.back.administrator}</p>)
        )}
      </div>
    </details>
  );
}
