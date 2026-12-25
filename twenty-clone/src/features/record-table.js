// Record table + checkbox selection + hàng Calculate cấu hình theo cột +
// cột "+" thêm trường + bulk bar (export/delete). Twenty mới nhất bước 4.
import { el, esc, toast, openMenu, closeMenus } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtMoney, fmtDate, fmtNum } from '../core/format.js';
import { state, visibleRecords, emit, deleteRecords } from '../core/store.js';
import { renderCell } from './cell.js';

// Kiểu tổng hợp theo loại cột (như kanban): đếm/% cho mọi cột,
// Sum/Average/Min/Max cho số/tiền, Earliest/Latest cho ngày.
export const TABLE_AGG_OPS = [
  ['countAll', 'Count all', () => true],
  ['countEmpty', 'Count empty', () => true],
  ['countNotEmpty', 'Count not empty', () => true],
  ['countUnique', 'Count unique values', () => true],
  ['percentEmpty', 'Percent empty', () => true],
  ['percentNotEmpty', 'Percent not empty', () => true],
  ['sum', 'Sum', (c) => c.type === 'money' || c.type === 'number'],
  ['average', 'Average', (c) => c.type === 'money' || c.type === 'number'],
  ['min', 'Min', (c) => c.type === 'money' || c.type === 'number'],
  ['max', 'Max', (c) => c.type === 'money' || c.type === 'number'],
  ['earliest', 'Earliest date', (c) => c.type === 'date'],
  ['latest', 'Latest date', (c) => c.type === 'date'],
  ['none', 'None', () => true],
];

export function tableAggOp(objId, col, index) {
  const saved = state.tableAgg[objId]?.[col.key];
  if (saved) return saved;
  if (index === 0) return 'countAll';
  if (col.type === 'money') return 'sum';
  return 'none';
}

export function tableAggLabel(rows, col, op) {
  const vals = rows.map((r) => r[col.key]);
  const filled = vals.filter((v) => v != null && v !== '');
  const nums = filled.map(Number).filter((n) => !Number.isNaN(n));
  const pct = (n) => rows.length ? Math.round((n / rows.length) * 100) + '%' : '0%';
  const money = (n) => col.type === 'money' ? fmtMoney(n) : fmtNum(Math.round(n));
  switch (op) {
    case 'countAll': return `Count all ${rows.length}`;
    case 'countEmpty': return `Empty of ${col.label} ${vals.length - filled.length}`;
    case 'countNotEmpty': return `Not empty of ${col.label} ${filled.length}`;
    case 'countUnique': return `Unique of ${col.label} ${new Set(filled).size}`;
    case 'percentEmpty': return `Empty of ${col.label} ${pct(vals.length - filled.length)}`;
    case 'percentNotEmpty': return `Not empty of ${col.label} ${pct(filled.length)}`;
    case 'sum': return `Sum ${money(nums.reduce((a, b) => a + b, 0))}`;
    case 'average': return `Average ${nums.length ? money(nums.reduce((a, b) => a + b, 0) / nums.length) : '—'}`;
    case 'min': return `Min ${nums.length ? money(Math.min(...nums)) : '—'}`;
    case 'max': return `Max ${nums.length ? money(Math.max(...nums)) : '—'}`;
    case 'earliest': return `Earliest ${filled.length ? fmtDate([...filled].sort()[0]) : '—'}`;
    case 'latest': return `Latest ${filled.length ? fmtDate([...filled].sort().at(-1)) : '—'}`;
    default: return '';
  }
}

export function renderRecordTable(objId, schema, actions) {
  const rows = visibleRecords(objId);
  const hidden = state.hiddenCols[objId] || [];
  const cols = schema.columns.filter((c) => !hidden.includes(c.key));
  const allChecked = rows.length && rows.every((r) => state.selected.has(r.id));
  const wrap = el(`<div class="table-wrap">
    <table class="records"><thead><tr>
      <th class="check-cell"><input type="checkbox" class="row-check" id="check-all" ${allChecked ? 'checked' : ''}></th>
      ${cols.map((c, i) => `<th style="width:${c.width}px"><span class="th-in">${icon(c.icon, i === 0 ? 16 : 14)}
        ${esc(c.label)}</span></th>`).join('')}
      <th class="add-col-cell"><button class="icon-btn" id="th-add" title="Add column">${icon('plus', 15)}</button></th>
    </tr></thead><tbody>
      ${rows.map((r) => `<tr data-id="${r.id}" class="${state.selected.has(r.id) ? 'selected' : ''}">
        <td class="check-cell"><input type="checkbox" class="row-check row-sel" data-id="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''}></td>
        ${cols.map((c) => `<td>${renderCell(c, r, schema.shape)}</td>`).join('')}<td></td></tr>`).join('')
        || `<tr><td colspan="${cols.length + 2}" style="color:var(--t-font-tertiary);padding:18px 16px">No records match this view.</td></tr>`}
    </tbody><tfoot><tr class="aggregate-row"><td class="check-cell"></td>
      ${cols.map((c, i) => {
        const op = tableAggOp(objId, c, i);
        const label = tableAggLabel(rows, c, op);
        return `<td><button class="agg-cell ${label ? '' : 'empty'}" data-col="${c.key}"
          title="Calculate ${esc(c.label)}">${esc(label || 'Calculate')}</button></td>`;
      }).join('')}<td></td>
    </tr></tfoot></table>
    <button class="new-row-btn" id="new-row">${icon('plus', 14)} Add New</button>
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
  wrap.querySelector('#th-add').onclick = (e) => {
    e.stopPropagation();
    const hiddenCols = schema.columns.filter((c) => hidden.includes(c.key));
    openMenu(e.currentTarget, [
      ...hiddenCols.map((c) => ({
        label: `Show ${c.label}`, iconHtml: icon(c.icon, 14),
        onClick: () => {
          state.hiddenCols[objId] = hidden.filter((k) => k !== c.key); emit();
        },
      })),
      ...(hiddenCols.length ? [{ sep: true }] : []),
      { label: 'Add field', iconHtml: icon('plus', 14),
        onClick: () => toast('Add field: thêm cột vào schema.js') },
    ]);
  };
  wrap.querySelectorAll('.agg-cell').forEach((btn) => btn.onclick = (e) => {
    e.stopPropagation();
    const col = cols.find((c) => c.key === btn.dataset.col);
    const current = tableAggOp(objId, col, cols.indexOf(col));
    openMenu(btn, TABLE_AGG_OPS.filter(([, , ok]) => ok(col)).map(([op, label]) => ({
      label, checked: op === current,
      onClick: () => {
        state.tableAgg[objId] = { ...(state.tableAgg[objId] || {}), [col.key]: op };
        closeMenus(); emit();
      },
    })));
  });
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
