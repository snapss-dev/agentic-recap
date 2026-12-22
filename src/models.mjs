// Turns raw model ids into the names people say out loud.
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export function modelName(id) {
  if (!id) return { key: 'unknown', name: 'Unknown', vendor: 'other' };
  let s = String(id);
  if (s.startsWith('[')) { try { s = JSON.parse(s).join('/'); } catch {} }
  const local = /^(local|ollama|lmstudio)[/:]/i.test(s);
  s = s.toLowerCase().replace(/\[.*$/, '').replace(/^.*\//, '').replace(/^(anthropic|openai|google)\./, '');
  for (let i = 0; i < 3; i++) s = s.replace(/-(minimal|low|medium|high|xhigh|max|tiered|\d{8}|latest|preview|r)$/, '');
  let m;
  if (local) { const q = /^([a-z]+)[-_ ]?(\d+(?:\.\d+)?)?/.exec(s) ?? []; let v = q[2]; if (q[1] === 'qwen' && v?.length === 2) v = v[0] + '.' + v[1]; return { key: `local-${q[1]}${v ?? ''}`, name: `${cap(q[1] ?? s)}${v ? ' ' + v : ''} at home`, vendor: 'local' }; }
  if ((m = /^claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?/.exec(s))) return { key: `claude-${m[1]}-${m[2]}${m[3] ? '-' + m[3] : ''}`, name: `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}`, vendor: 'anthropic' };
  if ((m = /^claude-(\d)(?:-(\d))?-(opus|sonnet|haiku)/.exec(s))) return { key: s, name: `${cap(m[3])} ${m[1]}${m[2] ? '.' + m[2] : ''}`, vendor: 'anthropic' };
  if ((m = /^gpt-([\d.]+)(?:-(.+))?/.exec(s))) return { key: s, name: `GPT-${m[1]}${m[2] ? ' ' + m[2].split('-').map(cap).join(' ') : ''}`, vendor: 'openai' };
  if (/^(o\d|codex)/.test(s)) return { key: s, name: s.split('-').map(cap).join(' '), vendor: 'openai' };
  if (/^gemini/.test(s)) {
    if ((m = /orchestrator-([a-z]+)$/.exec(s)) || (m = /^gemini-(neon|hydrogen|carbon|argon)$/.exec(s))) s = `gemini-4-${m[1]}`; // routing names
    if (s === 'gemini-4-helium') s = 'gemini-helium';
    return { key: s, name: `Gemini ${s.replace(/^gemini-?/, '').split('-').filter(Boolean).map(cap).join(' ')}`.trim(), vendor: 'google' };
  }
  if (/^grok/.test(s)) return { key: s, name: s.split('-').map(cap).join(' '), vendor: 'xai' };
  return { key: s, name: s.split(/[-_]/).map(cap).join(' '), vendor: 'other' };
}
