# SQL Node Designer

Demo SQL schema designer with tables as nodes on a canvas: each table is a node,
each field is a row with round connectors on both edges; drag from a foreign-key
field to the target field to create a relation (spline curve).

## Run

```bash
npm install
npm run dev     # http://127.0.0.1:5185
npm test        # parse + export tests for 3 dialects
npm run build   # base './' is fixed in vite.config.js
```

## Demo features

- Add/delete tables (+ Table button or double-click empty space), add/delete fields,
  inline editing of table name, field name/type, PK / NOT NULL / UNIQUE / auto increment.
- Drag field to field to create a relation: the drag-start field is the FK, the
  N-1 / 1-1 label is derived (UNIQUE FK means 1-1); a target column that is not
  PK/UNIQUE is flagged with an amber dashed line and a warning.
- Right sidebar (collapsible to a narrow rail, state saved in localStorage):
  Properties (relation ON DELETE / ON UPDATE), Import SQL, Export SQL.
- Import MySQL / PostgreSQL / SQLite DDL (node-sql-parser): CREATE TABLE,
  inline + composite PK, UNIQUE, DEFAULT, AUTO_INCREMENT / SERIAL / IDENTITY / AUTOINCREMENT,
  in-table FK, inline REFERENCES, ALTER TABLE ADD FOREIGN KEY.
  Unsupported statements are listed as warnings, never dropped silently.
- Live SQL export from the model with dialect picker, copy or download .sql;
  referenced tables are created first, FKs as constraints, composite PK at table end.
- Auto-save to localStorage, undo/redo (Ctrl+Z / Ctrl+Shift+Z), auto layout by FK dependency.

## Out of demo scope

Real database connections, migration diff, composite FKs, enums, schema/namespace,
auto-generated many-to-many junction tables, drag to reorder fields.
