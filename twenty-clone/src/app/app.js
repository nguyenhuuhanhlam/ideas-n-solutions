// App shell: ghép sidebar + main pane + side panel + command menu theo route.
// Thêm màn mới: tạo feature trong src/features/, rồi thêm 1 nhánh ở renderMain().
import { state, subscribe, emit, resolvedTheme } from '../core/store.js';
import { renderSidebar } from '../features/sidebar.js';
import { renderRecordIndex } from '../features/record-index.js';
import { renderRecordPage } from '../features/record-page.js';
import { renderSidePanel } from '../features/side-panel.js';
import { renderCommandMenu } from '../features/command-menu.js';
import { renderSettings } from '../features/settings.js';
import { renderDashboard, renderWorkflows } from '../features/extras.js';
import { openImportCsv } from '../features/import-csv.js';

export const actions = {
  openRecord: (object, id) => { state.sidePanel = { object, id }; state.panelTab = 'home'; emit(); },
  createRecord: (object, preset) => { state.sidePanel = { object, create: true, preset }; emit(); },
  openCommand: () => { state.commandOpen = true; emit(); },
};

function renderMain() {
  const pane = document.createElement('main');
  pane.className = 'main-pane';
  pane.style.position = 'relative';
  const r = state.route;
  if (r.kind === 'object') pane.append(renderRecordIndex(r.object, actions));
  else if (r.kind === 'record') pane.append(renderRecordPage(actions));
  else if (r.kind === 'settings') pane.append(renderSettings(actions));
  else if (r.kind === 'dashboards') pane.append(renderDashboard(actions));
  else if (r.kind === 'workflows') pane.append(renderWorkflows(actions));
  return pane;
}

// Chuyển động + chống nháy: app render theo emit, nhưng node nào nội dung
// không đổi thì GIỮ NGUYÊN node cũ (thay node mới gây chớp hình, mất scroll,
// chạy lại animation). Chỉ phần thật sự đổi mới render lại.
let prevSidebarW = null, prevPanel = null, prevRouteKey = null, prevCollapsed = null;
let cache = { sidebarKey: null, sidebar: null, mainKey: null, main: null, panelKey: null, panel: null };
const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
const hash = (str) => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h; };

export function renderApp() {
  const root = document.getElementById('app');
  const oldPanel = root.querySelector('.side-panel:not(.closing)');
  const dataHash = hash(JSON.stringify(state.data));
  const counts = Object.values(state.data).map((rows) => rows.length).join(',');
  const sidebarKey = JSON.stringify([state.collapsed, state.route, state.theme, counts, state.sbTree]);
  const mainKey = JSON.stringify([state.route, state.settingsPage, state.recordTab,
    state.viewType, state.filter, state.sort, state.hiddenCols, state.boardConfig, state.tableAgg, state.calMonth, state.calField, state.listGroup, state.listCollapsed,
    [...state.selected], dataHash]);
  const sidebar = sidebarKey === cache.sidebarKey ? cache.sidebar : renderSidebar(actions);
  const main = mainKey === cache.mainKey ? cache.main : renderMain();
  const routeKey = JSON.stringify(state.route);
  if (main !== cache.main && prevRouteKey && routeKey !== prevRouteKey) main.classList.add('page-enter');
  prevRouteKey = routeKey;
  if (prevCollapsed && !state.collapsed) sidebar.classList.add('expanding');
  prevCollapsed = state.collapsed;
  root.replaceChildren(sidebar, main);
  if (sidebar !== cache.sidebar && prevSidebarW != null &&
      Math.abs(prevSidebarW - sidebar.offsetWidth) > 1) {
    sidebar.style.width = prevSidebarW + 'px';
    nextFrame(() => { sidebar.style.width = ''; });
  }
  prevSidebarW = state.collapsed ? 48 : 240;
  cache = { ...cache, sidebarKey, sidebar, mainKey, main };
  const panelKey = state.sidePanel ? JSON.stringify([state.sidePanel, state.panelTab,
    state.panelSections, [...state.favorites]]) + ':' + dataHash : null;
  if (state.sidePanel && panelKey === cache.panelKey && cache.panel) {
    root.append(cache.panel);   // panel không đổi: giữ nguyên, không chớp
  } else {
    const sp = renderSidePanel(actions);
    if (sp) {
      root.append(sp);
      if (!prevPanel) {           // mới mở từ click row: trượt rộng dần
        sp.style.width = '0px'; sp.style.marginRight = '0px'; sp.style.opacity = '0';
        nextFrame(() => { sp.style.width = ''; sp.style.marginRight = ''; sp.style.opacity = ''; });
      } else if (prevPanel !== JSON.stringify(state.sidePanel)) {
        sp.classList.add('panel-switch');   // đổi record khi panel đang mở
      }
      prevPanel = JSON.stringify(state.sidePanel);
      cache.panelKey = panelKey; cache.panel = sp;
    } else if (prevPanel && oldPanel) {   // đóng: thu hẹp dần rồi mới gỡ
      oldPanel.classList.add('closing');
      root.append(oldPanel);
      nextFrame(() => { oldPanel.style.width = '0px'; oldPanel.style.marginRight = '0px'; oldPanel.style.opacity = '0'; });
      setTimeout(() => oldPanel.remove(), 340);
      prevPanel = null; cache.panelKey = null; cache.panel = null;
    } else { prevPanel = null; cache.panelKey = null; cache.panel = null; }
  }
  const overlay = document.getElementById('overlay-root');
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
  subscribe(renderApp);
  renderApp();
  if (new URLSearchParams(location.search).get('import') === '1'
      && state.route.kind === 'object') openImportCsv(state.route.object);
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); state.commandOpen = !state.commandOpen; emit();
    } else if (e.key === '/' && !typing) {
      e.preventDefault(); actions.openCommand();
    } else if (e.key === 'Escape' && state.sidePanel && !state.commandOpen) {
      state.sidePanel = null; emit();
    }
  });
}
