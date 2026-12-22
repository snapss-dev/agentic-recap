// What every source shares: the empty shape all readers fill, tidy titles, fast line reading, and workers.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { titleSafe } from '../words.mjs';

export const HOME = () => process.env.RECAP_HOME || os.homedir(); // RECAP_HOME lets the tests bring their own computer, so nothing else is looked at
export const setting = (k) => (process.env.RECAP_HOME ? null : process.env[k] || null);
export const blank = () => ({ projects: [], threads: [], providerThreads: [], subagents: [], runs: [], turns: [], activity: {}, messages: { mine: [], agent: { count: 0, chars: 0, notifications: 0 } }, errors: [], extras: { handoffs: 0, plans: 0, scheduled: [] }, items: {}, checkpoints: [], commands: { sampled: 0, span: 0, full: true, commands: {}, tools: {} } });
export const time = (x) => { if (x == null || x === '') return null; const t = typeof x === 'number' ? (x < 1e11 ? x * 1000 : x) : Date.parse(x); return Number.isFinite(t) ? Math.round(t) : null; };
export const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
export const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
export const walk = (dir, ok, out = []) => { let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; } for (const e of l) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ok, out); else if (ok(e.name)) out.push(p); } return out; };

// A first message becomes a title the way a person would shorten it. Links, paths and anything that smells like a secret stay out.
export function titleOf(text) {
  if (Array.isArray(text)) { const l = text.filter((t) => t && !/^\s*\//.test(t)).map(titleOf).filter((t) => t !== 'Untitled'); return l.slice(0, 6).find((t) => t.split(' ').length > 2) ?? l[0] ?? titleOf(text[0]); } // "hi" says little, so the first real sentence wins
  let s = String(text ?? '').replace(/@[\w.-]*(?:[\\/][\w.@()[\]-]*)+/g, (p) => p.slice(1).split(/[\\/]/).filter((x) => /^[\w.-]*[a-z]/i.test(x) && !/^(?:src|app|page\.\w+|index\.\w+)$/i.test(x)).at(-1) ?? ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/(?:\\\\\?\\)?[a-z]:[\\/]\S+|(?:~|\/(?:users|home|mnt|tmp|var))\/\S+/gi, ' ').replace(/<[^>]{1,60}>/g, ' ').replace(/\[(?:Pasted text|Image|image)[^\]]*\]?/g, ' ').trim();
  s = (s.split('\n').find((l) => /[\p{L}\p{N}]{2}/u.test(l)) ?? '').replace(/\s+/g, ' ').replace(/^[\s#>*\-–:.,]+/, '').trim(); const cut = /^(.{18,90}?[.!?])\s/.exec(s); if (cut) s = cut[1];
  if (s.length > 90) s = s.slice(0, 88).replace(/\s+\S*$/, '') + '…'; return s && titleSafe(s) ? s : 'Untitled';
}

// Fills the common shape. Ids get the app's name in front so two apps can never collide.
export function book(app, driver) {
  const raw = blank(), id = (x) => `${app}:${x}`; let n = 0;
  return {
    raw, id,
    thread({ id: x, title, cwd = null, at, end = null, by = 'user', parent = null, model = null, effort = null, only = null, tokens = null }) { const t = { id: id(x), app, cwd, projectId: null, title: title || 'Untitled', createdAt: at, updatedAt: end ?? at, archived: false, deleted: false, createdBy: parent ? 'agent' : by, source: app, relation: parent ? 'subagent' : null, parentId: parent ? id(parent) : null, rootId: null, model, effort, instanceId: null, worktree: false, prs: 0, issues: 0, only, tokensOnly: tokens }; raw.threads.push(t); raw.providerThreads.push({ id: 'pt:' + t.id, threadId: t.id, driver, nativeId: x }); raw.items[t.id] = {}; return t; },
    run(t, { a, b, status = 'completed', model = t.model, effort = t.effort, message = null, times = null }) { const r = { id: `${t.id}#${++n}`, threadId: t.id, ordinal: n, status, requestedAt: a, startedAt: a, completedAt: b, model, effort, instanceId: null, messageId: message }; raw.runs.push(r); const p = times && stalls(a, b, times); if (p) raw.activity[r.id] = p; return r; },
    usage(t, run, model, u) { raw.turns.push({ threadId: t.id, providerThreadId: 'pt:' + t.id, runId: run?.id ?? null, driver, status: 'completed', startedAt: u.at ?? run?.startedAt ?? t.createdAt, completedAt: run?.completedAt ?? null, input: u.fresh + u.cached + u.write, cached: u.cached, cacheWrite: u.write, write1h: u.write1h ?? 0, output: u.output, reasoning: u.reasoning ?? 0, calls: u.calls ?? 1, models: model ? [model] : null, usage: 'complete', ctxUsed: 0, ctxMax: null }); },
    sub(parent, child, { run = null, a, b, status = 'completed', about = '', native = null }) { raw.subagents.push({ id: `sub:${child.id}`, threadId: parent.id, runId: run?.id ?? null, origin: 'app_owned', driver, childId: child.id, status, startedAt: a, completedAt: b, title: child.title, model: child.model, effort: child.effort, promptChars: about.length, resultChars: 0, nativeId: native, about: about.slice(0, 900), conversation: null }); },
    say(t, { id: x, at, text, attachments = 0 }) { const m = { id: id('m:' + (x ?? ++n)), threadId: t.id, runId: null, at, source: app, text, attachments }; raw.messages.mine.push(m); return m.id; },
    count(t, o) { const i = raw.items[t.id]; for (const k in o) if (o[k]) i[k] = (i[k] ?? 0) + o[k]; },
    commands(c = {}, tools = {}) { for (const [from, to] of [[c, raw.commands.commands], [tools, raw.commands.tools]]) for (const k in from) to[k] = (to[k] ?? 0) + from[k]; },
  };
}

// Silence of an hour or more inside a long run is a stall, not work.
export function stalls(a, b, times, gap = 36e5) {
  if (b - a < 3 * gap) return null; const parts = []; let from = a, last = a;
  for (const t of [...times].filter((t) => t > a && t <= b).sort((x, y) => x - y).concat(b)) { if (t - last > gap) { parts.push([from, last]); from = t; } last = t; }
  parts.push([from, last]); const ok = parts.filter(([x, y]) => y > x); return { steps: times.length, parts: ok.length ? ok : [[a, Math.min(b, a + 6e4)]] };
}

// Hands each line of a file to fn as bytes, so lines nobody needs are never turned into text.
export function lines(file, fn, size = 1 << 22) {
  const fd = fs.openSync(file, 'r'); let buf = Buffer.allocUnsafe(size), have = 0;
  try {
    for (;;) {
      if (have === buf.length) { const more = Buffer.allocUnsafe(buf.length * 2); buf.copy(more, 0, 0, have); buf = more; }
      const n = fs.readSync(fd, buf, have, buf.length - have, null); if (!n) break; const end = have + n; let from = 0, nl, look = have;
      while ((nl = buf.indexOf(10, look)) >= 0 && nl < end) { if (nl > from) fn(buf.subarray(from, nl)); from = look = nl + 1; }
      buf.copyWithin(0, from, end); have = end - from;
    }
    if (have) fn(buf.subarray(0, have));
  } finally { fs.closeSync(fd); }
}

export function work(module, fn, args) {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { module, fn, args }, execArgv: ['--no-warnings'], resourceLimits: { maxOldGenerationSizeMb: 4096 } });
    w.once('message', (m) => { w.terminate(); m.error ? no(new Error(`${module}: ${m.error}`)) : ok(m.ok); }); w.once('error', no);
  });
}
// Splits files over a few workers, biggest first so they finish together.
export async function share(module, fn, files, extra = {}, most = 6) {
  if (!files.length) return []; const n = Math.max(1, Math.min(most, os.cpus().length >> 1, files.length)), bins = Array.from({ length: n }, () => ({ size: 0, files: [] }));
  for (const [f, s] of files.map((f) => { let s = 0; try { s = fs.statSync(f).size; } catch {} return [f, s]; }).sort((a, b) => b[1] - a[1])) { const b = bins.reduce((m, x) => (x.size < m.size ? x : m)); b.size += s; b.files.push(f); }
  return (await Promise.all(bins.map((b) => work(module, fn, { files: b.files, ...extra })))).flat();
}
