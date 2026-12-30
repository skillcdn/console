/**
 * Of the lines `s` of `pg_shdepend`, those about something that was made in the database. What
 * came with the server is in every database of it, numbered below 16384, with whatever the
 * server's own people granted on it to a role of theirs, in this database or in the one it was
 * made from. That gives nobody anything of what is kept here, and nobody here may take it back.
 * The schema `public` came with the server too and is what a console makes its own.
 */
export const MADE_THERE = `(s.objid >= 16384 or s.classid = 'pg_catalog.pg_namespace'::pg_catalog.regclass and s.objid in (select n.oid from pg_catalog.pg_namespace n where n.nspname = 'public'))`;
