# MakroMate – aplikasi tracking fitness dan kalori

Aplikasi pencatat kalori dan latihan untuk iPhone, berjalan sebagai satu file HTML (artifact Claude). Estimasi kalori dari foto makanan, Coach, dan analisis dilakukan oleh Claude di dalam aplikasi Claude, tanpa API key eksternal.

## Fitur
- Catat makanan dari foto (kamera langsung dari tombol "+") atau teks, dengan estimasi kalori dan makro oleh Claude
- Catat latihan beban (RIR, rep dibantu, alat dan posisi) dan cardio, termasuk impor screenshot Apple Fitness
- 64 gerakan dengan ilustrasi, peta otot, kalender latihan, riwayat dan PR per variasi alat
- Suplemen, berat badan, catatan kesehatan
- Coach: insight harian, review, tren berat dan kekuatan (30 hari harian + 12 minggu rangkuman)
- Swipe antar tab, konfirmasi hapus dan "Urungkan"

## Struktur
- `src/` sumber: `app.js`, `ex.js` (pustaka gerakan), `style.css`, `fig.css`, `glass.css`, `icons.py`, `index.template.html`, `anat.js` dan `exphotos.js` (gambar tertanam), `brand.json` (logo)
- `exercise-images/` gambar sumber gerakan (`<id>_1.png` awal, `<id>_2.png` akhir)
- `tools/build_exercise_images.py` ubah gambar jadi WebP kecil dan tulis `src/exphotos.js`
- `tools/build.py` rakit `src/` menjadi `index.html`
- `docs/` daftar gerakan dan spesifikasi pembuatan gambar

## Build
```bash
python3 tools/build_exercise_images.py   # hanya jika gambar gerakan berubah (butuh opencv-python, numpy, Pillow, node)
python3 tools/build.py                   # hasil: index.html (diabaikan git)
```
`index.html` dipublikasikan sebagai artifact Claude. Data pengguna disimpan di database artifact dan `localStorage` (kunci `fitai.v1`, jangan diganti).
