/* The panel: pick a design, type, adjust every part, place. */
'use strict';
{
const $ = id => document.getElementById(id), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const D = window.PW_DATA.designs, host = window.uxpHost, tell = m => (host ? host.postMessage(m) : window.PW_TEST?.(m));
const SHARED = ['big', 'two', 'line'], AREA = { '': 'Whole photo', '1.25': '4:5', '1.0': 'Square', '1.7778': '9:16' };
const FIRST = { id: '', shared: {}, own: {}, adjust: {}, palette: {}, colors: {}, effects: false, shadows: false, readable: true, area: '', tab: 'words' };
let S = structuredClone(FIRST), photo = null, size = null, page = null, sel = null, have = null, placed = false, docId = null;
const design = id => D.find(d => d.id === id), best = new Map();
const EYE = '<svg viewBox="0 0 20 14" width="18" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 7c2.5-4 5.500-6 9-6s6.500 2 9 6c-2.500 4-5.500 6-9 6S3.500 11 1 7Z"/><circle cx="10" cy="7" r="2.600"/></svg>';
let sayT; const say = (t, ms = 5000) => { $('say').textContent = t; $('say').hidden = !t; clearTimeout(sayT); if (t && ms) sayT = setTimeout(() => ($('say').hidden = true), ms); };
let keepT; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => tell({ type: 'keep', state: S }), 600); };

/* ---------- state of one design ---------- */
const word = (d, f) => S.own[d.id]?.[f.id] ?? (SHARED.includes(f.id) ? S.shared[f.id] : undefined) ?? f.sample;
const ratio = () => (size ? size.height / size.width : 1.25);
function area() { const r = +S.area; if (!r) return null; const p = ratio(); return r < p ? { x: 0, y: (1 - r / p) / 2, w: 1, h: r / p } : { x: (1 - p / r) / 2, y: 0, w: p / r, h: 1 }; }
function settings(d) {
  const st = { photo, ratio: ratio(), words: Object.fromEntries(d.fields.map(f => [f.id, word(d, f)])), adjust: S.adjust[d.id] || {}, effects: S.effects, shadows: S.shadows, readable: S.readable, area: area() };
  let i = S.palette[d.id]; if (i == null) { const key = d.id + S.area; if (!best.has(key)) best.set(key, photo ? PW.bestPalette(d, st) : 0); i = best.get(key); } st.index = i; st.picked = S.palette[d.id] != null || !!S.colors[d.id]; st.colors = { ...d.palettes[i], ...S.colors[d.id] }; return st;
}
const adjust = (id, k, v) => { const d = (S.adjust[S.id] ??= {}), a = (d[id] ??= {}); if (v == null) delete a[k]; else a[k] = v; draw(); keep(); };

/* ---------- main picture ---------- */
let asked = false; function draw() { if (asked) return; asked = true; requestAnimationFrame(() => { asked = false; paint(); }); }
function paint() {
  const d = design(S.id); if (!d) return; page = PW.layout(d, settings(d)); const r = page.full[3] / page.full[2], s = $('stage'), w = Math.min(s.clientWidth, s.clientHeight / r), cv = $('cv'); $('pic').style.width = w + 'px'; $('pic').style.height = w * r + 'px';
  cv.width = Math.round(w * Math.min(2, devicePixelRatio || 1)); cv.height = Math.round(cv.width * r); PW.paint(cv, page); mark(); missing();
}
function mark() { const b = sel && page?.boxes[sel], i = $('sel'); i.hidden = !b; if (!b) return; const k = $('pic').clientWidth / page.full[2]; i.style.cssText = `left:${(b.x - page.full[0]) * k - 3}px;top:${(b.y - page.full[1]) * k - 3}px;width:${b.w * k + 6}px;height:${b.h * k + 6}px`; }
const used = () => { const s = new Set(); for (const e of page.out) if (e.kind === 'text') for (const [t, f] of e.parts ? e.parts.map(p => [p.text, p.font]) : [[e.lines.join(' '), e.font]]) { const n = PW.fontInfo(f); if (/[\u0590-\u05FF]/.test(t)) s.add(n.hebrew); if (/[^\u0590-\u05FF\s]/.test(t)) s.add(n.font); } return [...s]; };
function missing() { const m = have ? used().filter(f => !have.has(f)) : []; $('fonts').hidden = !m.length; if (m.length) $('fonts').textContent = `${m.length === 1 ? 'One font of this design is' : m.length + ' fonts of this design are'} not installed on this computer: ${m.join(', ')}. Install the Photo Words fonts, then restart Photoshop.`; return m; }

/* ---------- gallery ---------- */
let job = 0; async function thumbs() {
  const me = ++job; for (const d of D) { if (me !== job || $('gallery').hidden) return; const cv = $('grid').querySelector(`[data-id="${d.id}"] canvas`); try { const p = PW.layout(d, settings(d)); cv.width = 300; cv.height = Math.round(300 * p.full[3] / p.full[2]); PW.paint(cv, p); } catch (e) { console.error(d.id, e); } await new Promise(r => setTimeout(r, 0)); }
}
function home() { S.id = ''; sel = null; $('editor').hidden = true; $('gallery').hidden = false; $('info').textContent = size ? 'Every design on your photo. Choose one to change its words.' : 'Open a photo in Photoshop to see the designs on it.'; thumbs(); keep(); }
function open(id) { S.id = id; sel = null; $('gallery').hidden = true; $('editor').hidden = false; fill(); draw(); keep(); }

/* ---------- controls ---------- */
const seg = (map, now, fn) => el('div', { className: 'seg' }, ...Object.entries(map).map(([k, l]) => { const b = el('button', { textContent: l, onclick: () => { [...b.parentNode.children].forEach(c => c.setAttribute('aria-pressed', c === b)); fn(k); } }); b.setAttribute('aria-pressed', k === String(now)); return b; }));
function slider(label, min, max, step, now, fn) { const r = el('input', { type: 'range', min, max, step, value: now, ariaLabel: label }), n = el('input', { type: 'number', step, value: now, ariaLabel: label }); r.oninput = () => { n.value = r.value; fn(+r.value); }; n.oninput = () => { if (n.value !== '' && isFinite(n.value)) { r.value = n.value; fn(+n.value); } }; return el('div', { className: 'line' }, el('span', { textContent: label }), r, n); }
const pair = (label, ...k) => el('div', { className: 'line' }, el('span', { textContent: label }), el('div', { className: 'two' }, ...k));
const color = (now, label, fn) => { const c = el('input', { type: 'color', value: now, ariaLabel: label }); c.oninput = () => fn(c.value); return c; };
const round = (v, n = 2) => +(+v).toFixed(n);
function tune(d, l) {
  const A = S.adjust[d.id]?.[l.id] || {}, set = k => v => adjust(l.id, k, v), v = (k, f) => A[k] ?? l[k] ?? f, box = el('div', { className: 'tune' }), T = ['text', 'paragraph', 'mixed'].includes(l.type), words = T || ['warp', 'path', 'scatter', 'ticker'].includes(l.type), n = (k, ...x) => box.append(slider(...x));
  if (words) { const s = el('select', { ariaLabel: 'Font' }); if (l.type === 'mixed') s.append(el('option', { value: '', textContent: 'Mixed, as designed' })); s.append(...PW.fonts().map(f => el('option', { value: f.id, textContent: f.name }))); s.value = v('font', ''); s.onchange = () => adjust(l.id, 'font', s.value || null); box.append(pair('Font', s)); }
  if (l.type !== 'fill' && l.type !== 'photo') { box.append(slider('Size, %', 20, 300, 1, round((A.size || 1) * 100, 0), x => adjust(l.id, 'size', x / 100)), slider('Left, right', -1000, 1000, 1, round(A.dx || 0, 0), set('dx')), slider('Up, down', -1500, 1500, 1, round(A.dy || 0, 0), set('dy'))); }
  if (T || l.type === 'warp' || l.type === 'path') { box.append(slider('Letter space', -.15, .6, .005, round(v('tracking', 0), 3), set('tracking')), slider('Turn, °', -180, 180, 1, v('rotation', 0), set('rotation'))); }
  if (T) { if (l.type !== 'mixed') box.append(slider('Line space', .6, 2.5, .01, v('leading', 1), set('leading'))); if (l.type !== 'paragraph') box.append(slider('Letter height', .5, 2, .01, v('stretch', 1), set('stretch'))); box.append(slider('Outline', 0, .1, .002, v('outline', 0), set('outline'))); }
  if (l.type === 'text') { const o = el('input', { type: 'checkbox', checked: !!v('outlineOnly', false) }); o.onchange = () => { const a = S.adjust[d.id]?.[l.id]; if (o.checked && !(a?.outline ?? l.outline)) adjust(l.id, 'outline', .02); adjust(l.id, 'outlineOnly', o.checked); }; box.append(pair('Outline only', o)); }
  if (l.type === 'text' || l.type === 'paragraph') { box.append(pair('Lines to the', seg({ 0: 'Left', 0.5: 'Middle', 1: 'Right' }, v('align', l.anchorX ?? 0), x => adjust(l.id, 'align', +x)))); }
  if (words) box.append(pair('Capitals', seg({ none: 'As typed', upper: 'ALL', lower: 'none' }, v('case', 'none'), set('case'))));
  if (l.type === 'drawing') box.append(slider('Line width', .5, 30, .5, round(page?.num(v('width', 3)) || 3, 1), set('width')));
  if (l.color && l.type !== 'swatches') { const c = page ? page.color(v('color')) : '#ffffff', p = color(c, 'Color of ' + l.name, set('color')), b = el('button', { textContent: 'As the design', onclick: () => { adjust(l.id, 'color', null); fill(); } }); box.append(pair('Color', p, b)); }
  if (l.type !== 'photo') box.append(slider('Opacity, %', 0, 100, 1, round(v('opacity', 1) * 100, 0), x => adjust(l.id, 'opacity', x / 100)));
  if (T) box.append(slider('Shadow', 0, 1, .05, A.shadow ?? (S.shadows ? l.shadow || 0 : 0), set('shadow')));
  if (l.wear) box.append(slider('Worn print', 0, 1, .05, v('wear', 0), set('wear')));
  if (['grain', 'shade', 'glow'].includes(l.type)) box.append(slider('Strength', 0, 1, .01, v('strength', 0), set('strength'))); if (l.type === 'blur') box.append(slider('Blur', 4, 90, 1, v('amount', 20), set('amount')));
  box.append(el('div', { className: 'row' }, el('button', { textContent: 'Put this part back', onclick: () => { delete S.adjust[d.id]?.[l.id]; fill(); draw(); keep(); } }))); return box;
}
const isEffect = l => ['shade', 'glow', 'grain', 'blur'].includes(l.type) || l.effect;
function parts(d) { $('t-parts').replaceChildren(...d.layers.filter(l => l.type !== 'photo' && l.id !== 'paper' && (S.effects || !isEffect(l))).map(l => {
  const off = !!S.adjust[d.id]?.[l.id]?.hidden, eye = el('button', { className: 'eye', innerHTML: EYE, ariaLabel: (off ? 'Show ' : 'Hide ') + l.name, onclick: () => { adjust(l.id, 'hidden', off ? null : true); parts(d); } }), open = el('button', { className: 'open', textContent: l.name, onclick: () => { sel = sel === l.id ? null : l.id; parts(d); mark(); } }); open.setAttribute('aria-expanded', sel === l.id); const p = el('div', { className: 'part' + (off ? ' off' : '') }, el('div', { className: 'top' }, open, eye)); p.dataset.id = l.id; if (sel === l.id) p.append(tune(d, l)); return p; })); }
const ROLE = { main: 'Main', second: 'Second', paper: 'Paper', ink: 'Small print', strip: 'Strip', light: 'Light tone', dark: 'Dark tone' };
function colors(d) {
  const st = settings(d), again = () => { colors(d); draw(); keep(); };
  $('t-colors').replaceChildren(el('div', { className: 'pals' }, ...d.palettes.map((p, i) => { const b = el('button', { ariaLabel: 'Color set ' + (i + 1), onclick: () => { S.palette[d.id] = i; delete S.colors[d.id]; again(); } }, ...[...new Set(Object.values(p))].map(c => { const s = el('i'); s.style.background = c; return s; })); b.setAttribute('aria-pressed', i === st.index && !S.colors[d.id]); return b; })),
    ...Object.keys(d.palettes[0]).map(k => { const p = el('div', { className: 'field' }, pair(ROLE[k], color(st.colors[k], ROLE[k], c => { (S.colors[d.id] ??= {})[k] = c; draw(); keep(); }))); return p; }),
    check('Keep small words readable', 'Words that would vanish in the photo turn cream or black.', 'readable'));
}
function check(label, hint, key) { const c = el('input', { type: 'checkbox', checked: S[key] }); c.onchange = () => { S[key] = c.checked; best.clear(); fill(); draw(); keep(); }; return el('label', { className: 'check' }, c, el('span', { textContent: label }, el('small', { textContent: hint }))); }
function photoTab(d) { const framed = d.layers.some(l => l.id === 'paper');
  $('t-photo').replaceChildren(el('p', { className: 'hint', style: 'margin-bottom:12px', textContent: framed ? 'This design adds paper around the photo. The picture grows, and the photo keeps its full size.' : 'Your photo stays as it is. Everything goes on separate layers above it.' }),
    ...(framed ? [] : [el('h2', { textContent: 'Fit the words to' }), el('div', { style: 'display:flex;margin-bottom:16px' }, seg(AREA, S.area, k => { S.area = k; draw(); keep(); }))]),
    check('Photo effects', 'Film grain, darker edges, black and white. They sit on their own layers and change how the photo looks.', 'effects'), check('Soft shadow behind letters', 'Helps on bright photos.', 'shadows')); }
function fill() {
  const d = design(S.id); $('name').textContent = d.name; for (const b of $('tabs').children) { const on = b.dataset.tab === S.tab; b.setAttribute('aria-selected', on); $('t-' + b.dataset.tab).hidden = !on; }
  $('t-words').replaceChildren(...d.fields.map(f => { const t = word(d, f), a = el('textarea', { id: 'f-' + f.id, dir: 'auto', value: t, spellcheck: false, rows: Math.min(4, Math.max(1, t.split('\n').length, Math.ceil(t.length / 40))) }); a.oninput = () => { if (SHARED.includes(f.id)) { S.shared[f.id] = a.value; if (S.own[d.id]) delete S.own[d.id][f.id]; } else (S.own[d.id] ??= {})[f.id] = a.value; draw(); keep(); }; a.onfocus = () => { sel = d.layers.find(l => l.field === f.id)?.id; mark(); }; return el('div', { className: 'field' }, el('label', { htmlFor: 'f-' + f.id, textContent: f.label }), a); }), el('p', { className: 'hint', textContent: 'Drag words on the picture to move them. An empty box leaves that text out.' }));
  parts(d); colors(d); photoTab(d); $('remove').hidden = !placed; $('place').textContent = placed ? 'Update the photo' : 'Place on photo';
}
for (const b of $('tabs').children) b.onclick = () => { S.tab = b.dataset.tab; fill(); keep(); };
$('back').onclick = home; $('reset').onclick = () => { S.shared = {}; for (const k of ['own', 'adjust', 'palette', 'colors']) delete S[k][S.id]; sel = null; fill(); draw(); keep(); };

/* ---------- dragging ---------- */
{
  let g = null; const p = $('pic'), here = e => { const r = p.getBoundingClientRect(), k = page.full[2] / r.width; return [(e.clientX - r.left) * k + page.full[0], (e.clientY - r.top) * k + page.full[1]]; };
  const under = ([x, y]) => Object.entries(page.boxes).filter(([id, b]) => page.byId[id].type !== 'fill' && x > b.x - 12 && x < b.x + b.w + 12 && y > b.y - 12 && y < b.y + b.h + 12).sort((a, b) => a[1].w * a[1].h - b[1].w * b[1].h)[0]?.[0];
  p.onpointerdown = e => { if (!page) return; const at = here(e), id = under(at); sel = id || null; mark(); if (!id) return; p.setPointerCapture(e.pointerId); const grp = page.byId[id].group, ids = grp ? page.layers.filter(l => l.group === grp).map(l => l.id) : [id], a = S.adjust[S.id] || {}; g = { at, id, ids: ids.map(i => [i, a[i]?.dx || 0, a[i]?.dy || 0]), moved: false }; };
  p.onpointermove = e => { if (!g) return; const [x, y] = here(e), dx = x - g.at[0], dy = y - g.at[1]; if (!g.moved && Math.hypot(dx, dy) < 8) return; g.moved = true; for (const [i, X, Y] of g.ids) { adjust(i, 'dx', Math.round(X + dx)); adjust(i, 'dy', Math.round(Y + dy)); } };
  p.onpointerup = p.onpointercancel = () => { if (!g) return; const f = page.byId[g.id].field; if (!g.moved && S.tab === 'words' && f) $('f-' + f)?.focus(); else if (S.tab === 'parts') { parts(design(S.id)); $('t-parts').querySelector(`[data-id="${g.id}"]`)?.scrollIntoView({ block: 'nearest' }); } g = null; };
}

/* ---------- Photoshop ---------- */
function payload() {
  const d = design(S.id), p = PW.layout(d, settings(d)), elements = p.out.map(({ rows, ...e }) => { if (e.kind !== 'text') return e; const q = { ...e, fonts: PW.fontInfo(e.font) }; if (q.parts) q.parts = q.parts.map(x => ({ ...x, fonts: PW.fontInfo(x.font) })); return q; });
  return { type: 'place', name: d.name, full: p.full, frame: p.frame, elements, state: { ...S, tab: 'words' } };
}
const wait = on => { for (const b of $('editor').querySelectorAll('footer button')) b.disabled = on; };
$('place').onclick = () => { if (!size) return say('Open a photo in Photoshop first.'); const m = missing(); wait(true); say(m.length ? 'Some fonts are missing, so Photoshop will use others for them.' : 'Placing the words', 0); tell(payload()); };
$('remove').onclick = () => { wait(true); tell({ type: 'remove' }); };
for (const b of $('export').querySelectorAll('button')) b.onclick = () => { wait(true); tell({ type: 'export', format: b.dataset.f }); };

const ON = {
  init(m) { have = new Set(m.fonts); if (m.saved) S = { ...structuredClone(FIRST), ...m.saved }; S.id = design(S.id) ? S.id : ''; S.id ? open(S.id) : home(); },
  async photo(m) {
    best.clear(); if (m.none) { photo = size = docId = null; placed = false; } else { const i = new Image(); i.src = 'data:image/jpeg;base64,' + m.jpeg; await i.decode(); const c = PW.canvas(i.width, i.height); c.getContext('2d').drawImage(i, 0, 0); photo = c; size = m; placed = !!m.state; if (m.doc !== docId && m.state) { S = { ...structuredClone(FIRST), ...m.state }; if (S.id) $('gallery').hidden = true, $('editor').hidden = false; } docId = m.doc; }
    if (S.id) { fill(); draw(); } else home();
  },
  done(m) { wait(false); if (m.label === 'place') { placed = true; say(m.problems?.length ? 'Placed, but not everything worked: ' + m.problems.join('; ') : 'Placed as layers above your photo.', m.problems?.length ? 0 : 5000); } else if (m.label === 'remove') { placed = false; say('The words are gone. Your photo is as it was.'); } else if (m.label === 'export') say(m.cancelled ? '' : 'Saved ' + m.file); if (S.id) fill(); },
  error(m) { wait(false); say(m.text, 0); console.error(m.text); },
};
$('say').onclick = () => say('');
window.addEventListener('message', e => { const m = e.data; if (m && ON[m.type]) ON[m.type](m); });
new ResizeObserver(() => S.id && draw()).observe($('stage'));
$('grid').append(...D.map(d => { const b = el('button', { onclick: () => open(d.id) }, el('canvas', { width: 4, height: 5 }), d.name); b.dataset.id = d.id; return b; }));
PW.init(window.PW_DATA.fonts, window.PW_DATA.files, window.PW_DATA.outlines).then(() => { $('wait').hidden = true; home(); tell({ type: 'ready' }); }).catch(e => { $('wait').textContent = 'The panel could not start: ' + e.message; });
window.PW_PANEL = { payload, get state() { return S; }, on: ON, open };
}
