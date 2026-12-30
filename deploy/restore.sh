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
#   --no-room-check                  begins though the disk has less room than the backup's board is
#                                    reckoned to take. It is ended all the same before the room is
#
# Whatever stops it, it is run again: before the names are changed the board that was live is
# live, and after it the restored one is, which another run finds and starts; and an undo that was
# made is found by the words it leaves on the board it brought back. One run at a time works here:
# another one says so and changes nothing. A bucket is restored by the store's own means, and the
# settings are a file: neither is this script's.
set -euo pipefail

# Two rules hold it together, for whoever changes it. What can be asked before anything is made is
# asked before: the room, whose database it is, who is signed in to it. And every way out says what
# is true of the live board, in one place (`leaving`), which asks the database only once nothing of
# this run is at work there any more.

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
# What is left free of the disk, whatever a restore takes: a server that cannot write its own log
# stops, and does not start again. 128 MB, in kilobytes as df counts them.
least=131072

folder=""
undo=false
copy=false
again=false
start=true
measured=true
options=()
# A workspace's copy belongs to a role that stays where it was: all of it is the live board's owner's here.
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
    --no-room-check) measured=false ;;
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
  names=$folder/console-backup-roles.sql
  for file in "$dump" "$names"; do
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

# How far a run is, for its way out: whether it is the one at work here and saw how the boards
# stand; whether it made something, so that `is_done` asks the database if the names are changed;
# whether the console was told to stop or to start; and whether the last word was said already.
run="restore.sh $$-$RANDOM"
mine=false
working=false
stopped=false
starting=false
told=false
is_done=""
moment=""
kept=""
box=""
# The containers of the console that ran and were stopped, and the services they are of.
ran=""
ran_of=""
logs="its lines are in: (cd $at && docker compose logs postgres). Where they say that no space is left on the device, it comes back once the disk has room"

# A command in the database's container, which has every tool of PostgreSQL. It reads this
# script's input only where it is given a file.
inside() {
  docker exec -i "$box" "$@"
}

# The same for what makes or changes something. It goes on in the container though this script is
# stopped, which ends the `docker` here alone: so its session has a name, and is ended by it.
work() {
  docker exec -i -e PGAPPNAME="$run at work" "$box" "$@"
}

# And for what takes room by the gigabyte, looked after as it goes: its sessions are ended while
# the disk still has what the server needs, and why is said there and then. An exit code would not
# do: a docker may lose it where a command ends before it has read what it is given.
watched() {
  # shellcheck disable=SC2016
  work bash -c '
    least=$1 tables=$2 log=$3 end=$4 said=$5
    shift 5
    "$@" <&0 &
    while kill -0 $! 2>/dev/null; do
      if df -Pk "$tables" "$log" | awk -v least="$least" "NR > 1 && \$(NF - 2) < least { short = 1 } END { exit !short }"; then
        [ -z "$said" ] || echo "$said" >&2
        said=""
        PGAPPNAME= psql -X -q -At -U console -d postgres -c "$end" >/dev/null
      fi
      sleep 0.2
    done
    wait $!
  ' watched "$least" "$tables" "$log" "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$beside'" \
    "restore: the disk has less than $(megabytes "$least") left where the database lies, so this is ended before the server is out of room. Give the disk more, and run this again" "$@"
}

# What one statement answers at a database, a value a line.
ask() {
  inside psql -X -q -At -U console -d "$1" -v ON_ERROR_STOP=1 -c "$2" </dev/null | tr -d '\r'
}

# Ends what a run has at work at the server, and waits until it is gone: from then on nothing of it
# changes anything. Only for whoever holds the lock, so it is this run's or one's that was killed.
none_at_work() {
  local left since=$SECONDS
  while left=$(ask postgres "select count(pg_terminate_backend(pid)) from pg_stat_activity where application_name like 'restore.sh % at work'"); do
    [ "$left" != 0 ] || return 0
    [ $((SECONDS - since)) -lt 60 ] || return 1
    sleep 0.3
  done
  return 1
}

# Takes back what `change_names` asks for before it changes anything, the name of the session that
# holds the lock, and then ends what is at work: so a change that has not begun does not begin, one
# that has is over, and what the database answers next is what stays.
over() {
  local named since=$SECONDS
  (printf "set application_name = '%s, which is over';\n" "$run" >&9) 2>/dev/null || true
  while named=$(ask postgres "select count(*) from pg_stat_activity where application_name = '$run'"); do
    if [ "$named" = 0 ]; then
      # Said with its number: a bare `return` in a trap answers what was before the trap.
      none_at_work || return 1
      return 0
    fi
    [ $((SECONDS - since)) -lt 60 ] || return 1
    sleep 0.3
  done
  return 1
}

# Starts the containers this run stopped, and no other. A stop that was cut off goes on at the
# daemon, so it is made once more, which waits for it: else what is started now would end after.
start_again() {
  $stopped && [ -n "$ran" ] || return 0
  compose stop "${services[@]}" </dev/null >/dev/null 2>&1
  # shellcheck disable=SC2086
  docker start $ran </dev/null >/dev/null 2>&1 ||
    echo "restore: the console was stopped and did not start again: docker start $ran" >&2
}

# Ends with 1 where the console does not run, and with 2 where docker does not say.
runs() {
  local id
  id=$(docker compose ps -q --status running api 2>/dev/null </dev/null) || return 2
  [ -n "$id" ]
}

# Of the services this run stopped the ones install.sh does not start, a `runner` say that was
# started by its profile by hand; and the command that starts each, for whoever is left without.
by_hand() {
  local service
  for service in $ran_of; do
    printf '%s\n' "$asked_for" | grep -x -- "$service" >/dev/null || echo "$service"
  done
}

left_stopped() {
  local service
  for service in $(by_hand); do
    echo "  $service was stopped too, and install.sh does not start it: (cd $at && docker compose --profile '*' up -d $service)" >&2
  done
}

# Run on every way out. Up to the change of names nothing that was live is touched, so what this
# run made is taken away and what it stopped is started; whether the names were changed is asked
# of the database, since a run may be stopped at that very moment.
leaving() {
  local status=$?
  set +e
  trap '' HUP INT TERM PIPE
  trap - EXIT
  # Nothing of it is cut short, by a second Ctrl-C, a terminal that is gone or a line that cannot be
  # written. To ignore a signal is not enough, since docker asks for Ctrl-C itself: a terminal sends
  # it to a group of processes, and the way out is one of its own. And it speaks where this script
  # was started to: a function that was called with a redirection has its trap run in that too.
  if ! $told; then
    set -m
    last_words 2>&8 &
    set +m
    wait $!
  fi
  exit "$status"
}

last_words() {
  local answer=f since=$SECONDS
  if $working; then
    answer=""
    # A docker or a server that starts again answers a moment later, and is asked until it does.
    until { over && answer=$(ask postgres "$is_done") && [ -n "$answer" ]; } 2>/dev/null; do
      answer=""
      [ $((SECONDS - since)) -lt 30 ] || break
      sleep 1
    done
  fi
  case "$answer" in
    t)
      # Told --again, another run would restore the backup a time more.
      ! $again || again=", without --again"
      echo "restore: this run was stopped after the names were changed: $changed. Run it again${again#false}: it goes on from there" >&2
      $start || echo "  The console is stopped, as asked: --no-start" >&2
      left_stopped
      ;;
    f)
      if $working && ! $undo; then
        work dropdb -U console --if-exists --force "$beside" </dev/null >/dev/null 2>&1 ||
          echo "restore: what this run made, the database $beside, is still there. The next run takes it away" >&2
      fi
      start_again
      # Of the boards only the run that is at work here can speak: another one may be changing them.
      if ! $mine; then
        echo "restore: this run changed nothing" >&2
      elif ! there "$live"; then
        echo "restore: no database here has the name the console opens, $live, as before this run: $(
          if [ -n "$(fact kept)" ]; then echo "$me --undo gives it to the board that was live last"; else echo "a restore that comes to its end makes one"; fi
        )" >&2
      elif $working || $stopped; then
        echo "restore: the board that was live is live, as it was" >&2
      else
        echo "restore: nothing was changed: the board that was live is as it was" >&2
      fi
      ;;
    *)
      echo "restore: the database does not answer, so how it stands is not known here. Nothing was removed; $logs. Run this again once it answers" >&2
      ! $stopped || echo "  The console was told to stop, and may stand still until then" >&2
      ;;
  esac
  if { [ "$answer" = f ] || { [ "$answer" = t ] && $start; }; } && { $working || $stopped || $starting; }; then
    runs || [ $? = 2 ] || echo "  Its console does not run: $at/install.sh starts it" >&2
  fi
}

# One signal ends the run, and the next ones are nothing to it.
ended() {
  trap '' HUP INT TERM PIPE
  exit "$1"
}
exec 8>&2
trap leaving EXIT
trap 'ended 129' HUP
trap 'ended 130' INT
trap 'ended 141' PIPE
trap 'ended 143' TERM

# Every service of the compose files here, the ones that are only started where a profile asks for
# them too, which `docker compose` leaves out unless it is told. The session of the lock is closed
# to the docker alone, and never where this is called: the way out may begin there, and needs it.
compose() {
  docker compose --profile '*' --profile runner "$@" 9>&-
}

box=$(docker compose ps -q --status running postgres </dev/null) || fail "docker does not answer for the installation in $here; the line above says why. The docker daemon has to run, and this user may have to be let use it"

# What the services are started with, by the compose files and the settings that are here, an
# operator's own among them: a board that is restored beside the database they open is one that
# nothing opens. It is asked of those that run the console, `runner` only where it is started with
# the rest, since a service an operator runs beside them may open another. What opens the live
# board is stopped for the change of names, whoever wrote it. Of each address the database, its
# host and the role are taken and nothing else: the configuration holds every secret.
composed=$(compose config --format json </dev/null | tr -d '\r' | sed -nE '
  s/^    "([^"]+)": \{$/service \1/p
  s#^        "DATABASE_URL": *"[a-z]+://(([^":@/]*)(:[^"]*)?@)?([^@/":]+)(:[0-9]+)?/([^@/"?]+)["?].*$#\6 on the host \4 as \2#p') ||
  fail "docker does not say which database the console is started with; the line above says why"
asked_for=$(docker compose config --services </dev/null | tr -d '\r') || fail "docker does not say which services are started here; the line above says why"
services=()
opens=""
role=""
service=""
while IFS= read -r line; do
  case "$line" in
    "service "*)
      service=${line#service }
      case "$service" in api | migrate) services+=("$service") ;; esac
      continue
      ;;
  esac
  case "$service" in
    api | migrate) opens+="${line% as *}"$'\n' ;;
    runner)
      if printf '%s\n' "$asked_for" | grep -x runner >/dev/null; then
        opens+="${line% as *}"$'\n'
      fi
      ;;
  esac
  case "$service:${line% as *}" in
    api:* | migrate:*) ;;
    *":$live on the host postgres") services+=("$service") ;;
  esac
  [ "$service" != migrate ] || role=${line##* as }
done <<<"$composed"
opens=$(printf '%s' "$opens" | sort -u)
opens=${opens//$'\n'/ and }
[ "$opens" = "$live on the host postgres" ] ||
  fail "this script restores the database $live of the installation's own postgres, and the console here is started with ${opens:-one the compose files do not name in DATABASE_URL}: a board restored here is one it would not open"

if [ -z "$box" ]; then
  echo "starting the database, which does not run"
  docker compose up -d --wait postgres </dev/null || fail "the database did not start; $logs"
  box=$(docker compose ps -q --status running postgres </dev/null)
fi

# One run at a time: a session of its own, open for as long as this script is, holds a lock that
# the next run asks for. The server lets go of it as the session ends, however the script does; so
# a run that was stopped a moment ago may hold it still, and is waited for a little. It is in a
# group of its own as well: Ctrl-C leaves it to the way out, beside which no other run begins.
alone() {
  local since=$SECONDS holder
  exec 9> >(trap '' HUP INT TERM; set -m; inside psql -X -q -At -U console -d postgres <&0 >/dev/null 2>&1 & wait $!)
  while :; do
    # In a shell of its own, which alone ends where the session is gone.
    (printf "set application_name = '%s'; select pg_try_advisory_lock(%s);\n" "$run" "$lock" >&9) 2>/dev/null || true
    holder=$(ask postgres "select application_name || ', since ' || to_char(backend_start at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC' from pg_locks join pg_stat_activity using (pid) where locktype = 'advisory' and classid = 0 and objid = $lock and granted") ||
      fail "the database does not answer, and the line above says why; $logs"
    case "$holder" in
      "$run,"*) break ;;
      "") [ $((SECONDS - since)) -lt 120 ] || fail "the database keeps no session open for this script; $logs" ;;
      *) [ $((SECONDS - since)) -lt 20 ] || fail "another run of this script is at work here (${holder#restore.sh }). Wait until it has ended, and run this again" ;;
    esac
    sleep 1
  done
  none_at_work || fail "what a run before this one had at work at the database does not end; $logs"
}

# How the server stands, a fact a line: the moment, each database that is or was the board, with
# the comment on it and the room it takes, and who is signed in to one, the console itself
# (`own`) or somebody else (`guest`): a database that is held open cannot change its name. The
# health check of its container looks in for a moment every few seconds, and is nobody.
facts=""
look() {
  local seen
  seen=$(ask postgres "
    select 'moment ' || to_char(now() at time zone 'utc', 'YYYYMMDD_HH24MISS');
    select 'database ' || datname || ' ' || translate(coalesce(shobj_description(oid, 'pg_database'), ''), E'\r\n', '  ') from pg_database where datname = '$live' or starts_with(datname, '${live}_') order by datname;
    select 'kept   ' || datname || ', ' || pg_size_pretty(pg_database_size(oid)) from pg_database where starts_with(datname, '$before') or starts_with(datname, '$undone') order by right(datname, 15);
    select case when starts_with(application_name, 'console') then 'own ' else 'guest ' end || datname || '   '
        || coalesce(nullif(application_name, ''), 'a program that gives no name') || ', as ' || usename
        || coalesce(' from ' || host(client_addr), ' inside the database''s container')
        || ', since ' || to_char(backend_start at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC (process ' || pid || ')'
      from pg_stat_activity where (datname = '$live' or starts_with(datname, '${live}_')) and backend_type = 'client backend' and application_name <> 'pg_isready' order by backend_start") ||
    fail "the database does not answer, and the line above says why; $logs"
  # What was seen before stays where a look does not end: the way out goes by it.
  facts=$seen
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

# The containers of the console that are not at rest: the service, whether it was made for one
# command alone (`docker compose run`), its name and how it stands. One that fails and is started
# again and again is among them, as is a `migrate` that an earlier run left at work.
awake() {
  local ids
  ids=$(compose ps --all --quiet "${services[@]}" </dev/null) || fail "docker does not say whether the console runs; the line above says why"
  [ -n "$ids" ] || return 0
  # shellcheck disable=SC2086
  docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}} {{index .Config.Labels "com.docker.compose.oneoff"}} {{.Name}} is {{.State.Status}}' $ids </dev/null |
    tr -d '\r' | sed -E '/ is (created|exited|dead|removing)$/d; s| /| |' ||
    fail "docker does not say whether the console runs; the line above says why"
}

# A console that is none of this folder's: its sessions come from no container that is. It would
# go on in the other board, so it is asked for before anything is made, and again at the change.
elsewhere() {
  local who="" ids address time
  for time in 1 2 3; do
    look
    who=$(fact "own $live")
    [ -n "$who" ] || return 0
    ids=$(compose ps --all --quiet "${services[@]}" </dev/null) || fail "docker does not say whether the console runs; the line above says why"
    # shellcheck disable=SC2086
    for address in $(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{.GlobalIPv6Address}} {{end}}' $ids </dev/null | tr -d '\r'); do
      who=$(printf '%s\n' "$who" | grep -vF " from $address, since " || true)
    done
    [ -n "$who" ] || return 0
    # A container that was started this moment has another address than the session of before.
    [ "$time" = 3 ] || sleep 2
  done
  fail "another console works in this database, a worker of its own or one on another host:
$who
  Stop it, and run this again"
}

# Stops the console, and says nothing of it that was not asked: of its containers, and then of the
# database, in which a console that runs elsewhere is signed in.
stop_console() {
  local who
  who=$(awake)
  if [ -n "$who" ]; then
    echo "stopping the console"
    ran=$(printf '%s\n' "$who" | awk '$2 != "True" { print $3 }' | paste -sd ' ' -)
    ran_of=$(printf '%s\n' "$who" | awk '$2 != "True" { print $1 }' | sort -u)
    stopped=true
    compose stop "${services[@]}" </dev/null >/dev/null 2>&1 || fail "the console could not be stopped"
    who=$(awake)
    [ -z "$who" ] || fail "the console could not be stopped:
$(printf '%s\n' "$who" | cut -d ' ' -f 3- | sed 's/^/  /')"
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

# Changes the names, with the console stopped and its sessions ended. All statements are one
# transaction: a stop at any moment leaves the names of before or those of after. It begins only
# while this run is there, by the name `over` takes back; and who looks into the database a backup
# was restored into, as a program that watches every one of a server does, is sent out of it.
change_names() {
  stop_console
  nobody_else_in "$live"
  work psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "begin;
    do \$\$ begin
      if not exists (select from pg_stat_activity where application_name = '$run') then
        raise exception 'the run of restore.sh that asked for this is over';
      end if;
      perform pg_terminate_backend(pid) from pg_stat_activity where datname = '$beside';
    end \$\$;
    $1 commit;" </dev/null ||
    fail "docker did not say that the names of the databases were changed; the line above says why"
}

# The end of every way through: the console runs on the board that is live, or is stopped.
start_console() {
  local service
  if ! $start; then
    stop_console
    told=true
    echo "The console is stopped, as asked: --no-start."
    left_stopped
    return 0
  fi
  starting=true
  if ! bash "$here/install.sh" ${options[@]+"${options[@]}"} 9>&-; then
    {
      echo "restore: $changed, and the console did not start on it; the lines above say why."
      echo "  Mend what they name and run $at/install.sh again."
      left_stopped
      $undo || [ -z "$kept" ] || echo "  Or put back the board that was live before: $me --undo $moment"
    } >&2
    told=true
    exit 1
  fi
  for service in $(by_hand); do
    compose up -d --no-deps "$service" </dev/null >/dev/null 2>&1 || {
      echo "restore: $service did not start again" >&2
      left_stopped
    }
  done
  told=true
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
  changed="the board that was live before that restore is live"
  if $start && runs; then
    echo "Its console runs."
  else
    start_console
  fi
  if [ -n "$restored_at" ] && there "${before}_$restored_at"; then
    echo "The board that is live is itself of a restore, the one of $restored_at. To undo that one too:"
    echo "  $me --undo $restored_at"
  fi
  others_kept "${before}_$restored_at"
  told=true
  exit 0
}

alone
look
mine=true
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
      fail "the board that is live is none of a restore of $asked${restored_at:+, but of the one of $restored_at, which is undone first: $me --undo $restored_at}"
    fi
    back=${before}_$restored_at
    there "$back" || fail "the board that was live before this one, $back, is not here any more: undoing would leave no board"
    change="alter database $live rename to ${undone}_$restored_at; alter database $back rename to $live;"
    left="The restored board is kept, with what was written on it since: ${undone}_$restored_at."
  elif [ -n "$asked" ]; then
    fail "no database here has the name the console opens, $live, so there is no restore to undo by its moment: $me --undo gives the board that was live last its name back"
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
    fail "$back is not a console's database, so undoing would leave no board"
  nobody_else_in "$back"
  nobody_else_in "$live"
  elsewhere
  changed="the board that was live before is live again (it was put aside as $back)"
  is_done="select not exists (select from pg_database where datname = '$back')"
  working=true
  # In the same transaction the board says from where it was brought back, behind what it said.
  change_names "$change
    do \$\$ begin execute format('comment on database $live is %L', concat_ws(', ',
      nullif(regexp_replace((select shobj_description(oid, 'pg_database') from pg_database where datname = '$live'), '(^|, )brought back from [a-z0-9_]+\$', ''), ''),
      'brought back from $back')); end \$\$;"
  echo "$changed"
  [ -z "$left" ] || echo "$left"
  start_console
  exit 0
fi

if there "$live" && there "$before"; then
  made=$(ask postgres "select to_char((pg_stat_file('base/' || oid || '/PG_VERSION')).modification at time zone 'utc', 'YYYYMMDD_HH24MISS') from pg_database where datname = '$before'")
  fail "a database $before is here from a restore made by hand, the board that was live before it. Give it a name with its moment, and run this again:
  (cd $at && docker compose exec -T postgres psql -U console -d postgres -c 'ALTER DATABASE $before RENAME TO ${before}_$made')"
fi
if ! there "$live" && [ -n "$(fact kept)" ]; then
  fail "no database here has the name the console opens, $live, and these were live once:
$(fact kept)
  Give the last of them its name back with $me --undo, and restore after that"
fi

# Reads the backup whole, before anything is made, which a file that was cut short does not pass;
# and what it says of each table becomes a question for the restored one, which names the table
# where the rows are not as many. How much room the rows take is reckoned by their length: what is
# written as pairs of digits, a file say, takes half of it and is in no index, and other text goes
# with an index or two; beside each row stand its header and its places in the indexes.
questions=""
read_backup() {
  local taken
  [ -z "$questions" ] || return 0
  # Its list is at its front; the rest is read all the same, since a docker may break off where it is not.
  taken=$(inside bash -c 'pg_restore --list && cat >/dev/null' <"$dump" | tr -d '\r' | sed -n 's/^; *Archive created at //p') ||
    fail "$dump is not a whole backup that this database reads; the line above says why"
  echo "reading the backup of $taken"
  # shellcheck disable=SC2016
  questions=$(inside bash -o pipefail -c 'pg_restore --data-only -f - | awk "$0"' '
    rows >= 0 && $0 == "\\." {
      literal = table; gsub("\047", "\047\047", literal)
      print "select \047" literal "\047 where (select count(*) from only " table ") <> " rows ";"
      tables++; all += rows; rows = -1; next
    }
    rows >= 0 && inside {
      rows++; room += length($0) * 1.5 + 80
      if (index($0, "\\\\x")) {
        fields = split($0, field, "\t")
        for (at = 1; at <= fields; at++) if (substr(field[at], 1, 3) == "\\\\x") room -= length(field[at]) * 0.95
      }
      next
    }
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
    END { print "-- " all + 0 " rows in " tables + 0 " tables"; printf "-- room %.0f\n", room }
  ' <"$dump" | tr -d '\r') || fail "$dump is not a whole backup: it could not be read to its end"
  case "$questions" in
    *"from only $migrations) <> 0;"*) fail "$dump holds no release's schema, so it is not a backup of a console that ran" ;;
    *"from only $migrations) <> "*) ;;
    *) fail "$dump is not a backup of a console's database" ;;
  esac
}

# Whether the live board, of this same backup, is still at the migrations the backup holds, and so
# is a board that the release of the backup knows.
as_in_the_backup() {
  local held now
  held=$(printf '%s\n' "$questions" | sed -n "s/.* from only $migrations) <> \([0-9]*\);.*/\1/p")
  now=$(ask "$live" "select count(*) from $migrations") || fail "the database does not say which release's board is live; the line above says why"
  [ "$now" = "$held" ]
}

megabytes() {
  echo "$((($1 + 1023) / 1024)) MB"
}

# Holds the room where the database lies to what a restore takes of it, before anything is made:
# the backup's board, beside an empty one's 20 MB, and what the server writes into its own log
# meanwhile: about twice as much again, of which some fits in the parts of it that lie there to be
# used again, and no more than the server keeps, unless it keeps all for somebody who has not
# fetched it yet. What an earlier run began and did not
# end is taken away first, and gives its room back.
tables=""
log=""
room() {
  local board writes begun free free_log on on_log short=""
  { read -r tables; read -r log; read -r writes; read -r begun; } < <(ask postgres "
    with settings as (select current_setting('data_directory') as data, pg_size_bytes(current_setting('wal_segment_size')) as part,
      pg_size_bytes(current_setting('max_wal_size')) + pg_size_bytes(current_setting('wal_keep_size')) as most,
      greatest(0, 2 * $(printf '%s\n' "$questions" | sed -n 's/^-- room //p') - (select coalesce(sum(size), 0) from pg_ls_waldir() where name > pg_walfile_name(pg_current_wal_lsn()))) as written,
      current_setting('archive_mode') <> 'off' or exists (select from pg_replication_slots) as keeps)
    select unnest(array[
      coalesce((select nullif(pg_tablespace_location(dattablespace), '') from pg_database where datname = '$live'), data),
      data || '/pg_wal/.',
      ((case when keeps then written else least(written, greatest(0, most - (select coalesce(sum(size), 0) from pg_ls_waldir()))) end + 2 * part) / 1024)::bigint::text,
      (coalesce((select pg_database_size(oid) from pg_database where datname = '$beside'), 0) / 1024)::text])
    from settings") && [ -n "$begun" ] || fail "the database does not say where it lies and what it writes; the line above says why"
  { read -r free on; read -r free_log on_log; } < <(inside df -Pk "$tables" "$log" </dev/null | tr -d '\r' | awk 'NR > 1 { print $(NF - 2), $NF }') &&
    [ -n "$on_log" ] || fail "the room where the database lies could not be asked for; the line above says why"
  $measured || return 0
  free=$((free + begun))
  board=$(($(printf '%s\n' "$questions" | sed -n 's/^-- room //p') / 1024 + 20480))
  if [ "$on" = "$on_log" ]; then
    [ "$free" -ge $((board + writes + least)) ] || short="$(megabytes $((board + writes + least))) are needed at $on in the database's container, and $(megabytes "$free") are free"
  else
    [ "$free" -ge $((board + least)) ] || short="$(megabytes $((board + least))) are needed at $on in the database's container, and $(megabytes "$free") are free"
    [ "$free_log" -ge $((writes + least)) ] || short+="${short:+; }$(megabytes $((writes + least))) are needed at $on_log there, and $(megabytes "$free_log") are free"
  fi
  [ -z "$short" ] || fail "the disk has too little room for a second board: $short.
  Reckoned from the rows of the backup, its board takes about $(megabytes "$board"); the server writes up to $(megabytes "$writes") of its own log beside it; and $(megabytes "$least") stay free for the board that is live.
  Give the disk more room, or run this with --no-room-check where you know the board to be smaller: it is ended before the room is$(
    others=$(fact kept)
    [ -z "$others" ] || printf '.\n  What is kept of earlier restores takes room too:\n%s' "$others"
  )"
}

# Whether the role that `migrate` signs in as may change what is in a board, as the schema of the
# next release wants it: nothing where that is not known.
may_change() {
  [[ $role =~ ^[A-Za-z0-9_-]+$ ]] || return 0
  ask "$1" "select pg_has_role(oid, (select relowner from pg_class where oid = to_regclass('$migrations')), 'usage') and has_database_privilege(oid, current_database(), 'create') from pg_roles where rolname = '$role'"
}

digest=$(inside sha256sum <"$dump" | cut -c1-64)
[ ${#digest} -eq 64 ] || fail "$dump could not be read"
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
changed="the board of the backup is live"
if $restored; then
  echo "the board that is live was restored from this backup already, at $restored_at (UTC): it is not restored a second time (--again does)"
  moment=$restored_at
  ! there "${before}_$moment" || kept=${before}_$moment
else
  nobody_else_in "$live"
  who=$(fact "[a-z]* $beside")
  [ -z "$who" ] || fail "another restore is at work here, in $beside:
$who
  Wait until it has ended, and run this again"
  elsewhere
  read_backup
  room
  mark="restored by restore.sh at $moment from $digest"
  is_done="select exists (select from pg_database where datname = '$live' and shobj_description(oid, 'pg_database') = '$mark')"
  working=true
  echo "restoring $(printf '%s\n' "$questions" | sed -n 's/^-- \(.* rows in .*\)/\1/p')$(
    ! there "$live" || echo " beside the live board$($stopped || echo ', which goes on meanwhile')"
  )"
  # A copy an earlier run began and did not end holds nothing but a part of a backup.
  work dropdb -U console --if-exists "$beside" </dev/null >/dev/null || fail "what an earlier run began, $beside, could not be taken away"
  if ! $copy; then
    # The roles that are here already are refused as such (42710), and the others are made.
    said=$(work psql -X -q -U console -d postgres -v VERBOSITY=verbose <"$names" 2>&1 >/dev/null) || fail "the roles of $names were not made: $said"
    said=$(printf '%s\n' "$said" | grep 'ERROR: ' | grep -v ' 42710: ' || true)
    [ -z "$said" ] || fail "a role of $names was not made: $said"
  fi
  # As the live one was made: its owner, who may be a role of the operator's that the console signs
  # in as, its words and their order, where it lies, who may sign in. What is set on it follows
  # with the names: a time a statement may take is not for a restore.
  work psql -X -q -At -U console -d postgres -v ON_ERROR_STOP=1 -v live="$live" -v beside="$beside" <<'SQL' || fail "no database was made to restore into; the line above says why"
select format('create database %I template template0', :'beside')
    || coalesce((select format(' owner %I encoding %L locale_provider %s lc_collate %L lc_ctype %L%s tablespace %I connection limit %s',
         pg_get_userbyid(datdba), pg_encoding_to_char(encoding), case datlocprovider when 'i' then 'icu' when 'b' then 'builtin' else 'libc' end, datcollate, datctype,
         case datlocprovider when 'i' then format(' icu_locale %L', to_jsonb(d) ->> 'datlocale') when 'b' then format(' builtin_locale %L', to_jsonb(d) ->> 'datlocale') else '' end,
         spcname, datconnlimit)
       from pg_database d join pg_tablespace s on s.oid = dattablespace where datname = :'live'), '') \gexec
select format('revoke all on database %I from public', :'beside') from pg_database where datname = :'live' and datacl is not null \gexec
select format('grant %s on database %I to %s%s', privilege_type, :'beside', case grantee when 0 then 'public' else quote_ident(pg_get_userbyid(grantee)) end, case when is_grantable then ' with grant option' else '' end)
  from pg_database, aclexplode(datacl) where datname = :'live' \gexec
SQL
  if $copy; then
    owners=(--no-owner --no-privileges --role="$(ask postgres "select pg_get_userbyid(datdba) from pg_database where datname = '$beside'")")
  fi
  watched pg_restore -U console -d "$beside" ${owners[@]+"${owners[@]}"} --exit-on-error <"$dump" || fail "the backup was not restored; the lines above say why"
  said=$(printf '%s\n' "$questions" | watched psql -X -q -At -U console -d "$beside" -v ON_ERROR_STOP=1 | tr -d '\r') || fail "the restored board could not be looked through; the lines above say why"
  [ -z "$said" ] || fail "the restored board does not hold what the backup does, in: $(printf '%s\n' "$said" | tr '\n' ' ')"
  if there "$live" && [ "$(may_change "$live")" = t ] && [ "$(may_change "$beside")" = f ]; then
    fail "the console signs in as $role here, which may not change the board of this backup: it belongs to the role the console signed in as where the backup was taken. To have all of it belong to the live board's owner, restore the file by itself: $me --copy $(printf '%q' "$dump")"
  fi

  change="alter database $beside rename to $live; comment on database $live is '$mark';"
  if there "$live"; then
    kept=${before}_$moment
    changed="the board of the backup is live, and what was live until then is kept whole, as $kept"
    change="alter database $live rename to $kept; $change
      insert into pg_db_role_setting select made.oid, setrole, setconfig from pg_db_role_setting join pg_database was on was.oid = setdatabase, pg_database made where was.datname = '$kept' and made.datname = '$live';"
  fi
  change_names "$change"
  echo "$changed"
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
