// Turns the raw rows into the facts the recap is built from. Pure: no files, no clock, no network.
import { modelName } from './models.mjs';
import { price } from './pricing.mjs';
import { sum, asc, quantile, gini, topShare, lorenz, correlate, sweep } from './stats.mjs';

const HOUR = 36e5, DAY = 864e5;

export function clock(tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const memo = new Map(), WD = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  // Offsets only change on quarter hours, so one lookup serves every moment inside it.
  return (t) => {
    const q = Math.floor(t / 9e5); let r = memo.get(q);
    if (!r) { const p = Object.fromEntries(f.formatToParts(q * 9e5).map((x) => [x.type, x.value])); memo.set(q, (r = { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24, minute: +p.minute, wd: WD[p.weekday] })); }
    return r;
  };
}

const wordsOf = (t) => t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}/]/u.test(w)).length;

export function analyze(raw, { usage, native, rate, tz, since, until, now }) {
  const at = clock(tz), inside = (t) => t != null && t >= since && t < until;
  const byId = new Map(raw.threads.map((t) => [t.id, t]));

  // ---- threads and families ------------------------------------------------
  const threads = raw.threads.filter((t) => inside(t.createdAt) && !(t.title === 'Deleted thread')).sort((a, b) => a.createdAt - b.createdAt);
  const index = new Map(threads.map((t, i) => [t.id, i]));
  const parentOf = new Map();
  for (const s of raw.subagents) if (s.childId && index.has(s.childId) && index.has(s.threadId) && !parentOf.has(s.childId)) parentOf.set(s.childId, s.threadId);
  const T = threads.map((t, i) => {
    const p = parentOf.get(t.id) ?? (t.relation === 'subagent' && index.has(t.parentId) ? t.parentId : null);
    return { i, id: t.id, title: (t.title ?? '').replace(/\s+/g, ' ').trim() || 'Untitled', project: t.projectId, createdAt: t.createdAt, by: t.createdBy, sub: t.relation === 'subagent', native: false,
      parent: p != null ? index.get(p) : null, model: t.model, effort: t.effort, runs: 0, ms: 0, cost: 0, priced: false, missing: 0, out: 0, tokens: 0, first: Infinity, last: -Infinity, kids: [], fails: 0, messages: 0, items: 0, app: t.app ?? 't3', only: t.only ?? null };
  });
  for (const t of T) if (t.parent != null && t.parent !== t.i) T[t.parent].kids.push(t.i); else t.parent = null;

  // ---- money ---------------------------------------------------------------
  const tokens = { fresh: 0, cached: 0, write: 0, output: 0, reasoning: 0 }, money = { total: 0, input: 0, read: 0, write: 0, output: 0, uncached: 0 };
  const M = new Map(), unpriced = new Map();
  const model = (id) => { const n = modelName(id); let m = M.get(n.key); if (!m) M.set(n.key, (m = { ...n, runs: 0, ms: 0, cost: 0, tokens: 0, output: 0, asRoot: 0, asSub: 0, first: Infinity, last: -Infinity })); return m; };
  const runById = new Map(raw.runs.map((r) => [r.id, r])), runCost = new Map(), dayMoney = new Map();
  const charge = (t, id, u, when) => {
    const m = model(id), p = price(rate(id), u), n = u.fresh + u.cached + u.write + u.output;
    tokens.fresh += u.fresh; tokens.cached += u.cached; tokens.write += u.write; tokens.output += u.output; tokens.reasoning += u.reasoning ?? 0;
    m.tokens += n; m.output += u.output;
    if (t) { t.tokens += n; t.out += u.output; }
    if (!p) { unpriced.set(m.name, (unpriced.get(m.name) ?? 0) + n); if (t) t.missing++; return 0; }
    for (const k in money) money[k] += p[k];
    m.cost += p.total;
    if (t) { t.cost += p.total; t.priced = true; }
    if (when) { const d = at(when).day; dayMoney.set(d, (dayMoney.get(d) ?? 0) + p.total); }
    return p.total;
  };
  let turnsWithUsage = 0, turnsWithout = 0; const covered = new Set();
  for (const u of raw.turns) {
    const when = u.startedAt ?? u.completedAt; if (!inside(when)) continue;
    const t = T[index.get(u.threadId)], run = runById.get(u.runId);
    if (u.input == null) { if (u.status !== 'running' && u.status !== 'cancelled') { turnsWithout++; if (t) t.missing++; } continue; }
    turnsWithUsage++; covered.add(u.providerThreadId);
    const id = (u.models?.length === 1 ? u.models[0] : null) ?? run?.model ?? u.models?.[0] ?? t?.model;
    // A main Claude agent keeps its prompt cache for an hour, a subagent for five minutes.
    const c = charge(t, id, { fresh: Math.max(0, u.input - u.cached - u.cacheWrite), cached: u.cached, write: u.cacheWrite, output: u.output, reasoning: u.reasoning, calls: u.calls, write1hShare: u.write1h != null ? (u.cacheWrite ? u.write1h / u.cacheWrite : 0) : /claude/i.test(id ?? '') && !(t?.sub && t.relation === 'native') ? 1 : 0 }, when);
    if (run) runCost.set(run.id, (runCost.get(run.id) ?? 0) + c);
  }
  // Older versions of T3 Code did not store tokens: fall back to the transcript totals of that session.
  let fromTranscripts = 0;
  for (const p of raw.providerThreads) {
    const t = T[index.get(p.threadId)]; if (!t || t.priced || covered.has(p.id)) continue;
    const s = usage?.sessions.get(p.nativeId) ?? usage?.conversations.get(p.nativeId); if (!s || !inside(s.t0)) continue;
    for (const [id, x] of Object.entries(s.models)) charge(t, id, { ...x, write1hShare: x.write ? x.write1h / x.write : 0, calls: x.calls }, s.t0);
    t.missing = 0; fromTranscripts++;
  }
  // Some apps keep only a total per thread. It counts as tokens, but cannot be priced: cached and fresh ones differ ten times over.
  let unsplit = 0; for (const r of raw.threads) { const t = r.tokensOnly ? T[index.get(r.id)] : null; if (t && !t.tokens) { t.tokens = r.tokensOnly; t.missing++; unsplit += r.tokensOnly; model(t.model).tokens += r.tokensOnly; } }

  // ---- work: every stretch of time an agent was running ----------------------
  const W = [];
  for (const r of raw.runs) {
    if (!inside(r.startedAt) || r.status === 'cancelled' || r.status === 'queued') continue;
    const t = T[index.get(r.threadId)]; if (!t) continue;
    const end = r.completedAt ?? (r.status === 'running' ? now : null); if (!end || end <= r.startedAt) continue;
    const checked = raw.activity?.[r.id], parts = checked?.parts ?? [[r.startedAt, end]], ms = sum(parts.map(([a, b]) => b - a));
    const m = model(r.model ?? t.model);
    m.runs++; m.ms += ms; m[t.sub ? 'asSub' : 'asRoot'] += ms; m.first = Math.min(m.first, r.startedAt); m.last = Math.max(m.last, end);
    t.runs++; t.ms += ms; t.first = Math.min(t.first, r.startedAt); t.last = Math.max(t.last, end); if (r.status === 'failed') t.fails++;
    W.push({ a: r.startedAt, b: end, parts, ms, t: t.i, m, status: r.status, run: r.id, message: r.messageId, wall: end - r.startedAt, effort: r.effort });
  }
  // Provider-native subagents have no runs of their own.
  const S = [];
  let nativeKnown = 0, nativeAll = 0;
  for (const s of raw.subagents) {
    if (!inside(s.startedAt)) continue;
    const t = T[index.get(s.childId)], use = native?.get(s.id), flow = s.origin === 'provider_native' && /^w[0-9a-z]{6,}$/.test(s.nativeId ?? '');
    let end = s.completedAt ?? (s.status === 'running' ? now : null);
    if (s.origin === 'provider_native' && use && end) end = Math.min(end, Math.max(use.t1 + 6e4, s.startedAt)); // the row can close long after the agent stopped
    const ms = end ? Math.max(0, end - s.startedAt) : 0;
    const row = { a: s.startedAt, b: end, ms, parent: index.get(s.threadId) ?? null, t: t?.i ?? null, run: s.runId, native: s.origin === 'provider_native', flow, status: s.status, title: s.title, model: s.model, brief: s.promptChars };
    S.push(row);
    if (!row.native || !t) continue;
    t.native = true; t.flow = flow;
    if (flow) continue; // a workflow is a container: its agents are counted one by one
    nativeAll++;
    const m = model(s.model ?? Object.keys(use?.models ?? {})[0] ?? t.model);
    if (ms > 0 && !W.some((w) => w.t === t.i && w.a === s.startedAt)) {
      m.ms += ms; m.asSub += ms; m.runs++; m.first = Math.min(m.first, s.startedAt); m.last = Math.max(m.last, end);
      t.runs++; t.ms += ms; t.first = Math.min(t.first, s.startedAt); t.last = Math.max(t.last, end); if (s.status === 'failed') t.fails++;
      W.push({ a: s.startedAt, b: end, parts: [[s.startedAt, end]], ms, t: t.i, m, status: s.status, run: null, wall: ms, native: true });
    }
    if (use && !t.priced) { nativeKnown++; for (const [id, x] of Object.entries(use.models)) charge(t, id, { ...x, write1hShare: x.write ? x.write1h / x.write : 0, calls: x.calls }, use.t0); }
    else if (t.priced) nativeKnown++; else t.missing++;
  }
  W.sort((x, y) => x.a - y.a);

  // ---- roll families up ------------------------------------------------------
  const seen = new Set();
  const roll = (i) => {
    const t = T[i]; if (seen.has(i)) return t; seen.add(i);
    t.fam = 1; t.famMs = t.ms; t.famCost = t.cost; t.depth = 0;
    for (const k of t.kids) { const c = roll(k); t.fam += c.fam; t.famMs += c.famMs; t.famCost += c.famCost; t.depth = Math.max(t.depth, c.depth + 1); }
    return t;
  };
  for (const t of T) roll(t.i);
  const rootOf = (i) => { let n = 0; while (T[i].parent != null && n++ < 50) i = T[i].parent; return i; };
  for (const t of T) t.root = rootOf(t.i);
  for (const [id, o] of Object.entries(raw.items ?? {})) { const t = T[index.get(id)]; if (t) { t.items = sum(Object.entries(o).filter(([k]) => !k.startsWith('failed:') && k !== 'checkpoint').map(([, v]) => v)); t.kinds = o; } }

  // ---- you -------------------------------------------------------------------
  const mine = raw.messages.mine.filter((m) => inside(m.at)).sort((a, b) => a.at - b.at).map((m) => ({ ...m, words: wordsOf(m.text), t: index.get(m.threadId) ?? null }));
  for (const m of mine) if (m.t != null) T[m.t].messages++;

  // ---- time ------------------------------------------------------------------
  const parts = W.flatMap((w) => w.parts.map(([a, b]) => [a, b, w])), flow = sweep(parts);
  const firstAt = Math.min(...[threads[0]?.createdAt, mine[0]?.at, W[0]?.a].filter((x) => x != null), now);
  const lastAt = Math.max(...[mine.at(-1)?.at, Math.max(0, ...W.map((w) => w.b))].filter(Boolean), firstAt);
  const lit = []; for (const [a, b] of flow.busyParts) { const p = lit.at(-1); if (p && a - p[1] < 5 * 6e4) p[1] = Math.max(p[1], b); else lit.push([a, b]); }
  const longestLit = lit.reduce((m, p) => (p[1] - p[0] > (m ? m[1] - m[0] : 0) ? p : m), null);

  const days = new Map();
  const day = (d) => { let o = days.get(d); if (!o) days.set(d, (o = { d, threads: 0, roots: 0, messages: 0, words: 0, ms: 0, cost: 0, models: {}, projects: {}, apps: {}, peak: 0 })); return o; };
  for (let t = firstAt; t <= lastAt + DAY; t += DAY / 2) if (at(t).day <= at(lastAt).day) day(at(t).day);
  for (const t of T) { const d = day(at(t.createdAt).day); d.threads++; if (!t.sub) d.roots++; }
  const hours = { you: Array(24).fill(0), agents: Array(24).fill(0), youWeek: Array.from({ length: 7 }, () => Array(24).fill(0)), agentsWeek: Array.from({ length: 7 }, () => Array(24).fill(0)) };
  for (const m of mine) { const c = at(m.at), d = day(c.day); d.messages++; d.words += m.words; if (m.t != null) (d.apps[T[m.t].app] ??= { ms: 0, msg: 0 }).msg++; hours.you[c.hour]++; hours.youWeek[c.wd][c.hour]++; }
  for (const [a, b, w] of parts) for (let t = a; t < b;) {
    const next = Math.min(b, (Math.floor(t / 9e5) + 1) * 9e5), c = at(t), d = day(c.day), ms = next - t;
    d.ms += ms; d.models[w.m.key] = (d.models[w.m.key] ?? 0) + ms; const p = T[w.t].project; d.projects[p] = (d.projects[p] ?? 0) + ms; const app = T[w.t].app; (d.apps[app] ??= { ms: 0, msg: 0 }).ms += ms;
    hours.agents[c.hour] += ms; hours.agentsWeek[c.wd][c.hour] += ms; t = next;
  }
  for (const [d, c] of dayMoney) day(d).cost += c;
  for (const [t, n] of flow.steps) { const d = days.get(at(t).day); if (d) d.peak = Math.max(d.peak, n); }
  const D = [...days.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  let streak = 0, bestStreak = 0, streakEnd = null; for (const d of D) { streak = d.messages > 0 || d.roots > 0 ? streak + 1 : 0; if (streak > bestStreak) { bestStreak = streak; streakEnd = d.d; } }

  // Work done while you were away: three hours or more without a word from you.
  const away = [];
  for (let i = 1; i < mine.length; i++) if (mine[i].at - mine[i - 1].at >= 3 * HOUR) away.push({ a: mine[i - 1].at, b: mine[i].at, ms: 0, done: 0 });
  { let i = 0; const P = [...parts].sort((x, y) => x[0] - y[0]); for (const g of away) for (const [a, b] of P) { if (a >= g.b) break; const o = Math.min(b, g.b) - Math.max(a, g.a); if (o > 0) g.ms += o; } for (const w of W) { while (i < away.length && away[i].b < w.b) i++; const g = away[i]; if (g && w.b > g.a && w.status === 'completed') g.done++; } }
  const nap = away.filter((g) => g.b - g.a <= 14 * HOUR).reduce((m, g) => (g.ms > (m?.ms ?? 0) ? g : m), null);

  // How long you take to answer once a thread of yours is done, and how often you cut in while it works.
  const replies = [], mineRuns = new Map(); let steers = 0, answered = 0;
  for (const w of W) if (!T[w.t].sub && w.run) { if (!mineRuns.has(w.t)) mineRuns.set(w.t, []); mineRuns.get(w.t).push(w); }
  for (const m of mine) {
    const before = (mineRuns.get(m.t) ?? []).filter((w) => w.a < m.at - 1500); if (!before.length) continue;
    answered++;
    if (before.some((w) => w.b > m.at && w.message !== m.id)) { steers++; continue; }
    const gap = m.at - Math.max(...before.map((w) => w.b)); if (gap < 12 * HOUR) replies.push(gap);
  }

  // What each message set in motion: its own run, plus everything that run handed out.
  const spawned = new Map(); for (const s of S) if (s.run && !s.flow) { if (!spawned.has(s.run)) spawned.set(s.run, []); spawned.get(s.run).push(s); }
  const runsOf = new Map(); for (const w of W) if (w.run) { if (!runsOf.has(w.t)) runsOf.set(w.t, []); runsOf.get(w.t).push(w); }
  const workOf = (w, depth = 0) => { let ms = w.ms, n = 0; if (depth < 6) for (const s of spawned.get(w.run) ?? []) { const own = (runsOf.get(s.t) ?? []).filter((x) => x.a >= s.a - 2000 && x.a <= (s.b ?? s.a) + 2000); n++; if (own.length) for (const x of own) { const r = workOf(x, depth + 1); ms += r.ms; n += r.n; } else ms += s.ms; } return { ms, n }; };
  const byMessage = new Map(); for (const w of W) if (w.message && !byMessage.has(w.message)) byMessage.set(w.message, w);
  const asked = [];
  for (const m of mine) { const w = byMessage.get(m.id); if (w && m.words > 0 && !m.text.trim().startsWith('/')) { const r = workOf(w); asked.push({ at: m.at, words: m.words, ms: r.ms, subs: r.n, t: w.t, text: m.text.trim() }); } }

  const taskMs = asc(S.filter((s) => !s.flow && s.ms > 0).map((s) => s.ms)), survival = [];
  for (const m of [0.25, 0.5, 1, 2, 3, 5, 8, 12, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 960]) { let lo = 0, hi = taskMs.length; while (lo < hi) { const k = (lo + hi) >> 1; if (taskMs[k] <= m * 6e4) lo = k + 1; else hi = k; } survival.push([m, taskMs.length ? 1 - lo / taskMs.length : 0]); }

  // ---- projects ----------------------------------------------------------------
  const P = new Map(raw.projects.map((p) => [p.id, { id: p.id, title: p.title, threads: 0, roots: 0, ms: 0, cost: 0, messages: 0, first: Infinity, last: -Infinity }]));
  for (const t of T) { let p = P.get(t.project); if (!p) P.set(t.project, (p = { id: t.project, title: 'Unknown', threads: 0, roots: 0, ms: 0, cost: 0, messages: 0, first: Infinity, last: -Infinity })); p.threads++; if (!t.sub) p.roots++; p.ms += t.ms; p.cost += t.cost; p.messages += t.messages; p.first = Math.min(p.first, t.createdAt); p.last = Math.max(p.last, t.last === -Infinity ? t.createdAt : t.last); }

  // ---- apps: where the work happened
  const apps = new Map(); for (const t of T) { let a = apps.get(t.app); if (!a) apps.set(t.app, (a = { id: t.app, threads: 0, yours: 0, ms: 0, cost: 0, messages: 0, tokens: 0, first: Infinity, last: -Infinity, only: 0 })); a.threads++; if (!t.sub && t.by === 'user') a.yours++; a.ms += t.ms; a.cost += t.cost; a.tokens += t.tokens; a.messages += t.messages; a.first = Math.min(a.first, t.createdAt); a.last = Math.max(a.last, Number.isFinite(t.last) ? t.last : t.createdAt); if (t.only) a.only++; }

  const kinds = {}; for (const t of T) for (const k in t.kinds ?? {}) kinds[k] = (kinds[k] ?? 0) + t.kinds[k];
  const errors = {}; for (const e of raw.errors ?? []) if (inside(e.at)) errors[e.kind ?? 'unknown'] = (errors[e.kind ?? 'unknown'] ?? 0) + 1;
  const models = [...M.values()].filter((m) => m.runs || m.cost || m.tokens).sort((a, b) => b.ms - a.ms);
  const roots = T.filter((t) => !t.sub), subs = T.filter((t) => t.sub && !t.flow), costs = T.map((t) => t.cost).filter((x) => x > 0);

  return {
    T, W, S, D, hours, models, projects: [...P.values()].filter((p) => p.threads).sort((a, b) => b.ms - a.ms), mine, asked, away, nap, flow, survival, apps: [...apps.values()].sort((a, b) => b.ms - a.ms || b.messages - a.messages),
    totals: {
      threads: T.length, roots: roots.length, yours: roots.filter((t) => t.by === 'user').length, subagents: subs.length, delegations: S.filter((s) => !s.flow).length,
      runs: W.length, ms: sum(W.map((w) => w.ms)), busy: flow.busy, first: firstAt, last: lastAt, messages: mine.length, words: sum(mine.map((m) => m.words)), attachments: sum(mine.map((m) => m.attachments)), mobile: mine.filter((m) => m.source === 'mobile').length,
      briefs: raw.messages.agent, tokens, unsplit, silent: T.filter((t) => t.only).length, money, unpriced: Object.fromEntries(unpriced), kinds, errors, handoffs: raw.extras?.handoffs ?? 0, activeDays: D.filter((d) => d.messages || d.roots).length, streak: bestStreak, streakEnd, peak: flow.peak, peakAt: flow.peakAt, longestLit,
      awayMs: sum(away.map((g) => g.ms)), reply: { median: quantile(asc(replies), 0.5), p90: quantile(asc(replies), 0.9), n: replies.length, steers, answered }, maxDepth: Math.max(0, ...roots.map((t) => t.depth)),
      gini: gini(costs), top1: topShare(costs, Math.max(1, Math.round(costs.length / 100))), top1n: Math.max(1, Math.round(costs.length / 100)), lorenz: lorenz(costs), promptWork: correlate(asked.map((a) => [a.words, a.ms])),
      task: { median: quantile(taskMs, 0.5), p90: quantile(taskMs, 0.9), p99: quantile(taskMs, 0.99), n: taskMs.length },
      coverage: { turnsWithUsage, turnsWithout, fromTranscripts, nativeKnown, nativeAll },
    },
    runCost,
  };
}
