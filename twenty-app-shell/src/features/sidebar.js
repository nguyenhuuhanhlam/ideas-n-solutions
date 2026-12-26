// Sidebar theo Twenty mới nhất — chép từ Twenty UI Platform, menu sinh từ src/config.js.
// Đáy: Home / Settings (bỏ Chat). Menu workspace: Profile, đổi theme, Log out.
import { el, esc, openMenu } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { NAV } from '../config.js';
import { OBJECTS } from '../data/schema.js';
import { state, navigate, emit } from '../core/store.js';
import { signOut } from '../core/auth.js';

export function renderSidebar(actions) {
  const inSettings = state.route === 'settings';
  const item = (it, child = false) => `
    <button class="sb-item ${child ? 'sb-child' : ''} ${state.route === it.id ? 'active' : ''}"
      data-nav="${it.id}" title="${esc(it.label)}">
      ${icon(it.icon, child ? 15 : 16, it.color)}<span class="sb-label ellipsis">${esc(it.label)}</span></button>`;
  const tree = (it) => `
    <button class="sb-item sb-tree-head" data-tree="${it.id}" title="${esc(it.label)}">
      ${icon(it.icon, 16, it.color)}<span class="sb-label ellipsis">${esc(it.label)}</span>
      <span class="sb-tree-chevron ${state.sbTree[it.id] ? 'open' : ''}">${icon('chevronDown', 13)}</span>
    </button>
    ${state.sbTree[it.id] ? `<div class="sb-tree-children">${it.children.map((c) => item(c, true)).join('')}</div>` : ''}`;

  const initial = (state.workspaceName || 'W').slice(0, 1).toUpperCase();
  const root = el(`<aside class="sidebar ${state.collapsed ? 'collapsed' : ''} ${state.mobileNavOpen ? 'mobile-open' : ''}">
    <div class="sb-header">
      <button class="workspace-btn" id="ws-btn"><span class="workspace-avatar">${esc(initial)}</span>
        <span class="ellipsis">${esc(state.workspaceName)}</span>${icon('chevronDown', 14)}</button>
      <span style="flex:1"></span>
      <button class="icon-btn lg" id="sb-collapse" title="Collapse sidebar">${icon('panelLeft', 16)}</button>
    </div>
    <button class="sb-search" id="sb-search" title="Search or ask (Ctrl+K)">
      ${icon('search', 15)}<span class="sb-label">Search or ask…</span>
      <span class="sb-kbd">⌘K</span></button>
    <div class="sb-scroll">
      ${NAV.map((g, gi) => `<div class="sb-section">${esc(g.section)}</div>
        ${g.items.map((it) => (it.children ? tree(it) : item(it))).join('')}
        ${gi === 0 ? Object.entries(OBJECTS).map(([id, o]) =>
          item({ id: `object:${id}`, label: o.label, icon: o.icon, color: o.color })).join('') : ''}`).join('')}
    </div>
    <div class="sb-footer">
      <button class="icon-btn lg ${state.route === 'home' ? 'active' : ''}" id="sb-home" title="Home">${icon('home', 16)}</button>
      <button class="icon-btn lg ${inSettings ? 'active' : ''}" id="sb-settings" title="Settings">${icon('settings', 16)}</button>
    </div>
  </aside>`);

  root.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => navigate(b.dataset.nav));
  root.querySelectorAll('[data-tree]').forEach((b) => b.onclick = () => {
    if (state.collapsed && !state.mobileNavOpen) { state.collapsed = false; state.sbTree[b.dataset.tree] = true; }
    else state.sbTree[b.dataset.tree] = !state.sbTree[b.dataset.tree];
    emit();
  });
  root.querySelector('#sb-collapse').onclick = () => {
    if (state.mobileNavOpen) state.mobileNavOpen = false;
    else state.collapsed = !state.collapsed;
    emit();
  };
  root.querySelector('#sb-search').onclick = () => actions.openCommand();
  root.querySelector('#sb-home').onclick = () => navigate('home');
  root.querySelector('#sb-settings').onclick = () => navigate('settings');
  root.querySelector('#ws-btn').onclick = (e) => openMenu(e.currentTarget, [
    { label: state.profileName || state.user?.name || 'User', header: true },
    { label: state.user?.email || '', header: true },
    { sep: true },
    { label: 'Profile', iconHtml: icon('user', 14),
      onClick: () => navigate('settings', 'profile') },
    { label: state.theme === 'light' ? 'Dark mode' : 'Light mode',
      iconHtml: icon(state.theme === 'light' ? 'moon' : 'sun', 14),
      onClick: () => { state.colorScheme = state.theme === 'light' ? 'Dark' : 'Light'; emit(); } },
    { sep: true },
    { label: 'Log out', iconHtml: icon('logout', 14), danger: true,
      onClick: async () => {
        await signOut();
        state.user = null;
        state.sidePanel = null;
        state.commandOpen = false;
        state.mobileNavOpen = false;
        emit();
      } },
  ], { align: 'left' });
  return root;
}
