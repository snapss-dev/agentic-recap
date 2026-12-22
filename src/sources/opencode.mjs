// OpenCode: JSON files per session, message and part in older versions, one database with the same objects in newer ones.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, setting, book, parse, time, titleOf, walk } from './common.mjs';
import { openReadOnly } from '../db.mjs';
import { programs } from '../jobs.mjs';

export const id = 'opencode', name = 'OpenCode';
export function find() {
  const base = path.join(setting('XDG_DATA_HOME') ?? path.join(HOME(), '.local', 'share'), 'opencode'), db = path.join(base, 'opencode.db'), store = path.join(base, 'storage');
  const has = { db: fs.existsSync(db) ? db : null, store: fs.existsSync(path.join(store, 'session')) ? store : null }; return has.db || has.store ? has : null;
}
const TOOL = { bash: 'command_execution', edit: 'file_change', write: 'file_change', patch: 'file_change', apply_patch: 'file_change', multiedit: 'file_change', webfetch: 'web_search', websearch: 'web_search', task: 'subagent' };
const json = (dir) => walk(dir, (n) => n.endsWith('.json')).map((f) => { try { return parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }).filter(Boolean);

export async function read(at, { claimed = new Set() } = {}) {
  const S = new Map(), M = new Map(), P = new Map(), put = (m, k, v) => { if (!m.has(k)) m.set(k, new Map()); m.get(k).set(v.id, v); };
  if (at.store) { for (const s of json(path.join(at.store, 'session'))) S.set(s.id, { id: s.id, parent: s.parentID ?? null, title: s.title, dir: s.directory, a: time(s.time?.created), b: time(s.time?.updated) }); for (const m of json(path.join(at.store, 'message'))) put(M, m.sessionID, m); for (const p of json(path.join(at.store, 'part'))) put(P, p.messageID, p); }
  if (at.db) { let db; try { db = await openReadOnly(at.db); if (db.has('session')) { for (const s of db.all('select id, parent_id p, title, directory d, time_created a, time_updated b from session')) S.set(s.id, { id: s.id, parent: s.p, title: s.title, dir: s.d, a: time(s.a), b: time(s.b) }); for (const m of db.each('select id, session_id s, data from message')) { const j = parse(m.data); if (j) put(M, m.s, { ...j, id: m.id }); } for (const p of db.each('select id, message_id m, data from part')) { const j = parse(p.data); if (j) put(P, p.m, { ...j, id: p.id }); } } } finally { db?.close(); } }
  const B = book(id, 'opencode'), made = new Map();
  for (const s of [...S.values()].sort((a, b) => !!a.parent - !!b.parent || a.a - b.a)) {
    if (claimed.has(s.id)) continue; const ms = [...(M.get(s.id)?.values() ?? [])].sort((a, b) => a.time.created - b.time.created); if (!ms.length) continue; const dad = made.get(s.parent), models = (m) => (m.providerID ?? m.model?.providerID ? `${m.providerID ?? m.model.providerID}/${m.modelID ?? m.model.modelID}` : m.modelID ?? null), first = ms.find((m) => m.role === 'assistant') ?? ms[0], text = (m) => [...(P.get(m.id)?.values() ?? [])].filter((p) => p.type === 'text' && !p.synthetic).map((p) => p.text).join('\n').trim();
    const t = B.thread({ id: s.id, title: titleOf(/^(New|Child) session/i.test(s.title ?? '') ? text(ms.find((m) => m.role === 'user') ?? ms[0]) : s.title), cwd: s.dir, at: s.a ?? time(ms[0].time.created), end: s.b, parent: dad ? s.parent : null, model: models(first) }), runs = []; let run = null;
    const shut = () => { if (run && run.b > run.a) { const r = B.run(t, { a: run.a, b: run.b, model: run.model ?? t.model, status: run.bad ? 'failed' : 'completed', message: run.msg, times: run.times }); runs.push(r); for (const u of run.use) B.usage(t, r, u.model, u); } run = null; };
    for (const m of ms) { const a = time(m.time.created);
      if (m.role === 'user') { const x = text(m); shut(); run = { a, b: a, msg: null, use: [], times: [] }; if (x && !dad) run.msg = B.say(t, { id: m.id, at: a, text: x, attachments: [...(P.get(m.id)?.values() ?? [])].filter((p) => p.type === 'file').length }); B.count(t, { user_message: 1 }); continue; }
      run ??= { a, b: a, msg: null, use: [], times: [] }; run.b = Math.max(run.b, time(m.time.completed) ?? a); run.times.push(run.b); run.model ??= models(m); if (m.error && !/Abort/.test(m.error.name ?? '')) { run.bad = true; B.raw.errors.push({ threadId: t.id, runId: null, at: run.b, kind: /limit|quota/i.test(JSON.stringify(m.error)) ? 'usage_limit' : 'provider_error' }); }
      if (m.tokens) run.use.push({ at: a, model: models(m), fresh: m.tokens.input ?? 0, cached: m.tokens.cache?.read ?? 0, write: m.tokens.cache?.write ?? 0, output: (m.tokens.output ?? 0) + (m.tokens.reasoning ?? 0), reasoning: m.tokens.reasoning ?? 0 });
      for (const p of P.get(m.id)?.values() ?? []) if (p.type === 'tool') { const k = TOOL[p.tool] ?? 'dynamic_tool'; B.count(t, { [k]: 1 }); if (k === 'command_execution') B.commands(Object.fromEntries([...programs(String(p.state?.input?.command ?? ''))].map((c) => [c, 1]))); else B.commands({}, { [p.tool]: 1 }); } else if (p.type === 'text') B.count(t, { assistant_message: 1 }); else if (p.type === 'reasoning') B.count(t, { reasoning: 1 }); else if (p.type === 'compaction') B.count(t, { compaction: 1 });
    }
    shut(); made.set(s.id, { t, runs }); if (dad) { const a = runs[0]?.startedAt ?? s.a; B.sub(dad.t, t, { run: dad.runs.find((r) => r.startedAt <= a && r.completedAt >= a), a, b: runs.at(-1)?.completedAt ?? s.b ?? a, native: s.id }); }
  }
  return B.raw;
}
