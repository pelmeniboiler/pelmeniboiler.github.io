// The map: a canvas of pointy-top hexes (odd-r offset rows), in the theme's two colours only. Things are told apart
// by patterns, never colour: Bayer dithers for amounts, hatches for categories, thick lines for borders, boxed
// numbers for armies, little boxed letters for resources. Nothing moves: a pan or a zoom redraws at once.
//
// The full map, as one mode draws it, is kept in an offscreen canvas per theme and zoom (and per turn, for the
// modes whose data changes), so a pan is a single copy; a pinch draws only what's on screen until it settles.

import { TERRAIN, TERRAIN_INFO, RESOURCES, GOODS, GOOD_INFO, isWater } from '../engine/defs.js';
import * as economy from '../engine/economy.js';
import * as politics from '../engine/politics.js';
import { themeColours } from './theme.js';
import { makePatterns, HATCHES, levelOf, DENSITY_LEVELS, unitFor } from './patterns.js';

const SQ3 = Math.sqrt(3);
// corners of a pointy-top hex of radius 1, clockwise from the top
const CORNERS = [[0, -1], [SQ3 / 2, -0.5], [SQ3 / 2, 0.5], [0, 1], [-SQ3 / 2, 0.5], [-SQ3 / 2, -0.5]];
// directions E, SE, SW, W, NW, NE: neighbour offsets for even and odd rows, and the edge (pair of corners) facing it
const DIR_EVEN = [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]];
const DIR_ODD = [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]];
const EDGE = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 1]];

export const MODES = [
    { id: 'terrain', label: 'Terrain', key: '1' },
    { id: 'political', label: 'Realms', key: '2' },
    { id: 'culture', label: 'Culture', key: '3' },
    { id: 'religion', label: 'Religion', key: '4' },
    { id: 'population', label: 'People', key: '5' },
    { id: 'wealth', label: 'Wealth', key: '6' },
    { id: 'market', label: 'Market', key: '7' },
    { id: 'control', label: 'Control', key: '8' },
    { id: 'unrest', label: 'Unrest', key: '9' },
    { id: 'war', label: 'War', key: '0' },
];
const DYNAMIC = new Set(MODES.map((m) => m.id).filter((m) => m !== 'terrain'));

// Terrain: a small picture tiled across the hex (pattern pixels; 1 ≈ one CSS pixel).
const md = (a, b) => ((a % b) + b) % b;
const stagger = (x, y, cell) => [md(x + (Math.floor(y / cell) & 1 ? cell / 2 : 0), cell), md(y, cell)];
const TREE = (x, y) => { const [a, b] = stagger(x, y, 8); return (b === 1 && a === 3) || (b === 2 && a >= 2 && a <= 4) || (b === 3 && a >= 1 && a <= 5) || (b === 4 && a === 3); };
const TERRAIN_PAT = {
    // water: little waves (~), the lake's closer together
    [TERRAIN.OCEAN]: { cell: 12, f: (x, y) => { const [a, b] = stagger(x, y, 12); return a >= 1 && a <= 5 && b === 6 + [0, 0, -1, 0, 1, 0][a]; } },
    [TERRAIN.LAKE]: { cell: 8, f: (x, y) => { const [a, b] = stagger(x, y, 8); return a >= 1 && a <= 5 && b === 4 + [0, 0, -1, 0, 1, 0][a]; } },
    [TERRAIN.COAST]: { cell: 8, f: () => false },
    [TERRAIN.PLAINS]: { cell: 8, f: () => false },
    [TERRAIN.GRASSLAND]: { cell: 8, f: (x, y) => { const [a, b] = stagger(x, y, 8); return a === 2 && (b === 3 || b === 4) || a === 4 && b === 4; } },
    [TERRAIN.STEPPE]: { cell: 8, f: (x, y) => y % 8 === 4 && x % 2 === 0 },
    [TERRAIN.FOREST]: { cell: 8, f: TREE },
    [TERRAIN.JUNGLE]: { cell: 8, f: (x, y) => TREE(x, y) || TREE(x + 4, y + 4) },
    [TERRAIN.HILLS]: { cell: 8, f: (x, y) => { const [a, b] = stagger(x, y, 8); return (b === 3 && a >= 2 && a <= 4) || (b === 4 && (a === 1 || a === 5)); } },
    [TERRAIN.MOUNTAINS]: { cell: 10, f: (x, y) => { const [a, b] = stagger(x, y, 10); const d = Math.abs(a - 5); return b >= 1 && b <= 6 && (d === b - 1 || (a > 5 && d < b - 1 && (a + b) % 2 === 0)); } },
    [TERRAIN.DESERT]: { cell: 8, f: (x, y) => (x % 8 === 1 && y % 8 === 2) || (x % 8 === 5 && y % 8 === 6) || (x % 8 === 6 && y % 8 === 1) },
    [TERRAIN.MARSH]: { cell: 8, f: (x, y) => { const [a, b] = stagger(x, y, 8); return (b === 3 && a >= 1 && a <= 5) || (b === 5 && a >= 2 && a <= 4); } },
    [TERRAIN.TUNDRA]: { cell: 8, f: (x, y) => { const [a, b] = stagger(x, y, 8); return (a === 3 && b >= 2 && b <= 4) || (b === 3 && (a === 2 || a === 4)); } },
};
const RES_MARK = { iron: 'Fe', salt: 'Sa', stone: 'St', horses: 'Ho', wine: 'Wi', fish: 'Fi', gems: 'Ge', timber: 'Ti' };

const byIdMap = (arr) => { const m = new Map(); for (const x of arr || []) m.set(x.id, x); return m; };
export const fmtMen = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (Math.round(n / 100) / 10) + 'k' : String(n));

export class MapView {
    constructor(canvas, { onSelect, legendEl } = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.onSelect = onSelect || (() => {});
        this.legendEl = legendEl;
        this.world = null;
        this.mode = 'terrain';
        this.good = 0;                // market mode: which good's price
        this.controlKind = 'control'; // control mode: the province's control, or compliance
        this.selected = -1;
        this.me = -1;
        this.version = 0;             // bumped when the world changes
        this.R = 10; this.ox = 0; this.oy = 0;   // CSS px per world unit (= hex radius); where the world's origin is
        this.dpr = 1; this.cssW = 1; this.cssH = 1;
        this.theme = null; this.patterns = new Map();
        this.layer = null; this.layerKey = '';
        this.zooming = false; this.zoomTimer = 0;
        this.frame = 0;
        this.legendKey = '';
        this.bindInput();
        new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    }

    // ── geometry ──
    centre(i) { const w = this.world.map.w, col = i % w, row = Math.floor(i / w); return [SQ3 * (col + 0.5 * (row & 1)) + SQ3 / 2, 1.5 * row + 1]; }
    get extent() { const m = this.world.map; return [SQ3 * (m.w + 0.5), 1.5 * (m.h - 1) + 2]; }
    neighbour(i, d) {
        const m = this.world.map, x = i % m.w, y = Math.floor(i / m.w);
        const [dx, dy] = (y & 1 ? DIR_ODD : DIR_EVEN)[d], nx = x + dx, ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < m.w && ny < m.h ? ny * m.w + nx : -1;
    }
    tileAt(cssX, cssY) {
        if (!this.world) return -1;
        const wx = (cssX - this.ox) / this.R - SQ3 / 2, wy = (cssY - this.oy) / this.R - 1;
        const q = (SQ3 / 3) * wx - wy / 3, r = (2 / 3) * wy;
        let rx = Math.round(q), rz = Math.round(r); const ry = Math.round(-q - r);
        const dx = Math.abs(rx - q), dy = Math.abs(ry - (-q - r)), dz = Math.abs(rz - r);
        if (dx > dy && dx > dz) rx = -ry - rz; else if (!(dy > dz)) rz = -rx - ry;
        const row = rz, col = rx + (row - (row & 1)) / 2, m = this.world.map;
        return col >= 0 && row >= 0 && col < m.w && row < m.h ? row * m.w + col : -1;
    }

    // ── view ──
    resize() {
        const host = this.canvas.parentElement, r = host.getBoundingClientRect();
        this.dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
        const first = this.cssW <= 1;
        this.cssW = w; this.cssH = h;
        this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
        this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
        if (first && this.world) this.fit(); else this.clamp();
        this.draw();
    }
    minR() { if (!this.world) return 2; const [W, H] = this.extent; return Math.min(this.cssW / W, this.cssH / H) * 0.9; }
    /** fill the view (the map's height on a phone, all of it on a wide screen), centred on a tile */
    fit(tile) {
        if (!this.world) return;
        const [W, H] = this.extent;
        const contain = Math.min(this.cssW / W, this.cssH / H), cover = Math.max(this.cssW / W, this.cssH / H);
        this.R = Math.min(48, Math.max(contain, Math.min(cover, 9)));
        const [cx, cy] = tile >= 0 ? this.centre(tile) : [W / 2, H / 2];
        this.ox = this.cssW / 2 - cx * this.R; this.oy = this.cssH / 2 - cy * this.R;
        this.clamp(); this.request();
    }
    clamp() {
        if (!this.world) return;
        const [W, H] = this.extent, mw = W * this.R, mh = H * this.R, pad = 40;
        this.ox = mw + 2 * pad <= this.cssW ? (this.cssW - mw) / 2 : Math.min(pad, Math.max(this.cssW - mw - pad, this.ox));
        this.oy = mh + 2 * pad <= this.cssH ? (this.cssH - mh) / 2 : Math.min(pad, Math.max(this.cssH - mh - pad, this.oy));
    }
    zoomAt(factor, cx = this.cssW / 2, cy = this.cssH / 2) {
        const R = Math.min(64, Math.max(this.minR(), this.R * factor));
        if (R === this.R) return;
        this.ox = cx - (cx - this.ox) * (R / this.R); this.oy = cy - (cy - this.oy) * (R / this.R); this.R = R;
        this.clamp();
        this.zooming = true; clearTimeout(this.zoomTimer); this.zoomTimer = setTimeout(() => { this.zooming = false; this.request(); }, 160);
        this.request();
    }
    pan(dx, dy) { this.ox += dx; this.oy += dy; this.clamp(); this.request(); }
    centreOn(prov) {
        const p = this.world?.provinces[prov]; if (!p) return;
        const [cx, cy] = this.centre(p.center);
        const sx = this.ox + cx * this.R, sy = this.oy + cy * this.R;
        if (sx < 30 || sy < 30 || sx > this.cssW - 30 || sy > this.cssH - 30) { this.ox = this.cssW / 2 - cx * this.R; this.oy = this.cssH / 2 - cy * this.R; this.clamp(); }
        this.request();
    }

    // ── state from the game ──
    setWorld(world, me = -1) { this.world = world; this.me = me; this.selected = -1; this.changed(); this.fit(this.homeTile()); }
    homeTile() { const c = this.world?.characters.find((x) => x.id === this.me); const p = c && this.world.provinces[c.location]; return p ? p.center : -1; }
    changed() { this.version++; this.info = null; this.request(); this.renderLegend(); }
    setMode(mode) { if (mode === this.mode) return; this.mode = mode; this.request(); this.renderLegend(); }
    select(prov) { this.selected = prov; this.request(); }

    request() { if (this.frame) return; this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }

    // ── input: drag to pan, pinch or wheel to zoom, tap to select ──
    bindInput() {
        const c = this.canvas, pts = new Map();
        let down = null, pinch = null;
        c.addEventListener('pointerdown', (e) => {
            c.setPointerCapture?.(e.pointerId);
            pts.set(e.pointerId, [e.offsetX, e.offsetY]);
            if (pts.size === 1) { down = { x: e.offsetX, y: e.offsetY, ox: this.ox, oy: this.oy, moved: false }; c.classList.add('grabbing'); }
            if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), R: this.R }; down = null; }
        });
        c.addEventListener('pointermove', (e) => {
            if (!pts.has(e.pointerId)) return;
            const last = pts.get(e.pointerId);
            pts.set(e.pointerId, [e.offsetX, e.offsetY]);
            if (pts.size >= 2 && pinch) {
                const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
                if (pinch.d > 0) this.zoomAt((pinch.R * d / pinch.d) / this.R, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
                const mx = (e.offsetX - last[0]) / 2, my = (e.offsetY - last[1]) / 2; this.pan(mx, my);
            } else if (down) {
                const dx = e.offsetX - down.x, dy = e.offsetY - down.y;
                if (Math.abs(dx) + Math.abs(dy) > 6) down.moved = true;
                if (down.moved) { this.ox = down.ox + dx; this.oy = down.oy + dy; this.clamp(); this.request(); }
            }
        });
        const up = (e) => {
            if (!pts.has(e.pointerId)) return;
            pts.delete(e.pointerId);
            if (pts.size < 2) pinch = null;
            if (pts.size === 0) {
                c.classList.remove('grabbing');
                if (down && !down.moved && e.type === 'pointerup') {
                    const t = this.tileAt(e.offsetX, e.offsetY), prov = t >= 0 ? this.world.map.province[t] : -1;
                    this.select(prov); this.onSelect(prov);
                }
                down = null;
            }
        };
        c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
        c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.offsetX, e.offsetY); }, { passive: false });
        c.addEventListener('keydown', (e) => {
            const step = 60;
            const k = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
            if (k) { e.preventDefault(); this.pan(...k); return; }
            if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoomAt(1.25); }
            else if (e.key === '-' || e.key === '_') { e.preventDefault(); this.zoomAt(1 / 1.25); }
            else if (e.key === 'Enter' || e.key === ' ') {   // select what's in the middle
                e.preventDefault();
                const t = this.tileAt(this.cssW / 2, this.cssH / 2), prov = t >= 0 ? this.world.map.province[t] : -1;
                this.select(prov); this.onSelect(prov);
            }
        });
    }

    // ── the data each mode shows ──
    data() {
        if (this.info && this.info.version === this.version) return this.info;
        const w = this.world, n = w.provinces.length;
        const size = new Float64Array(n), wealth = new Float64Array(n);
        const cul = Array.from({ length: n }, () => new Map()), rel = Array.from({ length: n }, () => new Map());
        for (const p of w.pops) {
            if (!(p.province >= 0 && p.province < n)) continue;
            size[p.province] += p.size || 0; wealth[p.province] += p.wealth || 0;
            cul[p.province].set(p.culture, (cul[p.province].get(p.culture) || 0) + (p.size || 0));
            rel[p.province].set(p.religion, (rel[p.province].get(p.religion) || 0) + (p.size || 0));
        }
        const top = (m) => { let best = -1, bv = -1; for (const [k, v] of [...m].sort((a, b) => a[0] - b[0])) if (v > bv) { best = k; bv = v; } return best; };
        const realms = byIdMap(w.realms), cultures = byIdMap(w.cultures), religions = byIdMap(w.religions), markets = byIdMap(w.markets);
        const density = new Float64Array(n), wealthV = new Float64Array(n);
        for (const p of w.provinces) {
            density[p.id] = size[p.id] / Math.max(1, p.tiles.length);
            let st = null; try { st = economy.provinceStats?.(w, p.id); } catch (_) { st = null; }
            wealthV[p.id] = st && st.wealth > 0 ? st.wealth : wealth[p.id];
        }
        const maxOf = (a) => { let m = 0; for (const v of a) if (v > m) m = v; return m || 1; };
        const dMax = maxOf(density), wMax = maxOf(wealthV);
        const compl = new Float64Array(n);
        if (this.controlKind === 'compliance') for (const p of w.provinces) { let v = 100; try { v = politics.compliance?.(w, p.id) ?? 100; } catch (_) { v = 100; } compl[p.id] = v; }
        // realm label positions: the mean of their tiles' centres
        const lab = new Map();
        for (const p of w.provinces) {
            if (!(p.owner >= 0)) continue;
            const L = lab.get(p.owner) || { x: 0, y: 0, n: 0 };
            for (const t of p.tiles) { const [x, y] = this.centre(t); L.x += x; L.y += y; L.n++; }
            lab.set(p.owner, L);
        }
        const atWar = new Set();
        for (const war of w.wars || []) for (const r of [war.attacker, war.defender, ...(war.attackerAllies || []), ...(war.defenderAllies || [])]) atWar.add(r);
        this.info = { version: this.version, size, density, dMax, wealthV, wMax, compl, realms, cultures, religions, markets, lab, atWar,
            culture: cul.map(top), religion: rel.map(top) };
        return this.info;
    }

    /** what a province is filled with in this mode: a CanvasPattern, or null for plain paper */
    fillFor(P, prov, D) {
        const w = this.world, p = w.provinces[prov];
        if (!p) return null;
        switch (this.mode) {
            case 'political': { const r = D.realms.get(p.owner); return r ? P.hatch(r.pattern ?? r.id) : null; }
            case 'culture': { const c = D.cultures.get(D.culture[prov]); return c ? P.hatch(c.pattern ?? c.id) : null; }
            case 'religion': { const c = D.religions.get(D.religion[prov]); return c ? P.hatch(c.pattern ?? c.id) : null; }
            case 'population': return P.density(levelOf(Math.sqrt(D.density[prov] / D.dMax)));
            case 'wealth': return P.density(levelOf(Math.sqrt(Math.max(0, D.wealthV[prov]) / D.wMax)));
            case 'market': {
                const m = D.markets.get(p.market); if (!m || !m.prices) return null;
                const price = m.prices[this.good], base = GOOD_INFO[GOODS[this.good]]?.base || 1;
                return price > 0 ? P.density(levelOf(Math.min(1, price / (2 * base)))) : null;
            }
            case 'control': return P.density(levelOf((this.controlKind === 'compliance' ? D.compl[prov] : p.control || 0) / 100));
            case 'unrest': return P.density(levelOf((p.unrest || 0) / 100));
            case 'war': {
                if (p.controller >= 0 && p.owner >= 0 && p.controller !== p.owner) return P.hatch(5);   // occupied: cross-hatch
                if (D.atWar.has(p.owner)) return P.custom('atwar', 12, (x, y) => md(x + y, 12) === 0);
                return null;
            }
            default: return null;
        }
    }

    patternsFor(ctx) {
        const u = unitFor(this.dpr), key = this.theme.key + '|' + u;
        let P = this.patterns.get(ctx);
        if (!P || P.key !== key) { P = makePatterns(ctx, this.theme, u); this.patterns.set(ctx, P); }
        return P;
    }

    // ── drawing ──
    draw() {
        const g = this.ctx, W = this.canvas.width, H = this.canvas.height;
        const theme = themeColours();
        if (!this.theme || theme.key !== this.theme.key) { this.theme = theme; this.patterns = new Map(); this.layer = null; this.layerKey = ''; this.legendKey = ''; this.renderLegend(); }
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = theme.paper; g.fillRect(0, 0, W, H);
        if (!this.world) return;
        const dpr = this.dpr, s = this.R * dpr;
        const oxd = Math.round(this.ox * dpr), oyd = Math.round(this.oy * dpr);
        const [EW, EH] = this.extent, lw = Math.ceil(EW * s), lh = Math.ceil(EH * s);
        const key = [theme.key, this.mode, this.mode === 'market' ? this.good : '', this.mode === 'control' ? this.controlKind : '', DYNAMIC.has(this.mode) ? this.version : 'static', s.toFixed(3), dpr].join('|');
        const fits = lw * lh <= 16e6 && lw <= 8192 && lh <= 8192;
        if (this.layer && this.layerKey === key) {
            g.drawImage(this.layer, oxd, oyd);
        } else if (fits && !this.zooming) {
            const c = this.layer && this.layer.width === lw && this.layer.height === lh ? this.layer : Object.assign(document.createElement('canvas'), { width: lw, height: lh });
            const lg = c.getContext('2d');
            this.drawLayer(lg, 0, 0, s, [0, 0, lw, lh]);
            this.layer = c; this.layerKey = key;
            g.drawImage(c, oxd, oyd);
        } else {
            this.drawLayer(g, oxd, oyd, s, [0, 0, W, H]);
        }
        this.drawSelection(g, oxd, oyd, s);
    }

    hexPath(path, cx, cy, r) {
        path.moveTo(cx + CORNERS[0][0] * r, cy + CORNERS[0][1] * r);
        for (let k = 1; k < 6; k++) path.lineTo(cx + CORNERS[k][0] * r, cy + CORNERS[k][1] * r);
        path.closePath();
    }

    drawLayer(g, oxd, oyd, s, [x0, y0, x1, y1]) {
        const w = this.world, m = w.map, n = m.w * m.h, theme = this.theme, dpr = this.dpr;
        const P = this.patternsFor(g), D = this.data();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = theme.paper; g.fillRect(x0, y0, x1 - x0, y1 - y0);
        const vis = (cx, cy) => cx > x0 - s * 2 && cy > y0 - s * 2 && cx < x1 + s * 2 && cy < y1 + s * 2;
        const C = new Array(n);
        for (let i = 0; i < n; i++) { const [x, y] = this.centre(i); C[i] = [oxd + x * s, oyd + y * s]; }

        // fills, one path per pattern
        const groups = new Map();
        for (let i = 0; i < n; i++) {
            const [cx, cy] = C[i]; if (!vis(cx, cy)) continue;
            const prov = m.province[i];
            let style;
            if (this.mode === 'terrain' || prov < 0) {
                if (this.mode !== 'terrain') continue;   // water is plain paper except on the terrain map
                const t = m.terrain[i], tp = TERRAIN_PAT[t] || TERRAIN_PAT[TERRAIN.PLAINS];
                style = P.custom('t' + t, tp.cell, tp.f);
            } else style = this.fillFor(P, prov, D);
            if (!style) continue;
            let path = groups.get(style); if (!path) groups.set(style, (path = new Path2D()));
            this.hexPath(path, cx, cy, s + 0.6);
        }
        for (const [style, path] of groups) { g.fillStyle = style; g.fill(path); }

        // rivers (terrain map): from each river tile to its lowest lower neighbour that is river or water
        if (this.mode === 'terrain' && m.river) {
            g.strokeStyle = theme.ink; g.lineCap = 'round';
            const bySize = new Map();
            for (let i = 0; i < n; i++) {
                if (!m.river[i] || isWater(m.terrain[i])) continue;
                let best = -1, be = m.elevation[i];
                for (let d = 0; d < 6; d++) { const j = this.neighbour(i, d); if (j < 0) continue; if ((m.river[j] || isWater(m.terrain[j])) && m.elevation[j] <= be) { if (m.elevation[j] < be || best < 0) { best = j; be = m.elevation[j]; } } }
                if (best < 0) continue;
                const wdt = Math.max(1, Math.round(dpr * (1 + Math.min(3, m.river[i] / 40))));
                let p = bySize.get(wdt); if (!p) bySize.set(wdt, (p = new Path2D()));
                p.moveTo(C[i][0], C[i][1]);
                const [ex, ey] = isWater(m.terrain[best]) ? [(C[i][0] + C[best][0]) / 2, (C[i][1] + C[best][1]) / 2] : C[best];
                p.lineTo(ex, ey);
            }
            for (const [wdt, p] of bySize) { g.lineWidth = wdt; g.stroke(p); }
        }

        // borders: provinces thin, realms (or markets) thick, the shore between
        const thin = new Path2D(), thick = new Path2D(), shore = new Path2D();
        const realmLines = ['political', 'war', 'culture', 'religion', 'control', 'unrest'].includes(this.mode);
        const provinces = w.provinces;
        for (let i = 0; i < n; i++) {
            const [cx, cy] = C[i]; if (!vis(cx, cy)) continue;
            const a = m.province[i];
            for (let d = 0; d < 3; d++) {
                const j = this.neighbour(i, d); if (j < 0) continue;
                const b = m.province[j]; if (a === b) continue;
                let path;
                if (a < 0 || b < 0) path = shore;
                else {
                    const pa = provinces[a], pb = provinces[b];
                    if (this.mode === 'market' ? pa.market !== pb.market : realmLines && pa.owner !== pb.owner) path = thick;
                    else path = thin;
                }
                const [c1, c2] = EDGE[d];
                path.moveTo(cx + CORNERS[c1][0] * s, cy + CORNERS[c1][1] * s); path.lineTo(cx + CORNERS[c2][0] * s, cy + CORNERS[c2][1] * s);
            }
        }
        g.strokeStyle = theme.ink; g.lineCap = 'round'; g.lineJoin = 'round';
        if (s >= 5 * dpr) { g.lineWidth = Math.max(1, Math.round(dpr * 0.8)); g.stroke(thin); }
        g.lineWidth = Math.max(1, Math.round(dpr * 2)); g.stroke(shore);
        g.lineWidth = Math.max(2, Math.round(dpr * (s > 14 * dpr ? 4 : 3))); g.stroke(thick);

        const font = theme.font;
        const label = (text, x, y, px, bold = true) => {
            if (!vis(x, y)) return;
            g.font = `${bold ? 'bold ' : ''}${Math.round(px * dpr)}px ${font}`;
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineJoin = 'round'; g.lineWidth = Math.max(2, Math.round(px * dpr * 0.28));
            g.strokeStyle = theme.paper; g.strokeText(text, x, y);
            g.fillStyle = theme.ink; g.fillText(text, x, y);
        };

        // resources, when there's room: a boxed mark
        if (this.mode === 'terrain' && s >= 11 * dpr && m.resource) {
            const px = Math.max(8, Math.min(13, s / dpr * 0.42));
            g.font = `bold ${Math.round(px * dpr)}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
            for (let i = 0; i < n; i++) {
                const r = m.resource[i]; if (!r) continue;
                const [cx, cy] = C[i]; if (!vis(cx, cy)) continue;
                const t = RES_MARK[RESOURCES[r]] || RESOURCES[r].slice(0, 2);
                const bw = g.measureText(t).width + 4 * dpr, bh = px * dpr * 1.25;
                g.fillStyle = theme.paper; g.fillRect(Math.round(cx - bw / 2), Math.round(cy - bh / 2), Math.round(bw), Math.round(bh));
                g.lineWidth = Math.max(1, Math.round(dpr)); g.strokeStyle = theme.ink; g.strokeRect(Math.round(cx - bw / 2) + 0.5, Math.round(cy - bh / 2) + 0.5, Math.round(bw), Math.round(bh));
                g.fillStyle = theme.ink; g.fillText(t, cx, cy + dpr * 0.5);
            }
        }

        // province names, zoomed in
        const R = s / dpr;
        if (R >= 17) for (const p of provinces) { if (!p.name || p.center == null) continue; const [x, y] = C[p.center]; label(p.name, x, y + (this.mode === 'terrain' ? s * 0.62 : 0), Math.min(14, R * 0.5), false); }

        // realm names at their middle
        if (this.mode === 'political' || this.mode === 'war') {
            for (const [rid, L] of D.lab) {
                const r = D.realms.get(rid); if (!r || !r.name || r.alive === false) continue;
                const px = Math.max(10, Math.min(30, Math.sqrt(L.n) * R * 0.32));
                label(r.name, oxd + (L.x / L.n) * s, oyd + (L.y / L.n) * s, px);
            }
        }
        // market names
        if (this.mode === 'market') for (const mk of w.markets || []) { const p = provinces[mk.center]; if (p && mk.name) { const [x, y] = C[p.center]; label(mk.name, x, y, Math.max(10, Math.min(18, R * 0.7))); } }

        // armies: a boxed number of men, sized by it, with its realm's hatch beside
        if ((this.mode === 'war' || this.mode === 'political') && w.armies?.length) this.drawArmies(g, C, P, D, s, vis);
    }

    drawArmies(g, C, P, D, s, vis) {
        const w = this.world, theme = this.theme, dpr = this.dpr;
        const meChar = w.characters.find((c) => c.id === this.me);
        const myRealm = meChar ? meChar.realm : -1;
        const stack = new Map();
        for (const a of [...w.armies].sort((x, y) => x.id - y.id)) {
            const p = w.provinces[a.province]; if (!p || a.size <= 0) continue;
            const [cx, cy0] = C[p.center]; if (!vis(cx, cy0)) continue;
            const k = stack.get(p.id) || 0; stack.set(p.id, k + 1);
            const px = Math.max(11, Math.min(22, 9 + Math.sqrt(a.size) / 10));
            g.font = `bold ${Math.round(px * dpr)}px ${theme.font}`; g.textAlign = 'left'; g.textBaseline = 'middle';
            const text = fmtMen(a.size), tw = g.measureText(text).width;
            const sw = Math.round(px * dpr * 0.9), pad = Math.round(3 * dpr), bh = Math.round(px * dpr * 1.35), bw = Math.round(sw + pad * 3 + tw);
            const x = Math.round(cx - bw / 2), y = Math.round(cy0 - bh / 2 + k * (bh + 2 * dpr) - (s * 0.15));
            g.fillStyle = theme.paper; g.fillRect(x, y, bw, bh);
            const r = D.realms.get(a.realm);
            g.fillStyle = r ? P.hatch(r.pattern ?? r.id) : theme.paper; g.fillRect(x + pad, y + pad, sw, bh - 2 * pad);
            g.strokeStyle = theme.ink; g.lineWidth = Math.max(1, Math.round(dpr));
            g.strokeRect(x + pad + 0.5, y + pad + 0.5, sw - 1, bh - 2 * pad - 1);
            g.lineWidth = Math.max(1, Math.round(dpr * (a.realm === myRealm && myRealm >= 0 ? 3 : 1.5)));
            if (a.mercenary) g.setLineDash([3 * dpr, 2 * dpr]);
            g.strokeRect(x + g.lineWidth / 2, y + g.lineWidth / 2, bw - g.lineWidth, bh - g.lineWidth);
            g.setLineDash([]);
            g.fillStyle = theme.ink; g.fillText(text, x + sw + pad * 2, y + bh / 2 + dpr * 0.5);
        }
    }

    drawSelection(g, oxd, oyd, s) {
        const p = this.world.provinces[this.selected];
        if (!p) return;
        const m = this.world.map, path = new Path2D();
        for (const i of p.tiles) {
            const [x, y] = this.centre(i), cx = oxd + x * s, cy = oyd + y * s;
            for (let d = 0; d < 6; d++) {
                const j = this.neighbour(i, d);
                if (j >= 0 && m.province[j] === p.id) continue;
                const [c1, c2] = EDGE[d];
                path.moveTo(cx + CORNERS[c1][0] * s, cy + CORNERS[c1][1] * s); path.lineTo(cx + CORNERS[c2][0] * s, cy + CORNERS[c2][1] * s);
            }
        }
        const dpr = this.dpr;
        g.lineCap = 'round'; g.lineJoin = 'round';
        g.strokeStyle = this.theme.ink; g.lineWidth = Math.round(6 * dpr); g.stroke(path);
        g.strokeStyle = this.theme.paper; g.lineWidth = Math.round(2 * dpr); g.setLineDash([4 * dpr, 3 * dpr]); g.stroke(path); g.setLineDash([]);
    }

    // ── the legend for the mode ──
    legendItems() {
        const w = this.world, D = this.data();
        const hatchItem = (i, label) => ({ kind: 'hatch', i, label });
        const dens = (lo, hi) => [0, 2, 4, 6, 8].map((l, k) => ({ kind: 'density', l, label: k === 0 ? lo : k === 4 ? hi : '' }));
        switch (this.mode) {
            case 'terrain': {
                const seen = new Set(w.map.terrain);
                const items = Object.keys(TERRAIN_PAT).map(Number).filter((t) => seen.has(t)).map((t) => ({ kind: 'terrain', t, label: TERRAIN_INFO[t]?.label || '' }));
                const res = new Set(w.map.resource);
                for (const [k, v] of Object.entries(RES_MARK)) if (res.has(RESOURCES.indexOf(k))) items.push({ kind: 'mark', text: v, label: k });
                if (w.map.river?.some?.((x) => x > 0)) items.push({ kind: 'line', label: 'river' });
                return items;
            }
            case 'political': return w.realms.filter((r) => r.alive !== false && D.lab.has(r.id)).map((r) => hatchItem(r.pattern ?? r.id, r.name));
            case 'culture': { const ids = new Set(D.culture); return w.cultures.filter((c) => ids.has(c.id)).map((c) => hatchItem(c.pattern ?? c.id, c.name)); }
            case 'religion': { const ids = new Set(D.religion); return w.religions.filter((c) => ids.has(c.id)).map((c) => hatchItem(c.pattern ?? c.id, c.name)); }
            case 'population': return dens('few', 'many');
            case 'wealth': return dens('poor', 'rich');
            case 'market': return w.markets?.length ? dens('cheap', 'dear') : [{ kind: 'none', label: 'no markets yet' }];
            case 'control': return dens('none', 'full');
            case 'unrest': return dens('calm', 'revolt');
            case 'war': return [{ kind: 'hatch', i: 5, label: 'occupied' }, { kind: 'atwar', label: 'at war' }, { kind: 'army', label: 'army (men)' }];
            default: return [];
        }
    }

    renderLegend() {
        const el = this.legendEl; if (!el || !this.world || !this.theme) return;
        const key = [this.mode, this.version, this.theme.key, this.good, this.controlKind].join('|');
        if (key === this.legendKey) return;
        this.legendKey = key;
        const P = { hatchCanvas: null };
        const u = unitFor(this.dpr);
        const pats = makePatterns(document.createElement('canvas').getContext('2d'), this.theme, u);
        Object.assign(P, pats);
        const items = this.legendItems();
        const frag = document.createDocumentFragment();
        const head = document.createElement('div'); head.className = 'legend-head';
        const title = document.createElement('strong'); title.textContent = MODES.find((m) => m.id === this.mode)?.label || '';
        head.append(title);
        if (this.mode === 'market') {
            const lab = document.createElement('label'); lab.textContent = 'Good '; lab.htmlFor = 'legend-good';
            const sel = document.createElement('select'); sel.id = 'legend-good';
            GOODS.forEach((gname, i) => sel.append(new Option(gname, String(i), false, i === this.good)));
            sel.addEventListener('change', () => { this.good = +sel.value; this.request(); this.renderLegend(); });
            head.append(lab, sel);
        }
        if (this.mode === 'control') {
            const lab = document.createElement('label'); lab.textContent = 'Show '; lab.htmlFor = 'legend-control';
            const sel = document.createElement('select'); sel.id = 'legend-control';
            sel.append(new Option('control', 'control', false, this.controlKind === 'control'), new Option('compliance', 'compliance', false, this.controlKind === 'compliance'));
            sel.addEventListener('change', () => { this.controlKind = sel.value; this.info = null; this.request(); this.renderLegend(); });
            head.append(lab, sel);
        }
        frag.append(head);
        const list = document.createElement('ul'); list.className = 'legend-list';
        for (const it of items) {
            const li = document.createElement('li');
            const c = document.createElement('canvas'); const cw = 26, ch = 16;
            c.width = cw * this.dpr; c.height = ch * this.dpr; c.style.width = cw + 'px'; c.style.height = ch + 'px';
            c.setAttribute('aria-hidden', 'true');
            const g = c.getContext('2d'), W = c.width, H = c.height, dpr = this.dpr;
            g.fillStyle = this.theme.paper; g.fillRect(0, 0, W, H);
            const fillWith = (canvas) => { g.fillStyle = g.createPattern(canvas, 'repeat'); g.fillRect(0, 0, W, H); };
            if (it.kind === 'hatch') fillWith(P.hatchCanvas(it.i));
            else if (it.kind === 'density') fillWith(P.densCanvas(it.l));
            else if (it.kind === 'terrain') { const tp = TERRAIN_PAT[it.t]; fillWith(P.customCanvas('t' + it.t, tp.cell, tp.f)); }
            else if (it.kind === 'atwar') fillWith(P.customCanvas('atwar', 12, (x, y) => md(x + y, 12) === 0));
            else if (it.kind === 'line') { g.strokeStyle = this.theme.ink; g.lineWidth = 2 * dpr; g.beginPath(); g.moveTo(2 * dpr, H * 0.7); g.lineTo(W - 2 * dpr, H * 0.3); g.stroke(); }
            else if (it.kind === 'mark' || it.kind === 'army') {
                g.fillStyle = this.theme.ink; g.font = `bold ${Math.round(10 * dpr)}px ${this.theme.font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillText(it.kind === 'army' ? '1.2k' : it.text, W / 2, H / 2 + dpr * 0.5);
            }
            g.strokeStyle = this.theme.ink; g.lineWidth = Math.max(1, Math.round(dpr)); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
            const span = document.createElement('span'); span.textContent = it.label;
            li.append(c, span);
            if (it.kind === 'none') li.replaceChildren(span);
            list.append(li);
        }
        frag.append(list);
        el.replaceChildren(frag);
    }
}

export { HATCHES, DENSITY_LEVELS };
