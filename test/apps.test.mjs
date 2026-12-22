import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, writeV2 } from './fixtures.mjs';
import { everything, claude, codex, AT, M, ID } from './computer.mjs';
import { demoYear } from '../src/demo.mjs';
import { readAll, recap, build, Friendly } from '../src/run.mjs';
import { titleOf } from '../src/sources/common.mjs';

const on = (home) => (process.env.RECAP_HOME = home), one = (raw, title) => { const l = raw.threads.filter((t) => t.title === title); assert.equal(l.length, 1, `${title}: ${l.length} of ${raw.threads.map((t) => t.title).join(' | ')}`); return l[0]; };
const about = (raw, title) => { const t = one(raw, title), s = (l, k) => l.reduce((a, x) => a + (x[k] ?? 0), 0), u = raw.turns.filter((x) => x.threadId === t.id), r = raw.runs.filter((x) => x.threadId === t.id); return { app: t.app, by: t.createdBy, min: r.reduce((a, x) => a + x.completedAt - x.startedAt, 0) / M, said: raw.messages.mine.filter((m) => m.threadId === t.id).map((m) => m.text), input: s(u, 'input'), cached: s(u, 'cached'), output: s(u, 'output'), t }; };
const like = (got, want) => { for (const k in want) assert.deepEqual(typeof want[k] === 'number' && k === 'min' ? Math.round(got[k] * 10) / 10 : got[k], want[k], k); };

test('every app is read, without T3 Code', async () => {
  on(everything(tmp())); const { raw, userdata } = await readAll(); assert.equal(userdata, null);
  like(about(raw, 'Teach the pump to rest at night'), { app: 'claude', by: 'user', min: 10, said: ['hi', 'Teach the pump to rest at night'], input: 2 * 5500, cached: 10000, output: 100 }); // the reply that was written twice counts once
  like(about(raw, 'Tide table reader'), { app: 'claude', by: 'agent', min: 4, said: [], output: 50 }); assert.equal(one(raw, 'Tide table reader').parentId, 'claude:' + ID.claude);
  const lost = about(raw, 'in kelp the leaves flicker'); like(lost, { app: 'claude', min: 0, input: 0 }); assert.equal(lost.t.only, 'messages'); assert.deepEqual(lost.said[0], '/compact');
  like(about(raw, 'Shell sorter'), { app: 'codex', by: 'user', min: 30, said: ['Sort the shells by size', 'now by colour'], input: 2000, cached: 1200, output: 200 }); like(about(raw, 'Count the shells'), { by: 'agent', min: 5, said: [] }); assert.equal(one(raw, 'Count the shells').parentId, 'codex:' + ID.codex);
  like(about(raw, 'A thread whose file is gone'), { app: 'codex', input: 0 }); assert.equal(one(raw, 'A thread whose file is gone').tokensOnly, 7000); assert.ok(!raw.threads.some((t) => t.id.includes(ID.guard)), 'safety reviews stay out');
  like(about(raw, 'Kelp styling'), { app: 'cursor', by: 'user', min: 6, said: ['make the kelp greener'] });
  like(about(raw, 'Crab scale'), { app: 'opencode', min: 9, input: 40, cached: 30, output: 25 }); like(about(raw, 'Weigh the crab'), { app: 'opencode', min: 9, input: 40, output: 25 });
  like(about(raw, 'Draw a lighthouse on the rock'), { app: 'antigravity', by: 'user', min: 8, input: 1100, cached: 900, output: 40 }); assert.equal(one(raw, 'Encrypted anemone').only, 'title');
  const robots = raw.threads.filter((t) => /^PROGRAM/.test(t.title)); assert.deepEqual(robots.map((t) => [t.app, t.createdBy]).sort(), [['antigravity', 'agent'], ['codex', 'agent']]); assert.ok(!raw.messages.mine.some((m) => /PROGRAM/.test(m.text)));
  assert.deepEqual(raw.projects.map((p) => p.title), ['tidepool']); assert.ok(raw.commands.commands.git && raw.commands.commands.npm && raw.commands.commands.ls);
});

test('a session T3 Code ran is counted once', async () => {
  const home = on(tmp()), d = demoYear({ days: 15, seed: 4 }); claude(home); codex(home); d.raw.providerThreads[0].nativeId = ID.claude2; d.raw.providerThreads[1].nativeId = ID.codex; fs.mkdirSync(path.join(home, '.t3/userdata'), { recursive: true }); writeV2(d.raw, path.join(home, '.t3/userdata/statev2.sqlite'));
  const { raw } = await readAll(), ids = raw.threads.map((t) => t.id); assert.ok(!ids.includes('claude:' + ID.claude2) && !ids.includes('codex:' + ID.codex)); assert.ok(ids.includes('claude:' + ID.claude)); assert.equal(raw.threads.filter((t) => t.app === 't3').length, d.raw.threads.length);
  const only = (await readAll({ apps: 'claude' })).raw; assert.deepEqual([...new Set(only.threads.map((t) => t.app))], ['claude']); assert.ok(!only.threads.some((t) => t.id === 'claude:' + ID.claude2), 'still T3 Code’s own'); await assert.rejects(readAll({ apps: 'emacs' }), /not an app/);
});

test('a computer without T3 Code gets a whole recap, and one with nothing a plain sentence', async () => {
  const out = tmp(), tz = 'America/New_York'; on(everything(tmp())); fs.writeFileSync(path.join(out, 'story.json'), JSON.stringify({ hide: ['pump'], projects: { tidepool: 'Tide Pool' } })); const r = await recap({ out, tz, year: 2026, share: true });
  assert.equal(r.recap.apps.length, 5); assert.deepEqual(r.recap.projects.map((p) => p.title), ['Tide Pool']); assert.ok(r.recap.totals.money.total > 0); assert.equal(r.recap.T.title.filter((t) => t === 'Private').length, 2, 'hiding a thread hides its subagents');
  const share = fs.readFileSync(r.files.share, 'utf8'), data = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/.exec(share)[1]; assert.ok(data.includes('Claude Code')); for (const x of ['tide', 'pump', 'shell', 'kelp', 'crab', 'lighthouse', 'anemone', 'program says']) assert.ok(!data.toLowerCase().includes(x), x);
  on(tmp()); await assert.rejects(recap({ out: tmp(), tz }), (e) => e instanceof Friendly && /Found no history/.test(e.message));
});

test('first messages become short, safe titles', () => {
  for (const [a, b] of [['# Fix the pump\nmore', 'Fix the pump'], ['look at C:\\Users\\robin\\x.txt please', 'look at please'], ['[Image #1] why is this red', 'why is this red'], ['my key is sk-abcdefghijklmnop', 'Untitled'], [['ok', '/compact', 'Make the tide slower'], 'Make the tide slower'], [['/loop'], '/loop'], [[''], 'Untitled'], [null, 'Untitled']]) assert.equal(titleOf(a), b);
  assert.ok(titleOf('word '.repeat(60)).length <= 91);
});
