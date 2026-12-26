// The emoji of an agent account's status (ADR-0170). `runner.json` and one messenger name an
// emoji between colons, and another shows none but a character among the words: this is the
// character of each name an agent's status is likely to be shown with.

/** The emoji of each state where the desk names none, by its name. */
export const STATUS_EMOJI = {
  thinking: ":thought_balloon:",
  working: ":hammer_and_wrench:",
  limited: ":low_battery:",
} as const;

const DRAWN: Readonly<Record<string, string>> = {
  alarm_clock: "⏰",
  battery: "🔋",
  bed: "🛏️",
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
  gear: "⚙️",
  hammer: "🔨",
  hammer_and_wrench: "🛠️",
  headphones: "🎧",
  hourglass: "⌛",
  hourglass_flowing_sand: "⏳",
  keyboard: "⌨️",
  large_green_circle: "🟢",
  large_orange_circle: "🟠",
  large_yellow_circle: "🟡",
  low_battery: "🪫",
  mag: "🔍",
  memo: "📝",
  no_entry: "⛔",
  octagonal_sign: "🛑",
  palm_tree: "🌴",
  pencil2: "✏️",
  red_circle: "🔴",
  robot_face: "🤖",
  rocket: "🚀",
  sleeping: "😴",
  snail: "🐌",
  sparkles: "✨",
  speech_balloon: "💬",
  stopwatch: "⏱️",
  tea: "🍵",
  test_tube: "🧪",
  thinking_face: "🤔",
  thought_balloon: "💭",
  turtle: "🐢",
  wrench: "🔧",
  writing_hand: "✍️",
  zap: "⚡",
  zzz: "💤",
};

/** The character of an emoji named between colons, or nothing for a name that is not known here. */
export const drawnEmoji = (name: string): string | undefined => {
  const word = name.slice(1, -1);
  return Object.hasOwn(DRAWN, word) ? DRAWN[word] : undefined;
};
