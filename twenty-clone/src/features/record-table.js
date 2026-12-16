// Record table + checkbox selection + aggregate footer + bulk bar (export/delete)
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtMoney } from '../core/format.js';
import { state, visibleRecords, emit, deleteRecords } from '../core/store.js';
import { renderCell } from './cell.js';

export function renderRecordTable(objId, schema, actions) {
  const rows = visibleRecords(objId);
  const hidden = state.hiddenCols[objId] || [];
  const cols = schema.columns.filter((c) => !hidden.includes(c.key));
  const allChecked = rows.length && rows.every((r) => state.selected.has(r.id));
  const moneyCol = cols.find((c) => c.type === 'money');
  const wrap = el(`<div class="table-wrap">
    <table class="records"><thead><tr>
      <th class="check-cell"><input type="checkbox" class="row-check" id="check-all" ${allChecked ? 'checked' : ''}></th>
      ${cols.map((c, i) => `<th style="width:${c.width}px"><span class="th-in">${icon(c.icon, i === 0 ? 16 : 14)}
        ${esc(c.label)}${i === 0 ? `<button class="icon-btn th-add" id="th-add" title="Add field">${icon('plus', 14)}</button>` : ''}</span></th>`).join('')}
      <th style="width:44px"></th>
    </tr></thead><tbody>
      ${rows.map((r) => `<tr data-id="${r.id}" class="${state.selected.has(r.id) ? 'selected' : ''}">
        <td class="check-cell"><input type="checkbox" class="row-check row-sel" data-id="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''}></td>
        ${cols.map((c) => `<td>${renderCell(c, r, schema.shape)}</td>`).join('')}<td></td></tr>`).join('')
        || `<tr><td colspan="${cols.length + 2}" style="color:var(--t-font-tertiary);padding:18px 16px">No records match this view.</td></tr>`}
    </tbody><tfoot><tr class="aggregate-row"><td></td>
      ${cols.map((c, i) => `<td>${i === 0 ? `Count · ${rows.length}` :
        c === moneyCol ? `Sum · ${fmtMoney(rows.reduce((a, r) => a + (+r[c.key] || 0), 0))}` : ''}</td>`).join('')}<td></td>
    </tr></tfoot></table>
    <button class="new-row-btn" id="new-row">${icon('plus', 14)} New ${esc(schema.singular.toLowerCase())}</button>
    ${state.selected.size ? `<div class="bulk-bar"><span><b>${state.selected.size}</b> selected</span>
      <button class="btn btn-sm" id="bulk-export">${icon('download', 14)} Export CSV</button>
      <button class="btn btn-sm" id="bulk-delete" style="color:var(--t-red)">${icon('trash', 14)} Delete</button>
      <button class="icon-btn" id="bulk-clear">${icon('x', 14)}</button></div>` : ''}
  </div>`);
  wrap.querySelectorAll('tbody tr[data-id]').forEach((tr) => tr.onclick = (e) => {
    if (e.target.closest('input')) return;
    actions.openRecord(objId, tr.dataset.id);
  });
  wrap.querySelectorAll('.row-sel').forEach((cb) => cb.onchange = () => {
    cb.checked ? state.selected.add(cb.dataset.id) : state.selected.delete(cb.dataset.id); emit();
  });
  const all = wrap.querySelector('#check-all');
  if (all) all.onchange = () => { rows.forEach((r) => all.checked ? state.selected.add(r.id) : state.selected.delete(r.id)); emit(); };
  wrap.querySelector('#new-row').onclick = () => actions.createRecord(objId);
  const add = wrap.querySelector('#th-add');
  if (add) add.onclick = (e) => { e.stopPropagation(); toast('Add field: thêm cột vào schema.js'); };
  const bd = wrap.querySelector('#bulk-delete');
  if (bd) bd.onclick = () => { const n = state.selected.size; deleteRecords(objId, [...state.selected]); toast(`Deleted ${n} record${n > 1 ? 's' : ''}`); };
  const bc = wrap.querySelector('#bulk-clear');
  if (bc) bc.onclick = () => { state.selected.clear(); emit(); };
  const be = wrap.querySelector('#bulk-export');
  if (be) be.onclick = () => exportCsv(objId, schema, rows.filter((r) => state.selected.has(r.id)));
  return wrap;
}
export function exportCsv(objId, schema, rows) {
  const head = schema.columns.map((c) => c.label).join(',');
  const body = rows.map((r) => schema.columns.map((c) =>
    `"${String(r[c.key] ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([head + '\n' + body], { type: 'text/csv' }));
  a.download = `${objId}.csv`; a.click(); URL.revokeObjectURL(a.href);
  toast(`Exported ${rows.length} records as CSV`);
}
