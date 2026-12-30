// Test parse + export cho 3 dialect. Chạy: npm test
import assert from 'node:assert/strict';
import { parseSql, exportSql, splitStatements } from '../src/sql.js';
import { sampleModel } from '../src/model.js';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ĐẠT  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`HỎNG ${name}: ${err.message}`);
  }
}

const table = (model, name) => model.tables.find((t) => t.name === name);
const field = (model, tableName, fieldName) =>
  table(model, tableName).fields.find((f) => f.name === fieldName);

await check('splitStatements tôn trọng chuỗi chứa dấu ;', () => {
  const parts = splitStatements("CREATE TABLE a (x VARCHAR(9) DEFAULT 'a;b'); INSERT INTO a VALUES ('c');");
  assert.equal(parts.length, 2);
});

await check('MySQL: AUTO_INCREMENT, PK ghép khai cuối bảng, FK ON DELETE CASCADE, INSERT thành cảnh báo', async () => {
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
  assert.ok(warnings.some((w) => w.includes('INSERT')), 'thiếu cảnh báo INSERT');
  assert.ok(warnings.some((w) => w.includes('Index')), 'thiếu cảnh báo index');

  const out = exportSql(model, 'mysql');
  assert.ok(out.sql.includes('CREATE TABLE `users`'));
  assert.ok(out.sql.indexOf('`users`') < out.sql.indexOf('`orders`'), 'users phải tạo trước orders');
  assert.ok(out.sql.includes('AUTO_INCREMENT'));
  assert.ok(out.sql.includes('FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE SET NULL'));
});

await check('PostgreSQL: SERIAL, IDENTITY, REFERENCES inline, ALTER ADD FK, CREATE INDEX cảnh báo', async () => {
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
  assert.equal(field(model, 'orders', 'id').autoIncrement, true, 'IDENTITY phải thành autoIncrement');
  assert.equal(field(model, 'users', 'created_at').defaultValue, 'now()');
  // REFERENCES inline + ALTER cùng một cặp cột: dedupe còn 1 quan hệ
  assert.equal(model.relations.length, 1);
  assert.equal(model.relations[0].onDelete, 'CASCADE');
  assert.ok(warnings.some((w) => w.includes('INDEX')), 'thiếu cảnh báo CREATE INDEX');

  const out = exportSql(model, 'postgresql');
  assert.ok(out.sql.includes('CREATE TABLE "users"'));
  assert.ok(out.sql.includes('"id" SERIAL PRIMARY KEY') || out.sql.includes('"id" BIGSERIAL PRIMARY KEY'));
  assert.ok(out.sql.includes('REFERENCES "users" ("id") ON DELETE CASCADE'));
});

await check('SQLite: AUTOINCREMENT, PK ghép order_items, FK CASCADE', async () => {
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
  assert.ok(out.sql.indexOf('"order_items"') > out.sql.indexOf('"orders"'), 'order_items tạo sau orders');
});

await check('FK tới bảng không có CREATE TABLE -> stub + cảnh báo, không bỏ lặng', async () => {
  const { model, warnings } = await parseSql(
    'CREATE TABLE orders (id BIGINT PRIMARY KEY, user_id BIGINT REFERENCES users(id));',
    'postgresql',
  );
  const stub = table(model, 'users');
  assert.ok(stub && stub.stub, 'phải có bảng tạm users');
  assert.equal(model.relations.length, 1);
  assert.ok(warnings.some((w) => w.includes('bảng tạm')));
  const out = exportSql(model, 'postgresql');
  assert.ok(!out.sql.includes('CREATE TABLE "users"'), 'stub không xuất CREATE');
  assert.ok(out.sql.includes('REFERENCES "users" ("id")'));
});

await check('Câu lệnh lỗi parse thành cảnh báo, câu còn lại vẫn dựng được', async () => {
  const { model, warnings } = await parseSql(
    'CREATE TABLE ok_table (id BIGINT PRIMARY KEY); CREATE TABLE broken (@@@);',
    'mysql',
  );
  assert.ok(table(model, 'ok_table'));
  assert.ok(warnings.some((w) => w.includes('Không parse được')));
});

await check('Export dữ liệu mẫu 4 bảng, 3 dialect đều có đủ constraint', () => {
  const model = sampleModel();
  for (const dialect of ['mysql', 'postgresql', 'sqlite']) {
    const { sql, warnings } = exportSql(model, dialect);
    assert.equal((sql.match(/CREATE TABLE/g) || []).length, 4, dialect);
    assert.equal((sql.match(/FOREIGN KEY/g) || []).length, 3, dialect);
    assert.ok(sql.includes('PRIMARY KEY ('), `${dialect} thiếu PK ghép order_items`);
    assert.deepEqual(warnings, [], `${dialect} không nên có cảnh báo: ${warnings.join(' | ')}`);
  }
});

console.log(`\nKết quả: ${passed} đạt, ${failed} hỏng`);
if (failed) process.exit(1);
