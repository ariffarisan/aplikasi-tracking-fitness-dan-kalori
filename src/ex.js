/* ===== Exercise illustrations: stick-figure engine + library ===== */
const FLOOR = 90;
const LEN = { torso: 20, head: 5, ua: 11, fa: 10, th: 16, sh: 16, ft: 5 };
const rad = a => a * Math.PI / 180;
// angle: 0 = down, 90 = right (facing direction), 180 = up, -90 = left
const seg = (p, l, a) => [p[0] + l * Math.sin(rad(a)), p[1] + l * Math.cos(rad(a))];
const f1 = n => Math.round(n * 10) / 10;

function solveSide(p) {
  const o = { H: [0, 0] };
  o.S = seg(o.H, LEN.torso, p.t);
  o.hd = seg(o.S, LEN.head + 3, p.h != null ? p.h : p.t);
  if (p.sh) o.S = [o.S[0], o.S[1] - p.sh];
  const sc = p.sc || [1, 1];
  o.E = seg(o.S, LEN.ua * sc[0], p.arm[0]);
  o.W = seg(o.E, LEN.fa * sc[1], p.arm[1]);
  o.K = seg(o.H, LEN.th, p.leg[0]);
  o.A = seg(o.K, LEN.sh, p.leg[1]);
  o.F = seg(o.A, LEN.ft, p.foot != null ? p.foot : 90);
  if (p.leg2) {
    o.K2 = seg(o.H, LEN.th, p.leg2[0]);
    o.A2 = seg(o.K2, LEN.sh, p.leg2[1]);
    o.F2 = seg(o.A2, LEN.ft, p.foot2 != null ? p.foot2 : 90);
  }
  let dy = 0, dx = 0;
  if (p.pin && p.pin.y != null) dy = p.pin.y - o[p.pin.pt][1];
  else {
    const names = p.low || ['A', 'F'];
    let m = -1e9;
    names.forEach(n => { m = Math.max(m, o[n][1]); });
    dy = (p.floor != null ? p.floor : FLOOR) - m;
  }
  if (p.pin && p.pin.x != null) dx = p.pin.x - o[p.pin.pt][0];
  else dx = 50 - o.H[0];
  for (const k in o) o[k] = [o[k][0] + dx, o[k][1] + dy];
  return o;
}

function solveFront(p) {
  const o = {}, bend = p.bend || 0, sc = p.sc || [1, 1];
  const tl = LEN.torso * Math.cos(rad(bend));
  o.H = [0, 0];
  o.S = [0, -tl];
  o.hd = bend > 45 ? [0, -tl + 3] : [0, -tl - 8];
  o.SR = [6, -tl]; o.SL = [-6, -tl];
  o.ER = seg(o.SR, LEN.ua * sc[0], p.arm[0]); o.WR = seg(o.ER, LEN.fa * sc[1], p.arm[1]);
  o.EL = [-o.ER[0], o.ER[1]]; o.WL = [-o.WR[0], o.WR[1]];
  o.HR = [3.5, 0]; o.HL = [-3.5, 0];
  if (p.sit) { o.KR = [o.HR[0] + 3, 3]; o.AR = [o.KR[0] + 0.5, 19]; }
  else { const lg = p.leg != null ? p.leg : 4; o.KR = seg(o.HR, LEN.th, lg); o.AR = seg(o.KR, LEN.sh, lg); }
  o.KL = [-o.KR[0], o.KR[1]]; o.AL = [-o.AR[0], o.AR[1]];
  const dy = FLOOR - o.AR[1];
  for (const k in o) o[k] = [o[k][0] + 50, o[k][1] + dy];
  return o;
}

const ptOf = (P, v) => Array.isArray(v) ? v : (v && v.yAt ? [v.x, P[v.yAt][1] + (v.dy || 0)] : P[v]);
const L2 = (a, b, cls, extra = '') =>
  `<line class="${cls}" x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" ${extra}/>`;

function drawEq(P, eq, noFloor) {
  let s = '';
  if (!noFloor) s += `<line class="f-floor" x1="6" y1="${FLOOR + 1}" x2="94" y2="${FLOOR + 1}"/>`;
  for (const e of eq || []) {
    const at = e.at ? P[e.at] : [0, 0];
    const x = at[0] + (e.dx || 0), y = at[1] + (e.dy || 0);
    if (e.k === 'plate') s += `<circle class="f-plate" cx="${f1(x)}" cy="${f1(y)}" r="${e.r || 6}"/><circle class="f-dot" cx="${f1(x)}" cy="${f1(y)}" r="1.4"/>`;
    else if (e.k === 'db') s += `<circle class="f-db" cx="${f1(x)}" cy="${f1(y)}" r="${e.r || 3.6}"/>`;
    else if (e.k === 'pad') s += `<circle class="f-pad" cx="${f1(x)}" cy="${f1(y)}" r="${e.r || 3}"/>`;
    else if (e.k === 'rect') s += `<rect class="f-rect" x="${f1(x)}" y="${f1(y)}" width="${e.w}" height="${e.h}" rx="1.2"/>`;
    else if (e.k === 'stand') s += L2([x, y], [x, FLOOR + 1], 'f-stand');
    else if (e.k === 'line') s += L2(ptOf(P, e.a), ptOf(P, e.b), 'f-cable');
    else if (e.k === 'bar') s += L2(ptOf(P, e.a), ptOf(P, e.b), 'f-bar');
    else if (e.k === 'beam') s += L2(ptOf(P, e.a), ptOf(P, e.b), 'f-beam');
    else if (e.k === 'ray') s += L2(seg([x, y], e.from, e.ang), seg([x, y], e.to, e.ang), 'f-beam');
  }
  return s;
}

function hlShape(P, name, pose) {
  const dirBack = (from, len, a) => seg(from, len, a + 180);
  switch (name) {
    case 'chest': { const c = dirBack(P.S, 6, pose.t); return `<circle class="f-hl" cx="${f1(c[0])}" cy="${f1(c[1])}" r="5.6"/>`; }
    case 'trap': return L2(P.S, seg(P.S, 8, pose.t), 'f-hl-l');
    case 'delt': return `<circle class="f-hl" cx="${f1(P.S[0])}" cy="${f1(P.S[1])}" r="4.8"/>`;
    case 'glute': return `<circle class="f-hl" cx="${f1(P.H[0])}" cy="${f1(P.H[1])}" r="5.8"/>`;
    case 'back': return L2(P.S, dirBack(P.S, 14, pose.t), 'f-hl-l');
    case 'abs': return L2(P.H, seg(P.H, 14, pose.t), 'f-hl-l');
    case 'torso': return L2(P.H, P.S, 'f-hl-l');
    case 'ua': return L2(P.S, P.E, 'f-hl-l');
    case 'fa': return L2(P.E, P.W, 'f-hl-l');
    case 'th': return L2(P.H, P.K, 'f-hl-l');
    case 'sh': return L2(P.K, P.A, 'f-hl-l');
    case 'th2': return P.K2 ? L2(P.H, P.K2, 'f-hl-l') : '';
    default: return '';
  }
}

function figSide(pose, ex) {
  const P = solveSide(pose);
  const eq = pose.eq || ex.eq;
  let s = drawEq(P, eq, ex.noFloor);
  // far leg (lighter)
  if (P.K2) s += L2(P.H, P.K2, 'f-body f-far') + L2(P.K2, P.A2, 'f-body f-far') + L2(P.A2, P.F2, 'f-body f-far');
  // highlights under body
  (ex.hl || []).forEach(h => { s += hlShape(P, h, pose); });
  s += L2(P.H, P.K, 'f-body') + L2(P.K, P.A, 'f-body') + L2(P.A, P.F, 'f-body');
  s += L2(P.H, P.S, 'f-body f-torso');
  s += L2(P.S, P.hd, 'f-body');
  s += `<circle class="f-head" cx="${f1(P.hd[0])}" cy="${f1(P.hd[1])}" r="5.2"/>`;
  s += L2(P.S, P.E, 'f-body') + L2(P.E, P.W, 'f-body');
  // equipment that should be drawn on top (plates in hands)
  (eq || []).filter(e => e.top).forEach(e => { s += drawEq(P, [e], true); });
  return s;
}

function figFront(pose, ex) {
  const P = solveFront(pose);
  let s = drawEq(P, pose.eq || ex.eq, ex.noFloor);
  (ex.hl || []).forEach(h => {
    const c = (pt, r) => `<circle class="f-hl" cx="${f1(pt[0])}" cy="${f1(pt[1])}" r="${r}"/>`;
    if (h === 'delt') s += c(P.SR, 4.6) + c(P.SL, 4.6);
    if (h === 'uaF') s += L2(P.SR, P.ER, 'f-hl-l') + L2(P.SL, P.EL, 'f-hl-l');
    if (h === 'chestF') s += c([P.S[0] + 4, P.S[1] + 6], 5.4) + c([P.S[0] - 4, P.S[1] + 6], 5.4);
    if (h === 'upback') s += L2([P.S[0] + 3, P.S[1] + 2], [P.S[0] + 3, P.S[1] + 12], 'f-hl-l') + L2([P.S[0] - 3, P.S[1] + 2], [P.S[0] - 3, P.S[1] + 12], 'f-hl-l');
  });
  s += L2(P.HR, P.KR, 'f-body') + L2(P.KR, P.AR, 'f-body') + L2(P.HL, P.KL, 'f-body') + L2(P.KL, P.AL, 'f-body');
  s += L2(P.H, P.S, 'f-body f-torso') + L2(P.SL, P.SR, 'f-body') + L2(P.HL, P.HR, 'f-body');
  s += L2(P.SR, P.ER, 'f-body') + L2(P.ER, P.WR, 'f-body') + L2(P.SL, P.EL, 'f-body') + L2(P.EL, P.WL, 'f-body');
  s += `<circle class="f-head" cx="${f1(P.hd[0])}" cy="${f1(P.hd[1])}" r="5.2"/>`;
  const hands = ex.hands || 'db';
  if (hands === 'db') s += `<circle class="f-db" cx="${f1(P.WR[0])}" cy="${f1(P.WR[1])}" r="3.6"/><circle class="f-db" cx="${f1(P.WL[0])}" cy="${f1(P.WL[1])}" r="3.6"/>`;
  if (hands === 'pad') s += `<circle class="f-pad" cx="${f1(P.WR[0])}" cy="${f1(P.WR[1])}" r="2.6"/><circle class="f-pad" cx="${f1(P.WL[0])}" cy="${f1(P.WL[1])}" r="2.6"/>`;
  return s;
}

function figSVG(ex, frame, opts = {}) {
  const pose = ex.poses[Math.min(frame, ex.poses.length - 1)];
  const inner = ex.view === 'front' ? figFront(pose, ex) : figSide(pose, ex);
  const cls = opts.cls || 'fig';
  return `<svg class="${cls}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${ex.n}">${inner}</svg>`;
}

/* ---- Library ---- */
const SIT_LEGS = [90, 0];
const EXERCISES = [
  // ===== DADA =====
  {
    id: 'bench', n: 'Bench Press (Barbell)', g: 'Dada', m: 'Dada, bahu depan, triceps', al: 'bench press tekan dada barbel flat chest press',
    cue: 'Berbaring, kaki menapak. Turunkan bar ke dada tengah dengan terkontrol, lalu dorong lurus ke atas. Siku ±45–75° dari badan, bukan melebar 90°.',
    hl: ['chest', 'ua'],
    eq: [{ k: 'rect', at: 'H', dx: -34, dy: 3, w: 42, h: 4 }, { k: 'stand', at: 'H', dx: -31, dy: 7 }, { k: 'stand', at: 'H', dx: 5, dy: 7 }, { k: 'plate', at: 'W', r: 6, top: true }],
    poses: [
      { t: -90, arm: [180, 180], leg: [90, -10], foot: 90 },
      { t: -90, arm: [55, 180], leg: [90, -10], foot: 90 }
    ]
  },
  {
    id: 'incdb', n: 'Incline Dumbbell Press', g: 'Dada', m: 'Dada atas, bahu depan, triceps', al: 'incline dumbbell press tekan dada miring dumbel atas upper chest',
    cue: 'Bangku miring 30–45°. Turunkan dumbbell sampai sejajar dada atas, lalu dorong ke atas hingga hampir menyatu.',
    hl: ['chest', 'ua'],
    eq: [{ k: 'ray', at: 'H', ang: 222, from: -4, to: 30 }, { k: 'rect', at: 'H', dx: -6, dy: 4, w: 16, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 7 }, { k: 'db', at: 'W', top: true }],
    poses: [
      { t: 222, arm: [185, 185], leg: [100, 0], pin: { pt: 'H', x: 54 } },
      { t: 222, arm: [60, 175], leg: [100, 0], pin: { pt: 'H', x: 54 } }
    ]
  },
  {
    id: 'pushup', n: 'Push-up', g: 'Dada', m: 'Dada, bahu depan, triceps, core', al: 'push up pushup push-up tekan lantai',
    cue: 'Badan lurus dari kepala sampai tumit. Turunkan dada mendekati lantai, siku ±45° dari badan, dorong kembali.',
    hl: ['chest', 'ua'], noFloor: false,
    poses: [
      { t: 112, arm: [0, 0], leg: [-68, -68], low: ['A', 'F', 'W'], pin: { pt: 'A', x: 20 } },
      { t: 100, arm: [-105, 5], leg: [-80, -80], low: ['A', 'F', 'W'], pin: { pt: 'A', x: 20 } }
    ]
  },
  // ===== PUNGGUNG =====
  {
    id: 'pullup', n: 'Pull-up', g: 'Punggung', m: 'Latissimus, punggung tengah, biceps', al: 'pull up pullup chin up tarik badan barfiks',
    cue: 'Gantung dengan lengan lurus, tarik siku ke bawah dan ke belakang sampai dagu melewati bar. Turun terkontrol.',
    hl: ['back', 'ua'], noFloor: true,
    eq: [{ k: 'beam', a: [30, 14], b: [70, 14] }, { k: 'db', at: 'W', r: 2 }],
    poses: [
      { t: 180, arm: [180, 180], leg: [0, 8], pin: { pt: 'W', x: 50, y: 14 } },
      { t: 183, arm: [-100, 180], leg: [0, 12], pin: { pt: 'W', x: 50, y: 14 } }
    ]
  },
  {
    id: 'latpd', n: 'Lat Pulldown', g: 'Punggung', m: 'Latissimus, biceps, punggung tengah', al: 'lat pulldown tarik bar ke dada cable lat',
    cue: 'Duduk, dada sedikit membusung. Tarik bar ke tulang selangka dengan menarik siku ke bawah. Jangan mengayun badan.',
    hl: ['back', 'ua'],
    eq: [{ k: 'rect', at: 'H', dx: -9, dy: 3, w: 18, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }, { k: 'line', a: [58, 6], b: 'W' }, { k: 'bar', a: [58, 6], b: [58, 6] }, { k: 'plate', at: 'W', r: 2.2, top: true }],
    poses: [
      { t: 187, arm: [172, 172], leg: SIT_LEGS, pin: { pt: 'H', x: 40 } },
      { t: 190, arm: [-10, 125], leg: SIT_LEGS, pin: { pt: 'H', x: 40 } }
    ]
  },
  {
    id: 'bbrow', n: 'Barbell Row', g: 'Punggung', m: 'Punggung tengah, latissimus, biceps', al: 'barbell row bent over row dayung barbel rowing',
    cue: 'Condongkan badan ±45° dengan punggung netral. Tarik bar ke perut bagian bawah, jepit tulang belikat, turun terkontrol.',
    hl: ['back', 'ua'],
    eq: [{ k: 'plate', at: 'W', r: 6, top: true }],
    poses: [
      { t: 118, arm: [2, 2], leg: [18, -14], pin: { pt: 'A', x: 44 } },
      { t: 118, arm: [-130, 12], leg: [18, -14], pin: { pt: 'A', x: 44 } }
    ]
  },
  {
    id: 'cabrow', n: 'Seated Cable Row', g: 'Punggung', m: 'Punggung tengah, latissimus, biceps', al: 'seated cable row tarik kabel duduk row',
    cue: 'Duduk tegak, tarik handle ke perut sambil menjepit tulang belikat. Jangan membungkuk saat meregang.',
    hl: ['back', 'ua'],
    eq: [{ k: 'rect', at: 'H', dx: -10, dy: 3, w: 40, h: 3 }, { k: 'line', a: 'W', b: { x: 96, yAt: 'H', dy: -10 } }, { k: 'plate', at: 'W', r: 2.2, top: true }],
    poses: [
      { t: 172, arm: [62, 62], leg: [82, 98], pin: { pt: 'H', x: 36 } },
      { t: 184, arm: [-40, 100], leg: [82, 98], pin: { pt: 'H', x: 36 } }
    ]
  },
  {
    id: 'dl', n: 'Deadlift', g: 'Punggung', m: 'Hamstring, glute, punggung bawah, trapezius', al: 'deadlift angkat mati dead lift',
    cue: 'Bar di atas tengah kaki, punggung netral. Dorong lantai dengan kaki, pinggul dan bahu naik bersamaan, kunci di atas dengan glute — jangan melengkung ke belakang.',
    hl: ['glute', 'th', 'back'],
    eq: [{ k: 'plate', at: 'W', r: 7, top: true }],
    poses: [
      { t: 116, arm: [3, 3], leg: [58, -15], pin: { pt: 'A', x: 38 } },
      { t: 180, arm: [3, 3], leg: [0, 0], pin: { pt: 'A', x: 38 } }
    ]
  },
  // ===== KAKI =====
  {
    id: 'squat', n: 'Barbell Squat', g: 'Kaki', m: 'Paha depan, glute, hamstring, core', al: 'squat jongkok barbel back squat',
    cue: 'Bar di punggung atas. Napas masuk, duduk ke belakang-bawah sampai paha sejajar lantai, lutut searah jari kaki, dada tegak, dorong naik lewat tumit.',
    hl: ['th', 'glute'],
    eq: [{ k: 'plate', at: 'S', dx: -1, dy: -2, r: 6, top: true }],
    poses: [
      { t: 180, arm: [-15, 125], leg: [0, 0], pin: { pt: 'A', x: 44 } },
      { t: 150, arm: [-15, 125], leg: [80, -10], pin: { pt: 'A', x: 44 } }
    ]
  },
  {
    id: 'legpress', n: 'Leg Press', g: 'Kaki', m: 'Paha depan, glute, hamstring', al: 'leg press dorong kaki mesin',
    cue: 'Punggung dan pinggul menempel di sandaran. Dorong platform sampai lutut hampir lurus (jangan dikunci), turunkan sampai lutut ±90°.',
    hl: ['th', 'sh'],
    eq: [{ k: 'ray', at: 'H', ang: 235, from: -3, to: 34 }, { k: 'ray', at: 'A', ang: 200, from: -11, to: 11 }, { k: 'rect', at: 'H', dx: -6, dy: 4, w: 14, h: 3 }],
    poses: [
      { t: 235, arm: [60, 100], leg: [148, 105], pin: { pt: 'H', x: 30, y: 66 } },
      { t: 235, arm: [60, 100], leg: [124, 126], pin: { pt: 'H', x: 30, y: 66 } }
    ]
  },
  {
    id: 'lunge', n: 'Lunge (Dumbbell)', g: 'Kaki', m: 'Paha depan, glute, hamstring', al: 'lunge langkah kaki dumbbell split squat',
    cue: 'Langkah besar ke depan, turunkan lutut belakang mendekati lantai, lutut depan sejajar pergelangan. Dorong lewat tumit depan.',
    hl: ['th', 'glute'],
    eq: [{ k: 'db', at: 'W', top: true }],
    poses: [
      { t: 180, arm: [0, 0], leg: [0, 0], leg2: [-12, -4], pin: { pt: 'A', x: 52 } },
      { t: 180, arm: [0, 0], leg: [85, -5], leg2: [-22, -98], foot2: 150, low: ['A', 'F'], pin: { pt: 'A', x: 62 } }
    ]
  },
  {
    id: 'rdl', n: 'Romanian Deadlift', g: 'Kaki', m: 'Hamstring, glute, punggung bawah', al: 'romanian deadlift rdl angkat mati rumania hamstring',
    cue: 'Lutut sedikit ditekuk dan diam. Dorong pinggul ke belakang, bar menyusuri paha sampai hamstring terasa meregang, lalu dorong pinggul ke depan.',
    hl: ['th', 'glute'],
    eq: [{ k: 'plate', at: 'W', r: 6, top: true }],
    poses: [
      { t: 180, arm: [0, 0], leg: [4, -4], pin: { pt: 'A', x: 44 } },
      { t: 122, arm: [-2, -2], leg: [12, -8], pin: { pt: 'A', x: 44 } }
    ]
  },
  {
    id: 'hipthrust', n: 'Hip Thrust', g: 'Kaki', m: 'Glute, hamstring', al: 'hip thrust dorong pinggul glute bridge jembatan',
    cue: 'Punggung atas bersandar di bangku, tumit menapak. Dorong pinggul ke atas sampai badan sejajar lantai, jepit glute di puncak, dagu sedikit ditarik.',
    hl: ['glute', 'th'],
    eq: [{ k: 'rect', at: 'S', dx: -12, dy: 2, w: 17, h: 3 }, { k: 'stand', at: 'S', dx: -9, dy: 5 }, { k: 'stand', at: 'S', dx: 2, dy: 5 }, { k: 'plate', at: 'H', dy: -3, r: 5, top: true }],
    poses: [
      { t: 234, arm: [58, 58], leg: [130, 8], pin: { pt: 'S', x: 28, y: 71 } },
      { t: -90, arm: [90, 90], leg: [90, 0], pin: { pt: 'S', x: 28, y: 71 } }
    ]
  },
  {
    id: 'calf', n: 'Standing Calf Raise', g: 'Kaki', m: 'Betis (gastrocnemius, soleus)', al: 'calf raise betis angkat tumit',
    cue: 'Berdiri di tepi step, turun penuh sampai betis meregang, lalu naik setinggi mungkin dan tahan 1 detik di atas.',
    hl: ['sh'], floor: 86,
    eq: [{ k: 'rect', at: 'F', dx: -8, dy: 0, w: 14, h: 4 }],
    poses: [
      { t: 180, arm: [0, 0], leg: [0, 0], foot: 90, pin: { pt: 'F', x: 56 }, floor: 86, low: ['A', 'F'] },
      { t: 180, arm: [0, 0], leg: [0, 0], foot: 12, pin: { pt: 'F', x: 56 }, floor: 86, low: ['A', 'F'] }
    ]
  },
  {
    id: 'legext', n: 'Leg Extension', g: 'Kaki', m: 'Paha depan (quadriceps)', al: 'leg extension luruskan kaki mesin quad',
    cue: 'Duduk dengan lutut sejajar poros mesin. Luruskan kaki sambil menjepit paha depan, tahan sebentar, turun lambat (±3 detik).',
    hl: ['th'],
    eq: [{ k: 'rect', at: 'H', dx: -10, dy: 3, w: 22, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }, { k: 'beam', a: [-100, -100], b: [-100, -100] }, { k: 'pad', at: 'A', dx: 1, dy: -2, r: 2.6 }],
    poses: [
      { t: 185, arm: [30, 100], leg: SIT_LEGS, pin: { pt: 'H', x: 40 } },
      { t: 185, arm: [30, 100], leg: [90, 80], pin: { pt: 'H', x: 40 } }
    ]
  },
  {
    id: 'legcurl', n: 'Lying Leg Curl', g: 'Kaki', m: 'Hamstring', al: 'leg curl lying tekuk kaki mesin hamstring',
    cue: 'Telungkup, bantalan di atas tumit. Tekuk lutut sampai ±90° tanpa mengangkat pinggul, turun lambat.',
    hl: ['th'], noFloor: true,
    eq: [{ k: 'rect', at: 'H', dx: -32, dy: 2, w: 62, h: 3 }, { k: 'stand', at: 'H', dx: -28, dy: 5 }, { k: 'stand', at: 'H', dx: 24, dy: 5 }, { k: 'pad', at: 'A', dx: -2, dy: 0, r: 2.6 }],
    poses: [
      { t: 90, arm: [100, 60], leg: [-90, -90], foot: -90, pin: { pt: 'H', x: 56, y: 70 } },
      { t: 90, arm: [100, 60], leg: [-90, 175], foot: 100, pin: { pt: 'H', x: 56, y: 70 } }
    ]
  },
  // ===== BAHU =====
  {
    id: 'ohp', n: 'Overhead Press', g: 'Bahu', m: 'Bahu, triceps, core', al: 'overhead press shoulder press military press tekan bahu',
    cue: 'Berdiri, glute dan perut kencang. Dorong bar lurus ke atas melewati wajah sampai lengan lurus, kepala maju sedikit di bawah bar.',
    hl: ['delt', 'ua'],
    eq: [{ k: 'plate', at: 'W', r: 6, top: true }],
    poses: [
      { t: 180, arm: [12, 180], leg: [0, 0], pin: { pt: 'A', x: 46 } },
      { t: 180, arm: [176, 180], leg: [0, 0], pin: { pt: 'A', x: 46 } }
    ]
  },
  {
    id: 'latraise', n: 'Lateral Raise', g: 'Bahu', m: 'Bahu samping (deltoid)', al: 'lateral raise angkat samping dumbbell bahu samping side raise',
    cue: 'Siku sedikit menekuk. Angkat dumbbell ke samping sampai sejajar bahu (jangan lebih tinggi), tahan 1 detik, turun lambat. Jangan mengayun.',
    hl: ['delt', 'uaF'], view: 'front',
    poses: [
      { arm: [8, 8], leg: 4 },
      { arm: [84, 95], leg: 4 }
    ]
  },
  // ===== LENGAN =====
  {
    id: 'curl', n: 'Biceps Curl (Dumbbell)', g: 'Lengan', m: 'Biceps, lengan bawah', al: 'biceps curl bicep curl dumbbell tekuk lengan barbell curl',
    cue: 'Siku menempel di sisi badan. Angkat dumbbell sambil memutar telapak ke atas, jepit biceps, turunkan lambat tanpa mengayun.',
    hl: ['ua'],
    eq: [{ k: 'db', at: 'W', top: true }],
    poses: [
      { t: 180, arm: [2, 2], leg: [0, 0], pin: { pt: 'A', x: 46 } },
      { t: 180, arm: [8, 158], leg: [0, 0], pin: { pt: 'A', x: 46 } }
    ]
  },
  {
    id: 'pushdown', n: 'Triceps Pushdown', g: 'Lengan', m: 'Triceps', al: 'triceps pushdown tricep pushdown kabel triceps cable',
    cue: 'Siku terkunci di sisi badan. Dorong handle ke bawah sampai lengan lurus, jepit triceps, kembali sampai tangan setinggi dada.',
    hl: ['ua', 'fa'],
    eq: [{ k: 'line', a: [58, 4], b: 'W' }, { k: 'bar', a: [54, 4], b: [62, 4] }, { k: 'plate', at: 'W', r: 2.2, top: true }],
    poses: [
      { t: 177, arm: [2, 122], leg: [0, 0], pin: { pt: 'A', x: 42 } },
      { t: 177, arm: [2, 12], leg: [0, 0], pin: { pt: 'A', x: 42 } }
    ]
  },
  {
    id: 'skull', n: 'Skull Crusher', g: 'Lengan', m: 'Triceps', al: 'skull crusher skullcrusher triceps extension lying tricep',
    cue: 'Berbaring, lengan atas tegak lurus. Tekuk hanya siku untuk menurunkan bar ke arah dahi, lalu luruskan lagi. Siku jangan melebar.',
    hl: ['ua', 'fa'],
    eq: [{ k: 'rect', at: 'H', dx: -34, dy: 3, w: 42, h: 4 }, { k: 'stand', at: 'H', dx: -31, dy: 7 }, { k: 'stand', at: 'H', dx: 5, dy: 7 }, { k: 'plate', at: 'W', r: 5, top: true }],
    poses: [
      { t: -90, arm: [180, 180], leg: [90, -10] },
      { t: -90, arm: [182, -112], leg: [90, -10] }
    ]
  },
  // ===== CORE =====
  {
    id: 'plank', time: true, n: 'Plank', g: 'Core', m: 'Perut, core, bahu', al: 'plank papan tahan',
    cue: 'Siku di bawah bahu, badan lurus dari kepala ke tumit. Kencangkan perut dan glute; jangan melorot atau pinggul naik. Tahan 20–60 detik.',
    hl: ['abs', 'torso'],
    poses: [
      { t: 102, arm: [0, 90], leg: [-78, -78], low: ['A', 'F', 'E'], pin: { pt: 'A', x: 22 } }
    ]
  },
  {
    id: 'crunch', n: 'Crunch', g: 'Core', m: 'Perut (rectus abdominis)', al: 'crunch sit up perut',
    cue: 'Berbaring, lutut ditekuk. Angkat bahu dari lantai dengan mengerutkan perut, leher rileks. Turun lambat; jangan menarik kepala dengan tangan.',
    hl: ['abs'],
    poses: [
      { t: -90, arm: [225, -15], leg: [140, 40], pin: { pt: 'H', x: 54, y: 87 } },
      { t: -118, arm: [215, -5], leg: [140, 40], pin: { pt: 'H', x: 54, y: 87 } }
    ]
  },
  {
    id: 'legraise', n: 'Hanging Leg Raise', g: 'Core', m: 'Perut bawah, hip flexor', al: 'hanging leg raise angkat kaki gantung',
    cue: 'Gantung pada bar, angkat kaki lurus sampai sejajar pinggul tanpa mengayun. Turun lambat dengan perut tetap kencang.',
    hl: ['abs', 'th'], noFloor: true,
    eq: [{ k: 'beam', a: [30, 14], b: [70, 14] }, { k: 'db', at: 'W', r: 2 }],
    poses: [
      { t: 180, arm: [180, 180], leg: [0, 0], pin: { pt: 'W', x: 50, y: 14 } },
      { t: 180, arm: [180, 180], leg: [88, 88], pin: { pt: 'W', x: 50, y: 14 } }
    ]
  },
  // ===== VARIASI & TAMBAHAN =====
  {
    id: 'sarow', base: 'cabrow', n: 'Single-Arm Cable Row (satu sisi)', g: 'Punggung', m: 'Latissimus, punggung tengah, biceps (satu sisi)', uni: true,
    al: 'single arm cable row one arm cable row tarik kabel sebelah satu tangan unilateral',
    cue: 'Satu tangan menarik handle. Putar badan sedikit searah tarikan di akhir, jepit tulang belikat sisi itu, lalu kembali lambat. Lakukan sisi kiri dan kanan dengan jumlah rep sama.'
  },
  {
    id: 'cabrowclose', base: 'cabrow', n: 'Seated Row Grip Sempit (V-handle)', g: 'Punggung', m: 'Latissimus bawah, punggung tengah, biceps',
    al: 'seated row short grip close grip v handle narrow grip row grip sempit netral',
    cue: 'Pakai V-handle / grip sempit netral. Siku menyusuri badan, tarik ke perut bawah. Grip sempit lebih menekan latissimus bagian bawah dibanding grip lebar.'
  },
  {
    id: 'shrug', n: 'Shrug (Dumbbell / Barbell)', g: 'Bahu', m: 'Trapezius atas', al: 'shrug dumbbell shrug barbell shrug angkat bahu trapezius trap',
    cue: 'Berdiri tegak, lengan lurus. Angkat bahu lurus ke atas mendekati telinga (jangan memutar), tahan 1 detik, turun lambat. Jangan menekuk siku.',
    hl: ['trap'],
    eq: [{ k: 'db', at: 'W', top: true, r: 4 }],
    poses: [
      { t: 180, arm: [0, 0], leg: [0, 0], pin: { pt: 'A', x: 46 } },
      { t: 180, arm: [0, 0], leg: [0, 0], sh: 6, pin: { pt: 'A', x: 46 } }
    ]
  },
  {
    id: 'dbrow', n: 'One-Arm Dumbbell Row', g: 'Punggung', m: 'Latissimus, punggung tengah, biceps (satu sisi)', uni: true,
    al: 'one arm dumbbell row dumbbell row dayung dumbbell sebelah satu tangan unilateral',
    cue: 'Satu tangan dan lutut bertumpu di bangku, punggung rata. Tarik dumbbell ke pinggul (bukan ke bahu), jepit tulang belikat, turun lambat. Ulangi sisi sebaliknya.',
    hl: ['back', 'ua'],
    eq: [{ k: 'rect', at: 'S', dx: 4, dy: 6, w: 22, h: 3 }, { k: 'stand', at: 'S', dx: 8, dy: 9 }, { k: 'stand', at: 'S', dx: 22, dy: 9 }, { k: 'db', at: 'W', top: true }],
    poses: [
      { t: 98, arm: [2, 2], leg: [8, -10], pin: { pt: 'A', x: 30 } },
      { t: 98, arm: [-125, 12], leg: [8, -10], pin: { pt: 'A', x: 30 } }
    ]
  },
  {
    id: 'facepull', n: 'Face Pull', g: 'Bahu', m: 'Bahu belakang, rotator cuff, trapezius tengah', al: 'face pull tarik wajah kabel rear delt bahu belakang',
    cue: 'Kabel setinggi wajah, tarik ke arah dahi dengan siku tinggi dan melebar. Putar tangan ke luar di akhir, jepit tulang belikat. Beban ringan, gerak rapi.',
    hl: ['delt', 'back'],
    eq: [{ k: 'line', a: 'W', b: { x: 96, yAt: 'S', dy: -2 } }, { k: 'plate', at: 'W', r: 2.2, top: true }],
    poses: [
      { t: 180, arm: [90, 92], leg: [0, 0], pin: { pt: 'A', x: 40 } },
      { t: 180, arm: [-100, 80], leg: [0, 0], pin: { pt: 'A', x: 40 } }
    ]
  },
  {
    id: 'hammer', base: 'curl', n: 'Hammer Curl', g: 'Lengan', m: 'Biceps, brachialis, lengan bawah',
    al: 'hammer curl curl palu grip netral brachialis',
    cue: 'Telapak tangan saling berhadapan (grip netral) sepanjang gerakan. Siku menempel di sisi badan, angkat dan turunkan tanpa mengayun.'
  },
  {
    id: 'dbpress', base: 'ohp', n: 'Dumbbell Shoulder Press', g: 'Bahu', m: 'Bahu, triceps',
    al: 'dumbbell shoulder press tekan bahu dumbbell dumbel shoulder press seated',
    cue: 'Dumbbell setinggi bahu, telapak menghadap depan. Dorong ke atas sampai lengan lurus tanpa melengkungkan punggung bawah, turun terkontrol sampai sejajar telinga.',
    eq: [{ k: 'db', at: 'W', top: true, r: 4.5 }]
  },
  {
    id: 'goblet', n: 'Goblet Squat', g: 'Kaki', m: 'Paha depan, glute, core', al: 'goblet squat jongkok dumbbell di dada kettlebell',
    cue: 'Peluk satu dumbbell/kettlebell di depan dada. Duduk ke bawah di antara lutut, dada tegak, siku di dalam lutut. Dorong naik lewat tumit.',
    hl: ['th', 'glute'],
    eq: [{ k: 'db', at: 'W', top: true, r: 4.5 }],
    poses: [
      { t: 180, arm: [25, 150], leg: [0, 0], pin: { pt: 'A', x: 44 } },
      { t: 160, arm: [25, 150], leg: [78, -10], pin: { pt: 'A', x: 44 } }
    ]
  },
  // ===== GERAKAN LANJUTAN (melengkapi gerakan custom) =====
  {
    id: 'dbbench', base: 'bench', n: 'Dumbbell Bench Press', g: 'Dada', m: 'Dada, bahu depan, triceps',
    al: 'dumbbell bench press dumbel bench tekan dada dumbbell flat dumbbell press',
    cue: 'Berbaring dengan dumbbell di sisi dada. Dorong ke atas hingga hampir menyatu, turunkan terkontrol sampai dada terasa meregang. Rentang gerak lebih luas dari barbell.',
    eq: [{ k: 'rect', at: 'H', dx: -34, dy: 3, w: 42, h: 4 }, { k: 'stand', at: 'H', dx: -31, dy: 7 }, { k: 'stand', at: 'H', dx: 5, dy: 7 }, { k: 'db', at: 'W', top: true, r: 4.5 }]
  },
  {
    id: 'chestfly', n: 'Chest Fly (mesin / dumbbell)', g: 'Dada', m: 'Dada (pectoralis), bahu depan', view: 'front', hands: 'pad',
    al: 'chest fly pec fly pec deck butterfly fly dada mesin dumbbell fly',
    cue: 'Duduk tegak, dada membusung. Dengan siku sedikit menekuk, rapatkan kedua lengan di depan dada sambil menjepit dada, tahan 1 detik, buka lambat sampai dada terasa meregang (jangan melewati garis bahu).',
    hl: ['chestF', 'uaF'], sit: true,
    eq: [{ k: 'rect', at: 'H', dx: -9, dy: 3, w: 18, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }],
    poses: [{ arm: [74, 96], sit: true }, { arm: [30, -65], sc: [0.7, 0.7], sit: true }]
  },
  {
    id: 'cablefly_low', n: 'Cable Fly – low to high', g: 'Dada', m: 'Dada atas (clavicular), bahu depan', view: 'front', hands: 'pad',
    al: 'chest fly low cable fly low to high low cable crossover dada atas kabel bawah',
    cue: 'Kabel dari posisi paling bawah. Dengan siku sedikit menekuk, tarik kedua tangan menyilang ke atas depan wajah (arah "mengangkat"), jepit dada atas, kembali lambat.',
    hl: ['chestF', 'uaF'],
    eq: [{ k: 'line', a: [6, 88], b: 'WR' }, { k: 'line', a: [94, 88], b: 'WL' }, { k: 'plate', at: 'WR', r: 1.8 }, { k: 'plate', at: 'WL', r: 1.8 }],
    poses: [{ arm: [55, 60], leg: 5 }, { arm: [25, -40], sc: [0.75, 0.75], leg: 5 }]
  },
  {
    id: 'cablefly_high', n: 'Cable Fly – high to low', g: 'Dada', m: 'Dada bawah (sternal), bahu depan', view: 'front', hands: 'pad',
    al: 'chest fly high cable fly high to low high cable crossover dada bawah kabel atas',
    cue: 'Kabel dari posisi paling atas. Dengan siku sedikit menekuk, tarik kedua tangan ke bawah dan menyatu di depan perut/dada bawah, jepit dada, kembali lambat.',
    hl: ['chestF', 'uaF'],
    eq: [{ k: 'line', a: [6, 8], b: 'WR' }, { k: 'line', a: [94, 8], b: 'WL' }, { k: 'plate', at: 'WR', r: 1.8 }, { k: 'plate', at: 'WL', r: 1.8 }],
    poses: [{ arm: [100, 125], leg: 5 }, { arm: [18, -30], sc: [0.75, 0.75], leg: 5 }]
  },
  {
    id: 'dips', n: 'Dips (paralel bar)', g: 'Dada', m: 'Dada bawah, triceps, bahu depan', al: 'dips dip chest dip tricep dip paralel bar celup',
    cue: 'Tumpu di bar paralel dengan lengan lurus. Turunkan badan sampai siku ±90° (condong ke depan untuk dada, tegak untuk triceps), lalu dorong naik.',
    hl: ['chest', 'ua'], noFloor: false,
    eq: [{ k: 'beam', a: [40, 48], b: [64, 48] }, { k: 'stand', dx: 62, dy: 48 }],
    poses: [
      { t: 178, arm: [0, 0], leg: [8, -40], pin: { pt: 'W', x: 50, y: 48 } },
      { t: 164, arm: [-100, 25], leg: [8, -40], pin: { pt: 'W', x: 50, y: 48 } }
    ]
  },
  {
    id: 'backext', n: 'Back Extension (hyperextension)', g: 'Punggung', m: 'Punggung bawah, glute, hamstring', al: 'back extension hyperextension punggung bawah lower back roman chair',
    cue: 'Pinggul bertumpu di bantalan, kaki terkunci. Turunkan badan dengan punggung netral, lalu angkat sampai badan lurus dari kepala ke tumit. Jangan melengkung berlebihan di atas.',
    hl: ['back', 'glute'],
    eq: [{ k: 'ray', at: 'H', ang: 40, from: -9, to: 9 }, { k: 'stand', at: 'H', dx: 3, dy: 8 }, { k: 'ray', at: 'A', ang: 40, from: -4, to: 5 }],
    poses: [
      { t: 38, arm: [40, -130], leg: [-50, -50], foot: -50, pin: { pt: 'A', x: 28 } },
      { t: 130, arm: [40, -130], leg: [-50, -50], foot: -50, pin: { pt: 'A', x: 28 } }
    ]
  },
  {
    id: 'saPulldown', n: 'Straight-Arm Pulldown', g: 'Punggung', m: 'Latissimus (isolasi), triceps long head',
    al: 'straight arm pulldown straight arm lat pulldown tarik lengan lurus kabel lat isolation',
    cue: 'Berdiri condong ±20°, lengan hampir lurus. Tarik bar/tali dari depan-atas ke arah paha dengan menekan lat, tahan 1 detik, kembali lambat sampai lat teregang. Siku jangan menekuk.',
    hl: ['back', 'ua'],
    eq: [{ k: 'line', a: [80, 6], b: 'W' }, { k: 'plate', at: 'W', r: 2.2, top: true }],
    poses: [
      { t: 166, arm: [152, 152], leg: [6, -6], pin: { pt: 'A', x: 40 } },
      { t: 166, arm: [14, 14], leg: [6, -6], pin: { pt: 'A', x: 40 } }
    ]
  },
  {
    id: 'fraise_cable', n: 'Front Raise (kabel)', g: 'Bahu', m: 'Bahu depan, dada atas',
    al: 'front raise cable angkat depan kabel bahu depan',
    cue: 'Membelakangi kabel rendah, tarik handle ke depan sampai setinggi bahu dengan lengan hampir lurus. Tahan sebentar, turun lambat. Jangan mengayun badan.',
    hl: ['delt', 'ua'],
    eq: [{ k: 'line', a: [8, 86], b: 'W' }, { k: 'plate', at: 'W', r: 2.4, top: true }],
    poses: [
      { t: 180, arm: [10, 6], leg: [0, 0], pin: { pt: 'A', x: 46 } },
      { t: 180, arm: [92, 92], leg: [0, 0], pin: { pt: 'A', x: 46 } }
    ]
  },
  {
    id: 'fraise_plate', n: 'Front Raise (plate)', g: 'Bahu', m: 'Bahu depan, dada atas',
    al: 'front raise plate angkat depan plat beban bahu depan',
    cue: 'Pegang plate dengan dua tangan di sisinya. Angkat ke depan sampai setinggi bahu dengan siku sedikit menekuk, tahan sebentar, turun lambat tanpa mengayun.',
    hl: ['delt', 'ua'],
    eq: [{ k: 'plate', at: 'W', dx: 1, r: 6, top: true }],
    poses: [
      { t: 180, arm: [10, 6], leg: [0, 0], pin: { pt: 'A', x: 46 } },
      { t: 180, arm: [92, 92], leg: [0, 0], pin: { pt: 'A', x: 46 } }
    ]
  },
  {
    id: 'uprow', n: 'Upright Row', g: 'Bahu', m: 'Bahu samping, trapezius, biceps',
    al: 'upright row upper right row tarik tegak barbel bahu samping trapezius',
    cue: 'Pegang bar grip selebar bahu. Tarik lurus ke atas menyusuri badan dengan siku memimpin dan lebih tinggi dari tangan, sampai setinggi dada atas. Turun lambat. Hentikan jika bahu terasa menjepit.',
    hl: ['delt', 'ua'],
    eq: [{ k: 'plate', at: 'W', r: 5.5, top: true }],
    poses: [
      { t: 180, arm: [4, 4], leg: [0, 0], pin: { pt: 'A', x: 46 } },
      { t: 180, arm: [78, -128], leg: [0, 0], pin: { pt: 'A', x: 46 } }
    ]
  },
  {
    id: 'revfly_db', n: 'Reverse Fly (dumbbell)', g: 'Bahu', m: 'Bahu belakang, punggung atas', view: 'front',
    al: 'reverse fly dumbbell rear delt fly bent over bahu belakang dumbbell',
    cue: 'Condongkan badan hampir sejajar lantai, punggung netral. Dengan siku sedikit menekuk, angkat kedua dumbbell ke samping sampai sejajar bahu, jepit tulang belikat. Beban ringan.',
    hl: ['delt', 'upback'],
    poses: [{ bend: 70, arm: [8, 5], leg: 6 }, { bend: 70, arm: [86, 94], leg: 6 }]
  },
  {
    id: 'revfly_cable', n: 'Reverse Fly (kabel)', g: 'Bahu', m: 'Bahu belakang, punggung atas', view: 'front', hands: 'pad',
    al: 'reverse fly cable rear delt cable fly bahu belakang kabel',
    cue: 'Kabel setinggi bahu, silangkan tangan lalu tarik ke samping/belakang dengan siku sedikit menekuk sampai sejajar bahu. Jepit tulang belikat, kembali lambat.',
    hl: ['delt', 'upback'],
    eq: [{ k: 'line', a: [6, 24], b: 'WR' }, { k: 'line', a: [94, 24], b: 'WL' }, { k: 'plate', at: 'WR', r: 1.8 }, { k: 'plate', at: 'WL', r: 1.8 }],
    poses: [{ arm: [30, -55], sc: [0.8, 0.8], leg: 5 }, { arm: [86, 94], leg: 5 }]
  },
  {
    id: 'revfly_machine', n: 'Reverse Fly (mesin)', g: 'Punggung', m: 'Bahu belakang, punggung tengah, trapezius', view: 'front', hands: 'pad', sit: true,
    al: 'reverse fly machine rear delt machine pec deck terbalik mesin bahu belakang',
    cue: 'Duduk menghadap bantalan dada. Tarik kedua lengan ke samping-belakang dengan siku sedikit menekuk sambil menjepit tulang belikat, tahan 1 detik, kembali lambat.',
    hl: ['delt', 'upback'],
    eq: [{ k: 'rect', at: 'H', dx: -9, dy: 3, w: 18, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }],
    poses: [{ arm: [30, -55], sc: [0.8, 0.8], sit: true }, { arm: [86, 94], sit: true }]
  },
  {
    id: 'facepull_bar', base: 'facepull', n: 'Face Pull (bar)', g: 'Bahu', m: 'Bahu belakang, trapezius tengah, rotator cuff',
    al: 'face pull bar tarik wajah bar lurus',
    cue: 'Kabel setinggi wajah dengan bar lurus. Tarik ke arah dahi dengan siku tinggi dan melebar, jepit tulang belikat, kembali lambat. Beban ringan.'
  },
  {
    id: 'curl_seated', n: 'Seated Biceps Curl (bar)', g: 'Lengan', m: 'Biceps, brachialis',
    al: 'seated biceps curl bar curl duduk barbel ez bar',
    cue: 'Duduk tegak di bangku dengan bar di tangan. Siku menempel di sisi badan, angkat bar sampai biceps terjepit, turunkan lambat sampai lengan hampir lurus. Jangan menyandar untuk mengayun.',
    hl: ['ua'],
    eq: [{ k: 'rect', at: 'H', dx: -9, dy: 3, w: 20, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }, { k: 'plate', at: 'W', r: 4.5, top: true }],
    poses: [
      { t: 183, arm: [6, 10], leg: [90, 0] },
      { t: 183, arm: [10, 160], leg: [90, 0] }
    ]
  },
  {
    id: 'curl_cable', n: 'Cable Biceps Curl', g: 'Lengan', m: 'Biceps, brachialis',
    al: 'cable biceps curl curl kabel biceps kabel bawah',
    cue: 'Menghadap kabel rendah. Siku menempel di sisi badan, tarik handle ke arah bahu, jepit biceps, turunkan lambat. Kabel memberi tegangan konstan, jadi jangan lepas di bawah.',
    hl: ['ua'],
    eq: [{ k: 'line', a: [96, 86], b: 'W' }, { k: 'plate', at: 'W', r: 2.4, top: true }],
    poses: [
      { t: 180, arm: [6, 14], leg: [0, 0], pin: { pt: 'A', x: 40 } },
      { t: 180, arm: [10, 160], leg: [0, 0], pin: { pt: 'A', x: 40 } }
    ]
  },
  {
    id: 'preacher', n: 'Preacher Curl', g: 'Lengan', m: 'Biceps (kepala pendek), brachialis', al: 'preacher curl curl bangku preacher scott curl',
    cue: 'Lengan atas menempel penuh di bantalan miring. Angkat bar sampai biceps terjepit, turunkan lambat sampai hampir lurus tanpa menyentak di bawah.',
    hl: ['ua'],
    eq: [{ k: 'ray', at: 'S', dx: 0, dy: 3, ang: 30, from: 0, to: 15 }, { k: 'stand', at: 'S', dx: 8, dy: 15 }, { k: 'plate', at: 'W', r: 4.5, top: true }],
    poses: [
      { t: 172, arm: [30, 32], leg: [0, 0], pin: { pt: 'A', x: 38 } },
      { t: 172, arm: [30, 166], leg: [0, 0], pin: { pt: 'A', x: 38 } }
    ]
  },
  {
    id: 'ohtri', n: 'Overhead Triceps Extension', g: 'Lengan', m: 'Triceps (kepala panjang)', al: 'overhead triceps extension triceps di atas kepala french press dumbbell',
    cue: 'Pegang satu dumbbell dengan dua tangan di atas kepala. Tekuk siku menurunkan beban ke belakang kepala (siku tetap menunjuk ke atas), luruskan kembali. Jangan melengkungkan punggung bawah.',
    hl: ['ua', 'fa'],
    eq: [{ k: 'db', at: 'W', top: true, r: 4.5 }],
    poses: [
      { t: 180, arm: [180, 180], leg: [0, 0], pin: { pt: 'A', x: 48 } },
      { t: 180, arm: [186, -35], leg: [0, 0], pin: { pt: 'A', x: 48 } }
    ]
  },
  {
    id: 'seatedcalf', n: 'Seated Calf Raise', g: 'Kaki', m: 'Betis (soleus)', al: 'seated calf raise betis duduk soleus',
    cue: 'Duduk dengan beban di atas lutut, ujung kaki di tepi step. Turun penuh sampai betis meregang, naik setinggi mungkin, tahan 1 detik.',
    hl: ['sh'],
    eq: [{ k: 'rect', at: 'H', dx: -9, dy: 3, w: 20, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }, { k: 'rect', at: 'F', dx: -8, dy: 0, w: 14, h: 4 }, { k: 'plate', at: 'K', dy: -3, r: 5, top: true }],
    poses: [
      { t: 184, arm: [60, 80], leg: [90, 0], foot: 90, floor: 86, pin: { pt: 'F', x: 62 } },
      { t: 184, arm: [60, 80], leg: [90, 0], foot: 12, floor: 86, pin: { pt: 'F', x: 62 } }
    ]
  },
  {
    id: 'seatedlegcurl', n: 'Seated Leg Curl', g: 'Kaki', m: 'Hamstring', al: 'seated leg curl tekuk kaki duduk mesin hamstring',
    cue: 'Duduk dengan bantalan di atas pergelangan, paha terkunci. Tekuk lutut menarik tumit ke bawah-belakang, jepit hamstring, kembali lambat.',
    hl: ['th'],
    eq: [{ k: 'rect', at: 'H', dx: -10, dy: 3, w: 22, h: 3 }, { k: 'stand', at: 'H', dx: 0, dy: 6 }, { k: 'pad', at: 'A', dx: 0, dy: -2, r: 2.6 }],
    poses: [
      { t: 186, arm: [30, 100], leg: [90, 88], pin: { pt: 'H', x: 40, y: 60 } },
      { t: 186, arm: [30, 100], leg: [90, -10], pin: { pt: 'H', x: 40, y: 60 } }
    ]
  },
  {
    id: 'cablecrunch', n: 'Cable Crunch', g: 'Core', m: 'Perut (rectus abdominis), oblique',
    al: 'cable crunch crunch kabel berlutut perut tali',
    cue: 'Berlutut menghadap kabel tinggi, tali di samping kepala. Lengkungkan badan ke bawah dengan mengerutkan perut (bukan menarik dengan lengan), tahan, kembali lambat.',
    hl: ['abs'], noFloor: false,
    eq: [{ k: 'line', a: [58, 4], b: 'W' }, { k: 'plate', at: 'W', r: 2.2, top: true }],
    poses: [
      { t: 176, arm: [24, 152], leg: [0, -92], low: ['K', 'A'], pin: { pt: 'K', x: 42 } },
      { t: 128, arm: [54, 150], leg: [0, -92], low: ['K', 'A'], pin: { pt: 'K', x: 42 } }
    ]
  },
  {
    id: 'rollout', n: 'Ab Wheel Rollout', g: 'Core', m: 'Perut, core, latissimus, bahu depan',
    al: 'rollout ab wheel roll out roda perut ab roller rollouts',
    cue: 'Berlutut, genggam roda di bawah bahu. Dengan perut dan glute kencang, gulirkan roda ke depan sejauh yang bisa Anda kontrol tanpa pinggang melengkung, lalu tarik kembali. Mulai dari jarak pendek.',
    hl: ['abs', 'torso'],
    eq: [{ k: 'plate', at: 'W', r: 4.2, top: true }],
    poses: [
      { t: 118, arm: [8, 8], sc: [1.15, 1.15], leg: [0, -92], low: ['K', 'A'], pin: { pt: 'K', x: 28 } },
      { t: 98, arm: [80, 80], leg: [-80, -92], low: ['K', 'A'], pin: { pt: 'K', x: 28 } }
    ]
  },
  {
    id: 'deadhang', base: 'pullup', n: 'Dead Hang (gantung)', g: 'Punggung', m: 'Genggaman, lengan bawah, latissimus, bahu', time: true,
    al: 'dead hang gantung bar genggaman grip timer',
    cue: 'Gantung pada bar dengan lengan lurus dan bahu aktif (jangan "tenggelam"). Tahan selama mungkin dengan napas teratur. Catat durasinya per set.',
    poses: [{ t: 180, arm: [180, 180], leg: [0, 8], pin: { pt: 'W', x: 50, y: 14 } }]
  },
  {
    id: 'wallsit', n: 'Wall Sit', g: 'Kaki', m: 'Paha depan, glute, betis', time: true,
    al: 'wall sit duduk dinding tahan paha isometrik',
    cue: 'Punggung menempel di dinding, paha sejajar lantai, lutut 90° tepat di atas tumit. Tahan selama durasi target sambil bernapas teratur.',
    hl: ['th'],
    eq: [{ k: 'ray', at: 'H', dx: -6, dy: 0, ang: 180, from: -34, to: 30 }],
    poses: [{ t: 180, arm: [50, 75], leg: [90, 0] }]
  },
  {
    id: 'wristcurl', n: 'Wrist Curl (telapak ke atas)', g: 'Lengan bawah', m: 'Fleksor lengan bawah (sisi dalam), genggaman',
    al: 'wrist curl forearm curl lengan bawah pergelangan fleksor barbell dumbbell grip',
    cue: 'Duduk, lengan bawah bertumpu di paha atau bangku, telapak menghadap atas, pergelangan menjulur di tepi. Gulung beban ke atas dengan menekuk pergelangan, tahan sebentar, turunkan perlahan sampai jari hampir terbuka. Beban ringan–sedang, 12–20 reps; hanya pergelangan yang bergerak.'
  },
  {
    id: 'wristrev', n: 'Reverse Wrist Curl (telapak ke bawah)', g: 'Lengan bawah', m: 'Ekstensor lengan bawah (sisi luar)',
    al: 'reverse wrist curl wrist extension forearm lengan bawah ekstensor pergelangan telapak bawah',
    cue: 'Duduk, lengan bawah bertumpu di paha atau bangku, telapak menghadap bawah, pergelangan menjulur di tepi. Angkat punggung tangan ke atas, tahan sebentar, turunkan perlahan. Pakai beban jauh lebih ringan dari wrist curl biasa, 12–20 reps.'
  },
  {
    id: 'revcurl', n: 'Reverse Curl (genggaman overhand)', g: 'Lengan bawah', m: 'Brachioradialis, lengan bawah, biceps',
    al: 'reverse curl overhand brachioradialis forearm lengan bawah barbell ez bar',
    cue: 'Berdiri, pegang barbell atau EZ-bar dengan genggaman overhand (telapak ke bawah) selebar bahu. Siku menempel badan, tekuk lengan sampai bar setinggi dada, turunkan lambat. Beban lebih ringan dari curl biasa.'
  },
  {
    id: 'zottman', n: 'Zottman Curl', g: 'Lengan', m: 'Biceps, brachioradialis, lengan bawah',
    al: 'zottman curl biceps forearm lengan bawah dumbbell putar telapak',
    cue: 'Naikkan dumbbell dengan telapak menghadap atas (curl biasa). Di puncak, putar telapak menghadap bawah, lalu turunkan perlahan dengan genggaman overhand. Di posisi bawah putar kembali telapak ke atas dan ulangi.'
  },
  {
    id: 'wristroller', n: 'Wrist Roller', g: 'Lengan bawah', m: 'Fleksor dan ekstensor lengan bawah, bahu depan',
    al: 'wrist roller gulung tali forearm lengan bawah pergelangan grip',
    cue: 'Berdiri, lengan lurus ke depan setinggi bahu memegang tongkat yang diikat tali dan beban. Putar tongkat dengan pergelangan untuk menggulung tali sampai beban naik, lalu turunkan perlahan. Satu set = naik dan turun, istirahat bila lengan terbakar.'
  },
  {
    id: 'farmer', n: "Farmer's Walk", g: 'Lengan bawah', m: 'Genggaman, lengan bawah, trapezius, core',
    al: 'farmer walk farmers carry jalan membawa beban grip genggaman forearm lengan bawah dumbbell kettlebell',
    cue: 'Pegang beban berat di tiap tangan (dumbbell, kettlebell, atau trap bar), berdiri tegap, bahu turun dan menjauh dari telinga. Jalan dengan langkah pendek dan stabil sejauh 20–40 m. Catat beban per tangan; reps = jumlah lintasan.'
  },
  {
    id: 'pinch', time: true, n: 'Plate Pinch (jepit plate)', g: 'Lengan bawah', m: 'Kekuatan jepit (jari dan ibu jari), lengan bawah',
    al: 'plate pinch jepit plate grip genggaman forearm lengan bawah ibu jari',
    cue: 'Jepit 1–2 plate (sisi polos menghadap luar) hanya dengan jari dan ibu jari, lengan lurus di sisi badan. Tahan selama mungkin tanpa menjatuhkan, catat durasi per set.'
  },
  {
    id: 'pronsup', uni: true, n: 'Pronasi / Supinasi (strap roll)', g: 'Lengan bawah', m: 'Pronator teres, supinator, biceps, lengan bawah',
    al: 'pronasi supinasi pronation supination strap roll rotator roll putar lengan bawah tali belt dumbbell gantung arm wrestling panco forearm rotation',
    cue: 'Berdiri, siku ditekuk 90° dan menempel badan, memegang gagang yang diikat tali atau belt dengan dumbbell menggantung di ujungnya. Putar lengan bawah (telapak ke bawah atau ke atas) untuk menggulung tali sampai beban naik, lalu putar kembali perlahan. Siku dan bahu tidak boleh ikut bergerak. Reps = jumlah putaran, lakukan per sisi. Mulai dari beban ringan.'
  }
];
const MUSCLE_GROUPS = ['Semua', 'Dada', 'Punggung', 'Kaki', 'Bahu', 'Lengan', 'Lengan bawah', 'Core'];
const GENERIC_ICON = `<svg class="fig" viewBox="0 0 100 100"><g class="f-eqg"><rect class="f-rect" x="22" y="46" width="56" height="8" rx="3"/><rect class="f-plate-r" x="12" y="34" width="10" height="32" rx="3"/><rect class="f-plate-r" x="78" y="34" width="10" height="32" rx="3"/></g></svg>`;

/* ---- Peta otot ---- */
const MUSCLES = [
  { id: 'chest', n: 'Dada' }, { id: 'delt_f', n: 'Bahu depan' }, { id: 'delt_s', n: 'Bahu samping' }, { id: 'delt_r', n: 'Bahu belakang' },
  { id: 'biceps', n: 'Biceps' }, { id: 'triceps', n: 'Triceps' }, { id: 'forearm', n: 'Lengan bawah' },
  { id: 'abs', n: 'Perut' }, { id: 'obliques', n: 'Oblique' },
  { id: 'traps', n: 'Trapezius' }, { id: 'lats', n: 'Lat (punggung lebar)' }, { id: 'midback', n: 'Punggung tengah' }, { id: 'lowback', n: 'Punggung bawah' },
  { id: 'glutes', n: 'Glute' }, { id: 'quads', n: 'Paha depan' }, { id: 'hams', n: 'Paha belakang' }, { id: 'calves', n: 'Betis' }
];
const MU_BY_ID = {
  bench: [['chest'], ['delt_f', 'triceps']], incdb: [['chest'], ['delt_f', 'triceps']], pushup: [['chest'], ['delt_f', 'triceps', 'abs']],
  pullup: [['lats'], ['biceps', 'midback', 'forearm']], latpd: [['lats'], ['biceps', 'midback']],
  bbrow: [['midback', 'lats'], ['biceps', 'lowback', 'delt_r']], cabrow: [['midback', 'lats'], ['biceps', 'delt_r']],
  dl: [['glutes', 'hams', 'lowback'], ['quads', 'traps', 'forearm', 'midback']], squat: [['quads', 'glutes'], ['hams', 'lowback', 'abs']],
  legpress: [['quads', 'glutes'], ['hams']], lunge: [['quads', 'glutes'], ['hams', 'calves']], rdl: [['hams', 'glutes'], ['lowback']],
  hipthrust: [['glutes'], ['hams']], calf: [['calves'], []], legext: [['quads'], []], legcurl: [['hams'], []],
  ohp: [['delt_f', 'delt_s'], ['triceps', 'traps']], latraise: [['delt_s'], []], curl: [['biceps'], ['forearm']],
  pushdown: [['triceps'], []], skull: [['triceps'], []], plank: [['abs'], ['obliques', 'lowback', 'delt_f']],
  crunch: [['abs'], []], legraise: [['abs'], ['obliques', 'quads']], shrug: [['traps'], ['forearm']],
  dbrow: [['lats', 'midback'], ['biceps', 'delt_r']], facepull: [['delt_r', 'midback'], ['traps']], hammer: [['biceps'], ['forearm']],
  goblet: [['quads', 'glutes'], ['abs']], chestfly: [['chest'], ['delt_f']], cablefly_low: [['chest'], ['delt_f']], cablefly_high: [['chest'], ['delt_f']],
  dips: [['chest', 'triceps'], ['delt_f']], backext: [['lowback', 'glutes'], ['hams']], saPulldown: [['lats'], ['triceps']],
  fraise_cable: [['delt_f'], ['delt_s', 'chest']], fraise_plate: [['delt_f'], ['delt_s', 'chest']], uprow: [['delt_s', 'traps'], ['biceps', 'delt_f']],
  revfly_db: [['delt_r'], ['midback', 'traps']], revfly_cable: [['delt_r'], ['midback', 'traps']], revfly_machine: [['delt_r'], ['midback', 'traps']],
  curl_seated: [['biceps'], ['forearm']], curl_cable: [['biceps'], ['forearm']], preacher: [['biceps'], ['forearm']], ohtri: [['triceps'], []],
  seatedcalf: [['calves'], []], seatedlegcurl: [['hams'], []], cablecrunch: [['abs'], ['obliques']], rollout: [['abs'], ['lats', 'delt_f', 'obliques']],
  deadhang: [['forearm', 'lats'], ['biceps']], wallsit: [['quads'], ['glutes']],
  pronsup: [['forearm'], ['biceps']],
  wristcurl: [['forearm'], []], wristrev: [['forearm'], []], revcurl: [['forearm'], ['biceps']], zottman: [['biceps', 'forearm'], []], wristroller: [['forearm'], ['delt_f']], farmer: [['forearm', 'traps'], ['abs', 'glutes']], pinch: [['forearm'], []]
};
const MU_BY_GROUP = { Dada: [['chest'], []], Punggung: [['lats', 'midback'], []], Kaki: [['quads', 'glutes'], []], Bahu: [['delt_s'], []], Lengan: [['biceps'], []], 'Lengan bawah': [['forearm'], []], Core: [['abs'], []] };
// Gerakan custom otomatis dicocokkan ke ilustrasi bawaan lewat nama
const CUSTOM_ILL = [
  [/overhead\s*press.*(dumb|db)|(dumb|db).*overhead\s*press|shoulder\s*press.*(dumb|db)/i, 'dbpress'],
  [/reverse\s*fly.*(dumb|db)/i, 'revfly_db'], [/reverse\s*fly.*cable/i, 'revfly_cable'], [/reverse\s*fly.*(machine|mesin)/i, 'revfly_machine'],
  [/front\s*raise.*cable/i, 'fraise_cable'], [/front\s*raise.*plate/i, 'fraise_plate'],
  [/upper\s*(right\s*)?row|upright\s*row/i, 'uprow'],
  [/chest\s*fly.*low/i, 'cablefly_low'], [/chest\s*fly.*high/i, 'cablefly_high'], [/^\s*chest\s*fly\s*$/i, 'chestfly'],
  [/face\s*pull.*bar/i, 'facepull_bar'], [/straight\s*arm.*pull/i, 'saPulldown'],
  [/seated.*curl.*bar|seated.*biceps.*curl/i, 'curl_seated'], [/cable.*(biceps\s*)?curl/i, 'curl_cable'],
  [/roll\s*-?outs?|ab\s*wheel/i, 'rollout'], [/preacher/i, 'preacher'], [/dips?\b/i, 'dips']
];
function autoIll(name) { for (const [re, id] of CUSTOM_ILL) if (re.test(name || '')) return id; return null; }
function muOf(e) {
  if (e.mu) return e.mu;
  let cur = e, n = 0;
  while (cur && n++ < 6) {
    if (MU_BY_ID[cur.id]) return { p: MU_BY_ID[cur.id][0], s: MU_BY_ID[cur.id][1] };
    cur = cur.base ? EXERCISES.find(x => x.id === cur.base) : null;
  }
  const m = MU_BY_GROUP[e.g] || [[], []];
  return { p: m[0], s: m[1] };
}

const BODY = {
  front: [
    ['delt_s', '<ellipse cx="77" cy="42" rx="4" ry="6.5"/>'],
    ['delt_f', '<ellipse cx="70" cy="39" rx="5.6" ry="6.5"/>'],
    ['traps', '<path d="M50 25 L58 31 L51 35Z"/>'],
    ['chest', '<path d="M51 37 Q61 33 68 41 Q67 53 51 54Z"/>'],
    ['abs', '<rect x="51.5" y="56" width="8" height="35" rx="3"/>'],
    ['obliques', '<path d="M61 57 L67 58 L65 90 L61 90Z"/>'],
    ['biceps', '<ellipse cx="77" cy="57" rx="3.6" ry="9" transform="rotate(-7 77 57)"/>'],
    ['forearm', '<ellipse cx="82" cy="82" rx="3.4" ry="10" transform="rotate(-5 82 82)"/>'],
    ['quads', '<ellipse cx="60" cy="123" rx="8" ry="22"/>'],
    ['calves', '<ellipse cx="60" cy="168" rx="5" ry="14"/>']
  ],
  back: [
    ['traps', '<path d="M50 25 L61 33 L57 45 L50 56Z"/>'],
    ['delt_r', '<ellipse cx="71" cy="40" rx="5.6" ry="6.5"/>'],
    ['midback', '<path d="M51 44 L58 40 L59 58 L51 60Z" />'],
    ['lats', '<path d="M60 48 L67 46 L66 70 L56 86 L53 70Z"/>'],
    ['lowback', '<rect x="51.5" y="70" width="7" height="20" rx="2.5"/>'],
    ['triceps', '<ellipse cx="77" cy="57" rx="3.8" ry="9.5" transform="rotate(-7 77 57)"/>'],
    ['forearm', '<ellipse cx="82" cy="82" rx="3.4" ry="10" transform="rotate(-5 82 82)"/>'],
    ['glutes', '<ellipse cx="59" cy="106" rx="9" ry="10"/>'],
    ['hams', '<ellipse cx="60" cy="136" rx="7.5" ry="19"/>'],
    ['calves', '<ellipse cx="60" cy="168" rx="5.5" ry="13"/>']
  ]
};
const BODY_BASE = '<circle class="bd" cx="50" cy="14" r="9"/><rect class="bd" x="45.5" y="21" width="9" height="8"/>' +
  '<path class="bd" d="M31 34 Q50 26 69 34 L66 62 L64 98 L36 98 L34 62Z"/>' +
  '<path class="bd" d="M69 35 Q77 36 79 44 L84 90 L78 94 L72 62Z"/><path class="bd" d="M31 35 Q23 36 21 44 L16 90 L22 94 L28 62Z"/>' +
  '<path class="bd" d="M36 96 L64 96 L67 190 L52 192 L50 120 L48 192 L33 190Z"/>';
// lv: {muscleId: 0..3}, muted: Set/obj, sel: id
function bodySVG(view, lv, muted, sel) {
  let g = '';
  BODY[view].forEach(([m, el]) => {
    const cls = `mu lv${lv[m] || 0}${muted && muted[m] ? ' mt' : ''}${sel === m ? ' sel' : ''}`;
    g += `<g class="${cls}" data-act="mu" data-m="${m}">${el}<g transform="translate(100 0) scale(-1 1)">${el}</g></g>`;
  });
  return `<svg class="body" viewBox="0 0 100 196" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Peta otot ${view === 'front' ? 'depan' : 'belakang'}">` +
    `<g>${BODY_BASE}</g>${g}</svg>`;
}

function resolveEx(e, depth = 0) {
  if (!e.base || depth > 4) return e;
  const raw = EXERCISES.find(x => x.id === e.base);
  if (!raw) return e;
  const b = resolveEx(raw, depth + 1);
  return Object.assign({}, b, e, { base: e.base });
}
