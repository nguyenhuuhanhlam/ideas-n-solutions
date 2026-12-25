// Import CSV thật: chọn/kéo thả file, khớp cột tự động theo tên trường,
// xem trước, kiểm tra từng dòng (tên bắt buộc, số/tiền, ngày, stage/status),
// nhập dòng hợp lệ và báo rõ dòng lỗi bị bỏ qua.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, upsertRecord, newId, records } from '../core/store.js';

// Parser CSV: dấu phẩy/chấm phẩy, ngoặc kép, xuống dòng trong ô, BOM.
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  if (!rows.length) return { headers: [], rows: [] };
  return { headers: rows[0].map((h) => h.trim()), rows: rows.slice(1) };
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// Khớp header CSV với cột schema theo key/label (bỏ dấu cách, không phân biệt hoa thường)
export function autoMap(headers, schema) {
  const used = new Set();
  return headers.map((h) => {
    const col = schema.columns.find((c) => !used.has(c.key)
      && (norm(c.key) === norm(h) || norm(c.label) === norm(h)
        || (c.key === 'name' && ['name', 'title', schema.singular.toLowerCase()].includes(norm(h)))));
    if (col) used.add(col.key);
    return col ? col.key : '';
  });
}

export function validateRows(rows, mapping, schema, existingNames = new Set()) {
  const valid = [], errors = [], warnings = [];
  const nameIdx = mapping.indexOf('name');
  rows.forEach((cells, i) => {
    const line = i + 2; // dòng trong file (header là dòng 1)
    const rec = { id: newId() };
    const rowErrors = [];
    mapping.forEach((key, idx) => {
      if (!key) return;
      const col = schema.columns.find((c) => c.key === key);
      const raw = String(cells[idx] ?? '').trim();
      if (raw === '') return;
      if (col.type === 'money' || col.type === 'number') {
        const n = Number(raw.replace(/[$,\s]/g, ''));
        if (Number.isNaN(n)) rowErrors.push(`${col.label} "${raw}" is not a number`);
        else rec[key] = n;
      } else if (col.type === 'date') {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw
          : (() => { const t = new Date(raw); return Number.isNaN(t.getTime()) ? null : t.toISOString().slice(0, 10); })();
        if (!d) rowErrors.push(`${col.label} "${raw}" is not a date`);
        else rec[key] = d;
      } else if (key === 'stage' && !OBJECTS.opportunities.stages.includes(raw)) {
        rowErrors.push(`Stage "${raw}" is not one of ${OBJECTS.opportunities.stages.join(', ')}`);
      } else if (key === 'status' && !['Todo', 'In progress', 'Done'].includes(raw)) {
        rowErrors.push(`Status "${raw}" is not Todo / In progress / Done`);
      } else rec[key] = raw;
    });
    if (nameIdx < 0 || !String(cells[nameIdx] ?? '').trim()) rowErrors.push('Name is required');
    if (rowErrors.length) errors.push({ line, messages: rowErrors });
    else {
      if (existingNames.has(rec.name.toLowerCase())) {
        warnings.push({ line, message: `"${rec.name}" already exists — imported as a new record` });
      }
      valid.push(rec);
    }
  });
  return { valid, errors, warnings };
}

export function openImportCsv(objId) {
  const schema = OBJECTS[objId];
  let parsed = null, mapping = [];
  const overlay = el(`<div class="modal-overlay">
    <div class="modal import-modal" role="dialog" aria-label="Import ${esc(schema.label)}">
      <div class="modal-head"><span>Import ${esc(schema.label)}</span>
        <button class="icon-btn lg" id="imp-close" title="Close">${icon('x', 16)}</button></div>
      <div class="modal-body">
        <div class="imp-drop" id="imp-drop">
          ${icon('upload', 22)}
          <div>Drop a CSV file here, or <button class="imp-browse" id="imp-browse">browse</button></div>
          <div class="muted" style="font-size:12px">First row must be headers.
            <button class="imp-browse" id="imp-template">Download template</button></div>
          <input type="file" id="imp-file" accept=".csv,text/csv" hidden>
        </div>
        <div id="imp-result"></div>
      </div>
      <div class="modal-foot">
        <span class="muted" id="imp-summary" style="font-size:12px"></span>
        <span style="flex:1"></span>
        <button class="btn" id="imp-cancel">Cancel</button>
        <button class="btn btn-accent" id="imp-run" disabled>Import</button>
      </div>
    </div>
  </div>`);
  document.getElementById('overlay-root').append(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#imp-close').onclick = close;
  overlay.querySelector('#imp-cancel').onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  const fileInput = overlay.querySelector('#imp-file');
  overlay.querySelector('#imp-browse').onclick = () => fileInput.click();
  overlay.querySelector('#imp-drop').onclick = (e) => {
    if (!e.target.closest('button')) fileInput.click();
  };
  overlay.querySelector('#imp-template').onclick = (e) => {
    e.stopPropagation();
    const head = schema.columns.map((c) => c.label).join(',');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([head + '\n'], { type: 'text/csv' }));
    a.download = `${objId}-template.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const drop = overlay.querySelector('#imp-drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault(); drop.classList.remove('over');
    const f = e.dataTransfer.files?.[0];
    if (f) readFile(f);
  };
  fileInput.onchange = () => { if (fileInput.files[0]) readFile(fileInput.files[0]); };

  function readFile(file) {
    file.text().then((text) => {
      parsed = parseCsv(text);
      mapping = autoMap(parsed.headers, schema);
      renderResult(file.name);
    }).catch(() => toast('Could not read that file'));
  }

  function currentCheck() {
    const existing = new Set(records(objId).map((r) => String(r.name || '').toLowerCase()));
    return validateRows(parsed.rows, mapping, schema, existing);
  }

  function renderResult(fileName) {
    const box = overlay.querySelector('#imp-result');
    if (!parsed.headers.length) {
      box.innerHTML = '<div class="imp-error">That file has no header row.</div>';
      return;
    }
    const { valid, errors, warnings } = currentCheck();
    box.innerHTML = `
      <div class="imp-file">${icon('file', 14)} ${esc(fileName)} · ${parsed.rows.length} rows</div>
      <div class="imp-map">
        ${parsed.headers.map((h, i) => `<label class="imp-map-row">
          <span class="ellipsis" title="${esc(h)}">${esc(h)}</span>${icon('chevronRight', 13)}
          <select data-map="${i}">
            <option value="">Skip column</option>
            ${schema.columns.map((c) => `<option value="${c.key}" ${mapping[i] === c.key ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select></label>`).join('')}
      </div>
      <div class="imp-preview"><table>
        <thead><tr>${mapping.map((k) => `<th>${esc(schema.columns.find((c) => c.key === k)?.label || '—')}</th>`).join('')}</tr></thead>
        <tbody>${parsed.rows.slice(0, 5).map((r) =>
          `<tr>${parsed.headers.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
      ${errors.length ? `<div class="imp-errors">${errors.slice(0, 8).map((e) =>
        `<div>Line ${e.line}: ${esc(e.messages.join('; '))}</div>`).join('')}
        ${errors.length > 8 ? `<div>…and ${errors.length - 8} more error rows</div>` : ''}</div>` : ''}
      ${warnings.length ? `<div class="imp-warnings">${warnings.slice(0, 4).map((w) =>
        `<div>Line ${w.line}: ${esc(w.message)}</div>`).join('')}</div>` : ''}`;
    box.querySelectorAll('[data-map]').forEach((sel) => sel.onchange = () => {
      mapping[+sel.dataset.map] = sel.value;
      renderResult(fileName);
    });
    overlay.querySelector('#imp-summary').textContent =
      `${valid.length} ready · ${errors.length} error row${errors.length === 1 ? '' : 's'} skipped`;
    const run = overlay.querySelector('#imp-run');
    run.disabled = !valid.length;
    run.textContent = valid.length ? `Import ${valid.length} ${schema.label.toLowerCase()}` : 'Import';
    run.onclick = () => {
      const { valid: toImport } = currentCheck();
      toImport.forEach((rec) => {
        if (schema.columns.some((c) => c.key === 'created') && !rec.created) {
          rec.created = new Date().toISOString().slice(0, 10);
        }
        upsertRecord(objId, rec);
      });
      close();
      toast(`Imported ${toImport.length} ${schema.label.toLowerCase()}`);
      emit();
    };
  }
}
