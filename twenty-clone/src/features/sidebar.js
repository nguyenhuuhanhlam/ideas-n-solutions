// Sidebar theo Twenty mới nhất (screenshot 2026-12-16): workspace + nút thu,
// ô "Search or ask… ⌘K", Workspace, cây gập Automations/Campaigns có đường
// nối dọc, đáy hàng icon Home/Chat/Settings.
import { el, esc, openMenu, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { OBJECTS } from '../data/schema.js';
import { state, navigate, emit } from '../core/store.js';

export function renderSidebar(actions) {
  const inSettings = state.route.kind === 'settings';
  const isActive = (id) =>
    (state.route.kind === 'object' && state.route.object === id) || state.route.kind === id;
  const item = (id, label, ic, color) => `
    <button class="sb-item ${isActive(id) ? 'active' : ''}" data-nav="${id}" title="${esc(label)}">
      ${icon(ic, 16, color)}<span class="sb-label ellipsis">${esc(label)}</span></button>`;
  const tree = (key, label, ic, color, children) => `
    <button class="sb-item sb-tree-head" data-tree="${key}" title="${esc(label)}">
      ${icon(ic, 16, color)}<span class="sb-label ellipsis">${esc(label)}</span>
      <span class="sb-tree-chevron ${state.sbTree[key] ? 'open' : ''}">${icon('chevronDown', 13)}</span>
    </button>
    ${state.sbTree[key] ? `<div class="sb-tree-children">${children}</div>` : ''}`;
  const child = (id, label, ic, color) => `
    <button class="sb-item sb-child ${isActive(id) ? 'active' : ''}" data-nav="${id}" title="${esc(label)}">
      ${icon(ic, 15, color)}<span class="sb-label ellipsis">${esc(label)}</span></button>`;

  const root = el(`<aside class="sidebar ${state.collapsed ? 'collapsed' : ''}">
    <div class="sb-header">
      <button class="workspace-btn" id="ws-btn"><span class="workspace-avatar">A</span>
        <span class="ellipsis">Acme</span>${icon('chevronDown', 14)}</button>
      <span style="flex:1"></span>
      <button class="icon-btn lg" id="sb-collapse" title="Collapse sidebar">${icon('panelLeft', 16)}</button>
    </div>
    <button class="sb-search" id="sb-search" title="Search or ask (Ctrl+K)">
      ${icon('search', 15)}<span class="sb-label">Search or ask…</span>
      <span class="sb-kbd">⌘K</span></button>
    <div class="sb-scroll">
      <div class="sb-section">Workspace</div>
      ${Object.entries(OBJECTS).map(([id, o]) => item(id, o.label, o.icon, o.color)).join('')}
      ${item('dashboards', 'Dashboards', 'dashboard', '#0091ff')}
      ${tree('automations', 'Automations', 'zap', '#f76b15',
        child('workflows', 'Workflows', 'workflow', '#8e4ec6')
        + child('workflow-runs', 'Workflow Runs', 'playCircle', '#999')
        + child('agents', 'Agents', 'bot', '#4762d5'))}
      ${tree('campaigns', 'Campaigns', 'send', '#8e4ec6',
        child('campaigns', 'Campaigns', 'send', '#999')
        + child('lists', 'Lists', 'list', '#999'))}
    </div>
    <div class="sb-footer">
      <button class="icon-btn lg ${state.route.kind === 'object' ? 'active' : ''}" id="sb-home" title="Home">${icon('home', 16)}</button>
      <button class="icon-btn lg" id="sb-chat" title="Chat">${icon('message', 16)}</button>
      <button class="icon-btn lg ${inSettings ? 'active' : ''}" id="sb-settings" title="Settings">${icon('settings', 16)}</button>
    </div>
  </aside>`);

  root.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => {
    const id = b.dataset.nav;
    if (OBJECTS[id]) navigate({ kind: 'object', object: id });
    else if (id === 'dashboards' || id === 'workflows') navigate({ kind: id });
    else toast(`${b.title} (demo)`);
  });
  root.querySelectorAll('[data-tree]').forEach((b) => b.onclick = () => {
    if (state.collapsed) { state.collapsed = false; state.sbTree[b.dataset.tree] = true; }
    else state.sbTree[b.dataset.tree] = !state.sbTree[b.dataset.tree];
    emit();
  });
  root.querySelector('#sb-collapse').onclick = () => { state.collapsed = !state.collapsed; emit(); };
  root.querySelector('#sb-search').onclick = () => actions.openCommand();
  root.querySelector('#sb-home').onclick = () => navigate({ kind: 'object', object: 'companies' });
  root.querySelector('#sb-chat').onclick = () => actions.openCommand('Ask AI');
  root.querySelector('#sb-settings').onclick = () => navigate({ kind: 'settings' });
  root.querySelector('#ws-btn').onclick = (e) => openMenu(e.currentTarget, [
    { label: 'Acme', checked: true }, { label: 'Acme Sandbox' }, { sep: true },
    { label: 'Profile', onClick: () => { state.settingsPage = 'profile'; navigate({ kind: 'settings' }); } },
    { label: 'Create workspace', iconHtml: icon('plus', 14), onClick: () => toast('Create workspace (demo)') },
    { label: state.theme === 'light' ? 'Dark mode' : 'Light mode', iconHtml: icon(state.theme === 'light' ? 'moon' : 'sun', 14),
      onClick: () => { state.colorScheme = state.theme === 'light' ? 'Dark' : 'Light'; emit(); } },
  ], { align: 'left' });
  return root;
}
