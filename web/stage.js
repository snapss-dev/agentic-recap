// The stage: one slide at a time, and a knitting needle that changes them.
const SLIDES = [];
const slide = (id, def) => SLIDES.push({ id, ...def });
const Stage = (() => {
  const $ = (id) => document.getElementById(id), box = $('story'), cloth = new Cloth($('cloth')), needle = $('needle'), seam = $('seam');
  let list = [], at = -1, cur = null, old = null, front = null, dirty = true, open = true, poke = [0, 0, 0], want = 0, locked = false, felt = '';
  const anims = new Set();
  const wake = () => { dirty = true; };
  // Runs fn(0..1); a slide's animations end with it.
  const anim = (ms, fn, { by = ease.out, wait = 0, owner = cur, then } = {}) => { if (CALM || ms === 0) { fn(1); then?.(); wake(); return { stop() {} }; } const a = { t0: performance.now() + wait, ms, fn, by, owner, then, stop() { anims.delete(a); } }; anims.add(a); return a; };

  function make(def) {
    const root = el('div', { class: `slide ${def.tone ?? 'dark'} ${def.shape ?? ''}`, role: 'group', 'aria-label': def.name });
    const s = { def, root, numbers: [], wake, anim: (ms, fn, o = {}) => anim(ms, fn, { owner: s, ...o }), hover: null };
    s.say = (title, text, extra = []) => { const L = R.lines[def.id] ?? {}; const h = el('h2', { class: 'rise', style: '--i:1', text: L.title ?? title }), p = (L.text ?? text) ? el('p', { class: 'rise', style: '--i:2', text: L.text ?? text }) : null; const d = el('div', { class: 'say' }, ...(def.number ? [s.number(def.number())] : []), h, p, ...extra); s.saying = d; s.title = L.title ?? title; return d; };
    s.number = (str, color = def.dye ?? '#fff6e4') => { const n = el('div', { class: 'knit', role: 'img', 'aria-label': str }); s.numbers.push({ n, str, color, p: CALM ? -1 : 0 }); return n; };
    Object.assign(s, def.build(s) ?? {}); $('slides').append(root); return s;
  }
  const bounds = () => ({ w: box.clientWidth, h: box.clientHeight });
  function layout(s) { const { w, h } = bounds(), text = s.saying; if (text && s.def.shape !== 'full') { text.style.zoom = 1; const room = box.classList.contains('tall') ? h * 0.6 : h - 144, need = text.scrollHeight; if (need > room) text.style.zoom = Math.max(0.55, room / need); } s.layout?.(w, h); for (const n of s.numbers) { const r = n.n.getBoundingClientRect(), tw = textWidth(n.str, 'big'), g = new Grid(tw + 2, 36); g.text(n.str, 'big', 1, 28, 1); const c = Math.min(r.width / (tw + 2), r.height / 30 / 0.9); n.grid = g; n.cell = [c, c * 0.9]; n.at = [r.left, r.top - 2 * c * 0.9]; } }
  function paint(s) {
    const d = s.def, g = typeof d.ground === 'function' ? d.ground() : d.ground; if (g) cloth.ground(g); s.draw?.(cloth, poke);
    for (const n of s.numbers) if (n.grid && n.p !== 0) cloth.piece({ grid: n.grid, cell: n.cell, at: n.at, pal: ['#000000', n.color], shadow: 0.42, knit: n.p < 0 ? -1 : n.p * n.grid.cols * n.grid.rows });
  }
  function enter(s) { s.root.classList.add('in'); for (const n of s.numbers) s.anim(900, (t) => { n.p = t >= 1 ? -1 : Math.max(0.001, t); wake(); }, { by: ease.inOut }); s.enter?.(); $('said').textContent = s.title ?? s.def.name; }

  function drawNeedle(s) { // a wooden needle, loops of the new cloth on it
    const { w } = bounds(), x = fit(needle, w, 70), y = 34, c = s.def.loop ?? '#f6f4ef', step = 13; x.clearRect(0, 0, w, 70);
    x.save(); x.shadowColor = '#0008'; x.shadowBlur = 10; x.shadowOffsetY = 5; const g = x.createLinearGradient(0, y - 8, 0, y + 8); g.addColorStop(0, '#f3d6a0'); g.addColorStop(0.45, '#d9a45c'); g.addColorStop(1, '#8a5726'); x.fillStyle = g; x.beginPath(); x.moveTo(-10, y - 7); x.lineTo(w - 70, y - 7); x.quadraticCurveTo(w - 24, y - 6, w - 6, y); x.quadraticCurveTo(w - 24, y + 6, w - 70, y + 7); x.lineTo(-10, y + 7); x.fill(); x.restore();
    for (let i = 0; i * step < w - 60; i++) { const X = i * step + 4; yarn(x, [[X, y + 15], [X - 1, y + 2], [X + 2, y - 11], [X + 7, y - 9], [X + 8, y + 5]], 5.4, c, { shadow: false }); }
  }
  function go(n, { quick = false } = {}) {
    n = clamp(n, 0, list.length - 1); if (n === at) return; want = n; if (locked) return; const back = n < at, { h } = bounds(); tip();
    old?.root.remove(); old = cur; if (old) { old.leave?.(); for (const a of anims) if (a.owner === old) anims.delete(a); }
    at = n; cur = make(list[n]); layout(cur); marks(); setHash('#' + list[n].id); Sound.go(list[n].id);
    const finish = () => { front = null; locked = false; old?.root.remove(); old = null; cur.root.style.clipPath = ''; needle.style.visibility = 'hidden'; wake(); if (want !== at) go(want); };
    if (!old || quick || CALM) { finish(); enter(cur); return; }
    locked = true; drawNeedle(cur); needle.style.visibility = 'visible'; let begun = false;
    const cut = (t) => { const y = back ? t * (h + 60) - 30 : h + 30 - t * (h + 60); front = { y, back }; const above = `inset(0 0 ${Math.max(0, h - y)}px 0)`, below = `inset(${Math.max(0, y)}px 0 0 0)`; cur.root.style.clipPath = back ? above : below; old.root.style.clipPath = back ? below : above; needle.style.transform = `translateY(${y - 34}px)`; wake(); if (t > 0.55 && !begun) { begun = true; enter(cur); } };
    cut(0); anim(720, cut, { by: ease.inOut, owner: null, then: finish });
  }
  function marks() { [...seam.children].forEach((b, i) => { b.className = i <= at ? 'done' : ''; i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'); }); $('prev').disabled = at === 0; $('next').disabled = at === list.length - 1; box.classList.toggle('on-light', cur?.def.tone === 'light'); }
  function frame(now) {
    if (open) {
      for (const a of [...anims]) { const t = clamp((now - a.t0) / a.ms, 0, 1); if (now < a.t0) continue; a.fn(a.by(t)); dirty = true; if (t >= 1) { anims.delete(a); a.then?.(); } }
      if (dirty && cur) { dirty = false; const { h } = bounds(); if (front && old) { const y = clamp(front.y, 0, h); cloth.clip(0, y); paint(front.back ? cur : old); cloth.clip(y, h); paint(front.back ? old : cur); cloth.clip(); } else paint(cur); }
    }
    requestAnimationFrame(frame);
  }
  function resize() { const { w, h } = bounds(); box.classList.toggle('wide', w > h * 1.02 && w >= 760); box.classList.toggle('tall', !(w > h * 1.02 && w >= 760)); cloth.size(w, h, DPR); if (cur) { layout(cur); cur.settle?.(); } wake(); }
  function start() {
    list = SLIDES.filter((s) => !R.skip.includes(s.id) && (!s.when || s.when())); seam.replaceChildren(...list.map((s, i) => el('button', { type: 'button', 'aria-label': s.name, onclick: () => go(i) })));
    $('next').onclick = () => go(want + 1); $('prev').onclick = () => go(want - 1); new ResizeObserver(resize).observe(box); resize();
    const move = (e) => { if (locked || !cur || e.target.closest?.('#steer,#seam')) return tip(); poke = [e.clientX, e.clientY, cur.def.poke ?? 0]; if (cur.def.poke) wake(); const r = cur.hover?.(e.clientX, e.clientY, e); r ? tip(e.clientX, e.clientY, r) : tip(); const k = r ? r.join() : ''; if (k && k !== felt) Sound.touch(e.clientX); felt = k; };
    box.addEventListener('pointermove', move); box.addEventListener('pointerleave', () => { poke = [0, 0, 0]; cur?.hover?.(-1e4, -1e4); tip(); wake(); });
    let down = null; box.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY, performance.now()]; if (e.pointerType !== 'mouse') move(e); });
    box.addEventListener('pointerup', (e) => { if (!down) return; const dx = e.clientX - down[0], dy = e.clientY - down[1], quick = performance.now() - down[2] < 600; down = null; if (e.pointerType !== 'mouse' && quick && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.6 && !cur?.def.drags) go(want + (dx < 0 ? 1 : -1)); else if (Math.hypot(dx, dy) < 6) { if (at === 0 && !e.target.closest('button')) go(1); else cur?.tap?.(e.clientX, e.clientY, e); } });
    let rest = 0; box.addEventListener('wheel', (e) => { if (FRAMED) return; if (cur?.wheel?.(e)) return; const now = performance.now(); if (now - rest < 900 || Math.abs(e.deltaY) < 12) return; rest = now; go(want + (e.deltaY > 0 ? 1 : -1)); }, { passive: true });
    addEventListener('keydown', (e) => { if (!open || /INPUT|SELECT/.test(e.target.tagName)) return; if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && e.target.tagName !== 'BUTTON')) { e.preventDefault(); go(want + 1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(want - 1); } else if (e.key === 'Home') go(0); else if (e.key === 'End') go(list.length - 1); });
    Sound.start(); requestAnimationFrame(frame); go(Math.max(0, list.findIndex((s) => '#' + s.id === location.hash)), { quick: true });
  }
  return { start, go, wake, cloth, get current() { return cur; }, get list() { return list; }, show(v) { open = v; box.hidden = !v; if (v) resize(); }, get busy() { return anims.size > 0 || locked; } };
})();
