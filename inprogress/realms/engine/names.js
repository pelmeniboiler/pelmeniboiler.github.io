// Languages: a phonology, a small lexicon of core meanings, and names built from them. A daughter language is its
// parent with 2–4 regular sound changes applied to every word, so related languages visibly share roots.
//
// Words are kept in a phonemic spelling (one character per sound: š č ž ǧ þ ð x ñ …); names are written through the
// language's own spelling (phonology.spell: š may be written sh, sz, sch or š), so languages look different on the page.
//
// House rule: the Name is never written. nameIsAllowed (state.js) and the roots below, decoded only at run time,
// reject any generated name containing a word for a deity in a language we know of; the generator then tries again.

import { Rng, rngOf } from './rng.js';
import { nameIsAllowed } from './state.js';

// Core meanings every language has a word for. Affixes are words too (so they change with the language).
export const MEANINGS = ['water', 'river', 'hill', 'mountain', 'king', 'people', 'sun', 'moon', 'home', 'gold', 'holy', 'field',
    'fort', 'sea', 'forest', 'stone', 'town', 'lord', 'land', 'star', 'fire', 'iron', 'horse', 'great', 'new', 'old', 'high',
    'white', 'black', 'red', 'bread', 'wind', 'valley', 'lake', 'island', 'salt', 'wine', 'faith', 'law', 'light', 'house',
    'son', 'friend', 'word', 'bridge', 'ford', 'spring', 'wolf', 'bear', 'oak', 'path', 'grain', 'shield', 'song', 'speech'];
const SHORT = new Set(['great', 'new', 'old', 'high', 'white', 'black', 'red', 'son', 'home', 'sea', 'sun', 'oak', 'fire', 'law', 'word']);
// suffixes: person, dynasty, place, realm, people (adjective of a people), faith
const AFFIXES = ['-person', '-dynasty', '-place', '-realm', '-people', '-faith'];

// Roots of words for a deity in several languages, shifted one letter up so the source never spells them.
const BLOCKED = ['efvt', 'efp', 'ejp', 'ejfv', 'hpuu', 'hve', 'bmmbi', 'jmbi', 'fmpi', 'fmbi', 'uifp', 'zbix', 'kbix', 'zix',
    'cph', 'cvi', 'ufohsj', 'ejfw', 'bepob', 'jtufo', 'kvnbmb']
    .map((s) => Array.from(s, (c) => String.fromCharCode(c.charCodeAt(0) - 1)).join(''));
const FOLD = { 'þ': 'th', 'ð': 'dh', 'æ': 'ae', 'ø': 'o', 'ß': 'ss' };
/** a generated name may be used: passes nameIsAllowed and contains no blocked root (diacritics folded) */
export function nameIsClean(s) {
    if (!nameIsAllowed(s)) return false;
    const folded = Array.from(s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(), (c) => FOLD[c] || c).join('');
    if (!nameIsAllowed(folded)) return false;
    const letters = folded.replace(/[^a-z]/g, '');
    return !BLOCKED.some((b) => folded.includes(b) || letters.includes(b));
}

// ── phoneme inventories ──
const VOWELS_ALL = ['a', 'e', 'i', 'o', 'u', 'ä', 'ö', 'ü', 'å'];
const FRONT = new Set(['e', 'i', 'ä', 'ö', 'ü']);
const isV = (c) => VOWELS_ALL.includes(c);
const CONS_CORE = ['p', 't', 'k', 'm', 'n', 's', 'l', 'r'];
const CONS_EXTRA = ['b', 'd', 'g', 'h', 'f', 'v', 'z', 'w', 'y', 'š', 'č', 'ž', 'x', 'þ', 'ð', 'q', 'ñ', 'ǧ'];
const NASALS = ['m', 'n'];
const LIQUIDS = ['l', 'r'];
const ONSET_CLUSTERS = ['pr', 'tr', 'kr', 'br', 'dr', 'gr', 'pl', 'kl', 'bl', 'gl', 'fr', 'fl', 'st', 'sk', 'sp', 'šk', 'tw', 'kw', 'sl', 'sm', 'sn', 'þr', 'xr', 'dw'];
const SHAPES = ['CV', 'CVC', 'V', 'CVN', 'CCV', 'CVL', 'VC', 'CVV', 'CCVC'];
// how each language may write the sounds that Latin letters lack
const SPELLINGS = {
    'š': ['sh', 'š', 'sz', 'sch', 'x'], 'č': ['ch', 'č', 'cz', 'tch', 'c'], 'ž': ['zh', 'ž', 'j', 'zs'],
    'þ': ['th', 'þ', 'th'], 'ð': ['dh', 'ð', 'th'], 'x': ['kh', 'x', 'ch', 'h'], 'ñ': ['ny', 'ñ', 'gn', 'ny'],
    'ǧ': ['j', 'j', 'gi', 'g'], 'q': ['q', 'k', 'q'], 'y': ['y', 'j', 'y'], 'w': ['w', 'v', 'w'],
    'ä': ['ä', 'ae', 'e', 'ä'], 'ö': ['ö', 'oe', 'ö'], 'ü': ['ü', 'ue', 'y', 'ü'], 'å': ['å', 'aa', 'o', 'å'],
};

function pickN(rng, arr, n) { return rng.shuffle(arr.slice()).slice(0, Math.max(0, Math.min(n, arr.length))); }

function newPhonology(rng) {
    const consonants = [...CONS_CORE.filter(() => !rng.chance(120)), ...pickN(rng, CONS_EXTRA, rng.range(3, 8))];
    for (const c of ['t', 'n']) if (!consonants.includes(c)) consonants.push(c);
    const vowels = ['a', 'i', 'u'];
    if (rng.chance(850)) vowels.push('e');
    if (rng.chance(800)) vowels.push('o');
    for (const v of pickN(rng, ['ä', 'ö', 'ü', 'å'], rng.weighted([5, 3, 2]))) vowels.push(v);
    const shapes = ['CV', ...pickN(rng, SHAPES.slice(1), rng.range(2, 4))];
    const shapeWeights = shapes.map((s, i) => (i === 0 ? 6 : s === 'CVV' || s === 'V' ? 1 : rng.range(1, 5)));
    const onsets = ONSET_CLUSTERS.filter((cl) => Array.from(cl).every((c) => consonants.includes(c)) && rng.chance(600));
    let finals = consonants.filter((c) => rng.chance(c === 'n' || c === 'r' || c === 's' || c === 'l' ? 900 : 450));
    if (!finals.length) finals = ['n'];
    const spell = {};
    for (const [ph, opts] of Object.entries(SPELLINGS)) spell[ph] = rng.pick(opts);
    return {
        consonants: consonants.sort(), vowels, shapes, shapeWeights, onsets, finals: finals.sort(),
        minSyllables: 1, maxSyllables: rng.range(2, 3),
        link: rng.pick(vowels.filter((v) => ['a', 'e', 'i', 'o'].includes(v))) || 'a',
        dir: rng.chance(250) ? 'rtl' : 'ltr',
        spell, changes: [],
    };
}

function syllable(rng, ph) {
    const shape = ph.shapes[rng.weighted(ph.shapeWeights)];
    let s = '';
    for (let i = 0; i < shape.length; i++) {
        const k = shape[i];
        if (k === 'C') {
            if (shape[i + 1] === 'C') { // an onset cluster
                if (ph.onsets.length) { s += rng.pick(ph.onsets); i++; continue; }
                continue;
            }
            const coda = i > 0 && shape[i - 1] === 'V';
            s += rng.pick(coda ? ph.finals : ph.consonants);
        } else if (k === 'V') {
            const v = rng.pick(ph.vowels);
            if (shape[i + 1] === 'V') { // a long vowel or a diphthong
                const w = rng.chance(300) ? v : rng.pick(ph.vowels.filter((x) => x === 'i' || x === 'u') .concat([v]));
                s += v + w; i++; continue;
            }
            s += v;
        } else if (k === 'N') {
            s += rng.pick(NASALS.filter((c) => ph.consonants.includes(c)).concat(['n']));
        } else if (k === 'L') {
            s += rng.pick(LIQUIDS.filter((c) => ph.consonants.includes(c)).concat(['r']));
        }
    }
    return s;
}

/** make a word pronounceable: no runs of 3 consonants or 3 vowels, a vowel somewhere, an allowed final */
function repair(w, ph) {
    const out = [];
    for (const c of Array.from(w)) {
        const n = out.length;
        if (n >= 2 && !isV(c) && !isV(out[n - 1]) && !isV(out[n - 2])) continue;  // CCC → CC
        if (n >= 2 && isV(c) && isV(out[n - 1]) && isV(out[n - 2])) continue;     // VVV → VV
        if (n >= 1 && c === out[n - 1] && isV(c) && n >= 2 && out[n - 2] === c) continue;             // no triple vowels
        out.push(c);
    }
    // no doubled consonant at either edge
    while (out.length > 1 && !isV(out[0]) && out[0] === out[1]) out.shift();
    while (out.length > 1 && !isV(out[out.length - 1]) && out[out.length - 1] === out[out.length - 2]) out.pop();
    if (!out.some(isV)) out.push(ph ? ph.link : 'a');
    // a two-consonant word end is clumsy: keep one
    if (out.length > 2 && !isV(out[out.length - 1]) && !isV(out[out.length - 2])) out.pop();
    if (ph && !isV(out[out.length - 1]) && !ph.finals.includes(out[out.length - 1]) && out.length > 2) out.pop();
    return out.join('');
}

function makeWord(rng, ph, syl) {
    let w = '';
    for (let i = 0; i < syl; i++) w += syllable(rng, ph);
    return repair(w, ph);
}

/** the first syllable-ish of a word: up to and including its first vowel, plus one following consonant if any */
function clip(w) {
    const a = Array.from(w);
    let i = a.findIndex(isV);
    if (i < 0) return w;
    while (i + 1 < a.length && isV(a[i + 1])) i++;
    if (i + 1 < a.length && !isV(a[i + 1])) i++;
    return a.slice(0, i + 1).join('');
}

/** join two morphemes, smoothing the seam */
function join(a, b, ph) {
    if (!a) return b; if (!b) return a;
    const A = Array.from(a), B = Array.from(b);
    const aEndV = isV(A[A.length - 1]), bStartV = isV(B[0]);
    if (aEndV && bStartV) return A.slice(0, -1).join('') + b;
    if (!aEndV && !bStartV) {
        const aCC = A.length > 1 && !isV(A[A.length - 2]);
        const bCC = B.length > 1 && !isV(B[1]);
        if (aCC || bCC || A[A.length - 1] === B[0]) return a + ph.link + b;
    }
    return a + b;
}

// ── sound changes: each maps a phonemic word to its daughter form ──
const between = (a, i, f) => i > 0 && i < a.length - 1 && isV(a[i - 1]) && isV(a[i + 1]) ? f(a[i]) : a[i];
const mapChars = (m) => (w) => Array.from(w, (c) => m[c] ?? c).join('');
const VOWEL_SHIFTS = [
    { name: 'vowel raising', map: { e: 'i', o: 'u' } },
    { name: 'vowel fronting', map: { a: 'ä', o: 'ö', u: 'ü' } },
    { name: 'vowel chain shift', map: { a: 'o', o: 'u', u: 'ü' } },
    { name: 'vowel lowering', map: { i: 'e', u: 'o' } },
    { name: 'unrounding', map: { ö: 'e', ü: 'i', å: 'a', o: 'å' } },
    { name: 'a-backing', map: { a: 'å', ä: 'a' } },
];
export const SOUND_CHANGES = {
    voicing: { name: 'voicing between vowels', apply: (w) => { const a = Array.from(w); const m = { p: 'b', t: 'd', k: 'g', s: 'z', f: 'v', č: 'ǧ' }; return a.map((c, i) => between(a, i, (x) => m[x] ?? x)).join(''); } },
    spirantization: { name: 'stops soften to fricatives between vowels', apply: (w) => { const a = Array.from(w); const m = { p: 'f', t: 'þ', k: 'x', b: 'v', d: 'ð', g: 'y' }; return a.map((c, i) => between(a, i, (x) => m[x] ?? x)).join(''); } },
    final_consonant_loss: { name: 'final consonants lost', apply: (w) => { const a = Array.from(w); if (a.length > 3 && !isV(a[a.length - 1]) && a.slice(0, -1).some(isV)) a.pop(); return a.join(''); } },
    apocope: { name: 'final vowels lost', apply: (w) => { const a = Array.from(w); const n = a.length; if (n >= 4 && isV(a[n - 1]) && !isV(a[n - 2]) && isV(a[n - 3])) a.pop(); return a.join(''); } },
    palatalization: { name: 'palatalisation before front vowels', apply: (w) => { const a = Array.from(w); const m = { k: 'č', g: 'ǧ', s: 'š', z: 'ž', t: 'č', n: 'ñ' }; return a.map((c, i) => (i + 1 < a.length && FRONT.has(a[i + 1]) && m[c] ? m[c] : c)).join(''); } },
    final_devoicing: { name: 'final devoicing', apply: (w) => { const a = Array.from(w); const m = { b: 'p', d: 't', g: 'k', z: 's', v: 'f', ž: 'š', ǧ: 'č', ð: 'þ' }; const n = a.length - 1; if (m[a[n]]) a[n] = m[a[n]]; return a.join(''); } },
    h_loss: { name: 'h lost', apply: (w) => { const r = Array.from(w).filter((c) => c !== 'h').join(''); return r.length >= 2 ? r : w; } },
    rhotacism: { name: 's becomes r between vowels', apply: (w) => { const a = Array.from(w); return a.map((c, i) => between(a, i, (x) => (x === 's' || x === 'z' ? 'r' : x))).join(''); } },
    glides: { name: 'glides harden', apply: mapChars({ w: 'v', y: 'ž' }) },
    nasal_assimilation: { name: 'nasals assimilate', apply: (w) => { const a = Array.from(w); for (let i = 0; i + 1 < a.length; i++) { if (a[i] === 'n' && (a[i + 1] === 'p' || a[i + 1] === 'b')) a[i] = 'm'; if (a[i] === 'm' && (a[i + 1] === 't' || a[i + 1] === 'd' || a[i + 1] === 'k')) a[i] = 'n'; } return a.join(''); } },
    prothesis: { name: 'a vowel before initial clusters', apply: (w) => { const a = Array.from(w); return a.length > 1 && !isV(a[0]) && !isV(a[1]) ? 'e' + w : w; } },
    stop_aspiration: { name: 'p and k become f and h', apply: (w) => Array.from(w, (c, i) => (c === 'p' ? 'f' : c === 'k' && i === 0 ? 'h' : c)).join('') },
    vowel_shift: { name: 'vowel shift', apply: null },  // parameterised: see below
};
const CHANGE_KEYS = Object.keys(SOUND_CHANGES);

/** apply a recorded change ({key, map?}) to a word */
function applyChange(ch, w) {
    if (ch.key === 'vowel_shift') return mapChars(ch.map)(w);
    return SOUND_CHANGES[ch.key].apply(w);
}

/**
 * A new language. With a parent, a daughter: the parent's words with 2–4 regular sound changes applied to all of them.
 * Returns { id: -1, name, parent: parentId|-1, phonology, words: {meaning: word}, born: 0 }; the caller sets id (and may
 * set name and born).
 */
export function makeLanguage(rng, parent = null) {
    if (!(rng instanceof Rng)) rng = Rng.fromSeed(String(rng));
    let phonology, words = {};
    if (!parent) {
        phonology = newPhonology(rng);
        const used = new Set();
        for (const m of MEANINGS) {
            let w = '';
            for (let t = 0; t < 12; t++) {
                const syl = SHORT.has(m) ? 1 : rng.range(1, phonology.maxSyllables);
                w = makeWord(rng, phonology, syl);
                if (w.length >= 2 && !used.has(w) && nameIsClean(w)) break;
            }
            used.add(w); words[m] = w;
        }
        for (const a of AFFIXES) {
            let w = '';
            for (let t = 0; t < 12; t++) {
                const v = rng.pick(phonology.vowels);
                const c = rng.pick(phonology.finals.concat(phonology.consonants));
                const c2 = rng.pick(phonology.finals);
                w = rng.pick([v + c, v + c + rng.pick(phonology.vowels), c + v, v + c2, c + v + c2]);
                if (nameIsClean(w)) break;
            }
            words[a] = w;
        }
    } else {
        const p = parent.phonology;
        phonology = JSON.parse(JSON.stringify(p));
        const n = rng.range(2, 4);
        // changes are drawn in a random order and kept only if they touch a fair share of the words, so every daughter
        // visibly differs from its parent
        const changes = [];
        let cur = Object.entries(parent.words);
        for (const key of rng.shuffle(CHANGE_KEYS.slice())) {
            if (changes.length >= n) break;
            const ch = key === 'vowel_shift' ? { key, ...rng.pick(VOWEL_SHIFTS) } : { key, name: SOUND_CHANGES[key].name };
            const next = cur.map(([m, w]) => [m, repairDerived(applyChange(ch, w), phonology)]);
            const touched = next.filter(([, w], i) => w !== cur[i][1]).length;
            if (touched * 100 < cur.length * 12) continue;
            changes.push(ch); cur = next;
        }
        for (const [m, w] of cur) words[m] = nameIsClean(w) ? w : parent.words[m];
        // the inventory: what the changed words use, plus the parent's sounds carried through unconditioned changes
        const cons = new Set(), vows = new Set();
        for (const c of p.consonants) { let x = c; for (const ch of changes) if (ch.key === 'vowel_shift' || ch.key === 'glides' || ch.key === 'stop_aspiration') x = applyChange(ch, x); if (x && !isV(x)) cons.add(x); }
        for (const v of p.vowels) { let x = v; for (const ch of changes) if (ch.key === 'vowel_shift') x = applyChange(ch, x); vows.add(x); }
        if (changes.some((c) => c.key === 'h_loss')) cons.delete('h');
        for (const w of Object.values(words)) for (const c of Array.from(w)) (isV(c) ? vows : cons).add(c);
        phonology.consonants = [...cons].sort();
        phonology.vowels = VOWELS_ALL.filter((v) => vows.has(v));
        phonology.finals = [...new Set(Object.values(words).map((w) => Array.from(w).pop()).filter((c) => !isV(c)))].sort();
        if (!phonology.finals.length) phonology.finals = ['n'];
        phonology.onsets = p.onsets.filter((cl) => Array.from(cl).every((c) => cons.has(c)));
        if (!phonology.vowels.includes(phonology.link)) phonology.link = phonology.vowels[0];
        // spelling drifts a little
        for (const [ph, opts] of Object.entries(SPELLINGS)) if (rng.chance(150)) phonology.spell[ph] = rng.pick(opts);
        if (rng.chance(100)) phonology.dir = phonology.dir === 'ltr' ? 'rtl' : 'ltr';
        phonology.changes = changes;
    }
    const lang = { id: -1, name: '', parent: parent ? parent.id : -1, phonology, words, born: 0 };
    lang.name = capital(spell(lang, join(clip(words.speech), words['-people'], phonology)));
    return lang;
}

function repairDerived(w, ph) {
    let r = repair(w, null);
    if (Array.from(r).length < 2) r = r + ph.link;
    return r;
}

/** a phonemic word written in the language's spelling */
export function spell(lang, w) { const s = lang.phonology.spell; return Array.from(w, (c) => s[c] ?? c).join(''); }
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** the language's word for a meaning, written in its spelling (for the UI) */
export function wordFor(lang, meaning) { return lang.words[meaning] != null ? spell(lang, lang.words[meaning]) : ''; }

// meanings each kind of name draws on
const PERSON_A = ['gold', 'sun', 'wolf', 'bear', 'star', 'fire', 'light', 'great', 'high', 'white', 'iron', 'song', 'oak', 'law', 'wind', 'moon', 'red', 'holy', 'new', 'old'];
const PERSON_B = ['friend', 'shield', 'lord', 'son', 'song', 'word', 'king', 'path', 'light', 'star', 'wolf', 'home'];
const PLACE_A = ['white', 'black', 'red', 'high', 'old', 'new', 'great', 'oak', 'wolf', 'gold', 'salt', 'stone', 'sun', 'holy', 'iron', 'wind', 'horse', 'bear', 'king', 'moon'];
const PLACE_B = ['river', 'hill', 'mountain', 'fort', 'field', 'town', 'home', 'ford', 'bridge', 'valley', 'lake', 'spring', 'forest', 'island', 'stone', 'sea', 'land'];
const FAITH = ['holy', 'light', 'faith', 'law', 'sun', 'word', 'star', 'path', 'fire', 'moon', 'song', 'spring'];
const INST = ['gold', 'house', 'word', 'law', 'shield', 'iron', 'friend', 'light', 'path', 'salt', 'wine', 'bread', 'oak', 'star', 'bridge'];

function rawName(rng, lang, kind, hint) {
    const W = lang.words, ph = lang.phonology;
    const root = () => makeWord(rng, ph, rng.range(1, 2));
    const pickHint = (list) => (hint && hint.length && rng.chance(700) ? rng.pick(hint) : rng.pick(list));
    switch (kind) {
        case 'person': {
            const r = rng.int(10);
            if (r < 4) return join(clip(W[rng.pick(PERSON_A)]), W[rng.pick(PERSON_B)], ph);
            if (r < 7) return join(root(), W['-person'], ph);
            if (r < 9) return join(W[rng.pick(PERSON_A)], W['-person'], ph);
            return makeWord(rng, ph, 2);
        }
        case 'dynasty': {
            const r = rng.int(10);
            if (r < 5) return join(root(), W['-dynasty'], ph);
            if (r < 8) return join(clip(W[rng.pick(PLACE_A)]), W['-dynasty'], ph);
            return join(clip(W[rng.pick(PERSON_A)]), W[rng.pick(PERSON_B)], ph);
        }
        case 'place': {
            const r = rng.int(10);
            if (r < 4) return join(clip(W[rng.pick(PLACE_A)]), W[pickHint(PLACE_B)], ph);
            if (r < 6) return join(W[pickHint(PLACE_B)], W['-place'], ph);
            if (r < 8) return join(root(), W['-place'], ph);
            return join(W[rng.pick(PLACE_A)], clip(W[pickHint(PLACE_B)]), ph);
        }
        case 'realm': {
            const r = rng.int(10);
            if (r < 5) return join(root(), W['-realm'], ph);
            if (r < 8) return join(clip(W[rng.pick(['people', 'land', 'king', 'great', 'high', 'sun', 'river', 'sea', 'mountain'])]), W['-realm'], ph);
            return join(clip(W[rng.pick(PLACE_A)]), W.land, ph);
        }
        case 'culture': case 'language': {
            const r = rng.int(10);
            if (r < 6) return join(root(), W['-people'], ph);
            return join(clip(W[rng.pick(['people', 'land', 'speech', 'sea', 'mountain', 'forest', 'river', 'field', 'horse'])]), W['-people'], ph);
        }
        case 'religion': {
            const r = rng.int(10);
            if (r < 3) return join(W[rng.pick(FAITH)], W['-faith'], ph);
            if (r < 6) return join(clip(W[rng.pick(FAITH)]), W[rng.pick(FAITH)], ph);
            if (r < 9) return join(root(), W['-faith'], ph);
            return join(clip(W[rng.pick(FAITH)]), W[rng.pick(PLACE_B)], ph);
        }
        case 'institution': default: {
            const r = rng.int(10);
            if (r < 6) return join(clip(W[rng.pick(INST)]), W[rng.pick(INST)], ph);
            return join(root(), W[rng.pick(['house', 'friend', 'shield', 'word'])], ph);
        }
    }
}

const UNIQUE = new Set(['dynasty', 'place', 'realm', 'culture', 'religion', 'institution', 'language']);
function takenNames(world) {
    const s = new Set();
    for (const arr of [world.provinces, world.realms, world.cultures, world.religions, world.languages, world.institutions]) for (const x of arr || []) if (x && x.name) s.add(x.name);
    for (const c of world.characters || []) if (c.family) s.add(c.family);
    return s;
}

/**
 * A name in a language. kind: person | dynasty | place | realm | culture | religion | institution | language.
 * opts: an Rng, or { rng, hint: [meaning…] (places: words to prefer, e.g. ['river','ford']), taken: Set (names to avoid) }.
 * Without an rng, draws from world.rng. Names of everything but persons are unique in the world.
 */
export function makeName(world, languageId, kind, opts = {}) {
    if (opts instanceof Rng) opts = { rng: opts };
    const rng = opts.rng || rngOf(world);
    const lang = world.languages[languageId]?.id === languageId ? world.languages[languageId] : world.languages.find((l) => l.id === languageId) || world.languages[0];
    const taken = UNIQUE.has(kind) ? (opts.taken || takenNames(world)) : null;
    let name = '';
    for (let t = 0; t < 40; t++) {
        let w = rawName(rng, lang, kind, opts.hint);
        if (Array.from(w).length > 11) w = join(clip(w), Array.from(w).slice(-3).join(''), lang.phonology);
        w = repair(w, null);
        name = capital(spell(lang, w));
        if (name.length < 3 || !nameIsClean(name)) continue;
        if (taken && taken.has(name)) continue;
        return name;
    }
    // fall back: a fresh root with a numeral-free suffix until unique and clean
    for (let t = 0; t < 200; t++) {
        name = capital(spell(lang, repair(makeWord(rng, lang.phonology, 2) + rng.pick(lang.phonology.vowels), null)));
        if (nameIsClean(name) && !(taken && taken.has(name))) return name;
    }
    return 'Nameless';
}
