# pelmeniboiler.github.io

A static site: plain HTML, CSS and vanilla JS, plus a Node build. No framework.

## Work on it

```
npm ci
npm run build      # sources → _site/   (first run ~1 min: photo encoding)
npm run preview    # serves _site/ on :8000
npm test           # browser tests against _site/  (set CHROMIUM_PATH if needed)
```

Edit the sources. Never edit `_site/`: it is rebuilt from scratch and it is
what gets deployed. A push to `main` builds, checks links and deploys.

## Where things are

| | |
|---|---|
| `index.html`, `blog/*.html`, `tools/`, `modules/` | pages, written by hand |
| `localization/*.json` | every translated string (`en he ru de ja gt`) |
| `styles/`, `scripts/` | one stylesheet, small scripts, no bundler |
| `build/` | the build; `build.mjs` is the entry point |
| `test/site.test.mjs` | the tests |

## Written by scripts, not by hand

- The `CURSORS` block in the stylesheet and the `CURSOR-SHAPES` block in `scripts/settings.js`: `npm run cursors`
- The cursor sets in the history post (`CURSORS:vN` blocks): `npm run cursor-history` (needs the whole git history)
- CLAUDE (`/styles/fonts/CLAUDE.*`): not here at all; built in pelmeniboiler/claude-emoji; the build downloads its pinned release (`build/releases.json`, `node build/releases.mjs bump claude-emoji`; see CLAUDE.md)
- The `FONT-SLICES` block and `styles/fonts/slices/`: `npm run fonts` (needs Python `fonttools`, `brotli`)
- Anything under `_site/`

## House rules

- Colour: only the theme's text and background colours. No greys, no shadows, no opacity. The gimmick themes are the exception.
- E-ink mode: no motion, no colour, ever.
- No explanatory copy. If a design needs a caption, fix the design.
- Graflect text must stay valid: `npm run lint:gt`.

## Caches

Every file's address carries its own hash and the service worker checks each copy it keeps against
`/sw-manifest.json` (`build/cache-manifest.mjs`), so a deploy re-downloads only what changed and never mixes two
deploys' files. To throw something away anyway (e.g. a script now reads a cached file another way), raise its
prefix's number in `build/cache-epochs.json` (`"/": n` is everything). It can't reach localStorage.

## Size

The build ends with a table (`build/site-metrics.mjs`): the site's size and its share of GitHub Pages' 1 GB, a first
visit's weight, and Toasterbench's newest result, each against the live site's, ▲ where it grew. Read it before you
push, and say in the pull request what a ▲ is for. Toasterbench itself is measured only when it's run
(`npm run toasterbench`).

## Translations

`npm run tl:status`, or `/tools/translations.html` on the built site.
