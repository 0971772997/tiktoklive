import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

// Lưu JSON xuống đĩa (ghi file tạm rồi đổi tên để không hỏng file khi tắt đột ngột)
export class JsonStore {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.timers = new Map();
  }

  file(name) {
    return path.join(this.dir, name + '.json');
  }

  load(name, fallback) {
    try {
      return JSON.parse(fs.readFileSync(this.file(name), 'utf8'));
    } catch {
      return fallback;
    }
  }

  saveNow(name, data) {
    const f = this.file(name);
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, f);
  }

  // Gom nhiều lần lưu liên tiếp thành 1 lần
  save(name, getData, delay = 400) {
    clearTimeout(this.timers.get(name));
    this.timers.set(name, setTimeout(() => {
      this.timers.delete(name);
      try { this.saveNow(name, getData()); } catch (e) { console.error('[store]', name, e.message); }
    }, delay));
  }

  flush(name, getData) {
    clearTimeout(this.timers.get(name));
    this.timers.delete(name);
    try { this.saveNow(name, getData()); } catch (e) { console.error('[store]', name, e.message); }
  }
}

// PostgreSQL-backed JSON store. Keeps the existing synchronous Engine API by
// loading a small in-memory snapshot once at startup and persisting writes asynchronously.
export class PostgresStore {
  constructor(pool, cache) {
    this.pool = pool;
    this.cache = cache;
    this.timers = new Map();
    this.pending = new Map();
  }

  static async open(connectionString, fallbackDir) {
    const pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 10000 });
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS app_store (
        key text PRIMARY KEY,
        value jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
      const local = new JsonStore(fallbackDir);
      const seeds = new Map([
        ['settings', local.load('settings', {})],
        ['session', local.load('session', {})],
        ['gifts', local.load('gifts', [])],
        ['lyric-offsets', local.load('lyric-offsets', {})],
      ]);
      const rows = await pool.query('SELECT key, value FROM app_store');
      const cache = new Map(rows.rows.map(({ key, value }) => [key, value]));
      for (const [key, value] of seeds) {
        if (!cache.has(key)) {
          await pool.query('INSERT INTO app_store (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(value)]);
          cache.set(key, value);
        }
      }
      return new PostgresStore(pool, cache);
    } catch (error) {
      await pool.end();
      throw error;
    }
  }

  load(name, fallback) {
    return this.cache.has(name) ? this.cache.get(name) : fallback;
  }

  async saveNow(name, data) {
    this.cache.set(name, data);
    await this.pool.query(
      'INSERT INTO app_store (key, value, updated_at) VALUES ($1, $2::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()',
      [name, JSON.stringify(data)],
    );
  }

  save(name, getData, delay = 400) {
    clearTimeout(this.timers.get(name));
    this.pending.set(name, getData);
    this.timers.set(name, setTimeout(() => {
      this.timers.delete(name);
      this.pending.delete(name);
      this.saveNow(name, getData()).catch((e) => console.error('[store]', name, e.message));
    }, delay));
  }

  flush(name, getData) {
    clearTimeout(this.timers.get(name));
    this.timers.delete(name);
    this.pending.delete(name);
    return this.saveNow(name, getData());
  }

  async close() {
    const pending = [...this.pending.entries()];
    this.pending.clear();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    await Promise.all(pending.map(([name, getData]) => this.saveNow(name, getData())));
    await this.pool.end();
  }
}
