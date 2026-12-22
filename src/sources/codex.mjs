// Codex: one JSONL file per thread in ~/.codex/sessions, and in newer versions a catalog (state_N.sqlite) and full history (thread_history_N.sqlite).
// The databases are preferred because they outlive the files. Tokens by kind are only in the files.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { HOME, setting, book, lines, parse, real, share, time, titleOf, walk, work } from './common.mjs';
import { openReadOnly } from '../db.mjs';
import { programs } from '../jobs.mjs';

export const id = 'codex', name = 'Codex';
const newest = (dir, re) => { try { return fs.readdirSync(dir).map((f) => [+(re.exec(f)?.[1] ?? NaN), path.join(dir, f)]).filter(([n, f]) => Number.isFinite(n) && fs.statSync(f).size > 0).sort((a, b) => b[0] - a[0])[0]?.[1] ?? null; } catch { return null; } };

export function find() {
  const h = HOME(), bases = new Set([setting('CODEX_HOME'), path.join(h, '.codex')].filter(Boolean)); try { for (const d of fs.readdirSync(h)) if (/^\.codex-[\w-]+$/.test(d)) bases.add(path.join(h, d)); } catch {}
  const homes = [...new Set([...bases].map(real).filter(Boolean))].map((dir) => ({ dir, state: newest(dir, /^state_(\d+)\.sqlite$/), history: newest(dir, /^thread_history_(\d+)\.sqlite$/), files: ['sessions', 'archived_sessions'].map((d) => path.join(dir, d)).filter((d) => fs.existsSync(d)) })).filter((x) => x.state || x.files.length);
  return homes.length ? { homes } : null;
}

const INJECTED = /^\s*(?:<(?!image)[a-z][\w-]*[ >]|# AGENTS\.md|# Files mentioned by the user)/i, FILE_ID = /([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl/i, said = (t) => t && !INJECTED.test(t);
const KIND = { commandExecution: 'command_execution', fileChange: 'file_change', mcpToolCall: 'dynamic_tool', dynamicToolCall: 'dynamic_tool', imageView: 'dynamic_tool', imageGeneration: 'dynamic_tool', webSearch: 'web_search', reasoning: 'reasoning', agentMessage: 'assistant_message', userMessage: 'user_message', contextCompaction: 'compaction' };
const CALL = { exec: 'command_execution', exec_command: 'command_execution', shell: 'command_execution', shell_command: 'command_execution', local_shell_call: 'command_execution', apply_patch: 'file_change', web_search_call: 'web_search' };

export function readFiles({ files, tokensOnly = [] }) {
  const lean = new Set(tokensOnly);
  return files.map((file) => {
    const o = { file, id: FILE_ID.exec(file)?.[1] ?? null, meta: null, turns: [], use: [], items: {}, commands: {}, a: null, b: null, model: null, effort: null, errors: [] }, add = (k) => { o.items[k] = (o.items[k] ?? 0) + 1; }; let turn = null, total = null, records = false;
    const open = (at, key) => { turn = { id: key, a: at, b: at, open: true, status: 'completed', text: null, msg: null, times: [], model: o.model }; o.turns.push(turn); };
    const row = (buf) => {
      const head = buf.toString('latin1', 0, 220), type = /"type":"([\w-]+)"/.exec(head)?.[1], inner = /"payload":\{[^{}]*?"type":"([\w-]+)"/.exec(head)?.[1] ?? '', at = time(/"timestamp":"([^"]+)"/.exec(head)?.[1]); if (at) { o.a ??= at; o.b = Math.max(o.b ?? at, at); if (turn?.open) { if (at - (turn.times.at(-1) ?? turn.a) > 3e5) turn.times.push(at); turn.b = Math.max(turn.b, at); } }
      const usageRow = type === 'token_usage_record' || inner === 'token_count'; if (lean.has(o.id) && !usageRow && type !== 'session_meta' && type !== 'turn_context' && inner !== 'task_started') return;
      if (!/^(session_meta|turn_context|token_usage_record|event_msg|response_item)$/.test(type ?? '')) return; if (type === 'response_item' && !/function_call"|custom_tool_call"|local_shell_call|web_search_call|"reasoning"/.test(head)) { if (!(inner === 'message' && turn && !turn.text)) return; } if (buf.length > 2e6 && !usageRow) return;
      const j = parse(buf.toString('utf8')), p = j?.payload; if (!p) return;
      if (type === 'session_meta') { o.meta ??= { id: p.id, cwd: p.cwd, source: p.source, thread: p.thread_source ?? null, originator: p.originator ?? null, forked: p.forked_from_id ?? null }; return; }
      if (type === 'turn_context') { o.model = p.model ?? o.model; o.effort = p.effort ?? o.effort; if (turn) turn.model = o.model; return; }
      if (type === 'token_usage_record') { records = true; spend(at, p.model ?? o.model, p.usage); return; }
      if (type === 'event_msg') {
        if (p.type === 'task_started' || p.type === 'turn_started') { if (turn?.open) turn.open = false; open(at, p.turn_id); }
        else if (/^(task_complete|turn_complete|turn_aborted)$/.test(p.type)) { if (turn) { turn.open = false; turn.b = at; if (p.type === 'turn_aborted') turn.status = 'interrupted'; } }
        else if (p.type === 'user_message') { if (!turn?.open || (turn.text && !turn.id)) { if (turn) turn.open = false; open(at, null); } if (said(p.message) && !turn.text) { turn.text = p.message.slice(0, 20000); turn.msg = at; turn.files = (p.images?.length ?? 0) + (p.local_images?.length ?? 0); } add('user_message'); }
        else if (p.type === 'agent_message') add('assistant_message'); else if (p.type === 'context_compacted') add('compaction'); else if (p.type === 'error') { const limit = /limit|quota/i.test(JSON.stringify(p)); o.errors.push({ at, kind: limit ? 'usage_limit' : 'provider_error' }); if (turn) turn.status = 'failed'; }
        else if (p.type === 'token_count' && !records && p.info) { const t = p.info.total_token_usage?.total_tokens ?? null; if (t !== null && t === total) return; total = t; spend(at, o.model, p.info.last_token_usage); }
        return;
      }
      if (p.type === 'message') { const text = p.role === 'user' ? p.content?.find((c) => c.type === 'input_text' && said(c.text))?.text : null; if (text && turn && !turn.text) { turn.text = text.slice(0, 20000); turn.msg = at; } return; }
      if (p.type === 'reasoning') { add('reasoning'); return; }
      const call = p.name ?? p.type, k = CALL[call] ?? 'dynamic_tool'; add(k); if (k === 'command_execution') { const a = typeof p.arguments === 'string' ? parse(p.arguments) : p.action, c = a?.cmd ?? a?.command; if (c) for (const n of programs(Array.isArray(c) ? c.at(-1) : String(c))) o.commands[n] = (o.commands[n] ?? 0) + 1; }
    };
    const spend = (at, model, u) => { if (!u) return; const cached = u.cached_input_tokens ?? 0, write = u.cache_write_input_tokens ?? 0; o.use.push({ at, turn: o.turns.length - 1, model, fresh: Math.max(0, (u.input_tokens ?? 0) - cached - write), cached, write, output: u.output_tokens ?? 0, reasoning: u.reasoning_output_tokens ?? 0 }); };
    try { if (file.endsWith('.zst')) { if (!zlib.zstdDecompressSync) return o; for (const l of zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8').split('\n')) if (l) row(Buffer.from(l)); } else lines(file, row); } catch (e) { o.broken = String(e.message ?? e); }
    const g = new Map(); for (const u of o.use) { const k = u.turn + '|' + u.model, s = g.get(k) ?? { turn: u.turn, model: u.model, at: u.at, fresh: 0, cached: 0, write: 0, output: 0, reasoning: 0, calls: 0 }; for (const f of ['fresh', 'cached', 'write', 'output', 'reasoning']) s[f] += u[f]; s.calls++; g.set(k, s); } o.use = [...g.values()]; return o;
  });
}

// Counts what happened in each thread. The history is wide, so a few workers each take a stretch of rows.
export async function countItems({ file, from, to, skip }) {
  const db = await openReadOnly(file), out = {}, commands = {}, no = new Set(skip); try {
    for (const r of db.each("select thread_id t, item_type k, case when item_type='commandExecution' then substr(json_extract(item_json,'$.command'),1,600) end c from thread_items where rowid between ? and ?", from, to)) { if (no.has(r.t)) continue; const k = KIND[r.k]; if (k) { const o = (out[r.t] ??= {}); o[k] = (o[k] ?? 0) + 1; } if (r.c) for (const p of programs(r.c)) commands[p] = (commands[p] ?? 0) + 1; }
    return [{ items: out, commands }];
  } finally { db.close(); }
}

const kindOf = (s) => { const j = typeof s === 'string' && s.startsWith('{') ? parse(s) : s; if (j && typeof j === 'object') { const sub = j.subagent; return { sub: !!sub, review: JSON.stringify(sub ?? '').includes('guardian'), parent: sub?.thread_spawn?.parent_thread_id ?? null, nick: sub?.thread_spawn?.agent_nickname ?? null, how: Object.keys(j)[0] }; } return { sub: false, review: false, parent: null, how: String(s ?? '') }; };

export async function read(at, { claimed = new Set(), log = () => {} } = {}) {
  const B = book(id, 'codex'), have = new Map(); let reviews = 0, left = 0;
  for (const h of at.homes) {
    const files = h.files.flatMap((d) => walk(d, (n) => /\.jsonl(\.zst)?$/.test(n))).filter((f) => !claimed.has(FILE_ID.exec(f)?.[1])), rows = new Map(), turns = new Map(), asked = new Map(), names = new Map(), skip = [...claimed];
    try { lines(path.join(h.dir, 'session_index.jsonl'), (b) => { const j = parse(b.toString('utf8')); if (j?.id && j.thread_name) names.set(j.id, j.thread_name); }); } catch {}
    if (h.state) { let db; try { db = await openReadOnly(h.state); if (db.has('threads')) { const c = db.columns('threads'), col = (n, or = 'null') => (c.has(n) ? n : `${or} ${n}`), up = new Map(); if (db.has('thread_spawn_edges')) for (const e of db.all('select parent_thread_id p, child_thread_id c from thread_spawn_edges')) up.set(e.c, e.p);
      for (const r of db.all(`select id, title, cwd, source, ${col('thread_source')}, ${col('created_at_ms')}, ${col('updated_at_ms')}, created_at, updated_at, ${col('tokens_used')}, ${col('model')}, ${col('reasoning_effort')}, ${col('first_user_message')}, ${col('agent_nickname')}, ${col('agent_path')} from threads`)) { if (claimed.has(r.id)) continue; const k = kindOf(r.source); if (k.review || /auto-review/.test(r.model ?? '')) { reviews++; skip.push(r.id); continue; } rows.set(r.id, { ...r, k, parent: up.get(r.id) ?? k.parent }); } } } catch (e) { log(`  could not read ${h.state}: ${e.message}`); } finally { db?.close(); } }
    if (h.history && rows.size) { let db; try { db = await openReadOnly(h.history); if (db.has('thread_turns')) {
      for (const r of db.all('select thread_id t, turn_id u, status s, started_at a, completed_at c, duration_ms d, error_json e, first_user_item_id f from thread_turns order by rollout_ordinal')) { if (!rows.has(r.t)) continue; const a = time(r.a), b = time(r.c); if (!turns.has(r.t)) turns.set(r.t, []); turns.get(r.t).push({ id: r.u, a, b: b == null ? null : Math.max(b, a + (r.d ?? 0)), first: r.f, status: r.s === 'completed' ? 'completed' : r.s === 'failed' ? 'failed' : 'interrupted', error: r.e ? (/usage.?limit|quota/i.test(r.e) ? 'usage_limit' : 'provider_error') : null }); }
      for (const r of db.each("select thread_id t, turn_id u, item_id i, created_at_ms c, item_json j from thread_items where item_type='userMessage'")) { if (!rows.has(r.t)) continue; const l = parse(r.j)?.content ?? [], text = l.filter((x) => x.type === 'text' && said(x.text)).map((x) => x.text).join('\n').trim(); if (!text) continue; if (!asked.has(r.t)) asked.set(r.t, []); asked.get(r.t).push({ id: r.i, turn: r.u, at: r.c, text: text.slice(0, 20000), n: l.filter((x) => x.type !== 'text').length }); }
      for (const [t, l] of turns) for (const x of l) if (x.b - x.a >= 108e5) x.times = db.all('select created_at_ms c from thread_items where thread_id=? and turn_id=?', t, x.id).map((r) => r.c);
      const max = db.all('select max(rowid) m from thread_items')[0].m ?? 0, n = max > 2e4 ? Math.max(1, Math.min(6, os.cpus().length >> 1)) : 1, step = Math.ceil(max / n); db.close(); db = null;
      h.counts = max ? (await Promise.all(Array.from({ length: n }, (_, i) => work('codex', 'countItems', { file: h.history, from: i * step + 1, to: (i + 1) * step, skip })))).flat() : [];
    } } catch (e) { log(`  could not read ${h.history}: ${e.message}`); } finally { db?.close(); } }
    const got = await share('codex', 'readFiles', files, { tokensOnly: [...turns.keys()] }), byFile = new Map(); for (const o of got) { const k = o.meta?.id ?? o.id; if (k && (!byFile.has(k) || byFile.get(k).use.length < o.use.length)) byFile.set(k, o); }
    for (const [k, o] of byFile) if (!rows.has(k) && o.meta && !claimed.has(k)) { const s = kindOf(o.meta.source); if (s.review || /auto-review/.test(o.model ?? '')) { reviews++; continue; } rows.set(k, { id: k, title: null, cwd: o.meta.cwd, k: s, parent: s.parent, thread_source: o.meta.thread, created_at_ms: o.a, updated_at_ms: o.b, model: o.model, reasoning_effort: o.effort, tokens_used: null }); }
    for (const [k, r] of rows) {
      const o = byFile.get(k); if (have.has(k)) continue; if (/^t3/i.test(o?.meta?.originator ?? '')) { left++; continue; }
      const l = turns.get(k) ?? o?.turns.map((x) => ({ ...x, id: x.id })) ?? [], say = turns.has(k) ? asked.get(k) ?? [] : (o?.turns ?? []).filter((x) => x.text).map((x, i) => ({ id: `${k}:${i}`, turn: x.id, at: x.msg ?? x.a, text: x.text, n: x.files ?? 0, x })); if (!l.length && !say.length && !(r.tokens_used > 0)) continue;
      const auto = /automation|agent_created/.test(r.thread_source ?? ''), a = time(r.created_at_ms ?? r.created_at) ?? o?.a, title = names.get(k) ?? (r.title && r.title !== r.first_user_message ? r.title : say.length ? say.map((m) => m.text) : r.first_user_message ?? r.title), sub = r.k.sub || !!r.parent;
      have.set(k, { r, l, say, o, sub, a, by: auto || r.k.how === 'exec' ? 'agent' : 'user', title: titleOf(title), nick: r.agent_path?.split('/').at(-1) ?? r.agent_nickname });
    }
    for (const c of h.counts ?? []) { B.commands(c.commands); (B.parts ??= []).push(c.items); } for (const [k, o] of byFile) if (have.get(k)?.o === o && !turns.has(k)) { B.commands(o.commands); (B.parts ??= []).push({ [k]: o.items }); }
  }
  // Parents first, so a subagent can be tied to the run that sent it.
  const made = new Map(), make = (k, deep = 0) => {
    const h = have.get(k); if (made.has(k)) return made.get(k); const { r, l, say, o } = h, dad = h.sub && r.parent && have.has(r.parent) && deep < 40 ? make(r.parent, deep + 1) : null, title = h.title === 'Untitled' && h.nick ? titleOf(h.nick.replace(/[_-]+/g, ' ')) : h.title;
    const t = B.thread({ id: k, title, cwd: r.cwd, at: h.a, end: time(r.updated_at_ms ?? r.updated_at), by: h.sub ? 'agent' : h.by, parent: dad ? r.parent : null, model: r.model, effort: r.reasoning_effort, tokens: o?.use.length ? null : r.tokens_used || null }); if (h.sub && !dad) t.relation = 'subagent'; const yours = !h.sub && h.by === 'user', ids = new Map();
    for (const m of say) if (yours) { const id = B.say(t, { id: m.id, at: m.at, text: m.text, attachments: m.n }); if (!ids.has(m.x ?? m.turn)) ids.set(m.x ?? m.turn, id); }
    const runs = l.map((x) => { if (x.error) B.raw.errors.push({ threadId: t.id, runId: null, at: x.b ?? x.a, kind: x.error }); return x.a && x.b > x.a ? B.run(t, { a: x.a, b: x.b, status: x.status, model: x.model ?? r.model, message: ids.get(x.id) ?? ids.get(o?.turns.find((y) => y.a === x.a && y.id === x.id)) ?? null, times: x.times }) : null; });
    if (o) { for (const e of o.errors) if (!l.some((x) => x.error)) B.raw.errors.push({ threadId: t.id, runId: null, ...e }); const at = new Map(l.map((x, i) => [x.id, runs[i]])); for (const u of o.use) B.usage(t, at.get(o.turns[u.turn]?.id) ?? runs[u.turn] ?? null, u.model ?? r.model, u); }
    const x = { t, runs: runs.filter(Boolean) }; made.set(k, x);
    if (dad) { const a = x.runs[0]?.startedAt ?? h.a, b = x.runs.at(-1)?.completedAt ?? a; B.sub(dad.t, t, { run: dad.runs.find((q) => q.startedAt <= a + 2000 && q.completedAt >= a - 2000), a, b, status: x.runs.at(-1)?.status ?? 'completed', about: say[0]?.text ?? '', native: k }); } return x;
  };
  for (const k of have.keys()) make(k); for (const p of B.parts ?? []) for (const k in p) { const x = made.get(k); if (x) B.count(x.t, p[k]); }
  if (reviews) log(`  ${reviews} automatic safety reviews left out`); if (left) log(`  ${left} threads belong to T3 Code threads that were deleted, left out`); return B.raw;
}
