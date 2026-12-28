// scripts/metrics-chart.js — Toasterbench's charts in the history post (blog/this-blog-used-to-look-different.html).
//
// One drawing for both places: build/metrics/chart.mjs runs draw() at build time for the charts a
// page opens with, and in the page this script draws them again whenever their time is zoomed.
// The data is the page's own (<script type="application/json" id="mx-data">), its dates already
// written on the site's calendar, so nothing here reads the browser's.
//
// Zooming: in the colour modes, pinch a chart (a touch screen or a trackpad), or scroll with Ctrl
// held, to zoom its time around the fingers or the pointer; scroll sideways, or drag with one
// finger while zoomed, to move along it. Both charts keep the same span. In e-ink nothing follows a
// gesture (no motion): two buttons, Whole history and Version 7 only, show there instead (the
// page's CSS, as the proportional-hours figures' step buttons), and change the charts at once.
(function (root) {
    'use strict';
    const ROW = 13, LINES = 5; // the notes' lines, under the axis
    const H = 316, L = 56, R = 72, T = 30, B = 16 + LINES * ROW + 40;
    const DAY = 864e5;
    const r1 = (n) => Math.round(n * 10) / 10;
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const fmt = (v, unit) => (unit === 's' ? `${v.toFixed(1)} s` : `${thousands(v)} KB`);
    // A round step (1, 2, 2.5 or 5 × a power of ten), at most four intervals: every tick a round number.
    const axis = (top) => {
        const raw = Math.max(top, 1e-6) / 4, p = 10 ** Math.floor(Math.log10(raw));
        const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= raw);
        const n = Math.ceil(top / step);
        return { max: n * step, ticks: n, step };
    };
    const tick = (v, step) => (step < 1 ? v.toFixed(1) : thousands(v));

    // data: { rows: [{ t, sha, v, day, date, year, s: [article, home], kb: [article, home] }], years: [{ t, name }],
    //         notes: [{ sha, text }], series: [name, name] }
    // chart: { id, key: 's' | 'kb', unit, title }; range: [from, to] in ms; W: the width to draw at,
    // in the page the chart's own width in pixels, so its words stay their size on a phone.
    function draw(data, chart, range, W = 640) {
        const [a, b] = range;
        const span = Math.max(b - a, 1);
        const x = (t) => L + (t - a) / span * (W - L - R);
        const rows = data.rows;
        const seen = rows.filter((r) => r.t >= a - 1 && r.t <= b + 1);
        const val = (r, i) => r[chart.key][i];
        const near = rows.filter((r, i) => (r.t >= a && r.t <= b) || (rows[i + 1] && rows[i + 1].t >= a && r.t < a) || (rows[i - 1] && rows[i - 1].t <= b && r.t > b));
        const vals = (seen.length ? seen : near).flatMap((r) => [val(r, 0), val(r, 1)]).filter((v) => v != null);
        const { max, ticks, step } = axis((vals.length ? Math.max(...vals) : 1) * 1.05);
        const y = (v) => T + (1 - v / max) * (H - T - B);
        const base = r1(y(0));
        const clip = `${chart.id}-clip`;
        let o = `<defs><clipPath id="${clip}"><rect x="${L}" y="${T - 8}" width="${W - L - R}" height="${r1(base - T + 14)}"/></clipPath></defs>`;
        for (let i = 0; i <= ticks; i++) {
            const v = step * i, yy = r1(y(v));
            o += `<line class="tl-st" x1="${L - 5}" y1="${yy}" x2="${L}" y2="${yy}"/><text class="tl-t" x="${L - 8}" y="${yy + 4}" text-anchor="end">${tick(v, step)}</text>`;
        }
        o += `<line class="tl-st" x1="${L}" y1="${base}" x2="${W - R}" y2="${base}"/><line class="tl-st" x1="${L}" y1="${T - 8}" x2="${L}" y2="${base}"/>`;
        o += `<text class="tl-t" x="${L - 8}" y="${T - 14}" text-anchor="end">${chart.unit}</text>`;
        // Each version's start, numbered just above the plot.
        for (const r of seen) {
            if (!r.v) continue;
            const xx = r1(x(r.t));
            o += `<line class="tl-st tl-thin" x1="${xx}" y1="${T - 8}" x2="${xx}" y2="${base}"/><text class="tl-t tl-small" x="${xx}" y="${T - 12}" text-anchor="middle">${r.v}</text>`;
        }
        // The notes, what changed, in up to five lines under the axis, each hung from it by a short
        // tick at its day. No note overlaps another, sits across a tick coming down to a line
        // below, or hangs its own tick across a note above; a note with no room waits for a
        // closer zoom.
        const cand = data.notes.map((n) => ({ n, r: seen.find((s) => s.sha === n.sha) })).filter((p) => p.r).map(({ n, r }) => {
            const px = x(r.t), w = n.text.length * 5.9 + 6, right = px + w <= W - 4;
            return { n, r, px, right, x0: right ? px - 2 : px - w, x1: right ? px + w : px + 2 };
        });
        const ok = (p, k, q) => (q.line === k ? p.x1 < q.x0 || p.x0 > q.x1 : true)
            && !(q.line > k && q.px >= p.x0 && q.px <= p.x1)
            && !(q.line < k && p.px >= q.x0 && p.px <= q.x1);
        // Every way to give the notes lines (or leave one out), keeping the one that shows the most
        // notes and then keeps them nearest the axis: a handful of notes, so it's quick.
        let best = { shown: -1, cost: Infinity, lines: [] };
        const pick = [];
        (function search(i, shown, cost) {
            if (shown + cand.length - i < best.shown) return;
            if (i === cand.length) { if (shown > best.shown || (shown === best.shown && cost < best.cost)) best = { shown, cost, lines: pick.slice() }; return; }
            const placedNow = cand.slice(0, i).map((q, j) => ({ ...q, line: pick[j] })).filter((q) => q.line >= 0);
            for (let k = 0; k < LINES; k++) {
                if (placedNow.every((q) => ok(cand[i], k, q))) { pick[i] = k; search(i + 1, shown + 1, cost + k); }
            }
            pick[i] = -1; search(i + 1, shown, cost);
        })(0, 0, 0);
        let used = 0;
        cand.forEach((c, i) => {
            const line = best.lines[i];
            if (line == null || line < 0) return;
            used = Math.max(used, line + 1);
            const { n, px, right } = c;
            const ly = base + 16 + line * ROW;
            o += `<line class="tl-st tl-lead" x1="${r1(px)}" y1="${base}" x2="${r1(px)}" y2="${ly - 3}"/>`;
            o += `<text class="tl-t tl-small tl-note" x="${r1(right ? px + 3 : px - 3)}" y="${ly}" text-anchor="${right ? 'start' : 'end'}">${esc(n.text)}</text>`;
        });
        const dy = base + 20 + used * ROW + (used ? 6 : 0);
        // Under the notes: over a year and more, each new year where it starts; closer in, days.
        const yrs = data.years.filter((yr) => yr.t > a && yr.t < b && x(yr.t) > L + 16 && x(yr.t) < W - R - 16);
        if (span > 400 * DAY && yrs.length) {
            for (const yr of yrs) {
                const xx = r1(x(yr.t));
                o += `<line class="tl-st" x1="${xx}" y1="${base}" x2="${xx}" y2="${base + 5}"/><text class="tl-t" x="${xx}" y="${dy}" text-anchor="middle">${esc(yr.name)}</text>`;
            }
        } else if (seen.length) {
            const marks = [seen[0], seen[Math.floor(seen.length / 2)], seen.at(-1)].filter((r, i, all) => all.indexOf(r) === i);
            marks.forEach((r, i) => {
                const anchor = marks.length === 1 ? 'middle' : i === 0 ? 'start' : i === marks.length - 1 ? 'end' : 'middle';
                o += `<text class="tl-t" x="${r1(x(r.t))}" y="${dy}" text-anchor="${anchor}">${esc(r.day)}</text>`;
            });
            o += `<text class="tl-t" x="${W - R}" y="${dy + 16}" text-anchor="end">${esc(seen.at(-1).year)}</text>`;
        }
        // The lines, clipped to the plot so a zoomed chart runs to its edges; a page not yet
        // written leaves a gap: its line starts where the page does.
        const ends = [];
        let lines2 = '', dots = '';
        data.series.forEach((name, i) => {
            const pts = near.map((r) => (val(r, i) == null ? null : [r1(x(r.t)), r1(y(val(r, i))), r]));
            const runs = [[]];
            for (const p of pts) if (p) runs.at(-1).push(p); else if (runs.at(-1).length) runs.push([]);
            for (const run of runs) if (run.length) lines2 += `<polyline class="tl-line${i ? ' tl-dash' : ''}" points="${run.map((p) => p[0] + ',' + p[1]).join(' ')}"/>`;
            const shown = pts.filter((p) => p && p[2].t >= a - 1 && p[2].t <= b + 1);
            const rad = span > 400 * DAY ? 3 : 4;
            for (const p of shown) dots += `<circle class="${i ? 'tl-pt-open' : 'tl-pt'}" cx="${p[0]}" cy="${p[1]}" r="${rad}"/>`;
            if (shown.length) ends.push({ i, x: shown.at(-1)[0], y: shown.at(-1)[1], v: val(shown.at(-1)[2], i) });
        });
        o += `<g clip-path="url(#${clip})">${lines2}</g>${dots}`;
        // Each line's last value at its end, spread apart where they crowd, a leader to each.
        ends.sort((p, q) => p.y - q.y);
        ends.forEach((e, k) => { e.ly = Math.max(e.y + 4, k ? ends[k - 1].ly + 16 : -Infinity); });
        const over = ends.length ? ends.at(-1).ly - (base + 2) : 0;
        if (over > 0) ends.forEach((e) => { e.ly -= over; });
        for (const e of ends) {
            const lx = Math.max(e.x, W - R) + 14;
            o += `<line class="tl-st tl-lead" x1="${r1(e.x + 6)}" y1="${e.y}" x2="${r1(lx - 3)}" y2="${r1(e.ly - 4)}"/>`;
            o += `<text class="tl-t tl-small" x="${r1(lx)}" y="${r1(e.ly)}">${fmt(e.v, chart.unit)}</text>`;
        }
        // A hover target for each day, its numbers in the site's tooltip.
        seen.forEach((r, i) => {
            const p = i ? (x(seen[i - 1].t) + x(r.t)) / 2 : Math.max(L, x(r.t) - 20);
            const q = i < seen.length - 1 ? (x(r.t) + x(seen[i + 1].t)) / 2 : Math.min(W - R + 8, x(r.t) + 20);
            const tip = `${r.date} · ${r.sha}${r.v ? ` · Version ${r.v}` : ''}\n${data.series.map((name, k) => `${name}: ${val(r, k) == null ? 'not written yet' : fmt(val(r, k), chart.unit)}`).join('\n')}`;
            o += `<rect class="tl-hit" x="${r1(p)}" y="${T - 8}" width="${r1(Math.max(q - p, 1))}" height="${r1(base - T + 8)}"><title>${esc(tip)}</title></rect>`;
        });
        const desc = seen.map((r) => `${r.date}: ${data.series.map((name, k) => (val(r, k) == null ? '' : `${name} ${fmt(val(r, k), chart.unit)}`)).filter(Boolean).join(', ')}`).join('. ');
        return `<svg class="tl-fig" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${chart.id}-t ${chart.id}-d"><title id="${chart.id}-t">${esc(chart.title)}</title><desc id="${chart.id}-d">${esc(desc)}.</desc>${o}</svg>`;
    }

    root.pbMetricsChart = { draw };
    if (typeof document === 'undefined') return;

    function enhance() {
        const box = document.getElementById('mx-zoom');
        const src = document.getElementById('mx-data');
        if (!box || !src || box.dataset.ready) return;
        box.dataset.ready = '1';
        const group = box.querySelector('.mx-buttons');
        if (group) group.hidden = false;
        const hint = document.querySelector('.mx-hint');
        if (hint) hint.hidden = false;
        const data = JSON.parse(src.textContent);
        const charts = [...box.querySelectorAll('.mx-chart')].map((el) => ({ el, chart: JSON.parse(el.dataset.chart) }));
        const full = [data.rows[0].t, data.rows.at(-1).t];
        const v7 = [data.v7, full[1]];
        const MIN = 2 * DAY;
        let range = full.slice();
        const buttons = [...box.querySelectorAll('[data-range]')];
        const same = (p, q) => Math.abs(p[0] - q[0]) < DAY / 2 && Math.abs(p[1] - q[1]) < DAY / 2;
        // Each chart is drawn at its own width (300 to 640 pixels), one unit to a pixel.
        const widthOf = (el) => Math.max(300, Math.min(640, Math.round(el.clientWidth || 640)));
        const set = (from, to) => {
            const s = Math.min(Math.max(to - from, MIN), full[1] - full[0]);
            const p = Math.max(full[0], Math.min(from, full[1] - s));
            range = [p, p + s];
            for (const { el, chart } of charts) el.innerHTML = draw(data, chart, range, widthOf(el));
            for (const btn of buttons) {
                const on = same(range, btn.dataset.range === 'v7' ? v7 : full);
                btn.classList.toggle('active', on);
                btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            }
            box.dataset.from = String(Math.round(range[0]));
            box.dataset.to = String(Math.round(range[1]));
        };
        for (const btn of buttons) btn.addEventListener('click', () => { const r = btn.dataset.range === 'v7' ? v7 : full; set(r[0], r[1]); });
        if (window.ResizeObserver) {
            let last = charts.map(({ el }) => widthOf(el)).join();
            new ResizeObserver(() => { const now = charts.map(({ el }) => widthOf(el)).join(); if (now !== last) { last = now; set(range[0], range[1]); } }).observe(box);
        }

        const still = () => document.documentElement.classList.contains('eink-mode');
        // A point on the screen in the chart's own units, and the time per unit across its plot.
        const geom = (el) => {
            const svg = el.querySelector('svg'), rect = svg.getBoundingClientRect(), w = svg.viewBox.baseVal.width;
            return { u: (cx) => (cx - rect.left) * w / rect.width, plot: w - L - R, w };
        };
        const zoom = (el, clientX, factor) => {
            const g = geom(el), s = range[1] - range[0];
            const t = range[0] + (Math.min(Math.max(g.u(clientX), L), g.w - R) - L) / g.plot * s;
            const ns = Math.min(Math.max(s * factor, MIN), full[1] - full[0]);
            const from = t - (t - range[0]) * ns / s;
            set(from, from + ns);
        };
        const pan = (el, dx) => {
            const g = geom(el), dt = (g.u(dx) - g.u(0)) / g.plot * (range[1] - range[0]);
            set(range[0] + dt, range[1] + dt);
        };
        const zoomed = () => range[1] - range[0] < full[1] - full[0] - DAY;
        for (const { el } of charts) {
            // Ctrl and the wheel, or a trackpad's pinch (which browsers send as one), zoom; scrolling
            // sideways moves along. Plain scrolling still scrolls the article.
            el.addEventListener('wheel', (e) => {
                if (still()) return;
                if (e.ctrlKey) { e.preventDefault(); zoom(el, e.clientX, Math.exp(e.deltaY * 0.004)); }
                else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
                    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                    if (zoomed()) { e.preventDefault(); pan(el, d); }
                }
            }, { passive: false });
            // Fingers: two pinch, one drags along a zoomed chart. Up and down still scroll the page.
            // Touch events, not pointer events: fingers never land together, and once the first has
            // started the page scrolling the browser cancels its pointer, so a pinch never began. Touch
            // events keep coming, and the second finger's moves stop the scroll. But a scroll, once
            // begun, lets a move through only five times a second, so a lone finger's first little
            // drift (under 24 px, in its first 200 ms) is kept from the page: the second has time to land.
            let start = null, first = null;
            const xsOf = (e) => [...e.touches].sort((a, b) => a.identifier - b.identifier).slice(0, 2).map((t) => t.clientX);
            const begin = (e) => { start = e.touches.length ? { range: range.slice(), xs: xsOf(e), ids: [...e.touches].map((t) => t.identifier).sort().join() } : null; };
            // Each zoom draws the chart anew, taking away the line or dot a finger came down on, and
            // its touch's events keep going there, out of the page, so they're heard there.
            const held = new Set();
            const follow = (t) => {
                if (held.has(t)) return;
                held.add(t);
                t.addEventListener('touchmove', move, { passive: false });
                t.addEventListener('touchend', end);
                t.addEventListener('touchcancel', end);
            };
            const end = (e) => {
                begin(e);
                if (e.touches.length) return;
                for (const t of held) { t.removeEventListener('touchmove', move); t.removeEventListener('touchend', end); t.removeEventListener('touchcancel', end); }
                held.clear();
            };
            el.addEventListener('touchstart', (e) => {
                if (still()) return;
                follow(e.target);
                begin(e);
                first = e.touches.length === 1 ? { y: e.touches[0].clientY, t: e.timeStamp } : null;
            }, { passive: false });
            function move(e) {
                if (!start || still()) return; // fingers on two things the chart drew hear a move each: the same sum twice
                if ([...e.touches].map((t) => t.identifier).sort().join() !== start.ids) begin(e);
                const xs = xsOf(e);
                if (xs.length === 1 && first && e.cancelable) {
                    if (Math.abs(e.touches[0].clientY - first.y) < 24 && e.timeStamp - first.t < 200) e.preventDefault();
                    else first = null;
                }
                const g = geom(el), s0 = start.range[1] - start.range[0], per = s0 / g.plot;
                if (xs.length >= 2 && start.xs.length >= 2) {
                    if (e.cancelable) e.preventDefault();
                    const d0 = Math.max(Math.abs(start.xs[1] - start.xs[0]), 20), d1 = Math.max(Math.abs(xs[1] - xs[0]), 20);
                    const m0 = (start.xs[0] + start.xs[1]) / 2, m1 = (xs[0] + xs[1]) / 2;
                    const t = start.range[0] + (g.u(m0) - L) * per; // the time that was under the fingers' middle
                    const ns = Math.min(Math.max(s0 * d0 / d1, MIN), full[1] - full[0]);
                    const from = t - (g.u(m1) - L) / g.plot * ns; // stays under it
                    set(from, from + ns);
                } else if (xs.length === 1 && start.xs.length === 1 && start.range[1] - start.range[0] < full[1] - full[0] - DAY) {
                    const dt = (g.u(start.xs[0]) - g.u(xs[0])) * per;
                    set(start.range[0] + dt, start.range[1] + dt);
                }
            }
        }
        set(full[0], full[1]);
    }
    // The scoreboard at the top of the post (build/metrics/scoreboard.mjs): a version pressed shows its
    // kinds of file as bars under the pies; pressed again, or another, they go or change.
    function board() {
        const svg = document.querySelector('.tl-board');
        if (!svg || svg.dataset.ready) return;
        svg.dataset.ready = '1';
        const pies = [...svg.querySelectorAll('.tl-pie')];
        const hint = document.querySelector('.tl-board-hint');
        if (hint) hint.hidden = false;
        const press = (g) => {
            const open = g.getAttribute('aria-expanded') !== 'true';
            for (const o of pies) {
                const on = open && o === g;
                o.setAttribute('aria-expanded', String(on));
                const bars = document.getElementById(o.getAttribute('aria-controls'));
                if (bars) bars.toggleAttribute('hidden', !on); // an svg has no .hidden
            }
        };
        for (const g of pies) {
            g.addEventListener('click', () => press(g));
            g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(g); } });
        }
    }
    const ready = () => { enhance(); board(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
    else ready();
})(typeof window !== 'undefined' ? window : globalThis);
