import { type ReactNode, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HOSTED_MACHINE } from "../agent-hosting.js";
import type { AgentSettings } from "../agent-settings.js";
import {
  changedSettings,
  type RestAgent,
  type RestAgentRunner,
  type RestWorkspaceServices,
  readAgentSettings,
  restAgentSettingsInputSchema,
  UNKNOWN_WRITERS,
  WAKE_SOURCE_REASONS,
} from "../api.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { count, drawer, drawn, drawnIn, metersOf, nothing, textOf } from "../testing/drawing.js";
import {
  ALICE,
  aRunner,
  aSession,
  aStanding,
  BOB,
  CAROL,
  costMember,
  HEARD,
  idOf,
} from "../testing/fixtures.js";
import {
  AgentJobList,
  AgentListenList,
  AgentMachineUse,
  AgentMachineUseAt,
  AgentRunnerFacts,
  AgentRunSettings,
  AgentSessionList,
  AgentSessionsMore,
  AgentStateBadge,
  mayAnswerCosts,
  runnerMeasured,
  SessionOlder,
  type SettingFields,
  settingFieldsOf,
  settingsChangeOf,
  tickOne,
} from "./agent-page.js";
import { useChanging } from "./changed.js";

const drawAgentStateBadge = drawer(AgentStateBadge, { state: null, full: true });

/** One reading of the page while its form is open: the sources that stand, and one ticked or not then. */
interface SourceStep {
  readonly stands: readonly string[];
  readonly tick?: readonly [source: string, ticked: boolean];
}

/** The form over an account's settings through a few readings of the page, all within one drawing. */
function SourcesTicked(props: {
  readonly steps: readonly SourceStep[];
  readonly onShown: (wake: readonly string[]) => void;
}) {
  const [at, setAt] = useState(0);
  const step = props.steps[Math.min(at, props.steps.length - 1)];
  const stands = settingFieldsOf({ wake: ["console", ...(step?.stands ?? [])] });
  const form = useChanging(stands);
  props.onShown(form.laidOn(stands).wake ?? stands.wake);
  if (at < props.steps.length) {
    if (step?.tick !== undefined) {
      tickOne(form, stands, "wake", ...step.tick);
    }
    setAt(at + 1);
  }
  return null;
}

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  const WHEN = HEARD;
  const standing = aStanding;
  const runner = aRunner();
  const session = aSession;

  it("says how an agent stands in a word, and why and since when where there is room", () => {
    expect(drawAgentStateBadge({ full: undefined })).toBe("");
    expect(drawAgentStateBadge({})).toContain("No runner has been heard from yet");
    // Where there is room, it says so in a badge, as an account that stands somehow does.
    expect(drawAgentStateBadge({})).toContain(">Not set up<");
    const brief = drawAgentStateBadge({ full: undefined, state: standing("running", "started") });
    expect(brief).toContain("sc-badge-success");
    expect(brief).toContain(">Running<");
    expect(brief).not.toContain("since");
    // One its runner runs, of a console that does not say what it is at, carries the dot of what
    // is at work this moment, where it is said in a word and where there is room alike.
    expect(brief).toContain("sc-badge-live");
    expect(drawAgentStateBadge({ state: standing("running", "started") })).toContain(
      "sc-badge-live",
    );
    const full = drawAgentStateBadge({ state: standing("refused", "model_refused") });
    expect(full).toContain("sc-badge-warning");
    expect(full).toContain(">Refused<");
    // Since when stands right after the badge, whose state it is the moment of; then why.
    expect(full).toMatch(
      />Refused<\/span><span class="sc-note">since <time[^>]*>[^<]+<\/time> · the model refused · runner last heard from/,
    );
    // A reason said later under the state that stayed carries its own moment, and the state
    // keeps since when it stands: neither is shown as the other's.
    const later = drawAgentStateBadge({
      state: {
        ...standing("running", "completed"),
        since: "2026-11-08T08:41:00.000Z",
        reasonAt: "2026-11-10T14:02:11.000Z",
      },
    });
    expect(later).toMatch(
      /since <time[^>]*dateTime="2026-11-08T08:41:00\.000Z"[^>]*>[^<]+<\/time> · a turn completed \(<time[^>]*dateTime="2026-11-10T14:02:11\.000Z"[^>]*>[^<]+<\/time>\) · runner last heard from/,
    );
    // One the console keeps no moment for, a row of before, is shown with none.
    expect(
      drawAgentStateBadge({ state: { ...standing("running", "reset"), reasonAt: null } }),
    ).toContain(" · it began a new conversation · runner last heard from");
    // A reason the page has no words for is said as it came, as text.
    expect(drawAgentStateBadge({ state: standing("failed", "<b>new</b>") })).toContain(
      "&lt;b&gt;new&lt;/b&gt;",
    );
    for (const [state, word, tone] of [
      ["stopped", "Stopped", "neutral"],
      ["failed", "Failed", "danger"],
      ["unheard", "Not heard from", "warning"],
    ] as const) {
      const seen = drawAgentStateBadge({ full: undefined, state: standing(state, "stop") });
      expect(seen).toContain(`>${word}<`);
      expect(seen).toContain(`sc-badge-${tone}`);
      expect(seen).not.toContain("sc-badge-live");
    }
    expect(full).not.toContain("sc-badge-live");
  });

  describe("of one its runner runs, by what is under way (ADR-0332)", () => {
    const now = Date.parse("2026-11-10T11:38:00.000Z");
    const moment = (clock: string) => `2026-11-10T${clock}:00.000Z`;
    const state = standing("running", "started", {
      since: "2026-11-09T19:41:00.000Z",
      heardAt: moment("11:38"),
    });
    const none = {
      turn: null,
      subagents: null,
      lastAt: moment("11:37"),
      turnEndedAt: null,
      endedAt: null,
    };
    const draw = (work: Partial<NonNullable<RestAgent["work"]>>, full = true) =>
      drawAgentStateBadge({
        state,
        work: { ...none, ...work },
        now,
        ...(full ? {} : { full: undefined }),
      });

    it("tells one at work from one that is free by its word, its dot and its tone", () => {
      const turn = { since: moment("11:15"), by: "board" };
      const busy = draw({ turn }, false);
      expect(busy).toContain(">At work<");
      expect(busy).toContain("sc-badge-accent");
      expect(busy).toContain("sc-badge-live");
      const free = draw({ endedAt: moment("10:56") }, false);
      expect(free).toContain(">Free<");
      expect(free).toContain("sc-badge-success");
      expect(free).not.toContain("sc-badge-live");
      // Why its runner runs it is said of neither.
      expect(busy + free).not.toContain("title=");
    });

    it("says at the head how long and with what, then since when its runner runs it", () => {
      const turn = { since: moment("11:15"), by: "board" };
      expect(textOf(draw({ turn, subagents: { count: 2, since: moment("11:20") } }))).toMatch(
        /^ At work for 23 min · 2 sub-agents · since .+ · Board +runner on since .+ · runner last heard from .+ $/,
      );
      expect(
        textOf(
          draw({ subagents: { count: 4, since: moment("11:19") }, turnEndedAt: moment("11:20") }),
        ),
      ).toMatch(/^ At work 4 sub-agents · for 19 min · its turn ended at .+ +runner on since /);
      expect(textOf(draw({ endedAt: moment("10:56"), turnEndedAt: moment("10:56") }))).toMatch(
        /^ Free nothing to do for 42 min · last turn ended at .+ +runner on since /,
      );
      // One it never had anything to do for says no moment, and no "undefined" of one.
      expect(textOf(draw({}))).toMatch(/^ Free nothing to do +runner on since /);
    });

    it("says that nothing was heard of its work for a while, where the moment stood", () => {
      const quiet = draw({
        turn: { since: moment("10:30"), by: "board" },
        lastAt: moment("11:04"),
      });
      expect(quiet).toContain(">At work<");
      expect(quiet).toMatch(/sc-badge-warning[^>]*>last active 34 min ago</);
      expect(quiet).not.toContain("Board");
    });

    it("says work that began or ended this minute in words, and not as a length of nothing", () => {
      expect(textOf(draw({ turn: { since: moment("11:38"), by: "itself" } }))).toMatch(
        /^ At work just started · since /,
      );
      // The word is free from the moment the work ended; its line says that it just did.
      const ended = "2026-11-10T11:37:30.000Z";
      const justEnded = draw({ endedAt: ended, turnEndedAt: ended });
      expect(textOf(justEnded)).toMatch(/^ Free just finished · last turn ended at /);
      expect(justEnded).toContain("sc-badge-success");
      expect(justEnded).not.toContain("sc-badge-live");
    });
  });

  it("says that an agent's work was cut, and until when its runner waits to go on with it (ADR-0321)", () => {
    const waiting = drawAgentStateBadge({
      state: {
        ...standing("running", "was_cut"),
        since: "2026-11-08T08:41:00.000Z",
        reasonAt: "2026-11-10T14:02:11.000Z",
        until: "2026-11-10T14:17:11.000Z",
      },
    });
    expect(waiting).toContain("sc-badge-warning");
    expect(waiting).toContain(">Interrupted<");
    expect(waiting).not.toContain("sc-badge-live");
    expect(waiting).not.toContain("Running");
    // Since it was cut, and not since it began to run days before.
    expect(waiting).toMatch(
      /since <time[^>]*dateTime="2026-11-10T14:02:11\.000Z"[^>]*>[^<]+<\/time> · until <time[^>]*dateTime="2026-11-10T14:17:11\.000Z"[^>]*>[^<]+<\/time> · its work was cut, and its runner goes on with it by itself · runner last heard from/,
    );
    expect(waiting).not.toContain("2026-11-08");
  });

  it("lists its sessions with how each ended and what it holds", () => {
    const seen = drawn(
      <AgentSessionList
        sessions={[
          session(),
          session({
            id: idOf("a2"),
            ended: "taken_over",
            endedAt: WHEN,
            events: 1,
            resumed: true,
            away: true,
          }),
        ]}
        href={(one) => `/agents/mira/sessions/${one.id}`}
      />,
    );
    expect(seen).toContain('href="/agents/mira/sessions/0199c4d8-0000-7000-8000-0000000000a1"');
    expect(seen).toContain(">open<");
    expect(seen).toContain(">taken over<");
    expect(seen).toContain(">put away<");
    expect(seen).toContain("Claude Code 2.1.0 · opus · mac-mini");
    expect(seen).toContain('<span class="sc-agent-session-count">12 events</span>');
    expect(seen).toContain("Claude Code 2.1.0 · opus · goes on with the conversation before");
    expect(seen).toContain('<span class="sc-agent-session-count">1 event</span>');
    // A session that ended says until when; the open one says so in a badge of a state.
    expect(seen).toContain('class="sc-agent-session-until"');
    expect(seen).toContain(
      '<span class="sc-badge sc-badge-success sc-badge-kind-state">open</span>',
    );
  });

  it("says what its runner said of itself: its machine, its account, its product and what was delivered", () => {
    const facts = drawn(<AgentRunnerFacts runner={runner} />);
    expect(facts).toContain("<dt>Machine</dt><dd>mac-mini · Mac</dd>");
    expect(facts).toContain("<dt>OS account</dt><dd>mira</dd>");
    // The product and its version, and no standing label for a version the driver was not
    // tried with: the runner says so on the record where something went wrong (ADR-0182).
    expect(facts).toContain(
      '<dt>Product</dt><dd><span class="sc-agent-product">Claude Code 2.1.0</span></dd>',
    );
    expect(facts).not.toContain("tried");
    expect(facts).toContain("8 of 10 delivered");
    expect(drawn(<AgentRunnerFacts runner={null} />)).toContain("No runner has been heard from.");
    // One at the console has no machine, and no OS account of one (ADR-0380).
    const hosted = textOf(
      drawn(<AgentRunnerFacts runner={{ ...runner, machine: HOSTED_MACHINE }} />),
    );
    expect(hosted).toContain("Machine None: it runs at the console");
    expect(hosted).not.toContain("OS account");
    // What it measured of its machine and the jobs it runs are parts of their own (ADR-0298):
    // no fact of either stands among these.
    const job = {
      name: "probe",
      every: 5,
      command: "probe --once",
      wake: "failure",
      ranAt: null,
      ended: null,
      since: null,
      skipped: 0,
    };
    const load = {
      at: WHEN,
      account: { processes: 41, memory: 3 * 1024 ** 3, cpu: 134, lasting: null },
    };
    expect(drawn(<AgentRunnerFacts runner={{ ...runner, load, jobs: [job] }} />)).toBe(facts);
  });

  it("says why a wake source waits in its reader's language where the reason has a name, and in the source's words otherwise", () => {
    const why = "no discord.bot_token in the account's store";
    const facts = (reason?: string) => (
      <AgentRunnerFacts
        runner={{
          ...runner,
          sources: [
            {
              name: "discord",
              state: "waiting",
              since: WHEN,
              why,
              ...(reason === undefined ? {} : { reason }),
            },
          ],
        }}
      />
    );
    expect(textOf(drawn(facts("no_token")))).toContain("No token is kept for it");
    expect(textOf(drawnIn(KOREAN, facts("no_token")))).toContain("저장된 토큰이 없습니다");
    expect(textOf(drawnIn(KOREAN, facts("no_token")))).not.toContain("discord.bot_token");
    // Each name the package has has words in every language.
    for (const pack of [ENGLISH, KOREAN]) {
      for (const reason of WAKE_SOURCE_REASONS.filter((one) => one !== "signed_out")) {
        const seen = textOf(drawnIn(pack, facts(reason)));
        expect(seen, reason).not.toContain("discord.bot_token");
        expect(seen, reason).not.toContain(reason);
      }
    }
    // Which of the other consoles it is stands in the source's own line, so both are said.
    expect(textOf(drawnIn(KOREAN, facts("signed_out")))).toContain(
      "계정의 로그인을 더는 받지 않는 콘솔이 있습니다: no discord.bot_token in the account",
    );
    // A name alone is enough.
    const bare = { name: "chat", state: "waiting", since: WHEN, reason: "unreachable" };
    expect(
      textOf(drawnIn(KOREAN, <AgentRunnerFacts runner={{ ...runner, sources: [bare] }} />)),
    ).toContain("연결이 끊겨 다시 시도하고 있습니다");
    // A source that names none, and a name a newer runner has.
    for (const reason of [undefined, "in_turn"]) {
      expect(textOf(drawnIn(KOREAN, facts(reason)))).toContain(
        "no discord.bot_token in the account",
      );
    }
  });

  it("says what keeps its runner only where a login of its OS account does (ADR-0292)", () => {
    // What keeps the runner is said only where a login session of its OS account does
    // (ADR-0292): nothing of one that said none, that outlives a login, or that no service keeps.
    expect(drawn(<AgentRunnerFacts runner={runner} />)).not.toContain("Kept by");
    for (const kept of [
      { by: "launchd-daemon", login: false },
      { by: "systemd-user", login: null },
      { by: null, login: null },
    ]) {
      expect(drawn(<AgentRunnerFacts runner={{ ...runner, kept }} />)).not.toContain("Kept by");
    }
    const inLogin = drawn(
      <AgentRunnerFacts runner={{ ...runner, kept: { by: "launchd", login: true } }} />,
    );
    expect(inLogin).toContain(
      '<dt>OS account</dt><dd>mira</dd></div><div class="sc-person-fact"><dt>Kept by</dt><dd>launchd, in the account&#x27;s login: a logout, or a restart of what draws the screen, ends the runner until the account logs in again.',
    );
    expect(inLogin).toContain("console agent setup --refresh --service launchd-daemon");
    // A service of a console's own is said by its name, as it came.
    expect(
      drawn(<AgentRunnerFacts runner={{ ...runner, kept: { by: "own-keeper", login: true } }} />),
    ).toContain(
      "<dd>own-keeper, in a login of the account: the end of that login ends the runner.</dd>",
    );
  });

  describe("what its runner measured, the whole machine and the account's share, as what is in use (ADR-0293, ADR-0298)", () => {
    const GB = 1024 ** 3;
    const MB = 1024 ** 2;
    const at = "2031-03-03T09:00:00.000Z";
    type Load = NonNullable<RestAgentRunner["load"]>;
    const unsaid = { processes: null, memory: null, cpu: null, lasting: null };
    const lasting = {
      count: 6,
      memory: 2300 * MB,
      named: [
        { name: "node", memory: 800 * MB, days: 17 },
        { name: "<b>helper</b>", memory: 400 * MB, days: 1 },
        { name: "node", memory: 300 * MB, days: 3 },
        { name: "python3", memory: 200 * MB, days: 2 },
        { name: "esbuild", memory: 100 * MB, days: 9 },
      ],
    };
    const account = { processes: 41, memory: 3 * GB, cpu: 134, lasting };
    const machine = {
      cores: 8,
      cpu: 200,
      load: 2.31,
      memory: 16 * GB,
      free: 4 * GB,
      swap: 700 * MB,
    };
    const measured = (load: Omit<Load, "at">, pack = ENGLISH) =>
      drawnIn(pack, <AgentMachineUse runner={{ ...runner, load: { at, ...load } }} />);

    it("is nothing of a runner that said none, or of an account its system gives no figure of", () => {
      expect(runnerMeasured(null)).toBe(false);
      expect(runnerMeasured(runner)).toBe(false);
      expect(runnerMeasured({ ...runner, load: { at, account: unsaid } })).toBe(false);
      expect(runnerMeasured({ ...runner, load: { at, account } })).toBe(true);
      expect(measured({ account: unsaid })).toBe("");
      expect(drawn(<AgentMachineUseAt runner={runner} />)).toBe("");
    });

    it("is the account's figures in words for whoever is not answered the machine", () => {
      // The work in cores, and no bar nor tone, since nothing says of how much, whatever it holds.
      const own = measured({ account });
      expect(own).not.toContain("Whole machine");
      expect(own).toContain(
        '<section class="sc-agent-use-part" aria-label="This account · mira"><h3 class="sc-subtitle">This account · mira</h3>',
      );
      expect(metersOf(own)).toEqual(["CPU · 1.3 cores", "Memory · 3.0 GB"]);
      expect(own).toContain('<p class="sc-fine">41 processes</p>');
      expect(metersOf(measured({ account: { ...account, cpu: 790, memory: 15 * GB } }))).toEqual([
        "CPU · 7.9 cores",
        "Memory · 15 GB",
      ]);
    });

    it("lists what has run for over a day outside its session, the largest first and three before a press", () => {
      // A program's name is text a runner sent, and stays text; two of one name are two rows.
      const own = measured({ account });
      expect(own).toContain(
        'Running over a day, outside its session<span class="sc-badge sc-badge-warning">6 · 2.2 GB</span>',
      );
      expect(own).toContain(
        '<th scope="col">Program</th><th scope="col">Memory</th><th scope="col">Running for</th>',
      );
      expect(own.match(/<th scope="row">.*?<\/tr>/g)?.map(textOf)).toEqual([
        " node 800 MB 17 days ",
        " &lt;b&gt;helper&lt;/b&gt; 400 MB 1 day ",
        " node 300 MB 3 days ",
      ]);
      expect(own).toContain(">Show 2 more of 2<");
      // The one the runner did not name is said once every one it named is shown.
      expect(own).not.toContain("the runner did not name");
      const some = { count: 3, memory: 1200 * MB, named: lasting.named.slice(0, 2) };
      const few = measured({ account: { ...account, lasting: some } });
      expect(few).not.toContain("Show ");
      expect(few).toContain('<p class="sc-fine-faint">and 1 more the runner did not name</p>');
      const none = measured({
        account: { ...account, lasting: { count: 0, memory: 0, named: [] } },
      });
      expect(none).not.toContain("Running over a day");
    });

    it("shows the whole machine where it is answered, before the account's share of the same machine", () => {
      // Its CPU over its memory, what is in use of each; the account's drawn against the same
      // machine, so that the two are read against one another.
      const both = measured({ account, machine });
      expect(both.indexOf("Whole machine")).toBeLessThan(both.indexOf("This account"));
      expect(metersOf(both)).toEqual([
        "CPU · 8 cores · 25% [25%]",
        "Memory · 12 GB of 16 GB [75%]",
        "CPU · 1.3 cores · 17% [16.75%]",
        "Memory · 3.0 GB of 16 GB [18.75%]",
      ]);
      expect(both).toContain('<p class="sc-fine">swap 700 MB in use · load 2.31 over a minute</p>');
    });

    it("warns from four fifths of what the machine has, and says full from nine tenths (ADR-0301)", () => {
      const near = measured({
        account: { ...account, cpu: 650, memory: 4 * GB },
        machine: { ...machine, cpu: 648, free: 1 * GB },
      });
      expect(metersOf(near)).toEqual([
        "CPU · 8 cores · 81% [81%] near",
        "Memory · 15 GB of 16 GB [93.75%] full",
        "CPU · 6.5 cores · 81% [81.25%] near",
        "Memory · 4.0 GB of 16 GB [25%]",
      ]);
    });

    it("is the machine alone of a Windows runner, which says nothing of its account", () => {
      const windows = measured({
        account: unsaid,
        machine: { ...machine, cores: 1, cpu: 0, load: null, swap: null },
      });
      expect(windows).not.toContain("This account");
      expect(metersOf(windows)).toEqual([
        "CPU · 1 core · 0% [0%]",
        "Memory · 12 GB of 16 GB [75%]",
      ]);
      expect(windows).not.toContain("swap");
      // A share too small to round to one is said so.
      const least = measured({
        account: { ...unsaid, cpu: 2 },
        machine: { ...machine, cpu: 3, memory: null, free: null },
      });
      expect(metersOf(least)).toContain("CPU · 0.02 cores · under 1% [3%]");
    });

    it("says in the section's head when it was measured", () => {
      expect(drawn(<AgentMachineUseAt runner={{ ...runner, load: { at, account } }} />)).toMatch(
        /^<span class="sc-fine">measured <time class="sc-time" dateTime="2031-03-03T09:00:00\.000Z"[^>]*>[^<]+<\/time><\/span>$/,
      );
    });

    it("reads in Korean", () => {
      const korean = measured({ account, machine: { ...machine, swap: 0 } }, KOREAN);
      expect(korean).toContain('<h3 class="sc-subtitle">머신 전체</h3>');
      expect(korean).toContain('<h3 class="sc-subtitle">이 계정 · mira</h3>');
      expect(metersOf(korean)).toEqual([
        "CPU · 코어 8개 · 25% [25%]",
        "메모리 · 12 GB / 16 GB [75%]",
        "CPU · 코어 1.3개 · 17% [16.75%]",
        "메모리 · 3.0 GB / 16 GB [18.75%]",
      ]);
      expect(korean).toContain('<p class="sc-fine">스왑 사용 없음 · 1분 평균 부하 2.31</p>');
      expect(korean).toContain(
        '세션 밖에서 하루 넘게 실행 중<span class="sc-badge sc-badge-warning">6개 · 2.2 GB</span>',
      );
      expect(korean).toContain('<th scope="row">node</th><td>800 MB</td><td>17일</td>');
      expect(korean).toContain(">2개 중 2개 더 보기<");
    });
  });

  it("lists the jobs its runner runs by itself, a row each, and none where it says none (ADR-0295)", () => {
    const jobs = [
      {
        name: "probe",
        every: 5,
        command: "curl -fsS https://service.example/health",
        wake: "failure",
        ranAt: "2026-11-20T08:32:00.000Z",
        ended: "failed",
        code: 7,
        since: "2026-11-20T08:12:00.000Z",
        skipped: 2,
      },
      {
        // What a job is called by its command is the runner's line: text, never an element.
        name: "disk",
        every: 60,
        command: "node jobs/disk.mjs <b>",
        wake: "output",
        ranAt: null,
        ended: null,
        since: null,
        skipped: 0,
      },
      {
        // It ended well and wrote, which is what it wakes for; and a word of a newer runner.
        name: "mail",
        every: 15,
        command: "node jobs/mail.mjs",
        wake: "sometimes",
        ranAt: "2026-11-20T08:30:00.000Z",
        ended: "ok",
        code: 0,
        since: "2026-11-20T08:30:00.000Z",
        skipped: 0,
      },
    ];
    const list = drawn(<AgentJobList runner={{ ...runner, jobs }} />);
    expect(list).toMatch(
      /<li class="sc-agent-job"><div class="sc-agent-job-head"><span class="sc-name">probe<\/span><span class="sc-badge sc-badge-danger">failed<\/span><span class="sc-fine sc-agent-job-every">every 5 min<\/span><\/div><pre class="sc-code">curl -fsS https:\/\/service\.example\/health<\/pre><p class="sc-fine"><span>ran <time class="sc-time" dateTime="2026-11-20T08:32:00\.000Z"[^>]*>[^<]+<\/time><\/span> · <span>exit code 7<\/span> · <span>holds since <time class="sc-time" dateTime="2026-11-20T08:12:00\.000Z"[^>]*>[^<]+<\/time><\/span> · <span>2 skipped<\/span> · <span>wakes on failure<\/span><\/p><\/li>/,
    );
    expect(list).toContain(
      '<span class="sc-name">disk</span><span class="sc-badge sc-badge-neutral">not run yet</span><span class="sc-fine sc-agent-job-every">every 60 min</span></div><pre class="sc-code">node jobs/disk.mjs &lt;b&gt;</pre><p class="sc-fine"><span>wakes on output</span></p>',
    );
    expect(list).toMatch(
      /<span class="sc-name">mail<\/span><span class="sc-badge sc-badge-warning">ended well<\/span><span class="sc-fine sc-agent-job-every">every 15 min<\/span><\/div><pre class="sc-code">node jobs\/mail\.mjs<\/pre><p class="sc-fine"><span>ran <time [^>]*>[^<]+<\/time><\/span> · <span>holds since <time [^>]*>[^<]+<\/time><\/span> · <span>sometimes<\/span><\/p>/,
    );
    const korean = drawnIn(KOREAN, <AgentJobList runner={{ ...runner, jobs }} />);
    expect(korean).toContain('<ul class="sc-agent-jobs sc-divided" aria-label="주기 실행">');
    expect(korean).toMatch(
      /<span class="sc-name">probe<\/span><span class="sc-badge sc-badge-danger">실패<\/span><span class="sc-fine sc-agent-job-every">5분마다<\/span><\/div><pre class="sc-code">curl -fsS https:\/\/service\.example\/health<\/pre><p class="sc-fine"><span><time [^>]*>[^<]+<\/time> 실행<\/span> · <span>종료 코드 7<\/span> · <span><time [^>]*>[^<]+<\/time>부터 계속<\/span> · <span>2회 건너뜀<\/span> · <span>실패하면 깨움<\/span><\/p>/,
    );
    expect(korean).toContain(">아직 실행되지 않음</span>");
    // A runner that names no job, and one of before that says nothing of them: no list.
    expect(drawn(<AgentJobList runner={{ ...runner, jobs: [] }} />)).toBe("");
    expect(drawn(<AgentJobList runner={runner} />)).toBe("");
    expect(drawn(<AgentJobList runner={null} />)).toBe("");
  });

  it("says of a session what of it its reader does not read here, in the row and above its events (ADR-0230)", () => {
    const kept = session({ older: { upTo: 9, kept: "administrators" } });
    const past = session({ id: idOf("a2"), older: { upTo: 4, kept: "away" } });
    const whole = session({ id: idOf("a3"), away: true, older: { upTo: 12, kept: "away" } });
    const listed = drawn(
      <AgentSessionList sessions={[kept, past, whole]} href={(one) => `/s/${one.id}`} />,
    );
    expect(listed).toContain(
      '<span class="sc-agent-session-count">12 events · the first 9 for administrators</span>',
    );
    expect(listed).toContain(
      '<span class="sc-agent-session-count">12 events · the first 4 put away</span>',
    );
    // A session put away whole says so in its badge, and nothing more in its count.
    expect(listed).toContain('<span class="sc-agent-session-count">12 events</span>');
    expect(listed).toContain(">put away<");
    // Above its events, on the Live view and on its own page.
    expect(drawn(<SessionOlder session={kept} />)).toBe(
      '<p class="sc-field-hint">What is older than a week is kept for administrators.</p>',
    );
    expect(drawn(<SessionOlder session={past} />)).toBe(
      '<p class="sc-field-hint">What is older than thirty days is put away.</p>',
    );
    expect(drawn(<SessionOlder session={whole} />)).toContain(
      "The events of this session are put away.",
    );
    // A session read whole says nothing.
    expect(drawn(<SessionOlder session={session()} />)).toBe("");
    const korean = (node: ReactNode) => drawnIn(KOREAN, node);
    expect(korean(<SessionOlder session={kept} />)).toContain(
      "일주일보다 오래된 내용은 관리자만 볼 수 있습니다.",
    );
    expect(korean(<SessionOlder session={past} />)).toContain(
      "30일보다 오래된 내용은 보관되어 있습니다.",
    );
    expect(korean(<AgentSessionList sessions={[kept]} href={() => "/s"} />)).toContain(
      "이벤트 12개 · 앞의 9개는 관리자만 볼 수 있음",
    );
  });

  it("keeps the way to its earlier sessions where a read of them failed, and says so", () => {
    const way =
      '<button type="button" class="sc-button sc-button-ghost sc-button-sm">Show 20 more of 45</button>';
    const more = drawn(<AgentSessionsMore more rest={45} onMore={nothing} />);
    expect(more).toBe(way);
    // The last page says how many it reads; not counted, only that there are more.
    expect(drawn(<AgentSessionsMore more rest={7} onMore={nothing} />)).toContain(
      ">Show 7 more of 7<",
    );
    expect(drawn(<AgentSessionsMore more onMore={nothing} />)).toContain(">Show more<");
    // A read that failed is said under the way, which stays: a failure is not the first session.
    expect(drawn(<AgentSessionsMore more rest={45} failed onMore={nothing} />)).toBe(
      `${way}<p class="sc-field-hint" role="alert">The earlier sessions could not be read.</p>`,
    );
    // Nothing where there is none before, and nothing failed.
    expect(drawn(<AgentSessionsMore more={false} onMore={nothing} />)).toBe("");
  });

  it("lists where it listens at a messenger, to be read and never changed (ADR-0209)", () => {
    const listens = [
      { source: "slack", place: "C0123ABCD", off: true, at: WHEN },
      { source: "slack", place: "C0123ABCD:1762800000.000100", off: false, at: WHEN },
      { source: "slack", place: "C0456EFGH:1762800111.000200", off: true, at: WHEN },
      { source: "slack", place: "C0789IJKL", off: false, at: WHEN },
      // At Discord a thread is named by its own id as a channel is: such a row may be either.
      { source: "discord", place: "1122334455667788990", off: false, at: WHEN },
      { source: "discord", place: "1122334455667788991", off: true, at: WHEN },
      { source: "discord", place: "1122334455667788990:1234567890123456789", off: true, at: WHEN },
      // A place is the account's own word: it is shown as words, whatever it spells.
      { source: "<b>chat</b>", place: "<i>room</i>", off: false, at: WHEN },
    ];
    const seen = drawn(<AgentListenList listens={listens} />);
    // In two halves, each under its name with how many it is: what it follows, and what it left.
    const half = (html: string, title: string) =>
      new RegExp(`<section class="sc-agent-listen-group" aria-label="${title}">.*?</section>`).exec(
        html,
      )?.[0] ?? "";
    const following = half(seen, "Following");
    const left = half(seen, "Left out");
    expect(following).toContain(
      '<h3 class="sc-subtitle">Following <span class="sc-column-count">4</span></h3><ul class="sc-divided sc-agent-secret-list">',
    );
    expect(left).toContain('Left out <span class="sc-column-count">4</span>');
    // Each as the command names it, with whether it is a conversation or a thread.
    const row = (place: string, kind: string) =>
      new RegExp(
        `<li class="sc-small sc-agent-secret"><code class="sc-agent-listen-place">${place}</code><span class="sc-muted">${kind} · <time[^>]*>[^<]+</time></span></li>`,
      );
    expect(left).toMatch(row("slack:C0123ABCD", "Conversation"));
    expect(following).toMatch(row("slack:C0123ABCD:1762800000\\.000100", "Thread"));
    expect(left).toMatch(row("slack:C0456EFGH:1762800111\\.000200", "Thread"));
    expect(following).toMatch(row("slack:C0789IJKL", "Conversation"));
    // The console keeps a name and cannot tell a channel from a thread named by its own id,
    // so the words of such a row hold for both; after its channel a thread is a thread.
    expect(following).toMatch(row("discord:1122334455667788990", "Conversation or thread"));
    expect(left).toMatch(row("discord:1122334455667788991", "Conversation or thread"));
    expect(left).toMatch(row("discord:1122334455667788990:1234567890123456789", "Thread"));
    const korean = drawnIn(KOREAN, <AgentListenList listens={listens} />);
    expect(half(korean, "팔로우 중")).toContain(">대화 또는 스레드 · <time");
    expect(half(korean, "제외")).toContain(">스레드 · <time");
    expect(seen).toContain("&lt;b&gt;chat&lt;/b&gt;:&lt;i&gt;room&lt;/i&gt;");
    expect(seen).not.toContain("<b>chat</b>");
    // Read here, and changed nowhere here; the page hands a person no command (ADR-0184).
    expect(seen).toContain(
      "By the account&#x27;s own word. Whoever names it is heard anywhere, in what it left out too. Shown here, not changed.",
    );
    expect(seen).not.toContain("console agent");
    expect(seen).not.toContain("<form");
    expect(seen).not.toContain("<button");
    expect(seen).not.toContain("<input");
    // One half alone where there is none of the other: no heading stands over nothing.
    expect(drawn(<AgentListenList listens={listens.filter((one) => !one.off)} />)).not.toContain(
      "Left out",
    );
  });

  it("opens a place at the messenger the workspace names, and links nothing else", () => {
    const services: RestWorkspaceServices = {
      messenger: { kind: "slack", workspace: "acme.slack.com" },
      messengers: [
        { kind: "slack", workspace: "acme.slack.com" },
        { kind: "discord", server: "112233445566778899" },
      ],
    };
    const seen = drawn(
      <AgentListenList
        services={services}
        listens={[
          { source: "slack", place: "C0123ABCD:1762800000.000100", off: false, at: WHEN },
          { source: "discord", place: "1122334455667788990", off: false, at: WHEN },
          { source: "chat", place: "room", off: false, at: WHEN },
        ]}
      />,
    );
    expect(seen).toContain(
      '<a href="https://acme.slack.com/archives/C0123ABCD/p1762800000000100" target="_blank" rel="noopener noreferrer">slack:C0123ABCD:1762800000.000100</a>',
    );
    expect(seen).toContain(
      '<a href="https://discord.com/channels/112233445566778899/1122334455667788990"',
    );
    expect(seen).toContain('<code class="sc-agent-listen-place">chat:room</code>');
  });

  it("shows ten of each half, and the rest a press at a time", () => {
    const many = Array.from({ length: 23 }, (_, at) => ({
      source: "slack",
      place: `C0${String(at).padStart(2, "0")}`,
      off: at >= 20,
      at: WHEN,
    }));
    const seen = drawn(<AgentListenList listens={many} />);
    expect(seen.match(/<li /g)).toHaveLength(13);
    expect(seen).toContain('Following <span class="sc-column-count">20</span>');
    expect(seen).toContain(">Show 10 more of 10<");
    expect(seen.match(/sc-show-more/g)).toHaveLength(1);
  });

  it("says a read of where it listens that failed, apart from an account that listens nowhere", () => {
    const none = drawn(<AgentListenList listens={[]} />);
    expect(none).toContain('<p class="sc-field-hint">Nowhere by its own word.</p>');
    expect(none).not.toContain("could not be read");
    expect(none).not.toContain("<ul");
    const failed = drawn(<AgentListenList listens={undefined} failed />);
    expect(failed).toContain(
      '<p class="sc-field-hint" role="alert">Where it listens could not be read.</p>',
    );
    // A failure is not an account that listens nowhere, and is no wait either.
    expect(failed).not.toContain("Nowhere by its own word.");
    expect(failed).not.toContain("sc-spinner");
    // Until the console answered, the list's place waits and says neither.
    const waiting = drawn(<AgentListenList listens={undefined} />);
    expect(waiting).toContain("sc-spinner");
    expect(waiting).not.toContain("Nowhere by its own word.");
    expect(waiting).not.toContain("could not be read");
    // In Korean, the same three.
    const korean = (node: ReactNode) => drawnIn(KOREAN, node);
    expect(
      korean(
        <AgentListenList
          listens={[
            { source: "slack", place: "C0123ABCD", off: true, at: WHEN },
            { source: "slack", place: "C0123ABCD:1762800000.000100", off: false, at: WHEN },
            { source: "slack", place: "C0789IJKL", off: false, at: WHEN },
          ]}
        />,
      ),
    ).toMatch(
      /팔로우 중.*C0789IJKL.*C0123ABCD:1762.*제외.*C0123ABCD<.*여기서는 볼 수만 있습니다\./,
    );
    expect(korean(<AgentListenList listens={[]} />)).toContain("계정이 직접 정한 곳이 없습니다.");
    expect(korean(<AgentListenList listens={undefined} failed />)).toContain(
      "듣는 곳을 불러오지 못했습니다.",
    );
  });

  it("lists whom the account takes another way by its own word, each with how, under where it listens (ADR-0355)", () => {
    const writers = [
      { source: "discord", writer: "600000000000000042", how: "off", at: WHEN },
      { source: "slack", writer: "U0GUEST", how: "now", at: WHEN },
      { source: "slack", writer: "U0VENDOR", how: "gathered", at: WHEN },
      // A way a newer console keeps is shown as it came, and what it is called is shown as words.
      { source: "<b>chat</b>", writer: "<i>one</i>", how: "later", at: WHEN },
    ];
    const listens = [{ source: "slack", place: "C0789IJKL", off: false, at: WHEN }];
    const seen = drawn(<AgentListenList listens={listens} writers={writers} />);
    const group =
      /<section class="sc-agent-listen-group" aria-label="Writers">.*?<\/section>/.exec(
        seen,
      )?.[0] ?? "";
    expect(group).toContain('Writers <span class="sc-column-count">4</span>');
    expect(textOf(group)).toMatch(
      /discord:600000000000000042\s*Not taken.*slack:U0GUEST\s*At once.*slack:U0VENDOR\s*Gathered.*later/,
    );
    expect(group).toContain("&lt;b&gt;chat&lt;/b&gt;:&lt;i&gt;one&lt;/i&gt;");
    expect(group).not.toContain("<b>");
    // A row of a writer opens nothing and changes nothing: no link, no button.
    expect(group).not.toContain("<a ");
    expect(group).not.toContain("<button");
    // Its word of whoever the console can say nothing of names the messenger and nobody.
    const unknown = drawn(
      <AgentListenList
        listens={[]}
        writers={[{ source: "discord", writer: UNKNOWN_WRITERS, how: "gathered", at: WHEN }]}
      />,
    );
    expect(textOf(unknown)).toMatch(
      /discord\s*Anyone, while no plugin says whose accounts they are · Gathered/,
    );
    expect(unknown).not.toContain(UNKNOWN_WRITERS);
    // An account that listens nowhere by its word and said one of a writer shows the writer.
    const alone = drawn(<AgentListenList listens={[]} writers={writers.slice(0, 1)} />);
    expect(alone).not.toContain("Nowhere by its own word.");
    expect(alone).toContain("discord:600000000000000042");
    // A console of before these words answers none, and the page is as it was.
    expect(drawn(<AgentListenList listens={listens} />)).not.toContain("Writers");
    expect(drawn(<AgentListenList listens={listens} writers={[]} />)).not.toContain("Writers");
    // More than a page of them is a press at a time.
    const many = Array.from({ length: 15 }, (_, index) => ({
      source: "slack",
      writer: `U0X${index}`,
      how: "off",
      at: WHEN,
    }));
    expect(drawn(<AgentListenList listens={[]} writers={many} />)).toContain("sc-show-more");
    const korean = textOf(drawnIn(KOREAN, <AgentListenList listens={listens} writers={writers} />));
    expect(korean).toMatch(/작성자\s*4.*받지 않음.*바로 전달.*모아서 전달/);
  });

  it("says under a wake source what people outside the console wrote in a day, in counts (ADR-0354)", () => {
    const outside = {
      day: WHEN,
      messages: 1000,
      wakes: 2,
      left: 40,
      waiting: 3,
      most: [
        { writer: "U0GUEST", messages: 900 },
        { writer: "<b>U0ODD</b>", messages: 60 },
      ],
    };
    const facts = (said: typeof outside) => (
      <AgentRunnerFacts
        runner={{
          ...runner,
          sources: [{ name: "slack", state: "connected", since: WHEN, outside: said }],
        }}
      />
    );
    const seen = drawn(facts(outside));
    expect(textOf(seen)).toContain(
      "From outside the console: 1000 messages in 2 wakes · 40 not taken · 3 waiting · most from U0GUEST (900), &lt;b&gt;U0ODD&lt;/b&gt; (60) · ",
    );
    // An id a runner sent is shown as words.
    expect(seen).not.toContain("<b>U0ODD");
    expect(textOf(drawnIn(KOREAN, facts(outside)))).toContain(
      "콘솔 밖에서 온 메시지 1000개, 깨움 2회 · 받지 않음 40개 · 전달 대기 3개 · 많이 보낸 계정 U0GUEST (900)",
    );
    // What is none is not said, and one is one.
    const one = textOf(
      drawn(facts({ ...outside, messages: 1, wakes: 1, left: 0, waiting: 0, most: [] })),
    );
    expect(one).toContain("From outside the console: 1 message in 1 wake · ");
    expect(one).not.toContain("not taken");
    expect(one).not.toContain("waiting ·");
    expect(one).not.toContain("most from");
    // A day nobody outside wrote in has no line.
    const none = { ...outside, messages: 0, wakes: 0, left: 0, waiting: 0, most: [] };
    expect(textOf(drawn(facts(none)))).not.toContain("outside the console");
  });
});

describe("how an agent account runs, as the console keeps it (ADR-0385)", () => {
  const drawRunSettings = drawer(AgentRunSettings, {
    settings: {},
    who: "supervisor",
    onSave: nothing,
  });
  const KEPT: AgentSettings = {
    runs: "hosted",
    driver: "codex",
    conversation: "daily",
    wake: ["console", "slack"],
    gather: { every: 30, outsiders: { hour: 5 } },
    cloud: { environment: "env_1" },
    status: false,
    secrets: { env: { GH_TOKEN: "github.token" }, files: { "keys/deploy.json": "deploy.key" } },
  };

  it("shows a setting nobody said as its default, and nothing to save", () => {
    const plain = drawRunSettings({});
    expect(plain).toContain('<option value="machine" selected="">On a machine</option>');
    expect(plain).toContain('<option value="claude" selected="">Claude Code</option>');
    expect(plain).toContain('<option value="continuous" selected="">Goes on</option>');
    // No source beside the console's own, and every number left to its source: the field
    // shows what that is, and holds nothing.
    expect(plain).not.toContain('checked=""');
    expect(plain).toMatch(
      /<input [^>]*class="sc-input" type="number"[^>]*placeholder="60" value=""/,
    );
    expect(plain).toMatch(/placeholder="100" value=""/);
    expect(textOf(plain)).toContain("Status at a messenger Shown in the usual words");
    expect(textOf(plain)).toContain("Secrets handed to a session None");
    // Where the console runs no account itself, nothing offers it.
    expect(plain).not.toContain("At the console");
    const hosting = { up: true, hosted: false, waits: null, restingAt: null, queuedAt: null };
    const offered = drawRunSettings({ hosting });
    expect(offered).toContain('<option value="hosted">At the console</option>');
    expect(offered).not.toContain("no machine of yours takes part");
    expect(drawRunSettings({ hosting: { ...hosting, up: false } })).not.toContain("At the console");
    expect(plain).toMatch(/<button[^>]*disabled=""[^>]*>Save</);
  });

  it("asks where a product works of one that works on its provider's machines, and of each what its driver reads", () => {
    const asked = (driver: string, cloud?: AgentSettings["cloud"]) => {
      const seen = textOf(drawRunSettings({ settings: { driver, ...(cloud && { cloud }) } }));
      return ["Environment", "Session", "Repository"].filter((word) =>
        seen.slice(seen.indexOf("In the cloud ")).includes(`${word} `),
      );
    };
    const all = { environment: "env_1", session: "s-1", repository: "acme/web" };
    // One that works on the machine reads none of them, whatever is kept.
    expect(textOf(drawRunSettings({ settings: { driver: "codex", cloud: all } }))).not.toContain(
      "In the cloud ",
    );
    expect(asked("codex-cloud")).toEqual(["Environment", "Session"]);
    expect(asked("claude-cloud", all)).toEqual(["Session"]);
    // Of a driver the package ships none of, nothing is known: each is offered.
    expect(asked("house")).toEqual(["Environment", "Session", "Repository"]);
  });

  it("says that no runner took the desk's file into them yet, and what is kept and not read", () => {
    const yet = "until it does the runner.json on its desk counts";
    expect(textOf(drawRunSettings({}))).not.toContain(yet);
    expect(textOf(drawRunSettings({ moved: true, notRead: [] }))).not.toContain("later version");
    expect(textOf(drawRunSettings({ moved: false }))).toContain(yet);
    expect(textOf(drawRunSettings({ moved: true, notRead: ["gather.quiet", "tone"] }))).toContain(
      "Written by a later version, not read by this one and kept as it stands: gather.quiet, tone.",
    );
  });

  it("says under the product what another one asks for, and to each who changes what is only read here", () => {
    const own = textOf(drawRunSettings({ who: "account" }));
    const supervised = textOf(drawRunSettings({ who: "supervisor" }));
    for (const seen of [own, supervised]) {
      expect(seen).toContain("Another product begins a new conversation, and has to be on the");
    }
    expect(own).toContain("The status and the secrets are changed with console agent settings.");
    // The command refuses a supervisor the secrets: the page sends nobody there for them.
    expect(supervised).not.toContain("the secrets are changed with");
    expect(supervised).toContain("which secrets are handed over is the account");
  });

  it("shows what is kept, and of an account the console runs how it stands there", () => {
    const kept = drawRunSettings({
      settings: { ...KEPT, driver: "codex-cloud" },
      moved: false,
      hosting: { up: false, hosted: true, waits: null, restingAt: null, queuedAt: null },
    });
    expect(kept).toContain('<option value="hosted" selected="">At the console</option>');
    expect(kept).toContain("What runs accounts at the console is not there now.");
    expect(kept).toContain('<option value="codex-cloud" selected="">Codex, in the cloud</option>');
    // It has no desk whose file could count, and no machine a product would have to be on.
    expect(kept).not.toContain("runner.json");
    expect(kept).not.toContain("has to be on the machine");
    expect(kept).toContain("Another product begins a new conversation.");
    const hosting = {
      up: true,
      hosted: true,
      waits: "driver",
      restingAt: null,
      queuedAt: null,
    } as const;
    expect(drawRunSettings({ settings: KEPT, hosting })).toContain(
      "This product works on a machine.",
    );
    expect(kept).toContain('<option value="daily" selected="">New every day</option>');
    expect(kept).toContain('<input type="checkbox" checked=""/>Slack');
    expect(kept).toContain('<input type="checkbox"/>Discord');
    expect(kept).toMatch(/placeholder="60" value="30"/);
    expect(kept).toMatch(/placeholder="20" value="5"/);
    expect(kept).toContain('value="env_1"');
    expect(textOf(kept)).toContain("Status at a messenger Not shown");
    // The secrets by their names, never a value: which variable and which file each is handed as.
    expect(textOf(kept)).toContain(
      "Secrets handed to a session GH_TOKEN: github.token, work/keys/deploy.json: deploy.key",
    );
    // A variable's name and a file's path are as long as they are: the list that breaks them, and
    // stands them under their name on a phone.
    expect(kept).toContain('<dl class="sc-facts sc-facts-plain"><div><dt>Status at a messenger');
    expect(textOf(drawRunSettings({ settings: { status: { after: 10 } } }))).toContain(
      "Status at a messenger In words of its own",
    );
    // A driver or a source the package ships none of stays there to choose, and to take back.
    const own = drawRunSettings({ settings: { driver: "house", wake: ["console", "pager"] } });
    expect(own).toContain('<option value="house" selected="">house</option>');
    expect(own).toContain('<input type="checkbox" checked=""/>pager');
  });

  it("offers each what is theirs to say: the account all but what bounds cost and where it runs", () => {
    const off = (html: string) => count(html, 'disabled=""');
    // A supervisor changes every field here; nothing is changed yet, so the one thing off is Save.
    expect(off(drawRunSettings({ who: "supervisor" }))).toBe(1);
    // The account reads where it runs, the four bounds and who decides what it costs, and
    // changes the rest.
    const own = drawRunSettings({ who: "account" });
    expect(off(own)).toBe(8);
    expect(own).toMatch(/<select [^>]*disabled=""[^>]*><option value="machine"/);
    expect(count(own, 'type="number"')).toBe(4);
    expect(own).not.toMatch(/<input [^>]*type="number"(?![^>]*disabled="")[^>]*>/);
    expect(own).not.toMatch(/<fieldset [^>]*disabled/);
    // While something is sent, nothing is changed.
    expect(off(drawRunSettings({ busy: true }))).toBe(11);
  });

  it("says who can answer what costs money, every one of them, or that the account decides itself (ADR-0374)", () => {
    const people = [ALICE, BOB];
    // Its supervisors stand first, with nobody to take off: the manager by name, then the rest.
    const plain = drawRunSettings({ people, manager: ALICE });
    expect(plain).toContain('<option value="supervisors" selected="">Its supervisors</option>');
    expect(textOf(plain)).toMatch(
      /Who can answer Alice Example Managers above and administrators /,
    );
    expect(plain).not.toContain('aria-label="Remove: ');
    // Where who manages it is not shown, or has left, it is said by what they are.
    for (const manager of [null, { ...ALICE, status: "deactivated" as const }]) {
      const none = textOf(drawRunSettings({ people, manager }));
      expect(none).toMatch(/Who can answer Its managers and administrators /);
      expect(none).not.toContain("Managers above");
    }
    // Those named beside them each by what they are called, also one its reader sees by no other
    // rule and one who cannot answer now, and each with a way off.
    const costMembers = [costMember(BOB), costMember(CAROL, false)];
    const settings = { costs: [BOB.id, CAROL.id] };
    const named = drawRunSettings({ people, manager: ALICE, costMembers, settings });
    expect(count(named, 'aria-label="Remove: ')).toBe(2);
    expect(named).toContain('aria-label="Remove: bob"');
    expect(named).toContain('aria-label="Remove: carol"');
    expect(count(textOf(named), "cannot answer now")).toBe(1);
    expect(textOf(named)).toMatch(/carol · cannot answer now/);
    // Whoever names them reads what else it lets them answer, before and after.
    for (const drawn of [plain, named]) {
      expect(textOf(drawn)).toContain("They can answer what cannot be undone too.");
    }
    // Neither the account, nor whoever reports to it, however far below, nor who has left.
    const mira = { ...ALICE, id: idOf(70), kind: "agent" as const, managerId: ALICE.id };
    const below = { ...BOB, managerId: mira.id };
    const further = { ...BOB, id: idOf(71), managerId: BOB.id };
    const beside = { ...BOB, id: idOf(72), managerId: ALICE.id };
    const left = { ...CAROL, status: "deactivated" as const };
    expect(mayAnswerCosts(mira.id, [left, mira, below, further, beside])).toEqual([beside]);
    // The account reads every one of them, and takes nobody off.
    const own = drawRunSettings({ who: "account", costMembers, settings });
    expect(own).toMatch(/aria-label="Remove: bob"[^>]*disabled=""/);
    expect(own).toMatch(/aria-label="Remove: carol"[^>]*disabled=""/);
    // Where it decides itself nobody is named, and what cannot be undone is its supervisors'.
    const itself = drawRunSettings({ people, manager: ALICE, settings: { costs: "itself" } });
    expect(itself).toContain('<option value="itself" selected="">The account itself</option>');
    expect(textOf(itself)).toMatch(
      /Who answers what cannot be undone Alice Example Managers above and administrators /,
    );
    expect(textOf(itself)).not.toContain("Who can answer");
  });

  it("says of a product that works at a place a person made that it needs one, and of no other", () => {
    for (const [driver, needs] of [
      ["claude-cloud", "It needs one: make a session at the product's page"],
      ["codex-cloud", "It needs one: write the address of the environment's own page"],
    ] as const) {
      const drawn = textOf(drawRunSettings({ settings: { driver } }));
      expect(drawn).toContain(needs.replace("'", "&#x27;"));
      expect(drawn.split("It needs one")).toHaveLength(2);
    }
    expect(textOf(drawRunSettings({ settings: { driver: "codex" } }))).not.toContain(
      "It needs one",
    );
  });

  it("holds a name the provider gives to what the settings take of one, and says what that is", () => {
    const wrong = drawRunSettings({
      settings: {
        driver: "house",
        cloud: { environment: "env 1", repository: "web" },
      } as unknown as AgentSettings,
    });
    expect(count(wrong, 'aria-invalid="true"')).toBe(2);
    expect(textOf(wrong)).toContain("The address of the environment&#x27;s own page");
    // Half of an environment's id, and a running machine's own, as the steps refuse them.
    const half = `asenvcfg_${"0a".repeat(16)}`;
    for (const [environment, invalid] of [
      [half, 1],
      [`ccarenv_b64_${"Q2".repeat(12)}`, 1],
      [`0190a000-0000-7000-8000-00000000c0de~${half}`, 0],
    ] as const) {
      const drawn = drawRunSettings({
        settings: { driver: "codex-cloud", cloud: { environment } },
      });
      expect(count(drawn, 'aria-invalid="true"'), environment).toBe(invalid);
    }
    expect(textOf(wrong)).toContain("Written as owner/name.");
  });

  it("is said in Korean too", () => {
    const korean = drawnIn(
      KOREAN,
      <AgentRunSettings
        settings={{ ...KEPT, driver: "codex-cloud" }}
        hosting={{ up: true, hosted: true, waits: null, restingAt: HEARD, queuedAt: null }}
        who="supervisor"
        onSave={nothing}
      />,
    );
    expect(
      drawnIn(
        KOREAN,
        <AgentRunSettings settings={{}} moved={false} who="supervisor" onSave={nothing} />,
      ),
    ).toContain("데스크의 runner.json에 적힌 설정으로 실행됩니다.");
    for (const word of [
      "제품을 바꾸면 새 대화로 시작합니다.",
      "전달할 시크릿은 계정이 직접 정합니다.",
      "실행 위치",
      "매일 새로 시작",
      "콘솔 외에 깨우는 곳",
      KOREAN.messages.agents.page.settings.runs.hosting.rests,
      "표시 안 함",
      "저장",
    ]) {
      expect(korean).toContain(word);
    }
    expect(korean).not.toContain("How it runs");
  });

  it("lays a wake source ticked here on those somebody else changes meanwhile, each shown as it is sent", () => {
    /** The sources the form shows, and would send, once every step was taken. */
    const after = (...steps: readonly SourceStep[]): readonly string[] => {
      const seen: (readonly string[])[] = [];
      renderToStaticMarkup(<SourcesTicked steps={steps} onShown={(wake) => seen.push(wake)} />);
      return seen.at(-1) ?? [];
    };
    expect(after({ stands: [], tick: ["slack", true] })).toEqual(["slack"]);
    // Discord is added at the console while Slack is ticked here: both stay.
    expect(after({ stands: [], tick: ["slack", true] }, { stands: ["discord"] })).toEqual([
      "discord",
      "slack",
    ]);
    // One taken off there meanwhile stays off.
    expect(after({ stands: ["pager"], tick: ["slack", true] }, { stands: [] })).toEqual(["slack"]);
    // And what was added there is shown, and can be taken off here.
    expect(
      after(
        { stands: [], tick: ["slack", true] },
        { stands: ["discord"], tick: ["discord", false] },
        { stands: ["discord"] },
      ),
    ).toEqual(["slack"]);
  });

  it("says of a change every key it is of, whole, and a group with nothing in it where nothing is left", () => {
    const fields = settingFieldsOf(KEPT);
    expect(fields).toEqual({
      runs: "hosted",
      driver: "codex",
      conversation: "daily",
      wake: ["slack"],
      gatherEvery: "30",
      outsidersEvery: "",
      outsidersHour: "5",
      outsidersDay: "",
      cloudEnvironment: "env_1",
      cloudSession: "",
      cloudRepository: "",
      costs: "supervisors",
      costMembers: [],
    });
    expect(settingFieldsOf({})).toMatchObject({
      runs: "machine",
      driver: "claude",
      conversation: "continuous",
      wake: [],
    });
    // Nothing changed, nothing said: what another changed meanwhile stays.
    expect(settingsChangeOf(fields, {})).toEqual({});
    expect(settingsChangeOf({ ...fields, driver: "claude" }, { driver: "claude" })).toEqual({
      driver: "claude",
    });
    // A source more, with the console's own; the last one taken back is the default again.
    expect(
      settingsChangeOf({ ...fields, wake: ["slack", "discord"] }, { wake: ["slack", "discord"] }),
    ).toEqual({ wake: ["console", "slack", "discord"] });
    expect(settingsChangeOf({ ...fields, wake: [] }, { wake: [] })).toEqual({ wake: null });
    // Who decides what costs money: one word, the members named, or the default again.
    const costs = (changed: Partial<SettingFields>, stand: AgentSettings = {}) =>
      settingsChangeOf({ ...settingFieldsOf(stand), ...changed }, changed);
    expect(costs({ costs: "itself" }, { costs: [BOB.id] })).toEqual({ costs: "itself" });
    expect(costs({ costMembers: [BOB.id] })).toEqual({ costs: [BOB.id] });
    expect(costs({ costMembers: [] }, { costs: [BOB.id] })).toEqual({ costs: null });
    expect(costs({ costs: "supervisors" }, { costs: "itself" })).toEqual({ costs: null });
    // One bound changed says the whole of what is gathered, the others as they stand.
    expect(settingsChangeOf({ ...fields, outsidersDay: "40" }, { outsidersDay: "40" })).toEqual({
      gather: { every: 30, outsiders: { hour: 5, day: 40 } },
    });
    expect(
      settingsChangeOf(
        { ...fields, gatherEvery: "", outsidersHour: "" },
        { gatherEvery: "", outsidersHour: "" },
      ),
    ).toEqual({ gather: { outsiders: {} } });
    // A name is said without the room around it, and the last one cleared leaves none.
    expect(
      settingsChangeOf({ ...fields, cloudSession: " s-1 " }, { cloudSession: " s-1 " }),
    ).toEqual({ cloud: { environment: "env_1", session: "s-1" } });
    expect(settingsChangeOf({ ...fields, cloudEnvironment: "" }, { cloudEnvironment: "" })).toEqual(
      { cloud: {} },
    );
    // An environment is brought by the address of its page, here as in the steps.
    const cloudEnvironment = " https://chatgpt.com/settings/codex-cloud?configId=0a1%7Easenvcfg_1 ";
    expect(settingsChangeOf({ ...fields, cloudEnvironment }, { cloudEnvironment })).toEqual({
      cloud: { environment: "0a1~asenvcfg_1" },
    });
    const cloudSession = "claude.ai/code/session_01Ab.";
    expect(settingsChangeOf({ ...fields, cloudSession }, { cloudSession })).toEqual({
      cloud: { environment: "env_1", session: "https://claude.ai/code/session_01Ab" },
    });
    const cloudRepository = "https://github.com/acme/desk-mira.git";
    expect(settingsChangeOf({ ...fields, cloudRepository }, { cloudRepository })).toEqual({
      cloud: { environment: "env_1", repository: "acme/desk-mira" },
    });
  });

  it("clears what a field shows and no word of a later version beside it, whichever fields are cleared", () => {
    const LATER = {
      tone: "calm",
      wake: ["console", "slack"],
      gather: { every: 20, burst: 9, outsiders: { every: 15, hour: 5, day: 40, alone: 1 } },
      cloud: { environment: "env_1", session: "s-1", repository: "acme/web", region: "somewhere" },
      costs: [BOB.id],
    };
    const NOT_READ = ["cloud.region", "gather.burst", "gather.outsiders.alone", "tone"];
    const empty = settingFieldsOf({});
    const stands = settingFieldsOf(readAgentSettings(LATER).settings);
    const clearable = (Object.keys(empty) as (keyof SettingFields)[]).filter(
      (name) => empty[name].length === 0,
    );
    expect(clearable).toEqual([
      "wake",
      "gatherEvery",
      "outsidersEvery",
      "outsidersHour",
      "outsidersDay",
      "cloudEnvironment",
      "cloudSession",
      "cloudRepository",
      "costMembers",
    ]);
    // Each alone, and each with every other, as the console takes what the page sends.
    for (let some = 1; some < 2 ** clearable.length; some += 1) {
      const names = clearable.filter((_, at) => (some >> at) % 2 === 1);
      const cleared = Object.fromEntries(names.map((name) => [name, empty[name]]));
      const sent = restAgentSettingsInputSchema.parse({
        settings: settingsChangeOf({ ...stands, ...cleared }, cleared),
      });
      const after = readAgentSettings(changedSettings(LATER, sent.settings).settings);
      expect(settingFieldsOf(after.settings), names.join()).toEqual({ ...stands, ...cleared });
      expect([...after.notRead].sort(), names.join()).toEqual(NOT_READ);
    }
  });
});
