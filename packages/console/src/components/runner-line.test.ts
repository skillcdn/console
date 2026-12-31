import { describe, expect, it } from "vitest";
import {
  type RestTranscriptEvent,
  RUNNER_LINES,
  type RunnerLine,
  TRANSCRIPT_KINDS,
} from "../api.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { runnerLine } from "./runner-line.js";
import { formatInstant } from "./ui.js";

type Data = RestTranscriptEvent["data"];

const AT = "2026-12-24T03:00:00.000Z";
const LATER = "2026-12-24T05:30:00.000Z";
const said = (iso: string, tag: string) => formatInstant(iso, tag);
const line = (data: Data, text = "What the record says in English.") => ({
  kind: "status" as const,
  data,
  text,
});

/**
 * Every line a runner writes, with the facts it writes beside it and a part of what a Korean page
 * says of it; and of an English one, where a sentence has two values of a kind: which is which.
 */
const WRITTEN: Readonly<Record<RunnerLine, readonly (readonly [Data, string, string?])[]>> = {
  not_started: [
    [{ missing: true, command: "claude" }, "명령(claude)을 찾을 수 없습니다"],
    [{ missing: true }, "명령을 찾을 수 없습니다"],
    [{ unnamed: true }, "product.command에 적어 주세요"],
    [{}, "제품을 시작하지 못했습니다."],
  ],
  no_session: [
    [{}, "세션을 열지 못했습니다"],
    [{ why: "time" }, "제때 답하지 않아"],
    [{ why: "unnamed" }, "어느 세션인지"],
    [
      { why: "unset" },
      "cloud.session에 넣어 주세요",
      "say its address in the account's settings, as cloud.session",
    ],
    [{ why: "environment" }, "환경 주소를 넣어 주세요", "Bring the environment's address"],
    [{ why: "thread" }, "이 제품의 세션이 아닙니다", "is not this product's"],
    [
      { why: "refused", page: "https://acme.example/environments/e1" },
      "아직 있는지 확인하세요: https://acme.example/environments/e1",
      "It may be gone, or not this account's to use. See whether it is still there: https://acme.example/environments/e1",
    ],
    [
      { why: "protocol", theirs: "2", ours: "1" },
      "(제품 2, 러너 1)",
      "version 2 of the Agent Client Protocol, and the runner version 1.",
    ],
    [
      { why: "old", version: "0.138.2", oldest: "0.139.0" },
      "0.138.2이고, 러너에는 0.139.0 이상이 필요합니다",
      "it is version 0.138.2, and the runner needs 0.139.0 or later",
    ],
    [
      { why: "sandbox", sandbox: "danger-full-access", asked: "read-only" },
      "지정된 샌드박스(read-only)보다 더 많이 허용하는 샌드박스(danger-full-access)로",
      "was to be danger-full-access, which allows more than read-only",
    ],
  ],
  not_signed_in: [[{}, "로그인되어 있지 않습니다"]],
  started: [
    [{ model: "opus", version: "2.1.0", mode: "auto" }, "제품이 시작되었습니다."],
    [
      { mode: "default", asked: "auto" },
      "지정된 권한 모드 auto 대신 default로 시작되었습니다",
      "mode default, and not in auto",
    ],
    [
      { mode: "never", sandbox: "read-only", asked: "none" },
      "샌드박스 none 대신 read-only로",
      "in the sandbox read-only, and not in none",
    ],
    [
      { mode: "never", sandbox: "jail", known: false, asked: "none" },
      "샌드박스 none 대신 러너가 모르는 샌드박스 jail로",
      "does not know, jail, and not in none",
    ],
  ],
  goes_on: [[{ model: "sonnet" }, "이어 갑니다"]],
  conversation_anew: [
    [{}, "이전 대화를 이어 갈 수 없어"],
    [{ keeps: false }, "세션마다 대화를 새로 시작합니다"],
    [
      { by: "environment" },
      "그 환경에서 새 대화를 시작합니다",
      "name another environment: a new conversation begins there",
    ],
  ],
  compacted: [
    [{ compacted: true }, "대화를 압축했습니다."],
    [{ compacted: true, before: 182000 }, "182,000토큰"],
  ],
  not_compacted: [[{}, "압축하지 못했습니다"]],
  asking_again: [[{ attempt: 2 }, "다시 요청하고 있습니다"]],
  model_refused: [[{}, "거부했습니다"]],
  turn_refused: [[{}, "턴을 거절했습니다"]],
  turn_failed: [[{ subtype: "error_during_execution" }, "오류로 턴이"]],
  process_ended: [
    [{ exit: "code 1" }, "끝났습니다(code 1)"],
    [
      { exit: "code 2", server: "codex app-server" },
      "앱 서버(codex app-server)로 답하기 전에 끝났습니다(code 2)",
      "(code 2) before it answered as its app server (codex app-server)",
    ],
  ],
  turn_stopped: [[{}, "턴이 멈췄습니다."]],
  turn_stopped_for_message: [[{}, "새로 온 말을"]],
  turn_without_leave: [[{}, "거절되어"]],
  turn_at_length: [[{}, "쓸 수 있는 양"]],
  turn_at_requests: [[{}, "한 턴에 할 수 있는 요청"]],
  turn_waits: [
    [{}, "그 턴이 끝날 때까지 러너가 다시 시도합니다", "tries again until that turn is over"],
  ],
  turn_goes_on: [
    [{}, "여기서는 멈출 수 없습니다", "nothing here stops one"],
    [{ seen: false }, "여기에 보이지 않습니다", "is missing here"],
  ],
  call_interrupted: [
    [{}, "호출에 담겼던 메시지는 다시 전달됩니다", "what it carried is handed over again"],
  ],
  pictures_refused: [[{}, "그림 없이 다시 전달합니다", "is handed over again without them"]],
  model_kept: [[{ model: "gpt-6-sol" }, "새 대화가 시작되면", "once a new conversation begins"]],
  session_kept: [[{}, "제품 페이지에서 정합니다", "chosen at the product's page, not from here"]],
  session_not_used: [
    [
      { named: "thread-1", session: "thread-2" },
      "대화는 thread-2 세션에서 이어지고 있습니다. 세션을 지정하면",
      "The conversation goes on in thread-2. The agent goes to a session as it is named, once",
    ],
    [
      { named: "thread-1", session: "thread-2", since: "2026-12-28T09:30:00.000Z" },
      "부터 thread-2 세션에서 이어지고 있습니다",
      "The conversation has gone on in thread-2 since",
    ],
  ],
  turn_unheard: [[{}, "더 기다리지 않습니다", "it is waited for no longer"]],
  report_cut: [[{ left: 12 }, "12건 더 있습니다", "no room for 12 more"]],
  report_elsewhere: [[{}, "다른 세션의 턴", "another session of the product's"]],
  subagent_over: [
    [{ parent: "t1", subagent: "Explore", over: "completed" }, "일을 마쳤습니다"],
    [{ parent: "t1", over: "failed" }, "실패했습니다"],
    [{ parent: "t1", over: "stopped" }, "중단되었습니다"],
  ],
  subagent_again: [[{ parent: "t1" }, "다시 시작되었습니다"]],
  no_browser: [
    [
      { install: "npm install -g some-browser", node: "20.19, 22.12" },
      "실행: npm install -g some-browser (Node.js 20.19, 22.12 이상 필요)",
      "npm install -g some-browser, which runs on Node.js 20.19, 22.12 or later",
    ],
    [{ refused: true }, "브라우저 서버를 받지 않아"],
  ],
  other_browser_off: [
    [
      { servers: "browser", remove: "codex mcp remove browser" },
      "있어(browser) 이 세션에서는 껐습니다. 세션은 runner.json의 브라우저를 씁니다. 제품 설정에서 빼려면 실행: codex mcp remove browser.",
      "Take it out (codex mcp remove browser)",
    ],
  ],
  own_mode: [
    [{ asked: "auto" }, "지정된 모드(auto)를 받아들이지"],
    [{ asked: "yolo", offered: false }, "모드(yolo)를 에이전트가 지원하지 않습니다."],
    [
      { asked: "yolo", offered: false, offers: "read-only, full" },
      "모드(yolo)를 에이전트가 지원하지 않습니다. 지원하는 모드: read-only, full",
      "the mode yolo, which runner.json names. The modes it offers: read-only, full.",
    ],
  ],
  leave_allowed: [[{ tool: "Bash", answer: "allowed" }, "허용했습니다"]],
  leave_denied: [[{ tool: "Bash", answer: "denied" }, "거절되었습니다"]],
  leave_unanswered: [[{ tool: "edit", answer: "cancelled" }, "답하지 못했습니다"]],
  session_ended: [[{ ended: "restarted" }, "세션이 끝났습니다: 다시 시작됨."]],
  waits_for_subagents: [
    [
      { for: "update", agents: 2, minutes: 60 },
      "2개를 최대 60분",
      "60 minutes at most, for 2 sub-agents",
    ],
    [
      { for: "settings", agents: 1, minutes: 60 },
      "세션을 끝내기 전에(계정 설정 변경)",
      "to end for a change of the account's settings. The runner waits",
    ],
  ],
  waited_for_subagents: [
    [
      { for: "reset", agents: 3, minutes: 60 },
      "60분이 지나도 서브 에이전트 3개가",
      "After 60 minutes, 3 sub-agents are",
    ],
    [{ for: "reset", agents: 1, minutes: 60 }, "세션을 끝냅니다"],
  ],
  product_updated: [
    [
      { product: "updated", from: "2.1.0", to: "2.1.3" },
      "2.1.0에서 2.1.3으로",
      "from 2.1.0 to 2.1.3",
    ],
  ],
  signed_anew: [[{}, "제품이 로그인에 쓰는 시크릿이"]],
  runner_updated: [[{ from: "0.8.0", to: "0.8.1" }, "0.8.0에서 0.8.1로", "from 0.8.0 to 0.8.1"]],
  runner_changed: [[{}, "runner.json이 바뀌어"]],
  settings_changed: [[{}, "계정 설정이 바뀌어", "The account's settings changed"]],
  woken: [
    [
      { woken: "newer", console: "0.8.1", runs: "0.8.0" },
      "콘솔은 0.8.1, 러너는 0.8.0입니다",
      "the console runs 0.8.1, and the runner runs from 0.8.0",
    ],
    [{ woken: "product", started: "2.1.0" }, "버전은 2.1.0입니다"],
    [{ woken: "product", started: null }, "최신으로 유지"],
    [{ woken: "sign_in", until: AT }, `로그인은 ${said(AT, "ko")}에 끝납니다`],
  ],
  update_told: [
    [
      { update: "told", from: "0.8.0", to: "0.8.1", notes: 2 },
      "러너의 명령 업데이트(0.8.0에서 0.8.1로)에 따라 할 일을, 패키지의",
      "from 0.8.0 to 0.8.1 asks of it",
    ],
    [
      { update: "told", from: null, to: "0.8.1", file: "/home/mira/desk/notes.md" },
      "명령 업데이트(0.8.1로)에 따라 할 일을, 패키지의 변경 기록에 적힌 대로(/home/mira/desk/notes.md)",
      "its command to 0.8.1 asks of it",
    ],
    [
      { update: "told", from: "0.8.0", to: "0.8.1", notes: 0, unread: true },
      "0.8.0에서 0.8.1로 업데이트되었다고",
      "updated from 0.8.0 to 0.8.1, and where",
    ],
    [
      { update: "told", from: null, to: "0.8.1", notes: 0, unread: true },
      "명령이 0.8.1로 업데이트되었다고 러너가 에이전트에게 알렸습니다. 러너가 패키지의 변경 기록을 읽지 못해",
    ],
  ],
  usage_near: [
    [{ usage: "5-hour", used: 83, resets: AT }, `83%입니다 (5시간, ${said(AT, "ko")} 초기화)`],
    [{ usage: "weekly", used: null, resets: null }, "한도에 가깝습니다 (주간)"],
  ],
  limit_reached: [
    [{ limit: "reached", until: AT, kept: 1 }, `${said(AT, "ko")}까지`],
    [
      { limit: "reached", until: null, kept: 0 },
      "한도에 닿았고, 한도가 언제 풀리는지는 제품이 알려 주지 않았습니다.",
    ],
  ],
  limit_met: [[{ limit: "reached" }, "한도에 닿았습니다."]],
  limit_back: [[{ limit: "back", since: AT, kept: 3 }, `${said(AT, "ko")}부터 사용량 한도로`]],
  cut: [
    [
      { cut: "product", at: AT, exit: "SIGKILL" },
      `${said(AT, "ko")}에 에이전트가 하던 일이 끊겼습니다. 제품의 프로세스가 끝났습니다(SIGKILL).`,
    ],
    [
      { cut: "machine", at: AT, booted: LATER },
      `${said(AT, "ko")}쯤 에이전트가 하던 일이 끊겼습니다. 머신이 ${said(LATER, "ko")}에 다시 시작되었습니다.`,
      `about ${said(AT, "en")}. The machine started again at ${said(LATER, "en")}.`,
    ],
    [
      { cut: "lost", at: AT, times: 2, until: LATER },
      `2번 연속으로 끊겨, 러너가 ${said(LATER, "ko")} 이후에 이어 줍니다.`,
      `2 cuts in a row: the runner brings the agent back after ${said(LATER, "en")}.`,
    ],
    [
      { cut: "updated", at: AT, times: 4 },
      "더는 스스로 이어 주지 않습니다",
      "4 cuts in a row: the runner no longer brings the agent back by itself.",
    ],
    [
      { cut: "changed", at: AT },
      "runner.json이나 계정 설정이 바뀌어 러너가 끝났습니다.",
      "for a change of runner.json or of the account's settings.",
    ],
  ],
  cut_back: [[{ cut: "back", by: "stopped", at: AT }, "다시 맡겼습니다. 러너가 밖에서"]],
  sent_again: [[{ numbers: "#3, #4" }, "#3, #4를 받기 전에"]],
  never_taken: [[{ numbers: "#3" }, "아직 필요하면"]],
  outcome_unknown: [
    [{}, "러너의 말을 받았는지 알 수 없습니다", "what its runner told it is not known"],
    [
      { numbers: "#3, #4" },
      "#3, #4를 받았는지 알 수 없습니다",
      "Whether the agent took #3, #4 is not known",
    ],
    [
      { numbers: "#3-#61", older: 12 },
      "더 오래된 신호 12개는",
      "12 older signals in doubt are named to the agent no more",
    ],
  ],
  let_go_after_reset: [[{ let_go: "#3" }, "전달하지 못했습니다"]],
  own_reset_stopped: [[{ let_go: "#7" }, "새 대화(#7)"]],
  own_reset_replaced: [
    [
      { let_go: "#7", stands: "#9" },
      "다시 요청해(#9), 앞서 한 요청(#7)",
      "again (#9), which stands for the one before (#7)",
    ],
  ],
  unsent: [[{ let_go: 40 }, "이벤트 40개"]],
  plan: [[{}, "에이전트의 계획"]],
  unknown_output: [
    [
      { unknown: "a line", type: "news", version: "2.1.9", newest: "2.1.0" },
      "종류(news)의 줄을 제품이 보내, 여기에 빠진 것이 있을 수 있습니다. 러너가 아직 확인하지 않은 버전(2.1.9)",
      "the kind news that the runner does not read, so something may be missing here. The runner was not tried with the product's version 2.1.9 (the newest it was tried with is 2.1.0)",
    ],
    [{ unknown: "a line", version: "2.1.9", newest: "2.1.0" }, "(확인한 최신 버전: 2.1.0)"],
  ],
  version_untried: [
    [
      { untried: true, version: "2.1.9", newest: "2.1.0" },
      "버전(2.1.9)입니다(확인한 최신 버전: 2.1.0)",
      "with 2.1.9 (the newest it was tried with is 2.1.0)",
    ],
    [{ untried: true, version: "2.1.9", newest: "2.1.0", unread: 1 }, "읽지 못하는 내용도"],
    [
      { untried: true, version: "2.1.9", newest: "2.1.0", unread: 2, types: "news, poll" },
      "읽지 못하는 내용(news, poll)도",
    ],
  ],
  product_changed: [
    [
      { product: "changed", from: "2.1.0", to: "2.1.3" },
      "2.1.0에서 2.1.3으로 바뀌었습니다. 2.1.0으로 되돌리면",
      "from 2.1.0 to 2.1.3 since it last did. Going back to 2.1.0",
    ],
  ],
};

describe("a line of the runner's own on a session's record (ADR-0012)", () => {
  it.each(RUNNER_LINES)("is said in the reader's language: %s", (name) => {
    for (const [data, korean, told = ""] of WRITTEN[name]) {
      const event = line({ line: name, ...data });
      expect(runnerLine(event, KOREAN)?.text).toContain(korean);
      const english = runnerLine(event, ENGLISH)?.text;
      expect(english).toMatch(/^[A-Z0-9][^가-힣]*\.?$/);
      expect(english).not.toContain("undefined");
      expect(english).toContain(told);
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
    // Which attempt it is, and what kind of failure the product calls it, no sentence says.
    const shown = (data: Data, fact: string) => runnerLine(line(data), KOREAN)?.shows(fact);
    expect(shown({ line: "asking_again", attempt: 2 }, "attempt")).toBe(true);
    expect(shown({ line: "turn_failed", subtype: "error_max_turns" }, "subtype")).toBe(true);
    expect(shown({ line: "limit_met", limit: "reached" }, "limit")).toBe(false);
  });

  it("tells whoever reads the page what the text of the record tells: what to do, and what it could not do", () => {
    /** What stands in the text as it is written, a command, a key or a name, stands on the page too, in both languages. */
    const told: readonly (readonly [string, Data, readonly string[]])[] = [
      [
        `The agent's browser did not start: the product could not start tool, so this session has no browser. On this machine: npm install -g tool, which runs on Node.js 20.19, 22.12 or later; or name "browser": "none" in runner.json.`,
        { line: "no_browser", install: "npm install -g tool", node: "20.19, 22.12" },
        ["npm install -g tool", "Node.js 20.19, 22.12", '"browser": "none"', "runner.json"],
      ],
      [
        `The agent refused a session with the browser's server: one is opened without it, so this session has no browser. Where the agent takes no such server, name "browser": "none" in runner.json.\nno such server`,
        { line: "no_browser", refused: true },
        ['"browser": "none"', "runner.json"],
      ],
      [
        `The product's own configuration starts a browser too, as a, b: off for this session, which has the browser runner.json names. Take it out (codex mcp remove a; codex mcp remove b), or name "browser": "none" in runner.json to keep your own.`,
        {
          line: "other_browser_off",
          servers: "a, b",
          remove: "codex mcp remove a; codex mcp remove b",
        },
        ["(a, b)", "codex mcp remove a; codex mcp remove b", '"browser": "none"', "runner.json"],
      ],
      [
        "runner.json names the mode yolo, which this agent does not offer (it offers read-only, full): it runs in its own, and what it asks leave for is refused.",
        { line: "own_mode", asked: "yolo", offered: false, offers: "read-only, full" },
        ["runner.json", "yolo", "read-only, full"],
      ],
      [
        "The product's process ended with code 2 before it answered as its app server, which this driver speaks to (codex app-server).\nunrecognized",
        { line: "process_ended", exit: "code 2", server: "codex app-server" },
        ["code 2", "codex app-server"],
      ],
      [
        "The product could not be started: the account's driver is acp, and runner.json names no command for it. Say which program speaks the protocol there, as product.command.",
        { line: "not_started", unnamed: true },
        ["runner.json", "acp", "product.command"],
      ],
    ];
    for (const [text, data, written] of told) {
      for (const pack of [KOREAN, ENGLISH]) {
        const page = runnerLine(line(data, text), pack);
        for (const word of written) {
          expect(text).toContain(word.replace(/^\((.*)\)$/, "$1"));
          expect(page?.text, `${pack.tag}: ${text}`).toContain(word);
        }
        expect(page?.rest).toBe(text.split("\n")[1] ?? "");
      }
    }
  });

  it("is a status, an error or a leave asked for: no other event says one", () => {
    const event = line({ line: "turn_stopped" });
    for (const kind of TRANSCRIPT_KINDS) {
      expect(runnerLine({ ...event, kind }, KOREAN) === undefined, kind).toBe(
        !["status", "error", "permission"].includes(kind),
      );
    }
  });

  it("dates a cut nobody saw about when, and one the runner saw at it", () => {
    for (const [by, about] of [
      ["machine", true],
      ["lost", true],
      ["stopped", false],
      ["product", false],
    ] as const) {
      const at = said(AT, "ko");
      expect(runnerLine(line({ line: "cut", cut: by, at: AT }), KOREAN)?.text, by).toContain(
        `${at}${about ? "쯤" : "에"} 에이전트가`,
      );
      expect(runnerLine(line({ line: "cut_back", by, at: AT }), ENGLISH)?.text, by).toContain(
        `cut ${about ? "about" : "at"} ${said(AT, "en")}`,
      );
    }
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
      { line: "no_session", why: "some_reason_of_a_newer_runner" },
      { line: "no_session", why: "old", version: "0.138.2" },
      { line: "woken", woken: "newer", console: "0.8.1" },
    ];
    for (const data of told) {
      expect(runnerLine(line(data), KOREAN), JSON.stringify(data)).toBeUndefined();
    }
  });
});
