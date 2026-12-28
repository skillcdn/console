// The emoji of an agent account's status (ADR-0170). `runner.json` and one messenger name an
// emoji between colons, and another shows none but a character among the words: this is the
// character of each name an agent's status is likely to be shown with. Where a sign is an emoji
// only with its selector after it, the selector is written as its escape: a reader does not see
// the character itself, and `pnpm check:text` refuses it.

/** The emoji of each state where the desk names none, by its name. */
export const STATUS_EMOJI = {
  thinking: ":thought_balloon:",
  working: ":hammer_and_wrench:",
  limited: ":low_battery:",
} as const;

const DRAWN: Readonly<Record<string, string>> = {
  alarm_clock: "⏰",
  battery: "🔋",
  bed: "🛏\ufe0f",
  book: "📖",
  books: "📚",
  brain: "🧠",
  bulb: "💡",
  calendar: "📆",
  coffee: "☕",
  computer: "💻",
  construction: "🚧",
  crescent_moon: "🌙",
  dart: "🎯",
  electric_plug: "🔌",
  eyes: "👀",
  fire: "🔥",
  gear: "⚙\ufe0f",
  hammer: "🔨",
  hammer_and_wrench: "🛠\ufe0f",
  headphones: "🎧",
  hourglass: "⌛",
  hourglass_flowing_sand: "⏳",
  keyboard: "⌨\ufe0f",
  large_green_circle: "🟢",
  large_orange_circle: "🟠",
  large_yellow_circle: "🟡",
  low_battery: "🪫",
  mag: "🔍",
  memo: "📝",
  no_entry: "⛔",
  octagonal_sign: "🛑",
  palm_tree: "🌴",
  pencil2: "✏\ufe0f",
  red_circle: "🔴",
  robot_face: "🤖",
  rocket: "🚀",
  sleeping: "😴",
  snail: "🐌",
  sparkles: "✨",
  speech_balloon: "💬",
  stopwatch: "⏱\ufe0f",
  tea: "🍵",
  test_tube: "🧪",
  thinking_face: "🤔",
  thought_balloon: "💭",
  turtle: "🐢",
  wrench: "🔧",
  writing_hand: "✍\ufe0f",
  zap: "⚡",
  zzz: "💤",
};

/** The character of an emoji named between colons, or nothing for a name that is not known here. */
export const drawnEmoji = (name: string): string | undefined => {
  const word = name.slice(1, -1);
  return Object.hasOwn(DRAWN, word) ? DRAWN[word] : undefined;
};
