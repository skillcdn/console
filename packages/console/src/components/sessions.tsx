import type { ReactNode } from "react";
import type { RestPastSession, RestPlace, RestSession } from "../api.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { knownPlace, placeText, samePlace } from "../place.js";
import { Icon } from "./icon.js";
import { SHORT_PAGE_SIZE, ShowMore, usePaged } from "./paged.js";
import { Badge, Button, cx, Time } from "./ui.js";

// The browsers a person is signed in on (board #309), on a page of the settings of their own: each
// with what it is and its version, when it was last used and where from, the place and the
// address, the day it signed in, through what and where from where that is elsewhere (ADR-0241),
// the one they look from marked; the way to sign any other out, and all the others at once. Under
// them the sessions that ended, kept for a while (ADR-0256): each with what it was, how it ended,
// when it signed in and from where, and when it ended. Takes its data as props and nothing from
// the network.

export interface SessionListProps {
  readonly sessions: readonly RestSession[];
  /** How many days a session lasts without being used; left out, the page does not say. */
  readonly idleDays?: number | undefined;
  /** Called to end a session that is not the current one. Left out, sessions cannot be ended here. */
  readonly onEnd?: ((session: RestSession) => void) | undefined;
  /** Called to end every session but the current one. Left out, there is no such button. */
  readonly onEndOthers?: (() => void) | undefined;
  /** The person's past sign-ins, the last ended first (ADR-0256). */
  readonly past?: readonly RestPastSession[] | undefined;
  /**
   * How many days a past sign-in is kept. Left out or `0`, the console keeps none, or is one of
   * before, and the page says nothing of them.
   */
  readonly historyDays?: number | undefined;
  readonly busy?: boolean | undefined;
  readonly empty?: ReactNode;
}

/**
 * The platforms held in a hand, as the server names them: drawn as a phone, the rest as a screen,
 * where the server does not say what the browser runs on (before 0.7.0).
 */
const HANDHELD: ReadonlySet<string> = new Set(["iOS", "Android"]);

/** What a row says of what holds a session, the same of a living one and of one that ended. */
type Held = Pick<
  RestSession,
  | "kind"
  | "name"
  | "browser"
  | "browserVersion"
  | "platform"
  | "platformVersion"
  | "device"
  | "model"
  | "signedInWith"
>;

/**
 * How many past sign-ins the page shows before it is asked for more: the console reads fifty at
 * most (ADR-0256), and the newest are what a person looks for (ADR-0275).
 */
const PAST_SIGN_INS_SHOWN = SHORT_PAGE_SIZE;

const handheld = (session: Held): boolean =>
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
  const past = props.past ?? [];
  const pastPaged = usePaged(past, PAST_SIGN_INS_SHOWN);
  const historyDays = props.historyDays ?? 0;
  const browserOf = (session: Held): string | null =>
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
  /** The system with its version, where the browser stated one (ADR-0290). */
  const systemOf = (session: Held): string | null =>
    session.platform !== null &&
    session.platformVersion !== undefined &&
    session.platformVersion !== null
      ? `${session.platform} ${session.platformVersion}`
      : session.platform;
  const browserAndSystemOf = (session: Held): string => {
    const browser = browserOf(session);
    const system = systemOf(session);
    return browser !== null && system !== null
      ? words.on(browser, system)
      : (browser ?? system ?? words.unknownBrowser);
  };
  const deviceOf = (session: Held): string =>
    // The command signed in as the account itself (ADR-0084), by what it called itself.
    session.kind === "command"
      ? words.command(session.name ?? "")
      : // The device's model after them, where the browser stated one: few do (ADR-0290).
        [browserAndSystemOf(session), session.model ?? undefined]
          .filter((part) => part !== undefined)
          .join(" · ");
  /** When a session signed in, and through what where the console knows (ADR-0256). */
  const signedIn = (session: Held & { readonly createdAt: string }, precision?: "day") => (
    <span>
      {words.signedIn} <Time iso={session.createdAt} precision={precision} />
      {typeof session.signedInWith === "string" && (
        <> {words.signedInWith(words.providers[session.signedInWith])}</>
      )}
    </span>
  );
  return (
    <>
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
                knownPlace(session.signedInFrom) &&
                !samePlace(session.signedInFrom, session.seenFrom)
                  ? whereOf(session.signedInFrom)
                  : undefined;
              return (
                <li
                  key={session.id}
                  className={cx(
                    "sc-divider",
                    "sc-session",
                    session.current && "sc-session-current",
                  )}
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
                      {signedIn(session, "day")}
                      {signedInFrom !== undefined && (
                        <span>{words.signedInFrom(signedInFrom)}</span>
                      )}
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
      {historyDays > 0 && (
        <section className="sc-panel" aria-label={words.past.title}>
          <h2 className="sc-section-title">{words.past.title}</h2>
          <p className="sc-settings-hint">{words.past.intro(String(historyDays))}</p>
          {past.length === 0 ? (
            <p className="sc-muted">{words.past.empty}</p>
          ) : (
            <>
              <ul className="sc-session-list" aria-label={words.past.list}>
                {pastPaged.shown.map((session) => {
                  // Where it signed in from, or where it was last seen for one begun before the
                  // console kept the first; and where it was last seen, where that is elsewhere.
                  const from = knownPlace(session.signedInFrom)
                    ? session.signedInFrom
                    : session.seenFrom;
                  const lastSeenFrom =
                    knownPlace(session.signedInFrom) &&
                    knownPlace(session.seenFrom) &&
                    !samePlace(session.signedInFrom, session.seenFrom)
                      ? whereOf(session.seenFrom)
                      : undefined;
                  const fromPlace = placeText(from, tag, pack.common.place);
                  return (
                    <li key={session.id} className="sc-divider sc-session">
                      <DeviceIcon handheld={handheld(session)} />
                      <div className="sc-session-body">
                        <p className="sc-session-name sc-name">
                          <span>{deviceOf(session)}</span>
                          <Badge>{words.past.endedBy[session.endedBy]}</Badge>
                        </p>
                        <p className="sc-session-meta">
                          {signedIn(session)}
                          {fromPlace !== undefined && <span>{fromPlace}</span>}
                          {from.address !== null && <span>{words.from(from.address)}</span>}
                          {lastSeenFrom !== undefined && (
                            <span>{words.past.lastSeenFrom(lastSeenFrom)}</span>
                          )}
                          <span>
                            {words.past.ended} <Time iso={session.endedAt} />
                          </span>
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <ShowMore
                rest={pastPaged.rest}
                onMore={pastPaged.more}
                pageSize={PAST_SIGN_INS_SHOWN}
              />
            </>
          )}
        </section>
      )}
    </>
  );
}
