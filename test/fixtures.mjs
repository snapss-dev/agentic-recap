// Writes a made-up year into real SQLite files with T3 Code's table layout, new and old.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-recap-test-'));
const iso = (t) => (t == null ? null : new Date(t).toISOString()), J = JSON.stringify, P = 'orchestration_v2_projection_';
const PROJECTS = 'create table projection_projects (project_id text primary key, title text not null, workspace_root text not null, created_at text not null, deleted_at text)';
const inserter = (db) => (table, row) => { const k = Object.keys(row); db.prepare(`insert into ${table} (${k.join(',')}) values (${k.map(() => '?').join(',')})`).run(...Object.values(row)); };

export function writeV2(raw, file) {
  const db = new DatabaseSync(file), put = inserter(db);
  db.exec(`${PROJECTS};
    create table ${P}threads (thread_id text primary key, project_id text, title text, created_at text, updated_at text, archived_at text, deleted_at text, payload_json text);
    create table ${P}provider_threads (provider_thread_id text primary key, thread_id text, driver text, payload_json text);
    create table ${P}subagents (subagent_id text primary key, thread_id text, run_id text, child_thread_id text, origin text, status text, started_at text, completed_at text, payload_json text, driver text);
    create table ${P}runs (run_id text primary key, thread_id text, ordinal integer, status text, requested_at text, completed_at text, payload_json text, provider_instance_id text);
    create table ${P}run_attempts (attempt_id text primary key, thread_id text, run_id text);
    create table ${P}provider_turns (provider_turn_id text primary key, thread_id text, provider_thread_id text, run_attempt_id text, status text, started_at text, completed_at text, payload_json text);
    create table ${P}messages (message_id text primary key, thread_id text, run_id text, role text, created_at text, payload_json text);
    create table ${P}turn_items (turn_item_id text primary key, thread_id text, run_id text, type text, status text, updated_at text, payload_json text);
    create table ${P}checkpoints (checkpoint_id text primary key, thread_id text, run_id text, captured_at text, payload_json text); begin`);
  for (const p of raw.projects) put('projection_projects', { project_id: p.id, title: p.title, workspace_root: p.root, created_at: iso(p.createdAt), deleted_at: null });
  for (const t of raw.threads) put(P + 'threads', { thread_id: t.id, project_id: t.projectId, title: t.title, created_at: iso(t.createdAt), updated_at: iso(t.updatedAt), archived_at: null, deleted_at: null, payload_json: J({ createdBy: t.createdBy, creationSource: t.source, lineage: { relationshipToParent: t.relation, parentThreadId: t.parentId, rootThreadId: t.rootId }, modelSelection: { model: t.model, options: [{ id: 'reasoningEffort', value: t.effort }] }, worktreePath: t.worktree ? '/w' : null }) });
  for (const p of raw.providerThreads) put(P + 'provider_threads', { provider_thread_id: p.id, thread_id: p.threadId, driver: p.driver, payload_json: J({ nativeThreadRef: { nativeId: p.nativeId } }) });
  for (const s of raw.subagents) put(P + 'subagents', { subagent_id: s.id, thread_id: s.threadId, run_id: s.runId, child_thread_id: s.childId, origin: s.origin, status: s.status, started_at: iso(s.startedAt), completed_at: iso(s.completedAt), payload_json: J({ title: s.title, model: s.model, prompt: s.about, result: 'done', nativeTaskRef: { nativeId: s.nativeId } }), driver: s.driver });
  for (const r of raw.runs) { put(P + 'runs', { run_id: r.id, thread_id: r.threadId, ordinal: r.ordinal, status: r.status, requested_at: iso(r.requestedAt), completed_at: iso(r.completedAt), payload_json: J({ startedAt: iso(r.startedAt), modelSelection: { model: r.model }, userMessageId: r.messageId }), provider_instance_id: null }); put(P + 'run_attempts', { attempt_id: 'a-' + r.id, thread_id: r.threadId, run_id: r.id }); }
  raw.turns.forEach((u, i) => put(P + 'provider_turns', { provider_turn_id: 'turn-' + i, thread_id: u.threadId, provider_thread_id: u.providerThreadId, run_attempt_id: 'a-' + u.runId, status: u.status, started_at: iso(u.startedAt), completed_at: iso(u.completedAt), payload_json: J({ nativeTurnRef: { driver: u.driver }, turnTokenUsage: { inputTokens: u.input, cachedInputTokens: u.cached, cacheCreationTokens: u.cacheWrite, outputTokens: u.output, reasoningTokens: u.reasoning, usageStatus: 'complete' } }) }));
  for (const m of raw.messages.mine) put(P + 'messages', { message_id: m.id, thread_id: m.threadId, run_id: m.runId, role: 'user', created_at: iso(m.at), payload_json: J({ createdBy: 'user', creationSource: m.source, text: m.text, attachments: Array(m.attachments).fill({}) }) });
  let n = 0; for (const [t, o] of Object.entries(raw.items)) for (const [k, c] of Object.entries(o)) if (!k.startsWith('failed:')) { const bad = Math.min(c, o['failed:' + k] ?? 0); for (let i = 0; i < c; i++) put(P + 'turn_items', { turn_item_id: 'i' + n++, thread_id: t, run_id: null, type: k, status: i < bad ? 'failed' : 'completed', updated_at: iso(raw.threads[0].createdAt), payload_json: k === 'command_execution' ? J({ input: { command: 'git status && rg moss' } }) : '{}' }); }
  raw.checkpoints.forEach((c, i) => put(P + 'checkpoints', { checkpoint_id: 'c' + i, thread_id: c.threadId, run_id: c.runId, captured_at: iso(c.at), payload_json: J({ files: c.files.map(([p, additions, deletions, kind]) => ({ path: p, additions, deletions, kind })) }) }));
  db.exec('commit'); db.close(); return file;
}

export function writeV1(file, { at = Date.UTC(2026, 2, 3, 15), threads = 5 } = {}) {
  const db = new DatabaseSync(file), put = inserter(db), M = 6e4;
  db.exec(`${PROJECTS};
    create table projection_threads (thread_id text primary key, project_id text, title text, worktree_path text, created_at text, updated_at text, deleted_at text, model_selection_json text);
    create table projection_thread_sessions (thread_id text primary key, status text, provider_name text);
    create table projection_turns (row_id integer primary key, thread_id text, turn_id text, pending_message_id text, state text, requested_at text, started_at text, completed_at text, checkpoint_files_json text);
    create table projection_thread_messages (message_id text primary key, thread_id text, turn_id text, role text, text text, created_at text);
    create table projection_thread_activities (activity_id text primary key, thread_id text, turn_id text, kind text, payload_json text, created_at text); begin`);
  put('projection_projects', { project_id: 'p', title: 'tidepool', workspace_root: '/p', created_at: iso(at), deleted_at: null }); let n = 0;
  for (let i = 0; i < threads; i++) {
    const t = 't' + i, a = at + i * 36e5, act = (kind, j, m) => put('projection_thread_activities', { activity_id: 'x' + n++, thread_id: t, turn_id: 'u' + i, kind, payload_json: J(j), created_at: iso(a + m * M) });
    put('projection_threads', { thread_id: t, project_id: 'p', title: 'Old thread ' + i, worktree_path: null, created_at: iso(a), updated_at: iso(a + 20 * M), deleted_at: null, model_selection_json: J({ provider: 'codex', model: 'gpt-5-codex' }) });
    put('projection_thread_sessions', { thread_id: t, status: 'stopped', provider_name: i === 1 ? 'claudeCode' : 'codex' });
    put('projection_turns', { row_id: i + 1, thread_id: t, turn_id: 'u' + i, pending_message_id: 'm' + i, state: i === 3 ? 'error' : i === 4 ? 'running' : 'completed', requested_at: iso(a), started_at: iso(a), completed_at: i === 4 ? null : iso(a + 20 * M), checkpoint_files_json: '[]' });
    put('projection_thread_messages', { message_id: 'm' + i, thread_id: t, turn_id: null, role: 'user', text: 'please fix the pump schedule', created_at: iso(a) });
    for (const [k, total] of [[1, 1100], [2, 2300], [3, 2300]]) act('context-window.updated', { usedTokens: 1200, totalProcessedTokens: total, maxTokens: 4e5, lastInputTokens: k === 1 ? 1000 : 1100, lastCachedInputTokens: 600, lastOutputTokens: 100 }, k); // the third repeats the second
    act('tool.completed', { itemType: 'command_execution', status: 'completed', data: { command: 'npm test' } }, 4);
    if (i === 0) { act('tool.started', { itemType: 'collab_agent_tool_call', toolCallId: 'c1', data: { input: { description: 'Look at the pump' } } }, 5); act('tool.completed', { itemType: 'collab_agent_tool_call', toolCallId: 'c1', status: 'completed', data: { input: { description: 'Look at the pump' } } }, 9); }
    if (i === 1) { act('task.started', { taskId: 'k1', taskType: 'local_agent', detail: 'Read the logs' }, 5); act('task.completed', { taskId: 'k1', status: 'completed' }, 12); act('task.started', { taskId: 'k2', taskType: 'local_bash', detail: 'npm run dev' }, 5); act('tool.completed', { itemType: 'collab_agent_tool_call', toolCallId: 'c2', status: 'completed' }, 6); }
  }
  db.exec('commit'); db.close(); return file;
}
