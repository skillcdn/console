import { useState } from "react";
import { normalizeConnectCode, type RestConnectRequest, type RestTokenInput } from "../api.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { knownPlace, placeText } from "../place.js";
import { TokenForm } from "./tokens.js";
import { Button, Callout, CopyButton, Time } from "./ui.js";

// Connecting an agent (ADR-0011): where a person types the code their agent showed, what asks
// to connect under a code, from where and with what command, with the way to approve it
// (ADR-0240), and the words that tell a person what to say to their agent. Each takes its data
// as props and nothing from the network.

export interface ConnectCodeFormProps {
  readonly busy?: boolean | undefined;
  /** Called with the code as it is written, once what was typed is one. */
  readonly onSubmit: (code: string) => void;
}

/** Where a person types the code their agent showed. */
export function ConnectCodeForm(props: ConnectCodeFormProps) {
  const words = useWords().connect;
  const [text, setText] = useState("");
  const code = normalizeConnectCode(text);
  return (
    <form
      className="sc-form"
      aria-label={words.codeAria}
      onSubmit={(event) => {
        event.preventDefault();
        if (code !== undefined) {
          props.onSubmit(code);
        }
      }}
    >
      <label className="sc-field">
        <span className="sc-field-label">{words.codeLabel}</span>
        <input
          className="sc-input sc-code-input"
          value={text}
          placeholder="ABCD-EFGH"
          autoComplete="off"
          spellCheck={false}
          maxLength={12}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={code === undefined || props.busy === true}
        >
          {words.continue}
        </Button>
      </div>
    </form>
  );
}

/**
 * Where a request came from and what sent it (ADR-0240): the place and the address, and the
 * console command by its version and system; and, while it waits, whether that is the address
 * the person looks from. Nothing of what a server before 0.7.0 does not say.
 */
function RequestOrigin(props: { readonly request: RestConnectRequest }) {
  const pack = useWords();
  const words = pack.connect.asks;
  const { tag } = useLanguage();
  const { from, command } = props.request;
  const where = knownPlace(from)
    ? [
        placeText(from, tag, pack.common.place),
        from.address === null ? undefined : pack.sessions.from(from.address),
      ]
        .filter((part) => part !== undefined)
        .join(" · ")
    : undefined;
  return (
    <>
      {where !== undefined && (
        <p>
          {words.from} <strong>{where}</strong>
        </p>
      )}
      {command !== undefined && command !== null && (
        <p>
          {words.command} <strong>{words.commandIs(command.version, command.platform)}</strong>
        </p>
      )}
      {!props.request.approved && props.request.sameAddress === true && <p>{words.sameAddress}</p>}
    </>
  );
}

/** The caution beside the approval, while a request waits, where it came from another address than the person's. */
function OtherAddress(props: { readonly request: RestConnectRequest }) {
  const words = useWords().connect.asks.otherAddress;
  return !props.request.approved && props.request.sameAddress === false ? (
    <Callout tone="danger" title={words.title}>
      <p>{words.body}</p>
    </Callout>
  ) : null;
}

export interface ConnectApprovalProps {
  readonly request: RestConnectRequest;
  /** The most days a token may be good for here, or nothing when a person chooses. */
  readonly daysAtMost?: number | null | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /** Called with what to call the agent and for how long its token is good. */
  readonly onApprove: (input: RestTokenInput) => void;
  /** Called when the person says the request is not theirs. */
  readonly onDeny: () => void;
}

/** What asks to connect under a code, and the way to let it, as the person it will act as. */
export function ConnectApproval(props: ConnectApprovalProps) {
  const words = useWords().connect;
  const { request } = props;
  if (request.as === "self") {
    // The command asks to be the account itself (ADR-0084): there is no agent to name and no
    // token to date, only whether whoever is signed in here is who sits at that command.
    return (
      <div>
        <Callout tone="warning" title={words.asSelf.title}>
          <p>
            {words.asks.callsItself} <strong>{request.agent}</strong>
          </p>
          <p>
            {words.asks.showedCode} <code className="sc-code-shown">{request.code}</code>
          </p>
          <p>{words.asks.ifNot}</p>
          <p>{words.asSelf.means}</p>
          <RequestOrigin request={request} />
          <p className="sc-muted">
            {words.asks.asked} <Time iso={request.createdAt} />; {words.asks.goodUntil}{" "}
            <Time iso={request.expiresAt} />.
          </p>
        </Callout>
        <OtherAddress request={request} />
        {props.error !== undefined && <Callout tone="danger">{props.error}</Callout>}
        <div className="sc-form-actions">
          <Button
            variant="primary"
            disabled={props.busy === true}
            onClick={() => props.onApprove({ name: request.agent })}
          >
            {words.asSelf.approve}
          </Button>
          <Button disabled={props.busy === true} onClick={props.onDeny}>
            {words.notMine}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Callout tone="warning" title={words.asks.title}>
        <p>
          {words.asks.callsItself} <strong>{request.agent}</strong>
        </p>
        <p>
          {words.asks.showedCode} <code className="sc-code-shown">{request.code}</code>
        </p>
        <p>{words.asks.ifNot}</p>
        <p>{words.asks.approvedMeans}</p>
        <RequestOrigin request={request} />
        <p className="sc-muted">
          {words.asks.asked} <Time iso={request.createdAt} />; {words.asks.goodUntil}{" "}
          <Time iso={request.expiresAt} />.
        </p>
      </Callout>
      <OtherAddress request={request} />
      <TokenForm
        name={request.agent}
        daysAtMost={props.daysAtMost}
        busy={props.busy}
        error={props.error}
        submitLabel={words.approve}
        cancelLabel={words.notMine}
        onSubmit={props.onApprove}
        onCancel={props.onDeny}
      />
    </div>
  );
}

export interface ConnectWordsProps {
  /** The origin of the console, as a person tells their agent. */
  readonly origin: string;
}

/**
 * What a person says to their agent to connect it: the words to paste into its chat, as they
 * are, with the way to copy them; and the commands for a person who runs them by hand.
 */
export function ConnectWords(props: ConnectWordsProps) {
  const words = useWords().connect.words;
  const quote = words.quote(props.origin);
  return (
    <section className="sc-panel sc-connect" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <p>{words.tellYourAgent}</p>
      <div className="sc-copyable">
        <pre className="sc-code">{quote}</pre>
        <CopyButton text={quote} size="sm" />
      </div>
      <p>{words.doesTheRest}</p>
      <p>{words.byHand}</p>
      <pre className="sc-code">
        npm install -g @skillcdn/console{"\n"}console login --url {props.origin}
        {"\n"}console use {"<project key>"}
      </pre>
    </section>
  );
}
