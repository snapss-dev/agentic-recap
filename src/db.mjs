// A small read-only SQLite handle that works on Node (node:sqlite) and Bun (bun:sqlite).
export async function openReadOnly(file) {
  if (typeof Bun !== 'undefined') {
    const { Database } = await import('bun:sqlite');
    const db = new Database(file, { readonly: true });
    return wrap((sql) => db.query(sql), () => db.close());
  }
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  db.exec('pragma busy_timeout=15000');
  return wrap((sql) => db.prepare(sql), () => db.close());
}

function wrap(prepare, close) {
  const tables = new Set(prepare("select name from sqlite_master where type in ('table','view')").all().map((r) => r.name));
  const columns = new Map(), statements = new Map();
  // Node 22 can crash if a statement is collected while it is being iterated, so every statement stays referenced.
  const get = (sql) => { let s = statements.get(sql); if (!s) statements.set(sql, (s = prepare(sql))); return s; };
  return {
    has: (t) => tables.has(t),
    index: (n) => get("select 1 x from sqlite_master where type='index' and name=?").all(n).length > 0,
    columns(t) {
      if (!columns.has(t)) columns.set(t, new Set(get(`pragma table_info("${t}")`).all().map((r) => r.name)));
      return columns.get(t);
    },
    all: (sql, ...a) => get(sql).all(...a),
    each: (sql, ...a) => get(sql).iterate(...a),
    close: () => { statements.clear(); close(); },
  };
}
