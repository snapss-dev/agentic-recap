// Cursor: every chat and every message ("bubble") sits in one key-value database. It keeps no usable token counts, so its work has no price here.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { HOME, setting, book, time, titleOf, work, parse } from './common.mjs';
import { openReadOnly } from '../db.mjs';
import { programs } from '../jobs.mjs';

export const id = 'cursor', name = 'Cursor';
export function find() {
  const h = HOME(), user = [setting('APPDATA') && path.join(setting('APPDATA'), 'Cursor', 'User'), path.join(h, 'AppData', 'Roaming', 'Cursor', 'User'), path.join(h, 'Library', 'Application Support', 'Cursor', 'User'), path.join(h, '.config', 'Cursor', 'User')].filter(Boolean).find((d) => fs.existsSync(path.join(d, 'globalStorage', 'state.vscdb')));
  return user ? { user, db: path.join(user, 'globalStorage', 'state.vscdb') } : null;
}
const folder = (uri) => { try { const p = decodeURIComponent(new URL(uri).pathname); return /^\/[a-z]:/i.test(p) ? p.slice(1) : p; } catch { return null; } };
const TOOL = (n) => (/terminal|shell/.test(n) ? 'command_execution' : /edit_file|search_replace|^write$|delete_file|apply_patch|multi_?edit/.test(n) ? 'file_change' : /web_search|web_fetch/.test(n) ? 'web_search' : /^task/.test(n) ? 'subagent' : 'dynamic_tool');

async function folders(user) {
  const where = {}; where.set = (k, v) => (where[k] = v);
  // Which folder a chat belongs to is kept per workspace, not with the chat.
  try { for (const w of fs.readdirSync(path.join(user, 'workspaceStorage'))) { const dir = path.join(user, 'workspaceStorage', w), ws = (() => { try { const j = parse(fs.readFileSync(path.join(dir, 'workspace.json'), 'utf8')); return folder(j?.folder ?? j?.workspace); } catch { return null; } })(); if (!ws || !fs.existsSync(path.join(dir, 'state.vscdb'))) continue; where.set('ws:' + w, ws); let d; try { d = await openReadOnly(path.join(dir, 'state.vscdb')); if (d.has('ItemTable')) for (const r of d.all("select value v from ItemTable where key='composer.composerData'")) for (const c of parse(String(r.v))?.allComposers ?? []) where.set(c.composerId, ws); } catch {} finally { d?.close(); } } } catch {}
  delete where.set; return where;
}

export async function readChats({ db: file, folders, shard = 0, shards = 1 }) {
  const db = await openReadOnly(file), where = new Map(Object.entries(folders)), out = [];
  try {
    if (!db.has('cursorDiskKV')) return []; const text = (v) => (typeof v === 'string' ? v : v ? Buffer.from(v).toString('utf8') : ''), get = (k) => parse(text(db.all('select value v from cursorDiskKV where key=?', k)[0]?.v));
    if (db.has('composerHeaders')) for (const r of db.all('select composerId c, workspaceId w from composerHeaders')) { const p = where.get('ws:' + r.w); if (p && !where.has(r.c)) where.set(r.c, p); }
    for (const [i, { k }] of db.all("select key k from cursorDiskKV where key >= 'composerData:' and key < 'composerData;' order by key").entries()) {
      if (i % shards !== shard) continue;
      const c = get(k), heads = c?.fullConversationHeadersOnly?.length ? c.fullConversationHeadersOnly : c?.conversation ?? []; if (heads.length < 2) continue; const cid = c.composerId ?? k.slice(13);
      const o = { id: cid, name: c.name ?? null, at: time(c.createdAt), cwd: where.get(cid) ?? null, model: c.modelConfig?.modelName ?? null, kids: [...new Set([...(c.subComposerIds ?? []), ...(c.subagentComposerIds ?? [])])], said: [], runs: [], items: {}, commands: {}, tools: {}, aborted: c.status === 'aborted' }; let run = null, last = o.at;
      for (const h of heads) { const b = h.text !== undefined || h.toolFormerData ? h : get(`bubbleId:${cid}:${h.bubbleId}`); if (!b) continue; const at = time(b.createdAt) ?? time(b.timingInfo?.clientStartTime) ?? time(b.timingInfo?.clientRpcSendTime); if (at) last = at; if (!o.cwd && typeof b.workspaceProjectDir === 'string') o.cwd = b.workspaceProjectDir;
        if (b.type === 1) { const t = (b.text ?? '').trim(); if (t || b.images?.length) o.said.push({ id: b.bubbleId, at: at ?? last, text: t || '[image]', n: b.images?.length ?? 0 }); o.items.user_message = (o.items.user_message ?? 0) + 1; run = at ? { a: at, b: at, message: t || b.images?.length ? b.bubbleId : null, model: b.modelInfo?.modelName ?? null, times: [] } : null; if (run) o.runs.push(run); continue; }
        const end = Math.max(at ?? 0, time(b.timingInfo?.clientSettleTime) ?? 0, time(b.timingInfo?.clientEndTime) ?? 0); if (run && end > run.b) { run.b = end; run.times.push(end); } if (run) run.model ??= b.modelInfo?.modelName ?? null;
        const tool = b.toolFormerData?.name; if (tool) { const kind = TOOL(tool); o.items[kind] = (o.items[kind] ?? 0) + 1; if (kind === 'command_execution') { const a = parse(b.toolFormerData.rawArgs ?? b.toolFormerData.params ?? '')?.command; if (a) for (const p of programs(String(a))) o.commands[p] = (o.commands[p] ?? 0) + 1; } else o.tools[tool] = (o.tools[tool] ?? 0) + 1; } else if (b.text) o.items.assistant_message = (o.items.assistant_message ?? 0) + 1; else if (b.thinking) o.items.reasoning = (o.items.reasoning ?? 0) + 1;
      }
      out.push(o);
    }
    return out;
  } finally { db.close(); }
}

export async function read(at, { claimed = new Set() } = {}) {
  const B = book(id, 'cursor'), where = await folders(at.user), shards = Math.max(1, Math.min(5, os.cpus().length >> 1)), chats = (await Promise.all(Array.from({ length: shards }, (_, shard) => work('cursor', 'readChats', { db: at.db, folders: where, shard, shards })))).flat().filter((c) => !claimed.has(c.id) && (c.said.length || c.runs.length)).sort((a, b) => a.at - b.at), dad = new Map(), made = new Map(), ids = new Set(chats.map((c) => c.id)); for (const c of chats) for (const k of c.kids) if (ids.has(k) && k !== c.id) dad.set(k, c.id);
  for (const c of [...chats].sort((a, b) => dad.has(a.id) - dad.has(b.id))) {
    const p = dad.get(c.id), a = c.said[0]?.at ?? c.at, name = (m) => (m === 'default' ? 'cursor-auto' : m), model = name(c.runs.find((r) => r.model)?.model ?? c.model), t = B.thread({ id: c.id, title: titleOf(c.name || c.said[0]?.text), cwd: c.cwd, at: a, end: c.runs.at(-1)?.b ?? a, parent: made.has(p) ? p : null, model });
    if (!t.parentId) for (const m of c.said) B.say(t, { id: m.id, at: m.at, text: m.text, attachments: m.n }); const runs = c.runs.filter((r) => r.b > r.a).map((r, i, l) => B.run(t, { a: r.a, b: r.b, model: name(r.model) ?? model, status: c.aborted && i === l.length - 1 ? 'interrupted' : 'completed', message: r.message && !t.parentId ? B.id('m:' + r.message) : null, times: r.times }));
    B.count(t, c.items); B.commands(c.commands, c.tools); made.set(c.id, { t, runs }); if (t.parentId) { const d = made.get(p), x = runs[0]?.startedAt ?? a; B.sub(d.t, t, { run: d.runs.find((r) => r.startedAt <= x && r.completedAt >= x), a: x, b: runs.at(-1)?.completedAt ?? x, about: c.said[0]?.text ?? '', native: c.id }); }
  }
  return B.raw;
}
