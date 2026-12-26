#!/usr/bin/env python3
"""Rakit aplikasi satu-file: src/* -> index.html (dipublikasikan sebagai artifact Claude).
Pakai:  python3 tools/build_exercise_images.py   # hanya jika gambar gerakan berubah
        python3 tools/build.py
"""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = os.path.join(ROOT, 'src') + os.sep
sys.path.insert(0, R)
from icons import ICONS, svg
brand = json.load(open(R + 'brand.json'))
t = open(R + 'index.template.html', encoding='utf8').read()
css = open(R + 'style.css', encoding='utf8').read() + "\n" + open(R + 'fig.css', encoding='utf8').read() + "\n" + open(R + 'glass.css', encoding='utf8').read()
ex = ("const ICON=" + json.dumps(ICONS) + ";\nconst ic=n=>'<svg class=\"ic\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">'+ICON[n]+'</svg>';\n"
      + open(R + 'ex.js', encoding='utf8').read() + open(R + 'anat.js', encoding='utf8').read() + open(R + 'exphotos.js', encoding='utf8').read())
app = open(R + 'app.js', encoding='utf8').read()
t = re.sub(r'\{\{ic:(\w+)\}\}', lambda m: svg(m.group(1)), t)
t = t.replace('{{MARK}}', brand['mark']).replace('{{ICON}}', brand['icon'])
for name, val in (('CSS', css), ('EX', ex), ('APP', app)):
    assert '</script' not in val.lower()
    t = t.replace('/*%s*/' % name, val, 1)
out = os.path.join(ROOT, 'index.html')
open(out, 'w', encoding='utf8').write(t)
print(out, len(t), 'bytes')
