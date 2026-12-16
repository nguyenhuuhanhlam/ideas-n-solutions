// Side panel: xem nhanh record, sửa field tại chỗ, tạo mới, related records, timeline.
import { el, esc, toast, openMenu } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, fmtDate } from '../core/format.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, findRecord, upsertRecord, deleteRecords, newId, navigate, records } from '../core/store.js';

export function renderSidePanel(actions) {
  const sp = state.sidePanel;
  if (!sp) return null;
  const schema = OBJECTS[sp.object];
  const isCreate = !!sp.create;
  const rec = isCreate ? { id: newId(), ...(sp.preset || {}) } : findRecord(sp.object, sp.id);
  if (!rec) { state.sidePanel = null; return null; }
  const draft = { ...rec };
  const related = relatedRecords(sp.object, rec);
  const root = el(`<aside class="side-panel">
    <div class="sp-header">
      <button class="icon-btn lg" id="sp-close" title="Close side panel (Esc)">${icon('panelRight', 16)}</button>
      <div class="sp-title">${avatar(rec.name || 'New', { size: 22, shape: schema.shape })}
        <span class="ellipsis">${esc(isCreate ? `New ${schema.singular.toLowerCase()}` : rec.name)}</span></div>
      <span style="flex:1"></span>
      ${!isCreate ? `<button class="btn btn-sm" id="sp-open">${icon('external', 13)} Open</button>
      <button class="icon-btn lg" id="sp-dots">${icon('dots', 16)}</button>` : ''}
    </div>
    <div class="sp-body">
      <div class="sp-section">Fields</div>
      ${schema.columns.map((c) => `<div class="field-row">
        <span class="fl">${icon(c.icon, 14)} ${esc(c.key === 'name' ? 'Name' : c.label)}</span>
        <span class="fv">${fieldInput(c, draft)}</span></div>`).join('')}
      ${!isCreate && related.length ? `<div class="sp-section">Related</div>
        ${related.map((r) => `<button class="related-item" data-obj="${r.object}" data-id="${r.id}">
          ${avatar(r.name, { size: 22, shape: OBJECTS[r.object].shape })}
          <span class="ellipsis" style="flex:1">${esc(r.name)}</span>
          <span class="muted" style="font-size:12px">${esc(OBJECTS[r.object].singular)}</span></button>`).join('')}` : ''}
      ${!isCreate ? `<div class="sp-section">Timeline</div>
        ${[['plus', `Created ${fmtDate(rec.created || rec.closeDate || '2026-12-01')}`],
           ['edit', 'Updated 2 days ago'], ['mail', 'Email synced · 3 messages']]
          .map(([ic, t]) => `<div class="timeline-item"><span class="timeline-dot">${icon(ic, 13)}</span>
            <span class="secondary">${esc(t)}</span></div>`).join('')}` : ''}
    </div>
    <div class="sp-footer">
      <button class="btn" id="sp-cancel">Cancel</button>
      <button class="btn btn-accent" id="sp-save">${isCreate ? `Create ${schema.singular.toLowerCase()}` : 'Save'} <kbd style="background:rgba(255,255,255,.2);border:0;color:#fff">⌘↵</kbd></button>
    </div>
  </aside>`);
  const close = () => { state.sidePanel = null; emit(); };
  root.querySelector('#sp-close').onclick = close;
  root.querySelector('#sp-cancel').onclick = close;
  root.querySelector('#sp-save').onclick = save;
  function save() {
    root.querySelectorAll('[data-field]').forEach((inp) => {
      const c = schema.columns.find((x) => x.key === inp.dataset.field);
      draft[c.key] = (c.type === 'money' || c.type === 'number') && inp.value !== '' ? +inp.value : inp.value;
    });
    if (!draft.name?.trim()) { toast('Name is required'); return; }
    if (isCreate && !draft.created) draft.created = new Date().toISOString().slice(0, 10);
    upsertRecord(sp.object, draft);
    state.sidePanel = { object: sp.object, id: draft.id };
    toast(isCreate ? `${schema.singular} created` : 'Saved');
    emit();
  }
  root.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') save(); });
  const open = root.querySelector('#sp-open');
  if (open) open.onclick = () => { state.sidePanel = null; navigate({ kind: 'record', object: sp.object, id: rec.id }); };
  const dots = root.querySelector('#sp-dots');
  if (dots) dots.onclick = (e) => openMenu(e.currentTarget, [
    { label: 'Copy link', iconHtml: icon('link', 14), onClick: () => toast('Link copied') },
    { label: 'Add to favorites', iconHtml: icon('star', 14), onClick: () => toast('Added to favorites') },
    { sep: true },
    { label: `Delete ${schema.singular.toLowerCase()}`, iconHtml: icon('trash', 14), danger: true,
      onClick: () => { deleteRecords(sp.object, [rec.id]); toast(`${schema.singular} deleted`); } },
  ]);
  root.querySelectorAll('.related-item').forEach((b) =>
    b.onclick = () => actions.openRecord(b.dataset.obj, b.dataset.id));
  return root;
}
function fieldInput(col, rec) {
  const v = esc(rec[col.key] ?? '');
  if (col.key === 'stage') return `<select class="field-input" data-field="stage">
    ${OBJECTS.opportunities.stages.map((s) => `<option ${s === rec.stage ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  if (col.key === 'status') return `<select class="field-input" data-field="status">
    ${['Todo', 'In progress', 'Done'].map((s) => `<option ${s === rec.status ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  const type = col.type === 'date' ? 'date' : (col.type === 'money' || col.type === 'number') ? 'number' : 'text';
  return `<input class="field-input" data-field="${col.key}" type="${type}" value="${v}" placeholder="Empty">`;
}
function relatedRecords(objId, rec) {
  const out = [];
  if (objId === 'companies') {
    records('people').filter((p) => p.company === rec.name).forEach((p) => out.push({ object: 'people', ...p }));
    records('opportunities').filter((o) => o.company === rec.name).forEach((o) => out.push({ object: 'opportunities', ...o }));
  } else if (objId === 'people') {
    records('companies').filter((c) => c.name === rec.company).forEach((c) => out.push({ object: 'companies', ...c }));
    records('opportunities').filter((o) => o.contact === rec.name).forEach((o) => out.push({ object: 'opportunities', ...o }));
  } else if (objId === 'opportunities') {
    records('companies').filter((c) => c.name === rec.company).forEach((c) => out.push({ object: 'companies', ...c }));
    records('people').filter((p) => p.name === rec.contact).forEach((p) => out.push({ object: 'people', ...p }));
  }
  return out.slice(0, 8);
}
