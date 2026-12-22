// Films the page as a vertical video. A hidden Chrome shows it, but time only moves when we say so: every frame is
// drawn, photographed and handed to ffmpeg, so the result is smooth on any computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { Friendly } from './run.mjs';

const W = 432, H = 768, SCALE = 2.5, FPS = 30, LIMIT = 59500; // 1080 x 1920, and short enough for every app
// Milliseconds on screen, needle included, in order.
export const PLAN = { cover: 2600, threads: 3500, apps: 4200, hours: 3500, loom: 4800, poms: 4300, long: 4000, clock: 4000, scarf: 3400, price: 4300, spools: 3800, quilt: 3400, map: 4300, patches: 3800, sampler: 5200, pins: 3900, knots: 3200, persona: 3700, sweater: 4300 };
const SPARE = ['knots', 'quilt', 'price', 'pins', 'scarf']; // the first to go when it would run too long

export function schedule(ids, film) {
  let list = film ? film.filter((id) => ids.includes(id)) : ids.filter((id) => PLAN[id]); const total = () => list.reduce((a, id) => a + PLAN[id], 0);
  if (!film) for (const id of SPARE) if (total() > LIMIT * 1.06) list = list.filter((x) => x !== id);
  list = ids.filter((id) => list.includes(id) && PLAN[id]); const k = Math.min(1, LIMIT / Math.max(1, total())); return list.map((id) => ({ id, frames: Math.round((PLAN[id] * k * FPS) / 1000) }));
}

export function findBrowser() {
  const env = process.env, pf = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean), names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];
  const list = [env.CHROME_PATH, ...(process.platform === 'win32' ? ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe', 'Chromium/Application/chrome.exe'].flatMap((f) => pf.map((d) => path.join(d, f)))
    : process.platform === 'darwin' ? ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].flatMap((n) => ['', os.homedir()].map((d) => `${d}/Applications/${n}.app/Contents/MacOS/${n}`))
      : (env.PATH ?? '').split(':').flatMap((d) => names.map((n) => path.join(d, n))))];
  return list.find((f) => f && fs.existsSync(f)) ?? null;
}

// Runs before the page does: our own clock in place of the browser's.
const CLOCK = `(() => { let now = 0, id = 0, queue = []; const seen = new Map();
  performance.now = () => now; window.requestAnimationFrame = (f) => { queue.push([++id, f]); return id; }; window.cancelAnimationFrame = (n) => { queue = queue.filter((q) => q[0] !== n); };
  const css = () => { for (const a of document.getAnimations()) { if (!seen.has(a)) { a.pause(); seen.set(a, now); } const t = now - seen.get(a), end = a.effect.getComputedTiming().endTime; if (t >= end) { a.finish(); seen.delete(a); } else a.currentTime = t; } };
  window.__film = { get still() { return !seen.size && queue.length < 2; }, step(ms) { now += ms; const q = queue; queue = []; for (const [, f] of q) f(now); css(); } }; })()`;

// Small things that happen while a slide is on. t is the time since it came up, in milliseconds.
const BEATS = `const BEATS = {
  sampler: (t, was) => { const b = [...Stage.current.root.querySelectorAll('.chips button')]; for (const [i, at] of [1900, 3500].entries()) if (was < at && t >= at) b[i + 1]?.click(); },
  map: (t) => { if (t > 1500) Stage.current.wheel({ deltaY: -5 * Math.min(1, (t - 1500) / 600), clientX: innerWidth / 2, clientY: innerHeight * 0.6 }); },
};
let calm = 0; // two quiet frames in a row look the same, so the second needs no new photograph
window.__shot = (id, t, dt) => { __film.step(dt); let beat = false; if (Stage.current?.def.id === id && BEATS[id]) { BEATS[id](t, t - dt); beat = id === 'map'; } calm = !beat && __film.still && !Stage.busy ? calm + 1 : 0; return calm < 3; };`;

async function open(exe) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-recap-film-')), p = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--mute-audio', '--force-color-profile=srgb', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const gone = () => { try { p.kill(); } catch {} }; process.once('exit', gone);
  const url = await new Promise((ok, no) => { let b = ''; const t = setTimeout(() => no(new Friendly(`The browser did not start: ${exe}`)), 20000); p.stderr.on('data', (d) => { b += d; const m = /DevTools listening on (ws:\S+)/.exec(b); if (m) { clearTimeout(t); ok(m[1]); } }); p.once('error', no); p.once('exit', () => no(new Friendly(`The browser closed at once: ${exe}`))); });
  const tabs = await (await fetch(`http://${new URL(url).host}/json`)).json(), s = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl), wait = new Map(), errors = []; let n = 0, loaded; await new Promise((ok, no) => { s.onopen = ok; s.onerror = no; });
  s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const [ok, no] = wait.get(m.id); wait.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } else if (m.method === 'Page.loadEventFired') loaded?.(); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++n, [ok, no]); s.send(JSON.stringify({ id: n, method, params })); }), run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false }); await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
  return { send, run, errors, async go(u) { const l = new Promise((ok) => (loaded = ok)); await send('Page.navigate', { url: 'about:blank' }); await l; const l2 = new Promise((ok) => (loaded = ok)); await send('Page.navigate', { url: u }); await l2; for (let i = 0; i < 200 && !(await run('document.body.dataset.ready === "1"')); i++) await new Promise((ok) => setTimeout(ok, 25)); await run(BEATS); await new Promise((ok) => setTimeout(ok, 60)); },
    async close() { await Promise.race([send('Browser.close').catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]); try { s.close(); } catch {} gone(); process.removeListener('exit', gone); await new Promise((ok) => setTimeout(ok, 200)); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} } };
}

// A busy computer sometimes refuses a picture. Our clock stands still meanwhile, so asking again gives the same one.
const photo = async (b, tries = 5) => { for (;;) try { return Buffer.from((await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: true })).data, 'base64'); } catch (e) { if (!--tries) throw e; await new Promise((ok) => setTimeout(ok, 300)); } };

const BT709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
function encoder(ffmpeg, file) {
  const p = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', `scale=${W * SCALE}:${H * SCALE}:in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '14M', '-bufsize', '20M', ...BT709, file], { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '', free; p.stderr.on('data', (d) => (err += d)); p.stdin.on('error', () => {}); p.once('close', () => free?.()); const done = new Promise((ok, no) => { p.once('error', no); p.once('close', (c) => (c ? no(new Error(`ffmpeg: ${err.slice(-400)}`)) : ok())); }); done.catch(() => {});
  return { add: (b) => p.stdin.write(b) || new Promise((ok) => { free = ok; p.stdin.once('drain', ok); }), end() { p.stdin.end(); return done; } };
}

// The page makes its own sound (web/sound.js). Fetch it as raw samples, and set it as loud as phones expect: -14 LUFS, peaks under -1 dB.
async function soundtrack(b, plan, ffmpeg, tmp) {
  const raw = path.join(tmp, 'sound.pcm'), size = await b.run(`Sound.film(${JSON.stringify(plan)}, ${FPS})`), f = fs.openSync(raw, 'w'); for (let i = 0; i < size; i += 3e6) fs.writeSync(f, Buffer.from(await b.run(`Sound.part(${i}, ${i + 3e6})`), 'base64')); fs.closeSync(f);
  const input = ['-f', 's16le', '-ar', '48000', '-ac', '2', '-i', raw], heard = spawnSync(ffmpeg, ['-hide_banner', '-nostats', ...input, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr ?? '', loud = Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(heard)?.[1]);
  if (!(loud > -70)) throw new Error('The sound came out empty.'); return [...input, '-af', `volume=${(-14 - loud).toFixed(2)}dB,alimiter=limit=0.77:level=0:attack=3:release=60`];
}

export async function film(page, out, { log = () => {}, silent = false, workers = Math.max(1, Math.min(3, os.cpus().length >> 2)) } = {}) {
  const exe = findBrowser(), ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  if (!exe) throw new Friendly('The video needs Chrome, Edge or Chromium. If yours lives somewhere unusual, set CHROME_PATH.');
  if (spawnSync(ffmpeg, ['-version'], { stdio: 'ignore' }).status !== 0) throw new Friendly('The video needs ffmpeg.\n  Windows: winget install Gyan.FFmpeg\n  Mac: brew install ffmpeg\n  Linux: your package manager has it');
  const url = pathToFileURL(page).href, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-recap-video-')), began = Date.now(), dt = 1000 / FPS, all = [];
  try {
    const first = await open(exe); all.push(first); await first.go(url); const [ids, wish] = await first.run('[Stage.list.map((s) => s.id), R.film]'), plan = schedule(ids, wish), queue = plan.map((s, i) => ({ ...s, i }));
    if (!plan.length) throw new Friendly('There is no slide to film.');
    const sound = silent ? ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'] : await soundtrack(first, plan, ffmpeg, tmp); if (first.errors.length) throw new Error(`The sound failed: ${first.errors[0]}`);
    const work = async (b) => {
      for (let s; (s = queue.shift());) {
        const before = plan[s.i - 1]; await b.go(url + '#' + (before ?? s).id);
        // Bring the slide before this one to its last moment, then let the needle pass.
        if (before) await b.run(`for (let i = 1; i <= ${before.frames + 20}; i++) __shot(${JSON.stringify(before.id)}, i * ${dt}, ${dt}); Stage.go(${ids.indexOf(s.id)})`); else await b.run(`for (let i = 0; i < 42; i++) __film.step(${dt})`); // open half knitted: the first frame is the thumbnail
        const e = encoder(ffmpeg, path.join(tmp, `${s.i}.mp4`)); let shot = null; for (let i = 1; i <= s.frames; i++) { const moved = await b.run(`__shot(${JSON.stringify(s.id)}, ${i * dt}, ${dt})`); if (moved || !shot) shot = await photo(b); await e.add(shot); }
        await e.end(); log(`  ${s.id}`); if (b.errors.length) throw new Error(`The page failed on "${s.id}": ${b.errors[0]}`);
      }
    };
    const more = Array.from({ length: Math.min(workers, plan.length) - 1 }, async () => { const b = await open(exe); all.push(b); return work(b); }); await Promise.all([work(first), ...more]);
    const list = path.join(tmp, 'list.txt'); fs.writeFileSync(list, plan.map((_, i) => `file '${i}.mp4'`).join('\n'));
    // aac_pns swaps hiss for random noise, which now and then throws a sharp tick well over full scale. So it is off.
    const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, ...sound, '-shortest', '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', ...(silent ? ['-b:a', '64k'] : ['-b:a', '256k', '-aac_pns', '0']), '-movflags', '+faststart', out], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr.slice(-400)}`);
    log(`  ${(plan.reduce((a, s) => a + s.frames, 0) / FPS).toFixed(1)}s of video in ${((Date.now() - began) / 1000).toFixed(0)}s, ${(fs.statSync(out).size / 1e6).toFixed(0)} MB`); return out;
  } finally { await Promise.all(all.map((b) => b.close())); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} } // a leftover temp file must not hide what went wrong
}
