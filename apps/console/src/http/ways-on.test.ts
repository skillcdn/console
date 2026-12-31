import { describe, expect, it } from "vitest";
import { WAYS_ON } from "../../../../packages/console/src/cli/refusals.js";
import { REFUSALS } from "../refusals.js";

// Whoever is refused on the command line is told what to do about it right there, since no page
// of the command's help says a refusal (ADR-0167). A code that needs no more than the console's
// own words is named here, so that a new one is read by somebody before it is left at that.

/** The refusals whose own words say all there is to say. */
const PLAIN = `
internal not_found
agent.environment_not_found agent.exists agent.handle_taken agent.has_login
agent.invalid_manager agent.login_taken agent.no_hosting agent.no_move agent.own_command
agent.setting_own agent.setting_supervised agent.settings_too_large agent.sign_in_not_begun
agent.sign_in_not_linked agent.sign_in_unread agent.stopped agent.too_many_accounts
agent.too_many_environments agent.too_many_reports agent.unknown_host
auth.another_person auth.forbidden_origin auth.session_required
category.too_many
comment.empty comment.too_many comment.too_many_files
connect.agent_account_only connect.approved connect.not_found
decision.invalid_run decision.invalid_task decision.not_yours_to_relay decision.plugin_addressed
decision.too_many_deciders decision.too_many_files
document.invalid_path document.too_many_files document.too_many_versions
feed.too_many feed.unsettled
file.not_found file.store_unavailable
goal.invalid_dates
note.closed note.too_many
person.email_taken person.invalid_manager person.manager_required
picture.refused picture.unavailable
plugin.conflict plugin.disabled plugin.failed plugin.forbidden plugin.needs_consent
plugin.rate_limited plugin.required_by plugin.requires plugin.timeout plugin.too_many
plugin.unavailable
project.no_icon project.pack_connect_refused project.pack_token_refused
request.invalid request.too_large request.too_slow
run.too_many_artifacts
secret.approval_elsewhere secret.approval_not_found secret.in_words secret.own_session
secret.too_large secret.too_many secret.too_many_offers secret.unreadable
session.not_found
sign_in.expired
signal.not_offered signal.too_many
skills.unavailable
task.invalid_dates task.invalid_parent
team.key_taken team.name_taken team.not_a_member team.too_many
token.expiry_at_most token.not_found token.too_many
transcript.away transcript.event_not_found transcript.gap transcript.out_of_order
transcript.session_not_found transcript.session_over transcript.too_fast transcript.too_many
transcript.too_many_sessions transcript.unknown_file
wake.comes_again
workspace.closed workspace.identity_unavailable workspace.keeper_not_found workspace.pack_connect_refused
workspace.pack_token_refused workspace.suspended workspace.too_many_agents
workspace.too_many_people workspace.too_many_plugins workspace.unavailable
`
  .trim()
  .split(/\s+/);

/** What the command refuses by itself, in the form of the console's refusals. */
const OF_THE_COMMAND = ["console.outdated", "network"];

describe("what follows a refusal on the command line", () => {
  it("is the way on, or the code is named as one that needs none", () => {
    const known = new Set([...Object.keys(WAYS_ON), ...PLAIN]);
    expect(Object.keys(REFUSALS).filter((code) => !known.has(code))).toEqual([]);
  });

  it("is of codes there are, each named once", () => {
    const there = new Set([...Object.keys(REFUSALS), ...OF_THE_COMMAND]);
    expect([...Object.keys(WAYS_ON), ...PLAIN].filter((code) => !there.has(code))).toEqual([]);
    expect(PLAIN.filter((code) => Object.hasOwn(WAYS_ON, code))).toEqual([]);
    expect([...new Set(PLAIN)]).toEqual(PLAIN);
  });
});
