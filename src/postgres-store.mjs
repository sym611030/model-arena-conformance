import { createRequire } from 'node:module';
import { ArenaStore } from './store.mjs';

const require = createRequire(import.meta.url);
let PgPool;
try { ({ Pool: PgPool } = require('pg')); } catch { PgPool = undefined; }

/**
 * PostgreSQL-backed state store. The collection API intentionally matches
 * ArenaStore so the runner and HTTP service can switch backends without
 * changing their contracts. The state payload is versioned JSON in one row,
 * while the transaction and row lock provide durable atomic writes.
 */
export class PostgresArenaStore extends ArenaStore {
  constructor(options = {}) {
    super({ filePath: ':postgres:' });
    this.connectionString = options.connectionString || process.env.ARENA_DATABASE_URL || process.env.DATABASE_URL;
    this.pool = options.pool;
    this.table = options.table || 'llm_arena_state';
  }

  async init() {
    if (this.loaded) return this;
    if (!this.pool && !PgPool) throw new Error('PostgreSQL backend requires the optional pg package');
    if (!this.pool) this.pool = new PgPool({ connectionString: this.connectionString });
    await this.pool.query(`CREATE TABLE IF NOT EXISTS ${this.table} (id SMALLINT PRIMARY KEY, schema_version INTEGER NOT NULL, payload JSONB NOT NULL)`);
    const result = await this.pool.query(`SELECT schema_version, payload FROM ${this.table} WHERE id = 1`);
    if (result.rows[0]) this.state = { ...this.state, ...result.rows[0].payload, schemaVersion: Number(result.rows[0].schema_version) };
    else await this._flush();
    this.loaded = true;
    return this;
  }

  async _flush() {
    if (!this.pool) throw new Error('PostgreSQL store is not initialized');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO ${this.table} (id, schema_version, payload) VALUES (1, $1, $2::jsonb)
        ON CONFLICT (id) DO UPDATE SET schema_version = EXCLUDED.schema_version, payload = EXCLUDED.payload`, [this.state.schemaVersion, JSON.stringify(this.state)]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  async close() { if (this.pool?.end) await this.pool.end(); }
}

export function postgresAvailable() { return Boolean(PgPool); }
export default PostgresArenaStore;
