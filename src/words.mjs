// How you talk to your agents: repeated phrases, manners, and quotes that are safe to show.
const SECRET = /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.\w+|\b(?:sk|pk|ghp|gho|xox|AIza|eyJ)[\w-]{8,}|\b0x[0-9a-f]{16,}|\b[A-Za-z0-9+/_-]{28,}\b|\b(?:password|passwort|api.?key|secret|token|seed phrase|private key)\b|[a-z]:\\|\\\\|~\/|\/(?:users|home)\/|\b\d{1,3}(?:\.\d{1,3}){3}\b|\+?\d[\d ()-]{8,}\d|<[a-z_-]+>|```/i;
export const safe = (t) => !SECRET.test(t);
// Titles only have to keep real secrets out; "token page" is a fine title.
const LEAK = /[\w.+-]+@[\w-]+\.\w+|\b(?:sk|pk|ghp|gho|xox|AIza|eyJ)[\w-]{8,}|\b0x[0-9a-f]{16,}|\b(?=[\w+/-]*\d)[A-Za-z0-9+/_-]{28,}\b|\b(?:password|passwort|seed phrase|private key)\b|\b\d{1,3}(?:\.\d{1,3}){3}\b|\+?\d[\d ()-]{8,}\d/i;
export const titleSafe = (t) => !LEAK.test(t);
const CODE = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
const clean = (t) => t.replace(/!?\[[^\]]*\]\([^)]*\)|\[(?:pasted|image)\b[^\]]*\]/gi, ' ').replace(/&#x20;/gi, ' ').replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, k) => CODE[k]).replace(/\s+/g, ' ').trim();
const norm = (t) => clean(t).toLowerCase().replace(/[“”"]/g, '').replace(/[.!?,;:…]+$/g, '').trim();
const FILLER = new Set('the a an of to in on for and or is it that this with be as at are was were do i you we my your can if so but not have has from all just there what how when they them its it\'s then'.split(' '));

export function words(mine) {
  const texts = mine.map((m) => clean(m.text)).filter(Boolean), typed = texts.filter((t) => t.length < 4000), whole = new Map(), grams = new Map();
  for (const t of typed) { const n = norm(t), c = n.split(' ').length; if (n && c <= 8 && n.length <= 60 && safe(t)) { const o = whole.get(n) ?? { n: 0, forms: new Map() }; o.n++; o.forms.set(t, (o.forms.get(t) ?? 0) + 1); whole.set(n, o); } }
  for (const t of typed) {
    if (t.startsWith('/')) continue; const w = norm(t.slice(0, 1200).replace(/\S*[\\/]\S*/g, ' . ')).split(/[^\p{L}\p{N}'’/-]+/u).filter(Boolean), seen = new Set();
    for (let k = 3; k <= 6; k++) for (let i = 0; i + k <= w.length; i++) { const g = w.slice(i, i + k); if (g.filter((x) => !FILLER.has(x)).length < 2 || FILLER.has(g[k - 1]) || /^(?:the|a|an|of|to|and|or|for|at|in|on|c|as)$/.test(g[0]) || g.some((x) => /\d|^users$|^desktop$/.test(x))) continue; seen.add(g.join(' ')); }
    for (const g of seen) grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  const min = Math.max(3, Math.round(typed.length / 400)), all = [];
  for (const [n, o] of whole) if (o.n >= min) all.push({ text: [...o.forms].sort((a, b) => b[1] - a[1])[0][0], n: o.n, score: o.n * 1.6 * Math.sqrt(n.split(' ').length + 1) });
  for (const [g, n] of grams) if (n >= Math.max(4, min) && safe(g)) all.push({ text: g, n, score: n * Math.sqrt(g.split(' ').length) });
  all.sort((a, b) => b.score - a.score); const phrases = [];
  for (const p of all) { if (phrases.length >= 24) break; const x = norm(p.text); if (!phrases.some((q) => { const y = norm(q.text); return x.includes(y) || y.includes(x) || x.split(' ').filter((w) => y.split(' ').includes(w)).length >= Math.max(2, Math.min(x.split(' ').length, y.split(' ').length) - 1); })) phrases.push({ text: p.text, n: p.n }); }
  const has = (re) => typed.filter((t) => re.test(t)).length;
  return { phrases, manners: { please: has(/\b(please|pls|plz)\b/i), thanks: has(/\b(thanks|thank you|thx|ty)\b/i), sorry: has(/\bsorry\b/i), lol: has(/\b(lol|lmao|haha+)\b/i), love: has(/\blove\b/i), swears: has(/\b(fuck\w*|shit\w*|damn|wtf)\b/i) },
    lower: typed.length ? typed.filter((t) => /^[a-z]/.test(t)).length / typed.length : 0, shout: typed.filter((t) => t.length > 8 && t.length < 90 && /[A-Z]{4}/.test(t) && t === t.toUpperCase() && safe(t)).slice(-12) };
}
export const quote = (t) => clean(t);
