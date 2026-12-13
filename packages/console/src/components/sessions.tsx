import type { ReactNode } from "react";
import type { RestPlace, RestSession } from "../api.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { knownPlace, placeText, samePlace } from "../place.js";
import { Icon } from "./icon.js";
import { Badge, Button, cx, Time } from "./ui.js";

// The browsers a person is signed in on (board #309), on a page of the settings of their own: each
// with what it is and its version, when it was last used and where from, the place and the
// address, the day it signed in and where from where that is elsewhere (ADR-0241), the one they
// look from marked; the way to sign any other out, and all the others at once. Takes its data as
// props and nothing from the network.

export interface SessionListProps {
  readonly sessions: readonly RestSession[];
  /** How many days a session lasts without being used; left out, the page does not say. */
  readonly idleDays?: number | undefined;
  /** Called to end a session that is not the current one. Left out, sessions cannot be ended here. */
  readonly onEnd?: ((session: RestSession) => void) | undefined;
  /** Called to end every session but the current one. Left out, there is no such button. */
  readonly onEndOthers?: (() => void) | undefined;
  readonly busy?: boolean | undefined;
  readonly empty?: ReactNode;
}

/**
 * The platforms held in a hand, as the server names them: drawn as a phone, the rest as a screen,
 * where the server does not say what the browser runs on (before 0.6.8).
 */
const HANDHELD: ReadonlySet<string> = new Set(["iOS", "Android"]);

const handheld = (session: RestSession): boolean =>
  session.device === undefined || session.device === null
    ? session.platform !== null && HANDHELD.has(session.platform)
    : session.device !== "desktop";

function DeviceIcon(props: { readonly handheld: boolean }) {
  return (
    <span className="sc-session-icon">
      <Icon name={props.handheld ? "handheld" : "desktop"} />
    </span>
  );
}

export function SessionList(props: SessionListProps) {
  const pack = useWords();
  const words = pack.sessions;
  const { tag } = useLanguage();
  const others = props.sessions.filter((session) => !session.current);
  const browserOf = (session: RestSession): string | null =>
    session.browser !== null &&
    session.browserVersion !== undefined &&
    session.browserVersion !== null
      ? `${session.browser} ${session.browserVersion}`
      : session.browser;
  /** A place and its address, where either is known, as one fact of a row. */
  const whereOf = (place: RestPlace): string =>
    [
      placeText(place, tag, pack.common.place),
      place.address === null ? undefined : words.from(place.address),
    ]
      .filter((part) => part !== undefined)
      .join(" · ");
  const deviceOf = (session: RestSession): string =>
    // The command signed in as the account itself (ADR-0084), by what it called itself.
    session.kind === "command"
      ? words.command(session.name ?? "")
      : browserOf(session) !== null && session.platform !== null
        ? words.on(browserOf(session) ?? "", session.platform)
        : (browserOf(session) ?? session.platform ?? words.unknownBrowser);
  return (
    <section className="sc-panel" aria-label={words.title}>
      <div className="sc-section-head">
        <h2 className="sc-section-title">{words.title}</h2>
        {props.onEndOthers !== undefined && others.length > 0 && (
          <Button size="sm" disabled={props.busy} onClick={props.onEndOthers}>
            {words.endOthers}
          </Button>
        )}
      </div>
      <p className="sc-settings-hint">
        {props.idleDays === undefined ? words.intro : words.introIdle(String(props.idleDays))}
      </p>
      {props.sessions.length === 0 ? (
        (props.empty ?? null)
      ) : (
        <ul className="sc-session-list" aria-label={words.list}>
          {props.sessions.map((session) => {
            const seenPlace = placeText(session.seenFrom, tag, pack.common.place);
            const seenAddress = session.seenFrom?.address ?? session.address;
            // Where it signed in from, said where that is not where it was last seen; a session
            // begun before the console kept it has nothing to say.
            const signedInFrom =
              knownPlace(session.signedInFrom) && !samePlace(session.signedInFrom, session.seenFrom)
                ? whereOf(session.signedInFrom)
                : undefined;
            return (
              <li
                key={session.id}
                className={cx("sc-divider", "sc-session", session.current && "sc-session-current")}
              >
                <DeviceIcon handheld={handheld(session)} />
                <div className="sc-session-body">
                  <p className="sc-session-name sc-name">
                    <span>{deviceOf(session)}</span>
                    {session.current && <Badge tone="accent">{words.current}</Badge>}
                  </p>
                  <p className="sc-session-meta">
                    <span>
                      {words.lastActive} <Time iso={session.lastSeenAt} />
                    </span>
                    {seenPlace !== undefined && <span>{seenPlace}</span>}
                    {seenAddress !== null && <span>{words.from(seenAddress)}</span>}
                    <span>
                      {words.signedIn} <Time iso={session.createdAt} precision="day" />
                    </span>
                    {signedInFrom !== undefined && <span>{words.signedInFrom(signedInFrom)}</span>}
                  </p>
                </div>
                {!session.current && props.onEnd !== undefined && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="sc-session-end"
                    disabled={props.busy}
                    onClick={() => props.onEnd?.(session)}
                  >
                    {words.end}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
