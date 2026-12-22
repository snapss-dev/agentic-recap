// Rebuilds data/rates.json from T3 Code's own copy of the LiteLLM price list: node data/make-rates.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const src = JSON.parse(fs.readFileSync(path.join(process.env.T3CODE_HOME || path.join(os.homedir(), '.t3'), 'userdata', 'usage-model-rates.json'), 'utf8')), out = {};
const first = { anthropic: /^claude-/, openai: /^(gpt-|o\d|codex|chatgpt)/, gemini: /^gemini\/gemini-|^gemini-/, xai: /^xai\/grok/, deepseek: /^deepseek\/|^deepseek-/, mistral: /^mistral\//, meta: /^meta\// }, not = /audio|realtime|image|tts|embedding|transcribe|search|vision|live|veo|imagen|moderation|ft:/;
const keep = /^(input|output)_cost_per_token(_above_\d+k_tokens)?$|^cache_(read|creation)_input_token_cost(_above_\d+k_tokens|_above_1hr)?$/;
for (const [k, v] of Object.entries(src.document)) {
  if (not.test(k) || !Object.values(first).some((r) => r.test(k))) continue; if (/^gemini-/.test(k) && src.document['gemini/' + k]) continue;
  const e = Object.fromEntries(Object.entries(v).filter(([f, x]) => (keep.test(f) && typeof x === 'number') || f === 'alias_of')); if (e.alias_of || (e.input_cost_per_token != null && e.output_cost_per_token != null)) out[k] = e;
}
fs.writeFileSync(new URL('./rates.json', import.meta.url), JSON.stringify({ source: 'https://github.com/BerriAI/litellm model_prices_and_context_window.json (MIT)', fetchedAtMs: src.fetchedAtMs, document: out }, null, 0).replace(/("[^"]+":\{"(?:input|output|cache|alias))/g, '\n$1') + '\n');
console.log(Object.keys(out).length, 'models');
