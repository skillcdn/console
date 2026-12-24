import { describe, expect, it } from "vitest";
import { type RestTranscriptEvent, RUNNER_LINES, type RunnerLine } from "../api.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { runnerLine } from "./runner-line.js";
import { formatInstant } from "./ui.js";

type Data = RestTranscriptEvent["data"];

const AT = "2026-12-24T03:00:00.000Z";
const said = (iso: string, tag: string) => formatInstant(iso, tag);
const line = (data: Data, text = "What the record says in English.") => ({ data, text });

/** Every line a runner writes, with the facts it writes beside it and a part of what a Korean page says of it. */
const WRITTEN: Readonly<Record<RunnerLine, readonly (readonly [Data, string])[]>> = {
  not_started: [
    [{ missing: true, command: "claude" }, "명령(claude)을 찾을 수 없습니다"],
    [{ missing: true }, "명령을 찾을 수 없습니다"],
    [{}, "제품을 시작하지 못했습니다."],
  ],
  no_session: [[{}, "세션을 열지 못했습니다"]],
  not_signed_in: [[{}, "로그인되어 있지 않습니다"]],
  started: [
    [{ model: "opus", version: "2.1.0", mode: "auto" }, "제품이 시작되었습니다."],
    [{ mode: "default", asked: "auto" }, "지정된 auto 대신 default로 시작되었습니다"],
    [{ mode: "never", sandbox: "read-only", asked: "none" }, "none 대신 read-only로"],
  ],
  goes_on: [[{ model: "sonnet" }, "이어 갑니다"]],
  conversation_anew: [[{}, "새 대화를 시작합니다"]],
  compacted: [
    [{ compacted: true }, "대화를 압축했습니다."],
    [{ compacted: true, before: 182000 }, "182,000토큰"],
  ],
  not_compacted: [[{}, "압축하지 못했습니다"]],
  asking_again: [[{ attempt: 2 }, "다시 요청하고 있습니다"]],
  model_refused: [[{}, "거부했습니다"]],
  turn_refused: [[{}, "턴을 거절했습니다"]],
  turn_failed: [[{ subtype: "error_during_execution" }, "오류로 턴이"]],
  process_ended: [[{ exit: "code 1" }, "끝났습니다(code 1)"]],
  turn_stopped: [[{}, "턴이 멈췄습니다."]],
  turn_stopped_for_message: [[{}, "새로 온 말을"]],
  turn_without_leave: [[{}, "거절되어"]],
  turn_at_length: [[{}, "쓸 수 있는 양"]],
  turn_at_requests: [[{}, "한 턴에 할 수 있는 요청"]],
  subagent_over: [
    [{ parent: "t1", subagent: "Explore", over: "completed" }, "일을 마쳤습니다"],
    [{ parent: "t1", over: "failed" }, "실패했습니다"],
    [{ parent: "t1", over: "stopped" }, "중단되었습니다"],
  ],
  subagent_again: [[{ parent: "t1" }, "다시 시작되었습니다"]],
  no_browser: [
    [{ install: "npm install -g some-browser" }, "실행: npm install -g some-browser"],
    [{}, "브라우저를 쓸 수 없습니다."],
  ],
  other_browser_off: [[{ servers: "browser, other" }, "껐습니다: browser, other."]],
  own_mode: [[{ asked: "auto" }, "지정된 모드(auto)"]],
  leave_allowed: [[{ tool: "Bash", answer: "allowed" }, "허용했습니다"]],
  leave_denied: [[{ tool: "Bash", answer: "denied" }, "거절되었습니다"]],
  leave_unanswered: [[{ tool: "edit", answer: "cancelled" }, "답하지 못했습니다"]],
  session_ended: [[{ ended: "restarted" }, "세션이 끝났습니다: 다시 시작됨."]],
  waits_for_subagents: [[{ for: "update", agents: 2, minutes: 60 }, "2개를 최대 60분"]],
  waited_for_subagents: [[{ for: "reset", agents: 1, minutes: 60 }, "세션을 끝냅니다"]],
  product_updated: [[{ product: "updated", from: "2.1.0", to: "2.1.3" }, "2.1.0에서 2.1.3으로"]],
  signed_anew: [[{}, "새 시크릿으로"]],
  runner_updated: [[{ from: "0.8.0", to: "0.8.1" }, "0.8.0에서 0.8.1로"]],
  runner_changed: [[{}, "runner.json이 바뀌어"]],
  woken: [
    [{ woken: "newer", console: "0.8.1" }, "새 버전의 명령(0.8.1)"],
    [{ woken: "product", started: "2.1.0" }, "버전은 2.1.0입니다"],
    [{ woken: "product", started: null }, "최신으로 유지"],
    [{ woken: "sign_in", until: AT }, `로그인은 ${said(AT, "ko")}에 끝납니다`],
  ],
  update_told: [
    [{ update: "told", from: "0.8.0", to: "0.8.1", notes: 2 }, "0.8.0에서 0.8.1로"],
    [{ update: "told", from: null, to: "0.8.1", notes: 0, unread: true }, "명령이 0.8.1로"],
  ],
  usage_near: [
    [{ usage: "5-hour", used: 83, resets: AT }, `83%입니다 (5시간, ${said(AT, "ko")} 초기화)`],
    [{ usage: "weekly", used: null, resets: null }, "한도에 가깝습니다 (주간)"],
  ],
  limit_reached: [
    [{ limit: "reached", until: AT, kept: 1 }, `${said(AT, "ko")}까지`],
    [{ limit: "reached", until: null, kept: 0 }, "잠시 뒤 다시"],
  ],
  limit_back: [[{ limit: "back", since: AT, kept: 3 }, "한도가 풀렸습니다"]],
  cut: [
    [
      { cut: "product", at: AT, exit: "SIGKILL" },
      `${said(AT, "ko")}에 에이전트가 하던 일이 끊겼습니다. 제품의 프로세스가 끝났습니다(SIGKILL).`,
    ],
    [
      { cut: "machine", at: AT, booted: AT },
      `쯤 에이전트가 하던 일이 끊겼습니다. 머신이 ${said(AT, "ko")}에 다시 시작되었습니다.`,
    ],
    [{ cut: "lost", at: AT, times: 2, until: AT }, `2번 연속으로 끊겨, 러너가 ${said(AT, "ko")}`],
    [{ cut: "updated", at: AT, times: 4 }, "더는 스스로 이어 주지 않습니다"],
  ],
  cut_back: [[{ cut: "back", by: "stopped", at: AT }, "다시 맡겼습니다. 러너가 밖에서"]],
  sent_again: [[{ numbers: "#3, #4" }, "#3, #4를 받기 전에"]],
  never_taken: [[{ numbers: "#3" }, "아직 필요하면"]],
  let_go_after_reset: [[{ let_go: "#3" }, "전달하지 못했습니다"]],
  own_reset_stopped: [[{ let_go: "#7" }, "새 대화(#7)"]],
  own_reset_replaced: [[{ let_go: "#7" }, "요청(#7)"]],
  unsent: [[{ let_go: 40 }, "이벤트 40개"]],
  unknown_output: [[{ unknown: "a line of the type news" }, "(a line of the type news)"]],
  version_untried: [[{ untried: true, version: "2.1.9" }, "버전(2.1.9)"]],
  product_changed: [[{ product: "changed", from: "2.1.0", to: "2.1.3" }, "2.1.0으로 되돌리면"]],
};

describe("a line of the runner's own on a session's record (ADR-0012)", () => {
  it.each(RUNNER_LINES)("is said in the reader's language: %s", (name) => {
    for (const [data, korean] of WRITTEN[name]) {
      const event = line({ line: name, ...data });
      expect(runnerLine(event, KOREAN)?.text).toContain(korean);
      const english = runnerLine(event, ENGLISH)?.text;
      expect(english).toMatch(/^[A-Z0-9][^가-힣]*\.?$/);
      expect(english).not.toContain("undefined");
    }
  });

  it("stands with the facts its sentence does not say, and with the product's own words under it", () => {
    const started = runnerLine(line({ line: "started", model: "opus", version: "2.1.0" }), KOREAN);
    expect(
      ["model", "version", "subagent", "line", "asked"].map((name) => started?.shows(name)),
    ).toEqual([true, true, true, false, false]);
    expect(started?.rest).toBe("");
    const failed = runnerLine(
      line(
        { line: "subagent_over", over: "failed" },
        "The sub-agent failed.\nNo such model.\nAgain.",
      ),
      KOREAN,
    );
    expect(failed?.rest).toBe("No such model.\nAgain.");
    expect(failed?.shows("over")).toBe(false);
  });

  it("is left to the record's text where it is none, or lacks what its sentence needs", () => {
    const told: readonly Data[] = [
      {},
      { model: "opus" },
      { line: "some_line_of_a_newer_runner" },
      { line: "constructor" },
      { line: 3 },
      { line: "session_ended" },
      { line: "session_ended", ended: "constructor" },
      { line: "session_ended", ended: 3 },
      { line: "subagent_over", over: "toString" },
      { line: "woken", woken: "someone" },
      { line: "woken", woken: "sign_in", until: "soon" },
      { line: "cut", cut: "machine", at: "yesterday" },
      { line: "cut", cut: "else", at: AT },
      { line: "unsent", let_go: "#4" },
      { line: "runner_updated", from: "0.8.0" },
    ];
    for (const data of told) {
      expect(runnerLine(line(data), KOREAN), JSON.stringify(data)).toBeUndefined();
    }
  });
});
