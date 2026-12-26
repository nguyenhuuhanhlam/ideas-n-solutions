// App shell: chưa đăng nhập → Login; đã đăng nhập → sidebar + main + side panel + ⌘K.
// Thêm màn mới: khai báo trong src/config.js, viết render, thêm nhánh ở renderMain().
import { state, subscribe, emit, resolvedTheme, navigate, syncRouteFromHash } from '../core/store.js';
import { renderLogin } from '../features/login.js';
import { renderSidebar } from '../features/sidebar.js';
import { renderHome, renderBlank } from '../features/pages.js';
import { renderSettings } from '../features/settings.js';
import { renderObjectPage } from '../features/record-page.js';
import { renderSidePanel } from '../features/side-panel.js';
import { renderCommandMenu } from '../features/command-menu.js';
import { closeMenus } from '../core/dom.js';

let panelSeq = 0;
export const actions = {
  openCommand: () => { state.commandOpen = true; emit(); },
  openPanel: (panel = {}) => { state.sidePanel = { title: 'Details', ...panel, _id: ++panelSeq }; emit(); },
  closePanel: () => { state.sidePanel = null; emit(); },
};

function renderMain() {
  const pane = document.createElement('main');
  pane.className = 'main-pane';
  if (state.route.startsWith('object:')) pane.append(renderObjectPage(state.route.slice(7), actions));
  else if (state.route === 'blank') pane.append(renderBlank(actions));
  else if (state.route === 'settings') pane.append(renderSettings(actions));
  else pane.append(renderHome(actions));
  return pane;
}

// Chống nháy như Twenty UI Platform: node nào nội dung không đổi thì giữ nguyên node cũ,
// chỉ phần thật sự đổi mới render lại (tránh chớp hình, mất scroll, chạy lại animation).
let prevSidebarW = null, prevRouteKey = null, prevCollapsed = null, prevUser = undefined;
let cache = { sidebarKey: null, sidebar: null, mainKey: null, main: null, panelKey: null, panel: null };
const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

export function renderApp() {
  const root = document.getElementById('app');
  const overlay = document.getElementById('overlay-root');

  if (!state.user) {
    closeMenus();
    overlay.replaceChildren();
    cache = { sidebarKey: null, sidebar: null, mainKey: null, main: null, panelKey: null, panel: null };
    prevSidebarW = null; prevRouteKey = null; prevUser = null;
    root.replaceChildren(renderLogin());
    return;
  }

  const sidebarKey = JSON.stringify([state.collapsed, state.route, state.theme,
    state.sbTree, state.workspaceName, state.profileName, state.mobileNavOpen, state.user.email]);
  const mainKey = JSON.stringify([state.route, state.settingsPage, state.theme, state.dataVersion,
    state.workspaceName, state.profileName, state.user.email]);
  const sidebar = sidebarKey === cache.sidebarKey ? cache.sidebar : renderSidebar(actions);
  const main = mainKey === cache.mainKey ? cache.main : renderMain();
  const routeKey = `${state.route}/${state.settingsPage}`;
  if (main !== cache.main && prevRouteKey && routeKey !== prevRouteKey && prevUser)
    main.classList.add('page-enter');
  prevRouteKey = routeKey;
  if (prevCollapsed && !state.collapsed) sidebar.classList.add('expanding');
  prevCollapsed = state.collapsed;
  prevUser = state.user;

  const children = [sidebar, main];
  if (state.mobileNavOpen) {
    const scrim = document.createElement('div');
    scrim.className = 'nav-scrim';
    scrim.onclick = () => { state.mobileNavOpen = false; emit(); };
    children.push(scrim);
  }
  root.replaceChildren(...children);

  if (sidebar !== cache.sidebar && prevSidebarW != null && !state.mobileNavOpen
      && Math.abs(prevSidebarW - sidebar.offsetWidth) > 1) {
    sidebar.style.width = prevSidebarW + 'px';
    nextFrame(() => { sidebar.style.width = ''; });
  }
  prevSidebarW = state.collapsed ? 48 : 240;
  cache = { ...cache, sidebarKey, sidebar, mainKey, main };

  const panelKey = state.sidePanel ? `${state.sidePanel._id}:${state.sidePanel.title}` : null;
  if (state.sidePanel && panelKey === cache.panelKey && cache.panel) {
    root.append(cache.panel);
  } else {
    const sp = renderSidePanel();
    if (sp) {
      root.append(sp);
      if (!cache.panel) { // mới mở: trượt rộng dần như Twenty
        sp.style.width = '0px'; sp.style.opacity = '0';
        nextFrame(() => { sp.style.width = ''; sp.style.opacity = ''; });
      }
      cache.panelKey = panelKey; cache.panel = sp;
    } else if (cache.panel) { // đóng: thu hẹp dần rồi mới gỡ
      const old = cache.panel;
      root.append(old);
      nextFrame(() => { old.style.width = '0px'; old.style.opacity = '0'; });
      setTimeout(() => old.remove(), 340);
      cache.panelKey = null; cache.panel = null;
    }
  }

  overlay.querySelectorAll('.cmd-overlay').forEach((n) => n.remove());
  const cmd = renderCommandMenu(actions);
  if (cmd) overlay.append(cmd);
}

export function startApp() {
  state.theme = resolvedTheme();
  document.documentElement.dataset.theme = state.theme;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.colorScheme === 'System') emit();
  });
  window.addEventListener('hashchange', syncRouteFromHash);
  subscribe(renderApp);
  renderApp();
  document.addEventListener('keydown', (e) => {
    if (!state.user) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); state.commandOpen = !state.commandOpen; emit();
    } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
      e.preventDefault(); navigate('settings');
    } else if (e.key === '/' && !typing) {
      e.preventDefault(); actions.openCommand();
    } else if (e.key === 'Escape' && state.mobileNavOpen) {
      state.mobileNavOpen = false; emit();
    } else if (e.key === 'Escape' && state.sidePanel && !state.commandOpen) {
      state.sidePanel = null; emit();
    }
  });
}
