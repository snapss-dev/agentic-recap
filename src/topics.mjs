// A map of what the threads were about. TF-IDF over titles and briefs, nearest neighbours by cosine,
// communities by Louvain, then a UMAP-style layout. Seeded, so the same year always draws the same map.
const STOP = new Set(`a about above after again against all also am an and any are aren as at back be because been before being below between both but by can cannot could did do does doing don down during each else etc even every few first for from further get gets getting give given go goes going good got had has have having he her here hers him his how i if in into is isn it its itself just keep know last let like ll look made make makes many may me might mine more most much must my need needs never new next no nor not now of off ok on once one only or other our ours out over own per please put re really s same say see she should show so some still such t take than that the their them then there these they thing things this those through to too two under until up us use used uses using ve very via want was way we well were what when where which while who whole why will with within without won would yes yet you your yours
act agent agents answer answers sub subagent subagents task tasks implementation read reads write writes file files folder path line lines report reports return returns run runs running result results work works working thread threads code repo repository branch worktree users admin desktop dev https http www com png jpg md json src test tests check checks sure anything everything something nothing note notes step steps start started end final list lists full real plan plans true false null exact exactly short long part parts existing current following below above please brief lead owner user claude opus fable sonnet neon helium gemini astra codex gpt xhigh high effort model models prompt prompts output input want never always don don't isn't it's i'm you're`.split(/\s+/));

const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function terms(text) {
  const w = (text.toLowerCase().replace(/https?:\S+/g, ' ').replace(/[a-z]:\\\S+|\/\S+\/\S+/g, ' ').match(/[a-z][a-z0-9'+.-]*[a-z0-9]|[a-z]/g) ?? []).map((x) => x.replace(/'s$/, '').replace(/^[.'-]+|[.'-]+$/g, ''));
  const out = []; let prev = null;
  for (const x of w) { const ok = x.length > 2 && x.length < 24 && !STOP.has(x) && !/^[0-9a-f]{7,}$/.test(x); if (ok) { out.push(x); if (prev) out.push(prev + ' ' + x); } prev = ok ? x : null; }
  return out;
}

export function buildTopics(docs, { seed = 7, k = 12, maxTopics = 16 } = {}) {
  const N = docs.length, rand = rng(seed);
  if (N < 3) return { xy: docs.map((_, i) => [i / Math.max(1, N - 1), 0.5]), topic: docs.map(() => 0), topics: [], lonely: docs.map(() => 0) };

  // ---- vectors. A sentence that shows up in several briefs is boilerplate, not a subject.
  const cut = (t) => (t ?? '').split(/\n+|(?<=[.!?:;])\s+/).map((x) => x.trim()).filter((x) => x.length > 12), norm = (x) => x.toLowerCase().replace(/[^a-z]+/g, ' ').trim().slice(0, 70);
  const often = new Map(); for (const d of docs) for (const x of new Set(cut(d.about).map(norm))) often.set(x, (often.get(x) ?? 0) + 1);
  docs = docs.map((d) => ({ ...d, about: cut(d.about).filter((x) => often.get(norm(x)) < 3).join('. ') }));
  const bags = docs.map((d) => { const m = new Map(); for (const t of terms(d.title)) m.set(t, (m.get(t) ?? 0) + 4); for (const t of terms(d.about ?? '')) m.set(t, (m.get(t) ?? 0) + 1); return m; });
  const df = new Map(); for (const b of bags) for (const t of b.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const lo = N > 400 ? 3 : 2, hi = Math.max(4, N * 0.2);
  const vec = bags.map((b) => { let v = [], n = 0; for (const [t, c] of b) { const d = df.get(t); if (d < lo || d > hi) continue; const w = (1 + Math.log(c)) * Math.log(N / d) * (t.includes(' ') ? 0.8 : 1); v.push([t, w]); } v.sort((x, y) => y[1] - x[1]); v = v.slice(0, 48); for (const [, w] of v) n += w * w; n = Math.sqrt(n) || 1; return v.map(([t, w]) => [t, w / n]); });
  const post = new Map(); vec.forEach((v, i) => { for (const [t, w] of v) { let p = post.get(t); if (!p) post.set(t, (p = [])); p.push([i, w]); } });

  // ---- neighbours
  const near = [], lonely = new Float32Array(N), acc = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const hit = []; for (const [t, w] of vec[i]) for (const [j, x] of post.get(t)) { if (j === i) continue; if (acc[j] === 0) hit.push(j); acc[j] += w * x; }
    const best = hit.map((j) => [j, acc[j]]).sort((a, b) => b[1] - a[1]);
    lonely[i] = best.length ? 1 - (best.find(([j]) => docs[j].family !== docs[i].family)?.[1] ?? 0) : 1;
    near.push(best.slice(0, k)); for (const j of hit) acc[j] = 0;
  }
  const edges = new Map(), key = (a, b) => (a < b ? a * N + b : b * N + a);
  near.forEach((l, i) => { for (const [j, w] of l) if (w > 0.06) { const q = key(i, j); edges.set(q, Math.max(edges.get(q) ?? 0, w)); } });
  const adj = Array.from({ length: N }, () => []); for (const [q, w] of edges) { const a = Math.floor(q / N), b = q % N; adj[a].push([b, w]); adj[b].push([a, w]); }

  // ---- communities (Louvain), then fold small ones into their closest big one
  let comm = louvain(adj, rand);
  const target = Math.max(2, Math.min(maxTopics, Math.round(Math.sqrt(N) / 3)));
  for (;;) {
    const size = new Map(); for (const c of comm) size.set(c, (size.get(c) ?? 0) + 1);
    const small = [...size].filter(([c]) => c !== 'rest').sort((a, b) => a[1] - b[1])[0]; if (size.size <= target || !small) break;
    const pull = new Map(); comm.forEach((c, i) => { if (c === small[0]) for (const [j, w] of adj[i]) if (comm[j] !== c) pull.set(comm[j], (pull.get(comm[j]) ?? 0) + w / Math.sqrt(size.get(comm[j]))); });
    const to = [...pull].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'rest';
    comm = comm.map((c) => (c === small[0] ? to : c));
  }
  const order = [...new Set(comm)].map((c) => [c, comm.filter((x) => x === c).length]).sort((a, b) => (a[0] === 'rest') - (b[0] === 'rest') || b[1] - a[1]).map(([c]) => c), id = new Map(order.map((c, i) => [c, i])), topic = comm.map((c) => id.get(c));

  // ---- names: title words this topic uses and the others do not
  const tf = order.map(() => new Map()), all = new Map(), pretty = new Map();
  docs.forEach((d, i) => { for (const t of new Set(terms(d.title))) { tf[topic[i]].set(t, (tf[topic[i]].get(t) ?? 0) + 1); all.set(t, (all.get(t) ?? 0) + 1); } for (const w of d.title.match(/[A-Za-z][\w'.+-]*/g) ?? []) { const l = w.toLowerCase(); if (/[A-Z]/.test(w.slice(1)) || !pretty.has(l)) pretty.set(l, w); } });
  const topics = order.map((c, i) => {
    const n = topic.filter((x) => x === i).length, picked = [];
    const score = ([t, x]) => (x / n) * Math.log(1 + (x / n) / ((all.get(t) - x + 1) / (N - n + 1))) * (t.includes(' ') ? 1.3 : 1);
    for (const [t] of [...tf[i]].filter(([, x]) => x >= Math.max(2, n * 0.015)).map((e) => [e[0], score(e)]).sort((a, b) => b[1] - a[1])) {
      if (picked.length >= 5) break; if (!picked.some((p) => p.split(' ').some((w) => t.split(' ').includes(w)))) picked.push(t);
    }
    return { id: i, size: n, terms: picked, name: picked.slice(0, 2).map((t) => t.split(' ').map((w) => pretty.get(w) ?? w).join(' ')).join(', ').replace(/^./, (c) => c.toUpperCase()) || 'Odds and ends' };
  });

  // ---- layout: topics first, then every thread inside its own neighbourhood
  const C = order.length, link = Array.from({ length: C }, () => new Float32Array(C)); for (const [q, w] of edges) { const a = topic[Math.floor(q / N)], b = topic[q % N]; if (a !== b) { link[a][b] += w; link[b][a] += w; } }
  const rad = topics.map((t) => Math.sqrt(t.size / N)), cx = topics.map((_, i) => Math.cos(i * 2.4) * Math.sqrt(i + 0.5) * 0.4), cy = topics.map((_, i) => Math.sin(i * 2.4) * Math.sqrt(i + 0.5) * 0.4);
  for (let e = 0; e < 600; e++) { const step = 0.05 * (1 - e / 600); for (let a = 0; a < C; a++) for (let b = a + 1; b < C; b++) { const dx = cx[b] - cx[a], dy = cy[b] - cy[a], d = Math.hypot(dx, dy) || 1e-3, want = (rad[a] + rad[b]) * 1.02, s = link[a][b] / Math.sqrt(topics[a].size * topics[b].size); const f = d < want ? (d - want) * 2 : (d - want) * (0.05 + Math.min(1, s)); const mx = (dx / d) * f * step, my = (dy / d) * f * step; cx[a] += mx; cy[a] += my; cx[b] -= mx; cy[b] -= my; } }
  const X = new Float32Array(N), Y = new Float32Array(N), gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(6.2832 * rand()), S = 14;
  for (let i = 0; i < N; i++) { const t = topic[i]; X[i] = (cx[t] + gauss() * rad[t] * 0.4) * S; Y[i] = (cy[t] + gauss() * rad[t] * 0.4) * S; }
  const E = [...edges].map(([q, w]) => [Math.floor(q / N), q % N, w]), top = Math.max(...E.map((e) => e[2]), 0.01), epochs = N > 8000 ? 120 : 220, A = 1.2, B = 0.9, clip = (v) => (v > 3 ? 3 : v < -3 ? -3 : v);
  for (let e = 0; e < epochs; e++) {
    const lr = 0.7 * (1 - e / epochs);
    for (const [a, b, w] of E) {
      if (rand() > w / top) continue;
      let dx = X[a] - X[b], dy = Y[a] - Y[b], d2 = dx * dx + dy * dy;
      if (d2 > 0) { const g = (-2 * A * B * Math.pow(d2, B - 1)) / (1 + A * Math.pow(d2, B)), gx = clip(g * dx) * lr, gy = clip(g * dy) * lr; X[a] += gx; Y[a] += gy; X[b] -= gx; Y[b] -= gy; }
      for (let n = 0; n < 4; n++) { const c = (rand() * N) | 0; if (c === a) continue; dx = X[a] - X[c]; dy = Y[a] - Y[c]; d2 = dx * dx + dy * dy; const g = (2 * B) / ((0.001 + d2) * (1 + A * Math.pow(d2, B))); X[a] += clip(g * dx) * lr; Y[a] += clip(g * dy) * lr; }
    }
    if (e < epochs * 0.8) for (let i = 0; i < N; i++) { const t = topic[i]; X[i] += (cx[t] * S - X[i]) * 0.012; Y[i] += (cy[t] * S - Y[i]) * 0.012; }
  }

  // ---- fit to a unit square, trimming the few that flew off
  const fit = (V) => { const s = [...V].sort((a, b) => a - b), a = s[Math.floor(N * 0.005)], b = s[Math.floor(N * 0.995)]; return [a, b]; };
  const [x0, x1] = fit(X), [y0, y1] = fit(Y), size = Math.max(x1 - x0, y1 - y0) || 1, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, squash = (v) => (Math.abs(v) <= 0.5 ? v : Math.sign(v) * (0.5 + Math.min(0.04, (Math.abs(v) - 0.5) * 0.2)));
  const xy = Array.from({ length: N }, (_, i) => [0.5 + squash((X[i] - mx) / size) * 0.92, 0.5 + squash((Y[i] - my) / size) * 0.92]);
  topics.forEach((t) => { const own = xy.filter((_, i) => topic[i] === t.id), mid = (a) => a.sort((p, q) => p - q)[a.length >> 1]; t.x = mid(own.map((p) => p[0])); t.y = mid(own.map((p) => p[1])); });
  return { xy, topic, topics, lonely: Array.from(lonely) };
}

function louvain(adj0, rand) {
  let adj = adj0, member = adj.map((_, i) => i);
  for (let level = 0; level < 6; level++) {
    const n = adj.length, comm = adj.map((_, i) => i), deg = adj.map((l) => l.reduce((a, [, w]) => a + w, 0)), tot = [...deg], m2 = deg.reduce((a, b) => a + b, 0) || 1;
    let moved = false;
    for (let pass = 0; pass < 12; pass++) {
      let any = 0; const seq = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [seq[i], seq[j]] = [seq[j], seq[i]]; }
      for (const i of seq) {
        const w = new Map(); for (const [j, x] of adj[i]) if (j !== i) w.set(comm[j], (w.get(comm[j]) ?? 0) + x);
        const c = comm[i]; tot[c] -= deg[i]; let best = c, gain = (w.get(c) ?? 0) - (deg[i] * tot[c]) / m2;
        for (const [d, x] of w) { const g = x - (deg[i] * tot[d]) / m2; if (g > gain + 1e-9) { gain = g; best = d; } }
        tot[best] += deg[i]; if (best !== c) { comm[i] = best; any++; moved = true; }
      }
      if (!any) break;
    }
    const ids = new Map(); for (const c of comm) if (!ids.has(c)) ids.set(c, ids.size);
    member = member.map((c) => ids.get(comm[c]));
    if (!moved || ids.size === n) break;
    const next = Array.from({ length: ids.size }, () => new Map());
    adj.forEach((l, i) => { const a = ids.get(comm[i]); for (const [j, w] of l) { const b = ids.get(comm[j]); next[a].set(b, (next[a].get(b) ?? 0) + w); } });
    adj = next.map((x) => [...x]);
  }
  return member;
}
