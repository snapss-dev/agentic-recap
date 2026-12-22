import { parentPort, workerData } from 'node:worker_threads';
import { runJob } from './jobs.mjs';
process.removeAllListeners('warning');
const t = Date.now();
try { parentPort.postMessage({ ok: await runJob(workerData.name, workerData.file, workerData.args), ms: Date.now() - t }); }
catch (e) { parentPort.postMessage({ error: String(e?.stack ?? e), ms: Date.now() - t }); }
