#!/usr/bin/env bash
# Restores a backup of the installation beside this script (upgrading.md, "Restoring a backup"),
# and never loses the board that is live. The backup is read whole first and restored into a
# database of its own, while the console goes on; it is held to the rows the backup says it has;
# and only then the two databases change names, in one transaction. What was live is kept under a
# name with the moment, and this script never removes it: it prints the command that does.
#
#   ./restore.sh <folder>            the folder holds console-backup.dump and console-backup-roles.sql
#   ./restore.sh --copy <file>       the copy of a workspace, which becomes this console's board
#                                    (moving.md); no file of roles comes with one
#   ./restore.sh --undo [<moment>]   what was live before the last restore is live again. A restore
#                                    before that one is undone after it, by its moment, as the
#                                    script prints it: --undo alone never goes on to an earlier one
#
#   --no-start                       leaves the console stopped, for files of another release that
#                                    are taken before it starts (upgrading.md, "Moving back"). A
#                                    board of this same backup that a later release has moved since
#                                    is put aside, and the backup is restored once more
#   --offline                        starts the console as install.sh --offline does
#   --again                          restores a backup once more, though the board that is live
#                                    was restored from that same backup
#
# Whatever stops it, it is run again: before the names are changed the board that was live is
# live, and after it the restored one is, which another run finds and starts; and an undo that was
# made is found by the words it leaves on the board it brought back. One run at a time works here:
# another one says so and changes nothing. A bucket is restored by the store's own means, and the
# settings are a file: neither is this script's.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# The two as a shell reads them back, a space in the path among them, for the commands printed here.
at=$(printf '%q' "$here")
case "$0" in
  */*) me=$(printf '%q' "$0") ;;
  *) me=$(printf '%q' "./$0") ;;
esac
[ -x "$0" ] || me="bash $me"
# The database the console opens, as compose.yaml names it; the one a backup is restored into;
# and what the names of those that were live begin with.
live=console
beside=console_restoring
before=console_before
undone=console_restored
migrations=drizzle.__drizzle_migrations
# The number of the lock a run holds, which means nothing but that.
lock=1919251315

folder=""
undo=false
copy=false
again=false
start=true
options=()
# A workspace's copy belongs to a role that stays where it was: all of it is the console's here.
owners=()

fail() {
  echo "restore: $*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --undo) undo=true ;;
    --copy) copy=true ;;
    --again) again=true ;;
    --no-start) start=false ;;
    --offline) options+=(--offline) ;;
    -h | --help) sed -n '/^#!/d; /^#/!q; p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) fail "unknown option: $1 (see --help)" ;;
    *) [ -z "$folder" ] || fail "one backup is restored at a time, and two were named (see --help)"; folder=$1 ;;
  esac
  shift
done

if $undo; then
  [[ $copy = false && $folder =~ ^([0-9]{8}_[0-9]{6})?$ ]] || fail "--undo takes no backup, since what was live before is in the database: it is given nothing, or the moment of the restore to undo, as 20270131_235959 (see --help)"
elif $copy; then
  [ -n "$folder" ] || fail "name the file that is the workspace's copy (see --help)"
  dump=$folder
  [ -s "$dump" ] || fail "$dump is not there or is empty: name the file the copy of the workspace was written to. Nothing was changed"
  dump=$(cd "$(dirname "$dump")" && pwd)/$(basename "$dump")
else
  [ -n "$folder" ] || fail "name the folder that holds the backup (see --help)"
  [ -d "$folder" ] || fail "there is no folder $folder: name the one that holds the backup's files"
  folder=$(cd "$folder" && pwd)
  dump=$folder/console-backup.dump
  roles=$folder/console-backup-roles.sql
  for file in "$dump" "$roles"; do
    [ -s "$file" ] || fail "$file is not there or is empty, and a backup has both (upgrading.md, \"A backup\"). Nothing was changed"
  done
fi

command -v docker >/dev/null 2>&1 || fail "docker is not installed"
cd "$here"
# Another folder's installation may stand under this one's name: its board is not this folder's
# to put aside, and the script says so.
bash "$here/install.sh" --whose || fail "nothing was changed"
# MSYS, under which Git Bash runs on Windows, would rewrite what looks like a path.
export MSYS_NO_PATHCONV=1
box=$(docker compose ps -q --status running postgres </dev/null) || fail "docker does not answer for the installation in $here; the line above says why. The docker daemon has to run, and this user may have to be let use it"

# The database the console is started with, by the compose files and the settings that are here, an
# operator's own among them: a board that is restored beside it is one that nothing opens. It is
# asked of the console's own services, since one an operator runs beside them may open another.
# Its host and its name are taken out of the configuration and nothing else, which holds every
# secret.
opens=$(docker compose config --format json api migrate </dev/null | tr -d '\r' |
  sed -nE 's#^.*"DATABASE_URL": *"[a-z]+://([^"]*@)?([^@/":]+)(:[0-9]+)?/([^@/"?]+)["?].*$#\4 on the host \2#p' | sort -u) ||
  fail "docker does not say which database the console is started with; the line above says why. Nothing was changed"
opens=${opens//$'\n'/ and }
[ "$opens" = "$live on the host postgres" ] ||
  fail "this script restores the database $live of the installation's own postgres, and the console here is started with ${opens:-one the compose files do not name in DATABASE_URL}: a board restored here is one it would not open. Nothing was changed"

if [ -z "$box" ]; then
  echo "starting the database, which does not run"
  docker compose up -d --wait postgres </dev/null || fail "the database did not start, and nothing was changed; its lines are in: (cd $at && docker compose logs postgres)"
  box=$(docker compose ps -q --status running postgres </dev/null)
fi

# A command in the database's container, which has every tool of PostgreSQL. It reads this
# script's input only where it is given a file.
inside() {
  docker exec -i "$box" "$@"
}

# What one statement answers at a database, a value a line.
ask() {
  inside psql -X -q -At -U console -d "$1" -v ON_ERROR_STOP=1 -c "$2" </dev/null | tr -d '\r'
}

# One run at a time: a session of its own, open for as long as this script is, holds a lock that
# the next run asks for. The server lets go of it as the session ends, however the script does; so
# a run that was stopped a moment ago may hold it still, and is waited for a little.
alone() {
  local name="restore.sh $$-$RANDOM" since=$SECONDS holder
  exec 9> >(trap '' HUP INT TERM; inside psql -X -q -At -U console -d postgres >/dev/null 2>&1)
  while :; do
    # In a shell of its own, which alone ends where the session is gone.
    (printf "set application_name = '%s'; select pg_try_advisory_lock(%s);\n" "$name" "$lock" >&9) 2>/dev/null || true
    holder=$(ask postgres "select application_name || ', since ' || to_char(backend_start at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC' from pg_locks join pg_stat_activity using (pid) where locktype = 'advisory' and classid = 0 and objid = $lock and granted") ||
      fail "the database does not answer; the line above says why"
    case "$holder" in
      "$name,"*) return 0 ;;
      "") [ $((SECONDS - since)) -lt 120 ] || fail "the database keeps no session open for this script; its lines are in: (cd $at && docker compose logs postgres). Nothing was changed" ;;
      *) [ $((SECONDS - since)) -lt 20 ] || fail "another run of this script is at work here (${holder#restore.sh }), and nothing was changed. Wait until it has ended, and run this again" ;;
    esac
    sleep 1
  done
}

# How the server stands, a fact a line: the moment, each database that is or was the board, with
# the comment on it and the room it takes, and who is signed in to one, the console itself
# (`own`) or somebody else (`guest`): a database that is held open cannot change its name.
facts=""
look() {
  facts=$(ask postgres "
    select 'moment ' || to_char(now() at time zone 'utc', 'YYYYMMDD_HH24MISS');
    select 'database ' || datname || ' ' || translate(coalesce(shobj_description(oid, 'pg_database'), ''), E'\r\n', '  ') from pg_database where datname = '$live' or starts_with(datname, '${live}_') order by datname;
    select 'kept   ' || datname || ', ' || pg_size_pretty(pg_database_size(oid)) from pg_database where starts_with(datname, '$before') or starts_with(datname, '$undone') order by right(datname, 15);
    select case when starts_with(application_name, 'console') then 'own ' else 'guest ' end || datname || '   '
        || coalesce(nullif(application_name, ''), 'a program that gives no name') || ', as ' || usename
        || coalesce(' from ' || host(client_addr), ' inside the database''s container')
        || ', since ' || to_char(backend_start at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC (process ' || pid || ')'
      from pg_stat_activity where (datname = '$live' or starts_with(datname, '${live}_')) and backend_type = 'client backend' order by backend_start") ||
    fail "the database does not answer; the line above says why"
}

fact() {
  printf '%s\n' "$facts" | sed -n "s/^$1 //p"
}

there() {
  [ -n "$(printf '%s\n' "$facts" | sed -n "/^database $1 /p")" ]
}

nobody_else_in() {
  local who
  who=$(fact "guest $1")
  [ -z "$who" ] || fail "somebody works in the database $1, which cannot change its name while it is held open:
$who
  Close those programs, a psql or a backup that is being taken say, and run this again"
}

# The containers of the console that are not at rest, each with how it stands. One that fails and
# is started again and again is among them, as is a `migrate` that an earlier run left at work.
awake() {
  local ids
  ids=$(docker compose ps --all --quiet api migrate </dev/null) || fail "docker does not say whether the console runs; the line above says why"
  [ -n "$ids" ] || return 0
  # shellcheck disable=SC2086
  docker inspect --format '{{.Name}} is {{.State.Status}}' $ids </dev/null |
    tr -d '\r' | sed -E '/ is (created|exited|dead|removing)$/d; s|^/|  |' ||
    fail "docker does not say whether the console runs; the line above says why"
}

# Stops the console, and says nothing of it that was not asked: of its containers, and then of the
# database, in which a console that runs elsewhere is signed in.
stop_console() {
  local who
  who=$(awake)
  if [ -n "$who" ]; then
    echo "stopping the console"
    stopped=true
    docker compose stop api migrate </dev/null >/dev/null 2>&1 || fail "the console could not be stopped"
    who=$(awake)
    [ -z "$who" ] || fail "the console could not be stopped:
$who"
  fi
  look
  [ -n "$(fact "own $live")" ] || return 0
  ask postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$live' and starts_with(application_name, 'console')" >/dev/null
  # A console that runs elsewhere signs in again at once, and would go on in the other board.
  sleep 3
  look
  who=$(fact "own $live")
  [ -z "$who" ] || fail "another console works in this database, a worker of its own or one on another host, and signed in again after it was ended here:
$who
  Stop it, and run this again"
}

# Run on every way out. Up to the change of names nothing that was live is touched, so what this
# run made is taken away and the console it stopped is started; whether the names were changed
# is asked of the database, since a run may be stopped at that very moment.
working=false
stopped=false
is_done=""
leaving() {
  local status=$? answer
  trap '' HUP INT TERM
  trap - EXIT
  if $working; then
    answer=$(ask postgres "$is_done" 2>/dev/null) || answer=""
    case "$answer" in
      t)
        # Told --again, another run would restore the backup a time more.
        ! $again || again=", without --again"
        echo "restore: this run was stopped after the names were changed. Run it again${again#false}: it goes on from there" >&2
        ;;
      f)
        $undo || inside dropdb -U console --if-exists --force "$beside" </dev/null >/dev/null 2>&1 || true
        if $stopped; then
          docker compose start api </dev/null >/dev/null 2>&1 || echo "restore: the console was stopped and did not start again: (cd $at && docker compose start api)" >&2
        fi
        echo "restore: the board that was live is live, as it was" >&2
        if [ -z "$(docker compose ps -q --status running api 2>/dev/null </dev/null)" ]; then
          echo "  Its console does not run: $at/install.sh starts it" >&2
        fi
        ;;
      *)
        echo "restore: the database does not answer, so how it stands is not known here. Nothing was removed; run this again once it does" >&2
        ! $stopped || echo "  The console is stopped, and stays so until then" >&2
        ;;
    esac
  fi
  exit "$status"
}
trap leaving EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Changes the names, with the console stopped and its sessions ended. All statements are one
# transaction: a stop at any moment leaves the names of before or those of after.
change_names() {
  stop_console
  nobody_else_in "$live"
  inside psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "begin; $1 commit;" </dev/null ||
    fail "the names of the databases were not changed; the line above says why"
}

# The end of every way through: the console runs on the board that is live, or is stopped.
start_console() {
  if ! $start; then
    stop_console
    working=false
    echo "The console is stopped, as asked: --no-start."
    return 0
  fi
  if ! bash "$here/install.sh" ${options[@]+"${options[@]}"} 9>&-; then
    {
      echo "restore: the names are changed and the console did not start; the lines above say why."
      echo "  Mend what they name and run $at/install.sh again."
      $undo || echo "  Or put back the board that was live before: $me --undo $moment"
    } >&2
    working=false
    exit 1
  fi
  working=false
}

# What is kept of the boards that were live, but for the one named, which was spoken of already.
others_kept() {
  local others
  look
  others=$(fact kept | grep -v " $1," || true)
  [ -z "$others" ] || printf 'Kept from earlier restores:\n%s\n' "$others"
}

# An undo that finds its work done: it changes nothing, and starts the console where the run
# before was stopped ahead of that.
undone_already() {
  echo "$1, and nothing is changed"
  if $start && [ -n "$(docker compose ps -q --status running api </dev/null)" ]; then
    echo "Its console runs."
  else
    start_console
  fi
  if [ -n "$restored_at" ] && there "${before}_$restored_at"; then
    echo "The board that is live is itself of a restore, the one of $restored_at. To undo that one too:"
    echo "  $me --undo $restored_at"
  fi
  others_kept "${before}_$restored_at"
  exit 0
}

alone
look
moment=$(fact moment)
# What this script writes on a database, as its comment, and what goes with it under every name:
# on one it restored, when and from which file; and behind that, on one an undo brought back, the
# name it was put aside under, which holds the moment of the restore that was undone.
mark=$(fact "database $live")
restored_at=$(printf '%s\n' "$mark" | sed -nE 's/^restored by restore.sh at ([0-9_]+) from [0-9a-f]+(, brought back from .*)?$/\1/p')
restored_from=$(printf '%s\n' "$mark" | sed -nE 's/^restored by restore.sh at [0-9_]+ from ([0-9a-f]+)(, brought back from .*)?$/\1/p')
brought_from=$(printf '%s\n' "$mark" | sed -nE 's/^(.*, )?brought back from ([a-z0-9_]+)$/\2/p')

if $undo; then
  asked=$folder
  if there "$live"; then
    # The last restore, where none is named; and where that one was undone, it stays at that.
    if [ -z "$asked" ]; then
      case "$brought_from" in
        "") asked=$restored_at ;;
        "${before}_"*) undone_already "the last restore, of ${brought_from#"${before}_"}, is undone already" ;;
        *) undone_already "the board that was put aside as $brought_from is live again already" ;;
      esac
    fi
    [ -n "$asked" ] || fail "nothing to undo: the board that is live is none this script restored. Where the console does not run, start it with $at/install.sh"
    if [ "$asked" != "$restored_at" ]; then
      if [ "$brought_from" = "${before}_$asked" ] || there "${undone}_$asked"; then
        undone_already "the restore of $asked is undone already"
      fi
      fail "the board that is live is none of a restore of $asked${restored_at:+, but of the one of $restored_at, which is undone first: $me --undo $restored_at}. Nothing was changed"
    fi
    back=${before}_$restored_at
    there "$back" || fail "the board that was live before this one, $back, is not here any more: undoing would leave no board, and nothing was changed"
    change="alter database $live rename to ${undone}_$restored_at; alter database $back rename to $live;"
    left="The restored board is kept, with what was written on it since: ${undone}_$restored_at."
  elif [ -n "$asked" ]; then
    fail "no database here has the name the console opens, $live, so there is no restore to undo by its moment: $me --undo gives the board that was live last its name back. Nothing was changed"
  else
    # No board has the name the console opens, as after a restore made by hand that stopped
    # half-way: the one that was live last is given it. A name without a moment is of such a
    # restore, and this script makes none beside it, so it is the last.
    if there "$before"; then
      back=$before
    else
      back=$(fact kept | sed -n '$s/^ *\([a-z0-9_]*\),.*/\1/p')
    fi
    [ -n "$back" ] || fail "there is no database $live here, and none that was put aside: nothing to undo"
    change="alter database $back rename to $live;"
    left=""
  fi
  [ "$(ask "$back" "select to_regclass('$migrations') is not null")" = t ] ||
    fail "$back is not a console's database, so undoing would leave no board; nothing was changed"
  nobody_else_in "$back"
  working=true
  is_done="select not exists (select from pg_database where datname = '$back')"
  # In the same transaction the board says from where it was brought back, behind what it said.
  change_names "$change
    do \$\$ begin execute format('comment on database $live is %L', concat_ws(', ',
      nullif(regexp_replace((select shobj_description(oid, 'pg_database') from pg_database where datname = '$live'), '(^|, )brought back from [a-z0-9_]+\$', ''), ''),
      'brought back from $back')); end \$\$;"
  echo "the board that was live before is live again (it was put aside as $back)"
  start_console
  [ -z "$left" ] || echo "$left"
  exit 0
fi

if there "$live" && there "$before"; then
  made=$(ask postgres "select to_char((pg_stat_file('base/' || oid || '/PG_VERSION')).modification at time zone 'utc', 'YYYYMMDD_HH24MISS') from pg_database where datname = '$before'")
  fail "a database $before is here from a restore made by hand, the board that was live before it. Give it a name with its moment, and run this again:
  (cd $at && docker compose exec -T postgres psql -U console -d postgres -c 'ALTER DATABASE $before RENAME TO ${before}_$made')
  Nothing was changed"
fi
if ! there "$live" && [ -n "$(fact kept)" ]; then
  fail "no database here has the name the console opens, $live, and these were live once:
$(fact kept)
  Give the last of them its name back with $me --undo, and restore after that. Nothing was changed"
fi

# Reads the backup whole, before anything is made, which a file that was cut short does not pass;
# and what it says of each table becomes a question for the restored one, which names the table
# where the rows are not as many.
questions=""
read_backup() {
  local taken
  [ -z "$questions" ] || return 0
  taken=$(inside pg_restore --list <"$dump" | tr -d '\r' | sed -n 's/^; *Archive created at //p') ||
    fail "$dump is not a whole backup that this database reads; the line above says why. Nothing was changed"
  echo "reading the backup of $taken"
  # shellcheck disable=SC2016
  questions=$(inside bash -o pipefail -c 'pg_restore --data-only -f - | awk "$0"' '
    rows >= 0 && $0 == "\\." {
      literal = table; gsub("\047", "\047\047", literal)
      print "select \047" literal "\047 where (select count(*) from only " table ") <> " rows ";"
      tables++; all += rows; rows = -1; next
    }
    rows >= 0 && inside { rows++; next }
    substr($0, 1, 5) == "COPY " && substr($0, length($0) - 11) == " FROM stdin;" {
      # The name ends at the first space that is not between quotes.
      quotes = 0
      for (at = 6; at <= length($0); at++) {
        one = substr($0, at, 1)
        if (one == "\"") quotes++
        if (one == " " && quotes % 2 == 0) break
      }
      table = substr($0, 6, at - 6); rows = 0; inside = 1
    }
    END { print "-- " all + 0 " rows in " tables + 0 " tables" }
  ' <"$dump" | tr -d '\r') || fail "$dump is not a whole backup: it could not be read to its end. Nothing was changed"
  case "$questions" in
    *"from only $migrations) <> 0;"*) fail "$dump holds no release's schema, so it is not a backup of a console that ran; nothing was changed" ;;
    *"from only $migrations) <> "*) ;;
    *) fail "$dump is not a backup of a console's database; nothing was changed" ;;
  esac
}

# Whether the live board, of this same backup, is still at the migrations the backup holds, and so
# is a board that the release of the backup knows.
as_in_the_backup() {
  local held
  held=$(printf '%s\n' "$questions" | sed -n "s/.* from only $migrations) <> \([0-9]*\);.*/\1/p")
  [ "$(ask "$live" "select count(*) from $migrations")" = "$held" ]
}

digest=$(inside sha256sum <"$dump" | cut -c1-64)
[ ${#digest} -eq 64 ] || fail "$dump could not be read; nothing was changed"
restored=false
if [ "$digest" = "$restored_from" ] && ! $again; then
  restored=true
  if ! $start; then
    # Files of another release may be taken next, which know the board of the backup and none that
    # a later release has moved since. A `migrate` may be at that, so it is asked again once the
    # console is stopped.
    read_backup
    if as_in_the_backup; then
      stop_console
    fi
    if ! as_in_the_backup; then
      echo "the board that is live was restored from this backup, at $restored_at (UTC), and a later release has moved it since: the backup is restored once more"
      restored=false
    fi
  fi
fi
if $restored; then
  echo "the board that is live was restored from this backup already, at $restored_at (UTC): it is not restored a second time (--again does)"
  moment=$restored_at
else
  nobody_else_in "$live"
  who=$(fact "[a-z]* $beside")
  [ -z "$who" ] || fail "another restore is at work here, in $beside:
$who
  Wait until it has ended, and run this again"
  read_backup
  mark="restored by restore.sh at $moment from $digest"
  is_done="select exists (select from pg_database where datname = '$live' and shobj_description(oid, 'pg_database') = '$mark')"
  working=true
  echo "restoring $(printf '%s\n' "$questions" | sed -n 's/^-- //p') beside the live board, which goes on meanwhile"
  # A copy an earlier run began and did not end holds nothing but a part of a backup.
  inside dropdb -U console --if-exists "$beside" </dev/null >/dev/null || fail "what an earlier run began, $beside, could not be taken away"
  if $copy; then
    owners=(--no-owner --no-privileges)
  else
    # The roles that are here already are refused as such (42710), and the others are made.
    said=$(inside psql -X -q -U console -d postgres -v VERBOSITY=verbose <"$roles" 2>&1 >/dev/null) || fail "the roles of $roles were not made: $said"
    said=$(printf '%s\n' "$said" | grep 'ERROR: ' | grep -v ' 42710: ' || true)
    [ -z "$said" ] || fail "a role of $roles was not made: $said"
  fi
  inside createdb -U console -T template0 "$beside" </dev/null || fail "no database was made to restore into"
  inside pg_restore -U console -d "$beside" ${owners[@]+"${owners[@]}"} --exit-on-error <"$dump" || fail "the backup was not restored; the line above says why"
  said=$(printf '%s\n' "$questions" | inside psql -X -q -At -U console -d "$beside" -v ON_ERROR_STOP=1 | tr -d '\r') || fail "the restored board could not be looked through"
  [ -z "$said" ] || fail "the restored board does not hold what the backup does, in: $(printf '%s\n' "$said" | tr '\n' ' ')"

  change="alter database $beside rename to $live; comment on database $live is '$mark';"
  if there "$live"; then
    change="alter database $live rename to ${before}_$moment; $change"
  fi
  change_names "$change"
  echo "the board of the backup is live"
fi

start_console
look
if there "${before}_$moment"; then
  echo
  echo "What was live until this restore is kept whole, as ${before}_$moment. To have it back:"
  echo "  $me --undo $moment"
  echo "Once the restored board is seen to be right, and not before, this gives its room back:"
  echo "  (cd $at && docker compose exec -T postgres dropdb -U console ${before}_$moment)"
fi
others_kept "${before}_$moment"
