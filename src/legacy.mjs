// Reads the database T3 Code used before its second-generation orchestrator (state.sqlite) into the same shape as extract.mjs.
import { openReadOnly } from './db.mjs';
import { programs } from './jobs.mjs';

const ms = (s) => { if (!s) return null; const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const DRIVER = { claudeCode: 'claudeAgent', claude: 'claudeAgent' };
const STATE = { completed: 'completed', error: 'failed', failed: 'failed', interrupted: 'interrupted', running: 'running', pending: 'queued' };
const ITEM = { command_execution: 'command_execution', file_change: 'file_change', web_search: 'web_search', mcp_tool_call: 'dynamic_tool', dynamic_tool_call: 'dynamic_tool', collab_agent_tool_call: 'subagent', image_view: 'dynamic_tool' };

export async function extractV1(file, { log = () => {} } = {}) {
  const began = Date.now(), db = await openReadOnly(file);
  try {
    const col = (t, c, as = c) => (db.columns(t).has(c) ? `${c} ${as}` : `null ${as}`);
    const projects = db.all('select project_id id, title, workspace_root root, created_at c, deleted_at d from projection_projects').map((r) => ({ id: r.id, title: r.title, root: r.root, createdAt: ms(r.c), deleted: !!r.d }));
    const session = new Map(db.all(`select thread_id t, provider_name p, ${col('projection_thread_sessions', 'provider_thread_id', 'n')}, status s from projection_thread_sessions`).map((r) => [r.t, r]));
    const cursor = new Map(); if (db.has('provider_session_runtime')) for (const r of db.each('select thread_id t, provider_name p, resume_cursor_json r from provider_session_runtime')) { const j = parse(r.r); cursor.set(r.t, { p: r.p, n: typeof j?.resume === 'string' ? j.resume : typeof j?.threadId === 'string' ? j.threadId : null }); }
    const threads = [], providerThreads = [], byId = new Map();
    for (const r of db.each(`select thread_id id, project_id p, title, created_at c, updated_at u, deleted_at d, ${col('projection_threads', 'archived_at', 'a')}, ${col('projection_threads', 'model_selection_json', 'j')}, ${col('projection_threads', 'model', 'm')}, worktree_path w from projection_threads`)) {
      const j = parse(r.j), o = j?.options, effort = Array.isArray(o) ? o.find((x) => /effort|reasoning/i.test(x?.id ?? ''))?.value : o?.reasoningEffort ?? o?.effort;
      const s = session.get(r.id), driver = s?.p ?? cursor.get(r.id)?.p ?? j?.provider ?? null, t = { id: r.id, projectId: r.p, title: r.title, createdAt: ms(r.c), updatedAt: ms(r.u), archived: !!r.a, deleted: !!r.d, createdBy: 'user', source: 'web', relation: null, parentId: null, rootId: r.id, model: j?.model ?? r.m ?? null, effort: effort ?? null, instanceId: null, worktree: !!r.w, prs: 0, issues: 0 };
      threads.push(t); byId.set(t.id, t); providerThreads.push({ id: 'v1:' + r.id, threadId: r.id, driver: DRIVER[driver] ?? driver, nativeId: cursor.get(r.id)?.n ?? s?.n ?? null });
    }
    const driverOf = new Map(providerThreads.map((p) => [p.threadId, p.driver]));

    const runs = [], turnRun = new Map(), ordinal = new Map();
    for (const r of db.each('select row_id i, thread_id t, turn_id u, pending_message_id m, state s, requested_at q, started_at a, completed_at e from projection_turns order by row_id')) {
      const t = byId.get(r.t); if (!t) continue; const n = (ordinal.get(r.t) ?? 0) + 1; ordinal.set(r.t, n);
      let status = STATE[r.s] ?? 'completed'; if (status === 'running' && session.get(r.t)?.s !== 'running') status = 'interrupted';
      const run = { id: 'v1:' + r.i, threadId: r.t, ordinal: n, status, requestedAt: ms(r.q), startedAt: ms(r.a) ?? ms(r.q), completedAt: ms(r.e), model: t.model, effort: t.effort, instanceId: null, messageId: r.m };
      runs.push(run); if (r.u) turnRun.set(r.t + '|' + r.u, run);
    }
    const byThread = new Map(); for (const r of runs) { if (!byThread.has(r.threadId)) byThread.set(r.threadId, []); byThread.get(r.threadId).push(r); }
    const runAt = (t, at) => { const l = byThread.get(t) ?? []; let hit = l[0] ?? null; for (const r of l) if (r.startedAt <= at + 2000) hit = r; return hit; };

    const items = {}, errors = [], commands = {}, tools = {}, usage = new Map(), tasks = new Map(), calls = new Map(), seen = new Map(), steps = new Map(); let n = 0;
    const count = (t, k) => { const o = (items[t] ??= {}); o[k] = (o[k] ?? 0) + 1; };
    for (const r of db.each("select thread_id t, turn_id u, kind k, payload_json j, created_at c from projection_thread_activities where kind in ('tool.started','tool.completed','task.started','task.completed','context-window.updated','runtime.error','context-compaction') order by created_at")) {
      if (!byId.has(r.t)) continue; const j = parse(r.j) ?? {}, at = ms(r.c), run = turnRun.get(r.t + '|' + r.u) ?? runAt(r.t, at);
      if (run) { if (!steps.has(run.id)) steps.set(run.id, []); steps.get(run.id).push(at); }
      if (r.k === 'context-window.updated') {
        // Each update carries the size of the latest call. Repeats of the same total are the same call.
        if (j.lastInputTokens == null || j.lastOutputTokens == null) continue; const key = j.totalProcessedTokens ?? `${j.lastInputTokens}/${j.lastOutputTokens}`; if (seen.get(r.t) === key) continue; seen.set(r.t, key);
        const id = run?.id ?? 'none:' + r.t, o = usage.get(id) ?? { threadId: r.t, run, input: 0, cached: 0, output: 0, reasoning: 0, calls: 0, max: j.maxTokens ?? null, used: 0 };
        o.input += j.lastInputTokens; o.cached += j.lastCachedInputTokens ?? 0; o.output += j.lastOutputTokens; o.reasoning += j.lastReasoningOutputTokens ?? 0; o.calls++; o.used = Math.max(o.used, j.usedTokens ?? 0); usage.set(id, o);
      } else if (r.k === 'runtime.error') errors.push({ threadId: r.t, runId: run?.id ?? null, at, kind: /limit|quota/i.test(j.message ?? '') ? 'usage_limit' : 'provider_error' });
      else if (r.k === 'context-compaction') count(r.t, 'compaction');
      else if (r.k === 'task.started') { if (j.taskId && !/bash|shell|plan|monitor/i.test(j.taskType ?? '')) tasks.set(r.t + '|' + j.taskId, { threadId: r.t, run, a: at, b: null, title: j.detail ?? 'Subagent', status: 'running', id: j.taskId }); }
      else if (r.k === 'task.completed') { const o = tasks.get(r.t + '|' + j.taskId); if (o) { o.b = at; o.status = j.status === 'failed' ? 'failed' : j.status === 'stopped' ? 'cancelled' : 'completed'; } }
      else {
        const agent = j.itemType === 'collab_agent_tool_call', id = r.t + '|' + (j.toolCallId ?? n++);
        if (agent) { const o = calls.get(id) ?? { threadId: r.t, run, a: at, b: null, title: null, status: 'running', id: j.toolCallId ?? String(n) }; o.title = j.data?.input?.description ?? j.detail ?? o.title ?? 'Subagent'; if (r.k === 'tool.completed') { o.b = at; o.status = j.status === 'failed' ? 'failed' : 'completed'; } calls.set(id, o); }
        if (r.k !== 'tool.completed') continue; const k = ITEM[j.itemType] ?? 'dynamic_tool'; count(r.t, k); if (j.status === 'failed') count(r.t, 'failed:' + k);
        const cmd = j.data?.command ?? j.data?.item?.command ?? j.data?.input?.command ?? (k === 'command_execution' ? j.detail : null);
        if (k === 'command_execution' && cmd) for (const c of programs(Array.isArray(cmd) ? cmd.join(' ') : String(cmd))) commands[c] = (commands[c] ?? 0) + 1;
        if (k === 'dynamic_tool') { const name = j.data?.toolName ?? j.title; if (name) tools[name] = (tools[name] ?? 0) + 1; }
      }
    }
    // Agent tasks know when a background subagent really ended; plain tool calls are the fallback.
    const withTasks = new Set([...tasks.values()].map((t) => t.threadId)), subagents = [];
    for (const s of [...tasks.values(), ...[...calls.values()].filter((c) => !withTasks.has(c.threadId))]) {
      const p = byId.get(s.threadId), id = `v1:sub:${s.threadId}:${s.id}`, title = String(s.title).replace(/^[\w -]{1,24}: (?=\S)/, '').slice(0, 140);
      const end = s.b ?? s.run?.completedAt ?? null, status = s.b ? s.status : 'interrupted';
      threads.push({ ...p, id, title, createdAt: s.a, updatedAt: end ?? s.a, createdBy: 'agent', source: 'provider', relation: 'subagent', parentId: p.id, rootId: p.id, model: p.model });
      subagents.push({ id, threadId: p.id, runId: s.run?.id ?? null, origin: 'provider_native', driver: driverOf.get(p.id), childId: id, status, startedAt: s.a, completedAt: end, title, model: p.model, effort: p.effort, promptChars: 0, resultChars: 0, nativeId: s.id, about: '', conversation: null });
    }
    const turns = [...usage.values()].map((u) => ({ threadId: u.threadId, providerThreadId: 'v1:' + u.threadId, runId: u.run?.id ?? null, driver: driverOf.get(u.threadId), status: 'completed', startedAt: u.run?.startedAt ?? byId.get(u.threadId).createdAt, completedAt: u.run?.completedAt ?? null, input: u.input, cached: u.cached, cacheWrite: 0, output: u.output, reasoning: u.reasoning, calls: u.calls, models: null, usage: 'complete', ctxUsed: u.used, ctxMax: u.max }));

    const mine = [];
    for (const r of db.each(`select message_id id, thread_id t, turn_id u, text x, created_at c, ${col('projection_thread_messages', 'attachments_json', 'a')} from projection_thread_messages where role='user'`)) {
      if (!byId.has(r.t)) continue; const at = ms(r.c); count(r.t, 'user_message');
      mine.push({ id: r.id, threadId: r.t, runId: null, at, source: 'web', text: r.x ?? '', attachments: parse(r.a)?.length ?? 0 });
    }
    for (const r of db.all("select thread_id t, count(*) n from projection_thread_messages where role='assistant' group by thread_id")) if (byId.has(r.t)) (items[r.t] ??= {}).assistant_message = r.n;

    const checkpoints = [];
    for (const r of db.each("select thread_id t, completed_at c, checkpoint_files_json f from projection_turns where checkpoint_files_json not in ('[]','')")) checkpoints.push({ threadId: r.t, runId: null, at: ms(r.c), files: (parse(r.f) ?? []).map((f) => [f.path, f.additions ?? 0, f.deletions ?? 0, f.kind ?? '']) });

    // Silence of an hour or more inside a long run is a stall, not work.
    const activity = {}, gap = 36e5;
    for (const r of runs) { const a = r.startedAt, b = r.completedAt; if (!a || !b || b - a < 3 * gap) continue; const at = (steps.get(r.id) ?? []).filter((t) => t >= a && t <= b), parts = []; let from = a, last = a; for (const t of [...at, b]) { if (t - last > gap) { parts.push([from, last]); from = t; } last = t; } parts.push([from, last]); activity[r.id] = { steps: at.length, parts: parts.filter(([x, y]) => y > x) }; }

    const extras = { handoffs: 0, plans: db.has('projection_thread_proposed_plans') ? db.all('select count(*) n from projection_thread_proposed_plans')[0].n : 0, scheduled: [] };
    log(`  read in ${((Date.now() - began) / 1000).toFixed(1)}s`);
    return { projects, threads, providerThreads, subagents, runs, turns, activity, messages: { mine, agent: { count: 0, chars: 0, notifications: 0 } }, errors, extras, items, checkpoints, commands: { sampled: n, span: n, full: true, commands, tools } };
  } finally { db.close(); }
}
