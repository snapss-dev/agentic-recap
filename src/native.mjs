// Usage of provider-native subagents (Claude's Agent and Workflow tools, Antigravity's subagents).
// T3 Code's database keeps tokens for main agents only, so these come from the usage cache it keeps
// next to the database, else from the transcripts themselves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const add = (o, model, r) => {
  const t = (o.models[model] ??= { fresh: 0, cached: 0, write: 0, write1h: 0, output: 0, reasoning: 0, calls: 0 });
  t.fresh += r.fresh; t.cached += r.cached; t.write += r.write; t.write1h += r.write1h; t.output += r.output; t.reasoning += r.reasoning; t.calls++;
  o.t0 = Math.min(o.t0, r.at); o.t1 = Math.max(o.t1, r.at);
};
const blank = (extra) => ({ models: {}, t0: Infinity, t1: -Infinity, ...extra });
const AGENT = /([0-9a-f-]{36})[\\/]subagents[\\/](?:workflows[\\/](wf_[^\\/]+)[\\/])?agent-([0-9a-z]+)\.jsonl$/i;

function readScanCache(userdata) {
  let best = null;
  for (const f of fs.readdirSync(userdata)) {
    const m = /^usage-scan-cache-v(\d+)\.json$/.exec(f);
    if (m && (!best || +m[1] > best.v)) best = { v: +m[1], f: path.join(userdata, f) };
  }
  if (!best) return null;
  const parts = [JSON.parse(fs.readFileSync(best.f, 'utf8'))];
  try { for (const line of fs.readFileSync(best.f + '.changes', 'utf8').split('\n')) if (line.trim()) parts.push(JSON.parse(line)); } catch {}
  return parts;
}

export function collectUsage({ userdata }) {
  const agents = new Map(), sessions = new Map(), seen = new Set();
  let parts = null;
  try { parts = readScanCache(userdata); } catch {}
  const files = new Map();
  for (const p of parts ?? []) for (const [f, x] of Object.entries(p.files ?? {})) files.set(f, { x, models: p.models, sessions: p.sessions });
  for (const [f, { x, models, sessions: ids }] of files) {
    const a = AGENT.exec(f);
    for (const r of x.r ?? []) {
      if (!Array.isArray(r) || seen.has(r[8])) continue;
      seen.add(r[8]);
      const model = typeof r[1] === 'number' ? models[r[1]] : r[1], sid = typeof r[2] === 'number' ? ids[r[2]] : r[2];
      const row = { at: r[0], fresh: r[3] ?? 0, cached: r[4] ?? 0, write: r[5] ?? 0, output: r[6] ?? 0, reasoning: r[7] ?? 0, write1h: Math.min(r[13] ?? 0, r[5] ?? 0) };
      if (a) {
        let o = agents.get(a[3]);
        if (!o) agents.set(a[3], (o = blank({ id: a[3], session: a[1], workflow: a[2] ?? null, file: f })));
        add(o, model, row);
      } else {
        let o = sessions.get(sid);
        if (!o) sessions.set(sid, (o = blank({ provider: x.p })));
        add(o, model, row);
      }
    }
  }
  const conversations = new Map();
  try {
    const c = JSON.parse(fs.readFileSync(path.join(userdata, 'usage-antigravity-cache-v1.json'), 'utf8')), done = new Set(), names = new Map();
    // Some replies carry only a numeric model id. Any conversation that knows its name settles it for all.
    for (const v of Object.values(c.databases ?? {})) for (const [id, s] of v.m ?? []) if (s != null && c.strings[s]) names.set(id, c.strings[s]);
    for (const [f, v] of Object.entries(c.databases ?? {})) {
      const id = path.basename(f.replaceAll('\\', '/'), '.db'), o = blank({ provider: 'antigravity' });
      for (const r of v.c ?? []) {
        const keys = r[12] ?? [r[8]];
        if (keys.some((k) => done.has(k))) continue; // one reply is listed under several keys
        keys.forEach((k) => done.add(k));
        add(o, c.strings[r[1]] || names.get(r[9]) || `antigravity-model-${r[9]}`, { at: r[0], fresh: r[3], cached: r[4], write: r[5], output: r[6], reasoning: r[7], write1h: 0 });
      }
      if (Number.isFinite(o.t0)) conversations.set(id, o);
    }
  } catch {}
  return { agents, sessions, conversations, cache: !!parts };
}

function claudeHomes(userdata) {
  const homes = new Set([process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), '.claude')].filter(Boolean));
  try {
    const s = JSON.parse(fs.readFileSync(path.join(userdata, 'settings.json'), 'utf8'));
    for (const i of Object.values(s.providerInstances ?? {})) { const h = i?.config?.homePath ?? i?.homePath; if (h) homes.add(h.replace(/^~/, os.homedir())); }
  } catch {}
  const real = new Set();
  for (const h of homes) try { real.add(fs.realpathSync(path.join(h, 'projects'))); } catch {}
  return [...real];
}

// Reads one transcript. Only used for agents the cache does not know.
export function readTranscript(file) {
  const o = blank({ file }), seen = new Set();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    const m = j.message, u = m?.usage, key = `${m?.id}:${j.requestId}`;
    if (!u || !m.model || m.model === '<synthetic>' || seen.has(key)) continue;
    seen.add(key);
    const w = u.cache_creation_input_tokens ?? 0;
    add(o, m.model, { at: Date.parse(j.timestamp), fresh: u.input_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, write: w, write1h: Math.min(w, u.cache_creation?.ephemeral_1h_input_tokens ?? 0), output: u.output_tokens ?? 0, reasoning: 0 });
  }
  return Number.isFinite(o.t0) ? o : null;
}

export function matchNative({ raw, usage, userdata, maxRead = 400 }) {
  const byThread = new Map(raw.threads.map((t) => [t.id, t])), native = new Map(), out = new Map();
  for (const p of raw.providerThreads) { if (!native.has(p.threadId)) native.set(p.threadId, new Set()); native.get(p.threadId).add(p.nativeId); }
  const sessionsOf = (id) => { for (let n = 0; id && n < 8; n++) { if (native.has(id)) return native.get(id); id = byThread.get(id)?.parentId; } return new Set(); };

  const label = (a) => {
    if (a.label !== undefined) return a.label;
    try { a.label = JSON.parse(fs.readFileSync(a.file.replace(/\.jsonl$/, '.meta.json'), 'utf8')).description ?? null; } catch { a.label = null; }
    return a.label;
  };
  const flows = new Map();
  for (const a of usage.agents.values()) if (a.workflow) { if (!flows.has(a.session)) flows.set(a.session, []); flows.get(a.session).push(a); }

  const taken = new Set(), later = [];
  const rows = raw.subagents.filter((s) => s.origin === 'provider_native').sort((a, b) => a.startedAt - b.startedAt);
  for (const s of rows) {
    if (s.driver === 'antigravity') { const c = s.conversation && usage.conversations.get(s.conversation); if (c) out.set(s.id, c); continue; }
    if (s.driver !== 'claudeAgent') continue;
    const direct = usage.agents.get(s.nativeId);
    if (direct) { out.set(s.id, direct); taken.add(direct); continue; }
    if (!/:agent:\d+$/.test(s.nativeId ?? '')) { later.push(s); continue; }
    const end = s.completedAt ?? s.startedAt + 9e5;
    const near = [...sessionsOf(s.threadId)].flatMap((id) => flows.get(id) ?? []).filter((a) => !taken.has(a) && a.t0 >= s.startedAt - 5000 && a.t0 <= end + 5000);
    const gap = (a) => Math.abs(a.t0 - s.startedAt) + Math.abs(a.t1 - end);
    near.sort((a, b) => (label(b) === s.title) - (label(a) === s.title) || gap(a) - gap(b));
    if (near[0]) { out.set(s.id, near[0]); taken.add(near[0]); }
  }
  // Anything the cache missed: read its transcript, newest first, within reason.
  if (later.length) {
    const roots = claudeHomes(userdata), dirs = new Map();
    for (const r of roots) try { for (const d of fs.readdirSync(r)) dirs.set(path.join(r, d), true); } catch {}
    let read = 0;
    for (const s of later.reverse()) {
      if (read >= maxRead) break;
      if (!/^[0-9a-f]{12,}$/i.test(s.nativeId ?? '')) continue;
      for (const sid of sessionsOf(s.threadId)) for (const d of dirs.keys()) {
        const f = path.join(d, sid, 'subagents', `agent-${s.nativeId}.jsonl`);
        if (!out.has(s.id) && fs.existsSync(f)) { read++; const t = readTranscript(f); if (t) out.set(s.id, t); }
      }
    }
  }
  return out;
}
