// Prices tokens at public API list rates, the same way T3 Code's usage page does.
// Rates come from the copy T3 Code keeps on disk, else from the snapshot shipped here. No network.
import fs from 'node:fs';
import path from 'node:path';

const FIRST = new Set(['anthropic', 'deepseek', 'gemini', 'meta', 'mistral', 'openai', 'xai']);
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

function rateOf(e) {
  const i = num(e?.input_cost_per_token), o = num(e?.output_cost_per_token);
  if (i === null || o === null) return null;
  const w = num(e.cache_creation_input_token_cost) ?? i;
  const above = Object.keys(e).map((k) => /^input_cost_per_token_above_(\d+)k_tokens$/.exec(k)?.[1]).filter(Boolean).map(Number).sort((a, b) => b - a);
  const tiers = above.map((k) => {
    const s = `_above_${k}k_tokens`, ti = num(e['input_cost_per_token' + s]) ?? i, f = i > 0 ? ti / i : 1;
    return { over: k * 1000, in: ti, out: num(e['output_cost_per_token' + s]) ?? o, read: num(e['cache_read_input_token_cost' + s]) ?? (num(e.cache_read_input_token_cost) ?? i) * f, write: num(e['cache_creation_input_token_cost' + s]) ?? w * f, write1h: (num(e.cache_creation_input_token_cost_above_1hr) ?? w) * f };
  });
  return { in: i, out: o, read: num(e.cache_read_input_token_cost) ?? i, write: w, write1h: num(e.cache_creation_input_token_cost_above_1hr) ?? w, tiers };
}

export function buildRates(doc) {
  const exact = new Map(), bare = new Map();
  const follow = (e, n = 0) => (e?.alias_of && n < 4 ? follow(doc[e.alias_of], n + 1) : e);
  for (const [k, raw] of Object.entries(doc)) {
    const r = rateOf(follow(raw)); if (!r) continue;
    const key = k.toLowerCase(); exact.set(key, r);
    const slash = key.indexOf('/'), name = key.slice(key.lastIndexOf('/') + 1), first = slash === -1 || FIRST.has(key.slice(0, slash));
    const had = bare.get(name);
    if (!had || (first && !had.first)) bare.set(name, { r, first });
  }
  const memo = new Map();
  return (model) => {
    if (!model) return null;
    if (memo.has(model)) return memo.get(model);
    let n = String(model).toLowerCase().replace(/\[.*$/, '').trim(), hit = null;
    if (/^local\/|^ollama|^lmstudio/.test(n)) hit = { in: 0, out: 0, read: 0, write: 0, write1h: 0, tiers: [], local: true };
    for (let i = 0; i < 4 && !hit; i++) {
      hit = exact.get(n) ?? bare.get(n.slice(n.lastIndexOf('/') + 1))?.r ?? null;
      const next = n.replace(/-(minimal|low|medium|high|xhigh|max|ultra|tiered|thinking|fast|r)$/, '');
      if (next === n) break; n = next;
    }
    // Antigravity wraps some models in routing names; the last word is still the model.
    const word = /^gemini-.*-([a-z]+)$/.exec(n)?.[1];
    if (!hit && word) hit = bare.get(`gemini-4-${word}`)?.r ?? bare.get(`gemini-${word}`)?.r ?? null;
    memo.set(model, hit); return hit;
  };
}

export function loadRates(userdata, shipped) {
  try {
    const f = JSON.parse(fs.readFileSync(path.join(userdata, 'usage-model-rates.json'), 'utf8'));
    if (f?.document) return { rate: buildRates(f.document), asOf: f.fetchedAtMs ?? null, from: 't3' };
  } catch {}
  const f = JSON.parse(fs.readFileSync(shipped, 'utf8'));
  return { rate: buildRates(f.document), asOf: f.fetchedAtMs ?? null, from: 'shipped' };
}

// u: { fresh, cached, write, output, write1hShare, calls }
export function price(r, u) {
  if (!r) return null;
  const perCall = (u.fresh + u.cached + u.write) / Math.max(1, u.calls ?? Infinity);
  const t = r.tiers.find((x) => perCall > x.over) ?? r, h = u.write1hShare ?? 0;
  const input = u.fresh * t.in, read = u.cached * t.read, write = u.write * ((1 - h) * t.write + h * t.write1h), output = u.output * t.out;
  return { total: input + read + write + output, input, read, write, output, uncached: (u.fresh + u.cached) * t.in + write + output };
}
