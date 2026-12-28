import type { RestError } from "@skillcdn/console/api";
import type { RefusalCode } from "../refusals.js";
import type { Problem } from "./problem.js";

/** What the console refuses with: the code, and the words, or the whole of what is wrong with what was sent. */
export function errorBody(code: RefusalCode, said: string | Problem): RestError {
  const { message, character } = typeof said === "string" ? { message: said } : said;
  return { error: { code, message, ...(character === undefined ? {} : { character }) } };
}
