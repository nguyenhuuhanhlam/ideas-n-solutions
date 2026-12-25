// List view: danh sách dọc gọn theo nhóm (stage/status/industry...),
// gập từng nhóm, mỗi dòng avatar + tên + trường phụ + tag + ngày tương đối.
import { el, esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, tag, fmtMoneyCompact, fmtRelative, fmtDate } from '../core/format.js';
import { state, visibleRecords, emit } from '../core/store.js';

export function listGroupField(objId, schema) {
  return state.listGroup?.[objId] || schema.boardField || schema.filterField;
}

export function renderRecordList(objId, schema, actions) {
  const rows = visibleRecords(objId);
  const groupField = listGroupField(objId, schema);
  const groups = new Map();
  rows.forEach((r) => {
    const key = r[groupField] || 'No Value';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  });
  // Nhóm theo thứ tự stage nếu có, còn lại theo thứ tự xuất hiện
  const ordered = schema.stages && groupField === schema.boardField
    ? [...schema.stages.filter((s) => groups.has(s)),
       ...[...groups.keys()].filter((k) => !schema.stages.includes(k))]
    : [...groups.keys()];
  const dateCol = schema.columns.find((c) => c.type === 'date');
  const moneyCol = schema.columns.find((c) => c.type === 'money');
  const relCol = schema.columns.find((c) => c.type === 'relation' || c.type === 'person');

  const rowHtml = (r) => {
    const selected = state.sidePanel?.object === objId && state.sidePanel?.id === r.id;
    const sub = [relCol && r[relCol.key], moneyCol && r[moneyCol.key] != null
      ? fmtMoneyCompact(r[moneyCol.key]) : null].filter(Boolean).join(' · ');
    return `<button class="list-row${selected ? ' selected' : ''}" data-id="${r.id}">
      ${avatar(r.name, { size: 26, shape: schema.shape })}
      <span class="list-main"><span class="ellipsis list-name">${esc(r.name)}</span>
        ${sub ? `<span class="ellipsis list-sub">${esc(sub)}</span>` : ''}</span>
      ${r[groupField] && groupField !== 'name' ? tag(r[groupField]) : ''}
      ${dateCol && r[dateCol.key]
        ? `<span class="list-date" title="${esc(fmtDate(r[dateCol.key]))}">${esc(fmtRelative(r[dateCol.key]))}</span>` : ''}
    </button>`;
  };

  const wrap = el(`<div class="list-wrap">${ordered.map((key) => {
    const items = groups.get(key);
    const collapsed = state.listCollapsed?.[`${objId}:${key}`];
    return `<section class="list-group">
      <button class="list-group-head" data-group="${esc(key)}">
        <span class="list-chevron${collapsed ? '' : ' open'}">${icon('chevronDown', 13)}</span>
        ${tag(key)}<span class="muted" style="font-size:12px">${items.length}</span>
      </button>
      ${collapsed ? '' : items.map(rowHtml).join('')}
    </section>`;
  }).join('') || '<div class="list-empty">No records match this view.</div>'}</div>`);

  wrap.querySelectorAll('.list-row').forEach((b) =>
    b.onclick = () => actions.openRecord(objId, b.dataset.id));
  wrap.querySelectorAll('.list-group-head').forEach((b) => b.onclick = () => {
    state.listCollapsed ||= {};
    const k = `${objId}:${b.dataset.group}`;
    state.listCollapsed[k] = !state.listCollapsed[k];
    emit();
  });
  return wrap;
}
