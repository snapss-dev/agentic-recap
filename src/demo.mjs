// A made-up year for people who want to look before they run it on their own data, and for the tests.
// Every project, title and message here is invented. Same seed, same year.
const HOUR = 36e5, DAY = 864e5, MIN = 6e4;
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const PROJECTS = [
  { title: 'tidepool', from: 0.02, to: 1, w: 5, things: ['salinity chart', 'pump schedule', 'coral log', 'water change reminder', 'tank camera feed', 'algae alert', 'light timer', 'fish roster', 'heater probe', 'reef calendar'], about: 'an aquarium dashboard that watches water, light and fish' },
  { title: 'nightbus', from: 0.12, to: 0.72, w: 4, things: ['stop search', 'live arrivals', 'route map', 'transfer planner', 'delay banner', 'timetable parser', 'driver view', 'fare table', 'offline tiles', 'last bus warning'], about: 'a late night bus app with live arrivals and a route map' },
  { title: 'sourdough-club', from: 0.05, to: 0.5, w: 2.4, things: ['starter diary', 'proofing timer', 'recipe scaler', 'crumb photo wall', 'flour stock list', 'bake day invite', 'hydration slider'], about: 'a small bread club site with recipes, timers and photos' },
  { title: 'moss-engine', from: 0.4, to: 1, w: 6, things: ['tile renderer', 'moss growth shader', 'chunk loader', 'save format', 'snail pathfinding', 'rain particles', 'level editor', 'sprite atlas', 'audio mixer', 'input remapping', 'lantern lighting'], about: 'a cozy game engine where moss grows over tiles' },
  { title: 'ledger-of-birds', from: 0.3, to: 0.9, w: 3, things: ['sighting form', 'migration map', 'species index', 'feather quiz', 'binocular mode', 'dawn chorus player', 'county totals', 'nest calendar'], about: 'a birdwatching ledger with sightings, maps and calls' },
  { title: 'postcards', from: 0.62, to: 1, w: 2.6, things: ['stamp picker', 'handwriting font', 'print layout', 'address book', 'postmark generator', 'mail queue', 'photo cropper'], about: 'write a postcard in the browser and have it printed' },
  { title: 'dotfiles', from: 0, to: 1, w: 1, things: ['shell prompt', 'editor theme', 'backup script', 'window layout', 'font install'], about: 'personal machine setup' },
  { title: 'cloud-kiln', from: 0.55, to: 0.98, w: 2.4, things: ['firing curve', 'kiln log', 'glaze library', 'cone chart', 'studio booking', 'temperature stream'], about: 'pottery studio software for kilns and glazes' },
];
const YOU = ['{v} the {t}', 'Why does the {t} flicker?', 'The {t} feels slow', '{t} on a phone', 'New look for the {t}', 'Is the {t} worth keeping?', 'Plan the {t} rewrite', 'Ship the {t}', 'Weird bug in the {t}', 'Make the {t} calmer'], VERB = ['Fix', 'Rework', 'Polish', 'Design', 'Test', 'Speed up', 'Rebuild', 'Simplify'];
const SUB = ['Explore the {t}', 'Review the {t}', 'Write tests for the {t}', 'Port the {t}', 'What broke the {t}?', 'Benchmark the {t}', 'Prototype the {t}', 'Document the {t}', 'Refactor the {t}', 'Second look at the {t}', 'Profile the {t}'];
const ODD = ['Name my sister’s bakery van', 'How deep is Lake Baikal really', 'Settle an argument about chess clocks', 'Wedding seating as a graph problem', 'Translate grandma’s dumpling recipe', 'Can a kayak fit in a hatchback', 'Pick a paint colour for the hallway', 'What to do with 40 lemons'];
const SHORT = ['keep going', 'make it better', 'looks great, ship it', 'try again', 'yes please', 'do it', 'go for it', 'one more pass please', 'commit and push', 'thanks! next one'];
const LONG = ['Can you look at the {t} and tell me what you would change first, then do it', 'The {t} still jumps when I scroll. Please find the real cause before touching anything', 'I want the {t} to feel like paper, not like software. Try a few directions and show me', 'Split the {t} work between a few subagents and bring me one result', 'Please check the {t} on a phone, a tablet and a big screen, then fix what looks off', 'Let’s rebuild the {t} from the ground up. Keep the old one until the new one is better'];
const MODELS = [ // name, share of use over the year as [when, weight] points
  ['claude-sonnet-4-5', [[0, 5], [0.3, 3], [0.45, 0]]], ['gpt-5-codex', [[0, 3], [0.4, 2.5], [0.6, 0]]], ['claude-opus-5-5', [[0.35, 0], [0.45, 5], [0.95, 5], [1, 2]]], ['gpt-6-luna', [[0.5, 0], [0.62, 3], [1, 2.5]]],
  ['gemini-4-neon', [[0.6, 0], [0.7, 2], [1, 2.4]]], ['claude-haiku-5-5', [[0.4, 0], [0.5, 1.2], [1, 1.4]]], ['claude-opus-5-6', [[0.93, 0], [0.97, 7], [1, 8]]], ['local/qwen4', [[0.5, 0], [0.6, 0.3], [1, 0.3]]],
];
const DRIVER = (m) => (/^claude/.test(m) ? 'claudeAgent' : /^gpt/.test(m) ? 'codex' : /^gemini/.test(m) ? 'antigravity' : 'acpRegistry');
const lerp = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]); return pts.at(-1)[1]; };

export function demoYear({ seed = 11, year = 2026, scale = 1, tzOffset = 5, days = null } = {}) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)], gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2832 * r()), log = (mid, s) => mid * Math.exp(gauss() * s);
  const weigh = (list, w) => { let t = 0; for (const x of list) t += w(x); let k = r() * t; for (const x of list) if ((k -= w(x)) <= 0) return x; return list.at(-1); };
  const start = Date.UTC(year, 0, 1, tzOffset), span = (days ?? 355) * DAY, now = start + span; let uid = 0; const id = (p) => `${p}-${(++uid).toString(36).padStart(5, '0')}`;
  const raw = { projects: PROJECTS.map((p) => ({ id: 'project-' + p.title, title: p.title, root: '/demo/' + p.title, createdAt: start, deleted: false })), threads: [], providerThreads: [], subagents: [], runs: [], turns: [], activity: {}, messages: { mine: [], agent: { count: 0, chars: 0, notifications: 0 } }, errors: [], extras: { handoffs: 7, plans: 31, scheduled: [] }, items: {}, checkpoints: [], commands: { sampled: 4000, span: 4000, full: true, commands: { git: 2140, node: 960, npm: 804, rg: 733, ls: 512, cat: 498, sed: 260, python: 214, curl: 120, gh: 96, docker: 41, ffmpeg: 12 }, tools: { Read: 3100, Edit: 1900, Grep: 1450, WebFetch: 210, screenshot: 190 } } };
  const say = (t, th) => t.replace('{t}', th).replace('{v}', pick(VERB)), near = (p) => `It touches the ${[1, 2, 3, 4].map(() => pick(p.things)).join(', the ')} of ${p.title}.`, modelAt = (x) => weigh(MODELS, (m) => lerp(m[1], x))[0];

  function thread({ p, title, at, model, parent, root, by }) {
    const t = { id: id('thread'), projectId: 'project-' + p.title, title, createdAt: at, updatedAt: at, archived: false, deleted: false, createdBy: by, source: parent ? 'mcp' : 'web', relation: parent ? 'subagent' : null, parentId: parent?.id ?? null, rootId: root?.id ?? null, model, effort: pick(['medium', 'high', 'high', 'xhigh']), instanceId: null, worktree: r() < 0.3, prs: 0, issues: 0 };
    t.rootId ??= t.id; raw.threads.push(t); raw.providerThreads.push({ id: 'pt-' + t.id, threadId: t.id, driver: DRIVER(model), nativeId: null }); raw.items[t.id] = {}; return t;
  }
  function run(t, at, ms, messageId) {
    const u = r(), status = u < 0.03 ? 'failed' : u < 0.05 ? 'interrupted' : 'completed', x = { id: id('run'), threadId: t.id, ordinal: 1, status, requestedAt: at, startedAt: at, completedAt: Math.min(now, at + ms), model: t.model, effort: t.effort, instanceId: null, messageId };
    if (at + ms >= now) { x.status = 'running'; x.completedAt = null; } raw.runs.push(x); t.updatedAt = Math.max(t.updatedAt, x.completedAt ?? now);
    const calls = Math.max(1, Math.round((ms / MIN) * (2 + r() * 3))), ctx = 22e3 + Math.min(150e3, calls * 700 * (0.5 + r())), input = Math.round(calls * ctx), cached = Math.round(input * (0.86 + r() * 0.1)), write = /claude/.test(t.model) ? Math.round((input - cached) * 0.8) : 0, out = Math.round(calls * log(380, 0.4));
    raw.turns.push({ threadId: t.id, providerThreadId: 'pt-' + t.id, runId: x.id, driver: DRIVER(t.model), status: x.status, startedAt: at, completedAt: x.completedAt, input, cached, cacheWrite: write, output: out, reasoning: Math.round(out * 0.4), models: null, usage: 'complete', ctxUsed: Math.round(ctx), ctxMax: 1e6 });
    const o = raw.items[t.id], add = (k, n) => { if (n > 0) o[k] = (o[k] ?? 0) + n; }; add('command_execution', Math.round(calls * 0.45)); add('dynamic_tool', Math.round(calls * 0.3)); add('file_change', Math.round(calls * 0.12)); add('reasoning', Math.round(calls * 0.4)); add('assistant_message', Math.max(1, Math.round(calls * 0.15))); add('failed:command_execution', Math.round(calls * 0.02)); add('user_message', 1);
    if (status === 'failed') raw.errors.push({ threadId: t.id, runId: x.id, at: at + ms, kind: r() < 0.6 ? 'usage_limit' : 'provider_error' });
    if (r() < 0.6) raw.checkpoints.push({ threadId: t.id, runId: x.id, at: at + ms, files: [[`src/${pick(['app', 'map', 'theme', 'store'])}.ts`, Math.round(log(30, 1)), Math.round(log(9, 1)), 'modified']] });
    return x;
  }
  function delegate(t, x, p, thing, n, depth, root, wide) {
    const a = x.startedAt, b = x.completedAt ?? now; let last = b;
    for (let i = 0; i < n; i++) {
      const at = a + (wide ? r() * 0.9 : r() * 0.35) * (b - a) + 5000, model = r() < 0.4 ? t.model : modelAt((at - start) / (365 * DAY)), title = say(pick(SUB), r() < 0.6 ? thing : pick(p.things)); if (at >= now) continue;
      const c = thread({ p, title, at, model, parent: t, root, by: 'agent' }), ms = Math.max(4e4, Math.min(5 * HOUR, log(9 * MIN, 0.95))), y = run(c, at, ms, null), end = y.completedAt; last = Math.max(last, end ?? now);
      raw.subagents.push({ id: id('sub'), threadId: t.id, runId: x.id, origin: 'app_owned', driver: 'app', childId: c.id, status: y.status, startedAt: at, completedAt: end, title, model, effort: c.effort, promptChars: Math.round(log(1800, 0.7)), resultChars: Math.round(log(1500, 0.6)), nativeId: null, about: `${title}. ${near(p)}`, conversation: null });
      raw.messages.agent.count++; raw.messages.agent.chars += 1800; raw.items[t.id].subagent = (raw.items[t.id].subagent ?? 0) + 1;
      if (depth > 0 && r() < 0.12) delegate(c, y, p, thing, 1 + Math.floor(r() * 4), depth - 1, root, false);
    }
    if (last > b && last < now) { x.completedAt = last + 2 * MIN; t.updatedAt = Math.max(t.updatedAt, x.completedAt); }
  }
  const type = (t, at, text) => { const m = { id: id('msg'), threadId: t.id, runId: null, at, source: r() < 0.12 ? 'mobile' : 'web', text, attachments: r() < 0.1 ? 1 : 0 }; raw.messages.mine.push(m); return m.id; };

  const odd = [...ODD];
  for (let d = 0; d < span / DAY; d++) {
    const f = d / 365, wd = new Date(start + d * DAY).getUTCDay(), mood = (0.35 + 0.65 * f) * (0.75 + 0.35 * Math.sin(f * 21)) * (wd === 0 || wd === 6 ? 0.55 : 1) * scale; if ((d > 192 && d < 203) || r() > 0.42 + mood * 0.6) continue; // a summer holiday
    const n = Math.max(1, Math.round(log(1 + mood * 2.1, 0.5)));
    for (let k = 0; k < n; k++) {
      const live = PROJECTS.filter((p) => f >= p.from && f <= p.to), p = weigh(live, (x) => x.w), hour = r() < 0.62 ? 19.5 + gauss() * 2.2 : 11 + gauss() * 2.4; let at = start + d * DAY + Math.max(0.2, Math.min(25.4, hour)) * HOUR; if (at >= now) continue;
      const stray = r() < 0.035 && odd.length, thing = pick(p.things), title = stray ? odd.splice(Math.floor(r() * odd.length), 1)[0] : say(pick(YOU), thing), t = thread({ p: stray ? PROJECTS[6] : p, title, at, model: modelAt(f), by: 'user' }), turns = stray ? 1 : 1 + Math.floor(-Math.log(1 - r()) * 2.6);
      for (let i = 0; i < turns && at < now; i++) {
        const m = type(t, at, i === 0 ? (stray ? title : `${say(pick(LONG), thing)}. ${near(p)}`) : r() < 0.55 ? pick(SHORT) : say(pick(LONG), thing)), x = run(t, at + 900, Math.max(2e4, Math.min(6 * HOUR, log((5 + 8 * f) * MIN, 1.05))), m);
        if (!stray && f > 0.25 && r() < 0.14 + f * 0.2) delegate(t, x, p, thing, 1 + Math.floor(-Math.log(1 - r()) * (1.2 + f * 3.4)), 2, t, false);
        at = (x.completedAt ?? now) + log(6 * MIN, 1.1);
      }
    }
  }
  if (!days) { // the big ones every year has
    const engine = PROJECTS[3], at = start + 288 * DAY + 20.4 * HOUR, big = thread({ p: engine, title: 'Rebuild the whole lighting system tonight', at, model: 'claude-opus-5-5', by: 'user' }), m = type(big, at, 'I’m going to bed. Rebuild the lighting, use as many subagents as you need, surprise me'), x = run(big, at + 900, 9.4 * HOUR, m); x.status = 'completed'; delegate(big, x, engine, 'lantern lighting', 118, 1, big, true);
    for (const [day, h, len, title, p, text] of [[233, 23.2, 7.1, 'Import forty years of sightings', PROJECTS[4], 'Go through all forty years of the archive. Take the night'], [331, 21.5, 11.6, 'Fly the migration simulation', PROJECTS[4], 'run it until it converges'], [170, 22.6, 5.3, 'Timetable parser marathon', PROJECTS[1], 'parse every timetable, then check them all']]) { const a = start + day * DAY + h * HOUR, t = thread({ p, title, at: a, model: modelAt(day / 365), by: 'user' }), y = run(t, a + 900, len * HOUR, type(t, a, text)); y.status = 'completed'; delegate(t, y, p, pick(p.things), 6, 1, t, true); }
  }
  for (const list of [raw.threads, raw.runs, raw.turns, raw.subagents, raw.checkpoints, raw.errors, raw.messages.mine]) for (const x of list) for (const k in x) if (/^at$|At$/.test(k) && x[k] != null) x[k] = Math.round(x[k]);
  // Like many people, Robin changed apps along the way.
  const app = new Map(), move = rng(seed + 5); for (const t of raw.threads) if (!t.parentId) { const f = (t.createdAt - start) / (365 * DAY); app.set(t.id, f < 0.3 ? (move() < 0.72 ? 'cursor' : 'claude') : f < 0.52 ? (move() < 0.8 ? 'claude' : 'codex') : move() < 0.86 - Math.max(0, 0.66 - f) * 3 ? 't3' : move() < 0.7 ? 'codex' : 'claude'); } for (const t of raw.threads) t.app = app.get(t.rootId) ?? 't3';
  raw.threads.sort((a, b) => a.createdAt - b.createdAt); raw.messages.mine.sort((a, b) => a.at - b.at);
  return { raw, now, since: start, tz: 'America/New_York', story: { name: 'Robin', persona: {}, lines: {}, phrases: ['make it better', 'keep going', 'looks great, ship it', 'one more pass please', 'thanks! next one', 'feel like paper'] } };
}
