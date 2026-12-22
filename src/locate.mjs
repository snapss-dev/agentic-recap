// Finds the T3 Code data folder. Order: --home, T3CODE_HOME, ~/.t3
import fs from 'node:fs';
import path from 'node:path';
import { HOME, setting } from './sources/common.mjs';

export function locate({ home, db } = {}) {
  const base = home || setting('T3CODE_HOME') || path.join(HOME(), '.t3');
  const userdata = db ? path.dirname(path.resolve(db)) : fs.existsSync(path.join(base, 'userdata')) ? path.join(base, 'userdata') : base;
  const v2 = path.join(userdata, 'statev2.sqlite');
  const v1 = path.join(userdata, 'state.sqlite');
  const size = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
  const found = {
    base, userdata,
    v2: db ? (size(db) > 0 ? db : null) : size(v2) > 0 ? v2 : null,
    v1: db ? (size(db) > 0 ? db : null) : size(v1) > 0 ? v1 : null,
  };
  found.dbBytes = size(found.v2) || size(found.v1);
  return found;
}

export function installedAt(userdata) {
  // The first launch leaves environment-id behind; onboarding stamps client-settings.json.
  const times = [];
  try { times.push(fs.statSync(path.join(userdata, 'environment-id')).mtimeMs); } catch {}
  try {
    const done = JSON.parse(fs.readFileSync(path.join(userdata, 'client-settings.json'), 'utf8')).onboardingCompletedAt;
    if (done) times.push(Date.parse(done));
  } catch {}
  const ok = times.filter(Number.isFinite);
  return ok.length ? Math.min(...ok) : null;
}
