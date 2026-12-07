// build/flags.mjs — every flag in the theme's two colours, for scripts/flags.js.
//
//   node build/flags.mjs path/to/flag-icons [path/to/hata]
//     flag-icons: npm pack flag-icons (MIT); hata: npm pack @johnmorrisdotca/hata (MIT code; its flags are
//     public-domain or CC0 drawings from Wikimedia Commons, each recorded in its manifest). Licences and
//     sources: styles/flags/LICENSE.txt. Flags neither has are drawn in build/flags-extra/.
//
// Writes styles/flags/<key>.svg, one a flag, and styles/flags/index.json, their keys. Keys: a country's two letters
// (its flag emoji), a subdivision's code (gb-eng, us-ca: their emoji tag sequences), or three letters for
// a flag with no emoji of its own (see EXTRA below). Every flag is 4:3 (640×480), a square one square (480×480): see "One shape" below.
//
// Each flag's colours are sorted by lightness: the darkest becomes var(--flag-dark), the lightest
// var(--flag-light), and the ones between become hatching (dark lines on light) where hatching reads,
// denser for darker, each at its own angle; otherwise every colour goes to the dark or the light (see "Hatch
// or two colours" below). scripts/flags.js sets --flag-dark to whichever of the theme's text and background
// is darker, so in a light theme the darkest flag colour is the text colour, and in a dark theme the lightest is.
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { optimize } from 'svgo';
import zlib from 'node:zlib';
import { trace, pathData } from './trace.mjs';

const [FI, HATA] = process.argv.slice(2);
if (!FI) { console.error('usage: node build/flags.mjs path/to/flag-icons [path/to/hata]'); process.exit(1); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// FLAGS_ONLY=us-ga,us-nen FLAGS_OUT=/tmp/x: just those, written elsewhere (for trying a change).
const OUT = path.join(process.env.FLAGS_OUT || path.join(ROOT, 'styles', 'flags'), 'index.json');
const ONLY = process.env.FLAGS_ONLY ? new Set(process.env.FLAGS_ONLY.split(',')) : null;
const DRAWN = path.join(ROOT, 'build', 'flags-extra');

// From hata, by its module name: the 50 states and DC, and flags in place of (or beside) flag-icons'.
const STATES = 'al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc'.split(' ');
const FROM_HATA = {
    sy: 'sy',                 // Syria's flag since 2025: green, white and black, three red stars
    af: 'af--de-facto',       // the Islamic Emirate of Afghanistan's flag
    'ir-pahlavi': 'ir--pahlavi-1964',  // Iran, the Lion and Sun (1964–1980)
    'cn-xz': 'xtb',               // Tibet, the snow lion flag
    bl: 'bl--local',          // Saint-Barthélemy's own flag, its arms on white (CC BY 2.5: credited in LICENSE.txt)
    // France's overseas places with flags of their own, not France's (Wendy: "random french dependencies just get the FR flag").
    gf: 'gf--local', gp: 'gp--local', pm: 'pm--local', re: 're--local', wf: 'wf--local', yt: 'yt--local', mq: 'mq',
    ...Object.fromEntries(STATES.map((s) => [`us-${s}`, `us-${s}`])),
};
// Drawn for this site (build/flags-extra): three letters where there's no emoji of their own; a
// subdivision's code where there is (Dagestan ru-da, Chechnya ru-ce, Gagauzia md-ga, Republika Srpska ba-srp).
// Russia's oblasts, krais, federal cities and okrugs.
const RU_REGIONS = ['ru-alt', 'ru-amu', 'ru-ark', 'ru-ast', 'ru-bel', 'ru-bry', 'ru-che', 'ru-chu', 'ru-irk', 'ru-iva', 'ru-kam', 'ru-kda', 'ru-kem', 'ru-kgd', 'ru-kgn', 'ru-kha', 'ru-khm', 'ru-kir', 'ru-klu', 'ru-kos', 'ru-krs', 'ru-kya', 'ru-len', 'ru-lip', 'ru-mag', 'ru-mos', 'ru-mow', 'ru-mur', 'ru-nen', 'ru-ngr', 'ru-niz', 'ru-nvs', 'ru-oms', 'ru-ore', 'ru-orl', 'ru-per', 'ru-pnz', 'ru-pri', 'ru-psk', 'ru-ros', 'ru-rya', 'ru-sak', 'ru-sam', 'ru-sar', 'ru-smo', 'ru-spe', 'ru-sta', 'ru-sve', 'ru-tam', 'ru-tom', 'ru-tul', 'ru-tve', 'ru-tyu', 'ru-uly', 'ru-vgg', 'ru-vla', 'ru-vlg', 'ru-vor', 'ru-yan', 'ru-yar', 'ru-yev', 'ru-zab'];
// Ukraine's oblasts and Kyiv (Commons' drawings, public domain as state symbols).
const UA_REGIONS = ['ua-05', 'ua-07', 'ua-09', 'ua-12', 'ua-14', 'ua-18', 'ua-21', 'ua-23', 'ua-26', 'ua-30', 'ua-32', 'ua-35', 'ua-46', 'ua-48', 'ua-51', 'ua-53', 'ua-56', 'ua-59', 'ua-61', 'ua-63', 'ua-65', 'ua-68', 'ua-71', 'ua-74', 'ua-77'];
const EXTRA = ['az-art', 'ge-ab', 'cy-ncy', 'iq-kr', 'us-nen', 'md-sn', 'ru-ich', 'gb-sea', 'ml-azw', 'ng-bfr', 'so-sml', 'ru-ce', 'md-ga',
    // The Revolution and early America (Commons' public-domain drawings, or drawn here), and Israel's Ink Flag.
    'us-gmb', 'us-sol', 'us-gad', 'us-aph', 'us-gwh', 'il-ink',
    // In place of flag-icons' own: South Korea, its taegeuk in two clean halves; Nepal and Ohio, Commons' drawings;
    // Martinique, the snake flag (Wendy's pick).
    'kr', 'np', 'us-oh', 'mq',
    // Saint Helena's own flag in place of flag-icons' Union Jack, and Ascension's and Tristan da Cunha's (🇦🇨, 🇹🇦), all at 4:3
    // so nothing squeezes their arms: flag-icons' own drawings (sh-hl, sh-ac), and for Tristan its field and Union Jack
    // with the Commons drawing's arms laid in (flag-icons' sh-ta is Saint Helena's shield again).
    'sh', 'ac', 'ta',
    // Gone and historical states, places, standards and battle flags (Wendy's list; Commons' drawings, credited in LICENSE.txt).
    // The Soviet Union (su) and Rhodesia (rh) by their old ISO codes, so 🇸🇺 and 🇷🇭 show them.
    'us-deseret', 'su', 'iq-isis', 'it-spqr', 'ir-sassanid', 'km-a', 'ma-rif', 'sh-refreshment', 'rh', 'us-eflorida', 'id-aceh', 'ph-sulu',
    'ph-zamboanga', 'tr-byzantine', 'es-navarre', 'it-tavolara', 'it-trieste', 'gb-llywelyn', 'gb-royal', 'us-anv',
    // Traced or drawn here from pictures Wendy sent: the Ayyubids, the New Model Army, Come Ovt Yov Cvckold, and the Jews of Prague.
    'eg-ayyubid', 'gb-nma', 'gb-cuckold', 'cz-prague',
    // And Commons' drawings she sent after: Cyrus the Great's standard, Zanzibar's flag of December 1963.
    'ir-cyrus', 'tz-zanzibar',
    // La Serenissima: the Most Serene Republic of Venice (Commons, public domain), its six tails kept.
    'it-venice',
    // The Israel Defense Forces' flag (Commons, CC BY-SA 3.0, Meronim for the IDF Spokesperson's Unit): Gaza's, for its commenters, until a deal.
    'il-idf',
    // Russia's republics (Commons' drawings), and Crimea and Sevastopol under their Russian flags (Wendy).
    'ru-ad', 'ru-al', 'ru-ba', 'ru-bu', 'ru-cu', 'ru-in', 'ru-kb', 'ru-kc', 'ru-kl', 'ru-kr', 'ru-kk', 'ru-ko', 'ru-me', 'ru-mo', 'ru-se',
    'ru-sa', 'ru-ta', 'ru-ty', 'ru-ud', 'ru-cr', 'ru-sev',
    // Russia's oblasts, krais, federal cities and okrugs (the @russian-flags/regions package's drawings), and Russia's
    // flags for the parts of Zaporizhzhia and Kherson it holds (Wendy).
    ...RU_REGIONS,
    'ru-zap', 'ru-khe',
    // Ukraine's oblasts and Kyiv.
    ...UA_REGIONS];
// Wendy's calls where the rule would hatch: two colours.
const TWO_COLOURS = new Set(['us-nen', 'kp', 'lc', 'tz', 'tl', 'aw', 'cu', 'pa', 'ma-rif', 'sh-refreshment',
    // Russia's republics, all of them (Wendy: they work better without hatching; Crimea keeps its).
    'ru-ad', 'ru-al', 'ru-ba', 'ru-bu', 'ru-ce', 'ru-cu', 'ru-in', 'ru-kb', 'ru-kc', 'ru-kk', 'ru-kl', 'ru-ko', 'ru-kr', 'ru-me', 'ru-mo', 'ru-sa',
    'ru-se', 'ru-ta', 'ru-ty', 'ru-ud', 'ru-sev',
    // and its oblasts, krais, cities and okrugs (Wendy: all of them monochrome).
    ...RU_REGIONS, 'ru-zap', 'ru-khe',
    // and Ukraine's oblasts and Kyiv, the same; and Saint Martin's old arms.
    ...UA_REGIONS, 'mf']);   // the Rif: red and green both dark, the white lozenge between
// Wendy's calls on a colour: [the colour (or 'field', the flag's largest), 'dark' or 'light'].
const COLOURS = {
    // Russia's regions, where the rule would ring an emblem with hatching or lose a stripe in its neighbour:
    'ru-kgd': [[[236, 26, 35], 'dark']],                           // Kaliningrad: the red dark, so its little castle isn't hatched
    'ru-kir': [[[0, 124, 195], 'dark']],                           // Kirov: the blue stripe dark, apart from the green
    'ru-kos': [[[210, 0, 0], 'light'], [[0, 57, 166], 'dark']],      // Kostroma: the red sides light, apart from the blue
    'ru-krs': [[[229, 25, 25], 'dark'], [[245, 197, 1], 'light'], [[44, 44, 43], 'dark']],   // Kursk: no hatching round the arms
    'ru-mow': [['field', 'dark']],                                 // Moscow: St George white on a dark field
    'ru-ngr': [[[208, 53, 40], 'dark']],                           // Novgorod: the red stripe dark, apart from the white
    'ru-ore': [['field', 'dark']],                                 // Orenburg: the arms on a dark field, not looking like arms on white
    'ru-orl': [[[226, 28, 42], 'light'], [[0, 142, 209], 'dark']],   // Oryol: the field light, the blue dark (its shield with the fortress light on it, and the stripe)
    'ru-pnz': [[[13, 137, 64], 'dark']],                           // Penza: the green stripe dark, apart from the yellow
    'ru-ros': [[[255, 36, 0], 'dark'], [[0, 56, 168], 'dark'], [[252, 224, 22], 'light']],   // Rostov: dark, light, dark
    'ru-sam': [[[218, 37, 29], 'dark']],                           // Samara: the red stripe dark
    'ru-tam': [[[218, 37, 29], 'dark'], [[57, 143, 202], 'light']],  // Tambov: no hatching round the arms
    'ru-tve': [[[210, 0, 0], 'dark']],                             // Tver: the red dark, so the arms aren't hatched round
    'ru-vgg': [[[254, 0, 0], 'dark'], [[0, 1, 132], 'light']],       // Volgograd: the Motherland white on dark, the stripes light
    'ru-vor': [[[218, 37, 29], 'dark'], [[255, 212, 0], 'light'], [[241, 158, 41], 'light']],   // Voronezh: the hill and the jug light on dark
    'ru-kc': [[[224, 32, 16], 'light']],                          // Karachay-Cherkessia: the bottom stripe white (Wendy)
    'ru-nvs': [[[0, 142, 31], 'dark']],                           // Novosibirsk: the green dark, like the red at the hoist (Wendy)
    'ru-mag': [[[196, 39, 48], 'dark'], [[46, 65, 138], 'dark'], [[0, 147, 221], 'light'], [[212, 175, 56], 'light']],   // Magadan: the field dark, so the shield's red top shows; the shield gold-edged
    'ru-rya': [[[248, 195, 0], 'dark'], [[218, 37, 29], 'light'], [[170, 44, 42], 'light'], [[0, 146, 63], 'light'], [[245, 196, 145], 'light']],   // Ryazan: the prince light on dark, his sword too
    'ua-23': [[[229, 22, 98], 'dark']],                           // Zaporizhzhia: the crimson field dark, not looking like arms on white
    'ua-74': [[[0, 153, 51], 'dark']],                            // Chernihiv: the green stripes dark
    mf: [[[5, 157, 231], 'dark'], [[184, 16, 28], 'dark'], [[8, 134, 53], 'light'], [[14, 74, 143], 'light']],   // Saint Martin's old arms: the sky and the island dark, so sun, sails, palm and pelican stand out
    ls: [[[0, 149, 67], 'dark']],                                // Lesotho: the bottom stripe black (Wendy)
    'ru-bu': [[[255, 240, 160], 'light'], [[255, 217, 0], 'dark']],    // Buryatia: the soyombo white on the blue (its yellow made paler in the drawing), the stripe dark
    'ru-sa': [[[17, 153, 255], 'dark'], [[255, 34, 0], 'dark'], [[0, 153, 0], 'light']],   // Sakha: the sky dark, so its white sun isn't ringed with hatching
    'ru-ud': [[[221, 34, 17], 'dark']],                          // Udmurtia: the red dark, so its little sun sign isn't hatched
    'ru-kl': [[[255, 199, 44], 'light']],                        // Kalmykia: the field white, so the lotus's disc isn't ringed with hatching
    // The IDF's flag: the sky-blue field light, as it is; Israel's flag in the canton outlined so it doesn't melt into it; the emblem dark.
    'il-idf': [[[102, 153, 255], 'light'], [[255, 255, 255], 'light', 'outline'], [[255, 204, 0], 'dark'], [[229, 85, 0], 'light']],
    pg: [[[206, 17, 38], 'light'], [[255, 204, 0], 'dark']],   // Papua New Guinea: the bird black on white
    'us-vt': [['field', 'dark']],                                // Vermont: a black field
    bg: [[[212, 46, 18], 'light'], [[254, 208, 24], 'dark']],   // Bulgaria's arms: the gold lions dark, the red shield light
    aw: [[[204, 0, 0], 'light']],                                // Aruba: the star white
    // [colour, 'dark' | 'light' | 'hatch' | null, 'outline'?]: an outlined colour gets a band of the other colour around it.
    md: [[[0, 70, 174], 'light'], [[204, 9, 47], 'light'], [[255, 210, 0], 'light']],   // Moldova: no black bands, just the eagle
    'us-oh': [[[191, 10, 48], 'dark']],                          // Ohio: the red stripes dark, so they show
    np: [[[220, 20, 60], 'dark'], [[0, 56, 147], 'dark']],      // Nepal: crimson and its blue border dark, sun and moon white
    sk: [[[37, 74, 165], 'dark']],                               // Slovakia's arms: the shield dark, not hatched (Wendy: reads fine so)
    do: [[[206, 17, 38], 'dark'], [[0, 45, 98], 'dark']],      // Dominican Republic: red and blue both dark, so its white cross shows
    ve: [[[207, 20, 43], 'light']],                              // Venezuela: the red stripe white (Wendy)
    rh: [[[155, 119, 53], 'dark'], [[134, 102, 46], 'dark']],   // Rhodesia: the brown supporters dark, so they show on the white
    'tz-zanzibar': [[[254, 0, 0], 'dark'], [[0, 155, 0], 'light'], [[254, 254, 0], 'light']],   // Zanzibar 1963: the green disc white, its cloves outlined
    'it-spqr': [[[136, 6, 6], 'dark'], [[230, 215, 100], 'light'], [[205, 180, 70], 'light'], [[245, 240, 190], 'light']],   // Rome: the banner dark, its gold light
    cx: [[[28, 138, 66], 'light'], [[255, 198, 57], 'dark']],   // Christmas Island: the bird dark on white, not in hatching
    dz: [[[210, 16, 52], null, 'outline']],                      // Algeria: the crescent across both halves
    pt: [[[255, 255, 0], 'light', 'outline']],                   // Portugal: the sphere white, outlined
    kr: [[[205, 46, 58], 'light', 'outline']],                   // South Korea: the taegeuk's red half white, outlined
    no: [[[237, 41, 57], 'hatch']],                              // Norway, not Iceland: the field hatched
    bd: [[[0, 106, 78], 'hatch'], [[244, 42, 65], 'dark']],     // Bangladesh, not Palau (or Japan): the field hatched
    jo: [[[206, 17, 38], null, 'outline']],                      // Jordan, Comoros, South Sudan: the triangle apart from the stripes
    km: [[[35, 158, 70], null, 'outline']],
    ss: [[[15, 71, 175], null, 'outline']],
    gw: [[[206, 17, 38], 'dark'], [[0, 0, 1], 'light'], [[0, 158, 73], 'hatch']],   // Guinea-Bissau: the star white on the red, out of the hatching
    'us-az': [[[206, 92, 23], 'light']],                         // Arizona: the copper star light
    lu: [[[234, 46, 49], 'light']],                              // Luxembourg's arms: the red lion light, so it shows on the blue
    ci: [[[50, 164, 62], 'dark']],                               // Côte d'Ivoire's arms: the green shield dark, its elephant white
    'ua-dpr': [[[228, 30, 38], 'dark']],
    'ua-lpr': [[[229, 42, 31], 'dark'], [[255, 30, 20], 'dark'], [[181, 25, 23], 'dark'], [[170, 11, 12], 'dark'], [[65, 15, 14], 'dark'], [[60, 16, 16], 'dark'], [[117, 153, 53], 'dark'], [[72, 114, 59], 'dark'], [[96, 134, 56], 'dark']],   // Luhansk's arms: the whole star dark, the oak too                              // Donetsk's arms: the red shield dark, the archangel white
    'cn-xz': [[[91, 165, 106], 'dark']],                             // Tibet: the snow lions' green manes (a gradient) dark, as before
};
// Square flags stay square (Wendy: "those are cute"): flag-icons' 1:1 drawings of these, and any flag
// drawn within about a seventh of square (Rhode Island).
const SQUARE = new Set(['ch', 'va']);
// Flags whose ends may be cut to reach 4:3 where nothing plain can give (Arizona's star was squeezed).
const CUT = new Set(['us-az']);
// Cut to 4:3 at the ends entirely, nothing squeezed: a disc in a plain field (Zanzibar's would come out an oval).
const CUT_ALL = new Set(['tz-zanzibar', 'ru-ud', 'ru-sa', 'ua-14', 'ua-23']);   // and Udmurtia: its bands shorter, its sun sign whole; Sakha's sun round;
// Donetsk's rays straight (they're flattest at the ends, so a squeeze took them there and bent them); Zaporizhzhia's arms
// centred (a ribbon reaches into its right margin, so only the left one counted as plain and gave)
// Cut at the fly only, nothing squeezed (Wendy: the Soviet flag's crop from the right; Sulu's too).
const CUT_RIGHT = new Set(['su', 'ph-sulu', 'ru-bu', 'ru-ty']);   // and Buryatia: its soyombo whole; Tuva's chevron unbent
// Flags squeezed evenly instead: Ohio's swallowtail is see-through, and the windows' overlaps showed through it.
const EVEN = new Set(['es-navarre', 'ru-ad']);   // squeezed evenly: Navarre's chain is all detail, none of it plain field; Adygea's stars reach both ends
// Outlines thinner than the 20 of the 480-high frame where 20 overwhelms (Wendy: Korea's taegeuk, its red half's
// band too thick beside the blue).
const OUTLINE_WIDTH = { kr: 8 };
// Flags that aren't rectangles (Wendy: "flags with unusual tails"): never squeezed; drawn whole at their own
// proportions in the middle of the 4:3 frame, nothing around them, and outlined along their own edge (this
// path, in the drawing's units) in the text colour, as other flags are along the frame, so they never vanish into the page.
const SHAPED = {
    np: 'M-15 0L45 37.5736H2.5736L45 80H-15Z',   // Nepal's two pennants, their outline only (the constitution's construction crosses itself, and its edge ran over the moon)
    'us-oh': 'M0 16V0l26 3-6 5 6 5z',             // Ohio's swallowtail (Commons)
    'tr-byzantine': 'M431.14 0H0v648h431.14c252.5.93 467.93-293.01 468.86-323.1C899.06 294.83 683.78 1.47 431.14 0z',   // its rounded fly
    'it-spqr': 'none',                                 // the Roman vexilloid: an eagle over a hanging banner, drawn whole, no edge
    'eg-ayyubid': 'M12 30L1402 24L842 254L1398 473L848 686L1390 920L12 926Z',   // the Ayyubids' three tails
    'it-venice': 'M0 0H1000V75H567V85H1000V160H567V170H1000V245H567V255H1000V330H567V340H1000V415H567V425H1000V500H0Z',   // Venice's six tails
    'cz-prague': 'M0 0H1110V62Q1098.1 98 1061.5 88.2Q1049.7 124.1 1013.1 114.3Q1001.2 150.3 964.6 140.5Q952.7 176.4 916.2 166.6Q904.3 202.6 867.7 192.8Q855.8 228.7 819.2 218.9Q807.3 254.9 770.8 245.1Q758.9 281 722.3 271.2Q710.4 307.2 673.8 297.4Q662 333.3 625.4 323.5Q613.5 359.5 576.9 349.7Q565 385.6 528.5 375.8Q516.6 411.8 480 402V480H0Z',   // the Jews of Prague: a square, a scalloped tail off its top
};
// Shaped flags whose edge is drawn inside them only: Venice's tails are closer together than an edge is wide, so
// its edge follows the outline set in by half its width (a clip would be lost through <use>). Its fly: tails from
// x to the end, these bands high.
const EDGE_INSIDE = { 'it-venice': { x: 567, w: 1000, h: 500, bands: [[0, 75], [85, 160], [170, 245], [255, 330], [340, 415], [425, 500]] } };
// Shaped flags in a square frame, not 4:3 (Wendy: Rome's vexilloid square and short, the aquila atop, no ground).
const SHAPED_SQUARE = new Set(['it-spqr']);
// Flags drawn in two colours with outlines instead of hatching (Wendy's idea): what would be hatched is dark,
// outlined in light, so it's still told apart from the dark beside it.
const OUTLINE = new Set(['ae', 'az-art', 'bd', 'bj', 'cm', 'cz', 'dj', 'eh', 'er', 'gq', 'jo', 'ki', 'kw', 'la', 'lk',
    'mg', 'mm', 'mr', 'ph', 'ps', 're', 'ru-ce', 'sb', 'gb-sea', 'sr', 'st', 'sx', 'tg', 'ug', 'uz', 'vu',
    'us-co', 'us-ia', 'us-mo', 'us-ms', 'us-nc', 'us-tx', 'us-ut', 'us-wy']);

const jobs = [];
const fi = path.join(FI, 'flags', '4x3');
for (const f of (await fs.readdir(fi)).sort()) {
    const m = f.match(/^([a-z]{2}|gb-(eng|sct|wls|nir))\.svg$/); if (!m) continue;
    jobs.push({ key: m[1], svg: await fs.readFile(path.join(SQUARE.has(m[1]) ? fi.replace(/4x3$/, '1x1') : fi, f), 'utf8'), from: 'flag-icons' });
}
if (HATA) {
    const manifest = JSON.parse(await fs.readFile(path.join(HATA, 'dist', 'manifest.json'), 'utf8'));
    const drawings = new Map();   // module → its Commons licence
    for (const e of manifest.flags) { drawings.set(e.code.toLowerCase(), e.licence); for (const v of e.variants || []) if (v.module && v.drawing) drawings.set(v.module, v.drawing.licence); }
    for (const [key, mod] of Object.entries(FROM_HATA)) {
        const lic = drawings.get(mod);
        // Public domain, CC0, or "accepted" (Mississippi's: any use, no conditions).
        if (!lic || !['public-domain', 'cc0', 'accepted', 'cc-by'].includes(lic.kind)) { console.warn(`skip ${key}: ${mod} is ${lic ? lic.name : 'not in the manifest'}`); continue; }
        const js = await fs.readFile(path.join(HATA, 'dist', 'flags', `${mod}.js`), 'utf8');
        // The module's one string, in single quotes or backticks; read, not run.
        const m = js.match(/var svg=(['`])((?:\\.|(?!\1)[^\\])*)\1/);
        const svg = m[2].replace(/\\([\\'`$])/g, '$1');
        const at = jobs.findIndex((j) => j.key === key); const job = { key, svg, from: `hata ${mod} (${lic.name})` };
        if (at >= 0) jobs[at] = job; else jobs.push(job);
    }
}
for (const key of EXTRA) {
    const job = { key, svg: await fs.readFile(path.join(DRAWN, `${key}.svg`), 'utf8'), from: 'drawn' }, at = jobs.findIndex((j) => j.key === key);
    if (at >= 0) jobs[at] = job; else jobs.push(job);
}

// Tricolours (and a few bicolours) that come out the same in two colours are drawn instead as their arms on
// white (Wendy's idea: Romania's, France's and Armenia's arms are distinct; the stripes aren't). The arms
// are Commons' drawings (credited in styles/flags/LICENSE.txt), in build/flags-extra/arms/<key>.svg. Places that fly another's flag
// (France's overseas, Caribbean Netherlands) follow it.
const ARMS_DIR = path.join(DRAWN, 'arms');
const FOLLOW = { cp: 'fr', bq: 'nl', bv: 'no', sj: 'no' };   // (Saint Martin has arms of its own, the old ones with the pelican: Wendy)   // Bouvet and Svalbard: Norway's arms
// Wendy's calls from the flag tweaker (tools/flagtweak.html, which commits build/flag-tweaks.json): they win
// over the sets above. how: "two" (two colours), "outline", "hatch" (neither), "flag" (the flag, not its arms);
// layers ({order, hidden}), outlineWidth, outlineColour (dark, light, text) and edgeWidth, in the drawing below;
// wantArms and note are for Claude (arms to find, things to look at) and change nothing here.
let TWEAKS = {};
try { TWEAKS = JSON.parse(await fs.readFile(path.join(ROOT, 'build', 'flag-tweaks.json'), 'utf8')).flags || {}; } catch { /* none yet */ }
const NO_ARMS = new Set(['no']);   // Norway's arms are here for Bouvet and Svalbard; Norway flies its flag
for (const [k, t] of Object.entries(TWEAKS)) {
    if (t.how === 'two') { TWO_COLOURS.add(k); OUTLINE.delete(k); }
    else if (t.how === 'outline') { OUTLINE.add(k); TWO_COLOURS.delete(k); }
    else if (t.how === 'hatch') { TWO_COLOURS.delete(k); OUTLINE.delete(k); }
    else if (t.how === 'flag') NO_ARMS.add(k);
}
const onWhite = (arms) => {
    const open = arms.match(/<svg\b[^>]*>/)[0];
    const num = (a) => { const m = open.match(new RegExp(`\\s${a}="([\\d.]+)(px)?"`)); return m ? +m[1] : null; };
    const vb = (open.match(/viewBox="([^"]+)"/) || [])[1] || `0 0 ${num('width') || 100} ${num('height') || 100}`;
    const [, , w, h] = vb.trim().split(/[\s,]+/).map(Number);
    // The arms as tall as 70% of the flag (or 60% of its width, if wider), centred.
    const H = Math.min(336, 384 * h / w), W = H * w / h;
    const tag = open.replace(/\s(width|height|x|y|viewBox|preserveAspectRatio)="[^"]*"/g, '').replace(/<svg\b/, `<svg x="${(640 - W) / 2}" y="${(480 - H) / 2}" width="${W}" height="${H}" viewBox="${vb}"`);
    // Coordinates to about a pixel of the arms' drawn height: the engraved arms (Netherlands, Nigeria…) shed a
    // third of their bytes, and nothing shows.
    const body = optimize(arms, { multipass: true, floatPrecision: Math.max(0, Math.ceil(Math.log10(H / h))) }).data.replace(/^<svg\b[^>]*>/, '');
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 640 480"><path fill="#fff" d="M0 0h640v480H0z"/>${tag}${body}</svg>`;
};
let armsKeys = [];
try { armsKeys = (await fs.readdir(ARMS_DIR)).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)); } catch { /* none yet */ }
for (const key of [...armsKeys, ...Object.keys(FOLLOW).filter((k) => armsKeys.includes(FOLLOW[k]))].filter((k) => !NO_ARMS.has(k))) {
    const svg = onWhite((await fs.readFile(path.join(ARMS_DIR, `${FOLLOW[key] || key}.svg`), 'utf8')).replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/g, ''));
    const at = jobs.findIndex((j) => j.key === key), job = { key, svg, from: `arms on white (${FOLLOW[key] || key})` };
    if (at >= 0) jobs[at] = job; else jobs.push(job);
}

// Wendy's ruling: the Name is hyphenated on the shahadas too, as G-d is in English. Each writing of the Name is cut between
// its two lams, where they join, and a hyphen set in the gap: [x0, x1, y0, y1] of the cut and the dash's y, in
// the drawing's own units; the field's colour, then the writing's.
const hyphen = (cuts, field, ink, tf = '') => `<g${tf ? ` transform="${tf}"` : ''}>` + cuts.map(([x0, x1, y0, y1, dy]) => {
    const w = x1 - x0, t = Math.max(4, w * 0.4);
    return `<path fill="${field}" d="M${x0} ${y0}H${x1}V${y1}H${x0}Z"/><path fill="${ink}" d="M${x0 + w * 0.15} ${dy - t / 2}H${x1 - w * 0.15}V${dy + t / 2}H${x0 + w * 0.15}Z"/>`;
}).join('') + '</g>';
const SHAHADA = [[450, 458, 200, 232, 218], [274, 281, 195, 232, 215]];   // the Islamic Emirate's lettering (hata)
// In English, as everywhere: the Name on a state's flag is G-D, its O painted out and a dash set in its place.
// [centre x, y, width, height, turn] of the O, in the drawing's own units, and if need be the dash's length and turn
// (a slanted I is painted out along its slant, its dash along the line); the ground's colour, then the letters'.
// The same in every language: DIOS is D-OS, DEO is D-O.
const unO = (os, ground, ink) => os.map(([cx, cy, w, h, a, dl = w * 0.6, da = a]) =>
    `<path transform="rotate(${a} ${cx} ${cy})" fill="${ground}" d="M${cx - w / 2} ${cy - h / 2}h${w}v${h}h${-w}Z"/>`
    + `<path transform="rotate(${da} ${cx} ${cy})" fill="${ink}" d="M${cx - dl / 2} ${cy - h * 0.065}h${dl}v${h * 0.13}h${-dl}Z"/>`).join('');
// Iran's takbir, 22 times in square Kufic along its stripes (flag-icons draws each the same, moved): each Name's
// two lams are cut apart at the foot and a dash set between them, on the green above and on the red below.
const TAKBIR = [-183.8, -102.2, -21.6, 58.35, 138.67, 219.52, 300.69, 381.44, 462.19, 543.36, 622.72].flatMap((x0) => [[0, '#239f40'], [207.6, '#da0000']].map(([dy, ground]) =>
    `<path fill="${ground}" d="M${x0 + 58} ${159.8 + dy}h4.6v4h-4.6Z"/><path fill="#fff" d="M${x0 + 58.9} ${152 + dy}h2.8v2.8h-2.8Z"/>`)).join('');
const EDITS = {
    sa: hyphen([[285, 297, 148, 170, 159], [178, 184, 156, 174, 165]], '#165d31', '#fff'),
    af: hyphen(SHAHADA, '#fff', '#000'),
    'so-sml': hyphen(SHAHADA, '#006d21', '#fff', 'translate(260 -36.7) scale(.48)'),   // the same lettering, placed
    // Iraq's takbir: its letters stand apart already; a dash between the two lams.
    iq: '<path fill="#007a3d" d="M350 257h15v7h-15Z"/>',
    // Iran: the takbirs, and the emblem (the Name, drawn): its sword parted at the middle, a dash between.
    ir: `<g transform="translate(80)scale(.9375)">${TAKBIR}</g><path fill="#fff" d="M308 241h26v9h-26Z"/><path fill="#da0000" d="M315 244h11v3h-11Z"/>`,
    'us-ms': unO([[15875, 17480, 730, 1020, 12]], '#041e42', '#fff'),
    'us-fl': unO([[2021, 2129, 84, 104, 18]], '#ffb900', '#af0536'),
    'us-ga': unO([[1204, 2050, 110, 110, 0]], '#00205b', '#eed000'),
    sv: unO([[305.68, 277.0, 0.75, 3.4, 25, 1, 20]], '#fff', '#000'),                  // DIOS UNION LIBERTAD
    do: unO([[298.1, 200.8, 1.5, 4.2, -15, 1.6, -10]], '#002d62', '#eac102'),        // DIOS PATRIA LIBERTAD
    mc: unO([[457.1, 1003.4, 30, 40, 40, 18]], '#fef5aa', '#000'),                   // DEO JUVANTE, on its arms
    'us-sd': unO([[344.4, 151.2, 6.8, 7.6, -14]], '#fff', '#000'),
    // The Islamic State's flag: the shahada's Name, and the seal's, each cut between its lams.
    'iq-isis': hyphen([[258, 278, 178, 216, 197]], '#000', '#fff') + hyphen([[512, 522, 437, 459, 448]], '#fff', '#000'),
};
for (const job of jobs) if (EDITS[job.key]) {
    // Into the drawing itself: arms on white are a drawing inside the white flag, so before its own end.
    const end = job.svg.lastIndexOf('</svg>'), at = job.from.startsWith('arms') ? job.svg.lastIndexOf('</svg>', end - 1) : end;
    job.svg = job.svg.slice(0, at) + EDITS[job.key] + job.svg.slice(at);
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');

const out = {};
for (const job of jobs) {
    const { key: cc } = job;
    if (ONLY && !ONLY.has(cc)) continue;
    // Smaller first (svgo): to a thousandth of the drawing's height, no finer; ids are made unique below.
    const h = +((job.svg.match(/viewBox="[^"]*?([\d.]+)"/) || [])[1] || 480);
    const svg = optimize(job.svg, { multipass: true, floatPrecision: Math.max(1, Math.ceil(Math.log10(1000 / h))) }).data;
    out[cc] = await page.evaluate(async ({ cc, svg, two, force: calls, cuts, even, outline, shape, edgeInside, tw, OUTLINE_WIDTH, squareFrame }) => {
        const norm = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#010203'; x.fillStyle = c; const v = x.fillStyle; if (v === '#010203' && !/^#010203$/i.test(c)) return null; const m = v.match(/^#(..)(..)(..)$/); return m ? m.slice(1).map((h) => parseInt(h, 16)) : v.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number); };
        const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
        const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        const NS = 'http://www.w3.org/2000/svg';

        // One shape: every flag 4:3 (a square one stays square), in a 640×480 frame (480×480). Content-aware:
        // what's plain along the long side (stripes running on past a canton, a field beside an emblem) is
        // squeezed, and what isn't (cantons, emblems, seals) keeps its shape; only if the plain parts can't
        // give enough is the whole flag squeezed the rest of the way. Nothing is cut off. The layout is
        // worked out here from the drawing at its own proportions; the analysis below uses the flag simply
        // squeezed to the frame, and "Slices" at the end draws it in the content-aware layout.
        const src = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
        // Markers drawn out as shapes, one at each point (the US's and UM's stars are marker-mid on one path): a flag
        // baked into a page by <use> of its file draws no markers in Chrome.
        for (const el of [...src.querySelectorAll('[marker-mid],[marker-start],[marker-end]')]) {
            const pts = []; let x = 0, y = 0, x0 = 0, y0 = 0;
            const toks = (el.getAttribute('d') || '').match(/[MmLlHhVvZz]|-?[\d.]+(?:e-?\d+)?/g) || []; let cmd = 'M';
            for (let i = 0; i < toks.length;) {
                if (/[A-Za-z]/.test(toks[i])) { cmd = toks[i++]; if (/[Zz]/.test(cmd)) { x = x0; y = y0; pts.push([x, y]); } continue; }
                const n = () => +toks[i++];
                if (cmd === 'M' || cmd === 'L') { x = n(); y = n(); } else if (cmd === 'm' || cmd === 'l') { x += n(); y += n(); }
                else if (cmd === 'H') x = n(); else if (cmd === 'h') x += n(); else if (cmd === 'V') y = n(); else if (cmd === 'v') y += n();
                else { i++; continue; }
                if (cmd === 'M' || cmd === 'm') { x0 = x; y0 = y; cmd = cmd === 'M' ? 'L' : 'l'; }
                pts.push([x, y]);
            }
            const at = { 'marker-start': [pts[0]], 'marker-mid': pts.slice(1, -1), 'marker-end': [pts.at(-1)] };
            for (const [a, list] of Object.entries(at)) {
                const ref = (el.getAttribute(a) || '').match(/#([^)'"]+)/); el.removeAttribute(a); if (!ref) continue;
                const mk = src.querySelector(`marker[id="${ref[1]}"]`); if (!mk) continue;
                const [rx, ry] = [+(mk.getAttribute('refX') || 0), +(mk.getAttribute('refY') || 0)];
                for (const [px, py] of list) {
                    const g = src.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('transform', `translate(${px - rx} ${py - ry})`);
                    for (const c of mk.children) g.append(c.cloneNode(true));
                    el.after(g);
                }
            }
        }
        // Layers: the drawing's own parts, bottom to top, the children of the first element that holds more than
        // one thing to draw (flag-icons wraps a flag in one group). Numbered (data-l) for the flag tweaker, which
        // shows them; Wendy's order (tw.layers.order, bottom to top) and hidden layers apply here. A hidden layer
        // stays in the file, not drawn, so the tweaker can bring it back.
        {
            const SKIP = new Set(['defs', 'title', 'desc', 'metadata', 'style', 'clipPath', 'mask', 'pattern', 'linearGradient', 'radialGradient', 'symbol', 'marker', 'filter']);
            const drawn = (el) => [...el.children].filter((c) => !SKIP.has(c.localName));
            let box = src; while (drawn(box).length === 1 && ['g', 'svg', 'a'].includes(drawn(box)[0].localName)) box = drawn(box)[0];
            const layers = drawn(box); layers.forEach((el, i) => el.setAttribute('data-l', i));
            if (tw.layers) {
                const order = (tw.layers.order || []).filter((i) => layers[i]);
                for (const i of [...order, ...layers.map((_, i) => i).filter((i) => !order.includes(i))]) box.append(layers[i]);
                for (const i of tw.layers.hidden || []) if (layers[i]) layers[i].setAttribute('display', 'none');
            }
        }
        // Outlines (a band of the other colour round an outlined colour) and the edge (round the frame), in frame
        // units that show: Wendy's widths if she has set them.
        // Each stroke also carries its width for one unit (data-o, data-edge), so the tweaker can preview any width.
        const OW = tw.outlineWidth ?? OUTLINE_WIDTH[cc] ?? 20, EW = tw.edgeWidth ?? (shape ? 8 : 12);
        const cut = window.cut = window.cut || [];
        const vb = (src.getAttribute('viewBox') || `0 0 ${parseFloat(src.getAttribute('width')) || 640} ${parseFloat(src.getAttribute('height')) || 480}`).trim().split(/[\s,]+/).map(Number);
        const r = vb[2] / vb[3], square = shape ? squareFrame : r <= 1.15;
        const FW = square ? 480 : 640, FH = 480, T = FW / FH;
        const { across, segs } = await (async () => {
            const across = r > T;   // along x (wider than the frame) or along y (taller)
            if (even || shape || Math.abs(r / T - 1) < 0.005) return { across, segs: [{ a: 0, b: 1, s: 1 }] };
            if (cuts === 'right' && across) { vb[2] = vb[3] * T; cut.push(cc); return { across, segs: [{ a: 0, b: 1, s: 1 }] }; }
            const H0 = 240, W0 = Math.round(H0 * r);
            const s1 = src.cloneNode(true); s1.setAttribute('width', W0); s1.setAttribute('height', H0); s1.setAttribute('preserveAspectRatio', 'none');
            const im = new Image(); im.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(s1)); await im.decode();
            const c = document.createElement('canvas'); c.width = W0; c.height = H0; c.getContext('2d').drawImage(im, 0, 0, W0, H0);
            const d = c.getContext('2d').getImageData(0, 0, W0, H0).data;
            const N = across ? W0 : H0, M = across ? H0 : W0;
            const at = (u, v) => 4 * (across ? v * W0 + u : u * W0 + v);
            // A line across the flag is plain if it's the same as the one before it (all but 1% of it).
            const plain = new Uint8Array(N);
            for (let u = 1; u < N; u++) { let diff = 0; for (let v = 0; v < M; v++) { const i = at(u, v), j = at(u - 1, v); if (Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) > 40) diff++; } plain[u] = diff <= M * 0.01; }
            plain[0] = plain[1];
            // Runs of plain shorter than 3% of the flag are left alone: an edge's anti-aliasing, a hairline gap, a
            // letter's upright (squeezed, KANSAS's K and MONTANA's M came apart).
            const RUN = Math.max(4, Math.round(N * 0.03));
            for (let u = 0; u < N;) { let e = u; while (e < N && plain[e] === plain[u]) e++; if (plain[u] && e - u < RUN) for (let k = u; k < e; k++) plain[k] = 0; u = e; }
            const want = across ? H0 * T : W0 / T, MIN = 0.2;   // a plain part keeps at least a fifth of its length
            // Where Wendy has said so (CUT: Arizona, rays everywhere), the ends are cut, evenly, rather than the
            // star squeezed: as little as gets the rest from the plain parts.
            let e0 = 0;
            const P = (k) => { let n = 0; for (let u = k; u < N - k; u++) n += plain[u]; return n; };
            while (cuts && e0 < N / 4 && (cuts === 'all' ? N - 2 * e0 > want : P(e0) * (1 - MIN) < N - 2 * e0 - want)) e0++;
            const n0 = N - 2 * e0, need = n0 - want, f = P(e0) ? Math.max(MIN, 1 - need / P(e0)) : 1;
            if (e0) {
                const i = across ? 0 : 1;
                vb[i] += vb[i + 2] * e0 / N; vb[i + 2] *= n0 / N;
                cut.push(cc);
                if (cuts === 'all') return { across, segs: [{ a: 0, b: 1, s: 1 }] };   // cut to shape: nothing left to squeeze
            }
            const segs = [];
            for (let u = e0; u < N - e0;) { let e = u; while (e < N - e0 && plain[e] === plain[u]) e++; segs.push({ a: (u - e0) / n0, b: (e - e0) / n0, s: plain[u] ? f : 1 }); u = e; }
            return { across, segs };
        })();
        const doc = document.implementation.createDocument(NS, 'svg', null), root = doc.documentElement;
        root.setAttribute('viewBox', `0 0 ${FW} ${FH}`);
        const inner = doc.importNode(src, true);
        ['id', 'x', 'y'].forEach((a) => inner.removeAttribute(a));
        inner.setAttribute('viewBox', vb.join(' ')); inner.setAttribute('width', FW); inner.setAttribute('height', FH); inner.setAttribute('preserveAspectRatio', 'none');
        root.append(inner);

        // The palette: every colour written in it, and black where a shape has no fill of its own.
        const PAINT = ['fill', 'stroke', 'stop-color', 'color'];   // color: what currentColor means inside
        const colours = new Map();
        const note = (v) => { if (!v) return; v = v.trim(); if (/^(none|transparent|inherit|currentcolor)$/i.test(v) || v.startsWith('url(')) return; const c = norm(v); if (c) colours.set(hex(c), c); };
        const DECL = /(fill|stroke|stop-color|color)\s*:\s*([^;}"']+)/g;
        for (const el of root.querySelectorAll('*')) {
            for (const a of PAINT) note(el.getAttribute(a));
            for (const m of (el.getAttribute('style') || '').matchAll(DECL)) note(m[2]);
            if (el.localName === 'style') for (const m of el.textContent.matchAll(DECL)) note(m[2]);   // a stylesheet inside the drawing
        }
        colours.set('#000000', [0, 0, 0]);

        // The flag drawn 240 high, each pixel given the colour it's painted in (blends at edges: none).
        const H = 240, W = Math.round(H * FW / FH);
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
        await img.decode();
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, W, H);
        const px = cx.getImageData(0, 0, W, H).data;
        const list = [...colours].map(([h, c]) => ({ h, c, l: lum(c), n: 0 }));
        const at = new Int16Array(W * H).fill(-1);
        for (let i = 0; i < W * H; i++) {
            if (px[i * 4 + 3] < 250) continue;
            const p = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
            let best = -1, bd = 1e9; list.forEach((k, j) => { const d = dist(p, k.c); if (d < bd) { bd = d; best = j; } });
            if (bd < 24) { at[i] = best; list[best].n++; }
        }
        // Nearly the same colour twice (an artist's #fff and #fefefe): one colour.
        const kept = [];
        for (const k of [...list].filter((k) => k.n).sort((a, b) => b.n - a.n)) { const same = kept.find((x) => dist(x.c, k.c) < 40); if (same) { same.n += k.n; k.to = same; } else { k.to = k; kept.push(k); } }
        const lab = new Int16Array(W * H).fill(-1);
        for (let i = 0; i < W * H; i++) if (at[i] >= 0) lab[i] = kept.indexOf(list[at[i]].to);
        const total = kept.reduce((s, k) => s + k.n, 0) || 1;
        kept.forEach((k) => { k.w = k.n / total; });
        // How thick each colour's shapes are (how far, typically, from the edge of its own colour, of the
        // flag's height), in how many pieces (of 0.3% or more), and which colours touch which, and how much.
        const D = new Float32Array(W * H).fill(1e9);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, l = lab[i];
            if ((x > 0 && lab[i - 1] !== l) || (y > 0 && lab[i - W] !== l) || (x < W - 1 && lab[i + 1] !== l) || (y < H - 1 && lab[i + W] !== l)) D[i] = 0; }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x;
            if (x > 0) D[i] = Math.min(D[i], D[i - 1] + 1); if (y > 0) D[i] = Math.min(D[i], D[i - W] + 1);
            if (x > 0 && y > 0) D[i] = Math.min(D[i], D[i - W - 1] + 1.414); if (x < W - 1 && y > 0) D[i] = Math.min(D[i], D[i - W + 1] + 1.414); }
        for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x;
            if (x < W - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < H - 1) D[i] = Math.min(D[i], D[i + W] + 1);
            if (x < W - 1 && y < H - 1) D[i] = Math.min(D[i], D[i + W + 1] + 1.414); if (x > 0 && y < H - 1) D[i] = Math.min(D[i], D[i + W - 1] + 1.414); }
        const seen = new Uint8Array(W * H);
        kept.forEach((k) => { k.pieces = 0; k.ds = []; k.touch = new Map(); k.holds = 0; });
        // Small details: a piece under 1.5% of the flag, off its edges (a star, a crescent, a charge), and
        // the colour around it (the one most of its edge meets).
        const details = [];
        for (let s0 = 0; s0 < W * H; s0++) {
            if (seen[s0] || lab[s0] < 0) continue;
            const k = lab[s0]; let n = 0, edge = false; const st = [s0], mine = []; seen[s0] = 1;
            while (st.length) { const i = st.pop(); n++; mine.push(i); kept[k].ds.push(D[i]); const y = (i / W) | 0, x = i % W;
                if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
                for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && !seen[j] && lab[j] === k) { seen[j] = 1; st.push(j); } }
            if (n > W * H * 0.003) kept[k].pieces++;
            if (edge || n < W * H * 0.0003 || n > W * H * 0.015) continue;
            const round = new Map();
            for (const i of mine) { if (D[i] > 0) continue; const y = (i / W) | 0, x = i % W;
                for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const b = lab[yy * W + xx]; if (b >= 0 && b !== k) round.set(b, (round.get(b) || 0) + 1); } }
            const all = [...round.values()].reduce((a, b) => a + b, 0), [sur, m] = [...round].sort((a, b) => b[1] - a[1])[0] || [];
            if (all && m / all >= 0.5) { details.push({ k, sur, n }); kept[sur].holds += n / (W * H); }
        }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {   // touching: another colour within 2 pixels
            const a = lab[y * W + x]; if (a < 0 || D[y * W + x] > 2) continue;
            const near = new Set();
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= H || xx >= W) continue; const b = lab[yy * W + xx]; if (b >= 0 && b !== a) near.add(b); }
            for (const b of near) kept[a].touch.set(b, (kept[a].touch.get(b) || 0) + 1 / H);
        }
        kept.forEach((k) => { k.ds.sort((a, b) => a - b); k.thick = k.ds.length ? k.ds[Math.floor(k.ds.length * 0.75)] / H : 0; delete k.ds; });

        // Hatch or two colours. The darkest and lightest are chosen among colours of 2% or more (a speck
        // of white in a motto is not the flag's lightest). Between them, a colour is hatched only where
        // hatching reads: 8% or more of the flag, shapes thick enough for the lines (not stripes), in at
        // most three pieces (not a field cut up by crosses), and not a field over half the flag with real
        // dark shapes on it, and never around a small detail (Wendy's rule: a detail is neither hatched nor
        // surrounded by hatching). A flag of five colours or more is drawn in two. Every other colour goes to
        // the dark or the light, whichever it's nearer in lightness. (Tuned on Wendy's picks: two colours
        // for US, ZA, GB, BR, LR, MY, PN, ES, CD, CC; hatching for BB, BA, BY, BF, DO, AX.)
        // Wendy's calls on a colour come first, and a colour she's placed is never the darkest or lightest
        // the others are measured against (Aruba's red star, called white, is the darkest red there is).
        const force = new Map();
        for (const [c, t, how] of calls) {
            const k = c === 'field' ? [...kept].sort((a, b) => b.w - a.w)[0] : [...kept].sort((a, b) => dist(a.c, c) - dist(b.c, c))[0];
            if (k && (c === 'field' || dist(k.c, c) < 100)) { if (t) force.set(k, t); if (how === 'outline') k.outline = true; }
        }
        const big = kept.filter((k) => k.w >= 0.02), free = big.filter((k) => !force.has(k)), freeAll = kept.filter((k) => !force.has(k) && k.w >= 0.003);
        const from = free.length >= 2 ? free : freeAll.length >= 2 ? freeAll : big.length >= 2 ? big : kept;
        const byLum = [...from].sort((a, b) => a.l - b.l);
        const dark = byLum[0], light = byLum.length > 1 ? byLum.at(-1) : null;
        const busy = big.length >= 5 || two;
        const hatchable = busy ? [] : kept.filter((k) => k !== dark && k !== light && !force.has(k) && k.w >= 0.08 && k.thick >= 0.04 && k.pieces <= 3 && !(k.w >= 0.5 && dark && dark.w >= 0.10) && k.holds < 0.001)
            .sort((a, b) => b.w - a.w).slice(0, 4).concat([...force].filter(([, t]) => t === 'hatch').map(([k]) => k)).slice(0, 4).sort((a, b) => a.l - b.l);
        // OUTLINE: what would be hatched is dark instead, outlined in light where it meets the dark.
        if (outline) hatchable.forEach((k) => force.set(k, 'dark'));
        const mids = outline ? [] : hatchable;
        const ANG = [45, 135, 0, 90], WIDTH = [52, 40, 28, 18];   // darker: wider lines (of 80)
        mids.forEach((k, i) => { k.tok = `var(--f-${cc}-h${i})`; k.width = WIDTH[Math.min(3, Math.round(i * 3 / Math.max(1, mids.length - 1)))]; k.angle = ANG[i]; });
        if (dark && !mids.includes(dark)) dark.tok = 'var(--flag-dark)';
        if (light && !mids.includes(light)) light.tok = 'var(--flag-light)';
        force.forEach((t, k) => { if (t !== 'hatch') k.tok = `var(--flag-${t})`; });
        const Lstar = (c) => { const y = lum(c); return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; };
        const snap = (c) => (!light || Math.abs(Lstar(c) - Lstar(dark.c)) <= Math.abs(Lstar(c) - Lstar(light.c)) ? dark.tok : light.tok);
        kept.forEach((k) => { if (!k.tok) { k.tok = snap(k.c); k.snapped = true; } });
        // A thin border must not run into the field beside it: where a thin shape (a fimbriation, a stripe)
        // and what it touches have come out the same, the colour that was only snapped goes to the other
        // side, if that leaves fewer such meetings (South Africa's red and blue: dark, so the white and gold
        // borders show). Two thick shapes may share a colour (Taiwan's red field and blue canton).
        // Nor a detail into what's around it (Jordan's star, Mozambique's emblem): each one counts as a meeting.
        const clash = () => { let s = 0; for (const a of kept) for (const [bi, len] of a.touch) { const b = kept[bi]; if (a.tok === b.tok && (a.thick < 0.04 || b.thick < 0.04) && len >= 0.15) s += len; }
            for (const d of details) if (kept[d.k].tok === kept[d.sur].tok) s += 0.2 + 100 * d.n / (W * H); return s; };
        const other = (t) => (t === dark.tok && light ? light.tok : dark.tok);
        for (let round = 0; round < 8; round++) {
            let best = null, now = clash(), gain = 0;
            for (const k of kept.filter((k) => k.snapped)) { const was = k.tok; k.tok = other(was); const g = now - clash(); k.tok = was; if (g > gain + 1e-9) { gain = g; best = k; } }
            if (!best) break;
            best.tok = other(best.tok);
        }
        // OUTLINE: everything dark is outlined, so the line shows whichever is drawn on top; only the big shapes
        // (stripes, fields, discs), never an emblem's parts.
        if (outline) kept.forEach((k) => { if (k.tok === 'var(--flag-dark)') k.outline = true; });
        // An outlined colour (Wendy's calls: a triangle that would melt into the stripes beside it, a crescent
        // across two fields) is drawn with a band of the other colour around it, outside its edge.
        const OUT = 2 * vb[3] / FH;   // drawing units for one unit of outline (20 of the 480-high frame show, by default)
        // Colours that came out the same as another (Madagascar's red and green): their big upright rectangles are
        // drawn with crisp edges, so where two meet no hairline of the page shows between them.
        const merged = (v) => { const c = v && norm(v.trim()); const k = c && kept.find((x) => dist(x.c, c) < 40);
            return k && /^var\(--flag-(dark|light)\)$/.test(k.tok || '') && kept.some((x) => x !== k && x.tok === k.tok && x.w >= 0.02) && k.w >= 0.02 ? k : null; };
        const outlined = (v) => { const c = v && norm(v.trim()); const k = c && kept.find((x) => dist(x.c, c) < 40); return k && k.outline ? k : null; };
        const pick = (c, onlySolid) => {
            // A colour Wendy called follows her call, even one the picture never shows whole (a gradient's mean).
            const call = calls.find(([cc0, t]) => cc0 !== 'field' && (t === 'dark' || t === 'light') && dist(cc0, c) < 40);
            if (call) return `var(--flag-${call[1]})`;
            const rep = kept.find((k) => dist(k.c, c) < 40);
            if (rep && rep.tok && (!onlySolid || !mids.includes(rep))) return rep.tok;
            return snap(c);
        };
        const tokenOf = (v, onlySolid) => {
            if (!v) return v; const t = v.trim();
            if (/^(none|transparent|inherit|currentcolor)$/i.test(t) || t.startsWith('url(')) return v;
            const c = norm(t); return c ? pick(c, onlySolid) : v;
        };

        // Detail no screen can show: a shape under 2 units of the 640-wide frame (a fifth of a pixel even in
        // the emoji viewer, where a flag is about 53 pixels wide) is dropped. Commons' seals are full of them.
        {
            const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:0;top:0;width:640px;height:480px';
            const live = document.importNode(root, true); live.setAttribute('width', 640); live.setAttribute('height', 480); host.append(live); document.body.append(host);
            const SHAPES = 'path,rect,circle,ellipse,polygon,polyline,line,text,use';
            // An outlined shape's band, in its own units (a drawing may be scaled inside: Korea's is).
            const own = [...root.querySelectorAll(SHAPES)];
            [...live.querySelectorAll(SHAPES)].forEach((el, i) => {
                const k = outlined(el.getAttribute('fill') || ((el.getAttribute('style') || '').match(/fill\s*:\s*([^;]+)/) || [])[1]);
                if (!k || el.closest('defs,pattern,clipPath,mask,symbol,marker')) return;
                const m = el.getScreenCTM(); const sc = m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1;
                own[i].setAttribute('data-sw', +(2 / (sc || 1)).toFixed(5));
            });
            // Wendy's rule: where outlined shapes only touch, the one nearer the top left is in front, so the band
            // between them falls on the one further down and to the right (Benin's red no longer runs its band into
            // the green). A shape moves forward only past shapes it doesn't overlap; fields (most of the flag) stay
            // behind; her own layer order (tw.layers) wins.
            if (!tw.layers) {
                const LIVE = [...live.querySelectorAll('*')], ORIG = [...root.querySelectorAll('*')], twin = new Map(LIVE.map((el, i) => [el, ORIG[i]]));
                const box = new Map(LIVE.map((el) => [el, el.getBoundingClientRect()]));
                const fillOf = (el) => el.getAttribute('fill') || ((el.getAttribute('style') || '').match(/fill\s*:\s*([^;]+)/) || [])[1];
                const cand = new Set(LIVE.filter((el) => { if (!SHAPES.split(',').includes(el.localName) || el.closest('defs,pattern,clipPath,mask,symbol,marker') || !outlined(fillOf(el))) return false;
                    const b = box.get(el); return b.width * b.height < FW * FH * 0.6 && (b.width * b.height >= FW * FH / 6 || b.width >= FW * 0.9 || b.height >= FH * 0.9); }));
                // Apart: touching at most; from a smaller thing (an emblem, a disc), apart by the band too (Uganda's
                // stripes moved over the crane's disc would cut its ring with their bands).
                const bigBox = (el) => { const b = box.get(el); return b.width * b.height >= FW * FH / 4 || b.width >= FW * 0.9 || b.height >= FH * 0.9; };
                const apart = (a, b) => { const A = box.get(a), B = box.get(b), m = cand.has(b) || bigBox(b) ? 0 : OW, w = Math.min(A.right, B.right) - Math.max(A.left, B.left) + m, h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) + m;
                    return w <= 2 || h <= 2 || (!m && w * h < 0.005 * Math.min(A.width * A.height, B.width * B.height)); };
                const key = (el) => box.get(el).left + box.get(el).top;
                for (const P of new Set([...cand].map((el) => el.parentNode))) {
                    for (let moved = true, guard = 0; moved && guard < 50; guard++) {
                        moved = false; const kids = [...P.children];
                        for (let i = 0; i < kids.length && !moved; i++) {
                            const X = kids[i]; if (!cand.has(X)) continue;
                            let to = -1; for (let j = i + 1; j < kids.length && apart(X, kids[j]); j++) if (cand.has(kids[j]) && key(kids[j]) > key(X) + 4) to = j;
                            if (to >= 0) { kids[to].after(X); twin.get(kids[to]).after(twin.get(X)); moved = true; }
                        }
                    }
                }
            }
            const tiny = [...live.querySelectorAll(SHAPES)].map((el, i) => [el, i]).filter(([el]) => {
                if (el.closest('defs,pattern,clipPath,mask,symbol,marker')) return false;
                const b = el.getBoundingClientRect(); return b.width < 2 && b.height < 2;
            }).map(([, i]) => i);
            // A shape (or group) under a sixteenth of the frame, and under a third of it each way, is a detail:
            // drawn solid, never hatched.
            const parts = [...live.querySelectorAll(SHAPES + ',g')], orig = [...root.querySelectorAll(SHAPES + ',g')];
            parts.forEach((el, i) => { if (el.closest('defs,pattern,clipPath,mask,symbol,marker')) return; const b = el.getBoundingClientRect(); if (b.width * b.height < FW * FH / 16 && b.width < FW / 3 && b.height < FH / 3) orig[i].setAttribute('data-detail', '');
                if (el.localName !== 'g' && (b.width * b.height >= FW * FH / 6 || b.width >= FW * 0.9 || b.height >= FH * 0.9)) orig[i].setAttribute('data-big', ''); });
            host.remove();
            const all = [...root.querySelectorAll(SHAPES)]; tiny.forEach((i) => all[i].remove());
        }

        // Ids made unique to this flag, so many flags can share a page.
        // No greys: a gradient is one colour, the mean of its stops (stops on either side of the theme's two colours
        // would fade from one to the other), and opaque or not at all; anything half see-through is one or the other.
        const prop = (el, p) => { const m = (el.getAttribute('style') || '').match(new RegExp(`(?:^|;)\\s*${p}\\s*:\\s*([^;]+)`)); return (m ? m[1] : el.getAttribute(p) || '').trim(); };
        const put = (el, p, v) => { el.setAttribute(p, v); const st = el.getAttribute('style'); if (st) el.setAttribute('style', st.replace(new RegExp(`(?:^|;)\\s*${p}\\s*:[^;]*`, 'g'), '')); };
        for (const g of root.querySelectorAll('linearGradient, radialGradient')) {
            const stops = [...g.querySelectorAll('stop')]; if (stops.length < 2) continue;
            const ss = stops.map((s) => ({ c: norm(prop(s, 'stop-color') || '#000'), a: prop(s, 'stop-opacity') === '' ? 1 : +prop(s, 'stop-opacity') }));
            const seen = ss.filter((s) => s.c && s.a > 0), wt = seen.reduce((a, s) => a + s.a, 0) || 1;
            const m = [0, 1, 2].map((i) => Math.round(seen.reduce((a, s) => a + s.c[i] * s.a, 0) / wt)), hex = '#' + m.map((v) => v.toString(16).padStart(2, '0')).join('');
            const a = ss.reduce((x, s) => x + s.a, 0) / ss.length >= 0.5 ? 1 : 0;
            for (const s of stops) { put(s, 'stop-color', hex); put(s, 'stop-opacity', a); }
        }
        // A gradient of one colour is that colour: painted straight on, and the gradient dropped (Venezuela's arms
        // carry 2,700 of them). One that takes its stops from another (href) is followed to them.
        {
            const byId = (r) => (r && r.startsWith('#') ? root.querySelector(`[id="${CSS.escape(r.slice(1))}"]`) : null);
            const flat = new Map();
            for (const g of root.querySelectorAll('linearGradient, radialGradient')) {
                let h = g; for (let i = 0; h && !h.querySelector('stop') && i < 10; i++) h = byId(h.getAttribute('href') || h.getAttribute('xlink:href'));
                const stops = h ? [...h.querySelectorAll('stop')] : []; if (!stops.length) continue;
                const one = new Set(stops.map((x) => `${prop(x, 'stop-color') || '#000'}|${prop(x, 'stop-opacity') === '' ? 1 : +prop(x, 'stop-opacity')}`));
                if (one.size === 1) { const [c, a] = [...one][0].split('|'); flat.set(g.id, +a > 0 ? c : 'none'); }
            }
            if (flat.size) {
                const swap = (v) => v && v.replace(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g, (m, id) => (flat.has(id) ? flat.get(id) : m));
                for (const el of root.querySelectorAll('*')) {
                    for (const a of ['fill', 'stroke']) { const v = el.getAttribute(a); if (v && v.includes('url(')) el.setAttribute(a, swap(v)); }
                    const st = el.getAttribute('style'); if (st && st.includes('url(')) el.setAttribute('style', swap(st));
                }
                root.querySelectorAll('style').forEach((el) => { el.textContent = swap(el.textContent); });
                // Dropped once nothing points at it (a gradient may still lend its stops to another that's kept).
                const text = new XMLSerializer().serializeToString(root);
                for (const id of flat.keys()) { const g = byId('#' + id); if (g && !text.includes(`#${id})`) && !text.includes(`"#${id}"`)) g.remove(); }
            }
        }
        for (const el of root.querySelectorAll('*')) for (const p of ['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity']) {
            const v = prop(el, p); if (v !== '' && +v > 0 && +v < 1) put(el, p, +v >= 0.5 ? 1 : 0);
        }
        // And in a stylesheet inside the drawing (svgo makes classes of repeated styles: Venezuela's arms).
        root.querySelectorAll('style').forEach((el) => { el.textContent = el.textContent.replace(/((?:fill-|stroke-|stop-)?opacity\s*:\s*)(0?\.\d+)/g, (m, p, v) => p + (+v >= 0.5 ? 1 : 0)); });
        // Classes are the flag's own too: a <style> inside an SVG reaches the whole page, so Russia's .fil1 would
        // paint Azerbaijan's wherever both are shown (the emoji viewer).
        root.querySelectorAll('[class]').forEach((el) => el.setAttribute('class', el.getAttribute('class').trim().split(/\s+/).map((c) => `f-${cc}-${c}`).join(' ')));
        root.querySelectorAll('style').forEach((el) => { el.textContent = el.textContent.replace(/([^{}]*)(\{[^}]*\})/g, (m, sel, body) => sel.replace(/\.(-?[_a-zA-Z][\w-]*)/g, `.f-${cc}-$1`) + body); });
        const ids = new Map();
        root.querySelectorAll('[id]').forEach((el) => { const n = `f-${cc}-${el.id}`; ids.set(el.id, n); el.id = n; });
        const fixRef = (v) => v && v.replace(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g, (m, id) => ids.has(id) ? `url(#${ids.get(id)})` : m);
        for (const el of root.querySelectorAll('*')) {
            const solid = el.hasAttribute('data-detail'), big = el.hasAttribute('data-big'); el.removeAttribute('data-detail'); el.removeAttribute('data-big');
            const ok = outlined(el.getAttribute('fill') || ((el.getAttribute('style') || '').match(/fill\s*:\s*([^;]+)/) || [])[1]);
            if (ok && !(outline && !big) && !el.getAttribute('stroke') && !/stroke\s*:/.test(el.getAttribute('style') || '')) {
                const t = { dark: 'var(--flag-dark)', light: 'var(--flag-light)', text: 'var(--text-color)' }[tw.outlineColour] || (mids.includes(ok) || ok.tok === 'var(--flag-dark)' ? 'var(--flag-light)' : 'var(--flag-dark)');
                const u = +(el.getAttribute('data-sw') || OUT); el.setAttribute('data-o', +u.toFixed(5));
                [['stroke', t], ['stroke-width', +(u * OW).toFixed(3)], ['paint-order', 'stroke'], ['stroke-linejoin', 'round']].forEach(([a, v]) => el.setAttribute(a, v));
            } else if (big && !ok && merged(el.getAttribute('fill') || ((el.getAttribute('style') || '').match(/fill\s*:\s*([^;]+)/) || [])[1])
                && (el.localName === 'rect' || (el.localName === 'path' && /^[MmHhVvZz\d.,\s-]+$/.test(el.getAttribute('d') || '')))) {
                // Upright rectangles only, which crisp edges can't make ragged.
                el.setAttribute('shape-rendering', 'crispEdges');
            }
            el.removeAttribute('data-sw');
            for (const a of ['href', 'xlink:href']) { const h = el.getAttribute(a); if (h && h.startsWith('#') && ids.has(h.slice(1))) el.setAttribute(a, '#' + ids.get(h.slice(1))); }
            for (const a of ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end']) { const v = el.getAttribute(a); if (v) el.setAttribute(a, fixRef(a === 'fill' ? tokenOf(v, solid) : a === 'stroke' ? tokenOf(v, true) : v)); }
            const sc = el.getAttribute('stop-color'); if (sc) el.setAttribute('stop-color', tokenOf(sc, true));
            const co = el.getAttribute('color'); if (co) el.setAttribute('color', tokenOf(co, true));
            const st = el.getAttribute('style');
            if (st) el.setAttribute('style', st.replace(DECL, (m, p, v) => `${p}:${fixRef(tokenOf(v, solid || p !== 'fill'))}`));
            if (el.localName === 'style') el.textContent = el.textContent.replace(DECL, (m, p, v) => `${p}:${fixRef(tokenOf(v, p !== 'fill'))}`);
        }
        // A shape with no fill of its own is black: the darkest's token, or the nearest.
        root.setAttribute('fill', pick([0, 0, 0]));
        // Slices: the drawing, kept once (in defs), shown through one window a segment of the layout above,
        // each squeezed by its own amount along the long side. A hatched colour is a custom property, and each
        // window sets it to a pattern of its own, undoing that window's squeeze, so the lines keep one width
        // and angle and run on unbroken from window to window.
        const defs = doc.createElementNS(NS, 'defs');
        while (root.firstChild) root.firstChild.remove();
        const id = `f-${cc}--c`;
        inner.setAttribute('id', id); inner.removeAttribute('preserveAspectRatio');
        [['x', vb[0]], ['y', vb[1]], ['width', vb[2]], ['height', vb[3]]].forEach(([a, v]) => inner.setAttribute(a, v));
        defs.append(inner);
        // The squeezed windows go first, each running on a little under its neighbours (EPS: more than a pixel even
        // at emoji size); the windows kept to shape go on top of them, edge to edge. So no seam shows the page
        // through, and nothing drawn at one scale lies over a detail drawn at another.
        const L = segs.reduce((t, g) => t + (g.b - g.a) * g.s, 0), LONG = across ? FW : FH, EPS = 40;
        // A shaped flag's place: its own proportions, as large as the frame allows, in the middle.
        const fw = r > T ? FW : FH * r, fh = r > T ? FW / r : FH, fit = [(FW - fw) / 2, (FH - fh) / 2, fw, fh];
        const wins = [];
        let pos = 0;
        const f5 = (v) => +v.toFixed(5);
        for (const [n, g] of segs.entries()) {
            const out = (g.b - g.a) * g.s / L * LONG;
            const under = g.s < 1 && segs.some((h) => h.s > g.s);
            const lo = n && under ? EPS : 0, hi = n < segs.length - 1 && under ? EPS : 0;
            const s0 = (across ? vb[2] : vb[3]) * (g.b - g.a), sc = out / s0;            // drawing units → frame units, along the long side
            const o0 = (across ? vb[0] : vb[1]) + (across ? vb[2] : vb[3]) * g.a;
            let box = across ? [o0 - lo / sc, vb[1], s0 + (lo + hi) / sc, vb[3]] : [vb[0], o0 - lo / sc, vb[2], s0 + (lo + hi) / sc];
            const win = doc.createElementNS(NS, 'svg');
            let at = across ? [pos - lo, 0, out + lo + hi, FH] : [0, pos - lo, FW, out + lo + hi];
            if (shape) { box = [...vb]; at = fit; }
            [['x', at[0]], ['y', at[1]], ['width', at[2]], ['height', at[3]]].forEach(([a, v]) => win.setAttribute(a, f5(v)));
            win.setAttribute('viewBox', box.map(f5).join(' ')); win.setAttribute('preserveAspectRatio', 'none');
            const sx = shape ? fit[2] / vb[2] : across ? sc : FW / vb[2], sy = shape ? fit[3] / vb[3] : across ? FH / vb[3] : sc;
            // The frame's origin, in this window's drawing units: where every pattern starts.
            const ox = box[0] - at[0] / sx, oy = box[1] - at[1] / sy;
            const vars = [];
            for (const [i, k] of mids.entries()) {
                const p = doc.createElementNS(NS, 'pattern');
                p.setAttribute('id', `f-${cc}-h${i}-${n}`); p.setAttribute('patternUnits', 'userSpaceOnUse'); p.setAttribute('width', '80'); p.setAttribute('height', '80');
                p.setAttribute('patternTransform', `translate(${f5(ox)} ${f5(oy)}) scale(${f5(1 / sx)} ${f5(1 / sy)}) rotate(${k.angle})`);
                p.innerHTML = `<rect width="80" height="80" fill="var(--flag-light)"/><rect width="${k.width}" height="80" fill="var(--flag-dark)"/>`;
                defs.append(p);
                vars.push(`--f-${cc}-h${i}:url(#f-${cc}-h${i}-${n})`);
            }
            if (vars.length) win.setAttribute('style', vars.join(';'));
            // As one layer (the opacity makes it one), so its clipped edge doesn't let the shapes under
            // the top one show through (a hairline at every seam).
            const use = doc.createElementNS(NS, 'use'); use.setAttribute('href', '#' + id); use.setAttribute('opacity', '0.999');
            win.append(use); wins.push([under ? 0 : 1, win]);
            pos += out;
        }
        // A hatched colour set through a custom property is lost when the flag is drawn from its file by <use> (a page's
        // baked flag): url(#…) in a property resolves against the page, finds no pattern, and paints black. So a window
        // with hatching draws its own copy of the drawing, its patterns named outright; the shared one goes if unused.
        for (const [, win] of wins) {
            const st = win.getAttribute('style') || '', map = [...st.matchAll(/(--f-[\w-]+):(url\(#[^)]+\))/g)];
            if (!map.length) continue;
            const copy = inner.cloneNode(true); copy.removeAttribute('id');
            for (const el of [copy, ...copy.querySelectorAll('*')]) for (const at of ['style', 'fill', 'stroke']) {
                let v = el.getAttribute(at); if (!v || !v.includes('var(--f-')) continue;
                for (const [, name, url] of map) v = v.split(`var(${name})`).join(url);
                el.setAttribute(at, v);
            }
            const g = doc.createElementNS(NS, 'g'); g.setAttribute('opacity', '0.999'); g.append(copy);
            win.querySelector('use').replaceWith(g); win.removeAttribute('style');
        }
        if (!wins.some(([, w]) => w.querySelector(`use[href="#${id}"]`))) inner.remove();
        wins.sort((a, b) => a[0] - b[0]).forEach(([, w]) => root.append(w));
        root.prepend(defs);
        // An edge in the text colour, so a flag never vanishes into the page: light on light, or dark on dark.
        if (shape === 'none') {
            // No edge at all (the Roman vexilloid: an eagle and a banner, no one edge to draw).
        } else if (shape) {
            // Along the flag's own edge instead: the outline in the drawing's units, in a window placed as the flag is.
            const w = doc.createElementNS(NS, 'svg');
            [['x', fit[0]], ['y', fit[1]], ['width', fit[2]], ['height', fit[3]], ['viewBox', vb.join(' ')], ['overflow', 'visible']].forEach(([a, v]) => w.setAttribute(a, typeof v === 'number' ? f5(v) : v));
            const o = doc.createElementNS(NS, 'path');
            // Inside only: along the outline set in by half the edge's width, so the gaps between the tails stay open.
            const sw = 2 * EW * vb[2] / fit[2], i = sw / 2, T = edgeInside;
            const d = !T ? shape : `M${f5(i)} ${f5(i)}` + T.bands.map(([a, b], n) => (n ? `V${f5(a + i)}H${f5(T.w - i)}` : `H${f5(T.w - i)}`) + `V${f5(b - i)}` + (n < T.bands.length - 1 ? `H${f5(T.x - i)}` : '')).join('') + `H${f5(i)}Z`;
            [['d', d], ['fill', 'none'], ['stroke', 'var(--text-color)'], ['stroke-width', f5(sw)], ['stroke-linejoin', T ? 'miter' : 'round'], ['data-edge', f5(2 * vb[2] / fit[2])]].forEach(([a, v]) => o.setAttribute(a, v));
            w.append(o); root.append(w);
        } else {
            const edge = doc.createElementNS(NS, 'rect');
            [['width', FW], ['height', FH], ['fill', 'none'], ['stroke', 'var(--text-color)'], ['stroke-width', 2 * EW], ['data-edge', 2]].forEach(([a, v]) => edge.setAttribute(a, v));
            root.append(edge);
        }
        // Decimals the drawing can show at this size (a thousandth of its height), and no more: Commons'
        // seals carry many more.
        // Only in path coordinates (d, points): a transform's small scale factors need every decimal.
        const dec = Math.max(1, Math.ceil(Math.log10(1000 / vb[3])));
        const trim = new RegExp(`(\\.\\d{${dec}})\\d+`, 'g');
        return new XMLSerializer().serializeToString(root).replace(/>\s+</g, '><').replace(/ (d|points)="([^"]*)"/g, (m, a, v) => ` ${a}="${v.replace(trim, '$1')}"`);
    }, { cc, svg, two: TWO_COLOURS.has(cc), force: COLOURS[cc] || [], cuts: CUT_RIGHT.has(cc) ? 'right' : CUT_ALL.has(cc) ? 'all' : CUT.has(cc), even: EVEN.has(cc), outline: OUTLINE.has(cc) || !!process.env.FLAGS_OUTLINE_ALL, shape: SHAPED[cc] || null, edgeInside: EDGE_INSIDE[cc] || null, tw: TWEAKS[cc] || {}, OUTLINE_WIDTH, squareFrame: SHAPED_SQUARE.has(cc) });
}
console.log("ends cut:", (await page.evaluate(() => window.cut || [])).join(" ") || "none");
// Lighter copies, for small screens (Wendy: the full drawing where the screen can show it, lighter and lighter below).
// A flag far heavier than what a small rendering shows (a seal's engraving, arms in fine line) is traced as it's
// drawn, at 480, 240 and 120 pixels high: its ground light, its ink dark, its edge as before (a shaped flag's, in its
// window), in whole pixels of that height. Each copy is kept only if it's clearly lighter than the next one up
// (hatched fields, drawn as lines, rarely are). styles/flags/<height>/<key>.svg; tiers.json says which exist, and
// scripts/flags.js takes the smallest at least twice as high as the flag is drawn on the screen, else the full one.
const gz = (t) => zlib.gzipSync(t, { level: 9 }).length;
// A hatched flag's patterns don't paint when it's drawn from its file by <use> (a page's baked flag; Chrome looks for
// them in the page), so a hatched flag always has every copy, 960 high as well, its hatching traced into shapes, and
// a page draws it from one of them (tiers.json's _patterned; the full drawing is for inline use and the editor).
const TIERS = [960, 480, 240, 120], tiers = {}, lite = {};
const patterned = Object.keys(out).filter((k) => /<pattern\b/.test(out[k])).sort();
for (const [k, v] of Object.entries(out)) {
    const always = patterned.includes(k);
    if (gz(v) < 1500 && !always) continue;
    const vb = v.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
    const svg = v.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
    const noEdge = svg.replace(/<svg x=[^>]*overflow="visible"><path[^>]*data-edge[^>]*\/><\/svg>/, '');
    const edge = (v.match(/<svg x=[^>]*overflow="visible"><path[^>]*data-edge[^>]*\/><\/svg>/) || v.match(/<rect\b[^>]*\bdata-edge=[^>]*\/>/) || [''])[0];
    let above = gz(v);
    for (const H of TIERS) {
        if (H === 960 && !always) continue;
        const unit = H / vb[1];   // pixels of this height to a frame unit
        const ink = await trace(page, noEdge, { H, tol: 0.5, mask: 'dark', edge: false });
        const ground = await trace(page, noEdge, { H, tol: 0.5, mask: 'painted', edge: false });
        const whole = ground.loops.length === 1 && ground.loops[0].length === 8;
        const sc = unit === 1 ? '' : ` transform="scale(${+(1 / unit).toFixed(5)})"`;
        const t = `<svg viewBox="0 0 ${vb[0]} ${vb[1]}" fill="var(--flag-dark)">`
            + (whole ? `<path fill="var(--flag-light)" d="M0 0h${vb[0]}v${vb[1]}H0z" data-l="0"/>` : `<path fill="var(--flag-light)" d="${pathData(ground.loops)}"${sc} data-l="0"/>`)
            + `<path d="${pathData(ink.loops)}"${sc} data-l="1"/>${edge}</svg>`;
        if (gz(t) > above * 0.85 && !always) continue;
        (lite[H] = lite[H] || {})[k] = t; (tiers[k] = tiers[k] || []).unshift(H); above = gz(t);
    }
}
console.log(`lighter copies: ${Object.keys(tiers).length} flags (${TIERS.map((H) => `${H}: ${Object.keys(lite[H] || {}).length}`).join(', ')})`);
await browser.close();
// Nothing but the theme's colours may be left in a flag.
const stray = Object.entries(out).flatMap(([k, v]) => (v.match(/(?:fill|stroke|stop-color|color)\s*[:=]\s*"?\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|(?!none\b|null\b|transparent\b|inherit\b|currentcolor\b|var\b|url\b)[a-z]{3,}\b)/gi) || []).map((m) => `${k}: ${m}`));
if (stray.length) { console.error('Colours left that are not the theme\'s:', stray.slice(0, 20)); process.exit(1); }
// Nor greys: nothing half see-through (but the 0.999 that makes a window one layer), no gradient between the two.
const greys = Object.entries(out).flatMap(([k, v]) => [
    ...(v.match(/opacity\s*[:=]\s*"?\s*0?\.\d+/g) || []).filter((m) => !/0?\.999$/.test(m)),
    ...(v.match(/<(?:linear|radial)Gradient\b[\s\S]*?<\/(?:linear|radial)Gradient>/g) || []).filter((g) => /flag-dark/.test(g) && /flag-light/.test(g)).map(() => 'gradient'),
].map((m) => `${k}: ${m}`));
if (greys.length) { console.error('Greys left:', greys.slice(0, 20)); process.exit(1); }
// Nor a class one flag's <style> could share with another's.
const shared = Object.entries(out).flatMap(([k, v]) => (v.match(/<style[^>]*>[^<]*/g) || []).flatMap((s) => (s.replace(/\{[^}]*\}/g, '').match(/\.-?[_a-zA-Z][\w-]*/g) || []).filter((c) => !c.startsWith(`.f-${k}-`)).map((c) => `${k}: ${c}`)));
if (shared.length) { console.error('Classes not the flag\'s own:', shared.slice(0, 20)); process.exit(1); }
// One file a flag (styles/flags/<key>.svg), and a list of them (index.json): a page fetches only the flags
// it shows, and the emoji viewer only those near where it's scrolled to.
const DIR = path.dirname(OUT);
await fs.mkdir(DIR, { recursive: true });
for (const f of await fs.readdir(DIR)) if (/\.svg$|^flags(-us)?\.json$|^index\.json$/.test(f)) await fs.rm(path.join(DIR, f));
// Each with an id (f-<key>), so a baked page can point at it (<use href="/styles/flags/fr.svg#f-fr">).
for (const [k, v] of Object.entries(out)) await fs.writeFile(path.join(DIR, `${k}.svg`), v.replace('<svg ', `<svg id="f-${k}" xmlns="http://www.w3.org/2000/svg" `).replace(/(<svg[^>]*?) xmlns="http:\/\/www\.w3\.org\/2000\/svg"([^>]*?xmlns="http:\/\/www\.w3\.org\/2000\/svg")/, '$1$2'));
await fs.writeFile(path.join(DIR, 'index.json'), JSON.stringify(Object.keys(out).sort()));
for (const H of TIERS) {
    const d = path.join(DIR, String(H));
    if (!ONLY) await fs.rm(d, { recursive: true, force: true });
    await fs.mkdir(d, { recursive: true });
    for (const [k, v] of Object.entries(lite[H] || {})) await fs.writeFile(path.join(d, `${k}.svg`), v.replace('<svg ', `<svg id="f-${k}" xmlns="http://www.w3.org/2000/svg" `));
}
let allTiers = {}; if (ONLY) try { allTiers = JSON.parse(await fs.readFile(path.join(DIR, 'tiers.json'), 'utf8')); } catch { /* a first trial */ }
for (const k of Object.keys(out)) { if (tiers[k]) allTiers[k] = tiers[k]; else delete allTiers[k]; }
allTiers._patterned = [...new Set([...(ONLY ? allTiers._patterned || [] : []).filter((k) => !(k in out)), ...patterned])].sort();
await fs.writeFile(path.join(DIR, 'tiers.json'), JSON.stringify(Object.fromEntries(Object.entries(allTiers).sort())));
// For the flag tweaker: how each flag is drawn now, and the calls it was drawn with.
const how = (k) => { const j = jobs.find((x) => x.key === k); return j.from.startsWith('arms') ? 'arms' : SHAPED[k] ? 'shaped' : OUTLINE.has(k) ? 'outline' : /<pattern/.test(out[k]) ? 'hatch' : TWO_COLOURS.has(k) ? 'two' : 'plain'; };
let modes = {}; if (ONLY) try { modes = JSON.parse(await fs.readFile(path.join(DIR, 'modes.json'), 'utf8')); } catch { /* a first trial */ }
for (const k of Object.keys(out)) modes[k] = how(k);
await fs.writeFile(path.join(DIR, 'modes.json'), JSON.stringify(Object.fromEntries(Object.entries(modes).sort())));
await fs.writeFile(path.join(DIR, 'tweaks.json'), JSON.stringify({ flags: TWEAKS, outlineWidth: OUTLINE_WIDTH }));
const sizes = Object.values(out).map((v) => v.length).sort((a, b) => a - b);
console.log(`${sizes.length} flags → styles/flags/<key>.svg: median ${(sizes[sizes.length >> 1] / 1024).toFixed(1)} KB, largest ${(sizes.at(-1) / 1024).toFixed(0)} KB, all ${(sizes.reduce((a, b) => a + b, 0) / 1048576).toFixed(1)} MB`);
const by = {}; for (const j of jobs) by[j.from.split(' ')[0]] = (by[j.from.split(' ')[0]] || 0) + 1; console.log(by);
