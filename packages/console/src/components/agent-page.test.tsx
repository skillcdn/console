import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { aRunner, aSession, aStanding, HEARD, idOf } from "../testing/fixtures.js";
import {
  AgentJobList,
  AgentListenList,
  AgentMachineUse,
  AgentMachineUseAt,
  AgentRunnerFacts,
  AgentSessionList,
  AgentSessionsMore,
  AgentStateBadge,
  runnerMeasured,
  SessionOlder,
} from "./agent-page.js";

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  const WHEN = HEARD;
  const standing = aStanding;
  const runner = aRunner();
  const session = aSession;

  it("says how an agent stands in a word, and why and since when where there is room", () => {
    expect(drawn(<AgentStateBadge state={null} />)).toBe("");
    expect(drawn(<AgentStateBadge state={null} full />)).toContain(
      "No runner has been heard from yet",
    );
    // Where there is room, it says so in a badge, as an account that stands somehow does.
    expect(drawn(<AgentStateBadge state={null} full />)).toContain(">Not set up<");
    const brief = drawn(<AgentStateBadge state={standing("running", "started")} />);
    expect(brief).toContain("sc-badge-success");
    expect(brief).toContain(">Running<");
    expect(brief).not.toContain("since");
    // An account at work carries the dot of what is at work this moment, where it is said in a
    // word and where there is room alike; no other state does.
    expect(brief).toContain("sc-badge-live");
    expect(drawn(<AgentStateBadge state={standing("running", "started")} full />)).toContain(
      "sc-badge-live",
    );
    const full = drawn(<AgentStateBadge state={standing("refused", "model_refused")} full />);
    expect(full).toContain("sc-badge-warning");
    expect(full).toContain(">Refused<");
    // Since when stands right after the badge, whose state it is the moment of; then why.
    expect(full).toMatch(
      />Refused<\/span><span class="sc-note">since <time[^>]*>[^<]+<\/time> · the model refused · runner last heard from/,
    );
    // A reason said later under the state that stayed carries its own moment, and the state
    // keeps since when it stands: neither is shown as the other's.
    const later = drawn(
      <AgentStateBadge
        state={{
          ...standing("running", "completed"),
          since: "2026-11-08T08:41:00.000Z",
          reasonAt: "2026-11-10T14:02:11.000Z",
        }}
        full
      />,
    );
    expect(later).toMatch(
      /since <time[^>]*dateTime="2026-11-08T08:41:00\.000Z"[^>]*>[^<]+<\/time> · a turn completed \(<time[^>]*dateTime="2026-11-10T14:02:11\.000Z"[^>]*>[^<]+<\/time>\) · runner last heard from/,
    );
    // One the console keeps no moment for, a row of before, is shown with none.
    expect(
      drawn(<AgentStateBadge state={{ ...standing("running", "reset"), reasonAt: null }} full />),
    ).toContain(" · it began a new conversation · runner last heard from");
    // A reason the page has no words for is said as it came, as text.
    expect(drawn(<AgentStateBadge state={standing("failed", "<b>new</b>")} full />)).toContain(
      "&lt;b&gt;new&lt;/b&gt;",
    );
    for (const [state, word, tone] of [
      ["stopped", "Stopped", "neutral"],
      ["failed", "Failed", "danger"],
      ["unheard", "Not heard from", "warning"],
    ] as const) {
      const seen = drawn(<AgentStateBadge state={standing(state, "stop")} />);
      expect(seen).toContain(`>${word}<`);
      expect(seen).toContain(`sc-badge-${tone}`);
      expect(seen).not.toContain("sc-badge-live");
    }
    expect(full).not.toContain("sc-badge-live");
  });

  it("lists its sessions with how each ended and what it holds, and what its runner said of itself", () => {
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
    const facts = drawn(<AgentRunnerFacts runner={runner} />);
    expect(facts).toContain("<dt>Machine</dt><dd>mac-mini · Darwin 24.1.0</dd>");
    expect(facts).toContain("<dt>OS account</dt><dd>mira</dd>");
    // The product and its version, and no standing label for a version the driver was not
    // tried with: the runner says so on the record where something went wrong (ADR-0182).
    expect(facts).toContain(
      '<dt>Product</dt><dd><span class="sc-agent-product">Claude Code 2.1.0</span></dd>',
    );
    expect(facts).not.toContain("tried");
    expect(facts).toContain("8 of 10 delivered");
    // What keeps the runner is said only where a login session of its OS account does
    // (ADR-0292): nothing of one that said none, that outlives a login, or that no service keeps.
    expect(facts).not.toContain("Kept by");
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
    expect(drawn(<AgentRunnerFacts runner={null} />)).toContain("No runner has been heard from.");
    // What it measured of its machine and the jobs it runs are parts of their own (ADR-0298):
    // no fact of either stands among these.
    expect(
      drawn(
        <AgentRunnerFacts
          runner={{
            ...runner,
            load: {
              at: "2031-03-03T09:00:00.000Z",
              account: { processes: 41, memory: 3 * 1024 ** 3, cpu: 134, lasting: null },
            },
            jobs: [
              {
                name: "probe",
                every: 5,
                command: "probe --once",
                wake: "failure",
                ranAt: null,
                ended: null,
                since: null,
                skipped: 0,
              },
            ],
          }}
        />,
      ),
    ).toBe(facts);
  });

  it("says what its runner measured in two parts, the whole machine and the account's share, as what is in use (ADR-0293, ADR-0298)", () => {
    const GB = 1024 ** 3;
    const MB = 1024 ** 2;
    const at = "2031-03-03T09:00:00.000Z";
    const nothing = { processes: null, memory: null, cpu: null, lasting: null };
    // Nothing of a runner that said none, or of an account its system gives no figure of.
    expect(runnerMeasured(runner)).toBe(false);
    expect(runnerMeasured(null)).toBe(false);
    expect(runnerMeasured({ ...runner, load: { at, account: nothing } })).toBe(false);
    expect(drawn(<AgentMachineUse runner={{ ...runner, load: { at, account: nothing } }} />)).toBe(
      "",
    );
    expect(drawn(<AgentMachineUseAt runner={runner} />)).toBe("");
    const account = {
      processes: 41,
      memory: 3 * GB,
      cpu: 134,
      lasting: {
        count: 6,
        memory: 2300 * MB,
        named: [
          { name: "node", memory: 800 * MB, days: 17 },
          { name: "<b>helper</b>", memory: 400 * MB, days: 1 },
          { name: "node", memory: 300 * MB, days: 3 },
          { name: "python3", memory: 200 * MB, days: 2 },
          { name: "esbuild", memory: 100 * MB, days: 9 },
        ],
      },
    };
    // To whoever reads its runner and is answered nothing of the machine: the account's
    // figures in words, the work in cores, and no bar, since nothing says of how much.
    const own = drawn(<AgentMachineUse runner={{ ...runner, load: { at, account } }} />);
    expect(runnerMeasured({ ...runner, load: { at, account } })).toBe(true);
    expect(own).not.toContain("Whole machine");
    expect(own).toContain(
      '<section class="sc-agent-use-part" aria-label="This account · mira"><h3 class="sc-subtitle">This account · mira</h3>',
    );
    expect(own).toContain(
      '<span class="sc-progress-label">CPU</span><span class="sc-progress-figure">1.3 cores</span>',
    );
    expect(own).toContain(
      '<span class="sc-progress-label">Memory</span><span class="sc-progress-figure">3.0 GB</span>',
    );
    expect(own).not.toContain("sc-progress-track");
    expect(own).toContain('<p class="sc-fine">41 processes</p>');
    // What lasts is a table, the largest first, three before a press: a program's name is
    // text a runner sent, and stays text; two of one name are two rows.
    expect(own).toContain(
      'Running over a day, outside its session<span class="sc-badge sc-badge-warning">6 · 2.2 GB</span>',
    );
    expect(own).toContain(
      '<th scope="col">Program</th><th scope="col">Memory</th><th scope="col">Running for</th>',
    );
    expect(own).toContain('<th scope="row">node</th><td>800 MB</td><td>17 days</td>');
    expect(own).toContain(
      '<th scope="row">&lt;b&gt;helper&lt;/b&gt;</th><td>400 MB</td><td>1 day</td>',
    );
    expect(own).toContain('<th scope="row">node</th><td>300 MB</td><td>3 days</td>');
    expect(own).not.toContain("python3");
    expect(own).toContain(">Show 2 more of 2<");
    // The one the runner did not name is said once every one it named is shown.
    expect(own).not.toContain("the runner did not name");
    const few = drawn(
      <AgentMachineUse
        runner={{
          ...runner,
          load: {
            at,
            account: {
              ...account,
              lasting: { count: 3, memory: 1200 * MB, named: account.lasting.named.slice(0, 2) },
            },
          },
        }}
      />,
    );
    expect(few).not.toContain("Show ");
    expect(few).toContain('<p class="sc-fine-faint">and 1 more the runner did not name</p>');
    // The whole machine where it is answered, before the account's share and told apart from
    // it: its CPU over its memory, what is in use of each, as meters of no tone while under
    // four fifths; and the account's drawn against the same machine, so that the two are read
    // against one another.
    const both = drawn(
      <AgentMachineUse
        runner={{
          ...runner,
          load: {
            at,
            account: { ...account, lasting: { count: 0, memory: 0, named: [] } },
            machine: {
              cores: 8,
              cpu: 200,
              load: 2.31,
              memory: 16 * GB,
              free: 4 * GB,
              swap: 700 * MB,
            },
          },
        }}
      />,
    );
    expect(both).not.toContain("Running over a day");
    expect(both.indexOf("Whole machine")).toBeLessThan(both.indexOf("This account"));
    expect(both).toContain(
      '<h3 class="sc-subtitle">Whole machine</h3><div class="sc-progress"><div class="sc-progress-head"><span class="sc-progress-label">CPU</span><span class="sc-progress-note">8 cores</span><span class="sc-progress-figure">25%</span></div>',
    );
    expect(both).toContain('<rect class="sc-progress-used" width="25%" height="100%"></rect>');
    expect(both).toContain(
      '<span class="sc-progress-label">Memory</span><span class="sc-progress-figure">12 GB of 16 GB</span>',
    );
    expect(both).toContain('<rect class="sc-progress-used" width="75%" height="100%"></rect>');
    expect(both).toContain('<p class="sc-fine">swap 700 MB in use · load 2.31 over a minute</p>');
    expect(both).toContain(
      '<span class="sc-progress-label">CPU</span><span class="sc-progress-note">1.3 cores</span><span class="sc-progress-figure">17%</span>',
    );
    expect(both).toContain('<rect class="sc-progress-used" width="16.75%" height="100%"></rect>');
    expect(both).toContain(
      '<span class="sc-progress-label">Memory</span><span class="sc-progress-figure">3.0 GB of 16 GB</span>',
    );
    expect(both).toContain('<rect class="sc-progress-used" width="18.75%" height="100%"></rect>');
    expect(both).not.toContain("sc-progress-near");
    expect(both).not.toContain("sc-progress-full");
    // A meter warns from four fifths of what the machine has and says full from nine tenths
    // (ADR-0301), the machine's and the account's alike: here the machine's cores at 81% and
    // its memory at 94%, of which the account works 6.5 cores of 8 and holds a quarter.
    const near = drawn(
      <AgentMachineUse
        runner={{
          ...runner,
          load: {
            at,
            account: { ...account, cpu: 650, memory: 4 * GB, lasting: null },
            machine: {
              cores: 8,
              cpu: 648,
              load: 9.4,
              memory: 16 * GB,
              free: 1 * GB,
              swap: 0,
            },
          },
        }}
      />,
    );
    expect(near).toContain(
      '<h3 class="sc-subtitle">Whole machine</h3><div class="sc-progress sc-progress-near"><div class="sc-progress-head"><span class="sc-progress-label">CPU</span><span class="sc-progress-note">8 cores</span><span class="sc-progress-figure">81%</span></div>',
    );
    expect(near).toContain(
      '<div class="sc-progress sc-progress-full"><div class="sc-progress-head"><span class="sc-progress-label">Memory</span><span class="sc-progress-figure">15 GB of 16 GB</span></div>',
    );
    expect(near).toContain(
      '<div class="sc-progress sc-progress-near"><div class="sc-progress-head"><span class="sc-progress-label">CPU</span><span class="sc-progress-note">6.5 cores</span><span class="sc-progress-figure">81%</span></div>',
    );
    expect(near).toContain(
      '<div class="sc-progress"><div class="sc-progress-head"><span class="sc-progress-label">Memory</span><span class="sc-progress-figure">4.0 GB of 16 GB</span></div>',
    );
    // Whoever is not answered the machine reads no bar, and so no tone, whatever the account holds.
    const alone = drawn(
      <AgentMachineUse
        runner={{
          ...runner,
          load: { at, account: { ...account, cpu: 790, memory: 15 * GB, lasting: null } },
        }}
      />,
    );
    expect(alone).not.toContain("sc-progress-near");
    expect(alone).not.toContain("sc-progress-full");
    // A Windows runner says nothing of its account: the machine alone, with what the runtime
    // knows of it; and a share too small to round to one is said so.
    const windows = drawn(
      <AgentMachineUse
        runner={{
          ...runner,
          load: {
            at,
            account: nothing,
            machine: { cores: 1, cpu: 0, load: null, memory: 16 * GB, free: 4 * GB, swap: null },
          },
        }}
      />,
    );
    expect(windows).not.toContain("This account");
    expect(windows).toContain(
      '<span class="sc-progress-note">1 core</span><span class="sc-progress-figure">0%</span>',
    );
    expect(windows).not.toContain("swap");
    expect(
      drawn(
        <AgentMachineUse
          runner={{
            ...runner,
            load: {
              at,
              account: { ...nothing, cpu: 2 },
              machine: { cores: 8, cpu: 3, load: null, memory: null, free: null, swap: 0 },
            },
          }}
        />,
      ),
    ).toContain(
      '<span class="sc-progress-note">0.02 cores</span><span class="sc-progress-figure">under 1%</span>',
    );
    // When it was measured stands in the section's head.
    expect(drawn(<AgentMachineUseAt runner={{ ...runner, load: { at, account } }} />)).toMatch(
      /^<span class="sc-fine">measured <time class="sc-time" dateTime="2031-03-03T09:00:00\.000Z"[^>]*>[^<]+<\/time><\/span>$/,
    );
    const korean = drawnIn(
      KOREAN,
      <AgentMachineUse
        runner={{
          ...runner,
          load: {
            at,
            account,
            machine: { cores: 8, cpu: 200, load: 2.31, memory: 16 * GB, free: 4 * GB, swap: 0 },
          },
        }}
      />,
    );
    expect(korean).toContain('<h3 class="sc-subtitle">머신 전체</h3>');
    expect(korean).toContain('<span class="sc-progress-note">코어 8개</span>');
    expect(korean).toContain('<span class="sc-progress-figure">12 GB / 16 GB</span>');
    expect(korean).toContain('<p class="sc-fine">스왑 사용 없음 · 1분 평균 부하 2.31</p>');
    expect(korean).toContain('<h3 class="sc-subtitle">이 계정 · mira</h3>');
    expect(korean).toContain('<span class="sc-progress-note">코어 1.3개</span>');
    expect(korean).toContain(
      '세션 밖에서 하루 넘게 실행 중<span class="sc-badge sc-badge-warning">6개 · 2.2 GB</span>',
    );
    expect(korean).toContain('<th scope="row">node</th><td>800 MB</td><td>17일</td>');
    expect(korean).toContain(">2개 중 2개 더 보기<");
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
    const past = session({
      id: idOf("a2"),
      older: { upTo: 4, kept: "away" },
    });
    const whole = session({
      id: idOf("a3"),
      away: true,
      older: { upTo: 12, kept: "away" },
    });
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
      // A place is the account's own word: it is shown as words, whatever it spells.
      { source: "<b>chat</b>", place: "<i>room</i>", off: false, at: WHEN },
    ];
    const seen = drawn(<AgentListenList listens={listens} />);
    expect(seen).toContain(
      '<ul class="sc-divided sc-agent-secret-list" aria-label="Where it listens">',
    );
    // Each as the command names it, with what it is: a conversation left out of what is
    // gathered, a thread followed, a thread let go.
    const row = (place: string, kind: string) =>
      new RegExp(
        `<li class="sc-small sc-agent-secret"><code class="sc-agent-listen-place">${place}</code><span class="sc-muted">${kind} · <time[^>]*>[^<]+</time></span></li>`,
      );
    expect(seen).toMatch(row("slack:C0123ABCD", "Left out of what is gathered"));
    expect(seen).toMatch(row("slack:C0123ABCD:1762800000\\.000100", "Thread followed"));
    expect(seen).toMatch(row("slack:C0456EFGH:1762800111\\.000200", "Thread let go"));
    expect(seen).toContain("&lt;b&gt;chat&lt;/b&gt;:&lt;i&gt;room&lt;/i&gt;");
    expect(seen).not.toContain("<b>chat</b>");
    // Read here, and changed nowhere here; the page hands a person no command (ADR-0184).
    expect(seen).toContain(
      "The threads it follows or let go, and the conversations left out of what is gathered for it. Read here.",
    );
    expect(seen).not.toContain("console agent");
    expect(seen).not.toContain("<form");
    expect(seen).not.toContain("<button");
    expect(seen).not.toContain("<input");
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
          ]}
        />,
      ),
    ).toMatch(/모아서 받는 내용에서 제외.*스레드 팔로우 중.*여기서는 볼 수만 있습니다\./);
    expect(korean(<AgentListenList listens={[]} />)).toContain("계정이 직접 정한 곳이 없습니다.");
    expect(korean(<AgentListenList listens={undefined} failed />)).toContain(
      "듣는 곳을 불러오지 못했습니다.",
    );
  });
});
