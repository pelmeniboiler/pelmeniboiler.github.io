# Comments

A comment list for any page, with replies. Each commenter's name is their IP address, as on Wikipedia. Their flag shows where that
address is, down to the region wherever the site has a flag for it (a US state, a UK nation, Dagestan, Gagauzia…).
An AI reads every comment first:
- A harmless comment goes up at once, and you get an email with a link to take it down.
- A doubtful comment waits, and you get an email with a link to read it and put it up.
- Spam is dropped.

The parts:
- `worker.mjs` is the server. It's one standard `fetch` handler, so it runs on Cloudflare Workers (set up below) or any
  host with the same interface.
- `/scripts/comments.js` and `/styles/comments.css` draw the list and the form, on this site or any other.
- `/tools/comments.html` is where the emails' links lead.
- Comments are kept as JSON in a GitHub repository, one file per thread (`comments/<thread>.json`).

Everything below is free.

## Setting it up

1. **Somewhere to keep the comments.** Make a new public repository, `pelmeniboiler/comments`, with a README so it has
   a `main` branch. A different name goes in `GITHUB_REPO` in `wrangler.toml`. Keeping them in their own repository
   means a new comment doesn't rebuild the site.
2. **A key to write there.** In GitHub, go to Settings → Developer settings → Fine-grained tokens. Make a token for
   that one repository with **Contents: Read and write**.
3. **Email.** Sign up at [resend.com](https://resend.com) with the address the alerts should go to, and make an API
   key. With no domain of your own, Resend sends only to that address, from `onboarding@resend.dev`, which is all
   this needs.
4. **Cloudflare.** Sign up at [dash.cloudflare.com](https://dash.cloudflare.com). The free plan covers the Worker,
   Workers AI and the rate limit. Then, from this folder:

   ```
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN      # the token from step 2
   npx wrangler secret put RESEND_API_KEY    # the key from step 3
   npx wrangler secret put ALERT_EMAIL       # where the emails go
   npx wrangler secret put SECRET            # any long random string: it signs the emails' links
   npx wrangler deploy
   ```

   `deploy` prints the Worker's address, e.g. `https://comments.<you>.workers.dev`.
5. **Point the site at it.** Put that address in `ENDPOINT` at the top of `/scripts/comments.js`.
6. **Add comments to a post:**

   ```html
   <section class="comments" data-thread="claude-emojis"></section>
   <script src="/scripts/comments.js" defer></script>
   ```

   On another site, use the full address of the script, and add that site to `ORIGINS` in `wrangler.toml`:

   ```html
   <section class="comments" data-thread="a-post" data-endpoint="https://comments.<you>.workers.dev"></section>
   <script src="https://pelmeniboiler.github.io/scripts/comments.js" defer></script>
   ```

## Choices to know about

- **Every comment waits instead:** set `REVIEW = "manual"`.
- **A different AI:** with no Workers AI (on another host), set an `ANTHROPIC_API_KEY` secret and Claude reviews.
  That one isn't free. With neither, every comment waits for you.
- **Region flags** go by who governs a place in fact (your rule). A place that runs itself, whose people say so, with
  nobody else in control, gets its own flag: Northern Cyprus, Transnistria, Somaliland, Abkhazia, South Ossetia.
  Judea and Samaria get Israel's flag, Gaza the IDF's (until a deal), Tibet China's; Crimea and Sevastopol Russia's.
  On the front in Ukraine it goes town by town: a town Russia holds gets the flag of what runs it (the DPR's, the
  LPR's, Russia's Zaporozhye or Kherson), a town Ukraine holds its oblast's Ukrainian flag; towns still fought over get their oblast's
  usual one. The front moves, so the town lists (`front(…)` in `worker.mjs`) need keeping up. These are `DE_FACTO` at
  the top of `worker.mjs`. Regions whose own government flies a flag (US states, UK nations, Russia's republics,
  oblasts and krais, Ukraine's oblasts…) are `REGIONS`.
- **The Name** is hyphenated in comments as it is everywhere on the site.
- **Bots** that fill a hidden field, or post faster than anyone types, are told it worked and nothing happens.
- **The emails' links last 30 days.**
