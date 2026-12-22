// Packs the analysis into the one object the page reads, and applies story.json (names, lines, things to keep private).
import { clock } from './analyze.mjs';
import { buildTopics } from './topics.mjs';
import { words, safe, quote } from './words.mjs';
import { persona } from './persona.mjs';
import { modelName } from './models.mjs';
import { APPS } from './sources/index.mjs';

const COLORS = 7; // models beyond this many share the grey yarn
const cents = (x) => Math.round(x * 100), sec = (x) => Math.round(x / 1000);

export function buildRecap(raw, A, { tz, since, until, now, story = {}, share = false, ratesAsOf, demo = false, version = 2 }) {
  const { T, W, D, totals: q } = A, at = clock(tz), t0 = Math.floor(q.first / 1000), rel = (t) => (Number.isFinite(t) ? sec(t) - t0 : null);
  const hide = (story.hide ?? []).map((h) => new RegExp(h, 'i')), hidden = (s) => hide.some((r) => r.test(s)), secret = (t) => { for (let i = t, n = 0; i && n < 60; i = T[i.parent], n++) if (hidden(i.title)) return true; return false; }, title = (t) => (share ? `${t.sub ? 'A subagent' : 'A thread'} from ${new Date(t.createdAt).toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: 'numeric' })}` : secret(t) ? 'Private' : t.title.slice(0, 140)); // hiding a thread hides all it started
  const mi = new Map(A.models.map((m, i) => [m.key, i])), project = new Map(A.projects.map((p, i) => [p.id, i])), ai = new Map(A.apps.map((a, i) => [a.id, i]));

  // ---- the map of subjects
  const about = new Map(); for (const s of raw.subagents) if (s.childId && !about.has(s.childId)) about.set(s.childId, s.about); for (const m of raw.messages.mine) if (!about.has(m.threadId)) about.set(m.threadId, m.text.slice(0, 900));
  const map = buildTopics(T.map((t) => ({ title: t.title, about: about.get(t.id) ?? '', family: t.root })));
  const named = Object.entries(story.topics ?? {}), topics = map.topics.map((o) => ({ ...o, ms: 0, auto: o.name })); T.forEach((t, i) => { const o = topics[map.topic[i]]; if (o) o.ms += t.ms; });
  for (const [anchor, name] of named) { const i = T.findIndex((t) => t.title === anchor); if (i >= 0) { const o = topics[map.topic[i]]; if (o) { o.name = name ?? ''; o.set = true; } } }
  const R = T.map((t) => 0.0014 + Math.sqrt(t.ms / 36e5) * 0.0011), xy = spread(map.xy, R);
  topics.forEach((o) => { const own = xy.filter((_, i) => map.topic[i] === o.id), mid = (k) => own.map((p) => p[k]).sort((a, b) => a - b)[own.length >> 1]; if (own.length) { o.x = mid(0); o.y = mid(1); } });

  // ---- hours by day, and local midnights
  const dayAt = D.map(({ d }) => { let t = Date.parse(d + 'T00:00:00Z') - 14 * 36e5; while (at(t).day < d) t += 9e5; return t; }), dayIdx = new Map(D.map((d, i) => [d.d, i]));
  const grid = D.map(() => Array(24).fill(0)); for (const w of W) for (const [a, b] of w.parts) for (let t = a; t < b;) { const next = Math.min(b, (Math.floor(t / 9e5) + 1) * 9e5), c = at(t), i = dayIdx.get(c.day); if (i != null) grid[i][c.hour] += next - t; t = next; }
  const slot = (key) => Math.min(COLORS, mi.get(key) ?? COLORS), knots = D.map(() => ({ limits: 0, failed: 0, other: 0 }));
  for (const e of raw.errors ?? []) { const i = dayIdx.get(at(e.at ?? 0).day); if (i != null) knots[i][/limit|quota/i.test(e.kind ?? '') ? 'limits' : 'other']++; }
  for (const w of W) if (w.status === 'failed') { const i = dayIdx.get(at(w.b).day); if (i != null) knots[i].failed++; }

  // ---- lists
  const own = W.filter((w) => w.run), row = (w) => ({ t: w.t, a: rel(w.a), ms: sec(w.ms), wall: sec(w.wall), s: w.status, m: slot(w.m.key), cost: cents(A.runCost.get(w.run) ?? 0), steps: raw.activity?.[w.run]?.steps ?? null });
  const longest = [...own].sort((a, b) => b.ms - a.ms), uniq = (list, n) => { const s = new Set(), out = []; for (const w of list) { if (s.has(w.t)) continue; s.add(w.t); out.push(row(w)); if (out.length >= n) break; } return out; };
  const families = T.filter((t) => t.parent == null && t.fam > 1).sort((a, b) => b.fam - a.fam).slice(0, 12).map((t) => ({ t: t.i, n: t.fam - 1, direct: t.kids.length, ms: t.famMs, cost: cents(t.famCost) }));
  const say = words(raw.messages.mine.filter((m) => m.at >= since && m.at < until)), okText = (t) => /\p{L}{2}/u.test(t) && !share && safe(t) && !hidden(t) && t.length <= 180;
  const phrases = share ? [] : (story.phrases ? story.phrases.map((p) => (typeof p === 'string' ? { text: p, n: countOf(raw.messages.mine, p) } : p)) : say.phrases).filter((p) => !hidden(p.text));
  const dedupe = new Set(), few = A.asked.filter((a) => a.words <= 6 && a.ms > 6e5 && okText(quote(a.text))).sort((a, b) => b.ms / b.words - a.ms / a.words).filter((a) => { const k = a.text.toLowerCase().replace(/\W+/g, ' ').trim(); if (dedupe.has(k)) return false; dedupe.add(k); return true; }).slice(0, 24);
  const picked = share ? [] : story.asks ? story.asks.map((q) => A.asked.filter((a) => quote(a.text) === q).sort((a, b) => b.ms - a.ms)[0]).filter(Boolean) : few.slice(0, 7);
  const lone = T.map((t, i) => [map.lonely[i], t]).filter(([l, t]) => !t.sub && t.by === 'user' && t.messages > 0 && t.title.length > 6 && !secret(t) && l > 0.5).sort((a, b) => b[0] - a[0]).map(([, t]) => t.i);
  const odd = share ? [] : story.odd ? story.odd.map((x) => T.findIndex((t) => t.title === x)).filter((i) => i >= 0) : lone.slice(0, 8);
  const p = { ...persona(A, families), ...(share ? {} : story.persona ?? {}) };
  const programs = Object.entries(raw.commands?.commands ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 14);

  const out = {
    v: 1, name: share ? null : story.name ?? null, year: at(Math.min(q.last, until - 1)).day.slice(0, 4), tz, t0, made: now, from: D[0]?.d, to: D.at(-1)?.d, share, demo, source: version, ratesAsOf,
    lines: share ? {} : story.lines ?? {}, skip: story.skip ?? [], film: story.film ?? null, persona: p,
    totals: { ...q, first: rel(q.first), last: rel(q.last), peakAt: rel(q.peakAt), longestLit: q.longestLit?.map(rel) ?? null, lorenz: undefined, sinceInstall: undefined },
    nap: A.nap && { a: rel(A.nap.a), b: rel(A.nap.b), ms: A.nap.ms, done: A.nap.done },
    models: A.models.map((m) => ({ name: m.name, vendor: m.vendor, ms: m.ms, cost: m.cost, tokens: m.tokens, output: m.output, runs: m.runs, root: m.asRoot, sub: m.asSub, first: rel(m.first), last: rel(m.last) })),
    projects: A.projects.map((x, i) => ({ title: share ? `Project ${i + 1}` : hidden(x.title) ? 'Private' : x.title, ms: x.ms, cost: x.cost, threads: x.threads, roots: x.roots, messages: x.messages, first: rel(x.first), last: rel(x.last) })),
    apps: A.apps.map((a) => ({ name: APPS[a.id] ?? a.id, ms: a.ms, cost: a.cost, threads: a.threads, yours: a.yours, messages: a.messages, tokens: a.tokens, only: a.only, first: rel(a.first), last: rel(a.last) })),
    topics: topics.map((o) => ({ name: share ? '' : hidden(o.name) ? '' : o.name, set: !!o.set, n: o.size, ms: o.ms, x: +o.x.toFixed(4), y: +o.y.toFixed(4) })),
    T: { title: T.map(title), at: T.map((t) => rel(t.createdAt)), ms: T.map((t) => sec(t.ms)), cost: T.map((t) => cents(t.cost)), tok: T.map((t) => Math.round(t.tokens / 1000)), out: T.map((t) => Math.round(t.out / 1000)), p: T.map((t) => t.parent ?? -1), r: T.map((t) => t.root), j: T.map((t) => project.get(t.project) ?? 0), a: T.map((t) => ai.get(t.app)), m: T.map((t) => mi.get(modelName(t.model).key) ?? -1), sub: T.map((t) => +t.sub), you: T.map((t) => +(t.by === 'user' && !t.sub)), flow: T.map((t) => +!!t.flow), runs: T.map((t) => t.runs), msg: T.map((t) => t.messages), fails: T.map((t) => t.fails), items: T.map((t) => t.items), fam: T.map((t) => t.fam), famMs: T.map((t) => sec(t.famMs)), famCost: T.map((t) => cents(t.famCost)), x: xy.map((v) => +v[0].toFixed(4)), y: xy.map((v) => +v[1].toFixed(4)), k: [...map.topic] },
    W: (() => { let last = 0; const o = { da: [], d: [], t: [], m: [], s: [] }; for (const w of W) { const a = rel(w.a); o.da.push(a - last); last = a; o.d.push(sec(w.parts.at(-1)[1] - w.a)); o.t.push(w.t); o.m.push(slot(w.m.key)); o.s.push(w.status === 'failed' ? 1 : w.status === 'running' ? 2 : 0); } return o; })(),
    D: D.map((d, i) => ({ d: d.d, at: rel(dayAt[i]), threads: d.threads, roots: d.roots, msg: d.messages, words: d.words, ms: sec(d.ms), cost: cents(d.cost), peak: d.peak, m: Object.entries(d.models).reduce((a, [k, v]) => { a[slot(k)] += sec(v); return a; }, Array(COLORS + 1).fill(0)), h: grid[i].map((x) => Math.round(x / 6e4)), k: [knots[i].limits, knots[i].failed, knots[i].other], a: A.apps.map((a) => [d.apps[a.id]?.msg ?? 0, Math.round((d.apps[a.id]?.ms ?? 0) / 6e4)]) })),
    hours: { you: A.hours.you, agents: A.hours.agents.map((x) => Math.round(x / 6e4)), youWeek: A.hours.youWeek, agentsWeek: A.hours.agentsWeek.map((r) => r.map((x) => Math.round(x / 6e4))) },
    families: families.map((f) => ({ ...f, ms: sec(f.ms) })), longest: { all: uniq(longest, 12), own: uniq(longest.filter((w) => !T[w.t].sub), 12) }, topRuns: uniq([...own].sort((a, b) => (A.runCost.get(b.run) ?? 0) - (A.runCost.get(a.run) ?? 0)), 12),
    asked: { w: A.asked.map((a) => a.words), ms: A.asked.map((a) => sec(a.ms)), n: A.asked.map((a) => a.subs), at: A.asked.map((a) => rel(a.at)) }, picks: picked.map((a) => ({ i: A.asked.indexOf(a), text: quote(a.text), w: a.words, ms: sec(a.ms), n: a.subs, at: rel(a.at) })),
    phrases, manners: say.manners, lower: say.lower, odd, survival: A.survival, programs: share ? [] : programs, tools: share ? [] : Object.entries(raw.commands?.tools ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 10),
  };
  return { recap: out, digest: digest(out, A, { few, lone, say, topics, map, share }) };
}

const countOf = (mine, p) => { const x = p.toLowerCase(); return mine.filter((m) => m.text.toLowerCase().includes(x)).length; };

// Push overlapping knots apart so every thread can be seen and touched.
function spread(xy, R) {
  const N = xy.length, P = xy.map((p) => [...p]), cell = 0.012, big = Math.max(...R);
  for (let pass = 0; pass < 14; pass++) {
    const g = new Map(), id = (x, y) => Math.floor(x / cell) * 4096 + Math.floor(y / cell); P.forEach((p, i) => { const k = id(p[0], p[1]); (g.get(k) ?? g.set(k, []).get(k)).push(i); });
    for (let i = 0; i < N; i++) { const reach = Math.ceil((R[i] + (R[i] > cell ? big : cell)) / cell), cx = Math.floor(P[i][0] / cell), cy = Math.floor(P[i][1] / cell);
      for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (const j of g.get((cx + a) * 4096 + cy + b) ?? []) { if (j === i) continue; let dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1], d = Math.hypot(dx, dy), want = (R[i] + R[j]) * 1.08; if (d >= want) continue; if (d < 1e-6) { dx = Math.cos(i * 2.4 + j); dy = Math.sin(i * 2.4 + j); d = 1; } const push = (want - Math.min(d, want)) * 0.5, wi = R[j] ** 2 / (R[i] ** 2 + R[j] ** 2); P[i][0] -= (dx / d) * push * 2 * wi * 0.7; P[i][1] -= (dy / d) * push * 2 * wi * 0.7; P[j][0] += (dx / d) * push * 2 * (1 - wi) * 0.7; P[j][1] += (dy / d) * push * 2 * (1 - wi) * 0.7; } }
  }
  const lo = [0, 1].map((k) => Math.min(...P.map((p, i) => p[k] - R[i]))), hi = [0, 1].map((k) => Math.max(...P.map((p, i) => p[k] + R[i]))), s = Math.max(hi[0] - lo[0], hi[1] - lo[1]) || 1;
  return P.map((p) => [0.5 + (p[0] - (lo[0] + hi[0]) / 2) / s, 0.5 + (p[1] - (lo[1] + hi[1]) / 2) / s]);
}

// A plain-text fact sheet: what an agent reads before it writes story.json.
function digest(o, A, { few, lone, say, topics, map }) {
  const { T } = A, q = A.totals, h = (ms) => (ms / 36e5).toFixed(1) + 'h', $ = (x) => '$' + Math.round(x).toLocaleString('en-US'), when = (t) => new Date((o.t0 + t) * 1000).toLocaleString('en-US', { timeZone: o.tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), L = [], list = (name, rows) => L.push('', `## ${name}`, ...rows.map((r) => '- ' + r));
  L.push(`# Facts for ${o.year} (${o.from} to ${o.to}, ${o.tz})`, '', 'Private: titles, quotes and costs. Do not paste this anywhere public.', '');
  L.push(`threads ${q.threads} (${q.yours} started by the person, ${q.subagents} subagents) · agent-hours ${h(q.ms)} · at least one agent running ${h(q.busy)} · messages ${q.messages} (${q.words} words) · list price ${$(q.money.total)}, without caching ${$(q.money.uncached)}`, `peak ${q.peak} at once, ${when(o.totals.peakAt)} · active days ${q.activeDays} · best streak ${q.streak} days · longest stretch with an agent running ${q.longestLit ? h(q.longestLit[1] - q.longestLit[0]) + ' from ' + when(o.totals.longestLit[0]) : 'none'}`, `persona ${o.persona.name} ${JSON.stringify(o.persona.scores)}`);
  if (o.nap) L.push(`best nap ${when(o.nap.a)} to ${when(o.nap.b)}: ${h(o.nap.ms)} of agent work, ${o.nap.done} runs finished`);
  if (A.apps.length > 1) list('Apps', A.apps.map((a) => `${APPS[a.id] ?? a.id}: ${h(a.ms)}, ${a.threads} threads (${a.yours} started by the person), ${a.messages} messages, ${$(a.cost)}, ${when(sec(a.first) - o.t0)} to ${when(sec(a.last) - o.t0)}${a.only ? `; ${a.only} threads have only messages or a title left` : ''}`)); list('Models', A.models.slice(0, 12).map((m) => `${m.name}: ${h(m.ms)}, ${$(m.cost)}`)); list('Projects', A.projects.slice(0, 12).map((p) => `${p.title}: ${h(p.ms)}, ${p.threads} threads, ${$(p.cost)}`));
  list('Most subagents', o.families.map((f) => `${T[f.t].title}: ${f.n} (${h(f.ms * 1000)}, ${$(f.cost / 100)})`)); list('Longest runs', o.longest.all.map((w) => `${T[w.t].title}: ${h(w.ms * 1000)}, ${w.s}, ${when(w.a)}`)); list('Costliest threads by themselves', [...T].sort((a, b) => b.cost - a.cost).slice(0, 12).map((t) => `${t.title}: ${$(t.cost)}${t.sub ? ' (subagent)' : ''}`));
  list('Topics on the map. Rename with "topics": {"<anchor title>": "Name"}; null hides a label', topics.map((t) => { const own = T.map((x, i) => i).filter((i) => map.topic[i] === t.id).sort((a, b) => T[b].ms - T[a].ms); return `${t.size} threads, ${h(t.ms)}, now "${t.name}". Words: ${t.terms.join(', ')}. Anchors: ${own.slice(0, 5).map((i) => JSON.stringify(T[i].title)).join(' | ')}`; }));
  list('Odd ones out, candidates for "odd"', lone.slice(0, 40).map((i) => T[i].title)); list('Phrases, candidates for "phrases"', say.phrases.map((p) => `${p.text} ×${p.n}`)); list('Shouted', say.shout); list('Few words, much work, candidates for "asks"', few.map((a) => `${JSON.stringify(quote(a.text))} (${a.words} words): ${h(a.ms)}, ${a.subs} subagents, ${when(sec(a.at) - o.t0)}`)); list('Errors', Object.entries(q.errors).map(([k, v]) => `${k}: ${v}`)); list('Shell programs (sampled)', o.programs.map(([k, v]) => `${k} ${v}`));
  return L.join('\n') + '\n';
}
