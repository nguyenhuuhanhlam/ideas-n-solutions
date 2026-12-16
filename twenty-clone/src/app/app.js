// App shell: ghép sidebar + main pane + side panel + command menu theo route.
// Thêm màn mới: tạo feature trong src/features/, rồi thêm 1 nhánh ở renderMain().
import { state, subscribe, emit } from '../core/store.js';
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

export function renderApp() {
  const root = document.getElementById('app');
  root.replaceChildren(renderSidebar(actions), renderMain());
  const sp = renderSidePanel(actions);
  if (sp) root.append(sp);
  const overlay = document.getElementById('overlay-root');
  overlay.querySelectorAll('.cmd-overlay').forEach((n) => n.remove());
  const cmd = renderCommandMenu(actions);
  if (cmd) overlay.append(cmd);
}

export function startApp() {
  document.documentElement.dataset.theme = state.theme;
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
