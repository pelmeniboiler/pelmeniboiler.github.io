# House rules for this site

These are Wendy's standing rules. They apply to every change, in every file.

## The theme, always

- **Always use the theme. No default browser or OS visuals or animations, ever.** That covers cursors
  (`var(--cur-pointer, pointer)` and its kin, never a bare `cursor: pointer`; all 34 CSS names are drawn, in
  build/generate-cursors.mjs, and each is used for what it says: copy buttons copy, a window's bar grabs, disabled is
  not-allowed, `aria-busy="true"` on what is working shows progress, `html.pb-wait` the hourglass), tooltips (scripts/tooltip.js),
  dialogs (`pelmeniDialog.alert/confirm/prompt` from scripts/native.js, never `alert()`, `confirm()` or
  `prompt()`), select menus and file buttons (drawn by scripts/native.js), date pickers (the site's own
  calendar), scrollbars, focus rings and checkboxes (styles/pelmeni2025.css).
- The theme's two colours only. E-ink first: no motion. No transitions, no smooth scrolling, no fades.
  (The 404 window may run from the cursor in colour mode; in e-ink it holds still.)
- Exempt: tools/definitionviewer.html, which relies on its colours; and the glyphs post's font stack, whose browser and
  device rows show Apple's and Windows' emoji in colour (grey in e-ink; build/font-sandwich/).
- Keyboard shortcuts must do exactly what the settings window does (scripts/start-menu.js clicks the same
  controls; anything that reads a theme's colours waits for its stylesheet).
- Dates come from the site's own calendar, never the browser's.
- Windows and settings pages have addresses (Wendy): /#about, /#blog, /#library, /#music, /#logo, /#keys, /#zmanim, /#search,
  /#settings and /#settings/language|appearance|information (scripts/start-menu.js), and the same without the # where
  the build writes a page that forwards there (build/build.mjs, ROUTES; not /blog or /logo, folders of their own).
- Version 8 (Wendy, Kislev 5787): 44px title bars and window buttons, a 52px tray, blog filters as chips (emoji only on a
  phone). The window in front has its title bar filled in the text colour and a 6px solid shadow; the others theirs in
  the window colour, outlined, and 3px (start-menu.js marks .win-active). Program names and extensions are one size.
  logo.canvas lives in user.about: the ShZh, bold, at the start of the name, the text running round it. Telstar's
  dithered picture is its play button (▶, ⏸ while playing); each post in the blog list has its first picture,
  dithered the same way, in a square that size at its start (build/thumbs.mjs; a post with no picture, an emoji
  chosen for it, centred on its ink, without the border; Claude's a Claudemoji). On a phone the launcher is the whole bottom, the ShZh in its middle between two
  grips of dots, settings and the clock in its list; in a blog post it goes while scrolling down and is back scrolling
  up; the homepage doesn't zoom. Settings' tabs have emoji (🌐 Language, also the Language filter). In the tray, full-height lines beside the ShZh and the
  clock; shorter lines between the things in the middle. Settings → Information opens on the mark, logo/shzh-8.svg:
  her ש-Ж, italic and heavier, through the 8 from Plante by Gilang Saputra ("100% free for personal and commercial
  use", credited there), its front and back evened from her own strokes. "Wendoes 8" (Window Environment for Natural Display On E-paper Screens; Wendy, 28 Kislev 5787) is its name.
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
  pelmeniboiler/standard-flags** (moved December 2026, history and all; her calls on the flags are in its code and its
  history, and her calls from /tools/flagtweak.html go to its build/flag-tweaks.json; others may contribute there). Change a flag there, never here. The site takes its
  latest release (below): dist/flags/ into /styles/flags/, the fonts and Standard-LICENSE.txt into /styles/fonts/;
  the pictures are made from those drawings. Credited in the settings window's Information tab.

- CLAUDE (Cute Little Avatars, Unicode, Dichromatic Emoticons), the Claude sun wearing any face, **lives in its own
  repo now: pelmeniboiler/claude-emoji** (moved December 2026, history and all; her calls for the font are in its
  code, TWEAKS and all, and its history). Change the font there, never here: this site no longer has its sources or its build.
  The site takes its latest release: dist/ into /styles/fonts/, so /styles/fonts/CLAUDE.otf, .woff2, .json and
  CLAUDE-LICENSE.txt are served where they always were (the article and other people's sites link to them). The
  build bakes the faces like any emoji (build/emoji.mjs draws them from CLAUDE first, and fails if it's missing).
- Selyodka, Wendy's first font (2022), **lives in its own repo now: pelmeniboiler/selyodka** (December 2026: CC0, her
  call; Latin, Cyrillic, Hebrew and Graflect, her call; its glyphs are pixel grids in sources/). Change it there, never
  here. The site takes its latest release: dist/Selyodka.woff2, .ttf and Selyodka-LICENSE.txt into /styles/fonts/.
- How the site takes her projects' releases (build/releases.json, build/releases.mjs): every build takes each one's
  latest release, Wendy's call (a project's main is its prod; nothing unready is merged there): the repo's files at
  the release's tag, through jsDelivr, each checked against the SHA-256 jsDelivr lists, kept in .cache/releases/
  (gitignored). No GitHub API or token. The site rebuilds daily (deploy.yml's schedule), so a release is live within
  a day, or at once by running the deploy workflow. "tag" in an entry holds a project back at that release.
  `node build/releases.mjs latest NAME` says which release a build takes. To try an unreleased change, build it in a
  checkout, then `RELEASES_LOCAL=standard-flags=../standard-flags npm run build` (claude-emoji the same; several:
  comma-separated). The projects' repos must stay public.
  CLAUDE was the pilot for giving her other projects their own repos this way (Standard followed): sources, build
  and dist/ in the project's repo, published as releases; here, one more entry in build/releases.json and only the
  integration (baking, the theme).
  Selyodka (pelmeniboiler/selyodka) and Garaflect (pelmeniboiler/garaflect, Graflect as a serif) come the same way.
- ACANTHUS (Automated Curve And Node Toolpath Handler for Undulating Scrolls), the router that fills any shape with
  engravers' scroll, **lives in its own repo: pelmeniboiler/acanthus** (December 2026, history, demos and all: MIT, her
  call). Change it there, never here. The site takes nothing from it yet; when a page wants scroll, one more entry in
  build/releases.json, for its dist/acanthus.mjs.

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

- Before every commit, with `CHROMIUM_PATH=/opt/pw-browsers/chromium` set for all of them (the build draws the flag
  pictures in Chromium too, build/flag-images.mjs): `npm run -s build`, `npm test`, `npm run -s vault:check`,
  `npm run -s lint:gt`, `npm run -s check:links`.
