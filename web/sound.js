// Sound. There are no recordings: needles, wood, cloth and strings are all made here from noise and simple waves.
// The tune is the year itself, one note a day, higher when more happened. The page plays it live; the video renders the same thing to a file.
const Sound = (() => {
  const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83]; // D major without the notes that can clash, so anything may sound together
  const CHORDS = [[38, 57, 62, 66, 69], [35, 54, 62, 66, 69], [43, 55, 62, 66, 71], [45, 57, 62, 64, 69]]; // D, B minor, G, A: lowest note is the bass
  const LEVEL = { cover: 1, threads: 2, apps: 2, hours: 3, loom: 4, poms: 4, long: 3, clock: 1, scarf: 3, price: 2, spools: 4, quilt: 3, map: 1, patches: 3, sampler: 2, pins: 3, knots: 2, persona: 4, sweater: 2 };
  const ENTER = 0.372, hz = (m) => 440 * 2 ** ((m - 69) / 12), when = { inOut: (y) => (y < 0.5 ? Math.cbrt(y / 4) : 1 - Math.cbrt(2 * (1 - y)) / 2), out: (y) => 1 - Math.cbrt(1 - y) }; // when: the moment an eased animation reaches y
  let seed = 1; const rnd = () => hash(seed++ * 1.37);

  // ---- instruments. Each short sound is worked out once and kept, so a busy slide costs a phone almost nothing.
  const kept = new Map(), grain = (() => { const d = new Float32Array(96000); for (let i = 0, x = 1234567; i < d.length; i++) { x = (Math.imul(x, 1103515245) + 12345) | 0; d[i] = x / 2147483648; } return d; })();
  function engine(ctx, loud) {
    const rate = ctx.sampleRate, node = (k, o = {}) => { const n = ctx['create' + k](); for (const p in o) n[p] instanceof AudioParam ? (n[p].value = o[p]) : (n[p] = o[p]); return n; }, chain = (...l) => (l.reduce((a, b) => (a.connect(b), b)), l[0]);
    const make = (name, secs, fill, channels = 1) => { const id = `${name}/${rate}`; if (!kept.has(id)) { const b = new AudioBuffer({ length: Math.ceil(secs * rate), numberOfChannels: channels, sampleRate: rate }); for (let c = 0; c < channels; c++) fill(b.getChannelData(c), c); kept.set(id, b); } return kept.get(id); };
    const ring = (f, decay, attack = 0.001) => { const w = (2 * Math.PI * f) / rate, k = -6.9 / (decay * rate), n = attack * rate; return (i) => Math.sin(w * i) * Math.exp(k * i) * Math.min(1, i / n); }; // a sine that dies away
    const dust = (f, q, decay, from = 0) => { const w = (2 * Math.PI * f) / rate, al = Math.sin(w) / (2 * q), a0 = 1 + al, k = -6.9 / (decay * rate); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; return (i) => { const x = grain[(i + from) % grain.length], y = (al * (x - x2) + 2 * Math.cos(w) * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; return y * Math.exp(k * i) * Math.min(1, i / 8); }; }; // noise through one narrow window
    const mix = (...l) => (d) => { let top = 0; for (let i = 0; i < d.length; i++) { let v = 0; for (const [g, f] of l) v += g * f(i); d[i] = v * Math.min(1, (d.length - i) / 200); top = Math.max(top, Math.abs(d[i])); } for (let i = 0; i < d.length; i++) d[i] /= top || 1; };
    const master = node('Gain', { gain: loud }); if (ctx instanceof OfflineAudioContext) master.connect(ctx.destination); else chain(master, node('DynamicsCompressor', { threshold: -16, knee: 12, ratio: 3.5, attack: 0.004, release: 0.2 }), ctx.destination);
    const room = node('Convolver', { buffer: make('room', 1.5, (d, c) => { let low = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; low += (grain[(i * 7 + c * 4099) % grain.length] - low) * (0.5 - 0.4 * t); d[i] = low * (1 - t) ** 3; } }, 2) }); chain(room, node('Gain', { gain: 0.5 }), master);
    const bus = (gain) => { const all = node('Gain', { gain }), near = node('Gain'), far = node('Gain'), send = [node('Gain', { gain: 0.08 }), node('Gain', { gain: 0.4 })]; near.connect(all); far.connect(all); chain(near, send[0], room); chain(far, send[1], room); all.connect(master); return { all, near, far, send }; }; // near: struck close by. far: rings in the room
    const music = bus(0.8); let fx = null;
    const voice = (t, src, v, { pan = 0, to = fx, far = false, speed = 1 } = {}) => { const s = node('BufferSource', { buffer: src, playbackRate: speed }), g = node('Gain', { gain: v }), p = node('StereoPanner', { pan: clamp(pan, -1, 1) }); chain(s, g, p, far ? to.far : to.near); s.start(t); };
    // A plucked string: a burst of noise going round a short loop, a little duller each time.
    const pluck = (m, soft) => make(`string${m}${soft ? 's' : ''}`, 2.4, (y) => { const P = Math.round(rate / hz(m) - 0.5), keep = 10 ** ((-3 * P) / (rate * clamp(3.4 - (m - 40) * 0.035, 1.3, 3.2))), open = soft ? 0.16 : 0.5; let low = 0, mean = 0, top = 0; for (let i = 0; i <= P; i++) { low += (grain[(i * 3 + m * 97) % grain.length] - low) * open; y[i] = low; mean += low / (P + 1); } for (let i = 0; i <= P; i++) y[i] -= mean; for (let i = P + 1; i < y.length; i++) y[i] = keep * 0.5 * (y[i - P] + y[i - P - 1]); for (let i = 0; i < y.length; i++) { y[i] *= Math.min(1, i / 60) * Math.min(1, (y.length - i) / 4000); top = Math.max(top, Math.abs(y[i])); } for (let i = 0; i < y.length; i++) y[i] /= top || 1; });
    const E = {
      ctx, music,
      scene(at = ctx.currentTime) { if (fx) { const f = fx; for (const g of [f.all, ...f.send]) g.gain.setTargetAtTime(0, at, 0.06); setTimeout(() => { for (const g of [f.all, ...f.send]) g.disconnect(); }, 1200); } fx = bus(1); }, // the last slide's sounds leave with it
      string(t, m, v, { soft, ...o } = {}) { voice(t, pluck(m, soft), v, { far: true, speed: hz(m) / (rate / (Math.round(rate / hz(m) - 0.5) + 0.5)), ...o }); },
      key(t, m, v, o) { voice(t, make(`key${m}`, 1, mix([1, ring(hz(m), 0.9, 0.003)], [0.3, ring(hz(m) * 2.99, 0.09)])), v, { far: true, ...o }); }, // a thumb piano
      pad(t, len, notes, v) { const f = node('BiquadFilter', { type: 'lowpass', frequency: 700, Q: 0.4 }), g = node('Gain', { gain: 0 }); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + len * 0.4); g.gain.setValueAtTime(v, t + len * 0.75); g.gain.linearRampToValueAtTime(0, t + len * 1.3); for (const m of notes) for (const d of [-5, 5]) { const o = node('Oscillator', { type: 'sawtooth', frequency: hz(m), detune: d + (m % 3) }); o.connect(f); o.start(t); o.stop(t + len * 1.35); } chain(f, g, music.far); },
      bass(t, m, v) { voice(t, make(`bass${m}`, 1.8, mix([1, ring(hz(m), 1.8, 0.012)], [0.4, ring(hz(m) * 2, 1, 0.012)], [0.16, ring(hz(m) * 3, 0.6, 0.012)])), v, { to: music }); },
      thump(t, v, o) { voice(t, make('thump', 0.34, (() => { let turn = 0; const d = dust(300, 0.7, 0.06); return mix([1, (i) => { turn += (2 * Math.PI * (48 + 82 * Math.exp((-i / rate) * 24))) / rate; return Math.sin(turn) * Math.exp((-6.9 * i) / (0.28 * rate)) * Math.min(1, i / 100); }], [0.5, d]); })()), v, o); }, // the beater of a loom
      clack(t, v, { f = 1150, ...o } = {}) { voice(t, make('clack', 0.09, mix([0.8, dust(1955, 1.2, 0.03)], [0.6, ring(1150, 0.06)], [0.28, ring(2656, 0.035)])), v, { speed: f / 1150, ...o }); }, // wood on wood
      tick(t, v, { f = 4200, ...o } = {}) { voice(t, make('tick', 0.03, mix([1, dust(4200, 2.2, 0.018)], [0.3, ring(2604, 0.022)])), v, { speed: f / 4200, ...o }); }, // needle tip on needle tip
      swish(t, len, a, b, v, pan = 0) { const s = node('BufferSource', { buffer: make('grain', 2, (d) => { for (let i = 0; i < d.length; i++) d[i] = grain[i % grain.length]; }), loop: true }), g = node('Gain', { gain: 0 }), f = node('BiquadFilter', { type: 'bandpass', frequency: a, Q: 0.9 }), p = node('StereoPanner', { pan }); f.frequency.setValueAtTime(a, t); f.frequency.exponentialRampToValueAtTime(b, t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + len * 0.45); g.gain.linearRampToValueAtTime(0, t + len); chain(s, f, g, p, fx.near); s.start(t, rnd() * 1.5); s.stop(t + len + 0.02); }, // yarn pulled through cloth
      snap(t, v, pan = 0) { voice(t, make('snap', 0.3, (() => { let turn = 0; return mix([0.8, dust(2600, 0.5, 0.07)], [0.5, (i) => { turn += (2 * Math.PI * (90 + 530 * Math.exp((-i / rate) * 14))) / rate; return Math.sin(turn) * Math.exp((-6.9 * i) / (0.24 * rate)); }]); })()), v, { pan, far: true }); }, // a thread that breaks
      bell(t, v) { voice(t, make('bell', 1.7, mix([1, ring(1174.7, 1.7)], [0.45, ring(3242, 0.9)], [0.2, ring(6343, 0.4)])), v, { pan: 0.1, far: true }); },
      strum(t, notes, v, gap = 0.035) { notes.forEach((m, i) => E.string(t + i * gap, m, v * (0.8 + 0.2 * (i / notes.length)), { pan: (i / Math.max(1, notes.length - 1) - 0.5) * 0.7 })); },
      stitches(t, len, n, v = 0.1, by = 'inOut') { for (let i = 0; i < n; i++) { const y = (i + 0.5) / n; E.tick(t + when[by](y) * len, v * (i % 2 ? 0.7 : 1) * (0.8 + rnd() * 0.4), { pan: (y - 0.5) * 1.1, f: (i % 2 ? 3700 : 4500) + rnd() * 350 }); } },
    };
    E.scene(); return E;
  }

  // ---- the tune
  const days = (() => {
    const rank = (l) => { const s = [...l].sort((a, b) => a - b); return (v) => (s.length > 1 ? s.findLastIndex((x) => x <= v) / (s.length - 1) : 1); }, work = rank(R.D.map((d) => d.ms).filter((x) => x > 0)), talk = rank(R.D.map((d) => d.msg).filter((x) => x > 0));
    const all = R.D.map((d) => (d.ms > 0 ? 0.3 + 0.7 * work(d.ms) : d.msg > 0 ? 0.05 + 0.4 * talk(d.msg) : 0)); // days that only kept messages stay in the lower half
    let quiet = 0; return all.filter((x) => (quiet = x ? 0 : quiet + 1) <= 3); // a longer break is cut to three days, or the tune would stop for half a minute
  })();
  function tune(n = Math.max(1, days.length)) { // n notes for the whole year; quiet days are rests
    const v = Array.from({ length: n }, (_, i) => { const from = Math.floor((i * days.length) / n), l = days.slice(from, Math.max(from + 1, Math.floor(((i + 1) * days.length) / n))); return Math.max(...l) * 0.6 + (sumOf(l) / l.length) * 0.4; });
    const y = v.map((x, i) => (x ? x * 0.84 + ((v[i - 1] || x) + (v[i + 1] || x)) * 0.08 : 0)), all = y.filter((x) => x > 0).sort((a, b) => a - b), place = (x) => (all.length > 1 ? (all.findIndex((q) => q >= x) + all.findLastIndex((q) => q <= x)) / 2 / (all.length - 1) : 0.5); // ranked, so every year uses all the strings
    return v.map((x, i) => { const a = v[i - 1] ?? 0, b = v[i + 1] ?? 0; return !x || (a > x && b > x && i % 8) ? null : { at: Math.round(place(y[i]) * (SCALE.length - 1)), v: x, top: x >= a && x >= b }; }); // a lull between two busy days is a breath
  }
  // One eighth note of the band. The busier the slide, the more of it plays.
  function step(E, k, t, len, level, note) {
    const q = k % 8, c = CHORDS[Math.floor(k / 8) % 4], late = q % 2 ? len * 0.07 : 0, m = { to: E.music }; t += late;
    if (q === 0) E.pad(t, len * 8, c.slice(1, 4), 0.02 + level * 0.004);
    if (level > 1 && q === 0) E.bass(t, c[0], 0.23); if (level > 2 && q === 5) E.bass(t, c[0], 0.16);
    if (level > 1 || q % 2 === 0) E.string(t, c[[1, 3, 4, 2, 3, 4, 2, 3][q]], 0.1 + (q === 0 ? 0.05 : 0), { ...m, pan: -0.35, soft: true });
    if (note) { let p = SCALE[note.at]; if (q % 4 === 0) p = [...SCALE].filter((s) => c.some((x) => (x - s) % 12 === 0)).sort((a, b) => Math.abs(a - p) - Math.abs(b - p))[0] ?? p; const v = 0.16 + note.v * 0.1 + (note.top ? 0.06 : 0); E.string(t, p, v, { ...m, pan: 0.2 }); E.key(t, p + 12, v * 0.2, { ...m, pan: 0.3 }); }
    if (level > 1 && q === 0) E.thump(t, 0.27, m); if (level > 2 && q === 4) E.thump(t, 0.21, m); if (level > 3 && q === 3) E.thump(t, 0.18, m);
    if (level > 2 && (q === 2 || q === 6)) E.clack(t, 0.12, { ...m, pan: 0.15 }); if (level > 3 && q === 7) E.clack(t, 0.05, { ...m, pan: -0.3, f: 1500 }); if (level > 1) E.tick(t, q % 2 ? 0.022 : 0.036, { ...m, pan: q % 2 ? 0.45 : -0.2, f: 5200 });
  }

  // ---- what each slide sounds like; t is when it starts to show
  const CUES = {
    cover(E, t) { E.strum(t, [50, 57, 62, 66, 69, 74], 0.3, 0.05); },
    threads(E, t) { E.stitches(t, 1.5, 44); for (let i = 0; i < 8; i++) E.key(t + when.inOut((i + 1) / 8) * 1.5, SCALE[i + 1], 0.07 + i * 0.006, { pan: i / 8 - 0.4 }); },
    apps(E, t) { E.swish(t + 0.2, 1.7, 500, 1700, 0.05); const weeks = Math.ceil(R.D.length / 7), A = R.apps.map((a, i) => i).filter((i) => R.apps[i].messages > 0 || R.apps[i].ms > 6e5).sort((a, b) => R.apps[a].first - R.apps[b].first); A.forEach((a, j) => { const from = Math.floor(R.D.findIndex((d) => d.a[a][0] > 0) / 7); if (from >= 0) E.string(t + 0.2 + when.inOut(clamp((from + j * 1.2) / (1.25 * weeks), 0.01, 1)) * 1.7, [62, 66, 69, 74, 78, 81][j % 6], 0.26, { pan: (from / weeks - 0.5) * 1.2 }); }); },
    hours(E, t) { E.stitches(t + 0.25, 1.3, 36, 0.08); for (let i = 0; i < 6; i++) E.key(t + 0.25 + when.inOut((i + 0.5) / 6) * 1.3, SCALE[3 + i], 0.05, { pan: i / 5 - 0.5 }); },
    loom(E, t) { for (let i = 0; i < 16; i++) E.tick(t + 0.35 + when.inOut((i + 0.5) / 16) * 1.4, 0.09, { f: 2600 + i * 120, pan: i / 16 - 0.5 }); const n = clamp(Q.peak, 2, 18); for (let i = 0; i < n; i++) E.string(t + 1.75 + when.inOut((i + 0.5) / n) * 0.9, SCALE[Math.floor((i / n) * SCALE.length)], 0.17, { pan: 0.6 - (i / n) * 1.2 }); E.thump(t + 2.65, 0.4); },
    poms(E, t) { for (let i = 0; i < 26; i++) E.string(t + 0.2 + when.out((i + 0.5) / 26) * 1.3, SCALE[Math.floor(rnd() * SCALE.length)], 0.07 + rnd() * 0.05, { pan: rnd() * 1.6 - 0.8 }); E.swish(t + 0.2, 0.8, 900, 2600, 0.05); E.thump(t + 0.24, 0.3); },
    long(E, t) { E.swish(t + 0.25, 0.75, 300, 900, 0.09); R.longest.all.slice(0, 8).forEach((r, i) => { const at = t + 0.25 + when.out((1 + i * 0.05) / 1.5); r.s === 'failed' ? E.snap(at, 0.2, i * 0.1 - 0.3) : E.string(at, [74, 71, 69, 66, 64, 62, 57, 54][i], 0.2, { pan: i * 0.1 - 0.3 }); }); },
    clock(E, t) { E.stitches(t + 0.2, 1.3, 24, 0.07, 'out'); for (let i = 0; i < 6; i++) E.clack(t + 0.5 + i * 0.5, i % 2 ? 0.1 : 0.14, { f: i % 2 ? 820 : 1080 }); },
    scarf(E, t) { E.stitches(t + 0.2, 1.5, 40); for (let i = 0; i < 4; i++) E.clack(t + 0.35 + i * 0.36, 0.09, { pan: i % 2 ? 0.5 : -0.5, f: 760 }); },
    price(E, t) { E.swish(t, 0.5, 700, 1500, 0.09); let a = -9, v = 0, n = 0; const dt = FILM ? 1 / 30 : 1 / 60; for (let i = 1; i < 400 && n < 4; i++) { const was = a; v += -a * 0.018 - v * 0.035; a += v; if (was * a < 0) { E.clack(t + i * dt, 0.13 / (1 + n), { f: 520, pan: Math.sign(v) * 0.3 }); n++; } } E.bell(t + 0.92, 0.09); },
    spools(E, t) { E.swish(t + 0.25, 0.75, 500, 1300, 0.07); for (let i = 0; i < 8; i++) { const at = t + 0.25 + when.out((1 + i * 0.05) / 1.5); E.clack(at, 0.12, { f: 1300 - i * 90, pan: i * 0.1 - 0.3 }); E.key(at, SCALE[9 - i], 0.09, { pan: i * 0.1 - 0.3 }); } },
    quilt(E, t) { E.stitches(t + 0.2, 1.4, 30, 0.08); for (let i = 0; i < 5; i++) E.thump(t + 0.2 + when.inOut((i + 0.5) / 5) * 1.4, 0.22); E.strum(t + 1.62, [57, 62, 66], 0.16); },
    map(E, t) { for (let i = 0; i < 30; i++) E.key(t + 0.15 + when.out((i + 0.5) / 30) * 1.3, SCALE[Math.floor(rnd() * SCALE.length)] + 12, 0.028 + rnd() * 0.02, { pan: rnd() * 1.7 - 0.85 }); },
    patches(E, t) { R.odd.slice(0, 9).forEach((_, i) => { const at = t + (i + 2) * 0.07 + 0.08; E.thump(at, 0.2); E.clack(at, 0.09, { f: 700 + (i % 3) * 160, pan: ((i % 3) - 1) * 0.5 }); }); },
    sampler(E, t) { E.stitches(t, 1.2, 34, 0.09); E.string(t + 1.15, 69, 0.16); E.string(t + 1.25, 74, 0.16); },
    pins(E, t) { for (let i = 0; i < 20; i++) E.tick(t + 0.2 + when.out((i + 0.5) / 20) * 1.1, 0.045, { pan: rnd() * 1.4 - 0.7, f: 3000 + rnd() * 1500 }); R.picks.slice(0, 7).forEach((_, i) => { E.clack(t + 0.92 + i * 0.022, 0.11, { f: 1700 + i * 60, pan: i * 0.15 - 0.5 }); E.key(t + 0.92 + i * 0.045, SCALE[2 + i], 0.06, { pan: i * 0.15 - 0.5 }); }); },
    knots(E, t) { E.swish(t + 0.2, 1, 350, 800, 0.07); [50, 54, 57, 62].forEach((m, i) => { E.string(t + 0.35 + i * 0.22, m, 0.2, { soft: true, pan: i * 0.3 - 0.45 }); E.tick(t + 0.35 + i * 0.22, 0.07, { f: 2200 }); }); },
    persona(E, t) { E.stitches(t, 1.7, 46); E.strum(t + 1.6, [50, 57, 62, 66, 69, 74, 78], 0.28, 0.04); E.bell(t + 1.85, 0.05); },
    sweater(E, t) { E.stitches(t, 1.7, 46); E.strum(t + 1.6, [50, 57, 62, 66, 69, 74, 78, 81], 0.3, 0.06); E.bell(t + 2.1, 0.06); },
  };
  const NUMBERED = new Set(['hours', 'loom', 'poms', 'long', 'price', 'spools', 'knots']);
  function scene(E, id, t, needle) { // needle: it passes first, then the slide shows
    if (needle) { E.swish(t, 0.72, 420, 2300, 0.075); for (let i = 0; i < 11; i++) E.tick(t + when.inOut((i + 0.5) / 11) * 0.72, 0.07, { pan: 0.7 - i * 0.13, f: i % 2 ? 3300 : 3900 }); E.clack(t + 0.72, 0.08, { f: 900 }); t += ENTER; }
    if (NUMBERED.has(id)) E.stitches(t, 0.9, 18, 0.07); CUES[id]?.(E, t);
  }

  // ---- on the page: nothing sounds before the first touch, and never while it is out of sight
  let E = null, on = true, seen = true, timer = 0, k = 0, next = 0, last = 0, song, button; const TEMPO = 0.3125;
  const running = () => !!E && on && E.ctx.state === 'running';
  const show = () => { if (!button) return; const v = running(); button.setAttribute('aria-pressed', String(v)); button.title = v ? 'Sound off' : 'Sound on'; };
  const sync = () => { if (!E) return; const play = on && seen && !document.hidden; if (play && E.ctx.state !== 'running') E.ctx.resume().catch(() => {}); else if (!play && E.ctx.state === 'running') E.ctx.suspend().catch(() => {}); };
  const pump = () => { if (!running()) return; const now = E.ctx.currentTime; if (next < now) next = now + 0.05; while (next < now + 0.35) { step(E, k, next, TEMPO, LEVEL[Stage.current?.def.id] ?? 2, song[k % song.length]); k++; next += TEMPO; } };
  function wake() {
    if (!on || E) return sync(); const Ctx = window.AudioContext ?? window.webkitAudioContext; if (!Ctx) return;
    E = engine(new Ctx(), 0.62); E.ctx.onstatechange = show; song = tune(); while (song.length < 64) song = [...song, ...song]; E.music.all.gain.value = 0; E.music.all.gain.linearRampToValueAtTime(0.62, 2.5); timer = setInterval(pump, 90); if (Stage.current?.def.id === 'cover') CUES.cover(E, E.ctx.currentTime + 0.08); sync();
  }
  function start() {
    if (FILM) return; button = document.getElementById('sound'); if (!button) return; try { on = localStorage.getItem('recap-sound') !== 'off'; } catch {}
    const touch = (e) => { if (!e.target.closest?.('#sound') && !document.getElementById('story').hidden) wake(); }; for (const e of ['pointerup', 'keydown', 'click']) addEventListener(e, touch, true);
    button.onclick = () => { if (running()) on = false; else { on = true; wake(); } try { localStorage.setItem('recap-sound', on ? 'on' : 'off'); } catch {} sync(); show(); };
    document.getElementById('story').addEventListener('click', (e) => { if (!running() || !e.target.closest('button') || e.target.closest('#sound')) return; const t = E.ctx.currentTime + 0.01; E.clack(t, 0.09, { f: 980 }); if (e.target.closest('.chips,.poms')) E.stitches(t + 0.04, 0.8, 20, 0.07); });
    document.addEventListener('visibilitychange', sync); new IntersectionObserver((l) => { seen = l.at(-1).isIntersecting; sync(); }, { threshold: 0.05 }).observe(document.getElementById('story')); show();
  }
  const go = (id) => { if (!running()) return; E.scene(); const t = E.ctx.currentTime + 0.015; if (CALM) E.strum(t, [62, 69, 74], 0.16, 0.05); else scene(E, id, t, true); }; // without motion there is nothing to time sounds to
  const touch = (x) => { if (!running() || performance.now() - last < 45) return; last = performance.now(); const i = clamp(Math.floor((x / innerWidth) * SCALE.length), 0, SCALE.length - 1); E.string(E.ctx.currentTime + 0.005, SCALE[i], 0.13, { pan: (x / innerWidth - 0.5) * 1.2 }); }; // run along the yarn and it plays

  // ---- for the video: every slide on its own with the notes that start in it, laid over each other, as 16-bit stereo
  async function film(plan, fps) {
    const rate = 48000, tail = 4.5, total = plan.reduce((a, s) => a + s.frames, 0) / fps, size = Math.round(total * rate), sum = [new Float32Array(size), new Float32Array(size)]; let t = 0; const starts = plan.map((s) => { const a = t; t += s.frames / fps; return a; });
    // The tempo bends a little so the last bar comes home to the first chord just before the end.
    const bars = Math.max(1, Math.round((total - 3.2) / 2.5 / 4) * 4), len = clamp((total - 3.2) / bars / 8, 0.26, 0.38), beats = Math.max(0, Math.min(bars * 8, Math.floor((total - 2) / len))), notes = tune(Math.max(1, beats)), end = beats * len + 0.02;
    const one = async (s, i) => {
      const at = starts[i], secs = s.frames / fps, ctx = new OfflineAudioContext(2, Math.ceil((secs + tail) * rate), rate), X = engine(ctx, 0.8); seed = 1 + i * 1000;
      if (i) scene(X, s.id, 0.001, true); else if (s.id === 'cover') { X.stitches(0.03, 0.65, 16, 0.1, 'out'); CUES.cover(X, 0.62); } else scene(X, s.id, 0.03, false); // the film opens on a half-knitted cover
      if (s.id === 'sampler') for (const [n, b] of [1.9, 3.5].entries()) if (R.phrases.length > n + 1 && b < secs - 0.6) X.stitches(b, 1.2, 34, 0.09); if (s.id === 'map' && secs > 2) X.swish(1.5, secs - 1.6, 300, 1100, 0.045);
      for (let k = Math.max(0, Math.ceil((at - 0.02) / len)); k < beats && k * len + 0.02 < at + secs; k++) step(X, k, k * len + 0.02 - at, len, LEVEL[s.id] ?? 2, notes[k]);
      if (end >= at && end < at + secs) { const e = end - at; X.pad(e, 2.4, [57, 62, 66], 0.034); X.bass(e, 38, 0.26); X.thump(e, 0.27, { to: X.music }); X.string(e, 74, 0.26, { to: X.music }); }
      const b = await ctx.startRendering(), from = Math.round(at * rate); for (const c of [0, 1]) { const d = b.getChannelData(c); for (let j = 0; j < d.length && from + j < size; j++) sum[c][from + j] += d[j]; }
    };
    for (let i = 0; i < plan.length; i += 3) await Promise.all(plan.slice(i, i + 3).map((s, j) => one(s, i + j)));
    let top = 0; for (const d of sum) for (let i = 0; i < size; i++) { d[i] *= Math.min(1, (size - i) / (0.45 * rate)); top = Math.max(top, Math.abs(d[i])); }
    const pcm = new Int16Array(size * 2), k = (0.98 * 32767) / Math.max(1e-6, top); for (let i = 0; i < size; i++) { pcm[i * 2] = sum[0][i] * k; pcm[i * 2 + 1] = sum[1][i] * k; } film.bytes = new Uint8Array(pcm.buffer); return film.bytes.length;
  }
  const part = (from, to) => { let s = ''; const b = film.bytes.subarray(from, to); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  return { start, go, touch, film, part, get state() { return { on, running: running(), step: k, ctx: E?.ctx.state ?? null }; }, CUES, tune };
})();
