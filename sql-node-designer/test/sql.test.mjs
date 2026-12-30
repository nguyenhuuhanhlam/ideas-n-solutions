// Parse + export tests for 3 dialects. Run: npm test
import assert from 'node:assert/strict';
import { parseSql, exportSql, splitStatements } from '../src/sql.js';
import { sampleModel } from '../src/model.js';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL ${name}: ${err.message}`);
  }
}

const table = (model, name) => model.tables.find((t) => t.name === name);
const field = (model, tableName, fieldName) =>
  table(model, tableName).fields.find((f) => f.name === fieldName);

await check('splitStatements respects strings containing ;', () => {
  const parts = splitStatements("CREATE TABLE a (x VARCHAR(9) DEFAULT 'a;b'); INSERT INTO a VALUES ('c');");
  assert.equal(parts.length, 2);
});

await check('MySQL: AUTO_INCREMENT, composite PK at table end, FK ON DELETE CASCADE, INSERT becomes a warning', async () => {
  const ddl = `
    CREATE TABLE users (
      id BIGINT NOT NULL AUTO_INCREMENT,
      email VARCHAR(255) NOT NULL UNIQUE,
      name VARCHAR(100) DEFAULT 'x;y',
      PRIMARY KEY (id),
      KEY idx_name (name)
    );
    CREATE TABLE orders (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      total DECIMAL(12,2) DEFAULT 0,
      CONSTRAINT fk_o_u FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE SET NULL
    );
    INSERT INTO users VALUES (1, 'a', 'b');
  `;
  const { model, warnings } = await parseSql(ddl, 'mysql');
  assert.equal(model.tables.length, 2);
  assert.equal(table(model, 'users').fields.length, 3);
  assert.equal(field(model, 'users', 'id').pk, true);
  assert.equal(field(model, 'users', 'id').autoIncrement, true);
  assert.equal(field(model, 'users', 'email').unique, true);
  assert.equal(field(model, 'users', 'email').notNull, true);
  assert.equal(field(model, 'users', 'name').defaultValue, "'x;y'");
  assert.equal(field(model, 'orders', 'total').type, 'DECIMAL(12,2)');
  assert.equal(model.relations.length, 1);
  assert.equal(model.relations[0].onDelete, 'CASCADE');
  assert.equal(model.relations[0].onUpdate, 'SET NULL');
  assert.ok(warnings.some((w) => w.includes('INSERT')), 'missing INSERT warning');
  assert.ok(warnings.some((w) => w.includes('Index')), 'missing index warning');

  const out = exportSql(model, 'mysql');
  assert.ok(out.sql.includes('CREATE TABLE `users`'));
  assert.ok(out.sql.indexOf('`users`') < out.sql.indexOf('`orders`'), 'users must be created before orders');
  assert.ok(out.sql.includes('AUTO_INCREMENT'));
  assert.ok(out.sql.includes('FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE SET NULL'));
});

await check('PostgreSQL: SERIAL, IDENTITY, inline REFERENCES, ALTER ADD FK, CREATE INDEX warning', async () => {
  const ddl = `
    CREATE TABLE users (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE TABLE orders (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note TEXT
    );
    ALTER TABLE orders ADD CONSTRAINT fk2 FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE;
    CREATE INDEX idx1 ON orders(user_id);
  `;
  const { model, warnings } = await parseSql(ddl, 'postgresql');
  assert.equal(model.tables.length, 2);
  assert.equal(field(model, 'users', 'id').autoIncrement, true);
  assert.equal(field(model, 'users', 'id').pk, true);
  assert.equal(field(model, 'orders', 'id').autoIncrement, true, 'IDENTITY must become autoIncrement');
  assert.equal(field(model, 'users', 'created_at').defaultValue, 'now()');
  // inline REFERENCES + ALTER on the same column pair: deduped to 1 relation
  assert.equal(model.relations.length, 1);
  assert.equal(model.relations[0].onDelete, 'CASCADE');
  assert.ok(warnings.some((w) => w.includes('INDEX')), 'missing CREATE INDEX warning');

  const out = exportSql(model, 'postgresql');
  assert.ok(out.sql.includes('CREATE TABLE "users"'));
  assert.ok(out.sql.includes('"id" SERIAL PRIMARY KEY') || out.sql.includes('"id" BIGSERIAL PRIMARY KEY'));
  assert.ok(out.sql.includes('REFERENCES "users" ("id") ON DELETE CASCADE'));
});

await check('SQLite: AUTOINCREMENT, composite PK order_items, FK CASCADE', async () => {
  const ddl = `
    CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, total REAL DEFAULT 0);
    CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL UNIQUE);
    CREATE TABLE order_items (
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      qty INTEGER DEFAULT 1,
      PRIMARY KEY (order_id, product_id),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `;
  const { model } = await parseSql(ddl, 'sqlite');
  assert.equal(model.tables.length, 3);
  assert.equal(field(model, 'orders', 'id').autoIncrement, true);
  assert.equal(field(model, 'order_items', 'order_id').pk, true);
  assert.equal(field(model, 'order_items', 'product_id').pk, true);
  assert.equal(model.relations.length, 2);

  const out = exportSql(model, 'sqlite');
  assert.ok(out.sql.includes('"id" INTEGER PRIMARY KEY AUTOINCREMENT'));
  assert.ok(out.sql.includes('PRIMARY KEY ("order_id", "product_id")'));
  assert.ok(out.sql.includes('FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE'));
  assert.ok(out.sql.indexOf('"order_items"') > out.sql.indexOf('"orders"'), 'order_items created after orders');
});

await check('FK to a table without CREATE TABLE -> stub + warning, no silent drop', async () => {
  const { model, warnings } = await parseSql(
    'CREATE TABLE orders (id BIGINT PRIMARY KEY, user_id BIGINT REFERENCES users(id));',
    'postgresql',
  );
  const stub = table(model, 'users');
  assert.ok(stub && stub.stub, 'must have stub table users');
  assert.equal(model.relations.length, 1);
  assert.ok(warnings.some((w) => w.includes('external stub')));
  const out = exportSql(model, 'postgresql');
  assert.ok(!out.sql.includes('CREATE TABLE "users"'), 'stub gets no CREATE');
  assert.ok(out.sql.includes('REFERENCES "users" ("id")'));
});

await check('Unparseable statement becomes a warning, the rest still builds', async () => {
  const { model, warnings } = await parseSql(
    'CREATE TABLE ok_table (id BIGINT PRIMARY KEY); CREATE TABLE broken (@@@);',
    'mysql',
  );
  assert.ok(table(model, 'ok_table'));
  assert.ok(warnings.some((w) => w.includes('Could not parse')));
});

await check('Export sample data: 4 tables, all 3 dialects have full constraints', () => {
  const model = sampleModel();
  for (const dialect of ['mysql', 'postgresql', 'sqlite']) {
    const { sql, warnings } = exportSql(model, dialect);
    assert.equal((sql.match(/CREATE TABLE/g) || []).length, 4, dialect);
    assert.equal((sql.match(/FOREIGN KEY/g) || []).length, 3, dialect);
    assert.ok(sql.includes('PRIMARY KEY ('), `${dialect} missing composite PK order_items`);
    assert.deepEqual(warnings, [], `${dialect} should have no warnings: ${warnings.join(' | ')}`);
  }
});

console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
