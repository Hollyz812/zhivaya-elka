import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import Database from 'better-sqlite3';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const SESSION_MS = 16 * 60 * 60 * 1000;

/**
 * Состояния рисунка: pending -> approved | rejected, approved -> removed.
 * slot  - место на ёлке (NULL = одобрен, но ждёт своего круга).
 * seq   - порядковый номер последнего показа/скрытия, по нему идёт ротация.
 * token - публичный идентификатор; появляется только в момент одобрения.
 */
export function openStore({ dbPath, maxOnTree, maxQueue, cooldownMs }) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 3000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS toys (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      submit_id  TEXT NOT NULL,
      device     TEXT NOT NULL,
      status     TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','removed')),
      token      TEXT UNIQUE,
      png        BLOB,
      shape      TEXT NOT NULL DEFAULT 'free',
      slot       INTEGER UNIQUE,
      seq        INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      decided_at INTEGER,
      UNIQUE (device, submit_id)
    );
    CREATE INDEX IF NOT EXISTS toys_status ON toys (status, id);
    CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, last_submit INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  if (!db.pragma('table_info(toys)').some((c) => c.name === 'shape')) {
    db.exec("ALTER TABLE toys ADD COLUMN shape TEXT NOT NULL DEFAULT 'ball'"); // базы до появления форм
  }

  db.prepare('INSERT OR IGNORE INTO meta VALUES (?, ?)').run('secret', randomBytes(32).toString('hex'));
  const secret = db.prepare("SELECT value FROM meta WHERE key = 'secret'").pluck().get();
  db.prepare('UPDATE toys SET slot = NULL WHERE slot >= ?').run(maxOnTree);
  let seq = db.prepare('SELECT COALESCE(MAX(seq), 0) FROM toys').pluck().get();

  const q = {
    countPending: db.prepare("SELECT COUNT(*) FROM toys WHERE status = 'pending'").pluck(),
    countApproved: db.prepare("SELECT COUNT(*) FROM toys WHERE status = 'approved'").pluck(),
    lastSubmit: db.prepare('SELECT last_submit FROM devices WHERE id = ?').pluck(),
    touchDevice: db.prepare('INSERT INTO devices VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET last_submit = excluded.last_submit'),
    bySubmit: db.prepare('SELECT id FROM toys WHERE device = ? AND submit_id = ?').pluck(),
    insert: db.prepare("INSERT INTO toys (submit_id, device, status, png, shape, created_at) VALUES (?, ?, 'pending', ?, ?, ?)"),
    pending: db.prepare("SELECT id, created_at AS createdAt FROM toys WHERE status = 'pending' ORDER BY id"),
    approved: db.prepare("SELECT id, slot IS NOT NULL AS onTree FROM toys WHERE status = 'approved' ORDER BY id DESC"),
    onTree: db.prepare("SELECT token, slot, shape FROM toys WHERE slot IS NOT NULL ORDER BY slot"),
    accept: db.prepare("UPDATE toys SET status = 'approved', token = ?, decided_at = ? WHERE id = ? AND status = 'pending'"),
    reject: db.prepare("UPDATE toys SET status = 'rejected', png = NULL, decided_at = ? WHERE id = ? AND status = 'pending'"),
    remove: db.prepare("UPDATE toys SET status = 'removed', png = NULL, slot = NULL, decided_at = ? WHERE id = ? AND status = 'approved'"),
    slots: db.prepare('SELECT slot FROM toys WHERE slot IS NOT NULL ORDER BY slot').pluck(),
    oldestShown: db.prepare('SELECT id, token, slot FROM toys WHERE slot IS NOT NULL ORDER BY seq LIMIT 1'),
    oldestWaiting: db.prepare("SELECT id, token FROM toys WHERE status = 'approved' AND slot IS NULL ORDER BY seq, id LIMIT 1"),
    get: db.prepare('SELECT id, token, slot, shape FROM toys WHERE id = ?'),
    setSlot: db.prepare('UPDATE toys SET slot = ?, seq = ? WHERE id = ?'),
    publicPng: db.prepare("SELECT png FROM toys WHERE token = ? AND status = 'approved'").pluck(),
    adminPng: db.prepare("SELECT png FROM toys WHERE id = ? AND status IN ('pending','approved')").pluck(),
    addSession: db.prepare('INSERT INTO sessions VALUES (?, ?)'),
    session: db.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?').pluck(),
    dropSession: db.prepare('DELETE FROM sessions WHERE hash = ? OR expires <= ?'),
  };

  const freeSlot = () => {
    const taken = new Set(q.slots.all());
    for (let i = 0; i < maxOnTree; i++) if (!taken.has(i)) return i;
    return null;
  };

  // Вешает игрушку; если мест нет, снимает ту, что висит дольше всех.
  const hang = (id) => {
    let slot = freeSlot();
    let out = null;
    if (slot === null) {
      out = q.oldestShown.get();
      slot = out.slot;
      q.setSlot.run(null, ++seq, out.id);
    }
    q.setSlot.run(slot, ++seq, id);
    const toy = q.get.get(id);
    return { id, token: toy.token, shape: toy.shape, slot, out: out && { id: out.id, token: out.token } };
  };

  const cooldownLeft = (device, now = Date.now()) => {
    const last = q.lastSubmit.get(device);
    return last === undefined ? 0 : Math.max(0, last + cooldownMs - now);
  };

  return {
    secret,
    cooldownLeft,
    alreadySubmitted: (device, submitId) => q.bySubmit.get(device, submitId) !== undefined,
    queueFull: () => q.countPending.get() >= maxQueue,

    submit: db.transaction((device, submitId, png, shape = 'free') => {
      if (q.bySubmit.get(device, submitId) !== undefined) return { ok: true, duplicate: true };
      const now = Date.now();
      const left = cooldownLeft(device, now);
      if (left > 0) return { ok: false, reason: 'cooldown', left };
      if (q.countPending.get() >= maxQueue) return { ok: false, reason: 'full' };
      const id = Number(q.insert.run(submitId, device, png, shape, now).lastInsertRowid);
      q.touchDevice.run(device, now);
      return { ok: true, toy: { id, createdAt: now } };
    }),

    // null = кто-то уже решил раньше
    accept: db.transaction((id) => {
      const done = q.accept.run(randomBytes(16).toString('base64url'), Date.now(), id).changes;
      return done ? hang(id) : null;
    }),
    reject: (id) => q.reject.run(Date.now(), id).changes > 0,

    remove: db.transaction((id) => {
      const toy = q.get.get(id);
      if (!q.remove.run(Date.now(), id).changes) return null;
      const next = toy.slot === null ? null : q.oldestWaiting.get();
      return { id, token: toy.token, next: next ? hang(next.id) : null };
    }),

    rotate: db.transaction(() => {
      const next = q.oldestWaiting.get();
      return next ? hang(next.id) : null;
    }),

    pending: () => q.pending.all(),
    approved: () => q.approved.all().map((t) => ({ id: t.id, onTree: !!t.onTree })),
    onTree: () => q.onTree.all(),
    totalApproved: () => q.countApproved.get(),
    publicPng: (token) => q.publicPng.get(token),
    adminPng: (id) => q.adminPng.get(id),

    createSession() {
      const token = randomBytes(32).toString('base64url');
      q.addSession.run(sha(token), Date.now() + SESSION_MS);
      return { token, maxAge: SESSION_MS };
    },
    validSession: (token) => !!token && q.session.get(sha(token), Date.now()) === 1,
    dropSession: (token) => q.dropSession.run(sha(token), Date.now()),
    close: () => db.close(),
  };
}
