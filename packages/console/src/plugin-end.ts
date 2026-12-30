import type { Messages } from "./i18n/en.js";
import type { RestPluginEnd } from "./schemas.js";

/** Why a plugin was ended, in the pack's words; nothing for a reason of a console newer than this page. */
export function wordsForPluginEnd(end: RestPluginEnd, pack: Messages): string | undefined {
  const { memory, time, stray, itself } = pack.common.pluginEnd;
  switch (end.why) {
    case "memory":
      return memory(end.memoryMb);
    case "time":
      return time(end.seconds);
    case "stray":
      return stray(end.seconds);
    case "itself":
      return itself;
    default:
      return undefined;
  }
}
