#!/bin/bash
# build/metrics/history.sh — Toasterbench over the site's history: build the site as it stood at each
# commit and measure it (npm run toasterbench does this, then redraws the charts).
#
#   build/metrics/history.sh                 the whole history: each version's first commit, the last commit
#                                            of every week with work before Version 7, of every day since
#   build/metrics/history.sh <commit>...     just these
#
# Each commit is checked out in a scratch worktree. From 30 Sivan 5786 the site is built (with this
# checkout's node_modules and image cache) and served, _site or, while it built in place, the
# checkout; before that, GitHub Pages served the
# repository itself, so it is served as it was. serve.mjs serves it on port 8790 the way Pages does,
# and measure.mjs measures it. Results are appended to build/metrics/history.jsonl, one line per
# commit; commits already there are skipped. Then `node build/metrics/chart.mjs` redraws the figure.
set -u
# The browser to measure with: CHROMIUM_PATH if set, else the one installed beside Playwright, if any.
[ -z "${CHROMIUM_PATH:-}" ] && [ -x /opt/pw-browsers/chromium ] && export CHROMIUM_PATH=/opt/pw-browsers/chromium
REPO=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$REPO/build/metrics/history.jsonl
WT=$(mktemp -d)/wt
V7=520f8d9
cd "$REPO"
if [ $# -gt 0 ]; then
    pts=("$@")
else
    pts=(1a77ffb c82dd40 190b263 0cce3ef 02559ad 97c4142 $V7 c2e802c)
    for w in $(TZ=UTC git log --format=%cd --date=format-local:%G-%V --first-parent $V7 | sort -u); do
        pts+=("$(TZ=UTC git log --format='%h %cd' --date=format-local:%G-%V --first-parent $V7 | awk -v w="$w" '$2 == w { print $1; exit }')")
    done
    for d in $(TZ=UTC git log --format=%cd --date=format-local:%Y-%m-%d --first-parent $V7..origin/main | sort -u); do
        pts+=("$(git rev-list -1 --first-parent --before="$d 23:59:59 +0000" origin/main)")
    done
    pts+=("$(git rev-parse origin/main)")
fi
for sha in $(printf "%s\n" "${pts[@]}" | awk 'NF && !s[$0]++'); do
    sha=$(git rev-parse --short "$sha")
    grep -q "\"sha\":\"$sha\"" "$OUT" 2>/dev/null && continue
    git worktree add -q --detach "$WT" "$sha" || continue
    date=$(git show -s --format=%cI "$sha")
    root=
    if [ -f "$WT/build/build.mjs" ]; then
        ln -s "$REPO/node_modules" "$WT/node_modules"
        grep -q _site "$WT/build/build.mjs" && mkdir -p "$WT/_site" && cp -r "$REPO/_site/img" "$WT/_site/img" 2>/dev/null
        # Until Kislev 5787 the build wrote into the checkout and Pages served all of it.
        if (cd "$WT" && timeout 900 npm run -s build >/dev/null 2>&1); then
            [ -f "$WT/_site/index.html" ] && root=$WT/_site || root=$WT
        fi
    else
        root=$WT
    fi
    if [ -n "$root" ]; then
        node "$REPO/build/metrics/serve.mjs" "$root" 8790 & srv=$!
        sleep 1
        m=$(node "$REPO/build/metrics/measure.mjs" http://localhost:8790)
        kill $srv; wait $srv 2>/dev/null
        if [ -n "$m" ]; then
            echo "{\"sha\":\"$sha\",\"date\":\"$date\",\"m\":$m}" >> "$OUT"
            echo "$sha $date measured"
        else
            echo "$sha: measuring failed"
        fi
    else
        echo "$sha: build failed"
    fi
    git worktree remove --force "$WT"
done
git worktree prune
