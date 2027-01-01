/* Runs inside Photoshop: passes messages between the panel and the document. */
const { app, action, core } = require('photoshop');
const { storage } = require('uxp');
const place = require('./place.js');
const view = document.getElementById('panel'), fs = storage.localFileSystem, STATE = 'state.json';
const send = m => view.postMessage(m);
let busy = false, later = null;

let seen, tries = 0; // the document the panel is showing; undefined until the panel is ready
async function photo() {
  const doc = app.activeDocument, id = doc ? doc.id : null; if (id !== seen) tries = 0; seen = id; if (!doc) return send({ type: 'photo', none: true });
  try { send({ type: 'photo', ...(await place.snapshot(doc)) }); tries = 0; } catch (e) { console.error(e); if (++tries < 4) return refresh(); send({ type: 'error', text: 'The photo could not be read: ' + (e.message || e) }); }
}
/* Photoshop doesn't announce every way of opening or switching documents, so look for a change as well */
setInterval(() => { if (busy || seen === undefined) return; const doc = app.activeDocument; if ((doc ? doc.id : null) !== seen) refresh(); }, 1500);
const refresh = () => { clearTimeout(later); later = setTimeout(() => (busy ? refresh() : photo()), 350); };
const fonts = () => [...app.fonts].map(f => f.postScriptName);
async function work(label, fn) { if (busy) return; busy = true; try { const r = await fn(); send({ type: 'done', label, ...(r || {}) }); } catch (e) { console.error(e); send({ type: 'error', text: (e && e.message) || String(e) }); } finally { busy = false; } }

const DO = {
  async ready() { let saved = null; try { const f = await (await fs.getDataFolder()).getEntry(STATE); saved = JSON.parse(await f.read()); } catch (e) {} send({ type: 'init', saved, fonts: fonts() }); await photo(); },
  refresh: photo,
  async keep({ state }) { const f = await (await fs.getDataFolder()).createFile(STATE, { overwrite: true }); await f.write(JSON.stringify(state)); },
  place: m => work('place', () => place.apply(app.activeDocument, m)),
  subject: m => work('subject', async () => ({ subject: await place.subject(app.activeDocument, m.what) })),
  remove: () => work('remove', () => place.remove(app.activeDocument)),
  export: m => work('export', () => place.save(app.activeDocument, m.format)),
};
window.addEventListener('message', e => { const m = e.data; if (m && DO[m.type]) Promise.resolve(DO[m.type](m)).catch(x => { console.error(x); send({ type: 'error', text: x.message || String(x) }); }); });
action.addNotificationListener(['open', 'select', 'close', 'newDocument', 'crop', 'imageSize', 'canvasSize', 'rotateEventEnum'], (name, d) => { if (busy) return; if (name === 'select' && !(d && d._target && d._target[0] && d._target[0]._ref === 'document')) return; refresh(); });
