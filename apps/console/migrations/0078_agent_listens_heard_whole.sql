-- No conversation is heard whole (ADR-0216): the rows of before, a conversation said without
-- `off`, said nothing any more, and nothing keeps one since. A thread's place holds a colon.
DELETE FROM "agent_listens" WHERE NOT "off" AND position(':' in "place") = 0;
