// Render 1 cell theo type của field (name/url/tag/relation/person/money/date/...)
import { esc } from '../core/dom.js';
import { avatar, recordChip, tag, fmtMoney, fmtDate, fmtNum, fmtRelative } from '../core/format.js';
export function renderCell(col, rec, objectShape = 'square') {
  const v = rec[col.key];
  if (v == null || v === '') return '<span class="muted"></span>';
  switch (col.type) {
    case 'name': return recordChip(v, objectShape);
    case 'url': return `<span class="chip chip-outline cell-url">${esc(v)}</span>`;
    case 'email': return `<span class="chip chip-outline">${esc(v)}</span>`;
    case 'tag': return tag(v);
    case 'relation': return recordChip(v, 'square');
    case 'person': return `<span style="display:inline-flex;align-items:center;gap:7px">${avatar(v, { size: 20 })}${esc(v)}</span>`;
    case 'money': return esc(fmtMoney(v));
    case 'date': return `<span class="secondary" title="${esc(fmtDate(v))}">${esc(col.key === 'created' ? fmtRelative(v) : fmtDate(v))}</span>`;
    case 'number': return esc(fmtNum(v));
    default: return `<span class="secondary">${esc(v)}</span>`;
  }
}
