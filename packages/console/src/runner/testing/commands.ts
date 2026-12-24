import { expect } from "vitest";

/** A command of the console's an account runs, as a sentence names one: by the words its commands begin with, so that prose of the console is none. */
const COMMAND = /\bconsole (?=(?:agent|secret|whoami|help|login|logout|skill|task|doc) )/g;

/** Every text an answer says itself: none of what someone wrote (`words`), nor of the words not sent (`rest`). */
function* saidIn(answer: unknown): Generator<string> {
  if (typeof answer === "string") {
    yield answer;
  } else if (typeof answer === "object" && answer !== null) {
    for (const [key, value] of Object.entries(answer)) {
      if (key !== "words" && key !== "rest") {
        yield* saidIn(value);
      }
    }
  }
}

/** What makes a command of the console one the account runs next, as a source is handed it. */
type Line = (command: string) => string;

/**
 * Asks a wake source to read or to send as the account's own command does, with what makes a
 * command of the console one the account runs next (`line`), and holds the answer to it: every
 * command it names went through that. Where several accounts are signed in on a machine, one
 * that did not ends with a question of whose it is. The tests of a source ask through this
 * whatever they are about, so that it holds of every sentence they bring about.
 */
export async function throughLine<Answer>(
  ask: (line: Line) => Answer,
  line: Line = (command) => command,
): Promise<Awaited<Answer>> {
  const made: string[] = [];
  const answer = await ask((command) => {
    const next = line(command);
    made.push(next);
    return next;
  });
  for (const said of saidIn(answer)) {
    for (const { index } of said.matchAll(COMMAND)) {
      const named = said.slice(index);
      expect(
        made.some((command) => named.startsWith(command)),
        `through no \`line\`: ${named}`,
      ).toBe(true);
    }
  }
  return answer;
}
