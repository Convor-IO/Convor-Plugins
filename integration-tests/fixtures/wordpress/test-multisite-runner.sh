#!/usr/bin/env bash
# Regression test for launcher isolation. Never invokes a real Docker executable.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
source_launcher="${1:-$here/run-multisite-qa.sh}"
artifacts="${WP_QA_TEST_ARTIFACTS:-$here/../../../.artifacts/wp-multisite-runner}"
mkdir -p "$artifacts"
work="$(mktemp -d "$artifacts/run.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
repo="$work/repo"
mkdir -p "$work/bin" "$repo/integration-tests/fixtures/wordpress" "$repo/scripts"
cp "$source_launcher" "$repo/integration-tests/fixtures/wordpress/run-multisite-qa.sh"
cat > "$repo/scripts/build-wordpress.py" <<'PY'
import os, sys
sys.exit(23 if os.environ["MODE"] == "zip-fail" else 0)
PY
cat > "$work/bin/docker" <<'PY'
#!/usr/bin/env python3
"""A local model of the five CLI operations used by both old and new launchers."""
import os, sys
from pathlib import Path
args = sys.argv[1:]
state, mode, project = Path(os.environ["STATE"]), os.environ["MODE"], os.environ["WP_COMPOSE_PROJECT"]
def record(op, proj):
    with (state/"events").open("a") as f: print(op, proj, file=f)
def fail(): raise SystemExit(90)  # Unknown calls must not silently pass.
def port(): print("127.0.0.1:49152")
if args[0] in ("container", "network", "volume"):
    kind = args[0]
    if args[1:] != ["ls", "-aq" if kind == "container" else "-q", "--filter", "label=com.docker.compose.project="+project]: fail()
    if kind == "network" and mode == "inspect-fail": sys.exit(71)
    if kind == "volume" and mode == "collision": print("prior-fixture")
elif args[:1] == ["port"]:
    if args[1:] != [project+"-wp-1", "80/tcp"]: fail()
    port()  # Legacy version uses docker port on its fixed container.
elif args[:1] == ["compose"]:
    a = args[1:]
    explicit = a[:1] == ["--project-name"]
    if explicit:
        if a[1] != project: fail()
        a = a[2:]
    if a[:2] != ["-f", "integration-tests/fixtures/wordpress/docker-compose.yml"]: fail()
    a = a[2:]
    if a[:2] == ["--profile","tools"]: a = a[2:]
    op = a[0]
    record(op, project)
    if op == "up":
        if a[1:] != ["-d","--wait","db","wp"]: fail()
        (state/project).touch()
        if mode == "partial-up": sys.exit(29)
    elif op == "port":
        if a[1:] != ["wp","80"]: fail()
        port()
    elif op == "run":
        if "--rm" not in a or a[-2:] != ["cli","/fixture-repo/integration-tests/fixtures/wordpress/multisite-lifecycle.sh"]: fail()
        if mode in ("suite-fail", "both-fail"): sys.exit(43)
    elif op == "down":
        if a[1:] not in (["-v"],["--volumes"]): fail()
        if mode in ("cleanup-fail","both-fail"): sys.exit(53)
        (state/project).unlink(missing_ok=True)
    else: fail()
else: fail()
PY
chmod +x "$work/bin/docker"
export PATH="$work/bin:$PATH"
fixture="$repo/integration-tests/fixtures/wordpress/run-multisite-qa.sh"
legacy=convor-wordpress-1808
fresh() {
  export STATE="$work/$1"
  mkdir "$STATE"
  touch "$STATE/events" "$STATE/$legacy"
}
invoke() {
  export MODE="$1"; rc=0
  bash "$fixture" > "$STATE/output" 2>&1 || rc=$?
}
ops() { awk -v op="$1" '$1==op {print $2}' "$STATE/events"; }
owned_only() {
  local up down
  up="$(ops up)"; down="$(ops down)"
  [[ "$up" =~ ^convor-wp-ms-qa-[0-9a-f]{32}$ && "$down" == "$up" && -e "$STATE/$legacy" ]]
}
zip_failure() {
  fresh zip; invoke zip-fail
  [[ $rc == 23 && ! -s "$STATE/events" && -e "$STATE/$legacy" ]]
}
two_runs() {
  fresh two; invoke ok; [[ $rc == 0 ]] || return 1
  invoke ok; [[ $rc == 0 ]] || return 1
  mapfile -t up < <(ops up); mapfile -t down < <(ops down)
  [[ ${#up[@]} == 2 && ${#down[@]} == 2 && "${up[0]}" != "${up[1]}" && -e "$STATE/$legacy" ]] || return 1
  local i
  for i in 0 1; do
    [[ "${up[i]}" =~ ^convor-wp-ms-qa-[0-9a-f]{32}$ && "${up[i]}" == "${down[i]}" && ! -e "$STATE/${up[i]}" ]] || return 1
  done
}
post_up_failure() {
  fresh suite; invoke suite-fail
  [[ $rc == 43 && ! -e "$STATE/$(ops up)" ]] && owned_only
}
cleanup_failure() {
  fresh down; invoke cleanup-fail
  [[ $rc != 0 && -e "$STATE/$(ops up)" ]] && owned_only &&
    grep -Fq "Cleanup incomplete for $(ops up)" "$STATE/output"
}
both_fail() {
  fresh both; invoke both-fail
  [[ $rc == 43 && -e "$STATE/$(ops up)" ]] && owned_only &&
    grep -Fq "Cleanup incomplete for $(ops up)" "$STATE/output"
}
partial_start() {
  fresh partial; invoke partial-up
  [[ $rc == 29 && ! -e "$STATE/$(ops up)" ]] && owned_only
}
never_touch() {
  fresh "$1"; invoke "$1"
  [[ $rc != 0 && ! -s "$STATE/events" && -e "$STATE/$legacy" ]]
}
failures=0
case_result() {
  local label="$1"; shift
  if "$@"; then printf 'ok - %s\n' "$label"
  else printf 'not ok - %s\n' "$label"; failures=$((failures+1)); fi
}
case_result 'ZIP failure leaves existing fixture untouched' zip_failure
case_result 'two invocations own distinct projects and tear down only their own' two_runs
case_result 'suite failure cleans only its own project and preserves original result' post_up_failure
case_result 'failed cleanup fails an otherwise successful run and names its project' cleanup_failure
case_result 'failed cleanup is reported without replacing original suite failure' both_fail
case_result 'partial up is cleaned, preserving setup failure' partial_start
case_result 'inspection failure aborts without Compose or teardown' never_touch inspect-fail
case_result 'project already owning resources aborts without Compose or teardown' never_touch collision
printf 'cases=8 failed=%d\n' "$failures"
[[ $failures == 0 ]]
