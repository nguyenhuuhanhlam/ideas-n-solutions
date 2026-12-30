// Mô hình dữ liệu của SQL Node Designer.
// Table:    { id, name, x, y, stub?, fields: Field[] }
// Field:    { id, name, type, pk, notNull, unique, autoIncrement, defaultValue }
// Relation: { id, fromTable, fromField, toTable, toField, onDelete, onUpdate }
//   from* = phía khoá ngoại (FK), to* = cột được tham chiếu.

let counter = 0;
export function uid(prefix = 'id') {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function makeField(partial = {}) {
  return {
    id: uid('f'),
    name: 'field',
    type: 'VARCHAR(255)',
    pk: false,
    notNull: false,
    unique: false,
    autoIncrement: false,
    defaultValue: '',
    ...partial,
  };
}

export function makeTable(name, x = 80, y = 80, fields) {
  return {
    id: uid('t'),
    name,
    x,
    y,
    fields: fields || [
      makeField({ name: 'id', type: 'BIGINT', pk: true, notNull: true, autoIncrement: true }),
    ],
  };
}

export function sampleModel() {
  const users = makeTable('users', 60, 60, [
    makeField({ name: 'id', type: 'BIGINT', pk: true, notNull: true, autoIncrement: true }),
    makeField({ name: 'email', type: 'VARCHAR(255)', notNull: true, unique: true }),
    makeField({ name: 'full_name', type: 'VARCHAR(100)', notNull: true }),
    makeField({ name: 'created_at', type: 'TIMESTAMP', notNull: true, defaultValue: 'CURRENT_TIMESTAMP' }),
  ]);
  const products = makeTable('products', 60, 380, [
    makeField({ name: 'id', type: 'BIGINT', pk: true, notNull: true, autoIncrement: true }),
    makeField({ name: 'sku', type: 'VARCHAR(50)', notNull: true, unique: true }),
    makeField({ name: 'name', type: 'VARCHAR(255)', notNull: true }),
    makeField({ name: 'price', type: 'DECIMAL(12,2)', notNull: true, defaultValue: '0' }),
  ]);
  const orders = makeTable('orders', 516, 60, [
    makeField({ name: 'id', type: 'BIGINT', pk: true, notNull: true, autoIncrement: true }),
    makeField({ name: 'user_id', type: 'BIGINT', notNull: true }),
    makeField({ name: 'status', type: 'VARCHAR(30)', notNull: true, defaultValue: "'pending'" }),
    makeField({ name: 'total', type: 'DECIMAL(12,2)', notNull: true, defaultValue: '0' }),
    makeField({ name: 'created_at', type: 'TIMESTAMP', notNull: true, defaultValue: 'CURRENT_TIMESTAMP' }),
  ]);
  const orderItems = makeTable('order_items', 516, 380, [
    makeField({ name: 'order_id', type: 'BIGINT', pk: true, notNull: true }),
    makeField({ name: 'product_id', type: 'BIGINT', pk: true, notNull: true }),
    makeField({ name: 'qty', type: 'INTEGER', notNull: true, defaultValue: '1' }),
    makeField({ name: 'unit_price', type: 'DECIMAL(12,2)', notNull: true }),
  ]);
  const rel = (from, fromName, to, toName, onDelete = 'CASCADE') => ({
    id: uid('r'),
    fromTable: from.id,
    fromField: from.fields.find((f) => f.name === fromName).id,
    toTable: to.id,
    toField: to.fields.find((f) => f.name === toName).id,
    onDelete,
    onUpdate: 'NO ACTION',
  });
  return {
    tables: [users, products, orders, orderItems],
    relations: [
      rel(orders, 'user_id', users, 'id', 'RESTRICT'),
      rel(orderItems, 'order_id', orders, 'id', 'CASCADE'),
      rel(orderItems, 'product_id', products, 'id', 'RESTRICT'),
    ],
  };
}

export function findTable(model, tableId) {
  return model.tables.find((t) => t.id === tableId) || null;
}

export function findField(model, tableId, fieldId) {
  const table = findTable(model, tableId);
  if (!table) return null;
  return table.fields.find((f) => f.id === fieldId) || null;
}

// Nhãn quan hệ tự suy: FK UNIQUE -> 1–1, còn lại N–1.
export function relationLabel(model, relation) {
  const fk = findField(model, relation.fromTable, relation.fromField);
  return fk && fk.unique ? '1–1' : 'N–1';
}

// Cột đích không phải PK/UNIQUE thì quan hệ không hợp lệ khi export.
export function relationWarning(model, relation) {
  const fromTable = findTable(model, relation.fromTable);
  const toTable = findTable(model, relation.toTable);
  const fk = findField(model, relation.fromTable, relation.fromField);
  const target = findField(model, relation.toTable, relation.toField);
  if (!fromTable || !toTable || !fk || !target) return 'Quan hệ trỏ tới bảng/field không còn tồn tại.';
  if (!target.pk && !target.unique) {
    return `${fromTable.name}.${fk.name} → ${toTable.name}.${target.name}: cột đích không phải PK/UNIQUE, database sẽ từ chối FK này.`;
  }
  return null;
}

export function modelWarnings(model) {
  const warnings = [];
  const tableNames = new Map();
  for (const table of model.tables) {
    const key = table.name.trim().toLowerCase();
    if (!key) warnings.push('Có bảng chưa có tên.');
    else if (tableNames.has(key)) warnings.push(`Tên bảng trùng: ${table.name}.`);
    else tableNames.set(key, table.id);
    const fieldNames = new Set();
    for (const field of table.fields) {
      const fk = field.name.trim().toLowerCase();
      if (!fk) warnings.push(`Bảng ${table.name} có field chưa có tên.`);
      else if (fieldNames.has(fk)) warnings.push(`Bảng ${table.name} trùng tên field: ${field.name}.`);
      else fieldNames.add(fk);
      if (!field.type.trim()) warnings.push(`Field ${table.name}.${field.name} chưa có kiểu dữ liệu.`);
    }
    if (!table.stub && !table.fields.some((f) => f.pk)) {
      warnings.push(`Bảng ${table.name} chưa có khoá chính (PK).`);
    }
  }
  for (const relation of model.relations) {
    const w = relationWarning(model, relation);
    if (w) warnings.push(w);
  }
  return warnings;
}

// Xếp lớp theo phụ thuộc FK: bảng được tham chiếu nằm lớp trái hơn bảng chứa FK.
export function layoutModel(model) {
  const tables = model.tables.map((t) => ({ ...t }));
  const byId = new Map(tables.map((t) => [t.id, t]));
  const deps = new Map(tables.map((t) => [t.id, new Set()]));
  for (const r of model.relations) {
    if (r.fromTable !== r.toTable && byId.has(r.fromTable) && byId.has(r.toTable)) {
      deps.get(r.fromTable).add(r.toTable);
    }
  }
  const layer = new Map();
  const visiting = new Set();
  const compute = (id) => {
    if (layer.has(id)) return layer.get(id);
    if (visiting.has(id)) return 0; // vòng FK: cắt để không lặp vô hạn
    visiting.add(id);
    let max = -1;
    for (const dep of deps.get(id)) max = Math.max(max, compute(dep));
    visiting.delete(id);
    const value = max + 1;
    layer.set(id, value);
    return value;
  };
  for (const t of tables) compute(t.id);

  const columns = new Map();
  for (const t of tables) {
    const l = layer.get(t.id) || 0;
    if (!columns.has(l)) columns.set(l, []);
    columns.get(l).push(t);
  }
  const NODE_W = 356;
  const GAP_X = 140;
  const GAP_Y = 56;
  for (const [l, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
    let y = 60;
    for (const t of column) {
      t.x = 60 + l * (NODE_W + GAP_X);
      t.y = y;
      const height = 44 + t.fields.length * 31 + 38;
      y += height + GAP_Y;
    }
  }
  return { ...model, tables };
}

export function isValidModel(value) {
  return (
    value &&
    Array.isArray(value.tables) &&
    Array.isArray(value.relations) &&
    value.tables.every(
      (t) => t && typeof t.id === 'string' && typeof t.name === 'string' && Array.isArray(t.fields),
    )
  );
}
