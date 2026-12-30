import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  ConnectionMode,
  ConnectionLineType,
  MarkerType,
  BaseEdge,
  EdgeLabelRenderer,
  useReactFlow,
} from '@xyflow/react';
import {
  uid,
  makeField,
  makeTable,
  sampleModel,
  findTable,
  findField,
  relationLabel,
  relationWarning,
  modelWarnings,
  layoutModel,
  isValidModel,
} from './model.js';
import { DIALECTS, parseSql, exportSql, SAMPLE_SQL } from './sql.js';

const STORAGE_KEY = 'sql-node-designer:v1';
const SIDEBAR_KEY = 'sql-node-designer:sidebar';
const FIELD_TYPES = [
  'BIGINT', 'INTEGER', 'SMALLINT', 'VARCHAR(255)', 'VARCHAR(100)', 'TEXT',
  'DECIMAL(12,2)', 'DOUBLE', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'TIMESTAMPTZ',
  'JSON', 'JSONB', 'UUID', 'BLOB',
];
const FK_ACTIONS = ['NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT'];

function loadInitialModel() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValidModel(parsed)) return parsed;
    }
  } catch {
    // localStorage broken/unavailable: fall back to sample data
  }
  return sampleModel();
}

function Toggle({ label, title, active, onClick }) {
  return (
    <button
      type="button"
      className={`toggle nodrag${active ? ' toggle--on' : ''}`}
      title={title}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function TableNode({ data, selected }) {
  const { table, fkFieldIds, connectedFieldIds, callbacks } = data;
  const handleClass = (fieldId) =>
    `field-handle${connectedFieldIds.has(fieldId) ? ' field-handle--connected' : ''}`;
  return (
    <div className={`table-node${selected ? ' table-node--selected' : ''}`}>
      <div className="table-node__header">
        <input
          className="table-node__name nodrag"
          value={table.name}
          spellCheck={false}
          aria-label="Table name"
          onChange={(e) => callbacks.renameTable(table.id, e.target.value)}
        />
        {table.stub && <span className="badge" title="Referenced table with no CREATE TABLE">external</span>}
        <button
          type="button"
          className="icon-btn nodrag"
          title="Delete table"
          onClick={() => callbacks.deleteTable(table.id)}
        >
          ×
        </button>
      </div>
      <div className="table-node__fields">
        {table.fields.map((field) => (
          <div className="field-row" key={field.id}>
            <Handle type="target" position={Position.Left} id={`${field.id}-lt`} className={handleClass(field.id)} />
            <Handle type="source" position={Position.Left} id={`${field.id}-ls`} className={handleClass(field.id)} />
            <input
              className="field-row__name nodrag"
              value={field.name}
              spellCheck={false}
              aria-label="Field name"
              onChange={(e) => callbacks.updateField(table.id, field.id, { name: e.target.value })}
            />
            {fkFieldIds.has(field.id) && <span className="fk-badge" title="Foreign key">FK</span>}
            <input
              className="field-row__type nodrag"
              value={field.type}
              spellCheck={false}
              list="field-types"
              aria-label="Data type"
              onChange={(e) => callbacks.updateField(table.id, field.id, { type: e.target.value })}
            />
            <div className="field-row__toggles">
              <Toggle label="PK" title="Primary key" active={field.pk}
                onClick={() => callbacks.updateField(table.id, field.id, { pk: !field.pk, notNull: !field.pk ? true : field.notNull })} />
              <Toggle label="NN" title="NOT NULL" active={field.notNull}
                onClick={() => callbacks.updateField(table.id, field.id, { notNull: !field.notNull })} />
              <Toggle label="UQ" title="UNIQUE" active={field.unique}
                onClick={() => callbacks.updateField(table.id, field.id, { unique: !field.unique })} />
              <Toggle label="AI" title="Auto increment (AUTO_INCREMENT / SERIAL / IDENTITY)" active={field.autoIncrement}
                onClick={() => callbacks.updateField(table.id, field.id, { autoIncrement: !field.autoIncrement })} />
            </div>
            <button
              type="button"
              className="icon-btn nodrag"
              title="Delete field"
              onClick={() => callbacks.deleteField(table.id, field.id)}
            >
              ×
            </button>
            <Handle type="source" position={Position.Right} id={`${field.id}-rs`} className={handleClass(field.id)} />
            <Handle type="target" position={Position.Right} id={`${field.id}-rt`} className={handleClass(field.id)} />
          </div>
        ))}
      </div>
      <button type="button" className="add-field nodrag" onClick={() => callbacks.addField(table.id)}>
        + Add field
      </button>
    </div>
  );
}

const nodeTypes = { table: TableNode };

// Spline (cubic bezier) relation edge. Control points extend horizontally
// from both handles; the label sits on the curve at the first sampled point
// that is not covered by either table node, so same-column relations
// (order_items -> orders) keep a readable label in the gap beside the nodes.
function RelationEdge({
  id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
  style, markerEnd, data,
}) {
  const dist = Math.hypot(targetX - sourceX, targetY - sourceY);
  const offset = Math.max(36, Math.min(110, dist * 0.32));
  const dir = (pos) => (pos === Position.Left ? -1 : 1);
  const c1x = sourceX + dir(sourcePosition) * offset;
  const c2x = targetX + dir(targetPosition) * offset;
  const path = `M ${sourceX},${sourceY} C ${c1x},${sourceY} ${c2x},${targetY} ${targetX},${targetY}`;
  const pointAt = (t) => {
    const u = 1 - t;
    return {
      x: u * u * u * sourceX + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * targetX,
      y: u * u * u * sourceY + 3 * u * u * t * sourceY + 3 * u * t * t * targetY + t * t * t * targetY,
    };
  };
  const rects = (data && data.rects) || [];
  const covered = (pt) =>
    rects.some((rc) => pt.x > rc.x - 16 && pt.x < rc.x + rc.w + 16 && pt.y > rc.y - 12 && pt.y < rc.y + rc.h + 12);
  let labelPoint = pointAt(0.5);
  for (const t of [0.5, 0.38, 0.62, 0.26, 0.74, 0.15, 0.85]) {
    const pt = pointAt(t);
    if (!covered(pt)) { labelPoint = pt; break; }
  }
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} interactionWidth={18} />
      <EdgeLabelRenderer>
        <div
          className={`edge-label${data && data.warning ? ' edge-label--warning' : ''}`}
          style={{ transform: `translate(-50%, -50%) translate(${labelPoint.x}px, ${labelPoint.y}px)` }}
        >
          {data ? data.label : ''}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const edgeTypes = { relation: RelationEdge };

function Designer() {
  const reactFlow = useReactFlow();
  const [model, setModel] = useState(loadInitialModel);
  const [selected, setSelected] = useState(null); // { kind: 'table'|'relation', id }
  const [tab, setTab] = useState('props'); // props | import | export
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_KEY) !== 'closed'; } catch { return true; }
  });
  const openTab = useCallback((next) => {
    setTab(next);
    setSidebarOpen(true);
  }, []);
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'open' : 'closed'); } catch { /* ignore */ }
  }, [sidebarOpen]);
  const [importDialect, setImportDialect] = useState('mysql');
  const [importText, setImportText] = useState(SAMPLE_SQL);
  const [importWarnings, setImportWarnings] = useState([]);
  const [importing, setImporting] = useState(false);
  const [exportDialect, setExportDialect] = useState('mysql');
  const [message, setMessage] = useState('');

  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const [, setHistoryTick] = useState(0);
  const modelRef = useRef(model);
  modelRef.current = model;
  const coalesceRef = useRef({ key: '', time: 0 });
  const dragStartModelRef = useRef(null);
  const connectStartRef = useRef(null);
  const messageTimerRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(model)); } catch { /* ignore */ }
    }, 300);
    return () => clearTimeout(timer);
  }, [model]);

  const showMessage = useCallback((text) => {
    setMessage(text);
    clearTimeout(messageTimerRef.current);
    messageTimerRef.current = setTimeout(() => setMessage(''), 4200);
  }, []);

  // Every model change goes through here for undo/redo.
  // coalesceKey: continuous typing in one input creates a single undo step.
  const commit = useCallback((next, coalesceKey = '') => {
    const now = Date.now();
    const coalesce = coalesceKey && coalesceRef.current.key === coalesceKey && now - coalesceRef.current.time < 1000;
    if (!coalesce) {
      pastRef.current.push(JSON.stringify(modelRef.current));
      if (pastRef.current.length > 100) pastRef.current.shift();
      futureRef.current = [];
      setHistoryTick((t) => t + 1);
    }
    coalesceRef.current = { key: coalesceKey, time: now };
    setModel(next);
  }, []);

  const undo = useCallback(() => {
    if (!pastRef.current.length) return;
    futureRef.current.push(JSON.stringify(modelRef.current));
    setModel(JSON.parse(pastRef.current.pop()));
    setSelected(null);
    setHistoryTick((t) => t + 1);
  }, []);

  const redo = useCallback(() => {
    if (!futureRef.current.length) return;
    pastRef.current.push(JSON.stringify(modelRef.current));
    setModel(JSON.parse(futureRef.current.pop()));
    setSelected(null);
    setHistoryTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      const target = e.target;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && selected?.kind === 'relation') {
        e.preventDefault();
        commit({
          ...modelRef.current,
          relations: modelRef.current.relations.filter((r) => r.id !== selected.id),
        });
        setSelected(null);
        showMessage('Relation deleted. Ctrl+Z to undo.');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, selected, commit, showMessage]);

  const callbacks = useMemo(() => ({
    renameTable: (tableId, name) => {
      const m = modelRef.current;
      commit(
        { ...m, tables: m.tables.map((t) => (t.id === tableId ? { ...t, name } : t)) },
        `rename-table-${tableId}`,
      );
    },
    deleteTable: (tableId) => {
      const m = modelRef.current;
      const table = findTable(m, tableId);
      if (!window.confirm(`Delete table "${table ? table.name : ''}" and its relations? (Ctrl+Z can undo)`)) return;
      commit({
        tables: m.tables.filter((t) => t.id !== tableId),
        relations: m.relations.filter((r) => r.fromTable !== tableId && r.toTable !== tableId),
      });
      setSelected(null);
    },
    addField: (tableId) => {
      const m = modelRef.current;
      commit({
        ...m,
        tables: m.tables.map((t) => {
          if (t.id !== tableId) return t;
          let n = t.fields.length + 1;
          const names = new Set(t.fields.map((f) => f.name));
          while (names.has(`field_${n}`)) n += 1;
          return { ...t, fields: [...t.fields, makeField({ name: `field_${n}`, type: 'VARCHAR(255)' })] };
        }),
      });
    },
    updateField: (tableId, fieldId, patch) => {
      const m = modelRef.current;
      const coalesceKey = 'name' in patch || 'type' in patch ? `field-${fieldId}-${Object.keys(patch)[0]}` : '';
      commit(
        {
          ...m,
          tables: m.tables.map((t) =>
            t.id === tableId
              ? { ...t, fields: t.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)) }
              : t,
          ),
        },
        coalesceKey,
      );
    },
    deleteField: (tableId, fieldId) => {
      const m = modelRef.current;
      commit({
        tables: m.tables.map((t) =>
          t.id === tableId ? { ...t, fields: t.fields.filter((f) => f.id !== fieldId) } : t,
        ),
        relations: m.relations.filter(
          (r) => !(r.fromTable === tableId && r.fromField === fieldId) && !(r.toTable === tableId && r.toField === fieldId),
        ),
      });
    },
  }), [commit]);

  const fkFieldIdsByTable = useMemo(() => {
    const map = new Map();
    for (const r of model.relations) {
      if (!map.has(r.fromTable)) map.set(r.fromTable, new Set());
      map.get(r.fromTable).add(r.fromField);
    }
    return map;
  }, [model]);

  const connectedFieldIdsByTable = useMemo(() => {
    const map = new Map();
    const add = (tableId, fieldId) => {
      if (!map.has(tableId)) map.set(tableId, new Set());
      map.get(tableId).add(fieldId);
    };
    for (const r of model.relations) {
      add(r.fromTable, r.fromField);
      add(r.toTable, r.toField);
    }
    return map;
  }, [model]);

  const nodes = useMemo(
    () =>
      model.tables.map((table) => ({
        id: table.id,
        type: 'table',
        position: { x: table.x, y: table.y },
        // MiniMap only draws nodes with a size (measured/width/initialWidth);
        // model-derived nodes have no measured size, so declare initial*.
        // Estimated height: header + add-field button ~65px, each field 31px.
        initialWidth: 356,
        initialHeight: 65 + table.fields.length * 31,
        selected: selected?.kind === 'table' && selected.id === table.id,
        data: {
          table,
          fkFieldIds: fkFieldIdsByTable.get(table.id) || new Set(),
          connectedFieldIds: connectedFieldIdsByTable.get(table.id) || new Set(),
          callbacks,
        },
      })),
    [model, selected, fkFieldIdsByTable, connectedFieldIdsByTable, callbacks],
  );

  const edges = useMemo(
    () =>
      model.relations.map((relation) => {
        const fromTable = findTable(model, relation.fromTable);
        const toTable = findTable(model, relation.toTable);
        const warning = relationWarning(model, relation);
        // Pick handle sides from the tables' relative positions. Same-column
        // tables (e.g. order_items -> orders) connect around the same side so
        // the spline runs through the empty gap beside the nodes; opposite
        // sides would put the curve (and its label) behind a node.
        const dx = fromTable && toTable ? fromTable.x - toTable.x : 0;
        let sourceSide = 'r';
        let targetSide = 'l';
        if (dx > 140) {
          sourceSide = 'l';
          targetSide = 'r';
        } else if (dx >= -140) {
          const side = fromTable && fromTable.x < 100 ? 'r' : 'l';
          sourceSide = side;
          targetSide = side;
        }
        const isSelected = selected?.kind === 'relation' && selected.id === relation.id;
        const stroke = warning ? '#d97706' : isSelected ? '#2563eb' : '#64748b';
        const rectOf = (t) => (t ? { x: t.x, y: t.y, w: 356, h: 65 + t.fields.length * 31 } : null);
        return {
          id: relation.id,
          type: 'relation',
          source: relation.fromTable,
          sourceHandle: `${relation.fromField}-${sourceSide}s`,
          target: relation.toTable,
          targetHandle: `${relation.toField}-${targetSide}t`,
          selected: isSelected,
          data: {
            label: `${relationLabel(model, relation)}${warning ? ' \u26a0' : ''}`,
            warning: Boolean(warning),
            rects: [rectOf(fromTable), rectOf(toTable)].filter(Boolean),
          },
          style: {
            stroke,
            strokeWidth: isSelected ? 2.4 : 1.6,
            strokeDasharray: warning ? '6 4' : undefined,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
        };
      }),
    [model, selected],
  );

  const addTableAt = useCallback((position) => {
    const m = modelRef.current;
    let n = m.tables.length + 1;
    const names = new Set(m.tables.map((t) => t.name));
    while (names.has(`table_${n}`)) n += 1;
    const table = makeTable(`table_${n}`, position.x, position.y);
    commit({ ...m, tables: [...m.tables, table] });
    setSelected({ kind: 'table', id: table.id });
    setTab('props');
  }, [commit]);

  const addTableCenter = useCallback(() => {
    const center = reactFlow.screenToFlowPosition({
      x: window.innerWidth / 2 - 178,
      y: window.innerHeight / 2 - 80,
    });
    const offset = (modelRef.current.tables.length % 5) * 28;
    addTableAt({ x: center.x + offset, y: center.y + offset });
  }, [reactFlow, addTableAt]);

  const onCanvasDoubleClick = useCallback((e) => {
    if (!e.target.classList || !e.target.classList.contains('react-flow__pane')) return;
    const position = reactFlow.screenToFlowPosition({ x: e.clientX - 178, y: e.clientY - 22 });
    addTableAt(position);
  }, [reactFlow, addTableAt]);

  const onNodesChange = useCallback((changes) => {
    const positions = changes.filter((c) => c.type === 'position' && c.position);
    if (!positions.length) return;
    setModel((m) => ({
      ...m,
      tables: m.tables.map((t) => {
        const change = positions.find((c) => c.id === t.id);
        return change ? { ...t, x: change.position.x, y: change.position.y } : t;
      }),
    }));
  }, []);

  const fieldIdFromHandle = (handleId) => (handleId ? handleId.replace(/-(lt|ls|rs|rt)$/, '') : '');

  const onConnect = useCallback((params) => {
    const m = modelRef.current;
    const start = connectStartRef.current;
    // The field the drag starts from is the FK; the drop field is the reference.
    let fkTableId = params.source;
    let fkFieldId = fieldIdFromHandle(params.sourceHandle);
    let refTableId = params.target;
    let refFieldId = fieldIdFromHandle(params.targetHandle);
    if (start && start.nodeId === params.target && fieldIdFromHandle(start.handleId) === refFieldId) {
      fkTableId = params.target;
      fkFieldId = refFieldId;
      refTableId = params.source;
      refFieldId = fieldIdFromHandle(params.sourceHandle);
    }
    if (fkTableId === refTableId && fkFieldId === refFieldId) {
      showMessage('Cannot connect a field to itself.');
      return;
    }
    const duplicate = m.relations.some(
      (r) => r.fromTable === fkTableId && r.fromField === fkFieldId && r.toTable === refTableId && r.toField === refFieldId,
    );
    if (duplicate) {
      showMessage('This relation already exists.');
      return;
    }
    const relation = {
      id: uid('r'),
      fromTable: fkTableId,
      fromField: fkFieldId,
      toTable: refTableId,
      toField: refFieldId,
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    };
    commit({ ...m, relations: [...m.relations, relation] });
    setSelected({ kind: 'relation', id: relation.id });
    setTab('props');
    const warning = relationWarning({ ...m, relations: [...m.relations, relation] }, relation);
    if (warning) showMessage(`Relation created with a warning: ${warning}`);
  }, [commit, showMessage]);

  const runImport = useCallback(async () => {
    setImporting(true);
    try {
      const { model: imported, warnings } = await parseSql(importText, importDialect);
      setImportWarnings(warnings);
      if (!imported.tables.length) {
        showMessage('No tables could be built from this SQL. See the warnings in the Import panel.');
        return;
      }
      commit(imported);
      setSelected(null);
      showMessage(
        `Built ${imported.tables.length} tables, ${imported.relations.length} relations` +
          (warnings.length ? `, ${warnings.length} warnings.` : '.'),
      );
      setTimeout(() => reactFlow.fitView({ padding: 0.15, duration: 300 }), 60);
    } catch (err) {
      setImportWarnings([`Import error: ${err.message}`]);
    } finally {
      setImporting(false);
    }
  }, [importText, importDialect, commit, reactFlow, showMessage]);

  const exported = useMemo(() => exportSql(model, exportDialect), [model, exportDialect]);
  const warnings = useMemo(() => modelWarnings(model), [model]);

  const copyExport = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(exported.sql);
      showMessage('SQL copied to clipboard.');
    } catch {
      showMessage('The browser blocked automatic copy; select the text in the Export box and press Ctrl+C.');
    }
  }, [exported.sql, showMessage]);

  const downloadExport = useCallback(() => {
    const blob = new Blob([exported.sql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `schema-${exportDialect}.sql`;
    a.click();
    URL.revokeObjectURL(url);
  }, [exported.sql, exportDialect]);

  const selectedTable = selected?.kind === 'table' ? findTable(model, selected.id) : null;
  const selectedRelation = selected?.kind === 'relation'
    ? model.relations.find((r) => r.id === selected.id) || null
    : null;

  const updateRelation = (patch) => {
    if (!selectedRelation) return;
    commit({
      ...model,
      relations: model.relations.map((r) => (r.id === selectedRelation.id ? { ...r, ...patch } : r)),
    });
  };

  return (
    <div className="app">
      <datalist id="field-types">
        {FIELD_TYPES.map((t) => <option key={t} value={t} />)}
      </datalist>
      <header className="toolbar">
        <div className="toolbar__title">SQL Node Designer</div>
        <button type="button" className="btn btn--primary" onClick={addTableCenter}>+ Table</button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            commit(layoutModel(model));
            setTimeout(() => reactFlow.fitView({ padding: 0.15, duration: 300 }), 60);
          }}
        >
          Auto layout
        </button>
        <button type="button" className={`btn${tab === 'import' ? ' btn--active' : ''}`} onClick={() => openTab('import')}>
          Import SQL
        </button>
        <button type="button" className={`btn${tab === 'export' ? ' btn--active' : ''}`} onClick={() => openTab('export')}>
          Export SQL
        </button>
        <span className="toolbar__sep" />
        <button type="button" className="btn" onClick={undo} disabled={!pastRef.current.length} title="Ctrl+Z">Undo</button>
        <button type="button" className="btn" onClick={redo} disabled={!futureRef.current.length} title="Ctrl+Shift+Z">Redo</button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (!window.confirm('Reset to sample data? The current model will be replaced (Ctrl+Z can undo).')) return;
            commit(sampleModel());
            setSelected(null);
            setTimeout(() => reactFlow.fitView({ padding: 0.15, duration: 300 }), 60);
          }}
        >
          Sample data
        </button>
        <div className="toolbar__meta">
          {model.tables.length} tables · {model.relations.length} relations
          {warnings.length ? ` · ${warnings.length} warnings` : ''}
        </div>
      </header>

      <div className="main">
        <div className="canvas" onDoubleClick={onCanvasDoubleClick}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onNodeClick={(_, node) => { setSelected({ kind: 'table', id: node.id }); setTab('props'); }}
            onEdgeClick={(_, edge) => { setSelected({ kind: 'relation', id: edge.id }); setTab('props'); }}
            onPaneClick={() => setSelected(null)}
            onNodeDragStart={() => { dragStartModelRef.current = JSON.stringify(modelRef.current); }}
            onNodeDragStop={() => {
              if (dragStartModelRef.current && dragStartModelRef.current !== JSON.stringify(modelRef.current)) {
                pastRef.current.push(dragStartModelRef.current);
                if (pastRef.current.length > 100) pastRef.current.shift();
                futureRef.current = [];
                setHistoryTick((t) => t + 1);
              }
              dragStartModelRef.current = null;
            }}
            onConnectStart={(_, params) => { connectStartRef.current = params; }}
            onConnect={onConnect}
            onConnectEnd={() => { connectStartRef.current = null; }}
            connectionMode={ConnectionMode.Loose}
            connectionLineType={ConnectionLineType.Bezier}
            connectionLineStyle={{ stroke: '#2563eb', strokeWidth: 1.8 }}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            minZoom={0.2}
            maxZoom={2}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#cbd5e1" />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              nodeColor="#8fa3bd"
              nodeStrokeColor="#54677f"
              nodeStrokeWidth={1.5}
              nodeBorderRadius={0}
              maskColor="rgba(203,213,225,0.45)"
              style={{ backgroundColor: '#e8edf3' }}
            />
          </ReactFlow>
          <div className="canvas__hint">
            Double-click empty space to add a table · drag from an FK field connector to the target field to create a relation
          </div>
          {message && <div className="canvas__message">{message}</div>}
        </div>

        <aside className={`panel${sidebarOpen ? '' : ' panel--collapsed'}`}>
          {!sidebarOpen && (
            <div className="panel__rail">
              <button
                type="button"
                className="rail-btn rail-btn--toggle"
                title="Expand sidebar"
                aria-label="Expand sidebar"
                onClick={() => setSidebarOpen(true)}
              >
                {'\u00ab'}
              </button>
              {[['props', 'Properties'], ['import', 'Import SQL'], ['export', 'Export SQL']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`rail-btn rail-btn--tab${tab === id ? ' rail-btn--active' : ''}`}
                  title={label}
                  onClick={() => openTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="panel__inner" aria-hidden={!sidebarOpen}>
          <div className="panel__tabs">
            <button type="button" className={tab === 'props' ? 'tab tab--active' : 'tab'} onClick={() => setTab('props')}>Properties</button>
            <button type="button" className={tab === 'import' ? 'tab tab--active' : 'tab'} onClick={() => setTab('import')}>Import SQL</button>
            <button type="button" className={tab === 'export' ? 'tab tab--active' : 'tab'} onClick={() => setTab('export')}>Export SQL</button>
            <button
              type="button"
              className="tab tab--collapse"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              onClick={() => setSidebarOpen(false)}
            >
              {'\u00bb'}
            </button>
          </div>

          {tab === 'props' && (
            <div className="panel__body">
              {selectedRelation && (
                <>
                  <h2>Relation {relationLabel(model, selectedRelation)}</h2>
                  <p className="panel__text">
                    <strong>{findTable(model, selectedRelation.fromTable)?.name}.{findField(model, selectedRelation.fromTable, selectedRelation.fromField)?.name}</strong>
                    {' '}(foreign key) {'\u2192'}{' '}
                    <strong>{findTable(model, selectedRelation.toTable)?.name}.{findField(model, selectedRelation.toTable, selectedRelation.toField)?.name}</strong>
                  </p>
                  {relationWarning(model, selectedRelation) && (
                    <div className="warning">{relationWarning(model, selectedRelation)}</div>
                  )}
                  <label className="field-label">
                    ON DELETE
                    <select value={selectedRelation.onDelete} onChange={(e) => updateRelation({ onDelete: e.target.value })}>
                      {FK_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </label>
                  <label className="field-label">
                    ON UPDATE
                    <select value={selectedRelation.onUpdate} onChange={(e) => updateRelation({ onUpdate: e.target.value })}>
                      {FK_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={() => {
                      commit({ ...model, relations: model.relations.filter((r) => r.id !== selectedRelation.id) });
                      setSelected(null);
                    }}
                  >
                    Delete relation
                  </button>
                </>
              )}

              {selectedTable && !selectedRelation && (
                <>
                  <h2>Table {selectedTable.name}</h2>
                  <p className="panel__text">
                    {selectedTable.fields.length} fields ·{' '}
                    {selectedTable.fields.filter((f) => f.pk).length} PK columns
                    {selectedTable.stub ? ' · external stub table' : ''}
                  </p>
                  <p className="panel__text panel__text--muted">
                    Edit the table name, field names/types and PK/NN/UQ/AI right in the node on the canvas.
                    Drag from a field connector on the node edge to a field of another table to create a relation.
                  </p>
                  <div className="panel__row">
                    <button type="button" className="btn" onClick={() => callbacks.addField(selectedTable.id)}>+ Add field</button>
                    <button type="button" className="btn btn--danger" onClick={() => callbacks.deleteTable(selectedTable.id)}>Delete table</button>
                  </div>
                </>
              )}

              {!selectedTable && !selectedRelation && (
                <>
                  <h2>Model</h2>
                  <p className="panel__text">
                    {model.tables.length} tables, {model.tables.reduce((sum, t) => sum + t.fields.length, 0)} fields,{' '}
                    {model.relations.length} relations. The model is saved automatically in this browser.
                  </p>
                  <p className="panel__text panel__text--muted">
                    Click a table or a relation line to edit its properties. The N-1 / 1-1 label is derived
                    from the FK field: a UNIQUE FK makes the relation 1-1.
                  </p>
                </>
              )}

              {warnings.length > 0 && (
                <>
                  <h3>Model warnings</h3>
                  {warnings.map((w, i) => <div className="warning" key={i}>{w}</div>)}
                </>
              )}
            </div>
          )}

          {tab === 'import' && (
            <div className="panel__body">
              <h2>Import SQL</h2>
              <p className="panel__text panel__text--muted">
                Paste CREATE TABLE DDL (with ALTER TABLE ADD FOREIGN KEY if any). Unsupported parts
                are listed as warnings, never dropped silently. Import replaces the whole current model;
                Ctrl+Z can undo.
              </p>
              <label className="field-label">
                Dialect
                <select value={importDialect} onChange={(e) => setImportDialect(e.target.value)}>
                  {DIALECTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </label>
              <textarea
                className="sql-textarea"
                value={importText}
                spellCheck={false}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="CREATE TABLE ..."
              />
              <div className="panel__row">
                <button type="button" className="btn btn--primary" onClick={runImport} disabled={importing}>
                  {importing ? 'Building...' : 'Build model'}
                </button>
                <button type="button" className="btn" onClick={() => setImportText(SAMPLE_SQL)}>Load sample SQL</button>
              </div>
              {importWarnings.length > 0 && (
                <>
                  <h3>Import warnings</h3>
                  {importWarnings.map((w, i) => <div className="warning" key={i}>{w}</div>)}
                </>
              )}
            </div>
          )}

          {tab === 'export' && (
            <div className="panel__body">
              <h2>Export SQL</h2>
              <label className="field-label">
                Dialect
                <select value={exportDialect} onChange={(e) => setExportDialect(e.target.value)}>
                  {DIALECTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </label>
              <textarea className="sql-textarea" value={exported.sql} readOnly spellCheck={false} />
              <div className="panel__row">
                <button type="button" className="btn btn--primary" onClick={copyExport}>Copy SQL</button>
                <button type="button" className="btn" onClick={downloadExport}>Download .sql</button>
              </div>
              {exported.warnings.length > 0 && (
                <>
                  <h3>Export warnings</h3>
                  {exported.warnings.map((w, i) => <div className="warning" key={i}>{w}</div>)}
                </>
              )}
            </div>
          )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Designer />
    </ReactFlowProvider>
  );
}
