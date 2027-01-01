/* Turns the list made by the panel into Photoshop layers. The photo's own layer is never changed. */
const { app, core, action, imaging, constants } = require('photoshop');
const { storage } = require('uxp');
const run = (...d) => action.batchPlay(d, {}).then(r => { const bad = r.find(q => q && q._obj === 'error'); if (bad) throw Error(bad.message); return r; });
const px = v => ({ _unit: 'pixelsUnit', _value: v }), pc = v => ({ _unit: 'percentUnit', _value: v }), en = (t, v) => ({ _enum: t, _value: v });
const HERE = { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }, KEY = 'photoWords', HEB = /[\u0590-\u05FF]/, CJK = /[\u3000-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uFF01-\uFFEF]/;

/* sRGB to Lab, so the color is right in every document profile */
function lab(hex) {
  const f = v => (v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92), [r, g, b] = [1, 3, 5].map(i => f(parseInt(hex.slice(i, i + 2), 16) / 255)), h = t => (t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = h((.4360747 * r + .3850649 * g + .1430804 * b) / .96422), y = h(.2225045 * r + .7168786 * g + .0606169 * b), z = h((.0139322 * r + .0971045 * g + .7141733 * b) / .82521);
  return { _obj: 'labColor', luminance: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}
const modal = (name, fn) => core.executeAsModal(async ctx => { const doc = app.activeDocument, h = await ctx.hostControl.suspendHistory({ documentID: doc.id, name }); let ok = false; try { const r = await fn(ctx); ok = true; return r; } finally { await ctx.hostControl.resumeHistory(h, ok); } }, { commandName: name });

/* ---------- finding our group again ---------- */
async function note(id) { try { const [r] = await action.batchPlay([{ _obj: 'get', _target: [{ _property: 'generatorSettings' }, { _ref: 'layer', _id: id }], property: KEY }], {}); const s = r && r.generatorSettings; const j = s && (s.json || (s[KEY] && s[KEY].json)); return j ? JSON.parse(j) : null; } catch (e) { return null; } }
const mark = (id, data) => run({ _obj: 'set', _target: [{ _ref: 'property', _property: 'generatorSettings' }, { _ref: 'layer', _id: id }], to: { _obj: KEY, json: JSON.stringify(data) }, property: KEY });
async function find(doc) { for (const l of doc.layers) if (l.kind === constants.LayerKind.GROUP && l.name.startsWith('Words: ')) { const m = await note(l.id); if (m) return { layer: l, meta: m }; } return null; }

/* a small picture of the photo for the panel, without the words */
async function snapshot(doc) {
  return core.executeAsModal(async ctx => {
    const old = await find(doc), was = old && old.layer.visible, h = old && await ctx.hostControl.suspendHistory({ documentID: doc.id, name: 'Look at the photo' });
    try {
      if (old) old.layer.visible = false; const r = old ? old.meta.photo : [0, 0, doc.width, doc.height], w = Math.min(1100, r[2]);
      const { imageData } = await imaging.getPixels({ documentID: doc.id, sourceBounds: { left: r[0], top: r[1], right: r[0] + r[2], bottom: r[1] + r[3] }, targetSize: { width: w, height: Math.round(w * r[3] / r[2]) }, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1', componentSize: 8, applyAlpha: true });
      const jpeg = await imaging.encodeImageData({ imageData, base64: true }); imageData.dispose(); return { jpeg, width: r[2], height: r[3], doc: doc.id, title: doc.title, state: old ? old.meta.state : null };
    } finally { if (old) { old.layer.visible = was; await ctx.hostControl.resumeHistory(h, false); } }
  }, { commandName: 'Look at the photo' });
}

/* ---------- the person or thing in the photo ---------- */
const CH = 'Photo Words subject', SEL = { _ref: 'channel', _property: 'selection' };
/* Select Sky is not available while a hidden layer or a group is the active one */
const only = (doc, list) => { doc.activeLayers.forEach(l => { l.selected = false; }); list.forEach(l => { l.selected = true; }); };
const onPhoto = doc => { const l = [...doc.layers].reverse().find(l => l.visible && l.kind !== constants.LayerKind.GROUP); if (l) only(doc, [l]); };
/* Photoshop's selection is a little transparent in the last rows along the photo's edges, and making it smaller widens that: there it takes the values from just inside */
function sides(g, w, h, n) {
  n = Math.min(n, w >> 1, h >> 1); for (let y = 0; y < h; y++) for (let i = 0; i < n; i++) { const r = y * w; g[r + i] = Math.max(g[r + i], g[r + n]); g[r + w - 1 - i] = Math.max(g[r + w - 1 - i], g[r + w - 1 - n]); }
  for (let i = 0; i < n; i++) for (let x = 0; x < w; x++) { g[i * w + x] = Math.max(g[i * w + x], g[n * w + x]); g[(h - 1 - i) * w + x] = Math.max(g[(h - 1 - i) * w + x], g[(h - 1 - n) * w + x]); } return g;
}
/* the selection as gray values for a part of the document */
async function selected(doc, [x, y, w, h], W, H) { const got = await imaging.getSelection({ documentID: doc.id, sourceBounds: { left: x, top: y, right: x + w, bottom: y + h } }), im = got.imageData, d = await im.getData({ chunky: false }), b = got.sourceBounds || { left: x, top: y }, g = fit(d, im.width, im.height, b.left - x, b.top - y, W, H, w / W); im.dispose(); return g; }
/* selects what stands in front: the person or main thing, or everything except the sky */
const pick = async what => { if (what === 'sky') { await run({ _obj: 'selectSky', sampleAllLayers: true }); await run({ _obj: 'inverse' }); } else await run({ _obj: 'autoCutout', sampleAllLayers: true }); }, drop = () => run({ _obj: 'set', _target: [SEL], to: en('ordinal', 'none') }).catch(() => {});
function b64(u) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', o = []; for (let i = 0; i < u.length; i += 3) { const n = (u[i] << 16) | ((u[i + 1] || 0) << 8) | (u[i + 2] || 0); o.push(A[n >> 18] + A[(n >> 12) & 63] + (i + 1 < u.length ? A[(n >> 6) & 63] : '=') + (i + 2 < u.length ? A[n & 63] : '=')); } return o.join(''); }
/* Photoshop gives only the part of the picture that holds the selection. Puts it back in its place, in a picture of w x h;
   f: how many pixels of the document one pixel of that picture stands for */
function fit(d, dw, dh, left, top, w, h, f) {
  const k = d.BYTES_PER_ELEMENT === 1 ? 1 : d.BYTES_PER_ELEMENT === 2 ? 1 / 128.5 : 255, g = new Uint8Array(w * h), n = Math.max(1, Math.min(4, Math.round(f)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = Math.floor((x + (i + .5) / n) * f - left), Y = Math.floor((y + (j + .5) / n) * f - top); if (X >= 0 && Y >= 0 && X < dw && Y < dh) s += d[Y * dw + X]; } g[y * w + x] = Math.min(255, s / n / n * k); }
  return g;
}
/* Photoshop's own Select Subject, as a small gray picture for the panel; the document is put back as it was */
async function subject(doc, what) {
  return core.executeAsModal(async ctx => {
    const old = await find(doc), active = [...doc.activeLayers], h = await ctx.hostControl.suspendHistory({ documentID: doc.id, name: 'Find the subject' });
    try {
      if (old) old.layer.visible = false; const r = old ? old.meta.photo : [0, 0, doc.width, doc.height], w = Math.min(1100, r[2]), H = Math.round(w * r[3] / r[2]); onPhoto(doc); await pick(what);
      const g = await selected(doc, r, w, H); return { doc: doc.id, what: what || 'subject', width: w, height: H, data: b64(g) };
    } finally { await ctx.hostControl.resumeHistory(h, false); try { only(doc, active); } catch (x) { console.warn('active layer', x); } }
  }, { commandName: 'Find the subject' });
}

/* ---------- canvas ---------- */
const canvas = (w, h, x, y) => run({ _obj: 'canvasSize', width: px(w), height: px(h), horizontal: en('horizontalLocation', x), vertical: en('verticalLocation', y), canvasExtensionColorType: en('canvasExtensionColorType', 'white') });
/* paper around the photo: the canvas grows, the photo keeps every pixel */
async function grow(doc, [l, t, r, b]) { if (l || t) await canvas(doc.width + l, doc.height + t, 'right', 'bottomEnum'); if (r || b) await canvas(doc.width + r, doc.height + b, 'left', 'top'); }
async function clear(doc) {
  const old = await find(doc); if (!old) return false; const p = old.meta.photo; await run({ _obj: 'delete', _target: [{ _ref: 'layer', _id: old.layer.id }], deleteContained: true }); /* layer.delete() leaves the words behind */
  if (p[0] || p[1]) await canvas(doc.width - p[0], doc.height - p[1], 'right', 'bottomEnum'); if (doc.width !== p[2] || doc.height !== p[3]) await canvas(p[2], p[3], 'left', 'top'); return true;
}

/* ---------- one element at a time ---------- */
const box = l => { const b = l.boundsNoEffects; return { x: b.left, y: b.top, w: b.right - b.left, h: b.bottom - b.top }; };
const active = () => app.activeDocument.activeLayers[0];
function runs(text, fonts, style, at = 0) { // Latin, Hebrew and Japanese letters each get their own font; digits, spaces and signs keep the design's font, as in the preview
  const out = []; let from = 0, now = null; const flush = to => { if (to > from) out.push({ _obj: 'textStyleRange', from: at + from, to: at + to, textStyle: { _obj: 'textStyle', fontPostScriptName: now === 'hebrew' ? fonts.hebrew : now === 'japanese' ? fonts.japanese : fonts.font, ...style, ...(now === 'japanese' ? { autoKern: en('autoKern', 'manual') } : {}) } }); from = to; };
  for (let i = 0; i < text.length; i++) { const h = HEB.test(text[i]) ? 'hebrew' : CJK.test(text[i]) ? 'japanese' : 'latin'; if (now !== null && h !== now) flush(i); now = h; } flush(text.length); return out;
}
async function textLayer(e, k) {
  const size = e.size * k, S = (z, track, more = {}) => ({ size: px(z), autoLeading: false, leading: px(e.leading * e.size * e.stretch * k), tracking: Math.round(track * 1000), verticalScale: 100 * e.stretch, horizontalScale: 100, autoKern: en('autoKern', 'metricsKern'), color: lab(e.color), ...more });
  let string, styles = [];
  if (e.parts) { string = ''; e.parts.forEach((p, i) => { const last = i === e.parts.length - 1, st = S(size * p.scale, HEB.test(p.text) ? 0 : p.tracking, p.drop ? { baselineShift: px(-p.drop * size * e.stretch) } : {}), body = last ? p.text : p.text.slice(0, -1); styles.push(...runs(body, p.fonts, st, string.length)); string += body; if (!last) { styles.push(...runs(p.text.slice(-1), p.fonts, { ...st, tracking: Math.round((p.track ?? p.gap / p.scale) * 1000) }, string.length)); string += p.text.slice(-1); } }); }
  else { string = e.lines.join('\r'); let at = 0; e.lines.forEach((t, i) => { const s = i < e.lines.length - 1 ? t + '\r' : t; styles.push(...runs(s, e.fonts, S(size, HEB.test(t) ? 0 : e.tracking), at)); at += s.length; }); } // like the preview: no letter space in Hebrew lines
  const wide = e.column && e.justify, al = e.align < .25 ? 'left' : e.align > .75 ? 'right' : 'center', flip = { left: 'right', right: 'left', center: 'center' }, paragraphs = []; let from = 0; const lines = e.parts ? [string] : e.lines;
  /* in a right-to-left paragraph Photoshop's 'left' is the start of the line, on the right */
  lines.forEach((t, i) => { const to = from + t.length + (i < lines.length - 1 ? 1 : 0), rtl = HEB.test(t), full = wide && /\s/.test(t) && (i < lines.length - 1 || e.justify === 'all'); paragraphs.push({ _obj: 'paragraphStyleRange', from, to, paragraphStyle: { _obj: 'paragraphStyle', align: en('alignmentType', full ? 'justifyAll' : wide ? 'left' : rtl ? flip[al] : al), hyphenate: false, directionType: en('directionType', rtl ? 'dirRightToLeft' : 'dirLeftToRight') } }); from = to; });
  const doc = app.activeDocument, x = e.box.x * k, y = e.box.y * k, shape = wide ? { _obj: 'textShape', char: en('char', 'box'), orientation: en('orientation', 'horizontal'), bounds: { _obj: 'rectangle', top: px(0), left: px(0), bottom: px(e.box.h * k + size * 2), right: px(e.box.w * k * 1.004) } } : { _obj: 'textShape', char: en('char', 'paint'), orientation: en('orientation', 'horizontal') };
  await run({ _obj: 'make', _target: [{ _ref: 'textLayer' }], using: { _obj: 'textLayer', textKey: string, textClickPoint: { _obj: 'paint', horizontal: pc(Math.max(0, Math.min(99, x / doc.width * 100))), vertical: pc(Math.max(0, Math.min(99, y / doc.height * 100))) }, antiAlias: en('antiAliasType', 'antiAliasSmooth'), textShape: [shape], textStyleRange: styles, paragraphStyleRange: paragraphs } });
  const l = active(), want = { x: e.ink.x * k, y: e.ink.y * k, w: e.ink.w * k, h: e.ink.h * k }; let b = box(l); if (!b.w || !b.h) return l;
  const s = want.w / b.w; if (!wide && Math.abs(want.w - b.w) > Math.max(2, want.w * .008)) { await l.scale(s * 100, s * 100); b = box(l); }
  await l.translate(want.x + want.w / 2 - (b.x + b.w / 2), want.y + want.h / 2 - (b.y + b.h / 2)); return l;
}
/* Photoshop closes open lines when each one is its own path component, so all lines go into one.
   parts: lists of ['M',x,y] ['L',x,y] ['C',…] ['Z'] */
function component(path, k) {
  const subs = []; let cur = null; const P = (x, y) => ({ _obj: 'paint', horizontal: px(x * k), vertical: px(y * k) }), end = () => { if (cur) { const p = cur.pts; if (cur.closed && p.length > 1) { const a = p[0], z = p[p.length - 1]; if (Math.abs(a.at[0] - z.at[0]) < 1e-3 && Math.abs(a.at[1] - z.at[1]) < 1e-3) { a.in = z.in; p.pop(); } } subs.push(cur); } cur = null; };
  for (const s of path) { if (s[0] === 'M') { end(); cur = { closed: false, pts: [{ at: [s[1], s[2]] }] }; } else if (s[0] === 'L') cur.pts.push({ at: [s[1], s[2]] }); else if (s[0] === 'C') { cur.pts[cur.pts.length - 1].out = [s[1], s[2]]; cur.pts.push({ at: [s[5], s[6]], in: [s[3], s[4]] }); } else { cur.closed = true; end(); } } end();
  return { _obj: 'pathComponent', shapeOperation: en('shapeOperation', 'add'), subpathListKey: subs.map(q => ({ _obj: 'subpathsList', closedSubpath: q.closed, points: q.pts.map(p => ({ _obj: 'pathPoint', anchor: P(...p.at), forward: P(...(p.out || p.at)), backward: P(...(p.in || p.at)), smooth: false })) })) };
}
const solid = hex => ({ _obj: 'solidColorLayer', color: lab(hex) });
const noPath = () => action.batchPlay([{ _obj: 'delete', _target: [{ _ref: 'path', _property: 'workPath' }] }], {}).catch(() => {});
async function shapeLayer(e, k) {
  await run({ _obj: 'set', _target: [{ _ref: 'path', _property: 'workPath' }], to: { _obj: 'pathClass', pathComponents: e.stroke && !e.fill ? [component(e.parts.flat(), k)] : e.parts.map(p => component(p, k)) } });
  const using = { _obj: 'contentLayer', type: solid(e.fill || e.stroke) };
  using.strokeStyle = e.stroke ? { _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: false, strokeStyleLineWidth: px(e.width * k), strokeStyleLineDashOffset: { _unit: 'pointsUnit', _value: 0 }, strokeStyleMiterLimit: 100, strokeStyleLineCapType: en('strokeStyleLineCapType', 'strokeStyleRoundCap'), strokeStyleLineJoinType: en('strokeStyleLineJoinType', 'strokeStyleRoundJoin'), strokeStyleLineAlignment: en('strokeStyleLineAlignment', 'strokeStyleAlignCenter'), strokeStyleScaleLock: false, strokeStyleStrokeAdjust: false, strokeStyleLineDashSet: [], strokeStyleBlendMode: en('blendMode', 'normal'), strokeStyleOpacity: pc(100), strokeStyleContent: solid(e.stroke), strokeStyleResolution: app.activeDocument.resolution } : { _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: false, fillEnabled: true };
  await run({ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using }); const l = active(); await noPath(); return l;
}
async function effects(l, e, k) {
  const fx = { _obj: 'layerEffects', scale: pc(100) }; let any = false; const width = (e.outline || Math.max(0, ...(e.parts || []).map(p => p.outline || 0))) * e.size * k;
  if (e.kind === 'text' && width >= .6) { any = true; fx.frameFX = { _obj: 'frameFX', enabled: true, present: true, showInDialog: true, style: en('frameStyle', 'centeredFrame'), paintType: en('frameFill', 'solidColor'), mode: en('blendMode', 'normal'), opacity: pc(100), size: px(Math.max(1, Math.round(width))), color: lab(e.outlineColor || e.color), overprint: false }; }
  if (e.shadow) { any = true; fx.dropShadow = { _obj: 'dropShadow', enabled: true, present: true, showInDialog: true, mode: en('blendMode', 'multiply'), color: lab('#000000'), opacity: pc(e.shadow * 100), useGlobalAngle: false, localLightingAngle: { _unit: 'angleUnit', _value: 90 }, distance: px(2 * k), chokeMatte: px(0), blur: px(e.shadowBlur * k), noise: pc(0), antiAlias: false, transferSpec: { _obj: 'shapeCurveType', name: 'Linear' }, layerConceals: true }; }
  if (any) await run({ _obj: 'set', _target: [{ _ref: 'property', _property: 'layerEffects' }, HERE], to: fx }); if (e.outlineOnly) l.fillOpacity = 0;
}
/* a hole in the paper: Photoshop's own knockout, so the words stay words. tint: how much of the layer's own color covers the photo in it */
const punch = e => run({ _obj: 'set', _target: [HERE], to: { _obj: 'layer', knockout: en('knockout', 'shallow'), fillOpacity: pc((e.tint || 0) * 100) } });
/* gray mask from a function of the position; v is 0 to 1 */
async function mask(doc, l, f, [x0, y0, w, h]) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); w = Math.min(doc.width - x0, Math.ceil(w)); h = Math.min(doc.height - y0, Math.ceil(h)); const d = new Uint8Array(w * h); f(d, w, h, x0, y0);
  await run({ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: en('userMaskEnabled', 'hideAll') }).catch(() => {});
  const imageData = await imaging.createImageDataFromBuffer(d, { width: w, height: h, components: 1, chunky: false, colorSpace: 'Grayscale', colorProfile: 'Gray Gamma 2.2' }); await imaging.putLayerMask({ documentID: doc.id, layerID: l.id, kind: 'user', imageData, replace: true, targetBounds: { left: x0, top: y0 } }); imageData.dispose();
}
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
/* small holes, like worn print */
async function wear(doc, l, amount, k) {
  const b = box(l), t = 560 * k; await mask(doc, l, (d, w, h, x0, y0) => { d.fill(255); const r = seeded(5); for (let i = 0; i < 2600; i++) { const s = (r() ** 9 * 5 + .35) * .8 * k, a = .4 + r() * .6, cx = r() * t, cy = r() * t, ry = s * (.4 + r()), q = r() * 3, C = Math.cos(q), S = Math.sin(q), m = Math.max(s, ry), v = 255 * (1 - a * amount); for (let oy = cy + Math.floor((y0 - m - cy) / t) * t; oy < y0 + h + m; oy += t) for (let ox = cx + Math.floor((x0 - m - cx) / t) * t; ox < x0 + w + m; ox += t) for (let y = Math.max(0, Math.ceil(oy - m - y0)); y < Math.min(h, oy + m - y0); y++) for (let x = Math.max(0, Math.ceil(ox - m - x0)); x < Math.min(w, ox + m - x0); x++) { const u = x + x0 - ox, z = y + y0 - oy; if (((u * C + z * S) / s) ** 2 + ((-u * S + z * C) / ry) ** 2 <= 1) d[y * w + x] = Math.min(d[y * w + x], v); } } }, [b.x - 2, b.y - 2, b.w + 4, b.h + 4]);
}
async function fillLayer(hex, blend, opacity) { await noPath(); await run({ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using: { _obj: 'contentLayer', type: solid(hex) } }); const l = active(); if (blend && blend !== 'normal') l.blendMode = constants.BlendMode[blend.toUpperCase()]; if (opacity != null) l.opacity = opacity * 100; return l; }
/* a picture of everything visible, as a new layer. Photoshop refuses to merge when there is only one layer, so that one is copied */
async function flat() { await run({ _obj: 'mergeVisible', duplicate: true }).catch(() => run({ _obj: 'duplicate', _target: [HERE] })); return active(); }
async function element(doc, e, k, O) {
  const all = [0, 0, doc.width, doc.height]; let l;
  if (e.kind === 'text') { l = await textLayer(e, k); await effects(l, e, k); if (e.rotation) await l.rotate(e.rotation, constants.AnchorPosition.MIDDLECENTER); }
  else if (e.kind === 'shape') { l = await shapeLayer(e, k); if (e.blend) l.blendMode = constants.BlendMode[e.blend.toUpperCase()]; }
  else if (e.kind === 'tone') l = await fillLayer(e.color, e.blend, e.opacity);
  else if (e.kind === 'shade') { l = await fillLayer(e.color); await mask(doc, l, (d, w, h) => { const r = seeded(9); for (let y = 0; y < h; y++) { const t = Math.min(1, Math.max(0, (y / k - e.from) / (e.to - e.from))), v = 255 * e.strength * (1 - t) ** 1.6; for (let x = 0; x < w; x++) d[y * w + x] = v + r(); } }, all); }
  else if (e.kind === 'glow') { l = await fillLayer(e.color); await mask(doc, l, (d, w, h) => { const r = seeded(9); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = Math.min(1, Math.max(0, (Math.hypot(x / k - e.x, y / k - e.y) - e.inner) / (e.outer - e.inner))); d[y * w + x] = 255 * e.strength * (1 - t) + (t < 1 ? r() : 0); } }, all); }
  else if (e.kind === 'sheet') l = e.all ? await fillLayer(e.color) : await shapeLayer({ ...e, fill: e.color }, k);
  else if (e.kind === 'mosaic') { l = await flat(); const c = Math.round(e.cell * k); await run({ _obj: 'mosaic', cellSize: px(c) }); await mask(doc, l, (d, w, h) => { for (const [x, y] of e.cells) for (let b = y * c; b < Math.min(h, y * c + c); b++) d.fill(255, b * w + Math.min(w, x * c), b * w + Math.min(w, x * c + c)); }, all); }
  else if (e.kind === 'grain') { l = await doc.createLayer({ name: 'grain' }); await run({ _obj: 'fill', using: en('fillContents', 'gray'), opacity: pc(100), mode: en('blendMode', 'normal') }, { _obj: 'addNoise', distort: en('distort', 'gaussianDistribution'), noise: pc(40), monochromatic: true }, { _obj: 'gaussianBlur', radius: px(Math.max(.3, k * .45)) }); l.blendMode = constants.BlendMode.OVERLAY; l.opacity = e.strength * (e.sheet ? 30 : 100); if (e.sheet && e.parts) { const p = e.parts[0]; await mask(doc, l, d => d.fill(255), [p[0][1] * k, p[0][2] * k, (p[1][1] - p[0][1]) * k, (p[2][2] - p[1][2]) * k]); } }
  else if (e.kind === 'blur') { l = await flat(); await run({ _obj: 'gaussianBlur', radius: px(e.amount * k * .36) }); const [x, y, w, h] = e.rect.map(v => v * k), q = (e.except || [0, 0, 0, 0]).map(v => v * k); await mask(doc, l, (d, W, H, x0, y0) => { for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) { const u = a + x0, v = b + y0; d[b * W + a] = u >= q[0] && u < q[0] + q[2] && v >= q[1] && v < q[1] + q[3] ? 0 : 255; } }, [x, y, w, h]); }
  if (e.punch) await punch(e); if (e.wear) await wear(doc, l, e.wear, k); if (e.opacity != null && e.kind !== 'tone') l.opacity = e.opacity * 100; l.name = e.kind === 'text' ? `${e.name}: ${(e.lines || []).join(' ').slice(0, 40)}` : e.name; return l;
}

/* m: { name, full:[x,y,w,h], frame:[x,y,w,h], elements, state } in design units */
async function apply(doc, m) {
  if (!doc) throw Error('Open a photo in Photoshop first.'); if (doc.mode === constants.DocumentMode.BITMAP || doc.mode === constants.DocumentMode.INDEXEDCOLOR) throw Error('Change the picture to RGB first (Image > Mode).');
  return modal('Photo Words: ' + m.name, async ctx => {
    await clear(doc); const w = doc.width, h = doc.height, k = w / m.frame[2], pad = [m.frame[0] - m.full[0], m.frame[1] - m.full[1], m.full[0] + m.full[2] - m.frame[0] - m.frame[2], m.full[1] + m.full[3] - m.frame[1] - m.frame[3]].map(v => Math.max(0, Math.round(v * k))); const sheet = m.elements.some(e => e.sheet), problems = []; let edge = null, deep = m.cut !== null && m.elements.some(e => e.behind); if (deep) try { onPhoto(doc); await pick(m.cut); if (sheet) try { const n = Math.ceil(w / 900); await doc.selection.contract(n); edge = sides(await selected(doc, [0, 0, w, h], w, h), w, h, n + 4); } catch (x) { console.warn('edge', x); } /* on paper a rim of the old background would show */ await run({ _obj: 'duplicate', _target: [SEL], name: CH }); await drop(); } catch (x) { deep = false; problems.push('Photoshop could not find what stands in front: ' + (x.message || x)); } await grow(doc, pad);
    const off = [pad[0] / k - m.frame[0], pad[1] / k - m.frame[1]], move = e => { const q = { ...e }, S = (o, f = ['x', 'y']) => { const r = { ...o }; r[f[0]] += off[0]; r[f[1]] += off[1]; return r; }; if (q.box) q.box = S(q.box); if (q.ink) q.ink = S(q.ink); if (q.rect) q.rect = [q.rect[0] + off[0], q.rect[1] + off[1], q.rect[2], q.rect[3]]; if (q.except) q.except = [q.except[0] + off[0], q.except[1] + off[1], q.except[2], q.except[3]]; if (q.from != null) { q.from += off[1]; q.to += off[1]; } if (q.inner != null) { q.x += off[0]; q.y += off[1]; } if (q.parts && q.kind !== 'text') q.parts = q.parts.map(p => p.map(s => s.map((v, i) => (i ? v + off[(i + 1) % 2] : v)))); return q; };
    const top = doc.layers[0]; doc.activeLayers.forEach(l => { l.selected = false; }); top.selected = true; const made = [], back = [];
    for (let i = 0; i < m.elements.length; i++) { const e = m.elements[i]; ctx.reportProgress({ value: i / m.elements.length, commandName: 'Placing ' + e.name }); try { const l = await element(doc, move(e), k, off); if (made.length) { try { await l.move(made[made.length - 1], constants.ElementPlacement.PLACEBEFORE); } catch (x) { console.warn('order', e.name, x); } } made.push(l); if (e.behind) back.push(l); } catch (x) { console.error(e.name, x); problems.push(e.name + ': ' + (x.message || x)); } }
    if (deep || sheet) try { // the words that go behind the subject share one mask, on their own group; paper needs a group too, for its holes
      if (back.length) { const at = made.indexOf(back[0]), g = await doc.createLayerGroup({ name: sheet ? 'Paper' : 'Behind the subject', fromLayers: back }); made.splice(0, made.length, ...made.filter(l => !back.includes(l))); made.splice(at, 0, g); g.selected = true; if (deep) await run({ _obj: 'select', _target: [{ _ref: 'layer', _id: g.id }], makeVisible: false }, { _obj: 'set', _target: [SEL], to: { _ref: 'channel', _name: CH } }, { _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: en('userMaskEnabled', 'hideSelection') }); if (deep && edge) try { await mask(doc, g, (d, W, H) => { d.fill(255); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[(y + pad[1]) * W + x + pad[0]] = 255 - edge[y * w + x]; }, [0, 0, doc.width, doc.height]); } catch (x) { console.warn('edge', x); } }
    } catch (x) { console.error(x); problems.push('Words behind the subject: ' + (x.message || x)); } finally { await drop(); if (deep) await run({ _obj: 'delete', _target: [{ _ref: 'channel', _name: CH }] }).catch(() => {}); }
    if (!made.length) throw Error('Nothing could be placed. ' + problems.join('; ')); const g = await doc.createLayerGroup({ name: 'Words: ' + m.name, fromLayers: made }); await mark(g.id, { photo: [pad[0], pad[1], w, h], state: m.state }); return { problems };
  });
}
const remove = doc => modal('Remove Photo Words', () => clear(doc));

/* a flat copy at full size, in the document's own profile and bit depth */
const AS = { tif: { _obj: 'TIFF', byteOrder: en('platform', 'IBMPC') }, png: { _obj: 'PNGFormat', method: en('PNGMethod', 'moderate'), embedIccProfileLastState: en('embedOff', 'embedOn') }, jpg: { _obj: 'JPEG', extendedQuality: 12, matteColor: en('matteColor', 'none') } };
/* not doc.saveAs: it has no TIFF, and its PNG and JPEG come out without the color profile */
const write = (doc, file, ext) => core.executeAsModal(() => run({ _obj: 'save', as: AS[ext], in: { _path: storage.localFileSystem.createSessionToken(file), _kind: 'local' }, documentID: doc.id, copy: true, layers: false, alphaChannels: false, embedProfiles: true, lowerCase: true }), { commandName: 'Save a copy' });
async function save(doc, format) {
  if (!doc) throw Error('Open a photo in Photoshop first.'); const base = doc.title.replace(/\.[^.]+$/, '') + '-words', ext = { tif: 'tif', png: 'png', jpg: 'jpg' }[format]; const file = await storage.localFileSystem.getFileForSaving(`${base}.${ext}`, { types: [ext] }); if (!file) return { cancelled: true };
  await write(doc, file, ext); return { file: file.name };
}
module.exports = { snapshot, subject, apply, remove, save, find, lab, component, fit };
