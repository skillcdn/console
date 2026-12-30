import { TRANSCRIPT_COMPACTED_WORDS } from "@skillcdn/console/api";

// What of a session's events is looked up from afar (ADR-0233): those by which a turn, a
// conversation and the sub-agents of an agent account are told, found by an index that holds them
// alone (`events_marks_idx`, `indexes.ts`), wherever in months of events they lie. The index and
// the queries say it in the same words, or the database would not use the one for the other.

/**
 * What marks an event: a turn completed there and the product counted it, or did not; the
 * product compacted the conversation, by its fact or by the words a runner before 0.6.7 said it
 * in alone; or it says which sub-agents go on in the background, that one does, that one ended,
 * or that all were cut with their session (ADR-0321).
 */
export type TranscriptMark = "counted" | "completed" | "compacted" | "background";

/** The mark of a tool call a sub-agent made: whose it is, by the call that started the sub-agent. */
export const callMark = (parent: string): string => `by ${parent}`;
/** The longest name of a call that is a mark: an index takes no entry of any length, and no product names a call in so many letters. */
export const MAX_CALL_MARKED = 200;

/** A count as a fact says one: a whole number, which is the runner's word and read as data. */
export const COUNT_SAID = "^[0-9]{1,15}$";

/** The mark of a row of `transcript.events`, or null: an expression over its columns, with nothing of it a value. */
export const MARK_OF_EVENT = `(case
  when kind = 'status' and data->>'parent' is null and data->>'turn' = 'completed'
    then case when data->>'read' ~ '${COUNT_SAID}' then 'counted' else 'completed' end
  when kind = 'status' and data->>'parent' is null
    and (data->>'compacted' = 'true' or text = '${TRANSCRIPT_COMPACTED_WORDS}') then 'compacted'
  when kind = 'status' and (data ? 'over' or (data->>'parent' is null
    and jsonb_typeof(data->'cut') = 'string' and data->>'cut' <> 'back')) then 'background'
  when kind = 'tool_result' and data->>'background' = 'true' then 'background'
  when kind = 'tool_call' and length(data->>'parent') <= ${MAX_CALL_MARKED} then 'by ' || (data->>'parent')
end)`;
