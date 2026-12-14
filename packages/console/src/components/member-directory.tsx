import { AUTH_ROUTES, type RestMemberDirectories, type RestPerson } from "../api.js";
import { useWords } from "../i18n/index.js";
import { Button, Callout, LinkButton, PersonChip, Time } from "./ui.js";

// How who is in is read (ADR-0242, ADR-0243), on the workspace's settings for an administrator:
// the organization at the git host and the Workspace's directory at Google, each as it was last
// read and since when it was not, with what to do about why; and the ways to connect the
// Workspace's directory through Google's own page, to read now and to let it go. Takes its data
// as props and nothing from the network.

/** Where an attempt to connect came back to the settings: `connected`, or why it did not. */
export const DIRECTORY_PARAM = "directory";
/**
 * The project of the console's OAuth client, where Google named it for an API that is off. Not
 * `project`, which the pages read as a project of the console's own.
 */
export const DIRECTORY_PROJECT_PARAM = "google_project";

/** Where the Admin SDK API is turned on: in the project Google named, else the project the person picks. */
export function adminApiHref(project: string | undefined): string {
  return project !== undefined && /^\d{1,20}$/.test(project)
    ? `https://console.developers.google.com/apis/api/admin.googleapis.com/overview?project=${project}`
    : "https://console.cloud.google.com/apis/library/admin.googleapis.com";
}

export interface MemberDirectoriesProps {
  readonly directories: RestMemberDirectories;
  /** The people of the workspace, to name who connected the Workspace's directory. */
  readonly people: readonly RestPerson[];
  /** How the last attempt to connect came back: `connected`, or a failure; nothing when none did. */
  readonly attempt?: string | undefined;
  /** The project Google named for an API that is off, with the attempt. */
  readonly project?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly onRead: () => void;
  readonly onDisconnect: () => void;
}

export function MemberDirectories(props: MemberDirectoriesProps) {
  const words = useWords().settings.directory;
  const { organization, google } = props.directories;
  const failureOf = (
    host: "gh" | "google",
    failure: string | null | undefined,
  ): string | undefined => {
    if (failure === null || failure === undefined) {
      return undefined;
    }
    const known: Readonly<Record<string, string>> = words.failures[host];
    return Object.hasOwn(known, failure) ? known[failure] : failure;
  };
  const attempt =
    props.attempt === undefined || props.attempt === "connected"
      ? undefined
      : failureOf("google", props.attempt);
  const connectedBy =
    google?.connectedById == null
      ? undefined
      : props.people.find((person) => person.id === google.connectedById);
  const reading = (
    host: "gh" | "google",
    read: {
      readonly readAt: string | null;
      readonly members: number | null;
      readonly failingSince: string | null;
      readonly failure: string | null;
    },
  ) => (
    <>
      <div>
        <dt>{words.readAt}</dt>
        <dd>
          {read.readAt === null ? (
            <span className="sc-muted">{words.notRead}</span>
          ) : (
            <>
              <Time iso={read.readAt} />
              {read.members !== null && <> · {words.members(read.members)}</>}
            </>
          )}
        </dd>
      </div>
      {read.failingSince !== null && (
        <div>
          <dt>{words.failingSince}</dt>
          <dd>
            <Time iso={read.failingSince} />
            {read.failure !== null && <> · {failureOf(host, read.failure)}</>}
          </dd>
        </div>
      )}
    </>
  );
  return (
    <section className="sc-panel" aria-label={words.title}>
      <div className="sc-section-head">
        <h2 className="sc-section-title">{words.title}</h2>
      </div>
      <p className="sc-settings-hint">{words.intro}</p>
      {props.attempt === "connected" && <Callout>{words.connected}</Callout>}
      {attempt !== undefined && (
        <Callout
          tone="danger"
          action={
            props.attempt === "api_off" ? (
              <a
                className="sc-button sc-button-secondary sc-button-sm"
                href={adminApiHref(props.project)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {words.enableApi}
              </a>
            ) : undefined
          }
        >
          {attempt}
        </Callout>
      )}
      {organization !== null && (
        <div className="sc-directory-source">
          <h3 className="sc-subtitle">{words.organization(organization.name)}</h3>
          <dl className="sc-facts sc-facts-plain">{reading("gh", organization)}</dl>
        </div>
      )}
      {google !== null && (
        <div className="sc-directory-source">
          <h3 className="sc-subtitle">{words.google(google.domain)}</h3>
          {google.connected ? (
            <dl className="sc-facts sc-facts-plain">
              {google.account !== null && (
                <div>
                  <dt>{words.account}</dt>
                  <dd>{google.account}</dd>
                </div>
              )}
              {google.connectedAt !== null && (
                <div>
                  <dt>{words.connectedBy}</dt>
                  <dd>
                    {connectedBy !== undefined && <PersonChip person={connectedBy} size="sm" />}{" "}
                    <Time iso={google.connectedAt} precision="day" />
                  </dd>
                </div>
              )}
              {reading("google", google)}
            </dl>
          ) : (
            <Callout tone="warning">{words.unconnected}</Callout>
          )}
          {google.connected && google.failure === "api_off" && (
            <p>
              <a href={adminApiHref(undefined)} target="_blank" rel="noopener noreferrer">
                {words.enableApi}
              </a>
            </p>
          )}
        </div>
      )}
      <div className="sc-form-actions">
        {google !== null && (
          <LinkButton
            href={AUTH_ROUTES.directory}
            variant={google.connected ? "secondary" : "primary"}
          >
            {google.connected ? words.reconnect : words.connect}
          </LinkButton>
        )}
        {(organization !== null || google?.connected === true) && (
          <Button disabled={props.busy} onClick={props.onRead}>
            {words.read}
          </Button>
        )}
        {google?.connected === true && (
          <Button variant="ghost" disabled={props.busy} onClick={props.onDisconnect}>
            {words.disconnect}
          </Button>
        )}
      </div>
    </section>
  );
}
