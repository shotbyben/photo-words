"""Puts the plugin together: dist/plugin (a folder) and dist/photo-words.ccx (to double-click). Add "private" to include private/built."""
import json, os, shutil, sys, zipfile
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); own = 'private' in sys.argv; out = f'{R}/dist/plugin'
J = lambda p: json.load(open(f'{R}/{p}', encoding='utf-8'))
shutil.rmtree(R + '/dist', ignore_errors=True); shutil.copytree(R + '/plugin', out)
for f in ('expr.js', 'engine.js'): shutil.copy(f'{R}/core/{f}', f'{out}/panel/{f}')
data = dict(designs=[J('designs/' + f) for f in sorted(os.listdir(R + '/designs'))], fonts=J('fonts/fonts.json'), files=J('fonts/panel.json'), outlines=J('fonts/outlines.json')); fonts = [R + '/fonts/files']
if own: data['fonts'] += J('private/built/fonts.json'); data['files'].update(J('private/built/panel.json')); data['outlines'].update(J('private/built/outlines.json')); fonts.append(R + '/private/built/files')
data['fonts'].sort(key=lambda f: f['name']); open(out + '/panel/data.js', 'w', encoding='utf-8').write('window.PW_DATA=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
J1 = dict(files=J('fonts/panel-ja.json'), outlines=J('fonts/outlines-ja.json')); open(out + '/panel/data-ja.js', 'w', encoding='utf-8').write('window.PW_JA=' + json.dumps(J1, ensure_ascii=False, separators=(',', ':')) + ';\n')
def pack(name, src, base=''):
    with zipfile.ZipFile(f'{R}/dist/{name}', 'w', zipfile.ZIP_DEFLATED) as z:
        for s in src:
            for d, _, F in os.walk(s):
                for f in sorted(F): z.write(os.path.join(d, f), base + os.path.relpath(os.path.join(d, f), s))
pack('photo-words.ccx', [out]); pack('photo-words-fonts.zip', fonts, 'Photo Words fonts/')
for f in ('photo-words.ccx', 'photo-words-fonts.zip'): print(f, os.path.getsize(f'{R}/dist/{f}') // 1024, 'KB')
