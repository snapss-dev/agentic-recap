import { parentPort, workerData } from 'node:worker_threads';
try { const m = await import(`./${workerData.module}.mjs`); parentPort.postMessage({ ok: await m[workerData.fn](workerData.args) }); } catch (e) { parentPort.postMessage({ error: e.stack ?? String(e) }); }
