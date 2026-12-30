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
  MarkerType,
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
    // localStorage hỏng/không dùng được: rơi về dữ liệu mẫu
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
  const { table, fkFieldIds, callbacks } = data;
  return (
    <div className={`table-node${selected ? ' table-node--selected' : ''}`}>
      <div className="table-node__header">
        <input
          className="table-node__name nodrag"
          value={table.name}
          spellCheck={false}
          aria-label="Tên bảng"
          onChange={(e) => callbacks.renameTable(table.id, e.target.value)}
        />
        {table.stub && <span className="badge" title="Bảng được tham chiếu nhưng chưa có CREATE TABLE">ngoài</span>}
        <button
          type="button"
          className="icon-btn nodrag"
          title="Xoá bảng"
          onClick={() => callbacks.deleteTable(table.id)}
        >
          ×
        </button>
      </div>
      <div className="table-node__fields">
        {table.fields.map((field) => (
          <div className="field-row" key={field.id}>
            <Handle type="target" position={Position.Left} id={`${field.id}-lt`} className="field-handle" />
            <Handle type="source" position={Position.Left} id={`${field.id}-ls`} className="field-handle" />
            <input
              className="field-row__name nodrag"
              value={field.name}
              spellCheck={false}
              aria-label="Tên field"
              onChange={(e) => callbacks.updateField(table.id, field.id, { name: e.target.value })}
            />
            {fkFieldIds.has(field.id) && <span className="fk-badge" title="Khoá ngoại">FK</span>}
            <input
              className="field-row__type nodrag"
              value={field.type}
              spellCheck={false}
              list="field-types"
              aria-label="Kiểu dữ liệu"
              onChange={(e) => callbacks.updateField(table.id, field.id, { type: e.target.value })}
            />
            <div className="field-row__toggles">
              <Toggle label="PK" title="Khoá chính" active={field.pk}
                onClick={() => callbacks.updateField(table.id, field.id, { pk: !field.pk, notNull: !field.pk ? true : field.notNull })} />
              <Toggle label="NN" title="NOT NULL" active={field.notNull}
                onClick={() => callbacks.updateField(table.id, field.id, { notNull: !field.notNull })} />
              <Toggle label="UQ" title="UNIQUE" active={field.unique}
                onClick={() => callbacks.updateField(table.id, field.id, { unique: !field.unique })} />
              <Toggle label="AI" title="Tự tăng (AUTO_INCREMENT / SERIAL / IDENTITY)" active={field.autoIncrement}
                onClick={() => callbacks.updateField(table.id, field.id, { autoIncrement: !field.autoIncrement })} />
            </div>
            <button
              type="button"
              className="icon-btn nodrag"
              title="Xoá field"
              onClick={() => callbacks.deleteField(table.id, field.id)}
            >
              ×
            </button>
            <Handle type="source" position={Position.Right} id={`${field.id}-rs`} className="field-handle" />
            <Handle type="target" position={Position.Right} id={`${field.id}-rt`} className="field-handle" />
          </div>
        ))}
      </div>
      <button type="button" className="add-field nodrag" onClick={() => callbacks.addField(table.id)}>
        + Thêm field
      </button>
    </div>
  );
}

const nodeTypes = { table: TableNode };

function Designer() {
  const reactFlow = useReactFlow();
  const [model, setModel] = useState(loadInitialModel);
  const [selected, setSelected] = useState(null); // { kind: 'table'|'relation', id }
  const [tab, setTab] = useState('props'); // props | import | export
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
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(model)); } catch { /* bỏ qua */ }
    }, 300);
    return () => clearTimeout(timer);
  }, [model]);

  const showMessage = useCallback((text) => {
    setMessage(text);
    clearTimeout(messageTimerRef.current);
    messageTimerRef.current = setTimeout(() => setMessage(''), 4200);
  }, []);

  // Mọi thay đổi mô hình đi qua đây để có undo/redo.
  // coalesceKey: gõ phím liên tục trong cùng ô chỉ tạo 1 mốc undo.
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
        showMessage('Đã xoá quan hệ. Ctrl+Z để hoàn tác.');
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
      if (!window.confirm(`Xoá bảng "${table ? table.name : ''}" và các quan hệ của nó? (Ctrl+Z hoàn tác được)`)) return;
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

  const nodes = useMemo(
    () =>
      model.tables.map((table) => ({
        id: table.id,
        type: 'table',
        position: { x: table.x, y: table.y },
        // MiniMap chỉ vẽ node có kích thước (measured/width/initialWidth);
        // node suy từ mô hình không có measured nên phải khai initial*.
        // Cao ước lượng: header + nút thêm field ~65px, mỗi field 31px.
        initialWidth: 356,
        initialHeight: 65 + table.fields.length * 31,
        selected: selected?.kind === 'table' && selected.id === table.id,
        data: { table, fkFieldIds: fkFieldIdsByTable.get(table.id) || new Set(), callbacks },
      })),
    [model, selected, fkFieldIdsByTable, callbacks],
  );

  const edges = useMemo(
    () =>
      model.relations.map((relation) => {
        const fromTable = findTable(model, relation.fromTable);
        const toTable = findTable(model, relation.toTable);
        const warning = relationWarning(model, relation);
        // Chọn mép nối theo vị trí tương đối của 2 bảng. Hai bảng cùng cột
        // (vd order_items -> orders) thì cả hai đầu vòng qua cùng một mép,
        // đường smoothstep chạy trong khe trống cạnh node; nếu nối mép đối
        // diện, điểm giữa cạnh (nơi đặt nhãn) rơi vào trong node và nhãn bị che.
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
        return {
          id: relation.id,
          type: 'smoothstep',
          pathOptions: { offset: 24, borderRadius: 0 },
          source: relation.fromTable,
          sourceHandle: `${relation.fromField}-${sourceSide}s`,
          target: relation.toTable,
          targetHandle: `${relation.toField}-${targetSide}t`,
          label: `${relationLabel(model, relation)}${warning ? ' ⚠' : ''}`,
          selected: isSelected,
          style: {
            stroke,
            strokeWidth: isSelected ? 2.4 : 1.6,
            strokeDasharray: warning ? '6 4' : undefined,
          },
          labelStyle: { fontSize: 11.5, fill: warning ? '#b45309' : '#334155', fontWeight: 600 },
          labelBgStyle: { fill: '#ffffff', stroke: '#94a3b8' },
          labelShowBg: true,
          labelBgPadding: [6, 3],
          labelBgBorderRadius: 0,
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
    // Field bắt đầu kéo = FK, field thả vào = cột tham chiếu.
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
      showMessage('Không nối field vào chính nó.');
      return;
    }
    const duplicate = m.relations.some(
      (r) => r.fromTable === fkTableId && r.fromField === fkFieldId && r.toTable === refTableId && r.toField === refFieldId,
    );
    if (duplicate) {
      showMessage('Quan hệ này đã tồn tại.');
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
    if (warning) showMessage(`Đã tạo quan hệ nhưng có cảnh báo: ${warning}`);
  }, [commit, showMessage]);

  const runImport = useCallback(async () => {
    setImporting(true);
    try {
      const { model: imported, warnings } = await parseSql(importText, importDialect);
      setImportWarnings(warnings);
      if (!imported.tables.length) {
        showMessage('Không dựng được bảng nào từ SQL này. Xem cảnh báo ở panel Import.');
        return;
      }
      commit(imported);
      setSelected(null);
      showMessage(
        `Đã dựng ${imported.tables.length} bảng, ${imported.relations.length} quan hệ` +
          (warnings.length ? `, ${warnings.length} cảnh báo.` : '.'),
      );
      setTimeout(() => reactFlow.fitView({ padding: 0.15, duration: 300 }), 60);
    } catch (err) {
      setImportWarnings([`Lỗi import: ${err.message}`]);
    } finally {
      setImporting(false);
    }
  }, [importText, importDialect, commit, reactFlow, showMessage]);

  const exported = useMemo(() => exportSql(model, exportDialect), [model, exportDialect]);
  const warnings = useMemo(() => modelWarnings(model), [model]);

  const copyExport = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(exported.sql);
      showMessage('Đã copy SQL vào clipboard.');
    } catch {
      showMessage('Trình duyệt không cho copy tự động; hãy chọn text trong ô Export rồi Ctrl+C.');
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
        <button type="button" className="btn btn--primary" onClick={addTableCenter}>+ Bảng</button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            commit(layoutModel(model));
            setTimeout(() => reactFlow.fitView({ padding: 0.15, duration: 300 }), 60);
          }}
        >
          Sắp xếp tự động
        </button>
        <button type="button" className={`btn${tab === 'import' ? ' btn--active' : ''}`} onClick={() => setTab('import')}>
          Import SQL
        </button>
        <button type="button" className={`btn${tab === 'export' ? ' btn--active' : ''}`} onClick={() => setTab('export')}>
          Export SQL
        </button>
        <span className="toolbar__sep" />
        <button type="button" className="btn" onClick={undo} disabled={!pastRef.current.length} title="Ctrl+Z">Hoàn tác</button>
        <button type="button" className="btn" onClick={redo} disabled={!futureRef.current.length} title="Ctrl+Shift+Z">Làm lại</button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (!window.confirm('Đặt lại dữ liệu mẫu? Mô hình hiện tại sẽ bị thay (Ctrl+Z hoàn tác được).')) return;
            commit(sampleModel());
            setSelected(null);
            setTimeout(() => reactFlow.fitView({ padding: 0.15, duration: 300 }), 60);
          }}
        >
          Dữ liệu mẫu
        </button>
        <div className="toolbar__meta">
          {model.tables.length} bảng · {model.relations.length} quan hệ
          {warnings.length ? ` · ${warnings.length} cảnh báo` : ''}
        </div>
      </header>

      <div className="main">
        <div className="canvas" onDoubleClick={onCanvasDoubleClick}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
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
            Nhấp đúp nền trống để thêm bảng · kéo từ điểm nối của field FK sang field đích để tạo quan hệ
          </div>
          {message && <div className="canvas__message">{message}</div>}
        </div>

        <aside className="panel">
          <div className="panel__tabs">
            <button type="button" className={tab === 'props' ? 'tab tab--active' : 'tab'} onClick={() => setTab('props')}>Thuộc tính</button>
            <button type="button" className={tab === 'import' ? 'tab tab--active' : 'tab'} onClick={() => setTab('import')}>Import SQL</button>
            <button type="button" className={tab === 'export' ? 'tab tab--active' : 'tab'} onClick={() => setTab('export')}>Export SQL</button>
          </div>

          {tab === 'props' && (
            <div className="panel__body">
              {selectedRelation && (
                <>
                  <h2>Quan hệ {relationLabel(model, selectedRelation)}</h2>
                  <p className="panel__text">
                    <strong>{findTable(model, selectedRelation.fromTable)?.name}.{findField(model, selectedRelation.fromTable, selectedRelation.fromField)?.name}</strong>
                    {' '}(khoá ngoại) →{' '}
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
                    Xoá quan hệ
                  </button>
                </>
              )}

              {selectedTable && !selectedRelation && (
                <>
                  <h2>Bảng {selectedTable.name}</h2>
                  <p className="panel__text">
                    {selectedTable.fields.length} field ·{' '}
                    {selectedTable.fields.filter((f) => f.pk).length} cột PK
                    {selectedTable.stub ? ' · bảng tạm (ngoài)' : ''}
                  </p>
                  <p className="panel__text panel__text--muted">
                    Sửa tên bảng, tên/kiểu field và PK/NN/UQ/AI ngay trong node trên canvas.
                    Kéo từ điểm nối ở mép field sang field của bảng khác để tạo quan hệ.
                  </p>
                  <div className="panel__row">
                    <button type="button" className="btn" onClick={() => callbacks.addField(selectedTable.id)}>+ Thêm field</button>
                    <button type="button" className="btn btn--danger" onClick={() => callbacks.deleteTable(selectedTable.id)}>Xoá bảng</button>
                  </div>
                </>
              )}

              {!selectedTable && !selectedRelation && (
                <>
                  <h2>Mô hình</h2>
                  <p className="panel__text">
                    {model.tables.length} bảng, {model.tables.reduce((sum, t) => sum + t.fields.length, 0)} field,{' '}
                    {model.relations.length} quan hệ. Mô hình tự lưu vào trình duyệt này.
                  </p>
                  <p className="panel__text panel__text--muted">
                    Bấm một bảng hoặc một đường nối để sửa thuộc tính. Nhãn N–1 / 1–1 tự suy từ
                    field FK: FK có UNIQUE thì quan hệ là 1–1.
                  </p>
                </>
              )}

              {warnings.length > 0 && (
                <>
                  <h3>Cảnh báo mô hình</h3>
                  {warnings.map((w, i) => <div className="warning" key={i}>{w}</div>)}
                </>
              )}
            </div>
          )}

          {tab === 'import' && (
            <div className="panel__body">
              <h2>Import SQL</h2>
              <p className="panel__text panel__text--muted">
                Dán DDL CREATE TABLE (kèm ALTER TABLE ADD FOREIGN KEY nếu có). Phần không hỗ trợ
                sẽ liệt kê thành cảnh báo, không bỏ lặng. Import thay toàn bộ mô hình hiện tại,
                Ctrl+Z hoàn tác được.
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
                  {importing ? 'Đang dựng…' : 'Dựng mô hình'}
                </button>
                <button type="button" className="btn" onClick={() => setImportText(SAMPLE_SQL)}>Nạp SQL mẫu</button>
              </div>
              {importWarnings.length > 0 && (
                <>
                  <h3>Cảnh báo import</h3>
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
                <button type="button" className="btn" onClick={downloadExport}>Tải file .sql</button>
              </div>
              {exported.warnings.length > 0 && (
                <>
                  <h3>Cảnh báo export</h3>
                  {exported.warnings.map((w, i) => <div className="warning" key={i}>{w}</div>)}
                </>
              )}
            </div>
          )}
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
