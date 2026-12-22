import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { words, safe } from '../src/words.mjs';
import { programs } from '../src/jobs.mjs';
import { modelName } from '../src/models.mjs';
import { loadRates, price } from '../src/pricing.mjs';
import { sweep, gini, correlate } from '../src/stats.mjs';
import { ROOT } from '../src/run.mjs';
import { PLAN, schedule } from '../src/film.mjs';

test('quotes with secrets or addresses are never shown', () => {
  for (const t of ['my key is sk-ant-REDACTED', 'mail robin@example.com', 'look at https://example.com/x', 'the password is swordfish', 'in C:\\Users\\robin\\x', 'open /home/robin/notes', 'call +1 415 555 0100', 'token ghp_abcdefghijklmnop', '0x52908400098527886E0F7030069857D2E4169EE7', 'server 10.0.0.12']) assert.equal(safe(t), false, t);
  for (const t of ['keep going', 'make it better, please', 'version 2 looks great']) assert.equal(safe(t), true, t);
});
test('repeated phrases are found once', () => { const mine = [...Array(9).fill('keep going'), ...Array(6).fill('Make it better!'), 'hello there friend'].map((text) => ({ text })), p = words(mine).phrases.map((x) => [x.text.toLowerCase(), x.n]); assert.deepEqual(p[0], ['keep going', 9]); assert.equal(p.filter(([t]) => t.includes('keep going')).length, 1); });
test('shell programs', () => { assert.deepEqual([...programs('cd x && git log | head "a; rm b"')], ['git', 'head']); assert.deepEqual([...programs('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command "git status; rg foo"')], ['git', 'rg']); assert.deepEqual([...programs("bash -lc 'npm test'")], ['npm']); });
test('model names', () => { for (const [id, n] of [['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-4-5-20250929', 'Sonnet 4.5'], ['gpt-5-codex', 'GPT-5 Codex'], ['gemini-2.5-pro', 'Gemini 2.5 Pro'], ['local/qwen4-max', 'Qwen 4 at home']]) assert.equal(modelName(id).name, n); });
test('prices', () => {
  const { rate, from } = loadRates('/nowhere', path.join(ROOT, 'data/rates.json')); assert.equal(from, 'shipped'); const r = rate('claude-sonnet-4-5'), p = price(r, { fresh: 1e6, cached: 1e6, write: 1e6, output: 1e6 }); assert.ok(Math.abs(p.total - (3 + 0.3 + 3.75 + 15)) < 1e-9);
  assert.equal(price(rate('local/qwen4'), { fresh: 1e6, cached: 0, write: 0, output: 1e6 }).total, 0); assert.equal(rate('mystery-9'), null); for (const m of ['claude-opus-5-6', 'gpt-6-luna', 'gemini-4-neon', 'claude-haiku-5-5']) assert.ok(rate(m), m);
});
test('statistics', () => { const s = sweep([[0, 10], [5, 15], [5, 8], [20, 30]]); assert.equal(s.peak, 3); assert.equal(s.peakAt, 5); assert.equal(s.busy, 25); assert.equal(gini([1, 1, 1, 1]), 0); assert.ok(gini([0.001, 0.001, 0.001, 100]) > 0.7); assert.equal(correlate([[1, 2], [2, 4], [3, 9]]), 1); });
test('the video fits in a minute and keeps its order', () => {
  const all = Object.keys(PLAN), secs = (l) => l.reduce((a, s) => a + s.frames, 0) / 30, ids = (l) => l.map((s) => s.id);
  const full = schedule(all); assert.ok(secs(full) <= 59.8 && secs(full) > 45, String(secs(full))); assert.equal(full[0].id, 'cover'); assert.equal(full.at(-1).id, 'sweater'); assert.deepEqual(ids(full), all.filter((id) => ids(full).includes(id)));
  assert.deepEqual(ids(schedule(all, ['sweater', 'poms', 'nope', 'cover'])), ['cover', 'poms', 'sweater']); assert.ok(secs(schedule(all, all)) <= 59.8); assert.deepEqual(schedule(all, []), []);
  assert.ok(ids(schedule(['cover', 'knots', 'sweater'])).includes('knots')); // spare slides stay when there is room
});
