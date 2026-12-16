// Record page đầy đủ: identifier + tabs Overview/Timeline/Tasks/Notes + widgets.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, fmtDate, tag } from '../core/format.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, findRecord, navigate, records, upsertRecord } from '../core/store.js';
import { pageHeader } from './record-index.js';
import { renderCell } from './cell.js';

export function renderRecordPage(actions) {
  const { object: objId, id } = state.route;
  const schema = OBJECTS[objId];
  const rec = findRecord(objId, id);
  const frag = document.createDocumentFragment();
  if (!rec) { frag.append(el('<div class="empty-state"><h3>Record not found</h3></div>')); return frag; }
  frag.append(pageHeader({
    title: schema.label, iconName: schema.icon, color: schema.color,
    actionsHtml: `<button class="btn" id="rp-back">${icon('arrowLeft', 14)} Back</button>
      <button class="btn" id="rp-edit">${icon('edit', 14)} Edit</button>
      <button class="icon-btn lg" id="rp-dots">${icon('dots', 16)}</button>`,
    onMount: (h) => {
      h.querySelector('#rp-back').onclick = () => navigate({ kind: 'object', object: objId });
      h.querySelector('#rp-edit').onclick = () => actions.openRecord(objId, id);
      h.querySelector('#rp-dots').onclick = () => actions.openCommand();
    },
  }));
  const tabs = ['overview', 'timeline', 'tasks', 'notes'];
  const body = el(`<div class="page-scroll">
    <div class="record-identifier">${avatar(rec.name, { size: 40, shape: schema.shape })}
      <div><h1>${esc(rec.name)}</h1>
      <div class="muted">${esc(schema.singular)}${rec.created ? ` · Created ${fmtDate(rec.created)}` : ''}</div></div>
      <span style="flex:1"></span>${rec.stage ? tag(rec.stage) : ''}${rec.industry ? tag(rec.industry) : ''}
    </div>
    <nav class="record-tabs">${tabs.map((t) =>
      `<button class="record-tab ${state.recordTab === t ? 'active' : ''}" data-tab="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
    </nav>
    <div id="record-tab-body"></div>
  </div>`);
  body.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { state.recordTab = b.dataset.tab; emit(); });
  const slot = body.querySelector('#record-tab-body');
  if (state.recordTab === 'overview') slot.append(overview(objId, schema, rec, actions));
  else if (state.recordTab === 'timeline') slot.append(timeline(rec));
  else if (state.recordTab === 'tasks') slot.append(taskList(rec, actions));
  else slot.append(noteList(actions));
  frag.append(body);
  return frag;
}
function overview(objId, schema, rec, actions) {
  const relatedTasks = records('tasks').filter((t) => t.related === rec.name);
  const root = el(`<div class="record-grid">
    <section class="widget"><div class="widget-head">${icon('list', 15)} Fields</div>
      <div class="widget-body">${schema.columns.map((c) => `<div class="field-row">
        <span class="fl">${icon(c.icon, 14)} ${esc(c.key === 'name' ? 'Name' : c.label)}</span>
        <span class="fv">${renderCell(c, rec, schema.shape)}</span></div>`).join('')}</div></section>
    <div style="display:flex;flex-direction:column;gap:16px">
      <section class="widget"><div class="widget-head">${icon('checkSquare', 15)} Tasks
        <span style="flex:1"></span><button class="icon-btn" id="w-add-task">${icon('plus', 14)}</button></div>
        <div class="widget-body">${relatedTasks.length ? relatedTasks.map((t) =>
          `<label class="related-item"><input type="checkbox" class="row-check task-done" data-id="${t.id}" ${t.status === 'Done' ? 'checked' : ''}>
           <span style="flex:1;${t.status === 'Done' ? 'text-decoration:line-through;color:var(--t-font-tertiary)' : ''}">${esc(t.name)}</span>
           <span class="muted">${fmtDate(t.due)}</span></label>`).join('')
          : '<p class="muted" style="padding:8px 0">No tasks yet.</p>'}</div></section>
      <section class="widget"><div class="widget-head">${icon('mail', 15)} Emails</div>
        <div class="widget-body"><p class="muted" style="padding:8px 0">No emails synced for this record.</p></div></section>
    </div></div>`);
  root.querySelector('#w-add-task').onclick = () => actions.createRecord('tasks', { related: rec.name });
  wireTaskDone(root);
  return root;
}
function timeline(rec) {
  const items = [['plus', `Created this ${'record'}`, rec.created], ['edit', 'Updated fields', '2026-12-14'],
    ['mail', 'Received email · “Next steps”', '2026-12-12'], ['calendar', 'Meeting · Intro call', '2026-12-10']];
  return el(`<div style="max-width:720px;padding:20px 24px">${items.map(([ic, t, d]) =>
    `<div class="timeline-item"><span class="timeline-dot">${icon(ic, 13)}</span>
     <span style="flex:1">${esc(t)}</span><span class="muted">${fmtDate(d)}</span></div>`).join('')}</div>`);
}
function taskList(rec, actions) {
  const wrap = el(`<div style="max-width:720px;padding:20px 24px">
    <button class="btn btn-accent" id="add-task">${icon('plus', 14)} New task</button>
    <div style="margin-top:14px">${records('tasks').map((t) =>
      `<label class="related-item"><input type="checkbox" class="row-check task-done" data-id="${t.id}" ${t.status === 'Done' ? 'checked' : ''}>
       <span style="flex:1">${esc(t.name)}</span>${tag(t.status)}<span class="muted">${fmtDate(t.due)}</span></label>`).join('')}</div></div>`);
  wrap.querySelector('#add-task').onclick = () => actions.createRecord('tasks', { related: rec.name });
  wireTaskDone(wrap);
  return wrap;
}
function noteList(actions) {
  const wrap = el(`<div style="max-width:720px;padding:20px 24px">
    <button class="btn btn-accent" id="add-note">${icon('plus', 14)} New note</button>
    <div style="margin-top:14px;display:flex;flex-direction:column;gap:10px">${records('notes').map((n) =>
      `<article class="widget"><div class="widget-head">${icon('note', 15)} ${esc(n.name)}
       <span style="flex:1"></span><span class="muted" style="font-weight:400">${fmtDate(n.created)}</span></div>
       <div class="widget-body secondary">${esc(n.body)}</div></article>`).join('')}</div></div>`);
  wrap.querySelector('#add-note').onclick = () => actions.createRecord('notes');
  return wrap;
}
export function wireTaskDone(root) {
  root.querySelectorAll('.task-done').forEach((cb) => cb.onchange = () => {
    const t = findRecord('tasks', cb.dataset.id);
    upsertRecord('tasks', { ...t, status: cb.checked ? 'Done' : 'Todo' });
    toast(cb.checked ? 'Task done' : 'Task reopened');
  });
}
