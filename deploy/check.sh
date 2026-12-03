#!/bin/sh
# The daily check of the time tracker on the NAS (docs/deploy.md → Alerts). When something is wrong it prints what
# and exits 1, so DSM's Task Scheduler mails the run details; when all is well it prints nothing.
cd "$(dirname "$0")" || exit 1
# Task Scheduler's PATH may not have Docker's folder.
PATH=/usr/local/bin:$PATH

# Without a working docker compose every container would look missing; say why instead.
if ! error=$(docker compose ps --all --quiet 2>&1 >/dev/null); then
  echo "The time tracker can't be checked: docker compose failed: $error"
  exit 1
fi

problems=''
for service in web backend db backup; do
  # The NAS's docker compose has no templates for ps; docker inspect has.
  state=''
  for id in $(docker compose ps --all --quiet "$service"); do
    state="$state$(docker inspect --format '{{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' "$id");"
  done
  case "$service $state" in
    # One container each; web has no health check.
    'web running;' | 'backend running healthy;' | 'db running healthy;' | 'backup running healthy;') ;;
    *)
      state=${state%;}
      problems="$problems
- $service: ${state:-not created}"
      ;;
  esac
done

# The NAS's date, in Europe/Amsterdam like the names of the dumps.
today=$(date +%Y-%m-%d)
if ! ls backup/timetracker-"$today"-*.dump >/dev/null 2>&1; then
  problems="$problems
- no dump of $today in backup/"
fi

[ -z "$problems" ] && exit 0
echo "The time tracker needs attention:$problems"
echo
docker compose ps --all
echo
docker compose logs --tail 20 backup
exit 1
