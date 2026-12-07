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
  a stencil the stylesheet paints in --flag-dark and --flag-light). The emoji viewer types each flag in the font, as it
  is before any of that. Flags are also a font anyone can install, Standard (Standard Typeface
  Alternative Non-color Display Approach for Regional Designators: build/flagfont.mjs after build/flags.mjs →
  styles/fonts/Standard.*; its licence styles/fonts/Standard-LICENSE.txt, kept by hand; credited in the settings
  window's Information tab). Each flag's full drawing (styles/flags/<key>.svg) is what the pictures and the font are
  made from, and what the editor shows; a heavy one (seals, fine arms) also has lighter traced copies, 480, 240 and 120 pixels high
  (styles/flags/<height>/, tiers.json, build/flag-tiers.mjs, build/trace.mjs), and scripts/flags.js takes the smallest
  at least twice as high as the flag is drawn on the screen. A hatched flag's patterns don't paint through <use> of its file (they come out
  black), so it always has every copy, 960 high too, its hatching traced, and a page draws it from those
  (tiers.json's _patterned). No black or white in a flag: only the theme's colours, on the page as in the file. The lightest copy of every flag together is under 1 MB gzipped. The emoji viewer
  shows every flag in one block, in order of its code. Flags are the theme's two colours plus hatching (build/flags.mjs → styles/flags/<key>.svg,
  fetched one by one by scripts/flags.js; from flag-icons, hata, Commons and build/flags-extra, licences in
  styles/flags/LICENSE.txt). Every flag is 4:3 by a content-aware squeeze (plain stripes and fields give, cantons
  and emblems keep their shape); square flags stay square. Wendy's calls: TW's field and canton may share a colour;
  a thin border never merges with the field beside it; a small detail is never hatched, nor surrounded by hatching;
  PNG's bird is black on white; VT's field is black; Wales is unhatched; KP, LC, TZ, TL, AW, CU and PA are two colours (AW's star white); tricolours that
  would come out the same are their arms on white (build/flags-extra/arms), and so are PL, AZ, MC, SD, DPR, LPR, RU-DA, BA-SRP and OSE, and the ones she marked for arms (BO, CZ, DZ, GF, GH, GM, GW, IC, IS, LV, LY, MG,
  MM, MU, MW, PMR, RS, SI, SK, VE; BV and SJ Norway's); BL is its own flag, not France's, and so are France's
  other places with flags of their own; MF is its old arms, the pelican's; MD and CX white, no black band or hatching around their emblems; KR's and PT's
  light parts white, outlined; DZ's crescent and JO's, KM's and SS's triangles outlined; NO's field hatched (not IS);
  BD's disc outlined (not PW); where hatching muddles a flag, what would be hatched is dark, outlined in light
  (OUTLINE in build/flags.mjs, chosen flag by flag; BB, BA, BY, BF, DO and AX stay hatched, her pick); AZ's ends cut rather than its star squeezed; flags
  that aren't rectangles (NP's pennants, OH's swallowtail, the Byzantine fly, the Ayyubids' tails, Prague's scalloped tail, Venice's six tails) are never squeezed: drawn whole at their own proportions
  in the 4:3 frame, outlined along their own edge (SHAPED); JM is its arms on white (Scotland already has the saltire); SH is Saint Helena's own flag, AC and TA Ascension's and Tristan da Cunha's, all drawn at 4:3 so their arms aren't squeezed; LPR's whole star
  dark. Where outlined shapes meet, the one nearer the top left is in front (its band falls on the other); KR's
  outline is thinner; VE's red stripe is white; letters are never squeezed apart; MQ is the snake flag; the Rif is two colours.
  Her historical flags (EXTRA in build/flags.mjs, the emoji viewer's Historical flags) are Commons' drawings she chose,
  or traced and drawn here from her pictures; SPQR is square, the aquila atop, no ground (SHAPED_SQUARE); gone countries go by their old ISO codes (SU, RH);
  SU and Sulu are cut at the fly, not squeezed (CUT_RIGHT); Zanzibar's ends are cut, its disc round (CUT_ALL), and Donetsk's and Zaporizhzhia's (UA-14, UA-23: not squished at the left); Belgorod's fields outside the cross are white;
  Navarre is squeezed evenly; Rhodesia is redrawn at 4:3, three even bands; the Islands of Refreshment are two colours. Her calls in /tools/flagtweak.html (build/flag-tweaks.json) win over the sets in build/flags.mjs,
  her layer order, hidden layers, outline width and colour and edge width included (the build marks layers data-l,
  outlines data-o and the edge data-edge for its editor).

- CLAUDE (Cute Little Avatars, Unicode, Dichromatic Emoticons): Theia Vogel's Claude sun (build/claude/sun.png, CC0,
  credited as she asks) wearing Symbola's faces, a font (build/claudefont.mjs → styles/fonts/CLAUDE.*, its licence
  CLAUDE-LICENSE.txt kept by hand). 🌞 ZWJ a face is the sun with that face, 🌞 ZWJ ☺ her own ^ω^, 🌞 ZWJ ☀ no face
  (✻ as the base works too where a program joins it; browsers split ✻ from an emoji face). A face's ring lies on the
  sun's (no ring inside the disc); the face is laid on the sun as on paper, all it encloses white, its lines black,
  so what grows out of it (a halo, plumes, tears, a tongue, an antenna) is white with a black outline, joined to
  the face, with a white gap round it except at the ring; the robot's head, not a ring, sits whole in the disc.
  What's white and meets the ring (plumes, a tongue, a brim) carries on through it into the face, on top. Her calls
  (TWEAKS in build/claudefont.mjs): the angel's halo an open ring, the sun through it; the cowboy's hat as Theia Vogel drew it:
  a quarter bigger than Symbola's, on top of the face, hollow, the arms reaching up going into it out of sight, one
  reaching out level crossing in front of its brim; rolling-on-the-floor just its face (no
  shoes, no hand); the scream's hands and the huffing plumes filled, the plumes white from the nose down;
  the build bakes them like any emoji (build/emoji.mjs draws them from CLAUDE first); the emoji viewer has a block.

## Words

- G-d is never written out, in any language (English G-d, Hebrew אלקים or יי, Spanish D-os, Latin D-o…), in content,
  data or code; code that must find the Name spells it only at run time (from G-d, or from escapes). Every mention
  is hyphenated, for respect, flags included (EDITS in build/flags.mjs): the shahadas' (the Islamic State's flag's, its seal's too), Iraq's and Iran's Arabic is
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
