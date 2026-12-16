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

export const actions = {
  openRecord: (object, id) => { state.sidePanel = { object, id }; emit(); },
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

// Chuyển động: app render lại toàn bộ mỗi emit, nên giữ kích thước cũ
// rồi thả về kích thước mới trong frame kế để CSS transition chạy.
let prevSidebarW = null, prevPanel = null, prevRouteKey = null;
const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

export function renderApp() {
  const root = document.getElementById('app');
  const oldPanel = root.querySelector('.side-panel:not(.closing)');
  const sidebar = renderSidebar(actions);
  const main = renderMain();
  const routeKey = JSON.stringify(state.route);
  if (prevRouteKey && routeKey !== prevRouteKey) main.classList.add('page-enter');
  prevRouteKey = routeKey;
  root.replaceChildren(sidebar, main);
  if (prevSidebarW != null && Math.abs(prevSidebarW - sidebar.offsetWidth) > 1) {
    sidebar.style.width = prevSidebarW + 'px';
    nextFrame(() => { sidebar.style.width = ''; });
  }
  prevSidebarW = state.collapsed ? 48 : 240;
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
  } else if (prevPanel && oldPanel) {   // đóng: thu hẹp dần rồi mới gỡ
    oldPanel.classList.add('closing');
    root.append(oldPanel);
    nextFrame(() => { oldPanel.style.width = '0px'; oldPanel.style.marginRight = '0px'; oldPanel.style.opacity = '0'; });
    setTimeout(() => oldPanel.remove(), 340);
    prevPanel = null;
  } else prevPanel = null;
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
