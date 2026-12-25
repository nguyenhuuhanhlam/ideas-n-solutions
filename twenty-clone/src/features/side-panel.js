// Side panel theo Twenty mới nhất: header avatar+tên+mở rộng+X, tab
// Home/Timeline/Tasks/+2 More, section gập (Deal/Relations/System), widget
// quan hệ có bút chì, thanh đáy ⋮ / trái tim / Send Email. Sửa trường tự lưu.
import { el, esc, toast, openMenu } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, tag, fmtDate, fmtMoney } from '../core/format.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, findRecord, upsertRecord, deleteRecords, newId, navigate, records } from '../core/store.js';

const MAIN_SECTION = { opportunities: 'Deal', companies: 'Company', people: 'Person', tasks: 'Task', notes: 'Note' };

export function renderSidePanel(actions) {
  const sp = state.sidePanel;
  if (!sp) return null;
  const schema = OBJECTS[sp.object];
  const isCreate = !!sp.create;
  const rec = isCreate ? { id: newId(), ...(sp.preset || {}) } : findRecord(sp.object, sp.id);
  if (!rec) { state.sidePanel = null; return null; }
  const draft = { ...rec };
  const tab = isCreate ? 'home' : state.panelTab;
  const favKey = `${sp.object}:${rec.id}`;
  const isFav = state.favorites.has(favKey);

  const mainCols = schema.columns.filter((c) => c.key !== 'name'
    && c.type !== 'relation' && c.type !== 'person');
  const relCols = schema.columns.filter((c) => c.type === 'relation' || c.type === 'person');
  const section = (key, title, bodyHtml) => `
    <div class="sp-group">
      <button class="sp-group-head" data-section="${key}">${esc(title)}
        <span class="sp-group-chevron ${state.panelSections[key] ? '' : 'open'}">${icon('chevronDown', 13)}</span>
      </button>
      ${state.panelSections[key] ? '' : bodyHtml}
    </div>`;
  const fieldRow = (c) => `<div class="field-row">
      <span class="fl">${icon(c.icon, 14)} ${esc(c.label)}</span>
      <span class="fv">${fieldInput(c, draft)}</span></div>`;

  const homeHtml = `
    ${section('main', MAIN_SECTION[sp.object] || schema.singular, `
      ${isCreate ? `<div class="field-row"><span class="fl">${icon(schema.icon, 14)} Name</span>
        <span class="fv">${fieldInput(schema.columns[0], draft)}</span></div>` : ''}
      ${mainCols.map(fieldRow).join('')}`)}
    ${relCols.length ? section('relations', 'Relations', relCols.map(fieldRow).join('')) : ''}
    ${!isCreate ? section('system', 'System', `
      <div class="field-row"><span class="fl">${icon('calendar', 14)} Creation date</span>
        <span class="fv sp-static">${esc(fmtDate(rec.created || rec.closeDate || '2026-12-01'))}</span></div>
      <div class="field-row"><span class="fl">${icon('user', 14)} Created by</span>
        <span class="fv sp-static">${esc(rec.createdBy || 'System')}</span></div>`) : ''}
    ${!isCreate ? relCols.filter((c) => rec[c.key]).map((c) => `
      <div class="sp-widget">
        <div class="sp-widget-head"><span>${esc(c.label)}</span>
          <button class="icon-btn sp-widget-edit" data-field="${c.key}" title="Edit ${esc(c.label)}">${icon('edit', 13)}</button></div>
        <span class="chip" style="height:24px">${avatar(rec[c.key], { size: 16, shape: c.type === 'relation' ? 'square' : 'round' })}${esc(rec[c.key])}</span>
      </div>`).join('') : ''}`;

  const timelineHtml = `
    ${[['plus', `Created ${fmtDate(rec.created || rec.closeDate || '2026-12-01')}`],
       ['edit', 'Updated 2 days ago'], ['mail', 'Email synced · 3 messages']]
      .map(([ic, t]) => `<div class="timeline-item"><span class="timeline-dot">${icon(ic, 13)}</span>
        <span class="secondary">${esc(t)}</span></div>`).join('')}`;
  const relTasks = records('tasks').filter((t) => t.related === rec.name || t.related === rec.company);
  const tasksHtml = relTasks.length ? relTasks.map((t) => `
      <button class="related-item" data-obj="tasks" data-id="${t.id}">
        ${icon('checkSquare', 15, '#30a46c')}<span class="ellipsis" style="flex:1">${esc(t.name)}</span>
        ${tag(t.status)}</button>`).join('')
    : '<div class="sp-empty">No tasks yet</div>';
  const notesHtml = '<div class="sp-empty">No notes yet</div>';
  const filesHtml = '<div class="sp-empty">No files yet</div>';
  const bodyHtml = { home: homeHtml, timeline: timelineHtml, tasks: tasksHtml,
    notes: notesHtml, files: filesHtml }[tab] || homeHtml;

  const root = el(`<aside class="side-panel">
    <div class="sp-header">
      <div class="sp-title">${avatar(rec.name || 'New', { size: 22, shape: schema.shape })}
        <span class="ellipsis">${esc(isCreate ? `New ${schema.singular.toLowerCase()}` : rec.name)}</span></div>
      <span style="flex:1"></span>
      ${!isCreate ? `<button class="icon-btn lg" id="sp-open" title="Open record page">${icon('external', 15)}</button>` : ''}
      <button class="icon-btn lg" id="sp-close" title="Close side panel (Esc)">${icon('x', 16)}</button>
    </div>
    ${!isCreate ? `<div class="sp-tabs">
      <button class="sp-tab ${tab === 'home' ? 'active' : ''}" data-tab="home">${icon('home', 14)} Home</button>
      <button class="sp-tab ${tab === 'timeline' ? 'active' : ''}" data-tab="timeline">${icon('clock', 14)} Timeline</button>
      <button class="sp-tab ${tab === 'tasks' ? 'active' : ''}" data-tab="tasks">${icon('checkSquare', 14)} Tasks</button>
      <button class="sp-tab ${tab === 'notes' || tab === 'files' ? 'active' : ''}" id="sp-more">+2 More ${icon('chevronDown', 13)}</button>
    </div>` : ''}
    <div class="sp-body">${bodyHtml}</div>
    ${isCreate ? `<div class="sp-footer">
      <button class="btn" id="sp-cancel">Cancel</button>
      <button class="btn btn-accent" id="sp-save">Create ${esc(schema.singular.toLowerCase())}
        <kbd style="background:rgba(255,255,255,.2);border:0;color:#fff">⌘↵</kbd></button>
    </div>` : `<div class="sp-bottom">
      <button class="icon-btn lg" id="sp-dots" title="More actions">${icon('dots', 16)}</button>
      <button class="icon-btn lg ${isFav ? 'fav-on' : ''}" id="sp-fav" title="${isFav ? 'Remove from favorites' : 'Add to favorites'}">${icon('heart', 16)}</button>
      <span style="flex:1"></span>
      <button class="btn" id="sp-email">${icon('mail', 14)} Send Email</button>
    </div>`}
  </aside>`);

  const close = () => { state.sidePanel = null; emit(); };
  root.querySelector('#sp-close').onclick = close;
  root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    state.panelTab = b.dataset.tab; emit();
  });
  const more = root.querySelector('#sp-more');
  if (more) more.onclick = (e) => openMenu(e.currentTarget, [
    { label: 'Notes', iconHtml: icon('note', 14), checked: tab === 'notes',
      onClick: () => { state.panelTab = 'notes'; emit(); } },
    { label: 'Files', iconHtml: icon('file', 14), checked: tab === 'files',
      onClick: () => { state.panelTab = 'files'; emit(); } },
  ]);
  root.querySelectorAll('[data-section]').forEach((b) => b.onclick = () => {
    state.panelSections[b.dataset.section] = !state.panelSections[b.dataset.section];
    emit();
  });
  root.querySelectorAll('.sp-widget-edit').forEach((b) => b.onclick = () => {
    root.querySelector(`[data-field="${b.dataset.field}"]`)?.focus();
  });
  root.querySelectorAll('.related-item').forEach((b) =>
    b.onclick = () => actions.openRecord(b.dataset.obj, b.dataset.id));

  function collect() {
    root.querySelectorAll('[data-field]').forEach((inp) => {
      const c = schema.columns.find((x) => x.key === inp.dataset.field);
      if ((c.type === 'money' || c.type === 'number') && inp.value !== '') {
        draft[c.key] = +String(inp.value).replace(/[^0-9.-]/g, '');
      } else if (c.type === 'date' && inp.value && !/^\d{4}-\d{2}-\d{2}$/.test(inp.value)) {
        const d = new Date(inp.value);
        draft[c.key] = Number.isNaN(d) ? inp.value : d.toISOString().slice(0, 10);
      } else draft[c.key] = inp.value;
    });
  }
  function save(create = false) {
    collect();
    if (!draft.name?.trim()) { toast('Name is required'); return false; }
    if (create && !draft.created) draft.created = new Date().toISOString().slice(0, 10);
    upsertRecord(sp.object, draft);
    if (create) state.sidePanel = { object: sp.object, id: draft.id };
    return true;
  }
  if (isCreate) {
    root.querySelector('#sp-cancel').onclick = close;
    root.querySelector('#sp-save').onclick = () => { if (save(true)) toast(`${schema.singular} created`); };
    root.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && save(true)) toast(`${schema.singular} created`);
    });
  } else {
    // Sửa trường tự lưu khi rời ô / Enter, như Twenty
    root.querySelectorAll('[data-field]').forEach((inp) => {
      inp.addEventListener('change', () => { if (save()) toast('Saved'); });
    });
    root.querySelector('#sp-open').onclick = () => {
      state.sidePanel = null; navigate({ kind: 'record', object: sp.object, id: rec.id });
    };
    root.querySelector('#sp-fav').onclick = () => {
      isFav ? state.favorites.delete(favKey) : state.favorites.add(favKey);
      emit();
    };
    root.querySelector('#sp-email').onclick = () => toast('Send Email (demo)');
    root.querySelector('#sp-dots').onclick = (e) => openMenu(e.currentTarget, [
      { label: 'Copy link', iconHtml: icon('link', 14), onClick: () => toast('Link copied') },
      { label: isFav ? 'Remove from favorites' : 'Add to favorites', iconHtml: icon('heart', 14),
        onClick: () => { isFav ? state.favorites.delete(favKey) : state.favorites.add(favKey); emit(); } },
      { sep: true },
      { label: `Delete ${schema.singular.toLowerCase()}`, iconHtml: icon('trash', 14), danger: true,
        onClick: () => { deleteRecords(sp.object, [rec.id]); toast(`${schema.singular} deleted`); } },
    ]);
  }
  return root;
}

function fieldInput(col, rec) {
  const v = esc(rec[col.key] ?? '');
  if (col.key === 'stage') return `<select class="field-input" data-field="stage">
    ${OBJECTS.opportunities.stages.map((s) => `<option ${s === rec.stage ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  if (col.key === 'status') return `<select class="field-input" data-field="status">
    ${['Todo', 'In progress', 'Done'].map((s) => `<option ${s === rec.status ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  const display = col.type === 'money' ? esc(fmtMoney(rec[col.key]))
    : col.type === 'date' ? esc(fmtDate(rec[col.key])) : v;
  return `<input class="field-input" data-field="${col.key}" type="text" value="${display}" placeholder="Empty">`;
}
