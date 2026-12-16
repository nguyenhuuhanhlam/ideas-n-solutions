// Sidebar: workspace switcher, Home/Chat, Favorites, Workspace objects, Settings, user.
import { el, esc, openMenu, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar } from '../core/format.js';
import { OBJECTS } from '../data/schema.js';
import { state, navigate, emit, records } from '../core/store.js';

export function renderSidebar(actions) {
  const inSettings = state.route.kind === 'settings';
  const item = (id, label, ic, color, count) => `
    <button class="sb-item ${isActive(id) ? 'active' : ''}" data-nav="${id}" title="${esc(label)}">
      ${icon(ic, 16, color)}<span class="sb-label ellipsis">${esc(label)}</span>
      ${count != null ? `<span class="count">${count}</span>` : ''}</button>`;
  const isActive = (id) =>
    (state.route.kind === 'object' && state.route.object === id) || state.route.kind === id;
  const root = el(`<aside class="sidebar ${state.collapsed ? 'collapsed' : ''}">
    <div class="sb-header">
      <button class="workspace-btn" id="ws-btn"><span class="workspace-avatar">A</span>
        <span class="ellipsis">Acme</span>${icon('chevronDown', 14)}</button>
      <span style="flex:1"></span>
      <button class="icon-btn lg" id="sb-search" title="Search ( / )">${icon('search', 16)}</button>
      <button class="icon-btn lg" id="sb-collapse" title="Collapse sidebar">${icon('panelLeft', 16)}</button>
    </div>
    <div class="sb-tabs">
      <div class="sb-tab-group">
        <button class="sb-tab active" title="Home">${icon('home', 15)}</button>
        <button class="sb-tab" id="sb-chat" title="Chat">${icon('message', 15)}</button>
      </div>
      <button class="sb-new-chat" id="sb-new-chat">${icon('messagePlus', 15)} New chat</button>
    </div>
    <div class="sb-scroll">
      <div class="sb-section">Favorites</div>
      ${item('opportunities', 'Pipeline', 'target', '#e5484d')}
      ${item('companies', 'All Companies', 'building', '#4762d5')}
      <div class="sb-section">Workspace <button class="icon-btn" id="sb-add-object" title="Add object">${icon('plus', 14)}</button></div>
      ${Object.entries(OBJECTS).map(([id, o]) => item(id, o.label, o.icon, o.color, records(id).length)).join('')}
      ${item('dashboards', 'Dashboards', 'dashboard', '#0091ff')}
      ${item('workflows', 'Workflows', 'workflow', '#8e4ec6')}
    </div>
    <div class="sb-footer">
      <button class="sb-item ${inSettings ? 'active' : ''}" id="sb-settings">${icon('settings', 16)}
        <span class="sb-label">Settings</span></button>
      <button class="sb-user" id="sb-user">${avatar('Alex Rivera', { size: 24 })}
        <span class="sb-label" style="min-width:0"><span class="ellipsis" style="display:block;font-weight:500">Alex Rivera</span>
        <span class="muted ellipsis" style="display:block;font-size:12px">alex@acme.com</span></span></button>
    </div>
  </aside>`);
  root.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => {
    const id = b.dataset.nav;
    if (OBJECTS[id]) navigate({ kind: 'object', object: id });
    else navigate({ kind: id });
  });
  root.querySelector('#sb-collapse').onclick = () => { state.collapsed = !state.collapsed; emit(); };
  root.querySelector('#sb-search').onclick = () => actions.openCommand();
  root.querySelector('#sb-settings').onclick = () => navigate({ kind: 'settings' });
  root.querySelector('#sb-new-chat').onclick = () => actions.openCommand('Ask AI');
  root.querySelector('#sb-chat').onclick = () => actions.openCommand('Ask AI');
  root.querySelector('#sb-add-object').onclick = () => toast('Custom objects: thêm entry vào src/data/schema.js');
  root.querySelector('#ws-btn').onclick = (e) => openMenu(e.currentTarget, [
    { label: 'Acme', checked: true }, { label: 'Acme Sandbox' }, { sep: true },
    { label: 'Create workspace', iconHtml: icon('plus', 14), onClick: () => toast('Create workspace (demo)') },
    { label: state.theme === 'light' ? 'Dark mode' : 'Light mode', iconHtml: icon(state.theme === 'light' ? 'moon' : 'sun', 14),
      onClick: () => { state.colorScheme = state.theme === 'light' ? 'Dark' : 'Light'; emit(); } },
  ], { align: 'left' });
  root.querySelector('#sb-user').onclick = (e) => openMenu(e.currentTarget, [
    { label: 'Profile', onClick: () => { state.settingsPage = 'profile'; navigate({ kind: 'settings' }); } },
    { label: 'Keyboard shortcuts', iconHtml: icon('command', 14), onClick: () => actions.openCommand() },
    { sep: true }, { label: 'Log out', danger: true, onClick: () => toast('Log out (demo)') },
  ], { align: 'left' });
  return root;
}
