import {
  ENDED_TOKEN_DAYS,
  ERASURE_WAIT_DAYS,
  INVITATION_KEPT_DAYS,
  MAX_SAID_BEFORE,
  TRANSCRIPT_CONSOLE_DAYS,
  TRANSCRIPT_READ_DAYS,
  WORKSPACE_CLOSED_DAYS,
} from "./limits.js";
import { NOTIFICATIONS_KEPT_DAYS } from "./notifications.js";

// What the page of what the console keeps is made of (ADR-0347): rows one looks a thing up in,
// each a name and the few words of what there is of it, and lists of what goes and what stays.
// A language pack writes them, and takes the figures as they are given here.

/** A thing the page says is kept, or somebody who reads: a row under its name. */
export interface KeptRow {
  readonly name: string;
  /** What there is of it, each thing a few words. */
  readonly things: readonly string[];
  /** What the group says beside each of its rows: for how long it is kept, or who reads it. */
  readonly beside?: string | undefined;
  /** What a list cannot say, in a sentence or two. */
  readonly note?: string | undefined;
}

/** What goes, what stays, or what is out of the console's reach, once something is removed. */
export interface KeptFate {
  readonly name: string;
  /** What is to be known of all of it, in a few words. */
  readonly note?: string | undefined;
  readonly things: readonly string[];
}

/** The figures the page says, each by what it counts. */
export interface KeptFigures {
  /** How many days a notification is kept. */
  readonly notificationDays: number;
  /** How many days what a token was called is kept once the token has ended. */
  readonly endedTokenDays: number;
  /** How many days back whoever supervises an agent account reads its transcript, the account itself among them. */
  readonly supervisorDays: number;
  /** How many days back an administrator does. */
  readonly administratorDays: number;
  /** How many messages of before it go to an agent account with one. */
  readonly saidBefore: number;
  /** How many days pass before a member is erased. */
  readonly erasureDays: number;
  /** For how many days a workspace is closed before it may be deleted. */
  readonly closedDays: number;
  /** How many days what an invitation says of somebody is kept after its end. */
  readonly invitationDays: number;
}

/** The figures as the code keeps to them. */
export const KEPT_FIGURES: KeptFigures = {
  notificationDays: NOTIFICATIONS_KEPT_DAYS,
  endedTokenDays: ENDED_TOKEN_DAYS,
  supervisorDays: TRANSCRIPT_READ_DAYS,
  administratorDays: TRANSCRIPT_CONSOLE_DAYS,
  saidBefore: MAX_SAID_BEFORE,
  erasureDays: ERASURE_WAIT_DAYS,
  closedDays: WORKSPACE_CLOSED_DAYS,
  invitationDays: INVITATION_KEPT_DAYS,
};
