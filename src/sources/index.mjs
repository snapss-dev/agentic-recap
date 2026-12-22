// Every app this tool can read, and how their histories become one.
// T3 Code comes first: it runs the other apps, so any session it knows is its own and is skipped everywhere else.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, blank } from './common.mjs';
import * as claude from './claude.mjs';
import * as codex from './codex.mjs';
import * as cursor from './cursor.mjs';
import * as antigravity from './antigravity.mjs';
import * as opencode from './opencode.mjs';

export const SOURCES = [claude, codex, cursor, antigravity, opencode];
export const APPS = { t3: 'T3 Code', ...Object.fromEntries(SOURCES.map((s) => [s.id, s.name])) };

const clean = (p) => p.replace(/^\\\\\?\\/, '').replace(/\\/g, '/').replace(/\/+$/, ''), low = (p) => clean(p).toLowerCase(), repo = new Map();
// The folder a session belongs to: the repository around it, with worktrees folded into the project they came from.
export function placeOf(cwd) {
  if (!cwd) return null; if (repo.has(cwd)) return repo.get(cwd); let p = clean(cwd); const home = low(HOME()); const tree = /^(.+?)\/\.(?:claude|cursor|git)\/worktrees\/.+$/.exec(p) ?? null, far = /\/\.(?:codex\/worktrees\/[^/]+|cursor\/worktrees|t3\/worktrees)\/([^/]+)/.exec(p); let title = null;
  if (tree && low(tree[1]) !== home) p = tree[1]; else if (far) { p = '~worktree/' + far[1]; title = far[1]; }
  if (!far) { let q = p; for (let i = 0; i < 12 && low(q) !== home && q.length > 3; i++) { let git = null; try { git = fs.statSync(path.join(q, '.git')); } catch {} if (git) { p = q; if (git.isFile()) { const m = /gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees/.exec((() => { try { return fs.readFileSync(path.join(q, '.git'), 'utf8'); } catch { return ''; } })()); if (m) p = clean(m[1]); } break; } const up = q.slice(0, q.lastIndexOf('/')); if (!up || up === q) break; q = up; } }
  const l = low(p); if (title) {} else if (l === home || l === home + '/desktop' || l === home + '/documents') title = 'No project'; else if (/\/(?:temp|tmp)(?:\/|$)|^\/(?:private\/)?var\/folders\//.test(l)) title = 'Scratch'; else if (l.startsWith(home + '/documents/codex/')) title = 'Codex chats'; else title = p.split('/').at(-1);
  const r = { root: l, title }; repo.set(cwd, r); return r;
}

const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function merge(parts) {
  const out = blank(), byRoot = new Map(), byName = new Map(), add = (p) => { out.projects.push(p); if (p.root) byRoot.set(low(p.root), p); if (!byName.has(flat(p.title))) byName.set(flat(p.title), p); if (p.root && !byName.has(flat(clean(p.root).split('/').at(-1)))) byName.set(flat(clean(p.root).split('/').at(-1)), p); return p; };
  for (const { app, raw } of parts) {
    for (const p of raw.projects) add(p);
    for (const t of raw.threads) { t.app ??= app; if (t.projectId) continue; const at = placeOf(t.cwd) ?? { root: null, title: 'No project' }; t.projectId = (byRoot.get(at.root) ?? byName.get(flat(at.title)) ?? add({ id: `folder:${flat(at.title) || 'other'}`, title: at.title, root: at.root, createdAt: t.createdAt, deleted: false })).id; delete t.cwd; }
    for (const k of ['threads', 'providerThreads', 'subagents', 'runs', 'turns', 'errors', 'checkpoints']) for (const x of raw[k] ?? []) out[k].push(x);
    Object.assign(out.activity, raw.activity); Object.assign(out.items, raw.items); for (const m of raw.messages.mine) out.messages.mine.push(m); for (const k in out.messages.agent) out.messages.agent[k] += raw.messages.agent?.[k] ?? 0;
    for (const k of ['handoffs', 'plans']) out.extras[k] += raw.extras?.[k] ?? 0; out.extras.scheduled.push(...(raw.extras?.scheduled ?? []));
    for (const k of ['commands', 'tools']) for (const c in raw.commands?.[k] ?? {}) out.commands[k][c] = (out.commands[k][c] ?? 0) + raw.commands[k][c]; out.commands.sampled += raw.commands?.sampled ?? 0; out.commands.span += raw.commands?.span ?? 0; out.commands.full &&= raw.commands?.full ?? true;
  }
  // Codex and Claude Code say when a program started them. The others do not, but a program opens every session with the same words.
  const byProgram = new Set(out.threads.filter((t) => t.app !== 't3' && t.createdBy === 'agent' && !t.relation && t.title.length > 11).map((t) => t.title)), flip = new Set(out.threads.filter((t) => !['t3', 'codex', 'claude'].includes(t.app) && t.createdBy === 'user' && byProgram.has(t.title)).map((t) => t.id));
  if (flip.size) { for (const t of out.threads) if (flip.has(t.id)) t.createdBy = 'agent'; out.messages.mine = out.messages.mine.filter((m) => !flip.has(m.threadId)); }
  const ids = new Map(out.threads.map((t) => [t.id, t])); for (const t of out.threads) { let r = t, n = 0; while (r.parentId && ids.has(r.parentId) && n++ < 50) r = ids.get(r.parentId); t.rootId = r.id; } return out;
}
