import { describe, expect, it } from "vitest";
import { en } from "./i18n/en.js";
import { KOREAN } from "./i18n/index.js";
import type { RestPluginReason } from "./plugin/rest-schemas.js";
import { wordsForPluginProblems } from "./plugin-reason.js";

const ko = KOREAN.messages;
const SINCE = "2026-11-10T02:18:00Z";
const on = (instant: string) => `<${instant}>`;

/** Every reason there is, with what it says in both languages. */
const REASONS: [RestPluginReason, string, string][] = [
  [
    { why: "console", range: ">=0.8 <0.9", version: "0.9.0" },
    "This version is for consoles >=0.8 <0.9, and this one is 0.9.0. It needs a new version made for this console.",
    "콘솔 >=0.8 <0.9에 맞춘 버전인데, 이 콘솔은 0.9.0입니다. 이 콘솔의 버전에 맞는 새 버전이 필요합니다.",
  ],
  [{ why: "plugin_api" }, en.plugins.reasons.pluginApi, ko.plugins.reasons.pluginApi],
  [{ why: "package" }, en.plugins.reasons.package, ko.plugins.reasons.package],
  [{ why: "not_installed" }, en.plugins.reasons.notInstalled, ko.plugins.reasons.notInstalled],
  [
    { why: "same_key", other: "@team/leave" },
    "Another package, @team/leave, has the same key. Ask whoever runs the console to keep one of the two.",
    "키가 같은 패키지(@team/leave)가 또 있습니다. 콘솔 운영자에게 둘 중 하나만 남겨 달라고 하세요.",
  ],
  [
    { why: "requires_missing", other: "crm" },
    "It needs the plugin crm, which is not installed. Ask whoever runs the console to install it.",
    "함께 필요한 플러그인 crm이 설치되어 있지 않습니다. 콘솔 운영자에게 설치해 달라고 하세요.",
  ],
  [
    { why: "requires_failed", other: "crm" },
    "It needs the plugin crm, which cannot run. See to that one first.",
    "함께 필요한 플러그인 crm이 실행되지 않습니다. 그 플러그인의 문제를 먼저 해결하세요.",
  ],
  [{ why: "load" }, en.plugins.reasons.load, ko.plugins.reasons.load],
  [{ why: "load_time" }, en.plugins.reasons.loadTime, ko.plugins.reasons.loadTime],
  [{ why: "load_memory" }, en.plugins.reasons.loadMemory, ko.plugins.reasons.loadMemory],
  [{ why: "host" }, en.plugins.reasons.host, ko.plugins.reasons.host],
  [{ why: "schema" }, en.plugins.reasons.schema, ko.plugins.reasons.schema],
  [{ why: "schema_waits" }, en.plugins.reasons.schemaWaits, ko.plugins.reasons.schemaWaits],
  [
    { why: "consent", capabilities: ["people:read"] },
    en.plugins.reasons.consent,
    ko.plugins.reasons.consent,
  ],
  [
    { why: "records_behind" },
    "Its data was not brought to this version. Ask whoever runs the console to run the update again.",
    "플러그인의 데이터가 아직 이 버전에 맞게 바뀌지 않았습니다. 콘솔 운영자에게 업데이트를 다시 실행해 달라고 하세요.",
  ],
  [
    { why: "job_failing", job: "match", since: SINCE },
    `Its job match has failed since <${SINCE}>. “What happened” in the plugin's settings says why.`,
    `예약 실행 match가 <${SINCE}>부터 계속 실패하고 있습니다. 이유는 플러그인 설정의 ‘일어난 일’에 있습니다.`,
  ],
  [
    { why: "job_failing", job: "match", since: SINCE, project: "ops" },
    `Its job match has failed since <${SINCE}>. The members of the project ops and administrators can see why.`,
    `예약 실행 match가 <${SINCE}>부터 계속 실패하고 있습니다. 이유는 프로젝트 ops의 멤버와 관리자가 볼 수 있습니다.`,
  ],
];

describe("a plugin's problems in a reader's words", () => {
  it.each(REASONS)("says %j", (reason, english, korean) => {
    const plugin = { problems: ["for programs"], reasons: [reason] };
    expect(wordsForPluginProblems(plugin, en, on)).toEqual([{ says: english, said: [] }]);
    expect(wordsForPluginProblems(plugin, ko, on)).toEqual([{ says: korean, said: [] }]);
  });

  it("says a problem once however often it was found, with what was said of each as it was said", () => {
    expect(
      wordsForPluginProblems(
        {
          problems: ["a", "b", "c"],
          reasons: [
            { why: "package", detail: "web leads out of the package" },
            { why: "package", detail: "key: is reserved" },
            { why: "load", said: "Error: no such file" },
          ],
        },
        ko,
        on,
      ),
    ).toEqual([
      {
        says: ko.plugins.reasons.package,
        said: ["자세한 내용: web leads out of the package", "자세한 내용: key: is reserved"],
      },
      { says: ko.plugins.reasons.load, said: ["플러그인이 남긴 말: Error: no such file"] },
    ]);
  });

  it("leaves a problem of a console newer or older than the page in the console's own words", () => {
    const problems = ["the plugin sleeps"];
    const asSaid = [{ says: "the plugin sleeps", said: [] }];
    expect(wordsForPluginProblems({ problems }, ko, on)).toEqual(asSaid);
    expect(
      wordsForPluginProblems({ problems, reasons: [{ why: "asleep", said: "zz" }] }, ko, on),
    ).toEqual(asSaid);
    expect(wordsForPluginProblems({ problems: [], reasons: [] }, ko, on)).toEqual([]);
  });
});
