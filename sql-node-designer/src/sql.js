// Parse DDL (CREATE TABLE / ALTER TABLE ADD FK) thành mô hình node,
// và export mô hình ngược ra SQL. Dialect: mysql | postgresql | sqlite.
// Parser: node-sql-parser, nạp riêng từng dialect để bundle nhẹ.

import { makeField, makeTable, uid, layoutModel, modelWarnings } from './model.js';

export const DIALECTS = [
  { id: 'mysql', label: 'MySQL' },
  { id: 'postgresql', label: 'PostgreSQL' },
  { id: 'sqlite', label: 'SQLite' },
];

const PARSER_MODULES = {
  mysql: () => import('node-sql-parser/build/mysql.js'),
  postgresql: () => import('node-sql-parser/build/postgresql.js'),
  sqlite: () => import('node-sql-parser/build/sqlite.js'),
};
const PARSER_DATABASE = { mysql: 'MySQL', postgresql: 'PostgreSQL', sqlite: 'SQLite' };

async function loadParser(dialect) {
  const mod = await PARSER_MODULES[dialect]();
  const Parser = mod.Parser || (mod.default && mod.default.Parser);
  return new Parser();
}

// Tách câu lệnh theo dấu ; ở cấp ngoài cùng, tôn trọng chuỗi nháy đơn/kép/backtick
// và comment -- /* */. Nhờ vậy một câu lỗi không giết cả loạt import.
export function splitStatements(sql) {
  const statements = [];
  let current = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1] || '';
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === ch) {
          if (sql[j + 1] === ch) { j += 2; continue; }
          j += 1;
          break;
        }
        if (ch === "'" && sql[j] === '\\') j += 1;
        j += 1;
      }
      current += sql.slice(i, j);
      i = j;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

// node-sql-parser không hiểu GENERATED ... AS IDENTITY (PostgreSQL).
// Gỡ cụm đó trước khi parse và ghi nhớ cột nào là identity để gắn autoIncrement sau.
function extractIdentity(sql) {
  const identityColumns = [];
  const cleaned = sql.replace(
    /([A-Za-z_][\w$]*|"[^"]+"|`[^`]+`)\s+([A-Za-z]+(?:\s*\([^)]*\))?)\s+GENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY(?:\s*\([^)]*\))?/gi,
    (match, column, type) => {
      identityColumns.push(column.replace(/^["`]|["`]$/g, ''));
      return `${column} ${type}`;
    },
  );
  return { cleaned, identityColumns };
}

function columnName(ref) {
  if (!ref) return '';
  const col = ref.column !== undefined ? ref.column : ref;
  if (typeof col === 'string') return col;
  if (col && col.expr && typeof col.expr.value === 'string') return col.expr.value;
  if (col && typeof col.value === 'string') return col.value;
  return '';
}

function tableName(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry;
  return entry.table || '';
}

function typeString(definition) {
  if (!definition || !definition.dataType) return 'TEXT';
  let type = definition.dataType.toUpperCase();
  if (definition.length !== undefined && definition.length !== null) {
    type += definition.scale !== undefined && definition.scale !== null
      ? `(${definition.length},${definition.scale})`
      : `(${definition.length})`;
  }
  if (Array.isArray(definition.suffix) && definition.suffix.length) {
    type += ' ' + definition.suffix.join(' ').toUpperCase();
  }
  return type;
}

function defaultString(defaultVal) {
  if (!defaultVal || defaultVal.value === undefined || defaultVal.value === null) return '';
  const v = defaultVal.value;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  switch (v.type) {
    case 'number':
      return String(v.value);
    case 'single_quote_string':
    case 'double_quote_string':
      return `'${String(v.value).replace(/'/g, "''")}'`;
    case 'bool':
      return v.value ? 'TRUE' : 'FALSE';
    case 'null':
      return 'NULL';
    case 'function': {
      const name = (v.name && v.name.name && v.name.name[0] && v.name.name[0].value) || 'function';
      const args = v.args && Array.isArray(v.args.value)
        ? v.args.value.map((a) => defaultString({ value: a })).join(', ')
        : '';
      return `${name}(${args})`;
    }
    case 'column_ref':
      return columnName(v);
    case 'origin':
      return String(v.value).toUpperCase();
    default:
      if (v.value !== undefined && (typeof v.value === 'string' || typeof v.value === 'number')) {
        return String(v.value);
      }
      return '';
  }
}

function onAction(referenceDefinition, kind) {
  const actions = (referenceDefinition && referenceDefinition.on_action) || [];
  const found = actions.find((a) => a.type === `on ${kind}`);
  if (!found) return 'NO ACTION';
  const raw = (found.value && found.value.value) || '';
  return String(raw).toUpperCase() || 'NO ACTION';
}

// Trả về { model, warnings }. Câu lệnh không hỗ trợ -> cảnh báo, không bỏ lặng.
export async function parseSql(sqlText, dialect) {
  const parser = await loadParser(dialect);
  const database = PARSER_DATABASE[dialect];
  const warnings = [];
  const tables = [];
  const tableByName = new Map();
  const pendingRelations = []; // { fromTableName, fromFieldName, toTableName, toFieldName, onDelete, onUpdate }

  const getOrCreateStub = (name) => {
    const key = name.toLowerCase();
    if (!tableByName.has(key)) {
      const stub = makeTable(name, 60, 60, []);
      stub.stub = true;
      tables.push(stub);
      tableByName.set(key, stub);
    }
    return tableByName.get(key);
  };

  const addFk = (fromTableName, definition, referenceDefinition, context) => {
    const fromColumns = (definition || []).map(columnName).filter(Boolean);
    const toTableName = tableName(referenceDefinition && referenceDefinition.table && referenceDefinition.table[0]);
    const toColumns = ((referenceDefinition && referenceDefinition.definition) || []).map(columnName).filter(Boolean);
    if (!fromColumns.length || !toTableName || !toColumns.length) {
      warnings.push(`${context}: khoá ngoại thiếu cột/bảng đích, đã bỏ qua quan hệ này.`);
      return;
    }
    if (fromColumns.length > 1 || toColumns.length > 1) {
      warnings.push(
        `${context}: FK ghép nhiều cột (${fromColumns.join(', ')} → ${toTableName}.${toColumns.join(', ')}) chưa hỗ trợ ở demo, quan hệ chưa được vẽ.`,
      );
      return;
    }
    pendingRelations.push({
      fromTableName,
      fromFieldName: fromColumns[0],
      toTableName,
      toFieldName: toColumns[0],
      onDelete: onAction(referenceDefinition, 'delete'),
      onUpdate: onAction(referenceDefinition, 'update'),
    });
  };

  const statements = splitStatements(sqlText);
  if (!statements.length) {
    return { model: { tables: [], relations: [] }, warnings: ['Chưa có câu lệnh SQL nào để dựng mô hình.'] };
  }

  for (const statement of statements) {
    const { cleaned, identityColumns } = extractIdentity(statement);
    let ast;
    try {
      ast = parser.astify(cleaned, { database });
    } catch (err) {
      const preview = statement.replace(/\s+/g, ' ').slice(0, 80);
      warnings.push(`Không parse được câu lệnh: "${preview}…" (${String(err.message).slice(0, 100)})`);
      continue;
    }
    const nodes = Array.isArray(ast) ? ast : [ast];
    for (const node of nodes) {
      if (!node || !node.type) continue;

      if (node.type === 'create' && node.keyword === 'table') {
        const name = tableName(node.table && node.table[0]);
        if (!name) {
          warnings.push('CREATE TABLE không đọc được tên bảng, đã bỏ qua.');
          continue;
        }
        if (node.query_expr || node.as) {
          warnings.push(`CREATE TABLE ${name} AS SELECT chưa hỗ trợ, đã bỏ qua.`);
          continue;
        }
        const existing = tableByName.get(name.toLowerCase());
        const table = existing && existing.stub ? existing : makeTable(name, 60, 60, []);
        if (existing && !existing.stub) {
          warnings.push(`Bảng ${name} xuất hiện hai lần; giữ định nghĩa sau.`);
          tables.splice(tables.indexOf(existing), 1);
        }
        delete table.stub;
        table.name = name;
        table.fields = [];
        if (!tables.includes(table)) tables.push(table);
        tableByName.set(name.toLowerCase(), table);

        const identitySet = new Set(identityColumns.map((c) => c.toLowerCase()));
        for (const def of node.create_definitions || []) {
          if (def.resource === 'column') {
            const fieldName = columnName(def.column);
            const type = typeString(def.definition);
            const field = makeField({
              name: fieldName,
              type,
              pk: Boolean(def.primary_key),
              notNull: Boolean(def.nullable && def.nullable.type === 'not null'),
              unique: Boolean(def.unique),
              autoIncrement:
                Boolean(def.auto_increment) ||
                identitySet.has(fieldName.toLowerCase()) ||
                /^(SERIAL|BIGSERIAL|SMALLSERIAL)$/i.test(type),
              defaultValue: defaultString(def.default_val),
            });
            if (def.check) warnings.push(`CHECK trên cột ${name}.${fieldName} chưa hỗ trợ, không đưa vào mô hình.`);
            if (def.comment) warnings.push(`COMMENT trên cột ${name}.${fieldName} chưa hỗ trợ, không đưa vào mô hình.`);
            table.fields.push(field);
            if (def.reference_definition) {
              addFk(name, [{ column: fieldName }], def.reference_definition, `${name}.${fieldName}`);
            }
          } else if (def.resource === 'constraint') {
            const constraintType = String(def.constraint_type || '').toLowerCase();
            if (constraintType === 'primary key') {
              for (const ref of def.definition || []) {
                const field = table.fields.find((f) => f.name.toLowerCase() === columnName(ref).toLowerCase());
                if (field) { field.pk = true; field.notNull = true; }
              }
            } else if (constraintType === 'foreign key') {
              addFk(name, def.definition, def.reference_definition, `Bảng ${name}`);
            } else if (constraintType === 'unique') {
              const cols = (def.definition || []).map(columnName).filter(Boolean);
              if (cols.length === 1) {
                const field = table.fields.find((f) => f.name.toLowerCase() === cols[0].toLowerCase());
                if (field) field.unique = true;
              } else {
                warnings.push(`UNIQUE ghép (${cols.join(', ')}) ở bảng ${name} chưa hỗ trợ, không đưa vào mô hình.`);
              }
            } else {
              warnings.push(
                `Constraint ${String(def.constraint_type || '').toUpperCase()} ở bảng ${name} chưa hỗ trợ, không đưa vào mô hình.`,
              );
            }
          } else if (def.resource === 'index') {
            warnings.push(`Index ${def.index || ''} ở bảng ${name} chưa hỗ trợ, không đưa vào mô hình.`);
          } else {
            warnings.push(`Phần tử ${def.resource || 'không rõ'} ở bảng ${name} chưa hỗ trợ, không đưa vào mô hình.`);
          }
        }
        if (node.table_options) {
          warnings.push(`Tuỳ chọn bảng của ${name} (ENGINE/CHARSET…) không đưa vào mô hình.`);
        }
      } else if (node.type === 'alter') {
        const name = tableName(node.table && node.table[0]);
        const exprs = Array.isArray(node.expr) ? node.expr : node.expr ? [node.expr] : [];
        let handled = false;
        for (const expr of exprs) {
          const def = expr && expr.create_definitions;
          if (
            expr && expr.action === 'add' && def &&
            String(def.constraint_type || '').toLowerCase() === 'foreign key'
          ) {
            addFk(name, def.definition, def.reference_definition, `ALTER TABLE ${name}`);
            handled = true;
          }
        }
        if (!handled) {
          warnings.push(`ALTER TABLE ${name} (không phải ADD FOREIGN KEY) chưa hỗ trợ, đã bỏ qua.`);
        }
      } else if (node.type === 'create') {
        warnings.push(`CREATE ${String(node.keyword || '').toUpperCase()} chưa hỗ trợ, đã bỏ qua.`);
      } else {
        warnings.push(`Câu lệnh ${String(node.type).toUpperCase()} không thuộc DDL tạo bảng, đã bỏ qua.`);
      }
    }
  }

  // Nối quan hệ sau khi đã có đủ bảng; bảng/cột đích thiếu thì tạo stub để vẫn thấy đường nối.
  const relations = [];
  for (const pending of pendingRelations) {
    const fromTable = tableByName.get(pending.fromTableName.toLowerCase()) || getOrCreateStub(pending.fromTableName);
    const toTable = tableByName.get(pending.toTableName.toLowerCase()) || getOrCreateStub(pending.toTableName);
    let fromField = fromTable.fields.find((f) => f.name.toLowerCase() === pending.fromFieldName.toLowerCase());
    if (!fromField) {
      fromField = makeField({ name: pending.fromFieldName, type: 'BIGINT' });
      fromTable.fields.push(fromField);
      warnings.push(`Cột FK ${pending.fromTableName}.${pending.fromFieldName} không có trong định nghĩa bảng, đã tạo field tạm.`);
    }
    let toField = toTable.fields.find((f) => f.name.toLowerCase() === pending.toFieldName.toLowerCase());
    if (!toField) {
      toField = makeField({ name: pending.toFieldName, type: 'BIGINT', pk: true, notNull: true });
      toTable.fields.push(toField);
      if (toTable.stub) {
        warnings.push(`Bảng ${pending.toTableName} được tham chiếu nhưng không có CREATE TABLE; đã tạo bảng tạm (ngoài) với cột ${pending.toFieldName}.`);
      } else {
        warnings.push(`Cột đích ${pending.toTableName}.${pending.toFieldName} không có trong định nghĩa bảng, đã tạo field tạm.`);
      }
    }
    const duplicate = relations.some(
      (r) => r.fromTable === fromTable.id && r.fromField === fromField.id && r.toTable === toTable.id && r.toField === toField.id,
    );
    if (!duplicate) {
      relations.push({
        id: uid('r'),
        fromTable: fromTable.id,
        fromField: fromField.id,
        toTable: toTable.id,
        toField: toField.id,
        onDelete: pending.onDelete,
        onUpdate: pending.onUpdate,
      });
    }
  }

  const model = layoutModel({ tables, relations });
  return { model, warnings };
}

// ---------- Export ----------

function quoteIdent(name, dialect) {
  const clean = String(name || '').trim();
  if (dialect === 'mysql') return '`' + clean.replace(/`/g, '``') + '`';
  return '"' + clean.replace(/"/g, '""') + '"';
}

function exportType(field, dialect) {
  let type = (field.type || 'TEXT').trim().toUpperCase();
  const serial = type.match(/^(SMALLSERIAL|SERIAL|BIGSERIAL)$/);
  if (serial) {
    if (dialect === 'postgresql') return type;
    if (dialect === 'mysql') return serial[1] === 'BIGSERIAL' ? 'BIGINT' : 'INTEGER';
    return 'INTEGER';
  }
  if (dialect === 'sqlite' && /^(BIGINT|SMALLINT|TINYINT|INT)$/.test(type)) return 'INTEGER';
  if (dialect === 'mysql' && type === 'TIMESTAMPTZ') return 'TIMESTAMP';
  if (dialect === 'postgresql' && type === 'DATETIME') return 'TIMESTAMP';
  return type;
}

function fieldLine(field, table, dialect, singlePk) {
  const parts = [quoteIdent(field.name, dialect)];
  let type = exportType(field, dialect);
  const isSerialType = /^(SMALLSERIAL|SERIAL|BIGSERIAL)$/.test(type);
  if (field.autoIncrement && dialect === 'postgresql' && !isSerialType) {
    if (type === 'BIGINT') type = 'BIGSERIAL';
    else if (type === 'INTEGER' || type === 'INT') type = 'SERIAL';
    else if (type === 'SMALLINT') type = 'SMALLSERIAL';
  }
  if (field.autoIncrement && dialect === 'sqlite') type = 'INTEGER';
  parts.push(type);

  const sqliteAutoPk = dialect === 'sqlite' && field.autoIncrement && field.pk && singlePk;
  if (field.pk && singlePk) parts.push('PRIMARY KEY');
  if (sqliteAutoPk) parts.push('AUTOINCREMENT');
  if (field.autoIncrement && dialect === 'mysql') parts.push('AUTO_INCREMENT');
  if (field.notNull && !sqliteAutoPk) parts.push('NOT NULL');
  if (field.unique && !field.pk) parts.push('UNIQUE');
  if (field.defaultValue && String(field.defaultValue).trim()) {
    parts.push(`DEFAULT ${String(field.defaultValue).trim()}`);
  }
  return '  ' + parts.join(' ');
}

// Sắp xếp bảng: bảng được tham chiếu tạo trước. Vòng FK -> giữ thứ tự gốc + cảnh báo.
function orderTables(model, warnings) {
  const real = model.tables.filter((t) => !t.stub);
  const ids = new Set(real.map((t) => t.id));
  const deps = new Map(real.map((t) => [t.id, new Set()]));
  for (const r of model.relations) {
    if (r.fromTable !== r.toTable && ids.has(r.fromTable) && ids.has(r.toTable)) {
      deps.get(r.fromTable).add(r.toTable);
    }
  }
  const ordered = [];
  const done = new Set();
  const remaining = [...real];
  let progressed = true;
  while (remaining.length && progressed) {
    progressed = false;
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      const table = remaining[i];
      if ([...deps.get(table.id)].every((d) => done.has(d))) {
        ordered.push(table);
        done.add(table.id);
        remaining.splice(i, 1);
        progressed = true;
      }
    }
  }
  if (remaining.length) {
    warnings.push(
      `Có vòng phụ thuộc FK giữa: ${remaining.map((t) => t.name).join(', ')}. Thứ tự CREATE giữ nguyên, có thể cần tách FK thành ALTER TABLE khi chạy thật.`,
    );
    ordered.push(...remaining);
  }
  return ordered;
}

export function exportSql(model, dialect) {
  const warnings = modelWarnings(model);
  const tables = orderTables(model, warnings);
  const byId = new Map(model.tables.map((t) => [t.id, t]));
  const statements = [];

  for (const table of tables) {
    const pkFields = table.fields.filter((f) => f.pk);
    const singlePk = pkFields.length === 1;
    const lines = table.fields.map((f) => fieldLine(f, table, dialect, singlePk));
    if (pkFields.length > 1) {
      lines.push(`  PRIMARY KEY (${pkFields.map((f) => quoteIdent(f.name, dialect)).join(', ')})`);
    }
    for (const relation of model.relations.filter((r) => r.fromTable === table.id)) {
      const fkField = table.fields.find((f) => f.id === relation.fromField);
      const toTable = byId.get(relation.toTable);
      const toField = toTable && toTable.fields.find((f) => f.id === relation.toField);
      if (!fkField || !toTable || !toField) continue;
      const constraintName = `fk_${table.name}_${fkField.name}`.replace(/[^\w]/g, '_');
      let line =
        `  CONSTRAINT ${quoteIdent(constraintName, dialect)} FOREIGN KEY (${quoteIdent(fkField.name, dialect)})` +
        ` REFERENCES ${quoteIdent(toTable.name, dialect)} (${quoteIdent(toField.name, dialect)})`;
      if (relation.onDelete && relation.onDelete !== 'NO ACTION') line += ` ON DELETE ${relation.onDelete}`;
      if (relation.onUpdate && relation.onUpdate !== 'NO ACTION') line += ` ON UPDATE ${relation.onUpdate}`;
      lines.push(line);
    }
    statements.push(`CREATE TABLE ${quoteIdent(table.name, dialect)} (\n${lines.join(',\n')}\n);`);
  }

  const stubNames = model.tables.filter((t) => t.stub).map((t) => t.name);
  if (stubNames.length) {
    warnings.push(`Bảng tạm (ngoài) không xuất CREATE TABLE: ${stubNames.join(', ')}. FK vẫn tham chiếu tới các bảng này.`);
  }
  return { sql: statements.join('\n\n') + (statements.length ? '\n' : ''), warnings };
}

export const SAMPLE_SQL = `-- Dán DDL của bạn vào đây, hoặc dùng mẫu này
CREATE TABLE users (
  id BIGINT NOT NULL AUTO_INCREMENT,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(100) NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE RESTRICT
);

INSERT INTO users (email, full_name) VALUES ('a@example.com', 'A');
`;
