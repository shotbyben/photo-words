// node tools/photoshop-test.js <photo.jpg>   writes dist/photoshop-test/<nn>-<design>.psjs and .jpg (the panel's preview)
// Open the same photo in Photoshop, then File > Scripts > Browse a .psjs file: it places that design on the active document.
// If something fails, the group's name starts with "PROBLEM".
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core'), fs = require('fs'), path = require('path');
(async () => {
  const photo = process.argv[2], effects = process.argv.includes('effects'), out = path.join(__dirname, '../dist/photoshop-test' + (effects ? '-effects' : '')); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] }), p = await b.newPage({ viewport: { width: 340, height: 800 } });
  await p.addInitScript(() => { window.sent = []; window.PW_TEST = m => window.sent.push(m); }); await p.goto('file://' + path.resolve(__dirname, '../dist/plugin/panel/index.html')); await p.waitForFunction(() => window.sent.some(m => m.type === 'ready'));
  const list = await p.evaluate(async ([jpeg, effects]) => {
    const i = new Image(); i.src = 'data:image/jpeg;base64,' + jpeg; await i.decode(); PW_PANEL.on.init({ fonts: PW.fonts().map(f => f.postScript), saved: { effects, shadows: effects } }); await PW_PANEL.on.photo({ jpeg, width: i.width, height: i.height, doc: 1 }); const r = [];
    for (const d of PW_DATA.designs) { PW_PANEL.open(d.id); await new Promise(r => setTimeout(r, 60)); const c = document.createElement('canvas'), q = document.getElementById('cv'); const m = PW_PANEL.payload(), st = document.getElementById('stage'); st.style.cssText = 'flex:none;height:1400px;width:1000px'; await new Promise(r => setTimeout(r, 120)); c.width = q.width; c.height = q.height; c.getContext('2d').drawImage(q, 0, 0); r.push({ id: d.id, m, jpg: c.toDataURL('image/jpeg', .9).split(',')[1] }); } return r;
  }, [fs.readFileSync(photo).toString('base64'), effects]); await b.close();
  const code = fs.readFileSync(path.join(__dirname, '../plugin/place.js'), 'utf8').replace(/^module\.exports.*$/m, '');
  list.forEach(({ id, m, jpg }, i) => { const n = String(i + 1).padStart(2, '0') + '-' + id; fs.writeFileSync(`${out}/${n}.jpg`, Buffer.from(jpg, 'base64')); fs.writeFileSync(`${out}/${n}.psjs`, code + `\nasync function main() { const doc = app.activeDocument; let text = ''; try { const r = await apply(doc, ${JSON.stringify(m)}); text = r.problems.join(' | '); } catch (e) { text = String((e && e.message) || e); } if (text) await core.executeAsModal(async () => { const l = await doc.createLayerGroup({ name: 'PROBLEM ' + text.slice(0, 200) }); }, { commandName: 'note' }); }\nawait main();\n`); });
  console.log(list.length, 'scripts in', out);
})();
