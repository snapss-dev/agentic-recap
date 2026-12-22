#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';

const HELP = `agentic-recap: your year with coding agents, knitted from your own data.
Reads T3 Code, Claude Code, Codex, Cursor, Antigravity and OpenCode, whichever are here.

  node bin/recap.mjs                 read every app on this machine, write out/recap.html
  node bin/recap.mjs --demo          a made-up year, to see what you get

  --year 2026                        which year (default: this one; last one in January)
  --since 2026-03-01 --until ...     or any stretch of days
  --name Robin                       a name for the cover
  --share                            also write recap-share.html: no titles, project names or quotes
  --video                            also film it: recap.mp4, vertical 9:16, under a minute, with sound
  --silent                           no sound in the video, if you want your own song
  --reuse                            skip reading, use the last run's data
  --story file.json                  names, lines and private words (default: out/story.json)
  --apps t3,codex                    only these apps: t3, claude, codex, cursor, antigravity, opencode
  --home <folder>                    T3 Code's folder (default: ~/.t3 or T3CODE_HOME)
  --db <file>                        one database file
  --tz Europe/Berlin                 time zone (default: this computer's)
  --out <folder>                     where to write (default: out/)
  --open                             open the page when done

Everything stays on this computer. Everything is opened read-only.`;

const [major, minor] = process.versions.node.split('.').map(Number);
if (!process.versions.bun && (major < 22 || (major === 22 && minor < 13))) { console.error(`This needs Node 22.13 or newer. You have ${process.version}.`); process.exit(1); }
const emit = process.emitWarning; process.emitWarning = (w, ...a) => (/SQLite/i.test(String(w?.message ?? w)) ? undefined : emit.call(process, w, ...a));

let o;
const text = { type: 'string' }, flag = { type: 'boolean' };
try { o = parseArgs({ options: { year: text, since: text, until: text, apps: text, tz: text, home: text, db: text, story: text, name: text, out: text, share: flag, video: flag, silent: flag, demo: flag, reuse: flag, open: flag, help: { ...flag, short: 'h' } } }).values; } catch (e) { console.error(`${e.message}\n\n${HELP}`); process.exit(1); }
if (o.help) { console.log(HELP); process.exit(0); }

const { recap, Friendly } = await import('../src/run.mjs');
try {
  const t = Date.now(), r = await recap({ ...o, log: (s) => console.log(s) });
  console.log(`\nDone in ${((Date.now() - t) / 1000).toFixed(0)}s\n  ${r.files.page}   the recap${o.demo ? ' (made-up data)' : ' (private: it shows your thread titles and costs)'}`);
  if (r.files.share) console.log(`  ${r.files.share}   safe to pass on`);
  if (r.files.video) console.log(`  ${r.files.video}   the video${r.files.shareVideo || o.demo ? '' : ' (private too; add --share for one without titles)'}`);
  if (r.files.shareVideo) console.log(`  ${r.files.shareVideo}   the video, safe to pass on`);
  console.log(`  ${r.files.facts}   the numbers as text, for your agent`);
  if (!o.demo && !r.hasStory) console.log(`\nTo make it yours, have your agent read SKILL.md, write ${r.storyFile} and run this again with --reuse.`);
  if (o.open) { const [c, a] = process.platform === 'win32' ? ['explorer.exe', [r.files.page]] : process.platform === 'darwin' ? ['open', [r.files.page]] : ['xdg-open', [r.files.page]]; spawn(c, a, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); }
} catch (e) { if (e instanceof Friendly) { console.error('\n' + e.message); process.exit(1); } throw e; }
