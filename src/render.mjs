// Puts the page together: styles, scripts, font and data in one file that works offline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const SCRIPTS = ['glyphs.js', 'cloth.js', 'yarn.js', 'stage.js', 'slides.js', 'sweater.js', 'workroom.js', 'main.js'];
export function render(recap) {
  const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8'), font = fs.readFileSync(path.join(WEB, 'fonts/FamiljenGrotesk.woff2')).toString('base64');
  const data = JSON.stringify(recap).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const parts = { STYLE: read('style.css').replace('FONT_DATA', `data:font/woff2;base64,${font}`), DATA: data, SCRIPT: SCRIPTS.filter((f) => fs.existsSync(path.join(WEB, f))).map(read).join('\n').replace(/<\/script/gi, '<\\/script') };
  return read('index.html').replace(/\{\{(\w+)\}\}/g, (_, k) => parts[k] ?? '');
}
