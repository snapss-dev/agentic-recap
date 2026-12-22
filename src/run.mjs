// From the coding apps' own data to finished files. bin/recap.mjs and the tests both come through here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { locate } from './locate.mjs';
import { openReadOnly } from './db.mjs';
import { extractV2 } from './extract.mjs';
import { extractV1 } from './legacy.mjs';
import { collectUsage, matchNative } from './native.mjs';
import { loadRates } from './pricing.mjs';
import { analyze, clock } from './analyze.mjs';
import { buildRecap } from './story.mjs';
import { render, inline } from './render.mjs';
import { demoYear } from './demo.mjs';
import { SOURCES, APPS, merge } from './sources/index.mjs';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export class Friendly extends Error {} // a problem the person can fix; shown without a stack

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function midnight(day, tz) {
  if (!DATE.test(day) || !Number.isFinite(Date.parse(day))) throw new Friendly(`"${day}" is not a date. Write it like 2026-03-01.`);
  const at = clock(tz); let t = Date.parse(day + 'T00:00:00Z') - 15 * 36e5; while (at(t).day < day) t += 9e5; return t;
}
const nextDay = (day) => new Date(Date.parse(day + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);

export function range({ year, since, until, tz, now }) {
  const today = clock(tz)(now), [y, m] = today.day.split('-').map(Number);
  if (year != null && !/^20\d\d$/.test(String(year))) throw new Friendly(`"${year}" is not a year.`);
  const which = year != null ? Number(year) : m === 1 ? y - 1 : y; // in January people still want last year
  const a = midnight(since ?? `${which}-01-01`, tz), b = Math.min(now + 1, midnight(until ? nextDay(until) : since && year == null ? '2100-01-01' : `${which + 1}-01-01`, tz));
  if (b <= a) throw new Friendly('That time range is empty.'); return { since: a, until: b };
}

// Reads every app found here, T3 Code first because it runs the others: a session it knows is never counted twice.
export async function readAll({ home, db, apps, log = () => {} } = {}) {
  const want = apps ? new Set(apps.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) : null; for (const x of want ?? []) if (!APPS[x]) throw new Friendly(`"${x}" is not an app this tool knows. Pick from ${Object.keys(APPS).join(', ')}.`);
  const ask = (id) => !want || want.has(id), at = locate({ home, db }), t3 = at.v2 || at.v1, parts = []; let userdata = t3 ? at.userdata : null, source = 2;
  if (!t3 && (home || db || want?.has('t3'))) throw new Friendly(`No T3 Code database in ${db ?? at.userdata}.\nIf T3 Code keeps its data somewhere else, pass --home <folder> (the one that holds "userdata").`);
  if (t3) { const r = await read({ home, db, log }); source = r.source; parts.push({ app: 't3', raw: r.raw }); }
  const claimed = new Set(parts.flatMap(({ raw }) => [...raw.providerThreads, ...raw.subagents].map((x) => x.nativeId)).filter(Boolean)); if (!ask('t3')) parts.length = 0;
  const found = SOURCES.filter((s) => ask(s.id)).map((s) => [s, s.find()]).filter(([, at]) => at), done = [];
  await Promise.all(found.map(async ([s, where], i) => { const began = Date.now(), said = []; try { const raw = await s.read(where, { claimed, log: (x) => said.push(x) }); done[i] = { app: s.id, raw }; log([`${s.name}: ${raw.threads.length} threads${t3 ? ' that T3 Code did not start' : ''}, ${((Date.now() - began) / 1000).toFixed(1)}s`, ...said].join('\n')); } catch (e) { log(`${s.name}: could not be read, left out (${String(e.message).split('\n')[0]})`); } }));
  parts.push(...done.filter((p) => p?.raw.threads.length)); if (!parts.length) throw new Friendly(`Found no history from ${want ? [...want].map((x) => APPS[x]).join(', ') : Object.values(APPS).join(', ')} on this computer.\nRun this where you use them, or try --demo.`);
  return { raw: merge(parts), source, userdata };
}

export async function read({ home, db, log = () => {}, sample } = {}) {
  const at = locate({ home, db }); let raw = null, source = 2;
  log(`Reading ${at.v2 ?? at.v1} (${(at.dbBytes / 1e6).toFixed(0)} MB, read-only)`);
  const kind = async (file, table) => { if (!file) return false; let d; try { d = await openReadOnly(file); return d.has(table); } catch (e) { throw new Friendly(`Could not open ${file}: ${e.message}`); } finally { d?.close(); } };
  if (await kind(at.v2, 'orchestration_v2_projection_threads')) raw = await extractV2(at.v2, { log, sample });
  if (!raw?.threads.length && (await kind(at.v1, 'projection_turns'))) { raw = await extractV1(at.v1, { log }); source = 1; }
  if (!raw) throw new Friendly(`${at.v2 ?? at.v1} is not a T3 Code database this tool knows.`);
  return { raw, source, userdata: at.userdata };
}

export function build({ raw, userdata, source = 2, tz, since, until, now, story, share, demo, usage, native, log = () => {} }) {
  if (story?.projects && !demo) raw = rename(raw, story.projects);
  const { rate, asOf } = loadRates(demo ? '' : userdata ?? '', path.join(ROOT, 'data/rates.json'));
  usage ??= demo || !userdata ? { agents: new Map(), sessions: new Map(), conversations: new Map() } : collectUsage({ userdata });
  native ??= demo || !userdata ? new Map() : matchNative({ raw, usage, userdata });
  const A = analyze(raw, { usage, native, rate, tz, since, until, now });
  if (A.T.length < 3 || !A.W.length) throw new Friendly(`Only ${A.T.length} thread${A.T.length === 1 ? '' : 's'} with ${A.W.length} runs in this time range. There is nothing to knit yet; try --year or --since.`);
  log(`  ${A.T.length} threads, ${Math.round(A.totals.ms / 36e5)} agent-hours, ${A.D.length} days`);
  const make = (hidden) => buildRecap(raw, A, { tz, since, until, now, story: story ?? {}, share: hidden, ratesAsOf: asOf ? new Date(asOf).toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric' }) : null, demo, version: source });
  const own = make(false), page = render(own.recap); return { A, recap: own.recap, digest: own.digest, page, sharePage: share ? render(make(true).recap) : null };
}

// "projects": { "old-name": "New name" } gives a folder a proper name, or folds it into a project that has that name already.
function rename(raw, names) {
  const to = new Map(Object.entries(names).map(([a, b]) => [a.toLowerCase(), b])), projects = raw.projects.map((p) => ({ ...p, title: to.get(p.title.toLowerCase()) ?? p.title })), first = new Map(), id = new Map(); for (const p of projects) { const k = p.title.toLowerCase(); if (!first.has(k)) first.set(k, p.id); id.set(p.id, first.get(k)); }
  return { ...raw, projects: projects.filter((p) => first.get(p.title.toLowerCase()) === p.id), threads: raw.threads.map((t) => ({ ...t, projectId: id.get(t.projectId) ?? t.projectId })) };
}

export function readStory(file) {
  if (!fs.existsSync(file)) return null; let s;
  try { s = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')); } catch (e) { throw new Friendly(`${file} is not valid JSON: ${e.message}`); }
  for (const h of s.hide ?? []) try { new RegExp(h); } catch { throw new Friendly(`"hide" in ${file} has a pattern that does not work: ${h}`); }
  return s;
}

export async function recap(o) {
  const log = o.log ?? (() => {}), out = path.resolve(o.out ?? path.join(ROOT, 'out')), tz = o.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { throw new Friendly(`"${tz}" is not a time zone. Use a name like Europe/Berlin.`); }
  fs.mkdirSync(out, { recursive: true }); const cache = path.join(out, 'cache.json'); let got, story = readStory(path.resolve(o.story ?? path.join(out, 'story.json')));
  if (o.story && !story) throw new Friendly(`There is no ${path.resolve(o.story)}.`);
  if (o.demo) { const d = demoYear(); got = { raw: d.raw, source: 2, userdata: null, now: d.now, tz: d.tz }; story ??= d.story; }
  else if (o.reuse) { if (!fs.existsSync(cache)) throw new Friendly('Nothing to reuse yet. Run once without --reuse.'); got = JSON.parse(fs.readFileSync(cache, 'utf8')); log('Reusing the data from the last run'); }
  else { got = { ...(await readAll({ home: o.home, db: o.db, apps: o.apps, log })), now: Date.now() }; fs.writeFileSync(cache, JSON.stringify(got), { mode: 0o600 }); }
  const zone = o.demo ? got.tz : tz, when = o.demo ? { since: got.raw.threads[0].createdAt - 1, until: got.now + 1 } : range({ year: o.year, since: o.since, until: o.until, tz: zone, now: got.now });
  if (o.name) story = { ...story, name: o.name };
  log('Counting'); const made = build({ ...got, ...when, tz: zone, story, share: o.share, demo: o.demo, log }), files = { page: path.join(out, 'recap.html'), inline: path.join(out, 'recap-inline.html'), facts: path.join(out, 'facts.md') };
  fs.writeFileSync(files.page, made.page); fs.writeFileSync(files.inline, inline(made.page)); fs.writeFileSync(files.facts, made.digest); if (made.sharePage) fs.writeFileSync((files.share = path.join(out, 'recap-share.html')), made.sharePage);
  if (o.video) { const { film } = await import('./film.mjs'); log('Filming'); files.video = await film(files.page, path.join(out, 'recap.mp4'), { log, silent: o.silent }); if (files.share) files.shareVideo = await film(files.share, path.join(out, 'recap-share.mp4'), { log, silent: o.silent }); }
  return { ...made, files, out, storyFile: path.join(out, 'story.json'), hasStory: !!story && !o.demo };
}
