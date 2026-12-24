// The web bundle: the page and the widget, in a frame the console serves. It speaks to the console
// through the bridge alone, and renders every word a person wrote as text, never as HTML.
import { connect, type PluginFrame, type PluginRecord } from "@skillcdn/console/plugin/web";

interface Greeting {
  readonly to: string;
  readonly text: string;
  /** The greeter, by their id; none where the console itself greeted. */
  readonly personId?: string;
}

/** A greeting as the query `latest` answers it: with who greeted, by their name as it is now. */
type Shown = PluginRecord<Greeting> & { readonly by: string };

const PREFIX = "pl-__key__-";

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = `${PREFIX}${className}`;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

async function latestGreetings(frame: PluginFrame, limit: number): Promise<readonly Shown[]> {
  return (await frame.query("latest", { limit })) as readonly Shown[];
}

/**
 * Reads again when someone else was greeted, by a person or an agent: the command `greet` emits
 * `greeted`, and a plugin's own events reach every frame of it. The other kinds, `records` and
 * `command`, come from a board project, which this plugin has none of.
 */
function onGreeted(frame: PluginFrame, refresh: () => Promise<void>): void {
  frame.onEvent(["plugin"], () => {
    void refresh();
  });
}

function greetingItem(record: Shown): HTMLLIElement {
  const item = element("li", "greeting");
  item.append(element("span", "text", record.data.text), element("span", "by", `by ${record.by}`));
  return item;
}

async function renderPage(root: HTMLElement, frame: PluginFrame): Promise<void> {
  const page = element("div", "page");
  const form = element("form", "form");
  const input = document.createElement("input");
  input.className = "sc-input";
  input.placeholder = "Who to greet";
  input.maxLength = 80;
  input.required = true;
  const button = document.createElement("button");
  button.className = "sc-button";
  button.type = "submit";
  button.textContent = "Greet";
  form.append(input, button);
  const list = element("ul", "list");
  const status = element("p", "empty");
  page.append(form, list, status);
  root.replaceChildren(page);

  const refresh = async () => {
    const records = await latestGreetings(frame, 20);
    list.replaceChildren(...records.map(greetingItem));
    status.textContent = records.length === 0 ? "Nobody has been greeted yet." : "";
    status.className = `${PREFIX}empty`;
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    button.disabled = true;
    frame
      .command("greet", { to: input.value.trim() })
      .then(() => {
        input.value = "";
        return refresh();
      })
      .catch((error: unknown) => {
        status.textContent = error instanceof Error ? error.message : "The greeting was refused.";
        status.className = `${PREFIX}error`;
      })
      .finally(() => {
        button.disabled = false;
      });
  });
  onGreeted(frame, refresh);
  frame.setTitle("Greetings");
  await refresh();
}

async function renderWidget(root: HTMLElement, frame: PluginFrame): Promise<void> {
  const widget = element("div", "widget");
  root.replaceChildren(widget);
  const refresh = async () => {
    const [record] = await latestGreetings(frame, 1);
    widget.replaceChildren(
      record === undefined
        ? element("p", "empty", "Nobody has been greeted yet.")
        : element("p", "text", record.data.text),
    );
  };
  onGreeted(frame, refresh);
  await refresh();
}

const root = document.getElementById("root");
if (root !== null) {
  const frame = await connect();
  if (frame.context.widget !== undefined) {
    await renderWidget(root, frame);
  } else {
    await renderPage(root, frame);
  }
}
