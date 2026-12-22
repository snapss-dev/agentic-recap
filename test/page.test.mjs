import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { demoYear } from '../src/demo.mjs';
import { inline } from '../src/render.mjs';
import { build, range, midnight, Friendly } from '../src/run.mjs';

const none = { usage: { agents: new Map(), sessions: new Map(), conversations: new Map() }, native: new Map() }, tz = 'America/New_York';
const make = (raw, d, more = {}) => build({ ...none, raw, tz, since: d.since, until: d.now + 1, now: d.now, ...more });
const dataOf = (page) => JSON.parse(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(page)[1]);

test('the page is one file with valid data and scripts', () => {
  const d = demoYear({ days: 60 }), { page } = make(d.raw, d); assert.ok(!/(?:src|href)="https?:|url\(https?:|fetch\(|XMLHttpRequest|sendBeacon/.test(page)); assert.ok(!/\{\{\w+\}\}/.test(page));
  const r = dataOf(page), n = r.T.title.length; for (const [k, v] of Object.entries(r.T)) assert.equal(v.length, n, k); assert.equal(r.W.t.length, r.totals.runs); new vm.Script(/<script>([\s\S]*)<\/script>/.exec(page)[1]);
});

test('the inline page never sizes itself by the window', () => { const d = demoYear({ days: 20 }), p = inline(make(d.raw, d).page), page = make(d.raw, d).page, font = (x) => /base64,([^)]+)/.exec(x)[1], css = p.slice(0, p.indexOf('</style>')).replace(font(p), ''); assert.equal(font(p), font(page)); assert.ok(!/\dvh\b|html,body\{margin:0;height|position:fixed;inset:0;overflow/.test(css)); assert.ok(p.includes('class="framed"') && css.includes('#story{position:relative;height:880px')); });

test('a title cannot break out of the page', () => { const d = demoYear({ days: 30 }); d.raw.threads[0].title = '</script><img src=x onerror=alert(1)>'; const { page } = make(d.raw, d); assert.ok(!page.includes('</script><img')); assert.equal(dataOf(page).T.title[0], '</script><img src=x onerror=alert(1)>'); });

test('the share page carries no titles, names, quotes or first words', () => {
  const d = demoYear({ days: 90 }), story = { name: 'Robin', lines: { long: { title: 'The Zanzibar run', text: 'It was Zanzibar.' } }, persona: { text: 'A Zanzibar kind of person' }, phrases: ['make it better'], odd: [d.raw.threads[0].title], asks: ['make it better', 'keep going'], topics: { [d.raw.threads[0].title]: 'Zanzibar' } }, { sharePage, page } = make(d.raw, d, { share: true, story }), low = JSON.stringify(dataOf(sharePage)).toLowerCase(); assert.ok(page.includes('tidepool'));
  for (const t of new Set([...d.raw.threads.map((t) => t.title), ...d.raw.projects.map((p) => p.title), ...d.raw.messages.mine.map((m) => m.text), 'Robin', 'Zanzibar'])) assert.ok(!low.includes(JSON.stringify(t).slice(1, -1).toLowerCase()), t);
});

const shapes = {
  'only your own threads': (r) => { const own = new Set(r.threads.filter((t) => !t.relation).map((t) => t.id)); r.threads = r.threads.filter((t) => own.has(t.id)); r.subagents = []; r.runs = r.runs.filter((x) => own.has(x.threadId)); r.turns = r.turns.filter((x) => own.has(x.threadId)); },
  'no token counts at all': (r) => { for (const t of r.turns) t.input = null; },
  'one local model': (r) => { for (const t of [...r.threads, ...r.runs]) t.model = 'local/qwen4'; },
  'a model nobody knows': (r) => { for (const t of [...r.threads, ...r.runs]) t.model = 'mystery-9'; },
  'three threads': (r) => { const keep = new Set(r.threads.slice(0, 3).map((t) => t.id)); for (const k of ['runs', 'turns', 'subagents', 'checkpoints', 'errors']) r[k] = r[k].filter((x) => keep.has(x.threadId)); r.messages.mine = r.messages.mine.filter((m) => keep.has(m.threadId)); r.threads = r.threads.slice(0, 3); },
  'no messages': (r) => { r.messages.mine = []; },
  'missing titles and models': (r) => { for (const t of r.threads) { t.title = null; t.model = null; } for (const x of r.runs) x.model = null; },
};
for (const [name, change] of Object.entries(shapes)) test('builds with ' + name, () => { const d = demoYear({ days: 25, seed: 9 }); change(d.raw); const { page, sharePage, recap } = make(d.raw, d, { share: true }), bad = JSON.stringify(recap.totals).match(/NaN|Infinity/); assert.equal(bad, null); assert.ok(dataOf(page).T.title.length >= 3); assert.ok(sharePage.length > 1e5); });

test('years, stretches and time zones', () => {
  const now = Date.UTC(2027, 0, 9, 12), a = range({ tz, now }); assert.equal(new Date(a.since).toISOString(), '2026-01-01T05:00:00.000Z'); assert.equal(new Date(a.until).toISOString(), '2027-01-01T05:00:00.000Z');
  assert.equal(new Date(midnight('2026-07-01', 'Asia/Kolkata')).toISOString(), '2026-06-30T18:30:00.000Z'); assert.equal(new Date(midnight('2026-03-29', 'Pacific/Auckland')).toISOString(), '2026-03-28T11:00:00.000Z');
  const b = range({ since: '2026-05-01', until: '2026-05-31', tz: 'UTC', now }); assert.equal((b.until - b.since) / 864e5, 31); assert.throws(() => range({ since: 'May', tz, now }), Friendly); assert.throws(() => range({ since: '2027-03-01', tz, now }), Friendly);
});

test('the sound needs no files, plays the same tune every time, and knows every slide', () => {
  const d = demoYear({ days: 40 }), r = dataOf(make(d.raw, d).page), here = path.dirname(fileURLToPath(import.meta.url)), web = (f) => fs.readFileSync(path.join(here, '../web', f), 'utf8'), src = web('sound.js'); assert.ok(!/\.(?:mp3|wav|ogg|m4a)|new Audio\(|decodeAudioData|Math\.random|Date\.now/.test(src));
  const load = (R) => vm.runInNewContext(`const R = ${JSON.stringify(R)}, CALM = false, FILM = true, Q = R.totals; const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sumOf = (a) => a.reduce((n, x) => n + x, 0), hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };\n${src}\nSound`, {}), a = load(r), plain = (v) => JSON.parse(JSON.stringify(v));
  for (const id of [...(web('slides.js') + web('sweater.js')).matchAll(/^slide\('(\w+)'/gm)].map((m) => m[1])) assert.ok(a.CUES[id], `${id} makes no sound`); assert.ok(Object.keys(a.CUES).length >= 19);
  assert.deepEqual(plain(a.tune(120)), plain(load(r).tune(120))); const whole = plain(a.tune()); assert.ok(whole.length <= r.D.length); for (const n of whole) if (n) assert.ok(n.at >= 0 && n.at <= 9);
  const gap = plain(load({ ...r, D: [...r.D, ...Array(90).fill({ ...r.D[0], ms: 0, msg: 0 }), ...r.D] }).tune()); assert.ok(gap.length <= 2 * whole.length + 3, 'a long break is cut short'); assert.ok(load({ ...r, D: [] }).tune().length === 1);
  for (const D of [[], r.D.slice(0, 1), r.D.map((x) => ({ ...x, ms: 0, msg: 0 })), r.D.map((x) => ({ ...x, ms: 5, msg: 1 }))]) for (const n of [1, 7, 150]) assert.equal(load({ ...r, D }).tune(n).length, n);
});
