// Command menu (Ctrl/Cmd+K) + search record (phím /). Mọi action đều tới được từ đây.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar } from '../core/format.js';
import { OBJECTS } from '../data/schema.js';
import { state, emit, navigate, records, resetData } from '../core/store.js';

export function renderCommandMenu(actions) {
  if (!state.commandOpen) return null;
  const commands = buildCommands(actions);
  const overlay = el(`<div class="cmd-overlay"><div class="cmd-box" role="dialog" aria-label="Command menu">
    <div class="cmd-input-row">${icon('search', 18)}
      <input class="cmd-input" placeholder="Type anything…" autocomplete="off">
      <kbd>esc</kbd></div>
    <div class="cmd-list"></div>
    <div class="cmd-footer"><span><kbd>↑↓</kbd> Navigate</span><span><kbd>↵</kbd> Run</span><span><kbd>esc</kbd> Close</span></div>
  </div></div>`);
  const input = overlay.querySelector('.cmd-input');
  const list = overlay.querySelector('.cmd-list');
  let active = 0, flat = [];
  const close = () => { state.commandOpen = false; emit(); };
  function draw() {
    const q = input.value.trim().toLowerCase();
    const matched = commands.filter((c) => !q || c.label.toLowerCase().includes(q) || c.section.toLowerCase().includes(q));
    const found = q ? searchRecords(q) : [];
    flat = [...matched, ...found];
    active = Math.min(active, Math.max(0, flat.length - 1));
    let html = '', lastSection = '';
    flat.forEach((c, i) => {
      if (c.section !== lastSection) { html += `<div class="cmd-section">${esc(c.section)}</div>`; lastSection = c.section; }
      html += `<button class="cmd-item ${i === active ? 'active' : ''}" data-i="${i}">
        ${c.avatarHtml || icon(c.icon || 'command', 16, c.color)}
        <span class="ellipsis">${esc(c.label)}</span>
        ${c.shortcut ? `<span class="shortcut"><kbd>${esc(c.shortcut)}</kbd></span>` : ''}</button>`;
    });
    list.innerHTML = html || `<div class="empty-state"><h3>No results</h3><p>Try another search.</p></div>`;
    list.querySelectorAll('.cmd-item').forEach((b) => {
      b.onclick = () => run(+b.dataset.i);
      b.onmouseenter = () => { active = +b.dataset.i; drawActive(); };
    });
  }
  function drawActive() {
    list.querySelectorAll('.cmd-item').forEach((b, i) => b.classList.toggle('active', i === active));
    list.querySelector('.cmd-item.active')?.scrollIntoView({ block: 'nearest' });
  }
  function run(i) { const c = flat[i]; if (!c) return; close(); c.run(); }
  input.oninput = () => { active = 0; draw(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, flat.length - 1); drawActive(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); drawActive(); }
    if (e.key === 'Enter') run(active);
    if (e.key === 'Escape') close();
  };
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  draw();
  requestAnimationFrame(() => input.focus());
  return overlay;
}
function searchRecords(q) {
  const out = [];
  for (const [objId, schema] of Object.entries(OBJECTS)) {
    for (const r of records(objId)) {
      if (JSON.stringify(r).toLowerCase().includes(q)) {
        out.push({ section: schema.label, label: r.name, icon: schema.icon, color: schema.color,
          avatarHtml: avatar(r.name, { size: 20, shape: schema.shape }),
          run: () => { navigate({ kind: 'object', object: objId }); state.sidePanel = { object: objId, id: r.id }; emit(); } });
      }
    }
  }
  return out.slice(0, 8);
}
function buildCommands(actions) {
  const go = (route) => () => navigate(route);
  return [
    ...Object.entries(OBJECTS).map(([id, o]) => ({
      section: 'Create record', label: `Create ${o.singular.toLowerCase()}`, icon: o.icon, color: o.color,
      run: () => actions.createRecord(id) })),
    ...Object.entries(OBJECTS).map(([id, o]) => ({
      section: 'Go to', label: `Go to ${o.label}`, icon: o.icon, color: o.color,
      run: go({ kind: 'object', object: id }) })),
    { section: 'Go to', label: 'Go to Dashboards', icon: 'dashboard', color: '#0091ff', run: go({ kind: 'dashboards' }) },
    { section: 'Go to', label: 'Go to Workflows', icon: 'workflow', color: '#8e4ec6', run: go({ kind: 'workflows' }) },
    { section: 'Go to', label: 'Go to Settings', icon: 'settings', shortcut: '⌘,', run: go({ kind: 'settings' }) },
    { section: 'Workspace', label: state.collapsed ? 'Expand sidebar' : 'Collapse sidebar', icon: 'panelLeft',
      run: () => { state.collapsed = !state.collapsed; emit(); } },
    { section: 'Workspace', label: state.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode',
      icon: state.theme === 'light' ? 'moon' : 'sun',
      run: () => { state.colorScheme = state.theme === 'light' ? 'Dark' : 'Light'; emit(); } },
    { section: 'Workspace', label: 'Ask AI', icon: 'sparkles', color: '#8e4ec6',
      run: () => toast('Ask AI: nối model thật ở bước sau (demo)') },
    { section: 'Workspace', label: 'Reset demo data', icon: 'archive',
      run: () => { resetData(); toast('Demo data reset'); } },
  ];
}
