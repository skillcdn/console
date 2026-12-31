import { type FormEvent, useState } from "react";
import { useWords } from "../i18n/index.js";
import {
  LINK_PROBLEMS,
  type LinkProblem,
  MAX_LINK_CODE,
  MAX_SIGN_IN_TEXT,
  type RestProductSignIn,
  type RestProductSignInLinking,
  type RestProductSignIns,
} from "../product-sign-in.js";
import { runsWithoutMachine } from "./agent-hosting.js";
import { Field } from "./field.js";
import { StepForm, type StepPart, StepParts } from "./step-list.js";
import { Button, Callout, LinkButton, shownName, Time } from "./ui.js";

// The sign-in of its product an agent account at the console works with (ADR-0387), on the
// account's page: linked by whoever supervises it, through the product's own page or as the file
// a machine keeps it in. Once it is linked, all that is shown of it is that it is there.

const isProblem = (word: string): word is LinkProblem =>
  (LINK_PROBLEMS as readonly string[]).includes(word);

/**
 * What signs a product in anew on a machine, in a folder of its own beside the sign-in a person
 * works with there: the variable that names the folder, the command, and the file it leaves.
 */
const ANEW: Readonly<
  Record<string, { readonly variable: string; readonly command: string; readonly file: string }>
> = {
  "codex-cloud": { variable: "CODEX_HOME", command: "codex login", file: "auth.json" },
  "claude-cloud": {
    variable: "CLAUDE_CONFIG_DIR",
    command: "claude auth login",
    file: ".credentials.json",
  },
};

/** The two lines, for a shell and for PowerShell, which keeps a variable that is set and is told to let go of it. */
const anewFor = (driver: string, handle: string) => {
  const its = ANEW[driver];
  if (its === undefined) {
    return undefined;
  }
  const { variable, command } = its;
  const folder = `~/${command.split(" ")[0]}-${handle}`;
  return {
    shell: `mkdir -p ${folder} && ${variable}=${folder} ${command}`,
    powershell: `$env:${variable} = (mkdir -Force ${folder}).FullName; ${command}; $env:${variable} = $null`,
    file: `${folder}/${its.file}`,
  };
};

export interface ProductSignInPanelProps {
  /** The account's handle, which the folder of a sign-in made for it is named by. */
  readonly handle: string;
  readonly signIns: RestProductSignIns;
  /** The product the account's settings name, whose sign-in it works with. */
  readonly driver: string;
  /** Whether the reader may link one: whoever supervises the account, while something runs accounts at the console. */
  readonly links: boolean;
  /** Whether the reader may take one away, or stop one that is being linked: whoever supervises the account, wherever it runs. */
  readonly unlinks: boolean;
  readonly busy?: boolean | undefined;
  readonly onBegin: (driver: string) => void;
  /** Hands over the code the product's page gave; answers whether it was taken. */
  readonly onCode: (code: string) => Promise<boolean>;
  readonly onStop: () => void;
  /** Links the file a machine keeps the sign-in in; answers whether it was taken. */
  readonly onFile: (driver: string, text: string) => Promise<boolean>;
  readonly onUnlink: (driver: string) => void;
}

/** A linked sign-in, in a line: whose hand linked it and until when it is good, or why it is not used. */
function LinkedLine(props: { readonly signIn: RestProductSignIn }) {
  const all = useWords();
  const words = all.agents.page.settings.signIn;
  const { signIn } = props;
  const by = shownName(signIn.linkedBy, all.people.removed);
  return (
    <span>
      {words.linked(by)} <Time iso={signIn.linkedAt} precision="day" />
      {signIn.standing === "good" && signIn.endsAt !== null && (
        <>
          {" · "}
          {words.until} <Time iso={signIn.endsAt} precision="day" />
        </>
      )}
    </span>
  );
}

/** What a person does at the product's page, while it waits for them. */
function LinkingSteps(props: {
  readonly linking: RestProductSignInLinking;
  /** Whether the reader may stop it. */
  readonly stops: boolean;
  readonly busy: boolean;
  readonly onCode: ProductSignInPanelProps["onCode"];
  readonly onStop: () => void;
}) {
  const all = useWords();
  const words = all.agents.page.settings.signIn;
  const { linking, busy } = props;
  const [code, setCode] = useState("");
  const stop = props.stops && (
    <Button variant="ghost" size="sm" disabled={busy} onClick={props.onStop}>
      {words.stop}
    </Button>
  );
  if (!linking.yours) {
    return (
      <p>
        {words.another(shownName(linking.startedBy, all.people.removed))} {stop}
      </p>
    );
  }
  if (linking.link === null || linking.state === "sent") {
    return (
      <p role="status">
        {linking.state === "sent" ? words.sent : words.asked} {stop}
      </p>
    );
  }
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim() !== "" && !busy) {
      void props.onCode(code.trim()).then((taken) => {
        if (taken) {
          setCode("");
        }
      });
    }
  };
  const at = new URL(linking.link).host;
  const parts: StepPart[] = [
    {
      key: "open",
      title: words.open,
      at,
      body: (
        <>
          <div>
            <LinkButton href={linking.link} away>
              {words.openPage}
            </LinkButton>
          </div>
          <p className="sc-note">{words.yoursAlone}</p>
        </>
      ),
    },
  ];
  if (linking.code !== null) {
    parts.push({
      key: "type",
      title: words.type,
      at,
      body: <StepForm fields={[{ name: words.code, copy: linking.code }]} />,
    });
  }
  if (linking.takesCode) {
    parts.push({
      key: "bring",
      title: words.bring,
      at: all.agents.page.cloud.place.here,
      body: (
        <form className="sc-agent-invitation" onSubmit={send}>
          <Field
            label={words.bringBack}
            problem={linking.problem === "code" ? words.problems.code : undefined}
          >
            {(field) => (
              <input
                {...field}
                className="sc-input"
                value={code}
                maxLength={MAX_LINK_CODE}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
          <div className="sc-agent-invitation-actions">
            <Button type="submit" disabled={busy || code.trim() === ""}>
              {words.handOver}
            </Button>
          </div>
        </form>
      ),
    });
  }
  return (
    <>
      <Callout tone="warning">
        <strong>{words.begunByYou}</strong>
      </Callout>
      <StepParts parts={parts} />
      <p className="sc-note">
        {words.goodUntil} <Time iso={linking.endsAt} precision="clock" /> {stop}
      </p>
    </>
  );
}

/** The file a machine keeps the sign-in in, pasted or chosen, sent once and shown nowhere after. */
function SignInFile(props: {
  readonly driver: string;
  readonly handle: string;
  readonly busy: boolean;
  readonly onFile: ProductSignInPanelProps["onFile"];
}) {
  const { page } = useWords().agents;
  const words = page.settings.signIn;
  const { driver, busy } = props;
  const [text, setText] = useState("");
  const [tooLarge, setTooLarge] = useState(false);
  const systems: Readonly<Record<string, string>> = words.anew;
  const anew = anewFor(driver, props.handle);
  const choose = async (file: File | undefined): Promise<void> => {
    if (file === undefined) {
      return;
    }
    const over = file.size > MAX_SIGN_IN_TEXT;
    setTooLarge(over);
    setText(over ? "" : await file.text().catch(() => ""));
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() !== "" && !busy) {
      void props.onFile(driver, text).then((taken) => {
        if (taken) {
          setText("");
        }
      });
    }
  };
  const bring = (
    <>
      {anew !== undefined && <StepForm fields={[{ name: words.fileAt, copy: anew.file }]} />}
      <form className="sc-agent-invitation" onSubmit={send}>
        <Field
          label={words.paste}
          problem={tooLarge ? words.tooLarge : undefined}
          hint={anew === undefined ? undefined : words.after}
        >
          {(field) => (
            <textarea
              {...field}
              className="sc-input"
              rows={4}
              value={text}
              maxLength={MAX_SIGN_IN_TEXT}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
        <div className="sc-agent-invitation-actions">
          <Button type="submit" disabled={busy || text.trim() === ""}>
            {words.link}
          </Button>
          <label className="sc-button sc-button-ghost sc-button-sm sc-file-choice">
            {words.choose}
            <input
              className="sc-file-input"
              type="file"
              disabled={busy}
              onChange={(event) => {
                void choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
        </div>
      </form>
    </>
  );
  return (
    <details>
      <summary className="sc-agent-hand-over-fold sc-note">{words.file}</summary>
      <StepParts
        parts={[
          ...(anew === undefined
            ? []
            : [
                {
                  key: "run",
                  title: words.run,
                  at: words.machine,
                  body: (
                    <>
                      <StepForm
                        fields={[
                          { name: systems[driver] ?? "", copy: anew.shell },
                          { name: words.windows, copy: anew.powershell },
                        ]}
                      />
                      <p className="sc-note">
                        {words.alone} {driver === "claude-cloud" && words.keychain}
                      </p>
                    </>
                  ),
                },
              ]),
          { key: "bring", title: words.bringFile, at: page.cloud.place.here, body: bring },
        ]}
      />
    </details>
  );
}

export function ProductSignInPanel(props: ProductSignInPanelProps) {
  const all = useWords();
  const words = all.agents.page.settings.signIn;
  const products: Readonly<Record<string, string>> = all.agents.page.settings.runs.drivers;
  const { signIns, driver, links } = props;
  const busy = props.busy === true;
  const { linking } = signIns;
  const mine = signIns.items.find((item) => item.driver === driver);
  // Why the last one came to nothing, of this product alone: said of another, once the account's
  // settings name a new one, it would be no word of the one that is offered here.
  const failed =
    linking?.state === "failed" && linking.driver === driver ? linking.problem : undefined;
  const under = linking !== null && linking.state !== "failed" ? linking : undefined;
  // The console has no command of the product to run, which every call of the account needs: a
  // sign-in brought as a file would be linked, and the account would not run all the same.
  const commandless = failed === "volume" || failed === "platform" || failed === "changed";
  return (
    <div className="sc-agent-invitation">
      {signIns.items.length > 0 && (
        <dl
          className="sc-person-facts sc-agent-runner-facts sc-agent-held"
          aria-label={words.title}
        >
          {signIns.items.map((item) => (
            <div key={item.driver} className="sc-person-fact">
              <dt>{products[item.driver] ?? item.driver}</dt>
              <dd>
                <LinkedLine signIn={item} />
                {props.unlinks && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => props.onUnlink(item.driver)}
                  >
                    {words.unlink}
                  </Button>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {mine === undefined ? (
        links && runsWithoutMachine(driver) && under === undefined && <p>{words.none}</p>
      ) : mine.standing === "out" ? (
        <Callout tone="danger">{words.out}</Callout>
      ) : mine.standing === "left" ? (
        <Callout tone="danger">{words.left}</Callout>
      ) : null}
      {failed !== undefined && (
        <Callout tone="danger">
          {words.problems[failed !== null && isProblem(failed) ? failed : "refused"]}
        </Callout>
      )}
      {under !== undefined && (
        <LinkingSteps
          key={under.driver}
          linking={under}
          stops={props.unlinks}
          busy={busy}
          onCode={props.onCode}
          onStop={props.onStop}
        />
      )}
      {links && under === undefined && runsWithoutMachine(driver) && (
        <>
          <div className="sc-agent-invitation-actions">
            <Button
              variant={mine?.standing === "good" ? "secondary" : "primary"}
              disabled={busy}
              onClick={() => props.onBegin(driver)}
            >
              {mine === undefined ? words.begin : words.again}
            </Button>
          </div>
          {!commandless && (
            <SignInFile
              key={driver}
              driver={driver}
              handle={props.handle}
              busy={busy}
              onFile={props.onFile}
            />
          )}
          <p className="sc-field-hint">{words.kept}</p>
        </>
      )}
    </div>
  );
}
