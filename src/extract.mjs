import { Worker } from 'node:worker_threads';

export function job(name, file, args) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { name, file, args }, execArgv: ['--no-warnings'], resourceLimits: { maxOldGenerationSizeMb: 4096 } });
    w.once('message', (m) => { w.terminate(); m.error ? reject(new Error(`${name}: ${m.error}`)) : resolve({ value: m.ok, ms: m.ms }); });
    w.once('error', reject);
  });
}

const SHARDS = { items: 4, checkpoints: 3, commands: 6, activity: 3 };
const sum = (list) => { const o = {}; for (const x of list) for (const k in x) o[k] = (o[k] ?? 0) + x[k]; return o; };
const JOIN = {
  items: (parts) => Object.assign({}, ...parts),
  activity: (parts) => Object.assign({}, ...parts),
  checkpoints: (parts) => parts.flat(),
  commands: (parts) => ({ sampled: parts.reduce((a, p) => a + p.sampled, 0), span: parts.reduce((a, p) => a + p.span, 0), full: parts[0].full, commands: sum(parts.map((p) => p.commands)), tools: sum(parts.map((p) => p.tools)) }),
};

export async function extractV2(file, { log = () => {}, sample } = {}) {
  const names = ['threads', 'subagents', 'runs', 'turns', 'activity', 'messages', 'errors', 'extras', 'items', 'checkpoints', 'commands'], out = {};
  await Promise.all(names.map(async (n) => {
    const shards = SHARDS[n] ?? 1;
    const parts = await Promise.all(Array.from({ length: shards }, (_, shard) => job(n, file, { shard, shards, sample })));
    out[n] = JOIN[n] ? JOIN[n](parts.map((p) => p.value)) : parts[0].value;
    log(`  ${n.padEnd(12)} ${(Math.max(...parts.map((p) => p.ms)) / 1000).toFixed(1)}s`);
  }));
  return { ...out, ...out.threads };
}
