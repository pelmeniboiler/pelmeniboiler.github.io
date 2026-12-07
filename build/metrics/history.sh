#!/bin/bash
# build/metrics/history.sh — build the site as it stood at each commit and measure it.
#
#   build/metrics/history.sh                 the last commit of each day since Version 7 (520f8d9), and 520f8d9
#   build/metrics/history.sh <commit>...     just these
#
# Each commit is checked out in a scratch worktree, built with this checkout's node_modules and
# image cache, served on port 8790 and measured (measure.mjs). Results are appended to
# build/metrics/history.jsonl, one line per commit; commits already there are skipped.
# Then `node build/metrics/chart.mjs` redraws the figure in the history post.
set -u
REPO=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$REPO/build/metrics/history.jsonl
WT=$(mktemp -d)/wt
cd "$REPO"
if [ $# -gt 0 ]; then
    pts=("$@")
else
    pts=(520f8d9)
    for d in $(TZ=UTC git log --format=%cd --date=format-local:%Y-%m-%d --first-parent 520f8d9..origin/main | sort -u); do
        pts+=("$(git rev-list -1 --first-parent --before="$d 23:59:59 +0000" origin/main)")
    done
    pts+=("$(git rev-parse origin/main)")
fi
for sha in $(printf "%s\n" "${pts[@]}" | awk 'NF && !s[$0]++'); do
    sha=$(git rev-parse --short "$sha")
    grep -q "\"sha\":\"$sha\"" "$OUT" 2>/dev/null && continue
    git worktree add -q --detach "$WT" "$sha" || continue
    ln -s "$REPO/node_modules" "$WT/node_modules"
    mkdir -p "$WT/_site" && cp -r "$REPO/_site/img" "$WT/_site/img" 2>/dev/null
    date=$(git show -s --format=%cI "$sha")
    if (cd "$WT" && timeout 900 npm run -s build >/dev/null 2>&1); then
        (cd "$WT/_site" && exec python3 -m http.server 8790 >/dev/null 2>&1) & srv=$!
        sleep 1
        m=$(node "$REPO/build/metrics/measure.mjs" http://localhost:8790)
        kill $srv; wait $srv 2>/dev/null
        echo "{\"sha\":\"$sha\",\"date\":\"$date\",\"m\":$m}" >> "$OUT"
        echo "$sha measured"
    else
        echo "$sha: build failed"
    fi
    git worktree remove --force "$WT"
done
git worktree prune
