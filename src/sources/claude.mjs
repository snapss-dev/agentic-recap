// Claude Code: one JSONL file per session in ~/.claude/projects, subagents next to it, and every prompt in history.jsonl.
// Claude Code deletes session files after 30 days unless told otherwise; the prompts stay longer. Those sessions keep their messages but not their work.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, setting, book, lines, parse, real, share, time, titleOf, walk } from './common.mjs';
import { programs } from '../jobs.mjs';

export const id = 'claude', name = 'Claude Code';
const UUID = /([0-9a-f]{8}-[0-9a-f-]{27})/i, AGENT = /([0-9a-f-]{36})[\\/]subagents[\\/](?:.*[\\/])?agent-([\w-]+)\.jsonl$/i;

export function find() {
  const h = HOME(), bases = new Set([...(setting('CLAUDE_CONFIG_DIR') ?? '').split(','), path.join(h, '.claude'), path.join(h, '.config', 'claude')].filter(Boolean));
  try { for (const d of fs.readdirSync(h)) if (/^\.claude-[\w-]+$/.test(d)) bases.add(path.join(h, d)); } catch {}
  const projects = [...new Set([...bases].map((b) => real(path.join(b, 'projects'))).filter(Boolean))], history = [...new Set([...bases].map((b) => real(path.join(b, 'history.jsonl'))).filter(Boolean))];
  return projects.length || history.length ? { projects, history } : null;
}

const SKIP = /^\{"type":"(?!user|assistant|system|summary|custom-title|ai-title)[^"]*"/, INJECTED = /^\s*(?:<(?!command-name|command-message)[a-z][\w-]*[ >]|\[Request interrupted|Caveat: |This session is being continued)/i;
const TOOL = { Bash: 'command_execution', PowerShell: 'command_execution', Edit: 'file_change', Write: 'file_change', MultiEdit: 'file_change', NotebookEdit: 'file_change', WebSearch: 'web_search', WebFetch: 'web_search', Agent: 'subagent', Task: 'subagent' };

// Text a person typed, or null when the row is a tool result or something the app put there.
function typed(j) {
  const c = j.message?.content; if (j.isMeta || j.isCompactSummary || j.toolUseResult !== undefined) return null; if (j.origin?.kind && j.origin.kind !== 'human') return null;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? (c.some((x) => x.type === 'tool_result') ? null : c.filter((x) => x.type === 'text' && !INJECTED.test(x.text)).map((x) => x.text).join('\n')) : null; if (!text?.trim()) return null;
  const cmd = /<command-name>\/?([^<]+)<\/command-name>/.exec(text); if (cmd) { const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim(); return `/${cmd[1].trim()}${args ? ' ' + args : ''}`; }
  return INJECTED.test(text) ? null : text;
}

export function readFiles({ files }) {
  return files.map((file) => {
    const o = { file, session: null, cwd: null, entry: null, title: null, first: null, a: null, b: null, runs: [], said: [], use: [], items: {}, commands: {}, tools: {}, errors: [], side: {}, model: null, effort: null }, add = (k, n = 1) => { o.items[k] = (o.items[k] ?? 0) + n; }, main = !AGENT.test(file), seen = new Map(); let run = null, idle = true;
    const open = (at, m) => { run = { a: at, b: at, message: m, status: 'completed', model: null, times: [] }; o.runs.push(run); idle = false; };
    const touch = (at) => { if (!at) return; o.a ??= at; o.b = Math.max(o.b ?? at, at); if (run && !idle && at >= run.b) { if (at - (run.times.at(-1) ?? run.a) > 3e5) run.times.push(at); run.b = at; } };
    try { lines(file, (buf) => {
      const head = buf.toString('latin1', 0, 48); if (head[0] !== '{' || SKIP.test(head)) return;
      if (buf.length > 3e5 && buf.includes('"tool_result"')) { const i = buf.lastIndexOf('"timestamp":"'); if (i > 0) touch(time(buf.toString('latin1', i + 13, i + 37))); return; } // a long tool result: only its time matters
      const j = parse(buf.toString('utf8')); if (!j) return; const at = time(j.timestamp);
      if (j.type === 'custom-title') { o.title = j.customTitle; o.named = true; return; } if (j.type === 'ai-title') { if (!o.named) o.title = j.aiTitle; return; } if (j.type === 'summary') { if (!o.named) o.title ??= j.summary; return; }
      o.session ??= j.sessionId; o.cwd ??= j.cwd; o.entry ??= j.entrypoint;
      if (main && j.isSidechain) { // older versions kept subagents inside the main file
        const k = j.agentId ?? j.sessionId + ':' + (j.parentUuid ? o.sideOf?.[j.parentUuid] ?? '?' : j.uuid); (o.sideOf ??= {})[j.uuid] = j.agentId ?? (j.parentUuid ? o.sideOf[j.parentUuid] ?? '?' : j.uuid); const s = (o.side[k] ??= { a: at, b: at, title: null, model: null, use: [] }); s.b = Math.max(s.b, at ?? 0); if (!s.title && j.type === 'user') s.title = typeof j.message?.content === 'string' ? j.message.content.slice(0, 400) : j.message?.content?.find?.((x) => x.type === 'text')?.text?.slice(0, 400) ?? null; usage(j, at, s.use, (m) => (s.model = m)); touch(at); return;
      }
      if (j.type === 'user') {
        const text = typed(j), c = j.message?.content, cut = !text && /\[Request interrupted/.test(typeof c === 'string' ? c : c?.[0]?.text ?? '');
        if (cut) { touch(at); if (run) run.status = 'interrupted'; idle = true; return; }
        if (text) { if (main) { o.said.push({ id: j.uuid, at, text: text.slice(0, 20000), files: Array.isArray(c) ? c.filter((x) => x.type === 'image' || x.type === 'document').length : 0, how: j.promptSource ?? null }); add('user_message'); } o.first ??= text.slice(0, 1200); if (idle || !run || at - run.b > 18e5) open(at, j.uuid); }
        else if (idle && !j.isMeta && j.toolUseResult === undefined && !(Array.isArray(c) && c.some((x) => x.type === 'tool_result'))) open(at, null); // a notification woke it up
        touch(at); return;
      }
      if (j.type === 'system') { if (j.subtype === 'compact_boundary') add('compaction'); if (j.subtype === 'api_error') { o.errors.push({ at, kind: /429|limit|quota/i.test(JSON.stringify(j.error ?? j.content ?? '')) ? 'usage_limit' : 'provider_error' }); } if (/^(turn_duration|stop_hook_summary)$/.test(j.subtype)) { touch(at); idle = true; } return; }
      if (!run || (idle && at - run.b > 2000)) open(at, null); else idle = false; touch(at); if (j.isApiErrorMessage) { o.errors.push({ at, kind: /limit|quota/i.test(JSON.stringify(j.message?.content ?? '')) ? 'usage_limit' : 'provider_error' }); run.status = 'failed'; idle = true; return; }
      usage(j, at, o.use, (m) => { run.model ??= m; o.model = m; }, o.runs.length - 1); if (j.effort) o.effort = j.effort;
      for (const x of j.message?.content ?? []) if (x.type === 'tool_use') { const k = TOOL[x.name] ?? 'dynamic_tool'; add(k); if (k === 'command_execution') for (const p of programs(String(x.input?.command ?? ''))) o.commands[p] = (o.commands[p] ?? 0) + 1; else o.tools[x.name] = (o.tools[x.name] ?? 0) + 1; } else if (x.type === 'text') add('assistant_message'); else if (x.type === 'thinking') add('reasoning');
      if (/^(end_turn|stop_sequence|max_tokens|refusal)$/.test(j.message?.stop_reason ?? '')) idle = true;
    }); } catch (e) { o.broken = String(e.message ?? e); }
    delete o.sideOf; return o;
    // A reply is written once per block, with the same usage every time, so it is kept by its id.
    function usage(j, at, list, named, r = null) { const m = j.message, u = m?.usage; if (!u || !m.model || m.model === '<synthetic>') return; named(m.model); const k = `${m.id}:${j.requestId}`, w = u.cache_creation_input_tokens ?? 0, had = seen.get(k); if (had) { had.output = Math.max(had.output, u.output_tokens ?? 0); return; } const x = { k, at, r, model: m.model, fresh: u.input_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, write: w, write1h: Math.min(w, u.cache_creation?.ephemeral_1h_input_tokens ?? 0), output: u.output_tokens ?? 0 }; seen.set(k, x); list.push(x); }
  });
}

const sumUse = (list, done, by) => { const o = new Map(); for (const x of list) { if (done.has(x.k)) continue; done.add(x.k); const k = by(x), s = o.get(k) ?? { r: x.r, model: x.model, at: x.at, fresh: 0, cached: 0, write: 0, write1h: 0, output: 0, calls: 0 }; for (const f of ['fresh', 'cached', 'write', 'write1h', 'output']) s[f] += x[f]; s.calls++; o.set(k, s); } return [...o.values()]; };

export async function read(at, { claimed = new Set(), log = () => {} } = {}) {
  const B = book(id, 'claudeAgent'), all = at.projects.flatMap((p) => walk(p, (n) => n.endsWith('.jsonl'))), owner = (f) => AGENT.exec(f)?.[1] ?? UUID.exec(path.basename(f))?.[1] ?? null, files = all.filter((f) => owner(f) && !claimed.has(owner(f)));
  const got = await share('claude', 'readFiles', files), mains = got.filter((o) => !AGENT.test(o.file)).sort((a, b) => (a.a ?? 0) - (b.a ?? 0)), subs = got.filter((o) => AGENT.test(o.file)), byId = new Map(), done = new Set(), heard = new Set(); let left = 0;
  for (const o of mains) {
    const key = owner(o.file); if (!o.a || (!o.said.length && !o.use.length)) continue; if (/^t3-?code/i.test(o.entry ?? '')) { left++; continue; } // T3 Code started it, and its thread is gone on purpose
    const by = /^sdk|headless/i.test(o.entry ?? '') ? 'agent' : 'user', said = o.said.filter((m) => !heard.has(m.id)); said.forEach((m) => heard.add(m.id)); if (o.said.length && !said.length && !o.use.some((u) => !done.has(u.k))) continue; // a resumed copy
    const t = B.thread({ id: key, title: o.title ? titleOf(o.title) : titleOf(o.said.length ? o.said.map((m) => m.text) : o.first), cwd: o.cwd, at: said[0]?.at ?? o.a, end: o.b, by, model: o.model, effort: o.effort }), fresh = new Set(said.map((m) => m.id)), runs = o.runs.map((r) => (r.b > r.a && (!r.message || fresh.has(r.message)) && r.a >= t.createdAt - 6e4 ? B.run(t, { a: r.a, b: r.b, status: r.status, model: r.model ?? o.model, message: r.message && by === 'user' ? B.id('m:' + r.message) : null, times: r.times }) : null));
    if (by === 'user') for (const m of said) B.say(t, { id: m.id, at: m.at, text: m.text, attachments: m.files }); for (const u of sumUse(o.use, done, (x) => x.r + '|' + x.model)) B.usage(t, runs[u.r], u.model, u);
    B.count(t, o.items); B.commands(o.commands, o.tools); for (const e of o.errors) B.raw.errors.push({ threadId: t.id, runId: null, ...e }); byId.set(key, { t, runs: runs.filter(Boolean) });
    for (const [k, s] of Object.entries(o.side)) child(key, `${key}/${k}`, titleOf(s.title), s.a, s.b, s.model, s.use, {}, s.title ?? '');
  }
  for (const o of subs) { const [, parent, agent] = AGENT.exec(o.file), meta = parse(fs.existsSync(o.file.replace(/\.jsonl$/, '.meta.json')) ? fs.readFileSync(o.file.replace(/\.jsonl$/, '.meta.json'), 'utf8') : 'null'); if (o.a && o.use.length) child(parent, agent, meta?.description ?? titleOf(o.first), o.a, o.b, o.model, o.use, o.items, o.first ?? ''); }
  function child(parent, key, title, a, b, model, use, items, about) { const p = byId.get(parent); if (!p || !a || b <= a) return; const t = B.thread({ id: key, title, cwd: p.t.cwd, at: a, end: b, parent, model }), r = B.run(t, { a, b, model }); for (const u of sumUse(use, done, (x) => x.model)) B.usage(t, r, u.model, u); B.count(t, items); B.sub(p.t, t, { run: p.runs.find((x) => x.startedAt <= a + 2000 && x.completedAt >= a - 2000), a, b, about, native: key }); }

  // Sessions whose file is gone still have their prompts in history.jsonl.
  const old = new Map(), known = new Set(all.map(owner)); for (const f of at.history) lines(f, (b) => { const j = parse(b.toString('utf8')), t = time(j?.timestamp); if (!t || !j.display?.trim()) return; const k = j.sessionId ?? `${j.project}:${new Date(t).toISOString().slice(0, 10)}`; if (claimed.has(k) || known.has(k)) return; if (!old.has(k)) old.set(k, []); old.get(k).push({ at: t, text: j.display.replace(/\[(?:Pasted text|Image)[^\]]*\]/g, ' ').trim(), cwd: j.project, n: Object.keys(j.pastedContents ?? {}).length }); });
  let lost = 0; for (const [k, l] of old) { l.sort((a, b) => a.at - b.at); const talk = l.filter((m) => !/^\/(?:exit|quit|clear|login|logout|model|config|help|status|usage|resume|mcp|agents|permissions|doctor|cost|context|theme|terminal-setup|ide|plugin)\b/i.test(m.text)); if (!talk.length) continue; const t = B.thread({ id: k, title: titleOf(talk.map((m) => m.text)), cwd: l[0].cwd, at: l[0].at, end: l.at(-1).at, only: 'messages' }); talk.forEach((m, i) => B.say(t, { id: `${k}:${i}`, at: m.at, text: m.text, attachments: m.n })); lost++; }
  if (lost) log(`  ${lost} old sessions have only their messages left (Claude Code deletes its session files after 30 days)`); if (left) log(`  ${left} sessions belong to T3 Code threads that were deleted, left out`); return B.raw;
}
