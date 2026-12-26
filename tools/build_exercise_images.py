#!/usr/bin/env python3
"""Ubah gambar gerakan menjadi WebP kecil dan tanam ke aplikasi (src/exphotos.js).
Pakai:  python3 tools/build_exercise_images.py [--src exercise-images] [--size 320] [--quality 80]
"""
import argparse, base64, json, os, re, subprocess, sys
import cv2, numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument('--src', default=os.path.join(ROOT, 'exercise-images'))
ap.add_argument('--size', type=int, default=288)
ap.add_argument('--quality', type=int, default=70)
a = ap.parse_args()

js = open(os.path.join(ROOT, 'src', 'ex.js'), encoding='utf8').read()
node = "const f=new Function(require('fs').readFileSync(process.argv[1],'utf8')+';return EXERCISES.map(e=>({id:e.id,n:e.n,frames:(resolveEx(e).poses||[]).length}))');console.log(JSON.stringify(f()))"
lib = {e['id']: e for e in json.loads(subprocess.check_output(['node', '-e', node, os.path.join(ROOT, 'src', 'ex.js')]))}

files = {}
for fn in sorted(os.listdir(a.src)):
    m = re.match(r'^([a-z0-9_]+)_([12])\.(png|jpe?g|webp)$', fn, re.I)
    if m: files.setdefault(m.group(1), {})[int(m.group(2))] = fn
out, total, warn = {}, 0, []
for gid, fr in sorted(files.items()):
    if gid not in lib:
        warn.append('ID tidak dikenal (dilewati): %s' % gid); continue
    if 1 not in fr:
        warn.append('%s: ada _2 tapi tidak ada _1 (dilewati)' % gid); continue
    need = max(1, lib[gid]['frames'])
    if len(fr) < need: warn.append('%s: butuh %d gambar, baru ada %d' % (gid, need, len(fr)))
    arr, ims = [], []
    for k in sorted(fr):
        im = cv2.imread(os.path.join(a.src, fr[k]), cv2.IMREAD_UNCHANGED)
        if im is None: warn.append('%s tidak bisa dibaca' % fr[k]); continue
        if im.ndim == 2: im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
        if im.shape[2] == 4:
            al = im[..., 3:4].astype(np.float32) / 255
            im = (im[..., :3] * al + 255 * (1 - al)).astype(np.uint8)
        # latar putih -> transparan (alpha halus di tepi, sisa putih di tepi dibuang)
        mn = im.min(axis=2).astype(np.float32)
        al = 1 - np.clip((mn - 232) / (252 - 232), 0, 1)
        fg = np.clip((im.astype(np.float32) - 255 * (1 - al[..., None])) / np.maximum(al, 1e-3)[..., None], 0, 255)
        fg[al >= 0.999] = im[al >= 0.999]
        im = np.dstack([fg, al * 255]).astype(np.uint8)
        ims.append(im)
    if ims:
        # potong ruang kosong; bbox gabungan semua frame supaya awal/akhir tidak bergeser
        H, W = ims[0].shape[:2]
        ys, xs = [], []
        for im in ims:
            yy, xx = np.where(im[..., 3] > 24)
            if len(yy): ys += [yy.min(), yy.max()]; xs += [xx.min(), xx.max()]
        if ys:
            y0, y1, x0, x1 = min(ys), max(ys) + 1, min(xs), max(xs) + 1
            m = int(0.04 * max(y1 - y0, x1 - x0)) + 2
            y0, x0, y1, x1 = max(0, y0 - m), max(0, x0 - m), min(H, y1 + m), min(W, x1 + m)
            ims = [im[y0:y1, x0:x1] for im in ims]
    for im in ims:
        h, w = im.shape[:2]; s = max(h, w)
        sq = np.zeros((s, s, 4), np.uint8); sq[(s-h)//2:(s-h)//2+h, (s-w)//2:(s-w)//2+w] = im
        sq = cv2.resize(sq, (a.size, a.size), interpolation=cv2.INTER_AREA)
        from PIL import Image; import io
        bio = io.BytesIO(); Image.fromarray(sq[..., [2, 1, 0, 3]], 'RGBA').save(bio, 'WEBP', quality=a.quality, alpha_quality=40, method=6)
        buf = bio.getvalue()
        total += len(buf); arr.append('data:image/webp;base64,' + base64.b64encode(buf).decode())
    if arr: out[gid] = arr
open(os.path.join(ROOT, 'src', 'exphotos.js'), 'w', encoding='utf8').write(
    '// dibuat otomatis oleh tools/build_exercise_images.py\nconst EXPHOTO=' + json.dumps(out, separators=(',', ':')) + ';\n')
print('%d gerakan bergambar dari %d di pustaka, total %.0f KB' % (len(out), len(lib), total / 1024))
for w in warn: print('PERINGATAN:', w)
missing = [i for i in lib if i not in out]
print('Belum ada gambar: %d gerakan' % len(missing))
