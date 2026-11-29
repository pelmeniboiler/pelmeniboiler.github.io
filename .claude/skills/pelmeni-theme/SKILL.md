---
name: pelmeni-theme
description: Build HTML artifacts, pages, tools and demos in the visual theme of pelmeniboiler.github.io (Wendy's site) — a two-colour, e-ink-first, desktop-window look with its own cursors, dialogs, tooltips, select menus and calendar. Use whenever asked for an artifact, page, widget, chart or mock-up "in the pelmeniboiler style", "matching Wendy's site", "in the site's theme", or for anything going onto that site.
---

# The pelmeniboiler theme

The site looks like a small, flat, monochrome desktop: square windows with a 2px border and an
inverted title bar, a serif body face, and nothing that moves. It is designed for e-ink readers
first, so every rule below follows from "would this survive a 1-bit screen that can't animate?"

**Always use the theme. No default browser or OS visuals or animations, ever.** That is the whole
skill in one line; the rest is how.

## Start here

1. Copy `assets/starter.html`.
2. Paste the whole of `assets/theme.css` into its `<style>` and the whole of `assets/theme.js`
   into its closing `<script>`. Inline both: artifacts can't load files from the site. The only
   external request is Google Fonts (Frank Ruhl Libre, EB Garamond, Noto Emoji), already linked.
3. Build inside `.window` blocks. Write page rules with the theme's variables only.

`theme.css` gives you, with no extra classes: themed links, buttons, inputs, checkboxes and radios,
scrollbars, focus rings, selection, `kbd`, `table`, `aside`/`blockquote`, `pre`, the site's own
cursor set, and a global switch-off of transitions, animations and smooth scrolling.
`theme.js` (the site's own `native.js` and `tooltip.js`) replaces, automatically:
every `<select>` with the theme's dropdown, every `<input type="file">` with a theme button,
every `<input type="date">` with the site's calendar, every `title=""` with the theme's tooltip,
and provides `pelmeniDialog.alert/confirm/prompt` (Promises) for dialogs.

## Colour

- **Two colours: paper and ink.** Light is `#ffffff` / `#000000`, dark is `#000000` / `#ffffff`.
  Dark follows the OS unless `<html data-theme="light|dark">` pins it.
- Use only `var(--bg-color)`, `var(--text-color)`, `var(--border-color)`, `var(--win-bg-color)`,
  `var(--inv-bg-color)`, `var(--inv-text-color)`, `var(--link-hover-bg)`, `var(--link-hover-color)`.
  Never a literal colour in page rules.
- **No greys, no opacity, no shadows, no gradients, no rounded corners** (radio buttons stay round;
  that's the one circle). Grey dithers into noise on e-ink.
- Hover, active and selected states **invert**: ink background, paper text. Selected also goes bold.
- Disabled is **dashed border + line-through**, never greyed out.
- Optional colour palettes from the site: `data-theme="champagne | bubblegum | techelet | zelyonny |
  akai | rindswurst | tapuz | moroz"`. They remap the same variables, so a page written to the
  variables works in all of them for free. Default to light/dark unless asked.
- Charts and diagrams: one ink colour. Tell series apart with line style (solid, dashed, dotted),
  fill pattern (hatching, dots), markers, or direct labels — never with hue. Fills are either ink
  or paper. Lines 2px for structure, 1px for gridlines and dividers.

## Motion

None. No transitions, fades, slides, spinners, smooth scrolling, autoplaying anything, animated
SVG or canvas loops. State changes snap. A loading state is text, not a spinner. If something must
update over time (a clock), redraw it in steps, not tweens. `theme.css` already forces
`transition: none; animation: none` on everything — don't fight it.

## Native UI: never the browser's or the OS's

| Instead of | Use |
|---|---|
| `cursor: pointer` / any bare cursor keyword | `cursor: var(--cur-pointer, pointer)`, likewise `--cur-default`, `--cur-text`, `--cur-move`, `--cur-copy` (base elements already get them) |
| `alert()`, `confirm()`, `prompt()` | `await pelmeniDialog.alert(text)`, `.confirm(text)` → true/false, `.prompt(text, value)` → string or null |
| the system tooltip | a plain `title=""` (theme.js draws it) |
| a native `<select>` / file button / date picker | keep the native element; theme.js redraws it. For a calendar on any button: `pelmeniCalendar(button, isoOrEmpty, (iso) => …, canClear)` |
| `toLocaleDateString()` in the UI, or the browser's date picker | the site's calendar; dates written out like `29 November 2026` |
| colour emoji | `<span class="symbol">📓</span>` — drawn monochrome by Noto Emoji |
| default focus ring | already themed: 2px ink outline, 2px offset |
| default scrollbars, checkboxes | already themed |

## Type

- Body: `var(--font-body)` (Frank Ruhl Libre, then EB Garamond for Cyrillic and Greek), line-height 1.5.
- Paragraphs 14px. Window titles bold, one line, ellipsis. Headings bold, no other weight play.
- Numbers that line up: `font-variant-numeric: tabular-nums`.
- Hebrew is first-class: `dir="rtl"` blocks, logical properties (`margin-inline-start`,
  `inset-inline-end`, `border-inline-start`), never left/right for layout.

## Layout and parts

- **Window** — the unit of everything:
  ```html
  <section class="window">
    <div class="title-bar"><span class="title"><span class="symbol">📓</span> blog.posts</span><button class="close-btn" type="button" title="close">&times;</button></div>
    <div class="content">…</div>
  </section>
  ```
  2px border, 28px inverted title bar, 10px content padding. Several windows sit in a
  `.desktop` (flex, wrapping, 16px gap). On phones they stack full-width.
- **Titles** are `noun.noun`, lowercase, after a monochrome symbol: `ℹ user.about`, `📓 blog.posts`,
  `🗀 app.library`, `⚙ system.settings`. A page's big name can be framed `❯ Name ❮`.
- **Buttons**: 2px border, square, paper fill; invert on hover. Toggle groups mark the chosen one
  with `class="active"` or `aria-pressed="true"`.
- **Tabs / side nav**: a row (`.tabs`) or column of items split by 1px lines; the current one bold
  with a 3px ink bar.
- **Dividers**: `<hr>` (1px) inside text, `.divider` (2px) between sections.
- **Asides and quotes**: 4px ink rule on the inline-start side, italic.
- **Keys**: `<kbd>` — keycap with a 3px bottom edge (it stands in for a shadow).
- **Tables**: 1px ink grid, header row inverted.
- **Off/unavailable** items in a list: `class="off"` (struck through).
- Images get a 2px border. Prefer high-contrast, dither-friendly images.

## Words

- **No explanatory copy.** No captions explaining the UI, no "Click here to…", no onboarding
  blurbs. If a design needs a caption, fix the design. Labels are short and lowercase.
- **G-d is never written out**, in English or Hebrew (no אלקים, no יי), in content, data, code,
  comments, file names or alt text.
- The prose on the site is Wendy's. Don't invent copy in her voice; use the text you were given,
  or neutral placeholders she'll replace.
- Graflect (her constructed script): call it SLUG when discussing it; don't invent spellings.

## Before you hand it over

- Search the page for: `#` colours outside `theme.css`, `rgba(`, `opacity`, `box-shadow`,
  `border-radius`, `transition`, `animation`, `@keyframes`, `scroll-behavior: smooth`,
  `cursor: pointer`, `alert(`, `confirm(`, `prompt(`, `toLocale`, grey hex values. Each is a bug.
- Check it in light and dark (`data-theme="dark"`), and at 375px wide with no sideways scroll.
- Squint at it as 1-bit black and white: everything still readable and every state still distinct?

## Keeping this skill current

In the site repo, `npm run skill` rebuilds `assets/theme.css` (palettes and cursors from
`styles/pelmeni2025.css`) and `assets/theme.js` (from `scripts/native.js` and `scripts/tooltip.js`);
`npm run skill -- --zip` also writes `pelmeni-theme.zip` for uploading. Edit
`assets/theme.src.css`, never `assets/theme.css`.
