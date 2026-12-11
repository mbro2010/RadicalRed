# Dev setup for a fresh session. Source it from anywhere: . tools/env.sh [/path/to/radicalred-4.1.gba]
# It installs @smogon/calc 0.12.0 into the repo's node_modules once (npm, from package.json), puts that and the cloud
# container's Playwright on NODE_PATH, and sets RR_ROM when you pass the ROM's path. The ROM, saves and app/sprites/
# never go in the repo.
RR_REPO="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
export RR_REPO
[ -d "$RR_REPO/node_modules/@smogon/calc" ] || (cd "$RR_REPO" && npm install --no-audit --no-fund >/dev/null 2>&1) || echo "npm install failed: run it in $RR_REPO"
export NODE_PATH="$RR_REPO/node_modules:/opt/node-tools/node_modules${NODE_PATH:+:$NODE_PATH}"
[ -n "$1" ] && export RR_ROM="$1"
[ -n "$RR_ROM" ] && [ ! -f "$RR_ROM" ] && echo "RR_ROM is set but there is no file at $RR_ROM"
[ -z "$RR_ROM" ] && echo "RR_ROM not set: tests skip the parts that boot the game; the phone check needs it"
true
