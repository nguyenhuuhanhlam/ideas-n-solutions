// Màn danh sách record: page header + view bar + filter/sort/columns + table/board.
import { el, esc, openMenu, closeMenus, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, records, visibleRecords, boardConfig, setBoardConfig } from '../core/store.js';
import { renderRecordTable, exportCsv } from './record-table.js';
import { renderRecordBoard } from './record-board.js';
import { renderRecordCalendar } from './record-calendar.js';
import { openImportCsv } from './import-csv.js';
import { renderRecordList, listGroupField } from './record-list.js';

export function pageHeader({ title, iconName, color, actionsHtml = '', onMount }) {
  const h = el(`<header class="page-header">
    <div class="page-title"><span style="color:${color};display:flex">${icon(iconName, 16)}</span>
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
    actionsHtml: `<button class="btn btn-accent" id="hdr-new">${icon('plus', 14)} Create</button>
      <button class="icon-btn lg" id="hdr-bell" title="Notifications">${icon('bell', 16)}</button>
      <button class="icon-btn lg" id="hdr-dots" title="More">${icon('dots', 16)}</button>`,
    onMount: (h) => {
      h.querySelector('#hdr-new').onclick = () => actions.createRecord(objId);
      h.querySelector('#hdr-bell').onclick = () => toast('No new notifications');
      h.querySelector('#hdr-dots').onclick = (e) => openMenu(e.currentTarget, [
        { label: 'Import', iconHtml: icon('upload', 14),
          onClick: () => openImportCsv(objId) },
        { label: 'Command menu', iconHtml: icon('command', 14), onClick: () => actions.openCommand() },
      ]);
    },
  }));
  const bar = el(`<div class="view-bar">
    <button class="view-picker" id="view-picker">${icon(viewType === 'board' ? 'board' : viewType === 'calendar' ? 'calendar' : 'list', 15)}
      ${viewType === 'board' ? `By ${esc(schema.columns.find((c) => c.key === schema.boardField)?.label || 'Stage')}`
        : viewType === 'calendar' ? `By ${esc(schema.columns.find((c) => c.key === schema.calendarField)?.label || 'Date')}`
        : viewType === 'list' ? `By ${esc(schema.columns.find((c) => c.key === listGroupField(objId, schema))?.label || 'Group')}`
        : `All ${esc(schema.label)}`}
      <span class="count">· ${rows.length}</span> ${icon('chevronDown', 14)}</button>
    <div class="view-tools">
      <button class="view-tool ${state.filter ? 'on' : ''}" id="tool-filter">Filter</button>
      <button class="view-tool ${state.sort ? 'on' : ''}" id="tool-sort">Sort</button>
      <button class="view-tool" id="tool-options">Options</button>
      <button class="view-tool ${viewType === 'table' ? 'on' : ''}" id="tool-table" title="Table view">${icon('table', 15)}</button>
      ${schema.boardField ? `<button class="view-tool ${viewType === 'board' ? 'on' : ''}" id="tool-board" title="Kanban view">${icon('board', 15)}</button>` : ''}
      ${schema.calendarField ? `<button class="view-tool ${viewType === 'calendar' ? 'on' : ''}" id="tool-calendar" title="Calendar view">${icon('calendar', 15)}</button>` : ''}
      <button class="view-tool ${viewType === 'list' ? 'on' : ''}" id="tool-list" title="List view">${icon('list', 15)}</button>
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
    if (viewType === 'board' && schema.boardField) return openBoardFields(e.currentTarget, objId, schema);
    if (viewType === 'list') {
      const current = listGroupField(objId, schema);
      return openMenu(e.currentTarget, [
        { label: 'Group by', header: true },
        ...schema.columns.filter((c) => ['tag', 'relation', 'person', 'text'].includes(c.type))
          .map((c) => ({
            label: c.label, iconHtml: icon(c.icon, 14), checked: c.key === current,
            onClick: () => { state.listGroup[objId] = c.key; emit(); },
          })),
      ]);
    }
    if (viewType === 'calendar') {
      const current = state.calField[objId] || schema.calendarField;
      return openMenu(e.currentTarget, [
        { label: 'Date field', header: true },
        ...schema.columns.filter((c) => c.type === 'date').map((c) => ({
          label: c.label, iconHtml: icon('calendar', 14), checked: c.key === current,
          onClick: () => { state.calField[objId] = c.key; state.calMonth[objId] = null; emit(); },
        })),
      ]);
    }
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
  const tt = bar.querySelector('#tool-table'), tb = bar.querySelector('#tool-board'),
    tc = bar.querySelector('#tool-calendar'), tl = bar.querySelector('#tool-list');
  if (tt) tt.onclick = () => { state.viewType[objId] = 'table'; emit(); };
  if (tb) tb.onclick = () => { state.viewType[objId] = 'board'; emit(); };
  if (tc) tc.onclick = () => { state.viewType[objId] = 'calendar'; emit(); };
  if (tl) tl.onclick = () => { state.viewType[objId] = 'list'; emit(); };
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
    : viewType === 'calendar' && schema.calendarField
      ? renderRecordCalendar(objId, schema, actions)
      : viewType === 'list'
        ? renderRecordList(objId, schema, actions)
        : renderRecordTable(objId, schema, actions));
  return frag;
}

// Options → Fields của kanban (như Twenty): nhóm Visible/Hidden, mắt hiện-ẩn,
// kéo tay nắm để đổi thứ tự trường trên thẻ, công tắc Compact view ở đáy.
// Panel tự vẽ lại sau mỗi thay đổi nhưng không đóng, để chỉnh nhiều trường liền.
function openBoardFields(anchor, objId, schema) {
  closeMenus();
  const panel = el('<div class="menu board-fields" role="menu"></div>');
  document.getElementById('overlay-root').append(panel);
  const r = anchor.getBoundingClientRect();
  panel.style.top = `${r.bottom + 4}px`;
  panel.style.left = `${Math.max(8, r.right - 248)}px`;
  const outside = (e) => { if (!panel.contains(e.target)) closeMenus(); };
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
  panel._outside = outside;

  function draw() {
    const cfg = boardConfig(objId, schema);
    const defs = Object.fromEntries(schema.boardFields.map((d) => [d.key, d]));
    const row = (key, visible) => `<div class="bf-row${visible ? '' : ' is-hidden'}"
        draggable="${visible}" data-key="${key}">
      <span class="bf-grip">${visible ? icon('grip', 14) : ''}</span>
      ${icon(defs[key].icon, 14)}<span class="bf-label">${esc(defs[key].label)}</span>
      <button class="bf-eye" data-key="${key}" title="${visible ? 'Hide field' : 'Show field'}"
        aria-label="${visible ? 'Hide' : 'Show'} ${esc(defs[key].label)}">${icon(visible ? 'eye' : 'eyeOff', 14)}</button>
    </div>`;
    const visibleKeys = cfg.order.filter((k) => !cfg.hidden.includes(k));
    const hiddenKeys = cfg.order.filter((k) => cfg.hidden.includes(k));
    panel.innerHTML = `
      <div class="menu-label">Fields</div>
      <div class="menu-label bf-group">Visible</div>
      ${visibleKeys.map((k) => row(k, true)).join('') || '<div class="bf-empty">No visible fields</div>'}
      <div class="menu-label bf-group">Hidden</div>
      ${hiddenKeys.map((k) => row(k, false)).join('') || '<div class="bf-empty">No hidden fields</div>'}
      <div class="menu-sep"></div>
      <button class="bf-compact" role="switch" aria-checked="${cfg.compact}">
        <span>Compact view</span><span class="bf-switch${cfg.compact ? ' on' : ''}"><span></span></span>
      </button>
      <button class="bf-compact bf-hide-empty" role="switch" aria-checked="${cfg.hideEmpty}">
        <span>Hide empty groups</span><span class="bf-switch${cfg.hideEmpty ? ' on' : ''}"><span></span></span>
      </button>`;
    panel.querySelectorAll('.bf-eye').forEach((b) => b.onclick = () => {
      const c = boardConfig(objId, schema);
      c.hidden = c.hidden.includes(b.dataset.key)
        ? c.hidden.filter((k) => k !== b.dataset.key) : [...c.hidden, b.dataset.key];
      setBoardConfig(objId, c); draw();
    });
    panel.querySelector('.bf-compact').onclick = () => {
      const c = boardConfig(objId, schema);
      c.compact = !c.compact;
      setBoardConfig(objId, c); draw();
    };
    panel.querySelector('.bf-hide-empty').onclick = () => {
      const c = boardConfig(objId, schema);
      c.hideEmpty = !c.hideEmpty;
      setBoardConfig(objId, c); draw();
    };
    // Kéo đổi thứ tự trong nhóm Visible
    let dragKey = null;
    panel.querySelectorAll('.bf-row[draggable="true"]').forEach((rowEl) => {
      rowEl.ondragstart = (e) => { dragKey = rowEl.dataset.key; e.dataTransfer.effectAllowed = 'move'; };
      rowEl.ondragover = (e) => { e.preventDefault(); rowEl.classList.add('drag-over'); };
      rowEl.ondragleave = () => rowEl.classList.remove('drag-over');
      rowEl.ondrop = (e) => {
        e.preventDefault(); rowEl.classList.remove('drag-over');
        if (!dragKey || dragKey === rowEl.dataset.key) return;
        const c = boardConfig(objId, schema);
        const order = c.order.filter((k) => k !== dragKey);
        order.splice(order.indexOf(rowEl.dataset.key), 0, dragKey);
        c.order = order;
        setBoardConfig(objId, c); draw();
      };
    });
  }
  draw();
}
