// Parse DDL (CREATE TABLE / ALTER TABLE ADD FK) into the node model,
// and export the model back to SQL. Dialects: mysql | postgresql | sqlite.
// Parser: node-sql-parser, loaded per dialect to keep the bundle light.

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

// Split statements on top-level semicolons, respecting single/double/backtick
// quoted strings and -- /* */ comments, so one bad statement cannot kill the import.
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

// node-sql-parser does not understand GENERATED ... AS IDENTITY (PostgreSQL).
// Strip that clause before parsing and remember identity columns for autoIncrement.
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

// Returns { model, warnings }. Unsupported statements become warnings, never silent drops.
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
      warnings.push(`${context}: foreign key is missing its column/target table, relation skipped.`);
      return;
    }
    if (fromColumns.length > 1 || toColumns.length > 1) {
      warnings.push(
        `${context}: composite FK (${fromColumns.join(', ')} -> ${toTableName}.${toColumns.join(', ')}) is not supported in this demo, relation not drawn.`,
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
    return { model: { tables: [], relations: [] }, warnings: ['No SQL statements to build a model from.'] };
  }

  for (const statement of statements) {
    const { cleaned, identityColumns } = extractIdentity(statement);
    let ast;
    try {
      ast = parser.astify(cleaned, { database });
    } catch (err) {
      const preview = statement.replace(/\s+/g, ' ').slice(0, 80);
      warnings.push(`Could not parse statement: "${preview}..." (${String(err.message).slice(0, 100)})`);
      continue;
    }
    const nodes = Array.isArray(ast) ? ast : [ast];
    for (const node of nodes) {
      if (!node || !node.type) continue;

      if (node.type === 'create' && node.keyword === 'table') {
        const name = tableName(node.table && node.table[0]);
        if (!name) {
          warnings.push('CREATE TABLE without a readable table name, skipped.');
          continue;
        }
        if (node.query_expr || node.as) {
          warnings.push(`CREATE TABLE ${name} AS SELECT is not supported, skipped.`);
          continue;
        }
        const existing = tableByName.get(name.toLowerCase());
        const table = existing && existing.stub ? existing : makeTable(name, 60, 60, []);
        if (existing && !existing.stub) {
          warnings.push(`Table ${name} appears twice; keeping the later definition.`);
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
            if (def.check) warnings.push(`CHECK on column ${name}.${fieldName} is not supported, left out of the model.`);
            if (def.comment) warnings.push(`COMMENT on column ${name}.${fieldName} is not supported, left out of the model.`);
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
              addFk(name, def.definition, def.reference_definition, `Table ${name}`);
            } else if (constraintType === 'unique') {
              const cols = (def.definition || []).map(columnName).filter(Boolean);
              if (cols.length === 1) {
                const field = table.fields.find((f) => f.name.toLowerCase() === cols[0].toLowerCase());
                if (field) field.unique = true;
              } else {
                warnings.push(`Composite UNIQUE (${cols.join(', ')}) on table ${name} is not supported, left out of the model.`);
              }
            } else {
              warnings.push(
                `Constraint ${String(def.constraint_type || '').toUpperCase()} on table ${name} is not supported, left out of the model.`,
              );
            }
          } else if (def.resource === 'index') {
            warnings.push(`Index ${def.index || ''} on table ${name} is not supported, left out of the model.`);
          } else {
            warnings.push(`Element ${def.resource || 'unknown'} on table ${name} is not supported, left out of the model.`);
          }
        }
        if (node.table_options) {
          warnings.push(`Table options of ${name} (ENGINE/CHARSET...) are left out of the model.`);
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
          warnings.push(`ALTER TABLE ${name} (not ADD FOREIGN KEY) is not supported, skipped.`);
        }
      } else if (node.type === 'create') {
        warnings.push(`CREATE ${String(node.keyword || '').toUpperCase()} is not supported, skipped.`);
      } else {
        warnings.push(`${String(node.type).toUpperCase()} statement is not table DDL, skipped.`);
      }
    }
  }

  // Wire relations once all tables exist; missing target table/column gets a stub so the line still shows.
  const relations = [];
  for (const pending of pendingRelations) {
    const fromTable = tableByName.get(pending.fromTableName.toLowerCase()) || getOrCreateStub(pending.fromTableName);
    const toTable = tableByName.get(pending.toTableName.toLowerCase()) || getOrCreateStub(pending.toTableName);
    let fromField = fromTable.fields.find((f) => f.name.toLowerCase() === pending.fromFieldName.toLowerCase());
    if (!fromField) {
      fromField = makeField({ name: pending.fromFieldName, type: 'BIGINT' });
      fromTable.fields.push(fromField);
      warnings.push(`FK column ${pending.fromTableName}.${pending.fromFieldName} is not in the table definition, created a placeholder field.`);
    }
    let toField = toTable.fields.find((f) => f.name.toLowerCase() === pending.toFieldName.toLowerCase());
    if (!toField) {
      toField = makeField({ name: pending.toFieldName, type: 'BIGINT', pk: true, notNull: true });
      toTable.fields.push(toField);
      if (toTable.stub) {
        warnings.push(`Table ${pending.toTableName} is referenced but has no CREATE TABLE; created an external stub table with column ${pending.toFieldName}.`);
      } else {
        warnings.push(`Target column ${pending.toTableName}.${pending.toFieldName} is not in the table definition, created a placeholder field.`);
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

// Order tables: referenced tables first. FK cycle -> keep original order + warn.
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
      `FK dependency cycle between: ${remaining.map((t) => t.name).join(', ')}. CREATE order kept as-is; you may need to split FKs into ALTER TABLE when running for real.`,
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
    warnings.push(`External stub tables get no CREATE TABLE: ${stubNames.join(', ')}. FKs still reference them.`);
  }
  return { sql: statements.join('\n\n') + (statements.length ? '\n' : ''), warnings };
}

export const SAMPLE_SQL = `-- Paste your DDL here, or use this sample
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
