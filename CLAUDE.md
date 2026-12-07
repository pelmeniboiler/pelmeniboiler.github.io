# House rules for this site

These are Wendy's standing rules. They apply to every change, in every file.

## The theme, always

- **Always use the theme. No default browser or OS visuals or animations, ever.** That covers cursors
  (`var(--cur-pointer, pointer)` and its kin, never a bare `cursor: pointer`), tooltips (scripts/tooltip.js),
  dialogs (`pelmeniDialog.alert/confirm/prompt` from scripts/native.js, never `alert()`, `confirm()` or
  `prompt()`), select menus and file buttons (drawn by scripts/native.js), date pickers (the site's own
  calendar), scrollbars, focus rings and checkboxes (styles/pelmeni2025.css).
- The theme's two colours only. E-ink first: no motion. No transitions, no smooth scrolling, no fades.
  (The 404 window may run from the cursor in colour mode; in e-ink it holds still.)
- Exempt: tools/definitionviewer.html, which relies on its colours.
- Keyboard shortcuts must do exactly what the settings window does (scripts/start-menu.js clicks the same
  controls; anything that reads a theme's colours waits for its stylesheet).
- Dates come from the site's own calendar, never the browser's.
- Emoji are monochrome. Every flag's key is two letters, or two letters, a dash and letters or digits (ge-ab, us-gad,
  cz-prague), so it copies as a flag emoji (Regional Indicators, or the black flag and tag letters). A flag in text is a picture
  (baked into built pages by build/emoji.mjs, drawn later by scripts/emoji.js), its theme's colours settled at build, not
  on the reader's machine (build/flag-images.mjs: a copy per fixed theme; Funky and Zikit, whose colours the browser picks,
  a stencil the stylesheet paints in --flag-dark and --flag-light). Every flag's picture for a theme together is under
  1 MB. Comments show the same pictures (off this site, the stencil in the text colour). The emoji viewer types each
  flag in the font, as it is before any of that, and shows every flag in one block, in order of its code. No black or
  white in a flag: only the theme's colours.
- Standard (Standard Typeface Alternative Non-color Display Approach for Regional Designators), every flag drawn in the
  theme's two colours and hatching, and the fonts Standard and Standard Mini, **lives in its own repo now:
  pelmeniboiler/standard-flags** (moved December 2026, history and all; its CLAUDE.md holds all her calls on the flags,
  and her calls from /tools/flagtweak.html go to its build/flag-tweaks.json). Change a flag there, never here. Here the
  site takes its release through jsDelivr: build/releases.json pins the tag and a digest of every file's SHA-256, and
  `npm run build` downloads dist/flags/ into _site/styles/flags/ and the fonts and Standard-LICENSE.txt into
  _site/styles/fonts/ (build/releases.mjs, cached in .cache/releases/; a wrong hash fails the build); the pictures are
  made from those drawings. Credited in the settings window's Information tab. A release there pings this repo, and
  .github/workflows/standard-flags.yml opens a "Standard: vX.Y.Z" pull request, as for CLAUDE below. To pin by hand:
  `node build/releases.mjs bump standard-flags [vX.Y.Z]`; to try an unreleased change,
  `RELEASES_LOCAL=standard-flags=../standard-flags npm run build` (a checkout, its dist/ built).

- CLAUDE (Cute Little Avatars, Unicode, Dichromatic Emoticons), the Claude sun wearing any face, **lives in its own
  repo now: pelmeniboiler/claude-emoji** (moved December 2026, history and all; its CLAUDE.md holds her calls for
  the font, TWEAKS and all). Change the font there, never here: this site no longer has its sources or its build.
  Here the site takes its release: build/releases.json pins the tag and each file's SHA-256, and `npm run build`
  downloads them (build/releases.mjs, cached in .cache/releases/, gitignored; a file with the wrong hash fails the
  build) into _site/styles/fonts/, so /styles/fonts/CLAUDE.otf, .woff2, .json and CLAUDE-LICENSE.txt are served where
  they always were (the article and other people's sites link to them). The build bakes the faces like any emoji
  (build/emoji.mjs draws them from CLAUDE first, and fails if it's missing). With GH_TOKEN set, the download goes
  through GitHub's API (CI sets it); without, the public links.
  How a new version arrives: merging to claude-emoji's main makes its CI rebuild dist/, tag and release; the release
  pings this repo, and .github/workflows/claude-emoji.yml re-pins build/releases.json, builds and tests the site with
  it, and opens a "CLAUDE: vX.Y.Z" pull request. Merging that is what puts it on the site. To pin by hand:
  `node build/releases.mjs bump claude-emoji [vX.Y.Z]` (no tag: the latest). To try an unreleased change, build it in a
  claude-emoji checkout, then `RELEASES_LOCAL=claude-emoji=../claude-emoji/dist npm run build` here.
  This was the pilot for giving her other projects their own repos the same way (Standard followed): sources, build
  and dist/ in the project's repo, published as releases; here, one more entry in build/releases.json and only the
  integration (baking, the theme).

## Words

- G-d is never written out, in any language (English G-d, Hebrew אלקים or יי, Spanish D-os, Latin D-o…), in content,
  data or code; code that must find the Name spells it only at run time (from G-d, or from escapes). Every mention
  is hyphenated, for respect, flags included (EDITS in standard-flags' build/flags.mjs): the shahadas' (the Islamic State's flag's, its seal's too), Iraq's and Iran's Arabic is
  cut between its two lams with a dash in the gap (Iran's emblem, the Name drawn, has its sword parted); the states'
  mottos read G-D; El Salvador's and the Dominican Republic's DIOS reads D-OS; Monaco's DEO reads D-O.
- The content is Wendy's. Don't write or change her prose unless she asks. Coal is in progress: don't touch it.
- Comments (comments-worker/, scripts/comments.js): a commenter is their IP address and its flag, the place as governed
  in fact (Wendy): Judea and Samaria Israel's, Gaza the IDF's (il-idf) until a deal, Tibet China's, Crimea and
  Sevastopol Russia's under their Russian flags (ru-cr, ru-sev); Northern Cyprus, Transnistria, Somaliland, Abkhazia and
  South Ossetia their own; Russia's republics and regions their own (ru-ad … ru-zab); on the front in Ukraine, town by town:
  a town Russia holds the flag of what runs it (DPR, LPR, ru-zap, ru-khe), a town Ukraine holds its oblast's (ua-05 … ua-77). The form says
  "Posting under [IP] [flag]".
- What Claude writes in a post is a Claudement: a dashed box (.claude-box), captioned Claudementary (in Hebrew,
  Claudesafot: vault/terms.json), with a Claudemoji Claude picks for its vibe in the corner.
- Graflect: say SLUG when discussing it. Her spelling decisions are hers; record them, don't invent them.

## Workflow

- Before every commit: `npm run -s build`, `CHROMIUM_PATH=/opt/pw-browsers/chromium npm test`,
  `npm run -s vault:check`, `npm run -s lint:gt`, `npm run -s check:links`.
