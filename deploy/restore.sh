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
#   ./restore.sh --undo              what was live before the restored board is live again
#
#   --no-start                       leaves the console stopped, for files of another release that
#                                    are taken before it starts (upgrading.md, "Moving back")
#   --offline                        starts the console as install.sh --offline does
#   --again                          restores a backup once more, though the board that is live
#                                    was restored from that same backup
#
# Whatever stops it, it is run again: before the names are changed the board that was live is
# live, and after it the restored one is, which another run finds and starts. A bucket is
# restored by the store's own means, and the settings are a file: neither is this script's.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# The database the console opens, as compose.yaml names it; the one a backup is restored into;
# and what the names of those that were live begin with.
live=console
beside=console_restoring
before=console_before
undone=console_restored
migrations=drizzle.__drizzle_migrations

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
    -h | --help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) fail "unknown option: $1 (see --help)" ;;
    *) [ -z "$folder" ] || fail "one backup is restored at a time, and two were named (see --help)"; folder=$1 ;;
  esac
  shift
done

if $undo; then
  [ -z "$folder" ] && ! $copy || fail "--undo takes no backup: what was live before is in the database"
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
# MSYS, under which Git Bash runs on Windows, would rewrite what looks like a path.
export MSYS_NO_PATHCONV=1
box=$(docker compose ps -q --status running postgres </dev/null) || fail "docker does not answer for the installation in $here; the line above says why. The docker daemon has to run, and this user may have to be let use it"
if [ -z "$box" ]; then
  echo "starting the database, which does not run"
  docker compose up -d --wait postgres </dev/null || fail "the database did not start, and nothing was changed; its lines are in: (cd $here && docker compose logs postgres)"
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

# How the server stands, a fact a line: the moment, each database that is or was the board, with
# the comment on it and the room it takes, and who is signed in to one, the console itself
# (`own`) or somebody else (`guest`): a database that is held open cannot change its name.
facts=""
look() {
  facts=$(ask postgres "
    select 'moment ' || to_char(now() at time zone 'utc', 'YYYYMMDD_HH24MISS');
    select 'database ' || datname || ' ' || coalesce(shobj_description(oid, 'pg_database'), '') from pg_database where datname = '$live' or starts_with(datname, '${live}_') order by datname;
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
      t) echo "restore: this run was stopped after the names were changed. Run it again: it goes on from there" >&2 ;;
      f)
        $undo || inside dropdb -U console --if-exists --force "$beside" </dev/null >/dev/null 2>&1 || true
        if $stopped; then
          docker compose start api </dev/null >/dev/null 2>&1 || echo "restore: the console was stopped and did not start again: (cd $here && docker compose start api)" >&2
        fi
        echo "restore: the board that was live is live, as it was" >&2
        if [ -z "$(docker compose ps -q --status running api 2>/dev/null </dev/null)" ]; then
          echo "  Its console does not run: $here/install.sh starts it" >&2
        fi
        ;;
      *) echo "restore: the database does not answer, so how it stands is not known here. Nothing was removed; run this again once it does" >&2 ;;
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
  local who
  if [ -n "$(docker compose ps -q --status running api 2>/dev/null </dev/null)" ]; then
    echo "stopping the console"
    stopped=true
    docker compose stop api </dev/null >/dev/null 2>&1 || fail "the console could not be stopped"
  fi
  look
  nobody_else_in "$live"
  if [ -n "$(fact "own $live")" ]; then
    ask postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$live' and starts_with(application_name, 'console')" >/dev/null
    # A console that runs elsewhere signs in again at once, and would go on in the other board.
    sleep 3
    look
    who=$(fact "own $live")
    [ -z "$who" ] || fail "another console works in this database, a worker of its own or one on another host, and signed in again after it was ended here:
$who
  Stop it, and run this again"
  fi
  inside psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "begin; $1 commit;" </dev/null ||
    fail "the names of the databases were not changed; the line above says why"
  working=false
}

start_console() {
  if ! $start; then
    echo "The console is stopped, as asked: --no-start."
    return 0
  fi
  if ! bash "$here/install.sh" ${options[@]+"${options[@]}"}; then
    {
      echo "restore: the names are changed and the console did not start; the lines above say why."
      echo "  Mend what they name and run $here/install.sh again."
      $undo || echo "  Or put back the board that was live before: $0 --undo"
    } >&2
    exit 1
  fi
}

look
moment=$(fact moment)
# What this script writes on a database it restored, as its comment: when, and from which file.
mark=$(fact "database $live")
restored_at=$(printf '%s\n' "$mark" | sed -n 's/^restored by restore.sh at \([0-9_]*\) from [0-9a-f]*$/\1/p')
restored_from=$(printf '%s\n' "$mark" | sed -n 's/^restored by restore.sh at [0-9_]* from \([0-9a-f]*\)$/\1/p')

if $undo; then
  if there "$live"; then
    [ -n "$restored_at" ] || fail "nothing to undo: the board that is live is none this script restored. Where the console does not run, start it with $here/install.sh"
    back=${before}_$restored_at
    there "$back" || fail "the board that was live before this one, $back, is not here any more: undoing would leave no board, and nothing was changed"
    change="alter database $live rename to ${undone}_$restored_at; alter database $back rename to $live;"
    left="The restored board is kept, with what was written on it since: ${undone}_$restored_at."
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
  change_names "$change"
  echo "the board that was live before is live again (it was put aside as $back)"
  start_console
  [ -z "$left" ] || echo "$left"
  exit 0
fi

if there "$live" && there "$before"; then
  made=$(ask postgres "select to_char((pg_stat_file('base/' || oid || '/PG_VERSION')).modification at time zone 'utc', 'YYYYMMDD_HH24MISS') from pg_database where datname = '$before'")
  fail "a database $before is here from a restore made by hand, the board that was live before it. Give it a name with its moment, and run this again:
  (cd $here && docker compose exec -T postgres psql -U console -d postgres -c 'ALTER DATABASE $before RENAME TO ${before}_$made')
  Nothing was changed"
fi
if ! there "$live" && [ -n "$(fact kept)" ]; then
  fail "no database here has the name the console opens, $live, and these were live once:
$(fact kept)
  Give the last of them its name back with $0 --undo, and restore after that. Nothing was changed"
fi

digest=$(inside sha256sum <"$dump" | cut -c1-64)
[ ${#digest} -eq 64 ] || fail "$dump could not be read; nothing was changed"
if [ "$digest" = "$restored_from" ] && ! $again; then
  echo "the board that is live was restored from this backup already, at $restored_at (UTC): it is not restored a second time (--again does)"
  moment=$restored_at
else
  taken=$(inside pg_restore --list <"$dump" | tr -d '\r' | sed -n 's/^; *Archive created at //p') ||
    fail "$dump is not a whole backup that this database reads; the line above says why. Nothing was changed"
  nobody_else_in "$live"
  who=$(fact "[a-z]* $beside")
  [ -z "$who" ] || fail "another restore is at work here, in $beside:
$who
  Wait until it has ended, and run this again"

  # The whole file is read before anything is made, which a file that was cut short does not
  # pass; and what it says of each table becomes a question for the restored one, which names
  # the table where the rows are not as many.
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
  echo "  $0 --undo"
  echo "Once the restored board is seen to be right, and not before, this gives its room back:"
  echo "  (cd $here && docker compose exec -T postgres dropdb -U console ${before}_$moment)"
fi
others=$(fact kept | grep -v " ${before}_$moment," || true)
[ -z "$others" ] || printf 'Kept from earlier restores:\n%s\n' "$others"
