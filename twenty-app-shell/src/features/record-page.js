// Trang record generic sinh từ schema (src/data/schema.js) + repository.
// Khai báo object là có ngay: header + Create, thanh view, bảng Twenty,
// bấm hàng mở side panel sửa trường (tự lưu khi rời ô), xóa record.
// Nghiệp vụ đặc thù sau này mở rộng từ đây (filter/sort/board/calendar...).
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, recordChip, tag, fmtMoney, fmtDate, fmtNum } from '../core/format.js';
import { OBJECTS } from '../data/schema.js';
import { repository } from '../core/repository.js';
import { state, emit } from '../core/store.js';
import { pageHeader } from './pages.js';

function renderCell(col, rec, shape = 'square') {
  const v = rec[col.key];
  if (v == null || v === '') return '<span class="muted"></span>';
  switch (col.type) {
    case 'name': return recordChip(v, shape);
    case 'url': case 'email': return `<span class="chip chip-outline">${esc(v)}</span>`;
    case 'tag': return tag(v);
    case 'relation': return recordChip(v, 'square');
    case 'person': return `<span style="display:inline-flex;align-items:center;gap:7px">${avatar(v, { size: 20 })}${esc(v)}</span>`;
    case 'money': return esc(fmtMoney(v));
    case 'date': return `<span class="secondary">${esc(fmtDate(String(v).slice(0, 10)))}</span>`;
    case 'number': return esc(fmtNum(v));
    default: return `<span class="secondary">${esc(v)}</span>`;
  }
}

function fieldInput(col, rec) {
  const v = rec[col.key] ?? '';
  if (col.type === 'tag' && col.options?.length) {
    return `<select class="field-input" data-key="${col.key}">
      <option value=""></option>
      ${col.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}
    </select>`;
  }
  const type = col.type === 'date' ? 'date'
    : ['number', 'money'].includes(col.type) ? 'number'
    : col.type === 'email' ? 'email' : 'text';
  const value = col.type === 'date' ? String(v).slice(0, 10) : v;
  return `<input class="field-input" data-key="${col.key}" type="${type}" value="${esc(value)}">`;
}

function openRecordPanel(objectId, record, actions) {
  const schema = OBJECTS[objectId];
  const body = el(`<div>
    <div class="sp-section">Details</div>
    ${schema.columns.map((col) => `<div class="field-row">
      <span class="fl">${icon(col.icon || 'file', 14)}<span class="ellipsis">${esc(col.label)}</span></span>
      <span class="fv">${fieldInput(col, record)}</span></div>`).join('')}
    <div class="sp-section">System</div>
    <div class="field-row"><span class="fl">${icon('calendar', 14)}Created</span>
      <span class="fv secondary">${esc(fmtDate((record.createdAt || '').slice(0, 10)))}</span></div>
    <div style="margin-top:20px">
      <button class="btn" id="rec-delete" style="color:var(--t-red)">${icon('trash', 14)} Delete</button>
    </div>
  </div>`);
  body.querySelectorAll('.field-input').forEach((input) => {
    input.onchange = () => {
      const col = schema.columns.find((c) => c.key === input.dataset.key);
      let value = input.value;
      if (['number', 'money'].includes(col.type)) value = value === '' ? null : Number(value);
      repository.update(objectId, record.id, { [col.key]: value });
      state.dataVersion++;
      if (col.type === 'name') state.sidePanel.title = value || schema.singular;
      emit();
    };
  });
  body.querySelector('#rec-delete').onclick = () => {
    repository.remove(objectId, record.id);
    state.dataVersion++;
    state.sidePanel = null;
    emit();
    toast(`${schema.singular} deleted`);
  };
  actions.openPanel({ title: record.name || schema.singular, bodyNode: body });
}

export function renderObjectPage(objectId, actions) {
  const schema = OBJECTS[objectId];
  const frag = document.createDocumentFragment();
  if (!schema) {
    frag.append(pageHeader({ title: 'Not found', iconName: 'file', color: '#999' }));
    frag.append(el(`<div class="page-body"><div class="empty-state">
      <h3>Unknown object</h3><p>Declare it in src/data/schema.js first.</p></div></div>`));
    return frag;
  }
  const rows = repository.list(objectId);
  const create = () => {
    const record = repository.create(objectId, { name: `Untitled ${schema.singular.toLowerCase()}` });
    state.dataVersion++;
    emit();
    openRecordPanel(objectId, record, actions);
  };
  frag.append(pageHeader({
    title: schema.label, iconName: schema.icon, color: schema.color,
    actionsHtml: `<button class="btn btn-accent" id="obj-create">${icon('plus', 14)} Create</button>
      <button class="icon-btn lg" id="obj-bell" title="Notifications">${icon('bell', 16)}</button>
      <button class="icon-btn lg" id="obj-dots" title="More">${icon('dots', 16)}</button>`,
    onMount: (h) => {
      h.querySelector('#obj-create').onclick = create;
      h.querySelector('#obj-bell').onclick = () => toast('No new notifications');
      h.querySelector('#obj-dots').onclick = () => actions.openCommand();
    },
  }));
  const wrap = el(`<div style="display:flex;flex-direction:column;flex:1;min-height:0">
    <div class="view-bar">
      <span class="view-picker">All ${esc(schema.label)} <span class="count">· ${rows.length}</span></span>
    </div>
    <div class="table-wrap">
      <table class="records">
        <thead><tr><th class="check-cell"></th>
          ${schema.columns.map((col) => `<th style="width:${col.width || 160}px">
            <span class="th-in">${icon(col.icon || 'file', 14)}${esc(col.label)}</span></th>`).join('')}
        </tr></thead>
        <tbody>
          ${rows.map((rec) => `<tr data-id="${rec.id}"><td class="check-cell">
            <input type="checkbox" class="row-check"></td>
            ${schema.columns.map((col) => `<td>${renderCell(col, rec, schema.shape)}</td>`).join('')}
          </tr>`).join('')}
        </tbody>
      </table>
      ${rows.length === 0 ? `<div class="empty-state">${icon(schema.icon, 28)}
        <h3>No ${esc(schema.label.toLowerCase())} yet</h3>
        <p>Create the first ${esc(schema.singular.toLowerCase())} to get started.</p></div>` : ''}
      <button class="new-row-btn" id="obj-new">${icon('plus', 14)} New record</button>
    </div>
  </div>`);
  wrap.querySelector('#obj-new').onclick = create;
  wrap.querySelectorAll('tbody tr').forEach((tr) => {
    tr.onclick = (e) => {
      if (e.target.classList.contains('row-check')) {
        tr.classList.toggle('selected', e.target.checked);
        return;
      }
      const record = repository.get(objectId, tr.dataset.id);
      if (record) openRecordPanel(objectId, record, actions);
    };
  });
  frag.append(wrap);
  return frag;
}
