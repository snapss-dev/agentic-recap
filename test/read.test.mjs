import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, writeV2, writeV1 } from './fixtures.mjs';
import { demoYear } from '../src/demo.mjs';
import { extractV2 } from '../src/extract.mjs';
import { read, build, recap, Friendly } from '../src/run.mjs';

process.env.RECAP_HOME = tmp(); // never look at the computer the tests run on
const tz = 'America/New_York', none = { usage: { agents: new Map(), sessions: new Map(), conversations: new Map() }, native: new Map() };

test('a current database reads back as the year that was written', async () => {
  const d = demoYear({ days: 30, seed: 3 }), file = writeV2(d.raw, path.join(tmp(), 'statev2.sqlite')), got = await extractV2(file);
  assert.equal(got.threads.length, d.raw.threads.length); assert.equal(got.runs.length, d.raw.runs.length); assert.equal(got.subagents.length, d.raw.subagents.length); assert.deepEqual(got.messages.mine.map((m) => m.text).sort(), d.raw.messages.mine.map((m) => m.text).sort());
  assert.deepEqual(got.items, Object.fromEntries(Object.entries(d.raw.items).filter(([, o]) => Object.keys(o).length))); assert.ok(got.commands.commands.git > 0 && got.commands.commands.rg > 0);
  const o = { ...none, tz, since: d.since, until: d.now, now: d.now, userdata: null }, a = build({ ...o, raw: d.raw }).A.totals, b = build({ ...o, raw: got }).A.totals;
  for (const k of ['threads', 'yours', 'subagents', 'runs', 'ms', 'peak', 'messages', 'words', 'activeDays']) assert.equal(b[k], a[k], k); assert.ok(Math.abs(a.money.total - b.money.total) < 1e-6 && a.money.total > 0);
});

test('an old database becomes the same shape', async () => {
  const file = writeV1(path.join(tmp(), 'state.sqlite')), { raw, source } = await read({ db: file }); assert.equal(source, 1);
  assert.equal(raw.threads.filter((t) => !t.relation).length, 5); assert.deepEqual(raw.subagents.map((s) => [s.title, s.completedAt - s.startedAt]).sort(), [['Look at the pump', 4 * 6e4], ['Read the logs', 7 * 6e4]]);
  assert.deepEqual(raw.turns.map((t) => [t.input, t.cached, t.output]), Array(5).fill([2100, 1200, 200])); assert.deepEqual(raw.runs.map((r) => r.status), ['completed', 'completed', 'completed', 'failed', 'interrupted']); assert.equal(raw.commands.commands.npm, 5);
  const { A, page } = build({ ...none, raw, source, tz, since: Date.UTC(2026, 0, 1), until: Date.UTC(2027, 0, 1), now: Date.UTC(2026, 5, 1) }); assert.equal(A.totals.threads, 7); assert.equal(A.totals.subagents, 2); assert.ok(A.totals.money.total > 0); assert.ok(page.includes('Old thread 0'));
});

test('the whole tool runs on a home folder and reuses its data', async () => {
  const home = tmp(), out = tmp(), d = demoYear({ days: 20, seed: 5 }); fs.mkdirSync(path.join(home, 'userdata')); writeV2(d.raw, path.join(home, 'userdata/statev2.sqlite')); const one = await recap({ home, out, tz, year: 2026 });
  for (const f of ['recap.html', 'facts.md', 'cache.json']) assert.ok(fs.existsSync(path.join(out, f)), f); fs.rmSync(home, { recursive: true });
  fs.writeFileSync(path.join(out, 'story.json'), JSON.stringify({ name: 'Robin', hide: ['pump'], lines: { hours: { title: 'So many hours.' } } })); const two = await recap({ out, tz, year: 2026, reuse: true, share: true });
  assert.equal(two.recap.totals.threads, one.recap.totals.threads); assert.equal(two.recap.name, 'Robin'); assert.ok(two.page.includes('So many hours.')); assert.ok(!/pump/i.test(two.recap.T.title.join(' '))); assert.ok(fs.existsSync(path.join(out, 'recap-share.html')));
});

test('problems are said in plain words', async () => {
  await assert.rejects(read({ home: tmp() }), Friendly); const bad = path.join(tmp(), 'x.sqlite'); fs.writeFileSync(bad, 'not a database, just some text that is long enough to look at'); await assert.rejects(read({ db: bad }), Friendly);
  const out = tmp(); fs.writeFileSync(path.join(out, 'story.json'), '{oops'); await assert.rejects(recap({ out, reuse: true }), /not valid JSON/); await assert.rejects(recap({ out: tmp(), reuse: true }), /Nothing to reuse/); await assert.rejects(recap({ out: tmp(), tz: 'Mars/Base' }), /time zone/);
});
