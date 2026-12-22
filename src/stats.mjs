export const sum = (a) => a.reduce((x, y) => x + y, 0);
export const quantile = (sorted, p) => { if (!sorted.length) return 0; const i = (sorted.length - 1) * p, lo = Math.floor(i); return sorted[lo] + ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo]) * (i - lo); };
export const asc = (a) => [...a].sort((x, y) => x - y);
export const median = (a) => quantile(asc(a), 0.5);

export function gini(values) {
  const v = asc(values.filter((x) => x > 0)), n = v.length, t = sum(v);
  if (n < 2 || !t) return 0;
  return v.reduce((a, x, i) => a + (2 * (i + 1) - n - 1) * x, 0) / (n * t);
}
// Share of the total held by the top k values.
export const topShare = (values, k) => { const v = [...values].sort((a, b) => b - a), t = sum(v); return t ? sum(v.slice(0, k)) / t : 0; };

export function lorenz(values, points = 60) {
  const v = asc(values.filter((x) => x > 0)), t = sum(v), out = [[0, 0]];
  let acc = 0, next = 1;
  v.forEach((x, i) => { acc += x; if ((i + 1) / v.length >= next / points) { out.push([(i + 1) / v.length, acc / t]); next = Math.floor(((i + 1) / v.length) * points) + 1; } });
  return out;
}

export function correlate(pairs) {
  // Spearman: rank correlation, so a few giant runs do not decide it.
  const rank = (a) => { const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2; i = j + 1; } return r; };
  const n = pairs.length; if (n < 3) return 0;
  const x = rank(pairs.map((p) => p[0])), y = rank(pairs.map((p) => p[1])), mx = sum(x) / n, my = sum(y) / n;
  let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; }
  return b && c ? a / Math.sqrt(b * c) : 0;
}

// Sweep over [start, end] intervals: how many overlap at each moment.
export function sweep(intervals) {
  const ev = []; for (const [a, b] of intervals) if (b > a) ev.push([a, 1], [b, -1]);
  ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let n = 0, peak = 0, peakAt = null, busy = 0, last = null; const at = [], busyParts = [];
  for (const [t, d] of ev) {
    if (last !== null && n > 0) busy += t - last;
    const was = n; n += d; last = t;
    if (was === 0 && n > 0) busyParts.push([t, t]);
    if (n === 0 && busyParts.length) busyParts[busyParts.length - 1][1] = t;
    if (n > peak) { peak = n; peakAt = t; }
    if (at.length && at[at.length - 1][0] === t) at[at.length - 1][1] = n; else at.push([t, n]);
  }
  return { steps: at, peak, peakAt, busy, busyParts };
}
