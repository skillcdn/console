import { useLayoutEffect, useRef, useState } from "react";
import type { RestPlugin, RestPluginFirstStep } from "../api.js";
import { useWords } from "../i18n/index.js";
import { isIconName } from "../icons/index.js";
import { Icon } from "./icon.js";
import { Button, cx, LinkButton } from "./ui.js";

// The first steps of the plugins (ADR-0337), over the tiles of the front page: what the reader
// does once before a plugin is of use to them, each with the way to it and the way to close it
// for good. Which they still have to do is the console's to say; what it is, the plugin's
// manifest. Takes its data as props and nothing from the network.

/** A first step the reader has to do, with the plugin it is of and the page it is done on. */
export interface FirstStepToDo {
  readonly plugin: RestPlugin;
  readonly step: RestPluginFirstStep;
  readonly page: string;
}

/**
 * The first steps the plugins have for the reader, in the plugins' order: those done on a page.
 * One done by a command alone is an agent account's, which is told the command and reads no page.
 */
export function firstStepsToDo(plugins: readonly RestPlugin[]): readonly FirstStepToDo[] {
  return plugins.flatMap((plugin) =>
    plugin.state !== "enabled"
      ? []
      : (plugin.firstSteps ?? []).flatMap((step) =>
          step.page === null ? [] : [{ plugin, step, page: step.page }],
        ),
  );
}

export interface FirstStepsProps {
  readonly steps: readonly FirstStepToDo[];
  /** Where a step is done: the plugin's page. */
  readonly href: (step: FirstStepToDo) => string;
  /** A text of a manifest in the reader's language. */
  readonly nameOf: (texts: Readonly<Record<string, string>>) => string;
  readonly busy?: boolean | undefined;
  /** Closes a step for good, which the reader is not shown again, and answers whether it did. */
  readonly onClose: (step: FirstStepToDo) => Promise<boolean>;
}

const keyOf = ({ plugin, step }: FirstStepToDo): string => `${plugin.key}/${step.key}`;

/** What a step is known by at a glance: the picture its plugin ships, and an icon of the pack where there is none or it does not come. */
function FirstStepMark(props: { readonly step: RestPluginFirstStep }) {
  const { glyph, image } = props.step;
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const pictured = image !== null && failed !== image;
  return (
    <span
      className={cx("sc-mark sc-mark-lg sc-category-blue", pictured && "sc-mark-pictured")}
      aria-hidden="true"
    >
      {pictured ? (
        <img className="sc-mark-image" src={image} alt="" onError={() => setFailed(image)} />
      ) : (
        <Icon name={isIconName(glyph) ? glyph : "plugin"} size="lg" />
      )}
    </span>
  );
}

export function FirstSteps(props: FirstStepsProps) {
  const words = useWords().home.firstSteps;
  const { steps, nameOf } = props;
  const list = useRef<HTMLUListElement>(null);
  // The step being closed, and where it stood: its row goes with the button that was pressed, and
  // the focus is put on the next one's, or on the page's first control where none is left.
  const closing = useRef<{ readonly key: string; readonly at: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const closed = closing.current;
    if (closed === undefined || steps.some((one) => keyOf(one) === closed.key)) {
      return;
    }
    closing.current = undefined;
    if (document.activeElement !== null && document.activeElement !== document.body) {
      // Whoever closed it is somewhere else by now.
      return;
    }
    const rows = list.current?.querySelectorAll<HTMLElement>("[data-close]");
    const next = rows?.[closed.at] ?? rows?.[rows.length - 1];
    (next ?? document.querySelector<HTMLElement>("main :is(button, a[href])"))?.focus();
  }, [steps]);
  if (steps.length === 0) {
    return null;
  }
  return (
    <ul className="sc-first-steps" aria-label={words.list} ref={list}>
      {steps.map((one, at) => {
        const { step } = one;
        const name = nameOf(step.name);
        return (
          <li key={keyOf(one)} className="sc-panel sc-panel-small sc-first-step">
            <FirstStepMark step={step} />
            <div className="sc-first-step-what">
              <p className="sc-first-step-name sc-name">{name}</p>
              <p className="sc-first-step-about sc-note">{nameOf(step.description)}</p>
            </div>
            <div className="sc-first-step-actions">
              <Button
                size="sm"
                variant="ghost"
                disabled={props.busy}
                aria-label={words.closeNamed(name)}
                data-close=""
                onClick={() => {
                  closing.current = { key: keyOf(one), at };
                  void props.onClose(one).then((closed) => {
                    if (!closed) {
                      closing.current = undefined;
                    }
                  });
                }}
              >
                {words.close}
              </Button>
              <LinkButton href={props.href(one)} variant="primary">
                {step.action === null ? words.action : nameOf(step.action)}
              </LinkButton>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
