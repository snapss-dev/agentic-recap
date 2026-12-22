// Which kind of textile worker are you? Each type scores 0..1 on the numbers; the highest wins.
const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
const TYPES = {
  mill: ['The Mill', 'You don’t knit. You run the mill.'], night: ['The Night Shift', 'The best work happened while the street was asleep.'], long: ['The Long Stitch', 'One needle, one pull, all day.'],
  patch: ['The Quilter', 'A bit of everything, and somehow it holds together.'], tailor: ['The Tailor', 'Pins in your mouth, hands on every seam.'], bobbin: ['The Bobbin', 'One thread, wound very, very tight.'], button: ['The Button Box', 'One of every kind, always.'], starter: ['The Cast-On', 'First row done. The rest is coming.'],
};
export function persona(A, families) {
  const q = A.totals, you = Math.max(1, q.yours), h = A.hours.you, msgs = Math.max(1, q.messages), hours = q.ms / 36e5, night = (h[23] + h[0] + h[1] + h[2] + h[3] + h[4]) / msgs;
  const live = A.projects.filter((p) => p.ms > 36e5).length, topProject = (A.projects[0]?.ms ?? 0) / Math.max(1, q.ms), topFam = (families[0]?.ms ?? 0) / Math.max(1, q.ms), mix = A.models.map((m) => m.ms / Math.max(1, q.ms)), spread = 1 / Math.max(1e-9, mix.reduce((a, x) => a + x * x, 0));
  const scores = { mill: ramp(q.subagents / you, 2, 14), night: ramp(night, 0.22, 0.45) * 0.95, long: ramp(q.task.p90 / 6e4, 45, 240) * 0.8, patch: ramp(live, 4, 14) * (1 - ramp(topProject, 0.4, 0.9)), tailor: Math.max(q.subagents < q.yours ? 0.15 : 0, ramp(msgs / you, 6, 30) * (1 - ramp(q.subagents / you, 1, 6))), // hands-on is what is left when nothing else stands out
    bobbin: ramp(topFam, 0.35, 0.8) * 0.9, button: ramp(spread, 3.2, 6), starter: hours < 5 ? 1.1 : 0 };
  const order = Object.entries(scores).sort((a, b) => b[1] - a[1]), [key] = order[0], second = order.find(([k, s]) => k !== key && s > 0.35)?.[0] ?? null;
  return { key, name: TYPES[key][0], line: TYPES[key][1], also: second ? TYPES[second][0] : null, scores: Object.fromEntries(order.map(([k, v]) => [k, +v.toFixed(2)])) };
}
