// test/comments.test.mjs — the comments worker (comments-worker/worker.mjs), with GitHub, Resend and the AI faked.
//
//   node test/comments.test.mjs
import worker, { flagOf, flagEmoji, hyphenateName, whereFrom, sign } from '../comments-worker/worker.mjs';

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log(`✅ ${msg}`); } else { fail++; console.log(`❌ ${msg}`); } };

// ---- fakes: a repository's files, sent emails, and an AI that says what it's told to ----
const files = new Map(); const mails = []; let conflictOnce = false;
globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.host === 'api.resend.com') { mails.push(JSON.parse(init.body)); return new Response('{"id":"m"}', { status: 200 }); }
    if (u.host === 'api.github.com') {
        const p = decodeURIComponent(u.pathname.replace(/^\/repos\/[^/]+\/[^/]+\/contents\//, ''));
        if (!init.method || init.method === 'GET') {
            const f = files.get(p);
            return f ? new Response(JSON.stringify({ content: Buffer.from(f.text).toString('base64'), sha: f.sha })) : new Response('{}', { status: 404 });
        }
        const b = JSON.parse(init.body);
        if (conflictOnce) { conflictOnce = false; files.set(p, { text: '[]\n', sha: 'other' }); return new Response('{}', { status: 409 }); }
        if ((files.get(p)?.sha || undefined) !== b.sha) return new Response('{}', { status: 409 });
        files.set(p, { text: Buffer.from(b.content, 'base64').toString('utf8'), sha: `s${files.size}${Date.now()}` });
        return new Response('{}', { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
};
let say = 'publish', asked = '';
const env = {
    GITHUB_REPO: 'o/comments', GITHUB_TOKEN: 't', SECRET: 'a long random string', ALERT_EMAIL: 'someone@example.com', RESEND_API_KEY: 'r',
    ORIGINS: 'https://pelmeniboiler.github.io',
    AI: { run: async (model, { messages }) => { asked = messages.at(-1).content; return { response: `{"verdict": "${say}", "reason": "because"}` }; } },
};
const SITE = 'https://pelmeniboiler.github.io';
const post = (body, { ip = '203.0.113.7', cf = { country: 'US', regionCode: 'CA' }, origin = SITE } = {}) => {
    const r = new Request('https://comments.example.workers.dev/comments', { method: 'POST', headers: { origin, 'cf-connecting-ip': ip, 'content-type': 'application/json' }, body: JSON.stringify({ thread: 'claude-emojis', page: `${SITE}/blog/claude-emojis/en/`, t: 9000, ...body }) });
    Object.defineProperty(r, 'cf', { value: cf });
    return worker.fetch(r, env).then(async (res) => ({ status: res.status, body: await res.json() }));
};
const get = (thread) => worker.fetch(new Request(`https://comments.example.workers.dev/comments?thread=${thread}`), env).then((r) => r.json());
const moderate = (token, action) => worker.fetch(new Request('https://comments.example.workers.dev/moderate', { method: 'POST', headers: { origin: SITE }, body: JSON.stringify({ token, action }) }), env).then(async (r) => ({ status: r.status, body: await r.json() }));
const tokenOf = (mail) => decodeURIComponent(mail.text.match(/#e=[^&]+&t=(\S+)/)[1]);

// ---- where from ----
ok(flagOf('US', 'CA') === 'us-ca' && flagOf('GB', 'SCT') === 'gb-sct' && flagOf('GB', '', 'Wales') === 'gb-wls' && flagOf('RU', 'DA') === 'ru-da'
    && flagOf('IQ', 'AR') === 'iq-kr' && flagOf('FR', 'IDF') === 'fr' && flagOf('UA', '46') === 'ua-46' && flagOf('T1') === '' && flagOf('') === '',
    'A place is the finest flag the site has: a state, a UK nation, a Russian or Ukrainian region, the Kurdistan Region; disputed places and unknown regions their country; Tor none');
ok(flagOf('PS', 'RBH') === 'il' && flagOf('PS', '') === 'il' && flagOf('PS', 'GZA') === 'il-idf' && flagOf('PS', '', 'Gaza Strip') === 'il-idf' && flagOf('PS', '', '', 'Khan Younis') === 'il-idf'
    && flagOf('CY', '06') === 'cy-ncy' && flagOf('CY', '01', '', 'Nicosia') === 'cy' && flagOf('TR', '', '', 'Girne') === 'cy-ncy' && flagOf('TR', '34', '', 'Istanbul') === 'tr'
    && flagOf('MD', '', '', 'R\u00eebni\u021ba') === 'md-sn' && flagOf('MD', 'BD') === 'md-sn' && flagOf('MD', 'C') === 'md' && flagOf('RO', '', '', 'Slobozia') === 'ro'
    && flagOf('GE', 'AB') === 'ge-ab' && flagOf('RU', '', '', 'Tskhinvali') === 'ge-ose' && flagOf('GE', 'TB', '', 'Tbilisi') === 'ge'
    && flagOf('UA', '43') === 'ru-cr' && flagOf('RU', '', '', 'Simferopol') === 'ru-cr' && flagOf('UA', '40') === 'ru-sev' && flagOf('UA', '43', '', 'Sevastopol') === 'ru-sev' && flagOf('UA', '30', '', 'Kyiv') === 'ua-30'
    && flagOf('RU', 'TA') === 'ru-ta' && flagOf('RU', 'SE') === 'ru-se' && flagOf('RU', 'MOW') === 'ru-mow'
    && flagOf('SO', 'WO') === 'so-sml' && flagOf('SO', 'SO') === 'so' && flagOf('CN', 'XZ') === 'cn' && flagOf('AZ', '', '', 'Stepanakert') === 'az',
    'De facto: Crimea and Sevastopol Russia\'s, Judea and Samaria Israel, Gaza the IDF, Northern Cyprus, Transnistria, Abkhazia, South Ossetia, Somaliland; Tibet China, Artsakh Azerbaijan');
ok(flagOf('UA', '14', '', 'Mariupol') === 'ua-dpr' && flagOf('RU', '', '', 'Horlivka') === 'ua-dpr' && flagOf('UA', '14', '', 'Kramatorsk') === 'ua-14' && flagOf('UA', '14') === 'ua-14'
    && flagOf('UA', '09') === 'ua-lpr' && flagOf('UA', '23', '', 'Melitopol') === 'ru-zap' && flagOf('UA', '23', '', 'Zaporizhzhia') === 'ua-23'
    && flagOf('UA', '65', '', 'Nova Kakhovka') === 'ru-khe' && flagOf('UA', '65', '', 'Kherson') === 'ua-65' && flagOf('UA', '63', '', 'Kharkiv') === 'ua-63' && flagOf('SH', 'TA') === 'ta' && flagOf('RU', 'NVS') === 'ru-nvs',
    'The front: a town Russia holds takes what runs it, a town Ukraine holds its oblast\'s flag, Luhansk the LPR\'s');
ok(flagEmoji('jp') === '\u{1F1EF}\u{1F1F5}' && flagEmoji('gb-sct') === '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}', 'A flag key copies as its emoji');
{
    const v = new Request('https://x/', { headers: { 'x-vercel-ip-country': 'GB', 'x-vercel-ip-country-region': 'ENG', 'x-real-ip': '198.51.100.2' } });
    const n = new Request('https://x/', { headers: { 'x-nf-client-connection-ip': '2001:db8::1', 'x-nf-geo': btoa(JSON.stringify({ country: { code: 'US' }, subdivision: { code: 'TX' } })) } });
    const a = whereFrom(v), b = whereFrom(n);
    ok(a.ip === '198.51.100.2' && a.flag === 'gb-eng' && b.ip === '2001:db8::1' && b.flag === 'us-tx', 'Vercel and Netlify say where a commenter is too');
}

// ---- the Name, built here from escapes ----
{
    const N = 'God', D = 'Dios', H = 'אלהים';
    const out = hyphenateName(`${N} bless, ${N.toUpperCase()}'s, ${D} mío, ${H}, demi${N.toLowerCase()}`);
    ok(out === `G-d bless, G-D's, D-os mío, אלקים, demi${N.toLowerCase()}`, `A comment's Name is hyphenated as Wendy writes it (${out})`);
}

// ---- posting ----
{
    say = 'publish';
    const r = await post({ text: 'What a lovely hat.\u0000\n\n\n\nReally.' });
    const list = await get('claude-emojis');
    ok(r.status === 200 && r.body.status === 'published' && list.length === 1 && list[0].ip === '203.0.113.7' && list[0].flag === 'us-ca' && list[0].text === 'What a lovely hat.\n\nReally.',
        `A harmless comment goes up at once, named by its address, flagged by its state (${JSON.stringify(list)})`);
    const m = mails.at(-1);
    ok(mails.length === 1 && m.to[0] === 'someone@example.com' && /New comment/.test(m.subject) && m.text.includes('https://pelmeniboiler.github.io/tools/comments.html#e=https%3A%2F%2Fcomments.example.workers.dev&t='),
        'Wendy gets an email, with a link to take it down');
    const rm = await moderate(tokenOf(m), 'remove');
    ok(rm.body.status === 'removed' && (await get('claude-emojis')).length === 0, 'The email\'s link takes it down');
    const back = await moderate(tokenOf(m), 'publish'); await moderate(tokenOf(m), 'remove');
    ok(back.body.status === 'published' && (await get('claude-emojis')).length === 0, 'And puts it back, and takes it down again');
}
{
    say = 'publish';
    const who = await worker.fetch(Object.defineProperty(new Request('https://w/whoami', { headers: { 'cf-connecting-ip': '203.0.113.50' } }), 'cf', { value: { country: 'PS', regionCode: 'GZA' } }), env).then((r) => r.json());
    ok(who.ip === '203.0.113.50' && who.flag === 'il-idf', `The page can ask who it would post under (${JSON.stringify(who)})`);
    const top = await post({ text: 'First!' });
    const reply = await post({ text: 'Second, and in reply.', parent: top.body.comment.id }, { ip: '198.51.100.20', cf: { country: 'CY', regionCode: '06' } });
    const list = await get('claude-emojis'), m = mails.at(-1);
    ok(reply.body.comment.parent === top.body.comment.id && list.find((x) => x.id === reply.body.comment.id).parent === top.body.comment.id && list.find((x) => x.id === reply.body.comment.id).flag === 'cy-ncy'
        && asked.includes('<reply-to>\nFirst!\n</reply-to>') && m.text.includes('replying to 203.0.113.7'),
        'A reply keeps what it answers; the reviewer and the email see what that was');
    const orphan = await post({ text: 'To nothing', parent: 'zzzz9999' });
    ok(!orphan.body.comment.parent, 'A reply to a comment that isn\'t up is a comment of its own');
    for (const c of await get('claude-emojis')) { const t = await sign(env, { act: 'remove', thread: 'claude-emojis', id: c.id }); await moderate(t, 'remove'); }
}
{
    say = 'hold';
    const r = await post({ text: 'You are all <b>idiots</b>' }, { ip: '198.51.100.9', cf: { country: 'GB', regionCode: 'SCT' } });
    ok(r.body.status === 'held' && (await get('claude-emojis')).length === 0, 'A doubtful comment waits');
    const m = mails.at(-1);
    ok(/waiting/i.test(m.subject) && m.html.includes('&lt;b&gt;idiots&lt;/b&gt;') && !m.html.includes('<b>idiots'), 'Its email carries it, escaped');
    const t = tokenOf(m);
    const bad = await moderate(t.slice(0, -3) + (t.endsWith('AAA') ? 'BBB' : 'AAA'), 'publish');
    ok(bad.status === 403 && (await get('claude-emojis')).length === 0, 'A changed link does nothing');
    conflictOnce = true;   // someone else writes the file in between: tried again
    const pub = await moderate(t, 'publish'); await moderate(t, 'publish');
    const list = await get('claude-emojis');
    ok(pub.body.status === 'published' && list.length === 1 && list[0].flag === 'gb-sct' && list[0].ip === '198.51.100.9', 'One click puts it up, once, even when the file changed meanwhile');
}
{
    say = 'spam'; const before = mails.length;
    const r = await post({ text: 'Cheap watches www.example.com' });
    ok(r.body.status === 'held' && mails.length === before && (await get('claude-emojis')).length === 1, 'Spam is dropped, no email');
    say = 'publish';
    const bot = await post({ text: 'hi', website: 'http://spam' }); const fast = await post({ text: 'hi', t: 200 });
    ok(bot.body.status === 'held' && fast.body.status === 'held' && mails.length === before && (await get('claude-emojis')).length === 1, 'A bot (the hidden field, or too fast) is told it worked, and nothing happens');
    const away = await post({ text: 'hi' }, { origin: 'https://elsewhere.example' });
    ok(away.status === 403, 'Only the sites it serves may post');
    const noai = await worker.fetch(Object.defineProperty(new Request('https://w/comments', { method: 'POST', headers: { origin: SITE, 'cf-connecting-ip': '192.0.2.1' }, body: JSON.stringify({ thread: 'x', text: 'hello', t: 5000 }) }), 'cf', { value: { country: 'JP' } }), { ...env, AI: undefined });
    ok((await noai.json()).status === 'held', 'With no reviewer, everything waits for Wendy');
}

console.log(`\n${fail ? '❌' : '🎉'} comments: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
