# Fafnir: a Graflect model that writes whole sentences. A briefing for Claude on Geniza

Read `build/g2p/TRAINING.md` first for the machine (Windows, PowerShell, `python`, `npm.cmd`, the P40 and its
cu118 torch build). This file is the plan for the next model. Read all of it before running anything.

## Why Fafnir next, and not Tohru 3

The sentence bench (`build/g2p/sentbench.py`, written up in `inprogress/graflect-graded.html`, "The sentence bench")
settled it. On words Wendy's dictionary already has, every contestant is at 99%: copying her is solved. The bench
is decided by two things a word-at-a-time model can't do well:

| | words she had never written | Hebrew |
|---|---|---|
| Opus | 70% | 45% |
| Sonnet | 64% | 20% |
| Tohru 2 | 57% | 0% |
| the rules | 53% | 0% |

Tohru only sees one word at a time and never sees Hebrew. A model that reads whole lines can use context (read
or read, the before a vowel, which names stay Latin), switch into Hebrew, and learn her accent from Opus's
whole sentences instead of single words. Opus is the teacher: it leads every column above.

## Rules that are not negotiable

- **The Name is never written out**, in any language, in anything you write, generate, or commit: English G-d,
  Hebrew אלקים or יי, Spanish D-os, Latin D-o. Teacher sentences that contain it are written hyphenated. Code
  that must find it builds it at run time (see `written_out` in `sentbench.py`). Read `CLAUDE.md` once.
- **The bench stays blind.** Do not open `build/g2p/sentbench/wendy.json`, `results.*`, `analysis.json`, or
  `inprogress/graflect-graded.html`'s bench section, and keep them out of every prompt and every training file.
  Fafnir answers the bench sealed, like everyone else. Also keep out the bench's own text: chapter 12 of Jane Eyre,
  Tefilat HaDerech, and Genesis 32:1–3 (Yaakov, the angels, Machanayim). `tools/sentbench-passages.json` has them.
- **Only public-domain text goes in the repository**: Jane Eyre (Project Gutenberg #1260) and the 1917 JPS
  Tanakh with its Hebrew (Sefaria). Nothing from the copyrighted bench passages (Eco, Calvino, Nabokov, Mishima, the song).
- **Talk about spellings in SLUG.** Her spelling decisions are hers: don't invent rules for her, report what you find.
- Lines a machine wrote (`build/g2p/machine-lines.json`) are not hers; leave them out.

## Step 1: Fafnir's teacher sentences, from Opus

You can start subagents; use model **opus** for every batch (it's the teacher; no other model).

1. **Sources** (write a small script, `build/g2p/fafnir.py sources`):
   - Jane Eyre, every chapter but 12, split into sentences of 5–60 words.
   - The Tanakh, interlinear, in the bench's format: a Hebrew phrase with its vowels, an em dash, the 1917 JPS
     English for it (`יְהִי רָצוֹן מִלְּפָנֶיךָ — May it be Your will,`). Verse by verse is fine. Skip Genesis 32:1–3.
     Where the JPS English writes the Name, write Hashem instead (as the bench does); where the Hebrew has it,
     write יי or אלקים. Check every line with `written_out()` before it goes anywhere.
   - About 3,000 English lines and 1,500 interlinear lines to start.
2. **Requests** (`fafnir.py requests DIR`): batches of 40 lines, one file each, holding everything Opus needs and nothing else:
   - the SLUG table (`build/g2p/slugmap.py`, and `blog/graflect.html`'s Consonants, Vowels and Other Symbols),
   - her dictionary in SLUG: `sentbench.hers()` (her article words, then `defaultWordMap`, which wins),
   - 150 of her own lines as examples (`second_opinion.lines()`: English, then her SLUG),
   - `sentbench.NOTES` (how to spell a line: in context, Hebrew read Israeli, Latin in ‹›, punctuation kept),
   - **what the bench taught us about her accent** (her habits, as seen; they are the main reason Opus beats CMUdict):
     - the vowel of *nurse*, stressed or not, is ʊɹ, written ur: wurld, furst, hurd, wur, rædhur, burst, leturz, šæturīngg
       (her older lines have frst and hrd: she hadn't noticed the u; her dictionary now has furst and hurd);
     - an unstressed first syllable keeps a full vowel: resīv, devowt, enēblz, rīpītīngg, rīgēn;
     - -ing is īngg (plīdīngg, rīpītīngg), but long and along are plain ng: láng, xláng;
     - t and d before r are tʃ and dʒ, written c and j: scrángglī, scraivz, næcrul;
     - a vowel before l or n in an unstressed ending is written: vesxlz, sīngxl;
     - her context pairs are all right, each in its place: ár/owr, yōr/yir, dhen/dhän;
     - Hebrew: tsere ē (lēšálōm), tsadi tz (rhátzōn), ayin as x (yáxkōv), resh rh, a sounded sheva.
   - Ask for one JSON object {line id: SLUG}. Tell the subagent to read only its request file, open nothing else,
     run no commands. (Anything else it reads could hold the bench.)
3. **Check every answer** (`fafnir.py merge DIR` → `build/g2p/fafnir/teacher.jsonl`):
   - letters Graflect doesn't have (a plain a or o, capitals outside ‹›): the same test as `strays()` in
     `tools/sentbench.html`. Send the batch back to Opus, not to yourself.
   - the Name written out: reject.
   - punctuation and the em dash kept; one SLUG word per English word, roughly (report lines far off).
   - how often a word in her dictionary comes back spelled as her dictionary has it. Report the rate; above 95% is healthy.
   Commit `teacher.jsonl` (it's public-domain text and Opus's spellings).

## Step 2: train

- **Base model**: a small open instruction model, 1–3 billion parameters, with a licence that allows it: Qwen2.5-1.5B-Instruct
  (Apache 2.0) first; if 1.5B is clearly short, a 3B model, after checking its licence (not every Qwen size is
  Apache 2.0; say which licence you chose and why). Fine-tune with LoRA (PEFT): rank 16, alpha 32, on the
  attention and MLP projections. The P40 is Pascal: train in **fp32** (fp16 is slow there and bf16 doesn't exist).
  Gradient checkpointing on; batch 4 with gradient accumulation to 32; lines up to 256 tokens.
- **Format**: `English: <line>\nSLUG: <her line>` and train on the SLUG part only. SLUG out, glyphs after
  (`slugmap.to_glyph`), never glyphs as tokens.
- **Data**: her ~420 lines, five times over (so the teacher doesn't outvote her, as Tohru 2's weight 5 did), and
  Opus's teacher lines once. Hold out 5% of the teacher lines to watch loss; 3 epochs at 2e-4 to start.
- Report wall time, peak memory, GPU-Util and power draw (`nvidia-smi -l 1`), as before.

## Step 3: grade

1. **The sentence bench**, sealed: Fafnir spells every line of `tools/sentbench-passages.json`, then
   `python build/g2p/sentbench.py seal fafnir answers.json`. Don't run `grade` and don't open the results: commit the
   sealed answers and tell Wendy; the main session grades it next to the others.
2. **Her articles**, held out one at a time (`npm.cmd run gt:eval`) needs ten trainings, one per article. Run it
   once, at the end, with the setting you'd keep. Caveat to report: Opus wrote the teacher lines after reading all
   her articles, so a little of a held-out article may reach Fafnir secondhand (Tohru 2 had the same).
3. Try at most three settings in all (base size, epochs, her weight). Report every one, not only the best.

## What to commit

On a branch `geniza/fafnir-<date>`: `build/g2p/fafnir.py`, `build/g2p/fafnir/teacher.jsonl`, the sealed bench
answers, and a short report (`build/g2p/fafnir/REPORT.md`: settings, times, numbers). Not the weights (keep
`fafnir/` checkpoints on Geniza). Open a pull request; don't merge it.
