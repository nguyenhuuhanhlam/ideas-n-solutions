// Màn danh sách record: page header + view bar + filter/sort/columns + table/board.
import { el, esc, openMenu, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, records, visibleRecords } from '../core/store.js';
import { renderRecordTable, exportCsv } from './record-table.js';
import { renderRecordBoard } from './record-board.js';

export function pageHeader({ title, iconName, color, actionsHtml = '', onMount }) {
  const h = el(`<header class="page-header">
    <div class="page-title"><span class="title-tile" style="background:${color}1f;color:${color}">${icon(iconName, 16)}</span>
    <span class="ellipsis">${esc(title)}</span></div>
    <div class="header-actions">${actionsHtml}</div></header>`);
  onMount?.(h);
  return h;
}

export function renderRecordIndex(objId, actions) {
  const schema = OBJECTS[objId];
  const viewType = state.viewType[objId] || 'table';
  const rows = visibleRecords(objId);
  const frag = document.createDocumentFragment();
  frag.append(pageHeader({
    title: schema.label, iconName: schema.icon, color: schema.color,
    actionsHtml: `<button class="btn" id="hdr-import">${icon('upload', 14)} Import</button>
      <button class="btn btn-accent" id="hdr-new">${icon('plus', 14)} New ${esc(schema.singular.toLowerCase())}</button>
      <button class="icon-btn lg" id="hdr-dots" title="Command menu (Ctrl+K)">${icon('dots', 16)}</button>`,
    onMount: (h) => {
      h.querySelector('#hdr-new').onclick = () => actions.createRecord(objId);
      h.querySelector('#hdr-dots').onclick = () => actions.openCommand();
      h.querySelector('#hdr-import').onclick = () => toast('Import CSV: dùng Export để xem định dạng mẫu');
    },
  }));
  const bar = el(`<div class="view-bar">
    <button class="view-picker" id="view-picker">${icon(viewType === 'board' ? 'board' : 'list', 15)}
      All ${esc(schema.label)} <span class="count">· ${rows.length}</span> ${icon('chevronDown', 14)}</button>
    <div class="view-tools">
      <button class="view-tool ${state.filter ? 'on' : ''}" id="tool-filter">${icon('filter', 14)} Filter</button>
      <button class="view-tool ${state.sort ? 'on' : ''}" id="tool-sort">${icon('sort', 14)} Sort</button>
      <button class="view-tool" id="tool-options">${icon('eye', 14)} Options</button>
      ${schema.boardField ? `<button class="view-tool ${viewType === 'table' ? 'on' : ''}" id="tool-table" title="Table view">${icon('table', 15)}</button>
      <button class="view-tool ${viewType === 'board' ? 'on' : ''}" id="tool-board" title="Kanban view">${icon('board', 15)}</button>` : ''}
    </div></div>`);
  bar.querySelector('#view-picker').onclick = (e) => openMenu(e.currentTarget, [
    { label: `All ${schema.label}`, iconHtml: icon('list', 14), checked: !state.filter,
      onClick: () => { state.filter = null; emit(); } },
    { sep: true }, { label: 'Create view', iconHtml: icon('plus', 14), onClick: () => toast('Create view (demo)') },
  ], { align: 'left' });
  bar.querySelector('#tool-filter').onclick = (e) => {
    const field = schema.filterField;
    const values = [...new Set(records(objId).map((r) => r[field]).filter(Boolean))];
    openMenu(e.currentTarget, [
      { label: schema.columns.find((c) => c.key === field)?.label || field, header: true },
      ...values.map((v) => ({ label: String(v), checked: state.filter?.value === String(v),
        onClick: () => { state.filter = { object: objId, field, value: String(v) }; emit(); } })),
      { sep: true }, { label: 'Clear filter', onClick: () => { state.filter = null; emit(); } },
    ]);
  };
  bar.querySelector('#tool-sort').onclick = (e) => openMenu(e.currentTarget, [
    ...schema.columns.slice(0, 5).map((c) => ({ label: `${c.label} ↑`,
      checked: state.sort?.field === c.key && state.sort?.dir === 1,
      onClick: () => { state.sort = { object: objId, field: c.key, dir: 1 }; emit(); } })),
    ...schema.columns.slice(0, 5).map((c) => ({ label: `${c.label} ↓`,
      checked: state.sort?.field === c.key && state.sort?.dir === -1,
      onClick: () => { state.sort = { object: objId, field: c.key, dir: -1 }; emit(); } })),
    { sep: true }, { label: 'Clear sort', onClick: () => { state.sort = null; emit(); } },
  ]);
  bar.querySelector('#tool-options').onclick = (e) => {
    const hidden = state.hiddenCols[objId] || [];
    openMenu(e.currentTarget, [
      { label: 'Columns', header: true },
      ...schema.columns.slice(1).map((c) => ({ label: c.label, iconHtml: icon(c.icon, 14),
        checked: !hidden.includes(c.key), keepOpen: true,
        onClick: () => {
          state.hiddenCols[objId] = hidden.includes(c.key) ? hidden.filter((k) => k !== c.key) : [...hidden, c.key];
          emit();
        } })),
      { sep: true },
      { label: 'Export view as CSV', iconHtml: icon('download', 14), onClick: () => exportCsv(objId, schema, rows) },
    ]);
  };
  const tt = bar.querySelector('#tool-table'), tb = bar.querySelector('#tool-board');
  if (tt) tt.onclick = () => { state.viewType[objId] = 'table'; emit(); };
  if (tb) tb.onclick = () => { state.viewType[objId] = 'board'; emit(); };
  frag.append(bar);
  if (state.filter?.object === objId) {
    const chipRow = el(`<div class="filter-row">
      <span class="filter-chip">${icon('search', 13)} ${esc(schema.columns.find((c) => c.key === state.filter.field)?.label)}: ${esc(state.filter.value)}
        <button class="icon-btn" id="clear-filter" style="width:18px;height:18px">${icon('x', 12)}</button></span>
      <button class="btn btn-accent btn-sm" id="update-view">Update view</button></div>`);
    chipRow.querySelector('#clear-filter').onclick = () => { state.filter = null; emit(); };
    chipRow.querySelector('#update-view').onclick = () => toast('View updated');
    frag.append(chipRow);
  }
  frag.append(viewType === 'board' && schema.boardField
    ? renderRecordBoard(objId, schema, actions)
    : renderRecordTable(objId, schema, actions));
  return frag;
}
