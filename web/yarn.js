// Shared helpers: data access, number formats, easing, the tooltip, and yarn drawn on a 2D canvas.
const R = JSON.parse(document.getElementById('data').textContent), T = R.T, N = T.at.length;
const MODEL = ['#cc9014', '#1e9cf0', '#f1424e', '#967dfa', '#c4207e', '#f17411', '#24b1b8', '#8a90ab'];
const DYED = ['#f5b124', '#38adf9', '#ff5663', '#ab95ff', '#e23a98', '#ff8a2b', '#33c8cf', '#a3a9c2']; // same yarn before the light hits it
const slotOf = (m) => (m < 0 ? 7 : Math.min(7, m)), slotName = (s) => (s < 7 ? R.models[s]?.name : R.models.length > 8 ? 'Other' : R.models[7]?.name ?? 'Other');
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches || /[?&]still/.test(location.search); const FILM = !!window.__film, asks = (t) => (FILM ? '' : ' ' + t), DPR = Math.min(FILM ? 3 : 2, devicePixelRatio || 1); if (FILM) document.documentElement.classList.add('film'); const FRAMED = document.documentElement.classList.contains('framed'), setHash = (h) => { try { history.replaceState(null, '', h); } catch {} }; if (CALM) document.documentElement.classList.add('calm');

const W = (() => { let a = 0; return R.W.da.map((d, i) => ({ a: (a += d), b: a + R.W.d[i], t: R.W.t[i], m: R.W.m[i], s: R.W.s[i] })); })();
const kidsOf = (() => { const k = Array.from({ length: N }, () => []); T.p.forEach((p, i) => p >= 0 && k[p].push(i)); return k; })();

const int = (n) => Math.round(n).toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${int(n)} ${n === 1 ? one : many}`;
const usd = (c) => (c === 0 ? '$0' : c < 1000 ? '$' + (c / 100).toFixed(2) : '$' + int(c / 100));
const span = (s) => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 36000 ? `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m` : s < 360000 ? `${(s / 3600).toFixed(1)}h` : `${int(s / 3600)}h`);
const short = (n) => (n >= 1e9 ? (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : int(n));
const pct = (x) => (x > 0 && x < 0.01 ? '<1%' : Math.round(x * 100) + '%');
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-US', { timeZone: R.tz, ...o }); return (s) => f.format((R.t0 + s) * 1000); };
const day = fmt({ month: 'short', day: 'numeric' }), time = fmt({ hour: 'numeric', minute: '2-digit' }), weekday = fmt({ weekday: 'long' }), moment = (s) => `${day(s)}, ${time(s)}`;
const clockHour = (h) => (h % 12 || 12) + (h % 24 < 12 ? ' AM' : ' PM');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
const ease = { out: (t) => 1 - (1 - t) ** 3, inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), back: (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2, line: (t) => t };
const hash = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const sumOf = (a, f = (x) => x) => a.reduce((n, x, i) => n + f(x, i), 0);

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v); }
  n.append(...kids.flat().filter((x) => x != null && x !== false)); return n;
}
const tipBox = document.getElementById('tip');
function tip(x, y, rows) { // [value, title, ...small]
  if (!rows) { tipBox.hidden = true; return; }
  tipBox.replaceChildren(el('b', { text: rows[0] }), ...(rows[1] ? [el('span', { text: rows[1] })] : []), ...rows.slice(2).filter(Boolean).map((t) => el('small', { text: t }))); tipBox.hidden = false;
  const w = tipBox.offsetWidth, h = tipBox.offsetHeight; let X = x + 18, Y = y + 18; if (X + w > innerWidth - 8) X = x - w - 14; if (Y + h > innerHeight - 8) Y = y - h - 14; tipBox.style.transform = `translate(${clamp(X, 8, innerWidth - w - 8)}px,${clamp(Y, 8, innerHeight - h - 8)}px)`;
}
const threadTip = (i, lead) => [lead ?? span(T.ms[i]), T.title[i], [slotName(slotOf(T.m[i])) , T.cost[i] ? usd(T.cost[i]) : null, day(T.at[i])].filter(Boolean).join(', ')];

// ---- yarn on a flat canvas ------------------------------------------------
const mixHex = (h, to, k) => '#' + [1, 3, 5].map((i) => Math.round(lerp(parseInt(h.slice(i, i + 2), 16), parseInt(to.slice(i, i + 2), 16), k)).toString(16).padStart(2, '0')).join('');
const dark = (h, k = 0.35) => mixHex(h, '#0a0a1a', k), pale = (h, k = 0.3) => mixHex(h, '#ffffff', k);
function fit(canvas, w, h) { const d = DPR; if (w == null) { const r = canvas.getBoundingClientRect(); w = r.width; h = r.height; } canvas.width = Math.max(1, Math.round(w * d)); canvas.height = Math.max(1, Math.round(h * d)); const x = canvas.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.W = w; x.H = h; return x; }
function path(x, p) { x.beginPath(); x.moveTo(p[0][0], p[0][1]); if (p.length === 2) x.lineTo(p[1][0], p[1][1]); else { for (let i = 1; i < p.length - 1; i++) x.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2); x.lineTo(...p.at(-1)); } }
function yarn(x, pts, w, color, { shadow = true, ply = true, cap = 'round' } = {}) {
  x.lineCap = cap; x.lineJoin = 'round';
  if (shadow) { x.save(); x.translate(w * 0.12 + 0.6, w * 0.22 + 0.9); path(x, pts); x.strokeStyle = '#0000004d'; x.lineWidth = w + 1; x.stroke(); x.restore(); }
  path(x, pts); x.strokeStyle = dark(color, 0.36); x.lineWidth = w; x.stroke();
  x.save(); x.translate(-w * 0.05, -w * 0.09); path(x, pts); x.strokeStyle = color; x.lineWidth = w * 0.72; x.stroke(); x.restore();
  if (w < 5 || !ply) { x.save(); x.translate(-w * 0.1, -w * 0.18); path(x, pts); x.strokeStyle = pale(color, 0.25); x.lineWidth = w * 0.26; x.stroke(); x.restore(); return; }
  // twist: short slanted strokes along the way
  const step = w * 0.46; let acc = 0; x.lineCap = 'round'; const A = [], P = [];
  const seg = pts.length === 2 ? pts : Array.from({ length: Math.max(8, pts.length * 6) + 1 }, (_, i) => curve(pts, i / Math.max(8, pts.length * 6)));
  for (let i = 1; i < seg.length; i++) { const [ax, ay] = seg[i - 1], [bx, by] = seg[i], L = Math.hypot(bx - ax, by - ay); if (!L) continue; const ux = (bx - ax) / L, uy = (by - ay) / L; let s = step - acc; for (; s <= L; s += step) { const cx = ax + ux * s, cy = ay + uy * s, k = w * 0.4, sx = ux * k * 0.62, sy = uy * k * 0.62; A.push([cx - uy * -k - sx, cy - ux * k - sy, cx + uy * -k + sx, cy + ux * k + sy]); } acc = L - (s - step); }
  const lines = (off, col, lw) => { x.beginPath(); for (const [a, b, c, e] of A) { x.moveTo(a + off, b); x.lineTo(c + off, e); } x.strokeStyle = col; x.lineWidth = lw; x.stroke(); };
  lines(0, dark(color, 0.52) + 'a8', w * 0.085); lines(w * 0.13, pale(color, 0.42) + '80', w * 0.075);
}
function curve(p, t) { const n = p.length - 1, f = clamp(t * n, 0, n - 1e-6), i = Math.floor(f), u = f - i, a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)]; return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3)); }
function fray(x, X, Y, w, color, dir = 0) { for (let i = 0; i < 9; i++) { const a = dir + (hash(i + X) - 0.5) * 1.5, L = w * (0.9 + hash(i * 3 + Y) * 1.3), y = Y + (i / 8 - 0.5) * w * 0.8; x.beginPath(); x.moveTo(X, y); x.quadraticCurveTo(X + Math.cos(dir) * L * 0.6, y, X + Math.cos(a) * L, y + Math.sin(a) * L); x.strokeStyle = i % 2 ? color : dark(color, 0.25); x.lineWidth = Math.max(1, w * 0.085); x.lineCap = 'round'; x.stroke(); } }
