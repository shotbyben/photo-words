/* The panel: pick a design, tap a word on the picture and type, adjust every part, place. */
'use strict';
{
const $ = id => document.getElementById(id), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const all = window.PW_DATA.designs, D = [...all.filter(d => d.new), ...all.filter(d => !d.new)], host = window.uxpHost, tell = m => (host ? host.postMessage(m) : window.PW_TEST?.(m));
const SHARED = ['big', 'two', 'line'], AREA = { '': 'Whole photo', '1.25': '4:5', '1.0': 'Square', '1.7778': '9:16' };
const FIRST = { id: '', shared: {}, own: {}, adjust: {}, palette: {}, colors: {}, rule: {}, effects: false, shadows: false, readable: true, behind: false, area: '' };
/* what stands in front, found by Photoshop: the person or thing, and everything except the sky. false: looked, but found nothing */
let S = structuredClone(FIRST), cuts = {}, broke = new Set(), finding = false, photo = null, size = null, page = null, sel = null, have = null, placed = false, docId = null;
const HEB = /[\u0590-\u05FF]/, CJK = /[\u3000-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uFF01-\uFFEF]/, design = id => D.find(d => d.id === id), best = new Map();
let sayT; const say = (t, ms = 5000) => { $('say').textContent = t; $('say').hidden = !t; clearTimeout(sayT); if (t && ms) sayT = setTimeout(() => ($('say').hidden = true), ms); };
let keepT; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => tell({ type: 'keep', state: S }), 600); };

/* ---------- state of one design ---------- */
const word = (d, f) => S.own[d.id]?.[f.id] ?? (SHARED.includes(f.id) ? S.shared[f.id] : undefined) ?? f.sample;
const ratio = () => (size ? size.height / size.width : 1.25);
function area() { const r = +S.area; if (!r) return null; const p = ratio(); return r < p ? { x: 0, y: (1 - r / p) / 2, w: 1, h: r / p } : { x: (1 - p / r) / 2, y: 0, w: p / r, h: 1 }; }
const cutOf = d => d?.cut || (S.behind ? 'subject' : null);
function settings(d) {
  const st = { photo, subject: cuts[cutOf(d)] || null, ratio: ratio(), words: Object.fromEntries(d.fields.map(f => [f.id, word(d, f)])), adjust: S.adjust[d.id] || {}, effects: S.effects, shadows: S.shadows, readable: S.readable, area: area() };
  const all = palettes(d), key = d.id + S.area; let i = S.palette[d.id]; if (i != null && !all[i]) i = null; st.picked = i != null || !!S.colors[d.id]; st.colors = { ...all[i ?? 0], ...S.colors[d.id] };
  if (st.subject) { if (!best.has(key + ':lift')) best.set(key + ':lift', PW.bestLift(d, st)); st.lift = best.get(key + ':lift'); } if (i == null) { if (!best.has(key)) best.set(key, photo ? PW.bestPalette(d, st) : 0); i = best.get(key); } st.index = i; st.colors = { ...all[i], ...S.colors[d.id] }; return st;
}
/* the design's own color sets, and the ones made for this photo by the rules of the color wheel */
let from = null; const palettes = d => d.palettes;
const matched = d => { if (!photo) return []; const k = d.id + S.area + ':rules' + (from || ''); if (!best.has(k)) best.set(k, PW.harmonies(d, settings(d), from)); return best.get(k); };
/* the words of one part; some parts show only the first line of their text, or only the rest */
const layer = id => design(S.id).layers.find(l => l.id === id), raw = l => { const t = word(design(S.id), field(l)), i = t.indexOf('\n'); return !l.take ? t : l.take === 'label' ? (i < 0 ? '' : t.slice(0, i)) : i < 0 ? t : t.slice(i + 1); }, field = l => design(S.id).fields.find(f => f.id === l.field);
function write(l, v) { const f = l.field, t = word(design(S.id), field(l)), i = t.indexOf('\n'); if (l.take) v = l.take === 'label' ? v.replace(/\n/g, ' ') + '\n' + (i < 0 ? t : t.slice(i + 1)) : (i < 0 ? '' : t.slice(0, i)) + '\n' + v; if (SHARED.includes(f)) { S.shared[f] = v; if (S.own[S.id]) delete S.own[S.id][f]; } else (S.own[S.id] ??= {})[f] = v; draw(); keep(); }
const adjust = (id, k, v) => { const d = (S.adjust[S.id] ??= {}), a = (d[id] ??= {}); if (v == null) delete a[k]; else a[k] = v; draw(); keep(); };

/* ---------- main picture ---------- */
let asked = false; function draw() { if (asked) return; asked = true; requestAnimationFrame(() => { asked = false; paint(); }); }
function paint() {
  const d = design(S.id); if (!d) return; page = PW.layout(d, settings(d)); const r = page.full[3] / page.full[2], s = $('stage'), w = Math.min(s.clientWidth - 16, (s.clientHeight - 16) / r), cv = $('cv'); $('pic').style.width = w + 'px'; $('pic').style.height = w * r + 'px';
  cv.width = Math.round(w * Math.min(2, devicePixelRatio || 1)); cv.height = Math.round(cv.width * r); PW.paint(cv, page); mark(); missing();
}
let last = null; function mark() { let b = sel && page?.boxes[sel]; if (b && b.w) last = { id: sel, b }; else if (typing && last?.id === sel) b = { ...last.b, w: 0, x: last.b.x + last.b.w / 2 }; cursor(b); const i = $('sel'); i.classList.toggle('all', !!typing && T.selectionStart !== T.selectionEnd); i.hidden = !b; if (!b) return; const k = $('pic').clientWidth / page.full[2]; i.style.cssText = `left:${(b.x - page.full[0]) * k - 3}px;top:${(b.y - page.full[1]) * k - 3}px;width:${b.w * k + 6}px;height:${b.h * k + 6}px`; }
const T = $('type'); let typing = null;
const used = () => { const s = new Set(); for (const e of page.out) if (e.kind === 'text') for (const [t, f] of e.parts ? e.parts.map(p => [p.text, p.font]) : [[e.lines.join(' '), e.font]]) { const n = PW.fontInfo(f); if (HEB.test(t)) s.add(n.hebrew); if (CJK.test(t)) s.add(n.japanese); if (/[^\s\u0590-\u05FF\u3000-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uFF01-\uFFEF]/.test(t)) s.add(n.font); } return [...s]; };
function missing() { const m = have ? used().filter(f => !have.has(f)) : []; $('fonts').hidden = !m.length; if (m.length) $('fonts').textContent = `${m.length === 1 ? 'One font of this design is' : m.length + ' fonts of this design are'} not installed on this computer: ${m.join(', ')}. Install the Photo Words fonts, then restart Photoshop.`; return m; }

/* ---------- gallery ---------- */
let job = 0; async function thumbs() {
  const me = ++job; for (const d of D) { if (me !== job || $('gallery').hidden) return; const cv = $('grid').querySelector(`[data-id="${d.id}"] canvas`); try { const p = PW.layout(d, settings(d)); cv.width = 300; cv.height = Math.round(300 * p.full[3] / p.full[2]); PW.paint(cv, p); } catch (e) { console.error(d.id, e); } await new Promise(r => setTimeout(r, 0)); }
}
function home() { stop(); S.id = ''; sel = null; $('editor').hidden = true; $('gallery').hidden = false; $('info').textContent = size ? 'Every design on your photo. Choose one to start.' : 'Open a photo in Photoshop to see the designs on it.'; thumbs(); keep(); }
function open(id) { stop(); S.id = id; sel = null; $('gallery').hidden = true; $('editor').hidden = false; fill(); draw(); keep(); again(); }

/* ---------- controls ---------- */
const seg = (map, now, fn) => el('div', { className: 'seg' }, ...(Array.isArray(map) ? map : Object.entries(map)).map(([k, l]) => { const b = el('button', { textContent: l, onclick: () => { [...b.parentNode.children].forEach(c => c.setAttribute('aria-pressed', c === b)); fn(k); } }); b.setAttribute('aria-pressed', k === String(now)); return b; }));
function slider(label, min, max, step, now, fn) { const r = el('input', { type: 'range', min, max, step, value: now, ariaLabel: label }), n = el('input', { type: 'number', step, value: now, ariaLabel: label }); r.oninput = () => { n.value = r.value; fn(+r.value); }; n.oninput = () => { if (n.value !== '' && isFinite(n.value)) { r.value = n.value; fn(+n.value); } }; return el('div', { className: 'line' }, el('span', { textContent: label }), r, n); }
const pair = (label, ...k) => el('div', { className: 'line' }, el('span', { textContent: label }), el('div', { className: 'two' }, ...k));
/* ---------- the color wheel ----------
   Around the wheel is the hue, from the middle out is the strength, and the bar is the lightness. Hues sit as on the painter's
   wheel, so the color across it is the complementary one. Dots are the photo's own colors. */
let wheelOf = null, drop = null; const TAU = Math.PI * 2, wrap = h => ((h % TAU) + TAU) % TAU;
function wheel(now, fn) {
  let exact = now.toLowerCase(), [L, C, h] = PW.lch(now), s = Math.min(1, C / Math.max(.001, PW.maxChroma(L, h))); const N = 184, R = N / 2, cv = el('canvas', { width: N * 2, height: N * 2, ariaLabel: 'Color wheel', tabIndex: 0 }), dot = el('i', { className: 'dot' }), far = el('button', { className: 'far', title: 'The complementary color', ariaLabel: 'Use the complementary color' }), pad = el('div', { className: 'pad' }, cv), bar = el('input', { type: 'range', min: 3, max: 99, step: 1, ariaLabel: 'Lightness' }), hex = el('input', { type: 'text', ariaLabel: 'Color code', maxLength: 7, spellcheck: false }), chip = el('i', { className: 'now' });
  const D = Math.PI / 180, flip = x => PW.hueAt(PW.angleOf(x) + 180), at = (x, y) => [(R + Math.cos(PW.angleOf(x) * D) * y * (R - 4)) / N * 100 + '%', (R - Math.sin(PW.angleOf(x) * D) * y * (R - 4)) / N * 100 + '%'], seat = (e, x, y) => { [e.style.left, e.style.top] = at(x, y); };
  let painted = -1; const disc = () => { const l = Math.min(.88, Math.max(.5, L)), key = Math.round(l * 25); if (key === painted) return; painted = key; const m = N, c = PW.canvas(m, m), q = c.getContext('2d'), d = q.createImageData(m, m), top = Array.from({ length: 180 }, (_, i) => { const h = PW.hueAt(i * 2); return [h, PW.maxChroma(l, h)]; }); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const X = x - m / 2 + .5, Y = m / 2 - y - .5, r = Math.hypot(X, Y) / (R - 4); if (r > 1.06) continue; const a = top[(wrap(Math.atan2(Y, X)) / TAU * 180) | 0], z = PW.hexOf(l, Math.min(1, r) * a[1], a[0]), i = (y * m + x) * 4; for (let k = 0; k < 3; k++) d.data[i + k] = parseInt(z.slice(1 + k * 2, 3 + k * 2), 16); d.data[i + 3] = 255; } q.putImageData(d, 0, 0); const o = cv.getContext('2d'); o.clearRect(0, 0, N * 2, N * 2); o.save(); o.beginPath(); o.arc(N, N, (R - 4) * 2, 0, 7); o.clip(); o.imageSmoothingQuality = 'high'; o.drawImage(c, 0, 0, N * 2, N * 2); o.restore(); };
  const show = typed => { const z = exact || PW.hexOf(L, s * PW.maxChroma(L, h), h); disc(); seat(dot, h, s); seat(far, flip(h), s); far.hidden = s < .12; dot.style.background = chip.style.background = z; far.style.background = PW.hexOf(L, s * PW.maxChroma(L, flip(h)), flip(h)); bar.value = L * 100; bar.style.background = `linear-gradient(90deg,${[.05, .25, .45, .65, .85, .98].map(l => PW.hexOf(l, s * PW.maxChroma(l, h), h)).join()})`; if (!typed) hex.value = z; return z; }, send = () => fn(show());
  const load = z => { exact = z.toLowerCase(); [L, C, h] = PW.lch(z); s = Math.min(1, C / Math.max(.001, PW.maxChroma(L, h))); }, move = e => { exact = null; const b = cv.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = b.height / 2 - (e.clientY - b.top); h = PW.hueAt(Math.atan2(y, x) / D); s = Math.min(1, Math.hypot(x, y) / (b.width / 2 * (R - 4) / R)); if (L < .35 || L > .93) L = Math.min(.82, Math.max(.6, L)); send(); };
  pad.onpointerdown = e => { if (e.target.dataset.hex) { load(e.target.dataset.hex); return send(); } if (e.target === far) { exact = null; h = flip(h); return send(); } e.preventDefault(); pad.setPointerCapture(e.pointerId); move(e); pad.onpointermove = move; }; pad.onpointerup = pad.onpointercancel = () => { pad.onpointermove = null; };
  cv.onkeydown = e => { const k = { ArrowLeft: [.05, 0], ArrowRight: [-.05, 0], ArrowUp: [0, .04], ArrowDown: [0, -.04] }[e.key]; if (!k) return; e.preventDefault(); exact = null; h = PW.hueAt(PW.angleOf(h) + k[0] * 57); s = Math.min(1, Math.max(0, s + k[1])); send(); };
  bar.oninput = () => { exact = null; L = bar.value / 100; send(); }; hex.oninput = () => { const v = '#' + hex.value.replace(/[^\da-f]/gi, ''); if (v.length === 7) { load(v); fn(show(true)); } }; hex.onblur = () => show();
  const pick = button('Pick from photo', () => { drop = drop ? null : z => { drop = null; pick.setAttribute('aria-pressed', false); load(z); send(); }; pick.setAttribute('aria-pressed', !!drop); $('pic').style.cursor = 'crosshair'; });
  for (const c of PW.mainColors(photo)) { const b = el('button', { className: 'own', title: 'In your photo', ariaLabel: 'Use ' + c.hex + ', a color in your photo' }); b.dataset.hex = c.hex; b.style.background = c.hex; seat(b, c.h, Math.min(1, c.C / Math.max(.001, PW.maxChroma(Math.min(.88, Math.max(.5, c.L)), c.h)))); b.onclick = e => { if (!e.detail) { load(c.hex); send(); } }; pad.append(b); }
  far.onclick = e => { if (!e.detail) { exact = null; h = flip(h); send(); } }; pad.append(far, dot); show(); return el('div', { className: 'wheel' }, pad, el('div', { className: 'side' }, el('div', { className: 'row' }, chip, hex), pick, el('small', { className: 'hint', textContent: 'Small dots are colors in your photo. The ring marks the complementary color.' })), el('label', { className: 'light' }, 'Dark', bar, 'Light'));
}
/* a color that opens the wheel under it; key says which one is open */
function color(now, label, fn, key, box) { const i = el('i'), b = el('button', { className: 'dab', ariaLabel: label, title: label, onclick: () => { wheelOf = wheelOf === key ? null : key; drop = null; fill(); $('body').querySelector('.wheel')?.scrollIntoView({ block: 'end' }); } }, i); i.style.background = now; b.setAttribute('aria-expanded', wheelOf === key); if (wheelOf === key) box.push(wheel(now, z => { i.style.background = z; fn(z); })); return b; }
const round = (v, n = 2) => +(+v).toFixed(n);
const isWords = l => ['text', 'paragraph', 'mixed', 'warp', 'path', 'scatter', 'ticker', 'columns', 'jumble'].includes(l.type), straight = l => ['text', 'paragraph', 'mixed'].includes(l.type);
const button = (t, fn, p = {}) => el('button', { textContent: t, onclick: fn, ...p }), section = (t, ...k) => el('section', {}, el('h2', { textContent: t }), ...k);
const swatch = (list, on, label, fn) => { const b = el('button', { ariaLabel: label, title: label, onclick: fn }, ...[...new Set(list)].map(c => { const s = el('i'); s.style.background = c; return s; })); b.setAttribute('aria-pressed', on); return b; };
const scriptOf = t => HEB.test(t) ? 'he' : CJK.test(t) ? 'ja' : 'en';
/* the word itself, shown in every font */
function fontRow(l, A) {
  const now = A.font ?? (l.type === 'mixed' ? '' : l.font), t = (raw(l).trim().split(/\s+/)[0] || field(l).label).slice(0, 9), heb = HEB.test(t), ja = CJK.test(t), box = el('div', { className: 'fonts' }); box.dataset.script = scriptOf(t); const add = (id, name, face) => { const b = el('button', { title: name, onclick: () => { adjust(l.id, 'font', id === l.font ? null : id || null); [...box.children].forEach(c => c.setAttribute('aria-pressed', c === b)); } }, el('b', { textContent: t }), el('small', { textContent: name })); if (face) b.firstChild.style.fontFamily = face; b.setAttribute('aria-pressed', id === now); box.append(b); };
  if (l.type === 'mixed') add('', 'As designed'); const own = PW.fonts().filter(f => f.id === l.font), face = f => (heb ? f.he : ja ? f.japanese : f.id), met = new Set(), rest = PW.fonts().filter(f => f.id !== l.font && (ja || !f.hasJapanese)).sort((a, b) => (face(b) === b.id) - (face(a) === a.id)); /* in Hebrew and Japanese several fonts share the same letters: show each kind once */ for (const f of [...own, ...rest]) { if (met.has(face(f)) && f.id !== now) continue; met.add(face(f)); add(f.id, f.name, `"pw-${face(f)}"`); } setTimeout(() => { const on = box.querySelector('[aria-pressed=true]'); if (on) box.scrollLeft = on.offsetLeft - box.offsetLeft - 8; }); return box;
}
/* everything about the part that is selected */
function partPanel(d, l) {
  const A = S.adjust[d.id]?.[l.id] || {}, set = k => v => adjust(l.id, k, v), v = (k, f) => A[k] ?? l[k] ?? f, T = straight(l), words = isWords(l), out = [], more = el('details', { open: moreOpen }, el('summary', { textContent: 'Fine tune' })); more.ontoggle = () => { moreOpen = more.open; };
  out.push(el('div', { className: 'who' }, el('b', { textContent: l.name }), button(A.hidden ? 'Show' : 'Hide', () => { adjust(l.id, 'hidden', A.hidden ? null : true); fill(); }), button('Reset', () => { delete S.adjust[d.id]?.[l.id]; fill(); draw(); keep(); }), button('Done', () => pickPart(null))));
  if (words) out.push(fontRow(l, A)); const size = slider('Size, %', 20, 300, 1, round((A.size || 1) * 100, 0), x => adjust(l.id, 'size', x / 100)); if (l.type !== 'fill') out.push(size);
  if (l.color && l.type !== 'swatches') { const now = page ? page.color(v('color')) : '#ffffff', open = [], c = color(now, 'Any color', x => adjust(l.id, 'color', x), 'part', open), list = [...new Set([...Object.values(settings(d).colors), ...matched(d).flatMap(q => q.list), ...PW.mainColors(photo).map(q => q.hex), '#ffffff', '#17130f'])].slice(0, 24); c.append('Any color'); out.push(el('div', { className: 'pals' }, c, ...list.map(x => swatch([x], A.color === x, x, () => { adjust(l.id, 'color', x); fill(); }))), ...open); }
  if (l.type === 'text' || l.type === 'paragraph') out.push(pair('Lines to the', seg([['0', 'Left'], ['0.5', 'Middle'], ['1', 'Right']], v('align', l.anchorX ?? 0), x => adjust(l.id, 'align', +x))));
  if (cuts[cutOf(d)]) out.push(pair('Place', seg({ '': 'Automatic', behind: 'Behind', front: 'In front' }, A.depth || '', x => adjust(l.id, 'depth', x || null))));
  if (l.type !== 'fill') more.append(slider('Left, right', -1000, 1000, 1, round(A.dx || 0, 0), set('dx')), slider('Up, down', -1500, 1500, 1, round(A.dy || 0, 0), set('dy')));
  if (T || l.type === 'warp' || l.type === 'path') more.append(slider('Letter space', -.15, .6, .005, round(v('tracking', 0), 3), set('tracking')), slider('Turn, °', -180, 180, 1, v('rotation', 0), set('rotation')));
  if (T) { if (l.type !== 'mixed') more.append(slider('Line space', .6, 2.5, .01, v('leading', 1), set('leading'))); if (l.type !== 'paragraph') more.append(slider('Letter height', .5, 2, .01, v('stretch', 1), set('stretch'))); more.append(slider('Outline', 0, .1, .002, v('outline', 0), set('outline'))); }
  if (l.type === 'text') { const o = el('input', { type: 'checkbox', checked: !!v('outlineOnly', false), ariaLabel: 'Outline only' }); o.onchange = () => { if (o.checked && !(S.adjust[d.id]?.[l.id]?.outline ?? l.outline)) adjust(l.id, 'outline', .02); adjust(l.id, 'outlineOnly', o.checked); }; more.append(pair('Outline only', o)); }
  if (words && l.punch != null) more.append(pair('Photo in the letters', seg({ yes: 'Show', half: 'Tinted', no: 'Plain color' }, v('punch', true) ? (v('tint', 0) ? 'half' : 'yes') : 'no', x => { adjust(l.id, 'punch', x !== 'no'); adjust(l.id, 'tint', x === 'half' ? .55 : 0); })));
  if (words) more.append(pair('Capitals', seg({ none: 'As typed', upper: 'ALL', lower: 'none' }, v('case', 'none'), set('case'))));
  if (l.type === 'drawing') more.append(slider('Line width', .5, 30, .5, round(page?.num(v('width', 3)) || 3, 1), set('width')));
  more.append(slider('Opacity, %', 0, 100, 1, round(v('opacity', 1) * 100, 0), x => adjust(l.id, 'opacity', x / 100)));
  if (T) more.append(slider('Shadow', 0, 1, .05, A.shadow ?? (S.shadows ? l.shadow || 0 : 0), set('shadow'))); if (l.wear) more.append(slider('Worn print', 0, 1, .05, v('wear', 0), set('wear')));
  if (['grain', 'shade', 'glow'].includes(l.type)) more.append(slider('Strength', 0, 1, .01, v('strength', 0), set('strength'))); if (l.type === 'blur') more.append(slider('Blur', 4, 90, 1, v('amount', 20), set('amount')));
  out.push(more); return out;
}
let moreOpen = false;
const isEffect = l => ['shade', 'glow', 'grain', 'blur', 'mosaic'].includes(l.type) || l.effect, ROLE = { main: 'Main', second: 'Second', paper: 'Paper', ink: 'Small print', strip: 'Strip', light: 'Light tone', dark: 'Dark tone' };
function check(label, hint, key, then) { const c = el('input', { type: 'checkbox', checked: S[key] }); c.onchange = () => { S[key] = c.checked; best.clear(); then?.(); fill(); draw(); keep(); }; return el('label', { className: 'check' }, c, el('span', { textContent: label }, el('small', { textContent: hint }))); }
/* asks Photoshop where the person is, once for each photo */
/* an error is not an answer: look again the next time */
function again() { const w = cutOf(design(S.id)); if (broke.delete(w)) delete cuts[w]; findSubject(); }
function findSubject() { const what = cutOf(design(S.id)); if (!what || cuts[what] != null || finding || !size) return; finding = what; say(what === 'sky' ? 'Finding the sky in the photo' : 'Finding the person in the photo', 0); wait(true); tell({ type: 'subject', what }); }
/* a small wheel that shows where the colors of a harmony sit */
function mini(q) { const p = [...new Set(q.steps)].map(t => { const a = (q.start + t) * Math.PI / 180; return [17 + Math.cos(a) * 11, 17 - Math.sin(a) * 11]; }).sort((a, b) => Math.atan2(a[1] - 17, a[0] - 17) - Math.atan2(b[1] - 17, b[0] - 17)), e = el('em'), pts = q.id === 'analogous' || p.length < 3 ? null : p.map(v => v.map(n => n.toFixed(1)).join()).join(' '); e.style.background = `conic-gradient(from 90deg,${Array.from({ length: 13 }, (_, i) => { const h = PW.hueAt(-i * 30); return PW.hexOf(.68, .2, h); }).join()})`; e.innerHTML = `<svg viewBox="0 0 34 34">${pts ? `<polygon points="${pts}"/>` : p.length === 2 ? `<path d="M${p[0]}L${p[1]}"/>` : ''}${p.map(v => `<circle cx="${v[0]}" cy="${v[1]}" r="3"/>`).join('')}</svg>`; return e; }
/* the whole design, when nothing is selected */
function lookPanel(d) {
  const st = settings(d), all = palettes(d), own = JSON.stringify(S.colors[d.id] || 0), set = i => () => { S.palette[d.id] = i; delete S.colors[d.id]; wheelOf = null; fill(); draw(); keep(); }, open = [], found = PW.mainColors(photo), rules = matched(d), framed = PW.onPaper(d);
  const list = d.layers.filter(l => l.type !== 'photo' && l.id !== 'paper' && l.type !== 'sheet' && (S.effects || !isEffect(l))), chip = l => { const empty = l.field && !raw(l).trim(), off = S.adjust[d.id]?.[l.id]?.hidden; return button((empty ? '+ ' : '') + l.name, () => { if (off) adjust(l.id, 'hidden', null); pickPart(l.id); if (empty) { write(l, l.take === 'label' ? field(l).sample.split('\n')[0] : l.take ? field(l).sample.split('\n').slice(1).join('\n') : field(l).sample); fill(); } if (l.field) type(l.id); }, { className: off || empty ? 'off' : '' }); };
  return [el('p', { className: 'hint', textContent: 'Tap words on the photo and type. Drag them to move them.' }),
    section('Colors', ...(rules.length || found.length ? [el('small', { className: 'hint', textContent: 'Colors in your photo. Tap one to build the harmonies from it.' }), el('div', { className: 'found' }, ...found.map(c => { const b = el('button', { title: `${c.hex}, ${Math.round(c.share * 100)}% of the photo`, ariaLabel: `Build from ${c.hex}`, onclick: () => { from = c.hex; fill(); } }); b.style.background = c.hex; b.style.flexGrow = c.share + .06; b.setAttribute('aria-pressed', c.hex === rules[0]?.base); return b; })), el('div', { className: 'rules' }, ...rules.map(q => { const n = S.rule[d.id] === q.id ? q.colors.findIndex(c => own === JSON.stringify(c)) : -1, b = el('button', { onclick: () => { S.colors[d.id] = { ...q.colors[(n + 1) % q.colors.length] }; S.rule[d.id] = q.id; delete S.palette[d.id]; wheelOf = null; fill(); draw(); keep(); } }, el('span', {}, ...q.list.map((c, i) => { const e = el('i'); e.style.background = c; if (i === n) e.className = 'on'; return e; })), el('div', {}, el('b', { textContent: q.name }), el('small', { textContent: q.why })), mini(q)); b.setAttribute('aria-pressed', n >= 0); return b; })), el('small', { className: 'hint', textContent: 'Tap a harmony again to change which of its colors is the main one.' }), el('small', { className: 'hint', textContent: 'From the design' })] : []), el('div', { className: 'pals' }, ...all.map((p, i) => swatch(Object.values(p), i === st.index && !S.colors[d.id], 'Color set ' + (i + 1), set(i)))),
      el('small', { className: 'hint', textContent: 'Choose any color' }), el('div', { className: 'roles' }, ...Object.keys(d.palettes[0]).map(k => { const c = color(st.colors[k], ROLE[k], c => { S.colors[d.id] = { ...st.colors, ...S.colors[d.id], [k]: c }; draw(); keep(); }, k, open); c.append(ROLE[k]); return c; })), ...open),
    section('Look', ...(d.cut ? [] : [check('Big words behind the person', 'Photoshop finds the person or main thing. Words that would become hard to read stay in front.', 'behind', findSubject)]), check('Keep small words readable', 'Words that would vanish in the photo turn cream or black.', 'readable'), check('Soft shadow behind letters', 'Helps on bright photos.', 'shadows'), check('Photo effects', 'Film grain, darker edges, black and white. They sit on their own layers and change how the photo looks.', 'effects')),
    ...(framed ? [] : [section('Fit the words to', seg(AREA, S.area, k => { S.area = k; draw(); keep(); }))]), section('All parts', el('div', { className: 'chips' }, ...list.map(chip)))];
}
function fill() { const d = design(S.id); if (!d) return; $('name').textContent = d.name; const l = sel && d.layers.find(q => q.id === sel), b = $('body'), y = b.scrollTop, same = b.dataset.of === (sel || ''); b.replaceChildren(...(l ? partPanel(d, l) : lookPanel(d))); b.dataset.of = sel || ''; b.scrollTop = same ? y : 0; $('remove').hidden = !placed; $('place').textContent = placed ? 'Update the photo' : 'Place on photo'; }
function pickPart(id) { if (id !== typing) stop(); if (sel === id) { mark(); return; } sel = id; wheelOf = drop = null; fill(); mark(); }
$('back').onclick = home; $('reset').onclick = () => { stop(); S.shared = {}; for (const k of ['own', 'adjust', 'palette', 'colors']) delete S[k][S.id]; sel = null; fill(); draw(); keep(); };

/* ---------- typing on the picture ----------
   A see-through text box takes the keys, and the picture shows the words. */
const letters = t => t.replace(/\s/g, '').length;
function type(id, at) {
  const l = layer(id); if (!l?.field) return; const fresh = typing !== id; if (fresh) { stop(); typing = id; T.value = raw(l); T.dir = 'auto'; } T.hidden = false; T.focus({ preventScroll: true });
  if (fresh && !at) T.select(); else if (at) { const s = PW.stops(page, id); let q = null, m = 1e9; for (const c of s) { const D = Math.hypot((c.x - at[0]), (c.y - at[1]) * 1.6); if (D < m) { m = D; q = c; } } if (q) { let i = 0, n = 0; const v = T.value; for (; i < v.length && n < q.n; i++) if (v[i].trim()) n++; if (!q.end) while (i < v.length && !v[i].trim()) i++; T.setSelectionRange(i, i); } } mark();
}
function stop() { if (!typing) return; typing = null; T.blur(); T.hidden = true; mark(); }
function cursor(b) {
  const c = $('cur'); if (!typing || !b || T.selectionStart !== T.selectionEnd) { c.hidden = true; return; } const t = T.value.slice(0, T.selectionStart), n = letters(t), start = !t || /\s$/.test(t), s = PW.stops(page, typing).filter(q => q.n === n), q = s.find(q => !!q.end !== start) || s[0] || { x: b.x + b.w / 2, y: b.y + b.h / 2, h: b.h, angle: 0 }, tail = start && t && q.end ? q.h * .28 * (/[\u0590-\u05FF]/.test(t) ? -1 : 1) : 0, k = $('pic').clientWidth / page.full[2];
  c.hidden = false; c.style.cssText = `left:${(q.x + tail - page.full[0]) * k - 1}px;top:${(q.y - q.h / 2 - page.full[1]) * k}px;height:${Math.max(9, q.h * k)}px;transform:rotate(${q.angle}deg)`; c.style.animation = 'none'; c.offsetWidth; c.style.animation = '';
}
T.oninput = () => { if (!typing) return; write(layer(typing), T.value); const t = T.value.trim().split(/\s+/)[0]; const row = document.querySelector('.fonts'); if (!t || !row) return; if (row.dataset.script !== scriptOf(t.slice(0, 9))) row.replaceWith(fontRow(layer(typing), S.adjust[S.id]?.[typing] || {})); /* another language has other fonts */ else for (const b of row.querySelectorAll('b')) b.textContent = t.slice(0, 9); };
T.onkeydown = e => { if (e.isComposing) return e.stopPropagation(); /* Japanese letters are still being chosen */ if (e.key === 'Escape') { e.preventDefault(); pickPart(null); } e.stopPropagation(); }; document.addEventListener('selectionchange', () => typing && mark()); T.onselect = T.onkeyup = () => typing && mark();
T.onblur = () => { if (typing) { typing = null; T.hidden = true; mark(); } };

/* ---------- tapping and dragging ---------- */
{
  let g = null; const p = $('pic'), here = e => { const r = p.getBoundingClientRect(), k = page.full[2] / r.width; return [(e.clientX - r.left) * k + page.full[0], (e.clientY - r.top) * k + page.full[1]]; };
  /* the part whose letters are nearest to the finger; drawings and empty space inside a box count less */
  const under = ([x, y]) => { const pad = 9 * page.full[2] / p.clientWidth; let best = null, m = 1e9; for (const [id, b] of Object.entries(page.boxes)) { const l = page.byId[id]; if (l.type === 'fill' || l.type === 'window' || !b.w || x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad) continue; let d = 3 + b.w * b.h / 1e6; if (isWords(l)) for (const q of PW.stops(page, id)) d = Math.min(d, Math.hypot(x - q.x, y - q.y) / Math.max(pad, q.h * .6)); if (d < m) { m = d; best = id; } } return best; };
  p.onpointerdown = e => { if (!page) return; e.preventDefault(); if (drop && photo) { const [x, y] = here(e), f = page.frame, n = Math.max(1, photo.width / 300 | 0), X = (x - f[0]) / f[2] * photo.width - n, Y = (y - f[1]) / f[3] * photo.height - n, q = PW.canvas(1, 1).getContext('2d'); q.drawImage(photo, Math.max(0, Math.min(photo.width - n * 2, X)), Math.max(0, Math.min(photo.height - n * 2, Y)), n * 2, n * 2, 0, 0, 1, 1); drop('#' + [...q.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')); return; } const at = here(e), id = under(at); if (!id) return pickPart(null); const was = typing === id; pickPart(id); p.setPointerCapture(e.pointerId); const grp = page.byId[id].group, ids = grp ? page.layers.filter(l => l.group === grp).map(l => l.id) : [id], a = S.adjust[S.id] || {}; g = { at, id, was, ids: ids.map(i => [i, a[i]?.dx || 0, a[i]?.dy || 0]), moved: false }; };
  p.onmousedown = e => e.preventDefault();
  p.onpointermove = e => { if (!page) return; const [x, y] = here(e); if (!g) { p.style.cursor = drop ? 'crosshair' : under([x, y]) ? 'text' : 'default'; return; } const dx = x - g.at[0], dy = y - g.at[1]; if (!g.moved && Math.hypot(dx, dy) < 5 * page.full[2] / p.clientWidth) return; g.moved = true; for (const [i, X, Y] of g.ids) { adjust(i, 'dx', Math.round(X + dx)); adjust(i, 'dy', Math.round(Y + dy)); } };
  p.onpointerup = () => { if (g && !g.moved) type(g.id, g.was ? g.at : null); else if (g) fill(); g = null; }; p.onpointercancel = () => { g = null; };
}

/* ---------- Photoshop ---------- */
function payload() {
  const d = design(S.id), p = PW.layout(d, settings(d)), elements = p.out.map(({ rows, ...e }) => { if (e.kind !== 'text') return e; const q = { ...e, fonts: PW.fontInfo(e.font) }; if (q.parts) q.parts = q.parts.map(x => ({ ...x, fonts: PW.fontInfo(x.font) })); return q; });
  return { type: 'place', cut: cuts[cutOf(d)] ? cutOf(d) : null, name: d.name, full: p.full, frame: p.frame, elements, state: S };
}
const wait = on => { for (const b of $('editor').querySelectorAll('footer button')) b.disabled = on; };
$('place').onclick = () => { if (!size) return say('Open a photo in Photoshop first.'); const m = missing(); wait(true); say(m.length ? 'Some fonts are missing, so Photoshop will use others for them.' : 'Placing the words', 0); tell(payload()); };
$('remove').onclick = () => { wait(true); tell({ type: 'remove' }); };
for (const b of $('export').querySelectorAll('button')) b.onclick = () => { wait(true); tell({ type: 'export', format: b.dataset.f }); };

const ON = {
  init(m) { have = new Set(m.fonts); if (m.saved) S = { ...structuredClone(FIRST), ...m.saved }; S.id = design(S.id) ? S.id : ''; S.id ? open(S.id) : home(); },
  async photo(m) {
    best.clear(); stop(); if (m.none || m.doc !== docId) { cuts = {}; from = null; } if (m.none) { photo = size = docId = null; placed = false; } else { const i = new Image(); i.src = 'data:image/jpeg;base64,' + m.jpeg; await i.decode(); const c = PW.canvas(i.width, i.height); c.getContext('2d').drawImage(i, 0, 0); photo = c; best.clear(); size = m; placed = !!m.state; if (m.doc !== docId && m.state) { S = { ...structuredClone(FIRST), ...m.state }; if (S.id) $('gallery').hidden = true, $('editor').hidden = false; } docId = m.doc; }
    if (S.id) { fill(); draw(); } else home(); findSubject();
  },
  done(m) {
    wait(false); if (m.label === 'subject') { finding = false; const q = m.subject, c = PW.canvas(q.width, q.height), x = c.getContext('2d'), d = x.createImageData(q.width, q.height), b = atob(q.data); let sum = 0; for (let i = 0; i < b.length; i++) { sum += d.data[i * 4 + 3] = b.charCodeAt(i); } x.putImageData(d, 0, 0); if (q.doc !== docId) return findSubject(); const sky = q.what === 'sky', share = sum / 255 / b.length, head = q.width * Math.ceil(q.height * .08); let top = 0; for (let i = 0; i < head; i++) top += 255 - b.charCodeAt(i); const none = sky ? share > .97 || top / 255 / head < .15 : share < .002; /* a window in a wall is not a sky: it has to reach the top of the photo */ cuts[q.what || 'subject'] = none ? false : c; best.clear(); say(!none ? '' : sky ? 'Photoshop found no sky in this photo.' : 'Photoshop found no clear person or thing in this photo.'); if (S.id) { fill(); draw(); findSubject(); } else thumbs(); return; }
    if (m.label === 'place') { placed = true; say(m.problems?.length ? 'Placed, but not everything worked: ' + m.problems.join('; ') : 'Placed as layers above your photo.', m.problems?.length ? 0 : 5000); } else if (m.label === 'remove') { placed = false; say('The words are gone. Your photo is as it was.'); again(); } else if (m.label === 'export') say(m.cancelled ? '' : 'Saved ' + m.file); if (S.id) fill(); },
  error(m) { wait(false); if (finding) { const sky = finding === 'sky'; cuts[finding] = false; broke.add(finding); finding = false; if (!sky && !design(S.id)?.cut) { S.behind = false; delete cuts.subject; } if (S.id) { fill(); draw(); } m.text = (sky ? 'Photoshop could not find the sky in this photo. ' : 'Photoshop could not find a person or thing in this photo. ') + m.text; } say(m.text, 0); console.error(m.text); },
};
$('say').onclick = () => say('');
window.addEventListener('message', e => { const m = e.data; if (m && ON[m.type]) ON[m.type](m); });
new ResizeObserver(() => S.id && draw()).observe($('stage'));
$('grid').append(...D.map(d => { const b = el('button', { onclick: () => open(d.id) }, el('canvas', { width: 4, height: 5 }), d.name); b.dataset.id = d.id; return b; }));
PW.init(window.PW_DATA.fonts, window.PW_DATA.files, window.PW_DATA.outlines).then(() => { $('wait').hidden = true; home(); tell({ type: 'ready' }); const j = el('script', { src: 'data-ja.js' }); j.onload = () => PW.more(window.PW_JA.files, window.PW_JA.outlines).then(() => { window.PW_JA = null; window.PW_READY = true; best.clear(); if (S.id) draw(); else thumbs(); }).catch(console.error); document.head.append(j); }).catch(e => { $('wait').textContent = 'The panel could not start: ' + e.message; });
window.PW_PANEL = { payload, settings, palettes, matched, type, pick: pickPart, get page() { return page; }, get typing() { return typing; }, get state() { return S; }, get doc() { return docId; }, on: ON, open };
}
