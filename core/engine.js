/* Reads a design (designs/*.json) and does two things at once:
   draws a preview on a canvas, and lists every element with its exact place, for Photoshop.
   All lengths are in units: 1000 units = the width of the design. */
(function (root) {
'use strict';
const { compile } = root.PWExpr;
const HEB = /[\u0590-\u05FF]/, CJK = /[\u3000-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uFF01-\uFFEF]/, EM = 200, INK_DARK = '8,7,10';
let FONT = {}, SHAPES = {};
const css = id => `${EM}px "pw-${id}","pw-${FONT[id]?.he || 'heebo-medium'}","pw-${FONT[id]?.japanese || 'zen-kaku-gothic-medium'}","pw-heebo-medium",sans-serif`;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
let M; const cache = new Map();

/* fonts: the list from fonts.json, files: {id: base64 woff2}, shapes: {id: {letter: path}} */
async function init(fonts, files, shapes) {
  M = canvas(8, 8).getContext('2d'); const have = new Set(fonts.map(f => f.id));
  FONT = Object.fromEntries(fonts.map(f => [f.id, { ...f, he: f.hasHebrew ? f.id : (f.hebrew || []).find(h => have.has(h)) || 'heebo-medium' }])); SHAPES = { ...shapes }; await load(fonts.map(f => f.id).filter(id => files[id]), files);
}
/* the Japanese letters, which come after the start because there are thousands */
async function more(files, shapes) { await load(Object.keys(files), files); Object.assign(SHAPES, shapes); cache.clear(); }
async function load(ids, files) {
  await Promise.all(ids.map(async id => { const b = atob(files[id]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); document.fonts.add(await new FontFace('pw-' + id, u.buffer).load()); }));
}

/* ---------- measuring ---------- */
/* one line of text, in ems: ink edges, and where each letter starts */
function line(text, f, ls = 0) {
  const key = f + ls + '|' + text; if (cache.has(key)) return cache.get(key);
  const c = M; c.font = css(f); c.textBaseline = 'alphabetic'; c.textAlign = 'left'; const rtl = HEB.test(text); c.direction = rtl ? 'rtl' : 'ltr';
  const m = c.measureText(text); let out;
  if (!ls || text.length < 2 || rtl) out = { runs: [[text, 0]], rtl, l: -m.actualBoundingBoxLeft / EM, r: m.actualBoundingBoxRight / EM };
  else {
    const ch = [...text], runs = []; let x = 0, l = 1e9, r = -1e9;
    ch.forEach((a, i) => { const w = c.measureText(a), next = ch[i + 1]; runs.push([a, x / EM]); if (a.trim()) { l = Math.min(l, x - w.actualBoundingBoxLeft); r = Math.max(r, x + w.actualBoundingBoxRight); } x += (next ? c.measureText(a + next).width - c.measureText(next).width : w.width) + ls * EM; });
    out = { runs, rtl, l: l / EM, r: r / EM };
  }
  if (!text.trim()) out.l = out.r = 0; out.a = m.actualBoundingBoxAscent / EM; out.d = m.actualBoundingBoxDescent / EM; out.w = out.r - out.l;
  if (cache.size > 4000) cache.clear(); cache.set(key, out); return out;
}
/* the outline of a line of text, in ems, as one list of paths per letter */
function letters(text, f, ls = 0) {
  const c = M, out = []; c.font = css(f); c.textAlign = 'left'; c.direction = 'ltr'; const heb = HEB.test(text), ch = heb ? [...text].reverse() : [...text]; let x = 0;
  ch.forEach((a, i) => {
    const d = SHAPES[f]?.[a] ?? SHAPES[FONT[f]?.he]?.[a] ?? SHAPES[FONT[f]?.japanese]?.[a] ?? SHAPES['heebo-medium']?.[a] ?? SHAPES['noto-sans-jp-black']?.[a] ?? '', w = c.measureText(a).width / EM, next = ch[i + 1];
    out.push({ x, w, path: parse(d).map(s => [s[0], ...s.slice(1).map((v, j) => v / 1000 + (j % 2 ? 0 : x))]) });
    x += (next && !heb ? (c.measureText(a + next).width - c.measureText(next).width) / EM : w) + ls;
  }); return { letters: out, width: x - ls };
}
/* Gaps between two fonts are measured from ink to ink, but Photoshop adds tracking to each letter's own side space.
   This gives the tracking (in ems of the first part) that ends up at the wanted gap. */
function trackAfter(p, q, gap, rtl, ls) {
  const side = (o, right) => { const a = line(o.t, o.font); if (!right) return a.l; M.font = css(o.font); M.direction = a.rtl ? 'rtl' : 'ltr'; M.textAlign = 'left'; return M.measureText(o.t).width / EM - a.r; }, k = p.scale || 1;
  return (gap - side(q, rtl) * (q.scale || 1)) / k - side(p, !rtl) - (/\s$/.test(p.t) ? ls : 0);
}
const parse = d => (d.match(/[MLCQZ][^MLCQZ]*/g) || []).map(s => [s[0], ...s.slice(1).split(' ').filter(Boolean).map(Number)]);
const wordsOf = s => s.trim().split(/\s+/).filter(Boolean);
/* The places where a line may break: between words, and in Japanese between phrases, never before a comma, a small kana or a
   closing bracket. Gives [{t, sp}], sp being the space before it. */
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null, NOT_FIRST = /^[、。，．,.!?！？」』）】〉》〕…‥ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ・:;：；~〜]/, NOT_LAST = /[「『（【〈《〔]$/, TAIL = /^[ぁ-ゟ]{1,3}$/;
function units(s) {
  const out = []; for (const w of wordsOf(s)) { if (!CJK.test(w)) { out.push({ t: w, sp: ' ' }); continue; } let first = true, last = null;
    for (const t of SEG ? [...SEG.segment(w)].map(q => q.segment) : [...w]) { if (last && (NOT_FIRST.test(t) || NOT_LAST.test(last.t) || (SEG && TAIL.test(t) && last.t.length < 9 && !/[、。！？]$/.test(last.t)))) last.t += t; else out.push(last = { t, sp: first ? ' ' : '' }); first = false; } } return out;
}
const glue = u => u.map((q, i) => (i ? q.sp : '') + q.t).join(''), long = s => [...s].reduce((a, c) => a + (CJK.test(c) ? 1.9 : 1), 0);
/* splits a sentence into n lines of similar length */
function balance(text, n) {
  const w = units(text); n = Math.min(n, w.length); if (n < 2) return [glue(w)];
  const best = {}, len = (i, j) => long(glue(w.slice(i, j))), avg = len(0, w.length) / n;
  const go = (i, k) => { const id = i + ',' + k; if (best[id]) return best[id]; if (k === 1) return best[id] = [(len(i, w.length) - avg) ** 2, [glue(w.slice(i))]]; let b = [1e9, []]; for (let j = i + 1; j <= w.length - k + 1; j++) { const r = go(j, k - 1), s = r[0] + (len(i, j) - avg) ** 2; if (s < b[0]) b = [s, [glue(w.slice(i, j)), ...r[1]]]; } return best[id] = b; };
  return go(0, n)[1];
}
/* lines that grow from a short top to a long bottom */
function pyramid(s) {
  const u = units(s), w = u.map(q => q.t), wide = a => long(a), t = long(glue(u)), n = Math.max(2, Math.min(7, Math.round(Math.sqrt(t * .75)))), rows = []; let i = 0, sum = 0;
  for (let r = 1; r <= n && i < w.length; r++) { const goal = t * (r * r + r) / (n * n + n), cur = [w[i++]]; const from = i - 1; sum += wide(cur[0]) + 1; while (i < w.length && r < n && sum + wide(w[i]) * .6 < goal) sum += wide(w[i++]) + 1; if (r === n) i = w.length; rows.push(glue(u.slice(from, i))); }
  return rows;
}
const tiny = new WeakMap();
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
let noiseTile, speckTile;
function noise() {
  if (noiseTile) return noiseTile; const n = canvas(256, 256), c = n.getContext('2d'), d = c.createImageData(256, 256), r = seeded(77);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = (r() + r()) * 127; d.data[i + 3] = 255; } c.putImageData(d, 0, 0); return noiseTile = n;
}
function specks() {
  if (speckTile) return speckTile; const n = canvas(700, 700), c = n.getContext('2d'), r = seeded(5);
  for (let i = 0; i < 2600; i++) { const s = r() ** 9 * 5 + .35; c.globalAlpha = .4 + r() * .6; c.beginPath(); c.ellipse(r() * 700, r() * 700, s, s * (.4 + r()), r() * 3, 0, 7); c.fill(); } return speckTile = n;
}
/* five colours taken from the photo itself, dark to light */
const seen = new WeakMap();
function photoColors(p) {
  if (!p) return ['#2b2b2b', '#555555', '#888888', '#aaaaaa', '#dddddd']; if (seen.has(p)) return seen.get(p);
  const c = canvas(24, 24).getContext('2d', { willReadFrequently: true }); c.drawImage(p, 0, 0, 24, 24); const d = c.getImageData(0, 0, 24, 24).data, q = []; for (let i = 0; i < d.length; i += 4) q.push([d[i], d[i + 1], d[i + 2]]);
  const lum = a => a[0] * .3 + a[1] * .59 + a[2] * .11; q.sort((a, b) => lum(a) - lum(b));
  const out = [.08, .3, .52, .74, .95].map(t => { const m = q.slice(Math.max(0, t * 576 - 22 | 0), t * 576 + 22 | 0), w = m.map(a => 1 + (Math.max(...a) - Math.min(...a)) ** 1.5), W = w.reduce((a, b) => a + b); return '#' + [0, 1, 2].map(i => Math.round(m.reduce((a, b, j) => a + b[i] * w[j], 0) / W).toString(16).padStart(2, '0')).join(''); }); seen.set(p, out); return out;
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), rgba = (h, a) => `rgba(${rgb(h).join()},${a})`;
const light = h => { const [r, g, b] = rgb(h); return (r * .3 + g * .59 + b * .11) / 255 > .33 ? 1 : 0; };

/* ---------- paths: ['M',x,y] ['L',x,y] ['C',…] ['Z'] ---------- */
const cubic = (p, q, r) => ['C', p[0] + (q[0] - p[0]) * 2 / 3, p[1] + (q[1] - p[1]) * 2 / 3, r[0] + (q[0] - r[0]) * 2 / 3, r[1] + (q[1] - r[1]) * 2 / 3, r[0], r[1]];
function cubics(path) { let p = [0, 0]; return path.map(s => { const o = s[0] === 'Q' ? cubic(p, [s[1], s[2]], [s[3], s[4]]) : s; if (s.length > 2) p = s.slice(-2); return o; }); }
const K = .5522847;
const ellipse = (x, y, a, b) => [['M', x + a, y], ['C', x + a, y + b * K, x + a * K, y + b, x, y + b], ['C', x - a * K, y + b, x - a, y + b * K, x - a, y], ['C', x - a, y - b * K, x - a * K, y - b, x, y - b], ['C', x + a * K, y - b, x + a, y - b * K, x + a, y], ['Z']];
const rectangle = (x, y, w, h) => [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
const arch = (x, y, w, h) => { const r = w / 2; return [['M', x, y + h], ['L', x, y + r], ['C', x, y + r - r * K, x + r - r * K, y, x + r, y], ['C', x + r + r * K, y, x + w, y + r - r * K, x + w, y + r], ['L', x + w, y + h], ['Z']]; };
function smooth(pts) { const o = [['M', ...pts[0]]]; for (let i = 1; i < pts.length - 1; i++) o.push(['Q', ...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]); o.push(['L', ...pts.at(-1)]); return cubics(o); }
const map = (path, f) => path.map(s => { const o = [s[0]]; for (let i = 1; i < s.length; i += 2) o.push(...f(s[i], s[i + 1])); return o; });
/* cuts every line and curve into short pieces, so the shape can be bent */
function pieces(path, step) {
  const out = []; let p = [0, 0], start = p; const L = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const cut = (a, b, c, d) => { const n = Math.max(1, Math.ceil((Math.abs(d[0] - a[0]) + Math.abs(b[0] - a[0]) / 2) / step)); for (let i = 0; i < n; i++) { const t = 1 / (n - i), ab = L(a, b, t), bc = L(b, c, t), cd = L(c, d, t), x = L(ab, bc, t), y = L(bc, cd, t), z = L(x, y, t); out.push(['C', ...ab, ...x, ...z]); a = z; b = y; c = cd; } };
  const straight = (a, b) => { if (Math.abs(a[0] - b[0]) < 1e-6) out.push(['L', ...b]); else cut(a, L(a, b, 1 / 3), L(a, b, 2 / 3), b); };
  for (const s of cubics(path)) { if (s[0] === 'M') { out.push(s); p = start = [s[1], s[2]]; } else if (s[0] === 'Z') { if (Math.hypot(p[0] - start[0], p[1] - start[1]) > 1e-6) straight(p, start); out.push(s); p = start; } else if (s[0] === 'L') { straight(p, [s[1], s[2]]); p = [s[1], s[2]]; } else { cut(p, [s[1], s[2]], [s[3], s[4]], [s[5], s[6]]); p = [s[5], s[6]]; } }
  return out;
}

/* ---------- the drawing ---------- */
const ANCHOR = { top: 0, middle: .5, bottom: 1 };
class Page {
  /* st: {photo, ratio, words, colors, adjust, effects, shadows, area:{x,y,w}} ratio = height / width of the photo; area = part of the photo for the words, as shares of its width and height */
  constructor(design, st) {
    this.design = design; this.st = st; this.boxes = {}; this.refs = {}; this.out = []; this.colors = st.colors; this.layers = design.layers.map(l => this.adjusted(l)); this.byId = Object.fromEntries(this.layers.map(l => [l.id, l])); this.vars = new Map((design.vars || []).map(([k, v]) => [k, compile(v)])); this.loop = null; this.env = n => this.look(n);
    this.photoLayer = this.byId.photo; const r = st.ratio;
    if (this.photoLayer?.frame) { this.H = this.solve(r); this.full = [0, 0, 1000, this.H]; this.framed = true; }
    else { const a = st.area || { x: 0, y: 0, w: 1, h: 1 }; this.H = 1000 * r * a.h / a.w; this.full = [-1000 * a.x / a.w, -this.H * a.y / a.h, 1000 / a.w, this.H / a.h]; }
    this.frame = this.framed ? this.nums(this.photoLayer.frame) : this.full;
  }
  /* framed designs: the paper grows around the photo, so the photo is never cut or shrunk */
  solve(r) { let a = 300, b = 6000; for (let i = 0; i < 60; i++) { this.H = (a + b) / 2; const [, , w, h] = this.nums(this.photoLayer.frame); if (h / w < r) a = this.H; else b = this.H; } return this.H; }
  adjusted(l) {
    const a = this.st.adjust?.[l.id], m = this.st.lift?.[l.id]; if (!a && !m) return l; const o = { ...l }; if (m) for (const k of l.type === 'warp' ? ['top', 'bottom'] : ['y']) o[k] = `(${l[k]})+${m}`; if (!a) return o; for (const [k, v] of Object.entries(a)) if (!['size', 'dx', 'dy'].includes(k) && v != null) o[k] = v; return o; }
  look(n) {
    const v = this.loop?.[n]; if (v !== undefined) return v; if (this.vars.has(n)) return this.vars.get(n)(this.env);
    if (n === 'H') return this.H; if (n === 'pi') return Math.PI; const m = this.H > 1500 ? 150 : Math.min(62, this.H * .07); if (n === 'top') return m; if (n === 'bottom') return this.H - m;
    const [id, p] = n.split('.'); if (id === 'subject') return this.subject()[p]; if (p === 'light') return light(this.color(id)); const l = this.byId[id]; if (!l) throw Error('Unknown name ' + n);
    if (p === 'none') return this.text(l) ? 0 : 1; if (p === 'words') return wordsOf(this.text(l)).length; if (p === 'breaks') return this.text(l).includes('\n') ? 1 : 0; if (p === 'rtl') return HEB.test(this.text(l)) ? 1 : 0; if (p === 'unit') return line(this.text(l).replace(/\s+/g, ' '), l.font, l.tracking).w;
    const b = this.refs[id]; if (!b) throw Error(n + ' is used before it is drawn'); return b[p] ?? 0;
  }
  /* where the person or thing is, in design units; horizon: how far down the sky reaches, when the sky was looked for */
  subject() {
    if (this.who) return this.who; const s = this.st.subject, f = this.frame; if (s) { const t = cover(s, this.st.ratio), cols = new Array(t.w).fill(0), rows = new Array(t.h).fill(0), first = new Array(t.w).fill(t.h); let all = 0; for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) if (t.d[(y * t.w + x) * 4 + 3] > 127) { cols[x]++; rows[y]++; all++; if (first[x] > y) first[x] = y; }
      const edge = (a, min) => [a.findIndex(v => v >= min), a.findLastIndex(v => v >= min) + 1]; if (all > t.w * t.h * .004) { const [x0, x1] = edge(cols, Math.max(2, t.h * .015)), [y0, y1] = edge(rows, 2); first.sort((a, b) => a - b); if (x0 >= 0 && y0 >= 0) return this.who = { on: 1, x: f[0] + x0 / t.w * f[2], y: f[1] + y0 / t.h * f[3], w: (x1 - x0) / t.w * f[2], h: (y1 - y0) / t.h * f[3], horizon: f[1] + first[t.w >> 1] / t.h * f[3] }; } }
    return this.who = { on: 0, x: 310, y: this.H * .3, w: 380, h: this.H * .6, horizon: this.H * .55 };
  }
  num(v, d = 0) { return v == null ? d : typeof v === 'number' ? v : compile(v)(this.env); }
  nums(a) { return a.map(v => this.num(v)); }
  color(c) { return c && c[0] === '#' ? c : this.colors[c] || this.colors.main; }
  text(l) {
    let s = l.text ?? this.st.words[l.field] ?? ''; s = s.replace(/\r/g, ''); if (l.take) { const i = s.indexOf('\n'); s = l.take === 'label' ? (i < 0 ? '' : s.slice(0, i)) : i < 0 ? s : s.slice(i + 1).replace(/\n/g, ' '); }
    s = s.trim(); if (/barcode/.test(l.font)) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return l.case === 'upper' ? s.toUpperCase() : l.case === 'lower' ? s.toLowerCase() : s;
  }
  move(l) { const a = this.st.adjust?.[l.id] || {}; return { x: a.dx || 0, y: a.dy || 0, s: a.size || 1 }; }
  /* remembers what the finger can touch, and gives the final place */
  place(l, b, rot = 0) {
    const o = this.move(l), w = b.w * o.s, h = b.h * o.s, cx = b.x + b.w / 2 + o.x, cy = b.y + b.h / 2 + o.y, a = rot * Math.PI / 180, W = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)), H = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)), q = { x: cx - W / 2, y: cy - H / 2, w: W, h: H }, p = this.boxes[l.id];
    if (p) { const r = Math.max(p.x + p.w, q.x + q.w), d = Math.max(p.y + p.h, q.y + q.h); q.x = Math.min(p.x, q.x); q.y = Math.min(p.y, q.y); q.w = r - q.x; q.h = d - q.y; } this.boxes[l.id] = q;
    return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy, s: o.s };
  }
  base(l) { const e = { id: l.id, name: l.name }; if (l.group) e.group = l.group; if (l.opacity != null) e.opacity = l.opacity; return e; }
  /* light difference between a color and the part of the photo under a box; the weakest quarter counts */
  under(b, hex) {
    const p = this.st.photo; if (!p) return 1; let t = tiny.get(p); if (!t) { const c = canvas(80, Math.max(1, 80 * this.st.ratio)), q = c.getContext('2d', { willReadFrequently: true }); q.drawImage(p, 0, 0, c.width, c.height); t = { w: c.width, h: c.height, d: q.getImageData(0, 0, c.width, c.height).data }; tiny.set(p, t); }
    const f = this.frame, X = v => Math.min(t.w - 1, Math.max(0, (v - f[0]) / f[2] * t.w | 0)), Y = v => Math.min(t.h - 1, Math.max(0, (v - f[1]) / f[3] * t.h | 0)), m = tone(rgb(hex)), all = []; for (let y = Y(b.y); y <= Y(b.y + b.h); y++) for (let x = X(b.x); x <= X(b.x + b.w); x++) { const i = (y * t.w + x) * 4; all.push(Math.abs(tone([t.d[i], t.d[i + 1], t.d[i + 2]]) - m)); } all.sort((a, b) => a - b); return all[all.length * .25 | 0];
  }
  readable(l, color) { return this.st.adjust?.[l.id]?.color ? color : this.st.swap?.[l.id] || color; }
  style(l) {
    const e = { color: this.readable(l, this.color(l.color)) }; if (l.outline) { e.outline = l.outline; e.outlineColor = l.outlineColor ? this.color(l.outlineColor) : e.color; } if (l.outlineOnly) e.outlineOnly = true; if (l.punch) { e.punch = true; e.tint = l.tint || 0; } if (l.wear) e.wear = l.wear;
    if (l.shadow && (this.st.shadows || this.st.adjust?.[l.id]?.shadow != null)) { e.shadow = l.shadow; e.shadowBlur = l.shadowBlur || 26; } return e;
  }
  add(e) {
    if (e.rows) { let x = 1e9, y = 1e9, r = -1e9, d = -1e9; for (const q of e.rows) { const z = e.size * (q.k || 1); if (!q.a.w) continue; x = Math.min(x, q.x + q.a.l * z); r = Math.max(r, q.x + q.a.r * z); y = Math.min(y, q.y - q.a.a * z * e.stretch); d = Math.max(d, q.y + q.a.d * z * e.stretch); } e.ink = { x: e.box.x + x, y: e.box.y + y, w: r - x, h: d - y }; }
    this.out.push(e);
  }

  /* text in straight lines */
  textLayer(l, own) {
    let s = own ?? this.text(l); const none = { x: this.num(l.x), y: this.num(l.y), w: 0, h: 0, base: this.num(l.y), size: 0 }; if (!s) return none;
    const n = Math.round(this.num(l.lines)); let lines = s.split('\n').map(a => a.trim()); if (n === 1) lines = [lines.join(' ')]; else if (n > 1 && lines.length === 1) lines = balance(s, n);
    const L = lines.map(t => line(t, l.font, l.tracking)), sy = l.stretch || 1, lh = (l.leading || 1) * sy, wide = Math.max(...L.map(a => a.w), .001), asc = L[0].a * sy, last = L.at(-1), tall = asc + (L.length - 1) * lh + last.d * sy;
    let size = l.fitWidth ? this.num(l.fitWidth) / wide : this.num(l.size); if (l.maxWidth) size = Math.min(size, this.num(l.maxWidth) / wide); if (l.maxHeight) size = Math.min(size, this.num(l.maxHeight) / tall);
    const w = wide * size, h = tall * size, x = this.num(l.x) - w * l.anchorX, y = l.anchorY === 'baseline' ? this.num(l.y) - (h - last.d * sy * size) : this.num(l.y) - h * ANCHOR[l.anchorY || 'top'], b = { x, y, w, h, size, base: y + h - last.d * sy * size };
    if (l.dry) return b; const p = this.place(l, b, l.rotation), align = l.align ?? l.anchorX;
    this.add({ kind: 'text', ...this.base(l), ...this.style(l), lines, font: l.font, size: size * p.s, tracking: l.tracking || 0, leading: l.leading || 1, stretch: sy, skew: l.skew, align, box: { x: p.x, y: p.y, w: p.w, h: p.h }, rotation: l.rotation || 0, ascent: asc,
      rows: L.map((a, i) => ({ a, x: (w - a.w * size) * align * p.s - a.l * size * p.s, y: (asc + i * lh) * size * p.s })) });
    return b;
  }
  /* lines that follow the outline of the person or thing, like a magazine; side: the edge of the column that stays straight */
  wrapAround(l, s, x, w, y, size) {
    const t = this.st.subject && cover(this.st.subject, this.st.ratio), f = this.frame, lh = (l.leading || 1.3) * size, right = (l.align ?? 0) > .5, words = s.split('\n').flatMap(t => units(t).map((q, i) => ({ ...q, first: !i }))), out = [], gap = l.gap || 18; let i = 0;
    const room = n => { if (!t) return w; const a = Math.max(0, (y + n * lh - size * .2 - f[1]) / f[3] * t.h | 0), b = Math.min(t.h - 1, (y + n * lh + size - f[1]) / f[3] * t.h | 0); let m = w; for (let r = a; r <= b; r++) for (let u = 0; u < w; u += 4) { const X = right ? x + w - u : x + u, c = (X - f[0]) / f[2] * t.w | 0; if (c >= 0 && c < t.w && t.d[(r * t.w + c) * 4 + 3] > 110) { m = Math.min(m, u - gap); break; } } return m < w * .3 ? 0 : m; };
    for (let n = 0; i < words.length && n < 60; n++) { const m = room(n); let cur = ''; const add = () => (cur ? cur + words[i].sp : '') + words[i].t; while (i < words.length && !(cur && words[i].first) && line(add(), l.font, l.tracking).w * size <= m) { cur = add(); i++; } if (!cur && m >= w * .98) cur = words[i++].t; out.push(cur); } return out;
  }
  wrap(s, f, w, ls) { const out = []; for (const para of s.split('\n')) { let cur = ''; for (const q of units(para)) { const t = cur ? cur + q.sp + q.t : q.t; if (cur && line(t, f, ls).w > w) { out.push(cur); cur = q.t; } else cur = t; } out.push(cur); } return out; }
  /* small print in a column */
  paragraphLayer(l) {
    const s = this.text(l), x = this.num(l.x), w = this.num(l.width), y = this.num(l.y); let size = this.num(l.size); if (!s) return { x, y, w, h: 0 };
    if (l.around && l.until) for (const q of [l, ...(l.same || []).map(i => this.byId[i])]) { const t = this.text(q), X = this.num(q.x), W = this.num(q.width), end = this.num(l.until), least = this.num(l.size) * .76; while (t && size > least && y + this.wrapAround(q, t, X, W, y, size).length * l.leading * size > end) size *= .96; } // smaller letters before the words run past the end, the same in both columns
    const lines = l.around ? this.wrapAround(l, s, x, w, y, size) : this.wrap(s, l.font, w / size, l.tracking), lh = (l.leading || 1.3) * size, h = (lines.length - 1) * lh + size * .75, b = { x, y: y - h * ANCHOR[l.anchorY || 'top'], w, h, size }, p = this.place(l, b, l.rotation), rows = [];
    lines.forEach((t, i) => { const yy = (size * .75 + i * lh) * p.s, ws = t.split(/\s+/), rtl = HEB.test(t), z = size * p.s;
      if (l.justify && ws.length > 1 && (i < lines.length - 1 || l.justify === 'all')) { const m = ws.map(q => line(q, l.font, l.tracking)), gap = (p.w - m.reduce((a, q) => a + q.w * z, 0)) / (ws.length - 1); let at = rtl ? p.w : 0; m.forEach(a => { if (rtl) at -= a.w * z; rows.push({ a, x: at - a.l * z, y: yy }); at += rtl ? -gap : a.w * z + gap; }); }
      else { const a = line(t, l.font, l.tracking), al = l.align ?? (rtl ? 1 : 0); rows.push({ a, x: (p.w - a.w * z) * al - a.l * z, y: yy }); } });
    this.add({ kind: 'text', ...this.base(l), ...this.style(l), lines, font: l.font, size: size * p.s, tracking: l.tracking || 0, leading: l.leading || 1.3, stretch: 1, align: l.align ?? (HEB.test(s) ? 1 : 0), justify: l.justify, column: true, ascent: .75, box: { x: p.x, y: p.y, w: p.w, h: p.h }, rotation: l.rotation || 0, rows }); return b;
  }
  /* one word made of different letters */
  mixedLayer(l) {
    const s = this.text(l).replace(/\s+/g, ' '), heb = HEB.test(s), P = l.parts, none = { x: this.num(l.x), y: this.num(l.y), w: 0, h: 0, base: this.num(l.y) }; if (!s) return none; let parts;
    if (l.split === 'at-space-or-share') { const sp = s.indexOf(' '), i = sp > 0 ? sp : Math.max(1, Math.round(s.length * l.at)); parts = [{ ...P[0], t: s.slice(0, sp > 0 ? i + 1 : i), gap: sp > 0 ? l.spaceGap : P[0].gap }, { ...P[1], t: s.slice(i).trim() }]; }
    else if (heb || CJK.test(s) || s.length < 3) parts = [{ ...P.at(-1), t: s }];
    else if (l.split === 'one-letter') { let i = Math.floor(s.length * l.at); if (s[i] === ' ') i++; parts = [{ ...P[0], t: s.slice(0, i) }, { ...P[1], t: s[i] }, { ...P[2], t: s.slice(i + 1).trim() }]; }
    else parts = [{ ...P[0], t: s[0].toUpperCase() }, { ...P[1], t: s.slice(1) }];
    parts = parts.filter(p => p.t).map(p => (l.font ? { ...p, font: l.font } : p)); const logical = parts; if (heb) parts = [...parts].reverse();
    let x = 0, a = 0, d = 0; const g = parts.map((p, i) => { const q = line(p.t, p.font, p.tracking ?? l.tracking), k = p.scale || 1, r = { p, a: q, k, x: x - q.l * k }; x += q.w * k + (i < parts.length - 1 ? (heb ? parts[i + 1] : p).gap ?? .03 : 0); a = Math.max(a, q.a * k - (p.drop || 0)); d = Math.max(d, q.d * k + (p.drop || 0)); return r; });
    const sy = l.stretch || 1; let size = l.fitWidth ? this.num(l.fitWidth) / x : this.num(l.size); if (l.maxWidth) size = Math.min(size, this.num(l.maxWidth) / x); if (l.maxHeight) size = Math.min(size, this.num(l.maxHeight) / (a + d) / sy);
    const w = x * size, h = (a + d) * size * sy, X = this.num(l.x) - w * l.anchorX, Y = l.anchorY === 'baseline' ? this.num(l.y) - a * size * sy : this.num(l.y) - h * ANCHOR[l.anchorY || 'top'], b = { x: X, y: Y, w, h, base: Y + a * size * sy, size }, p = this.place(l, b, l.rotation), z = size * p.s;
    this.add({ kind: 'text', ...this.base(l), ...this.style(l), lines: [s], font: parts[0].font, size: z, tracking: l.tracking || 0, leading: 1, stretch: sy, align: 0, ascent: a * sy, box: { x: p.x, y: p.y, w: p.w, h: p.h }, rotation: l.rotation || 0,
      parts: logical.map((q, i) => ({ text: q.t, font: q.font, scale: q.scale || 1, drop: q.drop || 0, tracking: q.tracking ?? l.tracking ?? 0, gap: q.gap ?? .03, track: logical[i + 1] ? trackAfter(q, logical[i + 1], q.gap ?? .03, heb, heb ? 0 : q.tracking ?? l.tracking ?? 0) : 0, outline: q.outline ?? l.outline })), rows: g.map(r => ({ a: r.a, x: r.x * z, y: (a + (r.p.drop || 0)) * z * sy, k: r.k, font: r.p.font, outline: r.p.outline ?? l.outline })) }); return b;
  }
  /* words bent between two curves */
  warpLayer(l) {
    const s = this.text(l); if (!s) return { x: 0, y: 0, w: 0, h: 0 }; let rows = [s.replace(/\s+/g, ' ')]; if (l.rows === 'pyramid') rows = pyramid(s); else if (l.rows === 'lines') { rows = s.split('\n').map(t => t.trim()).filter(Boolean); if (rows.length < 2) rows = balance(s, 3); }
    const loop = u => { this.loop = { n: rows.length, r: this.row, u }; for (const [k, v] of l.vars || []) this.loop[k] = compile(v)(this.env); }, glyphs = []; let X0 = 1e9, Y0 = 1e9, X1 = -1e9, Y1 = -1e9;
    rows.forEach((t, r) => { this.row = r; loop(0); const x = this.num(l.x), w = this.num(l.width), N = 48, top = [], bot = []; for (let i = 0; i <= N; i++) { loop(i / N); top.push(this.num(l.top)); bot.push(this.num(l.bottom)); }
      const at = (a, u) => { const q = Math.min(N - 1e-6, Math.max(0, u * N)), i = q | 0; return a[i] + (a[i + 1] - a[i]) * (q - i); }, m = line(t, l.font, 0), g = letters(t, l.font, l.tracking); let L = 1e9, R = -1e9, T = 1e9, B = -1e9; for (const q of g.letters) for (const c of q.path) for (let i = 1; i < c.length; i += 2) { L = Math.min(L, c[i]); R = Math.max(R, c[i]); T = Math.min(T, c[i + 1]); B = Math.max(B, c[i + 1]); } if (R <= L || B <= T) return;
      const bend = (px, py) => { const u = (px - L) / (R - L), v = (py - T) / (B - T), y0 = at(top, u), y1 = at(bot, u); return [x + u * w, y0 + v * (y1 - y0)]; }; for (const q of g.letters) if (q.path.length) glyphs.push(map(pieces(q.path, (R - L) / 60), bend)); X0 = Math.min(X0, x); X1 = Math.max(X1, x + w); Y0 = Math.min(Y0, ...top); Y1 = Math.max(Y1, ...bot); });
    this.loop = null; return this.glyphShape(l, glyphs, { x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 });
  }
  glyphShape(l, glyphs, b) { const p = this.place(l, b, l.rotation), a = (l.rotation || 0) * Math.PI / 180, C = Math.cos(a) * p.s, S = Math.sin(a) * p.s, mx = b.x + b.w / 2, my = b.y + b.h / 2, f = (x, y) => [p.cx + (x - mx) * C - (y - my) * S, p.cy + (x - mx) * S + (y - my) * C]; this.add({ kind: 'shape', letters: true, ...this.base(l), fill: this.readable(l, this.color(l.color)), ...(l.punch ? { punch: true, tint: l.tint || 0 } : {}), ...(l.wear ? { wear: l.wear } : {}), parts: glyphs.map(g => map(g, f)) }); return b; }
  /* words along a curve */
  pathLayer(l) {
    const s = this.text(l).replace(/\s+/g, ' '); if (!s) return { x: 0, y: 0, w: 0, h: 0 }; const N = 200, pts = []; let len = 0; for (let i = 0; i <= N; i++) { this.loop = { u: i / N }; const q = [this.num(l.pathX), this.num(l.pathY)]; if (i) len += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]); pts.push([...q, len]); } this.loop = null;
    const g = letters(s, l.font, l.tracking || 0), size = Math.min(this.num(l.size), (l.cover || 1) * len / g.width), from = (len - g.width * size) * (l.align ?? .5), glyphs = [];
    for (const q of g.letters) { const mid = from + (q.x + q.w / 2) * size; let j = pts.findIndex(p => p[2] >= mid); if (j < 1) j = 1; const A = pts[j - 1], B = pts[j], u = (mid - A[2]) / (B[2] - A[2] || 1), a = Math.atan2(B[1] - A[1], B[0] - A[0]), C = Math.cos(a), S = Math.sin(a), ox = A[0] + (B[0] - A[0]) * u, oy = A[1] + (B[1] - A[1]) * u; if (q.path.length) glyphs.push(map(cubics(q.path), (x, y) => { const X = (x - q.x - q.w / 2) * size, Y = y * size; return [ox + X * C - Y * S, oy + X * S + Y * C]; })); }
    const X = pts.map(p => p[0]), Y = pts.map(p => p[1]), x = Math.min(...X) - size * .4, y = Math.min(...Y) - size * .5; return this.glyphShape(l, glyphs, { x, y, w: Math.max(...X) + size * .4 - x, h: Math.max(...Y) + size * .4 - y });
  }
  /* each letter stands on a tall strip, and the strips share the width */
  columnsLayer(l) {
    const s = this.text(l).replace(/\s+/g, ''), x = this.num(l.x), y = this.num(l.y), w = this.num(l.width), h = this.num(l.height), b = { x, y, w, h }; if (!s) return { ...b, w: 0, h: 0 }; const g = letters(s, l.font).letters.filter(q => q.path.length), n = g.length; if (!n) return b; const gap = Math.min(l.gap, w / n * .2), cw = (w - gap * (n - 1)) / n, lh = Math.min(this.num(l.letter), cw * 2.1);
    /* all letters share one height, and an accent rises above the rest instead of squeezing its letter */
    let T = 1e9, B = CJK.test(s) ? -1e9 : 0; for (const q of g) for (const c of q.path) for (let j = 1; j < c.length; j += 2) { T = Math.min(T, c[j + 1]); if (CJK.test(s)) B = Math.max(B, c[j + 1]); }
    const glyphs = g.map((q, i) => { let L = 1e9, R = -1e9; for (const c of q.path) for (let j = 1; j < c.length; j += 2) { L = Math.min(L, c[j]); R = Math.max(R, c[j]); } const X = x + i * (cw + gap), k = Math.min(1, (R - L) / (B - T) * lh * 2.2 / cw), u = X + (cw - cw * k) / 2; return map(cubics(q.path), (a, c) => [u + (a - L) / (R - L) * cw * k, y + (c - T) / (B - T) * (lh + 1)]); });
    const o = this.move(l), cx = x + w / 2, cy = y + h / 2; this.glyphShape(l, glyphs, b); this.add({ kind: 'shape', ...this.base(l), name: l.name + ', strips', fill: this.color(l.color), ...(l.punch ? { punch: true, tint: l.tint || 0 } : {}), parts: glyphs.map((_, i) => map(rectangle(x + i * (cw + gap), y + lh, cw, h - lh), (a, c) => [cx + (a - cx) * o.s + o.x, cy + (c - cy) * o.s + o.y])) }); return b;
  }
  /* every letter turned and sized by itself, like cut paper */
  jumbleLayer(l) {
    let s = this.text(l).replace(/\s+/g, ' '); if (!s) return { x: 0, y: this.num(l.y), w: 0, h: 0 }; const turn = [-14, 10, -11, 7, 5, -8, 16, -6, 9], scale = [1.22, .84, 1.16, 1.02, .88, 1.1, 1.26, .9, 1.06], rise = [.06, -.24, -.02, -.16, -.22, -.14, .08, -.1, 0]; if (l.mix && (l.case || 'none') === 'none') s = [...s].map((c, i) => ([0, 2, 3, 5, 6, 8].includes(i % 9) ? c.toUpperCase() : c.toLowerCase())).join('');
    const g = letters(s, l.font).letters, ink = g.map(q => { let L = 1e9, R = -1e9, T = 1e9, B = -1e9; for (const c of q.path) for (let j = 1; j < c.length; j += 2) { L = Math.min(L, c[j]); R = Math.max(R, c[j]); T = Math.min(T, c[j + 1]); B = Math.max(B, c[j + 1]); } return { L, R, T, B }; }), made = []; let at = 0, X0 = 1e9, X1 = -1e9, Y0 = 1e9, Y1 = -1e9;
    g.forEach((q, i) => { if (!q.path.length) { at += .22; return; } const z = scale[i % 9], k = ink[i], a = turn[i % 9] * Math.PI / 180, C = Math.cos(a) * z, S = Math.sin(a) * z, mx = (k.L + k.R) / 2, my = (k.T + k.B) / 2, w = (k.R - k.L) * z, px = at + w / 2, py = -rise[i % 9] + my; at += w * .9; const p = map(cubics(q.path), (x, y) => { const u = px + (x - mx) * C - (y - my) * S, v = py + (x - mx) * S + (y - my) * C; X0 = Math.min(X0, u); X1 = Math.max(X1, u); Y0 = Math.min(Y0, v); Y1 = Math.max(Y1, v); return [u, v]; }); made.push(p); });
    const size = Math.min(this.num(l.fitWidth) / (X1 - X0), this.num(l.maxHeight) / (Y1 - Y0)), w = (X1 - X0) * size, h = (Y1 - Y0) * size, x = this.num(l.x) - w / 2, y = this.num(l.y); return this.glyphShape(l, made.map(p => map(p, (u, v) => [x + (u - X0) * size, y + (v - Y0) * size])), { x, y, w, h });
  }
  /* A sheet of paper over the photo. Windows and words with "punch" are holes in it, and the person stands in front of it. */
  sheetLayer(l) { const r = l.rect ? this.nums(l.rect) : this.full, e = { ...this.base(l), sheet: true }; if (l.rect && r[0] === 0 && r[2] === 1000) { r[0] = this.full[0]; r[2] = this.full[2]; if (r[1] === 0) { r[3] -= this.full[1]; r[1] = this.full[1]; } } this.add({ kind: 'sheet', ...e, color: this.color(l.color), parts: [rectangle(...r)], all: !l.rect }); if (l.texture) this.add({ kind: 'grain', ...e, name: 'Paper texture', strength: l.texture, parts: [rectangle(...r)] }); }
  windowLayer(l) { const [x, y, w, h] = this.nums(l.rect), b = { x, y, w, h }, p = this.place(l, b); this.add({ kind: 'shape', ...this.base(l), fill: '#8c8477', punch: true, tint: 0, parts: [l.shape === 'arch' ? arch(p.x, p.y, p.w, p.h) : rectangle(p.x, p.y, p.w, p.h)] }); return b; }
  /* squares of the photo in one flat color each */
  mosaicLayer(l) { const c = l.cell, f = this.full, r = seeded(l.seed || 4), q = this.subject(), cells = [], cx = q.x + q.w / 2, cy = q.y + Math.min(q.h * .3, q.w * .45), R = Math.max(150, q.w * .48); for (let y = 0; y * c < f[3]; y++) for (let x = 0; x * c < f[2]; x++) { const d = Math.hypot(f[0] + x * c + c / 2 - cx, (f[1] + y * c + c / 2 - cy) * .8) / R; if (r() < l.amount * Math.max(0, 1.25 - d) ** 1.2) cells.push([x, y]); } this.add({ kind: 'mosaic', ...this.base(l), cell: c, cells }); }
  /* a sentence with its words thrown around the photo */
  scatterLayer(l) {
    const w = units(this.text(l)).map(q => q.t).slice(0, l.maxWords); if (!w.length) return { x: 0, y: 0, w: 0, h: 0 }; const rows = [], per = w.length > 6 ? 2 : 1; for (let i = 0; i < w.length; i += per) rows.push(w.slice(i, i + per)); const heb = HEB.test(w.join('')), y0 = this.num(l.top), y1 = this.num(l.bottom), step = rows.length > 1 ? (y1 - y0) / (rows.length - 1) : 0, size = Math.min(l.maxSize, Math.max(Math.min(l.minSize, this.H * .1), (step || l.maxSize) * .98)), A = [.02, .5, .14, .62, 0, .36, .1], B = [.62, .9, .72, .97, .58, .84, .7];
    const one = (t, x, y, rotation, z, max, dry) => this.textLayer({ ...l, size: z, maxWidth: max, lines: 1, x, y, anchorX: 0, anchorY: 'baseline', rotation, dry }, t);
    rows.forEach((r, i) => { if (heb) r = [...r].reverse(); const y = rows.length > 1 ? y0 + step * i : this.H * .5, rot = [-4, 3, -2, 5, -5, 2][i % 6];
      if (r.length === 2) { const a = one(r[0], 0, y, 0, size, 400, true), b = one(r[1], 0, y, 0, size, 400, true), xa = 62 + A[i % 7] * Math.max(0, 876 - a.w - b.w - 70), xb = Math.min(938 - b.w, Math.max(xa + a.w + 70, 420 + B[i % 7] * 520 - b.w)); one(r[0], xa, y, rot, size, 400); one(r[1], xb, y + size * .14, -rot * .6, size, 400); }
      else { const z = size * 1.05, d = one(r[0], 0, y, 0, z, 620, true); one(r[0], 62 + ((i * 2) % 3) / 2 * Math.max(0, 876 - d.w), y, rot, z, 620); } }); return { x: 0, y: 0, w: 0, h: 0 };
  }
  /* a strip with a line that repeats from edge to edge */
  tickerLayer(l) {
    const y = this.num(l.y), h = l.height, s = this.text(l).replace(/\s+/g, ' '), b = { x: 0, y, w: 1000, h }; this.place(l, b); const o = this.move(l); this.add({ kind: 'shape', ...this.base(l), name: l.name + ', color', fill: this.color(l.background), parts: [rectangle(0, y + o.y, 1000, h)] }); if (!s) return b;
    const one = s + '   ' + l.separator, z = l.size * o.s, step = (line(one, l.font, l.tracking).w + l.gap) * z, n = Math.max(1, Math.ceil(980 / step)), a = line(one, l.font, l.tracking); for (let i = 0; i < n; i++) this.add({ kind: 'text', ...this.base(l), ...this.style(l), lines: [one], font: l.font, size: z, tracking: l.tracking, leading: 1, stretch: 1, align: 0, ascent: a.a, rotation: 0, box: { x: 20 + i * step, y: y + o.y + h / 2 + 8 - a.a * z, w: a.w * z, h: (a.a + a.d) * z }, rows: [{ a, x: -a.l * z, y: a.a * z }] }); return b;
  }
  drawingLayer(l) {
    const w0 = this.num(l.width), o = this.move(l), sets = new Map(), all = []; const put = (s, path) => { const width = s.width != null ? s.width * (this.st.adjust?.[l.id]?.width != null ? w0 / this.num(this.design.layers.find(q => q.id === l.id).width) : 1) : w0, col = this.color(s.color || l.color), key = (s.fill ? 'f' : 's' + width) + col; if (!sets.has(key)) sets.set(key, { ...(s.fill ? { fill: col } : { stroke: col, width }), parts: [] }); sets.get(key).parts.push(path); all.push(path); };
    for (const s of l.strokes) {
      if (s.points) { const p = s.points.map(q => this.nums(q)); put(s, s.smooth ? smooth(p) : p.map((q, i) => [i ? 'L' : 'M', ...q])); }
      else if (s.along) for (let k = 0; k < (s.repeat || 1); k++) { const p = []; for (let i = 0; i <= s.along.steps; i++) { this.loop = { u: i / s.along.steps, k }; p.push([this.num(s.along.x), this.num(s.along.y)]); } this.loop = null; put(s, s.smooth ? smooth(p) : p.map((q, i) => [i ? 'L' : 'M', ...q])); }
      else if (s.ellipse) { const e = ellipse(...this.nums(s.ellipse)); if (!s.turn) put(s, e); else { const x = this.num(s.turn.x), y = this.num(s.turn.y); for (let i = 1; i <= s.turn.times; i++) { const a = i * s.turn.angle * Math.PI / 180, C = Math.cos(a), S = Math.sin(a); put(s, map(e, (p, q) => [x + (p - x) * C - (q - y) * S, y + (p - x) * S + (q - y) * C])); } } }
      else if (s.dot) { const [x, y, r] = this.nums(s.dot); put(s, ellipse(x, y, r, r)); } else if (s.rect) put(s, rectangle(...this.nums(s.rect)));
      else if (s.path) { const p = cubics(s.path.map(q => [q[0], ...this.nums(q.slice(1))])); let cur = []; for (const q of p) { if (q[0] === 'M' && cur.length) { put(s, cur); cur = []; } cur.push(q); } put(s, cur); }
    }
    let x = 1e9, y = 1e9, r = -1e9, d = -1e9; for (const p of all) for (const c of p) for (let i = 1; i < c.length; i += 2) { x = Math.min(x, c[i]); r = Math.max(r, c[i]); y = Math.min(y, c[i + 1]); d = Math.max(d, c[i + 1]); } const b = { x, y, w: r - x, h: d - y }, mx = x + b.w / 2, my = y + b.h / 2; this.place(l, b);
    for (const s of sets.values()) this.add({ kind: 'shape', ...this.base(l), ...s, ...(s.width ? { width: s.width * o.s } : {}), parts: s.parts.map(p => map(p, (a, q) => [mx + (a - mx) * o.s + o.x, my + (q - my) * o.s + o.y])) }); return b;
  }
  swatchesLayer(l) { const [x, y, w, h] = this.nums(l.rect), b = { x, y, w, h }, p = this.place(l, b), c = photoColors(this.st.photo), n = c.length; if (l.shape === 'dots') c.forEach((fill, i) => this.add({ kind: 'shape', ...this.base(l), name: l.name + ' ' + (i + 1), fill, parts: [ellipse(p.x + p.h / 2 + (p.w - p.h) / (n - 1) * i, p.y + p.h / 2, p.h / 2, p.h / 2)] })); else c.forEach((fill, i) => this.add({ kind: 'shape', ...this.base(l), name: l.name + ' ' + (i + 1), fill, parts: [rectangle(p.x + p.w / n * i, p.y, p.w / n, p.h)] })); return b; }
  fillLayer(l) {
    if (l.effect && !this.st.effects) return; const r = this.nums(l.rect); if (l.id === 'paper') { const f = this.frame, hole = this.photoLayer.shape === 'arch' ? arch(...f) : rectangle(...f); this.add({ kind: 'shape', ...this.base(l), fill: this.color(l.color), parts: [[...rectangle(...r), ...hole]] }); return; }
    const over = r[0] === 0 && r[2] === 1000 && r[3] === this.H ? this.full : r; this.add({ kind: 'shape', ...this.base(l), fill: this.color(l.color), ...(l.blend ? { blend: l.blend } : {}), parts: [l.except ? [...rectangle(...over), ...rectangle(...this.nums(l.except))] : rectangle(...over)] });
  }
  photoLayer_(l) {
    if (!this.st.effects) return; const b = (color, blend, opacity = 1) => this.add({ kind: 'tone', id: l.id, name: 'Photo look', color, blend, opacity }), k = l.look;
    if (k === 'bw' || k === 'two-colors') b('#808080', 'saturation'); if (k === 'bw') b('#5a5a5a', 'softLight', .5); if (k === 'two-colors') { b('#ffffff', 'screen', .42); b(this.colors.light || '#ffcf1f', 'multiply'); b(this.colors.dark || '#2a1408', 'screen'); } if (k === 'faded') { b('#ffbe78', 'softLight', .35); b('#342c3a', 'lighten'); b('#fff3df', 'multiply'); }
    if (l.darkness) this.add({ kind: 'tone', id: l.id, name: 'Darker photo', color: '#08070a', blend: 'normal', opacity: l.darkness });
  }
  run() {
    for (const l of this.layers) {
      const fx = { shade: 1, glow: 1, grain: 1, blur: 1, mosaic: 1 }[l.type]; if (fx && !this.st.effects) continue; const mark = this.out.length, off = l.hidden || (l.when != null && !(this.num(l.when) > 0));
      let b; if (l.type === 'photo') this.photoLayer_(l); else if (l.type === 'fill') this.fillLayer(l);
      else if (l.type === 'shade') this.add({ kind: 'shade', ...this.base(l), from: this.num(l.from), to: this.num(l.to), strength: l.strength, color: l.color }); else if (l.type === 'glow') this.add({ kind: 'glow', ...this.base(l), x: this.num(l.x), y: this.num(l.y), inner: l.inner, outer: l.outer, strength: l.strength, color: l.color });
      else if (l.type === 'grain') this.add({ kind: 'grain', ...this.base(l), strength: l.strength }); else if (l.type === 'blur') { const r = this.nums(l.rect); this.add({ kind: 'blur', ...this.base(l), rect: r[2] === 1000 ? this.full : r, ...(l.except ? { except: this.nums(l.except) } : {}), amount: l.amount }); }
      else b = this[l.type + 'Layer'](l); if (b) this.refs[l.id] = b; if (off) { this.out.length = mark; delete this.boxes[l.id]; }
    }
    /* the paper and its holes lie under everything else that is on the paper */
    if (this.out.some(e => e.kind === 'sheet')) { const rank = e => (e.kind === 'tone' || e.kind === 'mosaic' ? 0 : e.kind === 'sheet' ? 1 : e.sheet ? 2 : e.punch ? 3 : 4); this.out = this.out.map((e, i) => [rank(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(q => q[2]); } else for (const e of this.out) delete e.punch;
    return this;
  }
}

/* ---------- drawing the list on a canvas ---------- */
const trace = (c, path) => { for (const s of path) { if (s[0] === 'M') c.moveTo(s[1], s[2]); else if (s[0] === 'L') c.lineTo(s[1], s[2]); else if (s[0] === 'C') c.bezierCurveTo(...s.slice(1)); else c.closePath(); } };
/* On paper a rim of the old background would show around the person, so the cut-out is made a hair smaller there (place.js does
   the same with Contract). The edges of the photo stay as they are: a person cut by the photo's edge still reaches it. */
const trims = new WeakMap();
function trim(s) {
  if (trims.has(s)) return trims.get(s); const w = s.width, h = s.height, r = Math.ceil(w / 900), d = s.getContext('2d').getImageData(0, 0, w, h); let a = new Uint8Array(w * h); for (let i = 0; i < a.length; i++) a[i] = d.data[i * 4 + 3];
  for (let n = 0; n < r; n++) { const b = a.slice(), odd = n % 2; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let m = a[i]; if (!m) continue; const L = x > 0, R = x < w - 1, T = y > 0, B = y < h - 1; if (L) m = Math.min(m, a[i - 1]); if (R) m = Math.min(m, a[i + 1]); if (T) m = Math.min(m, a[i - w]); if (B) m = Math.min(m, a[i + w]); if (odd) { if (L && T) m = Math.min(m, a[i - w - 1]); if (R && T) m = Math.min(m, a[i - w + 1]); if (L && B) m = Math.min(m, a[i + w - 1]); if (R && B) m = Math.min(m, a[i + w + 1]); } b[i] = m; } a = b; }
  for (let i = 0; i < a.length; i++) d.data[i * 4 + 3] = a[i]; const o = canvas(w, h); o.getContext('2d').putImageData(d, 0, 0); trims.set(s, o); return o;
}
const MODE = { saturation: 'saturation', softLight: 'soft-light', screen: 'screen', multiply: 'multiply', lighten: 'lighten', normal: 'source-over' };
function paint(cv, page) {
  let c = cv.getContext('2d'); const F = page.full, k = cv.width / F[2], set = q => q.setTransform(k, 0, 0, k, -F[0] * k, -F[1] * k), p = page.st.photo, f = page.frame; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); set(c); c.imageSmoothingQuality = 'high';
  const who = page.st.subject && (page.out.some(e => e.kind === 'sheet') ? trim(page.st.subject) : page.st.subject);
  if (p) c.drawImage(p, ...f); else { c.fillStyle = '#8c8477'; c.fillRect(...f); }
  for (const e of page.out) {
    if (e.kind === 'sheet') { // paper, minus its holes, minus the person
      const a = canvas(cv.width, cv.height), q = a.getContext('2d'), G = page.out.find(g => g.sheet && g.kind === 'grain'); set(q); q.fillStyle = e.color; q.beginPath(); e.parts.forEach(p => trace(q, p)); q.fill(); if (G) { q.save(); q.setTransform(1, 0, 0, 1, 0, 0); const s = Math.max(.6, k * .9); q.globalCompositeOperation = 'source-atop'; q.globalAlpha = G.strength * .3; q.scale(s, s); q.fillStyle = q.createPattern(noise(), 'repeat'); q.globalCompositeOperation = 'overlay'; q.fillRect(0, 0, cv.width / s, cv.height / s); q.restore(); set(q); q.globalCompositeOperation = 'destination-in'; q.beginPath(); e.parts.forEach(p => trace(q, p)); q.fill(); }
      q.globalCompositeOperation = 'destination-out'; for (const h of page.out) if (h.punch) { q.save(); if (h.kind === 'text') text(q, { ...h, shadow: 0 }, k); else { q.fillStyle = '#000'; for (const p of h.parts) { q.beginPath(); trace(q, p); q.fill('evenodd'); } } q.restore(); } if (who && e.behind) q.drawImage(who, ...f); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(a, 0, 0); c.restore(); continue;
    }
    if (e.sheet || (e.punch && !e.tint)) continue;
    if (e.kind === 'mosaic') { if (p) { const s = e.cell, a = canvas(f[2] / s, f[3] / s), q = a.getContext('2d'); q.imageSmoothingQuality = 'high'; const m = canvas(a.width * 6, a.height * 6); m.getContext('2d').drawImage(p, 0, 0, m.width, m.height); q.drawImage(m, 0, 0, a.width, a.height); c.save(); c.imageSmoothingEnabled = false; for (const [x, y] of e.cells) if (x < a.width && y < a.height) c.drawImage(a, x, y, 1, 1, f[0] + x * s, f[1] + y * s, s + .5, s + .5); c.restore(); } continue; }
    c.save(); if (e.opacity != null || e.punch) c.globalAlpha = (e.opacity ?? 1) * (e.punch ? e.tint : 1);
    const cut = e.behind && who, worn = (e.wear || cut) && canvas(cv.width, cv.height), main = c; if (worn) { c = worn.getContext('2d'); set(c); }
    if (e.kind === 'text') text(c, e, k);
    else if (e.kind === 'shape') { if (e.blend) c.globalCompositeOperation = MODE[e.blend]; c.lineCap = c.lineJoin = 'round'; if (e.fill) for (const q of e.parts) { c.fillStyle = e.fill; c.beginPath(); trace(c, q); c.fill('evenodd'); } else { c.strokeStyle = e.stroke; c.lineWidth = e.width; c.beginPath(); for (const q of e.parts) trace(c, q); c.stroke(); } }
    else if (e.kind === 'tone') { c.globalCompositeOperation = MODE[e.blend]; c.fillStyle = e.color; c.fillRect(...f); }
    else if (e.kind === 'shade') { const g = c.createLinearGradient(0, e.from, 0, e.to); for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, rgba(e.color, e.strength * (1 - i / 6) ** 1.6)); c.fillStyle = g; c.fillRect(...F); }
    else if (e.kind === 'glow') { const g = c.createRadialGradient(e.x, e.y, e.inner, e.x, e.y, e.outer); g.addColorStop(0, rgba(e.color, e.strength)); g.addColorStop(1, rgba(e.color, 0)); c.fillStyle = g; c.fillRect(...F); }
    else if (e.kind === 'grain') { c.setTransform(1, 0, 0, 1, 0, 0); const s = Math.max(.6, k * .9); c.globalCompositeOperation = 'overlay'; c.globalAlpha = e.strength; c.scale(s, s); c.fillStyle = c.createPattern(noise(), 'repeat'); c.fillRect(0, 0, cv.width / s, cv.height / s); }
    else if (e.kind === 'blur') { const [x, y, w, h] = e.rect, a = canvas(w / e.amount * 2, h / e.amount * 2), q = a.getContext('2d'), mid = canvas(w * k / 3, h * k / 3), m = mid.getContext('2d'); q.imageSmoothingQuality = m.imageSmoothingQuality = 'high'; m.drawImage(cv, (x - F[0]) * k, (y - F[1]) * k, w * k, h * k, 0, 0, mid.width, mid.height); q.drawImage(mid, 0, 0, a.width, a.height); m.drawImage(a, 0, 0, mid.width, mid.height); m.globalAlpha = .5; for (const d of [[-4, 0], [4, 0], [0, -4], [0, 4]]) m.drawImage(a, d[0] * k, d[1] * k, mid.width, mid.height); c.beginPath(); c.rect(x, y, w, h); if (e.except) c.rect(...e.except); c.clip('evenodd'); c.drawImage(mid, x, y, w, h); }
    if (worn) { set(c); c.globalCompositeOperation = 'destination-out'; if (cut) { c.globalAlpha = 1; c.drawImage(cut, ...f); } if (e.wear) { c.globalAlpha = e.wear; c.fillStyle = c.createPattern(specks(), 'repeat'); c.scale(.8, .8); c.fillRect(F[0] * 1.25, F[1] * 1.25, F[2] * 1.25, F[3] * 1.25); } c = main; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(worn, 0, 0); }
    c.restore();
  }
}
function text(c, e, k) {
  const b = e.box; c.translate(b.x + b.w / 2, b.y + b.h / 2); if (e.rotation) c.rotate(e.rotation * Math.PI / 180); if (e.skew) c.transform(1, 0, -e.skew, 1, 0, 0); c.lineJoin = 'round'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  for (const r of e.rows) {
    c.save(); c.translate(-b.w / 2 + r.x, -b.h / 2 + r.y); const z = e.size * (r.k || 1) / EM; c.scale(z, z * e.stretch); c.font = css(r.font || e.font); c.direction = r.a.rtl ? 'rtl' : 'ltr'; if (e.shadow) { c.shadowColor = `rgba(0,0,0,${e.shadow})`; c.shadowBlur = e.shadowBlur * k; c.shadowOffsetY = 2 * k; } const line = r.outline ?? e.outline;
    for (const [t, x] of r.a.runs) { if (line) { c.lineWidth = line * EM; c.strokeStyle = e.outlineColor || e.color; c.strokeText(t, x * EM, 0); } if (!e.outlineOnly) { c.fillStyle = e.color; c.fillText(t, x * EM, 0); } } c.restore();
  }
}
/* how well the big words stand out on this photo, 0 to 1 */
function contrast(design, st) { const p = layout(design, { ...st, effects: false, readable: false }); let sum = 0, area = 0; for (const l of p.layers) { const b = p.boxes[l.id], a = b && b.w * b.h; if (!a || !l.field || a < 9000) continue; sum += p.under(b, p.color(l.color)) * a; area += a; } return area ? sum / area : 1; }
const tone = ([r, g, b]) => { const f = v => (v / 255) ** 2.2, y = .2126 * f(r) + .7152 * f(g) + .0722 * f(b); return y > .008856 ? 1.16 * Math.cbrt(y) - .16 : y * 9.03; };
/* the design's own colors when they can be read on this photo, otherwise its set that reads best */
function bestPalette(design, st) { if (!st.photo || design.layers.some(l => l.id === 'paper')) return 0; if (design.layers.some(l => l.type === 'sheet')) return paperFor(design, st); const s = design.palettes.map(colors => contrast(design, { ...st, colors })), top = Math.max(...s); return s[0] >= .2 ? 0 : s.indexOf(top); }
const onPaper = d => d.layers.some(l => l.id === 'paper' || l.type === 'sheet');
/* when the photo shows through the letters, the paper has to differ from that part of the photo */
function paperFor(design, st) { if (!design.layers.some(l => l.punch)) return 0; /* (windows don't count) */ const p = new Page(design, { ...st, colors: design.palettes[0], effects: false }).run(), b = design.layers.filter(l => l.punch && p.boxes[l.id]).map(l => ({ ...p.boxes[l.id], ...(l.letter ? { h: p.num(l.letter) } : {}) })), s = design.palettes.map(c => Math.min(...b.map(q => p.under(q, c.paper)))); return !b.length || s[0] >= .2 ? 0 : s.indexOf(Math.max(...s)); }
/* gives the page: boxes (for touching), out (every element), full (the whole picture), frame (the photo), H */
function layout(design, st) { return depth(readableLayout(design, st)); }
function readableLayout(design, st) {
  const p = new Page(design, st).run(); if (!st.readable || p.framed || !st.photo) return p; const paper = design.layers.some(l => l.type === 'sheet');
  /* words that would vanish in the photo turn cream or ink; parts in the same style change together */
  const sets = {}, swap = {}; for (const l of p.layers) if (p.boxes[l.id] && (!paper || l.onPhoto) && ['text', 'paragraph', 'mixed', 'warp'].includes(l.type)) (sets[[l.font, l.size, l.color]] ??= []).push(l);
  for (const set of Object.values(sets)) { const low = hex => Math.min(...set.map(l => p.under(p.boxes[l.id], hex))), now = low(p.color(set[0].color)), big = set.some(l => p.boxes[l.id].w * p.boxes[l.id].h > 30000); if (now >= (big ? .16 : set.length > 1 ? .3 : .24) || (big && st.picked)) continue; const [c, v] = ['#f6eedd', '#17130f'].map(c => [c, low(c)]).sort((a, b) => b[1] - a[1])[0]; if (v > now + .08) for (const l of set) swap[l.id] = c; if (!big && v < .34 && set.length > 1) for (const l of set) { /* no one color works for all of them: each gets its own */ const u = h => p.under(p.boxes[l.id], h), q = [swap[l.id] || p.color(l.color), '#f6eedd', '#17130f'].sort((a, b) => u(b) - u(a))[0]; if (u(swap[l.id] || p.color(l.color)) < .3) swap[l.id] = q; } }
  return Object.keys(swap).length ? new Page(design, { ...st, swap }).run() : p;
}
/* ---------- words behind the subject ----------
   st.subject: a canvas as wide as the photo, opaque where the person or thing is. Big words go behind it, together with drawings
   in the same group, unless so much of a word would be covered that it can't be read. A part's own setting (depth) wins. */
const covers = new WeakMap();
function cover(s, ratio) { let t = covers.get(s); if (!t) { const w = 160, c = canvas(w, Math.max(1, w * ratio)), q = c.getContext('2d', { willReadFrequently: true }); q.imageSmoothingQuality = 'high'; q.drawImage(s, 0, 0, c.width, c.height); t = { w: c.width, h: c.height, d: q.getImageData(0, 0, c.width, c.height).data }; covers.set(s, t); } return t; }
function hidden(page, b) {
  const t = cover(page.st.subject, page.st.ratio);
  const f = page.frame; let sum = 0; for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) { const x = ((b.x + (i + .5) / 6 * b.w - f[0]) / f[2] * t.w) | 0, y = ((b.y + (j + .5) / 9 * b.h - f[1]) / f[3] * t.h) | 0; if (x >= 0 && y >= 0 && x < t.w && y < t.h) sum += t.d[(y * t.w + x) * 4 + 3]; } return sum / 54 / 255;
}
/* how much of each letter the subject would cover */
function lettersHidden(page, id) { const s = stops(page, id), out = []; for (let i = 0; i < s.length - 1; i++) if (!s[i].end) { const q = s[i], z = s[i + 1]; out.push(hidden(page, { x: Math.min(q.x, z.x), y: q.y - q.h * .4, w: Math.abs(z.x - q.x) || 1, h: q.h * .8 })); } return out; }
const isBig = (p, l) => ['text', 'mixed', 'warp'].includes(l.type) && p.out.some(e => e.id === l.id && (e.letters || (e.kind === 'text' && e.ink.h / Math.max(1, e.rows.length) > 58)));
/* one letter in five or more may be mostly covered, never completely */
const readsWell = a => a.filter(v => v > .55).length <= Math.max(a.length >= 5 ? 1 : 0, a.length * .13) && Math.max(0, ...a) < .82 && a.reduce((x, y) => x + y, 0) / (a.length || 1) < .34;
function depth(p) {
  p.behind = {}; if (p.out.some(e => e.kind === 'sheet')) { const buried = l => { if (!p.st.subject || p.st.adjust?.[l.id]?.depth || !isBig(p, l)) return false; const a = lettersHidden(p, l.id); return a.reduce((x, y) => x + y, 0) / (a.length || 1) > .66; }, front = new Set(p.layers.filter(buried).map(l => l.id)); /* a word that is mostly covered comes to the front */ for (const e of p.out) if (e.sheet || e.punch || (p.byId[e.id].depth === 'behind' && !front.has(e.id))) { e.behind = true; p.behind[e.id] = true; } const rank = e => (e.kind === 'tone' || e.kind === 'mosaic' ? 0 : e.behind ? 1 : 2); p.out = p.out.map((e, i) => [rank(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(q => q[2]); return p; } /* the paper and all that is on it become one group in Photoshop, so the words in front come last */ if (!p.st.subject) return p;
  for (const l of p.layers) { const own = l.depth; if (!p.boxes[l.id] || own === 'front' || (own !== 'behind' && !(isBig(p, l) && readsWell(lettersHidden(p, l.id))))) continue; p.behind[l.id] = true; if (l.group) for (const q of p.layers) if (q.group === l.group && q.type === 'drawing') p.behind[q.id] = true; }
  for (const e of p.out) if (p.behind[e.id]) e.behind = true; return p;
}
/* the height where the subject begins, under the width of a word */
function headOf(p, b) { const f = p.frame; for (let i = 0; i < 90; i++) { const y = f[1] + f[3] * i / 90; if (hidden(p, { x: b.x + b.w * .08, y, w: b.w * .84, h: f[3] / 90 }) > .05) return y; } return null; }
/* How far to move words up or down for this subject: the big word to where the head stands in front of it, and small lines
   away from the body. Gives {part: distance}. Parts that were moved by hand stay where they are. */
function bestLift(design, st) {
  const big = design.layers.find(l => l.id === 'big'), out = {}, by = id => st.adjust?.[id]?.dy, make = lift => new Page(design, { ...st, readable: false, lift }).run(); if (!st.subject || onPaper(design)) return out; const first = make({}), H = first.H, hit = (b, q, g = 0) => Math.min(b.x + b.w, q.x + q.w) - Math.max(b.x, q.x) > -g && Math.min(b.y + b.h, q.y + q.h) - Math.max(b.y, q.y) > -g;
  if (big && !big.group && !design.fixed && !by('big') && first.boxes.big && isBig(first, first.byId.big)) {
    const head = headOf(first, first.boxes.big); let top = -1e9; if (head != null) for (let i = -20; i <= 20; i++) {
      const lift = Math.round(i * .018 * H), p = make({ big: lift }), b = p.boxes.big, m = H * .035; if (i && (b.y < m || b.y + b.h > H - m)) continue; const a = lettersHidden(p, 'big'), mean = a.reduce((x, y) => x + y, 0) / (a.length || 1), u = (head - b.y) / b.h; let v = -Math.abs(i) * .02;
      if (readsWell(a)) v += mean > .015 ? Math.min(1, mean / .08) : 0; else v -= 4; if (head > H * .06) v -= Math.min(1, Math.max(0, -.05 - u, u - .8)) * .9; v += Math.min(.3, Math.max(p.under(b, p.color(p.byId.big.color)) + .05, p.under(b, '#f6eedd'), p.under(b, '#17130f'))) * 2.2;
      for (const l of p.layers) { const q = p.boxes[l.id]; if (!q || l.id === 'big' || !l.field || isBig(p, l)) continue; if (hit(b, q)) v -= .8; if (q.y + q.h > H - 10 || q.y < 10) v -= 1; v -= hidden(p, q) * .7; }
      if (v > top) { top = v; if (lift) out.big = lift; else delete out.big; }
    }
  }
  const p = make(out); for (const l of p.layers) { const b = p.boxes[l.id]; if (l.type !== 'text' || !l.field || !b || l.rotation || l.group || by(l.id) || isBig(p, l) || /[a-z]\.[a-z]/i.test(l.y) || hidden(p, b) < .04) continue;
    for (let i = 1; i <= 24; i++) { const d = [i, -i].map(k => k * H * .014).find(d => { const q = { ...b, y: b.y + d }; return q.y > H * .04 && q.y + q.h < H * .96 && hidden(p, q) < .01 && !Object.entries(p.boxes).some(([id, z]) => id !== l.id && z.w && p.byId[id].type !== 'fill' && hit(q, z, 14)); }); if (d) { out[l.id] = Math.round(d); break; } } }
  return out;
}

/* ---------- typing on the picture ----------
   Every place the cursor can stand in a part: after n letters (spaces don't count). Gives {x, y, h, angle, n} in design units. */
function stops(page, id) {
  const out = []; let n = 0; for (const e of page.out) { if (e.id !== id) continue;
    if (e.kind === 'text') { const b = e.box, a = (e.rotation || 0) * Math.PI / 180, C = Math.cos(a), S = Math.sin(a), put = (r, x, z, n, end) => { const h = z * e.stretch * .95, X = r.x + x * z - b.w / 2, Y = r.y - h * .36 - b.h / 2; out.push({ n, end, h, angle: e.rotation || 0, x: b.x + b.w / 2 + X * C - Y * S, y: b.y + b.h / 2 + X * S + Y * C }); };
      for (const r of e.rows) { const s = r.a.runs.map(q => q[0]).join(''), z = e.size * (r.k || 1), f = r.font || e.font; M.font = css(f); M.textAlign = 'left'; M.direction = r.a.rtl ? 'rtl' : 'ltr'; const W = M.measureText(s).width / EM, spaced = r.a.runs.length > 1, ch = [...s]; let at = 0;
        ch.forEach((c, i) => { const x = spaced ? r.a.runs[i][1] : M.measureText(s.slice(0, at)).width / EM; if (i === 0 || c.trim()) put(r, r.a.rtl ? W - x : x, z, n); at += c.length; if (c.trim()) n++; if (i === ch.length - 1 || ch[i + 1] === ' ') { const x1 = spaced ? r.a.runs[i][1] + M.measureText(c).width / EM : M.measureText(s.slice(0, at)).width / EM; put(r, r.a.rtl ? W - x1 : x1, z, n, true); } }); } }
    else if (e.letters) for (const g of e.parts) { let x = 1e9, y = 1e9, r = -1e9, d = -1e9; for (const s of g) for (let i = 1; i < s.length; i += 2) { x = Math.min(x, s[i]); r = Math.max(r, s[i]); y = Math.min(y, s[i + 1]); d = Math.max(d, s[i + 1]); } const o = { h: d - y, angle: 0, y: (y + d) / 2 }; out.push({ ...o, n, x }); n++; out.push({ ...o, n, end: true, x: r }); }
  } return out;
}

/* ---------- color sets made from the photo's own colors ---------- */
const lch = h => { const f = v => { v /= 255; return v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92; }, [r, g, b] = rgb(h).map(f), l = Math.cbrt(.4122 * r + .5363 * g + .0815 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .6300 * b), A = 1.978 * l - 2.4286 * m + .4506 * s, B = .0259 * l + .7828 * m - .8087 * s; return [.2105 * l + .7936 * m - .0041 * s, Math.hypot(A, B), Math.atan2(B, A)]; };
const toRGB = (L, C, h) => { const A = C * Math.cos(h), B = C * Math.sin(h), l = (L + .3963 * A + .2158 * B) ** 3, m = (L - .1056 * A - .0639 * B) ** 3, s = (L - .0895 * A - 1.2915 * B) ** 3; return [4.0767 * l - 3.3077 * m + .2310 * s, -1.2684 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s]; }, inside = c => c.every(v => v > -.0015 && v < 1.0015);
/* the strongest color a screen can show at this lightness and hue */
function maxChroma(L, h) { let a = 0, b = .4; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (inside(toRGB(L, m, h))) a = m; else b = m; } return a; }
const hexOf = (L, C, h) => '#' + toRGB(L, Math.min(C, maxChroma(L, h)), h).map(v => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v > .0031308 ? 1.055 * v ** (1 / 2.4) - .055 : 12.92 * v)).toString(16).padStart(2, '0'); }).join('');
/* The photo's main colors: groups of similar pixels in OKLab, a color space where equal steps look equally big.
   Gives [{hex, L, C, h, share}], the biggest group first. */
const taken = new WeakMap();
function mainColors(p) {
  if (!p) return []; if (taken.has(p)) return taken.get(p); const n = 48, c = canvas(n, n).getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'high'; c.drawImage(p, 0, 0, n, n); const d = c.getImageData(0, 0, n, n).data, q = [];
  for (let i = 0; i < d.length; i += 4) { const [L, C, h] = lch('#' + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('')); q.push([L * .7, C * Math.cos(h) * 2.4, C * Math.sin(h) * 2.4]); }
  const D = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2, mean = a => [0, 1, 2].map(i => a.reduce((s, v) => s + v[i], 0) / a.length), mid = [mean(q)]; while (mid.length < 9) { let f = null, m = -1; for (const v of q) { const e = Math.min(...mid.map(z => D(v, z))); if (e > m) { m = e; f = v; } } mid.push(f); } mid.shift(); let sets;
  for (let k = 0; k < 10; k++) { sets = mid.map(() => []); for (const v of q) { let b = 0, m = 1e9; mid.forEach((z, i) => { const e = D(v, z); if (e < m) { m = e; b = i; } }); sets[b].push(v); } sets.forEach((s, i) => { if (s.length) mid[i] = mean(s); }); }
  const out = mid.map((z, i) => { const L = z[0] / .7, C = Math.hypot(z[1], z[2]) / 2.4, h = Math.atan2(z[2], z[1]); return { hex: hexOf(L, C, h), L, C, h, share: sets[i].length / q.length }; }).filter(x => x.share > .006).sort((a, b) => b.share - a.share); taken.set(p, out); return out;
}
/* ---------- the painter's color wheel ----------
   Red, yellow and blue a third of the circle apart, as in color theory: red faces green, blue faces orange, yellow faces purple.
   Turns an angle on that wheel into an OKLCH hue and back. */
const TAU = Math.PI * 2, WHEEL = [[0, 0], [60, 32], [120, 60], [180, 120], [240, 212], [300, 272], [360, 360]], turnTo = (() => {
  const out = []; let last = null; for (let a = 0; a <= 360; a++) { const i = Math.min(5, WHEEL.findIndex((w, k) => k < 6 && a <= WHEEL[k + 1][0])), [x0, y0] = WHEEL[i], [x1, y1] = WHEEL[i + 1], q = (y0 + (y1 - y0) * (a - x0) / (x1 - x0)) / 60, f = n => { const k = (n + q) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); }, hex = '#' + [f(5), f(3), f(1)].map(v => v.toString(16).padStart(2, '0')).join(''); let h = lch(hex)[2]; if (last != null) while (h < last - 1e-6) h += TAU; if (last != null && h - last > Math.PI) h = last; out.push(h); last = h; } return out; })();
const hueAt = a => { a = ((a % 360) + 360) % 360; const i = a | 0; return turnTo[i] + (turnTo[i + 1] - turnTo[i]) * (a - i); };
const angleOf = h => { while (h < turnTo[0]) h += TAU; while (h >= turnTo[0] + TAU) h -= TAU; let i = turnTo.findIndex((v, k) => k < 360 && h >= v && h <= turnTo[k + 1]); if (i < 0) return 0; const d = turnTo[i + 1] - turnTo[i]; return i + (d ? (h - turnTo[i]) / d : 0); };
/* The harmonies: which steps around the wheel belong together, 0 being the photo's color. The first one is used for the main words. */
const RULES = [['mono', 'Monochromatic', 'One hue, light to dark', [0, 0, 0]], ['analogous', 'Analogous', 'Side by side, calm', [30, -30, 0]], ['complementary', 'Complementary', 'Opposite, strongest contrast', [180, 0]], ['split', 'Split complementary', 'Both sides of the opposite', [150, 210, 0]], ['triadic', 'Triadic', 'Three even steps', [120, 240, 0]], ['square', 'Square', 'Four even steps', [180, 90, 270, 0]]];
const leading = all => [...all].filter(x => x.C > .03).sort((a, b) => b.share * b.C ** .8 - a.share * a.C ** .8)[0];
/* Color sets for a design. from: the color to start from, or nothing for the photo's leading color. The rule gives the hues; each
   lightness is the one that reads best where the words are. Gives [{id, name, why, steps, base, list, colors}], colors[n] being the
   set with color n of the harmony as the main one. */
function harmonies(design, st, from) {
  const base = from ? { hex: from, h: lch(from)[2] } : leading(mainColors(st.photo)); if (!base) return []; const keys = Object.keys(design.palettes[0]), start = angleOf(base.h);
  const page = new Page(design, { ...st, effects: false, readable: false }).run(), spots = page.layers.filter(l => l.field && page.boxes[l.id] && page.boxes[l.id].w * page.boxes[l.id].h > 9000), framed = onPaper(design);
  const reads = (hex, role) => { const s = spots.filter(l => !l.color || l.color === role), u = s.length ? s : spots; let a = 0, w = 0; for (const l of u) { const b = page.boxes[l.id], k = b.w * b.h; a += page.under(b, hex) * k; w += k; } return w ? a / w : 1; };
  const steps = [[.93, .06], [.86, .13], [.78, .17], [.7, .2], [.62, .23], [.52, .2], [.42, .16], [.32, .1]], pick = (h, role, not) => { let best = null, top = -9; for (const [L, C] of steps) { const hex = hexOf(L, C, h), real = Math.min(C, maxChroma(L, h)), v = framed ? real * 2 - Math.abs(L - .52) * 2 : Math.min(.24, reads(hex, role)) * 6 + real * 3.2 - (not && Math.abs(lch(not)[0] - L) < .16 ? .9 : 0); if (v > top) { top = v; best = hex; } } return best; };
  return RULES.map(([id, name, why, turns]) => {
    const hues = turns.map(t => hueAt(start + t)), mono = id === 'mono', first = pick(hues[0], 'main'), l0 = lch(first)[0], list = mono ? [first, ...(l0 > .75 ? [.55, .32] : l0 < .45 ? [.66, .9] : [.88, .34]).map(L => hexOf(L, L > .8 ? .08 : .16, hues[0]))] : hues.map((h, i) => (i ? pick(h, 'second') : first));
    const colors = list.map((c, n) => { const main = mono ? c : pick(hues[n], 'main'), m = (n + 1) % list.length, second = mono ? list[m] : pick(hues[m], 'second'), L = lch(main)[0]; return Object.fromEntries(keys.map(k => [k, { main, second, paper: L > .6 ? hexOf(.28, .045, base.h) : hexOf(.94, .025, base.h), ink: L > .6 && framed ? hexOf(.93, .03, base.h) : hexOf(.25, .04, base.h), strip: second, light: hexOf(.88, .12, hues[n]), dark: hexOf(.25, .07, hues[m]) }[k] || main])); });
    return { id, name, why, steps: turns, start, base: base.hex, list, colors };
  });
}
function render(cv, design, st) { const p = layout(design, st); paint(cv, p); return p; }
const fontInfo = id => { const f = FONT[id]; return { font: f.postScript, hebrew: FONT[f.he].postScript, japanese: (FONT[f.japanese] || f).postScript }; };
root.PW = { init, more, onPaper, bestLift, bestPalette, contrast, layout, render, paint, fontInfo, light, photoColors, mainColors, leading, harmonies, hueAt, angleOf, lch, hexOf, maxChroma, stops, canvas, fonts: () => Object.values(FONT) };
})(window);
