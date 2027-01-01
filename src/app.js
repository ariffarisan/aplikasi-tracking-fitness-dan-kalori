'use strict';
/* ===================== Utils ===================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0) => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : d; };
const r0 = n => Math.round(n);
const r1 = n => Math.round(n * 10) / 10;
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const nowHM = () => { const d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
const DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const fmtDate = s => { const d = parseYmd(s); return DAYS_ID[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS_ID[d.getMonth()]; };
const fmtShort = s => { const d = parseYmd(s); return d.getDate() + ' ' + MONTHS_ID[d.getMonth()]; };
const fmtN = n => Math.round(n).toLocaleString('id-ID');
const clone = o => JSON.parse(JSON.stringify(o));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), ms))]);

/* ===================== State ===================== */
const S = {
  profile: null, days: {}, health: { events: [] }, date: today(), tab: 'today',
  mode: 'local', db: null, uid: null, sample: null, imgOK: false,
  loadError: null, saveState: '', progEx: null, progGym: '', progVar: '', openSet: null, wk: 0, hist: null, coachBusy: false, coachTurns: [], coachCtl: null
};
const EMPTY_DAY = { meals: [], supps: [], workouts: [], weight: null };
const dayR = d => S.days[d] || EMPTY_DAY;
function dayW(d = S.date) {
  if (!S.days[d]) S.days[d] = { date: d, meals: [], supps: [], workouts: [], weight: null };
  return S.days[d];
}

/* ===================== Storage ===================== */
const LS_KEY = 'fitai.v1';
const Store = {
  timers: {}, chain: {}, memory: null, dirty: {}, ver: {}, base: {}, lastPull: 0,
  lsRead() { try { const r = localStorage.getItem(LS_KEY); return r ? JSON.parse(r) : null; } catch (e) { return this.memory; } },
  lsWrite() {
    const data = { profile: S.profile, days: S.days, health: S.health };
    this.memory = data;
    try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch (e) { /* memory only */ }
  },
  ref(key) { return S.db.collection('data/users/' + S.uid).doc(key); },
  async loadCloud() {
    const snap = await withTimeout(S.db.collection('data/users/' + S.uid).get(), 12000);
    snap.docs.forEach(d => {
      const data = clone(d.data() || {});
      if (d.id === 'profile') S.profile = data;
      else if (d.id === 'health') S.health = data.events ? data : { events: [] };
      else if (d.id.indexOf('d-') === 0) S.days[d.id.slice(2)] = data;
      this.base[d.id] = baseOf(d.id, data);
    });
  },
  // Sinkron antar perangkat: ambil perubahan dari perangkat lain (hanya dokumen yang tidak sedang diedit di sini)
  adopt(docs) {
    let changed = false;
    docs.forEach(d => {
      const key = d.id; if (this.dirty[key]) return;
      const rd = clone(d.data() || {});
      if (key === 'profile') { if (!deq(S.profile, rd)) { S.profile = rd; changed = true; } }
      else if (key === 'health') { const h = rd.events ? rd : { events: [] }; if (!deq(S.health, h)) { S.health = h; changed = true; } }
      else if (key.indexOf('d-') === 0) { if (!deq(S.days[key.slice(2)], rd)) { S.days[key.slice(2)] = rd; changed = true; } }
      else return;
      this.base[key] = baseOf(key, rd);
    });
    if (changed) softRender();
  },
  async pull(force) {
    if (S.mode !== 'cloud' || !S.db) return;
    const now = Date.now(); if (!force && now - this.lastPull < 15000) return; this.lastPull = now;
    try { const snap = await withTimeout(S.db.collection('data/users/' + S.uid).get(), 10000); if (!(snap.metadata && snap.metadata.fromCache)) this.adopt(snap.docs); } catch (e) { /* diam: coba lagi nanti */ }
  },
  subscribe() {
    try {
      const col = S.db.collection('data/users/' + S.uid);
      if (typeof col.onSnapshot === 'function') col.onSnapshot(snap => { if (!(snap.metadata && snap.metadata.fromCache)) this.adopt(snap.docs); }, () => {});
    } catch (e) { /* pakai pull saat aplikasi dibuka kembali */ }
  },
  loadLocal() {
    const d = this.lsRead();
    if (d) { S.profile = d.profile || null; S.days = d.days || {}; S.health = d.health || { events: [] }; }
  },
  schedule(key, delay = 500) {
    this.dirty[key] = true; this.ver[key] = (this.ver[key] || 0) + 1;
    clearTimeout(this.timers[key]);
    setSave('…');
    this.timers[key] = setTimeout(() => {
      this.chain[key] = (this.chain[key] || Promise.resolve()).then(() => this.writeNow(key)).catch(e => {
        console.error(e); setSave('err');
      });
    }, delay);
  },
  async writeNow(key) {
    if (S.mode === 'cloud') {
      const cur = () => key === 'profile' ? S.profile : key === 'health' ? S.health : S.days[key.slice(2)];
      if (!cur()) return;
      const v = this.ver[key];
      // baca dulu: jangan menimpa catatan yang ditambah perangkat lain (mis. iPad) sejak data ini dimuat
      if (key !== 'profile') {
        try {
          const snap = await withTimeout(this.ref(key).get(), 8000);
          if (snap && snap.exists) {
            const r = key === 'health' ? mergeHealth(cur(), clone(snap.data()), this.base[key]) : mergeDay(cur(), clone(snap.data()), this.base[key]);
            if (r.changed) { if (key === 'health') S.health = r.doc; else S.days[key.slice(2)] = r.doc; S.needRender = true; }
          }
        } catch (e) { /* lanjut menulis */ }
      }
      const data = cur();
      await this.ref(key).set(clone(data));
      this.base[key] = baseOf(key, data);
      if (this.ver[key] === v) delete this.dirty[key];
      if (S.needRender) { S.needRender = false; softRender(); }
    } else this.lsWrite();
    setSave('ok');
  }
};
const DAY_LISTS = ['meals', 'supps', 'workouts'];
function deq(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) return false;
  return ka.every(k => deq(a[k], b[k]));
}
function baseOf(key, d) {
  if (key === 'health') return { events: ((d && d.events) || []).map(x => x.id) };
  const o = {}; DAY_LISTS.forEach(k => { o[k] = ((d && d[k]) || []).map(x => x.id); }); o.wt = !!(d && d.weight != null); return o;
}
// gabung: item baru di server (id belum ada di sini dan belum pernah dilihat) ditambahkan; yang dihapus di sini tetap terhapus
function mergeList(mine, theirs, seen) {
  mine = mine || []; const have = new Set(mine.map(x => x.id)), was = new Set(seen || []);
  const add = (theirs || []).filter(x => x && !have.has(x.id) && !was.has(x.id));
  return add.length ? { list: mine.concat(add), changed: true } : { list: mine, changed: false };
}
function mergeDay(local, remote, base) {
  const out = Object.assign({}, local); let changed = false;
  DAY_LISTS.forEach(k => { const r = mergeList(local[k], remote[k], base && base[k]); if (r.changed) { out[k] = r.list; changed = true; } });
  if (out.weight == null && remote.weight != null && !(base && base.wt)) { out.weight = remote.weight; changed = true; }
  if (!out.coach && remote.coach) { out.coach = remote.coach; changed = true; }
  return { doc: out, changed };
}
function mergeHealth(local, remote, base) {
  const r = mergeList(local.events, remote.events, base && base.events);
  return { doc: r.changed ? Object.assign({}, local, { events: r.list }) : local, changed: r.changed };
}
// render ulang tanpa merusak ketikan: tunda sampai kolom isian dilepas
function softRender() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest && a.closest('#view')) {
    if (!S.softPending) { S.softPending = true; a.addEventListener('blur', () => { S.softPending = false; setTimeout(() => render(), 60); }, { once: true }); }
    return;
  }
  render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') Store.pull(); });
window.addEventListener('focus', () => Store.pull());
function setSave(st) {
  S.saveState = st;
  const el = $('#savestate');
  if (el) {
    const lbl = st === 'ok' ? 'Tersimpan' : st === 'err' ? 'Gagal menyimpan' : st === '…' ? 'Menyimpan…' : '';
    el.textContent = st === 'err' ? '!' : ''; el.title = lbl; el.setAttribute('role', 'status'); el.setAttribute('aria-label', lbl);
    el.className = 'pill dot ' + (st === 'err' ? 'bad' : st === 'ok' ? 'ok' : st === '…' ? 'sav' : 'off');
  }
}
const touch = (date = S.date) => Store.schedule('d-' + date);
const saveProfile = () => Store.schedule('profile', 300);

/* ===================== Domain: targets & calories ===================== */
const ACTIVITY = [[1.2, 'Jarang gerak (kerja duduk)'], [1.375, 'Ringan (aktivitas harian biasa)'], [1.55, 'Sedang (banyak berdiri/jalan)'], [1.725, 'Tinggi (pekerjaan fisik)']];
const GOALS = { cut: 'Turun lemak', maintain: 'Jaga berat', bulk: 'Naik otot' };
function bmr(p) { return 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'm' ? 5 : -161); }
function suggestTargets(p) {
  const tdee = bmr(p) * p.activity;
  const kcal = r0(tdee * { cut: 0.8, maintain: 1, bulk: 1.1 }[p.goal] / 10) * 10;
  const protein = r0(p.weight * { cut: 2.0, maintain: 1.6, bulk: 1.8 }[p.goal]);
  const fat = r0(Math.max(p.weight * 0.9, kcal * 0.2 / 9));
  const carbs = Math.max(0, r0((kcal - protein * 4 - fat * 9) / 4));
  const fiber = Math.max(25, r0(kcal / 1000 * 14));
  return { tdee: r0(tdee), bmr: r0(bmr(p)), kcal, protein, carbs, fat, fiber };
}
const targets = () => (S.profile && S.profile.targets) || { kcal: 2000, protein: 120, carbs: 230, fat: 60, fiber: 28 };
function weightKg(date) {
  let best = null;
  Object.keys(S.days).forEach(d => { const w = S.days[d].weight; if (w && d <= date && (!best || d > best.d)) best = { d, v: w }; });
  return best ? best.v : (S.profile ? S.profile.weight : 70);
}
const weightLog = () => Object.keys(S.days).sort().filter(d => S.days[d].weight).map(d => ({ d, v: S.days[d].weight }));

const MET_S = [3.5, 5, 6];
const INT_LBL = ['Ringan', 'Sedang', 'Berat'];
const CARDIO = {
  tread: { n: 'Treadmill', i: 'footprints', speed: true },
  outwalk: { n: 'Jalan / lari luar', i: 'footprints', speed: true },
  bike: { n: 'Sepeda statis', i: 'bike', met: [3.5, 6.8, 8.8] },
  outbike: { n: 'Sepeda luar', i: 'bike', met: [4, 8, 10] },
  row: { n: 'Rowing machine', i: 'waves', met: [3.5, 4.8, 7] },
  ellip: { n: 'Elliptical', i: 'activity', met: [4, 5, 7] },
  stair: { n: 'Stair climber', i: 'trend', met: [5, 9, 10] },
  rope: { n: 'Lompat tali', i: 'activity', met: [8.8, 11.8, 12.3] },
  swim: { n: 'Renang', i: 'waves', met: [4.5, 5.8, 9.8] },
  hiit: { n: 'HIIT / sirkuit', i: 'flame', met: [6, 8, 10] },
  other: { n: 'Lainnya', i: 'activity', met: [3.5, 5, 7] }
};
// ACSM walking/running equation. Returns kcal ABOVE resting (net).
function kcalTread(kg, kmh, incline, min) {
  const sp = kmh * 1000 / 60, g = incline / 100;
  const vo2 = kmh <= 6.5 ? 0.1 * sp + 1.8 * sp * g + 3.5 : 0.2 * sp + 0.9 * sp * g + 3.5;
  return Math.max(0, (vo2 - 3.5) * kg / 1000 * 5 * min);
}
function kcalMet(met, kg, min) { return Math.max(0, (met - 1) * kg * min / 60); }
const isSet = s => s.reps > 0 || s.sec > 0;
function strengthMin(w) { return w.minutes > 0 ? w.minutes : sum(w.ex || [], e => e.sets.filter(isSet).length) * 2.5; }
function workoutKcal(w, date) {
  const kg = weightKg(date);
  if (w.type === 's') return kcalMet(MET_S[w.intensity != null ? w.intensity : 1], kg, strengthMin(w));
  if (num(w.kcal) > 0) return num(w.kcal);
  const c = CARDIO[w.kind] || CARDIO.other;
  if (c.speed) return kcalTread(kg, num(w.speed), num(w.incline), num(w.minutes));
  return kcalMet(c.met[w.intensity != null ? w.intensity : 1], kg, num(w.minutes));
}
const burned = date => sum(dayR(date).workouts || [], w => workoutKcal(w, date));
function totals(date) {
  const d = dayR(date);
  const t = { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 };
  (d.meals || []).forEach(m => { t.kcal += m.kcal || 0; t.p += m.p || 0; t.c += m.c || 0; t.f += m.f || 0; t.fiber += m.fiber || 0; });
  (d.supps || []).forEach(s => { t.kcal += s.kcal || 0; t.p += s.p || 0; });
  return t;
}
const e1rm = s => s.kg > 0 ? (s.reps <= 1 ? s.kg : s.kg * (1 + s.reps / 30)) : 0;
const setScore = s => s.sec > 0 ? s.sec : s.kg > 0 ? e1rm(s) : s.reps;
const fmtDur = sec => { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + pad2(sec % 60); };
const hasRir = s => typeof s.rir === 'number';
const setTxt = s => (s.sec > 0 ? fmtDur(s.sec) : (s.kg > 0 ? s.kg : 'BB') + '×' + s.reps) + (s.fr > 0 ? ' +' + s.fr + 'A' : '') + (hasRir(s) ? ' RIR' + s.rir : '');
/* Alat & posisi: beban tidak sebanding antar varian, jadi riwayat/PR dipisah per varian */
const EQUIP = ['Dumbbell', 'Barbell', 'Kabel', 'Mesin', 'Smith'], POSES = ['Berdiri', 'Duduk'];
const vkey = e => ((e && e.eq) || '') + '|' + ((e && e.pos) || '');
const hasVar = e => !!(e && (e.eq || e.pos));
const vtxt = e => hasVar(e) ? [e.eq, e.pos].filter(Boolean).join(' · ') : '';

/* ===================== Exercises ===================== */
function customMatched() {
  return ((S.profile && S.profile.customEx) || []).map(c => {
    const m = !c.lock && autoIll(c.n);
    return { c, m: m && EXERCISES.some(x => x.id === m) ? m : null };
  });
}
function allEx() {
  const cm = customMatched(), hid = new Set(cm.map(x => x.m).filter(Boolean));
  return EXERCISES.filter(e => !hid.has(e.id)).map(e => resolveEx(e)).concat(cm.map(x => resolveEx(x.m ? Object.assign({}, x.c, { base: x.m }) : x.c)));
}
const getEx = id => allEx().find(e => e.id === id) || (EXERCISES.some(e => e.id === id) ? resolveEx(EXERCISES.find(e => e.id === id)) : { id, n: id, g: 'Lainnya', m: '', custom: true });
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function photoOf(ex) {
  if (typeof EXPHOTO === 'undefined' || !ex) return null;
  if (EXPHOTO[ex.id]) return EXPHOTO[ex.id];
  let cur = ex.base, n = 0;
  while (cur && n++ < 5) { if (EXPHOTO[cur]) return EXPHOTO[cur]; const raw = EXERCISES.find(x => x.id === cur); cur = raw && raw.base; }
  return null;
}
// gambar gerakan: foto bila tersedia, kalau tidak ilustrasi garis
const nFr = ex => { const p = photoOf(ex); return p ? p.length : (ex.poses || []).length; };
function exImg(ex, frame) {
  const ph = photoOf(ex);
  if (!ph && !ex.poses) return GENERIC_ICON;
  if (ph) return `<img class="xi" src="${ph[Math.min(frame, ph.length - 1)]}" alt="${esc(ex.n)}" loading="lazy" decoding="async">`;
  return figSVG(ex, frame);
}
function exThumb(ex, frame = 0) { return photoOf(ex) || ex.poses ? exImg(ex, frame) : GENERIC_ICON; }
const gymMatch = (w, gym) => !gym || !w.gym || norm(w.gym) === norm(gym);
function gymList() {
  const seen = {}, out = [];
  Object.keys(S.days).sort().reverse().forEach(d => (S.days[d].workouts || []).forEach(w => { const g = (w.gym || '').trim(); if (g && !seen[norm(g)]) { seen[norm(g)] = 1; out.push(g); } }));
  return out;
}
const lastGym = () => gymList()[0] || '';
// Riwayat sebuah gerakan. gym diberikan => hanya sesi di gym itu (sesi lama tanpa nama gym ikut dihitung).
function exHistory(exId, beforeDate, gym, vk) {
  const out = [];
  Object.keys(S.days).sort().forEach(d => {
    if (beforeDate && d >= beforeDate) return;
    const sets = []; let note = '', uni = false, g = '', eq = '', pos = '';
    (S.days[d].workouts || []).forEach(w => { if (w.type === 's' && gymMatch(w, gym)) (w.ex || []).forEach(e => { if (e.id === exId && (vk === undefined || vkey(e) === vk)) { e.sets.forEach(s => { if (isSet(s)) sets.push(s); }); if (e.note) note = e.note; if (e.uni) uni = true; if (w.gym) g = w.gym; eq = e.eq || ''; pos = e.pos || ''; } }); });
    if (sets.length) out.push({ date: d, sets, note, uni, gym: g, eq, pos });
  });
  return out;
}
function exVariants(exId) {
  const seen = {};
  Object.keys(S.days).forEach(d => (S.days[d].workouts || []).forEach(w => { if (w.type === 's') (w.ex || []).forEach(e => { if (e.id === exId && e.sets.some(isSet)) seen[vkey(e)] = vtxt(e) || 'Tanpa label'; }); }));
  return seen;
}
function bestScore(hist) { let b = 0; hist.forEach(h => h.sets.forEach(s => { b = Math.max(b, setScore(s)); })); return b; }
function lastHint(e, date, gym) {
  const exId = e.id, vk = hasVar(e) ? vkey(e) : undefined;
  let h = exHistory(exId, date, gym, vk), other = false, otherVar = false;
  if (!h.length && vk !== undefined) {
    Object.keys(exVariants(exId)).forEach(k => { const hh = exHistory(exId, date, gym, k); if (hh.length && (!h.length || hh[hh.length - 1].date > h[h.length - 1].date)) h = hh; });
    otherVar = h.length > 0;
  }
  if (!h.length && gym) { h = exHistory(exId, date, undefined, otherVar ? undefined : vk); other = h.length > 0; }
  if (!h.length) return null;
  const last = h[h.length - 1];
  const txt = last.sets.map(setTxt).join(', ');
  const top = last.sets.reduce((a, s) => setScore(s) > setScore(a) ? s : a, last.sets[0]);
  let tip = '';
  if (top.sec > 0) tip = `Coba ${fmtDur(top.sec + 10)}`;
  else if (top.kg > 0 && hasRir(top) && top.rir >= 3) tip = `RIR ${top.rir} kemarin = masih ringan, coba ${r1(top.kg + 2.5)} kg × ${top.reps}`;
  else if (top.kg > 0) tip = top.reps >= 10 ? `Coba naik ke ${r1(top.kg + 2.5)} kg × 6–8` : `Coba ${top.kg} kg × ${top.reps + 1}`;
  else tip = `Coba ${top.reps + 1} reps`;
  return { date: last.date, txt, tip, note: last.note, uni: last.uni, other, otherVar, gym: last.gym, vt: vtxt(last) };
}

/* ---- Peta otot & minggu ---- */
const mName = id => (MUSCLES.find(m => m.id === id) || { n: id }).n;
const muted = () => (S.profile && S.profile.muted) || {};
// set efektif per otot: otot utama 1 set, otot bantu 0,5 set
function muStats(endDate, days) {
  const st = {}; MUSCLES.forEach(m => { st[m.id] = { sets: 0, last: null, ex: {} }; });
  for (let i = 0; i < days; i++) {
    const d = addDays(endDate, -i);
    (dayR(d).workouts || []).forEach(w => { if (w.type !== 's') return; (w.ex || []).forEach(e => {
      const n = e.sets.filter(isSet).length; if (!n) return;
      const ex = getEx(e.id), mu = muOf(ex);
      const add = (id, f) => { const x = st[id]; if (!x) return; x.sets += n * f; x.ex[ex.n] = (x.ex[ex.n] || 0) + n; if (!x.last || d > x.last) x.last = d; };
      mu.p.forEach(id => add(id, 1)); mu.s.forEach(id => add(id, 0.5));
    }); });
  }
  return st;
}
function lastTrained(id, endDate) {
  for (let i = 0; i < 120; i++) {
    const d = addDays(endDate, -i);
    for (const w of dayR(d).workouts || []) { if (w.type !== 's') continue; for (const e of w.ex || []) { if (!e.sets.some(isSet)) continue; const mu = muOf(getEx(e.id)); if (mu.p.includes(id) || mu.s.includes(id)) return d; } }
  }
  return null;
}
const muLevel = n => n <= 0 ? 0 : n < 5 ? 1 : n < 10 ? 2 : 3;
const LV_LBL = ['Belum terlatih', 'Rendah (<5 set)', 'Cukup (5–9 set)', 'Optimal (≥10 set)'];
function weekStart(off) { const d = parseYmd(today()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + off * 7); return ymd(d); }
const DAY_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
function dayGroups(date) {
  const g = {}, cardio = [];
  (dayR(date).workouts || []).forEach(w => {
    if (w.type === 's') (w.ex || []).forEach(e => { const n = e.sets.filter(isSet).length; if (n) { const gr = getEx(e.id).g; g[gr] = (g[gr] || 0) + n; } });
    else cardio.push(w);
  });
  const sess = (dayR(date).workouts || []).filter(w => w.type === 's' && (w.ex || []).some(e => e.sets.some(isSet)));
  return { groups: Object.entries(g).sort((a, b) => b[1] - a[1]), cardio, sess, any: sess.length > 0 || cardio.length > 0 };
}

/* ===================== Image helpers ===================== */
function loadImg(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => res({ im, url });
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    im.src = url;
  });
}
function canvasBlob(c, q) { return new Promise(res => c.toBlob(b => res(b), 'image/jpeg', q)); }
async function prepImage(file) {
  const { im, url } = await loadImg(file);
  const scale = Math.min(1, 1280 / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, r0(im.naturalWidth * scale)); c.height = Math.max(1, r0(im.naturalHeight * scale));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  const blob = await canvasBlob(c, 0.85);
  const t = document.createElement('canvas');
  const ts = 88 / Math.min(im.naturalWidth, im.naturalHeight);
  t.width = 88; t.height = 88;
  const tc = t.getContext('2d');
  const sw = 88 / ts, sx = (im.naturalWidth - sw) / 2, sy = (im.naturalHeight - sw) / 2;
  tc.drawImage(im, sx, sy, sw, sw, 0, 0, 88, 88);
  const thumb = t.toDataURL('image/jpeg', 0.6);
  return { blob, thumb, preview: url };
}

/* ===================== AI helpers ===================== */
function errCopy(e) {
  const c = e && e.code;
  if (c === 'not_granted') return 'Izin untuk memakai Claude belum diberikan. Ketuk tombol lagi dan pilih "Izinkan".';
  if (c === 'rate_limited') return e.reason === 'usage_limit' ? 'Kuota pemakaian Claude Anda sedang habis. Coba lagi nanti.' : 'Terlalu sering memanggil Claude. Tunggu sebentar lalu coba lagi.';
  if (c === 'image_rejected') return 'Foto tidak bisa dibaca. Coba foto lain (JPEG/PNG).';
  if (c === 'images_unavailable') return 'Pengiriman foto belum tersedia di tampilan ini. Tulis deskripsi makanan saja.';
  if (c === 'invalid_json') return 'Jawaban Claude tidak terbaca sebagai data. Coba lagi.';
  if (c === 'refused') return 'Claude tidak bisa memproses input ini. Coba foto atau deskripsi lain.';
  if (c === 'session_expired') return 'Sesi habis. Buka ulang halaman lalu masuk lagi.';
  if (c === 'cancelled') return '';
  return 'Gagal menghubungi Claude. Coba lagi.';
}
function md(text) {
  const lines = esc(text).split('\n');
  let html = '', inList = false;
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  lines.forEach(l => {
    const t = l.trim();
    if (/^[-•*] /.test(t)) { if (!inList) { html += '<ul>'; inList = true; } html += '<li>' + inline(t.slice(2)) + '</li>'; return; }
    if (inList) { html += '</ul>'; inList = false; }
    if (!t) return;
    if (/^#{1,4} /.test(t)) html += '<h4>' + inline(t.replace(/^#{1,4} /, '')) + '</h4>';
    else html += '<p>' + inline(t) + '</p>';
  });
  if (inList) html += '</ul>';
  return html;
}

/* ===================== Modal ===================== */
let modal = null;
let modalT;
function openModal(renderFn, onClose) { closeFab(); modal = { render: renderFn, onClose }; clearTimeout(modalT); const m = $('#modal'); m.classList.remove('out'); const b = $('#modal-body'); b.classList.remove('drag', 'snap'); b.style.transform = ''; m.hidden = false; document.body.classList.add('noscroll'); drawModal(true); }
function drawModal(top) {
  if (!modal) return;
  const b = $('#modal-body');
  const st = top ? 0 : b.scrollTop;
  b.innerHTML = modal.render();
  b.scrollTop = st;
}
function closeModal() {
  if (modal && modal.onClose) modal.onClose();
  modal = null; document.body.classList.remove('noscroll');
  const m = $('#modal'); if (m.hidden) return;
  m.classList.add('out'); clearTimeout(modalT);
  modalT = setTimeout(() => { if (!modal) { m.hidden = true; m.classList.remove('out'); } }, 260);
}
/* tarik sheet ke bawah untuk menutup (dari area atas sheet) */
(function () {
  let y0 = null, dy = 0, t0 = 0;
  const body = () => $('#modal-body');
  document.addEventListener('touchstart', e => {
    const b = body(); if (!b || !b.contains(e.target) || !modal) return;
    const top = e.touches[0].clientY - b.getBoundingClientRect().top;
    if (top > 64 && !(b.scrollTop === 0 && top < 64)) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now();
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 == null) return; dy = e.touches[0].clientY - y0;
    const b = body(); if (dy > 8) { b.classList.add('drag'); b.style.transform = 'translateY(' + dy + 'px)'; }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (y0 == null) return; const b = body(); y0 = null;
    if (!b.classList.contains('drag')) return;
    b.classList.remove('drag');
    if (dy > 110 || dy / Math.max(1, Date.now() - t0) > 0.6) { b.style.transform = ''; closeModal(); }
    else { b.classList.add('snap'); b.style.transform = ''; setTimeout(() => b.classList.remove('snap'), 380); }
  });
})();
let toastT;
let undoSnap = null, undoT = null;
function toastUndo(msg, snap) {
  undoSnap = snap; clearTimeout(undoT);
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span><button class="tu" data-act="undo">Urungkan</button>`; t.hidden = false; t.classList.add('hasu');
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; t.classList.remove('hasu'); }, 9000);
  undoT = setTimeout(() => { undoSnap = null; }, 9000);
}
let cfmFn = null;
function confirmDel(msg, fn, yes = 'Hapus') { cfmFn = fn; $('#cfmt').textContent = msg; $('#cfmy').textContent = yes; $('#cfm').hidden = false; }
// hapus dengan snapshot latihan hari itu -> bisa di-undo
function delW(label, fn) {
  const date = S.date, snap = { date, workouts: clone(dayW(date).workouts) };
  fn(); touch(date); render(); toastUndo(label, snap);
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2200); }

/* ===================== Views ===================== */
function bar(val, tgt, cls = '') {
  const pc = tgt > 0 ? Math.min(100, val / tgt * 100) : 0;
  return `<div class="bar ${cls}"><i style="width:${pc.toFixed(1)}%"></i></div>`;
}
function expectedFrac() { const h = new Date().getHours() + new Date().getMinutes() / 60; return Math.max(0, Math.min(1, (h - 6) / 15)); }

function calCard() {
  const end = today(), tg = targets(), list = [];
  for (let i = 6; i >= 0; i--) { const d = addDays(end, -i); list.push({ d, v: r0(totals(d).kcal) }); }
  const lg = list.filter(x => x.v > 0);
  const avg = lg.length ? sum(lg, x => x.v) / lg.length : 0;
  const inR = lg.filter(x => x.v >= tg.kcal * 0.9 && x.v <= tg.kcal * 1.1).length;
  const pOK = lg.filter(x => totals(x.d).p >= tg.protein * 0.9).length;
  return `<div class="card"><div class="rowb"><b>Capaian kalori 7 hari</b><small class="mut">target ${fmtN(tg.kcal)}</small></div>
    ${barChart(list, tg.kcal, { pct: true, dow: true })}
    <div class="trio"><div><small>Rata-rata</small><b>${fmtN(avg)}</b><small>${tg.kcal ? r0(avg / tg.kcal * 100) : 0}% target</small></div><div><small>Pas target</small><b>${inR}/${lg.length}</b><small>±10%, hari tercatat</small></div><div><small>Protein ≥90%</small><b>${pOK}/${lg.length}</b><small>hari tercatat</small></div></div></div>`;
}
function weekCard(off) {
  const st = weekStart(off), info = [];
  for (let i = 0; i < 7; i++) { const d = addDays(st, i); info.push(Object.assign({ d }, dayGroups(d))); }
  const nDays = info.filter(x => x.any).length, nS = sum(info, x => x.sess.length), nC = sum(info, x => x.cardio.length);
  const lbl = off === 0 ? 'Minggu ini' : off === -1 ? 'Minggu lalu' : fmtShort(st) + ' – ' + fmtShort(info[6].d);
  const rows = info.map(x => {
    const dt = parseYmd(x.d);
    const chips = x.groups.map(([g, n]) => `<span class="gt">${esc(g)} <small>${n}</small></span>`).join('') + x.cardio.map(w => `<span class="gt c">${ic((CARDIO[w.kind] || CARDIO.other).i)} ${r0(num(w.minutes))}′</span>`).join('');
    return `<div class="wd ${x.any ? 'has' : ''} ${x.d === today() ? 'now' : ''}" ${x.any ? `data-act="dayDetail" data-d="${x.d}"` : ''}>
      <div class="wdn"><b>${DAYS_ID[dt.getDay()]}</b><small>${dt.getDate()}</small></div>
      <div class="wdc">${x.any ? chips : `<span class="mut">${x.d > today() ? '' : x.d === today() ? 'Belum ada latihan' : 'Istirahat'}</span>`}</div>${x.any ? '<span class="mut">›</span>' : ''}</div>`;
  }).join('');
  return `<div class="card"><div class="rowb"><b>${lbl}</b><span class="wkn"><button class="x" data-act="wkshift" data-v="-1" aria-label="Minggu sebelumnya">‹</button><button class="x" data-act="wkshift" data-v="1" aria-label="Minggu berikutnya" ${off >= 0 ? 'disabled' : ''}>›</button></span></div>
    <div class="wkh"><b>${nDays}×</b><span>latihan${nDays ? ` · ${nS} sesi beban · ${nC} cardio` : ''}</span></div>
    <div class="wl">${rows}</div><div class="fine">Ketuk hari untuk melihat gerakan, set, dan gym. Angka kecil = jumlah set per kelompok otot.</div></div>`;
}
function dayDetailHTML(date) {
  const dd = dayR(date), ws = (dd.workouts || []);
  const strength = ws.filter(w => w.type === 's'), cardio = ws.filter(w => w.type !== 's');
  const dt = parseYmd(date);
  return `<div class="mh"><h3>${DAY_FULL[dt.getDay()]}, ${dt.getDate()} ${MONTHS_ID[dt.getMonth()]}</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  ${strength.map(w => `<div class="card"><div class="rowb"><b>Sesi beban</b><small class="mut">≈ ${r0(workoutKcal(w, date))} kcal · ${r0(strengthMin(w))} mnt</small></div>
    ${w.gym ? `<div class="fine">${ic('pin')} ${esc(w.gym)}</div>` : `<div class="fine">${ic('pin')} Gym belum dicatat</div>`}
    ${(w.ex || []).filter(e => e.sets.some(isSet)).map(e => { const ex = getEx(e.id); return `<div class="dx"><div class="thumb sm">${exThumb(ex, 1)}</div><div class="lb"><b>${esc(ex.n)}</b><small>${esc(ex.g)}${hasVar(e) ? ' · ' + esc(vtxt(e)) : ''}${e.uni ? ' · per sisi' : ''}${e.note ? ' · ' + esc(e.note) : ''}</small><div class="sc">${e.sets.filter(isSet).map(s => `<span>${esc(setTxt(s))}</span>`).join('')}</div></div></div>`; }).join('') || '<div class="empty">Belum ada set terisi.</div>'}</div>`).join('')}
  ${cardio.map(w => { const c = CARDIO[w.kind] || CARDIO.other; return `<div class="card flush"><div class="li"><div class="th">${ic(c.i)}</div><div class="lb"><b>${esc(c.n)}</b><small>${cardioDesc(w)}</small></div><div class="rt">${r0(workoutKcal(w, date))}<small>kcal</small></div></div></div>`; }).join('')}
  ${!ws.length ? '<div class="empty">Tidak ada latihan di hari ini.</div>' : ''}
  <button class="btn" data-act="goDay" data-d="${date}">Buka di tab Latihan</button>`;
}
function muscleCard(full) {
  const st = muStats(today(), 7), mu = muted(), lv = {};
  MUSCLES.forEach(m => { lv[m.id] = muLevel(st[m.id].sets); });
  const todo = MUSCLES.filter(m => lv[m.id] === 0 && !mu[m.id]);
  const hidden = MUSCLES.filter(m => mu[m.id]);
  const list = full ? MUSCLES.slice().sort((a, b) => st[b.id].sets - st[a.id].sets).map(m => `<div class="mr ${mu[m.id] ? 'dim' : ''}" data-act="mu" data-m="${m.id}"><span>${esc(m.n)}</span><div class="bar"><i style="width:${Math.min(100, st[m.id].sets / 10 * 100)}%"></i></div><b>${mu[m.id] ? 'disembunyikan' : r1(st[m.id].sets)}</b></div>`).join('') : '';
  return `<div class="card"><div class="rowb"><b>Otot 7 hari terakhir</b><small class="mut">ketuk otot untuk detail</small></div>
    <div class="bodies ${full ? 'full' : ''}"><div>${bodyPhoto('front', lv, mu)}<small>Depan</small></div><div>${bodyPhoto('back', lv, mu)}<small>Belakang</small></div></div>
    <div class="legend">${[0, 1, 2, 3].map(i => `<span><i class="lg lv${i}"></i>${LV_LBL[i]}</span>`).join('')}</div>
    ${todo.length ? `<div class="lbl">Belum terlatih (ketuk ✕ jika memang bukan fokus Anda)</div><div class="chips">${todo.map(m => `<span class="mchip"><button data-act="mu" data-m="${m.id}">${esc(m.n)}</button><button data-act="muteMu" data-m="${m.id}" aria-label="Bukan fokus: ${esc(m.n)}">✕</button></span>`).join('')}</div>` : '<div class="fine okc">Semua otot yang jadi fokus sudah tersentuh dalam 7 hari terakhir.</div>'}
    ${hidden.length ? `<div class="fine">Disembunyikan: ${hidden.map(m => `<a data-act="mu" data-m="${m.id}">${esc(m.n)}</a>`).join(', ')} · <a data-act="unmuteAll">tampilkan semua</a></div>` : ''}
    ${full ? `<details class="mdet"><summary>Lihat semua otot (${MUSCLES.length})</summary>${list}</details>` : ''}
    <div class="fine">Hitungan: otot utama = 1 set, otot bantu = ½ set. Acuan umum ±10 set/minggu per otot untuk berkembang — ini panduan, bukan aturan mutlak. Peta berdasarkan jenis gerakan yang dicatat.</div></div>`;
}
function muscleModal(id) {
  const st = muStats(today(), 7)[id], isM = !!muted()[id], last = lastTrained(id, today());
  const ago = last ? Math.round((parseYmd(today()) - parseYmd(last)) / 864e5) : null;
  const exs = Object.entries(st.ex).sort((a, b) => b[1] - a[1]);
  const sug = allEx().filter(e => muOf(e).p.includes(id)).slice(0, 8);
  return `<div class="mh"><h3>${esc(mName(id))}</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  <div class="card"><div class="trio"><div><small>Set efektif 7 hari</small><b>${r1(st.sets)}</b></div><div><small>Status</small><b class="sm">${LV_LBL[muLevel(st.sets)]}</b></div><div><small>Terakhir dilatih</small><b class="sm">${last ? (ago === 0 ? 'hari ini' : ago + ' hari lalu') : 'belum ada'}</b></div></div></div>
  ${exs.length ? `<div class="card"><b>Dari gerakan ini (7 hari)</b><div class="sc col">${exs.map(([n, c]) => `<span>${esc(n)} · ${c} set</span>`).join('')}</div></div>` : ''}
  <div class="card"><b>Gerakan yang melatih ${esc(mName(id).toLowerCase())}</b><div class="fine">${sug.length ? sug.map(e => esc(e.n)).join(' · ') : 'Belum ada gerakan di pustaka.'}</div></div>
  <button class="btn ${isM ? 'pri' : ''}" data-act="toggleMu" data-m="${id}">${isM ? ic('undo') + ' Fokuskan lagi otot ini' : ic('eyeoff') + ' Bukan fokus saya — sembunyikan dari "belum terlatih"'}</button>`;
}
function cardioCard() {
  const end = today(), list = [];
  for (let i = 0; i < 7; i++) { const d = addDays(end, -i); (dayR(d).workouts || []).filter(w => w.type !== 's').forEach(w => list.push({ d, w })); }
  const min = sum(list, x => num(x.w.minutes)), kcal = sum(list, x => workoutKcal(x.w, x.d));
  const km = sum(list, x => (CARDIO[x.w.kind] || CARDIO.other).speed ? cardioKm(x.w) : 0);
  return `<div class="card"><div class="rowb"><b>Cardio 7 hari terakhir</b></div>
    ${list.length ? `<div class="trio"><div><small>Sesi</small><b>${list.length}×</b></div><div><small>Durasi</small><b>${r0(min)}<small> mnt</small></b></div><div><small>Jarak</small><b>${km ? r1(km) + '<small> km</small>' : '–'}</b></div><div><small>Terbakar</small><b>${fmtN(kcal)}</b></div></div>
    <div class="flushl">${list.slice(0, 6).map(x => { const c = CARDIO[x.w.kind] || CARDIO.other; return `<div class="li" data-act="dayDetail" data-d="${x.d}"><div class="th">${ic(c.i)}</div><div class="lb"><b>${esc(c.n)}</b><small>${esc(fmtDate(x.d))} · ${cardioDesc(x.w)}</small></div><div class="rt">${r0(workoutKcal(x.w, x.d))}<small>kcal</small></div></div>`; }).join('')}</div>` : '<div class="empty">Belum ada cardio dalam 7 hari terakhir.</div>'}</div>`;
}
function weightCard() {
  const wl = weightLog(), last = wl[wl.length - 1];
  let trend = '';
  if (last) { const from = addDays(today(), -14); const first = wl.find(x => x.d >= from); if (first && first.d !== last.d) { const df = r1(last.v - first.v); trend = ` · ${df > 0 ? '+' : ''}${df} kg dalam ${Math.round((parseYmd(last.d) - parseYmd(first.d)) / 864e5)} hari`; } }
  return `<div class="card li-card" data-act="openWeight"><div class="rowb"><b>Berat badan</b><small class="mut">ketuk untuk catat</small></div>
    <div class="kbig"><b>${last ? r1(last.v) : r1(weightKg(S.date))}</b><span> kg${last ? ' · ' + esc(fmtShort(last.d)) : ' (dari profil)'}${trend}</span></div></div>`;
}
function vToday() {
  const d = S.date, t = totals(d), tg = targets(), bn = burned(d);
  const remain = tg.kcal - t.kcal + bn;
  const behind = [];
  if (d === today()) {
    const ef = expectedFrac();
    if (ef > 0.35) {
      if (t.p < tg.protein * (ef - 0.25)) behind.push(`Protein baru ${r0(t.p)} g dari ${tg.protein} g`);
      if (t.fiber < tg.fiber * (ef - 0.25)) behind.push(`Serat baru ${r0(t.fiber)} g dari ${tg.fiber} g`);
      if (t.kcal < tg.kcal * (ef - 0.3)) behind.push(`Kalori baru ${fmtN(t.kcal)} dari ${fmtN(tg.kcal)}`);
    }
  }
  const macro = (lbl, v, tgt, cls, unit = 'g') => `<div class="mrow"><div class="mh2"><span>${lbl}</span><span><b>${r0(v)}</b> / ${tgt} ${unit}</span></div>${bar(v, tgt, cls)}</div>`;
  return `
  <div class="card hero">
    <div class="rowb"><small class="mut">Kalori ${d === today() ? 'hari ini' : esc(fmtDate(d))}</small><button class="icon sm" data-act="settings" aria-label="Profil dan target">${ic('settings')}</button></div>
    <div class="kbig"><b>${fmtN(t.kcal)}</b><span> / ${fmtN(tg.kcal)} kcal</span></div>
    ${bar(t.kcal, tg.kcal, t.kcal > tg.kcal * 1.05 ? 'over' : '')}
    <div class="trio">
      <div><small>Makan</small><b>${fmtN(t.kcal)}</b></div>
      <div><small>Olahraga</small><b>+${fmtN(bn)}</b></div>
      <div class="${remain < 0 ? 'neg' : ''}"><small>${remain < 0 ? 'Lebih' : 'Sisa'}</small><b>${fmtN(Math.abs(remain))}</b></div>
    </div>
    <div class="fine">Olahraga dihitung sebagai kalori di atas istirahat (estimasi).</div>
  </div>
  <div class="card">
    ${macro('Protein', t.p, tg.protein, 'p')}
    ${macro('Karbohidrat', t.c, tg.carbs, 'c')}
    ${macro('Lemak', t.f, tg.fat, 'f')}
    ${macro('Serat', t.fiber, tg.fiber, 'fi')}
  </div>
  ${behind.length ? `<div class="card warn"><b>${ic('alert')} Tertinggal untuk jam segini</b><ul>${behind.map(x => `<li>${esc(x)}</li>`).join('')}</ul><button class="btn sm" data-act="tab" data-v="coach">Minta saran Coach</button></div>` : ''}
  ${trainToday(d)}
  ${coachTeaser()}
  ${todayList(d)}`;
}
function trainToday(d) {
  const ws = (dayR(d).workouts || []), st = ws.filter(w => w.type === 's'), cs = ws.filter(w => w.type !== 's');
  const sets = sum(st, w => sum(w.ex || [], e => e.sets.filter(isSet).length));
  const line = !ws.length ? 'Belum ada latihan' : [st.length ? `${st.length} sesi beban · ${sets} set` : '', cs.length ? `${cs.length} cardio · ${r0(sum(cs, w => num(w.minutes)))} mnt` : ''].filter(Boolean).join(' · ');
  return `<div class="card li-card" data-act="tab" data-v="train"><div class="rowb"><b>Latihan</b><small class="mut">buka ›</small></div><div class="kbig"><b class="sm">${esc(line)}</b></div><div class="fine">Terbakar ≈ ${fmtN(burned(d))} kcal</div></div>`;
}
function coachTeaser() {
  const list = insights().slice(0, 2);
  if (!list.length) return '';
  return `<div class="card insight li-card" data-act="tab" data-v="coach"><div class="rowb"><b>Catatan Coach</b><small class="mut">lihat semua ›</small></div>
    ${list.map(x => `<div class="ins ${x.lvl}"><b>${esc(x.t)}</b><small>${esc(x.d)}</small></div>`).join('')}</div>`;
}
function todayList(d) {
  const dd = dayR(d);
  const items = [];
  (dd.meals || []).slice().sort((a, b) => a.t.localeCompare(b.t)).forEach(m => items.push(`<div class="li" data-act="editMeal" data-id="${esc(m.id)}"><div class="th">${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : ic('utensils')}</div><div class="lb"><b>${esc(m.name || 'Makanan')}</b><small>${esc(m.t)} · ${mealTypeLbl(m.type)} · P ${r0(m.p)} · K ${r0(m.c)} · L ${r0(m.f)}</small></div><div class="rt">${fmtN(m.kcal)}<small>kcal</small><small class="edt">ubah ›</small></div></div>`));
  (dd.supps || []).forEach(s => items.push(`<div class="li"><div class="th">${ic('pill')}</div><div class="lb"><b>${esc(s.name)}</b><small>${esc(s.t)} · ${esc(s.dose || '')}${s.p ? ' · P ' + s.p + ' g' : ''}</small></div></div>`));
  (dd.workouts || []).forEach(w => items.push(workoutLi(w, d)));
  if (!items.length) return `<div class="empty">Belum ada catatan ${d === today() ? 'hari ini' : 'di tanggal ini'}.<br>Mulai dengan foto makanan atau catat latihan.</div>`;
  return `<div class="sect">Catatan ${esc(fmtDate(d))}</div><div class="card flush">${items.join('')}</div>`;
}
function workoutLi(w, d) {
  const k = r0(workoutKcal(w, d));
  if (w.type === 's') {
    const sets = sum(w.ex || [], e => e.sets.filter(isSet).length);
    return `<div class="li" data-act="dayDetail" data-d="${d}"><div class="th">${ic('dumbbell')}</div><div class="lb"><b>Angkat beban</b><small>${(w.ex || []).length} gerakan · ${sets} set · ${r0(strengthMin(w))} mnt${w.gym ? ' · ' + esc(w.gym) : ''}</small></div><div class="rt">${k}<small>kcal</small></div></div>`;
  }
  const c = CARDIO[w.kind] || CARDIO.other;
  return `<div class="li" data-act="dayDetail" data-d="${d}"><div class="th">${ic(c.i)}</div><div class="lb"><b>${esc(c.n)}</b><small>${cardioDesc(w)}</small></div><div class="rt">${k}<small>kcal</small></div></div>`;
}
const kmTxt = x => String(Math.round(x * 100) / 100).replace('.', ',');
function cardioKm(w) { return num(w.km) > 0 ? num(w.km) : (num(w.speed) * num(w.minutes) / 60); }
function cardioDesc(w) {
  const c = CARDIO[w.kind] || CARDIO.other;
  const p = [r0(num(w.minutes)) + ' mnt'];
  if (c.speed) { if (!(num(w.km) > 0)) p.push(num(w.speed) + ' km/j'); if (num(w.incline)) p.push('inkline ' + num(w.incline) + '%'); p.push(kmTxt(cardioKm(w)) + ' km'); }
  else { if (num(w.km) > 0) p.push(kmTxt(num(w.km)) + ' km'); else p.push(INT_LBL[w.intensity != null ? w.intensity : 1].toLowerCase()); }
  if (num(w.elev) > 0) p.push('naik ' + r0(num(w.elev)) + ' m');
  if (num(w.kcal) > 0) p.push('data Apple');
  return p.join(' · ');
}
const MEAL_TYPES = [['sarapan', 'Sarapan'], ['siang', 'Makan siang'], ['malam', 'Makan malam'], ['snack', 'Camilan']];
const mealTypeLbl = t => (MEAL_TYPES.find(x => x[0] === t) || ['', 'Makan'])[1];
function defaultMealType() { const h = new Date().getHours(); return h < 10 ? 'sarapan' : h < 15 ? 'siang' : h < 18 ? 'snack' : h < 22 ? 'malam' : 'snack'; }

/* ---------- Food tab ---------- */
function mealHistory() {
  const map = {};
  Object.keys(S.days).sort().forEach(d => (S.days[d].meals || []).forEach(m => {
    const k = norm(m.name); if (!k) return;
    const x = map[k] = map[k] || { m, n: 0, last: d, key: k };
    x.n++; x.m = m; x.last = d;
  }));
  return Object.values(map);
}
function frequentMeals(n = 3) {
  const from = addDays(today(), -60);
  return mealHistory().filter(x => x.last >= from).sort((a, b) => b.n - a.n || (b.last > a.last ? 1 : -1)).slice(0, n);
}
function histRows(list) {
  if (!list.length) return '<div class="empty">Tidak ada makanan cocok.</div>';
  return `<div class="card flush">${list.map(x => `<div class="li" data-act="relog" data-id="${esc(x.m.id)}"><div class="th">${x.m.thumb ? `<img src="${esc(x.m.thumb)}" alt="">` : ic('utensils')}</div><div class="lb"><b>${esc(x.m.name)}</b><small>${x.n}× · terakhir ${esc(fmtShort(x.last))} · P ${r0(x.m.p)} · K ${r0(x.m.c)} · L ${r0(x.m.f)}</small></div><div class="rt">${fmtN(x.m.kcal)}<small>kcal</small></div></div>`).join('')}</div>`;
}
function histList(q) {
  const n = norm(q);
  return histRows(mealHistory().filter(x => !n || norm(x.m.name).includes(n) || (x.m.items || []).some(i => norm(i.name).includes(n))).sort((a, b) => b.n - a.n || (b.last > a.last ? 1 : -1)).slice(0, 80));
}
function histModal() {
  return `<div class="mh"><h3>Riwayat makanan</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  <div class="fine">Ketuk makanan untuk mencatatnya lagi ke ${S.date === today() ? 'hari ini' : esc(fmtDate(S.date))}. Setelah itu bisa diubah lewat tombol "ubah".</div>
  <input class="in" id="hq" data-in="hq" placeholder="Cari: ayam, nasi, oat…" autocomplete="off">
  <div id="hlist">${histList('')}</div>`;
}
function frequentSupps() {
  const map = {};
  Object.keys(S.days).sort().slice(-45).forEach(d => (S.days[d].supps || []).forEach(s => {
    const k = norm(s.name); map[k] = map[k] || { s, n: 0 }; map[k].n++; map[k].s = s;
  }));
  return Object.values(map).sort((a, b) => b.n - a.n).slice(0, 8).map(x => x.s);
}
function vFood() {
  const d = S.date, dd = dayR(d), t = totals(d);
  const fm = frequentMeals();
  const meals = (dd.meals || []).slice().sort((a, b) => a.t.localeCompare(b.t));
  return `
  <button class="btn big" data-act="addMeal">${ic('camera')} Foto / tulis makanan</button>
  ${S.sample ? '' : '<div class="card warn">Fitur analisis Claude tidak tersedia di tampilan ini. Anda tetap bisa mengisi makanan secara manual.</div>'}
  ${fm.length ? `<div class="sect">Sering dimakan · ketuk untuk catat ulang</div><div class="chips">${fm.map(x => `<button class="chip" data-act="relog" data-id="${esc(x.m.id)}">${esc(x.m.name)} <small>${fmtN(x.m.kcal)}</small></button>`).join('')}</div><div class="fine"><a data-act="openHist">Lihat semua riwayat makanan ›</a></div>` : '<div class="fine">Makanan yang sudah Anda catat akan muncul di sini supaya bisa dicatat ulang dengan sekali ketuk.</div>'}
  <div class="sect">Makanan ${esc(fmtDate(d))} <span class="mut">· ${fmtN(t.kcal)} kcal</span></div>
  ${meals.length ? `<div class="card flush">${meals.map(m => `<div class="li" data-act="editMeal" data-id="${esc(m.id)}"><div class="th">${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : ic('utensils')}</div><div class="lb"><b>${esc(m.name || 'Makanan')}</b><small>${esc(m.t)} · ${mealTypeLbl(m.type)}<br>P ${r0(m.p)} · K ${r0(m.c)} · L ${r0(m.f)} · Serat ${r0(m.fiber)}</small></div><div class="rt">${fmtN(m.kcal)}<small>kcal</small><small class="edt">ubah ›</small></div></div>`).join('')}</div>` : '<div class="empty">Belum ada makanan.</div>'}
  <div class="sect">Capaian</div>
  ${calCard()}
  ${progParts().cal14}`;
}
/* ---------- Tab Kesehatan: kondisi, berat badan, suplemen & vitamin ---------- */
function vHealth() {
  const d = S.date, dd = dayR(d);
  return `
  ${healthCard()}
  ${weightCard()}
  ${progParts().weight}
  <div class="sect">Suplemen &amp; vitamin · ${esc(fmtDate(d))}</div>
  ${(dd.supps || []).length ? `<div class="card flush">${dd.supps.map(s => `<div class="li"><div class="th">${ic('pill')}</div><div class="lb"><b>${esc(s.name)}</b><small>${esc(s.t)} · ${esc(s.dose || '-')}${s.p ? ' · protein ' + s.p + ' g' : ''}${s.kcal ? ' · ' + s.kcal + ' kcal' : ''}</small></div><button class="x" data-act="delSupp" data-id="${esc(s.id)}" aria-label="Hapus">✕</button></div>`).join('')}</div>` : '<div class="empty">Belum ada suplemen atau vitamin hari ini.</div>'}
  <button class="btn" data-act="addSupp">+ Catat suplemen / vitamin</button>`;
}

/* ---------- Meal modal ---------- */
let draft = null;
function newDraft(m) {
  if (m) return { editId: m.id, items: clone(m.items || []), title: m.name, conf: m.conf || '', notes: m.notes || '', type: m.type, t: m.t, thumb: m.thumb || '', note: '', scale: 1, blob: null, preview: '', busy: false, err: '', corr: '', ai: false };
  return { editId: null, items: [], title: '', conf: '', notes: '', type: defaultMealType(), t: S.date === today() ? nowHM() : '12:00', thumb: '', note: '', scale: 1, blob: null, preview: '', busy: false, err: '', corr: '', ai: false };
}
function draftClose() { if (draft && draft.ctl) draft.ctl.abort(); if (draft && draft.preview) URL.revokeObjectURL(draft.preview); draft = null; }
function openMeal(m) { draft = newDraft(m); openModal(mealModal, draftClose); }
function dTotals(d) { return { kcal: sum(d.items, i => i.kcal), p: sum(d.items, i => i.p), c: sum(d.items, i => i.c), f: sum(d.items, i => i.f), fiber: sum(d.items, i => i.fiber) }; }
function mealModal() {
  const d = draft;
  const head = `<div class="mh"><h3>${d.editId ? 'Ubah makanan' : 'Tambah makanan'}</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>`;
  if (d.busy) return head + `<div class="busy"><div class="spin"></div><p>Claude sedang menghitung…<br><small class="mut">Biasanya 10–40 detik.</small></p><button class="btn" data-act="stopAI">Batalkan</button></div>`;
  if (!d.items.length) {
    return head + `
    ${d.err ? `<div class="card warn">${esc(d.err)}</div>` : ''}
    <div class="photo ${d.preview ? 'has' : ''}">
      ${d.preview ? `<img src="${esc(d.preview)}" alt="Foto makanan">` : `<div class="ph">${ic('camera')}<br><small>Belum ada foto</small></div>`}
    </div>
    <label class="btn ${S.imgOK ? '' : 'dis'}">${d.preview ? 'Ganti foto' : 'Ambil / pilih foto'}<input type="file" accept="image/*" hidden data-ch="photo" ${S.imgOK ? '' : 'disabled'}></label>
    ${S.imgOK ? '' : '<div class="fine">Kirim foto belum tersedia di tampilan ini. Tulis deskripsi saja.</div>'}
    ${(() => { const fm = d.editId ? [] : frequentMeals(3); return fm.length ? `<div class="lbl">Paling sering dimakan · ketuk untuk langsung mencatat</div><div class="card flush">${fm.map(x => `<div class="li" data-act="relog" data-id="${esc(x.m.id)}"><div class="th">${x.m.thumb ? `<img src="${esc(x.m.thumb)}" alt="">` : ic('utensils')}</div><div class="lb"><b>${esc(x.m.name)}</b><small>${x.n}× · P ${r0(x.m.p)} · K ${r0(x.m.c)} · L ${r0(x.m.f)}</small></div><div class="rt">${fmtN(x.m.kcal)}<small>kcal</small></div></div>`).join('')}</div>` : ''; })()}
    <label class="lbl">Catatan (opsional, sangat membantu akurasi)</label>
    <textarea class="in" rows="3" data-in="note" placeholder="mis. nasi ±150 g, ayam goreng paha, es teh manis, porsi warteg">${esc(d.note)}</textarea>
    <label class="lbl">Waktu makan</label>
    <div class="inl"><select class="in" data-ch="mtype">${MEAL_TYPES.map(x => `<option value="${x[0]}" ${d.type === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select><input class="in" type="time" value="${esc(d.t)}" data-ch="mtime"></div>
    <button class="btn pri big" data-act="analyze" ${(d.blob || d.note.trim()) && S.sample ? '' : 'disabled'}>Hitung dengan Claude</button>
    <button class="btn ghost" data-act="manualMeal">Isi manual tanpa Claude</button>`;
  }
  const t = dTotals(d);
  return head + `
  <input class="in title" data-in="title" value="${esc(d.title)}" placeholder="Nama makanan">
  ${d.thumb || d.preview ? `<div class="photo sm has"><img src="${esc(d.preview || d.thumb)}" alt=""></div>` : ''}
  ${d.conf ? `<div class="fine"><span class="badge ${d.conf}">Keyakinan ${esc(d.conf)}</span> ${esc(d.notes)}</div>` : ''}
  <div class="lbl">Ukuran porsi (geser jika porsi sebenarnya beda)</div>
  <div class="chips">${[0.5, 0.75, 1, 1.25, 1.5, 2].map(x => `<button class="chip ${d.scale === x ? 'on' : ''}" data-act="scale" data-v="${x}">${x}×</button>`).join('')}</div>
  ${d.items.map((it, i) => `<div class="item">
    <div class="inl"><input class="in" data-in="it:${i}:name" value="${esc(it.name)}"><button class="x" data-act="delItem" data-i="${i}" aria-label="Hapus item">✕</button></div>
    <div class="fine">${esc(it.portion || (it.grams ? r0(it.grams) + ' g' : ''))}</div>
    <div class="g5">
      ${[['kcal', 'kcal'], ['p', 'Prot'], ['c', 'Karbo'], ['f', 'Lemak'], ['fiber', 'Serat']].map(([k, l]) => `<label><small>${l}</small><input class="in" inputmode="decimal" value="${it[k]}" data-in="it:${i}:${k}"></label>`).join('')}
    </div></div>`).join('')}
  <button class="btn sm ghost" data-act="addItem">+ Tambah item</button>
  <div class="card tot" id="dtot">${totHTML(t)}</div>
  ${d.undo ? `<div class="card diff">Dihitung ulang: <b>${fmtN(d.undo.tot.kcal)}</b> → <b>${fmtN(t.kcal)}</b> kcal (${t.kcal - d.undo.tot.kcal > 0 ? '+' : ''}${fmtN(t.kcal - d.undo.tot.kcal)}) · protein ${r0(d.undo.tot.p)} → ${r0(t.p)} g · lemak ${r0(d.undo.tot.f)} → ${r0(t.f)} g<br><button class="btn sm ghost" data-act="undoAI">↶ Urungkan, kembali ke sebelumnya</button></div>` : ''}
  ${S.sample ? `<div class="card fix"><b>Koreksi &amp; hitung ulang</b><div class="fine">Tulis apa yang berbeda dari perkiraan, mis. "ayamnya tidak saya makan kulitnya", "nasi cuma setengah porsi", "tanpa gula". Claude hanya mengubah bagian yang terkait. Atau ubah angka langsung di atas.</div><div class="inl"><input class="in" data-in="corr" enterkeyhint="go" placeholder="mis. ayam tanpa kulit" value="${esc(d.corr)}"><button class="btn sm pri" data-act="reanalyze">Hitung ulang</button></div></div>` : ''}
  ${d.err ? `<div class="card warn">${esc(d.err)}</div>` : ''}
  <div class="inl"><select class="in" data-ch="mtype">${MEAL_TYPES.map(x => `<option value="${x[0]}" ${d.type === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select><input class="in" type="time" value="${esc(d.t)}" data-ch="mtime"></div>
  <button class="btn pri big" data-act="saveMeal">Simpan</button>
  ${d.editId ? '<button class="btn danger" data-act="delMeal">Hapus makanan ini</button>' : ''}`;
}
const totHTML = t => `<div><small>Kalori</small><b>${fmtN(t.kcal)}</b></div><div><small>Protein</small><b>${r0(t.p)}g</b></div><div><small>Karbo</small><b>${r0(t.c)}g</b></div><div><small>Lemak</small><b>${r0(t.f)}g</b></div><div><small>Serat</small><b>${r0(t.fiber)}g</b></div>`;

function normItem(x) {
  return { name: String(x.name || 'Item').slice(0, 60), portion: String(x.portion || '').slice(0, 70), grams: num(x.grams), kcal: r0(num(x.kcal)), p: r1(num(x.protein != null ? x.protein : x.p)), c: r1(num(x.carbs != null ? x.carbs : x.c)), f: r1(num(x.fat != null ? x.fat : x.f)), fiber: r1(num(x.fiber)) };
}
function foodPrompt(note, hasImg, prev, corr) {
  return `Kamu adalah ahli gizi. Perkirakan isi dan nutrisi makanan dari ${hasImg ? 'foto terlampir' : 'deskripsi di bawah'}.
Catatan pengguna: "${(note || '-').slice(0, 500)}"
${prev ? `Hasil perkiraan sebelumnya (JSON): ${JSON.stringify(prev)}\nKoreksi dari pengguna: "${(corr || '').slice(0, 400)}"\nPerbaiki perkiraan sesuai koreksi itu: ubah HANYA item/porsi yang terkait koreksi (mis. buang kulit = kurangi lemak dan kalori item tersebut), item lain pertahankan angkanya persis. Boleh menambah/menghapus item bila koreksi menyebutnya.\n` : ''}
Aturan:
- Pecah per komponen (nasi, lauk, sayur, saus, minuman, dst).
- Perkirakan porsi (gram/ml) dengan membandingkan ke piring, sendok, tangan, atau kemasan yang terlihat. Jika catatan menyebut porsi, ikuti catatan.
- Hitung kalori dan makro tiap item dari porsi itu. Perhitungkan minyak, santan, gula, dan saus tersembunyi pada masakan goreng/bersantan/manis. Acuan: Tabel Komposisi Pangan Indonesia atau USDA.
- Isi serat (fiber) dalam gram. Semua angka berupa satu angka, bukan rentang.
- Jangan terlalu optimis: jika ragu soal minyak/gula, ambil nilai tengah.
Balas HANYA JSON dengan bentuk:
{"title":"nama hidangan singkat","items":[{"name":"","portion":"mis. 1 centong ≈ 150 g","grams":150,"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0}],"confidence":"rendah|sedang|tinggi","notes":"1-2 kalimat: asumsi utama dan bagian yang paling meragukan"}
Jika bukan makanan: {"title":"","items":[],"confidence":"rendah","notes":"alasan"}`;
}
async function runAnalysis(prev, corr) {
  const d = draft;
  const snap = prev ? { items: clone(d.items), title: d.title, conf: d.conf, notes: d.notes, scale: d.scale, tot: dTotals(d) } : null;
  if (prev) prev = { title: d.title, items: d.items.map(i => ({ name: i.name, portion: i.portion, grams: i.grams, kcal: i.kcal, protein: i.p, carbs: i.c, fat: i.f, fiber: i.fiber })) };
  d.busy = true; d.err = ''; d.ctl = new AbortController(); drawModal(true);
  try {
    const opts = { signal: d.ctl.signal, cache: false };
    if (d.blob) opts.images = [d.blob];
    const r = await S.sample.json(foodPrompt(d.note, !!d.blob, prev, corr), opts);
    if (!draft || draft !== d) return;
    const items = (r && Array.isArray(r.items) ? r.items : []).map(normItem).filter(i => i.kcal > 0 || i.p > 0 || i.c > 0 || i.f > 0);
    if (!items.length) { d.err = (r && r.notes) ? 'Claude: ' + r.notes : 'Tidak ada makanan yang terdeteksi.'; }
    else { d.items = items; d.title = (r.title || items[0].name).slice(0, 60); d.conf = ['rendah', 'sedang', 'tinggi'].includes(r.confidence) ? r.confidence : 'sedang'; d.notes = String(r.notes || '').slice(0, 300); d.scale = 1; d.ai = true; d.corr = ''; if (snap) d.undo = snap; }
  } catch (e) {
    if (draft === d) d.err = errCopy(e);
  }
  if (draft === d) { d.busy = false; drawModal(true); }
}
function saveMeal() {
  const d = draft; if (!d) return;
  if (!d.items.length) return toast('Belum ada item');
  const t = dTotals(d);
  const meal = { id: d.editId || uid(), t: d.t || nowHM(), type: d.type, name: (d.title || d.items[0].name || 'Makanan').slice(0, 60), items: d.items, kcal: r0(t.kcal), p: r1(t.p), c: r1(t.c), f: r1(t.f), fiber: r1(t.fiber), thumb: d.thumb || '', conf: d.conf || '', notes: d.notes || '' };
  const dy = dayW();
  const idx = dy.meals.findIndex(m => m.id === meal.id);
  if (idx >= 0) dy.meals[idx] = meal; else dy.meals.push(meal);
  touch(); closeModal(); render(); toast('Makanan tersimpan');
}

/* ---------- Supplement modal ---------- */
const SUPP_QUICK = [['Whey protein', '1 scoop', 24, 120], ['Kreatin', '5 g', 0, 0], ['Omega-3', '1–2 kapsul', 0, 10], ['Vitamin D3', '1000–2000 IU', 0, 0], ['Multivitamin', '1 tablet', 0, 0], ['Magnesium', '1 kapsul', 0, 0], ['Pre-workout', '1 scoop', 0, 10], ['EAA / BCAA', '1 scoop', 0, 20], ['Vitamin C', '500 mg', 0, 0], ['Zinc', '1 tablet', 0, 0]];
let sdraft = null;
function openSupp() { sdraft = { name: '', dose: '', p: '', kcal: '', t: S.date === today() ? nowHM() : '08:00' }; openModal(suppModal, () => { sdraft = null; }); }
function suppModal() {
  const s = sdraft, fr = frequentSupps();
  return `<div class="mh"><h3>Catat suplemen</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  ${fr.length ? `<div class="lbl">Sering dipakai (1 ketukan)</div><div class="chips">${fr.map(x => `<button class="chip" data-act="suppFast" data-id="${esc(x.id)}">${esc(x.name)} <small>${esc(x.dose || '')}</small></button>`).join('')}</div>` : ''}
  <div class="lbl">Pilih cepat</div>
  <div class="chips">${SUPP_QUICK.map((q, i) => `<button class="chip" data-act="suppQuick" data-i="${i}">${esc(q[0])}</button>`).join('')}</div>
  <label class="lbl">Nama</label><input class="in" id="s_name" data-in="s:name" value="${esc(s.name)}" placeholder="mis. Whey protein">
  <label class="lbl">Dosis</label><input class="in" id="s_dose" data-in="s:dose" value="${esc(s.dose)}" placeholder="mis. 1 scoop / 5 g / 2 kapsul">
  <div class="inl"><label class="grow"><small>Protein (g, opsional)</small><input class="in" id="s_p" inputmode="decimal" data-in="s:p" value="${esc(s.p)}"></label><label class="grow"><small>Kalori (opsional)</small><input class="in" id="s_kcal" inputmode="decimal" data-in="s:kcal" value="${esc(s.kcal)}"></label></div>
  <label class="lbl">Jam</label><input class="in" type="time" data-in="s:t" value="${esc(s.t)}">
  <button class="btn pri big" data-act="saveSupp">Simpan</button>`;
}
function pushSupp(s) {
  dayW().supps.push({ id: uid(), t: s.t || nowHM(), name: s.name.trim().slice(0, 50), dose: (s.dose || '').trim().slice(0, 40), p: num(s.p), kcal: num(s.kcal) });
  touch();
}

/* ---------- Train tab ---------- */
function vTrain() {
  const d = S.date, dd = dayR(d);
  const ws = (dd.workouts || []).filter(w => w.type === 's');
  const cs = (dd.workouts || []).filter(w => w.type === 'c');
  const P = progParts();
  return `
  <div class="card hero sm"><div class="trio"><div><small>Terbakar</small><b>${fmtN(burned(d))} kcal</b></div><div><small>Berat badan</small><b>${r1(weightKg(d))} kg</b></div></div><div class="fine">Estimasi memakai berat badan dan durasi/kecepatan. Akurasi kira-kira ±15–25%.</div></div>
  <div class="sect">Angkat beban · ${esc(fmtDate(d))}</div>
  ${ws.map(w => sessionCard(w, d)).join('')}
  <button class="btn ${ws.length ? 'ghost' : 'big pri'}" data-act="newSession">${ws.length ? '+ Sesi beban lagi' : 'Mulai sesi angkat beban'}</button>
  <div class="sect">Cardio</div>
  ${cs.length ? `<div class="card flush">${cs.map(w => { const c = CARDIO[w.kind] || CARDIO.other; return `<div class="li" data-act="editCardio" data-id="${esc(w.id)}"><div class="th">${ic(c.i)}</div><div class="lb"><b>${esc(c.n)}</b><small>${cardioDesc(w)}</small></div><div class="rt">${r0(workoutKcal(w, d))}<small>kcal</small></div></div>`; }).join('')}</div>` : ''}
  <button class="btn" data-act="addCardio">+ Catat cardio</button>
  <div class="sect">Ringkasan &amp; progres</div>
  ${weekCard(S.wk)}
  ${muscleCard(true)}
  ${cardioCard()}
  ${P.strength}
  ${P.weeks}`;
}
function setMeta(date, sets, i, exId, gym, ent) {
  const s = sets[i];
  if (!isSet(s)) return '';
  const hist = exHistory(exId, date, gym, hasVar(ent) ? vkey(ent) : undefined);
  const bestPrev = bestScore(hist);
  let sessBest = 0; sets.forEach((x, j) => { if (j < i) sessBest = Math.max(sessBest, setScore(x)); });
  const sc = setScore(s);
  const pr = hist.length && sc > Math.max(bestPrev, sessBest) && sc > 0;
  const first = !hist.length;
  const e = s.kg > 0 && !s.sec ? `e1RM ${r1(e1rm(s))}` : '';
  return `${e}${pr ? ' <span class="pr">PR</span>' : ''}${first && i === 0 ? ` <span class="mut">(pertama kali${hasVar(ent) ? ' dengan ' + esc(vtxt(ent)) : gym ? ' di gym ini' : ''})</span>` : ''}`;
}
function hintHTML(e, date, gym) {
  const h = lastHint(e, date, gym);
  if (!h) return '<small class="hint">Belum ada riwayat — set pertama jadi patokan.</small>';
  const where = h.other ? ` di gym lain${h.gym ? ' (' + esc(h.gym) + ')' : ''}` : '';
  const vt = h.vt || h.note ? ' [' + esc([h.vt, h.note].filter(Boolean).join(' · ')) + ']' : '';
  const warn = h.otherVar ? ` (<b>alat/posisi beda</b> dari yang kamu pilih, jadi tidak sebanding — anggap ini set pertama)` : h.other ? ' (alat tiap gym bisa terasa beda, sesuaikan)' : '';
  return `<small class="hint">Terakhir (${esc(fmtShort(h.date))})${where}${vt}${h.uni ? ' per sisi' : ''}: ${esc(h.txt)}<br>${h.otherVar ? '' : '→ ' + esc(h.tip)}${warn}</small>`;
}
function sessionSummary(w, date) {
  const exs = (w.ex || []).filter(e => e.sets.some(isSet));
  const nSet = sum(exs, e => e.sets.filter(isSet).length);
  const vol = sum(exs, e => sum(e.sets.filter(isSet), s => s.sec > 0 ? 0 : (s.kg || 0) * (s.reps || 0)));
  const mins = w.minutes > 0 ? w.minutes : strengthMin(w);
  const prs = exs.filter(e => {
    const vk = hasVar(e) ? vkey(e) : undefined, prev = bestScore(exHistory(e.id, date, w.gym, vk));
    return prev > 0 && Math.max(...e.sets.filter(isSet).map(setScore)) > prev;
  }).map(e => getEx(e.id).n);
  const rows = exs.map(e => `<div class="sl"><b>${esc(getEx(e.id).n)}${hasVar(e) ? ' <small class="mut">' + esc(vtxt(e)) + '</small>' : ''}</b><span>${e.sets.filter(isSet).map(setTxt).join(' · ')}</span></div>`).join('');
  return `<div class="card sess done" data-w="${esc(w.id)}">
    <div class="rowb"><b>Sesi beban selesai</b><span class="mut">${esc(w.t || '')}${w.gym ? ' · ' + esc(w.gym) : ''}</span></div>
    <div class="cstat"><div><b>${r0(mins)}</b><small>menit</small></div><div><b>${exs.length}</b><small>gerakan</small></div><div><b>${nSet}</b><small>set</small></div><div><b>${fmtN(r0(vol))}</b><small>volume kg</small></div></div>
    <div class="fine">Terbakar ≈ <b>${r0(workoutKcal(w, date))}</b> kcal${prs.length ? ` · PR baru: <b>${esc(prs.join(', '))}</b>` : ''}</div>
    ${rows ? `<div class="sls">${rows}</div>` : ''}
    <div class="inl"><button class="btn sm" data-act="reopenSes" data-id="${esc(w.id)}">Buka lagi</button><button class="btn sm ghost danger" data-act="delSession" data-id="${esc(w.id)}">Hapus sesi</button></div>
  </div>`;
}
function sessionCard(w, date) {
  if (w.done) return sessionSummary(w, date);
  const run = w.startedAt, gyms = gymList();
  return `<div class="card sess" data-w="${esc(w.id)}">
    <div class="rowb"><b>Sesi beban</b><span class="sesr"><span class="mut" id="sk-${esc(w.id)}">≈ ${r0(workoutKcal(w, date))} kcal</span><button class="btn sm pri" data-act="finishSes" data-id="${esc(w.id)}">Selesai</button></span></div>
    <label class="grow"><small>Gym (kalibrasi beban tiap gym bisa beda)</small><input class="in" data-in="g:${esc(w.id)}" data-ch="g:${esc(w.id)}" value="${esc(w.gym || '')}" placeholder="mis. Celebrity Fitness Kuningan" maxlength="40"></label>
    ${gyms.length ? `<div class="chips">${gyms.slice(0, 6).map((g, i) => `<button class="chip sm ${norm(g) === norm(w.gym || '') ? 'on' : ''}" data-act="setGym" data-id="${esc(w.id)}" data-i="${i}">${esc(g)}</button>`).join('')}</div>` : ''}
    <div class="inl wrap">
      <label class="grow"><small>Durasi (menit)</small><input class="in" inputmode="numeric" data-in="w:${esc(w.id)}:minutes" id="wm-${esc(w.id)}" value="${w.minutes || ''}" placeholder="${r0(strengthMin({ ex: w.ex, minutes: 0 }))} (otomatis)"></label>
      <label class="grow"><small>Intensitas</small><select class="in" data-ch="w:${esc(w.id)}:intensity">${INT_LBL.map((l, i) => `<option value="${i}" ${(w.intensity != null ? w.intensity : 1) === i ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn sm ${run ? 'danger' : ''}" data-act="timer" data-id="${esc(w.id)}" id="tm-${esc(w.id)}">${run ? '■ Stop' : '▶ Timer'}</button>
    </div>
    ${(w.ex || []).map(e => exCard(w, e, date)).join('')}
    <button class="btn sm" data-act="pickEx" data-id="${esc(w.id)}">+ Tambah gerakan</button>
    <button class="btn sm ghost danger" data-act="delSession" data-id="${esc(w.id)}">Hapus sesi</button>
  </div>`;
}
function setRow(w, e, s, i, date, timed) {
  const k = `${esc(w.id)}:${esc(e.uid)}:${i}`;
  const meta = `<div class="meta" id="mt-${esc(e.uid)}-${i}">${setMeta(date, e.sets, i, e.id, w.gym, e)}</div>`;
  const del = `<button class="x" data-act="delSet" data-id="${esc(w.id)}" data-e="${esc(e.uid)}" data-i="${i}" aria-label="Hapus set">✕</button>`;
  if (timed) {
    const sec = s.sec || 0;
    const legacy = !sec && s.reps > 0 ? `<div class="meta">Data lama: ${s.reps} reps. Isi menit/detik agar terhitung sebagai durasi.</div>` : '';
    return `<div class="sr"><span class="sn">${i + 1}</span>
      <input class="in" inputmode="numeric" data-in="s:${k}:min" value="${sec ? Math.floor(sec / 60) : ''}" placeholder="0">
      <input class="in" inputmode="numeric" data-in="s:${k}:sec" value="${sec ? sec % 60 : ''}" placeholder="0">
      ${del}${legacy}${meta}</div>`;
  }
  const open = S.openSet === k, dat = `data-id="${esc(w.id)}" data-e="${esc(e.uid)}" data-i="${i}"`;
  const sum = [hasRir(s) ? (s.rir === 0 ? 'Gagal (RIR 0)' : 'RIR ' + (s.rir >= 4 ? '4+' : s.rir)) : '', s.fr > 0 ? '+' + s.fr + ' dibantu' : ''].filter(Boolean).join(' · ');
  const det = open ? `<div class="sxd"><div class="sxl">Sisa tenaga (RIR) — 0 = sampai gagal</div>
      <div class="inl">${[0, 1, 2, 3, 4].map(n => `<button class="chip sm ${hasRir(s) && s.rir === n ? 'on' : ''}" data-act="rir" ${dat} data-v="${n}">${n === 0 ? 'Gagal' : n === 4 ? '4+' : n}</button>`).join('')}</div>
      <div class="sxl">Rep dibantu / dipaksa (assisted) — di luar angka reps</div>
      <div class="inl"><button class="chip sm" data-act="fr" ${dat} data-v="-1" aria-label="Kurangi">−</button><b class="frn">${s.fr || 0}</b><button class="chip sm" data-act="fr" ${dat} data-v="1" aria-label="Tambah">+</button></div></div>` : '';
  const tgl = `<div class="sx"><button class="chip sm sxb ${sum ? 'on' : ''}" data-act="setx" data-k="${k}">${sum ? esc(sum) : '＋ RIR / dibantu'}</button></div>`;
  return `<div class="sr"><span class="sn">${i + 1}</span>
    <input class="in" inputmode="decimal" data-in="s:${k}:kg" value="${s.kg === 0 ? '' : s.kg}" placeholder="BB">
    <input class="in" inputmode="numeric" data-in="s:${k}:reps" value="${s.reps || ''}" placeholder="0">
    ${del}${meta}${tgl}${det}</div>`;
}
function exCard(w, e, date) {
  const ex = getEx(e.id), timed = !!ex.time;
  return `<div class="exc" data-e="${esc(e.uid)}">
    <div class="exh"><div class="thumb" data-act="exInfo" data-ex="${esc(ex.id)}">${exThumb(ex, 1)}</div>
      <div class="lb"><b>${esc(ex.n)}</b><small>${esc(ex.m || ex.g)}</small><span id="ht-${esc(e.uid)}">${hintHTML(e, date, w.gym)}</span></div>
      <button class="x" data-act="delEx" data-id="${esc(w.id)}" data-e="${esc(e.uid)}" aria-label="Hapus gerakan">✕</button></div>
    <div class="inl"><button class="chip sm" data-act="swapEx" data-id="${esc(w.id)}" data-e="${esc(e.uid)}">${ic('swap')} Ganti gerakan</button><button class="chip sm ${e.uni ? 'on' : ''}" data-act="uni" data-id="${esc(w.id)}" data-e="${esc(e.uid)}">↔ Satu sisi</button></div>
    <div class="chips scroll vrow">${EQUIP.map(q => `<button class="chip sm ${e.eq === q ? 'on' : ''}" data-act="evar" data-id="${esc(w.id)}" data-e="${esc(e.uid)}" data-f="eq" data-v="${q}">${q}</button>`).join('')}</div><div class="chips vrow">${POSES.map(q => `<button class="chip sm ${e.pos === q ? 'on' : ''}" data-act="evar" data-id="${esc(w.id)}" data-e="${esc(e.uid)}" data-f="pos" data-v="${q}">${q}</button>`).join('')}</div>
    <div class="inl"><input class="in sm" data-in="n:${esc(w.id)}:${esc(e.uid)}" value="${esc(e.note || '')}" placeholder="Variasi: grip sempit, V-handle…" maxlength="60"></div>
    <div class="sets">
      <div class="sh"><span>Set</span>${timed ? '<span>Menit</span><span>Detik</span>' : `<span>Beban (kg)</span><span>${e.uni ? 'Reps /sisi' : 'Reps'}</span>`}<span></span></div>
      ${e.sets.map((s, i) => setRow(w, e, s, i, date, timed)).join('')}
    </div>
    <button class="btn sm ghost" data-act="addSet" data-id="${esc(w.id)}" data-e="${esc(e.uid)}">+ Set</button>
  </div>`;
}
function swapTarget() { const w = findW(pick.wid); return w && w.ex.find(e => e.uid === pick.swap); }
const findW = id => (dayR(S.date).workouts || []).find(w => w.id === id);

/* Exercise picker */
let pick = null;
function openPicker(wid, swap) { pick = { wid, swap: swap || null, q: '', g: 'Semua', detail: null }; openModal(pickerModal, () => { pick = null; }); }
function createExHTML(p) {
  const c = p.creating;
  const bases = EXERCISES.map(resolveEx);
  const base = c.base ? bases.find(e => e.id === c.base) : null;
  return `<div class="mh"><button class="x back" data-act="cxcancel">‹ Batal</button><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  <h3 class="exn">${c.fromVariant ? 'Buat variasi' : 'Gerakan baru'}</h3>
  <label class="lbl">Nama gerakan</label><input class="in" data-in="cx:name" value="${esc(c.name)}" maxlength="50" placeholder="mis. Seated Row Grip Sempit">
  <label class="lbl">Kelompok otot</label>
  <div class="chips">${MUSCLE_GROUPS.filter(g => g !== 'Semua').concat(['Lainnya']).map(g => `<button class="chip ${c.g === g ? 'on' : ''}" data-act="cxg" data-v="${g}">${g}</button>`).join('')}</div>
  <label class="lbl">Mirip gerakan apa? (dipakai untuk ilustrasi &amp; petunjuk)</label>
  <select class="in" data-ch="cx:base"><option value="">— tanpa ilustrasi —</option>${bases.map(e => `<option value="${esc(e.id)}" ${c.base === e.id ? 'selected' : ''}>${esc(e.n)} (${esc(e.g)})</option>`).join('')}</select>
  ${base ? `<div class="pair"><div><span>Awal</span>${exImg(base, 0)}</div>${nFr(base) > 1 ? `<div><span>Akhir</span>${exImg(base, 1)}</div>` : ''}</div>` : ''}
  <div class="chips"><button class="chip ${c.uni ? 'on' : ''}" data-act="cxuni">Dilakukan satu sisi (kiri/kanan)</button><button class="chip ${c.time ? 'on' : ''}" data-act="cxtime">⏱ Berbasis waktu (plank, tahan)</button></div>
  <div class="fine">Riwayat dan rekor gerakan ini dicatat terpisah dari gerakan asalnya, jadi progresnya tidak tercampur.</div>
  <button class="btn pri big" data-act="cxsave">Simpan gerakan</button>`;
}
function pickerModal() {
  const p = pick;
  if (p.creating) return createExHTML(p);
  if (p.detail) return detailHTML(getEx(p.detail), p.wid);
  const q = norm(p.q);
  const list = allEx().filter(e => (p.g === 'Semua' || e.g === p.g) && (!q || norm(e.n + ' ' + (e.al || '') + ' ' + e.g + ' ' + (e.m || '')).includes(q)));
  const cur = p.swap ? swapTarget() : null;
  return `<div class="mh"><h3>${cur ? 'Ganti gerakan' : 'Pilih gerakan'}</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  ${cur ? `<div class="fine">Mengganti <b>${esc(getEx(cur.id).n)}</b>. Set, beban, dan reps yang sudah diisi tetap dipakai.</div>` : ''}
  <input class="in" id="pq" data-in="pq" value="${esc(p.q)}" placeholder="Cari: bench, squat, tarik, bahu…" autocomplete="off">
  <div class="chips wrapc">${MUSCLE_GROUPS.map(g => `<button class="chip ${p.g === g ? 'on' : ''}" data-act="pg" data-v="${g}">${g}</button>`).join('')}</div>
  <div id="plist">${pickList(list)}</div>
  ${p.q.trim() ? `<button class="btn ghost" data-act="customEx">+ Buat gerakan "${esc(p.q.trim())}"</button>` : ''}`;
}
function pickList(list) {
  if (!list.length) return '<div class="empty">Tidak ada gerakan cocok.</div>';
  return list.map(e => `<div class="li" data-act="pickDetail" data-ex="${esc(e.id)}"><div class="thumb">${exThumb(e, 1)}</div><div class="lb"><b>${esc(e.n)}</b><small>${esc(e.g)} · ${esc(e.m || '')}</small></div><span class="mut">›</span></div>`).join('');
}
function detailHTML(ex, wid) {
  return `<div class="mh"><button class="x back" data-act="pickBack">‹ Kembali</button><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  <h3 class="exn">${esc(ex.n)}</h3>
  ${ex.poses || photoOf(ex) ? `<div class="pair"><div><span>${nFr(ex) > 1 ? 'Awal' : 'Posisi'}</span>${exImg(ex, 0)}</div>${nFr(ex) > 1 ? `<div><span>Akhir</span>${exImg(ex, 1)}</div>` : ''}</div><div class="fine">${photoOf(ex) ? 'Ilustrasi hasil generate AI — pakai sebagai pengingat bentuk gerakan.' : 'Area oranye = otot yang bekerja. Ilustrasi skematis, bukan foto — pakai sebagai pengingat bentuk gerakan.'}</div>` : '<div class="empty">' + (ex.id.startsWith('c_') ? 'Gerakan buatan sendiri.' : 'Belum ada gambar untuk gerakan ini.') + '</div>'}
  <div class="card"><b>Otot utama</b><p>${esc(ex.m || ex.g)}</p>${ex.cue ? `<b>Cara melakukan</b><p>${esc(ex.cue)}</p>` : ''}</div>
  ${wid ? `<button class="btn pri big" data-act="addEx" data-ex="${esc(ex.id)}">${pick && pick.swap ? 'Pakai gerakan ini (ganti)' : 'Tambah ke sesi'}</button>` : ''}
  ${ex.id.startsWith('c_') ? `<label class="lbl">Nama gerakan (bisa diperbaiki)</label><input class="in" data-in="cxn:${esc(ex.id)}" value="${esc(ex.n)}" maxlength="50"><label class="lbl">Ilustrasi mirip gerakan apa?</label><select class="in" data-ch="cxbase:${esc(ex.id)}"><option value="">— tanpa ilustrasi —</option>${EXERCISES.map(e => `<option value="${esc(e.id)}" ${ex.base === e.id ? 'selected' : ''}>${esc(e.n)}</option>`).join('')}</select>` : ''}
  <button class="btn ghost" data-act="exVariant" data-ex="${esc(ex.id)}">＋ Buat variasi dari gerakan ini (grip, sisi, alat)</button>`;
}

/* Cardio modal */
let cd = null;
function openCardio(w) {
  cd = w ? { ...clone(w) } : { id: null, type: 'c', kind: 'tread', minutes: '', speed: '8', incline: '0', intensity: 1, t: nowHM(), kcal: 0, km: 0, elev: 0, date: null, busy: false, err: '' };
  openModal(cardioModal, () => { cd = null; });
}
function cardioKcalNow() {
  if (!cd) return 0;
  return r0(workoutKcal({ type: 'c', kind: cd.kind, minutes: num(cd.minutes), speed: num(cd.speed), incline: num(cd.incline), intensity: cd.intensity, kcal: num(cd.kcal) }, cd.date || S.date));
}
function cardioShotPrompt() {
  return `Ini screenshot ringkasan workout dari aplikasi kebugaran (mis. Apple Fitness / Apple Kesehatan, bisa berbahasa Inggris atau Indonesia). Baca angkanya persis seperti tertulis.
Aturan:
- "kind" pilih salah satu: outwalk (Outdoor Walk/Run, jalan atau lari luar), tread (Indoor Walk/Run/treadmill), bike (sepeda statis), outbike (Outdoor Cycling), row, ellip, stair, rope, swim, hiit, other.
- "minutes" = Workout Time (jam:menit:detik) diubah ke menit desimal (0:29:43 = 29.72). Jangan pakai rentang jam mulai-selesai.
- "km" = Distance dalam kilometer. Koma desimal ("1,65") berarti 1.65. Jika dalam mil, ubah ke km.
- "active_kcal" = Active Kilocalories (bukan Total). "total_kcal" = Total Kilocalories bila ada.
- "elev_m" = Elevation Gain (meter) bila ada.
- "date" format YYYY-MM-DD dan "start" format HH:MM dari tanggal dan jam mulai bila terlihat.
- Isi null bila tidak terlihat. Jangan menebak.
Balas HANYA JSON: {"ok":true,"kind":"outwalk","minutes":0,"km":0,"active_kcal":0,"total_kcal":0,"elev_m":0,"date":"YYYY-MM-DD","start":"HH:MM","notes":""}
Jika bukan screenshot workout: {"ok":false,"notes":"alasan"}`;
}
async function runCardioShot(file) {
  const d = cd; if (!d || d.busy) return;
  d.busy = true; d.err = ''; drawModal(true);
  try {
    const r = await prepImage(file);
    const out = await S.sample.json(cardioShotPrompt(), { images: [r.blob], cache: false });
    URL.revokeObjectURL(r.preview);
    if (cd !== d) return;
    if (!out || !out.ok || !(num(out.minutes) > 0)) { d.err = 'Claude: ' + ((out && out.notes) || 'tidak menemukan data workout di gambar ini.'); }
    else {
      if (CARDIO[out.kind]) d.kind = out.kind;
      d.minutes = String(r1(num(out.minutes)));
      d.km = num(out.km) > 0 ? r1(num(out.km) * 100) / 100 : 0;
      if (d.km > 0) d.speed = String(r1(d.km / (num(out.minutes) / 60)));
      d.kcal = num(out.active_kcal) > 0 ? r0(num(out.active_kcal)) : 0;
      d.elev = num(out.elev_m) > 0 ? r0(num(out.elev_m)) : 0;
      d.incline = '0';
      d.total = num(out.total_kcal) > 0 ? r0(num(out.total_kcal)) : 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(out.date || '') && out.date <= today()) d.date = out.date;
      if (/^\d{1,2}:\d{2}$/.test(out.start || '')) d.t = out.start.padStart(5, '0');
      d.fromShot = true;
    }
  } catch (e) { if (cd === d) d.err = errCopy(e); }
  if (cd === d) { d.busy = false; drawModal(true); }
}
function cardioModal() {
  const c = CARDIO[cd.kind];
  return `<div class="mh"><h3>${cd.id ? 'Ubah cardio' : 'Catat cardio'}</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  ${cd.id ? '' : `<div class="card"><b>Isi otomatis dari screenshot</b><div class="fine">Screenshot ringkasan workout dari Apple Fitness / Kesehatan, lalu Claude membaca angkanya.</div>
    <label class="btn ${S.imgOK && !cd.busy ? '' : 'dis'}">${cd.busy ? 'Membaca…' : 'Pilih screenshot'}<input type="file" accept="image/*" hidden data-ch="cshot" ${S.imgOK && !cd.busy ? '' : 'disabled'}></label>
    ${cd.err ? `<div class="err">${esc(cd.err)}</div>` : ''}
    ${cd.fromShot ? `<div class="fine okc">${ic('check')} Terbaca. Periksa angka di bawah sebelum menyimpan.${cd.date && cd.date !== S.date ? ' Akan disimpan di tanggal ' + esc(fmtDate(cd.date)) + '.' : ''}</div>` : ''}</div>`}
  <div class="chips">${Object.keys(CARDIO).map(k => `<button class="chip ${cd.kind === k ? 'on' : ''}" data-act="ckind" data-v="${k}">${ic(CARDIO[k].i)} ${esc(CARDIO[k].n)}</button>`).join('')}</div>
  <label class="lbl">Durasi (menit)</label><input class="in" inputmode="decimal" data-in="c:minutes" value="${esc(cd.minutes)}" placeholder="mis. 30">
  ${c.speed ? `<div class="inl"><label class="grow"><small>Kecepatan (km/jam)</small><input class="in" inputmode="decimal" data-in="c:speed" value="${esc(cd.speed)}"></label><label class="grow"><small>Elevasi / inkline (%)</small><input class="in" inputmode="decimal" data-in="c:incline" value="${esc(cd.incline)}"></label></div>` : `<label class="lbl">Intensitas</label><div class="chips">${INT_LBL.map((l, i) => `<button class="chip ${cd.intensity === i ? 'on' : ''}" data-act="cint" data-v="${i}">${l}</button>`).join('')}</div><div class="fine">Ringan = bisa ngobrol santai · Sedang = ngobrol terputus · Berat = sulit bicara.</div>`}
  <div class="card tot"><div><small>${num(cd.kcal) > 0 ? 'Kalori aktif (Apple)' : 'Estimasi terbakar'}</small><b id="ckcal">${cardioKcalNow()} kcal</b></div>${c.speed || num(cd.km) > 0 ? `<div><small>Jarak</small><b id="ckm">${kmTxt(num(cd.km) > 0 ? num(cd.km) : num(cd.speed) * num(cd.minutes) / 60)} km</b></div>` : ''}<div><small>BB dipakai</small><b>${r1(weightKg(S.date))} kg</b></div></div>
  ${num(cd.kcal) > 0 ? `<div class="fine">Memakai <b>kalori aktif</b> dari Apple${cd.total ? ` (total ${cd.total} kcal sudah termasuk kalori istirahat, jadi tidak dipakai agar tidak dihitung dobel)` : ''}. <a data-act="cnokcal">Hitung dengan rumus saja</a></div>` : ''}
  <div class="fine">${c.speed ? 'Rumus ACSM jalan/lari (kalori di atas istirahat). Cocok untuk tempo stabil.' : 'Memakai nilai MET dari Compendium of Physical Activities (dibulatkan).'}</div>
  <button class="btn pri big" data-act="saveCardio">Simpan</button>
  ${cd.id ? '<button class="btn danger" data-act="delCardio">Hapus</button>' : ''}`;
}

/* ---------- Progress tab ---------- */
function lineChart(pts, { unit = '', color = 'var(--accent)', fmt = r1 } = {}) {
  if (!pts.length) return '<div class="empty">Belum ada data.</div>';
  const w = 320, h = 150, L = 34, R = 10, T = 12, B = 22;
  const xs = pts.map(p => parseYmd(p.d).getTime()), ys = pts.map(p => p.v);
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x0 === x1) x1 = x0 + 864e5;
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pd = (y1 - y0) * 0.2 || Math.max(1, Math.abs(y0) * 0.05); y0 -= pd; y1 += pd;
  const X = t => L + (t - x0) / (x1 - x0) * (w - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (h - T - B);
  const path = pts.map((p, i) => (i ? 'L' : 'M') + r1(X(xs[i])) + ' ' + r1(Y(p.v))).join(' ');
  const gl = [0, 0.5, 1].map(f => { const v = y0 + (y1 - y0) * f; return `<line class="gl" x1="${L}" x2="${w - R}" y1="${r1(Y(v))}" y2="${r1(Y(v))}"/><text class="gt" x="${L - 4}" y="${r1(Y(v)) + 3}" text-anchor="end">${fmt(v)}</text>`; }).join('');
  const dots = pts.map((p, i) => `<circle cx="${r1(X(xs[i]))}" cy="${r1(Y(p.v))}" r="3" fill="${color}"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img">${gl}<path d="${path}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>${dots}<text class="gt" x="${L}" y="${h - 6}">${esc(fmtShort(pts[0].d))}</text><text class="gt" x="${w - R}" y="${h - 6}" text-anchor="end">${esc(fmtShort(pts[pts.length - 1].d))}</text></svg>`;
}
function barChart(list, target, o = {}) {
  const w = 320, h = o.pct ? 176 : 156, L = 8, R = 8, T = 22, B = o.pct ? 40 : 22;
  const mx = Math.max(target * 1.2, ...list.map(x => x.v), 1);
  const bw = (w - L - R) / list.length, many = list.length > 8;
  const Y = v => T + (1 - v / mx) * (h - T - B);
  const val = v => many ? (v >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + 'k' : String(v)) : fmtN(v);
  const bars = list.map((x, i) => {
    const cx = L + i * bw + bw / 2, hh = (h - B) - Y(x.v), over = x.v > target * 1.05;
    const col = x.v === 0 ? 'var(--line)' : over ? 'var(--bad)' : 'var(--accent)';
    let t = `<rect x="${r1(L + i * bw + 2)}" y="${r1(x.v ? Y(x.v) : h - B - 2)}" width="${r1(bw - 4)}" height="${r1(x.v ? Math.max(0, hh) : 2)}" rx="2" fill="${col}"/>`;
    t += `<text class="bv ${many ? 's' : ''}" x="${r1(cx)}" y="${r1((x.v ? Y(x.v) : h - B - 2) - 4)}" text-anchor="middle">${x.v ? val(x.v) : '–'}</text>`;
    if (o.dow) { const dt = parseYmd(x.d); t += `<text class="gt" x="${r1(cx)}" y="${h - B + 12}" text-anchor="middle">${DAYS_ID[dt.getDay()]}</text><text class="gt" x="${r1(cx)}" y="${h - B + 23}" text-anchor="middle">${dt.getDate()}</text>`; }
    else if (i % 2 === (list.length - 1) % 2) t += `<text class="gt" x="${r1(cx)}" y="${h - 6}" text-anchor="middle">${parseYmd(x.d).getDate()}</text>`;
    if (o.pct) t += `<text class="gp ${x.v === 0 ? '' : over ? 'bad' : x.v >= target * 0.9 ? 'ok' : ''}" x="${r1(cx)}" y="${h - 4}" text-anchor="middle">${x.v ? r0(x.v / target * 100) + '%' : ''}</text>`;
    return t;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img"><line class="tl" x1="${L}" x2="${w - R}" y1="${r1(Y(target))}" y2="${r1(Y(target))}"/><text class="gt" x="${L}" y="${r1(Y(target)) - 3}">target ${fmtN(target)}</text>${bars}</svg>`;
}
function progParts() {
  const end = today(), tg = targets();
  const last14 = []; for (let i = 13; i >= 0; i--) { const d = addDays(end, -i); last14.push({ d, v: r0(totals(d).kcal) }); }
  const logged = last14.filter(x => x.v > 0);
  const avg = logged.length ? sum(logged, x => x.v) / logged.length : 0;
  const last7 = []; for (let i = 6; i >= 0; i--) last7.push(addDays(end, -i));
  const lg7 = last7.filter(d => totals(d).kcal > 0);
  const avgP = lg7.length ? sum(lg7, d => totals(d).p) / lg7.length : 0;
  const avgF = lg7.length ? sum(lg7, d => totals(d).fiber) / lg7.length : 0;
  const wl = weightLog();
  const gyms = gymList();
  if (S.progGym && !gyms.some(g => norm(g) === norm(S.progGym))) S.progGym = '';
  const wTxt = wl.length > 1 ? (() => { const a = wl[0], b = wl[wl.length - 1]; const diff = r1(b.v - a.v); return `${diff > 0 ? '+' : ''}${diff} kg sejak ${fmtShort(a.d)}`; })() : 'catat lewat ikon timbangan di kanan atas';
  // exercises with history
  const exIds = []; Object.keys(S.days).forEach(d => (S.days[d].workouts || []).forEach(w => { if (w.type === 's') (w.ex || []).forEach(e => { if (!exIds.includes(e.id) && e.sets.some(isSet)) exIds.push(e.id); }); }));
  if (!S.progEx || !exIds.includes(S.progEx)) S.progEx = exIds[0] || null;
  let exSec = '<div class="empty">Belum ada riwayat latihan beban.</div>';
  if (S.progEx) {
    const vars = exVariants(S.progEx); if (S.progVar && !(S.progVar in vars)) S.progVar = '';
    const h = exHistory(S.progEx, null, S.progGym, S.progVar ? S.progVar : undefined);
    const timed = !!getEx(S.progEx).time;
    const useKg = !timed && h.some(x => x.sets.some(s => s.kg > 0));
    const pts = h.map(x => ({ d: x.date, v: r1(Math.max(...x.sets.map(setScore))) }));
    const best = bestScore(h);
    const bestSet = (() => { let b = null; h.forEach(x => x.sets.forEach(s => { if (!b || setScore(s) > setScore(b)) b = s; })); return b; })();
    const pex = getEx(S.progEx);
    const fig = pex.poses || photoOf(pex) ? `<div class="pair mini"><div><span>${nFr(pex) > 1 ? 'Awal' : 'Posisi'}</span>${exImg(pex, 0)}</div>${nFr(pex) > 1 ? `<div><span>Akhir</span>${exImg(pex, 1)}</div>` : ''}</div>` : '';
    exSec = `<select class="in" data-ch="progEx">${exIds.map(id => `<option value="${esc(id)}" ${id === S.progEx ? 'selected' : ''}>${esc(getEx(id).n)}</option>`).join('')}</select>
      ${gyms.length ? `<select class="in" data-ch="progGym"><option value="">Semua gym</option>${gyms.map(g => `<option value="${esc(g)}" ${norm(g) === norm(S.progGym) ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select><div class="fine">Beban antar gym bisa beda kalibrasi. Pilih satu gym agar perbandingan adil (sesi lama tanpa nama gym ikut dihitung).</div>` : ''}
      ${Object.keys(vars).length > 1 ? `<select class="in" data-ch="progVar"><option value="">Semua alat &amp; posisi</option>${Object.keys(vars).map(k => `<option value="${esc(k)}" ${k === S.progVar ? 'selected' : ''}>${esc(vars[k])}</option>`).join('')}</select><div class="fine">Dumbbell, kabel, mesin, berdiri atau duduk punya beban yang tidak sebanding. Pilih satu agar grafik adil.</div>` : ''}
      ${fig}<div class="fine">${timed ? 'Durasi terbaik per sesi.' : useKg ? 'Perkiraan 1RM (rumus Epley: beban × (1 + reps/30)) per sesi — akurat untuk set ≤10 reps.' : 'Reps terbaik per sesi (gerakan berat badan).'}</div>
      ${h.length ? lineChart(pts, { color: 'var(--accent)', fmt: timed ? fmtDur : r1 }) : '<div class="empty">Belum ada data untuk gym ini.</div>'}
      <div class="trio"><div><small>Rekor</small><b>${timed ? fmtDur(best) : useKg ? r1(best) + ' kg' : best + ' reps'}</b></div><div><small>Set terbaik</small><b>${bestSet ? setTxt(bestSet) : '-'}</b></div><div><small>Sesi tercatat</small><b>${h.length}</b></div></div>`;
  }
  // weekly frequency
  const weeks = []; for (let k = 3; k >= 0; k--) { let s = 0, cm = 0; for (let i = 0; i < 7; i++) { const d = addDays(end, -(k * 7 + i)); (dayR(d).workouts || []).forEach(w => { if (w.type === 's') s++; else cm += num(w.minutes); }); } weeks.push({ s, cm: r0(cm), k }); }
  const P = {};
  P.weight = `<div class="card"><div class="rowb"><b>Grafik berat</b><small class="mut">${esc(wTxt)}</small></div>${lineChart(wl.slice(-60).map(x => ({ d: x.d, v: x.v })), { color: 'var(--ok)' })}</div>`;
  P.cal14 = `<div class="card"><div class="rowb"><b>Kalori 14 hari</b><small class="mut">rata-rata ${fmtN(avg)} kcal</small></div>${barChart(last14, tg.kcal)}
    <div class="trio"><div><small>Protein rata-rata (7 hr)</small><b>${r0(avgP)} g</b><small class="${avgP >= tg.protein * 0.9 ? 'okc' : 'badc'}">target ${tg.protein}</small></div><div><small>Serat rata-rata (7 hr)</small><b>${r0(avgF)} g</b><small class="${avgF >= tg.fiber * 0.9 ? 'okc' : 'badc'}">target ${tg.fiber}</small></div></div></div>`;
  P.strength = `<div class="card"><div class="rowb"><b>Kekuatan</b></div>${exSec}</div>`;
  P.weeks = `<div class="card"><b>Konsistensi latihan (4 minggu terakhir)</b>
    <div class="weeks">${weeks.map(w => `<div><small>${w.k === 0 ? 'Minggu ini' : w.k + ' mgg lalu'}</small><b>${w.s}×</b><small>beban</small><b class="c2">${w.cm}</b><small>mnt cardio</small></div>`).join('')}</div></div>`;
  return P;
}

/* ---------- Coach tab ---------- */
function setsPerGroup(dates) {
  const g = {};
  dates.forEach(d => (dayR(d).workouts || []).forEach(w => { if (w.type === 's') (w.ex || []).forEach(e => { const n = e.sets.filter(isSet).length; if (n) { const gr = getEx(e.id).g; g[gr] = (g[gr] || 0) + n; } }); }));
  return g;
}
function dayLine(d) {
  const t = totals(d), dd = dayR(d);
  const wk = (dd.workouts || []).map(w => w.type === 's' ? `beban(${(w.ex || []).map(e => getEx(e.id).n).join(', ')})` : `${(CARDIO[w.kind] || CARDIO.other).n} ${r0(num(w.minutes))}mnt`).join('; ');
  return `${d}: makan ${r0(t.kcal)} kcal, P ${r0(t.p)}g, K ${r0(t.c)}g, L ${r0(t.f)}g, serat ${r0(t.fiber)}g; terbakar ${r0(burned(d))} kcal; latihan: ${wk || '-'}`;
}

const hasLog = d => { const x = dayR(d); return !!((x.meals || []).length || (x.workouts || []).length); };
// Rangkuman per blok 7 hari (blok 1 = 7 hari terakhir sebelum hari ini), maks n minggu, hanya sejak data pertama
function weeklyContext(n) {
  const tg = targets(), td = today(), first = Object.keys(S.days).filter(hasLog).sort()[0] || td, out = [];
  for (let w = 0; w < n; w++) {
    const days = []; for (let i = 1; i <= 7; i++) days.push(addDays(td, -(w * 7 + i)));
    if (days[0] < first) break;
    const lg = days.filter(d => (dayR(d).meals || []).length), all = days.filter(hasLog);
    const ds = days.slice().reverse(), rng = ds[0].slice(5) + '..' + ds[6].slice(5);
    if (!all.length) { out.push(`M-${w + 1} (${rng}): tidak ada catatan`); continue; }
    const tt = lg.map(totals), avg = k => lg.length ? r0(sum(tt, x => x[k]) / lg.length) : 0;
    const pOk = tt.filter(x => x.p >= tg.protein * 0.9).length, kOk = tt.filter(x => Math.abs(x.kcal - tg.kcal) <= tg.kcal * 0.1).length;
    const sess = sum(days, d => (dayR(d).workouts || []).filter(x => x.type === 's').length);
    const card = sum(days, d => (dayR(d).workouts || []).filter(x => x.type !== 's').reduce((a, x) => a + num(x.minutes), 0));
    const ws = days.filter(d => dayR(d).weight).map(d => dayR(d).weight), wavg = ws.length ? r1(ws.reduce((a, b) => a + b, 0) / ws.length) : null;
    out.push(`M-${w + 1} (${rng}): makan tercatat ${lg.length}/7 hari; rata ${avg('kcal')} kcal, P ${avg('p')}g, K ${avg('c')}g, L ${avg('f')}g; protein≥90% target ${pOk} hari; kalori dalam ±10% target ${kOk} hari; sesi beban ${sess}; cardio ${r0(card)} mnt; berat rata ${wavg === null ? '-' : wavg + ' kg (' + ws.length + 'x timbang)'}`);
  }
  return out;
}
function weightTrend() {
  const wl = weightLog(); if (wl.length < 2) return wl.length ? `hanya 1 catatan: ${wl[0].d} ${wl[0].v} kg` : 'belum ada catatan berat';
  const f = wl[0], l = wl[wl.length - 1], days = Math.max(1, (parseYmd(l.d) - parseYmd(f.d)) / 864e5), diff = l.v - f.v, wk = diff / days * 7;
  const d14 = addDays(today(), -14), recent = wl.filter(x => x.d >= d14);
  let r = `awal ${f.d} ${f.v} kg -> terakhir ${l.d} ${l.v} kg (${diff > 0 ? '+' : ''}${r1(diff)} kg dalam ${r0(days)} hari = ${wk > 0 ? '+' : ''}${r1(wk)} kg/minggu, ${r1(wk / l.v * 100)}%/minggu)`;
  if (recent.length >= 2) { const a = recent[0], b = recent[recent.length - 1], dd = Math.max(1, (parseYmd(b.d) - parseYmd(a.d)) / 864e5); r += `; 14 hari terakhir ${r1((b.v - a.v) / dd * 7)} kg/minggu`; }
  return r;
}
function strengthTrend() {
  const from = addDays(today(), -84), ids = {};
  Object.keys(S.days).filter(d => d >= from).forEach(d => (S.days[d].workouts || []).forEach(w => { if (w.type === 's') (w.ex || []).forEach(e => { if (e.sets.some(isSet)) ids[e.id] = (ids[e.id] || 0) + 1; }); }));
  const rows = [];
  Object.keys(ids).forEach(id => { const vs = exVariants(id); Object.keys(vs).forEach(vk => {
    const h = exHistory(id, undefined, undefined, vk).filter(x => x.date >= from); if (h.length < 2) return;
    const b = x => Math.max(...x.sets.map(setScore)), f = h[0], l = h[h.length - 1], pk = Math.max(...h.map(b));
    const unit = h[0].sets.some(s => s.sec > 0) ? 'dtk' : h[0].sets.some(s => s.kg > 0) ? 'kg e1RM' : 'rep';
    rows.push({ n: h.length, s: `${getEx(id).n}${vs[vk] && vs[vk] !== 'Tanpa label' ? ' {' + vs[vk] + '}' : ''}: ${h.length} sesi, terbaik ${f.date.slice(5)} ${r0(b(f))} -> terakhir ${l.date.slice(5)} ${r0(b(l))} ${unit} (puncak ${r0(pk)})` });
  }); });
  return rows.sort((a, b) => b.n - a.n).slice(0, 12).map(x => x.s).join('\n') || '-';
}
function dataSince() { const f = Object.keys(S.days).filter(hasLog).sort()[0]; return f ? `${f} (${Math.round((parseYmd(today()) - parseYmd(f)) / 864e5) + 1} hari)` : '-'; }
function buildContext() {
  const p = S.profile, tg = targets(), d = today(), dd = dayR(d), t = totals(d);
  const last7 = []; for (let i = 1; i <= 7; i++) last7.push(addDays(d, -i));
  const last30 = []; for (let i = 1; i <= 30; i++) last30.push(addDays(d, -i));
  const meals = (dd.meals || []).map(m => `- ${m.t} ${mealTypeLbl(m.type)}: ${m.name} (${m.kcal} kcal, P ${m.p}g, K ${m.c}g, L ${m.f}g, serat ${m.fiber}g)`).join('\n') || '- (belum ada)';
  const supps = (dd.supps || []).map(s => `- ${s.t} ${s.name} ${s.dose || ''}`).join('\n') || '- (belum ada)';
  const wk = (dd.workouts || []).map(w => w.type === 's' ? `- Beban: ${(w.ex || []).map(e => getEx(e.id).n + (hasVar(e) ? ' {' + vtxt(e) + '}' : '') + (e.note ? ' [' + e.note + ']' : '') + (e.uni ? ' (per sisi)' : '') + ' ' + e.sets.filter(isSet).map(setTxt).join(',')).join('; ')} (${r0(strengthMin(w))} mnt${w.gym ? ', gym: ' + w.gym : ''})` : `- ${(CARDIO[w.kind] || CARDIO.other).n}: ${cardioDesc(w)}`).join('\n') || '- (belum ada)';
  const wl = weightLog().slice(-8).map(x => `${x.d}: ${x.v}kg`).join(', ') || '-';
  const spg = setsPerGroup(last7.concat([d]));
  const prog = (() => { const ids = []; last7.concat([d]).forEach(x => (dayR(x).workouts || []).forEach(w => { if (w.type === 's') (w.ex || []).forEach(e => { if (!ids.includes(e.id)) ids.push(e.id); }); })); return ids.slice(0, 8).map(id => { const h = exHistory(id); const last = h[h.length - 1]; const prev = h[h.length - 2]; if (!last) return null; const top = s => Math.max(...s.map(setScore)); return `${getEx(id).n}: sesi terakhir ${last.sets.map(setTxt).join(',')}${prev ? `; sebelumnya ${prev.sets.map(setTxt).join(',')}` : ''}`; }).filter(Boolean).join('\n') || '-'; })();
  return `PROFIL: ${p.sex === 'm' ? 'pria' : 'wanita'}, ${p.age} th, ${p.height} cm, ${weightKg(d)} kg, tujuan: ${GOALS[p.goal]}
TARGET HARIAN: ${tg.kcal} kcal, protein ${tg.protein} g, karbo ${tg.carbs} g, lemak ${tg.fat} g, serat ${tg.fiber} g
OTOT 7 HARI (set efektif; utama=1, bantu=0,5): ${(() => { const st = muStats(d, 7), mu = muted(); return MUSCLES.filter(m => !mu[m.id]).map(m => m.n + ' ' + r1(st[m.id].sets)).join(', '); })()}
OTOT YANG DIABAIKAN PENGGUNA (bukan fokus, jangan disarankan): ${MUSCLES.filter(m => muted()[m.id]).map(m => m.n).join(', ') || '-'}
SEKARANG: ${d} jam ${nowHM()}
KODE SET BEBAN: RIRn = n rep tersisa sebelum gagal (RIR0 = sampai gagal); +nA = n rep dibantu/dipaksa (assisted, tidak dihitung ke 1RM); {…} = alat & posisi (beban beda alat tidak sebanding).
HARI INI sejauh ini: ${r0(t.kcal)} kcal, protein ${r0(t.p)} g, karbo ${r0(t.c)} g, lemak ${r0(t.f)} g, serat ${r0(t.fiber)} g; olahraga membakar ≈${r0(burned(d))} kcal
Makanan hari ini:
${meals}
Suplemen hari ini:
${supps}
Latihan hari ini:
${wk}

DATA DICATAT SEJAK: ${dataSince()}

30 HARI SEBELUMNYA (harian, terbaru dulu; baris '-' = tidak dicatat):
${last30.filter(x => x >= (Object.keys(S.days).filter(hasLog).sort()[0] || d)).map(x => hasLog(x) ? dayLine(x) : x + ': (tidak ada catatan)').join('\n')}

RANGKUMAN MINGGUAN (M-1 = 7 hari terakhir, maks 12 minggu):
${weeklyContext(12).join('\n')}

TREN BERAT BADAN: ${weightTrend()}
TREN KEKUATAN (maks 12 minggu, skor terbaik per sesi): 
${strengthTrend()}

Set per kelompok otot (8 hari): ${Object.keys(spg).map(k => k + ' ' + spg[k]).join(', ') || '-'}
Progres gerakan:
${prog}
Berat badan: ${wl}
${healthContext()}`;
}
const COACH_RULES = `Kamu adalah pelatih kebugaran sekaligus ahli gizi pribadi pengguna ini. Jawab dalam bahasa Indonesia yang santai, ringkas, dan konkret. Gunakan HANYA data di bawah; jika data kurang (mis. banyak hari belum dicatat), katakan terus terang dan jangan mengarang.
Aturan:
- Bandingkan dengan target. Sebut angka kekurangan/kelebihan yang spesifik.
- Jangan menyarankan melatih otot yang diabaikan pengguna. Untuk otot lain dengan set rendah (<5/minggu), sebut gerakan spesifik.
- Beri saran makanan nyata yang mudah didapat di Indonesia, lengkap dengan porsi dan perkiraan protein/serat (mis. "1 butir telur rebus ≈ 6 g protein", "1 mangkuk sayur bayam ≈ 3 g serat").
- Untuk suplemen: nilai apakah dosis/waktu masuk akal; jangan menyarankan dosis berisiko; untuk keluhan kesehatan, kondisi medis, kehamilan, atau obat, sarankan konsultasi dokter.
- Untuk latihan: nilai volume per otot (acuan umum ±10–20 set/minggu per kelompok otot besar untuk hipertrofi), progresi beban, dan pemulihan. Sebut gerakan spesifik.
- Jangan terlalu banyak: maksimal ±180 kata, format poin pendek. Gunakan **tebal** untuk angka/kata kunci.
- Bersikap proaktif: tanpa diminta, tunjukkan pola yang merugikan (kurang/lebih makro, kalori terlalu rendah, berat turun terlalu cepat, overtraining, kurang latihan, volume otot berlebih, otot tertinggal) dengan angka dari data.
- Jika ada keluhan kesehatan aktif atau baru, sesuaikan saran latihan (kurangi/istirahat) dan sebut tanda bahaya yang perlu ke dokter (demam >3 hari, sesak, nyeri dada, darah, penurunan kesadaran, keluhan makin berat). Jangan mendiagnosis dan jangan meresepkan obat.
- Untuk evaluasi progres/diet: pakai RANGKUMAN MINGGUAN, TREN BERAT BADAN, dan TREN KEKUATAN, bukan satu-dua hari. Berat harian bisa naik-turun ±1 kg karena air, jadi nilai dari rata-rata mingguan. Acuan diet: turun ±0,5–1% berat badan per minggu; lebih lambat dari ±0,25%/minggu selama 2–3 minggu = plateau (sarankan penyesuaian kecil kalori/langkah/cardio), lebih cepat dari 1% = risiko hilang otot. Kekuatan yang turun saat berat turun = defisit terlalu besar. Kalau diet sudah >8 minggu, pertimbangkan menyarankan diet break 1–2 minggu di kalori pemeliharaan. Sebut tingkat kepatuhan (hari protein tercapai) dengan angka. Jika catatan di beberapa minggu kosong, katakan data kurang.
- Kamu bukan pengganti dokter atau ahli gizi klinis.`;

/* ---------- Kalender latihan (tab Coach) ---------- */
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function calendarCard() {
  const td = today(), [ty, tm] = td.split('-').map(Number);
  const off = S.calM || 0; let y = ty, m = tm + off; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  const ym = y + '-' + pad2(m), nd = new Date(y, m, 0).getDate(), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const first = Object.keys(S.days).filter(hasLog).sort()[0] || td;
  let nS = 0, nC = 0, nAny = 0, elapsed = 0, cells = '';
  for (let i = 0; i < lead; i++) cells += '<i class="ce"></i>';
  for (let dn = 1; dn <= nd; dn++) {
    const d = ym + '-' + pad2(dn), w = dayR(d).workouts || [];
    const s = w.some(x => x.type === 's'), c = w.some(x => x.type !== 's');
    if (d <= td && d >= first) elapsed++;
    if (s) nS++; if (c) nC++; if (s || c) nAny++;
    const fut = d > td;
    cells += `<button class="cd ${d === td ? 'now' : ''} ${fut ? 'fut' : ''} ${s || c ? 'tr' : ''}" data-act="calGo" data-d="${d}" aria-label="${dn} ${BULAN[m - 1]}${s ? ', latihan beban' : ''}${c ? ', cardio' : ''}"><span>${dn}</span><b>${s ? '<u class="ds"></u>' : ''}${c ? '<u class="dc"></u>' : ''}</b></button>`;
  }
  const wks = elapsed / 7, avg = wks >= 1 ? r1(nAny / wks) : null;
  // rata-rata 4 minggu terakhir (28 hari, sebelum data pertama tidak dihitung)
  let n28 = 0, span = 0; for (let i = 0; i < 28; i++) { const d = addDays(td, -i); if (d < first) break; span++; if ((dayR(d).workouts || []).length) n28++; }
  const avg28 = span >= 7 ? r1(n28 / (span / 7)) : null;
  return `<div class="card cal"><div class="rowb"><b>Kalender latihan</b><span class="wkn"><button class="x" data-act="calShift" data-v="-1" aria-label="Bulan sebelumnya">‹</button><button class="x" data-act="calShift" data-v="1" aria-label="Bulan berikutnya" ${off >= 0 ? 'disabled' : ''}>›</button></span></div>
  <div class="calh"><b>${BULAN[m - 1]} ${y}</b></div>
  <div class="cg"><em>Sen</em><em>Sel</em><em>Rab</em><em>Kam</em><em>Jum</em><em>Sab</em><em>Min</em>${cells}</div>
  <div class="cleg"><span><u class="ds"></u> Beban</span><span><u class="dc"></u> Cardio</span></div>
  <div class="cstat"><div><b>${nAny}</b><small>hari latihan</small></div><div><b>${nS}</b><small>sesi beban</small></div><div><b>${nC}</b><small>hari cardio</small></div><div><b>${avg28 === null ? '–' : avg28}</b><small>hari/minggu (28 hr)</small></div></div>
  <div class="fine">${avg === null ? 'Rata-rata bulanan muncul setelah ada data ≥ 7 hari di bulan ini.' : `Bulan ini rata-rata ≈ <b>${avg}</b> hari latihan per minggu.`} Ketuk tanggal untuk membuka hari itu.</div></div>`;
}
function vCoach() {
  const day = dayR(S.date);
  const saved = day.coach;
  const sa = !!S.sample;
  return `
  ${sa ? '' : '<div class="card warn">Coach memakai Claude dan hanya jalan di dalam aplikasi Claude (claude.ai). Tampilan ini belum mendukung.</div>'}
  ${insightsCard()}
  ${calendarCard()}
  <div class="card">
    <b>Tanya Coach</b>
    <div class="fine">Coach membaca profil, target, makanan, suplemen, latihan, dan progres Anda yang tercatat.</div>
    <div class="chips">
      <button class="chip" data-act="coach" data-k="today" ${S.coachBusy || !sa ? 'disabled' : ''}>${ic('clipboard')} Evaluasi hari ini</button>
      <button class="chip" data-act="coach" data-k="week" ${S.coachBusy || !sa ? 'disabled' : ''}>${ic('calendar')} Review 7 hari</button>
      <button class="chip" data-act="coach" data-k="next" ${S.coachBusy || !sa ? 'disabled' : ''}>${ic('utensils')} Makan apa sekarang?</button>
      <button class="chip" data-act="coach" data-k="train" ${S.coachBusy || !sa ? 'disabled' : ''}>${ic('dumbbell')} Saran latihan berikutnya</button>
      <button class="chip" data-act="coach" data-k="health" ${S.coachBusy || !sa ? 'disabled' : ''}>${ic('heart')} Tinjau kesehatan</button>
    </div>
    <div class="inl"><input class="in" id="cq" placeholder="Atau tanya bebas, mis. whey kapan paling baik?" data-in="cq" ${sa ? '' : 'disabled'}><button class="btn sm pri" data-act="coachAsk" ${S.coachBusy || !sa ? 'disabled' : ''}>Kirim</button></div>
  </div>
  <div class="card coach" id="coach-out">${S.coachBusy ? '<div class="busy inline"><div class="spin"></div> Coach sedang berpikir…</div>' : (S.coachTurns.length ? S.coachTurns.filter(t => t.role === 'assistant').slice(-1).map(t => md(t.content)).join('') : saved ? `<small class="mut">Evaluasi terakhir (${esc(saved.at)})</small>${md(saved.text)}` : '<div class="empty">Pilih salah satu tombol di atas.</div>')}</div>
  <div class="fine">Saran bersifat umum berdasarkan data yang Anda catat, bukan pengganti dokter atau ahli gizi klinis.</div>`;
}
const COACH_TASKS = {
  today: 'Tugas: evaluasi hari ini sampai sekarang. Sebutkan apa yang kurang/berlebih (kalori, protein, serat, lemak) dibanding target, lalu beri 3–4 saran makanan/camilan konkret untuk sisa hari ini. Komentari suplemen yang sudah dicatat (jika ada) dan satu hal yang sudah bagus.',
  week: 'Tugas: review 7 hari terakhir secara proaktif. Tandai kekurangan/kelebihan nutrisi, tanda overtraining atau kurang latihan, dan keluhan kesehatan aktif jika ada. Soroti pola asupan (konsistensi kalori, protein, serat), pola latihan (frekuensi, volume per otot, progres beban), dan beri 3 prioritas perbaikan untuk minggu depan.',
  next: 'Tugas: pengguna bertanya "makan apa sekarang?". Dengan memperhitungkan sisa target hari ini dan jam sekarang, beri 3 pilihan menu konkret (porsi + perkiraan kalori/protein/serat) yang paling menutup kekurangan.',
  health: 'Tugas: tinjau riwayat kesehatan 90 hari bersama data latihan dan makan. Sebut pola (mis. keluhan berulang setelah latihan berat/kurang tidur/asupan rendah) tanpa mendiagnosis, apa yang bisa dilakukan sekarang, dan kapan sebaiknya ke dokter. Jika tidak ada catatan, katakan dan sarankan mencatat.',
  train: 'Tugas: beri rencana latihan sesi berikutnya berdasarkan volume per otot dan progres yang tercatat: gerakan, set×reps, dan target beban (progresi kecil dan realistis). Sebut otot yang tertinggal.'
};
async function runCoach(kind, question) {
  if (S.coachBusy || !S.sample) return;
  S.coachBusy = true; S.coachCtl = new AbortController();
  const label = kind;
  const instruct = COACH_RULES + '\n\nDATA PENGGUNA:\n' + buildContext() + '\n\n' + (kind === 'ask' ? 'Pertanyaan pengguna: ' + question.slice(0, 600) : COACH_TASKS[kind]);
  const turns = kind === 'ask' && S.coachTurns.length ? [{ role: 'user', content: instruct }] : [{ role: 'user', content: instruct }];
  render();
  try {
    const out = $('#coach-out');
    const { text } = await S.sample(turns, { cache: false, signal: S.coachCtl.signal, onText: ({ text }) => { const o = $('#coach-out'); if (o) o.innerHTML = md(text); } });
    S.coachTurns = [{ role: 'assistant', content: text }];
    const dy = dayW(today());
    dy.coach = { at: nowHM(), kind: label, text: text.slice(0, 4000) };
    touch(today());
  } catch (e) {
    const msg = errCopy(e);
    if (e && e.text && e.code !== 'cancelled') S.coachTurns = [{ role: 'assistant', content: e.text + '\n\n(terputus)' }];
    if (msg) toast(msg);
  }
  S.coachBusy = false; S.coachCtl = null;
  if (S.tab === 'coach') render();
}

/* ---------- Insight proaktif (dihitung di aplikasi, tanpa memanggil Claude) ---------- */
function insights() {
  const end = today(), tg = targets(), p = S.profile, out = [];
  const add = (lvl, t, d) => out.push({ lvl, t, d });
  const last7 = []; for (let i = 0; i < 7; i++) last7.push(addDays(end, -i));
  // kesehatan aktif
  const act = healthActive();
  if (act.length) add('warn', 'Ada keluhan yang masih berlangsung', act.map(e => e.title || 'Keluhan').join(', ') + '. Kurangi intensitas latihan, cukup minum dan istirahat. Ke dokter bila demam >3 hari, sesak, nyeri dada, atau makin berat.');
  // makan
  const lg = last7.filter(d => totals(d).kcal > 0);
  if (lg.length < 4) add('info', 'Catatan makan masih sedikit', `Baru ${lg.length} dari 7 hari tercatat, jadi analisis asupan kurang akurat. Catat lebih rutin.`);
  else {
    const avg = sum(lg, d => totals(d).kcal) / lg.length, avgP = sum(lg, d => totals(d).p) / lg.length, avgF = sum(lg, d => totals(d).fiber) / lg.length, avgFat = sum(lg, d => totals(d).f) / lg.length;
    const b = bmr(p);
    if (avg < b) add('warn', 'Kalori rata-rata di bawah BMR', `Rata-rata ${fmtN(avg)} kcal, sedangkan BMR Anda ≈ ${fmtN(b)}. Terlalu rendah bisa mengikis otot dan membuat lemas. Periksa apakah ada makanan yang belum tercatat.`);
    else if (avg < tg.kcal * 0.8) add('info', 'Asupan jauh di bawah target', `Rata-rata ${fmtN(avg)} kcal (${r0(avg / tg.kcal * 100)}% target). Bisa karena belum tercatat, atau memang kurang makan.`);
    else if (avg > tg.kcal * 1.1) add('warn', 'Kalori melebihi target', `Rata-rata ${fmtN(avg)} kcal, ${r0(avg - tg.kcal)} di atas target ${fmtN(tg.kcal)}.`);
    if (avgP < tg.protein * 0.9) add('warn', 'Protein kurang', `Rata-rata ${r0(avgP)} g/hari dari target ${tg.protein} g (kurang ±${r0(tg.protein - avgP)} g). Penting untuk menjaga otot saat defisit.`);
    if (avgF < tg.fiber * 0.8) add('warn', 'Serat kurang', `Rata-rata ${r0(avgF)} g/hari dari target ${tg.fiber} g. Tambah sayur, buah, atau kacang-kacangan.`);
    if (avgFat > tg.fat * 1.15) add('info', 'Lemak berlebih', `Rata-rata ${r0(avgFat)} g/hari, target ${tg.fat} g. Perhatikan gorengan, santan, dan minyak.`);
  }
  // berat vs tujuan
  const wl = weightLog().filter(x => x.d >= addDays(end, -21));
  if (wl.length >= 2) {
    const a = wl[0], z = wl[wl.length - 1], days = Math.max(1, (parseYmd(z.d) - parseYmd(a.d)) / 864e5), perWeek = (z.v - a.v) / days * 7, pct = perWeek / a.v * 100;
    if (p.goal === 'cut' && pct < -1) add('warn', 'Berat turun terlalu cepat', `Sekitar ${r1(perWeek)} kg/minggu (${r1(pct)}%). Lebih dari ±1% berat badan per minggu berisiko kehilangan otot.`);
    else if (p.goal === 'cut' && perWeek > 0.1) add('info', 'Berat naik padahal tujuan menurunkan', `Naik ${r1(perWeek)} kg/minggu dalam ${Math.round(days)} hari terakhir.`);
    else if (p.goal === 'bulk' && perWeek < -0.1) add('info', 'Berat turun padahal tujuan menaikkan', `Turun ${r1(-perWeek)} kg/minggu. Tambah asupan.`);
  }
  // latihan
  const st7 = last7.filter(d => dayGroups(d).sess.length > 0).length, any7 = last7.filter(d => dayGroups(d).any).length;
  const st = muStats(end, 7), mu = muted();
  if (st7 === 0) {
    const prev = [7, 8, 9, 10, 11, 12, 13].filter(i => dayGroups(addDays(end, -i)).sess.length > 0).length;
    add('warn', 'Belum latihan beban 7 hari terakhir', prev ? 'Minggu sebelumnya Anda latihan ' + prev + ' hari. Jadwalkan sesi ringan untuk kembali ke ritme.' : 'Mulai dengan 2–3 sesi per minggu.');
  } else if (st7 < 2) add('info', 'Frekuensi latihan beban rendah', `Hanya ${st7} sesi dalam 7 hari. Acuan umum 2–4 sesi/minggu.`);
  if (any7 >= 6) add('warn', 'Hampir tanpa hari istirahat', `Latihan ${any7} dari 7 hari. Pemulihan juga bagian dari progres; jadwalkan minimal 1–2 hari istirahat.`);
  const over = MUSCLES.filter(m => !mu[m.id] && st[m.id].sets > 20);
  if (over.length) add('warn', 'Volume otot tinggi', over.map(m => m.n + ' ' + r0(st[m.id].sets) + ' set').join(', ') + ' dalam 7 hari. Di atas ±20 set/minggu pemulihan bisa kewalahan.');
  const none = MUSCLES.filter(m => !mu[m.id] && st[m.id].sets === 0);
  if (st7 > 0 && none.length) add('info', 'Otot belum tersentuh minggu ini', none.slice(0, 6).map(m => m.n).join(', ') + (none.length > 6 ? ' dan lainnya' : '') + '. Abaikan lewat peta otot bila memang bukan fokus.');
  const cmin = sum(last7, d => sum((dayR(d).workouts || []).filter(w => w.type !== 's'), w => num(w.minutes)));
  if (cmin < 60) add('info', 'Cardio sedikit', `${r0(cmin)} menit dalam 7 hari. Acuan WHO: 150 menit/minggu aktivitas sedang.`);
  const rank = { warn: 0, info: 1, ok: 2 };
  out.sort((a, b) => rank[a.lvl] - rank[b.lvl]);
  if (!out.length) add('ok', 'Semua terlihat seimbang', 'Asupan dan latihan 7 hari terakhir sesuai target. Pertahankan.');
  return out;
}
function insightsCard() {
  const list = insights();
  return `<div class="card insight"><div class="rowb"><b>Catatan Coach untuk Anda</b><small class="mut">7 hari terakhir</small></div>
    ${list.slice(0, 6).map(x => `<div class="ins ${x.lvl}"><b>${ic(x.lvl === 'warn' ? 'alert' : x.lvl === 'ok' ? 'check' : 'info')} ${esc(x.t)}</b><small>${esc(x.d)}</small></div>`).join('')}
    <div class="fine">Dihitung otomatis dari data yang Anda catat; bukan diagnosis. Aplikasi tidak bisa mengirim notifikasi saat ditutup, jadi catatan ini muncul tiap Anda membuka aplikasi.</div>
    ${S.sample ? `<button class="btn sm" data-act="coachWeek">${ic('brain')} Analisis mendalam dengan Claude</button>` : ''}</div>`;
}

/* ---------- Catatan kesehatan ---------- */
const H_TYPES = { sakit: ['thermo', 'Sakit / keluhan'], obat: ['pill', 'Obat / minuman'], dokter: ['heart', 'Ke dokter'], catatan: ['note', 'Catatan'] };
const H_SYM = ['Demam', 'Batuk', 'Pilek', 'Sakit tenggorokan', 'Sakit kepala', 'Pusing', 'Mual', 'Diare', 'Nyeri otot', 'Lemas', 'Sesak', 'Nyeri perut'];
const healthEvents = () => ((S.health && S.health.events) || []).slice().sort((a, b) => b.date.localeCompare(a.date) || (b.id > a.id ? 1 : -1));
const healthActive = () => healthEvents().filter(e => e.type === 'sakit' && e.status !== 'sembuh');
const saveHealth = () => Store.schedule('health', 400);
let hv = null;
function openHealth() { hv = { mode: 'list', d: null, summary: '', busy: false, err: '' }; openModal(healthModal, () => { if (hv && hv.ctl) hv.ctl.abort(); hv = null; }); }
function hLine(e) {
  const p = [];
  if (e.type === 'sakit') { if (e.sym && e.sym.length) p.push(e.sym.join(', ')); if (e.sevr) p.push('tingkat ' + e.sevr + '/5'); if (e.temp) p.push(e.temp + '°C'); }
  if (e.meds) p.push('obat/minum: ' + e.meds);
  if (e.doc) p.push(e.doc); if (e.dx) p.push('dx: ' + e.dx); if (e.follow) p.push('kontrol: ' + e.follow);
  if (e.note) p.push(e.note);
  return p.join(' · ');
}
function healthModal() {
  if (hv.mode === 'edit') return healthEdit();
  if (hv.mode === 'sum') return `<div class="mh"><button class="x back" data-act="hback">‹ Kembali</button><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div><h3 class="exn">Ringkasan untuk dokter</h3>
    ${hv.busy ? '<div class="busy inline"><div class="spin"></div> Claude menyusun ringkasan…</div>' : hv.err ? `<div class="card warn">${esc(hv.err)}</div>` : `<div class="card coach">${md(hv.summary)}</div><button class="btn" data-act="hcopy">Salin teks</button>`}
    <div class="fine">Disusun dari catatan Anda saja, bukan diagnosis. Periksa kembali sebelum dibawa ke dokter.</div>`;
  const ev = healthEvents(), act = healthActive();
  let cur = '';
  const rows = ev.map(e => {
    const m = e.date.slice(0, 7), head = m !== cur ? (cur = m, `<div class="sect">${MONTHS_ID[+m.slice(5) - 1]} ${m.slice(0, 4)}</div>`) : '';
    const t = H_TYPES[e.type] || H_TYPES.catatan;
    return head + `<div class="li" data-act="hedit" data-id="${esc(e.id)}"><div class="th">${ic(t[0])}</div><div class="lb"><b>${esc(e.title || t[1])}${e.type === 'sakit' && e.status !== 'sembuh' ? ' <span class="pr">aktif</span>' : ''}</b><small>${esc(fmtShort(e.date))}${e.end && e.end !== e.date ? ' – ' + esc(fmtShort(e.end)) : ''} · ${esc(hLine(e) || t[1])}</small></div><span class="mut">›</span></div>`;
  }).join('');
  return `<div class="mh"><h3>Catatan kesehatan</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  ${act.length ? `<div class="card warn"><b>Keluhan aktif</b><br>${act.map(e => esc(e.title || 'Keluhan') + ' sejak ' + esc(fmtShort(e.date))).join('<br>')}</div>` : ''}
  <div class="chips">${Object.keys(H_TYPES).map(k => `<button class="chip" data-act="hnew" data-t="${k}">${ic(H_TYPES[k][0])} ${H_TYPES[k][1]}</button>`).join('')}</div>
  ${ev.length ? `<div class="card flush">${rows}</div>` : '<div class="empty">Belum ada catatan. Catat kapan sakit, apa yang dirasakan, obat/minuman yang dipakai, dan kunjungan ke dokter.</div>'}
  <button class="btn ${S.sample && ev.length ? '' : 'dis'}" data-act="hsummary" ${S.sample && ev.length ? '' : 'disabled'}>${ic('clipboard')} Ringkasan untuk dokter (Claude)</button>
  <div class="fine">Data tersimpan privat di akun Anda. Ringkasan hanya dikirim ke Claude saat Anda menekan tombol itu. Ini pencatat, bukan pengganti dokter.</div>`;
}
function healthEdit() {
  const d = hv.d, t = d.type, tt = H_TYPES[t];
  const ph = { sakit: 'mis. Flu / Radang tenggorokan', obat: 'mis. Paracetamol / Jahe hangat', dokter: 'mis. Kontrol / Cek darah', catatan: 'Judul catatan' }[t];
  return `<div class="mh"><button class="x back" data-act="hback">‹ Batal</button><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  <h3 class="exn">${tt[1]}</h3>
  <div class="inl"><label class="grow"><small>Tanggal${t === 'sakit' ? ' mulai' : ''}</small><input class="in" type="date" data-in="h:date" value="${esc(d.date)}"></label>${t === 'sakit' ? `<label class="grow"><small>Sembuh pada</small><input class="in" type="date" data-in="h:end" value="${esc(d.end || '')}"></label>` : ''}</div>
  <label class="lbl">${t === 'dokter' ? 'Keluhan / keperluan' : t === 'obat' ? 'Nama obat / minuman' : 'Judul'}</label><input class="in" data-in="h:title" value="${esc(d.title)}" maxlength="80" placeholder="${ph}">
  ${t === 'sakit' ? `<label class="lbl">Yang dirasakan</label><div class="chips">${H_SYM.map(s => `<button class="chip sm ${d.sym.includes(s) ? 'on' : ''}" data-act="hsym" data-s="${s}">${s}</button>`).join('')}</div>
    <label class="lbl">Tingkat keluhan</label><div class="chips">${[1, 2, 3, 4, 5].map(n => `<button class="chip sm ${d.sevr === n ? 'on' : ''}" data-act="hsev" data-n="${n}">${n}</button>`).join('')}<span class="mut">1 ringan · 5 berat</span></div>
    <div class="inl"><label class="grow"><small>Suhu tubuh tertinggi (°C, opsional)</small><input class="in" inputmode="decimal" data-in="h:temp" value="${esc(d.temp)}" placeholder="mis. 38.2"></label></div>
    <div class="chips"><button class="chip ${d.status !== 'sembuh' ? 'on' : ''}" data-act="hstat" data-v="aktif">Masih berlangsung</button><button class="chip ${d.status === 'sembuh' ? 'on' : ''}" data-act="hstat" data-v="sembuh">Sudah sembuh</button></div>` : ''}
  ${t === 'dokter' ? `<label class="lbl">Dokter / klinik</label><input class="in" data-in="h:doc" value="${esc(d.doc)}" maxlength="80" placeholder="mis. dr. Sari, Klinik Sehat">
    <label class="lbl">Diagnosis / kata dokter</label><input class="in" data-in="h:dx" value="${esc(d.dx)}" maxlength="120">` : ''}
  ${t !== 'catatan' ? `<label class="lbl">${t === 'dokter' ? 'Obat / resep yang diberikan' : t === 'obat' ? 'Dosis & aturan pakai' : 'Obat / minuman yang dipakai'}</label><input class="in" data-in="h:meds" value="${esc(d.meds)}" maxlength="140" placeholder="mis. Paracetamol 500 mg 3×/hari, air jahe, banyak air putih">` : ''}
  ${t === 'dokter' ? `<label class="lbl">Tindak lanjut / jadwal kontrol</label><input class="in" data-in="h:follow" value="${esc(d.follow)}" maxlength="100" placeholder="mis. kontrol 2 minggu lagi">` : ''}
  <label class="lbl">Catatan lain</label><textarea class="in" rows="3" data-in="h:note" maxlength="400">${esc(d.note)}</textarea>
  <button class="btn pri big" data-act="hsave">Simpan</button>
  ${d.editId ? '<button class="btn danger" data-act="hdel">Hapus catatan ini</button>' : ''}`;
}
function healthCard() {
  const act = healthActive(), dr = healthEvents().find(e => e.type === 'dokter');
  return `<div class="card li-card" data-act="openHealth"><div class="rowb"><b>Kesehatan</b><small class="mut">ketuk untuk catat</small></div>
    ${act.length ? `<div class="fine badc"><b>Aktif:</b> ${act.map(e => esc(e.title || 'Keluhan') + ' (sejak ' + esc(fmtShort(e.date)) + ')').join(', ')}</div>` : '<div class="fine okc">Tidak ada keluhan aktif.</div>'}
    <div class="fine">${dr ? 'Kunjungan dokter terakhir: ' + esc(fmtShort(dr.date)) + (dr.dx ? ' · ' + esc(dr.dx) : '') : 'Belum ada kunjungan dokter tercatat.'}</div></div>`;
}
function healthContext() {
  const from = addDays(today(), -90);
  const ev = healthEvents().filter(e => e.date >= from).slice(0, 25);
  if (!ev.length) return 'RIWAYAT KESEHATAN (90 hari): tidak ada catatan';
  return 'RIWAYAT KESEHATAN (90 hari; ★ = masih aktif):\n' + ev.map(e => `- ${e.date}${e.end && e.end !== e.date ? '→' + e.end : ''} ${(H_TYPES[e.type] || H_TYPES.catatan)[1]}${e.type === 'sakit' && e.status !== 'sembuh' ? ' ★' : ''}: ${e.title || ''}${hLine(e) ? ' (' + hLine(e) + ')' : ''}`).join('\n');
}
async function runHealthSummary() {
  hv.mode = 'sum'; hv.busy = true; hv.err = ''; hv.ctl = new AbortController(); const h = hv; drawModal(true);
  const ev = healthEvents().slice(0, 60).reverse();
  const prompt = `Kamu membantu pengguna merapikan catatan kesehatan pribadinya untuk dibawa ke dokter. Gunakan HANYA data di bawah, jangan mendiagnosis, jangan mengarang, dan jangan menyarankan obat.
Profil: ${S.profile.sex === 'm' ? 'pria' : 'wanita'}, ${S.profile.age} th, ${S.profile.height} cm, ${weightKg(today())} kg.
Catatan (urut lama ke baru):
${ev.map(e => `- ${e.date}${e.end && e.end !== e.date ? ' s/d ' + e.end : ''} [${(H_TYPES[e.type] || H_TYPES.catatan)[1]}] ${e.title || ''} | ${hLine(e)}`).join('\n')}
Tulis dalam bahasa Indonesia, maksimal ±220 kata, format poin: (1) **Kronologi singkat** per episode, (2) **Pola yang terlihat** (mis. keluhan berulang, obat yang sering dipakai) tanpa menyimpulkan penyakit, (3) **Hal yang bisa ditanyakan ke dokter** (3–4 pertanyaan).`;
  try {
    const { text } = await S.sample([{ role: 'user', content: prompt }], { cache: false, signal: h.ctl.signal });
    if (hv === h) { h.summary = text; }
  } catch (e) { if (hv === h) h.err = errCopy(e) || 'Dibatalkan.'; }
  if (hv === h) { h.busy = false; drawModal(true); }
}

/* ---------- Weight ---------- */
let wdraft = null;
function openWeight() { wdraft = { v: dayR(S.date).weight || (weightLog().slice(-1)[0] || {}).v || '' }; openModal(weightModal, () => { wdraft = null; }); }
function weightModal() {
  return `<div class="mh"><h3>Berat badan</h3><button class="x" data-act="closeModal" aria-label="Tutup">✕</button></div>
  <div class="fine">${esc(fmtDate(S.date))}. Timbang pagi hari sebelum makan agar konsisten.</div>
  <div class="inl"><input class="in" id="wt" inputmode="decimal" data-in="wt" value="${esc(wdraft.v)}" placeholder="mis. 70.5"><span class="mut">kg</span></div>
  <button class="btn pri big" data-act="saveWeight">Simpan</button>
  ${dayR(S.date).weight ? '<button class="btn danger" data-act="clearWeight">Hapus catatan hari ini</button>' : ''}`;
}
function refreshHints(w) {
  (w.ex || []).forEach(e => {
    const h = $('#ht-' + e.uid); if (h) h.innerHTML = hintHTML(e, S.date, w.gym);
    e.sets.forEach((_, i) => { const m = $('#mt-' + e.uid + '-' + i); if (m) m.innerHTML = setMeta(S.date, e.sets, i, e.id, w.gym, e); });
  });
  $$('[data-act="setGym"][data-id="' + w.id + '"]').forEach(c => c.classList.toggle('on', norm(c.textContent) === norm(w.gym || '')));
}

/* ---------- Settings ---------- */
let pdraft = null;
function openSettings(first) {
  pdraft = clone(S.profile || { sex: 'm', age: 28, height: 170, weight: 70, activity: 1.375, goal: 'maintain', targets: null });
  pdraft._first = !!first;
  pdraft._auto = !S.profile;
  if (!pdraft.targets || pdraft._auto) applySuggestion(pdraft);
  openModal(settingsModal, first ? null : () => { pdraft = null; });
  if (first) $('#modal').classList.add('first');
}
function applySuggestion(p) {
  const s = suggestTargets(p);
  p.targets = { kcal: s.kcal, protein: s.protein, carbs: s.carbs, fat: s.fat, fiber: s.fiber };
}
function syncTargetInputs() {
  Object.keys(pdraft.targets).forEach(k => { const i = $('[data-in="pt:' + k + '"]'); if (i) i.value = pdraft.targets[k]; });
}
function suggHTML(p) {
  const s = suggestTargets(p);
  return `<small>Estimasi (Mifflin-St Jeor): BMR <b>${s.bmr}</b> · kebutuhan harian <b>${s.tdee}</b> kcal</small><br><small>Saran target: <b>${s.kcal}</b> kcal · protein <b>${s.protein}</b> g · karbo <b>${s.carbs}</b> g · lemak <b>${s.fat}</b> g · serat <b>${s.fiber}</b> g</small>
  ${s.kcal < s.bmr ? '<br><small class="badc">Target di bawah BMR — terlalu agresif, pertimbangkan tujuan lebih ringan.</small>' : ''}
  <button class="btn sm" data-act="applySugg">Pakai saran ini</button>`;
}
function settingsModal() {
  const p = pdraft, tg = p.targets;
  return `<div class="mh"><h3>${p._first ? 'Selamat datang' : 'Profil & target'}</h3>${p._first ? '' : '<button class="x" data-act="closeModal" aria-label="Tutup">✕</button>'}</div>
  ${p._first ? '<div class="fine">Isi data ini sekali agar target kalori, protein, dan serat dihitung untuk Anda. Semua bisa diubah nanti.</div>' : ''}
  <div class="chips">${[['m', 'Pria'], ['f', 'Wanita']].map(x => `<button class="chip ${p.sex === x[0] ? 'on' : ''}" data-act="psex" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>
  <div class="g3"><label><small>Umur</small><input class="in" inputmode="numeric" data-in="p:age" value="${p.age}"></label><label><small>Tinggi (cm)</small><input class="in" inputmode="numeric" data-in="p:height" value="${p.height}"></label><label><small>Berat (kg)</small><input class="in" inputmode="decimal" data-in="p:weight" value="${p.weight}"></label></div>
  <label class="lbl">Aktivitas harian (di luar latihan yang Anda catat)</label>
  <select class="in" data-ch="p:activity">${ACTIVITY.map(a => `<option value="${a[0]}" ${p.activity === a[0] ? 'selected' : ''}>${a[1]}</option>`).join('')}</select>
  <label class="lbl">Tujuan</label>
  <div class="chips">${Object.keys(GOALS).map(g => `<button class="chip ${p.goal === g ? 'on' : ''}" data-act="pgoal" data-v="${g}">${GOALS[g]}</button>`).join('')}</div>
  <div class="card" id="sugg">${suggHTML(p)}</div>
  <div class="lbl">Target harian (bisa diubah manual)</div>
  <div class="g5">${[['kcal', 'kcal'], ['protein', 'Protein'], ['carbs', 'Karbo'], ['fat', 'Lemak'], ['fiber', 'Serat']].map(([k, l]) => `<label><small>${l}</small><input class="in" inputmode="numeric" data-in="pt:${k}" value="${tg[k]}"></label>`).join('')}</div>
  <button class="btn pri big" data-act="saveProfile">${p._first ? 'Mulai' : 'Simpan'}</button>
  ${p._first ? '' : '<button class="btn ghost" data-act="backup">Salin cadangan data (JSON)</button><button class="btn ghost" data-act="copyExList">Salin daftar semua gerakan</button>'}`;
}

/* ===================== Shell & render ===================== */
const VIEWS = { today: vToday, food: vFood, train: vTrain, health: vHealth, coach: vCoach };
let enterT;
function render() {
  if (S.loadError) { $('#view').innerHTML = `<div class="card warn"><b>Data belum bisa dimuat</b><p>${esc(S.loadError)}</p><button class="btn" data-act="retry">Coba lagi</button></div>`; return; }
  if (!S.profile) { return; }
  $('#fab').hidden = false;
  $('#datebar').hidden = !(S.tab === 'today' || S.tab === 'food' || S.tab === 'train' || S.tab === 'health');
  $('#dlabel').textContent = S.date === today() ? 'Hari ini · ' + fmtDate(S.date) : fmtDate(S.date);
  $('#dnext').disabled = S.date >= today();
  $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.v === S.tab));
  const vw = $('#view');
  vw.innerHTML = VIEWS[S.tab]();
  if (S.enter) { S.enter = false; vw.classList.remove('enter'); void vw.offsetWidth; vw.classList.add('enter'); clearTimeout(enterT); enterT = setTimeout(() => vw.classList.remove('enter'), 1100); }
  const m = $('#mode'); m.hidden = S.mode === 'cloud';
}

/* ===================== Events ===================== */
function closeFab() { document.body.classList.remove('fabopen'); const f = $('#fab'); if (f) f.setAttribute('aria-expanded', 'false'); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeFab(); ACT.cfmNo(); } });
const ACT = {
  fab: () => { const o = !document.body.classList.contains('fabopen'); document.body.classList.toggle('fabopen', o); $('#fab').setAttribute('aria-expanded', String(o)); },
  fabClose: () => closeFab(),
  tab: el => { closeFab(); const nv = el.dataset.v, dir = Math.sign(TAB_ORDER.indexOf(nv) - TAB_ORDER.indexOf(S.tab)); if (S.tab !== nv) S.enter = true; S.tab = nv; render(); window.scrollTo(0, 0); if (dir) slideIn($('#view'), dir); },
  dshift: el => { S.date = addDays(S.date, +el.dataset.v); S.enter = true; render(); },
  dtoday: () => { S.date = today(); S.enter = true; render(); },
  settings: () => openSettings(false),
  closeModal: () => closeModal(),
  retry: () => boot(),
  addMeal: () => openMeal(null),
  quickPhoto: () => { closeFab(); if (!S.imgOK || !S.sample) { openMeal(null); return; } const i = $('#quickcam'); i.value = ''; i.click(); },
  editMeal: el => { const m = dayR(S.date).meals.find(x => x.id === el.dataset.id); if (m) openMeal(m); },
  relog: el => {
    const src = Object.keys(S.days).flatMap(d => S.days[d].meals || []).find(m => m.id === el.dataset.id); if (!src) return;
    const m = clone(src); m.id = uid(); m.comboId = undefined; if (S.date === today()) { m.t = nowHM(); m.type = defaultMealType(); }
    dayW().meals.push(m); touch(); if (modal) closeModal(); render(); toast('Dicatat ulang: ' + m.name + ' (' + fmtN(m.kcal) + ' kcal)');
  },
  openHist: () => openModal(histModal),
  analyze: () => runAnalysis(null, ''),
  reanalyze: () => { if (draft.corr.trim()) runAnalysis({ title: draft.title, items: draft.items }, draft.corr); else toast('Tulis koreksinya dulu'); },
  undoAI: () => { const u = draft.undo; if (!u) return; Object.assign(draft, { items: u.items, title: u.title, conf: u.conf, notes: u.notes, scale: u.scale, undo: null }); drawModal(); },
  stopAI: () => { if (draft && draft.ctl) draft.ctl.abort(); },
  manualMeal: () => { draft.items = [{ name: '', portion: '', grams: 0, kcal: 0, p: 0, c: 0, f: 0, fiber: 0 }]; drawModal(true); },
  addItem: () => { draft.items.push({ name: '', portion: '', grams: 0, kcal: 0, p: 0, c: 0, f: 0, fiber: 0 }); drawModal(); },
  delItem: el => { draft.items.splice(+el.dataset.i, 1); drawModal(); },
  scale: el => {
    const ns = +el.dataset.v, f = ns / draft.scale;
    draft.items.forEach(i => { i.kcal = r0(i.kcal * f); i.p = r1(i.p * f); i.c = r1(i.c * f); i.f = r1(i.f * f); i.fiber = r1(i.fiber * f); i.grams = r0(i.grams * f); });
    draft.scale = ns; drawModal();
  },
  saveMeal: () => saveMeal(),
  delMeal: () => { const dy = dayW(); dy.meals = dy.meals.filter(m => m.id !== draft.editId); touch(); closeModal(); render(); },
  addSupp: () => openSupp(),
  suppQuick: el => { const q = SUPP_QUICK[+el.dataset.i]; Object.assign(sdraft, { name: q[0], dose: q[1], p: q[2] || '', kcal: q[3] || '' }); drawModal(); },
  suppFast: el => { const s = Object.keys(S.days).flatMap(d => S.days[d].supps || []).find(x => x.id === el.dataset.id); if (!s) return; pushSupp({ name: s.name, dose: s.dose, p: s.p, kcal: s.kcal, t: S.date === today() ? nowHM() : '08:00' }); closeModal(); render(); toast(s.name + ' dicatat'); },
  saveSupp: () => { if (!sdraft.name.trim()) return toast('Isi nama suplemen'); pushSupp(sdraft); closeModal(); render(); toast('Suplemen tersimpan'); },
  delSupp: el => { const dy = dayW(); dy.supps = dy.supps.filter(s => s.id !== el.dataset.id); touch(); render(); },
  newSession: () => { dayW().workouts.push({ id: uid(), type: 's', t: nowHM(), minutes: 0, intensity: 1, ex: [], startedAt: null, gym: lastGym() }); touch(); render(); },
  setGym: el => { const w = findW(el.dataset.id); if (!w) return; w.gym = gymList()[+el.dataset.i] || ''; touch(); render(); },
  swapEx: el => openPicker(el.dataset.id, el.dataset.e),
  finishSes: el => {
    const w = findW(el.dataset.id); if (!w) return;
    if (!(w.ex || []).some(e => e.sets.some(isSet))) { toast('Isi minimal 1 set dulu'); return; }
    if (w.startedAt) { w.minutes = Math.max(1, r0((Date.now() - w.startedAt) / 60000)); w.startedAt = null; }
    w.done = true; S.openSet = null; touch(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); toast('Sesi selesai');
  },
  reopenSes: el => { const w = findW(el.dataset.id); if (w) { w.done = false; touch(); render(); } },
  delSession: el => {
    const w = findW(el.dataset.id); if (!w) return; const id = el.dataset.id;
    const ne = (w.ex || []).length, ns = sum(w.ex || [], e => e.sets.filter(isSet).length);
    confirmDel(`Hapus seluruh sesi beban ini?${ne ? ` (${ne} gerakan, ${ns} set)` : ''} Setelah dihapus kamu masih bisa menekan “Urungkan” beberapa detik.`, () => delW('Sesi beban dihapus', () => { const dy = dayW(); dy.workouts = dy.workouts.filter(x => x.id !== id); }));
  },
  cfmYes: () => { const f = cfmFn; cfmFn = null; $('#cfm').hidden = true; if (f) f(); },
  cfmNo: () => { cfmFn = null; $('#cfm').hidden = true; },
  undo: () => {
    const s = undoSnap; if (!s) return; undoSnap = null; clearTimeout(undoT);
    dayW(s.date).workouts = s.workouts; touch(s.date); const t = $('#toast'); t.hidden = true; t.classList.remove('hasu');
    render(); if (modal && modal.render) drawModal(); toast('Dikembalikan');
  },
  timer: el => {
    const w = findW(el.dataset.id); if (!w) return;
    if (w.startedAt) { w.minutes = Math.max(1, r0((Date.now() - w.startedAt) / 60000)); w.startedAt = null; }
    else { w.startedAt = Date.now(); }
    touch(); render();
  },
  pickEx: el => openPicker(el.dataset.id),
  pg: el => { pick.g = el.dataset.v; drawModal(); },
  pickDetail: el => { pick.detail = el.dataset.ex; drawModal(true); },
  exInfo: el => { pick = { wid: null, q: '', g: 'Semua', detail: el.dataset.ex }; openModal(pickerModal, () => { pick = null; }); },
  pickBack: () => { pick.detail = null; drawModal(); },
  customEx: () => { pick.creating = { name: pick.q.trim().slice(0, 50), g: pick.g !== 'Semua' ? pick.g : 'Lainnya', base: '', uni: false, time: false }; drawModal(true); },
  exVariant: el => { const ex = getEx(el.dataset.ex); pick.creating = { name: ex.n + ' – ', g: ex.g, base: ex.poses ? (ex.base || ex.id) : '', uni: !!ex.uni, time: !!ex.time, fromVariant: true }; drawModal(true); },
  cxcancel: () => { pick.creating = null; drawModal(true); },
  cxg: el => { pick.creating.g = el.dataset.v; drawModal(); },
  cxuni: () => { pick.creating.uni = !pick.creating.uni; drawModal(); },
  cxtime: () => { pick.creating.time = !pick.creating.time; drawModal(); },
  cxsave: () => {
    const c = pick.creating; const name = (c.name || '').trim().slice(0, 50);
    if (!name || /[–-]\s*$/.test(name)) return toast('Lengkapi nama gerakan');
    const ex = { id: 'c_' + uid(), n: name, g: c.g, custom: true, uni: !!c.uni, time: !!c.time };
    if (c.base) ex.base = c.base; else ex.m = '';
    S.profile.customEx = S.profile.customEx || []; S.profile.customEx.push(ex); saveProfile();
    pick.creating = null; pick.detail = ex.id; drawModal(true); toast('Gerakan dibuat');
  },
  addEx: el => {
    const w = findW(pick.wid); if (!w) return;
    const nid = el.dataset.ex, nx = getEx(nid);
    if (pick.swap) {
      const e = w.ex.find(x => x.uid === pick.swap); if (!e) return;
      const wasTimed = !!getEx(e.id).time, same = e.id === nid;
      e.id = nid; e.uni = !!nx.uni; if (!same) { e.note = ''; delete e.eq; delete e.pos; }
      let msg = same ? 'Gerakan sama, tidak ada perubahan' : 'Gerakan diganti ke ' + nx.n + ' — set tetap dipakai';
      if (wasTimed !== !!nx.time) { e.sets = e.sets.map(() => ({ kg: 0, reps: 0, sec: 0 })); msg = 'Diganti. Jenis set beda (waktu ↔ reps), mohon isi ulang'; }
      touch(); closeModal(); render(); toast(msg); return;
    }
    const last = exHistory(nid, null, w.gym).slice(-1)[0] || exHistory(nid).slice(-1)[0];
    const first = nx.time ? { kg: 0, reps: 0, sec: last ? last.sets[0].sec || 0 : 0 } : { kg: last ? last.sets[0].kg : 0, reps: 0 };
    const ne = { uid: uid(), id: nid, sets: [first], uni: !!nx.uni, note: '' }; if (last && last.eq) ne.eq = last.eq; if (last && last.pos) ne.pos = last.pos; w.ex.push(ne); touch(); closeModal(); render();
  },
  setx: el => { S.openSet = S.openSet === el.dataset.k ? null : el.dataset.k; render(); },
  rir: el => { const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e), s = e.sets[+el.dataset.i], n = +el.dataset.v; if (hasRir(s) && s.rir === n) delete s.rir; else s.rir = n; touch(); render(); },
  fr: el => { const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e), s = e.sets[+el.dataset.i]; s.fr = Math.max(0, Math.min(20, (s.fr || 0) + (+el.dataset.v))); if (!s.fr) delete s.fr; touch(); render(); },
  evar: el => { const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e), f = el.dataset.f, v = el.dataset.v; if (e[f] === v) delete e[f]; else e[f] = v; touch(); render(); },
  uni: el => { const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e); e.uni = !e.uni; touch(); render(); },
  delEx: el => {
    const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e); if (!e) return; const id = el.dataset.id, uidE = el.dataset.e;
    const ns = e.sets.filter(isSet).length, go = () => delW('Gerakan dihapus', () => { const ww = findW(id); ww.ex = ww.ex.filter(x => x.uid !== uidE); });
    if (ns) confirmDel(`Hapus “${getEx(e.id).n}” beserta ${ns} set yang sudah dicatat?`, go); else go();
  },
  addSet: el => { const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e); const l = e.sets[e.sets.length - 1]; e.sets.push({ kg: l ? l.kg : 0, reps: l ? l.reps : 0, sec: l ? l.sec || 0 : 0 }); touch(); render(); },
  delSet: el => delW('Set dihapus', () => { const w = findW(el.dataset.id), e = w.ex.find(x => x.uid === el.dataset.e); e.sets.splice(+el.dataset.i, 1); S.openSet = null; }),
  addCardio: () => openCardio(null),
  editCardio: el => { const w = findW(el.dataset.id); if (w) openCardio(w); },
  ckind: el => { cd.kind = el.dataset.v; const c = CARDIO[cd.kind]; if (c.speed && !cd.speed) cd.speed = '8'; drawModal(); },
  cnokcal: () => { cd.kcal = 0; drawModal(); },
  cint: el => { cd.intensity = +el.dataset.v; drawModal(); },
  saveCardio: () => {
    if (!(num(cd.minutes) > 0)) return toast('Isi durasi');
    const w = { id: cd.id || uid(), type: 'c', kind: cd.kind, minutes: num(cd.minutes), speed: num(cd.speed), incline: num(cd.incline), intensity: cd.intensity, t: cd.t || nowHM() };
    if (num(cd.km) > 0) w.km = num(cd.km);
    if (num(cd.kcal) > 0) w.kcal = num(cd.kcal);
    if (num(cd.elev) > 0) w.elev = num(cd.elev);
    const dy = dayW(cd.date || S.date);
    if (!cd.id && cd.fromShot && dy.workouts.some(x => x.type === 'c' && x.t === w.t && Math.abs(num(x.minutes) - w.minutes) < 0.3)) return toast('Workout ini sepertinya sudah tercatat');
    const i = dy.workouts.findIndex(x => x.id === w.id); if (i >= 0) dy.workouts[i] = w; else dy.workouts.push(w);
    touch(cd.date || S.date); closeModal(); render(); toast('Cardio tersimpan');
  },
  delCardio: () => {
    const id = cd.id; confirmDel('Hapus catatan cardio ini? Kamu masih bisa menekan “Urungkan” beberapa detik.', () => { closeModal(); delW('Cardio dihapus', () => { const dy = dayW(); dy.workouts = dy.workouts.filter(w => w.id !== id); }); });
  },
  quickTrain: () => {
    const dy = dayW(); let w = dy.workouts.filter(x => x.type === 's').slice(-1)[0];
    if (!w) { w = { id: uid(), type: 's', t: nowHM(), minutes: 0, intensity: 1, ex: [], startedAt: null, gym: lastGym() }; dy.workouts.push(w); touch(); }
    S.tab = 'train'; render(); window.scrollTo(0, 0); openPicker(w.id);
  },
  openWeight: () => openWeight(),
  saveWeight: () => { const n = num(wdraft.v); if (!(n > 20 && n < 400)) return toast('Isi berat dalam kg'); dayW().weight = r1(n); touch(); closeModal(); render(); toast('Berat tersimpan'); },
  clearWeight: () => { dayW().weight = null; touch(); closeModal(); render(); toast('Catatan berat dihapus'); },
  calShift: el => { S.calM = Math.min(0, (S.calM || 0) + (+el.dataset.v)); render(); },
  calGo: el => { S.date = el.dataset.d; S.tab = 'train'; S.enter = true; render(); window.scrollTo(0, 0); slideIn($('#view'), 1); },
  wkshift: el => { S.wk = Math.min(0, S.wk + (+el.dataset.v)); render(); },
  dayDetail: el => { const d = el.dataset.d; openModal(() => dayDetailHTML(d)); },
  goDay: el => { S.date = el.dataset.d; S.tab = 'train'; closeModal(); render(); window.scrollTo(0, 0); },
  mu: el => { const id = el.dataset.m; openModal(() => muscleModal(id)); },
  muteMu: el => { const id = el.dataset.m; S.profile.muted = S.profile.muted || {}; S.profile.muted[id] = true; saveProfile(); render(); toast(mName(id) + ' disembunyikan. Ketuk namanya di bawah peta untuk mengembalikan.'); },
  toggleMu: el => { const id = el.dataset.m; S.profile.muted = S.profile.muted || {}; const on = !!S.profile.muted[id]; if (on) S.profile.muted[id] = false; else S.profile.muted[id] = true; saveProfile(); closeModal(); render(); toast(on ? mName(id) + ' difokuskan lagi' : mName(id) + ' disembunyikan'); },
  unmuteAll: () => { S.profile.muted = {}; saveProfile(); render(); toast('Semua otot ditampilkan lagi'); },
  openHealth: () => openHealth(),
  coachWeek: () => { S.tab = 'coach'; render(); window.scrollTo(0, 0); runCoach('week'); },
  hback: () => { hv.mode = 'list'; hv.d = null; if (hv.ctl) hv.ctl.abort(); drawModal(true); },
  hnew: el => { hv.mode = 'edit'; hv.d = { editId: null, type: el.dataset.t, date: S.date, end: '', title: '', sym: [], sevr: 0, temp: '', status: 'aktif', meds: '', doc: '', dx: '', follow: '', note: '' }; drawModal(true); },
  hedit: el => { const e = healthEvents().find(x => x.id === el.dataset.id); if (!e) return; hv.mode = 'edit'; hv.d = Object.assign({ sym: [], sevr: 0, temp: '', status: 'aktif', end: '', meds: '', doc: '', dx: '', follow: '', note: '', title: '' }, clone(e), { editId: e.id }); drawModal(true); },
  hsym: el => { const l = hv.d.sym, i = l.indexOf(el.dataset.s); if (i >= 0) l.splice(i, 1); else l.push(el.dataset.s); drawModal(); },
  hsev: el => { hv.d.sevr = hv.d.sevr === +el.dataset.n ? 0 : +el.dataset.n; drawModal(); },
  hstat: el => { hv.d.status = el.dataset.v; if (el.dataset.v === 'sembuh' && !hv.d.end) hv.d.end = today(); if (el.dataset.v === 'aktif') hv.d.end = ''; drawModal(); },
  hsave: () => {
    const d = hv.d; if (!d.title.trim() && !d.sym.length && !d.note.trim() && !d.meds.trim()) return toast('Isi judul atau keterangan dulu');
    const e = { id: d.editId || uid(), type: d.type, date: d.date || today(), end: d.type === 'sakit' ? (d.status === 'sembuh' ? (d.end || today()) : '') : '', title: d.title.trim(), sym: d.sym, sevr: d.sevr, temp: d.temp, status: d.type === 'sakit' ? d.status : '', meds: d.meds.trim(), doc: (d.doc || '').trim(), dx: (d.dx || '').trim(), follow: (d.follow || '').trim(), note: d.note.trim() };
    S.health.events = S.health.events || []; const i = S.health.events.findIndex(x => x.id === e.id); if (i >= 0) S.health.events[i] = e; else S.health.events.push(e);
    saveHealth(); hv.mode = 'list'; hv.d = null; drawModal(true); render(); toast('Catatan kesehatan tersimpan');
  },
  hdel: () => { S.health.events = S.health.events.filter(x => x.id !== hv.d.editId); saveHealth(); hv.mode = 'list'; hv.d = null; drawModal(true); render(); },
  hsummary: () => runHealthSummary(),
  hcopy: async () => { try { await navigator.clipboard.writeText(hv.summary.replace(/\*\*/g, '')); toast('Ringkasan disalin'); } catch (e) { toast('Gagal menyalin'); } },
  coach: el => runCoach(el.dataset.k),
  coachAsk: () => { const q = ($('#cq').value || '').trim(); if (!q) return toast('Tulis pertanyaannya'); runCoach('ask', q); },
  psex: el => { pdraft.sex = el.dataset.v; if (pdraft._auto) applySuggestion(pdraft); drawModal(); },
  pgoal: el => { pdraft.goal = el.dataset.v; if (pdraft._auto) applySuggestion(pdraft); drawModal(); },
  applySugg: () => { applySuggestion(pdraft); pdraft._auto = true; drawModal(); },
  saveProfile: () => {
    const p = pdraft;
    if (!(p.age > 9 && p.height > 100 && p.weight > 25)) return toast('Cek umur, tinggi, dan berat');
    const first = p._first; delete p._first; delete p._auto;
    p.targets = { kcal: r0(num(p.targets.kcal, 2000)), protein: r0(num(p.targets.protein, 100)), carbs: r0(num(p.targets.carbs, 200)), fat: r0(num(p.targets.fat, 60)), fiber: r0(num(p.targets.fiber, 25)) };
    S.profile = Object.assign({}, S.profile || {}, p); saveProfile();
    $('#modal').classList.remove('first'); pdraft = null; closeModal(); render(); toast(first ? 'Siap! Mulai catat makananmu.' : 'Profil disimpan');
  },
  copyExList: async () => {
    const txt = allEx().map(e => `${e.id} | ${e.n} | ${e.g} | otot: ${e.m || '-'} | ${e.poses ? (e.poses.length > 1 ? '2 gambar (awal+akhir)' : '1 gambar') : 'tanpa ilustrasi'}${e.custom || String(e.id).startsWith('c_') ? ' | buatan sendiri' : ''}${e.cue ? ' | ' + e.cue : ''}`).join('\n');
    try { await navigator.clipboard.writeText(txt); toast(allEx().length + ' gerakan disalin'); } catch (er) { toast('Gagal menyalin'); }
  },
  backup: async () => { try { await navigator.clipboard.writeText(JSON.stringify({ profile: S.profile, days: S.days, health: S.health })); toast('Cadangan disalin'); } catch (e) { toast('Gagal menyalin'); } }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const f = ACT[el.dataset.act]; if (f) { if (el.closest('#fabmenu')) closeFab(); e.preventDefault(); f(el, e); }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && !$('#modal').classList.contains('first')) closeModal(); });

function refreshSession(w) {
  const k = $('#sk-' + w.id); if (k) k.textContent = '≈ ' + r0(workoutKcal(w, S.date)) + ' kcal';
}
document.addEventListener('input', e => {
  const el = e.target; const k = el.dataset.in; if (!k) return;
  const v = el.value; const a = k.split(':');
  if (a[0] === 'it' && draft) { const it = draft.items[+a[1]]; if (a[2] === 'name') it.name = v; else it[a[2]] = num(v); const t = $('#dtot'); if (t) t.innerHTML = totHTML(dTotals(draft)); }
  else if (k === 'title' && draft) draft.title = v;
  else if (k === 'note' && draft) { draft.note = v; const b = $('[data-act="analyze"]'); if (b) b.disabled = !(draft.blob || v.trim()) || !S.sample; }
  else if (k === 'corr' && draft) draft.corr = v;
  else if (a[0] === 's' && a.length === 2 && sdraft) sdraft[a[1]] = v;
  else if (a[0] === 's' && a.length === 5) {
    const w = findW(a[1]); if (!w) return; const ex = w.ex.find(x => x.uid === a[2]); const s = ex.sets[+a[3]], f = a[4];
    if (f === 'min') s.sec = Math.max(0, r0(num(v))) * 60 + ((s.sec || 0) % 60);
    else if (f === 'sec') s.sec = Math.floor((s.sec || 0) / 60) * 60 + Math.min(59, Math.max(0, r0(num(v))));
    else s[f] = f === 'reps' ? Math.max(0, r0(num(v))) : Math.max(0, num(v));
    ex.sets.forEach((_, i) => { const m = $('#mt-' + ex.uid + '-' + i); if (m) m.innerHTML = setMeta(S.date, ex.sets, i, ex.id, w.gym, ex); });
    refreshSession(w); touch();
  }
  else if (a[0] === 'g' && a.length === 2) { const w = findW(a[1]); if (w) { w.gym = v.slice(0, 40); touch(); } }
  else if (k === 'hq') { const l = $('#hlist'); if (l) l.innerHTML = histList(v); }
  else if (k === 'wt' && wdraft) wdraft.v = v;
  else if (a[0] === 'h' && hv && hv.d) hv.d[a[1]] = v;
  else if (a[0] === 'cxn' && S.profile) { const c = (S.profile.customEx || []).find(x => x.id === a[1]); if (c && v.trim()) { c.n = v.trim().slice(0, 50); saveProfile(); } }
  else if (a[0] === 'n') { const w = findW(a[1]); const ex = w && w.ex.find(x => x.uid === a[2]); if (ex) { ex.note = v.slice(0, 60); touch(); } }
  else if (a[0] === 'cx' && pick && pick.creating) { if (a[1] === 'name') pick.creating.name = v; }
  else if (a[0] === 'w') { const w = findW(a[1]); if (!w) return; w[a[2]] = Math.max(0, num(v)); refreshSession(w); touch(); }
  else if (a[0] === 'c' && cd) { cd[a[1]] = v; const kk = $('#ckcal'); if (kk) kk.textContent = cardioKcalNow() + ' kcal'; const km = $('#ckm'); if (km) km.textContent = kmTxt(num(cd.km) > 0 ? num(cd.km) : num(cd.speed) * num(cd.minutes) / 60) + ' km'; }
  else if (k === 'pq' && pick) { pick.q = v; const q = norm(v); const list = allEx().filter(x => (pick.g === 'Semua' || x.g === pick.g) && (!q || norm(x.n + ' ' + (x.al || '') + ' ' + x.g + ' ' + (x.m || '')).includes(q))); $('#plist').innerHTML = pickList(list); }
  else if (a[0] === 'p' && pdraft) { pdraft[a[1]] = num(v); const sg = $('#sugg'); if (sg && pdraft.weight > 0 && pdraft.height > 0 && pdraft.age > 0) sg.innerHTML = suggHTML(pdraft); if (pdraft._auto && pdraft.weight > 0 && pdraft.height > 0 && pdraft.age > 0) { applySuggestion(pdraft); syncTargetInputs(); } }
  else if (a[0] === 'pt' && pdraft) { pdraft.targets[a[1]] = num(v); pdraft._auto = false; }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.in === 'corr') { e.preventDefault(); e.target.blur(); ACT.reanalyze(); }
});
document.addEventListener('change', async e => {
  const el = e.target; const k = el.dataset.ch; if (!k) return;
  const v = el.value; const a = k.split(':');
  if (a[0] === 'g' && a.length === 2) { const w = findW(a[1]); if (w) refreshHints(w); }
  else if (k === 'mtype' && draft) draft.type = v;
  else if (k === 'mtime' && draft) draft.t = v;
  else if (k === 'photo' && draft) {
    const f = el.files && el.files[0]; if (!f) return;
    try { const r = await prepImage(f); if (draft.preview) URL.revokeObjectURL(draft.preview); Object.assign(draft, { blob: r.blob, thumb: r.thumb, preview: r.preview, err: '' }); }
    catch (er) { draft.err = 'Foto tidak bisa dibaca. Coba foto lain.'; }
    drawModal(true);
  }
  else if (k === 'cshot' && cd) { const f = el.files && el.files[0]; if (f) runCardioShot(f); }
  else if (a[0] === 'w' && a[2] === 'intensity') { const w = findW(a[1]); w.intensity = +v; refreshSession(w); touch(); }
  else if (k === 'progEx') { S.progEx = v; S.progVar = ''; render(); }
  else if (k === 'progVar') { S.progVar = v; render(); }
  else if (k === 'progGym') { S.progGym = v; render(); }
  else if (a[0] === 'cxbase' && S.profile) { const c = (S.profile.customEx || []).find(x => x.id === a[1]); if (c) { c.base = v || undefined; c.lock = true; if (!v) c.m = ''; saveProfile(); drawModal(); toast('Ilustrasi diperbarui'); } }
  else if (k === 'cx:base' && pick && pick.creating) { pick.creating.base = v; const bx = EXERCISES.find(x => x.id === v); pick.creating.time = !!(bx && resolveEx(bx).time); drawModal(); }
  else if (a[0] === 'p' && a[1] === 'activity' && pdraft) { pdraft.activity = +v; if (pdraft._auto) applySuggestion(pdraft); drawModal(); }
});
/* ===================== Boot ===================== */
async function tryUse(name) {
  try { if (!(window.claude && window.claude.use)) return null; return await withTimeout(window.claude.use(name), 10000); } catch (e) { return null; }
}
async function boot() {
  S.loadError = null;
  $('#view').innerHTML = '<div class="busy inline"><div class="spin"></div> Memuat…</div>';
  const [dbm, um, sm] = await Promise.all([tryUse('db'), tryUse('user'), tryUse('sample')]);
  S.sample = sm;
  if (sm) { try { const lim = await sm.limits(); S.imgOK = !!(lim && lim.images); } catch (e) { S.imgOK = false; } }
  let id = null; if (um) { try { id = await um.id(); } catch (e) { id = null; } }
  try {
    if (dbm && id) { S.mode = 'cloud'; S.db = dbm; S.uid = id; await Store.loadCloud(); Store.subscribe(); }
    else { S.mode = 'local'; Store.loadLocal(); }
  } catch (e) { S.loadError = 'Server belum menjawab. Data Anda aman; coba lagi sebentar lagi.'; render(); return; }
  if (!S.profile) { render(); openSettings(true); } else render();
}
boot();

/* v17b: swipe antar tab mengikuti jari + animasi geser */
const TAB_ORDER = ['today', 'food', 'train', 'health', 'coach'];
(function () {
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let sx = 0, sy = 0, st = 0, ok = false, lock = 0, dx = 0, vw = null;
  function blocked(t) {
    if (document.body.classList.contains('noscroll') || document.body.classList.contains('fabopen')) return true;
    if (!t || !t.closest) return true;
    if (t.closest('input,textarea,select,#modal,#fabmenu,.nosw')) return true;
    for (let n = t; n && n !== document.body; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 4) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') return true; }
    }
    return false;
  }
  const idx = () => TAB_ORDER.indexOf(S.tab);
  const canGo = d => { const j = idx() + d; return j >= 0 && j < TAB_ORDER.length; };
  document.addEventListener('touchstart', e => {
    const t = e.touches[0]; vw = $('#view');
    ok = e.touches.length === 1 && t.clientX > 28 && t.clientX < window.innerWidth - 28 && !blocked(e.target);
    sx = t.clientX; sy = t.clientY; st = Date.now(); lock = 0; dx = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!ok) return;
    const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
    if (!lock) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { ok = false; return; }
      if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) { lock = 1; vw.style.transition = 'none'; vw.style.willChange = 'transform,opacity'; }
      else return;
    }
    e.preventDefault();
    dx = mx;
    const d = mx > 0 ? -1 : 1;
    const f = canGo(d) ? 1 : 0.22; /* ujung: ada tahanan seperti iOS */
    const x = mx * f * 0.9;
    vw.style.transform = 'translateX(' + x + 'px)';
    vw.style.opacity = String(Math.max(0.35, 1 - Math.abs(x) / 520));
  }, { passive: false });
  function end(e) {
    if (!ok || !lock) { ok = false; return; }
    ok = false; lock = 0;
    const d = dx > 0 ? -1 : 1, dt = Math.max(1, Date.now() - st), v = Math.abs(dx) / dt;
    const go = canGo(d) && (Math.abs(dx) > 90 || (v > 0.45 && Math.abs(dx) > 40));
    const cur = parseFloat((vw.style.transform.match(/-?[\d.]+/) || [0])[0]);
    if (!go) {
      vw.style.transition = 'transform .35s cubic-bezier(.2,.9,.25,1),opacity .35s';
      vw.style.transform = ''; vw.style.opacity = '';
      setTimeout(() => { vw.style.transition = ''; vw.style.willChange = ''; }, 380);
      return;
    }
    vw.style.transition = 'transform .16s ease-out,opacity .16s ease-out';
    vw.style.transform = 'translateX(' + (d > 0 ? -1 : 1) * 70 + 'px)'; vw.style.opacity = '0';
    setTimeout(() => {
      vw.style.transition = 'none'; vw.style.transform = ''; vw.style.opacity = ''; vw.style.willChange = '';
      ACT.tab({ dataset: { v: TAB_ORDER[idx() + d] } });
    }, 150);
  }
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });
  window.slideIn = function (view, dir) {
    if (RM || !dir || !view.animate) return;
    view.animate([{ transform: 'translateX(' + dir * 56 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.85,.25,1)' });
  };
})();

/* v18: foto makanan langsung dari kamera (tombol +) */
$('#quickcam').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  draft = newDraft(null); openModal(mealModal, draftClose);
  try { const r = await prepImage(f); Object.assign(draft, { blob: r.blob, thumb: r.thumb, preview: r.preview, err: '' }); }
  catch (er) { draft.err = 'Foto tidak bisa dibaca. Coba foto lain.'; drawModal(true); return; }
  ACT.analyze();
});

/* v23: ganti hari otomatis (aplikasi dibiarkan terbuka semalaman) */
let lastDay = today();
function rollDay() {
  const nt = today(); if (nt === lastDay) return;
  if (!S.profile || S.loadError || (typeof modal !== 'undefined' && modal)) return; // jangan ganti tanggal saat popup/isian terbuka; dicoba lagi nanti
  const wasToday = S.date === lastDay;
  lastDay = nt;
  if (wasToday) { S.date = nt; S.wk = 0; S.enter = true; }
  S.calM = 0; window.scrollTo(0, 0);
  render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rollDay(); });
window.addEventListener('focus', rollDay);
window.addEventListener('pageshow', rollDay);
setInterval(rollDay, 30000);
