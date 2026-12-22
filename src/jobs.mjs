// The read jobs. Each runs in its own worker with its own read-only connection.
import { openReadOnly } from './db.mjs';

const P = 'orchestration_v2_projection_';
const ms = (s) => { if (!s) return null; const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const J = (col, p) => `json_extract(${col},'$.${p}')`;

const slice = (db, table, shard, shards) => {
  const [{ lo, hi }] = db.all(`select min(rowid) lo, max(rowid) hi from ${table}`);
  if (lo == null) return [0, -1];
  const n = hi - lo + 1;
  return [lo + Math.floor((n * shard) / shards), lo + Math.floor((n * (shard + 1)) / shards) - 1];
};

const effortOf = (sel) => {
  for (const o of sel?.options ?? []) if (/effort|thought_level|reasoning/i.test(o?.id ?? '') && typeof o.value === 'string') return o.value;
  return null;
};

export const JOBS = {
  async threads(db) {
    const projects = db.has('projection_projects')
      ? db.all('select project_id id, title, workspace_root root, created_at c, deleted_at d from projection_projects').map((r) => ({ id: r.id, title: r.title, root: r.root, createdAt: ms(r.c), deleted: !!r.d }))
      : [];
    const threads = [];
    for (const r of db.each(`select thread_id id, project_id p, title, created_at c, updated_at u, archived_at a, deleted_at d, payload_json j from ${P}threads`)) {
      const j = parse(r.j) ?? {};
      threads.push({
        id: r.id, projectId: r.p, title: r.title, createdAt: ms(r.c), updatedAt: ms(r.u), archived: !!r.a, deleted: !!r.d,
        createdBy: j.createdBy ?? 'user', source: j.creationSource ?? null, relation: j.lineage?.relationshipToParent ?? null,
        parentId: j.lineage?.parentThreadId ?? null, rootId: j.lineage?.rootThreadId ?? r.id,
        model: j.modelSelection?.model ?? null, effort: effortOf(j.modelSelection), instanceId: j.providerInstanceId ?? null,
        worktree: !!j.worktreePath, prs: j.pullRequests?.length ?? 0, issues: j.issues?.length ?? 0,
      });
    }
    const providerThreads = db.all(`select provider_thread_id id, thread_id t, driver, ${J('payload_json', 'nativeThreadRef.nativeId')} n from ${P}provider_threads`)
      .map((r) => ({ id: r.id, threadId: r.t, driver: r.driver, nativeId: r.n }));
    return { projects, threads, providerThreads };
  },

  async subagents(db) {
    const out = [];
    for (const r of db.each(`select subagent_id id, thread_id t, run_id r, origin, driver, child_thread_id c, status, started_at s, completed_at e,
        ${J('payload_json', 'title')} title, ${J('payload_json', 'model')} model, ${J('payload_json', 'modelSelection')} sel,
        length(${J('payload_json', 'prompt')}) pl, length(${J('payload_json', 'result')}) rl, ${J('payload_json', 'nativeTaskRef.nativeId')} n, substr(${J('payload_json', 'prompt')},1,900) about
        from ${P}subagents`)) {
      const sel = parse(r.sel);
      // Antigravity names the subagent's own conversation inside its item ids.
      const step = r.origin === 'provider_native' && r.driver === 'antigravity' && r.c
        ? db.all(`select turn_item_id i from ${P}turn_items where thread_id=? and turn_item_id like '%transcript%' limit 1`, r.c)[0]?.i : null;
      out.push({ id: r.id, threadId: r.t, runId: r.r, origin: r.origin, driver: r.driver, childId: r.c, status: r.status, startedAt: ms(r.s), completedAt: ms(r.e),
        title: r.title, model: r.model ?? sel?.model ?? null, effort: effortOf(sel), promptChars: r.pl ?? 0, resultChars: r.rl ?? 0, nativeId: r.n, about: r.about ?? '',
        conversation: step ? /transcript(?:%3A|:)([0-9a-f-]{36})/i.exec(step)?.[1] ?? null : null });
    }
    return out;
  },

  async runs(db) {
    const out = [];
    for (const r of db.each(`select run_id id, thread_id t, ordinal o, status, requested_at q, completed_at e,
        ${J('payload_json', 'startedAt')} s, ${J('payload_json', 'modelSelection')} sel, ${J('payload_json', 'userMessageId')} m, provider_instance_id i
        from ${P}runs`)) {
      const sel = parse(r.sel);
      out.push({ id: r.id, threadId: r.t, ordinal: r.o, status: r.status, requestedAt: ms(r.q), startedAt: ms(r.s) ?? ms(r.q), completedAt: ms(r.e),
        model: sel?.model ?? null, effort: effortOf(sel), instanceId: r.i ?? sel?.instanceId ?? null, messageId: r.m });
    }
    return out;
  },

  async activity(db, { shard = 0, shards = 1, over = 3 * 36e5, gap = 36e5 } = {}) {
    // Long runs are checked step by step: silence of an hour or more is a stall, not work.
    const runs = [];
    for (const r of db.each(`select run_id id, status, requested_at q, completed_at e, ${J('payload_json', 'startedAt')} s from ${P}runs where status not in ('cancelled','queued')`)) {
      const a = ms(r.s) ?? ms(r.q), b = ms(r.e);
      if (a && b && b - a >= over) runs.push({ id: r.id, a, b });
    }
    const out = {};
    for (let i = shard; i < runs.length; i += shards) {
      const { id, a, b } = runs[i];
      const times = db.all(`select type y, updated_at u from ${P}turn_items where run_id=?`, id).filter((x) => x.y !== 'checkpoint').map((x) => ms(x.u)).filter((t) => t && t >= a && t <= b).sort((x, y) => x - y);
      const parts = []; let from = a, last = a;
      for (const t of [...times, b]) { if (t - last > gap) { parts.push([from, last]); from = t; } last = t; }
      parts.push([from, last]);
      out[id] = { steps: times.length, parts: parts.filter(([x, y]) => y > x) };
    }
    return out;
  },

  async turns(db) {
    const run = new Map(db.all(`select attempt_id a, run_id r from ${P}run_attempts`).map((r) => [r.a, r.r]));
    const out = [];
    for (const r of db.each(`select thread_id t, provider_thread_id p, run_attempt_id a, status, started_at s, completed_at e,
        ${J('payload_json', 'nativeTurnRef.driver')} driver, ${J('payload_json', 'turnTokenUsage')} u, ${J('payload_json', 'tokenUsage')} c from ${P}provider_turns`)) {
      const u = parse(r.u), c = parse(r.c);
      out.push({ threadId: r.t, providerThreadId: r.p, runId: run.get(r.a) ?? null, driver: r.driver, status: r.status, startedAt: ms(r.s), completedAt: ms(r.e),
        input: u?.inputTokens ?? null, cached: u?.cachedInputTokens ?? 0, cacheWrite: u?.cacheCreationTokens ?? 0, output: u?.outputTokens ?? 0, reasoning: u?.reasoningTokens ?? 0,
        models: u?.models ?? null, usage: u?.usageStatus ?? null, ctxUsed: c?.usedTokens ?? null, ctxMax: c?.maxTokens ?? null });
    }
    return out;
  },

  async messages(db) {
    // Keep text only for messages a person typed. Briefs that agents wrote for agents are only counted.
    const mine = [], agent = { count: 0, chars: 0, notifications: 0 };
    for (const r of db.each(`select message_id id, thread_id t, run_id r, created_at c, ${J('payload_json', 'createdBy')} b, ${J('payload_json', 'creationSource')} s,
        json_type(payload_json,'$.notification') n, json_array_length(payload_json,'$.attachments') a,
        case when ${J('payload_json', 'createdBy')}='user' then ${J('payload_json', 'text')} end x, length(${J('payload_json', 'text')}) l
        from ${P}messages where role='user'`)) {
      if (r.b === 'user' && r.n !== 'object' && r.s !== 'server') mine.push({ id: r.id, threadId: r.t, runId: r.r, at: ms(r.c), source: r.s, text: r.x ?? '', attachments: r.a ?? 0 });
      else if (r.n === 'object') agent.notifications++;
      else { agent.count++; agent.chars += r.l ?? 0; }
    }
    return { mine, agent };
  },

  async items(db, { shard = 0, shards = 1 } = {}) {
    // Answered from the covering index on (thread_id, type, status): no row is read.
    const byThread = {}, ids = db.all(`select thread_id t from ${P}threads order by thread_id`).map((r) => r.t);
    const at = (i) => ids[Math.floor((i * ids.length) / shards)];
    const lo = shard === 0 ? '' : at(shard), hi = shard === shards - 1 ? '\u{10ffff}' : at(shard + 1);
    for (const r of db.each(`select thread_id t, type y, status s, count(*) n from ${P}turn_items ${db.index(P + 'turn_items_thread_type_idx') ? `indexed by ${P}turn_items_thread_type_idx` : ''} where thread_id >= ? and thread_id < ? group by thread_id, type, status`, lo, hi)) {
      const o = (byThread[r.t] ??= {});
      o[r.y] = (o[r.y] ?? 0) + r.n;
      if (r.s === 'failed') o['failed:' + r.y] = (o['failed:' + r.y] ?? 0) + r.n;
    }
    return byThread;
  },

  async errors(db) {
    return db.all(`select thread_id t, run_id r, updated_at u, ${J('payload_json', 'failure.class')} c from ${P}turn_items where type='error' and status='failed'`)
      .map((r) => ({ threadId: r.t, runId: r.r, at: ms(r.u), kind: r.c }));
  },

  async checkpoints(db, { shard = 0, shards = 1 } = {}) {
    const out = [], [lo, hi] = slice(db, P + 'checkpoints', shard, shards);
    for (const r of db.each(`select thread_id t, run_id r, captured_at c, ${J('payload_json', 'files')} f from ${P}checkpoints where rowid between ? and ? and json_array_length(payload_json,'$.files')>0`, lo, hi)) {
      out.push({ threadId: r.t, runId: r.r, at: ms(r.c), files: (parse(r.f) ?? []).map((f) => [f.path, f.additions ?? 0, f.deletions ?? 0, f.kind ?? '']) });
    }
    return out;
  },

  async extras(db) {
    const count = (t) => (db.has(t) ? db.all(`select count(*) n from ${t}`)[0].n : 0);
    return {
      handoffs: count(P + 'context_handoffs'), plans: count(P + 'plans'), scheduled: db.has('scheduled_tasks') ? db.all('select title, run_count n, created_at c from scheduled_tasks').map((r) => ({ title: r.title, runs: r.n, at: ms(r.c) })) : [],
    };
  },

  async commands(db, { sample = 40000, shard = 0, shards = 1 } = {}) {
    // What agents actually ran. Small databases are read in full, large ones by an even spread of row ids.
    const [{ lo: first, hi: last }] = db.all(`select min(rowid) lo, max(rowid) hi from ${P}turn_items`);
    if (first == null) return { sampled: 0, span: 0, full: true, commands: {}, tools: {} };
    const total = last - first + 1, full = total <= sample * 1.5, commands = {}, tools = {};
    const lo = first + Math.floor((total * shard) / shards), span = Math.floor((total * (shard + 1)) / shards) - Math.floor((total * shard) / shards);
    sample = Math.ceil(sample / shards);
    let sampled = 0;
    const take = (r) => {
      sampled++;
      if (r.y === 'command_execution' && r.x) for (const c of programs(String(r.x))) commands[c] = (commands[c] ?? 0) + 1;
      if (r.y === 'dynamic_tool' && r.n) tools[r.n] = (tools[r.n] ?? 0) + 1;
    };
    const cols = `type y, ${J('payload_json', 'input.command')} x1, ${J('payload_json', 'command')} x2, ${J('payload_json', 'input')} x3, ${J('payload_json', 'toolName')} n1, ${J('payload_json', 'title')} n2`;
    const row = (r) => take({ y: r.y, x: r.x1 ?? r.x2 ?? (typeof r.x3 === 'string' && !r.x3.startsWith('{') ? r.x3 : null), n: r.n1 ?? r.n2 });
    if (full) for (const r of db.each(`select ${cols} from ${P}turn_items where rowid between ? and ? and type in ('command_execution','dynamic_tool')`, lo, lo + span - 1)) row(r);
    else {
      const chunk = 40, starts = Math.floor(sample / chunk), step = span / starts;
      for (let i = 0; i < starts; i++) {
        const from = Math.floor(lo + i * step);
        for (const r of db.all(`select ${cols} from ${P}turn_items where rowid between ? and ?`, from, from + chunk - 1)) row(r);
      }
    }
    return { sampled, full, span, commands, tools };
  },
};

const SKIP = new Set(['cd', 'echo', 'set', 'export', 'then', 'do', 'done', 'if', 'fi', 'for', 'while', 'else', 'true', 'false', 'sudo', 'time', 'exit', 'function', 'return', 'foreach', 'try', 'catch', 'finally', 'in', 'local', 'wait', 'printf', 'test', 'esac', 'case', 'break', 'continue', 'param', 'elif', 'until', 'shift', 'read', 'eval', 'source', 'env', 'exec']);
export function programs(cmd) {
  const found = new Set();
  const shell = /^\s*(?:"[^"]*?|[^\s"]*?)(?:pwsh|powershell|bash|zsh|sh)(?:\.exe)?"?\s+(?:-\w+\s+)*?(?:-Command|-l?c)\s+(['"])([\s\S]*)\1\s*$/i.exec(cmd);
  if (shell) cmd = shell[2]; // the shell is only the wrapper
  const line = cmd.replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, '').replace(/(^|[;&|\n]\s*)&?\s*"([^"\n]+\.(?:exe|cmd|bat))"/gi, (_, a, b) => a + b.replace(/^.*[\\/]/, '')).replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '\u0001');
  for (const part of line.split(/\n|&&|\|\||[;|]/)) {
    let w = part.trim().replace(/^[({&\s]+/, '').replace(/^(?:\w+=\S*\s+)+/, '').split(/\s+/)[0] ?? '';
    w = w.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|ps1|sh)$/i, '').toLowerCase();
    if (/^[a-z][\w.-]{0,28}$/.test(w) && !SKIP.has(w)) found.add(w);
  }
  return found;
}

export async function runJob(name, file, args) {
  const db = await openReadOnly(file);
  try { return await JOBS[name](db, args ?? {}); } finally { db.close(); }
}
