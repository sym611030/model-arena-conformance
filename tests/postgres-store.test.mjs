import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresArenaStore } from '../src/postgres-store.mjs';

test('PostgresArenaStore persists versioned state through the injected pool contract', async () => {
  let row;
  const queries = [];
  const pool = {
    async query(sql, params = []) {
      queries.push(sql);
      if (sql.startsWith('SELECT')) return { rows: row ? [row] : [] };
      if (sql.startsWith('CREATE')) return { rows: [] };
      row = { schema_version: params[0], payload: JSON.parse(params[1]) };
      return { rows: [] };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          queries.push(sql);
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return;
          row = { schema_version: params[0], payload: JSON.parse(params[1]) };
        },
        release() {}
      };
    }
  };
  const store = await new PostgresArenaStore({ pool }).init();
  await store.saveModelSnapshot({ id: 'm1', provider: 'fixture', model: 'demo', revision: 'r1' });
  assert.equal(store.getModelSnapshot('m1').model, 'demo');
  assert.ok(queries.some(query => query.includes('CREATE TABLE')));
  assert.ok(queries.some(query => query === 'BEGIN'));
});
